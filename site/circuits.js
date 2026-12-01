// Circuit outlines drawn from real car positions (data/circuits.json, made by scripts/extract_circuits.py).
// Returns "" when a circuit has no outline yet, so the page simply shows no map.

export function circuitFigure(circuits, id, caption = "") {
  const c = circuits && id ? circuits[id] : null;
  if (!c || !c.d) return "";
  const maxDim = Math.max(c.w || 1000, c.h || 600);
  const s = maxDim / 1000;
  const pad = Math.round(maxDim * 0.08);
  const [sx, sy] = c.start;
  return `<figure class="circuit">
    <svg viewBox="${-pad} ${-pad} ${c.w + pad * 2} ${c.h + pad * 2}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Outline of the circuit${caption ? `: ${caption}` : ""}">
      <path class="trk-bed" d="${c.d}" style="stroke-width:${(24 * s).toFixed(1)}"/>
      <path class="trk" d="${c.d}" pathLength="100" style="stroke-width:${(10 * s).toFixed(1)}"/>
      <path class="car-tail" d="${c.d}" pathLength="100" style="stroke-width:${(7 * s).toFixed(1)}"/>
      <path class="car" d="${c.d}" pathLength="100" style="stroke-width:${(12 * s).toFixed(1)}"/>
      <circle class="sf" cx="${sx}" cy="${sy}" r="${(16 * s).toFixed(1)}"/>
    </svg>
    ${caption ? `<figcaption>${caption}</figcaption>` : ""}
  </figure>`;
}
