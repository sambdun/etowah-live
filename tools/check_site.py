"""Weekly health check for Etowah Live (run by .github/workflows/weekly-check.yml).

Checks the live site and every government data source the page depends on, then writes docs/status.json
(latest result + history). Exits 1 if anything failed, so GitHub emails the repo owner.
Station ids are read from docs/data.js, so the check follows any station changes.
"""
import json, os, re, sys, time, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://sambdun.github.io/etowah-live/"
USGS = "https://api.waterdata.usgs.gov/ogcapi/v1/collections"
STATUS = os.path.join(ROOT, "docs", "status.json")
UA = "EtowahLive-check/1.0"
NOW = datetime.now(timezone.utc)


def get(url, params=None, accept="application/json", tries=3):
    if params: url += "?" + urllib.parse.urlencode(params, safe=",")
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA, "Accept": accept}), timeout=60) as r:
                return r.read().decode("utf-8", "replace")
        except Exception as e:
            if i == tries - 1: raise RuntimeError(str(e)[:160])
            time.sleep(5 * (i + 1))


src = open(os.path.join(ROOT, "docs", "data.js"), encoding="utf-8").read()
SITES = re.findall(r'd\("(\d{8,15})"', src)
HOME = re.search(r'const HOME = "(\d+)"', src).group(1)
NWS = re.findall(r'nws: "([A-Z0-9]{5})"', src)

checks = []
def check(name, fn):
    try:
        ok, detail = fn()
    except Exception as e:
        ok, detail = False, f"error: {e}"
    checks.append({"name": name, "ok": bool(ok), "detail": detail})
    print(("PASS " if ok else "FAIL ") + name + ": " + detail, flush=True)


def site_page():
    html = get(SITE, accept="text/html")
    files = [f for f in ("data.js", "app.js", "app.css", "basin.json") if get(SITE + f, accept="*/*")]
    ok = "Etowah" in html and len(files) == 4
    return ok, f"page and {len(files)}/4 files load"


def usgs_latest():
    d = json.loads(get(f"{USGS}/latest-continuous/items", {"monitoring_location_id": ",".join("USGS-" + s for s in SITES),
                                                            "f": "json", "limit": 10000, "skipGeometry": "true"}))
    fresh = set()
    for f in d.get("features", []):
        p = f["properties"]
        t = datetime.fromisoformat(p["time"])
        if NOW - t < timedelta(hours=6) and p.get("value") not in (None, ""):
            fresh.add(p["monitoring_location_id"])
    n = len(fresh)
    return n >= max(10, int(len(SITES) * 0.6)), f"{n} of {len(SITES)} gauges reported in the last 6 hours"


def usgs_week():
    d = json.loads(get(f"{USGS}/continuous/items", {"monitoring_location_id": "USGS-" + HOME, "parameter_code": "00060", "time": "P7D",
                                                     "properties": "time,value", "f": "json", "limit": 10000, "skipGeometry": "true"}))
    n = len(d.get("features", []))
    return n >= 300, f"{n} flow readings in 7 days at the home gauge"


def usgs_stats():
    # The page reads its own copy (docs/stats, rebuilt monthly from the USGS statistics service by build_stats.py).
    # Older than 60 days means the monthly rebuild has been failing.
    b = json.loads(get(SITE + "stats/built.json", accept="*/*"))
    month = json.loads(get(SITE + f"stats/{NOW:%m}.json", accept="*/*"))
    age = (time.time() - b["built"]) / 86400
    ok = age < 60 and len(month) >= 15
    return ok, f"{len(month)} gauges with flow statistics on the site, rebuilt {age:.0f} days ago"


def nws():
    good = 0
    for lid in NWS[:3]:
        g = json.loads(get(f"https://api.water.noaa.gov/nwps/v1/gauges/{lid}"))
        fc = json.loads(get(f"https://api.water.noaa.gov/nwps/v1/gauges/{lid}/stageflow/forecast"))
        if (g.get("flood") or {}).get("categories") and "data" in fc: good += 1
    return good == min(3, len(NWS)), f"{good} of {min(3, len(NWS))} sampled NOAA flood gauges answered"


def cwms():
    p = {"name": "Allatoona.Elev-Guide Curve.Inst.1Day.0.Rev-PROJECT", "office": "SAM", "unit": "EN",
         "begin": (NOW - timedelta(days=3)).strftime("%Y-%m-%dT00:00:00Z"), "end": (NOW + timedelta(days=3)).strftime("%Y-%m-%dT00:00:00Z")}
    d = json.loads(get("https://cwms-data.usace.army.mil/cwms-data/timeseries", p, accept="application/json;version=2"))
    n = len([v for v in d.get("values") or [] if v[1] is not None])
    return n > 0, f"Lake Allatoona target curve: {n} daily values"


check("Website", site_page)
check("USGS live readings", usgs_latest)
check("USGS 7-day history", usgs_week)
check("USGS flow statistics", usgs_stats)
check("NOAA flood stages", nws)
check("Army Corps lake target", cwms)

ok = all(c["ok"] for c in checks)
failed = [c["name"] for c in checks if not c["ok"]]
summary = "All checks passed" if ok else "Problem: " + ", ".join(failed)
try:
    old = json.load(open(STATUS, encoding="utf-8"))
except Exception:
    old = {}
history = ([{"checked": NOW.isoformat(timespec="seconds"), "ok": ok, "summary": summary}] + (old.get("history") or []))[:26]
out = {"site": "Etowah Live", "url": SITE, "checked": NOW.isoformat(timespec="seconds"), "ok": ok, "summary": summary,
       "checks": checks, "history": history}
with open(STATUS, "w", encoding="utf-8", newline="\n") as f:
    json.dump(out, f, indent=2); f.write("\n")
print(summary)
sys.exit(0 if ok else 1)
