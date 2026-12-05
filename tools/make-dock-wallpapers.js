// Minimal abstract wallpapers for PhoneDock: layered folds, waves, soft orbs and ribbons, drawn as SVG and saved as
// 2000x2000 JPEGs plus 240x240 thumbnails.
//   node tools/make-dock-wallpapers.js <outDir>   (needs playwright-core and Microsoft Edge)
const { chromium } = require('playwright-core');
const OUT = process.argv[2];

// a wave band from the left edge to the right, closed to the bottom
function wave(y, amp, phase, freq, n = 4) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const x = (i / n) * 2400 - 200;
    pts.push([x, y + Math.sin(i * freq + phase) * amp]);
  }
  let d = `M-200,2400 L${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], mx = (x0 + x1) / 2;
    d += ` C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
  }
  return d + ' L2200,2400 Z';
}
const grain = (o) => `<filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 ${o} 0"/></filter>`;
const shadow = `<filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="-18" stdDeviation="34" flood-color="#000" flood-opacity=".38"/></filter>`;
const blur = (id, sd) => `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${sd}"/></filter>`;
const grad = (id, stops, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map((c, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;

// layered waves: each layer its own gradient, a soft shadow on the one above it
function layers(bg, sets, opts = {}) {
  const defs = sets.map((s, i) => grad('l' + i, s.c, s.x2 ?? 0.3, 1)).join('');
  const paths = sets.map((s, i) => `<path d="${wave(s.y, s.a, s.p, s.f, s.n)}" fill="url(#l${i})" filter="url(#s)"/>`).join('');
  return `<defs>${grad('bg', bg)}${defs}${shadow}${grain(opts.grain ?? 0.07)}</defs><rect width="2000" height="2000" fill="url(#bg)"/>${paths}`;
}
// soft orbs on a plain ground
function orbs(bg, list, opts = {}) {
  const defs = list.map((o, i) => `<radialGradient id="o${i}"><stop offset="0" stop-color="${o.c}" stop-opacity="${o.o ?? 1}"/><stop offset="1" stop-color="${o.c}" stop-opacity="0"/></radialGradient>`).join('');
  const circles = list.map((o, i) => `<circle cx="${o.x}" cy="${o.y}" r="${o.r}" fill="url(#o${i})"/>`).join('');
  const rings = (opts.rings || []).map((r) => `<circle cx="${r.x}" cy="${r.y}" r="${r.r}" fill="none" stroke="${r.c}" stroke-width="${r.w || 3}" stroke-opacity="${r.o || 0.18}"/>`).join('');
  return `<defs>${grad('bg', bg)}${defs}${grain(opts.grain ?? 0.08)}</defs><rect width="2000" height="2000" fill="url(#bg)"/>${circles}${rings}`;
}
// overlapping translucent petals (big rotated ellipses), blurred at the edges
function petals(bg, list) {
  const defs = list.map((p, i) => grad('p' + i, p.c, 1, 1)).join('');
  const shapes = list.map((p, i) => `<ellipse cx="${p.x}" cy="${p.y}" rx="${p.rx}" ry="${p.ry}" transform="rotate(${p.rot} ${p.x} ${p.y})" fill="url(#p${i})" opacity="${p.o ?? 0.85}" filter="url(#b)"/>`).join('');
  return `<defs>${grad('bg', bg)}${defs}${blur('b', 14)}${grain(0.07)}</defs><rect width="2000" height="2000" fill="url(#bg)"/>${shapes}`;
}
// diagonal silk ribbons
function ribbons(bg, list) {
  const defs = list.map((r, i) => grad('r' + i, r.c, 0.25, 1)).join('');
  const shapes = list.map((r, i) => {
    const d = `M-300,${r.y} C500,${r.y - r.bend} 1300,${r.y + r.bend} 2300,${r.y - r.tilt} L2300,${r.y - r.tilt + r.w} C1300,${r.y + r.bend + r.w * 1.3} 500,${r.y - r.bend + r.w * 0.7} -300,${r.y + r.w} Z`;
    return `<path d="${d}" fill="url(#r${i})" opacity="${r.o ?? 0.92}" filter="url(#s)"/>`;
  }).join('');
  return `<defs>${grad('bg', bg)}${defs}${shadow}${grain(0.07)}</defs><rect width="2000" height="2000" fill="url(#bg)"/>${shapes}`;
}

const WALLS = {
  // deep blue to violet folds
  fold: layers(['#0b1030', '#1a1550'], [
    { y: 700, a: 160, p: 0.4, f: 1.3, c: ['#3a2f9e', '#1d1a63'] },
    { y: 980, a: 190, p: 2.1, f: 1.1, c: ['#5a46d6', '#2b2490'] },
    { y: 1260, a: 150, p: 3.6, f: 1.4, c: ['#7d6cf0', '#3f37b8'] },
    { y: 1560, a: 120, p: 5.0, f: 1.2, c: ['#a596ff', '#5b52d6'] },
  ]),
  // teal to mint tide
  tide: layers(['#03201f', '#06312e'], [
    { y: 760, a: 130, p: 1.0, f: 1.2, c: ['#0b5a54', '#073d3a'] },
    { y: 1040, a: 160, p: 2.6, f: 1.0, c: ['#118477', '#0a5a52'] },
    { y: 1320, a: 140, p: 4.2, f: 1.3, c: ['#2bb39b', '#118477'] },
    { y: 1600, a: 110, p: 5.5, f: 1.1, c: ['#7fe0c3', '#2bb39b'] },
  ]),
  // graphite, almost monochrome
  slate: layers(['#0c0d10', '#16181d'], [
    { y: 820, a: 150, p: 0.8, f: 1.25, c: ['#24272e', '#191b20'] },
    { y: 1110, a: 170, p: 2.3, f: 1.05, c: ['#33373f', '#24272e'] },
    { y: 1400, a: 140, p: 3.9, f: 1.35, c: ['#474c56', '#33373f'] },
    { y: 1680, a: 100, p: 5.3, f: 1.15, c: ['#6b717c', '#474c56'] },
  ], { grain: 0.06 }),
  // warm sunrise folds
  dawn: layers(['#2a1036', '#4a1a3f'], [
    { y: 760, a: 150, p: 0.2, f: 1.2, c: ['#7a2a5a', '#521c46'] },
    { y: 1040, a: 180, p: 1.9, f: 1.1, c: ['#c2456a', '#7a2a5a'] },
    { y: 1320, a: 150, p: 3.3, f: 1.3, c: ['#f07a5f', '#c2456a'] },
    { y: 1600, a: 110, p: 4.8, f: 1.0, c: ['#ffc38a', '#f07a5f'] },
  ]),
  // two soft orbs on near-black
  haze: orbs(['#050508', '#0a0a12'], [
    { x: 620, y: 760, r: 900, c: '#6a3cff', o: 0.75 },
    { x: 1460, y: 1300, r: 950, c: '#1f7aff', o: 0.6 },
    { x: 1100, y: 500, r: 520, c: '#ff4fa3', o: 0.35 },
  ]),
  // one faint glow and thin rings
  halo: orbs(['#040607', '#070b0d'], [
    { x: 1000, y: 1000, r: 900, c: '#19c3a6', o: 0.42 },
  ], { rings: [{ x: 1000, y: 1000, r: 520, c: '#7fffe4', o: 0.16 }, { x: 1000, y: 1000, r: 700, c: '#7fffe4', o: 0.09 }, { x: 1000, y: 1000, r: 880, c: '#7fffe4', o: 0.05 }] }),
  // overlapping translucent petals in pink and orange
  petal: petals(['#1a0a14', '#2a0f1e'], [
    { x: 760, y: 1000, rx: 820, ry: 420, rot: -28, c: ['#ff5f8f', '#9b2c6a'], o: 0.8 },
    { x: 1240, y: 900, rx: 780, ry: 380, rot: 32, c: ['#ffa35c', '#d2416a'], o: 0.7 },
    { x: 1000, y: 1250, rx: 700, ry: 330, rot: 4, c: ['#ffd27a', '#ff6f6f'], o: 0.55 },
  ]),
  // golden silk ribbons on dark
  silk: ribbons(['#0d0a06', '#17110a'], [
    { y: 560, w: 520, bend: 340, tilt: 180, c: ['#3a250a', '#8a5d1f', '#3a250a'] },
    { y: 900, w: 560, bend: 380, tilt: 220, c: ['#5c3c10', '#d29a45', '#5c3c10'] },
    { y: 1260, w: 520, bend: 320, tilt: 160, c: ['#7a5218', '#ffd890', '#8a5d1f'] },
  ]),
};

(async () => {
  const b = await chromium.launch({ channel: 'msedge' });
  for (const [name, body] of Object.entries(WALLS)) {
    for (const [size, suffix, q] of [[2000, '', 86], [240, '-thumb', 82]]) {
      const p = await b.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
      await p.setContent(`<html><body style="margin:0;background:#000"><svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 2000 2000">${body}<rect width="2000" height="2000" filter="url(#g)"/></svg></body></html>`);
      await p.waitForTimeout(150);
      await p.screenshot({ path: `${OUT}/${name}${suffix}.jpg`, type: 'jpeg', quality: q });
      await p.close();
    }
    console.log('wrote', name);
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
