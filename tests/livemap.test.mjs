import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { analyzeCircuitGeometry, computePitRejoinU, detectTrackBattles, getPitLossSec, renderTacticalMapSVG, resolveLabelCollisions } from "../site/livemap.js";

const circuits = JSON.parse(fs.readFileSync(new URL("../site/data/circuits.json", import.meta.url), "utf8"));

test("analyzeCircuitGeometry detects corners and DRS straights from real Losail circuit", () => {
  const geom = analyzeCircuitGeometry(circuits.losail);
  assert.ok(geom);
  assert.equal(geom.S, 120);
  assert.ok(geom.corners.length >= 4, "expected at least 4 corners");
  assert.ok(geom.drsZones.length >= 1, "expected at least 1 DRS straight");
  assert.ok(geom.thermalMarkup.includes("<line"));
});

test("computePitRejoinU applies shorter pit loss under Safety Car than Green Flag", () => {
  const greenU = computePitRejoinU(0.5, 90, "GREEN");
  const scU = computePitRejoinU(0.5, 90, "SC");
  // Under SC, car loses less distance so rejoinU is closer to 0.5
  assert.ok(scU > greenU);
  assert.ok(greenU >= 0 && greenU < 1);
});

test("detectTrackBattles identifies cars within <1.0s track proximity", () => {
  const cars = [
    { code: "ANT", pos: 1, trackU: 0.60, onTrack: true },
    { code: "VER", pos: 2, trackU: 0.592, onTrack: true }, // Δu = 0.008 -> battle!
    { code: "NOR", pos: 3, trackU: 0.50, onTrack: true },  // Δu = 0.092 -> clear air
  ];
  const battles = detectTrackBattles(cars);
  assert.equal(battles.length, 1);
  assert.equal(battles[0].ahead.code, "ANT");
  assert.equal(battles[0].behind.code, "VER");
});

import { resolveActiveGP } from "../site/live.js";

test("renderTacticalMapSVG outputs valid SVG across Tactical and Thermal modes", () => {
  const geom = analyzeCircuitGeometry(circuits.losail);
  const cars = [
    { code: "ANT", pos: 1, color: "#27f4d2", trackU: 0.45, onTrack: true },
    { code: "VER", pos: 2, color: "#3671c6", trackU: 0.442, onTrack: true },
  ];
  for (const mode of ["tactical", "thermal"]) {
    const svg = renderTacticalMapSVG(geom, cars, { mode, selectedCode: "ANT", showPitGhost: true });
    assert.ok(svg.includes(`lm-mode-${mode}`));
    assert.ok(svg.includes("PIT EXIT ANT"));
    assert.ok(svg.includes("lm-battle"));
  }
});

test("resolveActiveGP keeps recent race for ~1.75 days then advances to next race & map", () => {
  const meta = {
    schedule: [
      { season: 2026, round: 22, race: "Qatar Grand Prix", circuit: "losail", date: "2026-11-29", time: "16:00:00Z" },
      { season: 2026, round: 23, race: "Abu Dhabi Grand Prix", circuit: "yas_marina", date: "2026-12-06", time: "13:00:00Z" },
    ],
  };
  const openQatar = { status: "open", race: meta.schedule[0], next_race: meta.schedule[1] };

  // 20 hours after Qatar start -> still POST-RACE Qatar
  const t20h = Date.parse("2026-11-30T12:00:00Z");
  const duringGrace = resolveActiveGP(meta, openQatar, null, circuits, t20h);
  assert.equal(duringGrace.state, "POST_RACE");
  assert.equal(duringGrace.circuit, "losail");

  // 48 hours after Qatar start -> automatically rolls over to Abu Dhabi & yas_marina map!
  const t48h = Date.parse("2026-12-01T16:00:00Z");
  const afterGrace = resolveActiveGP(meta, openQatar, null, circuits, t48h);
  assert.equal(afterGrace.state, "NEXT");
  assert.equal(afterGrace.race, "Abu Dhabi Grand Prix");
  assert.equal(afterGrace.circuit, "yas_marina");
  assert.equal(afterGrace.hasMap, true);
});

test("getPitLossSec returns real circuit-calibrated pit loss (Losail > Montreal)", () => {
  assert.ok(getPitLossSec("losail", "GREEN") > getPitLossSec("villeneuve", "GREEN"));
  assert.ok(getPitLossSec("losail", "SC") < getPitLossSec("losail", "GREEN"));
});

test("resolveLabelCollisions pushes overlapping transponder tags apart", () => {
  const overlapped = [
    { lx: 100, ly: 100, w: 68, h: 26 },
    { lx: 104, ly: 102, w: 68, h: 26 },
  ];
  const res = resolveLabelCollisions(overlapped, 6, 6);
  const dx = Math.abs(res[1].lx - res[0].lx);
  const dy = Math.abs(res[1].ly - res[0].ly);
  assert.ok(dx >= 74 || dy >= 32, `expected separated labels, got dx=${dx} dy=${dy}`);
});
