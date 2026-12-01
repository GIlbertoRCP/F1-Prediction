// Pure F1 TV-style Session Replay Engine (Race, Qualifying, Sprint, Practice).
// Decodes OpenF1 microsector codes (2051 purple, 2049 green, 2048 yellow, 2064 pit),
// progressively reveals 24 mini-sectors (S1/S2/S3) as cars lap the circuit,
// computes live gaps, sector bests, tyre compounds, weather, flags & track positions (u: 0..1).

export function decodeSegment(code) {
  if (code === 2051) return "purple";
  if (code === 2049) return "green";
  if (code === 2048) return "yellow";
  if (code === 2064) return "pit";
  return "empty";
}

/** Resamples any sector's microsector array into exactly `slots` blocks (default 8 per sector = 24 total). */
export function normalizeSegments(raw, slots = 8) {
  if (!Array.isArray(raw) || !raw.length) return Array(slots).fill("empty");
  const decoded = raw.map(decodeSegment);
  if (decoded.length === slots) return decoded;
  const out = [];
  for (let i = 0; i < slots; i++) {
    const idx = Math.min(decoded.length - 1, Math.floor((i / slots) * decoded.length));
    out.push(decoded[idx]);
  }
  return out;
}

export function fmtLapTime(sec) {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return "";
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(3).padStart(6, "0");
  return m > 0 ? `${m}:${s}` : `${sec.toFixed(3)}`;
}

export function fmtSectorTime(sec) {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return "";
  return sec.toFixed(3);
}

const COMPOUND_LETTER = {
  SOFT: "S",
  MEDIUM: "M",
  HARD: "H",
  INTERMEDIATE: "I",
  WET: "W",
};

function parseMs(iso) {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
}

/**
 * Compiles raw OpenF1 session payloads into a fast indexed timeline object for 60fps scrubbing.
 */
export function buildSessionReplay({
  session,
  drivers = [],
  laps = [],
  stints = [],
  positions = [],
  raceControl = [],
  weather = [],
}) {
  const sessionType = String(session?.session_type || session?.session_name || "Race");
  const isRaceLike = /race|sprint$/i.test(sessionType) && !/qualifying|shootout/i.test(sessionType);

  const drvMap = new Map();
  for (const d of drivers) {
    if (!d.driver_number) continue;
    drvMap.set(d.driver_number, {
      number: d.driver_number,
      code: d.name_acronym || `#${d.driver_number}`,
      fullName: (d.last_name || d.full_name || d.broadcast_name || d.name_acronym || `#${d.driver_number}`).toUpperCase(),
      team: d.team_name || "",
      color: d.team_colour ? `#${d.team_colour}` : "#9aa3b5",
      laps: [],
      stints: [],
      positions: [],
    });
  }

  let minT = Infinity;
  let maxT = -Infinity;
  let maxLapNum = 1;

  for (const l of laps) {
    const drv = drvMap.get(l.driver_number);
    if (!drv) continue;
    const startMs = parseMs(l.date_start);
    if (startMs == null) continue;
    const dur = Number(l.lap_duration) || (Number(l.duration_sector_1 || 0) + Number(l.duration_sector_2 || 0) + Number(l.duration_sector_3 || 0)) || 92;
    const endMs = startMs + dur * 1000;
    if (startMs < minT) minT = startMs;
    if (endMs > maxT) maxT = endMs;
    if (l.lap_number > maxLapNum) maxLapNum = l.lap_number;
    drv.laps.push({
      lapNumber: l.lap_number || 1,
      startMs,
      endMs,
      duration: Number(l.lap_duration) || null,
      estDuration: dur,
      s1: Number(l.duration_sector_1) || null,
      s2: Number(l.duration_sector_2) || null,
      s3: Number(l.duration_sector_3) || null,
      segs1: normalizeSegments(l.segments_sector_1, 8),
      segs2: normalizeSegments(l.segments_sector_2, 8),
      segs3: normalizeSegments(l.segments_sector_3, 8),
      isPitOut: Boolean(l.is_pit_out_lap),
    });
  }

  for (const st of stints) {
    const drv = drvMap.get(st.driver_number);
    if (!drv) continue;
    drv.stints.push({
      start: st.lap_start || 1,
      end: st.lap_end || 999,
      compound: COMPOUND_LETTER[String(st.compound || "").toUpperCase()] || "M",
    });
  }

  for (const p of positions) {
    const drv = drvMap.get(p.driver_number);
    const t = parseMs(p.date);
    if (!drv || t == null) continue;
    drv.positions.push({ t, pos: p.position });
  }

  for (const drv of drvMap.values()) {
    drv.laps.sort((a, b) => a.startMs - b.startMs);
    drv.stints.sort((a, b) => a.start - b.start);
    drv.positions.sort((a, b) => a.t - b.t);
  }

  const rcTimeline = raceControl
    .map((m) => ({
      t: parseMs(m.date),
      flag: String(m.flag || m.category || "INFO").toUpperCase(),
      message: m.message || "",
    }))
    .filter((m) => m.t != null)
    .sort((a, b) => a.t - b.t);

  const weatherTimeline = weather
    .map((w) => ({
      t: parseMs(w.date),
      airTemp: w.air_temperature,
      trackTemp: w.track_temperature,
      wind: w.wind_speed,
      humidity: w.humidity,
      pressure: w.pressure,
      rain: Boolean(w.rainfall),
    }))
    .filter((w) => w.t != null)
    .sort((a, b) => a.t - b.t);

  if (!Number.isFinite(minT) || !Number.isFinite(maxT) || maxT <= minT) {
    minT = parseMs(session?.date_start) || Date.now();
    maxT = parseMs(session?.date_end) || (minT + 3600_000);
  }

  return {
    title: `${session?.year || ""} ${(session?.location || session?.country_name || "Grand Prix").toUpperCase()} · ${(session?.session_name || sessionType).toUpperCase()}`.trim(),
    sessionName: session?.session_name || sessionType,
    isRaceLike,
    t0: minT,
    t1: maxT,
    totalLaps: maxLapNum,
    drivers: [...drvMap.values()],
    raceControl: rcTimeline,
    weather: weatherTimeline,
    source: "OPENF1",
  };
}

function findLatestBefore(arr, tMs) {
  if (!arr.length) return null;
  let lo = 0, hi = arr.length - 1, ans = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].t <= tMs) { ans = arr[mid]; lo = mid + 1; }
    else hi = mid - 1;
  }
  return ans;
}

/**
 * Evaluates the exact F1 TV timing board, progressive microsectors, sector colors,
 * weather, flags, and normalized car track positions (u: 0..1) at timestamp `tMs`.
 */
export function evaluateReplayFrame(replay, tMs) {
  const t = Math.max(replay.t0, Math.min(replay.t1, tMs));

  // Global overall bests completed up to timestamp `t` (for authentic purple microsectors & splits)
  let overallBestLap = Infinity;
  let overallS1 = Infinity, overallS2 = Infinity, overallS3 = Infinity;
  const driverStats = [];

  for (const drv of replay.drivers) {
    let bestLap = Infinity;
    let bestS1 = Infinity, bestS2 = Infinity, bestS3 = Infinity;
    let lastCompleted = null;
    let activeLap = null;

    for (const lap of drv.laps) {
      if (lap.endMs <= t) {
        lastCompleted = lap;
        if (lap.duration && !lap.isPitOut && lap.duration < bestLap) bestLap = lap.duration;
        if (lap.s1 && lap.s1 < bestS1) bestS1 = lap.s1;
        if (lap.s2 && lap.s2 < bestS2) bestS2 = lap.s2;
        if (lap.s3 && lap.s3 < bestS3) bestS3 = lap.s3;
      } else if (lap.startMs <= t && t < lap.endMs) {
        activeLap = lap;
      }
    }

    if (bestLap < overallBestLap) overallBestLap = bestLap;
    if (bestS1 < overallS1) overallS1 = bestS1;
    if (bestS2 < overallS2) overallS2 = bestS2;
    if (bestS3 < overallS3) overallS3 = bestS3;

    const posEntry = findLatestBefore(drv.positions, t);
    const curLapNum = activeLap?.lapNumber || lastCompleted?.lapNumber || 1;
    const stint = drv.stints.find((s) => curLapNum >= s.start && curLapNum <= s.end) || drv.stints[drv.stints.length - 1];

    driverStats.push({
      drv,
      bestLap: Number.isFinite(bestLap) ? bestLap : null,
      bestS1: Number.isFinite(bestS1) ? bestS1 : null,
      bestS2: Number.isFinite(bestS2) ? bestS2 : null,
      bestS3: Number.isFinite(bestS3) ? bestS3 : null,
      lastCompleted,
      activeLap,
      curLapNum,
      compound: stint?.compound || "M",
      livePos: posEntry?.pos || null,
    });
  }

  // Sort drivers: Race uses live position / laps completed; Quali & Practice sort by best lap time
  driverStats.sort((a, b) => {
    if (replay.isRaceLike) {
      if (a.livePos != null && b.livePos != null && a.livePos !== b.livePos) return a.livePos - b.livePos;
      if (a.curLapNum !== b.curLapNum) return b.curLapNum - a.curLapNum;
    }
    const la = a.bestLap ?? Infinity, lb = b.bestLap ?? Infinity;
    if (la !== lb) return la - lb;
    return (a.livePos ?? 99) - (b.livePos ?? 99);
  });

  const leaderBest = driverStats[0]?.bestLap || overallBestLap;
  const leaderLap = Math.max(1, ...driverStats.map((d) => d.curLapNum));

  const rows = driverStats.map((st, idx) => {
    const active = st.activeLap;
    const refLap = active || st.lastCompleted;
    const progress = active
      ? Math.max(0, Math.min(0.999, (t - active.startMs) / Math.max(1000, active.endMs - active.startMs)))
      : 0;

    // Progressive microsector reveal across 24 slots (8 per sector)
    const revealed = active ? Math.floor(progress * 24) : (refLap ? 24 : 0);
    const full24 = refLap
      ? [...refLap.segs1, ...refLap.segs2, ...refLap.segs3]
      : Array(24).fill("empty");
    const masked = full24.map((c, i) => (i < revealed ? c : "empty"));

    // Display sector times from active lap (once passed) or last completed lap
    const s1 = active ? (progress >= 0.33 ? active.s1 : null) : st.lastCompleted?.s1 ?? null;
    const s2 = active ? (progress >= 0.67 ? active.s2 : null) : st.lastCompleted?.s2 ?? null;
    const s3 = active ? null : st.lastCompleted?.s3 ?? null;

    const sectorColor = (val, pb, ob) => {
      if (val == null) return "";
      if (val <= ob + 0.002) return "purple";
      if (val <= pb + 0.002) return "green";
      return "yellow";
    };

    let currentText = "PIT";
    let currentColor = "pit";
    if (active) {
      if (active.isPitOut) {
        currentText = "OUT LAP";
        currentColor = "muted";
      } else {
        const elapsedSec = (t - active.startMs) / 1000;
        currentText = elapsedSec.toFixed(3);
        const latestSeg = masked[Math.max(0, revealed - 1)];
        currentColor = latestSeg === "purple" ? "purple" : latestSeg === "green" ? "green" : "yellow";
      }
    } else if (t >= replay.t1 - 500 && st.lastCompleted) {
      currentText = "FIN";
      currentColor = "muted";
    }

    let gap = "";
    if (idx > 0) {
      if (replay.isRaceLike && st.curLapNum < leaderLap) {
        const diff = leaderLap - st.curLapNum;
        gap = `+${diff} LAP${diff > 1 ? "S" : ""}`;
      } else if (st.bestLap && Number.isFinite(leaderBest)) {
        const d = Math.max(0, st.bestLap - leaderBest);
        gap = `+${d.toFixed(3)}`;
      }
    }

    return {
      pos: idx + 1,
      number: st.drv.number,
      code: st.drv.code,
      fullName: st.drv.fullName,
      color: st.drv.color,
      compound: st.compound,
      lapTime: fmtLapTime(replay.isRaceLike ? (st.lastCompleted?.duration || st.bestLap) : st.bestLap),
      gap,
      currentText,
      currentColor,
      micro: { s1: masked.slice(0, 8), s2: masked.slice(8, 16), s3: masked.slice(16, 24) },
      s1: { val: fmtSectorTime(s1), cls: sectorColor(s1, st.bestS1 ?? Infinity, overallS1) },
      s2: { val: fmtSectorTime(s2), cls: sectorColor(s2, st.bestS2 ?? Infinity, overallS2) },
      s3: { val: fmtSectorTime(s3), cls: sectorColor(s3, st.bestS3 ?? Infinity, overallS3) },
      onTrack: Boolean(active),
      trackU: active ? progress : 0,
    };
  });

  const rc = findLatestBefore(replay.raceControl, t);
  const wx = findLatestBefore(replay.weather, t) || replay.weather[0] || null;
  const flagRaw = rc?.flag || "GREEN";
  const flag = flagRaw.includes("RED") ? "RED"
    : flagRaw.includes("SAFETY") || flagRaw === "SC" ? "SC"
    : flagRaw.includes("VSC") ? "VSC"
    : flagRaw.includes("YELLOW") ? "YELLOW"
    : "GREEN";

  return {
    tMs: t,
    elapsedSec: Math.max(0, (t - replay.t0) / 1000),
    progress: (t - replay.t0) / Math.max(1, replay.t1 - replay.t0),
    lap: leaderLap,
    totalLaps: replay.totalLaps,
    flag,
    rcMessage: rc?.message || "TRACK CLEAR",
    weather: wx,
    rows,
  };
}

/**
 * Generates an authentic deterministic local microsector replay when OpenF1 is offline
 * or for pre-2023 archive races, using real race predictions/results from site/data/races/*.json.
 */
export function buildFallbackReplay(racePage, { sessionName = "Qualifying", colourFn = () => "#e10600" } = {}) {
  const isRaceLike = /race|sprint$/i.test(sessionName);
  const preds = (racePage?.predictions || []).slice(0, 20);
  const t0 = Date.UTC(2026, 10, 28, 16, 0, 0);
  const lapCount = isRaceLike ? 12 : 4;
  const baseLap = 82.4;

  const drivers = preds.map((p, idx) => {
    const col = colourFn(p.team);
    const drvLaps = [];
    let cursor = t0 + (isRaceLike ? idx * 240 : idx * 2800);
    const pace = baseLap + idx * 0.14;
    for (let l = 1; l <= lapCount; l++) {
      const jitter = Math.sin(idx * 3.1 + l * 1.7) * 0.45;
      const dur = Number((pace + jitter - (l === lapCount ? 0.5 : 0)).toFixed(3));
      const s1 = Number((dur * 0.32).toFixed(3));
      const s2 = Number((dur * 0.35).toFixed(3));
      const s3 = Number((dur - s1 - s2).toFixed(3));
      const mkSegs = (seed) => Array.from({ length: 8 }, (_, k) => {
        const v = Math.sin(idx * 2.3 + l * 4.1 + k * 1.9 + seed);
        if (idx < 3 && v > 0.72) return "purple";
        if (v > 0.05) return "green";
        return "yellow";
      });
      drvLaps.push({
        lapNumber: l,
        startMs: cursor,
        endMs: cursor + dur * 1000,
        duration: dur,
        estDuration: dur,
        s1, s2, s3,
        segs1: mkSegs(1),
        segs2: mkSegs(2),
        segs3: mkSegs(3),
        isPitOut: !isRaceLike && l === 1,
      });
      cursor += dur * 1000 + (isRaceLike ? 0 : 14000);
    }
    return {
      number: idx + 1,
      code: p.driver,
      fullName: (p.driver_id || p.driver).replace(/_/g, " ").toUpperCase(),
      team: p.team,
      color: col,
      laps: drvLaps,
      stints: [{ start: 1, end: 99, compound: isRaceLike ? (idx % 3 === 0 ? "M" : "H") : "S" }],
      positions: drvLaps.map((lp, li) => ({ t: lp.startMs, pos: Math.max(1, idx + 1 + ((li + idx) % 5 === 0 ? -1 : 0)) })),
    };
  });

  const maxT = Math.max(...drivers.flatMap((d) => d.laps.map((l) => l.endMs)), t0 + 360_000);
  return {
    title: `${racePage?.season || 2026} ${(racePage?.race || "GRAND PRIX").toUpperCase()} · ${sessionName.toUpperCase()} (LOCAL REPLAY)`,
    sessionName,
    isRaceLike,
    t0,
    t1: maxT,
    totalLaps: lapCount,
    drivers,
    raceControl: [
      { t: t0, flag: "GREEN", message: `${sessionName.toUpperCase()} SESSION GREEN LIGHT` },
      ...(isRaceLike ? [{ t: t0 + (maxT - t0) * 0.45, flag: "SC", message: "SAFETY CAR DEPLOYED — TURN 4 INCIDENT" },
                         { t: t0 + (maxT - t0) * 0.58, flag: "GREEN", message: "SAFETY CAR IN THIS LAP — TRACK CLEAR" }] : []),
      { t: maxT - 10_000, flag: "CHEQUERED", message: "CHEQUERED FLAG" },
    ],
    weather: [{ t: t0, airTemp: 23.4, trackTemp: 29.8, wind: 4.1, humidity: 58, pressure: 1014.2, rain: false }],
    source: "LOCAL",
  };
}
