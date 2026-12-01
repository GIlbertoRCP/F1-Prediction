// The top of the page: the frozen forecast with its lights, or the next race with its countdown and early odds,
// then the last race and how it went.

import { circuitFigure } from "./circuits.js";
import { bindLongPress, sfx } from "./fx.js";
import { colour, teamName, venue } from "./names.js";
import { forecastCard, shareCard } from "./share.js";
import { stage } from "./stage3d.js";
import { $, drv, esc, fmtDate, fmtInstant, fmtStamp, getJSON, ordinal, pct, reduceMotion, store, toInstant, tower, whole } from "./ui.js";
import { pickPanel } from "./view-picks.js";

/** Renders 3 glowing radial-arc probability spotlight cards for the top-3 contenders. */
function contenderCards(predictions) {
  const top3 = (predictions || []).slice(0, 3);
  if (!top3.length) return "";
  const C = 163.36; // 2 * PI * 26
  return `<div class="contenders" aria-label="Top three contenders">
    ${top3.map((p, i) => {
      const col = colour(p.team);
      const off = (C * (1 - Math.min(1, p.p))).toFixed(1);
      const rankTag = i === 0 ? "FAVOURITE" : i === 1 ? "2ND CHANCE" : "3RD CHANCE";
      return `<article class="ct-card ${i === 0 ? "is-lead" : ""}" style="--team:${col}">
        <div class="ct-top">
          <span class="ct-rank">${rankTag}</span>
          ${p.grid ? `<span class="ct-grid num">GRID P${p.grid}</span>` : ""}
        </div>
        <div class="ct-body">
          <div class="ct-arc">
            <svg viewBox="0 0 64 64" aria-hidden="true">
              <circle class="ct-track" cx="32" cy="32" r="26"/>
              <circle class="ct-ring" cx="32" cy="32" r="26" stroke="${col}" style="stroke-dasharray:${C};stroke-dashoffset:${off}"/>
            </svg>
            <b class="ct-pct num">${pct(p.p)}</b>
          </div>
          <div class="ct-info">
            ${drv(p.driver_id, p.driver, "ct-code")}
            <span class="ct-team">${esc(teamName(p.team))}</span>
            ${p.podium != null ? `<span class="ct-pod num">PODIUM <b>${pct(p.podium)}</b></span>` : ""}
          </div>
        </div>
      </article>`;
    }).join("")}
  </div>`;
}

/* ---------- hero ---------- */
export const mapFor = (circuit, caption) => circuitFigure(store.circuits, circuit, caption);
export const SHARE_BTN = `<button type="button" class="share-btn"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 13V3m0 0L6 7m4-4 4 4M4 11v5h12v-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Share image</button>`;

// Hooks the hero's share button to a picture of the odds on show.
export function bindShare(el, forecast) {
  const btn = $(".share-btn", el);
  const card = btn && forecastCard(forecast, store.circuits, location.host || "Automata F1");
  if (!card) return;
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      const how = await shareCard(card, card.filename);
      if (how === "downloaded") { btn.lastChild.textContent = "Saved"; setTimeout(() => (btn.lastChild.textContent = "Share image"), 1800); }
    } finally { btn.disabled = false; }
  };
}

// Five red lights, then lights out: the bars on the tower grow as the lights go out.
export function startLights(el, onGo) {
  const lights = el.querySelector(".lights");
  const done = () => {
    lights.classList.add("done");
    lights.querySelectorAll(".light").forEach((l) => l.classList.remove("on"));
    sfx.lightsOut();
    stage.triggerPulse("#e10600");
    onGo();
  };
  if (!lights || reduceMotion()) { lights?.classList.add("done"); onGo(); return; }
  const bulbs = [...lights.querySelectorAll(".light")];
  lights.classList.remove("done");
  bulbs.forEach((l) => l.classList.remove("on"));
  let i = 0, timer = null, finished = false;
  const finish = () => { if (finished) return; finished = true; clearTimeout(timer); window.removeEventListener("pointerdown", finish); window.removeEventListener("keydown", finish); done(); };
  const step = () => {
    if (i < bulbs.length) {
      bulbs[i].classList.add("on");
      sfx.light(i);
      i++;
      timer = setTimeout(step, 260);
    } else {
      timer = setTimeout(finish, 650);
    }
  };
  window.addEventListener("pointerdown", finish, { once: true });
  window.addEventListener("keydown", finish, { once: true });
  timer = setTimeout(step, 250);
}

// Early odds for the weekend, before qualifying exists. Not frozen, not scored, and labelled as such.
export function whyLine(rows) {
  const [a, b] = rows;
  const form = (r) => {
    const rec = (r.recent || []).filter((f) => f != null);
    if (!r.recent?.length) return "";
    const wins = rec.filter((f) => f === 1).length, pods = rec.filter((f) => f <= 3).length;
    const outs = r.recent.length - rec.length;
    const parts = [];
    if (wins) parts.push(`${wins} win${wins > 1 ? "s" : ""}`);
    if (pods > wins) parts.push(`${pods} podium${pods > 1 ? "s" : ""}`);
    if (outs) parts.push(`${outs} retirement${outs > 1 ? "s" : ""}`);
    return parts.length ? ` (${parts.join(", ")} in the last ${r.recent.length})` : "";
  };
  return `<b>${esc(a.driver)}</b> leads at <b>${pct(a.p)}</b>${form(a)}.
    ${b ? `<b>${esc(b.driver)}</b> next at ${pct(b.p)}${form(b)}.` : ""}`;
}

export function provisionalPanel(pv) {
  const at = pv.stages.findIndex((s) => s.key === pv.stage);
  const box = document.createElement("section");
  box.className = "provisional";
  box.innerHTML = `
    <div class="prov-head">
      <h2>Early odds <span class="tag soft">Provisional</span></h2>
      <ol class="steps" aria-label="How these odds sharpen over the weekend">
        ${pv.stages.map((s, i) => `<li class="${i < at ? "done" : i === at ? "now" : ""}">${esc(s.label)}</li>`).join("")}
      </ol>
    </div>
    <p class="why">${whyLine(pv.predictions)}</p>
    <p class="prov-note">${esc(pv.note)} Not scored; the real forecast replaces them after qualifying.</p>
    ${pv.stage === "form" ? `<p class="form-key" aria-hidden="true"><span>Last five finishes, oldest first</span><b><i class="w">1</i> win</b><b><i class="pd">3</i> podium</b><b><i class="out">R</i> retired</b></p>` : ""}
    ${contenderCards(pv.predictions)}`;
  box.append(tower(pv.predictions, { animate: true, form: pv.stage === "form" }));
  return box;
}

// Ticks down to the next session; switches to a plain message once it has started.
export function countdown(el, target, label) {
  if (!el || !target || isNaN(target)) return;
  const tick = () => {
    const ms = target - Date.now();
    if (ms <= 0) {
      el.innerHTML = `<span class="cd-label">${label === "qualifying"
        ? "Qualifying is under way. The forecast locks once the grid is official."
        : "The race is under way. It is scored once the results are in."}</span>`;
      return;
    }
    const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60, sec = Math.floor(ms / 1e3) % 60;
    const unit = (u) => `<span class="cd-u"><b class="num"></b><small>${u}</small></span>`;
    if (!el.querySelector(".cd-u")) el.innerHTML = `${unit("days")}${unit("hrs")}${unit("min")}${unit("sec")}<span class="cd-label">until ${esc(label)}</span>`;
    // only the digits that changed are rewritten, and each one drops in
    el.querySelectorAll(".cd-u b").forEach((b, i) => {
      const v = String([d, h, m, sec][i]).padStart(2, "0");
      if (b.textContent === v) return;
      const first = !b.textContent;
      b.textContent = v;
      if (!first && !reduceMotion()) { b.classList.remove("flip"); void b.offsetWidth; b.classList.add("flip"); }
    });
    setTimeout(tick, 1000 - (Date.now() % 1000));
  };
  tick();
}

export async function renderHero(forecast, record, meta = null) {
  const el = $("#forecast-body") || $("#forecast");
  if (forecast.status === "open") {
    const r = forecast.race;
    const active = store.activeGP;
    const showNextMap = active?.state === "NEXT" && active.circuit && active.race !== r.race;
    const map = showNextMap
      ? mapFor(active.circuit, `Next up: R${active.round || ""} ${active.race}`)
      : mapFor(r.circuit, "Start/finish in red");
    const nextBanner = showNextMap
      ? `<div class="last-result-pill" style="margin-bottom:.85rem">
          <span class="lrp-tag">NEXT UP · R${active.round || ""}</span>
          <b>${esc(active.race)}</b>
          <span>${active.date ? fmtDate(active.date) : "Upcoming"} · Forecast locks after qualifying</span>
        </div>`
      : "";
    const last = record?.latest;
    const lastStrip = last
      ? `<div class="last-result-pill">
          <span class="lrp-tag">LAST RACE · R${last.round}</span>
          <b>${esc(last.race)}</b>
          <span>Winner: <b class="${last.hit ? "flag-green" : "flag-yellow"}">${esc(last.winner)}</b> (${pct(last.p_winner)} pre-race)</span>
          <a href="#race-${last.season}-${last.round}">Inspect ›</a>
        </div>`
      : "";
    el.innerHTML = `
      ${nextBanner}
      <div class="hero-top ${map ? "" : "nomap"}">
        <div>
          <p class="eyebrow">${esc(venue(r))} · ${r.season}</p>
          <div class="lights" aria-hidden="true">${'<span class="light"></span>'.repeat(5)}</div>
          <h1>${esc(r.race)}</h1>
          <p class="sub"><span class="tag">Live</span><strong>${esc(forecast.predictions[0].driver)}</strong> leads the win forecast at <strong>${pct(forecast.predictions[0].p)}</strong> (starting P${forecast.predictions[0].grid}).
          Race day is ${fmtDate(r.date)}.</p>
          <span class="stamp">Frozen ${fmtStamp(forecast.made_at)} from official qualifying. Fingerprint <code>${forecast.hash.slice(0, 12)}</code></span>
          <div class="hero-actions">
            ${SHARE_BTN}
            <button type="button" class="hold-btn" id="replay-lights" data-cursor="HOLD">
              <svg class="hold-ring" viewBox="0 0 42 42" aria-hidden="true">
                <circle class="hold-bg" cx="21" cy="21" r="18"/>
                <circle class="hold-prog" cx="21" cy="21" r="18"/>
              </svg>
              <span>Hold · Replay lights</span>
            </button>
          </div>
        </div>
        ${map ? `<div class="circuit-card">${map}</div>` : ""}
      </div>
      ${contenderCards(forecast.predictions)}`;
    let t = tower(forecast.predictions, { animate: true, hold: true, fromGrid: true });
    const towerSlot = document.createElement("div");
    towerSlot.append(t);
    el.append(towerSlot);
    if (lastStrip) el.insertAdjacentHTML("beforeend", lastStrip);
    el.append(pickPanel(forecast, record));
    startLights(el, () => t.release());
    bindLongPress($("#replay-lights", el), () => {
      t = tower(forecast.predictions, { animate: true, hold: true, fromGrid: true });
      towerSlot.replaceChildren(t);
      startLights(el, () => t.release());
    });
    bindShare(el, forecast);
    return;
  }
  // Always resolve next_race against live client date using meta.schedule so the hero never lags on a past race
  const todayISO = new Date().toISOString().slice(0, 10);
  const calNext = Array.isArray(meta?.schedule) ? meta.schedule.find((r) => r.date >= todayISO) : null;
  const next = calNext || forecast.next_race;
  const nextMap = next ? mapFor(next.circuit, "") : "";
  const quali = next && toInstant(next.quali_date, next.quali_time);
  const raceAt = next && toInstant(next.date, next.time);
  const session = (name, at, date) => `<li><span>${name}</span><b>${esc(at && !isNaN(at) ? fmtInstant(at) : fmtDate(date))}</b></li>`;
  el.innerHTML = next
    ? `<div class="hero-top ${nextMap ? "" : "nomap"}"><div>
         <p class="eyebrow">${esc(venue(next))}${next.sprint ? ' · <span class="s">Sprint weekend</span>' : ""}</p>
         <h1>${esc(next.race)}</h1>
         <div class="countdown" id="cd" role="timer" aria-live="off"></div>
         <ul class="weekend">
           ${next.quali_date ? session("Qualifying", quali, next.quali_date) : ""}
           ${session("Race", raceAt, next.date)}
         </ul>
         <p class="sub">The forecast locks after qualifying and is scored after the race. Times are in your time zone.</p>
         ${forecast.provisional ? SHARE_BTN : ""}
       </div>${nextMap}</div>`
    : `<h1 class="calm">No race to forecast right now</h1>
       <p class="sub">Forecasts open after qualifying. Here is the last race and how it went.${record.latest ? ` <a href="#championship">The ${record.latest.season} season in review</a>.` : ""}</p>`;
  if (next) countdown($("#cd", el), quali && quali > Date.now() ? quali : raceAt, quali && quali > Date.now() ? "qualifying" : "the race");
  if (forecast.provisional) {
    el.append(provisionalPanel(forecast.provisional));
    bindShare(el, forecast);
  }
  const last = record.latest;
  if (!last) return;
  const page = await getJSON(`data/races/${last.season}-${last.round}.json`);
  const hit = last.hit;
  const winnerRow = page.predictions.find((p) => p.driver_id === last.winner_id);
  el.insertAdjacentHTML("beforeend", `<h2 class="lastrace-title">${page.kind === "live" ? '<span class="tag">Scored</span>' : ""}${esc(last.race)}</h2>
    <p class="lastrace-sub">${page.kind === "live"
      ? `Last race. Frozen before the start, fingerprint <code>${esc((page.hash || "").slice(0, 12))}</code>.`
      : "Last race. A replay made only from earlier races."}</p>`);
  el.append(tower(page.predictions, { winnerId: last.winner_id, animate: true }));
  el.insertAdjacentHTML("beforeend", `
    <div class="callout ${hit ? "" : "miss"}">
      <h3>${hit ? "The favourite won" : "An upset"}</h3>
      <p>${hit
        ? `We gave ${esc(last.winner)} ${whole(last.p_winner)} and ${esc(last.winner)} won.`
        : `We rated ${esc(last.pick)} at ${whole(last.pick_p)}. ${esc(last.winner)} won from ${ordinal(winnerRow.grid)} on the grid, a ${pct(last.p_winner)} chance in our forecast.`}
        </p>
      ${podiumLine(page)}
    </div>`);
}

export function podiumLine(page) {
  const podium = (page.result?.finishers || []).slice(0, 3);
  if (podium.length < 3) return "";
  const top3 = new Set(page.predictions.slice(0, 3).map((p) => p.driver));
  const hits = podium.filter((f) => top3.has(f.driver)).length;
  return `<p class="podium">${podium.map((f) => `<span style="--team:${colour(f.team)}"><b>P${f.pos}</b> ${esc(f.driver)} <small>from P${f.grid}</small></span>`).join("")}</p>
    <p>${hits === 3 ? "All three podium finishers were in our top three." : `${hits} of the 3 podium finishers ${hits === 1 ? "was" : "were"} in our top three.`}</p>`;
}
