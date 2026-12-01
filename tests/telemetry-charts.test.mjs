import assert from "node:assert/strict";
import test from "node:test";
import { computeDrivingStyle, computeGForce, computeLapDelta, detectCorners, linearFit, quantiles } from "../site/telemetry-charts.js";

test("quantiles computes accurate min, Q1, median, Q3, max", () => {
  const q = quantiles([80, 81, 82, 83, 84]);
  assert.equal(q.min, 80);
  assert.equal(q.q1, 81);
  assert.equal(q.med, 82);
  assert.equal(q.q3, 83);
  assert.equal(q.max, 84);
});

test("linearFit recovers positive tyre degradation slope accurately", () => {
  // 0.1s per lap degradation
  const fit = linearFit([[1, 82.1], [2, 82.2], [5, 82.5], [10, 83.0]]);
  assert.ok(Math.abs(fit.slope - 0.1) < 1e-6);
  assert.ok(Math.abs(fit.intercept - 82.0) < 1e-6);
});

test("computeLapDelta gives negative cumulative delta when Driver A is faster", () => {
  const fast = Array.from({ length: 60 }, (_, i) => ({ u: i / 59, speed: 240 }));
  const slow = Array.from({ length: 60 }, (_, i) => ({ u: i / 59, speed: 220 }));
  const delta = computeLapDelta(fast, slow, 5400, 60);
  assert.equal(delta.length, 60);
  assert.ok(delta[delta.length - 1].cum < 0);
  assert.equal(delta[0].faster, "A");
});

test("computeDrivingStyle summarizes throttle, braking, DRS, speeds and gear shifts", () => {
  const frames = [
    { u: 0, speed: 120, throttle: 100, brake: 0, gear: 3, drs: 0 },
    { u: 0.33, speed: 320, throttle: 100, brake: 0, gear: 8, drs: 12 },
    { u: 0.66, speed: 180, throttle: 0, brake: 80, gear: 4, drs: 0 },
    { u: 1, speed: 95, throttle: 40, brake: 0, gear: 3, drs: 0 },
  ];
  const st = computeDrivingStyle(frames);
  assert.equal(st.fullThrottlePct, 50);
  assert.equal(st.brakingPct, 25);
  assert.equal(st.drsPct, 25);
  assert.equal(st.topSpeed, 320);
  assert.equal(st.minSpeed, 95);
  assert.equal(st.gearShifts, 3);
});

test("computeGForce produces negative longitudinal G under heavy braking", () => {
  const frames = [
    { u: 0.2, speed: 310, throttle: 100, brake: 0 },
    { u: 0.25, speed: 220, throttle: 0, brake: 100 },
    { u: 0.3, speed: 130, throttle: 0, brake: 100 },
  ];
  const g = computeGForce(frames, 1);
  assert.ok(g.gy < -2.0);
  assert.ok(g.total > 2.0);
});

test("detectCorners finds speed valleys and compares Driver A vs Driver B apex speed", () => {
  const mkLap = (apexBonus) => Array.from({ length: 120 }, (_, i) => {
    const u = i / 119;
    const speed = 280 - 160 * Math.exp(-((u - 0.35) ** 2) / 0.002) - 140 * Math.exp(-((u - 0.72) ** 2) / 0.002) + apexBonus;
    return { u, speed };
  });
  const corners = detectCorners(mkLap(8), mkLap(0));
  assert.equal(corners.length, 2);
  assert.equal(corners[0].turn, "T1");
  assert.equal(corners[0].winner, "A");
  assert.ok(corners[0].delta >= 7);
});
