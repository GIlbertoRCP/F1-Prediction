// 01 · TELEMETRY HQ ("Back at HQ" Multi-Feed OpenF1 Command Deck)
// Mission Control Hero with S1/S2/S3 SVG Circuit Blueprint HUD, P1 vs P2 Front-Row Telemetry Faceoff,
// rate-limit-safe staggered OpenF1 streaming, interactive Classification Tower with click-to-inspect
// Driver Telemetry Drawer, Tyre Stint Strategy Timeline Wall, Constructor Pace Matrix, Speed Traps,
// Wind Vector Compass, Pace Boxplots, Tyre Deg OLS Curves, Ideal Laps / Positions, and FIA Radio.

import { sfx } from "./fx.js";
import { mapOpenF1Circuit, resolveActiveGP } from "./live.js";
import { colour, teamName } from "./names.js";
import { openf1Fetch as openf1 } from "./openf1.js";
import { mountHQLiveMap, openRaceWatchTheater } from "./race-watch.js";
import { fmtLapTime, fmtSectorTime } from "./replay-engine.js";
import { stage } from "./stage3d.js";
import { renderIdealLapHTML, renderPaceBoxplotSVG, renderPositionChartSVG, renderTyreDegSVG } from "./telemetry-charts.js";
import { $, esc, formStrip, store } from "./ui.js";

const COMPOUND_COLOR = {
  SOFT: "#ff2a20",
  MEDIUM: "#ffd23f",
  HARD: "#f4f5f7",
  INTERMEDIATE: "#28d878",
  WET: "#3b82f6",
};

/** Renders a glowing S1 (Amber) / S2 (Crimson) / S3 (Cyan) SVG circuit blueprint with animated lapping pulse. */
function renderCircuitBlueprintSVG(cid, label = "") {
  const c = cid && store.circuits ? store.circuits[cid] : null;
  if (!c || !c.d) {
    return `<div class="hq-map-empty"><span>3D CIRCUIT LINK READY</span><small>${esc(label || "ACTIVE GRAND PRIX")}</small></div>`;
  }
  const pad = 46;
  const [sx, sy] = c.start || [c.w / 2, c.h / 2];
  return `
    <div class="hq-map-box">
      <svg class="hq-map-svg" viewBox="${-pad} ${-pad} ${c.w + pad * 2} ${c.h + pad * 2}" role="img" aria-label="Circuit telemetry map ${esc(label)}">
        <path class="hqm-bed" d="${c.d}"/>
        <path class="hqm-s1" d="${c.d}" pathLength="100" stroke-dasharray="33.4 100" stroke-dashoffset="0"/>
        <path class="hqm-s2" d="${c.d}" pathLength="100" stroke-dasharray="33.4 100" stroke-dashoffset="-33.3"/>
        <path class="hqm-s3" d="${c.d}" pathLength="100" stroke-dasharray="33.5 100" stroke-dashoffset="-66.6"/>
        <path class="hqm-pulse" d="${c.d}" pathLength="100"/>
        <circle class="hqm-sf" cx="${sx}" cy="${sy}" r="14"/>
      </svg>
      <div class="hq-map-legend">
        <span><i style="background:var(--yellow)"></i>S1</span>
        <span><i style="background:var(--red-text)"></i>S2</span>
        <span><i style="background:var(--cyan)"></i>S3</span>
        <span class="hq-map-name">${esc((label || cid).replace(/_/g, " ").toUpperCase())}</span>
      </div>
    </div>`;
}

/** Pure aggregator turning raw OpenF1 session feeds into structured HQ telemetry panels. */
function compileHQTelemetry({ session, drivers = [], laps = [], stints = [], positions = [], weather = [], raceControl = [], teamRadio = [] }) {
  const isRaceLike = /race|sprint$/i.test(String(session?.session_name || "")) && !/qualifying|shootout/i.test(String(session?.session_name || ""));
  const drvMap = new Map();
  for (const d of drivers) {
    if (!d.driver_number) continue;
    drvMap.set(d.driver_number, {
      number: d.driver_number,
      code: d.name_acronym || `#${d.driver_number}`,
      name: d.full_name || d.broadcast_name || d.name_acronym || `#${d.driver_number}`,
      team: d.team_name || "",
      color: d.team_colour ? `#${d.team_colour}` : "#9aa3b5",
      bestLap: Infinity,
      s1: Infinity,
      s2: Infinity,
      s3: Infinity,
      stSpeed: 0,
      i1Speed: 0,
      i2Speed: 0,
      lapCount: 0,
      lastPos: 99,
      compound: "M",
      stints: [],
    });
  }

  for (const p of positions) {
    const d = drvMap.get(p.driver_number);
    if (d && p.position) d.lastPos = p.position;
  }

  const lapCompMap = new Map();
  let maxStintLap = 1;
  for (const st of stints) {
    const d = drvMap.get(st.driver_number);
    if (!d) continue;
    const comp = String(st.compound || "MEDIUM").toUpperCase();
    const sStart = st.lap_start || 1;
    const sEnd = Math.max(sStart, st.lap_end || sStart);
    if (sEnd > maxStintLap) maxStintLap = sEnd;
    d.stints.push({ start: sStart, end: sEnd, laps: sEnd - sStart + 1, compound: comp });
    d.compound = comp;
    for (let ln = sStart; ln <= sEnd; ln++) {
      lapCompMap.set(`${st.driver_number}:${ln}`, comp);
    }
  }

  const compStats = {};
  for (const l of laps) {
    const d = drvMap.get(l.driver_number);
    if (!d) continue;
    d.lapCount = Math.max(d.lapCount, l.lap_number || 0);
    if (d.lapCount > maxStintLap) maxStintLap = d.lapCount;
    if (l.lap_duration && !l.is_pit_out_lap && l.lap_duration < d.bestLap) d.bestLap = l.lap_duration;
    if (l.duration_sector_1 && l.duration_sector_1 < d.s1) d.s1 = l.duration_sector_1;
    if (l.duration_sector_2 && l.duration_sector_2 < d.s2) d.s2 = l.duration_sector_2;
    if (l.duration_sector_3 && l.duration_sector_3 < d.s3) d.s3 = l.duration_sector_3;
    if (l.st_speed && l.st_speed > d.stSpeed) d.stSpeed = l.st_speed;
    if (l.i1_speed && l.i1_speed > d.i1Speed) d.i1Speed = l.i1_speed;
    if (l.i2_speed && l.i2_speed > d.i2Speed) d.i2Speed = l.i2_speed;

    const comp = lapCompMap.get(`${l.driver_number}:${l.lap_number}`) || d.compound;
    if (comp) {
      const cs = compStats[comp] ||= { compound: comp, laps: 0, bestLap: Infinity, bestDriver: "", bestColor: d.color };
      cs.laps++;
      if (l.lap_duration && !l.is_pit_out_lap && l.lap_duration < cs.bestLap) {
        cs.bestLap = l.lap_duration;
        cs.bestDriver = d.code;
        cs.bestColor = d.color;
      }
    }
  }

  const rows = [...drvMap.values()];
  rows.sort((a, b) => {
    if (isRaceLike && a.lastPos !== b.lastPos) return a.lastPos - b.lastPos;
    if (a.bestLap !== b.bestLap) return a.bestLap - b.bestLap;
    return a.lastPos - b.lastPos;
  });

  // Aggregate Constructor Pace & Speed Matrix
  const teamMap = new Map();
  for (const r of rows) {
    if (!r.team) continue;
    const t = teamMap.get(r.team) || { team: r.team, color: r.color, bestLap: Infinity, topSpeed: 0, drivers: [] };
    if (Number.isFinite(r.bestLap) && r.bestLap < t.bestLap) t.bestLap = r.bestLap;
    if (r.stSpeed > t.topSpeed) t.topSpeed = r.stSpeed;
    t.drivers.push(r.code);
    teamMap.set(r.team, t);
  }
  const teamPace = [...teamMap.values()].sort((a, b) => a.bestLap - b.bestLap);

  const overallBest = Math.min(...rows.map((r) => r.bestLap));
  const bestS1 = rows.slice().sort((a, b) => a.s1 - b.s1)[0];
  const bestS2 = rows.slice().sort((a, b) => a.s2 - b.s2)[0];
  const bestS3 = rows.slice().sort((a, b) => a.s3 - b.s3)[0];
  const speedTraps = rows.filter((r) => r.stSpeed > 0).sort((a, b) => b.stSpeed - a.stSpeed).slice(0, 10);

  return {
    session,
    isRaceLike,
    rows,
    teamPace,
    maxStintLap,
    overallBest: Number.isFinite(overallBest) ? overallBest : null,
    bestS1: bestS1 && Number.isFinite(bestS1.s1) ? bestS1 : null,
    bestS2: bestS2 && Number.isFinite(bestS2.s2) ? bestS2 : null,
    bestS3: bestS3 && Number.isFinite(bestS3.s3) ? bestS3 : null,
    speedTraps,
    compounds: Object.values(compStats).sort((a, b) => b.laps - a.laps),
    weatherSeries: weather.slice(-36),
    weatherLatest: weather.length ? weather[weather.length - 1] : null,
    raceControl: raceControl.slice(-8).reverse(),
    rawLaps: laps,
    rawStints: stints,
    rawPositions: positions,
    radios: teamRadio.filter((r) => r.recording_url).slice(-4).reverse().map((r) => {
      const d = drvMap.get(r.driver_number);
      return { ...r, code: d?.code || `#${r.driver_number}`, color: d?.color || "#e10600" };
    }),
  };
}

function renderWeatherCompass(w, series) {
  if (!w) return `<p class="fine">Weather sensors awaiting session link.</p>`;
  const dir = Number(w.wind_direction || 0);
  let spark = "";
  if (series.length >= 2) {
    const W = 280, H = 56, pad = 6;
    const tVals = series.map((s) => Number(s.track_temperature || 0));
    const aVals = series.map((s) => Number(s.air_temperature || 0));
    const minT = Math.min(...tVals, ...aVals) - 1;
    const maxT = Math.max(...tVals, ...aVals) + 1;
    const x = (i) => pad + (i / (series.length - 1)) * (W - pad * 2);
    const y = (v) => H - pad - ((v - minT) / Math.max(1, maxT - minT)) * (H - pad * 2);
    const pTrack = tVals.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
    const pAir = aVals.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
    spark = `<svg class="hq-wx-spark" viewBox="0 0 ${W} ${H}" aria-label="Track and air temperature trend">
      <path d="${pTrack}" fill="none" stroke="var(--red-text)" stroke-width="2" stroke-linejoin="round"/>
      <path d="${pAir}" fill="none" stroke="var(--cyan)" stroke-width="1.6" stroke-dasharray="4 3"/>
    </svg>
    <div class="hq-wx-leg"><span style="color:var(--red-text)">━ TRACK</span><span style="color:var(--cyan)">┄ AIR</span></div>`;
  }

  return `
    <div class="hq-wx-top">
      <div class="hq-compass" title="Wind direction: ${dir}°">
        <svg viewBox="0 0 80 80" aria-hidden="true">
          <circle cx="40" cy="40" r="34" fill="none" stroke="var(--rule-strong)" stroke-width="1.5" stroke-dasharray="3 3"/>
          <text x="40" y="13" text-anchor="middle">N</text>
          <text x="69" y="43" text-anchor="middle">E</text>
          <text x="40" y="74" text-anchor="middle">S</text>
          <text x="11" y="43" text-anchor="middle">W</text>
          <g transform="rotate(${dir} 40 40)">
            <polygon points="40,14 45,42 40,36 35,42" fill="var(--cyan)"/>
            <circle cx="40" cy="40" r="3" fill="#fff"/>
          </g>
        </svg>
        <small class="num">${Number(w.wind_speed || 0).toFixed(1)} m/s · ${dir}°</small>
      </div>
      <div class="hq-wx-stats">
        <div><span>TRACK TEMP</span><b class="num">${Number(w.track_temperature || 0).toFixed(1)}°C</b></div>
        <div><span>AIR TEMP</span><b class="num">${Number(w.air_temperature || 0).toFixed(1)}°C</b></div>
        <div><span>HUMIDITY</span><b class="num">${Math.round(w.humidity || 0)}%</b></div>
        <div><span>PRESSURE</span><b class="num">${Number(w.pressure || 0).toFixed(0)} mBar</b></div>
        <div><span>SURFACE</span><b class="${w.rainfall ? "flag-yellow" : "flag-green"}">${w.rainfall ? "WET RAIN" : "DRY"}</b></div>
      </div>
    </div>
    ${spark}`;
}

/** P1 vs P2 Front-Row Telemetry Faceoff Strip (live session data). */
function renderFrontRowDuel(p1, p2) {
  if (!p1 || !p2) return "";
  const metrics = [
    { label: "BEST LAP", a: Number.isFinite(p1.bestLap) ? fmtLapTime(p1.bestLap) : "–", b: Number.isFinite(p2.bestLap) ? fmtLapTime(p2.bestLap) : "–", delta: Number.isFinite(p1.bestLap) && Number.isFinite(p2.bestLap) ? p1.bestLap - p2.bestLap : null, lowerBetter: true },
    { label: "SECTOR 1", a: Number.isFinite(p1.s1) ? `${fmtSectorTime(p1.s1)}s` : "–", b: Number.isFinite(p2.s1) ? `${fmtSectorTime(p2.s1)}s` : "–", delta: Number.isFinite(p1.s1) && Number.isFinite(p2.s1) ? p1.s1 - p2.s1 : null, lowerBetter: true },
    { label: "SECTOR 2", a: Number.isFinite(p1.s2) ? `${fmtSectorTime(p1.s2)}s` : "–", b: Number.isFinite(p2.s2) ? `${fmtSectorTime(p2.s2)}s` : "–", delta: Number.isFinite(p1.s2) && Number.isFinite(p2.s2) ? p1.s2 - p2.s2 : null, lowerBetter: true },
    { label: "SECTOR 3", a: Number.isFinite(p1.s3) ? `${fmtSectorTime(p1.s3)}s` : "–", b: Number.isFinite(p2.s3) ? `${fmtSectorTime(p2.s3)}s` : "–", delta: Number.isFinite(p1.s3) && Number.isFinite(p2.s3) ? p1.s3 - p2.s3 : null, lowerBetter: true },
    { label: "SPEED TRAP", a: p1.stSpeed ? `${p1.stSpeed}` : "–", b: p2.stSpeed ? `${p2.stSpeed}` : "–", delta: p1.stSpeed && p2.stSpeed ? p1.stSpeed - p2.stSpeed : null, lowerBetter: false, unit: "km/h" },
  ];

  return `
    <div class="hq-faceoff" style="--c1:${p1.color};--c2:${p2.color}">
      <div class="hq-fo-head">
        <div class="hq-fo-drv left"><span class="hq-fo-pos">P1</span><b>${esc(p1.code)}</b><small>${esc(p1.team)}</small></div>
        <span class="hq-fo-vs">FRONT ROW TELEMETRY FACEOFF</span>
        <div class="hq-fo-drv right"><small>${esc(p2.team)}</small><b>${esc(p2.code)}</b><span class="hq-fo-pos">P2</span></div>
      </div>
      <div class="hq-fo-grid">
        ${metrics.map((m) => {
          const aWins = m.delta != null && (m.lowerBetter ? m.delta < -0.001 : m.delta > 0);
          const bWins = m.delta != null && (m.lowerBetter ? m.delta > 0.001 : m.delta < 0);
          const dStr = m.delta == null ? "–" : m.unit
            ? `${m.delta > 0 ? "+" : ""}${m.delta} ${m.unit}`
            : `${m.delta > 0 ? "+" : ""}${m.delta.toFixed(3)}s`;
          return `<div class="hq-fo-cell">
            <span class="hq-fo-lbl">${m.label}</span>
            <div class="hq-fo-vals num">
              <b class="${aWins ? "win-a" : ""}">${m.a}</b>
              <span class="hq-fo-delta">${dStr}</span>
              <b class="${bWins ? "win-b" : ""}">${m.b}</b>
            </div>
          </div>`;
        }).join("")}
      </div>
    </div>`;
}

/** Lap-by-lap Tyre Stint Strategy Timeline Wall for top 14 drivers. */
function renderStintWallHTML(rows, maxLap) {
  const withStints = rows.filter((r) => r.stints?.length).slice(0, 14);
  if (!withStints.length) return `<p class="fine">Stint timeline will populate once tyre stint telemetry is recorded.</p>`;
  const span = Math.max(1, maxLap);
  return `
    <div class="hq-stint-wall">
      ${withStints.map((r) => `
        <div class="hq-st-row">
          <span class="hq-st-drv"><span class="tick inline" style="background:${r.color}"></span><b>${esc(r.code)}</b></span>
          <div class="hq-st-track">
            ${r.stints.map((st) => {
              const w = Math.max(4, (st.laps / span) * 100);
              const col = COMPOUND_COLOR[st.compound] || "#9aa3b5";
              const darkTxt = st.compound === "MEDIUM" || st.compound === "HARD";
              return `<span class="hq-st-seg" style="width:${w.toFixed(1)}%;background:${col};color:${darkTxt ? "#090b10" : "#fff"}" title="${esc(st.compound)} · Laps ${st.start}–${st.end} (${st.laps}L)">${st.compound[0]}·${st.laps}</span>`;
            }).join("")}
          </div>
          <span class="hq-st-tot num">${r.stints.length} STINT${r.stints.length > 1 ? "S" : ""}</span>
        </div>`).join("")}
    </div>`;
}

/** Constructor Pace & Top Speed Matrix (live OpenF1 session). */
function renderConstructorPaceHTML(teamPace) {
  const valid = teamPace.filter((t) => Number.isFinite(t.bestLap));
  if (!valid.length) return `<p class="fine">Constructor pace matrix awaiting timed laps.</p>`;
  const ref = valid[0].bestLap;
  const maxGap = Math.max(1.2, ...valid.map((t) => t.bestLap - ref));
  return `
    <div class="hq-team-matrix">
      ${valid.map((t, i) => {
        const gap = t.bestLap - ref;
        const pctW = Math.max(12, 100 - (gap / maxGap) * 84);
        return `<div class="hq-tm-row" style="--team:${t.color}">
          <span class="hq-tm-rk num">${i + 1}</span>
          <div class="hq-tm-info">
            <div class="hq-tm-top">
              <b>${esc(t.team)}</b>
              <span class="num">${i === 0 ? fmtLapTime(t.bestLap) : `+${gap.toFixed(3)}s`}${t.topSpeed ? ` · ${t.topSpeed} km/h` : ""}</span>
            </div>
            <span class="hq-tm-bar"><i style="width:${pctW.toFixed(1)}%"></i></span>
          </div>
        </div>`;
      }).join("")}
    </div>`;
}

/** Inline expanded Driver Telemetry Drawer when clicking a row in the HQ Classification Table. */
function renderDriverDrawer(r, overallBest) {
  const ideal = Number.isFinite(r.s1) && Number.isFinite(r.s2) && Number.isFinite(r.s3) ? r.s1 + r.s2 + r.s3 : null;
  const leftOnTable = ideal != null && Number.isFinite(r.bestLap) ? Math.max(0, r.bestLap - ideal) : null;
  const gap = Number.isFinite(r.bestLap) && overallBest ? r.bestLap - overallBest : null;
  return `
    <div class="hq-drawer" style="--team:${r.color}">
      <div class="hq-dr-grid">
        <div><span>DRIVER</span><b>${esc(r.name)} (${esc(r.code)})</b><small>${esc(r.team)}</small></div>
        <div><span>THEORETICAL IDEAL</span><b class="num">${ideal ? fmtLapTime(ideal) : "–"}</b><small>${leftOnTable != null ? `-${leftOnTable.toFixed(3)}s potential` : "awaiting 3 sectors"}</small></div>
        <div><span>SPEED TRAPS (I1 / I2 / ST)</span><b class="num">${r.i1Speed || "–"} / ${r.i2Speed || "–"} / ${r.stSpeed || "–"}</b><small>km/h peak readings</small></div>
        <div><span>GAP TO SESSION P1</span><b class="num">${gap != null ? (gap <= 0.001 ? "P1 BENCHMARK" : `+${gap.toFixed(3)}s`) : "–"}</b><small>${r.lapCount || 0} laps completed</small></div>
      </div>
      ${r.stints?.length ? `<div class="hq-dr-stints">${r.stints.map((st, idx) => `
        <span class="hq-dr-chip" style="--sc:${COMPOUND_COLOR[st.compound] || "#9aa3b5"}">STINT ${idx + 1} · ${esc(st.compound)} · ${st.laps}L (L${st.start}–${st.end})</span>`).join("")}</div>` : ""}
    </div>`;
}

export async function renderTelemetryHQ(meta, forecast, record) {
  const el = $("#hq-body");
  if (!el) return;

  const activeGP = store.activeGP || resolveActiveGP(meta, forecast, record, store.circuits);
  const fallbackRace = activeGP?.circuit
    ? activeGP
    : (forecast?.status === "open" ? forecast.race : forecast?.next_race || record?.latest || meta?.data_through);
  const initCircuitId = fallbackRace?.circuit || record?.latest?.circuit || meta?.data_through?.circuit || Object.keys(store.circuits || {})[0];
  const heroTag = activeGP?.state === "NEXT"
    ? `NEXT UP · R${activeGP.round || ""} · ${(fallbackRace?.race || "FORMULA 1").toUpperCase()}`
    : `OPENF1 TELEMETRY LINK · ${(fallbackRace?.race || "FORMULA 1").toUpperCase()}`;

  el.innerHTML = `
    <!-- Mission Control Command Banner (Left: Identity & Actions · Right: Live S1/S2/S3 Circuit HUD) -->
    <div class="hq-command-hero">
      <div class="hq-cmd-left">
        <div class="hq-status-row">
          <span class="hq-live-badge" id="hq-live-badge"><i class="pulse-dot"></i><span id="hq-eyebrow">${esc(heroTag)}</span></span>
        </div>
        <h1 id="hq-title">${esc(fallbackRace?.race || "Telemetry HQ")}</h1>
        <p class="sub" id="hq-sub">Back-at-HQ command center: live classification, sector kings, speed traps, tyre strategy wall, wind vector compass, and FIA race control.</p>
        <div class="hq-quick-actions">
          <button type="button" class="hud-btn hud-btn-accent" id="hq-watch-btn" data-cursor="WATCH">⛶ LIVE RACE WATCH MODE</button>
          <a href="#replay" class="hud-btn" data-cursor="REPLAY">▶ MICROSECTOR REPLAY</a>
          <a href="#pitwall" class="hud-btn" data-cursor="LAB">⚡ 3D TELEMETRY LAB</a>
          <a href="#season" class="hud-btn" data-cursor="SEASON">◈ SEASON ANALYTICS</a>
        </div>
      </div>
      <div class="hq-cmd-right">
        <div id="hq-circuit-hud"></div>
        <div class="hq-hud-kpis" id="hq-hud-kpis">
          <div><span>FASTEST LAP</span><b class="num" id="hq-kpi-lap">SYNCING</b></div>
          <div><span>TOP SPEED</span><b class="num" id="hq-kpi-spd">– KM/H</b></div>
          <div><span>TRACK / AIR</span><b class="num" id="hq-kpi-wx">– / –</b></div>
          <div><span>CARS TRACKED</span><b class="num" id="hq-kpi-cars">20</b></div>
        </div>
      </div>
    </div>

    <div class="hq-session-bar">
      <div class="hq-session-chips" id="hq-session-chips" role="tablist" aria-label="Weekend sessions">
        <span class="loading">Syncing active GP sessions from OpenF1…</span>
      </div>
      <div class="hq-session-right">
        <label class="select">GP
          <select id="hq-meeting" aria-label="Select Grand Prix"><option>Latest GP</option></select>
        </label>
      </div>
    </div>

    <div id="hq-feeds">
      <p class="loading">Streaming telemetry channels…</p>
    </div>
  `;

  const state = {
    meetings: [],
    sessions: [],
    currentKey: null,
    watchPayload: {
      circuitId: initCircuitId,
      title: fallbackRace?.race || "Formula 1 Grand Prix",
      rows: [],
      weather: null,
      raceControl: [],
      lapSec: 90,
    },
  };
  const hqMapCtrl = mountHQLiveMap($("#hq-circuit-hud", el), { circuitId: initCircuitId, rows: [], lapSec: 90 });

  $("#hq-watch-btn", el).onclick = () => {
    openRaceWatchTheater(state.watchPayload);
  };
  let autoWatchOpened = false;
  const maybeOpenWatchHash = () => {
    if (!autoWatchOpened && location.hash === "#watch") {
      autoWatchOpened = true;
      setTimeout(() => openRaceWatchTheater(state.watchPayload), 80);
    }
  };

  /** Rich Local / Offline Command Deck (used offline, when OpenF1 is unavailable, or in headless smoke tests). */
  const renderLocalFallback = () => {
    const preds = forecast?.status === "open" ? forecast.predictions : (forecast?.provisional?.predictions || []);
    const gridRows = preds.slice().sort((a, b) => (a.grid || 99) - (b.grid || 99));
    const p1 = gridRows[0], p2 = gridRows[1];
    const maxP = Math.max(0.05, ...gridRows.map((p) => p.p || 0));

    // Constructor pace & win-share aggregation
    const tMap = new Map();
    for (const p of gridRows) {
      const t = tMap.get(p.team) || { team: p.team, color: colour(p.team), winP: 0, bestGrid: 99, drivers: [] };
      t.winP += p.p || 0;
      if ((p.grid || 99) < t.bestGrid) t.bestGrid = p.grid || 99;
      t.drivers.push(p.driver);
      tMap.set(p.team, t);
    }
    const teams = [...tMap.values()].sort((a, b) => b.winP - a.winP);
    const maxTeamP = Math.max(0.05, ...teams.map((t) => t.winP));

    $("#hq-kpi-lap", el).textContent = p1 ? `P1 · ${p1.driver}` : "OFFICIAL";
    $("#hq-kpi-spd", el).textContent = p1 ? `${(p1.p * 100).toFixed(1)}% WIN` : "–";
    $("#hq-kpi-wx", el).textContent = forecast?.status === "open" ? "GRID FROZEN" : "PROVISIONAL";
    $("#hq-kpi-cars", el).textContent = String(gridRows.length || 20);

    const mapRows = gridRows.slice(0, 20).map((p, i) => ({
      code: p.driver,
      name: p.driver,
      team: teamName(p.team),
      color: colour(p.team),
      pos: p.grid || i + 1,
      compound: i < 6 ? "S" : "M",
      gapText: i === 0 ? "POLE" : `P${p.grid || i + 1}`,
    }));
    state.watchPayload = {
      circuitId: initCircuitId,
      title: fallbackRace?.race || "Formula 1 Grand Prix",
      rows: mapRows,
      weather: null,
      raceControl: [],
      lapSec: 90,
    };
    hqMapCtrl.update({ circuitId: initCircuitId, rows: mapRows, lapSec: 90 });
    maybeOpenWatchHash();

    $("#hq-session-chips", el).innerHTML = `
      <button type="button" class="hq-chip active">${forecast?.status === "open" ? "Qualifying Grid (Official)" : "Latest Form Snapshot"}</button>
      <span class="hq-feed-note">LOCAL TELEMETRY ARCHIVE · LIVE OPENF1 STREAMS ON WEEKEND SESSIONS</span>`;

    $("#hq-feeds", el).innerHTML = `
      <!-- Top 4 Telemetry KPI Strip -->
      <div class="hq-kings">
        ${p1 ? `<div class="hq-king" style="--kcol:${colour(p1.team)}"><span>POLE / P1 BENCHMARK</span><b class="num">${esc(p1.driver)} · ${(p1.p * 100).toFixed(1)}% WIN</b><small>${esc(teamName(p1.team))} · Podium ${p1.podium != null ? `${Math.round(p1.podium * 100)}%` : "–"}</small></div>` : ""}
        ${p2 ? `<div class="hq-king" style="--kcol:${colour(p2.team)}"><span>FRONT ROW P2</span><b class="num">${esc(p2.driver)} · ${(p2.p * 100).toFixed(1)}% WIN</b><small>${esc(teamName(p2.team))} · Podium ${p2.podium != null ? `${Math.round(p2.podium * 100)}%` : "–"}</small></div>` : ""}
        ${teams[0] ? `<div class="hq-king" style="--kcol:${teams[0].color}"><span>CONSTRUCTOR PACE LEADER</span><b class="num">${esc(teamName(teams[0].team))} · ${(teams[0].winP * 100).toFixed(1)}%</b><small>${teams[0].drivers.join(" + ")} combined win share</small></div>` : ""}
        ${record?.summary ? `<div class="hq-king" style="--kcol:var(--cyan)"><span>ORACLE TRACK RECORD</span><b class="num">${record.summary.top1_hits || 0}/${record.summary.races || 0} WINNERS</b><small>Calibrated pre-race log chain</small></div>` : ""}
      </div>

      ${p1 && p2 ? `
      <div class="hq-faceoff" style="--c1:${colour(p1.team)};--c2:${colour(p2.team)}">
        <div class="hq-fo-head">
          <div class="hq-fo-drv left"><span class="hq-fo-pos">P1</span><b>${esc(p1.driver)}</b><small>${esc(teamName(p1.team))}</small></div>
          <span class="hq-fo-vs">FRONT ROW QUALIFYING SHOWDOWN</span>
          <div class="hq-fo-drv right"><small>${esc(teamName(p2.team))}</small><b>${esc(p2.driver)}</b><span class="hq-fo-pos">P2</span></div>
        </div>
        <div class="hq-fo-grid">
          <div class="hq-fo-cell"><span class="hq-fo-lbl">STARTING GRID</span><div class="hq-fo-vals num"><b class="win-a">P${p1.grid || 1}</b><span class="hq-fo-delta">FRONT ROW</span><b>P${p2.grid || 2}</b></div></div>
          <div class="hq-fo-cell"><span class="hq-fo-lbl">WIN PROBABILITY</span><div class="hq-fo-vals num"><b class="${p1.p >= p2.p ? "win-a" : ""}">${(p1.p * 100).toFixed(1)}%</b><span class="hq-fo-delta">${((p1.p - p2.p) * 100 >= 0 ? "+" : "")}${((p1.p - p2.p) * 100).toFixed(1)}%</span><b class="${p2.p > p1.p ? "win-b" : ""}">${(p2.p * 100).toFixed(1)}%</b></div></div>
          <div class="hq-fo-cell"><span class="hq-fo-lbl">PODIUM CHANCE</span><div class="hq-fo-vals num"><b>${p1.podium != null ? `${Math.round(p1.podium * 100)}%` : "–"}</b><span class="hq-fo-delta">TOP 3</span><b>${p2.podium != null ? `${Math.round(p2.podium * 100)}%` : "–"}</b></div></div>
          <div class="hq-fo-cell"><span class="hq-fo-lbl">RECENT 5 FORM</span><div class="hq-fo-vals">${formStrip(p1.recent)}<span class="hq-fo-delta">VS</span>${formStrip(p2.recent)}</div></div>
        </div>
      </div>` : ""}

      <div class="hq-bento">
        <!-- Full Qualifying Starting Grid Table with Inline Win/Podium Pace Bars -->
        <div class="hq-card hq-span-2" data-jump="Starting Grid">
          <div class="pw-subhead"><span>QUALIFYING STARTING GRID · ${esc((fallbackRace?.race || "GRAND PRIX").toUpperCase())}</span><span>WIN PACE · PODIUM · RECENT FORM</span></div>
          <div class="tablewrap"><table class="hq-table">
            <thead><tr><th>Pos</th><th>Driver</th><th class="tl">Team</th><th class="tl">Win Pace</th><th>Podium</th><th class="tl">Last 5</th></tr></thead>
            <tbody>${gridRows.slice(0, 20).map((p, i) => {
              const col = colour(p.team);
              const bw = Math.max(3, ((p.p || 0) / maxP) * 100);
              return `<tr style="--team:${col}">
                <td class="num"><span class="hq-pos-pill ${i === 0 ? "p1" : i < 3 ? "p3" : ""}">P${p.grid || i + 1}</span></td>
                <td><span class="tick inline" style="background:${col}"></span><b>${esc(p.driver)}</b></td>
                <td class="tl" style="color:var(--slate)">${esc(teamName(p.team))}</td>
                <td class="tl"><div class="hq-pace-cell"><b class="num">${(p.p * 100).toFixed(1)}%</b><span class="hq-pace-bar"><i style="width:${bw.toFixed(1)}%"></i></span></div></td>
                <td class="num">${p.podium != null ? `${(p.podium * 100).toFixed(0)}%` : "–"}</td>
                <td class="tl">${formStrip(p.recent)}</td>
              </tr>`;
            }).join("")}</tbody>
          </table></div>
        </div>

        <!-- Visual Staggered F1 Starting Grid Formation (P1–P12) -->
        <div class="hq-card" data-jump="Grid Formation">
          <div class="pw-subhead"><span>STARTING GRID FORMATION</span><span>TOP 12 SLOTS</span></div>
          <div class="hq-grid-form">
            ${gridRows.slice(0, 12).map((p, i) => `
              <div class="hq-gf-slot ${i % 2 === 1 ? "is-right" : "is-left"}" style="--team:${colour(p.team)}">
                <span class="hq-gf-num num">P${p.grid || i + 1}</span>
                <b>${esc(p.driver)}</b>
                <small class="num">${(p.p * 100).toFixed(0)}%</small>
              </div>`).join("")}
          </div>
        </div>

        <!-- Constructor Pace & Win-Share Matrix -->
        <div class="hq-card" data-jump="Team Pace">
          <div class="pw-subhead"><span>CONSTRUCTOR PACE MATRIX</span><span>COMBINED WIN SHARE</span></div>
          <div class="hq-team-matrix">
            ${teams.map((t, i) => `
              <div class="hq-tm-row" style="--team:${t.color}">
                <span class="hq-tm-rk num">${i + 1}</span>
                <div class="hq-tm-info">
                  <div class="hq-tm-top">
                    <b>${esc(teamName(t.team))}</b>
                    <span class="num">${(t.winP * 100).toFixed(1)}% · Best P${t.bestGrid}</span>
                  </div>
                  <span class="hq-tm-bar"><i style="width:${Math.max(4, (t.winP / maxTeamP) * 100).toFixed(1)}%"></i></span>
                </div>
              </div>`).join("")}
          </div>
        </div>
      </div>`;
  };

  const renderCompiled = (data) => {
    const sess = data.session;
    $("#hq-eyebrow", el).textContent = `${sess.year} · ${(sess.country_name || "").toUpperCase()} · ${(sess.circuit_short_name || "").toUpperCase()} · OPENF1 LIVE TELEMETRY`;
    $("#hq-title", el).textContent = `${sess.location || sess.country_name || "Grand Prix"} · ${sess.session_name}`;
    $("#hq-sub", el).textContent = `${data.rows.length} cars tracked · ${data.isRaceLike ? "Race classification" : "Session timing"} · Fastest lap ${data.overallBest ? fmtLapTime(data.overallBest) : "n/a"} · Click any driver row to inspect full telemetry.`;

    // Sync 3D wireframe circuit AND interactive HQ Tactical Map + Live Race Watch Theater!
    const cid = mapOpenF1Circuit(sess) || initCircuitId;
    if (cid && store.circuits?.[cid]) {
      const topColors = data.rows.slice(0, 5).map((r) => r.color);
      stage.setCircuit(store.circuits[cid], topColors, cid);
      const pill = $("#hud-circuit");
      if (pill) pill.textContent = `TELEMETRY HQ · ${(sess.location || cid).toUpperCase()} · ${(sess.session_name || "").toUpperCase()}`;
    }
    const liveMapRows = data.rows.slice(0, 20).map((r, i) => ({
      number: r.number,
      code: r.code,
      name: r.name,
      team: r.team,
      color: r.color,
      pos: i + 1,
      compound: r.compound || "M",
      bestLap: r.bestLap,
      gapSec: Number.isFinite(r.bestLap) && data.overallBest ? Math.max(0, r.bestLap - data.overallBest) * 3.5 : undefined,
      gapText: i === 0 ? "LEAD" : (Number.isFinite(r.bestLap) && data.overallBest ? `+${(r.bestLap - data.overallBest).toFixed(3)}` : "–"),
    }));
    state.watchPayload = {
      circuitId: cid,
      sessionKey: sess.session_key,
      title: `${sess.location || sess.country_name || "Grand Prix"} · ${sess.session_name}`,
      rows: liveMapRows,
      weather: data.weatherLatest,
      raceControl: data.raceControl,
      radios: data.radios || [],
      lapSec: data.overallBest || 90,
    };
    // Publish live headline telemetry so 00 · Showcase hotspots display real session speed & lap!
    store.liveTelemetry = {
      gp: `${sess.location || sess.country_name || "GP"} · ${sess.session_name}`,
      fastestLap: data.overallBest ? `${data.rows[0]?.code || ""} ${fmtLapTime(data.overallBest)}` : null,
      topSpeed: data.speedTraps[0] ? `${data.speedTraps[0].code} ${data.speedTraps[0].stSpeed} KM/H` : null,
      trackTemp: data.weatherLatest ? `${Number(data.weatherLatest.track_temperature || 0).toFixed(0)}°C TRACK` : null,
    };
    window.dispatchEvent(new CustomEvent("automata:live-telemetry", { detail: store.liveTelemetry }));
    hqMapCtrl.update({ circuitId: cid, rows: liveMapRows, lapSec: data.overallBest || 90 });
    maybeOpenWatchHash();

    // Update Hero KPI HUD
    $("#hq-kpi-lap", el).textContent = data.overallBest ? fmtLapTime(data.overallBest) : "–";
    $("#hq-kpi-spd", el).textContent = data.speedTraps[0] ? `${data.speedTraps[0].stSpeed} KM/H` : "–";
    $("#hq-kpi-wx", el).textContent = data.weatherLatest
      ? `${Number(data.weatherLatest.track_temperature || 0).toFixed(0)}° / ${Number(data.weatherLatest.air_temperature || 0).toFixed(0)}°C`
      : "– / –";
    $("#hq-kpi-cars", el).textContent = String(data.rows.length);

    const maxSpeed = Math.max(300, ...data.speedTraps.map((r) => r.stSpeed));
    const minSpeed = Math.min(...data.speedTraps.map((r) => r.stSpeed), maxSpeed - 25) - 6;
    const totalCompLaps = Math.max(1, data.compounds.reduce((s, c) => s + c.laps, 0));
    const maxGap = Math.max(1.5, ...data.rows.filter((r) => Number.isFinite(r.bestLap) && data.overallBest).map((r) => r.bestLap - data.overallBest));

    $("#hq-feeds", el).innerHTML = `
      <!-- Top Row: 3 Sector Kings + Top Speed Trap KPI Cards -->
      <div class="hq-kings">
        ${data.bestS1 ? `<div class="hq-king" style="--kcol:var(--yellow)"><span>SECTOR 1 KING</span><b class="num">${esc(data.bestS1.code)} · ${fmtSectorTime(data.bestS1.s1)}s</b><small>${esc(data.bestS1.team)}</small></div>` : ""}
        ${data.bestS2 ? `<div class="hq-king" style="--kcol:var(--red-text)"><span>SECTOR 2 KING</span><b class="num">${esc(data.bestS2.code)} · ${fmtSectorTime(data.bestS2.s2)}s</b><small>${esc(data.bestS2.team)}</small></div>` : ""}
        ${data.bestS3 ? `<div class="hq-king" style="--kcol:var(--cyan)"><span>SECTOR 3 KING</span><b class="num">${esc(data.bestS3.code)} · ${fmtSectorTime(data.bestS3.s3)}s</b><small>${esc(data.bestS3.team)}</small></div>` : ""}
        ${data.speedTraps[0] ? `<div class="hq-king" style="--kcol:var(--purple)"><span>SPEED TRAP RECORD</span><b class="num">${esc(data.speedTraps[0].code)} · ${data.speedTraps[0].stSpeed} km/h</b><small>${esc(data.speedTraps[0].team)}</small></div>` : ""}
      </div>

      <!-- P1 vs P2 Front-Row Telemetry Faceoff Strip -->
      ${renderFrontRowDuel(data.rows[0], data.rows[1])}

      <!-- Focused View Filter Bar (reduces vertical scroll overload) -->
      <div class="hq-view-tabs" role="tablist" aria-label="HQ telemetry views">
        <button type="button" class="hq-vtab active" data-hqv="timing">TIMING &amp; PACE</button>
        <button type="button" class="hq-vtab" data-hqv="strategy">STRATEGY &amp; TYRES</button>
        <button type="button" class="hq-vtab" data-hqv="env">WEATHER &amp; CONTROL</button>
        <button type="button" class="hq-vtab" data-hqv="all">ALL FEEDS</button>
      </div>

      <div class="hq-bento" id="hq-bento-grid">
        <!-- Main Left: Full Interactive Classification & Sector Timing Tower -->
        <div class="hq-card hq-span-2" data-jump="Classification" data-cat="timing">
          <div class="pw-subhead">
            <span>SESSION TIMING CLASSIFICATION (${data.rows.length} DRIVERS · CLICK ROW TO INSPECT)</span>
            <input type="search" id="hq-filter" class="hq-filter-input" placeholder="Filter driver or team…" aria-label="Filter classification">
          </div>
          <div class="tablewrap">
            <table class="hq-table hq-table-interactive">
              <thead>
                <tr>
                  <th>Pos</th><th>Driver</th><th>Tyre</th><th>Best Lap</th><th class="tl">Gap / Pace</th><th>S1</th><th>S2</th><th>S3</th><th>Trap</th><th>Laps</th>
                </tr>
              </thead>
              <tbody id="hq-class-body">
                ${data.rows.slice(0, 20).map((r, i) => {
                  const compL = (r.compound || "M")[0];
                  const gapVal = Number.isFinite(r.bestLap) && data.overallBest ? r.bestLap - data.overallBest : null;
                  const gapStr = i === 0 ? "LEAD" : gapVal != null ? `+${gapVal.toFixed(3)}` : "–";
                  const gapPct = gapVal != null ? Math.max(8, 100 - (gapVal / maxGap) * 88) : 0;
                  const s1Cls = data.bestS1 && r.s1 <= data.bestS1.s1 + 0.002 ? "c-purple" : "";
                  const s2Cls = data.bestS2 && r.s2 <= data.bestS2.s2 + 0.002 ? "c-purple" : "";
                  const s3Cls = data.bestS3 && r.s3 <= data.bestS3.s3 + 0.002 ? "c-purple" : "";
                  return `<tr class="hq-drv-row" data-num="${r.number}" data-search="${esc(`${r.code} ${r.name} ${r.team}`.toLowerCase())}" style="--team:${r.color}">
                    <td class="num"><span class="hq-pos-pill ${i === 0 ? "p1" : i < 3 ? "p3" : ""}">${i + 1}</span></td>
                    <td><span class="tick inline" style="background:${r.color}"></span><b>${esc(r.code)}</b></td>
                    <td><span class="tyre-b t-${esc(compL)}">${esc(compL)}</span></td>
                    <td class="num ${i === 0 ? "c-purple" : ""}">${Number.isFinite(r.bestLap) ? fmtLapTime(r.bestLap) : "–"}</td>
                    <td class="tl"><div class="hq-pace-cell"><span class="num" style="color:var(--slate)">${gapStr}</span>${gapPct ? `<span class="hq-pace-bar"><i style="width:${gapPct.toFixed(1)}%"></i></span>` : ""}</div></td>
                    <td class="num ${s1Cls}">${Number.isFinite(r.s1) ? fmtSectorTime(r.s1) : "–"}</td>
                    <td class="num ${s2Cls}">${Number.isFinite(r.s2) ? fmtSectorTime(r.s2) : "–"}</td>
                    <td class="num ${s3Cls}">${Number.isFinite(r.s3) ? fmtSectorTime(r.s3) : "–"}</td>
                    <td class="num">${r.stSpeed ? `${r.stSpeed}` : "–"}</td>
                    <td class="num" style="color:var(--slate)">${r.lapCount || "–"}</td>
                  </tr>
                  <tr class="hq-drawer-row" data-drawer="${r.number}" hidden><td colspan="10">${renderDriverDrawer(r, data.overallBest)}</td></tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <!-- Tyre Stint Strategy Timeline Wall -->
        <div class="hq-card" data-jump="Stint Wall" data-cat="strategy">
          <div class="pw-subhead"><span>TYRE STINT STRATEGY WALL</span><span>LAPS 1–${data.maxStintLap}</span></div>
          ${renderStintWallHTML(data.rows, data.maxStintLap)}
        </div>

        <!-- Constructor Pace & Speed Matrix -->
        <div class="hq-card" data-jump="Team Pace" data-cat="timing">
          <div class="pw-subhead"><span>CONSTRUCTOR PACE &amp; SPEED MATRIX</span><span>BEST LAP · TRAP</span></div>
          ${renderConstructorPaceHTML(data.teamPace)}
        </div>

        <!-- Speed Trap Bars -->
        <div class="hq-card" data-jump="Speed Traps" data-cat="timing">
          <div class="pw-subhead"><span>SPEED TRAP LEADERBOARD</span><span>KM/H</span></div>
          ${data.speedTraps.length ? `<div class="hq-bars">
            ${data.speedTraps.map((r) => {
              const pctW = Math.max(18, ((r.stSpeed - minSpeed) / Math.max(1, maxSpeed - minSpeed)) * 100);
              return `<div class="hq-bar-row" style="--team:${r.color}">
                <b>${esc(r.code)}</b>
                <span class="hq-bar-track"><i style="width:${pctW.toFixed(1)}%"></i></span>
                <span class="num">${r.stSpeed}</span>
              </div>`;
            }).join("")}
          </div>` : `<p class="fine">No speed-trap readings recorded.</p>`}
        </div>

        <!-- Track Environment & Wind Vector Compass -->
        <div class="hq-card" data-jump="Weather" data-cat="env">
          <div class="pw-subhead"><span>ENVIRONMENT &amp; WIND VECTOR</span><span>LIVE SENSORS</span></div>
          ${renderWeatherCompass(data.weatherLatest, data.weatherSeries)}
        </div>

        <!-- Lap-Time Pace Distribution Box-and-Whisker + Compound Scatter -->
        <div class="hq-card" data-jump="Pace Boxplot" data-cat="timing">
          <div class="pw-subhead"><span>RACE / LONG-RUN PACE DISTRIBUTION</span><span>IQR BOXPLOT + COMPOUND SCATTER</span></div>
          ${renderPaceBoxplotSVG(data.rows, data.rawLaps, data.rawStints)}
        </div>

        <!-- Tyre Degradation Curves (Lap Time vs. Tyre Age) -->
        <div class="hq-card" data-jump="Tyre Deg" data-cat="strategy">
          <div class="pw-subhead"><span>TYRE DEGRADATION MODEL</span><span>OLS SLOPE (SEC / LAP)</span></div>
          ${renderTyreDegSVG(data.rawLaps, data.rawStints)}
        </div>

        <!-- Theoretical Ideal Lap vs. Actual Best OR Lap-by-Lap Race Position Chart -->
        <div class="hq-card" data-jump="${data.isRaceLike ? "Positions" : "Ideal Laps"}" data-cat="strategy">
          <div class="pw-subhead">
            <span>${data.isRaceLike ? "LAP-BY-LAP POSITION PROGRESSION" : "THEORETICAL IDEAL LAP VS ACTUAL"}</span>
            <span>${data.isRaceLike ? "TOP 10 POSITIONS" : "BEST S1+S2+S3 DELTA"}</span>
          </div>
          ${data.isRaceLike ? renderPositionChartSVG(data.rows, data.rawPositions, data.rawLaps) : renderIdealLapHTML(data.rows)}
        </div>

        <!-- Tyre Compound Pace & Mileage Matrix -->
        <div class="hq-card" data-jump="Compounds" data-cat="strategy">
          <div class="pw-subhead"><span>TYRE COMPOUND TELEMETRY</span><span>MILEAGE &amp; PACE</span></div>
          ${data.compounds.length ? `<div class="hq-comp-list">
            ${data.compounds.map((c) => {
              const col = COMPOUND_COLOR[c.compound] || "#9aa3b5";
              const share = Math.round((c.laps / totalCompLaps) * 100);
              return `<div class="hq-comp-row">
                <span class="tyre-b t-${esc(c.compound[0])}">${esc(c.compound[0])}</span>
                <div class="hq-comp-mid">
                  <div class="hq-comp-top"><b>${esc(c.compound)}</b><span class="num">${c.laps} laps (${share}%)</span></div>
                  <span class="hq-comp-track"><i style="width:${share}%;background:${col}"></i></span>
                  ${Number.isFinite(c.bestLap) ? `<small class="num">Fastest: <b>${esc(c.bestDriver)}</b> · ${fmtLapTime(c.bestLap)}</small>` : ""}
                </div>
              </div>`;
            }).join("")}
          </div>` : `<p class="fine">Compound stint data unavailable.</p>`}
        </div>

        <!-- Race Control & Team Radio Stream -->
        <div class="hq-card hq-span-2" data-cat="env">
          <div class="pw-subhead"><span>FIA RACE CONTROL &amp; RADIO</span><span>LATEST FEED</span></div>
          <ul class="rc-list">
            ${data.raceControl.length ? data.raceControl.slice(0, 5).map((m) => `
              <li><span class="rc-flag">${esc(m.flag || m.category || "INFO")}</span><span>${esc(m.message || "")}</span></li>`).join("")
              : `<li><span>No race control messages.</span></li>`}
          </ul>
          ${data.radios.length ? `<div class="radio-list" style="margin-top:.75rem">
            ${data.radios.slice(0, 2).map((r) => `
              <div class="radio-card" style="--team:${r.color}">
                <div class="radio-head"><span class="tick inline" style="background:${r.color}"></span><b>${esc(r.code)}</b><small>TEAM RADIO</small></div>
                <audio controls preload="none" src="${esc(r.recording_url)}"></audio>
              </div>`).join("")}
          </div>` : ""}
        </div>
      </div>
    `;

    // Wire focused sub-view tabs (defaults to TIMING & PACE for clean above-the-fold density)
    const applyHqView = (cat) => {
      el.querySelectorAll(".hq-vtab").forEach((b) => b.classList.toggle("active", b.dataset.hqv === cat));
      el.querySelectorAll("#hq-bento-grid > [data-cat]").forEach((card) => {
        card.hidden = cat !== "all" && card.dataset.cat !== cat;
      });
    };
    el.querySelectorAll(".hq-vtab").forEach((b) => {
      b.onclick = () => { sfx.tick(800); applyHqView(b.dataset.hqv); };
    });
    applyHqView("timing");

    // Interactive click-row Driver Telemetry Drawer
    el.querySelectorAll(".hq-drv-row").forEach((tr) => {
      tr.onclick = () => {
        const num = tr.dataset.num;
        const dr = el.querySelector(`.hq-drawer-row[data-drawer="${num}"]`);
        if (!dr) return;
        const opening = dr.hidden;
        el.querySelectorAll(".hq-drawer-row").forEach((x) => { x.hidden = true; });
        el.querySelectorAll(".hq-drv-row").forEach((x) => x.classList.remove("is-open"));
        dr.hidden = !opening;
        tr.classList.toggle("is-open", opening);
        sfx.tick(opening ? 840 : 620);
      };
    });

    // Live driver/team filter
    const filterInput = $("#hq-filter", el);
    if (filterInput) {
      filterInput.oninput = () => {
        const q = filterInput.value.trim().toLowerCase();
        el.querySelectorAll(".hq-drv-row").forEach((tr) => {
          const hit = !q || tr.dataset.search.includes(q);
          tr.hidden = !hit;
          const dr = el.querySelector(`.hq-drawer-row[data-drawer="${tr.dataset.num}"]`);
          if (dr && !hit) dr.hidden = true;
        });
      };
    }
  };

  /** Rate-limit-safe 2-wave OpenF1 session loader (respects 3 req/s free-tier ceiling). */
  const loadSession = async (sess) => {
    if (!sess?.session_key) { renderLocalFallback(); return; }
    state.currentKey = sess.session_key;
    el.querySelectorAll(".hq-chip").forEach((b) => b.classList.toggle("active", b.dataset.sk === String(sess.session_key)));
    $("#hq-feeds", el).innerHTML = `<p class="loading">Streaming ${esc(sess.location || "GP")} ${esc(sess.session_name)} channels from OpenF1…</p>`;

    const sk = sess.session_key;
    // Wave 1 (3 core endpoints: drivers, laps, stints) — renders full timing & stints immediately
    const [drivers, laps, stints] = await Promise.all([
      openf1(`/drivers?session_key=${sk}`),
      openf1(`/laps?session_key=${sk}`),
      openf1(`/stints?session_key=${sk}`),
    ]);

    if (state.currentKey !== sk) return;
    if (!Array.isArray(drivers) || !drivers.length) {
      renderLocalFallback();
      return;
    }

    const baseArgs = {
      session: sess,
      drivers,
      laps: Array.isArray(laps) ? laps : [],
      stints: Array.isArray(stints) ? stints : [],
    };
    renderCompiled(compileHQTelemetry(baseArgs));

    // Wave 2 (paced cleanly via shared openf1.js token queue): positions, weather, race control, radio
    if (state.currentKey !== sk) return;
    const [positions, weather, raceControl, teamRadio] = await Promise.all([
      openf1(`/position?session_key=${sk}`),
      openf1(`/weather?session_key=${sk}`),
      openf1(`/race_control?session_key=${sk}`),
      openf1(`/team_radio?session_key=${sk}`),
    ]);
    if (state.currentKey !== sk) return;

    renderCompiled(compileHQTelemetry({
      ...baseArgs,
      positions: Array.isArray(positions) ? positions : [],
      weather: Array.isArray(weather) ? weather : [],
      raceControl: Array.isArray(raceControl) ? raceControl : [],
      teamRadio: Array.isArray(teamRadio) ? teamRadio : [],
    }));
  };

  const loadMeeting = async (meetingKey) => {
    const chips = $("#hq-session-chips", el);
    chips.innerHTML = `<span class="loading">Loading sessions…</span>`;
    const list = await openf1(`/sessions?meeting_key=${meetingKey}`);
    const now = Date.now();
    const started = Array.isArray(list) ? list.filter((s) => !s.date_start || Date.parse(s.date_start) <= now) : [];
    state.sessions = started.length ? started : (Array.isArray(list) ? list : []);
    if (!state.sessions.length) { renderLocalFallback(); return; }

    chips.innerHTML = state.sessions.map((s) => `
      <button type="button" class="hq-chip" data-sk="${s.session_key}" data-cursor="FEED">${esc(s.session_name)}</button>`).join("");
    chips.querySelectorAll(".hq-chip").forEach((btn) => {
      btn.onclick = () => {
        sfx.tick(820);
        const s = state.sessions.find((x) => String(x.session_key) === btn.dataset.sk);
        if (s) loadSession(s);
      };
    });
    await loadSession(state.sessions[state.sessions.length - 1]);
  };

  if (navigator.webdriver) {
    renderLocalFallback();
    return;
  }

  // Boot: pull current year's meetings from OpenF1, newest GP first
  const curYear = new Date().getUTCFullYear();
  let meetings = await openf1(`/meetings?year=${curYear}`);
  if (!Array.isArray(meetings) || !meetings.length) meetings = await openf1(`/meetings?year=${curYear - 1}`);
  const now = Date.now();
  const valid = Array.isArray(meetings)
    ? meetings.filter((m) => (!m.date_start || Date.parse(m.date_start) <= now) && !/testing/i.test(m.meeting_name || "")).reverse()
    : [];
  state.meetings = valid;

  const sel = $("#hq-meeting", el);
  if (!valid.length) {
    renderLocalFallback();
    return;
  }
  sel.innerHTML = valid.slice(0, 24).map((m) => `<option value="${m.meeting_key}">${esc(m.meeting_name || m.location)}</option>`).join("");
  sel.onchange = () => { sfx.tick(760); loadMeeting(sel.value); };
  await loadMeeting(valid[0].meeting_key);
}
