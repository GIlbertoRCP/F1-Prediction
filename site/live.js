// Live GP resolver, OpenF1 latest-session telemetry enrichment, and background freshness watcher.
// All browser requests are non-blocking, CORS-safe, and gracefully degrade offline.

import { esc, toInstant } from "./ui.js";
import { openf1Fetch } from "./openf1.js";

// Maps OpenF1 circuit_short_name / location strings to our circuits.json IDs.
const CIRCUIT_ALIASES = {
  melbourne: "albert_park", "albert park": "albert_park",
  austin: "americas", cota: "americas",
  sakhir: "bahrain", bahrain: "bahrain",
  baku: "baku",
  barcelona: "catalunya", catalunya: "catalunya",
  budapest: "hungaroring", hungaroring: "hungaroring",
  imola: "imola",
  "sao paulo": "interlagos", "são paulo": "interlagos", interlagos: "interlagos",
  jeddah: "jeddah",
  lusail: "losail", losail: "losail", qatar: "losail",
  madrid: "madring", madring: "madring",
  singapore: "marina_bay", "marina bay": "marina_bay",
  miami: "miami",
  "monte carlo": "monaco", monaco: "monaco",
  monza: "monza",
  spielberg: "red_bull_ring", "red bull ring": "red_bull_ring",
  "mexico city": "rodriguez", mexico: "rodriguez",
  shanghai: "shanghai",
  silverstone: "silverstone",
  "spa-francorchamps": "spa", spa: "spa",
  suzuka: "suzuka",
  "las vegas": "vegas", vegas: "vegas",
  montreal: "villeneuve", "montréal": "villeneuve",
  "yas marina circuit": "yas_marina", "yas island": "yas_marina", "abu dhabi": "yas_marina",
  zandvoort: "zandvoort",
};

export function mapOpenF1Circuit(session) {
  if (!session) return null;
  const candidates = [session.circuit_short_name, session.location, session.country_name]
    .filter(Boolean)
    .map((s) => String(s).trim().toLowerCase());
  for (const c of candidates) {
    if (CIRCUIT_ALIASES[c]) return CIRCUIT_ALIASES[c];
    for (const [k, v] of Object.entries(CIRCUIT_ALIASES)) {
      if (c.includes(k)) return v;
    }
  }
  return null;
}

export const POST_RACE_GRACE_MS = 42 * 36e5; // ~1.75 days (1–2 days post-race before advancing to next GP)

/**
 * Picks the exact GP that should anchor the 3D background stage, HUD, and fallback maps:
 * 1. An active race-live window (race start - 30m .. +3.5h) from the season calendar
 * 2. An active GP weekend (from qualifying eve through race end)
 * 3. A 42-hour (~1.75 day) post-race grace window so Sunday/Monday visitors still see the race that just ran
 * 4. An open frozen forecast (ONLY if its race hasn't already passed the 42h post-race rollover cutoff)
 * 5. The next upcoming GP on the calendar (using client wall-clock time + 42h rollover so visitors always see what's next)
 * 6. The latest completed GP (off-season / post-finale)
 */
export function resolveActiveGP(meta, forecast, record, circuits, now = Date.now()) {
  const cal = Array.isArray(meta?.schedule) ? meta.schedule : [];
  const hasMap = (id) => Boolean(id && circuits && circuits[id]);

  // 1, 2 & 3: Check live race, active GP weekend, or 42h post-race cool-down against real wall-clock time
  for (const r of cal) {
    const raceAt = toInstant(r.date, r.time || "14:00:00Z");
    const qualiAt = toInstant(r.quali_date || r.date, r.quali_time || "14:00:00Z");
    if (!raceAt || isNaN(raceAt)) continue;
    const raceMs = raceAt.getTime();
    const weekendStart = (qualiAt && !isNaN(qualiAt) ? qualiAt.getTime() : raceMs) - 36 * 36e5;
    const raceEnd = raceMs + 3.5 * 36e5;
    const graceEnd = raceMs + POST_RACE_GRACE_MS;

    if (now >= raceMs - 30 * 60e3 && now <= raceEnd) {
      return { state: "LIVE", badge: "RACE LIVE", race: r.race, circuit: r.circuit, season: r.season, round: r.round, date: r.date, time: r.time, hasMap: hasMap(r.circuit) };
    }
    if (now >= weekendStart && now <= raceEnd) {
      return { state: "WEEKEND", badge: "GP WEEKEND", race: r.race, circuit: r.circuit, season: r.season, round: r.round, date: r.date, time: r.time, hasMap: hasMap(r.circuit) };
    }
    if (now > raceEnd && now <= graceEnd) {
      return { state: "POST_RACE", badge: "POST-RACE", race: r.race, circuit: r.circuit, season: r.season, round: r.round, date: r.date, time: r.time, hasMap: hasMap(r.circuit) };
    }
  }

  // 4: Open frozen forecast (skip if the forecasted race already passed the 42h post-race rollover!)
  if (forecast?.status === "open" && forecast.race) {
    const r = forecast.race;
    const raceAt = toInstant(r.date, r.time || "14:00:00Z");
    const expired = raceAt && !isNaN(raceAt) && now > raceAt.getTime() + POST_RACE_GRACE_MS;
    if (!expired) {
      return { state: "OPEN", badge: "FORECAST LOCKED", race: r.race, circuit: r.circuit, season: r.season, round: r.round, date: r.date, time: r.time, hasMap: hasMap(r.circuit) };
    }
  }

  // 5: Next upcoming GP once 42h have elapsed after the previous race (always shows what's next + its circuit map)
  const upcoming = cal.find((r) => {
    const raceAt = toInstant(r.date, r.time || "14:00:00Z");
    return raceAt && !isNaN(raceAt) ? now <= raceAt.getTime() + POST_RACE_GRACE_MS : r.date >= new Date(now).toISOString().slice(0, 10);
  }) || forecast?.next_race;
  if (upcoming) {
    return { state: "NEXT", badge: "NEXT UP", race: upcoming.race, circuit: upcoming.circuit, season: upcoming.season, round: upcoming.round, date: upcoming.date, time: upcoming.time, hasMap: hasMap(upcoming.circuit) };
  }

  // 6: Latest completed GP (off-season / post-finale)
  const latest = record?.latest || meta?.data_through;
  if (latest) {
    const cid = latest.circuit || meta?.data_through?.circuit || null;
    return { state: "LATEST", badge: "LATEST GP", race: latest.race, circuit: cid, season: latest.season, round: latest.round, hasMap: hasMap(cid) };
  }

  return { state: "IDLE", badge: "TELEMETRY", race: "Automata F1", circuit: null, hasMap: false };
}

async function fetchWithTimeout(url, ms = 5500) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(id);
  }
}

/**
 * Fetches latest completed session metadata, weather, race-control flag status,
 * and top-10 classification (Qualifying grid / Race order / Practice bests) from OpenF1.
 * Returns null cleanly if offline, rate-limited, or during a restricted live window.
 */
export async function fetchOpenF1Snapshot() {
  const sessions = await openf1Fetch("/sessions", { session_key: "latest" }, { ttlMs: 120_000 });
  if (!Array.isArray(sessions) || !sessions.length) return null;
  const session = sessions[sessions.length - 1];
  const key = session.session_key;
  if (!key) return null;

  const [weatherArr, rcArr, drvArr, posArr, lapArr] = await Promise.all([
    openf1Fetch("/weather", { session_key: key }, { ttlMs: 120_000 }),
    openf1Fetch("/race_control", { session_key: key }, { ttlMs: 120_000 }),
    openf1Fetch("/drivers", { session_key: key }, { ttlMs: 300_000 }),
    openf1Fetch("/position", { session_key: key }, { ttlMs: 120_000 }),
    openf1Fetch("/laps", { session_key: key }, { ttlMs: 120_000 }),
  ]);

  const weather = Array.isArray(weatherArr) && weatherArr.length ? weatherArr[weatherArr.length - 1] : null;
  const rcList = Array.isArray(rcArr) ? rcArr : [];
  const lastRC = rcList.length ? rcList[rcList.length - 1] : null;
  const flag = (lastRC?.flag || "GREEN").toUpperCase();

  // Build top-10 classification for this latest session (Qualifying / Race / Sprint / FP)
  const classification = [];
  if (Array.isArray(drvArr) && drvArr.length) {
    const drvMap = new Map();
    for (const d of drvArr) {
      if (!d.driver_number) continue;
      drvMap.set(d.driver_number, {
        number: d.driver_number,
        code: d.name_acronym || `#${d.driver_number}`,
        color: d.team_colour ? `#${d.team_colour}` : "#9aa3b5",
        team: d.team_name || "",
      });
    }
    const bestLapByDrv = new Map();
    for (const l of (Array.isArray(lapArr) ? lapArr : [])) {
      if (!l.driver_number || !l.lap_duration || l.is_pit_out_lap) continue;
      const prev = bestLapByDrv.get(l.driver_number);
      if (prev == null || l.lap_duration < prev) bestLapByDrv.set(l.driver_number, l.lap_duration);
    }
    const lastPosByDrv = new Map();
    for (const p of (Array.isArray(posArr) ? posArr : [])) {
      if (p.driver_number && p.position) lastPosByDrv.set(p.driver_number, p.position);
    }
    const isRaceLike = /race|sprint$/i.test(String(session.session_name || "")) && !/qualifying|shootout/i.test(String(session.session_name || ""));
    const entries = [...drvMap.values()].map((d) => ({
      ...d,
      pos: lastPosByDrv.get(d.number) ?? 99,
      bestLap: bestLapByDrv.get(d.number) ?? null,
    }));
    entries.sort((a, b) => {
      if (isRaceLike && a.pos !== b.pos) return a.pos - b.pos;
      if (a.bestLap != null && b.bestLap != null && a.bestLap !== b.bestLap) return a.bestLap - b.bestLap;
      return a.pos - b.pos;
    });
    const bestOverall = entries[0]?.bestLap;
    entries.slice(0, 10).forEach((e, idx) => {
      const m = e.bestLap ? Math.floor(e.bestLap / 60) : 0;
      const s = e.bestLap ? (e.bestLap % 60).toFixed(3).padStart(6, "0") : "";
      const timeStr = e.bestLap
        ? (idx === 0 || isRaceLike ? `${m}:${s}` : `+${(e.bestLap - bestOverall).toFixed(3)}`)
        : "";
      classification.push({ pos: idx + 1, code: e.code, color: e.color, team: e.team, time: timeStr });
    });
  }

  return {
    session,
    circuit: mapOpenF1Circuit(session),
    label: `${session.location || session.country_name || "GP"} · ${session.session_name || "Session"}`,
    classification,
    weather: weather ? {
      trackTemp: weather.track_temperature,
      airTemp: weather.air_temperature,
      humidity: weather.humidity,
      wind: weather.wind_speed,
      rain: Boolean(weather.rainfall),
    } : null,
    raceControl: lastRC ? {
      flag,
      message: lastRC.message || "",
      time: lastRC.date || "",
    } : null,
  };
}

/** Renders the live OpenF1 weather strip + latest Qualifying/Race top-10 classification ribbon. */
export function renderTelemetryStrip(container, snap) {
  if (!container || !snap) return;
  const w = snap.weather;
  const rc = snap.raceControl;
  const flagCls = rc?.flag?.includes("RED") ? "flag-red"
    : rc?.flag?.includes("YELLOW") || rc?.flag?.includes("SC") || rc?.flag?.includes("VSC") ? "flag-yellow"
    : "flag-green";

  const board = snap.classification?.length
    ? `<div class="tel-board">
        <div class="tel-board-head">
          <span>LATEST SESSION CLASSIFICATION · ${esc(snap.label.toUpperCase())}</span>
          <a href="#replay" class="tel-replay-link">OPEN FULL REPLAY ›</a>
        </div>
        <div class="tel-grid-strip">
          ${snap.classification.map((c) => `
            <span class="tel-chip" style="--team:${c.color}">
              <i class="tc-pos num">P${c.pos}</i>
              <i class="tc-bar"></i>
              <b class="tc-code">${esc(c.code)}</b>
              ${c.time ? `<small class="num">${esc(c.time)}</small>` : ""}
            </span>`).join("")}
        </div>
      </div>`
    : "";

  container.hidden = false;
  container.innerHTML = `
    <div class="tel-strip">
      <div class="tel-cell tel-session">
        <span class="tel-k">OPENF1 LATEST</span>
        <b class="tel-v">${esc(snap.label)}</b>
      </div>
      ${w ? `
      <div class="tel-cell">
        <span class="tel-k">TRACK / AIR</span>
        <b class="tel-v num">${w.trackTemp != null ? `${Number(w.trackTemp).toFixed(1)}°C` : "–"} / ${w.airTemp != null ? `${Number(w.airTemp).toFixed(1)}°C` : "–"}</b>
      </div>
      <div class="tel-cell">
        <span class="tel-k">WIND / HUM</span>
        <b class="tel-v num">${w.wind != null ? `${Number(w.wind).toFixed(1)} m/s` : "–"} · ${w.humidity != null ? `${Math.round(w.humidity)}%` : "–"}</b>
      </div>
      <div class="tel-cell">
        <span class="tel-k">SURFACE</span>
        <b class="tel-v ${w.rain ? "flag-yellow" : "flag-green"}">${w.rain ? "WET / RAIN" : "DRY"}</b>
      </div>` : ""}
      ${rc ? `
      <div class="tel-cell tel-rc">
        <span class="tel-k">RACE CONTROL</span>
        <b class="tel-v ${flagCls}">${esc(rc.flag)}</b>
        ${rc.message ? `<small title="${esc(rc.message)}">${esc(rc.message)}</small>` : ""}
      </div>` : ""}
    </div>
    ${board}`;
}

/**
 * Watches data/meta.json with cache-busting every 3 minutes (and on tab resume).
 * Calls onNewData(newMeta) the moment a newer GitHub Actions publish lands.
 */
export function startFreshnessWatcher(initialGeneratedAt, onNewData) {
  if (!initialGeneratedAt) return;
  let lastCheck = Date.now();
  let notified = false;

  const check = async () => {
    if (notified) return;
    lastCheck = Date.now();
    const fresh = await fetchWithTimeout(`data/meta.json?t=${lastCheck}`, 4500);
    if (fresh?.generated_at && fresh.generated_at !== initialGeneratedAt) {
      notified = true;
      onNewData(fresh);
    }
  };

  setInterval(check, 3 * 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastCheck > 2 * 60 * 1000) check();
  });
}
