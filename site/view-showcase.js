// Interactive 3D Wireframe F1 Landing Showcase ("00 · Showcase"):
// Unobstructed full-viewport 3D wireframe F1 car + topographic terrain + chromatic horizon.
// Mirrors Orano Innovation Experience visual grammar:
//   - Wide-tracked minimalist editorial typography with zero opaque boxes covering the 3D scene
//   - 5 glowing neon-yellow subsystem chapters + crisp white "| ENTER" CTA + "CLICK AND HOLD" dive
//   - 5 3D-projected circular reticle hotspots ("○") that swoop into macro close-up inspection ("×" / "[+]")
//   - Vertical "SCROLL TO DISCOVER" wheel-driven narrative scrubber

import { goToStation } from "./deck.js";
import { bindLongPress, scrambleReveal, sfx } from "./fx.js";
import { stage } from "./stage3d.js";
import { $, esc, store } from "./ui.js";

const CHAPTERS = [
  {
    code: "01",
    title: "TELEMETRY",
    sub: "Live qualifying & race timing, sector splits, speed traps, tyre degradation, and circuit weather streamed straight from the pit wall.",
    station: "hq",
    cta: "ENTER TELEMETRY HQ",
    part: "cockpit",
    tag: "COCKPIT SENSOR ARRAY · 300+ CHANNELS",
  },
  {
    code: "02",
    title: "AERO & DRS",
    sub: "Inspect dual 3D ghost laps channel-by-channel: speed, cumulative time delta, throttle, heavy braking, DRS actuation, and live GG-force circles.",
    station: "pitwall",
    cta: "ENTER TELEMETRY LAB",
    part: "rear_wing",
    tag: "ACTIVE DRS FLAP · +14 KM/H DELTA",
  },
  {
    code: "03",
    title: "REPLAY",
    sub: "Scrub through 24-microsector F1 TV Data Channel laps, 20-car circuit tracking, tyre stints, and live pace evolution waveforms.",
    station: "replay",
    cta: "ENTER RACE REPLAY",
    part: "front_tyre",
    tag: "PIRELLI COMPOUND THERMAL MODEL",
  },
  {
    code: "04",
    title: "SEASON",
    sub: "Deep-dive driver and constructor telemetry across the entire 2026 championship: radial performance rings, finish histograms, and teammate duels.",
    station: "season",
    cta: "ENTER SEASON HUB",
    part: "power_unit",
    tag: "1.6L V6 TURBO HYBRID · MGU-K / MGU-H",
  },
  {
    code: "05",
    title: "PREDICT",
    sub: "Calibrated pre-race win probabilities backed by an append-only log chain and an interactive 50,000-race Monte Carlo simulator.",
    station: "forecast",
    cta: "ENTER FORECAST",
    part: "front_wing",
    tag: "CALIBRATED MONTE CARLO ENGINE",
  },
];

const HOTSPOTS = [
  {
    id: "cockpit",
    label: "HALO & TELEMETRY",
    title: "HALO & COCKPIT",
    desc: "300+ live car sensors stream steering angle, pedal pressure, gear selection, RPM shift lights, and FIA marshalling telemetry at 3.7 Hz.",
    station: "hq",
    spec: "T-CAM + STEERING ECU · LIVE TIMING LINK",
  },
  {
    id: "front_wing",
    label: "FRONT AERO",
    title: "FRONT WING",
    desc: "Multi-element cascade planes shape front-axle downforce and outwash vortices, directly governing corner-entry bite and minimum apex speed.",
    station: "pitwall",
    spec: "3-ELEMENT CASCADE · 35% TOTAL DOWNFORCE",
  },
  {
    id: "rear_wing",
    label: "DRS ACTUATOR",
    title: "AERO & DRS",
    desc: "Hydraulically actuated upper flap reduces rear drag inside detection zones—visualized live across our ATLAS speed traces and 24-microsector maps.",
    station: "pitwall",
    spec: "85MM SLOT GAP · LIVE DRS TELEMETRY",
  },
  {
    id: "power_unit",
    label: "V6 HYBRID CORE",
    title: "POWER UNIT",
    desc: "1.6L V6 internal combustion paired with twin energy recovery units (MGU-K & MGU-H), tracked via full-throttle % and top-speed trap leaderboards.",
    station: "season",
    spec: "15,000 RPM MAX · 120 KW MGU-K DEPLOY",
  },
  {
    id: "front_tyre",
    label: "PIRELLI SLICKS",
    title: "TYRE THERMAL",
    desc: "Soft, Medium, and Hard compound grip windows drive stint pace and OLS lap-time degradation curves across every Grand Prix weekend.",
    station: "replay",
    spec: "18-INCH WHEEL · COMPOUND DEG CURVES",
  },
];

export function renderShowcase(meta, forecast) {
  const el = $("#showcase-body");
  if (!el) return { onEnter() {}, onLeave() {} };

  const activeGP = store.activeGP;
  const gpName = activeGP?.race
    ? `${activeGP.badge === "NEXT UP" ? "NEXT UP · " : ""}${activeGP.season || 2026} ${activeGP.race}`
    : forecast?.status === "open"
      ? `${forecast.race.season} ${forecast.race.race}`
      : forecast?.next_race
        ? `${forecast.next_race.season} ${forecast.next_race.race}`
        : meta?.data_through?.race
          ? `${meta.data_through.season || 2026} ${meta.data_through.race}`
          : "2026 FORMULA 1 TELEMETRY";

  const fav = (forecast?.status === "open" ? forecast.predictions : forecast?.provisional?.predictions)?.[0];
  const favStr = fav ? `${fav.driver} ${Math.round(fav.p * 100)}% WIN FAVORITE` : "CALIBRATED MONTE CARLO ENGINE";
  const isGpOpen = forecast?.status === "open";

  let chapterIdx = 0;
  let focusPart = null;
  let wheelCooldown = 0;

  const liveSpecFor = (id, fallback) => {
    const lt = store.liveTelemetry;
    if (id === "cockpit" && lt?.fastestLap) return `FASTEST LAP · ${lt.fastestLap}`;
    if (id === "power_unit" && lt?.topSpeed) return `SPEED TRAP RECORD · ${lt.topSpeed}`;
    if (id === "front_tyre" && lt?.trackTemp) return `SURFACE · ${lt.trackTemp}`;
    if (id === "front_wing") return favStr;
    return fallback;
  };

  el.innerHTML = `
    <!-- Full-viewport architectural hairline CAD grid (4x3, matching reference aesthetic) -->
    <div class="sc-grid" aria-hidden="true">
      <i class="sc-v v1"></i><i class="sc-v v2"></i><i class="sc-v v3"></i>
      <i class="sc-h h1"></i><i class="sc-h h2"></i>
    </div>

    <!-- Top-center minimalist chapter counter ("01 —— 05") -->
    <div class="sc-counter-pill" aria-live="polite">
      <span class="sc-cur num" id="sc-cur">01</span>
      <span class="sc-dash" aria-hidden="true"></span>
      <span class="sc-tot num">05</span>
    </div>

    <!-- Upper-right Macro Zoom Exit ("×") & Camera Reset ("[+]") circular controls -->
    <div class="sc-zoom-ctrls" id="sc-zoom-ctrls">
      <button type="button" class="sc-circ-btn" id="sc-exit-zoom" title="Exit subsystem zoom (ESC)" aria-label="Exit subsystem zoom" hidden>
        <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5 5l8 8M13 5l-8 8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
      </button>
      <button type="button" class="sc-circ-btn" id="sc-reset-cam" title="Reset 3D framing" aria-label="Reset 3D framing">
        <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4 7V4h3M11 4h3v3M14 11v3h-3M7 14H4v-3" fill="none" stroke="currentColor" stroke-width="1.25"/><circle cx="9" cy="9" r="1.4" fill="currentColor"/></svg>
      </button>
    </div>

    <!-- 3D-Projected Interactive Reticle Hotspots pinned to the wireframe F1 car -->
    <div class="sc-hotspots" id="sc-hotspots">
      ${HOTSPOTS.map((h) => `
        <button type="button" class="sc-hotspot" data-part="${h.id}" title="Inspect ${esc(h.title)}" aria-label="Inspect ${esc(h.title)}">
          <span class="sc-hs-ring"></span>
          <span class="sc-hs-label">${esc(h.label)}</span>
        </button>`).join("")}
    </div>

    <!-- Left vertical "SCROLL TO DISCOVER" progress scrubber (matches Screenshots 2 & 3) -->
    <div class="sc-scroll-cue" id="sc-scroll-cue">
      <span class="sc-scroll-rail"><i id="sc-scroll-fill"></i></span>
      <span class="sc-scroll-txt">SCROLL TO DISCOVER</span>
    </div>

    <!-- Floating "○ CLICK AND HOLD" tactile dive trigger near the car -->
    <button type="button" class="sc-hold-pill" id="sc-hold-btn" title="Click and hold to dive into live telemetry">
      <span class="sc-hold-ring-wrap">
        <svg viewBox="0 0 42 42" aria-hidden="true">
          <circle class="hold-bg" cx="21" cy="21" r="18"/>
          <circle class="hold-prog" cx="21" cy="21" r="18"/>
        </svg>
      </span>
      <span class="sc-hold-label">CLICK AND HOLD</span>
    </button>

    <!-- Editorial Title + Description + Crisp White "| ENTER" CTA (repositions cleanly on macro zoom!) -->
    <div class="sc-editorial" id="sc-editorial">
      <span class="sc-meta-tag num" id="sc-meta-tag">${esc(gpName.toUpperCase())} · COCKPIT SENSOR ARRAY</span>
      <h1 class="sc-title" id="sc-title">TELEMETRY</h1>
      <p class="sc-desc" id="sc-desc"></p>
      <div class="sc-enter-wrap">
        <div class="sc-cta-row">
          <button type="button" class="sc-enter-btn" id="sc-enter-btn">
            <span class="sc-enter-bar" aria-hidden="true"></span>
            <span id="sc-enter-label">ENTER</span>
          </button>
          ${isGpOpen ? `<button type="button" class="sc-watch-btn" id="sc-watch-btn" title="Open full-screen 70/30 Live Race Watch Mode"><i class="pulse-dot"></i><span>LIVE WATCH MODE</span></button>` : ""}
        </div>
        <span class="sc-drag-hint">DRAG TO ORBIT · CLICK ○ TO INSPECT · LIVE 2026 TELEMETRY</span>
      </div>
    </div>

    <!-- Right-edge circular next-chapter arrow button (matches Screenshot 1!) -->
    <button type="button" class="sc-next-circ" id="sc-next-btn" aria-label="Next showcase chapter" title="Next F1 subsystem">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
  `;

  const curEl = $("#sc-cur", el);
  const titleEl = $("#sc-title", el);
  const descEl = $("#sc-desc", el);
  const tagEl = $("#sc-meta-tag", el);
  const enterLabel = $("#sc-enter-label", el);
  const scrollFill = $("#sc-scroll-fill", el);
  const exitZoomBtn = $("#sc-exit-zoom", el);
  const edEl = $("#sc-editorial", el);

  const syncView = (animateText = true) => {
    const ch = CHAPTERS[chapterIdx];
    const hs = focusPart ? HOTSPOTS.find((h) => h.id === focusPart) : null;

    el.classList.toggle("is-zoomed", Boolean(hs));
    if (exitZoomBtn) exitZoomBtn.hidden = !hs;
    if (curEl) curEl.textContent = ch.code;
    if (scrollFill) scrollFill.style.height = `${((chapterIdx + 1) / CHAPTERS.length) * 100}%`;

    const nextTitle = hs ? hs.title : ch.title;
    const nextDesc = hs ? hs.desc : ch.sub;
    const nextTag = hs
      ? `${gpName.toUpperCase()} · ${liveSpecFor(hs.id, hs.spec)}`
      : `${gpName.toUpperCase()} · ${liveSpecFor(ch.part, ch.tag)}`;

    if (titleEl) {
      titleEl.textContent = nextTitle;
      if (animateText) scrambleReveal(titleEl, { duration: 360 });
    }
    if (descEl) descEl.textContent = nextDesc;
    if (tagEl) tagEl.textContent = nextTag;
    if (enterLabel) enterLabel.textContent = hs ? "ENTER FEED" : "ENTER";

    el.querySelectorAll(".sc-hotspot").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.part === (hs ? hs.id : ch.part));
    });

    stage.setShowcaseState({ chapter: chapterIdx, focusPart });
  };

  const enterCurrentStation = () => {
    const hs = focusPart ? HOTSPOTS.find((h) => h.id === focusPart) : null;
    const targetStation = hs ? hs.station : CHAPTERS[chapterIdx].station;
    stage.playCarDive();
    sfx.pulse(680);
    setTimeout(() => goToStation(targetStation), 220);
  };

  $("#sc-enter-btn", el).onclick = enterCurrentStation;
  const watchBtn = $("#sc-watch-btn", el);
  if (watchBtn) {
    watchBtn.onclick = () => {
      sfx.pulse(680);
      goToStation("hq");
      setTimeout(() => document.getElementById("hq-watch-btn")?.click(), 140);
    };
  }
  window.addEventListener("automata:live-telemetry", () => syncView(false));
  bindLongPress($("#sc-hold-btn", el), enterCurrentStation, { holdMs: 560 });

  $("#sc-next-btn", el).onclick = () => {
    focusPart = null;
    chapterIdx = (chapterIdx + 1) % CHAPTERS.length;
    sfx.tick(820 + chapterIdx * 40);
    syncView(true);
  };

  exitZoomBtn.onclick = () => {
    focusPart = null;
    sfx.tick(560);
    syncView(true);
  };

  $("#sc-reset-cam", el).onclick = () => {
    stage.resetShowcaseOrbit();
    sfx.tick(740);
  };

  el.querySelectorAll(".sc-hotspot").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const part = btn.dataset.part;
      focusPart = focusPart === part ? null : part;
      sfx.pulse(focusPart ? 620 : 480);
      syncView(true);
    };
  });

  // Mouse wheel smoothly steps through the 5 wireframe F1 car chapters ("SCROLL TO DISCOVER")
  const onWheel = (e) => {
    const sec = document.getElementById("showcase");
    if (!sec?.classList.contains("is-active")) return;
    if (document.body.classList.contains("inspect-3d")) return;
    if (document.querySelector(".cmdk-modal.open, .overview-modal.open")) return;
    const now = performance.now();
    if (now - wheelCooldown < 540 || Math.abs(e.deltaY) < 18) return;
    wheelCooldown = now;
    focusPart = null;
    chapterIdx = (chapterIdx + (e.deltaY > 0 ? 1 : -1) + CHAPTERS.length) % CHAPTERS.length;
    sfx.tick(760 + chapterIdx * 45);
    syncView(true);
  };
  window.addEventListener("wheel", onWheel, { passive: true });

  // ESC exits macro hotspot zoom before anything else
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && focusPart && document.getElementById("showcase")?.classList.contains("is-active")) {
      focusPart = null;
      sfx.tick(540);
      syncView(true);
    }
  });

  syncView(false);

  return {
    onEnter() {
      stage.setShowcaseState({ chapter: chapterIdx, focusPart });
    },
    onLeave() {
      if (focusPart) {
        focusPart = null;
        syncView(false);
      }
    },
  };
}
