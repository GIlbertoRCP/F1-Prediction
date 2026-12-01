// Deep-Dive Driver & Constructor Season Telemetry Dashboard:
// - Team-livery Hero Banner + 4 instant Gap/Share/Teammate KPI cells
// - 4 Round-by-Round Micro-Bar Telemetry Cards (Wins, Podiums, Season Points, Poles)
// - Concentric Radial Season Performance SVG (In Points, Podiums, Wins, Poles, DNF)
// - Race Finishes in the Points Donut Chart SVG
// - P1–P20 + NC Finish Position Distribution Histogram (with P10 points cutoff line)
// - Points Evolution vs. Previous Season dual-curve SVG chart
// - Round-by-Round Grid vs. Finish Racecraft Delta Bar Chart
// Works for BOTH any individual Driver AND any Constructor (Team).

import { exportRadarCardPNG } from "./export-card.js";
import { sfx } from "./fx.js";
import { colour, teamName } from "./names.js";
import { computeSeasonDNA, raceToCircuitId, renderTelemetryRadarSVG, renderWorldTourRibbonHTML } from "./season-visuals.js";
import { stage } from "./stage3d.js";
import { driverStandings, teamStandings } from "./standings.js";
import { driverName, esc, store } from "./ui.js";

const fmtPts = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

/** Computes full round-by-round telemetry arrays for a single driver in a season. */
function computeDriverProfile(data, year, driverId) {
  const season = data[year];
  const prevSeason = data[String(Number(year) - 1)] || null;
  const d = season?.drivers?.[driverId];
  if (!d) return null;

  const dRows = driverStandings(season);
  const tRows = teamStandings(season);
  const rank = dRows.findIndex((r) => r.id === driverId) + 1;
  const row = dRows[rank - 1];
  const leader = dRows[0];
  const n = season.rounds.length;

  // Primary team for this driver
  let teamId = null;
  for (let i = n - 1; i >= 0; i--) if (d.team[i]) { teamId = d.team[i]; break; }
  const teamRow = tRows.find((t) => t.team === teamId);

  // Main teammate (most shared rounds)
  const mates = Object.keys(season.drivers)
    .filter((id) => id !== driverId)
    .map((id) => ({
      id,
      shared: season.drivers[id].team.filter((t, i) => t && t === d.team[i]).length,
    }))
    .filter((m) => m.shared > 0)
    .sort((a, b) => b.shared - a.shared);
  const mateId = mates[0]?.id || null;
  const mateRow = mateId ? dRows.find((r) => r.id === mateId) : null;

  const perRound = [];
  const finishCounts = {};
  let starts = 0, wins = 0, podiums = 0, poles = 0, inPoints = 0, dnfs = 0;
  let fSum = 0, fN = 0, bestFin = Infinity, sprintPts = 0;

  for (let i = 0; i < n; i++) {
    if (!d.team[i]) {
      perRound.push({ r: i + 1, race: season.rounds[i].race, raced: false, pts: 0, sp: 0, f: null, q: null, dnf: false, gain: 0 });
      continue;
    }
    starts++;
    const f = d.f?.[i];
    const q = d.q?.[i];
    const rp = d.pts?.[i] ?? d.p?.[i] ?? 0;
    const sp = d.spts?.[i] ?? d.s?.[i] ?? 0;
    sprintPts += sp;
    const dnf = f === 0;
    if (dnf) {
      dnfs++;
      finishCounts.NC = (finishCounts.NC || 0) + 1;
    } else if (f > 0) {
      if (f === 1) wins++;
      if (f <= 3) podiums++;
      if (f <= 10) inPoints++;
      if (f < bestFin) bestFin = f;
      fSum += f;
      fN++;
      finishCounts[`P${f}`] = (finishCounts[`P${f}`] || 0) + 1;
    }
    if (q === 1) poles++;
    const gain = !dnf && q > 0 && f > 0 ? q - f : 0;
    perRound.push({ r: i + 1, race: season.rounds[i].race, raced: true, pts: rp + sp, sp, f, q, dnf, gain });
  }

  // Previous season cumulative points for comparison
  const prevRow = prevSeason ? driverStandings(prevSeason).find((r) => r.id === driverId) : null;
  const avgPts = starts ? row.points / starts : 0;
  const mateStarts = mateId ? season.drivers[mateId].team.filter(Boolean).length : 0;
  const mateAvg = mateRow && mateStarts ? mateRow.points / mateStarts : null;

  return {
    kind: "driver",
    id: driverId,
    title: driverName(driverId),
    code: d.code,
    subtitle: teamName(teamId),
    color: colour(teamId),
    rank,
    points: row.points,
    sprintPts,
    starts,
    wins,
    podiums,
    poles,
    inPoints,
    dnfs,
    bestFin: Number.isFinite(bestFin) ? `P${bestFin}` : "–",
    avgFin: fN ? (fSum / fN).toFixed(1) : "–",
    avgPts,
    finishCounts,
    perRound,
    cumulative: row.cumulative,
    prevCumulative: prevRow?.cumulative || null,
    prevYear: prevRow ? String(Number(year) - 1) : null,
    kpis: [
      {
        label: "GAP TO LEADER",
        value: rank === 1 ? "LEADER" : `-${fmtPts(leader.points - row.points)} pts`,
        sub: rank === 1 ? (dRows[1] ? `+${fmtPts(row.points - dRows[1].points)} ahead of ${dRows[1].code}` : "Championship lead") : `behind ${driverName(leader.id)}`,
      },
      {
        label: "TEAM SHARE",
        value: teamRow && teamRow.points > 0 ? `${((row.points / teamRow.points) * 100).toFixed(1)}%` : "–",
        sub: teamRow ? `of ${teamName(teamId)} (${fmtPts(row.points)}/${fmtPts(teamRow.points)})` : "",
        barPct: teamRow && teamRow.points > 0 ? (row.points / teamRow.points) * 100 : null,
      },
      {
        label: "GAP TO TEAMMATE",
        value: mateRow ? `${row.points - mateRow.points >= 0 ? "+" : ""}${fmtPts(row.points - mateRow.points)} pts` : "–",
        sub: mateId ? `${row.points >= mateRow.points ? "ahead of" : "behind"} ${driverName(mateId)}` : "No teammate",
      },
      {
        label: "AVG PTS VS TEAMMATE",
        value: mateAvg != null ? `${avgPts - mateAvg >= 0 ? "+" : ""}${(avgPts - mateAvg).toFixed(1)}` : avgPts.toFixed(1),
        sub: mateAvg != null ? `${avgPts.toFixed(1)} vs ${mateAvg.toFixed(1)} per round` : "pts per round",
      },
    ],
  };
}

/** Computes full round-by-round telemetry arrays for a Constructor (Team) in a season. */
function computeTeamProfile(data, year, teamId) {
  const season = data[year];
  const prevSeason = data[String(Number(year) - 1)] || null;
  const tRows = teamStandings(season);
  const rank = tRows.findIndex((r) => r.team === teamId) + 1;
  if (rank <= 0) return null;
  const row = tRows[rank - 1];
  const leader = tRows[0];
  const n = season.rounds.length;
  const allDrvs = Object.entries(season.drivers);

  const perRound = [];
  const finishCounts = {};
  let entries = 0, wins = 0, podiums = 0, poles = 0, inPoints = 0, dnfs = 0;
  let fSum = 0, fN = 0, bestFin = Infinity, doublePts = 0, roundsRaced = 0, sprintPts = 0;
  const roster = new Map();

  for (let i = 0; i < n; i++) {
    let rdPts = 0, rdSp = 0, rdBestF = Infinity, rdBestQ = Infinity, rdDnf = false, rdEntries = 0, rdScorers = 0, rdGain = 0;
    for (const [did, d] of allDrvs) {
      if (d.team[i] !== teamId) continue;
      rdEntries++;
      entries++;
      const rp = d.pts?.[i] ?? d.p?.[i] ?? 0;
      const sp = d.spts?.[i] ?? d.s?.[i] ?? 0;
      rdPts += rp + sp;
      rdSp += sp;
      sprintPts += sp;
      roster.set(did, (roster.get(did) || 0) + rp + sp);
      if (rp > 0) rdScorers++;
      const f = d.f?.[i], q = d.q?.[i];
      if (q === 1) poles++;
      if (q > 0 && q < rdBestQ) rdBestQ = q;
      if (f === 0) {
        dnfs++;
        rdDnf = true;
        finishCounts.NC = (finishCounts.NC || 0) + 1;
      } else if (f > 0) {
        if (f === 1) wins++;
        if (f <= 3) podiums++;
        if (f <= 10) inPoints++;
        if (f < bestFin) bestFin = f;
        if (f < rdBestF) rdBestF = f;
        fSum += f;
        fN++;
        finishCounts[`P${f}`] = (finishCounts[`P${f}`] || 0) + 1;
        if (q > 0) rdGain += q - f;
      }
    }
    if (rdEntries) {
      roundsRaced++;
      if (rdScorers >= 2) doublePts++;
    }
    perRound.push({
      r: i + 1,
      race: season.rounds[i].race,
      raced: rdEntries > 0,
      pts: rdPts,
      sp: rdSp,
      f: Number.isFinite(rdBestF) ? rdBestF : (rdDnf ? 0 : null),
      q: Number.isFinite(rdBestQ) ? rdBestQ : null,
      dnf: rdDnf && !Number.isFinite(rdBestF),
      gain: rdEntries ? rdGain / rdEntries : 0,
    });
  }

  const prevRow = prevSeason ? teamStandings(prevSeason).find((r) => r.team === teamId) : null;
  const members = [...roster.entries()].sort((a, b) => b[1] - a[1]);
  const leadShare = members[0] && row.points > 0 ? ((members[0][1] / row.points) * 100).toFixed(1) : "50.0";
  const rival = rank === 1 ? tRows[1] : tRows[rank - 2];

  return {
    kind: "team",
    id: teamId,
    title: teamName(teamId),
    code: "WCC",
    subtitle: members.map(([id]) => season.drivers[id]?.code).filter(Boolean).join(" · "),
    color: colour(teamId),
    rank,
    points: row.points,
    sprintPts,
    starts: entries,
    wins,
    podiums,
    poles,
    inPoints,
    dnfs,
    bestFin: Number.isFinite(bestFin) ? `P${bestFin}` : "–",
    avgFin: fN ? (fSum / fN).toFixed(1) : "–",
    avgPts: roundsRaced ? row.points / roundsRaced : 0,
    finishCounts,
    perRound,
    cumulative: row.cumulative,
    prevCumulative: prevRow?.cumulative || null,
    prevYear: prevRow ? String(Number(year) - 1) : null,
    kpis: [
      {
        label: "GAP TO WCC LEAD",
        value: rank === 1 ? "LEADER" : `-${fmtPts(leader.points - row.points)} pts`,
        sub: rank === 1 ? (tRows[1] ? `+${fmtPts(row.points - tRows[1].points)} ahead of ${teamName(tRows[1].team)}` : "Constructors lead") : `behind ${teamName(leader.team)}`,
      },
      {
        label: "2-CAR POINTS RATE",
        value: `${roundsRaced ? Math.round((doublePts / roundsRaced) * 100) : 0}%`,
        sub: `${doublePts} of ${roundsRaced} rounds both cars scored`,
        barPct: roundsRaced ? (doublePts / roundsRaced) * 100 : 0,
      },
      {
        label: "LEAD DRIVER SHARE",
        value: `${leadShare}%`,
        sub: members[0] ? `${season.drivers[members[0][0]]?.code} (${fmtPts(members[0][1])} pts)` : "",
        barPct: Number(leadShare),
      },
      {
        label: "RELIABILITY RATE",
        value: `${entries ? Math.round(((entries - dnfs) / entries) * 100) : 100}%`,
        sub: `${dnfs} DNF${dnfs === 1 ? "" : "s"} across ${entries} starts${rival ? ` · vs ${teamName(rival.team)}` : ""}`,
      },
    ],
  };
}

/** Micro round-by-round bar strip matching the top KPI cards in the reference dashboard. */
function microBarStrip(perRound, color, extractor, maxVal = 1) {
  return `<div class="dt-microbars" aria-hidden="true">${perRound.map((rd) => {
    if (!rd.raced) return `<i class="mb-off" title="R${rd.r} ${esc(rd.race)}"></i>`;
    if (rd.dnf) return `<i class="mb-dnf" style="height:18%" title="R${rd.r} ${esc(rd.race)}: DNF"></i>`;
    const val = extractor(rd);
    const h = val > 0 ? Math.max(22, Math.min(100, (val / Math.max(1, maxVal)) * 100)) : 8;
    const cls = val > 0 ? "mb-hit" : "mb-zero";
    return `<i class="${cls}" style="height:${h.toFixed(0)}%;${val > 0 ? `background:${color}` : ""}" title="R${rd.r} ${esc(rd.race)}: ${val}"></i>`;
  }).join("")}</div>`;
}

/** Concentric Radial Season Performance SVG (In Points, Podiums, Wins, Poles, DNF). */
function concentricPerfSVG(p) {
  const denom = Math.max(1, p.starts);
  const rings = [
    { label: "In Points", val: p.inPoints, col: "#e5e7eb", r: 78 },
    { label: "Podiums", val: p.podiums, col: p.color, r: 64 },
    { label: "Wins", val: p.wins, col: "#ffd23f", r: 50 },
    { label: "Poles", val: p.poles, col: "#b95cf4", r: 36 },
    { label: "DNF", val: p.dnfs, col: "#ff3b30", r: 22 },
  ];
  const cx = 112, cy = 104;
  return `<svg class="dt-concentric" viewBox="0 0 220 204" role="img" aria-label="Season performance concentric rings">
    ${rings.map((rg) => {
      const C = 2 * Math.PI * rg.r;
      const frac = Math.min(0.96, rg.val / denom);
      const len = C * frac;
      // Compute badge angle at end of arc (starting from -90 deg / top)
      const angle = -Math.PI / 2 + frac * Math.PI * 2;
      const bx = cx + Math.cos(angle) * rg.r;
      const by = cy + Math.sin(angle) * rg.r;
      return `
        <circle cx="${cx}" cy="${cy}" r="${rg.r}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="9"/>
        ${rg.val > 0 ? `<circle cx="${cx}" cy="${cy}" r="${rg.r}" fill="none" stroke="${rg.col}" stroke-width="9" stroke-linecap="round"
          stroke-dasharray="${len.toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>
        <circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="8" fill="${rg.col}" stroke="#07080b" stroke-width="1.5"/>
        <text x="${bx.toFixed(1)}" y="${(by + 3).toFixed(1)}" text-anchor="middle" class="dt-ring-num">${rg.val}</text>` : ""}
        <text x="${cx - 10}" y="${cy - rg.r + 3}" text-anchor="end" class="dt-ring-lab">${rg.label}</text>`;
    }).join("")}
  </svg>`;
}

/** Race Finishes in the Points Donut Chart SVG. */
function pointsDonutSVG(p) {
  const total = Math.max(1, p.starts);
  const pctIn = Math.round((p.inPoints / total) * 100);
  const outPts = Math.max(0, total - p.inPoints);
  const r = 68, C = 2 * Math.PI * r;
  const inLen = (p.inPoints / total) * C;
  return `<svg class="dt-donut" viewBox="0 0 190 190" role="img" aria-label="${pctIn}% finishes in the points">
    <circle cx="95" cy="95" r="${r}" fill="none" stroke="rgba(244,245,247,0.88)" stroke-width="24"/>
    <circle cx="95" cy="95" r="${r}" fill="none" stroke="${p.color}" stroke-width="24"
      stroke-dasharray="${inLen.toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 95 95)"/>
    <circle cx="95" cy="95" r="56" fill="none" stroke="#07080b" stroke-width="2"/>
    <text x="95" y="101" text-anchor="middle" class="dt-donut-pct">${pctIn}%</text>
    <text x="95" y="118" text-anchor="middle" class="dt-donut-sub">${p.inPoints} IN · ${outPts} OUT</text>
  </svg>`;
}

/** P1–P20 + NC Finish Position Distribution Horizontal Histogram. */
function finishHistogramHTML(p) {
  const slots = [];
  for (let pos = 1; pos <= 20; pos++) slots.push(`P${pos}`);
  slots.push("NC");
  const maxC = Math.max(1, ...slots.map((k) => p.finishCounts[k] || 0));
  return `<div class="dt-hist">${slots.map((slot) => {
    const c = p.finishCounts[slot] || 0;
    const w = c ? Math.max(6, (c / maxC) * 100) : 0;
    const isCutoff = slot === "P10";
    const isNC = slot === "NC";
    return `<div class="dt-hrow ${isCutoff ? "cutoff" : ""} ${isNC ? "is-nc" : ""}">
      <span class="dt-hlab num">${slot}</span>
      <span class="dt-htrack">${c ? `<i style="width:${w.toFixed(1)}%;background:${isNC ? "#ff3b30" : p.color}"><b class="num">${c}</b></i>` : ""}</span>
    </div>`;
  }).join("")}</div>`;
}

/** Dual-season Points Evolution SVG (Current Season vs. Previous Season). */
function pointsEvolutionSVG(p, year) {
  const cur = p.cumulative || [];
  const prev = p.prevCumulative || [];
  const n = Math.max(cur.length, prev.length) - 1;
  if (n < 1) return `<p class="fine">Not enough rounds yet.</p>`;
  const W = 520, H = 195, m = { l: 38, r: 22, t: 16, b: 24 };
  const ymax = Math.max(25, ...cur, ...prev) * 1.08;
  const x = (i) => m.l + (i / n) * (W - m.l - m.r);
  const y = (v) => H - m.b - (v / ymax) * (H - m.t - m.b);
  const step = [25, 50, 100, 150, 200].find((s) => ymax / s <= 5) || 200;

  const grid = [];
  for (let v = 0; v <= ymax; v += step) {
    grid.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--rule)" stroke-dasharray="3 4"/>
      <text x="${m.l - 6}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end">${v}</text>`);
  }
  const toPath = (arr) => arr.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  const curD = cur.length ? toPath(cur) : "";
  const prevD = prev.length ? toPath(prev) : "";

  return `<svg class="dt-evo" viewBox="0 0 ${W} ${H}" role="img" aria-label="Points evolution vs previous season">
    ${grid.join("")}
    ${prevD ? `<path d="${prevD}" fill="none" stroke="rgba(154,163,181,0.55)" stroke-width="1.8" stroke-dasharray="5 4"/>` : ""}
    ${curD ? `<path d="${curD}" fill="none" stroke="${p.color}" stroke-width="2.6" stroke-linejoin="round"/>
      <circle cx="${x(cur.length - 1).toFixed(1)}" cy="${y(cur[cur.length - 1]).toFixed(1)}" r="4.5" fill="${p.color}" stroke="#fff" stroke-width="1.5"/>` : ""}
    <text x="${m.l}" y="11" fill="${p.color}" font-weight="700">━ ${esc(year)} (${fmtPts(p.points)} pts)</text>
    ${p.prevYear ? `<text x="${m.l + 135}" y="11" fill="var(--slate)">┄ ${esc(p.prevYear)} (${fmtPts(prev[prev.length - 1] || 0)} pts)</text>` : ""}
  </svg>`;
}

/** Round-by-Round Grid vs. Finish Racecraft Gain/Loss Bar Chart SVG. */
function racecraftGainSVG(p) {
  const rds = p.perRound;
  if (!rds.length) return "";
  const W = 520, H = 195, m = { l: 34, r: 12, t: 18, b: 24 };
  const midY = m.t + (H - m.t - m.b) / 2;
  const maxG = Math.max(5, ...rds.map((r) => Math.abs(r.gain || 0)));
  const bw = Math.max(4, (W - m.l - m.r) / rds.length - 3);

  const bars = rds.map((r, i) => {
    const cx = m.l + (i + 0.5) * ((W - m.l - m.r) / rds.length);
    if (!r.raced) return "";
    if (r.dnf) {
      return `<rect x="${(cx - bw / 2).toFixed(1)}" y="${(midY - 3).toFixed(1)}" width="${bw.toFixed(1)}" height="6" fill="#ff3b30"><title>R${r.r} ${esc(r.race)}: DNF</title></rect>`;
    }
    const g = r.gain || 0;
    const h = (Math.abs(g) / maxG) * ((H - m.t - m.b) / 2 - 4);
    const y0 = g >= 0 ? midY - h : midY;
    const col = g > 0 ? p.color : g < 0 ? "#ffd23f" : "rgba(154,163,181,0.35)";
    return `<rect x="${(cx - bw / 2).toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(2, h).toFixed(1)}" fill="${col}">
      <title>R${r.r} ${esc(r.race)}: ${g >= 0 ? "+" : ""}${g.toFixed(1)} places</title></rect>`;
  }).join("");

  return `<svg class="dt-evo" viewBox="0 0 ${W} ${H}" role="img" aria-label="Positions gained or lost per race">
    <line x1="${m.l}" x2="${W - m.r}" y1="${midY}" y2="${midY}" stroke="var(--rule-strong)"/>
    <text x="${m.l - 6}" y="${m.t + 6}" text-anchor="end">+${Math.round(maxG)}</text>
    <text x="${m.l - 6}" y="${midY + 3}" text-anchor="end">0</text>
    <text x="${m.l - 6}" y="${H - m.b}" text-anchor="end">-${Math.round(maxG)}</text>
    ${bars}
    <text x="${m.l}" y="11" fill="var(--slate)">POSITIONS GAINED (+) / LOST (−) FROM QUALIFYING GRID · RED = DNF</text>
  </svg>`;
}

export function renderSeasonDeepDive(container, data, year, { initialKind = "driver", initialId = null } = {}) {
  if (!container || !data?.[year]) return;
  const season = data[year];
  const dRows = driverStandings(season);
  const tRows = teamStandings(season);

  let kind = initialKind;
  let selectedId = initialId || (kind === "driver" ? dRows[0]?.id : tRows[0]?.team);

  container.innerHTML = `
    <div class="dt-bar">
      <span class="seg" role="group" aria-label="Telemetry profile type">
        <button type="button" id="dt-kind-d" aria-pressed="${kind === "driver"}">Driver Telemetry</button>
        <button type="button" id="dt-kind-t" aria-pressed="${kind === "team"}">Constructor Telemetry</button>
      </span>
      <label class="select">Inspect
        <select id="dt-entity"></select>
      </label>
    </div>
    <div id="dt-stage"></div>`;

  const sel = container.querySelector("#dt-entity");
  const stageEl = container.querySelector("#dt-stage");

  const populateSelect = () => {
    if (kind === "driver") {
      if (!dRows.some((r) => r.id === selectedId)) selectedId = dRows[0]?.id;
      sel.innerHTML = dRows.map((r, i) => `<option value="${esc(r.id)}"${r.id === selectedId ? " selected" : ""}>P${i + 1} · ${esc(driverName(r.id))} (${esc(r.code)})</option>`).join("");
    } else {
      if (!tRows.some((r) => r.team === selectedId)) selectedId = tRows[0]?.team;
      sel.innerHTML = tRows.map((r, i) => `<option value="${esc(r.team)}"${r.team === selectedId ? " selected" : ""}>P${i + 1} · ${esc(teamName(r.team))}</option>`).join("");
    }
  };

  let selectedRoundIdx = null;
  let compareId = null;

  const renderProfile = () => {
    const p = kind === "driver"
      ? computeDriverProfile(data, year, selectedId)
      : computeTeamProfile(data, year, selectedId);
    if (!p) { stageEl.innerHTML = ""; return; }

    // Sync live 3D wireframe F1 car livery color & accent!
    if (document.getElementById("season")?.classList.contains("is-active")) {
      stage.setTeamLivery(p.color);
    }
    container.dataset.activeColor = p.color;

    // Resolve default comparison rival for 6-Axis Holographic DNA Radar
    const pool = kind === "driver"
      ? dRows.map((r) => ({ id: r.id, label: `${r.code} · ${driverName(r.id)}` }))
      : tRows.map((r) => ({ id: r.team, label: teamName(r.team) }));
    if (!compareId || compareId === selectedId || !pool.some((x) => x.id === compareId)) {
      const idx = pool.findIndex((x) => x.id === selectedId);
      compareId = pool[idx === 0 ? 1 : 0]?.id || null;
    }
    const dnaA = computeSeasonDNA(season, kind, selectedId);
    const dnaB = compareId ? computeSeasonDNA(season, kind, compareId) : null;

    if (selectedRoundIdx == null || selectedRoundIdx >= p.perRound.length) {
      selectedRoundIdx = Math.max(0, p.perRound.length - 1);
    }

    const maxRdPts = Math.max(1, ...p.perRound.map((r) => r.pts));
    const maxPosGain = p.perRound.reduce((s, r) => s + (r.gain || 0), 0);
    const qRds = p.perRound.filter((r) => r.raced && r.q > 0);
    const bestGrid = qRds.length ? Math.min(...qRds.map((r) => r.q)) : null;
    const avgGrid = qRds.length ? (qRds.reduce((s, r) => s + r.q, 0) / qRds.length) : null;
    const frontRows = qRds.filter((r) => r.q <= 2).length;
    const q3Rate = qRds.length ? Math.round((qRds.filter((r) => r.q <= 10).length / qRds.length) * 100) : 0;
    const avgGain = p.starts ? (maxPosGain / p.starts) : 0;

    stageEl.innerHTML = `
      <!-- Team-livery Hero Banner + 4 KPI Strip + Qualifying Strip + 3D Livery Link -->
      <div class="dt-hero dt-hero-cad" style="--team:${p.color}">
        <div class="dt-hero-top">
          <div class="dt-hero-id">
            <span class="dt-badge">${esc(p.code)}</span>
            <div>
              <h3>${esc(p.title)}</h3>
              <p>${esc(p.subtitle)} · ${esc(year)} Season Telemetry · <span class="dt-livery-tag">3D LIVERY SYNCED</span></p>
            </div>
          </div>
          <div class="dt-hero-rank">
            <b class="num">P${p.rank}</b>
            <span class="num">${fmtPts(p.points)} pts</span>
          </div>
        </div>
        <div class="dt-kpi-strip">
          ${p.kpis.map((k) => `
            <div class="dt-kpi">
              <span class="dt-kl">${esc(k.label)}</span>
              <div class="dt-kv-row">
                <b class="num">${esc(k.value)}</b>
                ${k.barPct != null ? `<span class="dt-kbar"><i style="width:${Math.min(100, Math.max(0, k.barPct)).toFixed(1)}%"></i></span>` : ""}
              </div>
              <small>${esc(k.sub)}</small>
            </div>`).join("")}
        </div>
        <div class="dt-quali-strip">
          <div class="dt-qcell"><span>Best Grid</span><b class="num">${bestGrid ? `P${bestGrid}` : "–"}</b></div>
          <div class="dt-qcell"><span>Avg Grid</span><b class="num">${avgGrid ? `P${avgGrid.toFixed(1)}` : "–"}</b></div>
          <div class="dt-qcell"><span>Front Rows</span><b class="num">${frontRows}</b></div>
          <div class="dt-qcell"><span>Q3 Top-10 Rate</span><b class="num">${q3Rate}%</b></div>
          <div class="dt-qcell"><span>Avg Racecraft</span><b class="num ${avgGain > 0.05 ? "up" : avgGain < -0.05 ? "down" : ""}">${avgGain >= 0 ? "+" : ""}${avgGain.toFixed(2)} pos</b></div>
        </div>
      </div>

      <!-- World Tour 24-Round Clickable Mini-Circuit Ribbon -->
      <div id="dt-worldtour" data-jump="World Tour">${renderWorldTourRibbonHTML(p.perRound, store.circuits, selectedRoundIdx, year)}</div>

      <!-- 4 Round-by-Round Micro-Bar Telemetry Cards -->
      <div class="dt-micro-grid" style="--team:${p.color}">
        <div class="dt-mcard">
          <span class="dt-ml">Grand Prix Wins</span>
          <b class="dt-mv num">${p.wins}</b>
          <small>${p.sprintPts ? `${fmtPts(p.sprintPts)} sprint pts` : `${p.starts} starts`}</small>
          ${microBarStrip(p.perRound, p.color, (r) => (r.f === 1 ? 1 : 0), 1)}
        </div>
        <div class="dt-mcard">
          <span class="dt-ml">Grand Prix Podiums</span>
          <b class="dt-mv num">${p.podiums}</b>
          <small>${p.starts ? Math.round((p.podiums / p.starts) * 100) : 0}% podium rate</small>
          ${microBarStrip(p.perRound, p.color, (r) => (r.f && r.f <= 3 ? 1 : 0), 1)}
        </div>
        <div class="dt-mcard">
          <span class="dt-ml">Season Points</span>
          <b class="dt-mv num">${fmtPts(p.points)}</b>
          <small>Avg ${p.avgPts.toFixed(1)} per round</small>
          ${microBarStrip(p.perRound, p.color, (r) => r.pts, maxRdPts)}
        </div>
        <div class="dt-mcard">
          <span class="dt-ml">Pole Positions</span>
          <b class="dt-mv num">${p.poles}</b>
          <small>Net racecraft: ${maxPosGain >= 0 ? "+" : ""}${maxPosGain.toFixed(0)} pos</small>
          ${microBarStrip(p.perRound, p.color, (r) => (r.q === 1 ? 1 : r.q && r.q <= 3 ? 0.45 : 0), 1)}
        </div>
      </div>

      <!-- 6-Axis Holographic Telemetry DNA Radar Comparison + Points Evolution -->
      <div class="dt-dna-row" id="sec-sn-dna" data-jump="Telemetry DNA" style="--team:${p.color}">
        <div class="dt-panel dt-panel-radar">
          <div class="dt-phead">
            <span>6-Axis Telemetry DNA Radar</span>
            <div class="dt-head-acts">
              <label class="dt-cmp-label">VS
                <select id="dt-cmp-select" class="dt-cmp-sel" aria-label="Compare telemetry DNA with">
                  ${pool.filter((x) => x.id !== selectedId).map((x) => `<option value="${esc(x.id)}"${x.id === compareId ? " selected" : ""}>${esc(x.label)}</option>`).join("")}
                </select>
              </label>
              <button type="button" class="lm-mbtn" id="dt-export-png" title="Export 1200×675 dark-mode PNG share card">↓ PNG</button>
            </div>
          </div>
          <div id="dt-radar-out">${renderTelemetryRadarSVG(dnaA, dnaB)}</div>
        </div>
        <div class="dt-panel">
          <div class="dt-phead"><span>Points Evolution vs. Previous Season</span><small>${p.prevYear ? `${year} vs ${p.prevYear}` : year}</small></div>
          ${pointsEvolutionSVG(p, year)}
          <div class="dt-phead" style="margin-top:1rem"><span>Racecraft · Grid to Finish Delta</span><small>Round by round</small></div>
          ${racecraftGainSVG(p)}
        </div>
      </div>

      <!-- 3-Column Deep Telemetry Bento: Concentric Rings + Points Donut + Finish Position Histogram -->
      <div class="dt-viz-grid" id="sec-sn-viz" style="--team:${p.color}">
        <div class="dt-panel">
          <div class="dt-phead"><span>Season Performance</span><small>${p.starts} starts</small></div>
          ${concentricPerfSVG(p)}
        </div>
        <div class="dt-panel">
          <div class="dt-phead"><span>Race Finishes in the Points</span><small>P1–P10</small></div>
          ${pointsDonutSVG(p)}
        </div>
        <div class="dt-panel dt-panel-hist">
          <div class="dt-phead">
            <span>Race Finish Position Distribution</span>
            <div class="dt-pstats num"><span>Best <b>${p.bestFin}</b></span><span>Average <b>${p.avgFin}</b></span></div>
          </div>
          ${finishHistogramHTML(p)}
        </div>
      </div>
    `;

    // Wire World Tour clickable mini-circuits + 3D Stage morphing
    const bindWorldTour = () => {
      const wtBox = stageEl.querySelector("#dt-worldtour");
      if (!wtBox) return;
      wtBox.querySelectorAll(".wt-card").forEach((btn) => {
        btn.onclick = () => {
          selectedRoundIdx = Number(btn.dataset.ridx);
          const cid = btn.dataset.cid || raceToCircuitId(p.perRound[selectedRoundIdx]?.race, year);
          if (cid && store.circuits?.[cid]) {
            stage.setCircuit(store.circuits[cid], [p.color, "#5ce1e6", "#ffd23f"], cid);
          }
          sfx.tick(780);
          wtBox.innerHTML = renderWorldTourRibbonHTML(p.perRound, store.circuits, selectedRoundIdx, year);
          bindWorldTour();
        };
      });
      const morphBtn = wtBox.querySelector(".wt-3d-btn");
      if (morphBtn) {
        morphBtn.onclick = () => {
          const cid = morphBtn.dataset.cid;
          if (cid && store.circuits?.[cid]) {
            stage.setCircuit(store.circuits[cid], [p.color, "#5ce1e6", "#ffd23f"], cid);
            sfx.pulse(560);
            document.getElementById("hud-orbit-btn")?.click();
          }
        };
      }
    };
    bindWorldTour();

    // Wire 6-Axis Radar rival comparison dropdown
    const cmpSel = stageEl.querySelector("#dt-cmp-select");
    if (cmpSel) {
      cmpSel.onchange = () => {
        compareId = cmpSel.value;
        sfx.tick(820);
        const nextB = computeSeasonDNA(season, kind, compareId);
        const out = stageEl.querySelector("#dt-radar-out");
        if (out) out.innerHTML = renderTelemetryRadarSVG(dnaA, nextB);
      };
    }
    const expBtn = stageEl.querySelector("#dt-export-png");
    if (expBtn) {
      expBtn.onclick = () => {
        sfx.pulse(660);
        const curB = compareId ? computeSeasonDNA(season, kind, compareId) : null;
        exportRadarCardPNG({ year, dnaA, dnaB: curB });
      };
    }
  };

  const setKind = (k) => {
    kind = k;
    container.querySelector("#dt-kind-d").setAttribute("aria-pressed", String(k === "driver"));
    container.querySelector("#dt-kind-t").setAttribute("aria-pressed", String(k === "team"));
    populateSelect();
    renderProfile();
  };

  container.querySelector("#dt-kind-d").onclick = () => setKind("driver");
  container.querySelector("#dt-kind-t").onclick = () => setKind("team");
  sel.onchange = () => { selectedId = sel.value; renderProfile(); };

  populateSelect();
  renderProfile();
}
