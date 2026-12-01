// Every race, by season; a row opens the forecast against the result. #race-YYYY-RR opens one directly.

import { sfx } from "./fx.js";
import { colour } from "./names.js";
import { stage } from "./stage3d.js";
import { $, esc, fmtDate, fmtStamp, getJSON, pageCache, store, tower, whole } from "./ui.js";

/* ---------- race browser ---------- */
export function renderRaces(index, tr) {
  const settled = Object.fromEntries(tr.races.map((r) => [`${r.season}-${r.round}`, r]));
  const sel = $("#season-filter");
  const seasons = [...new Set(index.map((r) => r.season))].sort((a, b) => b - a);
  sel.innerHTML = seasons.map((s) => `<option>${s}</option>`).join("");
  const list = $("#race-list");
  let summaryEl = document.getElementById("race-season-summary");
  if (!summaryEl && list) {
    summaryEl = document.createElement("div");
    summaryEl.id = "race-season-summary";
    list.before(summaryEl);
  }
  const draw = () => {
    const season = Number(sel.value);
    const seasonRaces = index.filter((r) => r.season === season).sort((a, b) => b.round - a.round);
    // Compute season summary strip: total rounds, winners breakdown, model hit rate
    if (summaryEl) {
      const scored = seasonRaces.map((r) => settled[r.key]).filter(Boolean);
      const winCounts = {};
      for (const s of scored) winCounts[s.winner] = (winCounts[s.winner] || 0) + 1;
      const topWinners = Object.entries(winCounts).sort((a, b) => b[1] - a[1]);
      const hits = scored.filter((s) => s.hit).length;
      summaryEl.innerHTML = scored.length
        ? `<div class="ra-summary">
            <div class="ra-sum-stats">
              <span><b>${seasonRaces.length}</b> ROUNDS</span>
              <span><b>${topWinners.length}</b> WINNERS</span>
              <span>FAVOURITE WON <b>${hits}/${scored.length}</b> (${Math.round((hits / scored.length) * 100)}%)</span>
            </div>
            <div class="ra-winners">${topWinners.map(([w, n]) => `<span class="ra-wchip"><b>${esc(w)}</b><i class="num">${n}W</i></span>`).join("")}</div>
          </div>`
        : "";
    }
    list.innerHTML = "";
    seasonRaces.forEach((r) => {
      const s = settled[r.key];
      const li = document.createElement("li");
      li.id = `race-${r.key}`;
      const call = s ? `${s.pick} ${whole(s.pick_p)}` : "Forecast open";
      const res = !s ? `<span class="res">Open</span>`
        : s.hit ? `<span class="res hit">${esc(s.winner)} · Called it</span>` : `<span class="res miss">${esc(s.winner)} won</span>`;
      li.innerHTML = `<button class="race-row" aria-expanded="false">
        <span class="date"><b class="rr-rd">R${r.round}</b> ${fmtDate(r.date, { day: "numeric", month: "short" })}</span>
        <span class="name">${esc(r.race)}</span>
        <span class="call">${esc(call)}</span>${res}<span class="chev" aria-hidden="true">▸</span></button>`;
      const btn = $("button", li);
      btn.onclick = async () => {
        const open = btn.getAttribute("aria-expanded") === "true";
        btn.setAttribute("aria-expanded", String(!open));
        const existing = $(".detail", li);
        if (open) { existing.remove(); sfx.tick(540); return; }
        const page = pageCache[r.key] ||= await getJSON(`data/races/${r.key}.json`);
        li.append(detail(page));
        sfx.pulse(480);
        const cid = page.circuit || page.race?.circuit;
        if (cid && store.circuits?.[cid]) {
          const colors = (page.predictions || []).slice(0, 5).map((p) => colour(p.team));
          stage.setCircuit(store.circuits[cid], colors, cid);
          const pill = $("#hud-circuit");
          if (pill) pill.textContent = `${page.season} ${page.race}`.toUpperCase();
        }
      };
      list.append(li);
    });
  };
  sel.onchange = draw;
  draw();
  // #race-2025-22 opens that race in the list, so other sections (and shared links) can point at a race
  const openFromHash = () => {
    const key = location.hash.match(/^#race-(\d{4}-\d+)$/)?.[1];
    const race = key && index.find((x) => x.key === key);
    if (!race) return;
    if (sel.value !== String(race.season)) { sel.value = String(race.season); draw(); }
    const li = document.getElementById(`race-${key}`), btn = li && $("button", li);
    if (btn?.getAttribute("aria-expanded") === "false") btn.click();
    li?.scrollIntoView({ block: "start" });
  };
  window.addEventListener("hashchange", openFromHash);
  openFromHash();
}

export function detail(page) {
  const d = document.createElement("div");
  d.className = "detail";
  const winnerId = page.result?.winner_id || null;
  const kind = page.kind === "live"
    ? `Live forecast, frozen ${fmtStamp(page.made_at)}.`
    : "Replay: made from earlier races only, using the final starting grid.";
  d.innerHTML = `<div class="cols"><div><h4>Chance of winning</h4></div><div>${page.result ? "<h4>How it finished</h4>" : ""}</div></div>`;
  const [left, right] = d.querySelectorAll(".cols > div");
  left.append(tower(page.predictions, { winnerId, limit: 8 }));
  left.insertAdjacentHTML("beforeend", `<p class="note">${kind}</p>`);
  if (page.result) {
    right.insertAdjacentHTML("beforeend", `<ol class="finish">${page.result.finishers.slice(0, 8).map((f) => `
      <li><span class="rk num">${f.pos}</span><span class="tick" style="background:${colour(f.team)}"></span>
      <span><b>${esc(f.driver)}</b> <span class="grid">from P${f.grid}</span></span></li>`).join("")}</ol>`);
  }
  return d;
}
