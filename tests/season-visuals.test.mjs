import assert from "node:assert/strict";
import test from "node:test";
import { computeBumpSeries, computeSeasonDNA, raceToCircuitId } from "../site/season-visuals.js";

const TOY_SEASON = {
  rounds: [
    { round: 1, race: "Australian Grand Prix" },
    { round: 2, race: "Qatar Grand Prix" },
    { round: 3, race: "Las Vegas Grand Prix" },
  ],
  drivers: {
    alpha: { code: "ALP", team: ["mercedes", "mercedes", "mercedes"], q: [1, 2, 1], f: [1, 1, 2], pts: [25, 25, 18], spts: [0, 0, 0] },
    beta: { code: "BET", team: ["ferrari", "ferrari", "ferrari"], q: [5, 4, 6], f: [2, 3, 1], pts: [18, 15, 25], spts: [0, 0, 0] },
    gamma: { code: "GAM", team: ["mclaren", "mclaren", "mclaren"], q: [10, 12, 11], f: [0, 12, 15], pts: [0, 0, 0], spts: [0, 0, 0] },
  },
};

test("raceToCircuitId maps Grand Prix names to circuits.json IDs", () => {
  assert.equal(raceToCircuitId("Australian Grand Prix"), "albert_park");
  assert.equal(raceToCircuitId("Qatar Grand Prix"), "losail");
  assert.equal(raceToCircuitId("Las Vegas Grand Prix"), "vegas");
  assert.equal(raceToCircuitId("Monaco Grand Prix"), "monaco");
});

test("computeSeasonDNA scores dominant driver higher on quali, race, points and reliability", () => {
  const dnaA = computeSeasonDNA(TOY_SEASON, "driver", "alpha");
  const dnaB = computeSeasonDNA(TOY_SEASON, "driver", "beta");
  const dnaC = computeSeasonDNA(TOY_SEASON, "driver", "gamma");
  assert.ok(dnaA.scores.quali > dnaB.scores.quali);
  assert.ok(dnaB.scores.racecraft > dnaA.scores.racecraft); // beta gains places from P5/P4/P6
  assert.equal(dnaA.scores.reliability, 100);
  assert.ok(dnaC.scores.reliability < 100);
  assert.equal(dnaA.scores.points, 100);
  assert.equal(dnaC.scores.points, 0);
});

test("computeBumpSeries produces round-by-round ranks for drivers and constructors", () => {
  const dSeries = computeBumpSeries(TOY_SEASON, "driver");
  assert.equal(dSeries.length, 3);
  assert.equal(dSeries[0].key, "alpha");
  assert.deepEqual(dSeries[0].ranks, [1, 1, 1]);

  const tSeries = computeBumpSeries(TOY_SEASON, "team");
  assert.equal(tSeries.length, 3);
  assert.equal(tSeries[0].key, "mercedes");
});
