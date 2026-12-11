"""Builds docs/stats/01.json ... 12.json: USGS daily flow statistics (normal range for each calendar day).

The live USGS statistics service takes ~15 s per gauge, and the numbers only change once a year, so the page
reads these static files instead (falling back to the live service if a file is missing). Run by the weekly
GitHub Action, which skips the rebuild unless the files are more than 30 days old.
"""
import concurrent.futures as cf, json, os, re, sys, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "stats")
STAT = "https://waterservices.usgs.gov/nwis/stat/"

if "--if-old" in sys.argv:
    try:
        built = json.load(open(os.path.join(OUT, "built.json")))["built"]
        if time.time() - built < 30 * 86400:
            print("stats are recent, skipping"); sys.exit(0)
    except Exception:
        pass

src = open(os.path.join(ROOT, "docs", "data.js"), encoding="utf-8").read()
sites = [m.group(1) for m in re.finditer(r'd\("(\d{8,15})"[^\n]*', src) if "noflow: true" not in m.group(0)]


def num(v):
    try: return float(v) if v not in ("", None) else None
    except ValueError: return None


def fetch(sid):
    url = STAT + "?" + urllib.parse.urlencode({"format": "rdb", "sites": sid, "statReportType": "daily", "statTypeCd": "all", "parameterCd": "00060"})
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "EtowahLive-stats/1.0"}), timeout=120) as r:
                text = r.read().decode("utf-8", "replace")
            break
        except Exception as e:
            if "404" in str(e) or i == 2: return sid, None   # no flow statistics for this site
            time.sleep(10)
    rows = [l.rstrip("\r").split("\t") for l in text.split("\n") if l and not l.startswith("#")]
    if len(rows) < 3: return sid, None
    idx = {h: i for i, h in enumerate(rows[0])}
    days = {}
    for r in rows[2:]:
        if len(r) < len(rows[0]): continue
        days[(int(r[idx["month_nu"]]), int(r[idx["day_nu"]]))] = {
            "p10": num(r[idx["p10_va"]]), "p25": num(r[idx["p25_va"]]), "p50": num(r[idx["p50_va"]]), "p75": num(r[idx["p75_va"]]),
            "p90": num(r[idx["p90_va"]]), "min": num(r[idx["min_va"]]), "min_yr": r[idx["min_va_yr"]], "max": num(r[idx["max_va"]]),
            "max_yr": r[idx["max_va_yr"]], "mean": num(r[idx["mean_va"]]), "begin_yr": r[idx["begin_yr"]], "end_yr": r[idx["end_yr"]],
            "count": int(r[idx["count_nu"]] or 0)}
    return sid, days


with cf.ThreadPoolExecutor(8) as ex:
    results = dict(ex.map(fetch, sites))
good = {s: d for s, d in results.items() if d}
print(f"{len(good)} of {len(sites)} sites have flow statistics")
if len(good) < 10:
    print("too few sites answered; keeping the old files"); sys.exit(1)

os.makedirs(OUT, exist_ok=True)
for m in range(1, 13):
    month = {s: {str(d): v for (mm, d), v in days.items() if mm == m} for s, days in good.items()}
    with open(os.path.join(OUT, f"{m:02d}.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(month, f, separators=(",", ":"))
with open(os.path.join(OUT, "built.json"), "w", encoding="utf-8", newline="\n") as f:
    json.dump({"built": int(time.time()), "sites": sorted(good)}, f)
print("wrote docs/stats/01.json .. 12.json")
