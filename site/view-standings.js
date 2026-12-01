// Season Standings & Constructors Hub:
// Dual WDC + WCC championship spotlights, visual Constructor Garage cards with driver points splits,
// team pace & reliability bars, cumulative points trajectory curves, and expanded telemetry tables.

import { sfx } from "./fx.js";
import { lineChart } from "./linechart.js";
import { colour, teamName } from "./names.js";
import { computeBumpSeries, renderBumpChartSVG, renderSeasonHeatmapHTML } from "./season-visuals.js";
import { driverStandings, teamStandings } from "./standings.js";
import { $, drv, esc, formStrip, getShared } from "./ui.js";
import { renderSeasonDeepDive } from "./view-season-telemetry.js";

/* ---------- standings ---------- */
export const fmtPts = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

function driverTelemetry(season, id) {
  const d = season.drivers[id];
  if (!d) return { starts: 0, poles: 0, avgQ: null, avgF: null, dnfs: 0, ptsFin: 0, recent: [] };
  let starts = 0, poles = 0, qSum = 0, qN = 0, fSum = 0, fN = 0, dnfs = 0, ptsFin = 0;
  const recent = [];
  for (let i = 0; i < season.rounds.length; i++) {
    if (!d.team[i]) continue;
    starts++;
    const q = d.q?.[i];
    const f = d.f?.[i];
    if (q && q > 0) {
      qSum += q;
      qN++;
      if (q === 1) poles++;
    }
    if ((d.pts?.[i] ?? d.p?.[i] ?? 0) > 0) ptsFin++;
    if (f === 0) {
      dnfs++;
      recent.push(null);
    } else if (f && f > 0) {
      fSum += f;
      fN++;
      recent.push(f);
    }
  }
  const avgQ = qN ? qSum / qN : null;
  const avgF = fN ? fSum / fN : null;
  return {
    starts,
    poles,
    avgQ,
    avgF,
    posGain: avgQ != null && avgF != null ? avgQ - avgF : null,
    dnfs,
    reliability: starts ? Math.round(((starts - dnfs) / starts) * 100) : 100,
    ptsFinPct: starts ? Math.round((ptsFin / starts) * 100) : 0,
    recent: recent.slice(-5),
  };
}

function teamTelemetry(season, teamId, dRows) {
  let poles = 0, dnfs = 0, doublePts = 0, roundsRaced = 0, entriesTotal = 0;
  let qSum = 0, qN = 0, fSum = 0, fN = 0, podiums = 0;
  const memberPts = new Map();

  for (const [id, d] of Object.entries(season.drivers)) {
    let ptsForTeam = 0, racedForTeam = false;
    for (let i = 0; i < season.rounds.length; i++) {
      if (d.team[i] !== teamId) continue;
      racedForTeam = true;
      entriesTotal++;
      ptsForTeam += (d.pts?.[i] ?? d.p?.[i] ?? 0) + (d.spts?.[i] ?? d.s?.[i] ?? 0);
      if (d.q?.[i] > 0) { qSum += d.q[i]; qN++; if (d.q[i] === 1) poles++; }
      if (d.f?.[i] === 0) dnfs++;
      else if (d.f?.[i] > 0) { fSum += d.f[i]; fN++; if (d.f[i] <= 3) podiums++; }
    }
    if (racedForTeam) memberPts.set(id, { id, code: d.code, pts: ptsForTeam });
  }

  for (let i = 0; i < season.rounds.length; i++) {
    let entries = 0, scorers = 0;
    for (const d of Object.values(season.drivers)) {
      if (d.team[i] !== teamId) continue;
      entries++;
      if ((d.pts?.[i] ?? d.p?.[i] ?? 0) > 0) scorers++;
    }
    if (entries) {
      roundsRaced++;
      if (scorers >= 2) doublePts++;
    }
  }

  const drivers = [...memberPts.values()].sort((a, b) => b.pts - a.pts);
  const avgQ = qN ? qSum / qN : null;
  const avgF = fN ? fSum / fN : null;
  return {
    poles,
    podiums,
    dnfs,
    avgQ,
    avgF,
    posGain: avgQ != null && avgF != null ? avgQ - avgF : null,
    reliability: entriesTotal ? Math.round(((entriesTotal - dnfs) / entriesTotal) * 100) : 100,
    doublePtsPct: roundsRaced ? Math.round((doublePts / roundsRaced) * 100) : 0,
    roundsRaced,
    drivers,
  };
}

export async function renderStandings() {
  const el = $("#standings-body");
  if (!el) return;
  const data = await getShared("data/h2h.json");
  const years = Object.keys(data).sort((a, b) => b - a);
  el.innerHTML = `
    <div class="sn-topbar">
      <div class="simbar" style="margin:0">
        <label class="select">Season <select id="st-year">${years.map((y) => `<option>${y}</option>`).join("")}</select></label>
        <span class="seg" role="group" aria-label="Standings focus">
          <button type="button" id="st-both" aria-pressed="true">Drivers + Teams</button>
          <button type="button" id="st-d" aria-pressed="false">Drivers</button>
          <button type="button" id="st-c" aria-pressed="false">Constructors</button>
        </span>
      </div>
      <p class="fine sn-round-tag" id="st-note"></p>
    </div>

    <div class="hq-view-tabs" role="tablist" aria-label="Season telemetry sections">
      <button type="button" class="hq-vtab active" data-snv="all">ALL TELEMETRY</button>
      <button type="button" class="hq-vtab" data-snv="dna">DRIVER / TEAM DNA</button>
      <button type="button" class="hq-vtab" data-snv="river">RIVER &amp; HEATMAP</button>
      <button type="button" class="hq-vtab" data-snv="ledger">GARAGE &amp; LEDGER</button>
    </div>

    <!-- Deep-Dive Driver & Constructor Telemetry Analytics (World Tour, DNA Radar, Rings, Donut, Histogram) -->
    <div id="st-deepdive" data-jump="Telemetry Profile" data-sncat="dna"></div>

    <!-- Dual WDC + WCC Championship Spotlight Cards -->
    <div class="sn-spotlights" id="st-spotlights" data-jump="WDC + WCC" data-sncat="dna"></div>

    <!-- Animated Championship Position River (Round-by-Round Bump Chart) -->
    <div class="sn-chart-card" id="st-bump-card" data-jump="Position River" data-sncat="river">
      <div class="sn-chart-head">
        <span class="pw-subhead" style="margin:0"><span>CHAMPIONSHIP POSITION RIVER · ROUND-BY-ROUND LEAD CHANGES (HOVER TO ISOLATE)</span></span>
        <span class="seg" role="group" aria-label="Bump chart series">
          <button type="button" id="st-bmp-d" aria-pressed="true">Top 10 Drivers</button>
          <button type="button" id="st-bmp-c" aria-pressed="false">Constructors</button>
        </span>
      </div>
      <div id="st-bump"></div>
    </div>

    <!-- Full-Grid 20 × N Season Telemetry Heatmap Matrix -->
    <div class="sn-chart-card" id="st-heatmap-card" data-jump="Grid Matrix" data-sncat="river">
      <div class="sn-chart-head">
        <span class="pw-subhead" style="margin:0"><span>SEASON TELEMETRY HEATMAP MATRIX (CLICK ANY DRIVER TO INSPECT)</span></span>
        <span class="seg" role="group" aria-label="Heatmap metric">
          <button type="button" id="st-hm-fin" aria-pressed="true">Finish</button>
          <button type="button" id="st-hm-q" aria-pressed="false">Quali</button>
          <button type="button" id="st-hm-g" aria-pressed="false">Pos Gain</button>
        </span>
      </div>
      <div id="st-heatmap"></div>
    </div>

    <!-- Cumulative Championship Trajectory Chart -->
    <div class="sn-chart-card" id="st-chart-card" data-jump="Points Curve" data-sncat="river">
      <div class="sn-chart-head">
        <span class="pw-subhead" style="margin:0"><span>CUMULATIVE POINTS TRAJECTORY</span></span>
        <span class="seg" role="group" aria-label="Chart series">
          <button type="button" id="st-ch-d" aria-pressed="true">Top 6 Drivers</button>
          <button type="button" id="st-ch-c" aria-pressed="false">Top 6 Constructors</button>
        </span>
      </div>
      <div id="st-chart"></div>
    </div>

    <!-- Constructor Garage Cards (Teams visual grid with driver contribution split & reliability) -->
    <div id="st-garage-wrap" data-jump="Constructors" data-sncat="ledger">
      <div class="pw-subhead" style="margin-top:1.5rem"><span>CONSTRUCTORS GARAGE &amp; TEAM TELEMETRY</span><span>CLICK ANY TEAM TO INSPECT TELEMETRY</span></div>
      <div class="sn-garage-grid" id="st-garage"></div>
    </div>

    <!-- Full Telemetry Standings Table -->
    <div id="st-table" data-jump="Full Ledger" data-sncat="ledger"></div>`;

  let mode = "both";     // "both" | "d" | "c"
  let chartKind = "d";   // "d" | "c"
  let bumpKind = "driver";
  let hmMode = "finish";

  const drawBump = (season) => {
    const box = $("#st-bump", el);
    if (!box) return;
    const series = computeBumpSeries(season, bumpKind);
    box.innerHTML = renderBumpChartSVG(series, season.rounds);
    const groups = [...box.querySelectorAll(".bmp-series")];
    groups.forEach((g) => {
      g.addEventListener("pointerenter", () => {
        groups.forEach((o) => o.classList.toggle("is-dim", o !== g));
        g.classList.add("is-hi");
        sfx.tick(860);
      });
      g.addEventListener("pointerleave", () => {
        groups.forEach((o) => o.classList.remove("is-dim", "is-hi"));
      });
    });
  };

  const drawHeatmap = (season, dRows) => {
    const box = $("#st-heatmap", el);
    if (!box) return;
    box.innerHTML = renderSeasonHeatmapHTML(season, dRows, hmMode);
    box.querySelectorAll("tr[data-hm-drv]").forEach((tr) => {
      tr.onclick = () => {
        const drvId = tr.dataset.hmDrv;
        const year = $("#st-year").value;
        sfx.pulse(560);
        renderSeasonDeepDive($("#st-deepdive", el), data, year, { initialKind: "driver", initialId: drvId });
        $("#st-deepdive", el)?.scrollIntoView({ behavior: "smooth", block: "start" });
      };
    });
  };

  const drawChart = (season, dRows, tRows) => {
    const rows = chartKind === "d" ? dRows : tRows;
    const seen = {};
    const series = rows.slice(0, 6).map((r) => {
      const dash = chartKind === "d" && seen[r.team] ? "7 5" : null;
      seen[r.team] = true;
      return { name: chartKind === "d" ? r.code : teamName(r.team), color: colour(r.team), dash, values: r.cumulative };
    });
    lineChart($("#st-chart"), series, [""].concat(season.rounds.map((r) => String(r.round))), { unit: "points" });
  };

  const draw = () => {
    const year = $("#st-year").value, season = data[year];
    const rounds = season.rounds.length;
    const dRows = driverStandings(season);
    const tRows = teamStandings(season);
    const dStats = new Map(dRows.map((r) => [r.id, driverTelemetry(season, r.id)]));
    const tStats = new Map(tRows.map((r) => [r.team, teamTelemetry(season, r.team, dRows)]));

    $("#st-note").textContent = `${year} · ${rounds} round${rounds === 1 ? "" : "s"}${season.rounds[rounds - 1] ? ` (through ${season.rounds[rounds - 1].race})` : ""}`;

    // 0. Deep-Dive Driver & Constructor Telemetry Dashboard (defaults to Constructor or Driver based on mode)
    const ddKind = mode === "c" ? "team" : "driver";
    renderSeasonDeepDive($("#st-deepdive", el), data, year, { initialKind: ddKind });

    // 1. Dual WDC + WCC Championship Leader Spotlights
    const wdcMax = Math.max(1, dRows[0]?.points || 1);
    const wccMax = Math.max(1, tRows[0]?.points || 1);
    const renderMiniPodium = (title, items, maxV, isTeam) => `
      <div class="sn-spot-card">
        <div class="pw-subhead"><span>${title}</span><span>TOP 3 BATTLE</span></div>
        <div class="sn-spot-rows">
          ${items.slice(0, 3).map((r, idx) => {
            const col = colour(r.team);
            const label = isTeam ? teamName(r.team) : r.code;
            const gap = idx === 0 ? "LEADER" : `-${fmtPts(items[0].points - r.points)} PTS`;
            const pctW = Math.max(12, (r.points / maxV) * 100);
            const extra = isTeam
              ? `${r.wins}W · ${tStats.get(r.team).podiums} POD · ${tStats.get(r.team).reliability}% REL`
              : `${r.wins}W · ${dStats.get(r.id).poles}P · ${r.podiums} POD`;
            return `<div class="sn-spot-row ${idx === 0 ? "is-p1" : ""}" style="--team:${col}">
              <div class="ssr-top">
                <span class="ssr-id"><i class="ssr-rk num">P${idx + 1}</i><i class="tick inline" style="background:${col}"></i>${isTeam ? `<b>${esc(label)}</b>` : drv(r.id, label, "strong")}</span>
                <span class="ssr-pts num"><b>${fmtPts(r.points)}</b> <small>${gap}</small></span>
              </div>
              <div class="ssr-bar"><i style="width:${pctW.toFixed(1)}%"></i></div>
              <div class="ssr-meta num">${extra}</div>
            </div>`;
          }).join("")}
        </div>
      </div>`;

    $("#st-spotlights").innerHTML =
      renderMiniPodium("DRIVERS' CHAMPIONSHIP (WDC)", dRows, wdcMax, false) +
      renderMiniPodium("CONSTRUCTORS' CHAMPIONSHIP (WCC)", tRows, wccMax, true);

    // 2. Position River Bump Chart, Full-Grid Heatmap Matrix & Points Trajectory Chart
    drawBump(season);
    drawHeatmap(season, dRows);
    drawChart(season, dRows, tRows);

    // 3. Constructors Garage Visual Cards (shown in "both" and "c" modes)
    const showGarage = mode === "both" || mode === "c";
    $("#st-garage-wrap").hidden = !showGarage;
    if (showGarage) {
      $("#st-garage").innerHTML = tRows.map((t, idx) => {
        const col = colour(t.team);
        const tt = tStats.get(t.team);
        const barW = Math.max(4, (t.points / wccMax) * 100);
        const gap = idx === 0 ? "LEADER" : `-${fmtPts(wccMax - t.points)}`;
        const [dA, dB] = tt.drivers;
        const pairTotal = (dA?.pts || 0) + (dB?.pts || 0);
        const shareA = pairTotal > 0 ? Math.round(((dA?.pts || 0) / pairTotal) * 100) : 50;
        const gainStr = tt.posGain != null ? `${tt.posGain >= 0 ? "+" : ""}${tt.posGain.toFixed(1)}` : "–";
        const gainCls = tt.posGain > 0.2 ? "up" : tt.posGain < -0.2 ? "down" : "";

        return `<article class="garage-card ${idx === 0 ? "is-lead" : ""}" data-inspect-team="${esc(t.team)}" style="--team:${col}">
          <div class="gc-head">
            <span class="gc-rk num">P${idx + 1}</span>
            <div class="gc-name"><b>${esc(teamName(t.team))}</b><small class="num">${gap}</small></div>
            <span class="gc-pts num"><b>${fmtPts(t.points)}</b><small>PTS</small></span>
          </div>
          <div class="gc-total-bar"><i style="width:${barW.toFixed(1)}%"></i></div>
          ${dA ? `<div class="gc-split">
            <div class="gc-split-labels">
              <span>${drv(dA.id, dA.code, "strong")} <small class="num">${fmtPts(dA.pts)} (${shareA}%)</small></span>
              ${dB ? `<span><small class="num">(${100 - shareA}%) ${fmtPts(dB.pts)}</small> ${drv(dB.id, dB.code, "strong")}</span>` : ""}
            </div>
            <div class="gc-split-bar"><i style="width:${shareA}%"></i></div>
          </div>` : ""}
          <div class="gc-metrics num">
            <div><span>WINS</span><b>${t.wins}</b></div>
            <div><span>POLES</span><b>${tt.poles}</b></div>
            <div><span>PODS</span><b>${tt.podiums}</b></div>
            <div><span>2-CAR</span><b>${tt.doublePtsPct}%</b></div>
            <div><span>REL</span><b>${tt.reliability}%</b></div>
            <div><span>GAIN</span><b class="${gainCls}">${gainStr}</b></div>
          </div>
        </article>`;
      }).join("");

      // Clicking any Constructor Garage card loads that exact team into the Deep-Dive Telemetry Dashboard!
      $("#st-garage").querySelectorAll(".garage-card[data-inspect-team]").forEach((card) => {
        card.addEventListener("click", (ev) => {
          if (ev.target.closest("button[data-driver]")) return;
          renderSeasonDeepDive($("#st-deepdive", el), data, year, { initialKind: "team", initialId: card.dataset.inspectTeam });
          $("#st-deepdive", el)?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      });
    }

    // 4. Expanded Drivers / Constructors Telemetry Table
    const showDriverTable = mode === "both" || mode === "d";
    if (showDriverTable) {
      $("#st-table").innerHTML = `
        <div class="pw-subhead" style="margin-top:1.5rem"><span>DRIVERS TELEMETRY LEDGER (${dRows.length} DRIVERS)</span><span>POINTS BAR · AVG QUALI/FIN · RACECRAFT GAIN · FORM</span></div>
        <div class="tablewrap"><table class="simtable sn-table"><thead><tr>
          <th>Pos</th><th>Driver</th><th class="tl">Team</th><th class="tl">Points</th><th>Gap</th><th>Pts/Rd</th><th>W / P / Pod</th><th>Avg Q</th><th>Avg Fin</th><th>Gain</th><th>Rel</th><th class="tl">Form</th></tr></thead>
          <tbody>${dRows.map((r, i) => {
            const col = colour(r.team);
            const st = dStats.get(r.id);
            const gap = i === 0 ? "–" : `-${fmtPts(wdcMax - r.points)}`;
            const ppr = st.starts ? (r.points / st.starts).toFixed(1) : "–";
            const bw = Math.max(2, (r.points / wdcMax) * 100);
            const gain = st.posGain != null ? `${st.posGain >= 0 ? "+" : ""}${st.posGain.toFixed(1)}` : "–";
            const gainCls = st.posGain > 0.25 ? "up" : st.posGain < -0.25 ? "down" : "";
            return `<tr style="--team:${col}">
              <td class="num"><span class="sn-rk-pill ${i === 0 ? "p1" : ""}">${i + 1}</span></td>
              <td><span class="tick inline" style="background:${col}"></span>${drv(r.id, r.code, "strong")}</td>
              <td class="tl">${esc(teamName(r.team))}</td>
              <td class="tl"><div class="sn-pts-cell"><b class="num">${fmtPts(r.points)}</b><span class="sn-mini-bar"><i style="width:${bw.toFixed(1)}%"></i></span></div></td>
              <td class="num" style="color:var(--slate)">${gap}</td>
              <td class="num">${ppr}</td>
              <td class="num">${r.wins} / ${st.poles} / ${r.podiums}</td>
              <td class="num">${st.avgQ ? `P${st.avgQ.toFixed(1)}` : "–"}</td>
              <td class="num">${st.avgF ? `P${st.avgF.toFixed(1)}` : "–"}</td>
              <td class="num ${gainCls}">${gain}</td>
              <td class="num">${st.reliability}%</td>
              <td class="tl">${formStrip(st.recent)}</td>
            </tr>`;
          }).join("")}</tbody></table></div>
        <p class="fine">Gain = average places gained from qualifying grid to race finish. Rel = classified finish rate. Click any driver code for their full telemetry dossier.</p>`;
    } else {
      $("#st-table").innerHTML = `
        <div class="pw-subhead" style="margin-top:1.5rem"><span>CONSTRUCTORS TELEMETRY TABLE</span><span>PACE · RELIABILITY · DOUBLE POINTS</span></div>
        <div class="tablewrap"><table class="simtable sn-table"><thead><tr>
          <th>Pos</th><th>Constructor</th><th class="tl">Points</th><th>Gap</th><th>Pts/Rd</th><th>Wins</th><th>Poles</th><th>Podiums</th><th>Avg Q</th><th>Avg Fin</th><th>2-Car Pts</th><th>Rel</th></tr></thead>
          <tbody>${tRows.map((r, i) => {
            const col = colour(r.team);
            const tt = tStats.get(r.team);
            const gap = i === 0 ? "–" : `-${fmtPts(wccMax - r.points)}`;
            const ppr = tt.roundsRaced ? (r.points / tt.roundsRaced).toFixed(1) : "–";
            const bw = Math.max(2, (r.points / wccMax) * 100);
            return `<tr style="--team:${col}">
              <td class="num"><span class="sn-rk-pill ${i === 0 ? "p1" : ""}">${i + 1}</span></td>
              <td><span class="tick inline" style="background:${col}"></span><b>${esc(teamName(r.team))}</b></td>
              <td class="tl"><div class="sn-pts-cell"><b class="num">${fmtPts(r.points)}</b><span class="sn-mini-bar"><i style="width:${bw.toFixed(1)}%"></i></span></div></td>
              <td class="num" style="color:var(--slate)">${gap}</td>
              <td class="num">${ppr}</td>
              <td class="num">${r.wins}</td>
              <td class="num">${tt.poles}</td>
              <td class="num">${tt.podiums}</td>
              <td class="num">${tt.avgQ ? `P${tt.avgQ.toFixed(1)}` : "–"}</td>
              <td class="num">${tt.avgF ? `P${tt.avgF.toFixed(1)}` : "–"}</td>
              <td class="num">${tt.doublePtsPct}%</td>
              <td class="num">${tt.reliability}%</td>
            </tr>`;
          }).join("")}</tbody></table></div>`;
    }
  };

  const setMode = (m) => {
    mode = m;
    $("#st-both").setAttribute("aria-pressed", String(m === "both"));
    $("#st-d").setAttribute("aria-pressed", String(m === "d"));
    $("#st-c").setAttribute("aria-pressed", String(m === "c"));
    if (m === "c" && chartKind !== "c") {
      chartKind = "c";
      $("#st-ch-d").setAttribute("aria-pressed", "false");
      $("#st-ch-c").setAttribute("aria-pressed", "true");
    } else if (m === "d" && chartKind !== "d") {
      chartKind = "d";
      $("#st-ch-d").setAttribute("aria-pressed", "true");
      $("#st-ch-c").setAttribute("aria-pressed", "false");
    }
    draw();
  };

  $("#st-year").onchange = draw;
  $("#st-both").onclick = () => setMode("both");
  $("#st-d").onclick = () => setMode("d");
  $("#st-c").onclick = () => setMode("c");
  $("#st-ch-d").onclick = () => { chartKind = "d"; $("#st-ch-d").setAttribute("aria-pressed", "true"); $("#st-ch-c").setAttribute("aria-pressed", "false"); draw(); };
  $("#st-ch-c").onclick = () => { chartKind = "c"; $("#st-ch-d").setAttribute("aria-pressed", "false"); $("#st-ch-c").setAttribute("aria-pressed", "true"); draw(); };
  $("#st-bmp-d").onclick = () => { bumpKind = "driver"; $("#st-bmp-d").setAttribute("aria-pressed", "true"); $("#st-bmp-c").setAttribute("aria-pressed", "false"); sfx.tick(820); drawBump(data[$("#st-year").value]); };
  $("#st-bmp-c").onclick = () => { bumpKind = "team"; $("#st-bmp-d").setAttribute("aria-pressed", "false"); $("#st-bmp-c").setAttribute("aria-pressed", "true"); sfx.tick(820); drawBump(data[$("#st-year").value]); };
  const setHm = (m) => {
    hmMode = m;
    $("#st-hm-fin").setAttribute("aria-pressed", String(m === "finish"));
    $("#st-hm-q").setAttribute("aria-pressed", String(m === "quali"));
    $("#st-hm-g").setAttribute("aria-pressed", String(m === "gain"));
    sfx.tick(820);
    const s = data[$("#st-year").value];
    drawHeatmap(s, driverStandings(s));
  };
  $("#st-hm-fin").onclick = () => setHm("finish");
  $("#st-hm-q").onclick = () => setHm("quali");
  $("#st-hm-g").onclick = () => setHm("gain");
  el.querySelectorAll("[data-snv]").forEach((btn) => {
    btn.onclick = () => {
      const cat = btn.dataset.snv;
      el.querySelectorAll("[data-snv]").forEach((b) => b.classList.toggle("active", b === btn));
      el.querySelectorAll("[data-sncat]").forEach((sec) => {
        sec.hidden = cat !== "all" && sec.dataset.sncat !== cat;
      });
      sfx.tick(800);
    };
  });
  draw();
}
