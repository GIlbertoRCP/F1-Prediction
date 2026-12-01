// 1-Click High-DPI (1200×675) Dark-Mode PNG Share Card Exporter:
// Renders crisp Orano CAD obsidian cards directly on an offscreen HTML5 Canvas for instant sharing:
//   - exportRadarCardPNG: 6-Axis Driver/Constructor Telemetry DNA Radar Comparison
//   - exportSimCardPNG: Monte Carlo Chaos Scenario Podium & Constructor Expected Points

const AXES = [
  { key: "quali", label: "QUALI PACE" },
  { key: "race", label: "RACE PACE" },
  { key: "racecraft", label: "RACECRAFT" },
  { key: "consistency", label: "CONSISTENCY" },
  { key: "points", label: "POINTS RATE" },
  { key: "reliability", label: "RELIABILITY" },
];

function drawBaseCard(ctx, W, H, eyebrow, title) {
  ctx.fillStyle = "#04060c";
  ctx.fillRect(0, 0, W, H);

  // Subtle CAD architectural grid
  ctx.strokeStyle = "rgba(255,255,255,0.045)";
  ctx.lineWidth = 1;
  for (let x = 120; x < W; x += 240) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 120; y < H; y += 180) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

  // Outer perimeter frame + Neon-Yellow top-left L-bracket
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.strokeRect(24, 24, W - 48, H - 48);
  ctx.strokeStyle = "#ffd23f";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(24, 68); ctx.lineTo(24, 24); ctx.lineTo(68, 24);
  ctx.stroke();

  // Brand & Header
  ctx.fillStyle = "#ffd23f";
  ctx.font = "700 15px 'JetBrains Mono', monospace";
  ctx.fillText(`AUTOMATA F1  //  ${eyebrow.toUpperCase()}`, 54, 66);

  ctx.fillStyle = "#f7f9fd";
  ctx.font = "600 42px 'Barlow', sans-serif";
  ctx.fillText(title.toUpperCase(), 54, 118);

  // Footer stamp
  ctx.fillStyle = "rgba(180,192,214,0.55)";
  ctx.font = "500 13px 'JetBrains Mono', monospace";
  ctx.fillText("AUTOMATA F1 TELEMETRY ENGINE · ZERO-BUILD LIVE TELEMETRY", 54, H - 44);
}

function downloadCanvas(canvas, filename) {
  const a = document.createElement("a");
  a.download = filename;
  a.href = canvas.toDataURL("image/png");
  a.click();
}

export function exportRadarCardPNG({ year, dnaA, dnaB }) {
  if (!dnaA) return;
  const W = 1200, H = 675;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  const title = dnaB ? `${dnaA.label}  VS  ${dnaB.label}` : `${dnaA.label} TELEMETRY DNA`;
  drawBaseCard(ctx, W, H, `${year} SEASON · 6-AXIS TELEMETRY DNA`, title);

  // Left: Hexagonal Holographic Radar
  const cx = 360, cy = 385, R = 195;
  const ptAt = (i, val) => {
    const a = -Math.PI / 2 + (i / AXES.length) * Math.PI * 2;
    const r = (Math.max(8, val) / 100) * R;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  };

  for (const lvl of [25, 50, 75, 100]) {
    ctx.beginPath();
    AXES.forEach((_, i) => {
      const [x, y] = ptAt(i, lvl);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.strokeStyle = lvl === 100 ? "rgba(255,255,255,0.25)" : "rgba(255,255,255,0.09)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.font = "600 13px 'JetBrains Mono', monospace";
  ctx.fillStyle = "#9aa3b5";
  ctx.textAlign = "center";
  AXES.forEach((ax, i) => {
    const [ex, ey] = ptAt(i, 100);
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ex, ey);
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.stroke();
    const [lx, ly] = ptAt(i, 118);
    ctx.fillText(ax.label, lx, ly + 4);
  });

  const drawPoly = (dna, dashed = false) => {
    ctx.save();
    ctx.beginPath();
    AXES.forEach((ax, i) => {
      const [x, y] = ptAt(i, dna.scores[ax.key]);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = dna.color;
    ctx.globalAlpha = dashed ? 0.16 : 0.26;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = dna.color;
    ctx.lineWidth = dashed ? 2.5 : 3.5;
    if (dashed) ctx.setLineDash([8, 5]);
    ctx.stroke();
    ctx.restore();
  };

  if (dnaB) drawPoly(dnaB, true);
  drawPoly(dnaA, false);

  // Right: 6-Metric Head-to-Head Breakdown Table
  ctx.textAlign = "left";
  let y = 215;
  for (const ax of AXES) {
    const va = dnaA.scores[ax.key];
    const vb = dnaB ? dnaB.scores[ax.key] : null;
    ctx.fillStyle = "rgba(12,16,26,0.85)";
    ctx.fillRect(675, y - 28, 465, 52);
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.strokeRect(675, y - 28, 465, 52);

    ctx.fillStyle = "#9aa3b5";
    ctx.font = "600 15px 'JetBrains Mono', monospace";
    ctx.fillText(ax.label, 695, y + 4);

    ctx.fillStyle = dnaA.color;
    ctx.font = "700 22px 'JetBrains Mono', monospace";
    ctx.fillText(String(va), 915, y + 6);

    if (vb != null) {
      const diff = va - vb;
      ctx.fillStyle = diff > 0 ? "#28d878" : diff < 0 ? "#ff5147" : "#9aa3b5";
      ctx.font = "600 15px 'JetBrains Mono', monospace";
      ctx.fillText(`${diff > 0 ? "+" : ""}${diff}`, 985, y + 4);

      ctx.fillStyle = dnaB.color;
      ctx.font = "700 22px 'JetBrains Mono', monospace";
      ctx.fillText(String(vb), 1065, y + 6);
    }
    y += 66;
  }

  downloadCanvas(canvas, `automata-dna-${dnaA.label.toLowerCase().replace(/\W+/g, "-")}.png`);
}

export function exportSimCardPNG({ raceTitle, scenario, nSims, top3, teams }) {
  const W = 1200, H = 675;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  drawBaseCard(ctx, W, H, `MONTE CARLO (${nSims.toLocaleString()} SIMS) · ${scenario.toUpperCase()}`, raceTitle || "RACE SIMULATOR");

  // Top 3 Projected Podium Cards
  top3.slice(0, 3).forEach((item, i) => {
    const x = 54 + i * 372, y = 162, cw = 350, ch = 185;
    ctx.fillStyle = "rgba(11,15,25,0.9)";
    ctx.fillRect(x, y, cw, ch);
    ctx.strokeStyle = "rgba(255,255,255,0.1)";
    ctx.strokeRect(x, y, cw, ch);
    ctx.fillStyle = item.color;
    ctx.fillRect(x, y, cw, 5);

    ctx.fillStyle = "#9aa3b5";
    ctx.font = "600 14px 'JetBrains Mono', monospace";
    ctx.fillText(`PROJECTED P${i + 1}`, x + 22, y + 36);

    ctx.fillStyle = "#f7f9fd";
    ctx.font = "700 44px 'Barlow', sans-serif";
    ctx.fillText(item.code, x + 22, y + 96);

    ctx.fillStyle = item.color;
    ctx.font = "700 32px 'JetBrains Mono', monospace";
    ctx.fillText(`${Math.round(item.win * 100)}% WIN`, x + 22, y + 138);

    ctx.fillStyle = "#5ce1e6";
    ctx.font = "500 14px 'JetBrains Mono', monospace";
    ctx.fillText(`PODIUM ${Math.round(item.podium * 100)}%  ·  AVG P${item.avg.toFixed(1)}`, x + 22, y + 166);
  });

  // Constructor Expected Points Bars
  ctx.fillStyle = "#ffd23f";
  ctx.font = "700 14px 'JetBrains Mono', monospace";
  ctx.fillText("CONSTRUCTOR EXPECTED POINTS", 54, 396);
  const maxPts = Math.max(1, ...teams.map((t) => t.expPts));
  teams.slice(0, 5).forEach((t, i) => {
    const y = 426 + i * 40;
    ctx.fillStyle = "#f4f6fb";
    ctx.font = "600 16px 'Barlow', sans-serif";
    ctx.fillText(t.name, 54, y + 14);

    ctx.fillStyle = "rgba(255,255,255,0.07)";
    ctx.fillRect(250, y, 760, 18);
    ctx.fillStyle = t.color;
    ctx.fillRect(250, y, Math.max(12, (t.expPts / maxPts) * 760), 18);

    ctx.fillStyle = "#f4f6fb";
    ctx.font = "700 15px 'JetBrains Mono', monospace";
    ctx.fillText(`${t.expPts.toFixed(1)} PTS`, 1030, y + 14);
  });

  downloadCanvas(canvas, `automata-sim-${scenario}.png`);
}
