// Pro F1 Race-Engineer Telemetry Chart Suite (pure math + Orano blueprint SVG renderers):
// 1. Track Dominance Map (24-segment circuit outline colored by faster driver per microsector)
// 2. Lap-Time Pace Distribution Box-and-Whisker + Compound-Colored Lap Scatter
// 3. Tyre Degradation Curves (Lap Time vs. Tyre Age with OLS degradation slope s/lap)
// 4. Lap-by-Lap Race Position Progression Chart (P1..P20 across laps)
// 5. Theoretical Ideal Lap (best S1+S2+S3) vs. Actual Best Lap Delta Bars
// 6. Cumulative Time Delta (Driver A vs. Driver B across 0..100% lap)

import { esc } from "./ui.js";

const COMP_COL = {
  SOFT: "#ff2a20",
  MEDIUM: "#ffd23f",
  HARD: "#f4f5f7",
  INTERMEDIATE: "#28d878",
  WET: "#3b82f6",
};

/** Computes median, Q1, Q3, min, max for a sorted numeric array. */
export function quantiles(sorted) {
  if (!sorted.length) return null;
  const at = (q) => {
    const idx = (sorted.length - 1) * q;
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  };
  return { min: sorted[0], q1: at(0.25), med: at(0.5), q3: at(0.75), max: sorted[sorted.length - 1] };
}

/** Ordinary Least Squares slope (seconds per lap of tyre age) & intercept. */
export function linearFit(points) {
  const n = points.length;
  if (n < 2) return null;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const [x, y] of points) {
    sx += x; sy += y; sxx += x * x; sxy += x * y;
  }
  const denom = n * sxx - sx * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const slope = (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  return { slope, intercept };
}

/** Computes cumulative time delta (seconds; negative = Driver A is faster) across normalized lap frames. */
export function computeLapDelta(framesA, framesB, lapLenMeters = 5300, samples = 120) {
  if (!framesA?.length || !framesB?.length) return [];
  const ds = lapLenMeters / samples;
  let cum = 0;
  const out = [];
  for (let i = 0; i < samples; i++) {
    const u = i / (samples - 1);
    const a = framesA[Math.min(framesA.length - 1, Math.floor(u * framesA.length))];
    const b = framesB[Math.min(framesB.length - 1, Math.floor(u * framesB.length))];
    const vA = Math.max(15, (a.speed || 120) / 3.6);
    const vB = Math.max(15, (b.speed || 120) / 3.6);
    const dt = ds / vA - ds / vB;
    cum += dt;
    out.push({ u, dt, cum, faster: dt <= 0 ? "A" : "B" });
  }
  return out;
}

/** Parses circuit SVG path ("M x y L x y ... Z") into point array. */
function parseCircuit(circuit) {
  if (!circuit?.d) return null;
  const pts = [];
  const re = /[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
  let m;
  while ((m = re.exec(circuit.d))) pts.push([Number(m[1]), Number(m[2])]);
  return pts.length >= 16 ? { pts, w: circuit.w || 1000, h: circuit.h || 600, start: circuit.start || pts[0] } : null;
}

/**
 * 1. Circuit Microsector Dominance Map SVG:
 * Colors each of 24 track segments by whichever driver (A or B) was faster through that corner/straight.
 */
export function renderTrackDominanceSVG(circuit, drvA, drvB, deltaSeries) {
  const map = parseCircuit(circuit);
  if (!map || !deltaSeries?.length) return `<p class="fine">Track geometry unavailable for dominance map.</p>`;

  const nSegs = 24;
  const nPts = map.pts.length;
  let aCount = 0, bCount = 0;
  const maxDim = Math.max(map.w, map.h, 500);
  const s = maxDim / 1000;
  const segPaths = [];

  for (let sIdx = 0; sIdx < nSegs; sIdx++) {
    const u0 = sIdx / nSegs, u1 = (sIdx + 1) / nSegs;
    const slice = deltaSeries.filter((d) => d.u >= u0 && d.u < u1);
    const net = slice.reduce((acc, d) => acc + d.dt, 0);
    const aWins = net <= 0;
    if (aWins) aCount++; else bCount++;
    const col = aWins ? drvA.color : drvB.color;

    const i0 = Math.floor(u0 * nPts);
    const i1 = Math.min(nPts, Math.ceil(u1 * nPts) + 1);
    const pts = [];
    for (let k = i0; k <= i1; k++) pts.push(map.pts[k % nPts]);
    const dStr = pts.map((p, idx) => `${idx === 0 ? "M" : "L"}${p[0]} ${p[1]}`).join("");
    segPaths.push(`<path d="${dStr}" fill="none" stroke="${col}" stroke-width="${(24 * s).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" opacity="0.92"><title>Microsector ${sIdx + 1}: ${aWins ? drvA.name : drvB.name} faster (${(net * 1000).toFixed(0)}ms)</title></path>`);
  }

  const pad = Math.round(maxDim * 0.09);
  const [sx, sy] = map.start;
  const aPct = Math.round((aCount / nSegs) * 100);

  return `
    <div class="dom-wrap">
      <div class="dom-legend">
        <span style="color:${drvA.color}">■ <b>${esc(drvA.name)}</b> ${aPct}% (${aCount}/24)</span>
        <span style="color:${drvB.color}">■ <b>${esc(drvB.name)}</b> ${100 - aPct}% (${bCount}/24)</span>
      </div>
      <svg class="dom-svg" viewBox="${-pad} ${-pad} ${map.w + pad * 2} ${map.h + pad * 2}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Track microsector dominance map">
        <path d="${circuit.d}" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="${(38 * s).toFixed(1)}" stroke-linejoin="round"/>
        ${segPaths.join("")}
        <circle cx="${sx}" cy="${sy}" r="${(18 * s).toFixed(1)}" fill="#fff" stroke="#07080b" stroke-width="${(6 * s).toFixed(1)}"/>
      </svg>
    </div>`;
}

/**
 * 2. Lap-Time Pace Distribution Box-and-Whisker + Compound-Colored Lap Scatter SVG.
 */
export function renderPaceBoxplotSVG(drivers, laps, stints = []) {
  const lapComp = new Map();
  for (const st of stints) {
    const comp = String(st.compound || "MEDIUM").toUpperCase();
    for (let ln = (st.lap_start || 1); ln <= (st.lap_end || st.lap_start || 1); ln++) {
      lapComp.set(`${st.driver_number}:${ln}`, comp);
    }
  }

  // Filter clean racing laps (drop pit-out & outlier laps > 107% of global fastest)
  const validAll = laps.filter((l) => l.lap_duration && !l.is_pit_out_lap && l.lap_duration > 40);
  if (validAll.length < 4) return `<p class="fine">Not enough timed laps for pace distribution.</p>`;
  const globalMin = Math.min(...validAll.map((l) => l.lap_duration));
  const cutoff = globalMin * 1.075;

  const byDrv = new Map();
  for (const l of validAll) {
    if (l.lap_duration > cutoff) continue;
    if (!byDrv.has(l.driver_number)) byDrv.set(l.driver_number, []);
    byDrv.get(l.driver_number).push({
      dur: l.lap_duration,
      comp: lapComp.get(`${l.driver_number}:${l.lap_number}`) || "MEDIUM",
    });
  }

  const drvInfo = new Map(drivers.map((d) => [d.number || d.driver_number, d]));
  const items = [];
  for (const [num, arr] of byDrv.entries()) {
    if (arr.length < 2) continue;
    const d = drvInfo.get(num);
    if (!d) continue;
    const sorted = arr.map((x) => x.dur).sort((a, b) => a - b);
    items.push({
      code: d.code || d.name_acronym || `#${num}`,
      color: d.color || (d.team_colour ? `#${d.team_colour}` : "#5ce1e6"),
      q: quantiles(sorted),
      pts: arr,
    });
  }
  items.sort((a, b) => a.q.med - b.q.med);
  const top = items.slice(0, 12);
  if (!top.length) return `<p class="fine">Insufficient clean multi-lap runs in this session.</p>`;

  const minT = Math.min(...top.map((i) => i.q.min)) - 0.15;
  const maxT = Math.max(...top.map((i) => i.q.max)) + 0.15;
  const W = 580, rowH = 24, m = { l: 48, r: 58, t: 18, b: 22 };
  const H = m.t + m.b + top.length * rowH;
  const x = (t) => m.l + ((t - minT) / Math.max(0.5, maxT - minT)) * (W - m.l - m.r);

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const v = minT + f * (maxT - minT);
    return `<line x1="${x(v).toFixed(1)}" x2="${x(v).toFixed(1)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--rule)" stroke-dasharray="3 4"/>
      <text x="${x(v).toFixed(1)}" y="${H - 6}" text-anchor="middle">${v.toFixed(1)}s</text>`;
  }).join("");

  const rowsSvg = top.map((it, idx) => {
    const cy = m.t + idx * rowH + rowH / 2;
    const dots = it.pts.map((pt, pi) => {
      const jitter = ((pi % 3) - 1) * 3.2;
      const col = COMP_COL[pt.comp] || "#9aa3b5";
      return `<circle cx="${x(pt.dur).toFixed(1)}" cy="${(cy + jitter).toFixed(1)}" r="2.2" fill="${col}" fill-opacity="0.72"/>`;
    }).join("");
    return `
      <text x="${m.l - 8}" y="${cy + 3.5}" text-anchor="end" fill="${it.color}" font-weight="700">${esc(it.code)}</text>
      <line x1="${x(it.q.min).toFixed(1)}" x2="${x(it.q.max).toFixed(1)}" y1="${cy}" y2="${cy}" stroke="${it.color}" stroke-width="1.3" opacity="0.6"/>
      <rect x="${x(it.q.q1).toFixed(1)}" y="${cy - 6}" width="${Math.max(3, x(it.q.q3) - x(it.q.q1)).toFixed(1)}" height="12" fill="${it.color}" fill-opacity="0.26" stroke="${it.color}" stroke-width="1.4" rx="2"/>
      ${dots}
      <polygon points="${x(it.q.med).toFixed(1)},${cy - 5} ${(x(it.q.med) + 4.5).toFixed(1)},${cy} ${x(it.q.med).toFixed(1)},${cy + 5} ${(x(it.q.med) - 4.5).toFixed(1)},${cy}" fill="#fff" stroke="#07080b" stroke-width="1"/>
      <text x="${W - m.r + 6}" y="${cy + 3.5}" fill="var(--slate)">${it.q.med.toFixed(2)}s</text>`;
  }).join("");

  return `<svg class="tel-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Driver lap time pace distribution boxplot">
    ${ticks}${rowsSvg}
    <text x="${m.l}" y="11" fill="var(--slate)">LEFT = FASTER · BOX = IQR (25%–75%) · ◆ = MEDIAN · DOTS = TYRE COMPOUND</text>
  </svg>`;
}

/**
 * 3. Tyre Degradation Curve Chart (Lap Time vs. Tyre Age per compound with linear deg slope s/lap).
 */
export function renderTyreDegSVG(laps, stints = []) {
  if (!stints.length || !laps.length) return `<p class="fine">Stint age data not yet published for this session.</p>`;
  const stintLookup = [];
  for (const st of stints) {
    stintLookup.push({
      drv: st.driver_number,
      s: st.lap_start || 1,
      e: st.lap_end || st.lap_start || 1,
      age0: st.tyre_age_at_start || 0,
      comp: String(st.compound || "MEDIUM").toUpperCase(),
    });
  }

  const clean = laps.filter((l) => l.lap_duration && !l.is_pit_out_lap && l.lap_duration > 40);
  if (clean.length < 6) return `<p class="fine">Not enough clean stint laps for degradation modeling.</p>`;
  const minAll = Math.min(...clean.map((l) => l.lap_duration));
  const cutoff = minAll * 1.07;

  const byComp = {}; // comp -> [[age, lapTime]]
  for (const l of clean) {
    if (l.lap_duration > cutoff) continue;
    const st = stintLookup.find((x) => x.drv === l.driver_number && l.lap_number >= x.s && l.lap_number <= x.e);
    if (!st) continue;
    const age = st.age0 + (l.lap_number - st.s) + 1;
    (byComp[st.comp] ||= []).push([age, l.lap_duration]);
  }

  const comps = Object.entries(byComp).filter(([, pts]) => pts.length >= 4);
  if (!comps.length) return `<p class="fine">Short qualifying runs — tyre degradation appears on race / long-run stints.</p>`;

  const allPts = comps.flatMap(([, pts]) => pts);
  const maxAge = Math.max(8, ...allPts.map(([a]) => a));
  const minT = Math.min(...allPts.map(([, t]) => t)) - 0.2;
  const maxT = Math.max(...allPts.map(([, t]) => t)) + 0.2;

  const W = 540, H = 220, m = { l: 46, r: 16, t: 24, b: 28 };
  const x = (a) => m.l + (a / maxAge) * (W - m.l - m.r);
  const y = (t) => H - m.b - ((t - minT) / Math.max(0.5, maxT - minT)) * (H - m.t - m.b);

  const yTicks = [0, 0.33, 0.67, 1].map((f) => {
    const v = minT + f * (maxT - minT);
    return `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--rule)" stroke-dasharray="3 4"/>
      <text x="${m.l - 6}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end">${v.toFixed(1)}s</text>`;
  }).join("");

  const badges = [];
  const layers = comps.map(([comp, pts]) => {
    const col = COMP_COL[comp] || "#9aa3b5";
    const fit = linearFit(pts);
    const minA = Math.min(...pts.map(([a]) => a));
    const maxA = Math.max(...pts.map(([a]) => a));
    if (fit) {
      const slopeMs = fit.slope >= 0 ? `+${fit.slope.toFixed(3)}s/lap` : `${fit.slope.toFixed(3)}s/lap`;
      badges.push(`<span class="deg-badge" style="--c:${col}"><b>${esc(comp)}</b> ${slopeMs}</span>`);
    }
    const dots = pts.slice(0, 120).map(([a, t]) =>
      `<circle cx="${x(a).toFixed(1)}" cy="${y(t).toFixed(1)}" r="2.2" fill="${col}" fill-opacity="0.48"/>`
    ).join("");
    const trend = fit
      ? `<line x1="${x(minA).toFixed(1)}" y1="${y(fit.intercept + fit.slope * minA).toFixed(1)}" x2="${x(maxA).toFixed(1)}" y2="${y(fit.intercept + fit.slope * maxA).toFixed(1)}" stroke="${col}" stroke-width="2.6" stroke-linecap="round"/>`
      : "";
    return dots + trend;
  }).join("");

  return `
    <div class="deg-badges">${badges.join("")}</div>
    <svg class="tel-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Tyre degradation curves">
      ${yTicks}
      ${layers}
      <text x="${W / 2}" y="${H - 5}" text-anchor="middle" fill="var(--slate)">TYRE AGE (LAPS ON SET) · HIGHER = SLOWER</text>
    </svg>`;
}

/**
 * 4. Theoretical Ideal Lap (best S1 + S2 + S3) vs. Actual Best Lap Bar Chart.
 */
export function renderIdealLapHTML(rows) {
  const valid = rows
    .filter((r) => Number.isFinite(r.bestLap) && Number.isFinite(r.s1) && Number.isFinite(r.s2) && Number.isFinite(r.s3))
    .map((r) => {
      const ideal = r.s1 + r.s2 + r.s3;
      const left = Math.max(0, r.bestLap - ideal);
      return { ...r, ideal, left };
    })
    .sort((a, b) => a.ideal - b.ideal)
    .slice(0, 10);

  if (!valid.length) return `<p class="fine">Sector splits unavailable for theoretical lap calculation.</p>`;
  const maxLeft = Math.max(0.25, ...valid.map((v) => v.left));
  const bestIdeal = valid[0].ideal;

  return `<div class="ideal-list">${valid.map((r, i) => {
    const w = Math.min(100, (r.left / maxLeft) * 100);
    const gap = i === 0 ? "IDEAL P1" : `+${(r.ideal - bestIdeal).toFixed(3)}s`;
    return `<div class="ideal-row" style="--team:${r.color}">
      <span class="ir-drv"><i class="tick inline" style="background:${r.color}"></i><b>${esc(r.code)}</b></span>
      <span class="ir-gap num">${gap}</span>
      <span class="ir-bar"><i style="width:${Math.max(4, w).toFixed(1)}%"></i></span>
      <span class="ir-left num">−${r.left.toFixed(3)}s</span>
    </div>`;
  }).join("")}</div>
  <p class="fine" style="margin-top:.45rem">Bar shows time left on the table (Actual Best − Theoretical Best S1+S2+S3).</p>`;
}

/**
 * 5. Lap-by-Lap Race Position Progression Chart (Top 10 finishers across Lap 1..N).
 */
export function renderPositionChartSVG(drivers, positions, laps) {
  if (!positions?.length || !laps?.length) return `<p class="fine">Position progression available for Race &amp; Sprint sessions.</p>`;
  // Map each driver's lap start timestamps to nearest position snapshot
  const posByDrv = new Map();
  for (const p of positions) {
    const t = Date.parse(p.date);
    if (!Number.isFinite(t)) continue;
    if (!posByDrv.has(p.driver_number)) posByDrv.set(p.driver_number, []);
    posByDrv.get(p.driver_number).push({ t, pos: p.position });
  }
  for (const arr of posByDrv.values()) arr.sort((a, b) => a.t - b.t);

  const drvInfo = new Map(drivers.map((d) => [d.number || d.driver_number, d]));
  const lapsByDrv = new Map();
  let maxLap = 1;
  for (const l of laps) {
    if (!l.date_start || !l.lap_number) continue;
    if (l.lap_number > maxLap) maxLap = l.lap_number;
    if (!lapsByDrv.has(l.driver_number)) lapsByDrv.set(l.driver_number, []);
    lapsByDrv.get(l.driver_number).push({ lap: l.lap_number, t: Date.parse(l.date_start) });
  }
  if (maxLap < 3) return `<p class="fine">Position progression requires multi-lap race sessions.</p>`;

  const top10 = drivers.slice(0, 10);
  const W = 580, H = 230, m = { l: 32, r: 46, t: 14, b: 24 };
  const x = (lap) => m.l + ((lap - 1) / Math.max(1, maxLap - 1)) * (W - m.l - m.r);
  const y = (pos) => m.t + ((Math.min(20, Math.max(1, pos)) - 1) / 19) * (H - m.t - m.b);

  const grid = [1, 5, 10, 15, 20].map((p) => `
    <line x1="${m.l}" x2="${W - m.r}" y1="${y(p).toFixed(1)}" y2="${y(p).toFixed(1)}" stroke="var(--rule)" stroke-dasharray="${p === 10 ? "4 3" : "2 4"}"/>
    <text x="${m.l - 6}" y="${(y(p) + 3).toFixed(1)}" text-anchor="end">P${p}</text>`).join("");

  const lines = top10.map((d) => {
    const num = d.number || d.driver_number;
    const pArr = posByDrv.get(num) || [];
    const lArr = (lapsByDrv.get(num) || []).sort((a, b) => a.lap - b.lap);
    if (!pArr.length || lArr.length < 2) return "";
    let pi = 0;
    const pts = [];
    for (const lp of lArr) {
      while (pi + 1 < pArr.length && pArr[pi + 1].t <= lp.t) pi++;
      pts.push({ lap: lp.lap, pos: pArr[pi].pos });
    }
    const path = pts.map((pt, i) => `${i === 0 ? "M" : "L"}${x(pt.lap).toFixed(1)} ${y(pt.pos).toFixed(1)}`).join("");
    const last = pts[pts.length - 1];
    return `<path d="${path}" fill="none" stroke="${d.color}" stroke-width="2" stroke-linejoin="round" opacity="0.9"/>
      <text x="${W - m.r + 6}" y="${(y(last.pos) + 3).toFixed(1)}" fill="${d.color}" font-weight="700">${esc(d.code)}</text>`;
  }).join("");

  return `<svg class="tel-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Race position progression across laps">
    ${grid}${lines}
    <text x="${W / 2}" y="${H - 5}" text-anchor="middle" fill="var(--slate)">LAP 1 → LAP ${maxLap} · TOP 10 POSITION PROGRESSION</text>
  </svg>`;
}

/**
 * Computes driving style KPIs from a telemetry lap's frame array.
 * Returns full-throttle %, heavy braking %, DRS %, top/min speed, and gear shifts.
 */
export function computeDrivingStyle(frames) {
  if (!frames?.length) {
    return { fullThrottlePct: 0, brakingPct: 0, drsPct: 0, topSpeed: 0, minSpeed: 0, gearShifts: 0 };
  }
  let fullThr = 0, brk = 0, drs = 0, topSpeed = 0, minSpeed = Infinity, gearShifts = 0;
  let prevGear = frames[0]?.gear ?? null;
  for (const f of frames) {
    const spd = Number(f.speed || 0);
    if (spd > topSpeed) topSpeed = spd;
    if (spd > 0 && spd < minSpeed) minSpeed = spd;
    if ((f.throttle || 0) >= 95) fullThr++;
    if ((f.brake || 0) >= 20) brk++;
    if ((f.drs || 0) >= 10) drs++;
    if (prevGear != null && f.gear != null && f.gear !== prevGear) gearShifts++;
    prevGear = f.gear ?? prevGear;
  }
  const n = frames.length;
  return {
    fullThrottlePct: Math.round((fullThr / n) * 100),
    brakingPct: Math.round((brk / n) * 100),
    drsPct: Math.round((drs / n) * 100),
    topSpeed: Math.round(topSpeed),
    minSpeed: Number.isFinite(minSpeed) ? Math.round(minSpeed) : 0,
    gearShifts,
  };
}

/**
 * Estimates longitudinal (gy: +accel / -brake) and lateral (gx: cornering load) G-forces
 * at a given frame index, bounded to realistic F1 limits (±5.5G).
 */
export function computeGForce(frames, idx) {
  if (!frames?.length) return { gx: 0, gy: 0, total: 0 };
  const i = Math.max(0, Math.min(frames.length - 1, idx));
  const f = frames[i];
  const prev = frames[Math.max(0, i - 1)];
  const next = frames[Math.min(frames.length - 1, i + 1)];

  // Longitudinal G from speed delta + brake/throttle input
  const dv = ((next.speed || 0) - (prev.speed || 0)) / 3.6; // m/s over ~2 sample steps (~0.5s)
  let gy = dv / (0.55 * 9.81);
  if ((f.brake || 0) > 25 && gy > -0.5) gy -= (f.brake / 100) * 3.8;
  if ((f.throttle || 0) > 85 && (f.brake || 0) < 5 && gy < 0.2) gy += 0.9;
  gy = Math.max(-5.2, Math.min(2.4, gy));

  // Lateral G estimate: mid-speed cornering (75-240 km/h) with partial throttle/steering load
  const spd = Number(f.speed || 0);
  const cornerEnvelope = spd > 65 && spd < 275 ? Math.sin(Math.min(1, Math.max(0, (spd - 65) / 210)) * Math.PI) : 0;
  const loadFactor = (f.brake || 0) > 10 ? 0.55 : (f.throttle || 0) < 95 ? 0.95 : 0.35;
  const dir = Math.sin((f.u || i / frames.length) * Math.PI * 11) >= 0 ? 1 : -1;
  const gx = Math.max(-5.0, Math.min(5.0, dir * cornerEnvelope * loadFactor * 4.4));

  return {
    gx: Number(gx.toFixed(2)),
    gy: Number(gy.toFixed(2)),
    total: Number(Math.hypot(gx, gy).toFixed(2)),
  };
}

/**
 * Renders an F1 cockpit GG-Diagram friction circle SVG with live updateable driver vector dots.
 */
export function renderGGDiagramSVG(drvA, drvB) {
  const S = 180, C = 90, R = 70;
  const rings = [1, 2, 3, 4, 5].map((g) => {
    const r = (g / 5) * R;
    return `<circle cx="${C}" cy="${C}" r="${r.toFixed(1)}" fill="none" stroke="${g === 5 ? "rgba(255,255,255,0.22)" : "var(--rule)"}" stroke-dasharray="${g % 2 === 0 ? "2 3" : "none"}"/>
      ${g === 2 || g === 4 ? `<text x="${C + 3}" y="${(C - r + 8).toFixed(1)}" font-size="7.5" fill="var(--slate)">${g}G</text>` : ""}`;
  }).join("");

  return `<svg class="gg-svg" id="gg-svg" viewBox="0 0 ${S} ${S}" role="img" aria-label="Live G-Force GG friction circle">
    ${rings}
    <line x1="${C - R - 6}" x2="${C + R + 6}" y1="${C}" y2="${C}" stroke="var(--rule-strong)"/>
    <line x1="${C}" x2="${C}" y1="${C - R - 6}" y2="${C + R + 6}" stroke="var(--rule-strong)"/>
    <text x="${C}" y="11" text-anchor="middle" font-size="7.5" fill="var(--green)">ACCEL</text>
    <text x="${C}" y="${S - 4}" text-anchor="middle" font-size="7.5" fill="var(--red-text)">BRAKE</text>
    <text x="10" y="${C + 3}" text-anchor="start" font-size="7.5" fill="var(--slate)">L</text>
    <text x="${S - 10}" y="${C + 3}" text-anchor="end" font-size="7.5" fill="var(--slate)">R</text>
    <line id="gg-vec-b" x1="${C}" y1="${C}" x2="${C}" y2="${C}" stroke="${drvB.color}" stroke-width="1.8" opacity="0.7"/>
    <line id="gg-vec-a" x1="${C}" y1="${C}" x2="${C}" y2="${C}" stroke="${drvA.color}" stroke-width="2.2"/>
    <circle id="gg-dot-b" cx="${C}" cy="${C}" r="5" fill="${drvB.color}" stroke="#0a0b0e" stroke-width="1.5"/>
    <circle id="gg-dot-a" cx="${C}" cy="${C}" r="6" fill="${drvA.color}" stroke="#fff" stroke-width="1.5"/>
  </svg>`;
}

/**
 * Automatically detects the primary braking/apex corners from Driver A's speed trace
 * and compares Entry, Minimum Apex, and Exit speeds against Driver B.
 */
export function detectCorners(framesA, framesB, maxCorners = 8) {
  if (!framesA?.length || !framesB?.length) return [];
  const sampleAt = (frames, u) => {
    const idx = Math.max(0, Math.min(frames.length - 1, Math.round(u * (frames.length - 1))));
    return frames[idx];
  };
  const n = framesA.length;
  const win = Math.max(2, Math.floor(n * 0.025));
  const minima = [];
  for (let i = win; i < n - win; i++) {
    const spd = framesA[i].speed || 0;
    if (spd <= 20 || spd > 235) continue;
    let isMin = true;
    for (let j = i - win; j <= i + win; j++) {
      if ((framesA[j].speed || 0) < spd) { isMin = false; break; }
    }
    if (!isMin) continue;
    const u = framesA[i].u ?? (i / (n - 1));
    if (minima.length && u - minima[minima.length - 1].u < 0.065) {
      if (spd < minima[minima.length - 1].apexA) minima[minima.length - 1] = { u, apexA: spd };
    } else {
      minima.push({ u, apexA: spd });
    }
  }

  return minima.slice(0, maxCorners).map((c, idx) => {
    const uIn = Math.max(0, c.u - 0.035);
    const uOut = Math.min(0.999, c.u + 0.035);
    const entryA = Math.round(sampleAt(framesA, uIn).speed || 0);
    const entryB = Math.round(sampleAt(framesB, uIn).speed || 0);
    const apexA = Math.round(c.apexA);
    const apexB = Math.round(sampleAt(framesB, c.u).speed || 0);
    const exitA = Math.round(sampleAt(framesA, uOut).speed || 0);
    const exitB = Math.round(sampleAt(framesB, uOut).speed || 0);
    const delta = apexA - apexB;
    return {
      turn: `T${idx + 1}`,
      u: c.u,
      entryA,
      entryB,
      apexA,
      apexB,
      exitA,
      exitB,
      delta,
      winner: delta > 1 ? "A" : delta < -1 ? "B" : "TIE",
    };
  });
}

export function renderCornerMatrixHTML(corners, drvA, drvB) {
  if (!corners?.length) return "";
  return `
    <div class="crn-card">
      <div class="pw-subhead">
        <span>CORNER-BY-CORNER APEX TELEMETRY (CLICK ANY TURN TO SNAP 3D GHOST CARS)</span>
        <span>ENTRY · MIN APEX · EXIT (KM/H)</span>
      </div>
      <div class="crn-grid">
        ${corners.map((c) => {
          const wCol = c.winner === "A" ? drvA.color : c.winner === "B" ? drvB.color : "var(--slate)";
          const wName = c.winner === "A" ? drvA.name : c.winner === "B" ? drvB.name : "EVEN";
          return `<button type="button" class="crn-cell" data-u="${c.u.toFixed(4)}" style="--wcol:${wCol}">
            <div class="crn-top">
              <b class="crn-turn num">${c.turn}</b>
              <span class="crn-win num">${esc(wName)} ${c.delta === 0 ? "0" : `${c.delta > 0 ? "+" : ""}${c.delta}`}</span>
            </div>
            <div class="crn-nums num">
              <div><span>APEX</span><b style="color:${drvA.color}">${c.apexA}</b><i>/</i><b style="color:${drvB.color}">${c.apexB}</b></div>
              <div><span>EXIT</span><b style="color:${drvA.color}">${c.exitA}</b><i>/</i><b style="color:${drvB.color}">${c.exitB}</b></div>
            </div>
          </button>`;
        }).join("")}
      </div>
    </div>`;
}
