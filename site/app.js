// Boot: initializes the 3D wireframe stage, sensory FX, loads data, renders every view module,
// mounts the spatial chapter deck, and enriches with live OpenF1 session telemetry & freshness polling.

import { initCommandPalette } from "./cmdk.js";
import { buildLeftJumpRail, initDeck, onStationEnter, refreshDeckStations } from "./deck.js";
import { initCardGlow, initReticle, playBootSweep, sfx } from "./fx.js";
import { fetchOpenF1Snapshot, renderTelemetryStrip, resolveActiveGP, startFreshnessWatcher } from "./live.js";
import { colour } from "./names.js";
import { initStage, stage } from "./stage3d.js";
import { $, fmtDate, getJSON, getShared, store } from "./ui.js";
import { driverCards } from "./view-driver.js";
import { renderChampionship } from "./view-championship.js";
import { renderH2H } from "./view-h2h.js";
import { renderHero } from "./view-hero.js";
import { renderTelemetryHQ } from "./view-hq.js";
import { renderPicks } from "./view-picks.js";
import { renderPitWall } from "./view-pitwall.js";
import { renderRaces } from "./view-races.js";
import { renderRecord } from "./view-record.js";
import { renderReplay } from "./view-replay.js";
import { renderShowcase } from "./view-showcase.js";
import { renderSim } from "./view-sim.js";
import { renderStandings } from "./view-standings.js";

/* ---------- freshness ---------- */
const ago = (ms) => {
  const h = Math.round(ms / 36e5);
  return h < 1 ? "under an hour ago" : h < 48 ? `${h} hour${h === 1 ? "" : "s"} ago` : `${Math.round(h / 24)} days ago`;
};

function freshness(meta) {
  const at = new Date(meta.generated_at), age = Date.now() - at;
  if (isNaN(at)) return "";
  const weekend = [4, 5, 6, 0, 1].includes(new Date().getUTCDay());
  if (weekend && age > 4 * 36e5) {
    $("#forecast-body").insertAdjacentHTML("afterbegin", `<p class="stale" role="status">Last refreshed ${ago(age)}. An update is overdue, so these numbers may be behind.</p>`);
  }
  return `Updated ${ago(age)}. `;
}

/** Locks the 3D WebGL stage & top HUD pill onto the exact current/active/latest Grand Prix circuit. */
function syncHeroCircuit(meta, forecast, record, openf1Snap = null) {
  if (!store.circuits) return;
  const active = resolveActiveGP(meta, forecast, record, store.circuits);
  store.activeGP = active;
  const preds = forecast.status === "open"
    ? forecast.predictions
    : forecast.provisional?.predictions || [];
  const colors = preds.slice(0, 5).map((p) => colour(p.team));

  let circuitId = active.hasMap ? active.circuit : null;
  let pillText = `${active.badge} · ${active.race}`;

  // If OpenF1 reports an active/latest session with a known circuit and our calendar didn't match, use it
  if (!circuitId && openf1Snap?.circuit && store.circuits[openf1Snap.circuit]) {
    circuitId = openf1Snap.circuit;
    pillText = `LATEST SESSION · ${openf1Snap.label}`;
  }
  // Fallback to latest scored GP circuit before ever picking an arbitrary default
  if (!circuitId) {
    const fallbackId = record?.latest?.circuit || meta?.data_through?.circuit || Object.keys(store.circuits)[0];
    if (fallbackId && store.circuits[fallbackId]) {
      circuitId = fallbackId;
      const latestName = record?.latest?.race || meta?.data_through?.race || fallbackId.replace(/_/g, " ");
      pillText = `LATEST GP · ${latestName}`;
    }
  }

  if (circuitId && store.circuits[circuitId]) {
    stage.setCircuit(store.circuits[circuitId], colors, circuitId);
  }
  const pill = $("#hud-circuit");
  const pillWrap = $("#hud-circuit-pill");
  if (pill) pill.textContent = pillText.toUpperCase();
  if (pillWrap) pillWrap.classList.toggle("is-live", active.state === "LIVE");
}

/* ---------- boot ---------- */
(async function main() {
  initReticle();
  initCardGlow();
  const stageReady = initStage();
  let openf1Snap = null;

  try {
    const [meta, forecast, record, index] = await Promise.all([
      getJSON("data/meta.json"),
      getShared("data/forecast.json"),
      getJSON("data/track_record.json"),
      getJSON("data/races.json"),
    ]);
    store.circuits = await getJSON("data/circuits.json").catch(() => null);
    await stageReady;
    syncHeroCircuit(meta, forecast, record);
    const bootLabel = forecast.status === "open" ? forecast.race.race : (forecast.next_race?.race || "TELEMETRY STAGE");
    playBootSweep(bootLabel, () => stage.playDiveIn());

    const showcaseCtrl = renderShowcase(meta, forecast);
    renderTelemetryHQ(meta, forecast, record)
      .then(() => { const act = document.querySelector(".station.is-active"); if (act?.id === "hq") buildLeftJumpRail(act); })
      .catch((e) => console.error(e));
    await renderHero(forecast, record, meta);
    const labCtrl = await renderPitWall(forecast, record).catch((e) => { console.error(e); return null; });
    const replayCtrl = renderReplay(index, forecast);
    renderRecord(record);
    renderRaces(index, record);
    renderPicks(record);

    const champDone = renderChampionship(index, record)
      .then(() => refreshDeckStations())
      .catch((e) => console.error(e));

    const syncSimCircuit = await renderSim(index, forecast);
    renderStandings().catch((e) => { console.error(e); $("#standings-body").textContent = "Standings data is not available."; });
    renderH2H().catch((e) => { console.error(e); $("#h2h-body").textContent = "Head-to-head data is not available."; });

    // Sync active 3D circuit, Showcase, Replay & Telemetry Lab lifecycle across station transitions
    let prevStationId = null;
    onStationEnter((st) => {
      if (prevStationId === "showcase" && st.id !== "showcase") showcaseCtrl.onLeave();
      if (prevStationId === "replay" && st.id !== "replay") replayCtrl.onLeave();
      if (prevStationId === "pitwall" && st.id !== "pitwall") labCtrl?.onLeave?.();
      prevStationId = st.id;
      if (st.id === "showcase") showcaseCtrl.onEnter();
      else if (st.id === "hq" || st.id === "forecast") syncHeroCircuit(meta, forecast, record, openf1Snap);
      else if (st.id === "pitwall") { syncHeroCircuit(meta, forecast, record, openf1Snap); labCtrl?.onEnter?.(); }
      else if (st.id === "replay") replayCtrl.onEnter();
      else if (st.id === "season") {
        const col = document.getElementById("st-deepdive")?.dataset?.activeColor;
        if (col) stage.setTeamLivery(col);
      }
      else if (st.id === "sim") syncSimCircuit?.();
    });

    initDeck();
    initCommandPalette({ index });
    await champDone;
    driverCards();

    // Update HUD footer & live chain badge
    const through = meta.data_through;
    $("#foot-meta").textContent = freshness(meta) +
      `Model ${meta.model} (version ${meta.model_version}). Results through ${through ? `${through.race}, ${fmtDate(through.date)}` : "n/a"}. ` +
      `Live log: ${meta.live_log.detail}.`;

    const badge = $("#hud-chain-badge");
    if (badge) {
      const ok = meta.live_log?.chain_ok !== false;
      badge.textContent = ok ? `LOG CHAIN OK · ${meta.model_version || "V1"}` : "LOG CHAIN CHECK";
      badge.classList.toggle("warn", !ok);
    }

    // Non-blocking OpenF1 latest-session telemetry enrichment (weather + race control)
    if (!navigator.webdriver) {
      fetchOpenF1Snapshot().then((snap) => {
        if (!snap) return;
        openf1Snap = snap;
        renderTelemetryStrip($("#live-telemetry-strip"), snap);
        syncHeroCircuit(meta, forecast, record, openf1Snap);
      }).catch(() => {});
    }

    // Background freshness polling: notifies user in HUD the moment a new publish lands
    const syncBtn = $("#hud-sync-btn");
    if (syncBtn) syncBtn.onclick = () => location.reload();
    startFreshnessWatcher(meta.generated_at, () => {
      if (syncBtn) {
        syncBtn.hidden = false;
        sfx.pulse(620);
      }
    });
  } catch (err) {
    console.error(err);
    initDeck();
    $("#forecast-body").innerHTML = `<h1>Could not load the data</h1><p class="sub">The files in <code>data/</code> are missing. Run <code>python3 -m oracle.publish</code>, then serve this folder.</p>`;
  }
})();
