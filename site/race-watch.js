// Full-Screen "LIVE RACE WATCH" Futuristic Second-Screen Theater & Live HQ Tactical Map Driver:
// - Silky 60fps persistent SVG mount (createTacticalMapMount): radar sweep never resets on frame ticks
// - Circuit-calibrated Pit-Exit Rejoin Predictor (real per-track Green vs SC/VSC pit loss!)
// - Real-Time DRS Battle Laser Tethers (<1.0s fights) & 2D collision-free car transponder callouts
// - Optional Live 5s OpenF1 Polling directly inside Watch Mode + Pit-Wall Radio Mini-Player

import { sfx } from "./fx.js";
import { analyzeCircuitGeometry, computePitRejoinU, createTacticalMapMount, detectTrackBattles, getPitLossSec } from "./livemap.js";
import { openf1Fetch } from "./openf1.js";
import { fmtLapTime } from "./replay-engine.js";
import { esc, reduceMotion, store } from "./ui.js";

/** Estimates exact traffic position where `focusCar` would emerge if pitting right now. */
export function predictPitRejoin(cars, focusCode, lapSec = 90, flag = "GREEN", circuitId = null) {
  const focus = cars.find((c) => c.code === focusCode) || cars[0];
  if (!focus) return null;
  const pitLoss = getPitLossSec(circuitId, flag);
  const rejoinU = computePitRejoinU(focus.trackU, lapSec, flag, circuitId);
  const others = cars.filter((c) => c.code !== focus.code && c.onTrack !== false);
  const pitFrac = pitLoss / Math.max(55, lapSec);
  const aheadOfRejoin = others.filter((c) => {
    const dToFocus = (((focus.trackU - c.trackU) % 1) + 1) % 1;
    return dToFocus > 0 && dToFocus < pitFrac;
  });
  const rejoinPos = Math.min(cars.length, (focus.pos || 1) + aheadOfRejoin.length);
  let nearestAhead = null, minD = Infinity;
  for (const c of others) {
    const d = (((c.trackU - rejoinU) % 1) + 1) % 1;
    if (d > 0.001 && d < minD) { minD = d; nearestAhead = c; }
  }
  return {
    code: focus.code,
    color: focus.color,
    pitLoss,
    rejoinPos,
    rejoinU,
    nearestAhead: nearestAhead?.code || null,
    gapToAheadSec: nearestAhead ? Number((minD * lapSec).toFixed(1)) : null,
  };
}

function seedLiveCars(rows, lapSec = 90) {
  if (!rows?.length) return [];
  const baseLap = lapSec || 90;
  return rows.slice(0, 20).map((r, i) => {
    const gapSec = Number.isFinite(r.gapSec) ? r.gapSec : (i * 1.45 + (i % 3 === 1 ? -0.65 : 0.25));
    const initU = (((0.78 - (gapSec / baseLap)) % 1) + 1) % 1;
    return {
      number: r.number || null,
      code: r.code,
      name: r.name || r.code,
      team: r.team || "",
      color: r.color || "#5ce1e6",
      pos: r.pos || i + 1,
      compound: (r.compound || "M")[0],
      lapText: r.lapText || (Number.isFinite(r.bestLap) ? fmtLapTime(r.bestLap) : "–"),
      gapText: r.gapText || (i === 0 ? "LEAD" : `+${gapSec.toFixed(1)}s`),
      trackU: initU,
      speedMult: 1 + (i % 5 === 2 ? 0.0018 : -0.0004 * (i % 4)),
      onTrack: true,
    };
  });
}

let activeTheater = null;

/** Opens the full-viewport futuristic "LIVE RACE WATCH" second-screen theater overlay. */
export function openRaceWatchTheater({ circuitId, sessionKey = null, title, rows, weather, raceControl, radios = [], lapSec = 90 }) {
  closeRaceWatchTheater();

  const circ = circuitId && store.circuits ? store.circuits[circuitId] : null;
  const geom = circ ? analyzeCircuitGeometry(circ, circuitId) : null;
  const cars = seedLiveCars(rows, lapSec);
  const pitG = getPitLossSec(circuitId, "GREEN").toFixed(1);
  const pitSC = getPitLossSec(circuitId, "SC").toFixed(1);

  const modal = document.createElement("div");
  modal.id = "rw-theater";
  modal.className = "rw-theater";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", "Live Race Watch Tactical Map");

  const st = {
    mode: "tactical",
    flag: "GREEN",
    showPitGhost: true,
    paused: false,
    livePoll: false,
    pollTimer: null,
    selectedCode: cars[0]?.code || null,
    weather: weather || null,
    rcMsg: raceControl?.[0]?.message || "TRACK CLEAR · TELEMETRY STANDBY",
    radios: radios || [],
    raf: null,
    lastTs: performance.now(),
    lastPaint: 0,
  };

  modal.innerHTML = `
    <header class="rw-top">
      <div class="rw-brand">
        <span class="hq-live-badge"><i class="pulse-dot"></i><span id="rw-status-txt">LIVE RACE WATCH // TACTICAL HUD</span></span>
        <h2>${esc(title || "GRAND PRIX")}</h2>
      </div>
      <div class="rw-ctrls">
        <div class="lm-modes" role="group" aria-label="Map visual mode">
          <button type="button" class="lm-mbtn active" data-mode="tactical">TACTICAL</button>
          <button type="button" class="lm-mbtn" data-mode="thermal">THERMAL</button>
        </div>
        <div class="lm-modes" role="group" aria-label="Pit loss flag mode">
          <button type="button" class="lm-mbtn active" data-flag="GREEN">GREEN (-${pitG}s)</button>
          <button type="button" class="lm-mbtn" data-flag="SC">SC / VSC (-${pitSC}s)</button>
          <button type="button" class="lm-mbtn" data-flag="RED">RED</button>
        </div>
        <button type="button" class="lm-mbtn active" id="rw-pit-btn">PIT GHOST</button>
        <button type="button" class="lm-mbtn" id="rw-live-btn" title="Poll OpenF1 live positions, weather & flags every 5s">● LIVE 5S</button>
        <button type="button" class="lm-mbtn" id="rw-pause-btn">⏸ PAUSE</button>
        <button type="button" class="hud-btn hud-btn-accent" id="rw-close">ESC ×</button>
      </div>
    </header>

    <div class="rw-body">
      <section class="rw-map-pane">
        <div class="rw-map-stage" id="rw-map-stage"></div>
        <div class="rw-hud-footer">
          <div class="rw-pit-readout" id="rw-pit-readout"></div>
          <div class="rw-battle-feed" id="rw-battle-feed"></div>
        </div>
      </section>

      <aside class="rw-side">
        <div class="pw-subhead"><span>LIVE TRACK ORDER · CLICK DRIVER FOR PIT EXIT</span><span>${cars.length} CARS</span></div>
        <div class="rw-tower" id="rw-tower"></div>
        <div class="rw-wx" id="rw-wx"></div>
        <div class="rw-rc"><span>FIA RACE CONTROL</span><p id="rw-rc-msg">${esc(st.rcMsg)}</p></div>
        <div class="rw-radio-player" id="rw-radio-player"></div>
      </aside>
    </div>
  `;

  document.body.appendChild(modal);

  const mapStage = modal.querySelector("#rw-map-stage");
  const pitBox = modal.querySelector("#rw-pit-readout");
  const batBox = modal.querySelector("#rw-battle-feed");
  const towerBox = modal.querySelector("#rw-tower");
  const wxBox = modal.querySelector("#rw-wx");
  const rcBox = modal.querySelector("#rw-rc-msg");
  const radioBox = modal.querySelector("#rw-radio-player");

  const mapMount = createTacticalMapMount(mapStage, {
    onCarClick: (code) => {
      st.selectedCode = code;
      sfx.tick(840);
      paint(true);
    },
  });

  const renderRadioPlayer = () => {
    if (!radioBox) return;
    if (!st.radios?.length) {
      radioBox.hidden = true;
      return;
    }
    radioBox.hidden = false;
    const latest = st.radios[0];
    radioBox.style.setProperty("--team", latest.color || "#ffd23f");
    radioBox.innerHTML = `
      <div class="rwr-head">
        <span class="rwr-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
        <b>PIT WALL RADIO · ${esc(latest.code)}</b>
        <small>${st.radios.length} CLIP${st.radios.length > 1 ? "S" : ""}</small>
      </div>
      <audio controls preload="none" src="${esc(latest.recording_url)}"></audio>`;
  };

  const renderWeather = () => {
    if (!wxBox) return;
    if (!st.weather) { wxBox.hidden = true; return; }
    wxBox.hidden = false;
    const w = st.weather;
    wxBox.innerHTML = `
      <div><span>TRACK</span><b class="num">${Number(w.track_temperature || 0).toFixed(1)}°C</b></div>
      <div><span>AIR</span><b class="num">${Number(w.air_temperature || 0).toFixed(1)}°C</b></div>
      <div><span>WIND</span><b class="num">${Number(w.wind_speed || 0).toFixed(1)} m/s</b></div>
      <div><span>RAIN</span><b class="${w.rainfall ? "flag-yellow" : "flag-green"}">${w.rainfall ? "WET" : "DRY"}</b></div>`;
  };

  let lastTowerKey = "";
  const paint = (forceTower = false) => {
    mapMount.render(geom, cars, {
      mode: st.mode,
      flag: st.flag,
      selectedCode: st.selectedCode,
      showPitGhost: st.showPitGhost,
      lapSec,
      circuitId,
      compact: false,
    });

    const pit = predictPitRejoin(cars, st.selectedCode, lapSec, st.flag, circuitId);
    if (pit && pitBox) {
      pitBox.style.setProperty("--team", pit.color);
      pitBox.innerHTML = `
        <span class="rwp-tag">PIT WINDOW PREDICTOR</span>
        <b>IF ${esc(pit.code)} PITS NOW (−${pit.pitLoss.toFixed(1)}s) → REJOINS <span class="rwp-pos">P${pit.rejoinPos}</span></b>
        <small>${pit.nearestAhead ? `${pit.gapToAheadSec}s behind ${esc(pit.nearestAhead)}` : "Clear air on exit"}</small>`;
    }

    const fights = detectTrackBattles(cars);
    if (batBox) {
      batBox.innerHTML = fights.length
        ? fights.slice(0, 3).map((b) => `<span class="lm-bchip">⚡ DRS BATTLE · <b>${esc(b.behind.code)}</b> → <b>${esc(b.ahead.code)}</b> (${b.estGapSec.toFixed(1)}s)</span>`).join("")
        : `<span class="lm-bchip muted">MONITORING TRACK PROXIMITY (&lt;1.0s DRS)</span>`;
    }

    const tKey = `${st.selectedCode}:${cars.map((c) => `${c.pos}${c.code}`).join("")}`;
    if (towerBox && (forceTower || tKey !== lastTowerKey)) {
      lastTowerKey = tKey;
      towerBox.innerHTML = cars.map((c) => `
        <button type="button" class="rw-trow${c.code === st.selectedCode ? " is-sel" : ""}" data-code="${esc(c.code)}" style="--team:${c.color}">
          <span class="rwt-pos num">${c.pos}</span>
          <span class="tick inline" style="background:${c.color}"></span>
          <b class="rwt-code">${esc(c.code)}</b>
          <span class="tyre-b t-${esc(c.compound)}">${esc(c.compound)}</span>
          <span class="rwt-gap num">${esc(c.gapText)}</span>
        </button>`).join("");
      towerBox.querySelectorAll(".rw-trow").forEach((b) => {
        b.onclick = () => {
          st.selectedCode = b.dataset.code;
          sfx.tick(800);
          paint(true);
        };
      });
    }
  };

  // Real 5-Second Live OpenF1 Polling inside Watch Mode!
  const pollOpenF1Live = async () => {
    const sk = sessionKey || "latest";
    const [posData, wxData, rcData] = await Promise.all([
      openf1Fetch(`/position?session_key=${sk}`, { bypassCache: true, ttlMs: 0 }),
      openf1Fetch(`/weather?session_key=${sk}`, { bypassCache: true, ttlMs: 0 }),
      openf1Fetch(`/race_control?session_key=${sk}`, { bypassCache: true, ttlMs: 0 }),
    ]);
    if (Array.isArray(posData) && posData.length) {
      const latestPos = new Map();
      for (const p of posData) latestPos.set(p.driver_number, p.position);
      for (const c of cars) {
        if (c.number && latestPos.has(c.number)) c.pos = latestPos.get(c.number);
      }
      cars.sort((a, b) => a.pos - b.pos);
    }
    if (Array.isArray(wxData) && wxData.length) {
      st.weather = wxData[wxData.length - 1];
      renderWeather();
    }
    if (Array.isArray(rcData) && rcData.length) {
      const last = rcData[rcData.length - 1];
      st.rcMsg = last.message || st.rcMsg;
      if (rcBox) rcBox.textContent = st.rcMsg;
      const fl = String(last.flag || "").toUpperCase();
      if (/RED/.test(fl)) st.flag = "RED";
      else if (/SC|VSC|SAFETY/.test(fl)) st.flag = "SC";
      else if (/GREEN|CLEAR/.test(fl)) st.flag = "GREEN";
    }
    paint(true);
  };

  const loop = (now) => {
    st.raf = requestAnimationFrame(loop);
    const dt = Math.min(0.08, (now - st.lastTs) / 1000);
    st.lastTs = now;
    if (!st.paused && !reduceMotion()) {
      const flagPace = st.flag === "RED" ? 0 : st.flag === "SC" ? 0.45 : 1.0;
      const du = (dt / Math.max(45, lapSec * 0.45)) * flagPace;
      for (const c of cars) c.trackU = (c.trackU + du * c.speedMult) % 1;
    }
    if (now - st.lastPaint > 55) { // ~18fps smooth car motion while CSS radar spins at native 60fps!
      st.lastPaint = now;
      paint(false);
    }
  };

  modal.querySelectorAll("[data-mode]").forEach((b) => {
    b.onclick = () => {
      st.mode = b.dataset.mode;
      modal.querySelectorAll("[data-mode]").forEach((x) => x.classList.toggle("active", x === b));
      sfx.tick(820);
      paint(false);
    };
  });
  modal.querySelectorAll("[data-flag]").forEach((b) => {
    b.onclick = () => {
      st.flag = b.dataset.flag;
      modal.querySelectorAll("[data-flag]").forEach((x) => x.classList.toggle("active", x === b));
      sfx.pulse(st.flag === "RED" ? 320 : st.flag === "SC" ? 440 : 620);
      paint(false);
    };
  });
  modal.querySelector("#rw-pit-btn").onclick = (e) => {
    st.showPitGhost = !st.showPitGhost;
    e.currentTarget.classList.toggle("active", st.showPitGhost);
    sfx.tick(760);
    paint(false);
  };
  modal.querySelector("#rw-live-btn").onclick = (e) => {
    st.livePoll = !st.livePoll;
    e.currentTarget.classList.toggle("active", st.livePoll);
    const statusTxt = modal.querySelector("#rw-status-txt");
    if (st.livePoll) {
      if (statusTxt) statusTxt.textContent = "LIVE 5S OPENF1 STREAM ACTIVE";
      pollOpenF1Live();
      st.pollTimer = setInterval(pollOpenF1Live, 5000);
      sfx.pulse(680);
    } else {
      if (statusTxt) statusTxt.textContent = "LIVE RACE WATCH // TACTICAL HUD";
      clearInterval(st.pollTimer);
      sfx.tick(520);
    }
  };
  modal.querySelector("#rw-pause-btn").onclick = (e) => {
    st.paused = !st.paused;
    e.currentTarget.textContent = st.paused ? "▶ RESUME" : "⏸ PAUSE";
    sfx.tick(640);
  };

  const onKey = (e) => { if (e.key === "Escape") closeRaceWatchTheater(); };
  window.addEventListener("keydown", onKey);
  modal.querySelector("#rw-close").onclick = closeRaceWatchTheater;

  activeTheater = {
    close() {
      cancelAnimationFrame(st.raf);
      clearInterval(st.pollTimer);
      window.removeEventListener("keydown", onKey);
      modal.remove();
      sfx.tick(560);
    },
  };

  renderWeather();
  renderRadioPlayer();
  sfx.pulse(640);
  paint(true);
  st.raf = requestAnimationFrame(loop);
}

export function closeRaceWatchTheater() {
  if (activeTheater) {
    activeTheater.close();
    activeTheater = null;
  }
}

/** Mounts a persistent 60fps Tactical / Thermal / Radar map inside the HQ Mission Control Hero. */
export function mountHQLiveMap(container, { circuitId, rows = [], lapSec = 90 }) {
  if (!container) return { update() {} };
  let mode = "tactical";
  let showPitGhost = true;
  let selectedCode = null;
  let curCid = circuitId;
  let geom = circuitId && store.circuits?.[circuitId] ? analyzeCircuitGeometry(store.circuits[circuitId], circuitId) : null;
  let cars = seedLiveCars(rows, lapSec);
  let curLapSec = lapSec;

  const pitLabel = `PIT -${getPitLossSec(circuitId, "GREEN").toFixed(0)}s`;
  container.innerHTML = `
    <div class="hq-lm-head">
      <div class="lm-modes" role="group" aria-label="HQ map mode">
        <button type="button" class="lm-mbtn active" data-hqm="tactical">TACTICAL</button>
        <button type="button" class="lm-mbtn" data-hqm="thermal">THERMAL</button>
      </div>
      <button type="button" class="lm-mbtn active" id="hq-lm-pit" title="Toggle Circuit-Calibrated Pit Rejoin Ghost">${pitLabel}</button>
    </div>
    <div class="hq-lm-stage" id="hq-lm-stage"></div>
    <div class="hq-lm-foot" id="hq-lm-foot"></div>
  `;

  const stageBox = container.querySelector("#hq-lm-stage");
  const footBox = container.querySelector("#hq-lm-foot");
  const pitBtn = container.querySelector("#hq-lm-pit");

  const mapMount = createTacticalMapMount(stageBox, {
    onCarClick: (code) => {
      selectedCode = selectedCode === code ? null : code;
      sfx.tick(820);
      paint();
    },
  });

  const paint = () => {
    mapMount.render(geom, cars, {
      mode,
      selectedCode,
      showPitGhost,
      lapSec: curLapSec,
      circuitId: curCid,
      compact: true,
    });
    const pit = predictPitRejoin(cars, selectedCode || cars[0]?.code, curLapSec, "GREEN", curCid);
    if (footBox) {
      footBox.innerHTML = pit
        ? `<span>PIT EXIT <b>${esc(pit.code)}</b> (−${pit.pitLoss.toFixed(1)}s) → <b class="hq-lm-pos">P${pit.rejoinPos}</b></span><span class="hq-lm-hint">CLICK CAR OR EXPAND WATCH MODE</span>`
        : `<span class="hq-lm-hint">LIVE TACTICAL TRACK GEOMETRY</span>`;
    }
  };

  container.querySelectorAll("[data-hqm]").forEach((b) => {
    b.onclick = () => {
      mode = b.dataset.hqm;
      container.querySelectorAll("[data-hqm]").forEach((x) => x.classList.toggle("active", x === b));
      sfx.tick(800);
      paint();
    };
  });
  pitBtn.onclick = (e) => {
    showPitGhost = !showPitGhost;
    e.currentTarget.classList.toggle("active", showPitGhost);
    sfx.tick(740);
    paint();
  };

  paint();

  return {
    update({ circuitId: nextCid, rows: nextRows, lapSec: nextLap }) {
      if (nextCid && store.circuits?.[nextCid]) {
        curCid = nextCid;
        geom = analyzeCircuitGeometry(store.circuits[nextCid], nextCid);
        if (pitBtn) pitBtn.textContent = `PIT -${getPitLossSec(nextCid, "GREEN").toFixed(0)}s`;
      }
      if (nextLap) curLapSec = nextLap;
      if (nextRows?.length) {
        cars = seedLiveCars(nextRows, curLapSec);
        if (!selectedCode) selectedCode = cars[0]?.code || null;
      }
      paint();
    },
  };
}
