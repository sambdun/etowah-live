"""Etowah Live: a small server that keeps Etowah basin water data fresh and serves the dashboard.

Standard library only. Every REFRESH_MIN minutes it pulls:
  - USGS Water Data API (api.waterdata.usgs.gov): latest readings + 7 days of 15-minute data
  - USGS daily statistics (waterservices.usgs.gov/nwis/stat): flow percentiles for today's date (once a day)
  - NOAA National Water Prediction Service (api.water.noaa.gov/nwps): flood stages, status, forecasts
and serves /api/snapshot (one JSON document the page renders from), /healthz, and the static page.

Env: PORT (Railway sets it), REFRESH_MIN (default 10), USGS_API_KEY (optional, raises USGS rate limits).
"""
import gzip, json, os, threading, time, traceback, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

import stations as S

HERE = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(HERE, "static")
CACHE = os.environ.get("CACHE_FILE", os.path.join(HERE, "cache", "snapshot.json"))
STATS_CACHE = os.path.join(os.path.dirname(CACHE), "stats.json")
REFRESH_MIN = float(os.environ.get("REFRESH_MIN", "10"))
USGS = "https://api.waterdata.usgs.gov/ogcapi/v0/collections"
NWPS = "https://api.water.noaa.gov/nwps/v1/gauges"
STAT = "https://waterservices.usgs.gov/nwis/stat/"
CWMS = "https://cwms-data.usace.army.mil/cwms-data"
STALE_HOURS = 6


def eastern_now():
    """Current US Eastern time without needing a tz database (DST: 2nd Sun Mar - 1st Sun Nov)."""
    u = datetime.now(timezone.utc); y = u.year
    mar = datetime(y, 3, 8, 7, tzinfo=timezone.utc); mar += timedelta(days=(6 - mar.weekday()) % 7)   # 2 AM EST
    nov = datetime(y, 11, 1, 6, tzinfo=timezone.utc); nov += timedelta(days=(6 - nov.weekday()) % 7)  # 2 AM EDT
    return u.astimezone(timezone(timedelta(hours=-4 if mar <= u < nov else -5)))
UA = "EtowahLive/1.0 (water conditions dashboard)"

state = {"snapshot": None, "gz": None, "etag": None, "errors": [], "last_ok": None, "stats": {}, "stats_day": None}
lock = threading.Lock()


def log(*a):
    print(eastern_now().strftime("%H:%M:%S"), *a, flush=True)


def get(url, params=None, tries=3, timeout=60):
    if params:
        url += ("&" if "?" in url else "?") + urllib.parse.urlencode(params, safe=",")
    headers = {"User-Agent": UA, "Accept": "application/json;version=2" if "cwms-data" in url else "application/json"}
    if os.environ.get("USGS_API_KEY") and "waterdata.usgs.gov" in url:
        headers["X-Api-Key"] = os.environ["USGS_API_KEY"]
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=timeout) as r:
                return r.read().decode("utf-8")
        except Exception as e:
            if i == tries - 1:
                raise RuntimeError(f"{url[:120]}: {e}")
            time.sleep(2 + 3 * i)


def usgs_items(collection, params):
    """All features from an OGC collection query, following 'next' links."""
    out, url, p = [], f"{USGS}/{collection}/items", dict(params, f="json", limit=10000, skipGeometry="true")
    while url:
        d = json.loads(get(url, p)); p = None
        out += [f["properties"] for f in d.get("features", [])]
        url = next((l["href"] for l in d.get("links", []) if l.get("rel") == "next"), None)
    return out


def ids(sts):
    return ",".join("USGS-" + s["id"] for s in sts)


def fnum(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def hourly(points):
    """[(iso, value)] -> [[epoch_ms, value]] averaged per hour (keeps payload small)."""
    buckets = {}
    for t, v in points:
        if v is None:
            continue
        ts = datetime.fromisoformat(t).astimezone(timezone.utc)
        h = int(ts.replace(minute=0, second=0, microsecond=0).timestamp() * 1000)
        buckets.setdefault(h, []).append(v)
    return [[h, round(sum(vs) / len(vs), 3)] for h, vs in sorted(buckets.items())]


def rain_totals(points):
    """15-minute rainfall increments -> totals for last 24 h and 7 days, plus hourly sums."""
    now = datetime.now(timezone.utc); t24 = t7 = 0.0; hours = {}
    for t, v in points:
        if v is None or v < 0:
            continue
        ts = datetime.fromisoformat(t).astimezone(timezone.utc)
        if now - ts <= timedelta(hours=24): t24 += v
        if now - ts <= timedelta(days=7): t7 += v
        h = int(ts.replace(minute=0, second=0, microsecond=0).timestamp() * 1000)
        hours[h] = hours.get(h, 0) + v
    return round(t24, 2), round(t7, 2), [[h, round(v, 2)] for h, v in sorted(hours.items())]


def load_stats():
    """Daily flow percentiles (p10..p90) for today's month/day, per flow site. Refreshed once a day."""
    today = eastern_now().date()
    if state["stats_day"] == today and state["stats"]:
        return state["stats"]
    flow_ids = [s["id"] for s in S.MAIN_STEM + S.TRIBUTARIES if not s.get("noflow")]
    stats = {}
    for sid in flow_ids:  # one site per request: a site without stats makes a multi-site request fail
        try:
            text = get(STAT, {"format": "rdb", "sites": sid, "statReportType": "daily",
                              "statTypeCd": "all", "parameterCd": "00060"}, tries=2)
        except Exception as e:
            log("no stats for", sid, str(e)[-60:]); continue
        rows = [l.split("	") for l in text.splitlines() if l and not l.startswith("#")]
        if len(rows) < 3: continue
        idx = {h: i for i, h in enumerate(rows[0])}
        for r in rows[2:]:
            if len(r) < len(rows[0]) or int(r[idx["month_nu"]]) != today.month or int(r[idx["day_nu"]]) != today.day:
                continue
            stats[sid] = {
                "p10": fnum(r[idx["p10_va"]]), "p25": fnum(r[idx["p25_va"]]), "p50": fnum(r[idx["p50_va"]]),
                "p75": fnum(r[idx["p75_va"]]), "p90": fnum(r[idx["p90_va"]]),
                "min": fnum(r[idx["min_va"]]), "min_yr": r[idx["min_va_yr"]], "max": fnum(r[idx["max_va"]]), "max_yr": r[idx["max_va_yr"]],
                "mean": fnum(r[idx["mean_va"]]), "begin_yr": r[idx["begin_yr"]], "end_yr": r[idx["end_yr"]], "count": int(r[idx["count_nu"]] or 0)}
    if stats:
        state["stats"], state["stats_day"] = stats, today
        try:
            with open(STATS_CACHE, "w") as f: json.dump({"day": today.isoformat(), "stats": stats}, f)
        except Exception as e:
            log("stats cache write failed:", e)
    return stats


def stats_loop():
    """Load today's flow statistics (slow: about 20 requests), then re-check every hour for a new day."""
    try:
        with open(STATS_CACHE) as f: c = json.load(f)
        if c.get("day") == eastern_now().date().isoformat():
            state["stats"], state["stats_day"] = c["stats"], eastern_now().date()
            log("loaded cached stats")
    except Exception:
        pass
    while True:
        try:
            had = state["stats_day"]
            load_stats()
            if state["stats_day"] != had:
                log(f"stats loaded for {len(state['stats'])} sites"); refresh()
        except Exception:
            traceback.print_exc()
        time.sleep(3600)


def flow_class(q, st):
    """USGS WaterWatch-style flow class for the current flow vs. this date's history."""
    if q is None or not st or st.get("p50") is None:
        return None
    p10, p25, p75, p90 = st.get("p10"), st.get("p25"), st.get("p75"), st.get("p90")
    if p10 is not None and q < p10: c = "much-below"
    elif p25 is not None and q < p25: c = "below"
    elif p75 is None or q <= p75: c = "normal"
    elif p90 is None or q <= p90: c = "above"
    else: c = "much-above"
    return {"class": c, "pct_median": round(100 * q / st["p50"]) if st["p50"] else None}


def filter_rain_spikes(series):
    """Zero out isolated rain readings: a 15-minute value of 0.10 in or more when no other basin gauge recorded any
    rain within an hour either side. These come from gauge maintenance or glitches. Returns {site: inches removed}."""
    wet = {}
    for sid, pts in series.items():
        for t, v in pts:
            if v and v > 0:
                wet.setdefault(sid, []).append(datetime.fromisoformat(t))
    removed = {}
    for sid, pts in series.items():
        others = [t for o, ts in wet.items() if o != sid for t in ts]
        for i, (t, v) in enumerate(pts):
            if v is None or v < 0.10: continue
            ts = datetime.fromisoformat(t)
            if not any(abs(o - ts) <= timedelta(minutes=60) for o in others):
                removed[sid] = round(removed.get(sid, 0) + v, 2); pts[i] = (t, 0.0)
    if removed: log("rain spikes removed:", removed)
    return removed


def lake_guide():
    """Corps of Engineers guide curve (target pool) for Lake Allatoona: last 7 days to 45 days ahead."""
    now = datetime.now(timezone.utc)
    d = json.loads(get(CWMS + "/timeseries", {"name": "Allatoona.Elev-Guide Curve.Inst.1Day.0.Rev-PROJECT", "office": "SAM", "unit": "EN",
                                               "begin": (now - timedelta(days=8)).strftime("%Y-%m-%dT00:00:00Z"),
                                               "end": (now + timedelta(days=45)).strftime("%Y-%m-%dT00:00:00Z")}))
    vals = [[v[0], round(v[1], 2)] for v in d.get("values") or [] if v[1] is not None]
    if not vals: return None
    nowms = now.timestamp() * 1000
    today = min(vals, key=lambda v: abs(v[0] - nowms))
    return {"today": today[1], "series": vals}


def nws_gauge(lid):
    g = json.loads(get(f"{NWPS}/{lid}"))
    sf = json.loads(get(f"{NWPS}/{lid}/stageflow"))
    fc = (sf.get("forecast") or {}).get("data") or []
    cats = (g.get("flood") or {}).get("categories") or {}
    status = g.get("status") or {}
    return {
        "lid": lid,
        "categories": {k: v.get("stage") for k, v in cats.items() if v and v.get("stage") not in (None, -9999)},
        "observed": status.get("observed"),
        "forecast_status": status.get("forecast"),
        "forecast": [[int(datetime.fromisoformat(p["validTime"].replace("Z", "+00:00")).timestamp() * 1000),
                      p.get("primary"), (p.get("secondary") or 0) * 1000 if p.get("secondary") not in (None, -999) else None]
                     for p in fc if p.get("primary") not in (None, -999)],
        "forecast_issued": fc[0].get("generatedTime") if fc else None,
    }


refresh_lock = threading.Lock()


def refresh():
    with refresh_lock:
        _refresh()


def _refresh():
    t0 = time.time(); errors = []
    by_site = {s["id"]: {"id": s["id"], **{k: v for k, v in s.items() if k != "id"}, "latest": {}, "series": {}} for s in S.ALL}

    # 1) latest readings, every site and parameter
    try:
        # A site can have several time series per parameter, including discontinued ones whose "latest" value is
        # years old. Keep the newest per site+parameter and drop anything older than STALE_HOURS.
        now = datetime.now(timezone.utc)
        for p in usgs_items("latest-continuous", {"monitoring_location_id": ids(S.ALL)}):
            sid = p["monitoring_location_id"].replace("USGS-", ""); meta = S.PARAMS.get(p["parameter_code"])
            if sid not in by_site or not meta or fnum(p["value"]) is None:
                continue
            cur = by_site[sid]["latest"].get(meta["key"])
            if cur and cur["time"] >= p["time"]:
                continue
            by_site[sid]["latest"][meta["key"]] = {"value": fnum(p["value"]), "time": p["time"],
                                                  "provisional": p.get("approval_status") != "Approved"}
        for site in by_site.values():
            for k, v in list(site["latest"].items()):
                if now - datetime.fromisoformat(v["time"]) > timedelta(hours=STALE_HOURS):
                    site.setdefault("offline", {})[k] = v["time"]; del site["latest"][k]
    except Exception as e:
        errors.append(f"latest: {e}")

    # 2) seven days of data, grouped into a few requests
    groups = [
        ("flow+stage", [s for s in S.MAIN_STEM + S.TRIBUTARIES], "00060,00065"),
        ("quality", [s for s in S.ALL if s.get("wq")] + [s for s in S.MAIN_STEM if s["id"] in ("02390050", "02392000", "02394000")], "00010,00095,63680,00300,00400"),
        ("lake", [S.LAKE], "00062"),
        ("rain", S.ALL, "00045"),
    ]
    raw = {}
    for name, sts, pcodes in groups:
        try:
            for p in usgs_items("continuous", {"monitoring_location_id": ids(sts), "parameter_code": pcodes, "time": "P7D",
                                               "properties": "time,value,monitoring_location_id,parameter_code"}):
                raw.setdefault((p["monitoring_location_id"].replace("USGS-", ""), p["parameter_code"]), []).append((p["time"], fnum(p["value"])))
        except Exception as e:
            errors.append(f"{name}: {e}")
    suspect = filter_rain_spikes({sid: pts for (sid, pc), pts in raw.items() if pc == "00045" and sid in by_site})
    for (sid, pc), pts in raw.items():
        if sid not in by_site: continue
        pts.sort(); site = by_site[sid]; key = S.PARAMS[pc]["key"]
        if pc == "00045":
            t24, t7, hrs = rain_totals(pts)
            site["rain"] = {"h24": t24, "d7": t7, "hourly": hrs}
            if sid in suspect: site["rain"]["removed"] = suspect[sid]
            continue
        site["series"][key] = hourly(pts)
        lt = site["latest"].get(key)  # end the chart on the exact latest reading, not an hourly average
        if lt and site["series"][key]:
            ms = int(datetime.fromisoformat(lt["time"]).timestamp() * 1000)
            if ms > site["series"][key][-1][0]: site["series"][key].append([ms, lt["value"]])
        vals = [v for _, v in pts if v is not None]
        if vals:
            # 24-hour change: latest vs. the reading closest to 24 h earlier
            last_t = datetime.fromisoformat(pts[-1][0]); target = last_t - timedelta(hours=24)
            prev = min(pts, key=lambda tp: abs(datetime.fromisoformat(tp[0]) - target))
            if prev[1] is not None and abs(datetime.fromisoformat(prev[0]) - target) < timedelta(hours=2):
                site.setdefault("change24", {})[key] = round(vals[-1] - prev[1], 3)
            site.setdefault("range7", {})[key] = [min(vals), max(vals)]
            cutoff = datetime.fromisoformat(pts[-1][0]) - timedelta(hours=24)
            day = [v for t, v in pts if v is not None and datetime.fromisoformat(t) > cutoff]
            if len(day) >= 48: site.setdefault("mean24", {})[key] = round(sum(day) / len(day), 2)

    # 3) flow percentiles for today's date (kept fresh by stats_loop)
    stats = state["stats"]
    for sid, site in by_site.items():
        st = stats.get(sid)
        if st:
            site["stats"] = st
            q = (site["latest"].get("flow") or {}).get("value")
            if site.get("regulated") and site.get("mean24", {}).get("flow") is not None:
                q = site["mean24"]["flow"]  # hydropower releases swing flow hourly; compare the day's average
            site["flow_class"] = flow_class(q, st)
            if site["flow_class"] and site.get("regulated"): site["flow_class"]["basis"] = "24h-mean"

    # 4) NWS flood stages and forecasts
    for s in S.ALL:
        if s.get("nws"):
            try:
                by_site[s["id"]]["nws"] = nws_gauge(s["nws"])
            except Exception as e:
                errors.append(f"nws {s['nws']}: {e}")

    try:
        guide = lake_guide()
    except Exception as e:
        errors.append(f"lake guide: {e}"); guide = None

    snap = {
        "lake_guide": guide,
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "home": S.HOME,
        "main_stem": [s["id"] for s in S.MAIN_STEM],
        "tributaries": [s["id"] for s in S.TRIBUTARIES],
        "lake": S.LAKE["id"],
        "params": S.PARAMS,
        "sites": by_site,
        "errors": errors,
        "took_s": round(time.time() - t0, 1),
    }
    have_data = sum(1 for s in by_site.values() if s["latest"]) > 5
    if have_data or not state["snapshot"]:
        publish(snap)
    state["errors"] = errors
    log(f"refresh done in {snap['took_s']}s, {len(errors)} errors", *(errors[:3]))


def publish(snap):
    body = json.dumps(snap, separators=(",", ":")).encode()
    with lock:
        state["snapshot"], state["gz"], state["etag"] = body, gzip.compress(body, 6), f'"{hash(body) & 0xffffffff:x}"'
        state["last_ok"] = snap["generated"]
    try:
        os.makedirs(os.path.dirname(CACHE), exist_ok=True)
        with open(CACHE + ".tmp", "wb") as f: f.write(body)
        os.replace(CACHE + ".tmp", CACHE)
    except Exception as e:
        log("cache write failed:", e)


def loop():
    while True:
        try:
            refresh()
        except Exception:
            traceback.print_exc()
        time.sleep(REFRESH_MIN * 60)


TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json"}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def send(self, code, body, ctype, extra=None):
        gz = "gzip" in (self.headers.get("Accept-Encoding") or "") and len(body) > 1024 and ctype.split(";")[0] in ("application/json", "text/html", "text/css", "text/javascript", "image/svg+xml")
        if gz and not isinstance(extra, dict): extra = {}
        if gz:
            body = extra.pop("_gz", None) or gzip.compress(body, 6); extra["Content-Encoding"] = "gzip"
        self.send_response(code)
        self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body)))
        self.send_header("Vary", "Accept-Encoding")
        for k, v in (extra or {}).items():
            if not k.startswith("_"): self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD": self.wfile.write(body)

    def do_HEAD(self): self.do_GET()

    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/api/snapshot":
            with lock: body, gzb, etag = state["snapshot"], state["gz"], state["etag"]
            if not body:
                return self.send(503, b'{"error":"warming up"}', "application/json", {"Retry-After": "20"})
            if self.headers.get("If-None-Match") == etag:
                self.send_response(304); self.send_header("ETag", etag); self.end_headers(); return
            return self.send(200, body, "application/json", {"Cache-Control": "no-cache", "ETag": etag, "_gz": gzb})
        if path == "/healthz":
            ok = bool(state["last_ok"])
            body = json.dumps({"ok": ok, "last_update": state["last_ok"], "errors": state["errors"], "refresh_min": REFRESH_MIN}).encode()
            return self.send(200 if ok else 503, body, "application/json", {"Cache-Control": "no-cache"})
        if path in ("/", ""): path = "/index.html"
        full = os.path.normpath(os.path.join(STATIC, path.lstrip("/")))
        if not full.startswith(STATIC) or not os.path.isfile(full):
            return self.send(404, b"Not found", "text/plain")
        ext = os.path.splitext(full)[1].lower()
        with open(full, "rb") as f: body = f.read()
        cache = "public, max-age=86400" if ext in (".json", ".png", ".svg", ".ico") else "no-cache"
        self.send(200, body, TYPES.get(ext, "application/octet-stream"), {"Cache-Control": cache})


def main():
    if os.path.exists(CACHE):
        try:
            with open(CACHE, "rb") as f: cached = json.loads(f.read())
            publish(cached)
            log("loaded cached snapshot")
        except Exception as e:
            log("cache load failed:", e)
    threading.Thread(target=loop, daemon=True).start()
    threading.Thread(target=stats_loop, daemon=True).start()
    port = int(os.environ.get("PORT", "8080"))
    log(f"Etowah Live on port {port}")
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
