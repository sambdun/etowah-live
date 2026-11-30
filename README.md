# Etowah Live (Brooke Etowah Water App)

A live dashboard of river flow, water quality, rain and Lake Allatoona levels for the Etowah River basin.
A Christmas 2026 gift for Brooke. The QR code on his framed basin map opens it.

## How it works
- `app/server.py` (Python standard library only) pulls fresh data every 10 minutes from:
  - USGS Water Data API: 29 real-time stations in HUC 03150104 (flow, gage height, water temperature,
    conductance, turbidity, dissolved oxygen, pH, rain, lake elevation)
  - USGS daily statistics: what's normal for today's date at each gauge (once a day)
  - NOAA National Water Prediction Service: flood stages and river forecasts
- It serves the page (`app/static/`) and one JSON feed, `/api/snapshot`. `/healthz` reports when data last updated.
- Station list: `app/stations.py`. Map shapes: `app/static/basin.json`, built from Sam's QGIS data by `tools/build_geo.py`.

## Run it locally
    python app/server.py        # then open http://localhost:8080 (first data takes about a minute)

## Deploy (Railway)
Railway builds from this repo and runs `python app/server.py` (see `railway.json`). Optional settings:
- `USGS_API_KEY`: a free api.data.gov key; raises USGS rate limits.
- `REFRESH_MIN`: minutes between refreshes (default 10).
