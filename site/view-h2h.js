// Head to head: visual teammate garage battle cards, any-two-drivers comparator
// (with live OpenF1 speed-trap & sector pace), and Constructor vs. Constructor Team Battle Arena.

import { compare, teammatePairs } from "./h2h.js";
import { colour, teamName } from "./names.js";
import { teamStandings } from "./standings.js";
import { $, drv as drvBtn, esc, getShared, more } from "./ui.js";

const OPENF1 = "https://api.openf1.org/v1";
let latestPaceCache = null;

/** Fetches latest GP session best lap, sectors & speed-trap per driver code from OpenF1 (cached once). */
async function fetchLatestOpenF1Pace() {
  if (latestPaceCache !== null || navigator.webdriver) return latestPaceCache;
  try {
    const sRes = await fetch(`${OPENF1}/sessions?session_key=latest`);
    if (!sRes.ok) { latestPaceCache = {}; return {}; }
    const sessions = await sRes.json();
    const sess = Array.isArray(sessions) && sessions.length ? sessions[sessions.length - 1] : null;
    if (!sess?.session_key) { latestPaceCache = {}; return {}; }
    const [dRes, lRes] = await Promise.all([
      fetch(`${OPENF1}/drivers?session_key=${sess.session_key}`),
      fetch(`${OPENF1}/laps?session_key=${sess.session_key}`),
    ]);
    if (!dRes.ok || !lRes.ok) { latestPaceCache = {}; return {}; }
    const [drivers, laps] = await Promise.all([dRes.json(), lRes.json()]);
    const numToCode = new Map((drivers || []).map((d) => [d.driver_number, d.name_acronym]));
    const stats = {};
    for (const l of (laps || [])) {
      const code = numToCode.get(l.driver_number);
      if (!code) continue;
      const cur = stats[code] ||= { bestLap: Infinity, s1: Infinity, s2: Infinity, s3: Infinity, stSpeed: 0 };
      if (l.lap_duration && !l.is_pit_out_lap && l.lap_duration < cur.bestLap) cur.bestLap = l.lap_duration;
      if (l.duration_sector_1 && l.duration_sector_1 < cur.s1) cur.s1 = l.duration_sector_1;
      if (l.duration_sector_2 && l.duration_sector_2 < cur.s2) cur.s2 = l.duration_sector_2;
      if (l.duration_sector_3 && l.duration_sector_3 < cur.s3) cur.s3 = l.duration_sector_3;
      if (l.st_speed && l.st_speed > cur.stSpeed) cur.stSpeed = l.st_speed;
    }
    latestPaceCache = { label: `${sess.location || "GP"} · ${sess.session_name || "Session"}`, stats };
    return latestPaceCache;
  } catch {
    latestPaceCache = {};
    return {};
  }
}

/** Compares two constructors head-to-head across every round of a season. */
function compareTeams(season, teamA, teamB) {
  const n = season.rounds.length;
  const out = {
    points: { a: 0, b: 0 },
    wins: { a: 0, b: 0 },
    podiums: { a: 0, b: 0 },
    poles: { a: 0, b: 0 },
    bestQualiH2H: { a: 0, b: 0 },
    leadRaceH2H: { a: 0, b: 0 },
    doublePts: { a: 0, b: 0 },
    dnfs: { a: 0, b: 0 },
    qSum: { a: 0, b: 0 }, qN: { a: 0, b: 0 },
    fSum: { a: 0, b: 0 }, fN: { a: 0, b: 0 },
  };
  const allDrvs = Object.values(season.drivers);

  for (let i = 0; i < n; i++) {
    const pick = (tid) => {
      let bestQ = Infinity, bestF = Infinity, scorers = 0;
      for (const d of allDrvs) {
        if (d.team[i] !== tid) continue;
        const pts = (d.p?.[i] || 0) + (d.s?.[i] || 0);
        const side = tid === teamA ? "a" : "b";
        out.points[side] += pts;
        if ((d.p?.[i] || 0) > 0) scorers++;
        const q = d.q?.[i], f = d.f?.[i];
        if (q && q > 0) {
          if (q === 1) out.poles[side]++;
          if (q < bestQ) bestQ = q;
          out.qSum[side] += q; out.qN[side]++;
        }
        if (f === 0) out.dnfs[side]++;
        else if (f && f > 0) {
          if (f === 1) out.wins[side]++;
          if (f <= 3) out.podiums[side]++;
          if (f < bestF) bestF = f;
          out.fSum[side] += f; out.fN[side]++;
        }
      }
      if (scorers >= 2) out.doublePts[tid === teamA ? "a" : "b"]++;
      return { bestQ, bestF };
    };
    const rA = pick(teamA), rB = pick(teamB);
    if (Number.isFinite(rA.bestQ) && Number.isFinite(rB.bestQ) && rA.bestQ !== rB.bestQ) {
      rA.bestQ < rB.bestQ ? out.bestQualiH2H.a++ : out.bestQualiH2H.b++;
    }
    if ((Number.isFinite(rA.bestF) || Number.isFinite(rB.bestF)) && rA.bestF !== rB.bestF) {
      rA.bestF < rB.bestF ? out.leadRaceH2H.a++ : out.leadRaceH2H.b++;
    }
  }
  out.avgQ = out.qN.a && out.qN.b ? { a: out.qSum.a / out.qN.a, b: out.qSum.b / out.qN.b } : null;
  out.avgF = out.fN.a && out.fN.b ? { a: out.fSum.a / out.fN.a, b: out.fSum.b / out.fN.b } : null;
  return out;
}

/* ---------- head to head ---------- */
export function split(a, b, fmt = (v) => v, colA = null, colB = null) {
  const total = a + b;
  const wa = total ? (a / total) * 100 : 50;
  const barStyle = colB ? ` style="background:color-mix(in srgb, ${colB} 55%, #161a24)"` : "";
  const fillStyle = colA
    ? `width:${wa}%;background:linear-gradient(90deg, ${colA}, color-mix(in srgb, ${colA} 75%, #fff))`
    : `width:${wa}%`;
  return `<span class="split" role="img" aria-label="${fmt(a)} to ${fmt(b)}"><b class="num">${fmt(a)}</b>
    <span class="bar"${barStyle}><i style="${fillStyle}"></i></span><b class="num">${fmt(b)}</b></span>`;
}
export const one = (v) => (Math.round(v * 10) / 10).toFixed(1);

export async function renderH2H() {
  const el = $("#h2h-body");
  if (!el) return;
  const data = await getShared("data/h2h.json");
  const years = Object.keys(data).sort((a, b) => b - a);
  el.innerHTML = `
    <div class="sn-topbar">
      <div class="simbar" style="margin:0">
        <label class="select">Season <select id="h2h-year">${years.map((y) => `<option>${y}</option>`).join("")}</select></label>
        <span class="seg" role="group" aria-label="Duel category">
          <button type="button" id="h2h-mode-drv" aria-pressed="true">Drivers &amp; Teammates</button>
          <button type="button" id="h2h-mode-team" aria-pressed="false">Constructor vs. Constructor</button>
        </span>
      </div>
      ${more(`<p class="fine">Counted from qualifying positions and race finishes in rounds where both drivers took part. A retirement counts as finishing behind anyone who finished; if both retire, the race does not count for either.</p>`, "How it's counted")}
    </div>

    <div id="h2h-pane-drv">
      <div class="pw-subhead" style="margin-top:1rem"><span>COMPARE ANY TWO DRIVERS</span><span>SEASON STATS + OPENF1 SPEED TRAP</span></div>
      <div id="h2h-any"></div>
      <div class="pw-subhead" style="margin-top:1.6rem"><span>TEAMMATE GARAGE BATTLES</span><span>QUALIFYING · RACE · POINTS</span></div>
      <div id="h2h-team"></div>
    </div>

    <div id="h2h-pane-team" hidden>
      <div class="pw-subhead" style="margin-top:1rem"><span>CONSTRUCTOR VS. CONSTRUCTOR BATTLE ARENA</span><span>DIRECT HEAD-TO-HEAD TEAM METRICS</span></div>
      <div id="h2h-team-vs"></div>
    </div>`;

  let mode = "drv";

  const draw = () => {
    const season = data[$("#h2h-year").value];
    const drv = season.drivers;
    const name = (id) => esc(drv[id].code);
    const teamOf = (id) => drv[id].team.find(Boolean);
    const pairs = teammatePairs(season);

    // 1. Visual Teammate Garage Cards Grid
    $("#h2h-team").innerHTML = `<div class="mate-grid">
      ${pairs.map((p) => {
        const col = colour(p.team);
        return `<article class="mate-card" style="--team:${col}">
          <div class="mc-head">
            <span class="mc-team">${esc(teamName(p.team))}</span>
            <span class="mc-rds num">${p.sameTeam} RDS</span>
          </div>
          <div class="mc-pair">
            ${drvBtn(p.a, drv[p.a].code, "mc-code")}
            <span class="mc-vs">VS</span>
            ${drvBtn(p.b, drv[p.b].code, "mc-code")}
          </div>
          <div class="mc-rows">
            <div class="mc-r"><span>QUALI</span>${split(p.quali.a, p.quali.b, (v) => v, col, "#3a4256")}</div>
            <div class="mc-r"><span>RACE</span>${split(p.race.a, p.race.b, (v) => v, col, "#3a4256")}</div>
            <div class="mc-r"><span>PTS</span>${split(p.points.a, p.points.b, (v) => Math.round(v), col, "#3a4256")}</div>
          </div>
        </article>`;
      }).join("")}
    </div>`;

    // 2. Compare any two drivers + OpenF1 Speed Trap & Sector Pace
    const ids = Object.keys(drv).sort((a, b) => drv[a].code.localeCompare(drv[b].code));
    const opts = (sel) => ids.map((id) => `<option value="${esc(id)}"${id === sel ? " selected" : ""}>${esc(drv[id].code)} (${esc(teamName(teamOf(id)))})</option>`).join("");
    const first = pairs[0] || { a: ids[0], b: ids[1] };
    $("#h2h-any").innerHTML = `<div class="simbar" style="margin:.4rem 0 .8rem">
        <label class="select">Driver A <select id="h2h-a">${opts(first.a)}</select></label>
        <label class="select">Driver B <select id="h2h-b">${opts(first.b)}</select></label></div>
      <div id="h2h-result"></div>`;

    const showDrv = () => {
      const a = $("#h2h-a").value, b = $("#h2h-b").value;
      if (a === b) { $("#h2h-result").innerHTML = `<p class="fine">Pick two different drivers.</p>`; return; }
      const c = compare(season, a, b);
      if (!c.together) { $("#h2h-result").innerHTML = `<p class="fine">${name(a)} and ${name(b)} did not race in the same rounds this season.</p>`; return; }
      const colA = colour(teamOf(a)), colB = colour(teamOf(b));
      const row = (label, html) => `<tr><th scope="row">${label}</th><td>${html}</td></tr>`;
      $("#h2h-result").innerHTML = `
        <div class="h2h-vs-banner">
          <div class="h2h-side" style="--team:${colA}"><span class="tick" style="background:${colA}"></span><div><b>${name(a)}</b><span>${esc(teamName(teamOf(a)))}</span></div></div>
          <span class="h2h-vs-badge">VS</span>
          <div class="h2h-side right" style="--team:${colB}"><div><b>${name(b)}</b><span>${esc(teamName(teamOf(b)))}</span></div><span class="tick" style="background:${colB}"></span></div>
        </div>
        <div class="tablewrap"><table class="simtable"><tbody>
        ${row("Races together", `<b class="num">${c.together}</b>`)}
        ${row("Qualified ahead", split(c.quali.a, c.quali.b, (v) => v, colA, colB))}
        ${row("Finished ahead", split(c.race.a, c.race.b, (v) => v, colA, colB))}
        ${row("Race points", split(c.points.a, c.points.b, (v) => Math.round(v), colA, colB))}
        ${c.avgQuali ? row("Average qualifying position", split(c.avgQuali.a, c.avgQuali.b, one, colA, colB)) : ""}
        ${c.avgFinish ? row("Average finish (both finished)", split(c.avgFinish.a, c.avgFinish.b, one, colA, colB)) : ""}
        ${row("Retirements", split(c.dnf.a, c.dnf.b, (v) => v, colA, colB))}
        </tbody></table></div>
        <div id="h2h-openf1-pace"></div>
        ${c.sameTeam === c.together ? "" : `<p class="fine">${c.sameTeam === 0
            ? "Not teammates, so this mostly compares their cars."
            : `Teammates in ${c.sameTeam} of ${c.together} rounds, so this partly compares cars.`}</p>`}`;

      const codeA = drv[a].code, codeB = drv[b].code;
      fetchLatestOpenF1Pace().then((pace) => {
        const slot = $("#h2h-openf1-pace");
        if (!slot || !pace?.stats) return;
        const pa = pace.stats[codeA], pb = pace.stats[codeB];
        if (!pa || !pb) return;
        const fmtS = (v) => (Number.isFinite(v) && v > 0 ? `${v.toFixed(3)}s` : "–");
        const deltaStr = (va, vb) => (Number.isFinite(va) && Number.isFinite(vb)
          ? `${va - vb >= 0 ? "+" : ""}${(va - vb).toFixed(3)}s`
          : "–");
        slot.innerHTML = `
          <div class="h2h-tel-box">
            <div class="pw-subhead"><span>OPENF1 LATEST PACE &amp; SPEED TRAP · ${esc(pace.label)}</span><span>${esc(codeA)} VS ${esc(codeB)}</span></div>
            <div class="h2h-tel-grid">
              <div><span>BEST LAP</span><b class="num">${fmtS(pa.bestLap)}</b> / <b class="num">${fmtS(pb.bestLap)}</b><small class="num">Δ ${deltaStr(pa.bestLap, pb.bestLap)}</small></div>
              <div><span>SPEED TRAP</span><b class="num">${pa.stSpeed || "–"} km/h</b> / <b class="num">${pb.stSpeed || "–"} km/h</b><small class="num">${pa.stSpeed && pb.stSpeed ? `${pa.stSpeed - pb.stSpeed >= 0 ? "+" : ""}${pa.stSpeed - pb.stSpeed} km/h` : ""}</small></div>
              <div><span>BEST S1 / S2 / S3</span><b class="num">${fmtS(pa.s1)} · ${fmtS(pa.s2)} · ${fmtS(pa.s3)}</b><small class="num">${esc(codeB)}: ${fmtS(pb.s1)} · ${fmtS(pb.s2)} · ${fmtS(pb.s3)}</small></div>
            </div>
          </div>`;
      }).catch(() => {});
    };
    $("#h2h-a").onchange = showDrv;
    $("#h2h-b").onchange = showDrv;
    showDrv();

    // 3. Constructor vs. Constructor Battle Arena
    const teams = teamStandings(season).map((t) => t.team);
    const tOpts = (sel) => teams.map((tid) => `<option value="${esc(tid)}"${tid === sel ? " selected" : ""}>${esc(teamName(tid))}</option>`).join("");
    $("#h2h-team-vs").innerHTML = `
      <div class="simbar" style="margin:.4rem 0 .8rem">
        <label class="select">Constructor A <select id="h2h-ta">${tOpts(teams[0])}</select></label>
        <label class="select">Constructor B <select id="h2h-tb">${tOpts(teams[1] || teams[0])}</select></label>
      </div>
      <div id="h2h-team-res"></div>`;

    const showTeams = () => {
      const ta = $("#h2h-ta").value, tb = $("#h2h-tb").value;
      if (ta === tb) { $("#h2h-team-res").innerHTML = `<p class="fine">Pick two different constructors.</p>`; return; }
      const tc = compareTeams(season, ta, tb);
      const colA = colour(ta), colB = colour(tb);
      const row = (label, html) => `<tr><th scope="row">${label}</th><td>${html}</td></tr>`;
      $("#h2h-team-res").innerHTML = `
        <div class="h2h-vs-banner">
          <div class="h2h-side" style="--team:${colA}"><span class="tick" style="background:${colA}"></span><div><b>${esc(teamName(ta))}</b><span>${Math.round(tc.points.a)} PTS</span></div></div>
          <span class="h2h-vs-badge">VS</span>
          <div class="h2h-side right" style="--team:${colB}"><div><b>${esc(teamName(tb))}</b><span>${Math.round(tc.points.b)} PTS</span></div><span class="tick" style="background:${colB}"></span></div>
        </div>
        <div class="tablewrap"><table class="simtable"><tbody>
          ${row("Championship points (inc. sprints)", split(tc.points.a, tc.points.b, (v) => Math.round(v), colA, colB))}
          ${row("Race wins", split(tc.wins.a, tc.wins.b, (v) => v, colA, colB))}
          ${row("Podium finishes", split(tc.podiums.a, tc.podiums.b, (v) => v, colA, colB))}
          ${row("Pole positions", split(tc.poles.a, tc.poles.b, (v) => v, colA, colB))}
          ${row("Best car qualified ahead", split(tc.bestQualiH2H.a, tc.bestQualiH2H.b, (v) => v, colA, colB))}
          ${row("Lead car finished ahead", split(tc.leadRaceH2H.a, tc.leadRaceH2H.b, (v) => v, colA, colB))}
          ${row("Double-points finishes", split(tc.doublePts.a, tc.doublePts.b, (v) => v, colA, colB))}
          ${tc.avgQ ? row("Average qualifying slot (both cars)", split(tc.avgQ.a, tc.avgQ.b, one, colA, colB)) : ""}
          ${tc.avgF ? row("Average classified finish (both cars)", split(tc.avgF.a, tc.avgF.b, one, colA, colB)) : ""}
          ${row("Retirements (DNFs)", split(tc.dnfs.a, tc.dnfs.b, (v) => v, colA, colB))}
        </tbody></table></div>`;
    };
    $("#h2h-ta").onchange = showTeams;
    $("#h2h-tb").onchange = showTeams;
    showTeams();
  };

  const setMode = (m) => {
    mode = m;
    $("#h2h-mode-drv").setAttribute("aria-pressed", String(m === "drv"));
    $("#h2h-mode-team").setAttribute("aria-pressed", String(m === "team"));
    $("#h2h-pane-drv").hidden = m !== "drv";
    $("#h2h-pane-team").hidden = m !== "team";
  };

  $("#h2h-mode-drv").onclick = () => setMode("drv");
  $("#h2h-mode-team").onclick = () => setMode("team");
  $("#h2h-year").onchange = draw;
  draw();
}
