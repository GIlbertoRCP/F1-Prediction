// Live Pit-Wall Command Station:
//   Tab 1: LIVE ODDS          — In-race probability re-pricing, flag 3D lighting, auto-race sim, optional OpenF1 live token polling
//   Tab 2: 3D TELEMETRY DUEL  — OpenF1 real car telemetry (speed/RPM/gear/throttle/brake/DRS) driving dual 3D ghost cars
//   Tab 3: STINTS & RADIO     — OpenF1 tyre compound timelines, pit-stop durations, Race Control log & Team Radio player

import { capturePositions, playFlip, sfx } from "./fx.js";
import { mapOpenF1Circuit } from "./live.js";
import { colour } from "./names.js";
import { getOpenF1Token as getToken, openf1FetchStatus as openf1Fetch, setOpenF1Token as saveToken } from "./openf1.js";
import { liveWinOdds, synthesizeTelemetryLap } from "./pitwall-math.js";
import { stage } from "./stage3d.js";
import { computeDrivingStyle, computeGForce, computeLapDelta, detectCorners, renderCornerMatrixHTML, renderGGDiagramSVG, renderTrackDominanceSVG } from "./telemetry-charts.js";
import { $, esc, pct, store } from "./ui.js";

const COMPOUND_COLOR = {
  SOFT: "#e10600",
  MEDIUM: "#ffd23f",
  HARD: "#f4f5f7",
  INTERMEDIATE: "#28d878",
  WET: "#3b82f6",
};

export async function renderPitWall(forecast, record) {
  const el = $("#pitwall-body");
  if (!el) return;

  // Seed baseline drivers from open forecast -> provisional -> fallback synthetic top grid
  const rawPreds = forecast?.status === "open"
    ? forecast.predictions
    : forecast?.provisional?.predictions || [];
  const baseDrivers = rawPreds.slice(0, 14).map((p) => ({
    driver_id: p.driver_id,
    driver: p.driver,
    team: p.team,
    p: p.p,
  }));

  if (!baseDrivers.length) {
    el.innerHTML = `<p class="fine">Pit-wall telemetry loads automatically once forecast data is available.</p>`;
    return;
  }

  const totalLaps = 57;
  const state = {
    tab: "duel",
    lapsRemaining: 38,
    totalLaps,
    flag: "GREEN",
    order: baseDrivers.map((d) => d.driver_id),
    outSet: new Set(),
    history: [], // [{lap, probs: {id: liveP}}]
    simTimer: null,
    liveTimer: null,
    liveActive: false,
    // Duel state
    duelLoaded: false,
    duelPlaying: false,
    duelSpeed: 1,
    duelU: 0,
    duelSource: "SIMULATED TELEMETRY LAP",
    duelDrivers: [],
    duelA: null,
    duelB: null,
    duelRaf: null,
    // Strategy state
    stratLoaded: false,
    sessionCache: null,
  };

  el.innerHTML = `
    <div class="pw-bar">
      <div class="seg" role="tablist" aria-label="Telemetry Lab modules">
        <button type="button" role="tab" data-tab="duel" aria-pressed="true" aria-selected="true">ATLAS Trace &amp; 3D Duel</button>
        <button type="button" role="tab" data-tab="stints" aria-pressed="false" aria-selected="false">Stints, Pits &amp; Radio</button>
        <button type="button" role="tab" data-tab="odds" aria-pressed="false" aria-selected="false">Live In-Race Odds</button>
      </div>
      <div class="pw-flags" role="group" aria-label="Track flag status">
        <button type="button" class="flag-btn is-on" data-flag="GREEN">GREEN</button>
        <button type="button" class="flag-btn" data-flag="VSC">VSC</button>
        <button type="button" class="flag-btn" data-flag="SC">SAFETY CAR</button>
        <button type="button" class="flag-btn" data-flag="RED">RED FLAG</button>
      </div>
    </div>

    <!-- TAB 1: LIVE ODDS -->
    <div class="pw-pane" id="pw-pane-odds" hidden>
      <div class="pw-controls">
        <label class="pw-slider-wrap">
          <span class="pw-slider-head">
            <span>RACE PROGRESS</span>
            <b class="num" id="pw-lap-label">LAP 19 / ${totalLaps} · 38 TO GO</b>
          </span>
          <input type="range" id="pw-laps" min="0" max="${totalLaps}" value="${totalLaps - state.lapsRemaining}">
        </label>
        <div class="pw-btn-group">
          <button type="button" class="hud-btn hud-btn-accent" id="pw-autorace">▶ SIMULATE LIVE RACE</button>
          <button type="button" class="hud-btn" id="pw-reset">RESET ORDER</button>
        </div>
      </div>

      <details class="pw-stream-box">
        <summary>OpenF1 Live Stream Link <span class="pw-stream-badge" id="pw-stream-status">STANDBY</span></summary>
        <div class="pw-stream-inner">
          <p class="fine">OpenF1 free tier serves completed sessions automatically. During a live GP window, paste an OpenF1 sponsor bearer token below (stored only in this browser) to poll real-time positions &amp; flags every 5s.</p>
          <form class="pw-stream-row" id="pw-stream-form">
            <input type="password" id="pw-token" placeholder="OpenF1 Bearer Token (optional)" value="${esc(getToken())}" autocomplete="off">
            <button type="submit" class="hud-btn hud-btn-accent" id="pw-live-toggle">START 5S LIVE POLL</button>
          </form>
          <p class="pw-stream-msg" id="pw-stream-msg"></p>
        </div>
      </details>

      <div class="pw-grid">
        <div>
          <div class="pw-subhead"><span>LIVE RUNNING ORDER &amp; RE-PRICED WIN ODDS</span><span>TAP ▲/▼ OR DNF</span></div>
          <div id="pw-tower"></div>
        </div>
        <div>
          <div class="pw-subhead"><span>WIN PROBABILITY MOMENTUM</span><span id="pw-flag-readout" class="flag-green">TRACK CLEAR</span></div>
          <div class="pw-momentum-wrap" id="pw-momentum"></div>
          <p class="fine" style="margin-top:.7rem">Move any driver up the order, trigger a Safety Car, or advance laps to watch live win odds re-price against the pre-race frozen forecast.</p>
        </div>
      </div>
    </div>

    <!-- TAB 2: 3D TELEMETRY DUEL & ATLAS TRACES -->
    <div class="pw-pane" id="pw-pane-duel">
      <div class="pw-duel-top">
        <div class="simbar" style="margin:0">
          <label class="select">Driver A <select id="duel-a"></select></label>
          <label class="select">Driver B <select id="duel-b"></select></label>
          <span class="pw-source-tag" id="duel-source">INITIALIZING…</span>
        </div>
        <div class="pw-btn-group">
          <button type="button" class="hud-btn hud-btn-accent" id="duel-play">▶ RUN 3D GHOST DUEL</button>
          <select id="duel-speed" aria-label="Playback speed">
            <option value="0.5">0.5x</option>
            <option value="1" selected>1.0x</option>
            <option value="2">2.0x</option>
          </select>
        </div>
      </div>

      <label class="pw-slider-wrap" style="margin:1rem 0">
        <span class="pw-slider-head">
          <span>LAP TELEMETRY SCRUBBER (SYNCED TO 3D WIREFRAME CIRCUIT &amp; ATLAS TRACES)</span>
          <b class="num" id="duel-pct">0.0% LAP</b>
        </span>
        <input type="range" id="duel-scrub" min="0" max="1000" value="0">
      </label>

      <div class="duel-pods" id="duel-pods"></div>
      <div class="atlas-wrap" id="duel-atlas"></div>
    </div>

    <!-- TAB 3: STINTS & RADIO -->
    <div class="pw-pane" id="pw-pane-stints" hidden>
      <div class="pw-subhead">
        <span>TYRE STRATEGY WALL &amp; PIT WINDOWS</span>
        <button type="button" class="hud-btn" id="stints-refresh">↻ FETCH OPENF1 SESSION</button>
      </div>
      <div id="pw-stints-out"><p class="loading">Open this tab to load latest GP stints, pit stops, race control &amp; team radio from OpenF1…</p></div>
    </div>
  `;

  /* ================= TAB 1: LIVE ODDS ================= */
  const recordMomentum = (rows) => {
    const lap = state.totalLaps - state.lapsRemaining;
    const snap = { lap, probs: Object.fromEntries(rows.slice(0, 6).map((r) => [r.driver_id, r.liveP])) };
    const last = state.history[state.history.length - 1];
    if (last && last.lap === lap) state.history[state.history.length - 1] = snap;
    else {
      state.history.push(snap);
      if (state.history.length > 35) state.history.shift();
    }
  };

  const renderMomentumChart = (rows) => {
    const box = $("#pw-momentum", el);
    if (!box) return;
    const top4 = rows.slice(0, 4);
    const pts = state.history;
    const W = 440, H = 220, m = { l: 34, r: 54, t: 14, b: 24 };
    const x = (i) => m.l + (pts.length > 1 ? (i / (pts.length - 1)) * (W - m.l - m.r) : (W - m.l - m.r) / 2);
    const y = (p) => H - m.b - Math.max(0, Math.min(1, p)) * (H - m.t - m.b);

    const grid = [0, 0.25, 0.5, 0.75, 1].map((v) => `
      <line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/>
      <text x="${m.l - 6}" y="${y(v) + 3}" text-anchor="end">${Math.round(v * 100)}%</text>`).join("");

    const paths = top4.map((d) => {
      const col = colour(d.team);
      const dPath = pts.map((pt, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(pt.probs[d.driver_id] ?? d.liveP).toFixed(1)}`).join("");
      const lastY = y(d.liveP);
      return `
        <path d="${dPath}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
        <circle cx="${x(pts.length - 1).toFixed(1)}" cy="${lastY.toFixed(1)}" r="3.5" fill="${col}"/>
        <text x="${W - m.r + 6}" y="${lastY + 3}" fill="${col}" font-weight="700">${esc(d.driver)} ${pct(d.liveP)}</text>`;
    }).join("");

    box.innerHTML = `<svg class="pw-spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="Live win probability momentum">${grid}${paths}</svg>`;
  };

  const renderOdds = (animateFlip = true) => {
    const towerWrap = $("#pw-tower", el);
    const prevPos = animateFlip ? capturePositions(towerWrap, "li[data-key]") : null;

    const rows = liveWinOdds(baseDrivers, {
      lapsRemaining: state.lapsRemaining,
      totalLaps: state.totalLaps,
      flag: state.flag,
      order: state.order,
      outSet: state.outSet,
    });
    recordMomentum(rows);

    const maxP = Math.max(0.05, ...rows.map((r) => r.liveP));
    const lapDone = state.totalLaps - state.lapsRemaining;
    $("#pw-lap-label", el).textContent = state.lapsRemaining === 0
      ? `CHECKERED FLAG · LAP ${state.totalLaps}/${state.totalLaps}`
      : `LAP ${lapDone} / ${state.totalLaps} · ${state.lapsRemaining} TO GO`;
    $("#pw-laps", el).value = String(lapDone);

    const flagEl = $("#pw-flag-readout", el);
    flagEl.textContent = state.flag === "GREEN" ? "TRACK CLEAR" : `${state.flag} DEPLOYED`;
    flagEl.className = state.flag === "RED" ? "flag-red" : state.flag === "GREEN" ? "flag-green" : "flag-yellow";

    towerWrap.innerHTML = `<ol class="pw-list">${rows.map((r, i) => {
      const col = colour(r.team);
      const dPts = r.delta * 100;
      const deltaStr = r.out ? "DNF" : Math.abs(dPts) < 0.2 ? "–" : `${dPts > 0 ? "+" : ""}${dPts.toFixed(1)}%`;
      const deltaCls = r.out ? "down" : dPts > 0.2 ? "up" : dPts < -0.2 ? "down" : "";
      return `<li data-key="${esc(r.driver_id)}" class="${r.out ? "isout" : i === 0 ? "lead" : ""}" style="--team:${col}">
        <span class="pw-rk num">${r.out ? "OUT" : `P${r.pos}`}</span>
        <span class="tick" style="background:${col}"></span>
        <b class="pw-drv">${esc(r.driver)}</b>
        <span class="pw-bar-track"><span class="pw-bar-fill" style="width:${r.out ? 0 : (r.liveP / maxP) * 100}%"></span></span>
        <span class="pw-pct num">${r.out ? "0%" : pct(r.liveP)}</span>
        <span class="pw-delta num ${deltaCls}">${deltaStr}</span>
        <span class="pw-acts">
          <button type="button" class="pw-act" data-act="up" data-id="${esc(r.driver_id)}" title="Move up" ${i === 0 ? "disabled" : ""}>▲</button>
          <button type="button" class="pw-act" data-act="dn" data-id="${esc(r.driver_id)}" title="Move down" ${i === rows.length - 1 ? "disabled" : ""}>▼</button>
          <button type="button" class="pw-act ${r.out ? "is-dnf" : ""}" data-act="dnf" data-id="${esc(r.driver_id)}" title="Toggle retirement">OUT</button>
        </span>
      </li>`;
    }).join("")}</ol>`;

    if (prevPos) playFlip(towerWrap, prevPos, "li[data-key]");
    renderMomentumChart(rows);

    towerWrap.querySelectorAll(".pw-act").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.id, act = btn.dataset.act;
        const idx = state.order.indexOf(id);
        if (act === "up" && idx > 0) {
          [state.order[idx - 1], state.order[idx]] = [state.order[idx], state.order[idx - 1]];
          stage.triggerPulse("#28d878");
        } else if (act === "dn" && idx >= 0 && idx < state.order.length - 1) {
          [state.order[idx], state.order[idx + 1]] = [state.order[idx + 1], state.order[idx]];
          stage.triggerPulse("#ffd23f");
        } else if (act === "dnf") {
          state.outSet.has(id) ? state.outSet.delete(id) : state.outSet.add(id);
          stage.triggerPulse("#ff1c10");
        }
        renderOdds(true);
      };
    });
  };

  // Flag command buttons
  const setFlag = (f) => {
    state.flag = f;
    el.querySelectorAll(".flag-btn").forEach((b) => b.classList.toggle("is-on", b.dataset.flag === f));
    stage.setFlagMode(f);
    sfx.pulse(f === "RED" ? 260 : f === "GREEN" ? 640 : 420);
    renderOdds(true);
  };
  el.querySelectorAll(".flag-btn").forEach((btn) => {
    btn.onclick = () => setFlag(btn.dataset.flag);
  });

  // Laps scrubber
  $("#pw-laps", el).oninput = (e) => {
    state.lapsRemaining = state.totalLaps - Number(e.target.value);
    renderOdds(false);
  };

  // Auto-Simulate Live Race demo loop
  const stopAutoRace = () => {
    if (state.simTimer) clearInterval(state.simTimer);
    state.simTimer = null;
    const b = $("#pw-autorace", el);
    if (b) b.textContent = "▶ SIMULATE LIVE RACE";
  };
  $("#pw-autorace", el).onclick = () => {
    if (state.simTimer) { stopAutoRace(); sfx.tick(520); return; }
    if (state.lapsRemaining <= 0) {
      state.lapsRemaining = state.totalLaps;
      state.history = [];
    }
    $("#pw-autorace", el).textContent = "■ STOP SIMULATION";
    sfx.pulse(560);
    state.simTimer = setInterval(() => {
      if (state.lapsRemaining <= 0) { stopAutoRace(); return; }
      state.lapsRemaining = Math.max(0, state.lapsRemaining - 1);
      // Occasional realistic overtake among top 6
      if (state.flag === "GREEN" && Math.random() < 0.32) {
        const i = Math.floor(Math.random() * Math.min(5, state.order.length - 1));
        if (!state.outSet.has(state.order[i]) && !state.outSet.has(state.order[i + 1])) {
          [state.order[i], state.order[i + 1]] = [state.order[i + 1], state.order[i]];
        }
      }
      // Occasional Safety Car event, then green restart
      if (state.flag === "GREEN" && state.lapsRemaining > 8 && Math.random() < 0.08) setFlag("SC");
      else if (state.flag === "SC" && Math.random() < 0.35) setFlag("GREEN");
      else renderOdds(true);
    }, 1100);
  };

  $("#pw-reset", el).onclick = () => {
    stopAutoRace();
    state.lapsRemaining = 38;
    state.order = baseDrivers.map((d) => d.driver_id);
    state.outSet = new Set();
    state.history = [];
    setFlag("GREEN");
  };

  // Optional OpenF1 Live Bearer Token Polling (5s interval)
  const stopLivePoll = () => {
    if (state.liveTimer) clearInterval(state.liveTimer);
    state.liveTimer = null;
    state.liveActive = false;
    $("#pw-live-toggle", el).textContent = "START 5S LIVE POLL";
    $("#pw-stream-status", el).textContent = "STANDBY";
    $("#pw-stream-status", el).classList.remove("live");
  };

  const pollOpenF1Live = async () => {
    const token = $("#pw-token", el).value.trim();
    saveToken(token);
    const msg = $("#pw-stream-msg", el);
    const sess = await openf1Fetch("/sessions?session_key=latest", { token });
    if (!sess.ok || !Array.isArray(sess.data) || !sess.data.length) {
      msg.textContent = sess.status === 401 || sess.status === 403
        ? "OpenF1 requires an active sponsor bearer token during live sessions (HTTP " + sess.status + ")."
        : "Could not reach OpenF1 right now. Retrying in 5s…";
      return;
    }
    const latest = sess.data[sess.data.length - 1];
    const sk = latest.session_key;
    const [posRes, drvRes, rcRes] = await Promise.all([
      openf1Fetch(`/position?session_key=${sk}`, { token }),
      openf1Fetch(`/drivers?session_key=${sk}`, { token }),
      openf1Fetch(`/race_control?session_key=${sk}`, { token }),
    ]);

    if (posRes.ok && drvRes.ok && Array.isArray(posRes.data) && Array.isArray(drvRes.data)) {
      const numToCode = new Map(drvRes.data.map((d) => [d.driver_number, d.name_acronym]));
      const latestPos = new Map();
      for (const row of posRes.data) latestPos.set(row.driver_number, row.position);
      const rankedCodes = [...latestPos.entries()]
        .sort((a, b) => a[1] - b[1])
        .map(([num]) => numToCode.get(num))
        .filter(Boolean);

      if (rankedCodes.length) {
        const codeToId = new Map(baseDrivers.map((d) => [d.driver, d.driver_id]));
        const nextOrder = rankedCodes.map((c) => codeToId.get(c)).filter(Boolean);
        if (nextOrder.length >= 3) {
          state.order = nextOrder.concat(state.order.filter((id) => !nextOrder.includes(id)));
        }
      }
    }
    if (rcRes.ok && Array.isArray(rcRes.data) && rcRes.data.length) {
      const f = String(rcRes.data[rcRes.data.length - 1].flag || "GREEN").toUpperCase();
      const mapped = f.includes("RED") ? "RED" : f.includes("SAFETY") || f === "SC" ? "SC" : f.includes("VSC") ? "VSC" : "GREEN";
      if (mapped !== state.flag) setFlag(mapped);
    }
    renderOdds(true);
    msg.textContent = `Synced ${latest.location || "GP"} · ${latest.session_name} at ${new Date().toLocaleTimeString()}`;
  };

  $("#pw-stream-form", el).onsubmit = (e) => {
    e.preventDefault();
    if (state.liveActive) { stopLivePoll(); return; }
    state.liveActive = true;
    $("#pw-live-toggle", el).textContent = "STOP LIVE POLL";
    $("#pw-stream-status", el).textContent = "POLLING 5S";
    $("#pw-stream-status", el).classList.add("live");
    pollOpenF1Live();
    state.liveTimer = setInterval(pollOpenF1Live, 5000);
  };

  /* ================= TAB 2: 3D TELEMETRY DUEL ================= */
  async function loadLatestSessionMeta() {
    if (state.sessionCache) return state.sessionCache;
    const res = await openf1Fetch("/sessions?session_key=latest");
    if (res.ok && Array.isArray(res.data) && res.data.length) {
      state.sessionCache = res.data[res.data.length - 1];
      return state.sessionCache;
    }
    return null;
  }

  async function initDuel() {
    if (state.duelLoaded) return;
    state.duelLoaded = true;
    const srcEl = $("#duel-source", el);
    srcEl.textContent = "LOADING OPENF1 TELEMETRY…";

    // Build fallback list immediately from forecast drivers
    let drivers = baseDrivers.slice(0, 10).map((d, i) => ({
      key: d.driver,
      name: d.driver,
      team: d.team,
      color: colour(d.team),
      number: null,
      frames: synthesizeTelemetryLap(200, (5 - i) * 0.6),
    }));
    let sourceLabel = "SIMULATED TELEMETRY LAP";

    // Attempt real OpenF1 drivers + fastest-lap car_data for top 2 drivers
    const sess = await loadLatestSessionMeta();
    if (sess?.session_key) {
      const drvRes = await openf1Fetch(`/drivers?session_key=${sess.session_key}`);
      if (drvRes.ok && Array.isArray(drvRes.data) && drvRes.data.length >= 2) {
        const seen = new Set();
        const real = [];
        for (const d of drvRes.data) {
          if (!d.driver_number || seen.has(d.driver_number)) continue;
          seen.add(d.driver_number);
          real.push({
            key: String(d.driver_number),
            name: d.name_acronym || `#${d.driver_number}`,
            fullName: d.full_name || d.broadcast_name || d.name_acronym,
            team: d.team_name || "",
            color: d.team_colour ? `#${d.team_colour}` : "#e10600",
            number: d.driver_number,
            frames: null,
          });
        }
        if (real.length >= 2) {
          drivers = real.slice(0, 20);
          sourceLabel = `OPENF1 · ${(sess.location || "GP").toUpperCase()} ${(sess.session_name || "").toUpperCase()}`;
        }
      }
    }

    state.duelDrivers = drivers;
    const selA = $("#duel-a", el), selB = $("#duel-b", el);
    const opts = (selKey) => drivers.map((d) => `<option value="${esc(d.key)}"${d.key === selKey ? " selected" : ""}>${esc(d.name)}${d.team ? ` (${esc(d.team)})` : ""}</option>`).join("");
    selA.innerHTML = opts(drivers[0].key);
    selB.innerHTML = opts(drivers[1].key);
    srcEl.textContent = sourceLabel;

    const loadDriverLap = async (drv, paceBias) => {
      if (drv.frames) return drv.frames;
      if (sess?.session_key && drv.number != null) {
        const lapsRes = await openf1Fetch(`/laps?session_key=${sess.session_key}&driver_number=${drv.number}`);
        if (lapsRes.ok && Array.isArray(lapsRes.data) && lapsRes.data.length) {
          const valid = lapsRes.data.filter((l) => l.lap_duration && l.date_start).sort((a, b) => a.lap_duration - b.lap_duration);
          const best = valid[0];
          if (best) {
            const start = new Date(best.date_start);
            const end = new Date(start.getTime() + best.lap_duration * 1000);
            const cdRes = await openf1Fetch(
              `/car_data?session_key=${sess.session_key}&driver_number=${drv.number}&date>=${encodeURIComponent(start.toISOString())}&date<=${encodeURIComponent(end.toISOString())}`
            );
            if (cdRes.ok && Array.isArray(cdRes.data) && cdRes.data.length >= 25) {
              const raw = cdRes.data;
              const n = raw.length;
              drv.frames = raw.map((c, idx) => ({
                u: idx / (n - 1),
                speed: Number(c.speed || 0),
                throttle: Number(c.throttle || 0),
                brake: Number(c.brake || 0),
                gear: Number(c.n_gear || 1),
                rpm: Number(c.rpm || 0),
                drs: Number(c.drs || 0),
              }));
              drv.lapTime = best.lap_duration;
              return drv.frames;
            }
          }
        }
      }
      drv.frames = synthesizeTelemetryLap(200, paceBias);
      return drv.frames;
    };

    const syncSelection = async () => {
      state.duelA = drivers.find((d) => d.key === selA.value) || drivers[0];
      state.duelB = drivers.find((d) => d.key === selB.value) || drivers[1];
      srcEl.textContent = "SYNCING LAP CHANNELS…";
      await Promise.all([loadDriverLap(state.duelA, 1.4), loadDriverLap(state.duelB, 0.2)]);
      const realTag = state.duelA.lapTime || state.duelB.lapTime;
      srcEl.textContent = realTag ? `${sourceLabel} · REAL CAR_DATA` : "SIMULATED TELEMETRY LAP";
      renderAtlasStatic();
      renderDuelFrame();
    };

    selA.onchange = syncSelection;
    selB.onchange = syncSelection;
    $("#duel-scrub", el).oninput = (e) => {
      state.duelU = Number(e.target.value) / 1000;
      renderDuelFrame();
    };
    $("#duel-speed", el).onchange = (e) => { state.duelSpeed = Number(e.target.value) || 1; };
    $("#duel-play", el).onclick = () => {
      state.duelPlaying = !state.duelPlaying;
      $("#duel-play", el).textContent = state.duelPlaying ? "⏸ PAUSE DUEL" : "▶ RUN 3D GHOST DUEL";
      sfx.pulse(state.duelPlaying ? 580 : 380);
      if (state.duelPlaying) startDuelLoop();
      else cancelAnimationFrame(state.duelRaf);
    };

    await syncSelection();
  }

  function renderPod(drv, frame, label) {
    const speedPct = Math.min(1, (frame.speed || 0) / 350);
    const arcLen = 220;
    const arcOff = (arcLen * (1 - speedPct)).toFixed(1);
    const rpmNorm = Math.min(1, (frame.rpm || 0) / 13500);
    const leds = Array.from({ length: 10 }, (_, i) => {
      const lit = rpmNorm >= (i + 1) / 10;
      const cls = i < 4 ? "led-g" : i < 7 ? "led-r" : "led-p";
      return `<i class="${lit ? cls : ""}"></i>`;
    }).join("");
    const drsOpen = frame.drs >= 10;
    return `
      <div class="duel-pod" style="--team:${drv.color}">
        <div class="dp-head">
          <span class="tick" style="background:${drv.color}"></span>
          <div><span class="dp-slot">${label}</span><h3>${esc(drv.name)}</h3></div>
          <span class="drs-pill ${drsOpen ? "open" : ""}">${drsOpen ? "DRS OPEN" : "DRS OFF"}</span>
        </div>
        <div class="dp-rpm">${leds}</div>
        <div class="dp-gauges">
          <div class="dp-speed-arc">
            <svg viewBox="0 0 120 80" aria-hidden="true">
              <path d="M14 70 A 48 48 0 1 1 106 70" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="7" stroke-linecap="round"/>
              <path d="M14 70 A 48 48 0 1 1 106 70" fill="none" stroke="${drv.color}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${arcLen}" stroke-dashoffset="${arcOff}"/>
            </svg>
            <div class="dp-speed-val"><b class="num">${Math.round(frame.speed)}</b><span>KM/H</span></div>
          </div>
          <div class="dp-gear"><span>GEAR</span><b class="num">${frame.gear || "N"}</b><small class="num">${Math.round(frame.rpm)} RPM</small></div>
        </div>
        <div class="dp-pedals">
          <div><span class="dp-pl">THR ${Math.round(frame.throttle)}%</span><span class="dp-bar"><i class="thr" style="width:${Math.min(100, frame.throttle)}%"></i></span></div>
          <div><span class="dp-pl">BRK ${Math.round(frame.brake)}%</span><span class="dp-bar"><i class="brk" style="width:${Math.min(100, frame.brake)}%"></i></span></div>
        </div>
        ${drv.lapTime ? `<p class="dp-lap num">FASTEST LAP · ${drv.lapTime.toFixed(3)}s</p>` : ""}
      </div>`;
  }

  /** Renders F1 ATLAS-style 5-channel stacked telemetry traces (Speed+DRS, Time Delta, Throttle, Brake, Gear) + 24-Segment Track Dominance Map. */
  function renderAtlasStatic() {
    const box = $("#duel-atlas", el);
    if (!box || !state.duelA?.frames || !state.duelB?.frames) return;
    const W = 920, H = 326, l = 48, r = 14;
    const x = (u) => l + u * (W - l - r);
    const samplePath = (frames, fn, y0, h) => {
      const step = Math.max(1, Math.floor(frames.length / 180));
      const pts = [];
      for (let i = 0; i < frames.length; i += step) {
        const f = frames[i];
        pts.push(`${pts.length ? "L" : "M"}${x(f.u).toFixed(1)} ${(y0 + h - fn(f) * h).toFixed(1)}`);
      }
      return pts.join("");
    };

    const deltaSeries = computeLapDelta(state.duelA.frames, state.duelB.frames, 5350, 140);
    const maxAbsDelta = Math.max(0.25, ...deltaSeries.map((d) => Math.abs(d.cum)));
    const dMidY = 132;
    const deltaPath = deltaSeries.map((d, i) => `${i === 0 ? "M" : "L"}${x(d.u).toFixed(1)} ${(dMidY + (d.cum / maxAbsDelta) * 24).toFixed(1)}`).join("");
    const finalDelta = deltaSeries[deltaSeries.length - 1]?.cum || 0;

    // DRS activation highlight bands for Driver A
    const drsRects = [];
    let inDrs = false, drsStart = 0;
    for (const f of state.duelA.frames) {
      const open = f.drs >= 10;
      if (open && !inDrs) { inDrs = true; drsStart = f.u; }
      else if (!open && inDrs) {
        inDrs = false;
        drsRects.push(`<rect x="${x(drsStart).toFixed(1)}" y="12" width="${Math.max(2, x(f.u) - x(drsStart)).toFixed(1)}" height="82" fill="var(--green)" fill-opacity="0.11"/>`);
      }
    }

    const spdA = samplePath(state.duelA.frames, (f) => Math.min(1, f.speed / 350), 12, 82);
    const spdB = samplePath(state.duelB.frames, (f) => Math.min(1, f.speed / 350), 12, 82);
    const thrA = samplePath(state.duelA.frames, (f) => Math.min(1, f.throttle / 100), 174, 42);
    const thrB = samplePath(state.duelB.frames, (f) => Math.min(1, f.throttle / 100), 174, 42);
    const brkA = samplePath(state.duelA.frames, (f) => Math.min(1, f.brake / 100), 228, 36);
    const brkB = samplePath(state.duelB.frames, (f) => Math.min(1, f.brake / 100), 228, 36);
    const gearA = samplePath(state.duelA.frames, (f) => Math.min(1, (f.gear || 1) / 8), 276, 36);
    const gearB = samplePath(state.duelB.frames, (f) => Math.min(1, (f.gear || 1) / 8), 276, 36);

    // Resolve active circuit geometry for 24-Microsector Track Dominance Map
    const cid = mapOpenF1Circuit(state.sessionCache) || forecast?.race?.circuit || forecast?.next_race?.circuit || Object.keys(store.circuits || {})[0];
    const circuit = cid && store.circuits ? store.circuits[cid] : null;
    const domHtml = renderTrackDominanceSVG(circuit, state.duelA, state.duelB, deltaSeries);
    const stA = computeDrivingStyle(state.duelA.frames);
    const stB = computeDrivingStyle(state.duelB.frames);
    const styleRows = [
      { label: "Full Throttle", a: `${stA.fullThrottlePct}%`, b: `${stB.fullThrottlePct}%`, va: stA.fullThrottlePct, vb: stB.fullThrottlePct },
      { label: "Heavy Braking", a: `${stA.brakingPct}%`, b: `${stB.brakingPct}%`, va: stA.brakingPct, vb: stB.brakingPct },
      { label: "DRS Active", a: `${stA.drsPct}%`, b: `${stB.drsPct}%`, va: stA.drsPct, vb: stB.drsPct },
      { label: "Top Speed", a: `${stA.topSpeed}`, b: `${stB.topSpeed}`, va: stA.topSpeed, vb: stB.topSpeed, unit: "km/h" },
      { label: "Min Apex", a: `${stA.minSpeed}`, b: `${stB.minSpeed}`, va: stA.minSpeed, vb: stB.minSpeed, unit: "km/h" },
      { label: "Gear Shifts", a: `${stA.gearShifts}`, b: `${stB.gearShifts}`, va: stA.gearShifts, vb: stB.gearShifts },
    ];

    box.innerHTML = `
      <div class="style-strip">
        ${styleRows.map((m) => `
          <div class="style-kpi">
            <span class="style-kl">${m.label}</span>
            <div class="style-kv num">
              <b style="color:${state.duelA.color}">${m.a}</b>
              <span class="style-vs">vs</span>
              <b style="color:${state.duelB.color}">${m.b}</b>
            </div>
            <span class="style-bar">
              <i style="width:${(m.va / Math.max(1, m.va + m.vb) * 100).toFixed(1)}%;background:${state.duelA.color}"></i>
              <i style="width:${(m.vb / Math.max(1, m.va + m.vb) * 100).toFixed(1)}%;background:${state.duelB.color}"></i>
            </span>
          </div>`).join("")}
      </div>
      <div class="atlas-grid">
        <div>
          <div class="pw-subhead" style="margin-top:1rem">
            <span>ATLAS 5-CHANNEL LAP TRACE (CLICK TO SCRUB 3D CARS)</span>
            <span><b style="color:${state.duelA.color}">━ ${esc(state.duelA.name)}</b> · <b style="color:${state.duelB.color}">┄ ${esc(state.duelB.name)}</b> · <b style="color:var(--green)">■ DRS</b></span>
          </div>
          <svg class="atlas-svg" id="atlas-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="5-channel speed, time delta, throttle, brake and gear telemetry trace">
            ${drsRects.join("")}
            <line x1="${l}" x2="${W - r}" y1="12" y2="12" stroke="var(--rule)"/>
            <line x1="${l}" x2="${W - r}" y1="53" y2="53" stroke="var(--rule)" stroke-dasharray="3 4"/>
            <line x1="${l}" x2="${W - r}" y1="94" y2="94" stroke="var(--rule-strong)"/>
            <text x="${l - 6}" y="20" text-anchor="end">350</text>
            <text x="${l - 6}" y="56" text-anchor="end">KM/H</text>
            <text x="${l - 6}" y="94" text-anchor="end">0</text>
            <path d="${spdB}" fill="none" stroke="${state.duelB.color}" stroke-width="1.8" stroke-dasharray="5 3" opacity="0.85"/>
            <path d="${spdA}" fill="none" stroke="${state.duelA.color}" stroke-width="2.2"/>

            <line x1="${l}" x2="${W - r}" y1="${dMidY}" y2="${dMidY}" stroke="var(--rule-strong)" stroke-dasharray="3 3"/>
            <text x="${l - 6}" y="${dMidY + 3}" text-anchor="end">Δ SEC</text>
            <path d="${deltaPath}" fill="none" stroke="var(--cyan)" stroke-width="2"/>
            <text x="${W - r}" y="114" text-anchor="end" fill="var(--cyan)">LAP Δ ${finalDelta >= 0 ? "+" : ""}${finalDelta.toFixed(3)}s</text>

            <line x1="${l}" x2="${W - r}" y1="216" y2="216" stroke="var(--rule-strong)"/>
            <text x="${l - 6}" y="198" text-anchor="end">THR%</text>
            <path d="${thrB}" fill="none" stroke="${state.duelB.color}" stroke-width="1.4" stroke-dasharray="5 3" opacity="0.8"/>
            <path d="${thrA}" fill="none" stroke="var(--green)" stroke-width="1.8"/>

            <line x1="${l}" x2="${W - r}" y1="264" y2="264" stroke="var(--rule-strong)"/>
            <text x="${l - 6}" y="249" text-anchor="end">BRK%</text>
            <path d="${brkB}" fill="none" stroke="${state.duelB.color}" stroke-width="1.4" stroke-dasharray="5 3" opacity="0.75"/>
            <path d="${brkA}" fill="none" stroke="var(--red-text)" stroke-width="1.8"/>

            <line x1="${l}" x2="${W - r}" y1="312" y2="312" stroke="var(--rule-strong)"/>
            <text x="${l - 6}" y="297" text-anchor="end">GEAR</text>
            <path d="${gearB}" fill="none" stroke="${state.duelB.color}" stroke-width="1.4" stroke-dasharray="5 3" opacity="0.75"/>
            <path d="${gearA}" fill="none" stroke="var(--yellow)" stroke-width="1.9"/>

            <line id="atlas-playhead" x1="${l}" x2="${l}" y1="8" y2="318" stroke="#fff" stroke-width="1.4"/>
          </svg>
        </div>
        <div class="dom-side">
          <div class="dom-card">
            <div class="pw-subhead" style="margin-top:1rem"><span>TRACK MICROSECTOR DOMINANCE</span><span>24 SECTORS</span></div>
            ${domHtml}
          </div>
          <div class="gg-card">
            <div class="pw-subhead"><span>G-FORCE GG FRICTION CIRCLE</span><span class="num" id="gg-readout">0.0G</span></div>
            <div class="gg-wrap">${renderGGDiagramSVG(state.duelA, state.duelB)}</div>
          </div>
        </div>
      </div>
      ${renderCornerMatrixHTML(detectCorners(state.duelA.frames, state.duelB.frames), state.duelA, state.duelB)}`;

    box.querySelectorAll(".crn-cell").forEach((btn) => {
      btn.onclick = () => {
        state.duelU = Number(btn.dataset.u) || 0;
        sfx.tick(820);
        stage.triggerPulse(state.duelA.color);
        renderDuelFrame();
      };
    });

    const svg = $("#atlas-svg", box);
    if (svg) {
      svg.addEventListener("pointerdown", (ev) => {
        const rect = svg.getBoundingClientRect();
        const svgX = ((ev.clientX - rect.left) / rect.width) * W;
        state.duelU = Math.max(0, Math.min(0.999, (svgX - l) / (W - l - r)));
        renderDuelFrame();
      });
    }
  }

  function renderDuelFrame() {
    if (!state.duelA?.frames || !state.duelB?.frames) return;
    const uA = state.duelU % 1;
    // Slight realistic pace gap offset for Driver B on the 3D track
    const gap = state.duelA.lapTime && state.duelB.lapTime
      ? Math.max(-0.04, Math.min(0.04, (state.duelA.lapTime - state.duelB.lapTime) / state.duelA.lapTime))
      : -0.014;
    const uB = ((uA + gap) % 1 + 1) % 1;
    const idxA = Math.min(state.duelA.frames.length - 1, Math.floor(uA * state.duelA.frames.length));
    const idxB = Math.min(state.duelB.frames.length - 1, Math.floor(uB * state.duelB.frames.length));
    const fA = state.duelA.frames[idxA];
    const fB = state.duelB.frames[idxB];

    $("#duel-pct", el).textContent = `${(uA * 100).toFixed(1)}% LAP · Δ ${(fA.speed - fB.speed >= 0 ? "+" : "")}${Math.round(fA.speed - fB.speed)} KM/H`;
    $("#duel-scrub", el).value = String(Math.round(uA * 1000));
    $("#duel-pods", el).innerHTML = renderPod(state.duelA, fA, "CAR A") + renderPod(state.duelB, fB, "CAR B");
    const ph = $("#atlas-playhead", el);
    if (ph) {
      const px = (48 + uA * (920 - 48 - 14)).toFixed(1);
      ph.setAttribute("x1", px);
      ph.setAttribute("x2", px);
    }

    // Update Live G-Force GG-Diagram vectors
    const gA = computeGForce(state.duelA.frames, idxA);
    const gB = computeGForce(state.duelB.frames, idxB);
    const setGG = (dotId, vecId, g) => {
      const cx = (90 + (g.gx / 5) * 70).toFixed(1);
      const cy = (90 - (g.gy / 5) * 70).toFixed(1);
      const dot = $(dotId, el), vec = $(vecId, el);
      if (dot) { dot.setAttribute("cx", cx); dot.setAttribute("cy", cy); }
      if (vec) { vec.setAttribute("x2", cx); vec.setAttribute("y2", cy); }
    };
    setGG("#gg-dot-a", "#gg-vec-a", gA);
    setGG("#gg-dot-b", "#gg-vec-b", gB);
    const gOut = $("#gg-readout", el);
    if (gOut) gOut.textContent = `${state.duelA.name} ${gA.total.toFixed(1)}G · ${state.duelB.name} ${gB.total.toFixed(1)}G`;

    // Push live ghost car coordinates directly to the 3D wireframe circuit stage!
    stage.setGhostCars([
      { u: uA, color: state.duelA.color },
      { u: uB, color: state.duelB.color },
    ]);
  }

  let lastDuelTs = 0;
  function startDuelLoop() {
    lastDuelTs = performance.now();
    const step = (now) => {
      if (!state.duelPlaying || state.tab !== "duel") return;
      const dt = Math.min(0.05, (now - lastDuelTs) / 1000);
      lastDuelTs = now;
      state.duelU = (state.duelU + dt * 0.065 * state.duelSpeed) % 1;
      renderDuelFrame();
      state.duelRaf = requestAnimationFrame(step);
    };
    state.duelRaf = requestAnimationFrame(step);
  }

  /* ================= TAB 3: STINTS, PIT STOPS & TEAM RADIO ================= */
  async function loadStintsAndRadio(force = false) {
    if (state.stratLoaded && !force) return;
    state.stratLoaded = true;
    const out = $("#pw-stints-out", el);
    out.innerHTML = `<p class="loading">Pulling tyre stints, pit stops, race control &amp; team radio from OpenF1…</p>`;

    const sess = await loadLatestSessionMeta();
    if (!sess?.session_key) {
      out.innerHTML = `<p class="fine">OpenF1 is currently unreachable or in a live restricted window. Try again after the session or enter an OpenF1 bearer token in the Live Odds tab.</p>`;
      return;
    }
    const sk = sess.session_key;
    const [drvRes, stintRes, pitRes, rcRes, radioRes] = await Promise.all([
      openf1Fetch(`/drivers?session_key=${sk}`),
      openf1Fetch(`/stints?session_key=${sk}`),
      openf1Fetch(`/pit?session_key=${sk}`),
      openf1Fetch(`/race_control?session_key=${sk}`),
      openf1Fetch(`/team_radio?session_key=${sk}`),
    ]);

    const drvMap = new Map();
    for (const d of (drvRes.data || [])) {
      drvMap.set(d.driver_number, {
        code: d.name_acronym || `#${d.driver_number}`,
        color: d.team_colour ? `#${d.team_colour}` : "#9aa3b5",
        team: d.team_name || "",
      });
    }

    // Group stints by driver
    const byDrv = new Map();
    let maxLap = 1;
    for (const st of (stintRes.data || [])) {
      if (!st.driver_number) continue;
      const end = st.lap_end || st.lap_start || 1;
      if (end > maxLap) maxLap = end;
      if (!byDrv.has(st.driver_number)) byDrv.set(st.driver_number, []);
      byDrv.get(st.driver_number).push(st);
    }

    const stintRows = [...byDrv.entries()].slice(0, 14).map(([num, list]) => {
      const info = drvMap.get(num) || { code: `#${num}`, color: "#9aa3b5" };
      list.sort((a, b) => (a.stint_number || 0) - (b.stint_number || 0));
      const bars = list.map((s) => {
        const start = s.lap_start || 1, end = s.lap_end || start;
        const left = ((start - 1) / maxLap) * 100;
        const width = Math.max(3, ((end - start + 1) / maxLap) * 100);
        const comp = String(s.compound || "HARD").toUpperCase();
        const col = COMPOUND_COLOR[comp] || "#9aa3b5";
        const age = end - start + 1 + (s.tyre_age_at_start || 0);
        return `<span class="stint-bar" style="left:${left.toFixed(1)}%;width:${width.toFixed(1)}%;background:${col}" title="${comp}: L${start}–L${end} (${age} laps old)">${comp[0]}${end - start + 1}</span>`;
      }).join("");
      return `<div class="stint-row">
        <span class="stint-drv"><i class="tick inline" style="background:${info.color}"></i><b>${esc(info.code)}</b></span>
        <span class="stint-track">${bars}</span>
      </div>`;
    }).join("");

    // Fastest pit stops
    const pits = (pitRes.data || [])
      .filter((p) => p.pit_duration && p.pit_duration > 10 && p.pit_duration < 45)
      .sort((a, b) => a.pit_duration - b.pit_duration)
      .slice(0, 8);

    // Recent race control messages
    const rcs = (rcRes.data || []).slice(-10).reverse();

    // Recent team radio clips
    const radios = (radioRes.data || []).filter((r) => r.recording_url).slice(-8).reverse();

    out.innerHTML = `
      <p class="fine" style="margin-bottom:.9rem">Session: <b>${esc(sess.location || sess.country_name || "GP")} · ${esc(sess.session_name || "")}</b> (${maxLap} laps tracked)</p>

      <div class="stint-legend">
        <span><i style="background:${COMPOUND_COLOR.SOFT}"></i>SOFT</span>
        <span><i style="background:${COMPOUND_COLOR.MEDIUM}"></i>MEDIUM</span>
        <span><i style="background:${COMPOUND_COLOR.HARD}"></i>HARD</span>
        <span><i style="background:${COMPOUND_COLOR.INTERMEDIATE}"></i>INTER</span>
        <span><i style="background:${COMPOUND_COLOR.WET}"></i>WET</span>
      </div>

      ${stintRows ? `<div class="stint-wall">${stintRows}</div>` : `<p class="fine">No stint data published for this session yet.</p>`}

      <div class="pw-strat-cols">
        <div>
          <h3>Fastest pit stops</h3>
          ${pits.length ? `<div class="tablewrap"><table><thead><tr><th>Driver</th><th>Lap</th><th>Pit Lane</th></tr></thead><tbody>
            ${pits.map((p) => {
              const info = drvMap.get(p.driver_number) || { code: `#${p.driver_number}`, color: "#9aa3b5" };
              return `<tr><td><span class="tick inline" style="background:${info.color}"></span><b>${esc(info.code)}</b></td><td class="num">L${p.lap_number}</td><td class="num">${Number(p.pit_duration).toFixed(2)}s</td></tr>`;
            }).join("")}</tbody></table></div>` : `<p class="fine">No pit stops recorded in this session.</p>`}

          <h3>Race Control feed</h3>
          <ul class="rc-list">
            ${rcs.length ? rcs.map((m) => `<li><span class="rc-flag">${esc(m.flag || m.category || "INFO")}</span><span>${esc(m.message || "")}</span></li>`).join("") : `<li><span>No race control messages.</span></li>`}
          </ul>
        </div>

        <div>
          <h3>Team Radio intercepts</h3>
          <div class="radio-list">
            ${radios.length ? radios.map((r) => {
              const info = drvMap.get(r.driver_number) || { code: `#${r.driver_number}`, color: "#e10600" };
              const t = r.date ? new Date(r.date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
              return `<div class="radio-card" style="--team:${info.color}">
                <div class="radio-head"><span class="tick inline" style="background:${info.color}"></span><b>${esc(info.code)}</b><small class="num">${esc(t)}</small></div>
                <audio controls preload="none" src="${esc(r.recording_url)}"></audio>
              </div>`;
            }).join("") : `<p class="fine">No team radio clips published for this session.</p>`}
          </div>
        </div>
      </div>`;
  }

  $("#stints-refresh", el).onclick = () => { sfx.tick(760); loadStintsAndRadio(true); };

  /* ================= TAB SWITCHING ================= */
  el.querySelectorAll('[role="tab"]').forEach((btn) => {
    btn.onclick = () => {
      const next = btn.dataset.tab;
      state.tab = next;
      sfx.tick(820);
      el.querySelectorAll('[role="tab"]').forEach((b) => {
        const on = b.dataset.tab === next;
        b.setAttribute("aria-pressed", String(on));
        b.setAttribute("aria-selected", String(on));
      });
      ["odds", "duel", "stints"].forEach((t) => {
        $(`#pw-pane-${t}`, el).hidden = t !== next;
      });
      if (next === "duel") {
        initDuel();
      } else {
        state.duelPlaying = false;
        cancelAnimationFrame(state.duelRaf);
        stage.clearGhostCars();
      }
      if (next === "stints") loadStintsAndRadio(false);
    };
  });

  // Initial render (Live Odds ready immediately; Duel & ATLAS initialize when station is entered)
  renderOdds(false);
  return {
    onEnter: () => {
      if (state.tab === "duel" && !state.duelLoaded && !navigator.webdriver) initDuel();
      else if (state.tab === "duel" && !state.duelLoaded) initDuel();
    },
    onLeave: () => {
      state.duelPlaying = false;
      cancelAnimationFrame(state.duelRaf);
      stage.clearGhostCars();
    },
  };
}
