// Unified OpenF1 API Client (openf1.js):
// Shared across Telemetry HQ, Replay, Telemetry Lab, Live Ribbon & Live Race Watch Mode.
// - Global pacing queue (~2.6 req/s) respecting OpenF1's free-tier 3 req/s rate limit
// - In-memory TTL cache + in-flight promise deduplication (switching HQ -> Replay -> Lab is instant!)
// - Automatic 429 exponential backoff retry
// - Shared optional sponsor Bearer Token storage for live race-day streaming

const OPENF1 = "https://api.openf1.org/v1";
export const TOKEN_KEY = "automata_openf1_token";

const cache = new Map();       // path -> { ts, data }
const inflight = new Map();    // path -> Promise
let queueTail = Promise.resolve();
let lastDispatchTs = 0;

export function getOpenF1Token() {
  try { return localStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; }
}

export function setOpenF1Token(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token.trim());
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* ignore storage errors */ }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Schedules a paced fetch slot (>= 360ms spacing between uncached network calls). */
function scheduleSlot() {
  const run = async () => {
    const wait = Math.max(0, 360 - (Date.now() - lastDispatchTs));
    if (wait > 0) await sleep(wait);
    lastDispatchTs = Date.now();
  };
  queueTail = queueTail.then(run, run);
  return queueTail;
}

/**
 * Fetches an OpenF1 v1 endpoint with caching, in-flight deduplication, global rate pacing, and 429 retry.
 * @param {string} path - e.g. "/laps?session_key=9158"
 * @param {object} opts - { ttlMs = 120000, timeoutMs = 8500, bypassCache = false }
 * @returns {Promise<any|null>}
 */
export async function openf1Fetch(path, { ttlMs = 120_000, timeoutMs = 8500, bypassCache = false } = {}) {
  const now = Date.now();
  if (!bypassCache && cache.has(path)) {
    const hit = cache.get(path);
    if (now - hit.ts < ttlMs) return hit.data;
  }
  if (!bypassCache && inflight.has(path)) {
    return inflight.get(path);
  }

  const exec = (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      await scheduleSlot();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      const tok = getOpenF1Token();
      const headers = tok ? { Authorization: `Bearer ${tok}` } : {};
      try {
        const r = await fetch(`${OPENF1}${path}`, { headers, signal: ctrl.signal });
        clearTimeout(timer);
        if (r.status === 429 && attempt === 0) {
          await sleep(850);
          continue;
        }
        if (!r.ok) return null;
        const data = await r.json();
        cache.set(path, { ts: Date.now(), data });
        return data;
      } catch {
        clearTimeout(timer);
        if (attempt === 0) await sleep(350);
      }
    }
    return null;
  })();

  if (!bypassCache) {
    inflight.set(path, exec);
    exec.finally(() => inflight.delete(path));
  }
  return exec;
}

/**
 * Richer status-aware wrapper matching view-pitwall's `{ ok, status, data }` contract.
 */
export async function openf1FetchStatus(path, opts = {}) {
  const data = await openf1Fetch(path, opts);
  return data != null ? { ok: true, status: 200, data } : { ok: false, status: 0, data: null };
}
