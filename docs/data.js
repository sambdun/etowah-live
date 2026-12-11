/* Etowah Live data: builds the dashboard snapshot in the browser, straight from the public government APIs
   (USGS Water Data API, USGS daily statistics, NOAA National Water Prediction Service, Army Corps CWMS).
   A port of the original Python server, so the site can be hosted as static files (GitHub Pages).
   Stations: edit STATIONS below. Exposes window.EtowahData.snapshot(). */
(() => {
  const USGS = "https://api.waterdata.usgs.gov/ogcapi/v1/collections";
  const NWPS = "https://api.water.noaa.gov/nwps/v1/gauges";
  const STAT = "https://waterservices.usgs.gov/nwis/stat/";
  const CWMS = "https://cwms-data.usace.army.mil/cwms-data";
  const STALE_HOURS = 6;
  const H = 3600e3;

  // ---- stations (Etowah basin, HUC8 03150104). Main stem upstream to downstream. ----------------------------
  const d = (id, name, place, lat, lon, extra = {}) => Object.assign({ id, name, place, lat, lon }, extra);
  const HOME = "02389150";
  const MAIN_STEM = [
    d("02388975", "Etowah River at GA 136", "near Landrum", 34.40908, -84.01981, { nws: "LANG1", wq: true }),
    d("02389050", "Etowah River below GA 53", "near Dawsonville", 34.37944, -84.06472, { nws: "DWLG1" }),
    d("02389150", "Etowah River at GA 9", "near Dawsonville", 34.35758, -84.11358, { nws: "DWSG1", wq: true }),
    d("02390050", "Etowah River at Kelly Bridge Rd", "near Matt", 34.35256, -84.20622, { nws: "BRTG1" }),
    d("02391860", "Etowah River below I-575", "Canton", 34.25083, -84.46917, { nws: "ECTG1" }),
    d("02392000", "Etowah River at Canton", "Canton", 34.24019, -84.49453, { nws: "CNNG1" }),
    d("02394000", "Etowah River at Allatoona Dam", "above Cartersville", 34.16297, -84.74108, { nws: "ETWG1", regulated: true }),
    d("02394670", "Etowah River at GA 61", "near Cartersville", 34.14272, -84.839, { nws: "CTVG1", regulated: true }),
    d("02395000", "Etowah River near Kingston", "Kingston", 34.20931, -84.97875, { nws: "KGTG1", regulated: true }),
    d("02395980", "Etowah River at GA 1 Loop", "near Rome", 34.23211, -85.11694, { nws: "ROEG1", regulated: true }),
  ];
  const TRIBUTARIES = [
    d("02388985", "Russell Creek", "near Dawsonville", 34.39861, -84.05667, { wq: true, noflow: true }),
    d("02390000", "Amicalola Creek", "near Dawsonville", 34.42628, -84.21253, { nws: "DONG1" }),
    d("02390140", "Settingdown Creek", "near Ball Ground", 34.29317, -84.26356),
    d("02391540", "Sharp Mountain Creek", "below Ball Ground", 34.31089, -84.40347),
    d("02391840", "Hickory Log Creek", "near Canton", 34.26506, -84.4735),
    d("02392360", "Shoal Creek", "near Waleska", 34.26333, -84.59544),
    d("02392780", "Little River", "near Woodstock", 34.1225, -84.50458),
    d("02392975", "Noonday Creek", "near Woodstock", 34.06833, -84.53556),
    d("02393377", "Butler Creek", "near Kennesaw", 34.01731, -84.64311),
    d("02393419", "Allatoona Creek", "near Acworth", 33.99528, -84.69306, { nws: "MAHG1" }),
    d("02394682", "Richland Creek", "near Dallas", 34.07897, -84.85444, { wq: true }),
    d("02394820", "Euharlee Creek", "Rockmart", 33.99747, -85.05369),
    d("02395120", "Two Run Creek", "near Kingston", 34.24278, -84.88972),
  ];
  const LAKE = d("02393500", "Lake Allatoona", "near Cartersville", 34.16381, -84.72772, { nws: "CVLG1" });
  const RAIN_ONLY = [d("343535084043901", "Etowah River at Hightower Church Rd", "near Dahlonega", 34.59306, -84.0775)];
  const ALL = [...MAIN_STEM, ...TRIBUTARIES, LAKE, ...RAIN_ONLY];
  const PARAMS = {
    "00060": { key: "flow", label: "Streamflow", unit: "cfs" },
    "00065": { key: "stage", label: "Gage height", unit: "ft" },
    "00010": { key: "temp", label: "Water temperature", unit: "°C" },
    "00095": { key: "cond", label: "Specific conductance", unit: "µS/cm" },
    "63680": { key: "turb", label: "Turbidity", unit: "FNU" },
    "00300": { key: "do", label: "Dissolved oxygen", unit: "mg/L" },
    "00400": { key: "ph", label: "pH", unit: "" },
    "00045": { key: "rain", label: "Rainfall", unit: "in" },
    "00062": { key: "elev", label: "Lake elevation", unit: "ft" },
  };

  // ---- helpers ---------------------------------------------------------------------------------------------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function get(url, params, { tries = 3, text = false, accept } = {}) {
    if (params) url += (url.includes("?") ? "&" : "?") + new URLSearchParams(params).toString().replace(/%2C/g, ",");
    for (let i = 0; ; i++) {
      try {
        const r = await fetch(url, { headers: { Accept: accept || "application/json" } });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return text ? await r.text() : await r.json();
      } catch (e) {
        if (i >= tries - 1) throw new Error(`${url.slice(0, 120)}: ${e.message}`);
        await sleep(2000 + 3000 * i);
      }
    }
  }
  async function usgsItems(collection, params) {
    let out = [], url = `${USGS}/${collection}/items`, p = Object.assign({}, params, { f: "json", limit: 10000, skipGeometry: "true" });
    while (url) {
      const j = await get(url, p); p = null;
      out = out.concat((j.features || []).map((f) => f.properties));
      url = ((j.links || []).find((l) => l.rel === "next") || {}).href || null;
    }
    return out;
  }
  const ids = (sts) => sts.map((s) => "USGS-" + s.id).join(",");
  const fnum = (v) => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
  const ms = (t) => Date.parse(t);
  const round = (v, n) => { const f = 10 ** n; return Math.round(v * f) / f; };
  const hourOf = (t) => Math.floor(ms(t) / H) * H;

  function easternDate() {  // {y, m, d, iso} for today in US Eastern time
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric" })
      .formatToParts(new Date()).map((x) => [x.type, x.value]));
    const y = +p.year, m = +p.month, dd = +p.day;
    return { y, m, d: dd, iso: `${y}-${String(m).padStart(2, "0")}-${String(dd).padStart(2, "0")}` };
  }

  function hourly(points) {  // [[iso, v]] -> [[epoch_ms, mean]] per hour
    const b = new Map();
    for (const [t, v] of points) { if (v === null) continue; const h = hourOf(t); if (!b.has(h)) b.set(h, []); b.get(h).push(v); }
    return [...b.entries()].sort((a, c) => a[0] - c[0]).map(([h, vs]) => [h, round(vs.reduce((a, c) => a + c, 0) / vs.length, 3)]);
  }

  function rainTotals(points) {
    const now = Date.now(); let t24 = 0, t7 = 0; const hours = new Map();
    for (const [t, v] of points) {
      if (v === null || v < 0) continue;
      const age = now - ms(t);
      if (age <= 24 * H) t24 += v;
      if (age <= 7 * 24 * H) t7 += v;
      const h = hourOf(t); hours.set(h, (hours.get(h) || 0) + v);
    }
    return [round(t24, 2), round(t7, 2), [...hours.entries()].sort((a, c) => a[0] - c[0]).map(([h, v]) => [h, round(v, 2)])];
  }

  // Zero out isolated rain readings (>= 0.10 in in 15 min while no other gauge saw rain within an hour): gauge glitches.
  function filterRainSpikes(series) {
    const wet = {};
    for (const [sid, pts] of Object.entries(series)) for (const [t, v] of pts) if (v && v > 0) (wet[sid] = wet[sid] || []).push(ms(t));
    const removed = {};
    for (const [sid, pts] of Object.entries(series)) {
      const others = Object.entries(wet).filter(([o]) => o !== sid).flatMap(([, ts]) => ts);
      pts.forEach(([t, v], i) => {
        if (v === null || v < 0.10) return;
        const ts = ms(t);
        if (!others.some((o) => Math.abs(o - ts) <= H)) { removed[sid] = round((removed[sid] || 0) + v, 2); pts[i] = [t, 0]; }
      });
    }
    return removed;
  }

  function flowClass(q, st) {  // USGS WaterWatch-style class vs. this date's history
    if (q === null || q === undefined || !st || st.p50 === null) return null;
    let c;
    if (st.p10 !== null && q < st.p10) c = "much-below";
    else if (st.p25 !== null && q < st.p25) c = "below";
    else if (st.p75 === null || q <= st.p75) c = "normal";
    else if (st.p90 === null || q <= st.p90) c = "above";
    else c = "much-above";
    return { class: c, pct_median: st.p50 ? Math.round(100 * q / st.p50) : null };
  }

  // ---- daily flow statistics: ~22 small requests, so cached for the day in this browser ------------------
  const STATS_KEY = "etowah-stats-v1";
  async function loadStats() {
    const today = easternDate();
    try { const c = JSON.parse(localStorage.getItem(STATS_KEY) || "null"); if (c && c.day === today.iso && Object.keys(c.stats).length) return c.stats; } catch (e) {}
    const flowIds = [...MAIN_STEM, ...TRIBUTARIES].filter((s) => !s.noflow).map((s) => s.id);
    const stats = {};
    // First choice: this site's own copy (docs/stats/MM.json, rebuilt monthly by tools/build_stats.py), ~17 KB.
    let built = null;
    try {
      const month = await get(`stats/${String(today.m).padStart(2, "0")}.json`, null, { tries: 2 });
      built = true;
      for (const [sid, days] of Object.entries(month)) if (days[today.d]) stats[sid] = days[today.d];
    } catch (e) {}
    // Fallback: the live USGS statistics service (slow, ~15 s per gauge), only for gauges missing from the copy.
    const missing = built ? [] : flowIds.filter((sid) => !stats[sid]);
    await Promise.all(missing.map(async (sid) => {  // one site per request: a site without stats fails a multi-site request
      let text;
      try { text = await get(STAT, { format: "rdb", sites: sid, statReportType: "daily", statTypeCd: "all", parameterCd: "00060" }, { tries: 2, text: true, accept: "text/plain" }); }
      catch (e) { return; }
      const rows = text.split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.replace(/\r$/, "").split("\t"));
      if (rows.length < 3) return;
      const idx = Object.fromEntries(rows[0].map((h, i) => [h, i]));
      for (const r of rows.slice(2)) {
        if (r.length < rows[0].length || +r[idx.month_nu] !== today.m || +r[idx.day_nu] !== today.d) continue;
        stats[sid] = {
          p10: fnum(r[idx.p10_va]), p25: fnum(r[idx.p25_va]), p50: fnum(r[idx.p50_va]), p75: fnum(r[idx.p75_va]), p90: fnum(r[idx.p90_va]),
          min: fnum(r[idx.min_va]), min_yr: r[idx.min_va_yr], max: fnum(r[idx.max_va]), max_yr: r[idx.max_va_yr],
          mean: fnum(r[idx.mean_va]), begin_yr: r[idx.begin_yr], end_yr: r[idx.end_yr], count: parseInt(r[idx.count_nu] || "0", 10) || 0,
        };
      }
    }));
    if (Object.keys(stats).length) try { localStorage.setItem(STATS_KEY, JSON.stringify({ day: today.iso, stats })); } catch (e) {}
    return stats;
  }

  async function lakeGuide() {  // Corps guide curve (target pool) for Lake Allatoona, last 7 days to 45 days ahead
    const day = (offset) => new Date(Date.now() + offset * 24 * H).toISOString().slice(0, 10) + "T00:00:00Z";
    const j = await get(CWMS + "/timeseries", { name: "Allatoona.Elev-Guide Curve.Inst.1Day.0.Rev-PROJECT", office: "SAM", unit: "EN", begin: day(-8), end: day(45) },
                        { accept: "application/json;version=2" });
    const vals = (j.values || []).filter((v) => v[1] !== null).map((v) => [v[0], round(v[1], 2)]);
    if (!vals.length) return null;
    const now = Date.now();
    const today = vals.reduce((a, v) => (Math.abs(v[0] - now) < Math.abs(a[0] - now) ? v : a));
    return { today: today[1], series: vals };
  }

  async function nwsGauge(lid) {
    // /stageflow/forecast is the forecast alone (~200 bytes when empty); /stageflow adds ~450 KB of observations we don't use.
    const [g, sf] = await Promise.all([get(`${NWPS}/${lid}`), get(`${NWPS}/${lid}/stageflow/forecast`)]);
    const fc = (sf && sf.data) || [];
    const cats = ((g.flood || {}).categories) || {};
    const status = g.status || {};
    const categories = {};
    for (const [k, v] of Object.entries(cats)) if (v && v.stage !== null && v.stage !== undefined && v.stage !== -9999) categories[k] = v.stage;
    return {
      lid, categories,
      observed: status.observed, forecast_status: status.forecast,
      forecast: fc.filter((p) => p.primary !== null && p.primary !== undefined && p.primary !== -999)
        .map((p) => [ms(p.validTime), p.primary, (p.secondary === null || p.secondary === undefined || p.secondary === -999) ? null : (p.secondary || 0) * 1000]),
      forecast_issued: fc.length ? fc[0].generatedTime : null,
    };
  }

  // ---- the snapshot ------------------------------------------------------------------------------------------
  async function snapshot(onPartial) {
    const t0 = Date.now(), errors = [];
    const bySite = {};
    for (const s of ALL) bySite[s.id] = Object.assign({}, s, { latest: {}, series: {} });

    const statsP = loadStats().catch((e) => { errors.push(`stats: ${e.message}`); return {}; });
    const nwsP = Promise.all(ALL.filter((s) => s.nws).map((s) => nwsGauge(s.nws).then((g) => { bySite[s.id].nws = g; })
      .catch((e) => errors.push(`nws ${s.nws}: ${e.message}`))));
    const guideP = lakeGuide().catch((e) => { errors.push(`lake guide: ${e.message}`); return null; });

    // 1) latest readings. A site can have several series per parameter, some discontinued: keep the newest, hide stale.
    const latestP = usgsItems("latest-continuous", { monitoring_location_id: ids(ALL) }).then((rows) => {
      const now = Date.now();
      for (const p of rows) {
        const sid = p.monitoring_location_id.replace("USGS-", ""), meta = PARAMS[p.parameter_code];
        if (!bySite[sid] || !meta || fnum(p.value) === null) continue;
        const cur = bySite[sid].latest[meta.key];
        if (cur && ms(cur.time) >= ms(p.time)) continue;
        bySite[sid].latest[meta.key] = { value: fnum(p.value), time: p.time, provisional: p.approval_status !== "Approved" };
      }
      for (const site of Object.values(bySite))
        for (const [k, v] of Object.entries(site.latest))
          if (now - ms(v.time) > STALE_HOURS * H) { (site.offline = site.offline || {})[k] = v.time; delete site.latest[k]; }
    }).catch((e) => errors.push(`latest: ${e.message}`));

    // 2) seven days of data in a few grouped requests
    const groups = [
      ["flow+stage", [...MAIN_STEM, ...TRIBUTARIES], "00060,00065"],
      ["quality", [...ALL.filter((s) => s.wq), ...MAIN_STEM.filter((s) => ["02390050", "02392000", "02394000"].includes(s.id))], "00010,00095,63680,00300,00400"],
      ["lake", [LAKE], "00062"],
      ["rain", ALL, "00045"],
    ];
    const raw = new Map();
    const seriesP = Promise.all(groups.map(([name, sts, pcodes]) =>
      usgsItems("continuous", { monitoring_location_id: ids(sts), parameter_code: pcodes, time: "P7D", properties: "time,value,monitoring_location_id,parameter_code" })
        .then((rows) => {
          for (const p of rows) {
            const k = p.monitoring_location_id.replace("USGS-", "") + "|" + p.parameter_code;
            if (!raw.has(k)) raw.set(k, []);
            raw.get(k).push([p.time, fnum(p.value)]);
          }
        }).catch((e) => errors.push(`${name}: ${e.message}`))));

    await Promise.all([latestP, seriesP]);
    const rainSeries = {};
    for (const [k, pts] of raw) { const [sid, pc] = k.split("|"); if (pc === "00045" && bySite[sid]) rainSeries[sid] = pts; }
    const suspect = filterRainSpikes(rainSeries);
    for (const [k, pts] of raw) {
      const [sid, pc] = k.split("|");
      if (!bySite[sid] || !PARAMS[pc]) continue;
      pts.sort((a, b) => ms(a[0]) - ms(b[0]));
      const site = bySite[sid], key = PARAMS[pc].key;
      if (pc === "00045") {
        const [t24, t7, hrs] = rainTotals(pts);
        site.rain = { h24: t24, d7: t7, hourly: hrs };
        if (suspect[sid]) site.rain.removed = suspect[sid];
        continue;
      }
      site.series[key] = hourly(pts);
      const lt = site.latest[key];  // end the chart on the exact latest reading, not an hourly average
      if (lt && site.series[key].length) { const t = ms(lt.time); if (t > site.series[key][site.series[key].length - 1][0]) site.series[key].push([t, lt.value]); }
      const vals = pts.map((p) => p[1]).filter((v) => v !== null);
      if (vals.length) {
        const lastT = ms(pts[pts.length - 1][0]), target = lastT - 24 * H;   // 24-hour change
        const prev = pts.reduce((a, p) => (Math.abs(ms(p[0]) - target) < Math.abs(ms(a[0]) - target) ? p : a));
        if (prev[1] !== null && Math.abs(ms(prev[0]) - target) < 2 * H) (site.change24 = site.change24 || {})[key] = round(vals[vals.length - 1] - prev[1], 3);
        (site.range7 = site.range7 || {})[key] = [Math.min(...vals), Math.max(...vals)];
        const day = pts.filter(([t, v]) => v !== null && ms(t) > lastT - 24 * H).map((p) => p[1]);
        if (day.length >= 48) (site.mean24 = site.mean24 || {})[key] = round(day.reduce((a, c) => a + c, 0) / day.length, 2);
      }
    }

    // 3) flow percentiles for today's date
    const stats = await statsP;
    for (const [sid, site] of Object.entries(bySite)) {
      const st = stats[sid];
      if (!st) continue;
      site.stats = st;
      let q = (site.latest.flow || {}).value;
      if (site.regulated && site.mean24 && site.mean24.flow !== undefined) q = site.mean24.flow;  // hydropower swings: compare the day's mean
      site.flow_class = flowClass(q === undefined ? null : q, st);
      if (site.flow_class && site.regulated) site.flow_class.basis = "24h-mean";
    }

    const pack = (guide, partial) => ({
      partial,
      lake_guide: guide,
      generated: new Date().toISOString().replace(/\.\d+Z$/, "+00:00"),
      home: HOME,
      main_stem: MAIN_STEM.map((s) => s.id),
      tributaries: TRIBUTARIES.map((s) => s.id),
      lake: LAKE.id,
      params: PARAMS,
      sites: partial ? Object.fromEntries(Object.entries(bySite).map(([k, v]) => [k, Object.assign({}, v)])) : bySite,
      errors: errors.slice(),
      took_s: round((Date.now() - t0) / 1000, 1),
    });
    // USGS readings are ready: let the page draw them now, then add NOAA flood data and the Corps lake target.
    if (onPartial) try { onPartial(pack(null, true)); } catch (e) {}
    await nwsP;
    return pack(await guideP, false);
  }

  window.EtowahData = { snapshot };
})();
