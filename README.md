# Etowah Live

A live dashboard of water levels and water quality for the Etowah River basin in north Georgia (HUC8 03150104).

**Live site:** https://sambdun.github.io/etowah-live/

The site is plain static files in `docs/`, served free by GitHub Pages. There is no server: each visitor's browser pulls
the latest readings directly from public government APIs:

- USGS Water Data API (api.waterdata.usgs.gov): latest readings and 7 days of 15-minute data
- USGS daily statistics (waterservices.usgs.gov/nwis/stat): flow percentiles for today's date (cached for the day)
- NOAA National Water Prediction Service (api.water.noaa.gov/nwps): flood stages and forecasts
- US Army Corps of Engineers CWMS (cwms-data.usace.army.mil): Lake Allatoona guide curve

## Updating

- Stations and data logic: `docs/data.js` (station list at the top).
- Page and charts: `docs/index.html`, `docs/app.js`, `docs/app.css`. Basin map shapes: `docs/basin.json` (`tools/build_geo.py`).
- Push to `main` and GitHub Pages republishes in a minute or two. The address never changes.

To preview locally: `cd docs && python -m http.server 8080`, then open http://localhost:8080.

`app/` holds the original Python server version (same dashboard, server-side data); it is not used by the live site.
