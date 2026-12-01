import assert from "node:assert/strict";
import test from "node:test";
import { liveWinOdds, synthesizeTelemetryLap } from "../site/pitwall-math.js";

const SAMPLE = [
  { driver_id: "ver", driver: "VER", team: "red_bull", p: 0.45 },
  { driver_id: "nor", driver: "NOR", team: "mclaren", p: 0.30 },
  { driver_id: "lec", driver: "LEC", team: "ferrari", p: 0.15 },
  { driver_id: "rus", driver: "RUS", team: "mercedes", p: 0.10 },
];

test("liveWinOdds probabilities sum to 1 and respect retirements", () => {
  const out = liveWinOdds(SAMPLE, { lapsRemaining: 25, totalLaps: 57, outSet: new Set(["ver"]) });
  const sum = out.reduce((s, r) => s + r.liveP, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
  const ver = out.find((r) => r.driver_id === "ver");
  assert.equal(ver.liveP, 0);
  assert.equal(ver.out, true);
});

test("leader win probability rises as laps remaining decreases", () => {
  const order = ["lec", "ver", "nor", "rus"]; // LEC leading mid-race
  const early = liveWinOdds(SAMPLE, { lapsRemaining: 45, totalLaps: 57, order });
  const late = liveWinOdds(SAMPLE, { lapsRemaining: 5, totalLaps: 57, order });
  const lecEarly = early.find((r) => r.driver_id === "lec").liveP;
  const lecLate = late.find((r) => r.driver_id === "lec").liveP;
  assert.ok(lecLate > lecEarly, `expected late leader odds (${lecLate}) > early (${lecEarly})`);
});

test("Safety Car compresses leader certainty compared to Green Flag", () => {
  const order = ["ver", "nor", "lec", "rus"];
  const green = liveWinOdds(SAMPLE, { lapsRemaining: 12, totalLaps: 57, flag: "GREEN", order });
  const sc = liveWinOdds(SAMPLE, { lapsRemaining: 12, totalLaps: 57, flag: "SC", order });
  assert.ok(sc[0].liveP < green[0].liveP);
});

test("checkered flag (0 laps left) awards 100% to P1 running car", () => {
  const order = ["nor", "ver", "lec", "rus"];
  const fin = liveWinOdds(SAMPLE, { lapsRemaining: 0, totalLaps: 57, order });
  assert.equal(fin.find((r) => r.driver_id === "nor").liveP, 1);
  assert.equal(fin.find((r) => r.driver_id === "ver").liveP, 0);
});

test("synthesizeTelemetryLap produces valid bounded F1 telemetry frames", () => {
  const lap = synthesizeTelemetryLap(120);
  assert.equal(lap.length, 120);
  for (const f of lap) {
    assert.ok(f.speed >= 60 && f.speed <= 360);
    assert.ok(f.gear >= 1 && f.gear <= 8);
    assert.ok(f.throttle >= 0 && f.throttle <= 100);
    assert.ok(f.brake >= 0 && f.brake <= 100);
  }
});
