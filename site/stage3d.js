// 3D WebGL wireframe telemetry stage (Three.js via importmap, with Canvas2D wireframe fallback).
// Renders real FastF1 circuit geometry from data/circuits.json as a blueprint CAD wireframe
// suspended over an animated topographic wave grid, with luminous team-coloured telemetry cars
// and choreographed camera presets for each spatial station.

import { buildF1Car, buildHorizonBackdrop } from "./f1car3d.js";
import { reduceMotion } from "./ui.js";

const DEFAULT_COLOR = 0xe10600;

// Camera & atmosphere presets per station index (7 stations: 00 Showcase + 6 Telemetry/Simulation stations):
// 0 Showcase (3D Wireframe F1 Car Hero), 1 HQ, 2 Replay, 3 Telemetry Lab, 4 Season, 5 Forecast, 6 Simulator
const PRESETS = [
  { pos: [3.6, 1.85, 5.4], look: [0.55, 0.35, -0.2], fov: 38, circuitY: 4.8, circuitRotY: -0.2, wave: 0.24, spin: 0.025, ringScale: 1.35, accent: 0xffd23f },
  { pos: [6.8, 7.6, 13.5], look: [-2.2, 0.4, 0.4], fov: 42, circuitY: 1.4, circuitRotY: -0.25, wave: 0.38, spin: 0.045, ringScale: 1.0, accent: 0x5ce1e6 },
  { pos: [4.6, 9.2, 11.4], look: [-1.4, 0.6, 0.2], fov: 44, circuitY: 1.65, circuitRotY: 0.15, wave: 0.48, spin: 0.055, ringScale: 1.22, accent: 0xb95cf4 },
  { pos: [-5.4, 12.6, 10.2], look: [0.6, 0.3, 0.0], fov: 41, circuitY: 1.5, circuitRotY: -0.42, wave: 0.32, spin: 0.03, ringScale: 1.28, accent: 0xffd23f },
  { pos: [10.5, 11.2, 9.8], look: [-1.8, 0.2, 0.2], fov: 40, circuitY: 1.8, circuitRotY: 0.55, wave: 0.62, spin: 0.08, ringScale: 1.18, accent: 0x28d878 },
  { pos: [-7.5, 6.2, 13.2], look: [1.2, 0.8, 0.0], fov: 44, circuitY: 1.6, circuitRotY: 1.35, wave: 0.45, spin: 0.06, ringScale: 1.32, accent: 0xe10600 },
  { pos: [0.4, 15.8, 6.4], look: [-1.0, 0.2, 0.4], fov: 39, circuitY: 1.3, circuitRotY: -0.8, wave: 0.26, spin: 0.03, ringScale: 1.14, accent: 0xff7a18 },
];

// Showcase chapter wide architectural hero angles (low dramatic eye-level 3/4 framing matching reference screenshots:
// F1 car fills lower-left foreground heroically while horizon ridges & towers span mid-screen and editorial text breathes on right)
const SHOWCASE_CHAPTERS = [
  { pos: [2.75, 0.25, 3.65], look: [0.58, -0.58, -0.35], fov: 39, sub: "cockpit" },
  { pos: [-2.85, 0.38, 3.55], look: [-0.35, -0.52, -0.35], fov: 38, sub: "aero" },
  { pos: [3.25, -0.10, 3.10], look: [0.65, -0.68, -0.15], fov: 39, sub: "tyres" },
  { pos: [-2.35, 0.62, 3.25], look: [-0.45, -0.45, -0.25], fov: 37, sub: "power" },
  { pos: [1.65, 0.72, 4.15], look: [0.45, -0.52, -0.25], fov: 40, sub: "full" },
];

// Tight macro inspection angles when clicking any 3D reticle hotspot on the F1 car (mirrors reference screenshots 2 & 3!)
const SHOWCASE_FOCUS = {
  cockpit:    { pos: [1.25, 0.72, 2.05], look: [-0.52, -0.18, -0.15], fov: 35, sub: "cockpit" },
  front_wing: { pos: [3.75, 0.08, 1.85], look: [1.85, -0.78, -0.10], fov: 35, sub: "aero" },
  rear_wing:  { pos: [-3.65, 0.55, 1.95], look: [-2.05, -0.28, -0.10], fov: 35, sub: "aero" },
  power_unit: { pos: [-1.55, 0.58, 1.95], look: [-1.05, -0.42, -0.10], fov: 34, sub: "power" },
  front_tyre: { pos: [2.85, 0.14, 2.15], look: [1.25, -0.62, 0.35], fov: 35, sub: "tyres" },
};

const FLAG_COLORS = {
  GREEN: 0x28d878,
  YELLOW: 0xffd23f,
  VSC: 0xffb703,
  SC: 0xffb703,
  RED: 0xff1c10,
};

/** Parses an SVG path string ("M561 494L542 494...Z") into normalized 2D points centered around origin. */
function parseCircuitPoints(circuit) {
  if (!circuit?.d) return null;
  const raw = [];
  const re = /[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
  let m;
  while ((m = re.exec(circuit.d))) raw.push([Number(m[1]), Number(m[2])]);
  if (raw.length < 8) return null;
  const w = circuit.w || 1000, h = circuit.h || 600;
  const scale = 11.5 / Math.max(w, h);
  const cx = w / 2, cy = h / 2;
  const pts = raw.map(([x, y]) => [(x - cx) * scale, (y - cy) * scale]);
  const start = circuit.start
    ? [(circuit.start[0] - cx) * scale, (circuit.start[1] - cy) * scale]
    : pts[0];
  return { pts, start };
}

function hexToInt(css) {
  if (typeof css === "number") return css;
  if (typeof css === "string" && css.startsWith("#")) {
    const n = parseInt(css.slice(1), 16);
    if (!Number.isNaN(n)) return n;
  }
  return DEFAULT_COLOR;
}

class Fallback2DStage {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.station = 0;
    this.circuit = null;
    this.t = 0;
    this.pointer = { x: 0, y: 0 };
    this.pulse = 0;
    this.resize();
    window.addEventListener("resize", () => this.resize());
    window.addEventListener("pointermove", (e) => {
      this.pointer.x = (e.clientX / window.innerWidth - 0.5) * 2;
      this.pointer.y = (e.clientY / window.innerHeight - 0.5) * 2;
    }, { passive: true });
    this.loop();
  }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = this.w * dpr;
    this.canvas.height = this.h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  setStation(idx) { this.station = idx; this.pulse = 1; }
  setCircuit(c) { this.circuit = parseCircuitPoints(c); }
  triggerPulse() { this.pulse = 1; }
  setVelocity() {}
  setFlagMode(flag) { document.documentElement.dataset.flag = flag || ""; this.pulse = 1; }
  setGhostCars() {}
  clearGhostCars() {}
  setInspectMode() {}
  playDiveIn() {}
  setShowcaseState() {}
  resetShowcaseOrbit() {}
  playCarDive() { this.pulse = 1; }
  setTeamLivery() { this.pulse = 1; }
  loop() {
    requestAnimationFrame(() => this.loop());
    const reduced = reduceMotion();
    if (!reduced) this.t += 0.012;
    this.pulse *= 0.94;
    const { ctx, w, h } = this;
    ctx.clearRect(0, 0, w, h);

    // Subtle perspective CAD grid
    ctx.save();
    ctx.strokeStyle = "rgba(154, 161, 176, 0.08)";
    ctx.lineWidth = 1;
    const horizon = h * 0.42 + this.pointer.y * 12;
    for (let i = -12; i <= 12; i++) {
      ctx.beginPath();
      ctx.moveTo(w * 0.5 + i * 45 + this.pointer.x * 20, horizon);
      ctx.lineTo(w * 0.5 + i * 190 + this.pointer.x * 60, h);
      ctx.stroke();
    }
    for (let j = 1; j <= 10; j++) {
      const y = horizon + Math.pow(j / 10, 1.8) * (h - horizon);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // On Station 00 (Showcase), draw a crisp projected 2D wireframe F1 car silhouette + neon-yellow cockpit halo!
    if (this.station === 0) {
      const cx = w * 0.36 - this.pointer.x * 18;
      const cy = h * 0.56 - this.pointer.y * 12;
      const sc = Math.min(w, h) * 0.0012;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);
      ctx.strokeStyle = "rgba(194, 205, 226, 0.55)";
      ctx.lineWidth = 1.4;
      // Chassis & nose + rear wing wireframe outline
      ctx.beginPath();
      ctx.moveTo(-220, -28); ctx.lineTo(-220, 28); ctx.lineTo(-175, 28); ctx.lineTo(-175, -28); ctx.closePath();
      ctx.moveTo(-175, -18); ctx.lineTo(140, -14); ctx.lineTo(235, -6); ctx.lineTo(235, 6); ctx.lineTo(140, 14); ctx.lineTo(-175, 18); ctx.closePath();
      ctx.moveTo(210, -78); ctx.lineTo(245, -78); ctx.lineTo(245, 78); ctx.lineTo(210, 78); ctx.closePath();
      // 4 F1 wheels
      for (const [wx, wy, ww, wh] of [[135, -78, 56, 30], [135, 48, 56, 30], [-140, -82, 62, 36], [-140, 46, 62, 36]]) {
        ctx.rect(wx - ww / 2, wy, ww, wh);
      }
      ctx.stroke();
      // Luminous Neon-Yellow Halo & Cockpit focal highlight
      ctx.strokeStyle = "#ffd23f";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(-8, 0, 58, 22, 0, 0, Math.PI * 2);
      ctx.moveTo(-66, 0); ctx.lineTo(50, 0);
      ctx.stroke();
      ctx.restore();
    }

    // Circuit wireframe silhouette
    if (this.circuit && this.station !== 0) {
      const cx = w * 0.68 - this.pointer.x * 24;
      const cy = h * 0.46 - this.pointer.y * 18;
      const s = Math.min(w, h) * 0.055;
      const rot = this.t * 0.15 + this.station * 0.55;
      const cos = Math.cos(rot), sin = Math.sin(rot);
      const proj = ([x, z]) => {
        const rx = x * cos - z * sin;
        const rz = x * sin + z * cos;
        return [cx + rx * s, cy + rz * s * 0.52];
      };
      ctx.beginPath();
      this.circuit.pts.forEach((p, idx) => {
        const [px, py] = proj(p);
        idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.strokeStyle = `rgba(244, 245, 247, ${0.28 + this.pulse * 0.25})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Car dot
      const ci = Math.floor(((this.t * 18) % this.circuit.pts.length + this.circuit.pts.length) % this.circuit.pts.length);
      const [carX, carY] = proj(this.circuit.pts[ci]);
      ctx.beginPath();
      ctx.arc(carX, carY, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = "#ff2b20";
      ctx.fill();
    }
    ctx.restore();
  }
}

class WebGLStage {
  constructor(canvas, THREE) {
    this.THREE = THREE;
    this.canvas = canvas;
    this.station = 0;
    this.reduced = reduceMotion();
    this.pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    this.velocity = 0;
    this.targetVelocity = 0;
    this.pulse = 0;
    this.pulseColor = new THREE.Color(DEFAULT_COLOR);
    this.cars = [];
    this.ghostCars = null;
    this.flagMode = "GREEN";
    this.inspectMode = false;
    this.orbit = { yaw: 0.4, pitch: 0.52, dist: 14.2, dragging: false, lastX: 0, lastY: 0 };
    this.showcase = { chapter: 0, focusPart: null, yawOff: 0, pitchOff: 0, dragging: false, lastX: 0, lastY: 0, dive: 0 };
    this.carLift = 1;
    this.circuitPts3D = [];
    this.currentCircuitId = null;

    // Lerp state — start high in orbit for a cinematic dive-in sweep on boot!
    const p0 = PRESETS[0];
    this.camPos = new THREE.Vector3(p0.pos[0] * 1.9, p0.pos[1] * 2.4 + 4.5, p0.pos[2] * 1.8);
    this.camLook = new THREE.Vector3(p0.look[0], p0.look[1], p0.look[2]);
    this.curFov = 54;
    this.curCircuitY = p0.circuitY;
    this.curCircuitRotY = p0.circuitRotY;
    this.curWave = p0.wave;
    this.curSpin = p0.spin;
    this.curRingScale = p0.ringScale;
    this.curAccent = new THREE.Color(p0.accent);
    this.targetAccent = new THREE.Color(p0.accent);

    this.initScene();
    this.buildGrid();
    this.buildOrbitalRings();
    this.buildParticles();
    this.buildAeroStreams();
    this.buildPulseWave();
    this.f1Car = buildF1Car(THREE);
    this.f1Car.root.position.set(-0.78, -1.25, 0.35);
    this.f1Car.root.rotation.y = 0.28;
    this.world.add(this.f1Car.root);
    this.horizonBackdrop = buildHorizonBackdrop(THREE);
    this.world.add(this.horizonBackdrop);
    this.projVec = new THREE.Vector3();
    this.bindEvents();
    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this.animate();
  }

  initScene() {
    const { THREE, canvas } = this;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x07080b, 0.032);

    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 140);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    this.world = new THREE.Group();
    this.scene.add(this.world);

    this.circuitRoot = new THREE.Group();
    this.circuitRoot.position.y = this.curCircuitY;
    this.world.add(this.circuitRoot);
  }

  buildGrid() {
    const { THREE } = this;
    // Clean quad wireframe grid built from explicit horizontal & vertical line segments (Orano CAD style)
    const size = 46;
    const segs = 34;
    const half = size / 2;
    const step = size / segs;

    const positions = [];
    const baseCoords = [];
    // Lines along X
    for (let iz = 0; iz <= segs; iz++) {
      const z = -half + iz * step;
      for (let ix = 0; ix < segs; ix++) {
        const x1 = -half + ix * step;
        const x2 = x1 + step;
        positions.push(x1, 0, z, x2, 0, z);
        baseCoords.push([x1, z], [x2, z]);
      }
    }
    // Lines along Z
    for (let ix = 0; ix <= segs; ix++) {
      const x = -half + ix * step;
      for (let iz = 0; iz < segs; iz++) {
        const z1 = -half + iz * step;
        const z2 = z1 + step;
        positions.push(x, 0, z1, x, 0, z2);
        baseCoords.push([x, z1], [x, z2]);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    this.gridGeo = geo;
    this.gridBase = baseCoords;
    this.gridMat = new THREE.LineBasicMaterial({ color: 0x3b4254, transparent: true, opacity: 0.28 });
    this.gridLines = new THREE.LineSegments(geo, this.gridMat);
    this.gridLines.position.y = -1.6;
    this.world.add(this.gridLines);

    // Subtle secondary crosshair axes on the floor
    const axisGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-24, -1.55, 0), new THREE.Vector3(24, -1.55, 0),
      new THREE.Vector3(0, -1.55, -24), new THREE.Vector3(0, -1.55, 24),
    ]);
    const axisMat = new THREE.LineBasicMaterial({ color: 0xe10600, transparent: true, opacity: 0.22 });
    this.axisMat = axisMat;
    this.world.add(new THREE.LineSegments(axisGeo, axisMat));
  }

  buildOrbitalRings() {
    const { THREE } = this;
    this.ringsGroup = new THREE.Group();
    this.ringsGroup.position.y = -1.1;
    this.world.add(this.ringsGroup);

    const makeRing = (radius, segments, opacity, dashed = false) => {
      const pts = [];
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = dashed
        ? new THREE.LineDashedMaterial({ color: 0x9aa1b0, dashSize: 0.45, gapSize: 0.35, transparent: true, opacity })
        : new THREE.LineBasicMaterial({ color: 0x9aa1b0, transparent: true, opacity });
      const line = new THREE.Line(geo, mat);
      if (dashed) line.computeLineDistances();
      return line;
    };

    this.ringOuter = makeRing(8.2, 96, 0.22, true);
    this.ringMid = makeRing(6.1, 80, 0.14, false);
    this.ringInner = makeRing(3.4, 64, 0.18, true);
    this.ringsGroup.add(this.ringOuter, this.ringMid, this.ringInner);

    // Compass tick marks on outer ring
    const ticks = [];
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const len = i % 3 === 0 ? 0.45 : 0.2;
      ticks.push(
        new THREE.Vector3(Math.cos(a) * 8.2, 0, Math.sin(a) * 8.2),
        new THREE.Vector3(Math.cos(a) * (8.2 + len), 0, Math.sin(a) * (8.2 + len))
      );
    }
    const tickGeo = new THREE.BufferGeometry().setFromPoints(ticks);
    this.tickMat = new THREE.LineBasicMaterial({ color: 0xe10600, transparent: true, opacity: 0.35 });
    this.ringsGroup.add(new THREE.LineSegments(tickGeo, this.tickMat));
  }

  buildParticles() {
    const { THREE } = this;
    const count = 220;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 38;
      pos[i * 3 + 1] = Math.random() * 14 - 2;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 38;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: 0x9aa1b0, size: 0.08, transparent: true, opacity: 0.45 });
    this.motes = new THREE.Points(geo, mat);
    this.world.add(this.motes);
  }

  /** Aerodynamic wind-tunnel light streaks that accelerate during station speed-warp transitions. */
  buildAeroStreams() {
    const { THREE } = this;
    const count = 44;
    const pos = new Float32Array(count * 6);
    this.aeroMeta = [];
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 34;
      const y = Math.random() * 9 - 0.5;
      const z = (Math.random() - 0.5) * 28;
      const len = 0.8 + Math.random() * 1.9;
      const spd = 2.4 + Math.random() * 4.5;
      this.aeroMeta.push({ x, y, z, len, spd });
      pos[i * 6] = x; pos[i * 6 + 1] = y; pos[i * 6 + 2] = z;
      pos[i * 6 + 3] = x - len; pos[i * 6 + 4] = y; pos[i * 6 + 5] = z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.aeroGeo = geo;
    this.aeroMat = new THREE.LineBasicMaterial({ color: 0x5ce1e6, transparent: true, opacity: 0.16 });
    this.aeroLines = new THREE.LineSegments(geo, this.aeroMat);
    this.world.add(this.aeroLines);
  }

  buildPulseWave() {
    const { THREE } = this;
    const pts = [];
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    this.pulseMat = new THREE.LineBasicMaterial({ color: DEFAULT_COLOR, transparent: true, opacity: 0 });
    this.pulseRing = new THREE.Line(geo, this.pulseMat);
    this.pulseRing.position.y = -1.2;
    this.world.add(this.pulseRing);
  }

  clearCircuit() {
    while (this.circuitRoot.children.length) {
      const obj = this.circuitRoot.children.pop();
      obj.traverse?.((child) => {
        child.geometry?.dispose?.();
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose?.());
        else child.material?.dispose?.();
      });
    }
    this.cars = [];
    this.circuitPts3D = [];
  }

  /** Builds a clean CAD-style 3D wireframe circuit with inner/outer kerbs, ribs, drop struts & telemetry cars. */
  setCircuit(circuit, teamColors = [], id = null) {
    if (id && id === this.currentCircuitId && this.circuitPts3D.length) return;
    const parsed = parseCircuitPoints(circuit);
    if (!parsed) return;
    this.currentCircuitId = id;
    this.clearCircuit();

    const { THREE } = this;
    const { pts, start } = parsed;
    const n = pts.length;
    const halfWidth = 0.24;

    // Gentle artificial elevation contour so the circuit has 3D sculptural presence
    const elev = (x, z, i) => 0.35 * Math.sin(x * 0.45 + 0.5) * Math.cos(z * 0.4) + 0.14 * Math.sin((i / n) * Math.PI * 4);

    const center = [];
    const inner = [];
    const outer = [];
    const shadow = [];

    for (let i = 0; i < n; i++) {
      const [x, z] = pts[i];
      const [px, pz] = pts[(i - 1 + n) % n];
      const [nx, nz] = pts[(i + 1) % n];
      let tx = nx - px, tz = nz - pz;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len; tz /= len;
      const normalX = -tz, normalZ = tx;
      const y = elev(x, z, i);

      center.push(new THREE.Vector3(x, y, z));
      inner.push(new THREE.Vector3(x + normalX * halfWidth, y, z + normalZ * halfWidth));
      outer.push(new THREE.Vector3(x - normalX * halfWidth, y, z - normalZ * halfWidth));
      shadow.push(new THREE.Vector3(x, -2.8, z));
    }

    this.circuitPts3D = center;
    const close = (arr) => [...arr, arr[0]];

    // 1. Primary racing centerline colored by authentic F1 Sectors: S1 Amber, S2 Crimson, S3 Cyan!
    const s1End = Math.floor(n / 3);
    const s2End = Math.floor((2 * n) / 3);
    const sectorDefs = [
      { pts: center.slice(0, s1End + 1), color: 0xffd23f },
      { pts: center.slice(s1End, s2End + 1), color: 0xff3b30 },
      { pts: [...center.slice(s2End), center[0]], color: 0x5ce1e6 },
    ];
    for (const sec of sectorDefs) {
      const geo = new THREE.BufferGeometry().setFromPoints(sec.pts);
      const mat = new THREE.LineBasicMaterial({ color: sec.color, transparent: true, opacity: 0.96 });
      this.circuitRoot.add(new THREE.Line(geo, mat));
    }

    // Sector boundary vertical laser pylons (S1/S2 & S2/S3)
    [s1End, s2End].forEach((idx, si) => {
      const pt = center[idx];
      const col = si === 0 ? 0xffd23f : 0x5ce1e6;
      const pylonGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(pt.x, -2.8, pt.z),
        new THREE.Vector3(pt.x, pt.y + 0.95, pt.z),
      ]);
      this.circuitRoot.add(new THREE.Line(pylonGeo, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.55 })));
    });

    // 2. Inner & outer track edge kerbs (blueprint wireframe look)
    const edgeMat = new THREE.LineBasicMaterial({ color: 0xaab4c8, transparent: true, opacity: 0.65 });
    this.circuitRoot.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(close(inner)), edgeMat));
    this.circuitRoot.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(close(outer)), edgeMat));

    // 3. Cross-section ribs & blueprint projection drop struts to the ground plane
    const ribs = [];
    const struts = [];
    const ribStep = Math.max(1, Math.floor(n / 48));
    const strutStep = Math.max(2, Math.floor(n / 18));
    for (let i = 0; i < n; i++) {
      if (i % ribStep === 0) ribs.push(inner[i], outer[i]);
      if (i % strutStep === 0) struts.push(center[i], shadow[i]);
    }
    this.circuitRoot.add(new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(ribs),
      new THREE.LineBasicMaterial({ color: 0x5c6475, transparent: true, opacity: 0.35 })
    ));
    this.circuitRoot.add(new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(struts),
      new THREE.LineBasicMaterial({ color: 0x454d60, transparent: true, opacity: 0.25 })
    ));

    // 4. Ground projection echo loop
    this.circuitRoot.add(new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(close(shadow)),
      new THREE.LineBasicMaterial({ color: 0xe10600, transparent: true, opacity: 0.22 })
    ));

    // 5. Start / Finish laser gantry beacon
    const sy = elev(start[0], start[1], 0);
    const sfGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(start[0], -2.8, start[1]),
      new THREE.Vector3(start[0], sy + 1.4, start[1]),
    ]);
    this.circuitRoot.add(new THREE.Line(sfGeo, new THREE.LineBasicMaterial({ color: 0xff2a20, transparent: true, opacity: 0.9 })));
    const sfDot = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.16, 0),
      new THREE.MeshBasicMaterial({ color: 0xff2a20, wireframe: true })
    );
    sfDot.position.set(start[0], sy + 1.45, start[1]);
    this.sfBeacon = sfDot;
    this.circuitRoot.add(sfDot);

    // 6. Luminous telemetry car orbs + comet trails
    const colors = teamColors.length ? teamColors.slice(0, 5) : ["#e10600", "#f4f5f7", "#28d878", "#ffd23f"];
    const trailLen = 16;
    colors.forEach((col, idx) => {
      const hex = hexToInt(col);
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(idx === 0 ? 0.14 : 0.10, 10, 10),
        new THREE.MeshBasicMaterial({ color: hex })
      );
      const halo = new THREE.Mesh(
        new THREE.RingGeometry(0.18, 0.24, 16),
        new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
      );
      halo.rotation.x = -Math.PI / 2;
      orb.add(halo);
      this.circuitRoot.add(orb);

      const trailPos = new Float32Array(trailLen * 3);
      const trailGeo = new THREE.BufferGeometry();
      trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
      const trailLine = new THREE.Line(
        trailGeo,
        new THREE.LineBasicMaterial({ color: hex, transparent: true, opacity: idx === 0 ? 0.85 : 0.5 })
      );
      this.circuitRoot.add(trailLine);

      this.cars.push({
        orb,
        trailGeo,
        trailLen,
        u: (idx / colors.length) * 0.92,
        speed: 0.085 - idx * 0.008,
      });
    });

    this.triggerPulse(DEFAULT_COLOR);
  }

  sampleTrack(u) {
    const pts = this.circuitPts3D;
    const n = pts.length;
    if (!n) return new this.THREE.Vector3();
    const wrapped = ((u % 1) + 1) % 1;
    const f = wrapped * n;
    const i0 = Math.floor(f) % n;
    const i1 = (i0 + 1) % n;
    const frac = f - Math.floor(f);
    return new this.THREE.Vector3().lerpVectors(pts[i0], pts[i1], frac);
  }

  setStation(index, dir = 1) {
    this.station = Math.max(0, Math.min(PRESETS.length - 1, index));
    const p = PRESETS[this.station];
    this.targetAccent.setHex(FLAG_COLORS[this.flagMode] && this.flagMode !== "GREEN" ? FLAG_COLORS[this.flagMode] : p.accent);
    this.targetVelocity = dir * 1.4;
    if (this.station === 0) {
      this.f1Car?.setAccentColor(0xffd23f);
    }
    this.triggerPulse(p.accent);
  }

  /** Re-tints the 3D wireframe F1 car & telemetry stage accents to a Driver or Constructor's exact team livery color. */
  setTeamLivery(cssHex) {
    const hex = hexToInt(cssHex);
    this.targetAccent.setHex(hex);
    if (this.station === 4) {
      this.f1Car?.setAccentColor(hex);
      this.f1Car?.setHighlight("livery", false);
    }
    this.triggerPulse(hex);
  }

  setFlagMode(flag = "GREEN") {
    this.flagMode = (flag || "GREEN").toUpperCase();
    document.documentElement.dataset.flag = this.flagMode;
    const col = FLAG_COLORS[this.flagMode] || PRESETS[this.station].accent;
    this.targetAccent.setHex(this.flagMode === "GREEN" ? PRESETS[this.station].accent : col);
    this.triggerPulse(col);
  }

  /** Directly positions glowing ghost telemetry cars on the 3D wireframe circuit (used by 3D Telemetry Duel / Live stream). */
  setGhostCars(ghosts) {
    if (!Array.isArray(ghosts) || !ghosts.length) {
      this.ghostCars = null;
      return;
    }
    this.ghostCars = ghosts;
  }

  clearGhostCars() {
    this.ghostCars = null;
  }

  /** Toggles unobstructed full-screen 3D Orbit Inspect mode (drag to spin, wheel to zoom). */
  setInspectMode(enabled) {
    this.inspectMode = Boolean(enabled);
    if (this.inspectMode) {
      this.orbit.yaw = this.curCircuitRotY + 0.55;
      this.orbit.pitch = 0.55;
      this.orbit.dist = 13.5;
      this.triggerPulse(0x5ce1e6);
    } else {
      this.triggerPulse(PRESETS[this.station].accent);
    }
  }

  playDiveIn() {
    if (this.reduced) return;
    const p = PRESETS[this.station];
    this.camPos.set(p.pos[0] * 1.85, p.pos[1] * 2.3 + 5, p.pos[2] * 1.85);
    this.curFov = 58;
    this.triggerPulse(0xffd23f);
  }

  setShowcaseState({ chapter, focusPart } = {}) {
    if (typeof chapter === "number") {
      this.showcase.chapter = ((chapter % SHOWCASE_CHAPTERS.length) + SHOWCASE_CHAPTERS.length) % SHOWCASE_CHAPTERS.length;
    }
    if (focusPart !== undefined) {
      this.showcase.focusPart = focusPart;
    }
    const spec = this.showcase.focusPart && SHOWCASE_FOCUS[this.showcase.focusPart]
      ? SHOWCASE_FOCUS[this.showcase.focusPart]
      : SHOWCASE_CHAPTERS[this.showcase.chapter];
    this.f1Car?.setHighlight(spec.sub, Boolean(this.showcase.focusPart));
    this.triggerPulse(0xffd23f);
  }

  resetShowcaseOrbit() {
    this.showcase.yawOff = 0;
    this.showcase.pitchOff = 0;
    this.triggerPulse(0x5ce1e6);
  }

  playCarDive() {
    this.showcase.dive = 1;
    this.targetVelocity = 2.4;
    this.triggerPulse(0xffd23f);
  }

  setVelocity(v) {
    this.targetVelocity = Math.max(-2.5, Math.min(2.5, v));
  }

  triggerPulse(color = DEFAULT_COLOR) {
    this.pulse = 1;
    this.pulseColor.setHex(hexToInt(color));
    this.pulseMat.color.copy(this.pulseColor);
  }

  bindEvents() {
    window.addEventListener("resize", () => {
      const w = window.innerWidth, h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
    });
    window.addEventListener("pointermove", (e) => {
      this.pointer.tx = (e.clientX / window.innerWidth - 0.5) * 2;
      this.pointer.ty = (e.clientY / window.innerHeight - 0.5) * 2;
      if (this.inspectMode && this.orbit.dragging) {
        const dx = e.clientX - this.orbit.lastX;
        const dy = e.clientY - this.orbit.lastY;
        this.orbit.lastX = e.clientX;
        this.orbit.lastY = e.clientY;
        this.orbit.yaw -= dx * 0.0075;
        this.orbit.pitch = Math.max(0.14, Math.min(1.42, this.orbit.pitch + dy * 0.006));
      } else if (this.station === 0 && !this.inspectMode && this.showcase.dragging) {
        const dx = e.clientX - this.showcase.lastX;
        const dy = e.clientY - this.showcase.lastY;
        this.showcase.lastX = e.clientX;
        this.showcase.lastY = e.clientY;
        this.showcase.yawOff -= dx * 0.0055;
        this.showcase.pitchOff = Math.max(-0.35, Math.min(0.65, this.showcase.pitchOff + dy * 0.004));
      }
    }, { passive: true });
    window.addEventListener("pointerdown", (e) => {
      if (e.target.closest("header, nav, button, select, input, a, .inspect-bar, .cmdk-modal, .overview-modal, .sc-enter-wrap")) return;
      if (this.inspectMode) {
        this.orbit.dragging = true;
        this.orbit.lastX = e.clientX;
        this.orbit.lastY = e.clientY;
      } else if (this.station === 0) {
        this.showcase.dragging = true;
        this.showcase.lastX = e.clientX;
        this.showcase.lastY = e.clientY;
      }
    }, { passive: true });
    window.addEventListener("pointerup", () => {
      this.orbit.dragging = false;
      this.showcase.dragging = false;
    }, { passive: true });
    window.addEventListener("wheel", (e) => {
      if (!this.inspectMode) return;
      if (e.target.closest(".inspect-bar")) return;
      e.preventDefault();
      this.orbit.dist = Math.max(6.5, Math.min(26, this.orbit.dist + e.deltaY * 0.012));
    }, { passive: false });
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (!this.reduced) this.elapsed += dt;

    const p = PRESETS[this.station];
    const damp = this.reduced ? 0.35 : 1 - Math.exp(-3.8 * dt);

    // Smooth pointer & transition velocity
    this.pointer.x += (this.pointer.tx - this.pointer.x) * damp;
    this.pointer.y += (this.pointer.ty - this.pointer.y) * damp;
    this.velocity += (this.targetVelocity - this.velocity) * damp;
    this.targetVelocity *= 0.90;

    // Interpolate camera & FOV (supports 3D Orbit Inspect mode + Showcase F1 Car hero framing!)
    const isShowcase = this.station === 0 && !this.inspectMode;
    let targetPos, targetLook, targetFov;
    if (this.inspectMode) {
      if (!this.orbit.dragging && !this.reduced) this.orbit.yaw += dt * 0.14;
      const r = this.orbit.dist;
      const cy = Math.sin(this.orbit.pitch) * r;
      const horiz = Math.cos(this.orbit.pitch) * r;
      targetPos = new this.THREE.Vector3(Math.sin(this.orbit.yaw) * horiz, cy + 1.2, Math.cos(this.orbit.yaw) * horiz);
      targetLook = new this.THREE.Vector3(0, 1.3, 0);
      targetFov = 42;
    } else if (isShowcase) {
      const spec = this.showcase.focusPart && SHOWCASE_FOCUS[this.showcase.focusPart]
        ? SHOWCASE_FOCUS[this.showcase.focusPart]
        : SHOWCASE_CHAPTERS[this.showcase.chapter];
      const basePos = new this.THREE.Vector3(...spec.pos);
      const baseLook = new this.THREE.Vector3(...spec.look);
      // Apply user drag orbit offset around the look target
      const rel = basePos.clone().sub(baseLook);
      const yaw = this.showcase.yawOff + (this.reduced ? 0 : Math.sin(this.elapsed * 0.28) * 0.045);
      const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
      const rx = rel.x * cosY - rel.z * sinY;
      const rz = rel.x * sinY + rel.z * cosY;
      rel.set(rx, Math.max(0.55, rel.y + this.showcase.pitchOff * 3.0), rz);
      // Dive-through hyper-zoom effect
      if (this.showcase.dive > 0.01) {
        rel.multiplyScalar(1 - this.showcase.dive * 0.65);
        this.showcase.dive *= Math.pow(0.08, dt);
      }
      targetPos = baseLook.clone().add(rel).add(new this.THREE.Vector3(
        this.pointer.x * 0.42,
        -this.pointer.y * 0.24,
        0
      ));
      targetLook = baseLook.clone().add(new this.THREE.Vector3(this.pointer.x * 0.14, -this.pointer.y * 0.08, 0));
      targetFov = spec.fov + this.showcase.dive * 18;
    } else {
      targetPos = new this.THREE.Vector3(
        p.pos[0] + this.pointer.x * 1.35 + this.velocity * 1.6,
        p.pos[1] - this.pointer.y * 0.85,
        p.pos[2]
      );
      targetLook = new this.THREE.Vector3(
        p.look[0] + this.pointer.x * 0.35,
        p.look[1] - this.pointer.y * 0.25,
        p.look[2]
      );
      targetFov = p.fov + Math.abs(this.velocity) * 3.5;
    }
    this.camPos.lerp(targetPos, damp);
    this.camLook.lerp(targetLook, damp);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    this.curFov += (targetFov - this.curFov) * damp;
    if (Math.abs(this.camera.fov - this.curFov) > 0.02) {
      this.camera.fov = this.curFov;
      this.camera.updateProjectionMatrix();
    }

    // Animate & position the 3D Wireframe F1 Car sculpture (front & center on Station 00, ambient livery mode on Station 04 Season!)
    const isSeasonLivery = this.station === 4 && !this.inspectMode;
    const carGoal = isShowcase ? 1 : (isSeasonLivery ? 0.62 : 0);
    this.carLift += (carGoal - this.carLift) * damp;
    if (this.f1Car) {
      this.f1Car.root.visible = this.carLift > 0.02;
      if (this.f1Car.root.visible) {
        this.f1Car.root.position.y = isSeasonLivery ? -1.45 : (-1.28 - (1 - this.carLift) * 4.5);
        this.f1Car.root.scale.setScalar(isSeasonLivery ? 1.45 : (0.88 + this.carLift * 0.28));
        if (isSeasonLivery && !this.reduced) this.f1Car.root.rotation.y += dt * 0.14;
        else if (isShowcase) this.f1Car.root.rotation.y += (0.28 - this.f1Car.root.rotation.y) * damp;
        this.f1Car.update(dt, this.elapsed, 1 + Math.abs(this.velocity) * 2.5);

        // Project the 5 3D hotspot anchors directly onto the DOM reticle overlay
        const hsWrap = document.getElementById("sc-hotspots");
        if (hsWrap) {
          const vw = window.innerWidth, vh = window.innerHeight;
          this.f1Car.root.updateMatrixWorld();
          for (const [part, localVec] of Object.entries(this.f1Car.anchors)) {
            const btn = hsWrap.querySelector(`[data-part="${part}"]`);
            if (!btn) continue;
            this.projVec.copy(localVec).applyMatrix4(this.f1Car.root.matrixWorld).project(this.camera);
            if (this.projVec.z > 1) {
              btn.style.opacity = "0";
            } else {
              const sx = (this.projVec.x * 0.5 + 0.5) * vw;
              const sy = (-this.projVec.y * 0.5 + 0.5) * vh;
              btn.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
              btn.style.opacity = "";
            }
          }
        }
      }
    }
    if (this.horizonBackdrop) {
      this.horizonBackdrop.visible = this.carLift > 0.04;
    }
    this.circuitRoot.visible = !isShowcase || this.inspectMode;

    // Accent tint & circuit orientation
    this.curAccent.lerp(this.targetAccent, damp);
    this.axisMat.color.copy(this.curAccent);
    this.tickMat.color.copy(this.curAccent);

    this.curCircuitY += (p.circuitY - this.curCircuitY) * damp;
    this.curWave += (p.wave - this.curWave) * damp;
    this.curSpin += (p.spin - this.curSpin) * damp;
    this.curRingScale += (p.ringScale - this.curRingScale) * damp;

    this.circuitRoot.position.y = this.curCircuitY + (this.reduced ? 0 : Math.sin(this.elapsed * 0.8) * 0.12);
    const baseRot = p.circuitRotY + (this.reduced ? 0 : this.elapsed * this.curSpin);
    this.curCircuitRotY += (baseRot - this.curCircuitRotY) * damp;
    this.circuitRoot.rotation.y = this.curCircuitRotY;
    this.circuitRoot.rotation.z = this.velocity * -0.05;

    if (this.sfBeacon && !this.reduced) {
      this.sfBeacon.rotation.y = this.elapsed * 1.8;
    }

    // Animate orbital rings & wind-tunnel aero streamlines
    this.ringsGroup.scale.setScalar(this.curRingScale);
    if (!this.reduced) {
      this.ringOuter.rotation.y = this.elapsed * 0.05;
      this.ringMid.rotation.y = -this.elapsed * 0.08;
      this.ringInner.rotation.y = this.elapsed * 0.14;
      this.motes.rotation.y = this.elapsed * 0.015;

      if (this.aeroGeo && this.aeroMeta) {
        const warp = 1 + Math.abs(this.velocity) * 6.5;
        const arr = this.aeroGeo.attributes.position.array;
        this.aeroMat.opacity = Math.min(0.55, 0.14 + Math.abs(this.velocity) * 0.25);
        for (let i = 0; i < this.aeroMeta.length; i++) {
          const m = this.aeroMeta[i];
          m.x += m.spd * warp * dt;
          if (m.x > 18) m.x = -18;
          const stretch = m.len * (1 + Math.abs(this.velocity) * 1.4);
          arr[i * 6] = m.x;
          arr[i * 6 + 3] = m.x - stretch;
        }
        this.aeroGeo.attributes.position.needsUpdate = true;
      }
    }

    // Live camera telemetry readout when in 3D Orbit Inspect mode
    if (this.inspectMode) {
      const coords = document.getElementById("inspect-coords");
      if (coords) {
        const az = (((this.orbit.yaw * 180) / Math.PI) % 360 + 360) % 360;
        const elDeg = (this.orbit.pitch * 180) / Math.PI;
        coords.textContent = `AZ ${String(Math.round(az)).padStart(3, "0")}° · EL ${String(Math.round(elDeg)).padStart(2, "0")}° · DIST ${this.orbit.dist.toFixed(1)}M`;
      }
    }

    // Animate topographic floor grid waves
    if (!this.reduced) {
      const arr = this.gridGeo.attributes.position.array;
      const t = this.elapsed * 0.9;
      const amp = this.curWave + this.pulse * 0.45;
      for (let i = 0; i < this.gridBase.length; i++) {
        const [x, z] = this.gridBase[i];
        const dist = Math.hypot(x, z);
        arr[i * 3 + 1] = Math.sin(x * 0.22 + t) * Math.cos(z * 0.22 - t * 0.7) * amp
          + Math.sin(dist * 0.55 - t * 2.1) * 0.16 * (0.4 + this.pulse);
      }
      this.gridGeo.attributes.position.needsUpdate = true;
    }

    // Animate telemetry cars & comet trails along the real circuit
    if (this.circuitPts3D.length && this.cars.length) {
      const paceMult = this.flagMode === "RED" ? 0
        : (this.flagMode === "SC" || this.flagMode === "VSC") ? 0.38
        : this.flagMode === "YELLOW" ? 0.65
        : 1.0;

      this.cars.forEach((car, idx) => {
        if (this.ghostCars && idx < this.ghostCars.length) {
          const g = this.ghostCars[idx];
          car.orb.visible = true;
          car.u = ((g.u % 1) + 1) % 1;
          if (g.color) {
            const cInt = hexToInt(g.color);
            car.orb.material.color.setHex(cInt);
          }
        } else if (this.ghostCars) {
          car.orb.visible = false;
        } else {
          car.orb.visible = true;
          if (!this.reduced) {
            car.u = (car.u + car.speed * paceMult * dt * (1 + Math.abs(this.velocity) * 0.8)) % 1;
          }
        }
        const pos = this.sampleTrack(car.u);
        car.orb.position.copy(pos);
        const tArr = car.trailGeo.attributes.position.array;
        for (let k = 0; k < car.trailLen; k++) {
          const tp = this.sampleTrack(car.u - k * (this.ghostCars ? 0.007 : 0.0045));
          tArr[k * 3] = tp.x;
          tArr[k * 3 + 1] = tp.y;
          tArr[k * 3 + 2] = tp.z;
        }
        car.trailGeo.attributes.position.needsUpdate = true;
      });
    }

    // Periodic amber/crimson radar pulse when under SC / VSC / RED flag
    if (!this.reduced && (this.flagMode === "SC" || this.flagMode === "VSC" || this.flagMode === "RED") && this.pulse < 0.05) {
      this.triggerPulse(FLAG_COLORS[this.flagMode]);
    }

    // Expanding radar pulse ring (kept subtle on Showcase so the F1 wireframe silhouette stays pristine)
    if (this.pulse > 0.005) {
      this.pulse *= Math.pow(0.18, dt);
      const scale = 1.5 + (1 - this.pulse) * 16;
      this.pulseRing.scale.setScalar(scale);
      this.pulseMat.opacity = this.pulse * (isShowcase ? 0.18 : 0.72);
    } else {
      this.pulseMat.opacity = 0;
    }

    this.renderer.render(this.scene, this.camera);
  }
}

let stageInstance = null;

function hasWebGL() {
  if (typeof navigator !== "undefined" && /HeadlessChrome/i.test(navigator.userAgent || "")) return false;
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2", { failIfMajorPerformanceCaveat: true })
      || probe.getContext("webgl", { failIfMajorPerformanceCaveat: true });
    if (!gl) return false;
    const renderer = String(gl.getParameter(gl.RENDERER) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    if (/swiftshader|llvmpipe|software/i.test(renderer)) return false;
    return true;
  } catch {
    return false;
  }
}

export async function initStage() {
  if (stageInstance) return stageInstance;
  const canvas = document.getElementById("stage-canvas");
  if (!canvas) return null;

  if (!hasWebGL()) {
    stageInstance = new Fallback2DStage(canvas);
    return stageInstance;
  }

  try {
    const THREE = await import("three");
    stageInstance = new WebGLStage(canvas, THREE);
  } catch {
    stageInstance = new Fallback2DStage(canvas);
  }
  return stageInstance;
}

export const stage = {
  setStation: (idx, dir = 1) => stageInstance?.setStation(idx, dir),
  setCircuit: (circuit, colors = [], id = null) => stageInstance?.setCircuit(circuit, colors, id),
  triggerPulse: (color) => stageInstance?.triggerPulse(color),
  setVelocity: (v) => stageInstance?.setVelocity(v),
  setFlagMode: (flag) => stageInstance?.setFlagMode(flag),
  setGhostCars: (ghosts) => stageInstance?.setGhostCars(ghosts),
  clearGhostCars: () => stageInstance?.clearGhostCars(),
  setInspectMode: (on) => stageInstance?.setInspectMode(on),
  playDiveIn: () => stageInstance?.playDiveIn(),
  setShowcaseState: (st) => stageInstance?.setShowcaseState(st),
  resetShowcaseOrbit: () => stageInstance?.resetShowcaseOrbit(),
  playCarDive: () => stageInstance?.playCarDive(),
  setTeamLivery: (hex) => stageInstance?.setTeamLivery(hex),
};
