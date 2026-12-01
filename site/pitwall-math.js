// Pure in-race live win-probability engine (browser & Node testable).
// Combines each driver's pre-race frozen probability with their live track position,
// laps remaining, retirements, and current track flag (GREEN / VSC / SC / RED).

const FLAG_VARIANCE = {
  GREEN: 1.0,
  YELLOW: 1.06,
  VSC: 1.18,
  SC: 1.48,   // Safety Car bunches the pack and opens strategic overtakes
  RED: 1.38,  // Red Flag allows free tyre changes + standing restart
};

/**
 * Re-prices win probabilities mid-race.
 * @param {Array<{driver_id:string, driver:string, team:string, p:number}>} baseDrivers
 * @param {{lapsRemaining:number, totalLaps:number, flag?:string, order?:string[], outSet?:Set<string>}} state
 * @returns {Array<{driver_id:string, driver:string, team:string, pos:number, preP:number, liveP:number, delta:number, out:boolean}>}
 */
export function liveWinOdds(baseDrivers, {
  lapsRemaining = 30,
  totalLaps = 57,
  flag = "GREEN",
  order = null,
  outSet = new Set(),
} = {}) {
  if (!Array.isArray(baseDrivers) || !baseDrivers.length) return [];

  const total = Math.max(1, totalLaps);
  const rem = Math.max(0, Math.min(total, lapsRemaining));
  const progress = 1 - rem / total; // 0 at lights out -> 1 at checkered flag
  const flagScale = FLAG_VARIANCE[flag] || 1.0;

  const byId = new Map(baseDrivers.map((d) => [d.driver_id, d]));
  const orderedIds = order && order.length
    ? order.filter((id) => byId.has(id)).concat(baseDrivers.map((d) => d.driver_id).filter((id) => !order.includes(id)))
    : baseDrivers.map((d) => d.driver_id);

  // Checkered flag: whoever is P1 among running cars wins (100%)
  const running = orderedIds.filter((id) => !outSet.has(id));
  if (!running.length) {
    return orderedIds.map((id, idx) => {
      const d = byId.get(id);
      return { driver_id: id, driver: d.driver, team: d.team, pos: idx + 1, preP: d.p, liveP: 0, delta: -d.p, out: true };
    });
  }

  if (rem === 0) {
    const winnerId = running[0];
    return orderedIds.map((id, idx) => {
      const d = byId.get(id);
      const out = outSet.has(id);
      const liveP = !out && id === winnerId ? 1 : 0;
      return { driver_id: id, driver: d.driver, team: d.team, pos: idx + 1, preP: d.p, liveP, delta: liveP - d.p, out };
    });
  }

  // Position penalty tightens smoothly as laps remaining shrinks; flag variance relaxes it during SC/Red Flag
  const posWeight = (0.35 + 4.8 * Math.pow(progress, 1.55)) / flagScale;
  // Base pace strength fades gradually as fewer laps remain for pace differentials to materialize
  const priorWeight = Math.max(0.18, 1 - 0.72 * Math.pow(progress, 1.25));

  const logits = [];
  let maxLogit = -Infinity;
  let runningRank = 0;

  for (const id of orderedIds) {
    const d = byId.get(id);
    if (outSet.has(id)) {
      logits.push({ id, out: true, pos: orderedIds.indexOf(id) + 1, score: -Infinity });
      continue;
    }
    runningRank++;
    const safeP = Math.max(1e-5, d.p);
    // Log-position term gives realistic decay from P1 -> P2 -> P3 -> midfield
    const posPenalty = posWeight * Math.log(runningRank);
    const score = priorWeight * Math.log(safeP) - posPenalty;
    if (score > maxLogit) maxLogit = score;
    logits.push({ id, out: false, pos: runningRank, score });
  }

  let sumExp = 0;
  const exps = logits.map((item) => {
    if (item.out) return 0;
    const e = Math.exp(item.score - maxLogit);
    sumExp += e;
    return e;
  });

  return logits.map((item, i) => {
    const d = byId.get(item.id);
    const liveP = item.out || !sumExp ? 0 : exps[i] / sumExp;
    return {
      driver_id: item.id,
      driver: d.driver,
      team: d.team,
      pos: item.out ? orderedIds.length : item.pos,
      preP: d.p,
      liveP,
      delta: liveP - d.p,
      out: item.out,
    };
  });
}

/** Synthesizes a realistic physics telemetry lap for a driver when offline or OpenF1 car_data is unavailable. */
export function synthesizeTelemetryLap(samples = 180, paceOffset = 0) {
  const frames = [];
  for (let i = 0; i < samples; i++) {
    const u = i / samples;
    // Four realistic braking/acceleration zones around a representative GP circuit
    const wave =
      Math.sin(u * Math.PI * 2) * 0.42 +
      Math.sin(u * Math.PI * 6 + 0.8) * 0.34 +
      Math.cos(u * Math.PI * 10 - 0.4) * 0.24;
    const norm = Math.max(0, Math.min(1, (wave + 1) / 2));
    const speed = Math.round(88 + norm * 238 + paceOffset * 4);
    const prevWave =
      Math.sin(((i - 1 + samples) % samples) / samples * Math.PI * 2) * 0.42 +
      Math.sin(((i - 1 + samples) % samples) / samples * Math.PI * 6 + 0.8) * 0.34 +
      Math.cos(((i - 1 + samples) % samples) / samples * Math.PI * 10 - 0.4) * 0.24;
    const accel = wave - prevWave;
    const brake = accel < -0.025 ? Math.min(100, Math.round(Math.abs(accel) * 1450)) : 0;
    const throttle = brake > 15 ? 0 : Math.min(100, Math.round(42 + norm * 58));
    const gear = Math.max(1, Math.min(8, Math.round(1 + norm * 7)));
    const rpm = Math.round(9200 + (speed % 44) * 62 + norm * 1650);
    const drs = speed > 276 && brake === 0 ? 12 : 0;
    frames.push({ u, speed, throttle, brake, gear, rpm, drs });
  }
  return frames;
}
