// Visual-First Season Telemetry Renderers ("04 · Season"):
//   1. raceToCircuitId & World Tour 24-Round Clickable Mini-Circuit Ribbon
//   2. 6-Axis Holographic Telemetry DNA Radar (Driver vs Driver OR Constructor vs Constructor)
//   3. Animated Championship Position River (Round-by-Round WDC/WCC Bump Chart)
//   4. Full-Grid 20 × N Season Telemetry Heatmap Matrix (FINISH / QUALI / POS GAIN)

import { colour, teamName } from "./names.js";
import { driverStandings, teamStandings } from "./standings.js";
import { driverName, esc } from "./ui.js";

const RACE_TO_CIRCUIT = [
  [/australian/i, "albert_park"],
  [/chinese|shanghai/i, "shanghai"],
  [/japanese|suzuka/i, "suzuka"],
  [/malaysi|sepang/i, "sepang"],
  [/bahrain|sakhir/i, "bahrain"],
  [/saudi|jeddah/i, "jeddah"],
  [/miami/i, "miami"],
  [/emilia|imola/i, "imola"],
  [/monaco/i, "monaco"],
  [/madrid/i, "madring"],
  [/spanish|barcelona|catalunya/i, "catalunya"],
  [/canadian|montreal|villeneuve/i, "villeneuve"],
  [/austrian|styrian/i, "red_bull_ring"],
  [/british|70th|silverstone/i, "silverstone"],
  [/belgian|spa/i, "spa"],
  [/hungarian|hungaroring/i, "hungaroring"],
  [/dutch|zandvoort/i, "zandvoort"],
  [/italian|monza/i, "monza"],
  [/azerbaijan|baku/i, "baku"],
  [/singapore|marina/i, "marina_bay"],
  [/united states|austin|americas/i, "americas"],
  [/mexic/i, "rodriguez"],
  [/s[aã]o paulo|brazilian|interlagos/i, "interlagos"],
  [/las vegas|vegas/i, "vegas"],
  [/qatar|losail|lusail/i, "losail"],
  [/abu dhabi|yas/i, "yas_marina"],
  [/german|hockenheim/i, "hockenheimring"],
  [/turkish|istanbul/i, "istanbul"],
  [/french|ricard/i, "ricard"],
  [/russian|sochi/i, "sochi"],
  [/portuguese|portim/i, "portimao"],
  [/tuscan|mugello/i, "mugello"],
  [/eifel|n[uü]rburg/i, "nurburgring"],
];

export function raceToCircuitId(raceName, season = null) {
  const s = String(raceName || "");
  if (Number(season) >= 2026 && /spanish/i.test(s) && !/barcelona/i.test(s)) return "madring";
  for (const [re, cid] of RACE_TO_CIRCUIT) {
    if (re.test(s)) return cid;
  }
  return null;
}

export function shortGpCode(raceName) {
  const s = String(raceName || "").replace(/Grand Prix/i, "").trim();
  if (/united states/i.test(s)) return "USA";
  if (/las vegas/i.test(s)) return "LVG";
  if (/abu dhabi/i.test(s)) return "ABU";
  if (/saudi/i.test(s)) return "SAU";
  if (/emilia/i.test(s)) return "IMO";
  if (/s[aã]o paulo|brazil/i.test(s)) return "BRA";
  if (/mexico/i.test(s)) return "MEX";
  if (/qatar/i.test(s)) return "QAT";
  if (/monaco/i.test(s)) return "MON";
  if (/miami/i.test(s)) return "MIA";
  if (/british/i.test(s)) return "GBR";
  if (/italian/i.test(s)) return "ITA";
  if (/barcelona/i.test(s)) return "BCN";
  if (/spanish/i.test(s)) return "ESP";
  if (/belgian/i.test(s)) return "BEL";
  if (/dutch/i.test(s)) return "NED";
  if (/austrian/i.test(s)) return "AUT";
  if (/malaysi/i.test(s)) return "MAL";
  if (/singapore/i.test(s)) return "SIN";
  return s.slice(0, 3).toUpperCase() || "GP";
}

/* ================= 1. WORLD TOUR CLICKABLE MINI-CIRCUIT RIBBON ================= */
export function renderWorldTourRibbonHTML(perRound, circuits, selectedIdx = null, season = null) {
  if (!perRound?.length) return "";
  const activeIdx = selectedIdx != null ? selectedIdx : perRound.length - 1;
  const sel = perRound[activeIdx] || perRound[perRound.length - 1];

  const cards = perRound.map((r, idx) => {
    const cid = r.circuit || raceToCircuitId(r.race, season);
    const circ = cid && circuits ? circuits[cid] : null;
    const tone = !r.raced ? "tone-none"
      : r.dnf ? "tone-dnf"
      : r.f === 1 ? "tone-win"
      : r.f && r.f <= 3 ? "tone-pod"
      : r.f && r.f <= 10 ? "tone-pts"
      : "tone-out";
    const finLabel = !r.raced ? "DNS" : r.dnf ? "DNF" : r.f ? `P${r.f}` : "–";
    const strokeCol = tone === "tone-win" ? "#ffd23f"
      : tone === "tone-pod" ? "#5ce1e6"
      : tone === "tone-pts" ? "#28d878"
      : tone === "tone-dnf" ? "#ff3b30"
      : "#a5b0c4";

    const maxDim = circ ? Math.max(circ.w || 1000, circ.h || 600) : 1000;
    const pad = Math.round(maxDim * 0.11);
    const bedSw = (maxDim * 0.048).toFixed(1);
    const trkSw = (maxDim * 0.026).toFixed(1);
    const svg = circ?.d
      ? `<svg class="wt-svg" viewBox="${-pad} ${-pad} ${circ.w + pad * 2} ${circ.h + pad * 2}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          <path d="${circ.d}" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="${bedSw}" stroke-linejoin="round" stroke-linecap="round"/>
          <path d="${circ.d}" fill="none" stroke="${strokeCol}" stroke-width="${trkSw}" stroke-linejoin="round" stroke-linecap="round"/>
        </svg>`
      : `<div class="wt-svg wt-svg-blank">R${r.r}</div>`;

    return `<button type="button" class="wt-card ${tone}${idx === activeIdx ? " is-selected" : ""}" data-ridx="${idx}" data-cid="${cid || ""}" title="R${r.r} ${esc(r.race)} · ${finLabel}">
      <span class="wt-top num"><span>R${String(r.r).padStart(2, "0")}</span><b>${esc(shortGpCode(r.race))}</b></span>
      ${svg}
      <span class="wt-bot num"><b class="wt-fin">${finLabel}</b><small>${r.pts > 0 ? `+${Number.isInteger(r.pts) ? r.pts : r.pts.toFixed(1)}` : (r.q ? `Q${r.q}` : "–")}</small></span>
    </button>`;
  }).join("");

  const selCid = sel?.circuit || raceToCircuitId(sel?.race, season);
  const selFin = !sel?.raced ? "Did Not Start" : sel.dnf ? "Retired (DNF)" : sel.f ? `Finished P${sel.f}` : "Unclassified";
  const gainStr = sel?.raced && !sel.dnf && sel.q > 0 && sel.f > 0
    ? `${sel.gain > 0 ? "+" : ""}${sel.gain} pos vs grid`
    : "–";

  return `
    <div class="wt-wrap">
      <div class="wt-head">
        <span>WORLD TOUR CIRCUIT TELEMETRY RIBBON (${perRound.length} ROUNDS · CLICK ANY CIRCUIT TO SYNC 3D STAGE)</span>
        <span class="wt-key"><i style="background:#ffd23f"></i>WIN <i style="background:#5ce1e6"></i>PODIUM <i style="background:#28d878"></i>POINTS <i style="background:#ff3b30"></i>DNF</span>
      </div>
      <div class="wt-strip" role="listbox" aria-label="Season rounds">${cards}</div>
      ${sel ? `<div class="wt-detail">
        <div><span>ROUND ${String(sel.r).padStart(2, "0")}</span><b>${esc(sel.race)}</b></div>
        <div><span>QUALIFYING</span><b class="num">${sel.q ? `P${sel.q}` : "–"}</b></div>
        <div><span>RACE RESULT</span><b class="num">${selFin}</b></div>
        <div><span>RACECRAFT</span><b class="num ${sel.gain > 0 ? "up" : sel.gain < 0 ? "down" : ""}">${gainStr}</b></div>
        <div><span>POINTS SCORED</span><b class="num">${sel.pts > 0 ? `+${Number.isInteger(sel.pts) ? sel.pts : sel.pts.toFixed(1)} pts` : "0 pts"}</b></div>
        ${selCid && circuits?.[selCid] ? `<button type="button" class="hud-btn wt-3d-btn" data-cid="${selCid}">◎ MORPH 3D STAGE</button>` : ""}
      </div>` : ""}
    </div>`;
}

/* ================= 2. 6-AXIS HOLOGRAPHIC TELEMETRY DNA RADAR ================= */
const DNA_AXES = [
  { key: "quali", label: "QUALI PACE" },
  { key: "race", label: "RACE PACE" },
  { key: "racecraft", label: "RACECRAFT" },
  { key: "consistency", label: "CONSISTENCY" },
  { key: "points", label: "POINTS RATE" },
  { key: "reliability", label: "RELIABILITY" },
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function computeSeasonDNA(season, kind, id) {
  if (!season?.drivers) return null;
  const n = season.rounds.length;
  const qVals = [], fVals = [], gains = [];
  let starts = 0, inPoints = 0, dnfs = 0;
  let label = "", color = "#5ce1e6";

  if (kind === "driver") {
    const d = season.drivers[id];
    if (!d) return null;
    label = d.code || driverName(id);
    let tid = null;
    for (let i = n - 1; i >= 0; i--) if (d.team[i]) { tid = d.team[i]; break; }
    color = tid ? colour(tid) : "#5ce1e6";
    for (let i = 0; i < n; i++) {
      if (!d.team[i]) continue;
      starts++;
      const q = d.q?.[i], f = d.f?.[i];
      if (q > 0) qVals.push(q);
      if (f === 0) dnfs++;
      else if (f > 0) {
        fVals.push(f);
        if (f <= 10) inPoints++;
        if (q > 0) gains.push(q - f);
      }
    }
  } else {
    label = teamName(id);
    color = colour(id);
    for (const d of Object.values(season.drivers)) {
      for (let i = 0; i < n; i++) {
        if (d.team[i] !== id) continue;
        starts++;
        const q = d.q?.[i], f = d.f?.[i];
        if (q > 0) qVals.push(q);
        if (f === 0) dnfs++;
        else if (f > 0) {
          fVals.push(f);
          if (f <= 10) inPoints++;
          if (q > 0) gains.push(q - f);
        }
      }
    }
  }

  const avgQ = qVals.length ? qVals.reduce((a, b) => a + b, 0) / qVals.length : 12;
  const avgF = fVals.length ? fVals.reduce((a, b) => a + b, 0) / fVals.length : 12;
  const avgGain = gains.length ? gains.reduce((a, b) => a + b, 0) / gains.length : 0;
  const stdF = fVals.length >= 2
    ? Math.sqrt(fVals.reduce((s, v) => s + (v - avgF) ** 2, 0) / fVals.length)
    : 4;

  const scores = {
    quali: Math.round(clamp(100 - ((avgQ - 1) / 19) * 100, 8, 100)),
    race: Math.round(clamp(100 - ((avgF - 1) / 19) * 100, 8, 100)),
    racecraft: Math.round(clamp(50 + avgGain * 11, 10, 100)),
    consistency: Math.round(clamp(100 - (stdF / 7.5) * 90, 12, 100)),
    points: Math.round(starts ? (inPoints / starts) * 100 : 0),
    reliability: Math.round(starts ? ((starts - dnfs) / starts) * 100 : 100),
  };

  return { id, label, color, scores, avgQ, avgF, avgGain };
}

export function renderTelemetryRadarSVG(dnaA, dnaB) {
  if (!dnaA) return "";
  const W = 376, H = 266, cx = 188, cy = 134, R = 84;
  const angleAt = (i) => -Math.PI / 2 + (i / DNA_AXES.length) * Math.PI * 2;
  const ptAt = (i, val) => {
    const a = angleAt(i);
    const r = (Math.max(6, val) / 100) * R;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  };

  // Concentric hexagonal radar rings
  const webs = [25, 50, 75, 100].map((lvl) => {
    const pts = DNA_AXES.map((_, i) => ptAt(i, lvl).map((v) => v.toFixed(1)).join(",")).join(" ");
    return `<polygon points="${pts}" fill="none" stroke="${lvl === 100 ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.08)"}" stroke-dasharray="${lvl === 50 ? "3 3" : "none"}"/>`;
  }).join("");

  // Radial axes + labels
  const axes = DNA_AXES.map((ax, i) => {
    const [ex, ey] = ptAt(i, 100);
    const [lx, ly] = ptAt(i, 122);
    const anchor = Math.abs(lx - cx) < 10 ? "middle" : lx > cx ? "start" : "end";
    return `<line x1="${cx}" y1="${cy}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="rgba(255,255,255,0.12)"/>
      <text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="${anchor}" class="rd-lbl">${ax.label}</text>`;
  }).join("");

  const polyOf = (dna, dashed = false) => {
    const coords = DNA_AXES.map((ax, i) => ptAt(i, dna.scores[ax.key]));
    const ptsStr = coords.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
    const dots = coords.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${dashed ? 3 : 3.8}" fill="${dna.color}" stroke="#06080f" stroke-width="1.2"/>`).join("");
    return `<polygon points="${ptsStr}" fill="${dna.color}" fill-opacity="${dashed ? 0.14 : 0.24}" stroke="${dna.color}" stroke-width="${dashed ? 1.8 : 2.4}" ${dashed ? 'stroke-dasharray="5 3"' : ""}/>${dots}`;
  };

  const rows = DNA_AXES.map((ax) => {
    const va = dnaA.scores[ax.key];
    const vb = dnaB ? dnaB.scores[ax.key] : null;
    const diff = vb != null ? va - vb : null;
    return `<div class="rd-stat-row">
      <span class="rd-st-name">${ax.label}</span>
      <b class="num" style="color:${dnaA.color}">${va}</b>
      ${vb != null ? `<span class="rd-st-diff num ${diff > 0 ? "up" : diff < 0 ? "down" : ""}">${diff > 0 ? "+" : ""}${diff}</span><b class="num" style="color:${dnaB.color}">${vb}</b>` : ""}
    </div>`;
  }).join("");

  return `
    <div class="rd-layout">
      <svg class="rd-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="6-axis telemetry DNA radar">
        ${webs}${axes}
        ${dnaB ? polyOf(dnaB, true) : ""}
        ${polyOf(dnaA, false)}
      </svg>
      <div class="rd-table">
        <div class="rd-legend">
          <span><i style="background:${dnaA.color}"></i><b>${esc(dnaA.label)}</b></span>
          ${dnaB ? `<span><i style="background:${dnaB.color};border:1px dashed #fff"></i><b>${esc(dnaB.label)}</b></span>` : ""}
        </div>
        ${rows}
      </div>
    </div>`;
}

/* ================= 3. CHAMPIONSHIP POSITION RIVER (ROUND-BY-ROUND BUMP CHART) ================= */
export function computeBumpSeries(season, kind = "driver") {
  const n = season?.rounds?.length || 0;
  if (!n) return [];

  const standings = kind === "team" ? teamStandings(season) : driverStandings(season);
  const top = standings.slice(0, 10);
  const keys = top.map((r) => (kind === "team" ? r.team : r.id));

  // Build cumulative points array per entity across rounds 0..n-1
  const cumMap = new Map();
  for (const r of top) {
    const key = kind === "team" ? r.team : r.id;
    // r.cumulative has length n + 1 (index 0 is 0 before round 1; index i+1 is after round i)
    const arr = r.cumulative && r.cumulative.length >= n + 1
      ? r.cumulative.slice(1, n + 1)
      : Array.from({ length: n }, () => r.points);
    cumMap.set(key, arr);
  }

  // Rank contenders at each round (1..top.length), breaking ties by final standings order
  const rankSeries = new Map(keys.map((k) => [k, []]));
  for (let i = 0; i < n; i++) {
    const ranked = keys.slice().sort((a, b) => {
      const diff = (cumMap.get(b)[i] || 0) - (cumMap.get(a)[i] || 0);
      if (diff !== 0) return diff;
      return keys.indexOf(a) - keys.indexOf(b);
    });
    ranked.forEach((k, pos) => rankSeries.get(k).push(pos + 1));
  }

  return top.map((r) => {
    const key = kind === "team" ? r.team : r.id;
    const ranks = rankSeries.get(key);
    return {
      key,
      label: kind === "team" ? teamName(r.team) : r.code,
      short: kind === "team" ? teamName(r.team).slice(0, 10) : r.code,
      color: colour(r.team),
      points: r.points,
      ranks,
    };
  });
}

export function renderBumpChartSVG(series, rounds) {
  if (!series?.length || !rounds?.length) return `<p class="fine">Not enough rounds for position river.</p>`;
  const n = rounds.length;
  const maxRank = series.length;
  const W = 940, H = 290, m = { l: 54, r: 96, t: 24, b: 28 };
  const x = (i) => m.l + (n > 1 ? (i / (n - 1)) * (W - m.l - m.r) : (W - m.l - m.r) / 2);
  const y = (rk) => m.t + ((rk - 1) / Math.max(1, maxRank - 1)) * (H - m.t - m.b);

  // Background horizontal rank tracks + vertical round ticks
  const hGrid = Array.from({ length: maxRank }, (_, i) => {
    const ry = y(i + 1).toFixed(1);
    return `<line x1="${m.l}" x2="${W - m.r}" y1="${ry}" y2="${ry}" stroke="rgba(255,255,255,0.06)"/>
      <text x="${m.l - 10}" y="${(y(i + 1) + 3).toFixed(1)}" text-anchor="end" class="bmp-ax">P${i + 1}</text>`;
  }).join("");

  const rStep = n > 14 ? 2 : 1;
  const vGrid = rounds.map((r, i) => {
    const rx = x(i).toFixed(1);
    return `<line x1="${rx}" x2="${rx}" y1="${m.t - 6}" y2="${H - m.b + 4}" stroke="rgba(255,255,255,0.04)"/>
      ${i % rStep === 0 || i === n - 1 ? `<text x="${rx}" y="${H - 8}" text-anchor="middle" class="bmp-ax">R${r.round}</text>` : ""}`;
  }).join("");

  // Smooth cubic Bezier rivers for each contender
  const rivers = series.map((s) => {
    let d = "";
    const dots = [];
    for (let i = 0; i < n; i++) {
      const px = x(i), py = y(s.ranks[i]);
      if (i === 0) {
        d = `M${px.toFixed(1)} ${py.toFixed(1)}`;
      } else {
        const prevX = x(i - 1), prevY = y(s.ranks[i - 1]);
        const midX = ((prevX + px) / 2).toFixed(1);
        d += ` C${midX} ${prevY.toFixed(1)}, ${midX} ${py.toFixed(1)}, ${px.toFixed(1)} ${py.toFixed(1)}`;
      }
      const tookLead = s.ranks[i] === 1 && (i === 0 || s.ranks[i - 1] !== 1);
      dots.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${tookLead ? 4.5 : 2.3}" fill="${s.color}" stroke="${tookLead ? "#ffd23f" : "#07090f"}" stroke-width="${tookLead ? 1.8 : 1}"/>`);
    }
    const endY = y(s.ranks[n - 1]);
    return `<g class="bmp-series" data-key="${esc(s.key)}">
      <path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linecap="round" opacity="0.88"/>
      ${dots.join("")}
      <text x="${W - m.r + 8}" y="${(endY + 3.5).toFixed(1)}" fill="${s.color}" class="bmp-end">${esc(s.short)} · ${Number.isInteger(s.points) ? s.points : s.points.toFixed(0)}</text>
    </g>`;
  }).join("");

  return `<svg class="bmp-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Round by round championship position river">
    ${hGrid}${vGrid}${rivers}
  </svg>`;
}

/* ================= 4. FULL-GRID 20 × N SEASON TELEMETRY HEATMAP MATRIX ================= */
export function renderSeasonHeatmapHTML(season, dRows, mode = "finish") {
  if (!season?.rounds?.length || !dRows?.length) return "";
  const rounds = season.rounds;

  const cellFor = (d, i) => {
    if (!d.team[i]) return `<td class="hm-cell hm-none">·</td>`;
    const q = d.q?.[i], f = d.f?.[i];
    if (mode === "quali") {
      if (!q || q <= 0) return `<td class="hm-cell hm-none">–</td>`;
      const cls = q === 1 ? "hm-p1" : q === 2 ? "hm-p2" : q === 3 ? "hm-p3" : q <= 10 ? "hm-pts" : "hm-out";
      return `<td class="hm-cell ${cls}" title="R${i + 1} ${esc(rounds[i].race)}: Qualified P${q}">P${q}</td>`;
    }
    if (mode === "gain") {
      if (f === 0) return `<td class="hm-cell hm-dnf" title="R${i + 1} ${esc(rounds[i].race)}: DNF">NC</td>`;
      if (!q || !f) return `<td class="hm-cell hm-none">–</td>`;
      const g = q - f;
      const cls = g >= 3 ? "hm-g-hi" : g > 0 ? "hm-g-pos" : g === 0 ? "hm-g-zero" : g <= -3 ? "hm-g-lo" : "hm-g-neg";
      return `<td class="hm-cell ${cls}" title="R${i + 1} ${esc(rounds[i].race)}: Q${q} → P${f} (${g >= 0 ? "+" : ""}${g})">${g > 0 ? `+${g}` : g}</td>`;
    }
    // Default: race finish
    if (f === 0) return `<td class="hm-cell hm-dnf" title="R${i + 1} ${esc(rounds[i].race)}: Retired">NC</td>`;
    if (!f || f < 0) return `<td class="hm-cell hm-none">–</td>`;
    const cls = f === 1 ? "hm-p1" : f === 2 ? "hm-p2" : f === 3 ? "hm-p3" : f <= 10 ? "hm-pts" : "hm-out";
    return `<td class="hm-cell ${cls}" title="R${i + 1} ${esc(rounds[i].race)}: Finished P${f} (Grid P${q || "?"})">${f}</td>`;
  };

  return `
    <div class="tablewrap hm-wrap">
      <table class="hm-table">
        <thead>
          <tr>
            <th class="hm-sticky">DRV</th>
            ${rounds.map((r) => `<th title="R${r.round} · ${esc(r.race)}"><span>R${r.round}</span><small>${esc(shortGpCode(r.race))}</small></th>`).join("")}
            <th>PTS</th>
          </tr>
        </thead>
        <tbody>
          ${dRows.slice(0, 22).map((r) => {
            const d = season.drivers[r.id];
            if (!d) return "";
            const col = colour(r.team);
            return `<tr data-hm-drv="${esc(r.id)}" style="--team:${col}">
              <td class="hm-sticky hm-drv"><span class="tick inline" style="background:${col}"></span><b>${esc(r.code)}</b></td>
              ${rounds.map((_, i) => cellFor(d, i)).join("")}
              <td class="hm-pts-col num">${Number.isInteger(r.points) ? r.points : r.points.toFixed(1)}</td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>
    </div>`;
}
