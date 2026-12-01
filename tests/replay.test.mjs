import assert from "node:assert/strict";
import test from "node:test";
import { buildFallbackReplay, buildSessionReplay, decodeSegment, evaluateReplayFrame, normalizeSegments } from "../site/replay-engine.js";

test("decodeSegment maps official OpenF1 segment codes accurately", () => {
  assert.equal(decodeSegment(2051), "purple");
  assert.equal(decodeSegment(2049), "green");
  assert.equal(decodeSegment(2048), "yellow");
  assert.equal(decodeSegment(2064), "pit");
  assert.equal(decodeSegment(0), "empty");
});

test("normalizeSegments resamples any array into 8 blocks", () => {
  assert.equal(normalizeSegments([2051, 2049, 2048], 8).length, 8);
  assert.deepEqual(normalizeSegments([], 8), Array(8).fill("empty"));
});

test("evaluateReplayFrame progressively reveals microsectors and colors best sectors purple", () => {
  const t0 = Date.UTC(2026, 10, 28, 15, 0, 0);
  const replay = buildSessionReplay({
    session: { year: 2026, location: "Lusail", session_name: "Qualifying", session_type: "Qualifying" },
    drivers: [
      { driver_number: 1, name_acronym: "VER", last_name: "Verstappen", team_colour: "3671C6" },
      { driver_number: 4, name_acronym: "NOR", last_name: "Norris", team_colour: "FF8000" },
    ],
    laps: [
      {
        driver_number: 1, lap_number: 1, date_start: new Date(t0).toISOString(),
        lap_duration: 80.0, duration_sector_1: 26.0, duration_sector_2: 28.0, duration_sector_3: 26.0,
        segments_sector_1: [2051, 2051, 2051, 2051, 2051, 2051, 2051, 2051],
        segments_sector_2: [2049, 2049, 2049, 2049, 2049, 2049, 2049, 2049],
        segments_sector_3: [2048, 2048, 2048, 2048, 2048, 2048, 2048, 2048],
      },
      {
        driver_number: 4, lap_number: 1, date_start: new Date(t0).toISOString(),
        lap_duration: 80.5, duration_sector_1: 26.2, duration_sector_2: 28.1, duration_sector_3: 26.2,
        segments_sector_1: [2049, 2049, 2049, 2049, 2049, 2049, 2049, 2049],
        segments_sector_2: [2048, 2048, 2048, 2048, 2048, 2048, 2048, 2048],
        segments_sector_3: [2048, 2048, 2048, 2048, 2048, 2048, 2048, 2048],
      },
    ],
    stints: [
      { driver_number: 1, lap_start: 1, lap_end: 5, compound: "SOFT" },
      { driver_number: 4, lap_start: 1, lap_end: 5, compound: "MEDIUM" },
    ],
  });

  // Mid-lap (50%): Sector 1 revealed, Sector 3 still empty
  const mid = evaluateReplayFrame(replay, t0 + 40_000);
  const verMid = mid.rows.find((r) => r.code === "VER");
  assert.equal(verMid.micro.s1[0], "purple");
  assert.equal(verMid.micro.s3[7], "empty");
  assert.equal(verMid.compound, "S");
  assert.ok(verMid.trackU > 0.45 && verMid.trackU < 0.55);

  // End of lap: VER leads NOR by +0.500 and holds purple S1
  const end = evaluateReplayFrame(replay, t0 + 81_000);
  assert.equal(end.rows[0].code, "VER");
  assert.equal(end.rows[1].code, "NOR");
  assert.equal(end.rows[1].gap, "+0.500");
  assert.equal(end.rows[0].s1.cls, "purple");
});

test("buildFallbackReplay produces playable session from local race page", () => {
  const replay = buildFallbackReplay({
    season: 2026,
    race: "Qatar Grand Prix",
    predictions: [
      { driver: "VER", driver_id: "max_verstappen", team: "red_bull", p: 0.4 },
      { driver: "NOR", driver_id: "norris", team: "mclaren", p: 0.3 },
    ],
  }, { sessionName: "Race" });
  const frame = evaluateReplayFrame(replay, replay.t0 + 60_000);
  assert.equal(frame.rows.length, 2);
  assert.equal(frame.rows[0].micro.s1.length, 8);
});
