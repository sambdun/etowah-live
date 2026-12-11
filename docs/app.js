/* Etowah Live: renders the snapshot built by data.js. Plain JS, no libraries. */
(() => {
  "use strict";
  const TZ = "America/New_York";
  const CLASS = {
    "much-below": "Much below normal", below: "Below normal", normal: "Normal",
    above: "Above normal", "much-above": "Much above normal",
  };
  const CITIES = [["Dawsonville", 34.421, -84.119], ["Canton", 34.237, -84.491], ["Cartersville", 34.165, -84.8], ["Rome", 34.257, -85.165], ["Acworth", 34.066, -84.678], ["Dallas", 33.924, -84.841]];
  const ICON = {
    good: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M4.6 8.2l2.2 2.2 4.6-4.8" fill="none" stroke="var(--surface)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    warn: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5l7 12.5H1z" fill="currentColor"/><path d="M8 6v3.6" stroke="var(--surface)" stroke-width="1.8" stroke-linecap="round"/><circle cx="8" cy="11.8" r="1" fill="var(--surface)"/></svg>',
    none: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  };
  ICON.serious = ICON.warn; ICON.critical = ICON.warn;

  let snap = null, geo = null, selected = null, rainMode = "h24";
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- formatting ---------- */
  const fmt = (v, d) => v == null || isNaN(v) ? "—" : Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const fFlow = (v) => v == null ? "—" : v === 0 ? "0" : v >= 100 ? fmt(Math.round(v), 0) : v >= 10 ? fmt(v, 1) : fmt(v, 2);
  const fTime = (t) => new Date(t).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
  const fDay = (t) => new Date(t).toLocaleDateString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });
  const fDateLong = (t) => new Date(t).toLocaleDateString("en-US", { timeZone: TZ, month: "long", day: "numeric" });
  const cToF = (c) => c * 9 / 5 + 32;
  const val = (s, k) => s && s.latest && s.latest[k] ? s.latest[k].value : null;

  function turbStatus(v) {
    if (v == null) return null;
    if (v < 10) return ["good", "Clear"];
    if (v < 50) return ["warn", "Slightly turbid"];
    if (v < 150) return ["serious", "Turbid"];
    return ["critical", "Very turbid"];
  }
  function doStatus(v) {
    if (v == null) return null;
    if (v < 4) return ["critical", "Very low for fish"];
    if (v < 5) return ["serious", "Low for fish"];
    return ["good", "Good for aquatic life"];
  }
  function phStatus(v) { return v == null ? null : v >= 6 && v <= 8.5 ? ["good", "Typical range (6.0–8.5)"] : ["serious", "Outside typical range (6.0–8.5)"]; }
  function floodStatus(site) {
    const o = site.nws && site.nws.observed; if (!o) return null;
    const c = o.floodCategory;
    if (c === "no_flooding") return ["good", "No flooding"];
    if (c === "action") return ["warn", "Action stage"];
    if (c === "minor") return ["serious", "Minor flooding"];
    if (c === "moderate") return ["critical", "Moderate flooding"];
    if (c === "major") return ["critical", "Major flooding"];
    return ["none", "Flood status not available"];
  }
  const statusHTML = (st) => st ? `<span class="status st-${st[0]}">${ICON[st[0]]}${esc(st[1])}</span>` : "";
  const REG = "Below Allatoona Dam, flow mostly follows Corps of Engineers releases, not rainfall.";
  const chip = (fc, s) => s && s.regulated && fc ? `<span class="chip q-${fc.class}" title="${REG}">${CLASS[fc.class]} · dam-regulated</span>` : fc ? `<span class="chip q-${fc.class}">${CLASS[fc.class]}</span>` : `<span class="chip q-none">No history for today</span>`;
  const qcls = (s) => s.flow_class ? "q-" + s.flow_class.class : "q-none";
  const times = (pm) => pm == null ? "" : pm >= 200 ? `${fmt(pm / 100, 1)}× normal` : `${pm}% of normal`;

  /* ---------- sparkline ---------- */
  function spark(series, { w = 120, h = 30, refs = [] } = {}) {
    if (!series || series.length < 2) return `<svg class="spark" viewBox="0 0 ${w} ${h}"></svg>`;
    const xs = series.map((p) => p[0]), ys = series.map((p) => p[1]).concat(refs);
    const x0 = xs[0], x1 = xs[xs.length - 1], lo = Math.min(...ys), hi = Math.max(...ys), pad = (hi - lo) * 0.08 || 1;
    const X = (x) => 2 + (w - 6) * (x - x0) / (x1 - x0 || 1), Y = (y) => h - 3 - (h - 6) * (y - lo + pad) / (hi - lo + 2 * pad);
    const d = series.map((p, i) => (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1)).join("");
    const last = series[series.length - 1];
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path class="a" d="${d}L${X(x1).toFixed(1)} ${h}L${X(x0).toFixed(1)} ${h}Z"/><path class="l" d="${d}" vector-effect="non-scaling-stroke"/><circle cx="${X(last[0]).toFixed(1)}" cy="${Y(last[1]).toFixed(1)}" r="2.4"/></svg>`;
  }

  /* ---------- main chart ---------- */
  function chart(el, { series, forecast = [], band, median, refs = [], guide = [], unit, label, f = fFlow }) {
    const W = 560, H = 230, m = { l: 46, r: 16, t: 14, b: 26 };
    if (!series || series.length < 2) { el.innerHTML = `<p class="empty">No recent ${esc(label.toLowerCase())} readings.</p>`; return; }
    const all = series.concat(forecast);
    const x0 = series[0][0], x1 = Math.max(all[all.length - 1][0], guide.length ? guide[guide.length - 1][0] : 0, Date.now());
    let ys = all.concat(guide).map((p) => p[1]).concat(refs.map((r) => r.v));
    if (band) ys = ys.concat([band[0], band[1]]);
    if (median != null) ys.push(median);
    let lo = Math.min(...ys), hi = Math.max(...ys);
    const zeroBased = unit === "cfs";
    if (zeroBased) lo = 0;
    const pad = (hi - lo) * 0.1 || 1; hi += pad; if (!zeroBased) lo -= pad;
    const X = (x) => m.l + (W - m.l - m.r) * (x - x0) / (x1 - x0), Y = (y) => H - m.b - (H - m.t - m.b) * (y - lo) / (hi - lo);
    const ticks = niceTicks(lo, hi, 4);
    let g = "";
    for (const t of ticks) g += `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}"/><text class="axis" x="${m.l - 6}" y="${Y(t) + 4}" text-anchor="end">${esc(f(t))}</text>`;
    // day ticks at local midnight
    const days = []; let d = new Date(x0); d.setHours(24, 0, 0, 0);
    for (; d.getTime() <= x1; d.setDate(d.getDate() + 1)) days.push(d.getTime());
    const every = days.length > 8 ? 2 : 1;
    days.forEach((t, i) => { if (i % every === 0) g += `<text class="axis" x="${X(t)}" y="${H - 8}" text-anchor="middle">${esc(new Date(t).toLocaleDateString("en-US", { timeZone: TZ, weekday: "short", day: "numeric" }))}</text>`; });
    if (band) g += `<rect class="band" x="${m.l}" width="${W - m.l - m.r}" y="${Y(band[1])}" height="${Math.max(1, Y(band[0]) - Y(band[1]))}"/>`;
    if (median != null) g += `<line class="med" x1="${m.l}" x2="${W - m.r}" y1="${Y(median)}" y2="${Y(median)}"/>`;
    for (const r of refs) g += `<line class="ref" x1="${m.l}" x2="${W - m.r}" y1="${Y(r.v)}" y2="${Y(r.v)}"/><text class="reflbl" x="${W - m.r - 2}" y="${Y(r.v) - 4}" text-anchor="end">${esc(r.label)}</text>`;
    if (guide.length) g += `<path class="med" fill="none" d="${guide.map((p, i) => (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1)).join("")}"/><text class="reflbl" x="${X(guide[guide.length - 1][0]) - 2}" y="${Y(guide[guide.length - 1][1]) - 6}" text-anchor="end">Corps target</text><line class="now" x1="${X(Date.now())}" x2="${X(Date.now())}" y1="${m.t}" y2="${H - m.b}"/>`;
    const path = series.map((p, i) => (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1)).join("");
    g += `<path class="area" d="${path}L${X(series[series.length - 1][0]).toFixed(1)} ${Y(lo)}L${X(x0)} ${Y(lo)}Z"/>`;
    g += `<path class="line" d="${path}"/>`;
    if (forecast.length) {
      const last = series[series.length - 1];
      g += `<path class="fc" d="M${X(last[0]).toFixed(1)} ${Y(last[1]).toFixed(1)}` + forecast.map((p) => "L" + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1)).join("") + `"/>`;
      g += `<line class="now" x1="${X(Date.now())}" x2="${X(Date.now())}" y1="${m.t}" y2="${H - m.b}"/>`;
    }
    const last = series[series.length - 1];
    g += `<circle class="end" cx="${X(last[0])}" cy="${Y(last[1])}" r="4.5"/>`;
    g += `<line class="xh" id="xh" y1="${m.t}" y2="${H - m.b}" visibility="hidden"/><circle class="xd" id="xd" r="4" visibility="hidden"/>`;
    g += `<rect x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent" id="hit"/>`;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)} over the last 7 days">${g}</svg><div class="tip" hidden></div>`;
    const svg = el.querySelector("svg"), tip = el.querySelector(".tip"), xh = svg.querySelector("#xh"), xd = svg.querySelector("#xd");
    const pts = series.map((p) => [...p, false]).concat(forecast.map((p) => [...p, true]));
    const move = (ev) => {
      const r = svg.getBoundingClientRect(), sx = (ev.clientX - r.left) * W / r.width;
      const t = x0 + (sx - m.l) / (W - m.l - m.r) * (x1 - x0);
      let best = pts[0]; for (const p of pts) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
      const cx = X(best[0]), cy = Y(best[1]);
      xh.setAttribute("x1", cx); xh.setAttribute("x2", cx); xh.setAttribute("visibility", "visible");
      xd.setAttribute("cx", cx); xd.setAttribute("cy", cy); xd.setAttribute("visibility", "visible");
      tip.hidden = false;
      tip.innerHTML = `<b>${esc(f(best[1]))} ${esc(unit)}</b>${esc(fDay(best[0]))}, ${esc(fTime(best[0]))}${best[2] ? " · NWS forecast" : best === pts[series.length - 1] ? " · latest" : " · hourly average"}`;
      const px = cx * r.width / W, py = cy * r.height / H;
      tip.style.left = Math.min(Math.max(px - 70, 0), r.width - 160) + "px"; tip.style.top = Math.max(py - 58, 0) + "px";
    };
    const leave = () => { tip.hidden = true; xh.setAttribute("visibility", "hidden"); xd.setAttribute("visibility", "hidden"); };
    svg.addEventListener("pointermove", move); svg.addEventListener("pointerleave", leave);
  }
  function niceTicks(lo, hi, n) {
    const span = hi - lo, step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => span / s <= n) || 10 * mag;
    const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
    return out;
  }

  /* ---------- map ---------- */
  const K = Math.cos(34.24 * Math.PI / 180);
  let proj = null;
  function drawMap() {
    if (!geo || !snap) return;
    const [minX, minY, maxX, maxY] = geo.bbox, W = 1000, pad = 16;
    const sx = (W - 2 * pad) / ((maxX - minX) * K), H = Math.round((maxY - minY) * sx + 2 * pad);
    proj = (lon, lat) => [pad + (lon - minX) * K * sx, pad + (maxY - lat) * sx];
    const P = (pts) => pts.map((p, i) => (i ? "L" : "M") + proj(p[0], p[1]).map((v) => v.toFixed(1)).join(" ")).join("");
    let s = "";
    s += geo.basin.map((r) => `<path class="basin" d="${P(r)}Z"/>`).join("");
    for (const r of geo.rivers) if (!r.main) s += `<path class="riv" stroke-width="${r.lines.length > 20 ? 1.3 : 0.8}" d="${r.lines.map(P).join("")}"/>`;
    for (const r of geo.rivers) if (r.main) s += `<path class="riv main" d="${r.lines.map(P).join("")}"/>`;
    s += (geo.lakes || []).map((l) => `<path class="lake" d="${l.map((r) => P(r) + "Z").join("")}"/>`).join("");
    for (const [n, lat, lon] of CITIES) { const [x, y] = proj(lon, lat); s += `<text class="city" x="${x.toFixed(0)}" y="${y.toFixed(0)}" text-anchor="middle">${esc(n)}</text>`; }
    const order = [...snap.tributaries, snap.lake, ...snap.main_stem];
    for (const id of order) {
      const st = snap.sites[id]; if (!st) continue;
      const [x, y] = proj(st.lon, st.lat), wq = st.wq, lake = id === snap.lake, r = snap.main_stem.includes(id) ? 7.5 : 6;
      const fill = lake ? "var(--river)" : `var(--q)`;
      const shape = wq ? `<rect class="dot" x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" rx="2" fill="${fill}"/>` : lake ? `<path class="dot" d="M${x} ${y - r - 1}L${x + r + 1} ${y}L${x} ${y + r + 1}L${x - r - 1} ${y}Z" fill="${fill}"/>` : `<circle class="dot" cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
      s += `<g class="stn ${lake ? "" : qcls(st)}${id === selected ? " sel" : ""}" data-id="${id}" tabindex="0" role="button" aria-label="${esc(st.name)}"><circle class="hit" cx="${x}" cy="${y}" r="16"/>${id === selected ? `<circle class="ring" cx="${x}" cy="${y}" r="${r + 5}"/>` : ""}${shape}</g>`;
    }
    const sel = snap.sites[selected];
    if (sel) { const [x, y] = proj(sel.lon, sel.lat); s += `<text class="lbl" x="${x}" y="${y - 16}" text-anchor="middle">${esc(sel.name.replace("Etowah River ", ""))}</text>`; }
    const svg = $("#map"); svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.innerHTML = s;
    $("#mapLegend").innerHTML = Object.entries(CLASS).map(([k, v]) => `<span><i class="sw q-${k}" style="background:var(--q)"></i>${v}</span>`).join("") +
      `<span><i class="sw sq" style="background:var(--faint)"></i>Water-quality station</span><span><i class="sw sq" style="background:var(--river);transform:rotate(45deg) scale(.85)"></i>Lake level</span>`;
  }
  function mapEvents() {
    const svg = $("#map"), tip = $("#mapTip");
    const at = (e) => e.target.closest && e.target.closest(".stn");
    svg.addEventListener("click", (e) => { const g = at(e); if (g) select(g.dataset.id, true); });
    svg.addEventListener("keydown", (e) => { const g = at(e); if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); select(g.dataset.id, true); } });
    svg.addEventListener("pointermove", (e) => {
      const g = at(e); if (!g) { tip.hidden = true; return; }
      const st = snap.sites[g.dataset.id], q = val(st, "flow"), el = val(st, "elev"), gh = val(st, "stage");
      const line = q != null ? `${fFlow(q)} cfs${st.flow_class ? " · " + CLASS[st.flow_class.class] : ""}` : el != null ? `${fmt(el, 2)} ft elevation` : gh != null ? `Gage height ${fmt(gh, 2)} ft` : "No current reading";
      tip.innerHTML = `<b>${esc(st.name)}</b>${esc(st.place)}<br>${esc(line)}`;
      const r = svg.parentElement.getBoundingClientRect();
      tip.style.left = Math.min(e.clientX - r.left + 12, r.width - 200) + "px"; tip.style.top = (e.clientY - r.top + 12) + "px"; tip.hidden = false;
    });
    svg.addEventListener("pointerleave", () => { tip.hidden = true; });
  }

  /* ---------- detail panel ---------- */
  function tile(k, v, unit, sub, series, st) {
    return `<div class="tile"><span class="k">${esc(k)}</span><span class="v">${v}<small>${esc(unit)}</small></span>${st ? statusHTML(st) : ""}${sub ? `<span class="s">${sub}</span>` : ""}${series ? spark(series) : ""}</div>`;
  }
  function readingTiles(s) {
    const t = [], L = s.latest, S = s.series;
    if (L.stage && L.flow) t.push(tile("Gage height", fmt(L.stage.value, 2), "ft", s.change24 && s.change24.stage != null ? `${s.change24.stage >= 0 ? "+" : ""}${fmt(s.change24.stage, 2)} ft in 24 h` : "", S.stage));
    if (L.turb) t.push(tile("Turbidity", fFlow(L.turb.value), "FNU", s.range7 && s.range7.turb ? `7-day range ${fFlow(s.range7.turb[0])}–${fFlow(s.range7.turb[1])}` : "", S.turb, turbStatus(L.turb.value)));
    if (L.temp) t.push(tile("Water temp", fmt(cToF(L.temp.value), 1), "°F", `${fmt(L.temp.value, 1)} °C`, S.temp));
    if (L.cond) t.push(tile("Conductance", fmt(L.cond.value, 0), "µS/cm", "Specific conductance at 25 °C", S.cond));
    if (L.do) t.push(tile("Dissolved O₂", fmt(L.do.value, 1), "mg/L", "", S.do, doStatus(L.do.value)));
    if (L.ph) t.push(tile("pH", fmt(L.ph.value, 1), "", "", S.ph, phStatus(L.ph.value)));
    if (s.rain) t.push(tile("Rain, 24 h", fmt(s.rain.h24, 2), "in", `${fmt(s.rain.d7, 2)} in over 7 days`, null));
    return t.join("");
  }
  function renderDetail() {
    const s = snap.sites[selected], el = $("#detail"); if (!s) return;
    const L = s.latest, isLake = selected === snap.lake;
    const usgs = `https://waterdata.usgs.gov/monitoring-location/USGS-${s.id}/`;
    const nws = s.nws ? `https://water.noaa.gov/gauges/${s.nws.lid.toLowerCase()}` : null;
    let h = `<div class="d-head"><div><h2>${esc(s.name)}</h2><p>${esc(s.place)} · <span class="mono">USGS ${esc(s.id)}</span></p></div>
      <div class="d-links"><a href="${usgs}" target="_blank" rel="noopener">USGS page</a>${nws ? `<a href="${nws}" target="_blank" rel="noopener">NWS forecast</a>` : ""}</div></div>`;
    if (L.flow) {
      const st = s.stats, fc = s.flow_class, ch = s.change24 && s.change24.flow;
      h += `<div class="d-big"><span class="v">${fFlow(L.flow.value)}</span><span class="u">cfs</span>${chip(fc, s)}${statusHTML(floodStatus(s))}</div>`;
      if (s.regulated) h += `<p class="d-note">${REG}${s.mean24 && s.mean24.flow != null ? ` The comparison below uses the 24-hour average, <b>${fFlow(s.mean24.flow)} cfs</b>, because releases make the flow swing through the day.` : ""}</p>`;
      if (st && st.p50) {
        h += `<p class="d-note"><b>${esc(times(fc && fc.pct_median))}</b> for ${esc(fDateLong(L.flow.time))}. Typical flow for this date is ${fFlow(st.p25)}–${fFlow(st.p75)} cfs (median ${fFlow(st.p50)}), from ${st.count} years of record since ${esc(st.begin_yr)}. Highest on this date: ${fFlow(st.max)} cfs in ${esc(st.max_yr)}.</p>`;
      }
      h += `<p class="d-note">Reading at ${esc(fTime(L.flow.time))}${ch != null ? ` · ${ch >= 0 ? "up" : "down"} ${Math.abs(ch) >= 10 ? fmt(Math.round(Math.abs(ch)), 0) : fFlow(Math.abs(ch))} cfs from 24 hours earlier` : ""}${L.flow.provisional ? " · provisional" : ""}</p>`;
      h += `<div class="chart" id="dChart"></div><div class="chart-key"><span><i></i>Observed flow</span>${st && st.p25 != null ? `<span><i class="band"></i>Normal range for this date</span><span><i class="med"></i>Median</span>` : ""}${s.nws && s.nws.forecast.length ? `<span><i class="fc"></i>NWS forecast</span>` : ""}</div>`;
    } else if (isLake && L.elev) {
      const e = L.elev.value;
      h += `<div class="d-big"><span class="v">${fmt(e, 2)}</span><span class="u">ft above sea level</span></div>`;
      h += `<p class="d-note">${lakeVsGuide(e)} Summer full pool is 840 ft; winter pool is 823 ft. Reading at ${esc(fTime(L.elev.time))}.</p>`;
      h += `<div class="chart" id="dChart"></div>`;
    } else if (L.stage) {
      h += `<div class="d-big"><span class="v">${fmt(L.stage.value, 2)}</span><span class="u">ft gage height</span></div><p class="d-note">This station measures water level and quality but not flow. Reading at ${esc(fTime(L.stage.time))}.</p><div class="chart" id="dChart"></div>`;
    } else {
      h += `<p class="empty">This station isn't reporting right now. USGS stations go offline for maintenance or equipment trouble; check back later.</p>`;
    }
    if (s.offline) h += `<p class="d-note">Not reporting: ${Object.entries(s.offline).map(([k, t]) => `${esc(({ temp: "water temperature", turb: "turbidity", cond: "conductance", do: "dissolved oxygen", ph: "pH", rain: "rain gauge", flow: "flow", stage: "gage height", elev: "lake level" })[k] || k)} (last reading ${esc(new Date(t).toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric", year: "numeric" }))})`).join(", ")}.</p>`;
    const tiles = readingTiles(s); if (tiles) h += `<p class="sec-k">Latest readings</p><div class="tiles">${tiles}</div>`;
    const cats = s.nws && s.nws.categories;
    if (cats && Object.keys(cats).length) {
      const gh = L.stage ? `Gage height now ${fmt(L.stage.value, 2)} ft.` : "";
      h += `<p class="sec-k">NWS flood stages</p><div class="floods">${["action", "minor", "moderate", "major"].filter((k) => cats[k] != null).map((k) => `<div class="${k}"><b>${fmt(cats[k], 0)} ft</b>${k[0].toUpperCase() + k.slice(1)}</div>`).join("")}</div><p class="d-note">${gh}${forecastSentence(s)}</p>`;
    }
    el.innerHTML = h;
    const c = $("#dChart");
    if (c && L.flow) {
      const fc = (s.nws && s.nws.forecast || []).filter((p) => p[2] != null).map((p) => [p[0], p[2]]);
      chart(c, { series: s.series.flow, forecast: fc, band: s.stats && s.stats.p25 != null && s.stats.p75 != null ? [s.stats.p25, s.stats.p75] : null, median: s.stats && s.stats.p50, unit: "cfs", label: "Streamflow" });
    } else if (c && isLake) {
      const gs = snap.lake_guide ? snap.lake_guide.series.filter((p) => p[0] >= s.series.elev[0][0] && p[0] <= Date.now() + 14 * 864e5) : [];
      chart(c, { series: s.series.elev, forecast: [], guide: gs, unit: "ft", label: "Lake elevation", f: (v) => fmt(v, 1) });
    } else if (c) {
      chart(c, { series: s.series.stage, unit: "ft", label: "Gage height", f: (v) => fmt(v, 1) });
    }
  }
  function lakeVsGuide(e) {
    const g = snap.lake_guide && snap.lake_guide.today;
    if (g == null) return `<b>${fmt(840 - e, 1)} ft below summer full pool.</b>`;
    const d = e - g, near = Math.abs(d) < 0.3;
    return `<b>${near ? "On target" : fmt(Math.abs(d), 1) + " ft " + (d > 0 ? "above" : "below") + " the Corps' target"}</b> for today (${fmt(g, 1)} ft guide curve).`;
  }
  function forecastSentence(s) {
    const f = s.nws && s.nws.forecast; if (!f || !f.length) return "";
    let peak = f[0]; for (const p of f) if (p[1] > peak[1]) peak = p;
    const end = f[f.length - 1], obs = val(s, "stage");
    const rising = obs != null && peak[1] > obs + 0.2;
    return ` NWS forecast: ${rising ? `rising to ${fmt(peak[1], 1)} ft ${fDay(peak[0])}` : `${fmt(end[1], 1)} ft by ${fDay(end[0])}`}${s.nws.forecast_issued ? ` (issued ${fTime(s.nws.forecast_issued)})` : ""}.`;
  }

  /* ---------- tables ---------- */
  function rows(ids, withNws) {
    return ids.map((id, i) => {
      const s = snap.sites[id]; if (!s) return "";
      const q = val(s, "flow"), ch = s.change24 && s.change24.flow, gh = val(s, "stage"), fs = floodStatus(s);
      const minor = s.nws && s.nws.categories && s.nws.categories.minor;
      return `<tr data-id="${id}" class="${id === selected ? "sel" : ""}" tabindex="0">
        ${withNws ? `<td class="order hide-sm">${String(i + 1).padStart(2, "0")}</td>` : ""}
        <td class="nm"><b>${esc(s.name.replace("Etowah River ", "").replace(/^at |^near |^below /, (m) => m[0].toUpperCase() + m.slice(1)))}</b><small>${esc(s.place)}</small></td>
        <td class="r"><span class="bigv">${fFlow(q)}</span> <small class="delta">cfs</small></td>
        <td>${q != null ? chip(s.flow_class, s) : ""} <span class="delta">${s.flow_class ? esc(times(s.flow_class.pct_median)) : ""}</span></td>
        <td class="r delta hide-sm">${ch != null ? (ch >= 0 ? "▲ " : "▼ ") + fFlow(Math.abs(ch)) : "—"}</td>
        <td class="r hide-sm">${gh != null ? fmt(gh, 2) + " ft" : "—"}${minor ? `<br><small class="delta">flood ${fmt(minor, 0)} ft</small>` : ""}</td>
        ${withNws ? `<td class="hide-sm">${fs ? statusHTML(fs) : '<span class="delta">—</span>'}</td>` : ""}
        <td class="sp">${spark(s.series.flow || s.series.stage)}</td></tr>`;
    }).join("");
  }
  function renderTables() {
    const head = (nws) => `<thead><tr>${nws ? '<th class="hide-sm">#</th>' : ""}<th>Station</th><th class="r">Flow</th><th>Compared with normal</th><th class="r hide-sm">24 h</th><th class="r hide-sm">Gage height</th>${nws ? '<th class="hide-sm">NWS flood status</th>' : ""}<th>7 days</th></tr></thead>`;
    $("#riverTable").innerHTML = head(true) + `<tbody>${rows(snap.main_stem, true)}</tbody>`;
    $("#tribTable").innerHTML = head(false) + `<tbody>${rows(snap.tributaries.filter((id) => val(snap.sites[id], "flow") != null), false)}</tbody>`;
  }
  function tableEvents(sel) {
    const t = $(sel);
    t.addEventListener("click", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr) select(tr.dataset.id, true, true); });
    t.addEventListener("keydown", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr && e.key === "Enter") select(tr.dataset.id, true, true); });
  }

  /* ---------- water quality, lake, rain ---------- */
  function renderWQ() {
    const ids = Object.keys(snap.sites).filter((id) => snap.sites[id].wq);
    ids.sort((a, b) => a.localeCompare(b));
    $("#wq").innerHTML = ids.map((id) => {
      const s = snap.sites[id], L = s.latest, S = s.series, t = [];
      if (L.turb) t.push(tile("Turbidity", fFlow(L.turb.value), "FNU", "", S.turb, turbStatus(L.turb.value)));
      if (L.temp) t.push(tile("Water temp", fmt(cToF(L.temp.value), 1), "°F", `${fmt(L.temp.value, 1)} °C`, S.temp));
      if (L.cond) t.push(tile("Conductance", fmt(L.cond.value, 0), "µS/cm", "", S.cond));
      if (L.do) t.push(tile("Dissolved O₂", fmt(L.do.value, 1), "mg/L", "", S.do, doStatus(L.do.value)));
      if (L.ph) t.push(tile("pH", fmt(L.ph.value, 1), "", "", S.ph, phStatus(L.ph.value)));
      const when = L.turb || L.temp || L.cond;
      return `<article class="card wq-card" data-id="${id}" tabindex="0"><h3>${esc(s.name)}<small>${esc(s.place)}${when ? " · " + esc(fTime(when.time)) : ""}</small></h3>${t.length ? `<div class="tiles">${t.join("")}</div>` : '<p class="empty">Sensors offline right now.</p>'}</article>`;
    }).join("");
  }
  function renderLake() {
    const s = snap.sites[snap.lake], e = val(s, "elev");
    if (e == null) { $("#lake").innerHTML = '<p class="empty">Lake level not reporting right now.</p>'; return; }
    const ch = s.change24 && s.change24.elev;
    $("#lake").innerHTML = `<div class="lake-v"><span class="v">${fmt(e, 2)}<small> ft</small></span></div>
      <p class="d-note">${lakeVsGuide(e)}${ch != null ? ` · ${ch >= 0 ? "up" : "down"} ${fmt(Math.abs(ch), 2)} ft in 24 h` : ""}</p>
      ${spark(s.series.elev, { w: 300, h: 46 })}
      <p class="d-note" style="margin-top:6px">The Corps lowers the lake each fall toward 823 ft winter pool and refills it to 840 ft by summer. The target for each day is its guide curve.</p>`;
    $("#lake").onclick = () => select(snap.lake, true);
  }
  function renderRain() {
    const list = Object.values(snap.sites).filter((s) => s.rain).map((s) => ({ s, v: s.rain[rainMode] })).sort((a, b) => b.v - a.v);
    const max = Math.max(0.5, ...list.map((r) => r.v));
    const avg = list.length ? list.reduce((t, r) => t + r.v, 0) / list.length : 0;
    $("#rain").innerHTML = `<div class="rain-tabs" role="group" aria-label="Rain period"><button type="button" data-m="h24" aria-pressed="${rainMode === "h24"}">Last 24 h</button><button type="button" data-m="d7" aria-pressed="${rainMode === "d7"}">Last 7 days</button></div>
      <p class="d-note" style="margin-bottom:8px">Basin average <b>${fmt(avg, 2)} in</b> across ${list.length} gauges</p>
      ${list.slice(0, 12).map((r) => `<div class="rain-row" title="${esc(r.s.name)}, ${esc(r.s.place)}"><span class="nm">${esc(r.s.name.replace("Etowah River ", "Etowah "))}</span><span class="rain-bar"><i style="width:${(100 * r.v / max).toFixed(1)}%"></i></span><span class="r num">${fmt(r.v, 2)}"</span></div>`).join("")}
      ${list.some((r) => r.s.rain.removed) ? `<p class="d-note" style="margin-top:8px">Readings no other gauge confirmed were left out: ${list.filter((r) => r.s.rain.removed).map((r) => `${esc(r.s.name.replace("Etowah River ", "Etowah "))} (${fmt(r.s.rain.removed, 2)}")`).join(", ")}.</p>` : ""}`;
    $("#rain").querySelectorAll("button").forEach((b) => b.onclick = () => { rainMode = b.dataset.m; renderRain(); });
  }

  /* ---------- overview ---------- */
  function renderOverview() {
    const home = snap.sites[snap.home], fc = home.flow_class, q = val(home, "flow");
    const rains = Object.values(snap.sites).filter((s) => s.rain);
    const avg = (k) => rains.length ? rains.reduce((t, s) => t + s.rain[k], 0) / rains.length : 0;
    const r24 = avg("h24"), r7 = avg("d7");
    const word = { "much-above": "running high", above: "running above normal", normal: "running near normal", below: "running low", "much-below": "running very low" };
    let head = `The upper Etowah is ${fc ? word[fc.class] : "reporting"}`;
    if (r24 >= 0.25) head += ` after ${fmt(r24, 1)} in. of rain in the last day`;
    else if (r7 >= 1) head += ` after a wet week`;
    else if (r7 < 0.1 && fc && fc.class.includes("below")) head += ` after a dry week`;
    $("#headline").textContent = head + ".";
    const turb = val(home, "turb"), ts = turbStatus(turb);
    const flooding = Object.values(snap.sites).filter((s) => s.nws && s.nws.observed && ["action", "minor", "moderate", "major"].includes(s.nws.observed.floodCategory));
    let lede = q != null ? `At GA 9 near Dawsonville the river is carrying ${fFlow(q)} cfs` + (fc && fc.pct_median ? `, ${times(fc.pct_median)} for ${fDateLong(home.latest.flow.time)}. ` : ". ") : "";
    if (turb != null) lede += `Turbidity there is ${fFlow(turb)} FNU (${ts[1].toLowerCase()}). `;
    lede += flooding.length ? `${flooding.length} NWS gauge${flooding.length > 1 ? "s are" : " is"} at or above action stage.` : "No NWS gauges in the basin are at flood or action stage.";
    $("#lede").textContent = lede;
    const ms = snap.main_stem.map((id) => snap.sites[id]).filter((s) => s.flow_class);
    const above = ms.filter((s) => s.flow_class.class.includes("above")).length, below = ms.filter((s) => s.flow_class.class.includes("below")).length;
    const lake = val(snap.sites[snap.lake], "elev");
    $("#ovFigs").innerHTML = `
      <div><dt>River gauges</dt><dd>${ms.length ? above + `<small>of ${ms.length}</small>` : "—"}</dd><div class="sub">${ms.length ? `above normal${below ? `, ${below} below` : ""}` : "comparison loading"}</div></div>
      <div><dt>Rain, 24 h</dt><dd>${fmt(r24, 2)}<small>in</small></dd><div class="sub">${fmt(r7, 2)} in over 7 days</div></div>
      <div><dt>Lake Allatoona</dt><dd>${lake != null ? fmt(lake, 1) : "—"}<small>ft</small></dd><div class="sub">${lake != null && snap.lake_guide ? (Math.abs(lake - snap.lake_guide.today) < 0.3 ? "on the Corps' target" : fmt(Math.abs(lake - snap.lake_guide.today), 1) + " ft " + (lake > snap.lake_guide.today ? "above" : "below") + " target") : lake != null ? fmt(840 - lake, 1) + " ft below full pool" : ""}</div></div>
      <div><dt>Flood watch</dt><dd>${flooding.length}<small>gauges</small></dd><div class="sub">at action stage or above</div></div>`;
  }

  /* ---------- state ---------- */
  function select(id, scroll, fromTable) {
    if (!snap.sites[id]) return;
    selected = id;
    try { history.replaceState(null, "", "#s-" + id); } catch (e) {}
    drawMap(); renderDetail(); renderTables();
    if (scroll && (fromTable || window.innerWidth < 1080)) $("#detail").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  }
  function renderAll() {
    const m = /^#s-(\w+)$/.exec(location.hash);
    if (!selected) selected = m && snap.sites[m[1]] ? m[1] : snap.home;
    renderOverview(); drawMap(); renderDetail(); renderTables(); renderWQ(); renderLake(); renderRain();
    const age = (Date.now() - new Date(snap.generated)) / 60000;
    const live = $("#live"); live.className = "live " + (age < 30 ? "ok" : "stale");
    $("#liveText").textContent = age < 30 ? `Live · updated ${fTime(snap.generated)}` : `Last updated ${fDay(snap.generated)} ${fTime(snap.generated)}`;
  }
  // Data comes straight from USGS, NOAA and the Army Corps (data.js). The last snapshot is kept in this browser
  // so the page paints instantly, then refreshes in the background.
  const SNAP_KEY = "etowah-snapshot-v1";
  let loading = false;
  try { const c = JSON.parse(localStorage.getItem(SNAP_KEY) || "null"); if (c && c.sites) { snap = c; } } catch (e) {}
  async function load() {
    if (loading) return;
    loading = true;
    if (!snap) $("#liveText").textContent = "Gathering the latest readings…";
    try {
      const enough = (x) => Object.values(x.sites).filter((v) => Object.keys(v.latest).length).length > 5;
      const s = await window.EtowahData.snapshot((p) => {
        // River readings arrive first; until NOAA and the Corps answer, keep showing their last known values.
        if (!enough(p)) return;
        if (snap) { p.lake_guide = snap.lake_guide; for (const [id, v] of Object.entries(p.sites)) if (snap.sites[id] && snap.sites[id].nws) v.nws = snap.sites[id].nws; }
        snap = p; renderAll();
      });
      if (!enough(s)) throw new Error("no data");
      snap = s; renderAll();
      try { localStorage.setItem(SNAP_KEY, JSON.stringify(s)); } catch (e) {}
    } catch (e) {
      $("#live").className = "live stale"; $("#liveText").textContent = snap ? "Offline · showing last readings" : "Can't reach the data sources right now";
    } finally { loading = false; }
  }
  if (snap) { try { renderAll(); } catch (e) { snap = null; } }
  fetch("basin.json").then((r) => r.json()).then((g) => { geo = g; drawMap(); }).catch(() => {});
  mapEvents(); tableEvents("#riverTable"); tableEvents("#tribTable");
  $("#wq").addEventListener("click", (e) => { const c = e.target.closest("[data-id]"); if (c) select(c.dataset.id, true, true); });
  window.addEventListener("hashchange", () => { const m = /^#s-(\w+)$/.exec(location.hash); if (m && snap && m[1] !== selected) select(m[1]); });
  load(); setInterval(load, 10 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
})();
