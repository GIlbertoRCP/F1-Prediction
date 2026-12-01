// High-Density Procedural 3D Wireframe Formula 1 Car Sculpture & Chromatic Horizon Backdrop.
// Inspired by Orano Innovation Experience architectural CAD wireframes:
// silver-white structural mesh with selectable luminous neon-yellow (#ffd23f) active subsystems,
// rotating spoked Pirelli wheels, actuating DRS rear flap, X-ray V6 Turbo Hybrid core,
// and 3D-anchored interactive reticle hotspots.

const BASE_WIRE = 0xc2cde2;
const HIGHLIGHT_WIRE = 0xffd23f;

/**
 * Connects an ordered array of cross-sectional 3D point rings into a sleek aerodynamic CAD loft wireframe
 * (both circumferential ribs and longitudinal body lines).
 */
function createLoftGeometry(THREE, rings, closedRing = true) {
  const pts = [];
  const rCount = rings.length;
  const pCount = rings[0].length;
  for (let r = 0; r < rCount; r++) {
    const ring = rings[r];
    for (let i = 0; i < pCount; i++) {
      const next = (i + 1) % pCount;
      if (!closedRing && next === 0) continue;
      pts.push(
        new THREE.Vector3(...ring[i]),
        new THREE.Vector3(...ring[next])
      );
    }
    if (r + 1 < rCount) {
      const nextRing = rings[r + 1];
      for (let i = 0; i < pCount; i++) {
        pts.push(
          new THREE.Vector3(...ring[i]),
          new THREE.Vector3(...nextRing[i])
        );
      }
    }
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

/** Creates a box-section aerodynamic profile ring at station x (car faces +X). */
function rectRing(x, yBot, yTop, halfWBot, halfWTop, chamfer = 0.06) {
  return [
    [x, yBot, -halfWBot],
    [x, yBot + chamfer, -halfWBot - chamfer * 0.4],
    [x, yTop - chamfer, -halfWTop],
    [x, yTop, -halfWTop + chamfer],
    [x, yTop, halfWTop - chamfer],
    [x, yTop - chamfer, halfWTop],
    [x, yBot + chamfer, halfWBot + chamfer * 0.4],
    [x, yBot, halfWBot],
  ];
}

/** Adds an EdgesGeometry wireframe box to a parent group. */
function addWireBox(THREE, parent, w, h, d, x, y, z, mat, rx = 0, ry = 0, rz = 0) {
  const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d));
  const seg = new THREE.LineSegments(geo, mat);
  seg.position.set(x, y, z);
  seg.rotation.set(rx, ry, rz);
  parent.add(seg);
  return seg;
}

/** Adds a detailed multi-ring spoked F1 wheel + tyre + brake rotor assembly. */
function createF1Wheel(THREE, radius, width, mat, brakeMat) {
  const grp = new THREE.Group();
  // Outer tyre carcass wireframe (high-density architectural look matching reference wheels)
  const tyreGeo = new THREE.CylinderGeometry(radius, radius, width, 24, 3, true);
  tyreGeo.rotateX(Math.PI / 2);
  const tyreWire = new THREE.LineSegments(new THREE.WireframeGeometry(tyreGeo), mat);
  grp.add(tyreWire);

  // Sidewall rings + inner alloy rim barrel
  const rimR = radius * 0.62;
  const rimGeo = new THREE.CylinderGeometry(rimR, rimR, width * 0.86, 18, 2, true);
  rimGeo.rotateX(Math.PI / 2);
  grp.add(new THREE.LineSegments(new THREE.WireframeGeometry(rimGeo), mat));

  // Sidewall concentric circles & 12 racing spokes on both faces
  const spokePts = [];
  const spokes = 12;
  for (const side of [-1, 1]) {
    const z = side * (width * 0.43);
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      const a2 = ((i + 1) / spokes) * Math.PI * 2;
      // Hub to rim spoke
      spokePts.push(
        new THREE.Vector3(Math.cos(a) * radius * 0.16, Math.sin(a) * radius * 0.16, z),
        new THREE.Vector3(Math.cos(a) * rimR, Math.sin(a) * rimR, z)
      );
      // Rim to outer tyre sidewall rib
      spokePts.push(
        new THREE.Vector3(Math.cos(a) * rimR, Math.sin(a) * rimR, z),
        new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, side * width * 0.5)
      );
      // Center lock nut ring
      spokePts.push(
        new THREE.Vector3(Math.cos(a) * radius * 0.16, Math.sin(a) * radius * 0.16, z),
        new THREE.Vector3(Math.cos(a2) * radius * 0.16, Math.sin(a2) * radius * 0.16, z)
      );
    }
  }
  grp.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(spokePts), mat));

  // Inner brake disc & caliper ring
  const discGeo = new THREE.EdgesGeometry(new THREE.CylinderGeometry(rimR * 0.72, rimR * 0.72, width * 0.18, 16));
  discGeo.rotateX(Math.PI / 2);
  grp.add(new THREE.LineSegments(discGeo, brakeMat));

  return grp;
}

/**
 * Builds the complete 3D Formula 1 CAD Wireframe Sculpture with 4 independently highlightable
 * subsystems (`cockpit`, `aero`, `power`, `tyres`), animated wheels, actuating DRS flap,
 * aerodynamic flow ribbons, and 5 world-space hotspot anchors.
 */
export function buildF1Car(THREE) {
  const root = new THREE.Group();

  const makeMat = (opacity = 0.42, color = BASE_WIRE) =>
    new THREE.LineBasicMaterial({ color, transparent: true, opacity });

  // Materials per subsystem so any subsystem can illuminate in luminous Neon Yellow (#ffd23f)
  const mats = {
    chassis: makeMat(0.34, BASE_WIRE),
    cockpit: makeMat(0.95, HIGHLIGHT_WIRE),
    aero: makeMat(0.40, BASE_WIRE),
    power: makeMat(0.40, BASE_WIRE),
    tyres: makeMat(0.40, BASE_WIRE),
    brake: makeMat(0.35, 0xff3b30),
    flow: makeMat(0.24, 0x5ce1e6),
  };

  /* ---- 1. MONOCOQUE CHASSIS, NOSE, SIDEPODS & FLOOR (chassis) ---- */
  const chassisGrp = new THREE.Group();
  root.add(chassisGrp);

  // Main nose cone → cockpit tub → engine cover loft (car points along +X, ~5.6m long scaled 1:1)
  const bodyRings = [
    rectRing(2.82, 0.15, 0.24, 0.08, 0.06, 0.02),  // Nose tip
    rectRing(2.35, 0.18, 0.34, 0.16, 0.12, 0.03),  // Front nose
    rectRing(1.65, 0.20, 0.48, 0.24, 0.20, 0.04),  // Front bulkhead
    rectRing(0.95, 0.16, 0.62, 0.34, 0.29, 0.05),  // Cockpit front
    rectRing(0.15, 0.14, 0.66, 0.38, 0.33, 0.05),  // Cockpit rear
    rectRing(-0.45, 0.16, 0.96, 0.36, 0.22, 0.05), // Roll hoop / airbox
    rectRing(-1.25, 0.18, 0.84, 0.30, 0.14, 0.04), // Engine cover mid
    rectRing(-2.05, 0.20, 0.56, 0.20, 0.08, 0.03), // Coke-bottle taper
    rectRing(-2.62, 0.24, 0.38, 0.12, 0.07, 0.02), // Gearbox / rear crash
  ];
  chassisGrp.add(new THREE.LineSegments(createLoftGeometry(THREE, bodyRings), mats.chassis));

  // Sculpted Left & Right Sidepods (modern undercut F1 silhouette)
  for (const side of [-1, 1]) {
    const podRings = [
      [
        [0.45, 0.22, side * 0.34], [0.45, 0.56, side * 0.34],
        [0.45, 0.54, side * 0.78], [0.45, 0.28, side * 0.76],
      ],
      [
        [-0.25, 0.18, side * 0.36], [-0.25, 0.60, side * 0.32],
        [-0.25, 0.50, side * 0.86], [-0.25, 0.20, side * 0.84],
      ],
      [
        [-1.05, 0.16, side * 0.32], [-1.05, 0.52, side * 0.24],
        [-1.05, 0.38, side * 0.68], [-1.05, 0.16, side * 0.66],
      ],
      [
        [-1.90, 0.18, side * 0.22], [-1.90, 0.36, side * 0.16],
        [-1.90, 0.26, side * 0.34], [-1.90, 0.18, side * 0.32],
      ],
    ];
    chassisGrp.add(new THREE.LineSegments(createLoftGeometry(THREE, podRings), mats.chassis));
  }

  // Dorsal Sharkfin
  const finPts = [
    new THREE.Vector3(-0.45, 0.96, 0), new THREE.Vector3(-1.85, 0.86, 0),
    new THREE.Vector3(-1.85, 0.86, 0), new THREE.Vector3(-2.12, 0.56, 0),
    new THREE.Vector3(-0.45, 0.96, 0), new THREE.Vector3(-1.25, 0.84, 0),
    new THREE.Vector3(-1.15, 0.91, 0), new THREE.Vector3(-1.15, 0.62, 0),
    new THREE.Vector3(-1.55, 0.88, 0), new THREE.Vector3(-1.55, 0.55, 0),
  ];
  chassisGrp.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(finPts), mats.chassis));

  /* ---- 2. COCKPIT, HALO, T-CAM & SENSOR ARRAY (cockpit subsystem) ---- */
  const cockpitGrp = new THREE.Group();
  root.add(cockpitGrp);

  // Curved 3D Halo titanium hoop
  const haloCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, 0.72, -0.32),
    new THREE.Vector3(0.22, 0.84, -0.30),
    new THREE.Vector3(0.68, 0.79, -0.18),
    new THREE.Vector3(0.86, 0.73, 0.0),
    new THREE.Vector3(0.68, 0.79, 0.18),
    new THREE.Vector3(0.22, 0.84, 0.30),
    new THREE.Vector3(-0.22, 0.72, 0.32),
  ]);
  const haloGeo = new THREE.TubeGeometry(haloCurve, 26, 0.038, 6, false);
  cockpitGrp.add(new THREE.LineSegments(new THREE.WireframeGeometry(haloGeo), mats.cockpit));

  // Front central halo pillar
  const pillarCurve = new THREE.LineCurve3(
    new THREE.Vector3(0.86, 0.73, 0),
    new THREE.Vector3(0.92, 0.58, 0)
  );
  cockpitGrp.add(new THREE.LineSegments(
    new THREE.WireframeGeometry(new THREE.TubeGeometry(pillarCurve, 4, 0.032, 6, false)),
    mats.cockpit
  ));

  // Roll hoop airbox intake + T-Cam broadcast telemetry pod (iconic high focal silhouette!)
  const airboxGeo = new THREE.EdgesGeometry(new THREE.CylinderGeometry(0.14, 0.18, 0.28, 8));
  airboxGeo.rotateZ(Math.PI / 2);
  const airbox = new THREE.LineSegments(airboxGeo, mats.cockpit);
  airbox.position.set(-0.38, 0.98, 0);
  cockpitGrp.add(airbox);

  // T-Cam mast & dual telemetry wings
  addWireBox(THREE, cockpitGrp, 0.12, 0.22, 0.06, -0.40, 1.18, 0, mats.cockpit);
  addWireBox(THREE, cockpitGrp, 0.08, 0.04, 0.44, -0.40, 1.29, 0, mats.cockpit);

  // Driver helmet & steering telemetry display inside cockpit
  const helmetGeo = new THREE.WireframeGeometry(new THREE.SphereGeometry(0.16, 10, 8));
  const helmet = new THREE.LineSegments(helmetGeo, mats.cockpit);
  helmet.position.set(0.08, 0.68, 0);
  cockpitGrp.add(helmet);
  addWireBox(THREE, cockpitGrp, 0.04, 0.14, 0.26, 0.54, 0.60, 0, mats.cockpit, 0, 0, -0.35);

  // Nose pitot sensor mast
  const pitotPts = [
    new THREE.Vector3(1.52, 0.49, 0), new THREE.Vector3(1.52, 0.64, 0),
    new THREE.Vector3(1.46, 0.64, 0), new THREE.Vector3(1.64, 0.64, 0),
    new THREE.Vector3(1.52, 0.60, -0.10), new THREE.Vector3(1.52, 0.60, 0.10),
  ];
  cockpitGrp.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pitotPts), mats.cockpit));

  /* ---- 3. AERO & ACTUATING DRS PACKAGE (aero subsystem) ---- */
  const aeroGrp = new THREE.Group();
  root.add(aeroGrp);

  // Multi-element Swept Front Wing (3 stacked cascade planes + endplates)
  for (let el = 0; el < 3; el++) {
    const xOff = 2.66 - el * 0.16;
    const yOff = 0.08 + el * 0.055;
    const wSpan = 1.98 - el * 0.06;
    addWireBox(THREE, aeroGrp, 0.18, 0.025, wSpan, xOff, yOff, 0, mats.aero, 0, 0, 0.14 + el * 0.08);
  }
  for (const side of [-1, 1]) {
    // Sculpted front wing endplates
    addWireBox(THREE, aeroGrp, 0.56, 0.28, 0.03, 2.52, 0.20, side * 1.00, mats.aero);
    // Front wing nose pylons
    addWireBox(THREE, aeroGrp, 0.28, 0.14, 0.025, 2.56, 0.18, side * 0.14, mats.aero);
    // Full-length Venturi floor edge wing & bargeboard fences
    addWireBox(THREE, aeroGrp, 2.68, 0.04, 0.24, -0.42, 0.07, side * 0.78, mats.aero);
    addWireBox(THREE, aeroGrp, 0.42, 0.18, 0.02, 0.78, 0.16, side * 0.76, mats.aero, 0, side * 0.22, 0);
  }
  // Underfloor Venturi strakes & rear diffuser
  addWireBox(THREE, aeroGrp, 2.75, 0.03, 1.48, -0.45, 0.06, 0, mats.aero);
  addWireBox(THREE, aeroGrp, 0.55, 0.22, 1.12, -2.42, 0.17, 0, mats.aero, 0, 0, -0.24);

  // Rear Wing Assembly + Hinged Actuating DRS Flap
  for (const side of [-1, 1]) {
    addWireBox(THREE, aeroGrp, 0.54, 0.62, 0.03, -2.52, 0.68, side * 0.54, mats.aero);
  }
  // Swan-neck central pylon + lower beam wing + mainplane
  addWireBox(THREE, aeroGrp, 0.32, 0.44, 0.03, -2.42, 0.56, 0, mats.aero);
  addWireBox(THREE, aeroGrp, 0.24, 0.03, 0.96, -2.56, 0.40, 0, mats.aero, 0, 0, -0.22);
  addWireBox(THREE, aeroGrp, 0.30, 0.04, 1.06, -2.48, 0.78, 0, mats.aero, 0, 0, -0.18);

  // Pivoting DRS Upper Flap (rotates open/closed smoothly in animate!)
  const drsPivot = new THREE.Group();
  drsPivot.position.set(-2.62, 0.92, 0);
  addWireBox(THREE, drsPivot, 0.24, 0.03, 1.04, 0.10, 0.02, 0, mats.aero, 0, 0, -0.42);
  aeroGrp.add(drsPivot);

  /* ---- 4. X-RAY V6 TURBO HYBRID POWER UNIT CORE (power subsystem) ---- */
  const powerGrp = new THREE.Group();
  root.add(powerGrp);

  // 1.6L V6 Engine Block + Twin Cylinder Banks inside transparent engine cover
  addWireBox(THREE, powerGrp, 0.76, 0.34, 0.30, -0.96, 0.40, 0, mats.power);
  for (const side of [-1, 1]) {
    addWireBox(THREE, powerGrp, 0.68, 0.18, 0.16, -0.96, 0.52, side * 0.18, mats.power, side * 0.45, 0, 0);
    // Exhaust header collectors
    const exhCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.72, 0.48, side * 0.24),
      new THREE.Vector3(-1.12, 0.42, side * 0.28),
      new THREE.Vector3(-1.48, 0.46, side * 0.12),
      new THREE.Vector3(-1.68, 0.48, 0),
    ]);
    powerGrp.add(new THREE.LineSegments(
      new THREE.WireframeGeometry(new THREE.TubeGeometry(exhCurve, 12, 0.032, 5, false)),
      mats.power
    ));
    // Sidepod radiator heat-exchanger cores
    addWireBox(THREE, powerGrp, 0.92, 0.26, 0.22, -0.35, 0.38, side * 0.56, mats.power, 0, side * -0.18, 0.24);
  }
  // Turbocharger turbine snail + MGU-H/MGU-K cylindrical rotor
  const turboGeo = new THREE.WireframeGeometry(new THREE.CylinderGeometry(0.13, 0.13, 0.46, 12, 2));
  turboGeo.rotateZ(Math.PI / 2);
  const turboMesh = new THREE.LineSegments(turboGeo, mats.power);
  turboMesh.position.set(-1.54, 0.48, 0);
  powerGrp.add(turboMesh);

  // Energy Store (ES) Battery Pack beneath cockpit/fuel cell
  addWireBox(THREE, powerGrp, 0.68, 0.14, 0.38, -0.22, 0.22, 0, mats.power);

  /* ---- 5. 4 PIRELLI SLICK WHEELS & DOUBLE-WISHBONE SUSPENSION (tyres subsystem) ---- */
  const tyresGrp = new THREE.Group();
  root.add(tyresGrp);

  const wheelSpecs = [
    { x: 1.82, y: 0.36, z: 0.96, r: 0.36, w: 0.32 },   // Front Left
    { x: 1.82, y: 0.36, z: -0.96, r: 0.36, w: 0.32 },  // Front Right
    { x: -1.78, y: 0.38, z: 0.98, r: 0.38, w: 0.42 },  // Rear Left
    { x: -1.78, y: 0.38, z: -0.98, r: 0.38, w: 0.42 }, // Rear Right
  ];
  const wheels = [];
  const suspPts = [];

  for (const ws of wheelSpecs) {
    const wheel = createF1Wheel(THREE, ws.r, ws.w, mats.tyres, mats.brake);
    wheel.position.set(ws.x, ws.y, ws.z);
    tyresGrp.add(wheel);
    wheels.push(wheel);

    // Double wishbone arms + pushrod connecting wheel upright to chassis
    const sign = Math.sign(ws.z);
    const inZ = sign * 0.24;
    const outZ = ws.z - sign * (ws.w * 0.46);
    // Upper A-arm
    suspPts.push(
      new THREE.Vector3(ws.x + 0.22, ws.y + 0.12, inZ), new THREE.Vector3(ws.x, ws.y + 0.10, outZ),
      new THREE.Vector3(ws.x - 0.24, ws.y + 0.12, inZ), new THREE.Vector3(ws.x, ws.y + 0.10, outZ),
      // Lower A-arm
      new THREE.Vector3(ws.x + 0.24, ws.y - 0.14, inZ), new THREE.Vector3(ws.x, ws.y - 0.11, outZ),
      new THREE.Vector3(ws.x - 0.24, ws.y - 0.14, inZ), new THREE.Vector3(ws.x, ws.y - 0.11, outZ),
      // Pushrod diagonal
      new THREE.Vector3(ws.x - 0.04, ws.y + 0.22, inZ), new THREE.Vector3(ws.x, ws.y - 0.10, outZ)
    );
  }
  tyresGrp.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(suspPts), mats.tyres));

  /* ---- 6. AERODYNAMIC WIND-TUNNEL STREAMLINES OVER THE CHASSIS ---- */
  const flowLines = [];
  const flowTracks = [
    [[3.6, 0.16, 0.0], [2.4, 0.32, 0.0], [0.85, 0.88, 0.0], [-0.4, 1.36, 0.0], [-2.5, 1.18, 0.0], [-3.8, 1.28, 0.0]],
    [[3.6, 0.18, 0.45], [2.3, 0.42, 0.46], [0.5, 0.72, 0.56], [-0.9, 0.64, 0.52], [-2.5, 0.96, 0.46], [-3.8, 1.12, 0.52]],
    [[3.6, 0.18, -0.45], [2.3, 0.42, -0.46], [0.5, 0.72, -0.56], [-0.9, 0.64, -0.52], [-2.5, 0.96, -0.46], [-3.8, 1.12, -0.52]],
    [[3.5, 0.12, 0.85], [1.9, 0.74, 0.96], [0.2, 0.52, 0.94], [-1.7, 0.78, 0.98], [-3.6, 0.62, 0.95]],
    [[3.5, 0.12, -0.85], [1.9, 0.74, -0.96], [0.2, 0.52, -0.94], [-1.7, 0.78, -0.98], [-3.6, 0.62, -0.95]],
  ];
  for (const pts of flowTracks) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(48));
    const mat = new THREE.LineDashedMaterial({
      color: 0x5ce1e6,
      dashSize: 0.45,
      gapSize: 0.38,
      transparent: true,
      opacity: 0.24,
    });
    const line = new THREE.Line(geo, mat);
    line.computeLineDistances();
    root.add(line);
    flowLines.push(line);
  }

  /* ---- 7. 5 WORLD-SPACE INTERACTIVE HOTSPOT ANCHORS ---- */
  const anchors = {
    cockpit: new THREE.Vector3(-0.18, 1.05, 0.18),
    front_wing: new THREE.Vector3(2.58, 0.26, 0.56),
    rear_wing: new THREE.Vector3(-2.52, 0.92, -0.22),
    power_unit: new THREE.Vector3(-1.05, 0.54, 0.26),
    front_tyre: new THREE.Vector3(1.82, 0.48, 0.98),
  };

  // Smooth highlight state controller
  const targets = {
    chassis: { color: new THREE.Color(BASE_WIRE), opacity: 0.34 },
    cockpit: { color: new THREE.Color(HIGHLIGHT_WIRE), opacity: 0.96 },
    aero: { color: new THREE.Color(BASE_WIRE), opacity: 0.38 },
    power: { color: new THREE.Color(BASE_WIRE), opacity: 0.38 },
    tyres: { color: new THREE.Color(BASE_WIRE), opacity: 0.38 },
  };
  let activeSubsystem = "cockpit";
  let accentHex = HIGHLIGHT_WIRE;
  let drsOpenTarget = 0;

  function setAccentColor(hex = HIGHLIGHT_WIRE) {
    accentHex = typeof hex === "number" ? hex : HIGHLIGHT_WIRE;
    setHighlight(activeSubsystem, false);
  }

  function setHighlight(sub, zoomed = false) {
    activeSubsystem = sub || "cockpit";
    const dim = zoomed ? 0.18 : 0.34;
    for (const k of ["chassis", "cockpit", "aero", "power", "tyres"]) {
      const lit = activeSubsystem === "full" || activeSubsystem === "livery" || k === activeSubsystem;
      targets[k].color.setHex(lit ? accentHex : BASE_WIRE);
      targets[k].opacity = activeSubsystem === "livery"
        ? (k === "chassis" ? 0.55 : 0.85)
        : (lit ? 0.96 : (k === "chassis" ? dim * 0.9 : dim));
    }
    drsOpenTarget = activeSubsystem === "aero" || activeSubsystem === "full" ? 1 : 0;
  }

  let drsAngle = 0;
  function update(dt, elapsed, speedMult = 1) {
    const damp = 1 - Math.exp(-5.5 * dt);
    for (const k of ["chassis", "cockpit", "aero", "power", "tyres"]) {
      mats[k].color.lerp(targets[k].color, damp);
      mats[k].opacity += (targets[k].opacity - mats[k].opacity) * damp;
    }
    // Spin all 4 Pirelli slick wheels
    const wSpin = dt * 3.4 * speedMult;
    for (const w of wheels) w.rotation.z -= wSpin;

    // Smoothly actuate DRS flap open/closed
    const drsGoal = drsOpenTarget ? 0.42 : (Math.sin(elapsed * 0.9) > 0.72 ? 0.32 : 0);
    drsAngle += (drsGoal - drsAngle) * damp;
    drsPivot.rotation.z = drsAngle;

    // Rotate internal V6 turbocharger core
    turboMesh.rotation.x += dt * 4.5;
  }

  return { root, anchors, setHighlight, setAccentColor, update, mats, flowLines };
}

/**
 * Builds the Orano-style architectural wireframe horizon backdrop:
 * undulating mountain/terrain ridge + distant pit-wall gantry towers & paddock silos,
 * accented with a subtle twin-pass cyan/crimson chromatic edge split.
 */
export function buildHorizonBackdrop(THREE) {
  const group = new THREE.Group();

  // 1. Distant wireframe mountain & circuit ridge band along the far horizon (z = -18..-26)
  const ridgePts = [];
  const ridgeRedPts = [];
  const ridgeCyanPts = [];
  const cols = 44, rows = 6;
  const xSpan = 56, zStart = -15, zStep = -2.2;

  const hAt = (x, z) => {
    const d = Math.abs(x) * 0.04;
    return (
      Math.max(0, Math.sin(x * 0.16 + 0.9) * 1.45 + Math.cos(x * 0.34 - z * 0.2) * 0.85 + 0.9) *
      (0.55 + Math.min(1.2, d))
    ) - 1.5;
  };

  for (let r = 0; r < rows; r++) {
    const z = zStart + r * zStep;
    for (let c = 0; c < cols; c++) {
      const x1 = -xSpan / 2 + (c / cols) * xSpan;
      const x2 = -xSpan / 2 + ((c + 1) / cols) * xSpan;
      const y1 = hAt(x1, z), y2 = hAt(x2, z);
      ridgePts.push(new THREE.Vector3(x1, y1, z), new THREE.Vector3(x2, y2, z));
      if (r === 1 || r === 3) {
        ridgeRedPts.push(new THREE.Vector3(x1 + 0.14, y1, z), new THREE.Vector3(x2 + 0.14, y2, z));
        ridgeCyanPts.push(new THREE.Vector3(x1 - 0.14, y1, z), new THREE.Vector3(x2 - 0.14, y2, z));
      }
      if (r + 1 < rows) {
        const zn = z + zStep;
        ridgePts.push(new THREE.Vector3(x1, y1, z), new THREE.Vector3(x1, hAt(x1, zn), zn));
      }
    }
  }

  group.add(new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(ridgePts),
    new THREE.LineBasicMaterial({ color: 0x8a99b8, transparent: true, opacity: 0.34 })
  ));
  group.add(new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(ridgeRedPts),
    new THREE.LineBasicMaterial({ color: 0xe10600, transparent: true, opacity: 0.22 })
  ));
  group.add(new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(ridgeCyanPts),
    new THREE.LineBasicMaterial({ color: 0x5ce1e6, transparent: true, opacity: 0.22 })
  ));

  // 2. Distant Architectural Wireframe Circuit Gantry, Timing Tower & Paddock Silos
  const archMat = new THREE.LineBasicMaterial({ color: 0x9aa8c7, transparent: true, opacity: 0.28 });
  const archRed = new THREE.LineBasicMaterial({ color: 0xe10600, transparent: true, opacity: 0.20 });
  const archCyan = new THREE.LineBasicMaterial({ color: 0x5ce1e6, transparent: true, opacity: 0.20 });

  const addChromaticStruct = (geo, x, y, z) => {
    const base = new THREE.LineSegments(geo, archMat);
    base.position.set(x, y, z);
    const rCopy = new THREE.LineSegments(geo, archRed);
    rCopy.position.set(x + 0.14, y, z);
    const cCopy = new THREE.LineSegments(geo, archCyan);
    cCopy.position.set(x - 0.14, y, z);
    group.add(base, rCopy, cCopy);
  };

  // Left observation / race-control lattice tower (mirrors Screenshot 1 silhouette!)
  const towerGeo = new THREE.WireframeGeometry(new THREE.CylinderGeometry(0.95, 1.35, 5.6, 8, 5));
  addChromaticStruct(towerGeo, -10.5, 0.8, -14.5);
  const domeGeo = new THREE.WireframeGeometry(new THREE.SphereGeometry(1.05, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55));
  addChromaticStruct(domeGeo, -10.5, 3.6, -14.5);

  // Right twin telemetry/wind-tunnel silos & paddock garage trusses
  const siloGeo = new THREE.WireframeGeometry(new THREE.CylinderGeometry(0.72, 0.72, 4.8, 12, 4));
  addChromaticStruct(siloGeo, 4.6, 0.6, -14.8);
  addChromaticStruct(siloGeo, 6.4, 0.6, -14.8);
  const pitGeo = new THREE.WireframeGeometry(new THREE.BoxGeometry(7.2, 1.7, 2.2, 6, 2, 2));
  addChromaticStruct(pitGeo, 10.6, -0.9, -13.8);

  return group;
}
