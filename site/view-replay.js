// F1 TV-Style Session Replay Mode (Race, Qualifying, Sprint, Practice):
// Full 24-microsector timing board (S1/S2/S3 purple/green/yellow/pit blocks),
// right-hand numeric sector splits, tyre badges, live 2D 20-car circuit tracker,
// weather readout, timeline with flag event markers, and live 3D wireframe stage sync.

import { sfx } from "./fx.js";
import { mapOpenF1Circuit } from "./live.js";
import { analyzeCircuitGeometry, createTacticalMapMount, detectTrackBattles } from "./livemap.js";
import { colour } from "./names.js";
import { openf1Fetch as openf1 } from "./openf1.js";
import { buildFallbackReplay, buildSessionReplay, evaluateReplayFrame } from "./replay-engine.js";
import { stage } from "./stage3d.js";
import { $, esc, getJSON, pageCache, store } from "./ui.js";

/** Parses SVG path "M x y L x y ... Z" into normalized array of [x, y] points for the 2D live track map. */
function parsePathPts(circuit) {
  if (!circuit?.d) return null;
  const pts = [];
  const re = /[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
  let m;
  while ((m = re.exec(circuit.d))) pts.push([Number(m[1]), Number(m[2])]);
  return pts.length >= 8 ? { pts, w: circuit.w || 1000, h: circuit.h || 600, start: circuit.start || pts[0] } : null;
}

function sample2D(mapData, u) {
  const { pts } = mapData;
  const n = pts.length;
  const wrapped = ((u % 1) + 1) % 1;
  const f = wrapped * n;
  const i0 = Math.floor(f) % n;
  const i1 = (i0 + 1) % n;
  const k = f - Math.floor(f);
  return [
    pts[i0][0] + (pts[i1][0] - pts[i0][0]) * k,
    pts[i0][1] + (pts[i1][1] - pts[i0][1]) * k,
  ];
}

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`
    : `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export function renderReplay(index, forecast) {
  const el = $("#replay-body");
  if (!el) return { onEnter: () => {}, onLeave: () => {} };

  const curYear = new Date().getUTCFullYear();
  const years = [curYear, curYear - 1, curYear - 2, curYear - 3].filter((y) => y >= 2023);

  el.innerHTML = `
    <div class="rp-toolbar">
      <div class="rp-pickers">
        <label class="select">Year
          <select id="rp-year">${years.map((y) => `<option value="${y}">${y}</option>`).join("")}</select>
        </label>
        <label class="select">Grand Prix
          <select id="rp-meeting"><option>Loading calendar…</option></select>
        </label>
        <label class="select">Session
          <select id="rp-session"><option>Loading…</option></select>
        </label>
        <button type="button" class="hud-btn hud-btn-accent" id="rp-load">LOAD TELEMETRY</button>
      </div>
      <div class="rp-transport">
        <button type="button" class="hud-btn hud-btn-accent" id="rp-play">▶ PLAY</button>
        <button type="button" class="hud-btn" id="rp-back" title="Back 15s">−15s</button>
        <button type="button" class="hud-btn" id="rp-fwd" title="Forward 15s">+15s</button>
        <select id="rp-speed" aria-label="Replay speed">
          <option value="1">1x</option>
          <option value="3">3x</option>
          <option value="10" selected>10x</option>
          <option value="30">30x</option>
        </select>
      </div>
    </div>

    <div class="rp-screen" id="rp-screen">
      <!-- F1 TV Broadcast Header -->
      <div class="rp-head">
        <span class="rp-clock num" id="rp-clock">00:00</span>
        <span class="rp-title" id="rp-title">SELECT A SESSION TO REPLAY MICROSECTOR TELEMETRY</span>
        <span class="rp-flag-pill flag-green" id="rp-flag">READY</span>
      </div>

      <!-- Master Timeline Scrubber with Flag Markers & Clickable Event Jump Pills -->
      <div class="rp-timeline-wrap">
        <div class="rp-markers" id="rp-markers"></div>
        <input type="range" id="rp-scrub" min="0" max="1000" value="0" aria-label="Session replay timeline">
        <div class="rp-tl-bottom">
          <div class="rp-rc-ticker" id="rp-rc-ticker">RACE CONTROL // STANDBY</div>
          <div class="rp-events" id="rp-events"></div>
        </div>
      </div>

      <!-- Main F1 TV Data Channel Grid: Left Timing/Microsectors + Right Sectors/Map/Weather -->
      <div class="rp-board">
        <div class="rp-left">
          <div class="rp-col-headers">
            <span class="rch-pos"></span>
            <span class="rch-lap">LAP TIME</span>
            <span class="rch-gap">GAP</span>
            <span class="rch-cur">CURRENT</span>
            <span class="rch-s1">Sector 1</span>
            <span class="rch-s2">Sector 2</span>
            <span class="rch-s3">Sector 3</span>
          </div>
          <div class="rp-rows" id="rp-rows">
            <p class="loading" style="padding:1rem">Enter this station or click LOAD TELEMETRY to pull the latest GP session…</p>
          </div>
          <div class="rp-wave-wrap" id="rp-wave"></div>
        </div>

        <aside class="rp-right">
          <div class="rp-focus-card" id="rp-focus-card"></div>

          <div class="rp-map-bar">
            <div class="lm-modes" role="group" aria-label="Replay map view mode">
              <button type="button" class="lm-mbtn active" data-mm="tactical">TACTICAL</button>
              <button type="button" class="lm-mbtn" data-mm="thermal">THERMAL</button>
            </div>
            <button type="button" class="lm-mbtn active" id="rp-pit-toggle" title="Toggle Pit Rejoin Ghost">PIT GHOST</button>
          </div>
          <div class="rp-bottom-widget rp-bottom-stacked">
            <div class="rp-minimap rp-minimap-lg" id="rp-minimap"></div>
            <div class="rp-battles" id="rp-battles"></div>
            <div class="rp-weather" id="rp-weather">
              <div><span>AIR</span><b class="num">–</b></div>
              <div><span>TRACK</span><b class="num">–</b></div>
              <div><span>WIND</span><b class="num">–</b></div>
              <div><span>HUMIDITY</span><b class="num">–</b></div>
              <div><span>PRESSURE</span><b class="num">–</b></div>
            </div>
            <div class="rw-radio-player" id="rp-radio-player" hidden></div>
          </div>

          <div class="rp-sec-head" style="margin-top:.75rem">
            <span>SECTORS</span>
            <span class="rs-h1">1</span>
            <span class="rs-h2">2</span>
            <span class="rs-h3">3</span>
          </div>
          <div class="rp-sec-rows" id="rp-sec-rows"></div>

          <div class="rp-tyre-legend">
            <span class="rtl-title">TYRE CHOICE</span>
            <div class="rtl-chips">
              <span class="tyre-b t-S">S</span>
              <span class="tyre-b t-M">M</span>
              <span class="tyre-b t-H">H</span>
              <span class="tyre-b t-I">I</span>
              <span class="tyre-b t-W">W</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  `;

  const state = {
    booted: false,
    meetings: [],
    sessions: [],
    replay: null,
    circuitId: null,
    geom: null,
    mapMode: "tactical",
    showPitGhost: true,
    tMs: 0,
    playing: false,
    speed: 10,
    selectedCode: null,
    lastFlag: "GREEN",
    raf: null,
    lastFrameTs: 0,
    lastDomRenderTs: 0,
  };

  const mapMount = createTacticalMapMount($("#rp-minimap", el), {
    onCarClick: (code) => {
      state.selectedCode = state.selectedCode === code ? null : code;
      sfx.tick(820);
      renderFrame(true);
    },
  });

  const renderMinimap = (frame) => {
    mapMount.render(state.geom, frame.rows, {
      mode: state.mapMode,
      selectedCode: state.selectedCode,
      showPitGhost: state.showPitGhost,
      flag: frame.flag,
      circuitId: state.circuitId,
      compact: true,
    });

    const bBox = $("#rp-battles", el);
    if (bBox) {
      const fights = detectTrackBattles(frame.rows);
      bBox.innerHTML = fights.length
        ? fights.slice(0, 3).map((b) => `<span class="lm-bchip">⚡ DRS BATTLE · <b>${esc(b.behind.code)}</b> → <b>${esc(b.ahead.code)}</b> (${b.estGapSec.toFixed(1)}s)</span>`).join("")
        : `<span class="lm-bchip muted">NO ACTIVE &lt;1.0S BATTLES · CLICK ANY CAR TO TRACK PIT EXIT</span>`;
    }
  };

  /** Bottom F1 TV telemetry waveform: plots lap-time pace evolution for top 3 / selected driver with live playhead. */
  const renderWave = (frame) => {
    const box = $("#rp-wave", el);
    if (!box || !state.replay) return;
    const W = 680, H = 74, m = { l: 8, r: 8, t: 14, b: 8 };
    const span = Math.max(1, state.replay.t1 - state.replay.t0);
    const pickCodes = new Set(frame.rows.slice(0, 3).map((r) => r.code));
    if (state.selectedCode) pickCodes.add(state.selectedCode);
    const drvs = state.replay.drivers.filter((d) => pickCodes.has(d.code));
    const allDur = drvs.flatMap((d) => d.laps.filter((l) => l.duration && !l.isPitOut).map((l) => l.duration));
    if (allDur.length < 2) {
      box.innerHTML = `<div class="rw-head"><span>PACE TRACE</span><span>WAITING FOR TIMED LAPS</span></div>`;
      return;
    }
    const minD = Math.min(...allDur);
    const maxD = Math.min(minD + 12, Math.max(...allDur));
    const x = (ms) => m.l + Math.max(0, Math.min(1, (ms - state.replay.t0) / span)) * (W - m.l - m.r);
    const y = (dur) => m.t + Math.max(0, Math.min(1, (dur - minD) / Math.max(0.5, maxD - minD))) * (H - m.t - m.b);
    const playX = x(frame.tMs).toFixed(1);

    const curves = drvs.map((d) => {
      const pts = d.laps.filter((l) => l.duration && !l.isPitOut && l.endMs <= frame.tMs);
      if (!pts.length) return "";
      const path = pts.map((l, i) => `${i === 0 ? "M" : "L"}${x(l.endMs).toFixed(1)} ${y(l.duration).toFixed(1)}`).join("");
      const last = pts[pts.length - 1];
      const sw = d.code === state.selectedCode ? 2.4 : 1.5;
      return `<path d="${path}" fill="none" stroke="${d.color}" stroke-width="${sw}" stroke-linejoin="round" opacity="${d.code === state.selectedCode ? 1 : 0.78}"/>
        <circle cx="${x(last.endMs).toFixed(1)}" cy="${y(last.duration).toFixed(1)}" r="2.8" fill="${d.color}"/>`;
    }).join("");

    const focusLabel = state.selectedCode || frame.rows[0]?.code || "LEAD";
    box.innerHTML = `
      <div class="rw-head">
        <span>SESSION PACE TRACE · ${esc(focusLabel)} + LEADERS (HIGHER = FASTER)</span>
        <span class="num">BEST ${minD.toFixed(3)}s</span>
      </div>
      <svg viewBox="0 0 ${W} ${H}" aria-hidden="true">
        <line x1="${m.l}" x2="${W - m.r}" y1="${H * 0.5}" y2="${H * 0.5}" stroke="var(--rule)" stroke-dasharray="3 4"/>
        ${curves}
        <line x1="${playX}" x2="${playX}" y1="4" y2="${H - 4}" stroke="var(--red-text)" stroke-width="1.4"/>
      </svg>`;
  };

  const renderFrame = (force = false) => {
    if (!state.replay) return;
    const now = performance.now();
    // Cap heavy DOM microsector grid painting to ~15fps while 3D/2D maps stay smooth
    if (!force && now - state.lastDomRenderTs < 66) return;
    state.lastDomRenderTs = now;

    const frame = evaluateReplayFrame(state.replay, state.tMs);
    const clockPrefix = state.replay.isRaceLike
      ? `L${frame.lap}/${frame.totalLaps} · ${fmtClock(frame.elapsedSec)}`
      : `${(state.replay.sessionName || "SES").slice(0, 4).toUpperCase()} / ${fmtClock(frame.elapsedSec)}`;
    $("#rp-clock", el).textContent = clockPrefix;
    $("#rp-scrub", el).value = String(Math.round(frame.progress * 1000));
    $("#rp-rc-ticker", el).textContent = `RACE CONTROL // ${frame.rcMessage}`;

    const flagEl = $("#rp-flag", el);
    flagEl.textContent = frame.flag;
    flagEl.className = `rp-flag-pill ${frame.flag === "RED" ? "flag-red" : frame.flag === "GREEN" ? "flag-green" : "flag-yellow"}`;
    if (frame.flag !== state.lastFlag) {
      state.lastFlag = frame.flag;
      stage.setFlagMode(frame.flag);
    }

    // Left F1 TV microsector rows
    const mkBlocks = (arr) => arr.map((c) => `<i class="ms-${c}"></i>`).join("");
    $("#rp-rows", el).innerHTML = frame.rows.slice(0, 20).map((r) => `
      <button type="button" class="rp-row ${state.selectedCode === r.code ? "is-sel" : ""}" data-code="${esc(r.code)}" style="--team:${r.color}">
        <span class="rr-pos">
          <span class="rr-num num">${r.pos}</span>
          <span class="rr-code">${esc(r.code)}</span>
          <span class="tyre-b t-${esc(r.compound)}">${esc(r.compound)}</span>
        </span>
        <span class="rr-lap num">${esc(r.lapTime)}</span>
        <span class="rr-gap num">${esc(r.gap)}</span>
        <span class="rr-cur num c-${r.currentColor}">${esc(r.currentText)}</span>
        <span class="rr-ms">${mkBlocks(r.micro.s1)}</span>
        <span class="rr-ms">${mkBlocks(r.micro.s2)}</span>
        <span class="rr-ms">${mkBlocks(r.micro.s3)}</span>
      </button>`).join("");

    // Right numeric sector times panel (mirrors screenshot layout)
    $("#rp-sec-rows", el).innerHTML = frame.rows.slice(0, 20).map((r) => `
      <div class="rp-sec-row ${state.selectedCode === r.code ? "is-sel" : ""}">
        <span class="rsr-name">${esc(r.fullName)}</span>
        <span class="num c-${r.s1.cls}">${esc(r.s1.val)}</span>
        <span class="num c-${r.s2.cls}">${esc(r.s2.val)}</span>
        <span class="num c-${r.s3.cls}">${esc(r.s3.val)}</span>
      </div>`).join("");

    // Weather readout
    const w = frame.weather;
    if (w) {
      $("#rp-weather", el).innerHTML = `
        <div><span>AIR</span><b class="num">${w.airTemp != null ? `${Number(w.airTemp).toFixed(1)}°C` : "–"}</b></div>
        <div><span>TRACK</span><b class="num">${w.trackTemp != null ? `${Number(w.trackTemp).toFixed(1)}°C` : "–"}</b></div>
        <div><span>WIND</span><b class="num">${w.wind != null ? `${Number(w.wind).toFixed(1)} m/s` : "–"}</b></div>
        <div><span>HUMIDITY</span><b class="num">${w.humidity != null ? `${Number(w.humidity).toFixed(0)}%` : "–"}</b></div>
        <div><span>PRESSURE</span><b class="num">${w.pressure != null ? `${Number(w.pressure).toFixed(1)} mBar` : "–"}</b></div>`;
    }

    // Pinned Driver Focus Broadcast Telemetry Card
    const focusDrv = (state.selectedCode && frame.rows.find((r) => r.code === state.selectedCode)) || frame.rows[0];
    const focusEl = $("#rp-focus-card", el);
    if (focusEl && focusDrv) {
      const allMs = [...focusDrv.micro.s1, ...focusDrv.micro.s2, ...focusDrv.micro.s3];
      const purp = allMs.filter((c) => c === "p").length;
      const grn = allMs.filter((c) => c === "g").length;
      focusEl.style.setProperty("--team", focusDrv.color);
      focusEl.innerHTML = `
        <div class="rpf-top">
          <span><b class="rpf-pos num">P${focusDrv.pos}</b><b class="rpf-code">${esc(focusDrv.code)}</b><small>${esc(focusDrv.fullName)}</small></span>
          <span class="tyre-b t-${esc(focusDrv.compound)}">${esc(focusDrv.compound)}</span>
        </div>
        <div class="rpf-metrics num">
          <div><span>LAP</span><b>${esc(focusDrv.lapTime || "—")}</b></div>
          <div><span>GAP</span><b>${esc(focusDrv.gap || "—")}</b></div>
          <div><span>MICRO</span><b>${purp}P · ${grn}G</b></div>
        </div>`;
    }

    renderMinimap(frame);
    renderWave(frame);

    // Sync top 5 (plus selected driver) on-track cars onto the 3D wireframe background circuit
    const onTrack = frame.rows.filter((r) => r.onTrack);
    const featured = onTrack.slice(0, 5);
    if (state.selectedCode && !featured.some((r) => r.code === state.selectedCode)) {
      const sel = onTrack.find((r) => r.code === state.selectedCode);
      if (sel) featured[featured.length - 1] = sel;
    }
    if (featured.length) {
      stage.setGhostCars(featured.map((r) => ({ u: r.trackU, color: r.color })));
    }

    // Wire click-to-highlight driver rows
    $("#rp-rows", el).querySelectorAll(".rp-row").forEach((btn) => {
      btn.onclick = () => {
        state.selectedCode = state.selectedCode === btn.dataset.code ? null : btn.dataset.code;
        sfx.tick(820);
        renderFrame(true);
      };
    });
  };

  const setReplay = (replay, circuitId) => {
    state.replay = replay;
    state.playing = false;
    cancelAnimationFrame(state.raf);
    $("#rp-play", el).textContent = "▶ PLAY";
    // Start 22% into the session so cars & microsectors are immediately active on screen!
    state.tMs = replay.t0 + (replay.t1 - replay.t0) * 0.22;
    state.lastFlag = "GREEN";
    $("#rp-title", el).textContent = replay.title;

    // Resolve circuit for 60fps Tactical 2D map & 3D wireframe background
    const fallbackCid = forecast?.race?.circuit || forecast?.next_race?.circuit || Object.keys(store.circuits || {})[0];
    state.circuitId = (circuitId && store.circuits?.[circuitId]) ? circuitId : fallbackCid;
    state.geom = state.circuitId && store.circuits?.[state.circuitId] ? analyzeCircuitGeometry(store.circuits[state.circuitId], state.circuitId) : null;
    if (state.circuitId && store.circuits?.[state.circuitId]) {
      const topColors = replay.drivers.slice(0, 5).map((d) => d.color);
      stage.setCircuit(store.circuits[state.circuitId], topColors, state.circuitId);
      const pill = $("#hud-circuit");
      if (pill) pill.textContent = `REPLAY · ${replay.title}`;
    }

    // Render flag event ticks & clickable jump pills on the master timeline
    const span = Math.max(1, replay.t1 - replay.t0);
    const keyFlags = replay.raceControl.filter((m) => /SC|VSC|RED|SAFETY/i.test(m.flag));
    const markers = replay.raceControl
      .filter((m) => /YELLOW|SC|VSC|RED|SAFETY/i.test(m.flag))
      .map((m) => {
        const pctPos = Math.max(0, Math.min(100, ((m.t - replay.t0) / span) * 100));
        const cls = /RED/i.test(m.flag) ? "mk-red" : "mk-yel";
        return `<i class="${cls}" style="left:${pctPos.toFixed(2)}%" title="${esc(m.flag)}: ${esc(m.message)}"></i>`;
      }).join("");
    $("#rp-markers", el).innerHTML = markers;

    const jumpPills = [
      { label: "START", t: replay.t0 + span * 0.03, cls: "" },
      { label: "MID-SESSION", t: replay.t0 + span * 0.50, cls: "" },
      { label: "FINAL PUSH", t: replay.t0 + span * 0.88, cls: "" },
      ...keyFlags.slice(0, 3).map((m) => ({
        label: /RED/i.test(m.flag) ? "RED FLAG" : /VSC/i.test(m.flag) ? "VSC" : "SAFETY CAR",
        t: m.t,
        cls: /RED/i.test(m.flag) ? "ev-red" : "ev-yel",
      })),
    ];
    const evBox = $("#rp-events", el);
    if (evBox) {
      evBox.innerHTML = jumpPills.map((ev, idx) => `<button type="button" class="rp-ev-pill ${ev.cls}" data-ev="${idx}">${esc(ev.label)}</button>`).join("");
      evBox.querySelectorAll(".rp-ev-pill").forEach((b) => {
        b.onclick = () => {
          const ev = jumpPills[Number(b.dataset.ev)];
          if (!ev) return;
          state.tMs = Math.max(replay.t0, Math.min(replay.t1, ev.t));
          sfx.tick(780);
          renderFrame(true);
        };
      });
    }

    renderFrame(true);
  };

  const loadFallbackForLocalRace = async (sessionName = "Qualifying") => {
    const first = index?.[0];
    let page = forecast?.status === "open"
      ? { season: forecast.race.season, race: forecast.race.race, circuit: forecast.race.circuit, predictions: forecast.predictions }
      : null;
    if (!page && first) {
      page = pageCache[first.key] ||= await getJSON(`data/races/${first.key}.json`).catch(() => null);
    }
    const replay = buildFallbackReplay(page, { sessionName, colourFn: colour });
    setReplay(replay, page?.circuit);
  };

  const loadSelectedOpenF1Session = async () => {
    const sk = $("#rp-session", el).value;
    const sess = state.sessions.find((s) => String(s.session_key) === sk);
    if (!sess) {
      await loadFallbackForLocalRace("Qualifying");
      return;
    }

    $("#rp-rows", el).innerHTML = `<p class="loading" style="padding:1rem">Pulling microsectors, laps, stints, positions &amp; weather for ${esc(sess.location || "GP")} ${esc(sess.session_name)}…</p>`;
    sfx.tick(700);

    // Rate-paced via shared openf1.js queue & in-memory cache
    const [drivers, laps, stints, positions, raceControl, weather] = await Promise.all([
      openf1(`/drivers?session_key=${sk}`),
      openf1(`/laps?session_key=${sk}`),
      openf1(`/stints?session_key=${sk}`),
      openf1(`/position?session_key=${sk}`),
      openf1(`/race_control?session_key=${sk}`),
      openf1(`/weather?session_key=${sk}`),
    ]);

    if (!Array.isArray(drivers) || !Array.isArray(laps) || !laps.length) {
      await loadFallbackForLocalRace(sess.session_name || "Qualifying");
      return;
    }

    const replay = buildSessionReplay({
      session: sess,
      drivers,
      laps,
      stints: Array.isArray(stints) ? stints : [],
      positions: Array.isArray(positions) ? positions : [],
      raceControl: Array.isArray(raceControl) ? raceControl : [],
      weather: Array.isArray(weather) ? weather : [],
    });
    setReplay(replay, mapOpenF1Circuit(sess));
    sfx.pulse(560);

    // Non-blocking Pit-Wall Team Radio clip player for Replay
    openf1(`/team_radio?session_key=${sk}`).then((radios) => {
      const box = $("#rp-radio-player", el);
      if (!box) return;
      const valid = Array.isArray(radios) ? radios.filter((r) => r.recording_url).slice(-1) : [];
      if (!valid.length) { box.hidden = true; return; }
      const clip = valid[0];
      const drv = drivers.find((d) => d.driver_number === clip.driver_number);
      const col = drv?.team_colour ? `#${drv.team_colour}` : "#ffd23f";
      box.hidden = false;
      box.style.setProperty("--team", col);
      box.innerHTML = `
        <div class="rwr-head">
          <span class="rwr-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
          <b>PIT WALL RADIO · ${esc(drv?.name_acronym || `#${clip.driver_number}`)}</b>
          <small>OPENF1 AUDIO</small>
        </div>
        <audio controls preload="none" src="${esc(clip.recording_url)}"></audio>`;
    }).catch(() => {});
  };

  const loadSessionsForMeeting = async (meetingKey, autoLoad = false) => {
    const sel = $("#rp-session", el);
    sel.innerHTML = `<option>Loading…</option>`;
    const list = await openf1(`/sessions?meeting_key=${meetingKey}`);
    const now = Date.now();
    // Show sessions that have already started (most recent first so Qualifying/Race is immediately ready!)
    const valid = Array.isArray(list)
      ? list.filter((s) => !s.date_start || Date.parse(s.date_start) <= now).reverse()
      : [];
    state.sessions = valid.length ? valid : (Array.isArray(list) ? list.slice().reverse() : []);

    if (!state.sessions.length) {
      sel.innerHTML = `<option value="local-quali">Qualifying (Local)</option><option value="local-race">Race (Local)</option>`;
      if (autoLoad) await loadFallbackForLocalRace("Qualifying");
      return;
    }
    sel.innerHTML = state.sessions.map((s) => `<option value="${s.session_key}">${esc(s.session_name)}</option>`).join("");
    if (autoLoad) await loadSelectedOpenF1Session();
  };

  const loadMeetingsForYear = async (year, autoLoad = false) => {
    const sel = $("#rp-meeting", el);
    sel.innerHTML = `<option>Loading ${year} GPs…</option>`;
    const list = await openf1(`/meetings?year=${year}`);
    const now = Date.now();
    // Filter to meetings that have started (ignoring pre-season testing where possible), newest GP first!
    const valid = Array.isArray(list)
      ? list.filter((m) => (!m.date_start || Date.parse(m.date_start) <= now) && !/testing/i.test(m.meeting_name || "")).reverse()
      : [];
    state.meetings = valid;

    if (!valid.length) {
      const localName = forecast?.race?.race || forecast?.next_race?.race || index?.[0]?.race || "Latest GP";
      sel.innerHTML = `<option value="local">${esc(localName)} (Local)</option>`;
      $("#rp-session", el).innerHTML = `<option value="local-quali">Qualifying</option><option value="local-race">Race</option>`;
      if (autoLoad) await loadFallbackForLocalRace("Qualifying");
      return;
    }

    sel.innerHTML = valid.map((m) => `<option value="${m.meeting_key}">${esc(m.meeting_name || m.location)}</option>`).join("");
    await loadSessionsForMeeting(valid[0].meeting_key, autoLoad);
  };

  /* ---------- Playback Loop ---------- */
  const step = (now) => {
    if (!state.playing || !state.replay) return;
    const dt = Math.min(0.1, (now - state.lastFrameTs) / 1000);
    state.lastFrameTs = now;
    state.tMs += dt * 1000 * state.speed;
    if (state.tMs >= state.replay.t1) {
      state.tMs = state.replay.t1;
      state.playing = false;
      $("#rp-play", el).textContent = "▶ PLAY";
      renderFrame(true);
      return;
    }
    renderFrame(false);
    state.raf = requestAnimationFrame(step);
  };

  const togglePlay = () => {
    if (!state.replay) return;
    state.playing = !state.playing;
    if (state.playing && state.tMs >= state.replay.t1 - 500) state.tMs = state.replay.t0;
    $("#rp-play", el).textContent = state.playing ? "⏸ PAUSE" : "▶ PLAY";
    sfx.pulse(state.playing ? 580 : 380);
    if (state.playing) {
      state.lastFrameTs = performance.now();
      state.raf = requestAnimationFrame(step);
    } else {
      cancelAnimationFrame(state.raf);
    }
  };

  // Wire UI controls
  $("#rp-year", el).onchange = (e) => loadMeetingsForYear(Number(e.target.value), false);
  $("#rp-meeting", el).onchange = (e) => {
    if (e.target.value === "local") loadFallbackForLocalRace("Qualifying");
    else loadSessionsForMeeting(e.target.value, false);
  };
  $("#rp-load", el).onclick = () => loadSelectedOpenF1Session();
  $("#rp-play", el).onclick = togglePlay;
  $("#rp-speed", el).onchange = (e) => { state.speed = Number(e.target.value) || 10; };
  $("#rp-back", el).onclick = () => {
    if (!state.replay) return;
    state.tMs = Math.max(state.replay.t0, state.tMs - 15_000);
    sfx.tick(560);
    renderFrame(true);
  };
  $("#rp-fwd", el).onclick = () => {
    if (!state.replay) return;
    state.tMs = Math.min(state.replay.t1, state.tMs + 15_000);
    sfx.tick(760);
    renderFrame(true);
  };
  $("#rp-scrub", el).oninput = (e) => {
    if (!state.replay) return;
    const p = Number(e.target.value) / 1000;
    state.tMs = state.replay.t0 + (state.replay.t1 - state.replay.t0) * p;
    renderFrame(true);
  };
  el.querySelectorAll(".rp-map-bar [data-mm]").forEach((btn) => {
    btn.onclick = () => {
      state.mapMode = btn.dataset.mm;
      el.querySelectorAll(".rp-map-bar [data-mm]").forEach((b) => b.classList.toggle("active", b === btn));
      sfx.tick(800);
      renderFrame(true);
    };
  });
  $("#rp-pit-toggle", el).onclick = (e) => {
    state.showPitGhost = !state.showPitGhost;
    e.currentTarget.classList.toggle("active", state.showPitGhost);
    sfx.tick(state.showPitGhost ? 840 : 620);
    renderFrame(true);
  };

  return {
    onEnter: () => {
      if (!state.booted) {
        state.booted = true;
        if (navigator.webdriver) loadFallbackForLocalRace("Qualifying");
        else loadMeetingsForYear(curYear, true);
      } else if (state.replay) {
        renderFrame(true);
      }
    },
    onLeave: () => {
      state.playing = false;
      cancelAnimationFrame(state.raf);
      const p = $("#rp-play", el);
      if (p) p.textContent = "▶ PLAY";
      stage.setFlagMode("GREEN");
    },
  };
}
