// Sensory & motion choreography suite:
// - Pure Web Audio API sci-fi telemetry synth (muted by default, toggled in HUD)
// - Magnetic precision HUD reticle cursor (desktop pointer only)
// - Kinetic telemetry text decoder (scramble-to-lock reveal)
// - FLIP row physics animator for Simulator & Timing Tower reordering
// - Orano-inspired tactile long-press ring button (with accessible instant-click support)
// - Chromatic scanline transition flash

import { reduceMotion } from "./ui.js";

/* ---------- Web Audio telemetry synth ---------- */
class TelemetryAudio {
  constructor() {
    this.enabled = false;
    this.ctx = null;
  }
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return this.ctx;
  }
  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.ensure();
      this.pulse(520);
    }
    return this.enabled;
  }
  tick(pitch = 880) {
    if (!this.enabled) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.45, now + 0.025);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  }
  whoosh(dir = 1) {
    if (!this.enabled) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Filtered noise burst + subtle sub sweep
    const len = Math.floor(ctx.sampleRate * 0.24);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 2.4;
    const f0 = dir >= 0 ? 280 : 1200;
    const f1 = dir >= 0 ? 1400 : 260;
    filter.frequency.setValueAtTime(f0, now);
    filter.frequency.exponentialRampToValueAtTime(f1, now + 0.22);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);

    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = "sine";
    sub.frequency.setValueAtTime(dir >= 0 ? 92 : 138, now);
    sub.frequency.exponentialRampToValueAtTime(dir >= 0 ? 148 : 82, now + 0.2);
    subGain.gain.setValueAtTime(0.045, now);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    sub.connect(subGain).connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.24);
  }
  pulse(freq = 440) {
    if (!this.enabled) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    [1, 1.5].forEach((mult, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq * mult, now + idx * 0.045);
      gain.gain.setValueAtTime(0.045 / (idx + 1), now + idx * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.045 + 0.24);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.26);
    });
  }
  light(index = 0) {
    if (!this.enabled) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(440 + index * 22, now);
    gain.gain.setValueAtTime(0.032, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }
  lightsOut() {
    if (!this.enabled) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.28);
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.32);
  }
}

export const sfx = new TelemetryAudio();

/* ---------- Kinetic text decoder ---------- */
const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/·-";

export function scrambleReveal(el, { duration = 480 } = {}) {
  if (!el || reduceMotion()) return;
  const target = el.dataset.scrambleText || el.textContent;
  el.dataset.scrambleText = target;
  if (!target.trim()) return;
  const t0 = performance.now();
  const len = target.length;

  const step = (now) => {
    const p = Math.min(1, (now - t0) / duration);
    const locked = Math.floor(p * len);
    let out = "";
    for (let i = 0; i < len; i++) {
      const ch = target[i];
      if (i < locked || ch === " " || ch === "\n") out += ch;
      else out += GLYPHS[(Math.floor(now / 36) + i * 7) % GLYPHS.length];
    }
    el.textContent = out;
    if (p < 1) requestAnimationFrame(step);
    else el.textContent = target;
  };
  requestAnimationFrame(step);
}

/* ---------- Transition scanline & chromatic veil ---------- */
export function flashTransition(dir = 1) {
  if (reduceMotion()) return;
  const veil = document.getElementById("transition-veil");
  if (!veil) return;
  veil.dataset.dir = dir >= 0 ? "next" : "prev";
  veil.classList.remove("active");
  void veil.offsetWidth;
  veil.classList.add("active");
}

/* ---------- Fast Orano-style HUD boot telemetry sweep ---------- */
export function playBootSweep(circuitName = "", onDone = null) {
  const veil = document.getElementById("boot-veil");
  if (!veil || reduceMotion() || navigator.webdriver) {
    onDone?.();
    return;
  }
  const arc = document.getElementById("boot-arc");
  const pctEl = document.getElementById("boot-pct");
  const subEl = document.getElementById("boot-sub");
  const C = 326.73; // 2 * PI * 52
  if (subEl && circuitName) subEl.textContent = `LOCKING ${circuitName.toUpperCase()}`;

  veil.hidden = false;
  veil.classList.remove("out");
  const t0 = performance.now();
  const dur = 760;
  let closed = false;

  const dismiss = () => {
    if (closed) return;
    closed = true;
    veil.classList.add("out");
    onDone?.();
    setTimeout(() => { veil.hidden = true; }, 380);
  };
  veil.addEventListener("pointerdown", dismiss, { once: true });

  const tick = (now) => {
    if (closed) return;
    const k = Math.min(1, (now - t0) / dur);
    const eased = 1 - Math.pow(1 - k, 3);
    if (arc) arc.style.strokeDashoffset = String((C * (1 - eased)).toFixed(1));
    if (pctEl) pctEl.textContent = `${String(Math.round(eased * 100)).padStart(3, "0")}%`;
    if (k < 1) requestAnimationFrame(tick);
    else setTimeout(dismiss, 110);
  };
  requestAnimationFrame(tick);
}

/* ---------- FLIP table / list row physics ---------- */
export function capturePositions(container, selector = "tr[data-key]") {
  const map = new Map();
  if (!container) return map;
  container.querySelectorAll(selector).forEach((el) => {
    map.set(el.dataset.key, el.getBoundingClientRect().top);
  });
  return map;
}

export function playFlip(container, prevMap, selector = "tr[data-key]") {
  if (!container || !prevMap?.size || reduceMotion()) return;
  let moved = 0;
  container.querySelectorAll(selector).forEach((el) => {
    const oldTop = prevMap.get(el.dataset.key);
    if (oldTop == null) return;
    const dy = oldTop - el.getBoundingClientRect().top;
    if (Math.abs(dy) < 1) return;
    moved++;
    el.classList.remove("flip-up", "flip-down");
    void el.offsetWidth;
    el.classList.add(dy > 0 ? "flip-up" : "flip-down");
    el.animate(
      [
        { transform: `translateY(${dy}px) skewX(${dy > 0 ? -2 : 2}deg)`, opacity: 0.72 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 520, easing: "cubic-bezier(.18, .88, .28, 1)" }
    );
  });
  if (moved) sfx.tick(680);
}

/* ---------- Tactile Long-Press Ring (Orano signature interaction) ---------- */
/**
 * Attaches an Orano-style hold-to-trigger circular SVG progress interaction to a button.
 * Also supports keyboard Enter/Space or quick double-tap so users are never blocked.
 */
export function bindLongPress(btn, onTrigger, { holdMs = 580 } = {}) {
  if (!btn) return;
  let raf = null, t0 = 0, fired = false;
  const ring = btn.querySelector(".hold-prog");
  const C = 113.1; // 2 * PI * 18

  const reset = () => {
    cancelAnimationFrame(raf);
    btn.classList.remove("holding");
    if (ring) ring.style.strokeDashoffset = String(C);
  };

  const finish = () => {
    if (fired) return;
    fired = true;
    reset();
    btn.classList.add("fired");
    setTimeout(() => btn.classList.remove("fired"), 550);
    sfx.pulse(560);
    onTrigger();
  };

  btn.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (reduceMotion()) { finish(); return; }
    fired = false;
    t0 = performance.now();
    btn.classList.add("holding");
    sfx.tick(520);
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / holdMs);
      if (ring) ring.style.strokeDashoffset = String(C * (1 - k));
      if (k >= 1) finish();
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  });
  btn.addEventListener("pointerup", () => { if (!fired) reset(); });
  btn.addEventListener("pointerleave", () => { if (!fired) reset(); });
  btn.addEventListener("pointercancel", reset);
  btn.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fired = false;
      finish();
    }
  });
}

/* ---------- Magnetic Precision HUD Reticle Cursor ---------- */
export function initReticle() {
  if (reduceMotion()) return;
  if (!window.matchMedia("(pointer: fine)").matches) return;

  const dot = document.createElement("div");
  dot.className = "reticle-dot";
  const ring = document.createElement("div");
  ring.className = "reticle-ring";
  const tag = document.createElement("span");
  tag.className = "reticle-tag";
  ring.append(tag);
  document.body.append(ring, dot);
  document.documentElement.classList.add("has-reticle");

  let mx = window.innerWidth / 2, my = window.innerHeight / 2;
  let rx = mx, ry = my;
  let active = false;
  let lockedEl = null;

  const INTERACTIVE = "a, button, select, summary, input, [data-driver], .rail-stop, .ov-card";

  window.addEventListener("pointermove", (e) => {
    mx = e.clientX;
    my = e.clientY;
    if (!active) {
      active = true;
      dot.classList.add("vis");
      ring.classList.add("vis");
    }
    const target = e.target.closest?.(INTERACTIVE);
    if (target !== lockedEl) {
      lockedEl = target;
      if (target) {
        ring.classList.add("locked");
        const hint = target.dataset.cursor
          || (target.matches("[data-driver]") ? "DRIVER" : "")
          || (target.matches(".hold-btn") ? "HOLD" : "")
          || (target.matches(".rail-stop") ? "SECTOR" : "")
          || (target.matches(".race-row") ? "INSPECT" : "");
        tag.textContent = hint;
        ring.classList.toggle("has-tag", Boolean(hint));
      } else {
        ring.classList.remove("locked", "has-tag");
        tag.textContent = "";
      }
    }
  }, { passive: true });

  window.addEventListener("pointerdown", () => ring.classList.add("down"), { passive: true });
  window.addEventListener("pointerup", () => ring.classList.remove("down"), { passive: true });
  document.addEventListener("pointerleave", () => {
    dot.classList.remove("vis");
    ring.classList.remove("vis");
    active = false;
  });

  const loop = () => {
    requestAnimationFrame(loop);
    let tx = mx, ty = my;
    if (lockedEl && lockedEl.isConnected) {
      const r = lockedEl.getBoundingClientRect();
      // Subtle magnetic pull toward center of small buttons
      if (r.width < 220 && r.height < 90) {
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        tx = mx + (cx - mx) * 0.22;
        ty = my + (cy - my) * 0.22;
      }
    }
    rx += (tx - rx) * 0.22;
    ry += (ty - ry) * 0.22;
    dot.style.transform = `translate3d(${mx}px, ${my}px, 0)`;
    ring.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
  };
  loop();
}

/* ---------- Interactive Radial Cursor-Glow Sheen on Telemetry Cards ---------- */
export function initCardGlow() {
  if (reduceMotion()) return;
  if (!window.matchMedia("(pointer: fine)").matches) return;
  const SEL = ".hq-card, .dt-panel, .dt-mcard, .garage-card, .ct-card, .ov-card, .duel-pod, .style-kpi";
  let rafPending = false;
  let lastEvt = null;

  window.addEventListener("pointermove", (e) => {
    lastEvt = e;
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      const ev = lastEvt;
      if (!ev || !ev.target?.closest) return;
      const card = ev.target.closest(SEL);
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${(ev.clientX - r.left).toFixed(1)}px`);
      card.style.setProperty("--my", `${(ev.clientY - r.top).toFixed(1)}px`);
    });
  }, { passive: true });
}
