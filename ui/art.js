// Eight generic prototypes, drawn as plain engineering sketches. One per category, never tied to a score.
// Same frame, line weight, two labels and one arrow in each, so none looks better made than another.
const p = (d, x = '') => `<path d="${d}" pathLength="1" class="dr" ${x}/>`;
const c = (x, y, r, k = 'dr') => `<circle cx="${x}" cy="${y}" r="${r}" pathLength="1" class="${k}"/>`;
const rr = (x, y, w, h, r = 4, k = 'dr') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" pathLength="1" class="${k}"/>`;
const label = (x, y, t) => `<text x="${x}" y="${y}" text-anchor="middle">${t}</text>`;
const arrow = (x1, x2, y) => `<path d="M${x1} ${y}H${x2}M${x2 - 7} ${y - 5}L${x2} ${y}L${x2 - 7} ${y + 5}" pathLength="1" class="dr ar"/><circle r="4" cx="${x1}" cy="${y}" class="pulse" style="--go:${x2 - x1}px"/>`;
const helix = (x, y, w) => { let a = '', b = '', r = ''; for (let i = 0; i <= 24; i++) { const X = x + w * i / 24, s = Math.sin(i / 24 * Math.PI * 3) * 15; a += (i ? 'L' : 'M') + X.toFixed(1) + ' ' + (y + s).toFixed(1); b += (i ? 'L' : 'M') + X.toFixed(1) + ' ' + (y - s).toFixed(1); if (i % 3 === 1) r += `M${X.toFixed(1)} ${(y + s).toFixed(1)}V${(y - s).toFixed(1)}`; } return p(a) + p(b) + p(r); };
const DRAW = {
  'Small-molecule medicine': () => `<g transform="rotate(-28 82 42)">${rr(48, 29, 68, 26, 13)}${p('M82 29V55')}${rr(84, 31, 30, 22, 11, 'fl')}</g>${arrow(136, 186, 42)}${p('M216 18c22 0 34 12 34 26s-12 26-34 26c8-8 10-14 4-18l-12-4v-10l12-4c6-4 4-10-4-16z')}${c(232, 33, 3)}${label(82, 92, 'capsule')}${label(230, 92, 'target')}`,
  Biologic: () => `${rr(66, 26, 34, 50, 5)}${rr(72, 13, 22, 10, 2)}${p('M75 23v3M91 23v3M66 50h34')}${rr(67, 51, 32, 24, 4, 'fl')}${arrow(124, 174, 46)}${p('M226 74V48L204 22M226 48L248 22M196 30L212 14M240 14L256 30M220 74h12')}${c(204, 14, 4)}${c(250, 12, 4)}${label(83, 92, 'vial')}${label(226, 92, 'antibody')}`,
  'Medical device': () => `${c(74, 44, 17)}${c(74, 44, 8, 'fl')}${p('M91 44c14 0 10 18 22 18s10-18 22-18')}${arrow(138, 180, 44)}${rr(192, 14, 78, 54, 6)}${rr(199, 21, 50, 32, 2)}${p('M202 38h10l5-10 7 18 6-12 4 4h12')}${c(260, 27, 3.5)}${c(260, 40, 3.5)}${p('M212 68v6h38v-6')}${label(74, 92, 'sensor')}${label(231, 92, 'monitor')}`,
  'In vitro diagnostic': () => `${p('M76 14c10 15 16 23 16 33a16 16 0 0 1-32 0c0-10 6-18 16-33z')}${p('M68 48a8 8 0 0 0 8 8')}${arrow(112, 162, 42)}${rr(178, 24, 92, 36, 8)}${rr(206, 33, 46, 18, 3)}${c(192, 42, 6, 'fl')}${p('M220 33v18M236 33v18')}${label(76, 92, 'sample')}${label(224, 92, 'test strip')}`,
  'Cell or gene therapy': () => `${helix(40, 42, 88)}${arrow(142, 186, 42)}${c(234, 42, 30)}${c(240, 46, 11, 'fl')}${c(222, 28, 4)}${c(218, 52, 3)}${c(246, 24, 3)}${label(84, 92, 'gene')}${label(234, 92, 'cell')}`,
  'Medical software': () => `${rr(52, 14, 62, 56, 4)}${p('M83 22c-16 0-22 12-20 24 1 10 8 16 20 16s19-6 20-16c2-12-4-24-20-24z')}${c(74, 42, 6, 'fl')}${arrow(132, 176, 42)}${rr(190, 14, 80, 56, 5)}${p('M190 26h80M196 20h4M204 20h4')}${rr(200, 34, 24, 26, 2)}${p('M234 38h26M234 47h18M234 56h22')}${label(83, 92, 'scan')}${label(230, 92, 'reading')}`,
  'Digital therapeutic': () => `${rr(62, 10, 42, 66, 7)}${p('M78 16h10M70 60v-8M78 60v-16M86 60v-22M94 60v-12')}${arrow(124, 174, 42)}${c(228, 24, 11)}${p('M202 72c0-20 10-30 26-30s26 10 26 30z')}${p('M216 58h7l4-8 5 14 4-6h6')}${label(83, 92, 'app')}${label(228, 92, 'patient')}`,
  'Traditional medicine': () => `${p('M82 74V34M82 50c-22 0-28-14-28-24 18 0 28 8 28 24zM82 40c0-18 12-26 28-26 0 16-8 26-28 26z')}${p('M60 32l16 14M104 20L86 36')}${arrow(128, 178, 42)}${p('M204 34h52c0 20-8 34-26 34s-26-14-26-34zM198 34h64M218 68v6h24v-6')}${p('M238 34l16-24')}${p('M208 44h44', 'style="stroke-width:1"')}${label(82, 92, 'plant')}${label(230, 92, 'extract')}`,
};
export const art = (category) => `<svg class="art" viewBox="0 0 300 100" role="img" aria-label="Generic sketch: ${category}" preserveAspectRatio="xMidYMid meet">${DRAW[category]()}</svg>`;
export const ART_LIST = Object.keys(DRAW);
