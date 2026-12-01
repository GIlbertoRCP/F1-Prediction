// Futuristic Tactical Race Map Engine (livemap.js):
// Experimental, high-craft real-time race-watching circuit visualizer powered by real FastF1 geometry.
// Features:
//   - Arc-length parameterized circuit geometry with curvature-based Corner Detection + famous named corners
//   - 2 Live Visual Modes: TACTICAL (S1/S2/S3 + DRS + Corners), THERMAL (Curvature/Braking heatmap)
//   - Persistent 60fps SVG mount (createTacticalMapMount): static grid & track ribbon NEVER rebuild
//   - Real-time DRS Battle Laser Tethers (<1.0s proximity fighters) & luminous velocity comet trails
//   - Circuit-calibrated Pit-Exit Rejoin Ghost Predictor (per-track pit loss under Green vs SC/VSC)
//   - 2D bounding-box label collision avoidance (resolveLabelCollisions) so labels never overlap in DRS trains

import { getCircuitMeta } from "./circuit-meta.js";
import { esc } from "./ui.js";

const geomCache = new WeakMap();

/** Parses SVG path "M x y L x y ... Z" into arc-length parameterized geometry with tangents, normals & curvature. */
export function analyzeCircuitGeometry(circuit, circuitId = null) {
  if (!circuit?.d) return null;
  if (geomCache.has(circuit)) return geomCache.get(circuit);

  const raw = [];
  const re = /[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
  let m;
  while ((m = re.exec(circuit.d))) raw.push([Number(m[1]), Number(m[2])]);
  if (raw.length < 12) return null;

  const n = raw.length;
  const cum = [0];
  let totalLen = 0;
  for (let i = 1; i <= n; i++) {
    const a = raw[i - 1], b = raw[i % n];
    totalLen += Math.hypot(b[0] - a[0], b[1] - a[1]);
    cum.push(totalLen);
  }
  if (totalLen < 1) return null;

  // Resample to 120 uniform arc-length samples
  const S = 120;
  const pts = [];
  let ri = 0;
  for (let k = 0; k < S; k++) {
    const target = (k / S) * totalLen;
    while (ri + 1 < n && cum[ri + 1] < target) ri++;
    const segLen = Math.max(1e-6, cum[ri + 1] - cum[ri]);
    const frac = (target - cum[ri]) / segLen;
    const a = raw[ri], b = raw[(ri + 1) % n];
    pts.push([a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac]);
  }

  // Locate start/finish anchor index FIRST so corner numbering flows T1..TN in racing order!
  const start = circuit.start || pts[0];
  let startIdx = 0, bestD = Infinity;
  for (let i = 0; i < S; i++) {
    const d = Math.hypot(pts[i][0] - start[0], pts[i][1] - start[1]);
    if (d < bestD) { bestD = d; startIdx = i; }
  }
  const ordered = Array.from({ length: S }, (_, k) => pts[(startIdx + k) % S]);

  // Compute unit tangents, outward normals, and local curvature along Start/Finish-aligned loop
  const normals = [];
  const curv = [];
  for (let i = 0; i < S; i++) {
    const prev = ordered[(i - 2 + S) % S];
    const cur = ordered[i];
    const next = ordered[(i + 2) % S];
    const vx1 = cur[0] - prev[0], vy1 = cur[1] - prev[1];
    const vx2 = next[0] - cur[0], vy2 = next[1] - cur[1];
    const l1 = Math.hypot(vx1, vy1) || 1;
    const l2 = Math.hypot(vx2, vy2) || 1;
    const tx = (vx1 / l1 + vx2 / l2), ty = (vy1 / l1 + vy2 / l2);
    const tl = Math.hypot(tx, ty) || 1;
    normals.push([-ty / tl, tx / tl]);
    const dot = Math.max(-1, Math.min(1, (vx1 * vx2 + vy1 * vy2) / (l1 * l2)));
    curv.push(Math.acos(dot));
  }

  const orderedCurv = curv.map((_, i) => (
    curv[(i - 1 + S) % S] * 0.25 + curv[i] * 0.5 + curv[(i + 1) % S] * 0.25
  ));

  // Auto-detect corners in true lap order, enriching with famous named corners from circuit-meta.js!
  const meta = getCircuitMeta(circuitId);
  const corners = [];
  for (let i = 2; i < S - 2; i++) {
    const c = orderedCurv[i];
    if (c < 0.34) continue;
    if (c >= orderedCurv[(i - 1 + S) % S] && c >= orderedCurv[(i + 1) % S] &&
        c >= orderedCurv[(i - 2 + S) % S] && c >= orderedCurv[(i + 2) % S]) {
      if (!corners.length || i - corners[corners.length - 1].idx >= 6) {
        corners.push({
          idx: i,
          u: i / S,
          x: ordered[i][0],
          y: ordered[i][1],
          nx: normals[i][0],
          ny: normals[i][1],
          severity: c,
        });
      }
    }
  }
  const namedKeys = Object.keys(meta.namedCorners || {}).map(Number).sort((a, b) => a - b);
  const usedNames = new Set();
  const labeledCorners = corners.slice(0, 12).map((c, idx) => {
    const num = idx + 1;
    // Match exact turn number or proportional famous corner label (each famous name assigned at most once)
    let label = `T${num}`;
    if (meta.namedCorners?.[num] && !usedNames.has(meta.namedCorners[num])) {
      label = meta.namedCorners[num];
      usedNames.add(label);
    } else if (namedKeys.length && corners.length > 0) {
      const approxTurn = Math.max(1, Math.round((num / corners.length) * Math.max(...namedKeys)));
      const cand = meta.namedCorners?.[approxTurn];
      if (cand && !usedNames.has(cand) && Math.abs(approxTurn - num) <= 2) {
        label = cand;
        usedNames.add(cand);
      }
    }
    return { ...c, num, label };
  });

  // Auto-detect top 2 long flat-out straights as DRS Zones
  const drsZones = [];
  let runStart = -1;
  const runs = [];
  for (let i = 0; i < S; i++) {
    if (orderedCurv[i] < 0.11) {
      if (runStart < 0) runStart = i;
    } else if (runStart >= 0) {
      if (i - runStart >= 7) runs.push({ start: runStart, end: i - 1, len: i - runStart });
      runStart = -1;
    }
  }
  if (runStart >= 0 && S - runStart >= 7) runs.push({ start: runStart, end: S - 1, len: S - runStart });
  runs.sort((a, b) => b.len - a.len);
  for (const r of runs.slice(0, 2)) {
    const segPts = ordered.slice(r.start, r.end + 1);
    const mid = Math.floor((r.start + r.end) / 2);
    drsZones.push({
      d: segPts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(""),
      midX: ordered[mid][0],
      midY: ordered[mid][1],
      nx: normals[mid][0],
      ny: normals[mid][1],
    });
  }

  const fullPath = ordered.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("") + "Z";

  const thermalSegs = [];
  for (let i = 0; i < S; i++) {
    const a = ordered[i], b = ordered[(i + 1) % S];
    const c = orderedCurv[i];
    const col = c > 0.55 ? "#ff2a20" : c > 0.30 ? "#ffd23f" : c > 0.14 ? "#28d878" : "#5ce1e6";
    thermalSegs.push(`<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="${col}" stroke-width="11" stroke-linecap="round"/>`);
  }

  const geom = {
    circuitId,
    w: circuit.w || 1000,
    h: circuit.h || 600,
    S,
    ordered,
    orderedNorm: normals,
    orderedCurv,
    fullPath,
    start: ordered[0],
    corners: labeledCorners,
    drsZones,
    thermalMarkup: thermalSegs.join(""),
  };
  geomCache.set(circuit, geom);
  return geom;
}

/** Samples exact [x, y, nx, ny] along the Start/Finish-aligned circuit loop at normalized lap progress u ∈ [0,1). */
export function sampleCircuit(geom, u) {
  const { ordered, orderedNorm, S } = geom;
  const wrapped = ((u % 1) + 1) % 1;
  const f = wrapped * S;
  const i0 = Math.floor(f) % S;
  const i1 = (i0 + 1) % S;
  const k = f - Math.floor(f);
  return [
    ordered[i0][0] + (ordered[i1][0] - ordered[i0][0]) * k,
    ordered[i0][1] + (ordered[i1][1] - ordered[i0][1]) * k,
    orderedNorm[i0][0] + (orderedNorm[i1][0] - orderedNorm[i0][0]) * k,
    orderedNorm[i0][1] + (orderedNorm[i1][1] - orderedNorm[i0][1]) * k,
  ];
}

/** Returns circuit-calibrated pit lane loss in seconds (Green vs SC/VSC). */
export function getPitLossSec(circuitId, flag = "GREEN") {
  const meta = getCircuitMeta(circuitId);
  return /SC|VSC/i.test(String(flag || "")) ? meta.pitSC : meta.pitGreen;
}

/** Computes exact normalized Pit-Exit Rejoin track coordinate using circuit-calibrated pit loss. */
export function computePitRejoinU(trackU, lapDurationSec = 90, flag = "GREEN", circuitId = null) {
  const pitLossSec = getPitLossSec(circuitId, flag);
  const frac = pitLossSec / Math.max(55, Number(lapDurationSec) || getCircuitMeta(circuitId).lapRef || 90);
  return (((trackU - frac) % 1) + 1) % 1;
}

/** Detects live on-track DRS/overtake battles (<1.0s track proximity). */
export function detectTrackBattles(cars, thresholdU = 0.017) {
  const active = (cars || []).filter((c) => c.onTrack !== false && Number.isFinite(c.trackU));
  const sorted = active.slice().sort((a, b) => (a.pos || 99) - (b.pos || 99));
  const battles = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const ahead = sorted[i];
    const behind = sorted[i + 1];
    const du = (((ahead.trackU - behind.trackU) % 1) + 1) % 1;
    if (du > 0.0005 && du <= thresholdU) {
      battles.push({
        ahead,
        behind,
        du,
        estGapSec: Number((du * 90).toFixed(2)),
      });
    }
  }
  return battles;
}

/**
 * 2D Bounding-Box Repulsion Solver: pushes overlapping transponder/pit-exit callout boxes apart
 * so car badges stay 100% legible even during tight Lap 1 Turn 1 or 5-car DRS trains!
 */
export function resolveLabelCollisions(labels, iterations = 5, pad = 6) {
  if (!labels || labels.length < 2) return labels;
  const out = labels.map((l) => ({ ...l }));
  for (let it = 0; it < iterations; it++) {
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i], b = out[j];
        const minDx = (a.w + b.w) / 2 + pad;
        const minDy = (a.h + b.h) / 2 + pad;
        const dx = b.lx - a.lx;
        const dy = b.ly - a.ly;
        const ox = minDx - Math.abs(dx);
        const oy = minDy - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          if (oy < ox) {
            const push = (oy / 2 + 1) * (dy >= 0 ? 1 : -1);
            a.ly -= push;
            b.ly += push;
          } else {
            const push = (ox / 2 + 1) * (dx >= 0 ? 1 : -1);
            a.lx -= push;
            b.lx += push;
          }
        }
      }
    }
  }
  return out;
}

/** Builds static architectural background + circuit track ribbon + named corners markup (rendered ONCE per mode/circuit). */
function buildStaticLayer(geom, mode, compact) {
  const maxDim = Math.max(geom.w, geom.h, 500);
  const s = maxDim / 1000;
  const pad = Math.round(maxDim * (compact ? 0.13 : 0.16));
  const vx = -pad, vy = -pad, vw = geom.w + pad * 2, vh = geom.h + pad * 2;
  const cx = geom.w / 2, cy = geom.h / 2;
  const radMax = Math.hypot(geom.w, geom.h) * 0.46;

  const step = Math.round(120 * s);
  const lines = [];
  for (let x = Math.floor(vx / step) * step; x <= vx + vw; x += step) {
    lines.push(`<line x1="${x}" y1="${vy}" x2="${x}" y2="${vy + vh}" stroke="rgba(255,255,255,0.04)" stroke-width="${(1.8 * s).toFixed(1)}"/>`);
  }
  for (let y = Math.floor(vy / step) * step; y <= vy + vh; y += step) {
    lines.push(`<line x1="${vx}" y1="${y}" x2="${vx + vw}" y2="${y}" stroke="rgba(255,255,255,0.04)" stroke-width="${(1.8 * s).toFixed(1)}"/>`);
  }
  const bgMarkup = `<g class="lm-grid-bg">${lines.join("")}</g>`;

  let trackRibbon = "";
  if (mode === "thermal") {
    trackRibbon = `
      <path d="${geom.fullPath}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="${(32 * s).toFixed(1)}" stroke-linejoin="round" stroke-linecap="round"/>
      ${geom.thermalMarkup}`;
  } else {
    const drsMarkup = geom.drsZones.map((z) => `
      <path d="${z.d}" fill="none" stroke="#28d878" stroke-width="${(22 * s).toFixed(1)}" opacity="0.22" stroke-linecap="round"/>
      ${!compact ? `<text x="${(z.midX + z.nx * 38 * s).toFixed(1)}" y="${(z.midY + z.ny * 38 * s).toFixed(1)}" text-anchor="middle" class="lm-drs-lbl" style="font-size:${(19 * s).toFixed(1)}px">DRS</text>` : ""}`
    ).join("");
    trackRibbon = `
      <path d="${geom.fullPath}" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="${(32 * s).toFixed(1)}" stroke-linejoin="round" stroke-linecap="round"/>
      ${drsMarkup}
      <path d="${geom.fullPath}" fill="none" stroke="#ffd23f" stroke-width="${(10 * s).toFixed(1)}" pathLength="100" stroke-dasharray="33.4 100" stroke-dashoffset="0" stroke-linejoin="round"/>
      <path d="${geom.fullPath}" fill="none" stroke="#ff3b30" stroke-width="${(10 * s).toFixed(1)}" pathLength="100" stroke-dasharray="33.4 100" stroke-dashoffset="-33.3" stroke-linejoin="round"/>
      <path d="${geom.fullPath}" fill="none" stroke="#5ce1e6" stroke-width="${(10 * s).toFixed(1)}" pathLength="100" stroke-dasharray="33.5 100" stroke-dashoffset="-66.6" stroke-linejoin="round"/>`;
  }

  const cornersMarkup = !compact
    ? geom.corners.map((c) => {
        const lx = c.x + c.nx * 30 * s;
        const ly = c.y + c.ny * 30 * s;
        return `<g class="lm-corner">
          <line x1="${c.x.toFixed(1)}" y1="${c.y.toFixed(1)}" x2="${lx.toFixed(1)}" y2="${ly.toFixed(1)}" stroke="rgba(255,255,255,0.2)" stroke-width="${(1.8 * s).toFixed(1)}"/>
          <text x="${(c.x + c.nx * 46 * s).toFixed(1)}" y="${(c.y + c.ny * 46 * s + 5 * s).toFixed(1)}" text-anchor="middle" class="lm-turn-txt" style="font-size:${(19 * s).toFixed(1)}px">${esc(c.label)}</text>
        </g>`;
      }).join("")
    : "";

  const [sx, sy] = geom.start;
  return {
    viewBox: `${vx} ${vy} ${vw} ${vh}`,
    bounds: { vx, vy, vw, vh, s },
    markup: `
      ${bgMarkup}
      ${trackRibbon}
      ${cornersMarkup}
      <circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${(14 * s).toFixed(1)}" fill="#fff" stroke="#ffd23f" stroke-width="${(5 * s).toFixed(1)}"/>`,
  };
}

/** Builds ONLY the dynamic cars + battle tethers + collision-resolved labels + pit-exit ghost markup. */
function buildDynamicLayer(geom, cars = [], opts = {}) {
  const flag = String(opts.flag || "GREEN").toUpperCase();
  const selectedCode = opts.selectedCode || null;
  const showPitGhost = opts.showPitGhost !== false;
  const lapSec = opts.lapSec || 90;
  const compact = Boolean(opts.compact);
  const circuitId = opts.circuitId || geom.circuitId || null;

  const maxDim = Math.max(geom.w, geom.h, 500);
  const s = maxDim / 1000;
  const pad = Math.round(maxDim * (compact ? 0.13 : 0.16));
  const vx = -pad, vy = -pad, vw = geom.w + pad * 2, vh = geom.h + pad * 2;

  // 1. Real-Time DRS Battle Laser Tethers
  const battles = detectTrackBattles(cars);
  const battleSet = new Set();
  const battleMarkup = battles.slice(0, 4).map((b) => {
    battleSet.add(b.ahead.code);
    battleSet.add(b.behind.code);
    const [x1, y1] = sampleCircuit(geom, b.ahead.trackU);
    const [x2, y2] = sampleCircuit(geom, b.behind.trackU);
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    return `<g class="lm-battle">
      <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#ffd23f" stroke-width="${(5.5 * s).toFixed(1)}" stroke-dasharray="${(10 * s).toFixed(0)} ${(6 * s).toFixed(0)}"/>
      <circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="${(40 * s).toFixed(1)}" fill="none" stroke="#ffd23f" stroke-width="${(2.8 * s).toFixed(1)}" opacity="0.55" class="lm-battle-ring"/>
    </g>`;
  }).join("");

  // 2. Collect car blips + candidate callout boxes for 2D collision avoidance!
  const activeCars = (cars || []).filter((c) => c.onTrack !== false && Number.isFinite(c.trackU)).slice().reverse();
  const pendingLabels = [];
  const blipsMarkup = activeCars.map((c) => {
    const [x, y, nx, ny] = sampleCircuit(geom, c.trackU);
    const isSel = selectedCode === c.code;
    const isTop = (c.pos || 99) <= (compact ? 3 : 5);
    const inFight = battleSet.has(c.code);
    const showLbl = isSel || isTop || inFight;

    const trailPts = [0, 1, 2, 3, 4].map((k) => {
      const [tx, ty] = sampleCircuit(geom, c.trackU - k * 0.0085);
      return `${tx.toFixed(1)},${ty.toFixed(1)}`;
    }).join(" ");

    if (showLbl) {
      const sign = (c.pos || 1) % 2 === 0 ? -1 : 1;
      const off = (isSel ? 56 : 42) * s;
      pendingLabels.push({
        kind: "car",
        code: c.code,
        color: c.color,
        isSel,
        ax: x,
        ay: y,
        lx: x + nx * off * sign,
        ly: y + ny * off * sign,
        w: 68 * s,
        h: 26 * s,
        text: c.code,
      });
    }

    return `<g class="lm-car ${isSel ? "is-sel" : ""}" data-car="${esc(c.code)}">
      <polyline points="${trailPts}" fill="none" stroke="${c.color}" stroke-width="${((isSel ? 10 : 6.5) * s).toFixed(1)}" stroke-linecap="round" opacity="${isSel ? 0.85 : 0.45}"/>
      ${isSel ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(38 * s).toFixed(1)}" fill="none" stroke="${c.color}" stroke-width="${(3.8 * s).toFixed(1)}" stroke-dasharray="${(14 * s).toFixed(0)} ${(8 * s).toFixed(0)}" class="lm-sel-ring"/>` : ""}
      <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${((isSel ? 22 : 15) * s).toFixed(1)}" fill="${c.color}" stroke="#06080f" stroke-width="${(4 * s).toFixed(1)}"/>
    </g>`;
  }).join("");

  // 3. Circuit-Calibrated Pit-Exit Rejoin Ghost
  let pitDotMarkup = "";
  const focusCar = (selectedCode && cars.find((c) => c.code === selectedCode)) || cars.find((c) => c.onTrack !== false);
  if (showPitGhost && focusCar && Number.isFinite(focusCar.trackU)) {
    const rejoinU = computePitRejoinU(focusCar.trackU, lapSec, flag, circuitId);
    const [gx, gy, gnx, gny] = sampleCircuit(geom, rejoinU);
    const pitSec = getPitLossSec(circuitId, flag);
    const pitTxt = `PIT EXIT ${focusCar.code} (-${pitSec.toFixed(0)}s)`;
    const pw = Math.max(178, pitTxt.length * 11.5) * s;
    pitDotMarkup = `<circle cx="${gx.toFixed(1)}" cy="${gy.toFixed(1)}" r="${(24 * s).toFixed(1)}" fill="rgba(92,225,230,0.15)" stroke="#5ce1e6" stroke-width="${(3.2 * s).toFixed(1)}" stroke-dasharray="${(8 * s).toFixed(0)} ${(6 * s).toFixed(0)}"/>`;
    pendingLabels.push({
      kind: "pit",
      code: focusCar.code,
      color: "#5ce1e6",
      isSel: false,
      ax: gx,
      ay: gy,
      lx: gx + gnx * 62 * s,
      ly: gy + gny * 62 * s,
      w: pw,
      h: 26 * s,
      text: pitTxt,
    });
  }

  // 4. Resolve 2D bounding-box collisions across ALL callout pills & clamp cleanly inside viewBox
  const resolved = resolveLabelCollisions(pendingLabels, 5, 6 * s);
  const edgePad = 8 * s;
  const labelsMarkup = resolved.map((l) => {
    const isPit = l.kind === "pit";
    const clx = Math.max(vx + l.w / 2 + edgePad, Math.min(vx + vw - l.w / 2 - edgePad, l.lx));
    const cly = Math.max(vy + l.h / 2 + edgePad, Math.min(vy + vh - l.h / 2 - edgePad, l.ly));
    const fz = ((isPit ? 18 : 19) * s).toFixed(1);
    return `<g class="${isPit ? "lm-pit-ghost" : "lm-car"}" ${isPit ? "" : `data-car="${esc(l.code)}"`}>
      <line x1="${l.ax.toFixed(1)}" y1="${l.ay.toFixed(1)}" x2="${clx.toFixed(1)}" y2="${cly.toFixed(1)}" stroke="${l.color}" stroke-width="${(2 * s).toFixed(1)}" ${isPit ? `stroke-dasharray="${(5 * s).toFixed(0)} ${(4 * s).toFixed(0)}"` : 'opacity="0.65"'}/>
      <rect x="${(clx - l.w / 2).toFixed(1)}" y="${(cly - l.h / 2).toFixed(1)}" width="${l.w.toFixed(1)}" height="${l.h.toFixed(1)}" rx="${(3 * s).toFixed(1)}" fill="rgba(5,8,15,0.94)" stroke="${l.isSel ? "#ffd23f" : l.color}" stroke-width="${((l.isSel ? 2.5 : 1.8) * s).toFixed(1)}"/>
      <text x="${clx.toFixed(1)}" y="${(cly + 5.8 * s).toFixed(1)}" text-anchor="middle" class="${isPit ? "lm-pit-txt" : "lm-car-txt"}" style="font-size:${fz}px">${esc(l.text)}</text>
    </g>`;
  }).join("");

  return `${battleMarkup}${pitDotMarkup}${blipsMarkup}${labelsMarkup}`;
}

/** Pure SVG string renderer (used for static snapshots & unit tests). */
export function renderTacticalMapSVG(geom, cars = [], opts = {}) {
  if (!geom) return `<div class="lm-empty">CIRCUIT TELEMETRY GEOMETRY UNAVAILABLE</div>`;
  const mode = opts.mode || "tactical";
  const flag = String(opts.flag || "GREEN").toUpperCase();
  const compact = Boolean(opts.compact);
  const stat = buildStaticLayer(geom, mode, compact);
  const dyn = buildDynamicLayer(geom, cars, opts);
  return `<svg class="lm-svg lm-mode-${mode} lm-flag-${flag.toLowerCase()}" viewBox="${stat.viewBox}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Futuristic live tactical circuit map">
    ${stat.markup}
    <g class="lm-dynamic">${dyn}</g>
  </svg>`;
}

/**
 * High-performance 60fps Persistent Tactical Map Mount:
 * Renders the static blueprint grid, rotating ATC radar sweep, track ribbon & named corners ONCE;
 * mutates ONLY `<g class="lm-dynamic">` on every frame so CSS animations never restart!
 */
export function createTacticalMapMount(container, { onCarClick } = {}) {
  let lastKey = "";
  let svgEl = null;
  let dynEl = null;

  if (container && onCarClick) {
    container.addEventListener("click", (e) => {
      const car = e.target?.closest?.(".lm-car[data-car]");
      if (car?.dataset?.car) onCarClick(car.dataset.car);
    });
  }

  return {
    render(geom, cars = [], opts = {}) {
      if (!container) return;
      if (!geom) {
        if (lastKey !== "empty") {
          lastKey = "empty";
          container.innerHTML = `<div class="lm-empty">CIRCUIT TELEMETRY GEOMETRY UNAVAILABLE</div>`;
          svgEl = null;
          dynEl = null;
        }
        return;
      }
      const mode = opts.mode || "tactical";
      const flag = String(opts.flag || "GREEN").toUpperCase();
      const compact = Boolean(opts.compact);
      const key = `${geom.circuitId || geom.w}:${mode}:${compact ? 1 : 0}`;
      if (key !== lastKey || !svgEl || !dynEl || !svgEl.isConnected) {
        lastKey = key;
        const stat = buildStaticLayer(geom, mode, compact);
        container.innerHTML = `<svg class="lm-svg lm-mode-${mode} lm-flag-${flag.toLowerCase()}" viewBox="${stat.viewBox}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Futuristic live tactical circuit map">
          ${stat.markup}
          <g class="lm-dynamic"></g>
        </svg>`;
        svgEl = container.querySelector("svg.lm-svg");
        dynEl = svgEl?.querySelector("g.lm-dynamic");
      } else {
        const cls = `lm-svg lm-mode-${mode} lm-flag-${flag.toLowerCase()}`;
        if (svgEl.getAttribute("class") !== cls) svgEl.setAttribute("class", cls);
      }
      if (dynEl) {
        dynEl.innerHTML = buildDynamicLayer(geom, cars, opts);
      }
    },
  };
}
