# Brooke Etowah Water App: progress

Christmas 2026 gift for Brooke (thanks for helping on his own time). A QR code on the framed Etowah basin map
(QGIS map: Documents\Personal\Environmental\Etowah Map\Brooke_Etowah_300dpi.png, framed via Canva) opens a
professional live dashboard of water levels + water quality for the Etowah basin (HUC8 03150104).
Hosted on Railway; tracked in Max Hub (card id `brooke-etowah-water-app`).

## Requirements (Sam, 2026-11-30)
- Cool, professional dashboard; continuously updated from reliable government APIs.
- Not redundant for Brooke (pending: what he already uses / his background).
- Lives on Railway; managed from Max Hub.
- Visual match to the framed map: cream ground, sage-green terrain, navy rivers.

## Data found (2026-11-30)
USGS has 29 active real-time sites in HUC 03150104. Highlights:
- Continuous water quality: 02388975 Etowah R at GA 136 nr Landrum (temp, spec cond, turbidity, flow);
  02389150 Etowah R at GA 9 nr Dawsonville (same); 02388985 Russell Crk nr Dawsonville and 02394682 Richland Crk
  nr Dallas (+ dissolved O2, pH).
- Flow/stage along the main stem: 02389050 (GA 53), 02390050 (Kelly Bridge), 02392000 (Canton), 02394000 (Allatoona
  Dam), 02394670 (GA 61), 02395000 (Kingston), 02395980 (Rome); tributaries Amicalola, Settingdown, Shoal, Little R, etc.
- Lake Allatoona elevation: 02393500.
- Use the new USGS Water Data API (api.waterdata.usgs.gov, OGC) — legacy waterservices.usgs.gov is being retired.
- Other candidate sources: NWS NWPS flood stages/forecasts, USACE Allatoona (CWMS), EPA/USGS Water Quality Portal
  (lab samples), GA EPD 303(d) listings, US Drought Monitor.

## Status — 2026-11-30 (paused, in development)
- Dashboard "Etowah Live" built and working locally: `cd app && python server.py` (PORT env, default 8080), open http://localhost:8080.
- Full data review done. Fixed: duplicate/discontinued sensor streams (newest wins, >6 h hidden as "not reporting"), unconfirmed rain spikes filtered, Lake Allatoona compared with the USACE CWMS guide curve, dam-regulated gauges below Allatoona compared on 24-h mean, neutral DO/pH labels, charts end on latest reading, overview placeholder, Windows cache-write bug.
- Known limits: 02389050 (below GA 53) has no USGS stats; Canton NWS stage differs from USGS by ~0.35 ft.
- Next: create GitHub repo, connect Railway (Railpack, railway.json ready), choose final URL, make QR code for the Canva layout.
