// Spatial Chapter Deck: 100vh Orano-inspired telemetry stage with 8 stations,
// magnetic rotary slider rail, wheel/drag/keyboard gestures, Overview Map modal,
// and full hash deep-linking (#sim, #record, #race-2025-22, etc.).

import { flashTransition, scrambleReveal, sfx } from "./fx.js";
import { stage } from "./stage3d.js";
import { reduceMotion, store } from "./ui.js";

export const STATIONS = [
  { id: "showcase", code: "00", label: "Showcase", tag: "3D VISUALS", desc: "Full-viewport interactive 3D wireframe Formula 1 sculpture: inspect glowing subsystems, aero DRS, and dive into telemetry." },
  { id: "hq", code: "01", label: "Telemetry HQ", tag: "LIVE FEEDS", desc: "Back-at-HQ multi-feed command deck: Race & Quali timing, Sector Kings, Speed Traps, Wind Compass, Tyre Pace & FIA Radio." },
  { id: "replay", code: "02", label: "Replay", tag: "MICROSECTORS", desc: "F1 TV-style Race, Qualifying & Practice replay with 24-block microsectors, sector splits, live 20-car map & pace trace." },
  { id: "pitwall", code: "03", label: "Telemetry Lab", tag: "ATLAS & 3D", desc: "ATLAS multi-channel Speed/Throttle/Brake/DRS lap traces, dual 3D ghost cars, Tyre Stints Wall, Pit Stops & Team Radio." },
  { id: "season", code: "04", label: "Season", tag: "STATS & DUELS", desc: "WDC/WCC standings with poles, avg quali/finish & form, Head-to-Head + OpenF1 speed traps, and full Race Archive." },
  { id: "forecast", code: "05", label: "Forecast", tag: "SIM · ODDS", desc: "Calibrated pre-race win probabilities, Top-3 radial gauges, Championship title odds, and public calibration audit." },
  { id: "sim", code: "06", label: "Simulator", tag: "SIM · 50K", desc: "Interactive Monte Carlo race simulator: edit the starting grid or knock drivers out and re-run 50,000 races in browser." },
];

// Maps legacy/sub-section hashes (#standings, #h2h, #record, #races, #method, #championship) to their station + sub-pane
const HASH_ROUTES = {
  standings: { station: "season", pane: "season-pane-standings" },
  h2h: { station: "season", pane: "season-pane-h2h" },
  races: { station: "season", pane: "season-pane-races" },
  championship: { station: "forecast", pane: "fc-pane-champ" },
  record: { station: "forecast", pane: "fc-pane-record" },
  method: { station: "forecast", pane: "fc-pane-record" },
};

export function selectHubPane(stationId, paneId) {
  const sec = document.getElementById(stationId);
  if (!sec) return;
  const tabs = sec.querySelectorAll('.hub-tabs [role="tab"]');
  if (!tabs.length) return;

  tabs.forEach((b) => {
    const on = b.dataset.pane === paneId;
    b.setAttribute("aria-pressed", String(on));
    b.setAttribute("aria-selected", String(on));
  });

  const panes = sec.querySelectorAll(".hub-pane");
  if (paneId === "champ-pane-all") {
    panes.forEach((p) => { p.hidden = false; });
  } else {
    panes.forEach((p) => { p.hidden = p.id !== paneId; });
  }

  // Trigger any SVG line charts or KPI counters revealed inside the newly opened sub-pane
  sec.querySelectorAll(".hub-pane:not([hidden]) svg.lc:not(.in)").forEach((svg) => {
    requestAnimationFrame(() => svg.classList.add("in"));
  });
  buildLeftJumpRail(sec);
}

/** Builds a sleek sticky left vertical quick-jump rail for the active station's scrollable sections. */
export function buildLeftJumpRail(stationEl) {
  const rail = document.getElementById("left-rail");
  if (!rail || !stationEl) return;
  const scroller = stationEl.querySelector(".station-scroll");
  if (!scroller) { rail.hidden = true; return; }

  // Collect visible jump anchors: explicit [data-jump] blocks OR major headings inside active panes
  const targets = [];
  const candidates = stationEl.querySelectorAll("[data-jump], .hq-kings, .hq-card, .pw-grid, .duel-pods, .atlas-wrap, .contenders, .tower");
  const seenLabels = new Set();
  for (const el of candidates) {
    if (el.closest("[hidden]") || el.hidden) continue;
    const label = el.dataset.jump
      || (el.classList.contains("hq-kings") ? "Sector Kings" : "")
      || (el.classList.contains("contenders") ? "Top 3 Odds" : "")
      || (el.classList.contains("tower") ? "Odds Tower" : "")
      || (el.classList.contains("duel-pods") ? "3D Duel" : "")
      || (el.classList.contains("atlas-wrap") ? "ATLAS Trace" : "")
      || el.querySelector(".pw-subhead span")?.textContent?.slice(0, 16)
      || "";
    const clean = label.trim();
    if (!clean || seenLabels.has(clean)) continue;
    seenLabels.add(clean);
    targets.push({ el, label: clean });
    if (targets.length >= 6) break;
  }

  if (targets.length < 2) {
    rail.hidden = true;
    return;
  }

  rail.hidden = false;
  rail.innerHTML = `
    <button type="button" class="lr-btn lr-top" data-top="1" title="Scroll to top">↑ TOP</button>
    <div class="lr-track"><span class="lr-prog" id="lr-prog"></span></div>
    ${targets.map((t, i) => `<button type="button" class="lr-btn ${i === 0 ? "active" : ""}" data-idx="${i}">${t.label}</button>`).join("")}
  `;

  rail.querySelector(".lr-top").onclick = () => {
    sfx.tick(780);
    scroller.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" });
  };

  const btns = [...rail.querySelectorAll(".lr-btn[data-idx]")];
  btns.forEach((btn) => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.idx);
      const t = targets[idx]?.el;
      if (!t) return;
      sfx.tick(720 + idx * 45);
      t.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });
      btns.forEach((b, i) => b.classList.toggle("active", i === idx));
    };
  });

  // Update vertical progress bar & active jump highlight while scrolling
  const onScroll = () => {
    const maxS = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
    const prog = document.getElementById("lr-prog");
    if (prog) prog.style.height = `${Math.min(100, (scroller.scrollTop / maxS) * 100).toFixed(1)}%`;
    let activeIdx = 0;
    const topLine = scroller.getBoundingClientRect().top + 140;
    targets.forEach((t, i) => {
      if (t.el.getBoundingClientRect().top <= topLine) activeIdx = i;
    });
    btns.forEach((b, i) => b.classList.toggle("active", i === activeIdx));
  };
  if (scroller._lrHandler) scroller.removeEventListener("scroll", scroller._lrHandler);
  scroller._lrHandler = onScroll;
  scroller.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
}

let current = 0;
let onEnterCallbacks = [];
let deckInitialized = false;
let overviewOpen = false;
let inspectOpen = false;
let wheelCooldown = 0;

export function currentStationIndex() { return current; }

export function onStationEnter(fn) {
  onEnterCallbacks.push(fn);
}

function activeList() {
  return STATIONS.filter((s) => {
    const el = document.getElementById(s.id);
    return el && !el.hidden;
  });
}

function updateHUD(idx, activeStations) {
  const st = activeStations[idx];
  if (!st) return;

  const counter = document.getElementById("hud-counter");
  const sectorLabel = document.getElementById("hud-sector");
  if (counter) counter.textContent = `${st.code} / ${String(activeStations.length - 1).padStart(2, "0")}`;
  if (sectorLabel) {
    sectorLabel.textContent = st.tag;
    scrambleReveal(sectorLabel, { duration: 360 });
  }
  document.body.classList.toggle("on-showcase", st.id === "showcase");

  // Update bottom magnetic rail stops & progress bar
  const stops = document.querySelectorAll(".rail-stop");
  stops.forEach((btn) => {
    const active = btn.dataset.station === st.id;
    btn.setAttribute("aria-current", active ? "step" : "false");
    btn.classList.toggle("active", active);
  });

  const fill = document.getElementById("rail-progress");
  if (fill && activeStations.length > 1) {
    const pct = (idx / (activeStations.length - 1)) * 100;
    fill.style.width = `${pct}%`;
  }

  // Prev/Next edge controls
  const prevBtn = document.getElementById("edge-prev");
  const nextBtn = document.getElementById("edge-next");
  const prevSt = activeStations[(idx - 1 + activeStations.length) % activeStations.length];
  const nextSt = activeStations[(idx + 1) % activeStations.length];
  if (prevBtn) {
    prevBtn.querySelector(".edge-name").textContent = prevSt.label;
    prevBtn.querySelector(".edge-code").textContent = prevSt.code;
  }
  if (nextBtn) {
    nextBtn.querySelector(".edge-name").textContent = nextSt.label;
    nextBtn.querySelector(".edge-code").textContent = nextSt.code;
  }

  // Highlight current card in Overview Map
  document.querySelectorAll(".ov-card").forEach((c) => {
    c.classList.toggle("active", c.dataset.station === st.id);
  });
}

export function goToStation(target, { silent = false, updateHash = true } = {}) {
  const activeStations = activeList();
  if (!activeStations.length) return;

  let nextIdx = typeof target === "number"
    ? ((target % activeStations.length) + activeStations.length) % activeStations.length
    : activeStations.findIndex((s) => s.id === target);
  if (nextIdx < 0) nextIdx = 0;

  const prevIdx = current;
  const changed = nextIdx !== prevIdx || !deckInitialized;
  const dir = nextIdx === prevIdx ? 1 : (nextIdx > prevIdx ? 1 : -1);
  current = nextIdx;

  const nextSt = activeStations[nextIdx];
  const globalIdx = STATIONS.findIndex((s) => s.id === nextSt.id);

  // Update slide classes for spatial transitions
  activeStations.forEach((s, i) => {
    const sec = document.getElementById(s.id);
    if (!sec) return;
    sec.classList.remove("is-active", "is-before", "is-after");
    if (i === nextIdx) {
      sec.classList.add("is-active");
      sec.setAttribute("aria-hidden", "false");
    } else {
      sec.classList.add(i < nextIdx ? "is-before" : "is-after");
      sec.setAttribute("aria-hidden", "true");
    }
  });

  updateHUD(nextIdx, activeStations);

  // Trigger 3D stage camera & sensory FX
  if (nextSt.id !== "pitwall" && nextSt.id !== "replay") stage.clearGhostCars();
  stage.setStation(globalIdx >= 0 ? globalIdx : 0, dir);
  if (changed && deckInitialized && !silent) {
    flashTransition(dir);
    sfx.whoosh(dir);
  }

  // Reveal animations inside the active station
  const activeEl = document.getElementById(nextSt.id);
  if (activeEl) {
    const heading = activeEl.querySelector("h2, h1");
    if (heading && deckInitialized && !silent) scrambleReveal(heading, { duration: 420 });
    // Trigger SVG line chart sweeps & number counters inside this station
    activeEl.querySelectorAll("svg.lc:not(.in)").forEach((svg) => {
      requestAnimationFrame(() => svg.classList.add("in"));
    });
    if (!activeEl.dataset.counted && !reduceMotion()) {
      activeEl.dataset.counted = "1";
      activeEl.querySelectorAll(".tile .v").forEach((v) => countUpTile(v));
    }
    buildLeftJumpRail(activeEl);
  }

  if (updateHash && !location.hash.startsWith("#race-")) {
    const want = `#${nextSt.id}`;
    if (location.hash !== want) history.replaceState(null, "", want);
  }

  if (overviewOpen) setOverview(false);
  onEnterCallbacks.forEach((fn) => fn(nextSt, globalIdx));
}

function countUpTile(el, ms = 820) {
  const m = el.textContent.match(/^(\D*)(\d+(?:\.\d+)?)(.*)$/);
  if (!m) return;
  const [, pre, num, post] = m, end = Number(num), dp = (num.split(".")[1] || "").length;
  el.setAttribute("aria-label", el.textContent);
  const t0 = performance.now();
  const frame = (t) => {
    const k = Math.min(1, (t - t0) / ms), eased = 1 - (1 - k) ** 3;
    el.textContent = `${pre}${(end * eased).toFixed(dp)}${post}`;
    if (k < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

export function setOverview(open) {
  overviewOpen = open;
  if (open && inspectOpen) setInspectMode(false);
  const modal = document.getElementById("overview-modal");
  const btn = document.getElementById("hud-map-btn");
  if (!modal) return;
  modal.hidden = !open;
  modal.classList.toggle("open", open);
  btn?.setAttribute("aria-expanded", String(open));
  if (open) sfx.pulse(420);
  else sfx.tick(620);
}

export function setInspectMode(open) {
  inspectOpen = Boolean(open);
  if (inspectOpen && overviewOpen) setOverview(false);
  document.body.classList.toggle("inspect-3d", inspectOpen);
  const bar = document.getElementById("inspect-bar");
  const btn = document.getElementById("hud-orbit-btn");
  if (bar) {
    bar.hidden = !inspectOpen;
    if (inspectOpen && !bar.dataset.built && store.circuits) {
      bar.dataset.built = "1";
      const list = document.getElementById("inspect-circuits");
      if (list) {
        list.innerHTML = Object.keys(store.circuits).sort().map((cid) => `
          <button type="button" class="ic-chip" data-cid="${cid}" data-cursor="3D">${cid.replace(/_/g, " ")}</button>`).join("");
        list.querySelectorAll(".ic-chip").forEach((chip) => {
          chip.onclick = () => {
            const cid = chip.dataset.cid;
            stage.setCircuit(store.circuits[cid], ["#e10600", "#5ce1e6", "#28d878", "#ffd23f", "#b95cf4"], cid);
            sfx.pulse(560);
            list.querySelectorAll(".ic-chip").forEach((c) => c.classList.toggle("active", c === chip));
            const pill = document.getElementById("hud-circuit");
            if (pill) pill.textContent = `3D STAGE · ${cid.replace(/_/g, " ").toUpperCase()}`;
          };
        });
      }
      bar.querySelectorAll(".iflag-btn").forEach((fbtn) => {
        fbtn.onclick = () => {
          const flag = fbtn.dataset.flag || "GREEN";
          stage.setFlagMode(flag);
          sfx.pulse(flag === "RED" ? 320 : flag === "SC" ? 440 : 620);
          bar.querySelectorAll(".iflag-btn").forEach((b) => b.classList.toggle("active", b === fbtn));
        };
      });
    }
  }
  btn?.setAttribute("aria-pressed", String(inspectOpen));
  btn?.classList.toggle("on", inspectOpen);
  stage.setInspectMode(inspectOpen);
  if (inspectOpen) sfx.pulse(520);
  else sfx.tick(600);
}

function buildRailAndOverview() {
  const activeStations = activeList();
  const rail = document.getElementById("rail-stops");
  if (rail) {
    rail.innerHTML = activeStations.map((s) => `
      <button type="button" class="rail-stop" data-station="${s.id}" data-cursor="SECTOR">
        <span class="rs-tick"></span>
        <span class="rs-code">${s.code}</span>
        <span class="rs-label">${s.label}</span>
      </button>`).join("");
    rail.querySelectorAll(".rail-stop").forEach((btn) => {
      btn.addEventListener("click", () => goToStation(btn.dataset.station));
      btn.addEventListener("pointerenter", () => sfx.tick(960));
    });
  }

  const grid = document.getElementById("overview-grid");
  if (grid) {
    grid.innerHTML = activeStations.map((s) => `
      <button type="button" class="ov-card" data-station="${s.id}" data-cursor="ENTER">
        <span class="ov-top"><span class="ov-code">${s.code}</span><span class="ov-tag">${s.tag}</span></span>
        <strong class="ov-title">${s.label}</strong>
        <span class="ov-desc">${s.desc}</span>
      </button>`).join("");
    grid.querySelectorAll(".ov-card").forEach((card) => {
      card.addEventListener("click", () => goToStation(card.dataset.station));
      card.addEventListener("pointerenter", () => sfx.tick(840));
    });
  }
}

/** Dragging horizontally on the bottom rail scrubs seamlessly through stations. */
function bindRailScrub() {
  const track = document.getElementById("rail-track");
  if (!track) return;
  let dragging = false, lastIdx = -1;

  const scrubAt = (clientX) => {
    const activeStations = activeList();
    const r = track.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    const idx = Math.round(t * (activeStations.length - 1));
    if (idx !== lastIdx) {
      const dir = lastIdx === -1 ? 1 : Math.sign(idx - lastIdx);
      lastIdx = idx;
      stage.setVelocity(dir * 1.1);
      sfx.tick(720 + idx * 55);
      goToStation(idx, { silent: true });
    }
  };

  track.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".rail-stop")) return;
    dragging = true;
    lastIdx = current;
    track.setPointerCapture(e.pointerId);
    scrubAt(e.clientX);
  });
  track.addEventListener("pointermove", (e) => { if (dragging) scrubAt(e.clientX); });
  const end = () => { dragging = false; lastIdx = -1; };
  track.addEventListener("pointerup", end);
  track.addEventListener("pointercancel", end);
}

function bindGestures() {
  // Edge prev/next buttons
  document.getElementById("edge-prev")?.addEventListener("click", () => goToStation(current - 1));
  document.getElementById("edge-next")?.addEventListener("click", () => goToStation(current + 1));

  // Brand link -> station 0 (Telemetry HQ)
  document.querySelector(".brand")?.addEventListener("click", (e) => {
    e.preventDefault();
    goToStation("hq");
  });

  // Overview & 3D Orbit Inspect toggles
  document.getElementById("hud-map-btn")?.addEventListener("click", () => setOverview(!overviewOpen));
  document.getElementById("overview-close")?.addEventListener("click", () => setOverview(false));
  document.getElementById("overview-modal")?.addEventListener("click", (e) => {
    if (e.target.id === "overview-modal") setOverview(false);
  });
  document.getElementById("hud-orbit-btn")?.addEventListener("click", () => setInspectMode(!inspectOpen));
  document.getElementById("inspect-exit")?.addEventListener("click", () => setInspectMode(false));

  // Audio toggle
  const audioBtn = document.getElementById("hud-audio-btn");
  audioBtn?.addEventListener("click", () => {
    const on = sfx.toggle();
    audioBtn.setAttribute("aria-pressed", String(on));
    audioBtn.classList.toggle("on", on);
    audioBtn.querySelector(".audio-state").textContent = on ? "ON" : "OFF";
  });

  // Wire merged hub sub-tabs (Championship & Intelligence)
  document.querySelectorAll(".hub-tabs").forEach((group) => {
    const stId = group.dataset.hub;
    group.querySelectorAll('[role="tab"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        sfx.tick(820);
        selectHubPane(stId, btn.dataset.pane);
      });
    });
  });

  // Intercept any internal anchor links (#championship, #standings, #h2h, #record, #races, #forecast, #race-YYYY-RR)
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const hash = a.getAttribute("href");
    if (!hash || hash === "#") return;
    if (hash.startsWith("#race-")) {
      goToStation("season", { updateHash: false });
      selectHubPane("season", "season-pane-races");
      return; // let hashchange open the exact race row
    }
    const id = hash.slice(1);
    if (HASH_ROUTES[id]) {
      e.preventDefault();
      goToStation(HASH_ROUTES[id].station);
      selectHubPane(HASH_ROUTES[id].station, HASH_ROUTES[id].pane);
      return;
    }
    if (STATIONS.some((s) => s.id === id)) {
      e.preventDefault();
      goToStation(id);
    }
  });

  // Keyboard navigation
  window.addEventListener("keydown", (e) => {
    if (e.target.matches("input, select, textarea, svg[tabindex]")) return;
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "Escape" && overviewOpen) { setOverview(false); return; }
    if (e.key === "Escape" && inspectOpen) { setInspectMode(false); return; }
    if (e.key === "m" || e.key === "M") { setOverview(!overviewOpen); return; }
    if (e.key === "v" || e.key === "V") { setInspectMode(!inspectOpen); return; }
    if (overviewOpen || inspectOpen) return;
    if (e.key === "ArrowRight" || e.key === "]") { e.preventDefault(); goToStation(current + 1); }
    else if (e.key === "ArrowLeft" || e.key === "[") { e.preventDefault(); goToStation(current - 1); }
    else if (e.key >= "0" && e.key <= "9" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const idx = Number(e.key);
      if (idx < activeList().length) goToStation(idx);
    }
  });

  // Horizontal trackpad swipe or Shift+Wheel switches stations; never hijacks vertical table reading
  window.addEventListener("wheel", (e) => {
    if (overviewOpen || document.querySelector("dialog[open]")) return;
    if (e.target.closest(".tablewrap")) return; // allow horizontal table scroll
    const now = performance.now();
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.35 && Math.abs(e.deltaX) > 28;
    const shiftWheel = e.shiftKey && Math.abs(e.deltaY) > 24;
    if ((horizontal || shiftWheel) && now > wheelCooldown) {
      e.preventDefault();
      const delta = horizontal ? e.deltaX : e.deltaY;
      wheelCooldown = now + 520;
      goToStation(current + (delta > 0 ? 1 : -1));
    }
  }, { passive: false });

  // Mobile touch horizontal swipe
  let tx0 = 0, ty0 = 0;
  window.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return;
    tx0 = e.touches[0].clientX;
    ty0 = e.touches[0].clientY;
  }, { passive: true });
  window.addEventListener("touchend", (e) => {
    if (overviewOpen || document.querySelector("dialog[open], .rw-theater")) return;
    if (e.target.closest(".tablewrap, .showcase-stage, .wt-strip, .hm-wrap, .rp-left, .inspect-circuits, .hub-tabs, .hq-view-tabs, .hq-session-chips, select, input, button")) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - tx0, dy = t.clientY - ty0;
    if (Math.abs(dx) > 72 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      goToStation(current + (dx < 0 ? 1 : -1));
    }
  }, { passive: true });

  // Hashchange router
  window.addEventListener("hashchange", () => {
    const h = location.hash;
    if (h.startsWith("#race-")) {
      goToStation("season", { updateHash: false });
      selectHubPane("season", "season-pane-races");
      return;
    }
    const id = h.slice(1);
    if (HASH_ROUTES[id]) {
      goToStation(HASH_ROUTES[id].station, { updateHash: false });
      selectHubPane(HASH_ROUTES[id].station, HASH_ROUTES[id].pane);
    } else if (STATIONS.some((s) => s.id === id)) {
      goToStation(id, { updateHash: false });
    }
  });
}

export function initDeck() {
  buildRailAndOverview();
  bindRailScrub();
  bindGestures();

  // Resolve initial station & sub-pane from URL hash (defaults to 00 3D F1 Showcase)
  const hash = location.hash;
  let initial = "showcase";
  let initialPane = null;
  if (hash.startsWith("#race-")) {
    initial = "season";
    initialPane = "season-pane-races";
  } else if (HASH_ROUTES[hash.slice(1)]) {
    initial = HASH_ROUTES[hash.slice(1)].station;
    initialPane = HASH_ROUTES[hash.slice(1)].pane;
  } else if (STATIONS.some((s) => s.id === hash.slice(1))) {
    initial = hash.slice(1);
  }

  goToStation(initial, { silent: true, updateHash: false });
  if (initialPane) selectHubPane(initial, initialPane);
  deckInitialized = true;
}

/** Rebuild rail if a hidden station (like Championship) becomes visible after async load. */
export function refreshDeckStations() {
  const activeStations = activeList();
  const prevId = activeStations[current]?.id || "forecast";
  buildRailAndOverview();
  const idx = activeList().findIndex((s) => s.id === prevId);
  if (idx >= 0) current = idx;
  updateHUD(current, activeList());
}
