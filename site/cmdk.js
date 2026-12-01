// Telemetry Command Palette (Cmd+K / Ctrl+K / "/"):
// Instant fuzzy search & jump across Stations, Drivers, Constructors, 26 3D Wireframe Circuits,
// Race Archive entries, and Stage/Audio quick actions.

import { goToStation, setInspectMode, setOverview } from "./deck.js";
import { sfx } from "./fx.js";
import { colour, teamName } from "./names.js";
import { stage } from "./stage3d.js";
import { driverName, esc, getShared, store } from "./ui.js";

function switchSubTab(stationId, paneId) {
  goToStation(stationId);
  const btn = document.querySelector(`.hub-tab[data-pane="${paneId}"]`);
  if (btn) btn.click();
}

function focusSeasonEntity(kind, id) {
  switchSubTab("season", "sn-pane-standings");
  requestAnimationFrame(() => {
    const kindBtn = document.getElementById(kind === "team" ? "dt-kind-t" : "dt-kind-d");
    if (kindBtn) kindBtn.click();
    const sel = document.getElementById("dt-select");
    if (sel) {
      sel.value = id;
      sel.dispatchEvent(new Event("change"));
    }
    const scroller = document.querySelector("#season .station-scroll");
    if (scroller) scroller.scrollTo({ top: 0, behavior: "smooth" });
  });
}

function jumpCircuit3D(cid) {
  setInspectMode(true);
  if (store.circuits?.[cid]) {
    stage.setCircuit(store.circuits[cid], ["#e10600", "#5ce1e6", "#28d878", "#ffd23f", "#b95cf4"], cid);
    const pill = document.getElementById("hud-circuit");
    if (pill) pill.textContent = `3D STAGE · ${cid.replace(/_/g, " ").toUpperCase()}`;
    document.querySelectorAll("#inspect-circuits .ic-chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.cid === cid);
    });
  }
}

function scoreMatch(item, q) {
  if (!q) return 1;
  const hay = item.search;
  if (hay.startsWith(q)) return 100;
  if (hay.includes(` ${q}`)) return 80;
  if (hay.includes(q)) return 60;
  // Subsequence fuzzy match
  let qi = 0;
  for (let i = 0; i < hay.length && qi < q.length; i++) {
    if (hay[i] === q[qi]) qi++;
  }
  return qi === q.length ? 30 : 0;
}

export function initCommandPalette({ index } = {}) {
  const modal = document.getElementById("cmdk-modal");
  const input = document.getElementById("cmdk-input");
  const list = document.getElementById("cmdk-list");
  const trigger = document.getElementById("hud-cmdk-btn");
  const closeBtn = document.getElementById("cmdk-close");
  if (!modal || !input || !list) return;

  let items = [];
  let filtered = [];
  let activeIdx = 0;
  let open = false;
  let built = false;

  async function ensureItems() {
    if (built) return;
    built = true;
    const out = [];

    const add = (group, title, sub, badge, color, keywords, run) => {
      out.push({
        group,
        title,
        sub,
        badge,
        color: color || null,
        search: `${title} ${sub} ${badge} ${keywords || ""}`.toLowerCase(),
        run,
      });
    };

    // 1. Stations & Sub-Tabs
    add("STATIONS", "00 · 3D F1 Showcase", "Full-viewport interactive 3D wireframe F1 car & glowing subsystems", "00", "#ffd23f", "showcase home 3d car visuals", () => goToStation("showcase"));
    add("STATIONS", "01 · Telemetry HQ", "Live race & qualifying timing tower, speed trap, weather & pace", "01", "#5ce1e6", "hq live telemetry timing", () => goToStation("hq"));
    add("STATIONS", "02 · F1 TV Replay", "24-microsector data channel, 2D circuit map & ghost cars", "02", "#b95cf4", "replay microsectors data channel", () => goToStation("replay"));
    add("STATIONS", "03 · Telemetry Lab", "ATLAS 5-channel car traces, track dominance, GG-diagram & live odds", "03", "#ffd23f", "pitwall atlas traces gg gforce", () => goToStation("pitwall"));
    add("STATIONS", "04 · Season Telemetry", "Driver & Constructor deep-dive telemetry, standings & battle arena", "04", "#28d878", "season standings constructors", () => switchSubTab("season", "sn-pane-standings"));
    add("STATIONS", "04 · Teammate & Constructor H2H", "Garage battle arena & OpenF1 head-to-head speed telemetry", "H2H", "#28d878", "head to head teammates", () => switchSubTab("season", "sn-pane-h2h"));
    add("STATIONS", "04 · Race Archive", "Every scored Grand Prix result & forecast audit", "ARC", "#28d878", "races archive history", () => switchSubTab("season", "sn-pane-races"));
    add("STATIONS", "05 · Race Forecast", "Calibrated pre-race win probabilities & timing tower", "05", "#e10600", "forecast odds predictions", () => switchSubTab("forecast", "fc-pane-race"));
    add("STATIONS", "05 · Championship Projections", "10,000-season WDC/WCC Monte Carlo title odds", "WDC", "#e10600", "championship title odds", () => switchSubTab("forecast", "fc-pane-champ"));
    add("STATIONS", "05 · Model Track Record", "Calibration honesty corridor & append-only log audit", "LOG", "#e10600", "record calibration brier", () => switchSubTab("forecast", "fc-pane-record"));
    add("STATIONS", "06 · Race Simulator", "Interactive 50k Monte Carlo grid & DNF simulator", "06", "#ff7a18", "sim simulator monte carlo", () => goToStation("sim"));

    // 2. Drivers & Constructors from h2h.json (latest season)
    const h2h = await getShared("data/h2h.json").catch(() => null);
    if (h2h) {
      const latestYear = Object.keys(h2h).sort().pop();
      const season = h2h[latestYear];
      if (season?.drivers) {
        const seenTeams = new Set();
        for (const [id, d] of Object.entries(season.drivers)) {
          let tid = null;
          for (let i = d.team.length - 1; i >= 0; i--) if (d.team[i]) { tid = d.team[i]; break; }
          const col = tid ? colour(tid) : "#5ce1e6";
          const name = driverName(id);
          const tname = tid ? teamName(tid) : "";
          add("DRIVERS", name, `${d.code || id.slice(0, 3).toUpperCase()} · ${tname} (${latestYear} Telemetry)`, d.code || "DRV", col, `${id} ${tname}`, () => focusSeasonEntity("driver", id));
          if (tid && !seenTeams.has(tid)) {
            seenTeams.add(tid);
            add("CONSTRUCTORS", tname, `Constructor Deep-Dive Telemetry (${latestYear})`, "TEAM", col, tid, () => focusSeasonEntity("team", tid));
          }
        }
      }
    }

    // 3. All 26 3D Wireframe Circuits
    if (store.circuits) {
      for (const cid of Object.keys(store.circuits).sort()) {
        const label = cid.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
        add("3D CIRCUITS", label, "Launch 3D Orbit wireframe & S1/S2/S3 sector stage", "3D", "#5ce1e6", `circuit track map ${cid}`, () => jumpCircuit3D(cid));
      }
    }

    // 4. Recent Races
    if (index?.races?.length) {
      for (const r of index.races.slice(0, 24)) {
        add("RACES", `${r.season} R${String(r.round).padStart(2, "0")} · ${r.race}`, `${r.date || ""} · Winner: ${r.winner || "Pending"}`, `R${r.round}`, "#e10600", `${r.circuit || ""} ${r.winner || ""}`, () => {
          switchSubTab("season", "sn-pane-races");
          location.hash = `#race-${r.season}-${r.round}`;
        });
      }
    }

    // 5. Quick Actions
    add("ACTIONS", "Launch Live Race Watch Mode", "Full-screen 70/30 Tactical/Thermal circuit map + Pit Rejoin HUD", "⛶", "#5ce1e6", "watch mode live map theater", () => { goToStation("hq"); setTimeout(() => document.getElementById("hq-watch-btn")?.click(), 120); });
    add("ACTIONS", "Toggle 3D Orbit Showcase", "Inspect wireframe circuit with free camera orbit & zoom", "V", "#5ce1e6", "orbit 3d wireframe", () => setInspectMode(!document.body.classList.contains("inspect-3d")));
    add("ACTIONS", "Open Sector Overview Grid", "View all 6 telemetry & simulation stations", "M", "#5ce1e6", "grid overview map", () => setOverview(true));
    add("ACTIONS", "Toggle Telemetry SFX", "Synthesized Web Audio hover & transition cues", "SFX", "#ffd23f", "audio sound mute", () => document.getElementById("hud-audio-btn")?.click());
    add("ACTIONS", "3D Stage Lighting: Safety Car", "Switch 3D wireframe ambient illumination to Amber SC", "SC", "#ffd23f", "flag yellow amber", () => { stage.setFlagMode("SC"); sfx.pulse(440); });
    add("ACTIONS", "3D Stage Lighting: Red Flag", "Switch 3D wireframe ambient illumination to Crimson Red", "RED", "#ff3b30", "flag red", () => { stage.setFlagMode("RED"); sfx.pulse(320); });
    add("ACTIONS", "3D Stage Lighting: Green Track", "Restore normal telemetry stage illumination", "GRN", "#28d878", "flag green clear", () => { stage.setFlagMode("GREEN"); sfx.pulse(620); });

    items = out;
  }

  function renderList() {
    const q = input.value.trim().toLowerCase();
    filtered = items
      .map((it) => ({ it, s: scoreMatch(it, q) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, q ? 28 : 16)
      .map((x) => x.it);

    if (activeIdx >= filtered.length) activeIdx = 0;

    if (!filtered.length) {
      list.innerHTML = `<div class="cmdk-empty">No telemetry match for <code>${esc(input.value)}</code></div>`;
      return;
    }

    let lastGroup = "";
    list.innerHTML = filtered.map((it, i) => {
      const hdr = it.group !== lastGroup ? `<div class="cmdk-group">${esc(it.group)}</div>` : "";
      lastGroup = it.group;
      return `${hdr}<button type="button" class="cmdk-item${i === activeIdx ? " is-active" : ""}" data-idx="${i}">
        <span class="cmdk-dot" style="background:${it.color || "#5ce1e6"}"></span>
        <span class="cmdk-main"><b>${esc(it.title)}</b><small>${esc(it.sub)}</small></span>
        <span class="cmdk-badge num">${esc(it.badge)}</span>
      </button>`;
    }).join("");

    list.querySelectorAll(".cmdk-item").forEach((btn) => {
      btn.onpointerenter = () => {
        const idx = Number(btn.dataset.idx);
        if (idx !== activeIdx) {
          activeIdx = idx;
          list.querySelectorAll(".cmdk-item").forEach((b, j) => b.classList.toggle("is-active", j === activeIdx));
          sfx.tick(900);
        }
      };
      btn.onclick = () => execute(Number(btn.dataset.idx));
    });
  }

  function execute(idx) {
    const it = filtered[idx];
    if (!it) return;
    setOpen(false);
    sfx.pulse(640);
    it.run();
  }

  async function setOpen(next) {
    open = Boolean(next);
    modal.hidden = !open;
    modal.classList.toggle("open", open);
    if (open) {
      await ensureItems();
      input.value = "";
      activeIdx = 0;
      renderList();
      sfx.pulse(540);
      requestAnimationFrame(() => input.focus());
    } else {
      sfx.tick(620);
    }
  }

  trigger?.addEventListener("click", () => setOpen(true));
  closeBtn?.addEventListener("click", () => setOpen(false));
  modal.addEventListener("click", (e) => { if (e.target === modal) setOpen(false); });
  input.addEventListener("input", () => { activeIdx = 0; renderList(); });

  window.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      setOpen(!open);
      return;
    }
    if (!open && e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) {
      e.preventDefault();
      setOpen(true);
      return;
    }
    if (!open) return;
    if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filtered.length) {
        activeIdx = (activeIdx + 1) % filtered.length;
        renderList();
        list.querySelector(".cmdk-item.is-active")?.scrollIntoView({ block: "nearest" });
        sfx.tick(880);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filtered.length) {
        activeIdx = (activeIdx - 1 + filtered.length) % filtered.length;
        renderList();
        list.querySelector(".cmdk-item.is-active")?.scrollIntoView({ block: "nearest" });
        sfx.tick(820);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      execute(activeIdx);
    }
  });
}
