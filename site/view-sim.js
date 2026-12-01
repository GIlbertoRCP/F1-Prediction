// 06 · Monte Carlo Race Simulator Command Deck:
// Instant chaos scenario presets (Reverse Top 10, P1 Engine DNF, Turn 1 Front-Row Crash, Shuffle Top 6),
// Top-3 Projected Podium radial SVG probability gauges, Constructor Expected Points & Win-Share matrix,
// interactive Finish-Position Probability Distribution bar inspector, FLIP row physics & 50k Hold Stress Run.

import { exportSimCardPNG } from "./export-card.js";
import { bindLongPress, capturePositions, playFlip, sfx } from "./fx.js";
import { colour, teamName } from "./names.js";
import { simulate, summarize, utilities } from "./sim.js";
import { stage } from "./stage3d.js";
import { $, esc, getJSON, more, pageCache, pct, store } from "./ui.js";

const F1_POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

function expectedPoints(dist) {
  let s = 0;
  for (let i = 0; i < F1_POINTS.length && i < dist.length; i++) s += dist[i] * F1_POINTS[i];
  return s;
}

function renderRadialCard(rank, r, p, isEdited) {
  const col = colour(p.team);
  const C = 175.9; // 2 * PI * 28
  const off = (C * (1 - Math.min(1, r.win))).toFixed(1);
  const dPts = (r.win - p.p) * 100;
  const swing = isEdited && Math.abs(dPts) >= 0.2
    ? `<span class="sim-swing num ${dPts > 0 ? "up" : "down"}">${dPts > 0 ? "+" : ""}${dPts.toFixed(1)} pts</span>`
    : `<span class="sim-swing num">GRID P${p.grid}</span>`;
  return `
    <div class="sim-pod-card" style="--team:${col}">
      <div class="sim-pod-top">
        <span class="sim-pod-rk num">PROJ P${rank}</span>
        ${swing}
      </div>
      <div class="sim-pod-body">
        <div class="sim-ring-box">
          <svg viewBox="0 0 68 68" aria-hidden="true">
            <circle cx="34" cy="34" r="28" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="5"/>
            <circle cx="34" cy="34" r="28" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round"
              stroke-dasharray="${C}" stroke-dashoffset="${off}" transform="rotate(-90 34 34)"/>
          </svg>
          <b class="num">${pct(r.win)}</b>
        </div>
        <div class="sim-pod-meta">
          <strong>${esc(p.driver)}</strong>
          <small>${esc(teamName(p.team))}</small>
          <span class="num">PODIUM ${pct(r.podium)} · AVG P${r.avg ? r.avg.toFixed(1) : "–"}</span>
        </div>
      </div>
    </div>`;
}

function renderDistInspector(r, p) {
  if (!r || !p) return "";
  const col = colour(p.team);
  const bins = r.dist.slice(0, 16);
  const maxQ = Math.max(0.05, ...bins);
  const expPts = expectedPoints(r.dist);
  return `
    <div class="sim-dist-card" style="--team:${col}">
      <div class="pw-subhead">
        <span>MONTE CARLO FINISH DISTRIBUTION · ${esc(p.driver)} (${esc(teamName(p.team))})</span>
        <span class="num">WIN ${pct(r.win)} · PODIUM ${pct(r.podium)} · EXP ${expPts.toFixed(1)} PTS</span>
      </div>
      <div class="sim-dist-bars">
        ${bins.map((q, i) => {
          const h = Math.max(4, (q / maxQ) * 100);
          return `<div class="sim-db-col" title="P${i + 1}: ${(q * 100).toFixed(1)}%">
            <span class="sim-db-val num">${q >= 0.01 ? `${Math.round(q * 100)}%` : ""}</span>
            <span class="sim-db-track"><i style="height:${h.toFixed(1)}%;background:${i === 0 ? "#ffd23f" : i < 3 ? col : i < 10 ? "var(--cyan)" : "rgba(255,255,255,0.22)"}"></i></span>
            <span class="sim-db-lbl num">P${i + 1}</span>
          </div>`;
        }).join("")}
      </div>
    </div>`;
}

/* ---------- race simulator ---------- */
export async function renderSim(index, forecast) {
  const el = $("#sim-body");
  const open = forecast.status === "open" ? `${forecast.race.season}-${forecast.race.round}` : null;
  const keys = (open && !index.some((r) => r.key === open) ? [{ key: open, race: forecast.race.race, season: forecast.race.season }] : []).concat(index);
  el.innerHTML = `
    <p class="fine">Run instant chaos scenarios, edit starting grid slots, or knock drivers out — 10,000 to 50,000 races re-simulate live in your browser.</p>
    <div class="simbar">
      <label class="select">Race <select id="sim-race">${keys.map((r) => `<option value="${r.key}">${esc(r.season)} ${esc(r.race)}${r.key === open ? " (open forecast)" : ""}</option>`).join("")}</select></label>
      <label class="select">Simulated races <select id="sim-n"><option value="2000">2,000</option><option value="10000" selected>10,000</option><option value="50000">50,000</option></select></label>
      <button type="button" class="hold-btn" id="sim-stress" data-cursor="HOLD">
        <svg class="hold-ring" viewBox="0 0 42 42" aria-hidden="true">
          <circle class="hold-bg" cx="21" cy="21" r="18"/>
          <circle class="hold-prog" cx="21" cy="21" r="18"/>
        </svg>
        <span>Hold · 50k Stress Run</span>
      </button>
      <button class="more" id="sim-reset" type="button">Reset changes</button>
      <button type="button" class="hud-btn" id="sim-export-png" title="Export 1200×675 dark-mode PNG share card">↓ EXPORT PNG</button>
    </div>

    <!-- 1-Click Monte Carlo Chaos Scenario Presets -->
    <div class="sim-presets" role="group" aria-label="Chaos scenario presets">
      <span class="sim-pr-lbl">SCENARIOS</span>
      <button type="button" class="sim-pr-btn active" data-sc="official">Official Grid</button>
      <button type="button" class="sim-pr-btn" data-sc="rev10">Reverse Top 10</button>
      <button type="button" class="sim-pr-btn" data-sc="p1dnf">P1 Engine DNF</button>
      <button type="button" class="sim-pr-btn" data-sc="t1crash">Turn 1 Front-Row Crash</button>
      <button type="button" class="sim-pr-btn" data-sc="shuffle6">Shuffle Top 6</button>
    </div>

    <div id="sim-visuals"></div>
    <div id="sim-out"></div>`;

  const out = $("#sim-out");
  const visuals = $("#sim-visuals");
  let page, grid, outSet, seed = 1, activeScenario = "official", focusDrvId = null, lastExportData = null;

  const syncCircuit = () => {
    const cid = page?.circuit || page?.race?.circuit || null;
    if (cid && store.circuits?.[cid]) {
      const colors = (page.predictions || []).slice(0, 5).map((p) => colour(p.team));
      stage.setCircuit(store.circuits[cid], colors, cid);
      const pill = $("#hud-circuit");
      if (pill && page.race) {
        const label = typeof page.race === "string" ? `${page.season} ${page.race}` : `${page.race.season} ${page.race.race}`;
        pill.textContent = label.toUpperCase();
      }
    }
  };

  const resetGrid = () => {
    grid = Object.fromEntries(page.predictions.map((p) => [p.driver_id, p.grid]));
    outSet = new Set();
    activeScenario = "official";
  };

  const applyScenario = (sc) => {
    resetGrid();
    activeScenario = sc;
    const byGrid = page.predictions.slice().sort((a, b) => a.grid - b.grid);
    if (sc === "rev10") {
      const top10 = byGrid.slice(0, 10);
      const slots = top10.map((p) => p.grid).reverse();
      top10.forEach((p, i) => { grid[p.driver_id] = slots[i]; });
      stage.triggerPulse("#5ce1e6");
    } else if (sc === "p1dnf") {
      if (byGrid[0]) outSet.add(byGrid[0].driver_id);
      stage.triggerPulse("#ff3b30");
    } else if (sc === "t1crash") {
      if (byGrid[0]) outSet.add(byGrid[0].driver_id);
      if (byGrid[1]) outSet.add(byGrid[1].driver_id);
      stage.triggerPulse("#ff1c10");
    } else if (sc === "shuffle6") {
      const top6 = byGrid.slice(0, 6);
      const slots = top6.map((p) => p.grid);
      for (let i = slots.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [slots[i], slots[j]] = [slots[j], slots[i]];
      }
      top6.forEach((p, i) => { grid[p.driver_id] = slots[i]; });
      stage.triggerPulse("#ffd23f");
    }
    el.querySelectorAll(".sim-pr-btn").forEach((b) => b.classList.toggle("active", b.dataset.sc === sc));
    sfx.pulse(sc === "official" ? 540 : 660);
    draw(true);
  };

  const load = async (updateStage = true) => {
    const key = $("#sim-race").value;
    page = key === open ? { race: forecast.race, predictions: forecast.predictions, simulator: forecast.simulator }
      : (pageCache[key] ||= await getJSON(`data/races/${key}.json`));
    resetGrid();
    seed = 1;
    focusDrvId = null;
    el.querySelectorAll(".sim-pr-btn").forEach((b) => b.classList.toggle("active", b.dataset.sc === "official"));
    draw(false);
    if (updateStage) syncCircuit();
  };

  const edited = () => outSet.size > 0 || page.predictions.some((p) => grid[p.driver_id] !== p.grid);

  const draw = (animateFlip = true) => {
    const sim = page.simulator;
    if (!sim) { visuals.innerHTML = ""; out.innerHTML = `<p>This race has no simulator data yet.</p>`; return; }
    const prevPos = animateFlip ? capturePositions(out, "tr[data-key]") : null;
    const n = Number($("#sim-n").value);
    const counts = simulate(utilities(sim, grid), sim.model.scales, n, { out: outSet, seed });
    const rows = summarize(counts, n);
    const info = Object.fromEntries(page.predictions.map((p) => [p.driver_id, p]));
    const isEdited = edited();
    const maxSlot = Math.max(...Object.values(info).map((p) => p.grid));
    const order = rows.slice().sort((a, b) => b.win - a.win || a.driver_id.localeCompare(b.driver_id));
    const running = order.filter((r) => !r.out);
    if (!focusDrvId || !info[focusDrvId]) focusDrvId = running[0]?.driver_id || order[0]?.driver_id;

    // Constructor Expected Points & Win-Share aggregation
    const teamExp = new Map();
    for (const r of rows) {
      const p = info[r.driver_id];
      if (!p) continue;
      const cur = teamExp.get(p.team) || { team: p.team, color: colour(p.team), win: 0, expPts: 0 };
      if (!r.out) {
        cur.win += r.win;
        cur.expPts += expectedPoints(r.dist);
      }
      teamExp.set(p.team, cur);
    }
    const teams = [...teamExp.values()].sort((a, b) => b.expPts - a.expPts);
    const maxTeamPts = Math.max(1, ...teams.map((t) => t.expPts));
    lastExportData = {
      raceTitle: typeof page.race === "string" ? `${page.season || ""} ${page.race}` : `${page.race?.season || ""} ${page.race?.race || ""}`,
      scenario: activeScenario,
      nSims: n,
      top3: running.slice(0, 3).map((r) => ({ code: info[r.driver_id].driver, color: colour(info[r.driver_id].team), win: r.win, podium: r.podium, avg: r.avg || 0 })),
      teams: teams.map((t) => ({ name: teamName(t.team), color: t.color, expPts: t.expPts })),
    };

    const focusRow = order.find((r) => r.driver_id === focusDrvId) || running[0];
    visuals.innerHTML = `
      <!-- Projected Podium Top-3 Radial Gauges -->
      <div class="sim-pod-grid">
        ${running.slice(0, 3).map((r, i) => renderRadialCard(i + 1, r, info[r.driver_id], isEdited)).join("")}
      </div>

      <!-- Interactive Finish Distribution Histogram + Constructor Expected Points -->
      <div class="sim-viz-bento">
        ${renderDistInspector(focusRow, info[focusRow?.driver_id])}
        <div class="sim-team-card">
          <div class="pw-subhead"><span>CONSTRUCTOR EXPECTED POINTS</span><span>${n.toLocaleString()} SIMS</span></div>
          <div class="hq-team-matrix">
            ${teams.slice(0, 7).map((t, i) => `
              <div class="hq-tm-row" style="--team:${t.color}">
                <span class="hq-tm-rk num">${i + 1}</span>
                <div class="hq-tm-info">
                  <div class="hq-tm-top"><b>${esc(teamName(t.team))}</b><span class="num">${t.expPts.toFixed(1)} pts · ${pct(t.win)}</span></div>
                  <span class="hq-tm-bar"><i style="width:${Math.max(4, (t.expPts / maxTeamPts) * 100).toFixed(1)}%"></i></span>
                </div>
              </div>`).join("")}
          </div>
        </div>
      </div>`;

    out.innerHTML = `<div class="tablewrap"><table class="simtable">
      <thead><tr><th>Driver (click to inspect dist)</th><th>Starts</th><th>Win</th>${isEdited ? "<th>Change</th>" : ""}<th>Podium</th><th>Exp Pts</th><th>Avg Fin</th><th>Where they finish</th></tr></thead>
      <tbody>${order.map((r) => {
        const p = info[r.driver_id];
        const d = (r.win - p.p) * 100;
        const ep = r.out ? 0 : expectedPoints(r.dist);
        return `<tr data-key="${esc(r.driver_id)}" class="${r.out ? "isout" : ""}${r.driver_id === focusDrvId ? " is-focus" : ""}">
          <td class="sim-drv-cell"><span class="tick inline" style="background:${colour(p.team)}"></span><b>${esc(p.driver)}</b></td>
          <td><select class="slot" data-id="${esc(r.driver_id)}" aria-label="Starting slot for ${esc(p.driver)}">${Array.from({ length: maxSlot }, (_, i) => `<option${grid[r.driver_id] === i + 1 ? " selected" : ""}>${i + 1}</option>`).join("")}</select>
            <label class="outbox"><input type="checkbox" class="out" data-id="${esc(r.driver_id)}"${r.out ? " checked" : ""}> Out</label></td>
          <td class="num">${r.out ? "–" : pct(r.win)}</td>
          ${isEdited ? `<td class="num ${d > 0.05 ? "up" : d < -0.05 ? "down" : ""}">${r.out || Math.abs(d) < 0.05 ? "" : (d > 0 ? "+" : "") + d.toFixed(1) + " pts"}</td>` : ""}
          <td class="num">${r.out ? "–" : pct(r.podium)}</td>
          <td class="num">${r.out ? "0.0" : ep.toFixed(1)}</td>
          <td class="num">${r.avg ? r.avg.toFixed(1) : "–"}</td>
          <td><span class="strip" aria-hidden="true">${r.dist.map((q, i) => `<i style="opacity:${Math.sqrt(q).toFixed(2)}" title="P${i + 1}: ${(q * 100).toFixed(1)}%"></i>`).join("")}</span></td>
        </tr>`;
      }).join("")}</tbody></table></div>
      <p class="fine">Click any driver row to inspect their full P1–P16 probability histogram above. First to last, left to right; darker is likelier.</p>
      ${more(`<p class="fine">Win and podium odds are checked against history. Positions below third are rougher, so read the strip as a rough shape. See <code>reports/ordered.md</code>.</p>`)}`;

    if (prevPos) playFlip(out, prevPos, "tr[data-key]");

    out.querySelectorAll("tr[data-key]").forEach((tr) => {
      tr.onclick = (e) => {
        if (e.target.closest("select, input, label")) return;
        focusDrvId = tr.dataset.key;
        sfx.tick(820);
        draw(false);
      };
    });

    out.querySelectorAll(".slot").forEach((sel) => (sel.onchange = () => {
      const id = sel.dataset.id, target = Number(sel.value), old = grid[id];
      const other = Object.keys(grid).find((d) => d !== id && grid[d] === target);
      grid[id] = target;
      if (other) grid[other] = old;
      stage.triggerPulse("#ff4a40");
      draw(true);
    }));
    out.querySelectorAll(".out").forEach((cb) => (cb.onchange = () => {
      cb.checked ? outSet.add(cb.dataset.id) : outSet.delete(cb.dataset.id);
      stage.triggerPulse("#ffd23f");
      draw(true);
    }));
  };

  el.querySelectorAll(".sim-pr-btn").forEach((b) => {
    b.onclick = () => applyScenario(b.dataset.sc);
  });

  bindLongPress($("#sim-stress"), () => {
    $("#sim-n").value = "50000";
    seed++;
    stage.triggerPulse("#ff4a40");
    draw(true);
  });

  $("#sim-race").onchange = () => { sfx.tick(720); load(true); };
  $("#sim-n").onchange = () => { sfx.tick(640); stage.triggerPulse("#ff4a40"); draw(true); };
  $("#sim-reset").onclick = () => applyScenario("official");
  $("#sim-export-png").onclick = () => {
    if (!lastExportData) return;
    sfx.pulse(660);
    exportSimCardPNG(lastExportData);
  };
  await load(false);
  return syncCircuit;
}
