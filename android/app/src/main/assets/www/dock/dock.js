// PhoneDock: six swipeable pages fed by the PhoneBox agent.
//   Home (media, the computer, Claude) · Agents (sessions, usage, GitHub) · System · Processes · Shortcuts · Music + weather
//
// The agent is reached through "/agent/api/*": the Android shell proxies that path over USB or Wi-Fi, and only forwards
// requests that carry X-PhoneBox-Panel. On the phone the shell also pushes live frames into window.onAgentStream; the
// page polls when they stop (and always in the browser demo, whose demo.js answers these same paths).
// All text from the agent is written with textContent, never as HTML.
// Targets Chromium 83: no AbortSignal.timeout, replaceAll, replaceChildren, Array.at or top-level await. The glass lens
// (backdrop-filter with an SVG filter) needs a newer WebView and falls back to a frosted blur.
import { icon } from './icons.js';
import { BRANDS } from './brands.js';

const API = '/agent/api';
const HEADERS = { 'X-PhoneBox-Panel': '1' };
const $ = (id) => document.getElementById(id);
const $$ = (sel) => Array.prototype.slice.call(document.querySelectorAll(sel));

/** Makes an element; children are nodes or strings (strings become text, never HTML). */
function h(tag, cls, ...kids) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  for (const k of kids) if (k != null && k !== false) el.appendChild(typeof k === 'string' || typeof k === 'number' ? document.createTextNode(String(k)) : k);
  return el;
}
const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

// ------------------------------------------------------------------ transport
/** A JSON request to the agent. The deadline rejects the caller even when a half-read body would leave fetch hanging. */
function api(path, method = 'GET', timeoutMs = 5000) {
  const ctl = new AbortController();
  let timer;
  const deadline = new Promise((_, fail) => { timer = setTimeout(() => { ctl.abort(); fail(new Error('timeout')); }, timeoutMs); });
  const work = fetch(API + path, { method, headers: HEADERS, signal: ctl.signal, cache: 'no-store' })
    .then((r) => r.json().catch(() => null).then((body) => {
      if (!r.ok) { const e = new Error((body && body.error) || 'HTTP ' + r.status); e.status = r.status; throw e; }
      return body;
    }));
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

let paused = false;          // the app is in the background or the page is hidden
let fails = 0;               // failed state polls in a row: the wait grows to 10 s while the computer is away
let lastPush = 0;            // when the shell last pushed a state frame
const pushFresh = () => Date.now() - lastPush < 3000;

async function pollState() {
  if (!paused && !pushFresh()) {
    try { applyState(await api('/state')); fails = 0; }
    catch (_) { fails++; setLink(false); }
  }
  setTimeout(pollState, fails ? Math.min(10000, 1000 * Math.pow(2, fails)) : 1000);
}
async function pollWork() {
  if (!paused) { try { applyWork(await api('/work')); } catch (_) {} }
  setTimeout(pollWork, 3000);
}
async function pollApprovals() {
  if (!paused) { try { applyApprovals(await api('/approvals', 'GET', 8000)); } catch (_) {} }
  setTimeout(pollApprovals, 1500);
}
async function pollQuotas() {
  let ok = paused;
  if (!paused) { try { applyQuotas(await api('/quotas')); ok = true; } catch (_) {} }
  setTimeout(pollQuotas, ok ? 60000 : 5000); // not connected yet: try again soon
}
async function pollConfig() {
  let ok = paused;
  if (!paused) { try { applyConfig(await api('/config')); ok = true; } catch (_) {} }
  setTimeout(pollConfig, ok ? 5 * 60000 : 5000);
}
// processes only while their page is on screen (the agent samples them for whoever asks)
async function pollProcs() {
  if (!paused && pageId() === 'procs') { try { applyProcs(await api('/procs?top=60')); } catch (_) {} }
  setTimeout(pollProcs, 2000);
}

// the shell's live stream: "state" every second, "work" when sessions change
window.onAgentStream = (event, data) => {
  try {
    if (event === 'state') { lastPush = Date.now(); applyState(JSON.parse(data)); }
    else if (event === 'work') applyWork(JSON.parse(data));
  } catch (_) {}
};
const setPaused = (p) => { paused = p; if (!p) pollNow(); };
window.onAppPause = (p) => setPaused(!!p);
document.addEventListener('visibilitychange', () => setPaused(document.hidden));
function pollNow() {
  api('/state').then((s) => { fails = 0; applyState(s); }).catch(() => {});
  api('/work').then(applyWork).catch(() => {});
  api('/approvals').then(applyApprovals).catch(() => {});
}

// ------------------------------------------------------------------ pages
const pager = $('pager');
const pages = $$('.page');
let current = 0;
const pageId = () => pages[current].dataset.page;

// icons: white Phosphor glyphs (icons.js), or an app's own logo (brands.js, Simple Icons); fixed markup, never from the network
const glyph = icon;
/** An app's logo in its own colour; marks that are near-black (GitHub, Steam) are drawn white on the dark glass. */
function brandSvg(name) {
  const b = BRANDS[name];
  if (!b) return '';
  const n = parseInt(b[0].slice(1), 16), lum = 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  const fill = lum < 60 ? '#f5f5f7' : b[0];
  return '<svg class="brand" viewBox="0 0 24 24"><path style="fill:' + fill + '" d="' + b[1] + '"/></svg>';
}
function fillGlyphs(root) {
  Array.prototype.forEach.call((root || document).querySelectorAll('[data-g]:not(.page)'), (el) => { if (!el.firstChild) el.innerHTML = glyph(el.dataset.g); });
  Array.prototype.forEach.call((root || document).querySelectorAll('[data-b]'), (el) => { if (!el.firstChild) el.innerHTML = brandSvg(el.dataset.b); });
}
// Programs with no logo in brands.js (Codex, VS Code, Edge...): the icon the computer reads from the program itself. The
// agent only has it while the program runs, so the first copy seen is kept on the phone (localStorage, a small PNG).
const appIcons = {};
const appIconAsked = {};
function appIcon(proc, onReady) {
  const key = 'dock.ico.' + proc;
  let url = appIcons[proc];
  if (url === undefined) { try { url = localStorage.getItem(key); } catch (_) { url = null; } appIcons[proc] = url; }
  if (url) return url;
  if (!appIconAsked[proc]) {
    appIconAsked[proc] = true;
    fetch(`${API}/procs/icon?name=${encodeURIComponent(proc)}`, { headers: HEADERS })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (!b) return;
        const fr = new FileReader();
        fr.onload = () => { appIcons[proc] = fr.result; try { localStorage.setItem(key, fr.result); } catch (_) {} if (onReady) onReady(); };
        fr.readAsDataURL(b);
      }).catch(() => {});
  }
  return null;
}
/** A logo element for an app: its brand mark, else its program icon, else a white glyph. */
function logoEl(cls, brandName, proc, fallback, onReady) {
  const el = h('i', cls);
  if (brandName && BRANDS[brandName]) el.innerHTML = brandSvg(brandName);
  else {
    const url = proc ? appIcon(proc, onReady) : null;
    if (url) { const img = h('img', 'logo-img'); img.src = url; img.alt = ''; el.appendChild(img); }
    else el.innerHTML = glyph(fallback || 'app');
  }
  return el;
}

// ------------------------------------------------------------------ liquid glass
// Every card is glass, and so are the rail and the sheets. Each bends
// what is behind it like a slab of glass: flat in the middle, curving at the rim, so the picture near an edge is pulled
// inward and stretched. Done with backdrop-filter: url(#filter), an SVG feDisplacementMap driven by a map drawn here for
// the piece's size and corner radius. Chromium only; elsewhere, or when "Frosted" is chosen in Settings, CSS blurs.
const SVGNS = 'http://www.w3.org/2000/svg';
const LENS_CAN = /Chrome\/(\d+)/.test(navigator.userAgent) && +RegExp.$1 >= 100 && CSS.supports('backdrop-filter', 'url(#a)');
const lensDefs = (() => {
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
  svg.style.position = 'absolute';
  const defs = document.createElementNS(SVGNS, 'defs');
  svg.appendChild(defs);
  document.body.appendChild(svg);
  return defs;
})();
const glassMode = () => (localStorage.getItem('dock.glass') === 'frost' || !LENS_CAN ? 'frost' : 'liquid');
const BEZEL = 22, BEND = 44, FROST = 5;
// the displacement map: R and G hold how far (x, y) to look, 128 = nowhere; drawn at half size, stretched by feImage
function lensMap(w, h, r, bezel) {
  const k = 0.5, W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k)), R = Math.min(r * k, W / 2, H / 2), B = bezel * k;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H), d = img.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const px = x + 0.5 - W / 2, py = y + 0.5 - H / 2;
      const qx = Math.abs(px) - (W / 2 - R), qy = Math.abs(py) - (H / 2 - R);
      // distance inside the rounded rectangle's edge, and the edge's outward direction
      const depth = R - (Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)));
      let dx = 0, dy = 0;
      if (depth < B) {
        let nx, ny;
        if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; nx = qx / l; ny = qy / l; } else if (qx > qy) { nx = 1; ny = 0; } else { nx = 0; ny = 1; }
        const t = 1 - Math.max(0, depth) / B, m = t * t;
        dx = -(px < 0 ? -nx : nx) * m; dy = -(py < 0 ? -ny : ny) * m;
      }
      const i = (y * W + x) * 4;
      d[i] = 128 + 127 * dx; d[i + 1] = 128 + 127 * dy; d[i + 2] = 128; d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}
function lensFilter(w, h, r) {
  // a small piece (the controls capsule) gets a narrower rim and a gentler bend
  const bezel = Math.round(Math.min(BEZEL, Math.min(w, h) / 3)), bend = Math.round(Math.min(BEND, bezel * 2));
  const id = 'lens-' + w + 'x' + h + 'r' + Math.round(r);
  if (document.getElementById(id)) return id;
  const el = (tag, attrs) => { const n = document.createElementNS(SVGNS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
  const f = el('filter', { id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
  f.appendChild(el('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: FROST, result: 'soft' }));
  const map = el('feImage', { x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' });
  map.setAttribute('href', lensMap(w, h, r, bezel));
  f.appendChild(map);
  f.appendChild(el('feDisplacementMap', { in: 'soft', in2: 'map', scale: bend, xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent' }));
  f.appendChild(el('feColorMatrix', { in: 'bent', type: 'saturate', values: 1.6 }));
  lensDefs.appendChild(f);
  return id;
}
const lensSeen = new WeakSet();
const lensRO = window.ResizeObserver ? new ResizeObserver(() => lensSoon()) : null;
let lensTimer = 0;
function lensSoon() { clearTimeout(lensTimer); lensTimer = setTimeout(() => { lensAll(); lensWarm(); }, 120); }
// draws the lens for every card ahead of time, while the phone is idle, so changing page never waits on a map
function lensWarm() {
  if (glassMode() !== 'liquid') return;
  const todo = $$('.card').filter((el) => el.offsetWidth > 0);
  const later = window.requestIdleCallback || setTimeout;
  const step = () => {
    const el = todo.shift();
    if (!el) return;
    lensFilter(el.offsetWidth, el.offsetHeight, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
    later(step);
  };
  later(step);
}
function lensAll() {
  const on = glassMode() === 'liquid';
  document.body.classList.toggle('liquid', on);
  const used = new Set();
  $$('.glass, .card').forEach((el) => {
    if (lensRO && !lensSeen.has(el)) { lensSeen.add(el); lensRO.observe(el); }
    const pg = el.closest('.page');
    const w = el.offsetWidth, hh = el.offsetHeight;
    // cards bend only on the page on screen (the rail and sheets always); while a swipe runs, CSS turns them off
    const want = on && w > 0 && hh > 0 && (!pg || pg === pages[current]);
    if (!want) {
      if (el.dataset.lens) { el.style.backdropFilter = ''; el.style.webkitBackdropFilter = ''; delete el.dataset.lens; }
      return;
    }
    const id = lensFilter(w, hh, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
    used.add(id);
    if (el.dataset.lens !== id) { el.dataset.lens = id; el.style.backdropFilter = 'url(#' + id + ')'; }
  });
  // filters are kept (a map costs a few ms to draw; redrawing on every page change made swipes hitch), up to a cap
  const all = Array.prototype.slice.call(lensDefs.children);
  if (all.length > 48) all.filter((f) => !used.has(f.id)).slice(0, all.length - 48).forEach((f) => lensDefs.removeChild(f));
}
function renderGlass() {
  $$('#glass-seg button').forEach((b) => {
    b.classList.toggle('on', b.dataset.glass === glassMode());
    b.disabled = !LENS_CAN && b.dataset.glass === 'liquid';
  });
}
$$('#glass-seg button').forEach((b) => b.addEventListener('click', () => {
  try { localStorage.setItem('dock.glass', b.dataset.glass); } catch (_) {}
  renderGlass(); lensAll();
}));
renderGlass();

const rail = $('r-apps');
pages.forEach((p, i) => {
  const b = h('button', 'nav ' + (p.dataset.c || 'c-gray'));
  b.innerHTML = glyph(p.dataset.g);
  b.setAttribute('aria-label', p.dataset.name);
  b.addEventListener('click', () => go(i));
  rail.appendChild(b);
});
fillGlyphs();
function go(i, smooth = true) {
  pager.scrollTo({ left: i * pager.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
}
function onPage() {
  const i = Math.max(0, Math.min(pages.length - 1, Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth))));
  if (i === current && rail.children[i].classList.contains('on')) return;
  current = i;
  Array.prototype.forEach.call(rail.children, (d, j) => d.classList.toggle('on', j === i));
  // only the page on screen and its neighbours blur what is behind them: the blur is the costly part on an old phone
  pages.forEach((pg, j) => pg.classList.toggle('near', Math.abs(j - i) <= 1));
  lensAll();
  if (pageId() === 'procs') api('/procs?top=60').then(applyProcs).catch(() => {});
  if (pageId() === 'music') loadWeather();
}
pager.addEventListener('scroll', onPage, { passive: true });
// While pages move, the cards drop to plain tinted glass and the lens returns once they settle: bending eight moving
// cards every frame held the realme 3 Pro to ~32 fps, tinted glass swipes at ~55.
let moveTimer = 0;
pager.addEventListener('scroll', () => {
  document.body.classList.add('moving');
  clearTimeout(moveTimer);
  moveTimer = setTimeout(() => { document.body.classList.remove('moving'); }, 220);
}, { passive: true });
// turning the phone keeps the page that was on screen
window.addEventListener('resize', () => { go(current, false); lensSoon(); });
// Back returns to Home (the shell keeps the app open: kiosk behaviour)
window.onAndroidBack = () => { go(0); return true; };

// ------------------------------------------------------------------ formatting
const pad = (n) => String(n).padStart(2, '0');
function hour12() {
  try { if (window.Android && window.Android.is24Hour) return !window.Android.is24Hour(); } catch (_) {}
  try { return Boolean(new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12); } catch (_) { return false; }
}
function fmtRate(bps) {
  if (bps == null) return ['--', ''];
  if (bps >= 1e9) return [(bps / 1e9).toFixed(1), 'GB/s'];
  if (bps >= 1e6) return [(bps / 1e6).toFixed(bps >= 1e8 ? 0 : 1), 'MB/s'];
  if (bps >= 1e3) return [(bps / 1e3).toFixed(0), 'KB/s'];
  return [String(Math.round(bps)), 'B/s'];
}
const fmtTime = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + pad(s % 60); };
function ago(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return 'now';
  if (m < 60) return m + 'm';
  const hr = Math.floor(m / 60);
  return hr < 24 ? hr + 'h' : Math.floor(hr / 24) + 'd';
}
function until(ts) {
  const m = Math.max(0, Math.round((ts - Date.now()) / 60000));
  if (m >= 1440) return Math.floor(m / 1440) + 'd ' + Math.floor((m % 1440) / 60) + 'h';
  return m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : m + 'm';
}
function fmtMem(mb) { return mb >= 1024 ? (mb / 1024).toFixed(1) + ' GB' : Math.round(mb) + ' MB'; }
function fmtTokens(n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n); }
function fmtUptime(sec) {
  const d = Math.floor(sec / 86400), hr = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  return d ? d + 'd ' + hr + 'h' : hr ? hr + 'h ' + m + 'm' : m + 'm';
}
/** Sets an element to "value<small>unit</small>" without HTML. */
function setVal(el, value, unit) {
  el.textContent = value;
  if (unit) el.appendChild(h('small', null, unit));
}
const clamp = (v) => Math.max(0, Math.min(100, v || 0));

let toastTimer = 0;
function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

// ------------------------------------------------------------------ clock
let beat = false;
function tick() {
  const d = new Date();
  const h12 = hour12();
  const H = d.getHours();
  const rt = document.querySelector('.r-time');
  rt.textContent = (h12 ? (H % 12 || 12) : pad(H)) + ':' + pad(d.getMinutes());
  rt.appendChild(h('small', null, d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })));
  advanceMedia();
  clockTick(d);
  beat = !beat;
  $$('.s.busy, .s.shell').forEach((el) => el.classList.toggle('beat', beat));
}

// ------------------------------------------------------------------ state: link, PC, media
function setLink(on, host) {
  const link = $('link');
  link.classList.toggle('on', on);
  link.classList.toggle('off', !on);
  link.title = on ? (host || 'Connected') : 'Not connected';
  $('host').textContent = on ? prettyHost(host) : 'Not connected';
}

// Windows names machines in capitals ("DESKTOP-PC"): shown as a name, not shouted
const prettyHost = (s) => (!s ? 'Computer' : s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s);

// one history for both pages: Home draws the last minute, System the last two
const HISTORY = 120;
const hist = { cpu: [], gpu: [], ram: [], net: [], up: [] };
function push(key, v) {
  const a = hist[key];
  a.push(v == null ? 0 : v);
  if (a.length > HISTORY) a.shift();
}
/** An SVG path through the values, newest on the right, in a w×h box with headroom at the top. A history shorter than
 *  `least` points is drawn across the whole width rather than squeezed against the right edge. */
function linePath(a, max, w, ht, n, least) {
  const pts = a.slice(-n);
  const m = Math.max(2, Math.min(n, Math.max(pts.length, least || 2)));
  const step = w / (m - 1), off = m - pts.length;
  return pts.map((y, i) => (i ? 'L' : 'M') + ((off + i) * step).toFixed(1) + ' ' + (ht - 1 - (y / max) * (ht - 3)).toFixed(1)).join('');
}
/** The area under a line from linePath: closed along the bottom from where the line starts. */
function areaPath(line, w, ht) {
  if (!line || line.indexOf('L') < 0) return '';
  const x0 = line.slice(1, line.indexOf(' '));
  return line + 'L' + w + ' ' + ht + 'L' + x0 + ' ' + ht + 'Z';
}
function spark(key) {
  const a = hist[key];
  const max = key === 'net' ? Math.max(1, ...a.slice(-60)) : 100;
  const el = document.querySelector(`.stat[data-k="${key}"] .spark`);
  const line = linePath(a, max, 60, 20, 60, 20);
  el.querySelector('.sl').setAttribute('d', line);
  el.querySelector('.sa').setAttribute('d', areaPath(line, 60, 20));
}
function stat(key, value, unit, sub) {
  const el = document.querySelector(`.stat[data-k="${key}"]`);
  setVal(el.querySelector('.val'), value, unit);
  el.querySelector('.sub').textContent = sub || '';
}
function chart(key, value, unit, sub, series, max) {
  const el = document.querySelector(`.chart[data-c="${key}"]`);
  setVal(el.querySelector('.c-val'), value, unit);
  el.querySelector('.c-sub').textContent = sub || '';
  const line = linePath(hist[series[0]], max, 120, 40, HISTORY, 30);
  el.querySelector('.line').setAttribute('d', line);
  el.querySelector('.area').setAttribute('d', areaPath(line, 120, 40));
  if (series[1]) el.querySelector('.line2').setAttribute('d', linePath(hist[series[1]], max, 120, 40, HISTORY, 30));
}

let media = null, mediaAt = 0, artId = null;
function applyState(s) {
  if (!s) return;
  setLink(true, s.host);
  const pc = s.pc || {};
  const gpu = pc.gpu || null;
  const temp = (t) => (t == null ? '' : Math.round(t) + '°C');
  const watts = (w) => (w == null ? '' : Math.round(w) + ' W');
  const ramPct = pc.ramUsedGb != null && pc.ramTotalGb ? (pc.ramUsedGb / pc.ramTotalGb) * 100 : null;
  push('cpu', pc.cpu); push('gpu', gpu && gpu.util); push('ram', ramPct); push('net', pc.netDownBps); push('up', pc.netUpBps);

  const cpuSub = [temp(pc.cpuTemp), watts(pc.cpuPower)].filter(Boolean).join(' · ');
  const gpuSub = gpu ? [temp(gpu.temp), watts(gpu.power)].filter(Boolean).join(' · ') : '';
  const down = fmtRate(pc.netDownBps), up = fmtRate(pc.netUpBps);
  const ping = s.ping && s.ping.ms != null ? Math.round(s.ping.ms) + ' ms' : '';
  stat('cpu', pc.cpu == null ? '--' : Math.round(pc.cpu), '%', cpuSub);
  stat('gpu', gpu && gpu.util != null ? Math.round(gpu.util) : '--', '%', gpuSub);
  stat('ram', pc.ramUsedGb == null ? '--' : pc.ramUsedGb.toFixed(1), 'GB', pc.ramTotalGb ? 'of ' + Math.round(pc.ramTotalGb) + ' GB' : '');
  stat('net', down[0], down[1], '↑ ' + up.join(' '));
  ['cpu', 'gpu', 'ram', 'net'].forEach(spark);
  $('h-up').textContent = pc.uptimeSec ? 'up ' + fmtUptime(pc.uptimeSec) : '';

  if (pageId() === 'system') {
    chart('cpu', pc.cpu == null ? '--' : Math.round(pc.cpu), '%', [pc.cpuName, cpuSub].filter(Boolean).join(' · '), ['cpu'], 100);
    chart('gpu', gpu && gpu.util != null ? Math.round(gpu.util) : '--', '%', gpu ? [gpu.name, gpuSub, gpu.clock ? gpu.clock + ' MHz' : ''].filter(Boolean).join(' · ') : 'No GPU reported', ['gpu'], 100);
    chart('net', down[0], down[1], '↓ download · ↑ ' + up.join(' ') + ' upload' + (ping ? ' · ' + ping : ''), ['net', 'up'], Math.max(1, ...hist.net, ...hist.up));
    meters(pc);
  }
  applyMedia(s.media);
}

function meters(pc) {
  const rows = [];
  if (pc.ramTotalGb) rows.push(['Memory', pc.ramUsedGb, pc.ramTotalGb, pc.ramUsedGb.toFixed(1) + ' / ' + Math.round(pc.ramTotalGb) + ' GB', 'memory']);
  const g = pc.gpu;
  if (g && g.vramTotal) rows.push(['Video memory', g.vramUsed || 0, g.vramTotal, (g.vramUsed || 0).toFixed(1) + ' / ' + Math.round(g.vramTotal) + ' GB', 'gpu']);
  if (pc.swapTotalGb) rows.push(['Swap', pc.swapUsedGb || 0, pc.swapTotalGb, (pc.swapUsedGb || 0).toFixed(1) + ' / ' + Math.round(pc.swapTotalGb) + ' GB', 'swap']);
  for (const d of pc.disks || []) if (d.totalGb) rows.push(['Disk ' + String(d.name || '').replace(/:$/, ''), d.usedGb, d.totalGb, Math.round(d.totalGb - d.usedGb) + ' GB free', 'drive']);
  const box = clear($('meters'));
  for (const [label, used, total, text, ico] of rows) {
    const pct = clamp((used / total) * 100);
    const fill = h('i');
    fill.style.width = pct.toFixed(1) + '%';
    const row = h('div', 'meter' + (pct >= 90 ? ' hot' : ''), rowIcon(ico), h('div', 'txt', h('div', 'm-top', h('span', null, label), h('span', 'muted', text)), h('div', 'bar', fill)));
    box.appendChild(row);
  }
  $('uptime').textContent = pc.uptimeSec ? 'up ' + fmtUptime(pc.uptimeSec) : '';
}

// Browser videos report their page title: "Song (Official Music Video) Artist | Producer | Punjabi Songs 2025", with
// the channel as the artist. Pull out the song and the singer; keep the channel as the second line's tail.
const JUNK = /\s*[([]\s*(official\s*(music\s*)?(video|audio|lyrics?\s*video|visuali[sz]er)|lyrics?(\s*video)?|audio|hd|4k|visuali[sz]er|music\s*video|full\s*(video|song)(\s*song)?|video\s*song)\s*[)\]]\s*/i;
function cleanMedia(m) {
  let title = String(m.title || ''), artist = String(m.artist || ''), extra = String(m.album || '');
  let found = false;
  const j = title.match(JUNK);
  if (j) {
    const after = title.slice(j.index + j[0].length).split(/\s*[|•]\s*/)[0].trim();
    title = title.slice(0, j.index).trim();
    if (after) { extra = artist; artist = after; found = true; }
  }
  title = title.split(/\s+[|•｜]\s+/)[0].replace(/\s*#\S+/g, '').trim();
  const dash = !found && title.match(/^(.+?)\s+[-–—‐−]\s+(.+)$/);
  if (dash && (!artist || /brave|chrome|edge|firefox|opera|youtube/i.test(m.app || ''))) { extra = artist; artist = dash[1].trim(); title = dash[2].trim(); }
  // the channel is dropped when the artist already names it ("PinkPantheress · Pinkpantheress", "GABICHI, X · GABICHI")
  const flat = (x) => x.toLowerCase().replace(/\W/g, '');
  const same = (a, b) => flat(b).indexOf(flat(a)) >= 0;
  return { title: title || String(m.title || ''), sub: [artist, extra && !same(extra, artist) ? extra : ''].filter(Boolean).join(' · ') };
}
let seekingNow = false, mediaApp = null, lastTitle = null;
// which logo stands for the app that is playing
const MEDIA_BRANDS = [[/spotify/i, 'spotify'], [/brave/i, 'brave'], [/youtube music/i, 'youtubemusic'], [/youtube/i, 'youtube'], [/chrome/i, 'googlechrome'],
  [/firefox/i, 'firefoxbrowser'], [/apple music|itunes/i, 'applemusic'], [/soundcloud/i, 'soundcloud'], [/netflix/i, 'netflix'], [/discord/i, 'discord']];
const MEDIA_PROCS = [[/edge/i, 'msedge'], [/media player/i, 'Microsoft.Media.Player']];
function drawMediaLogo() {
  const hit = MEDIA_BRANDS.find(([re]) => re.test(mediaApp || ''));
  const proc = !hit && MEDIA_PROCS.find(([re]) => re.test(mediaApp || ''));
  $$('.m-logo').forEach((el) => {
    clear(el);
    let ok = false;
    if (hit) { el.innerHTML = brandSvg(hit[1]); ok = true; }
    else if (proc) {
      const url = appIcon(proc[1], drawMediaLogo);
      if (url) { const img = h('img', 'logo-img'); img.src = url; img.alt = ''; el.appendChild(img); ok = true; }
    }
    el.classList.toggle('on', ok);
  });
}
// a title that doesn't fit glides to its end and back, instead of wrapping
function setGlide(el, text) {
  el.classList.add('mq');
  const sp = h('span', null, text);
  el.replaceChildren(sp);
  requestAnimationFrame(() => {
    const over = sp.scrollWidth - el.clientWidth;
    if (el.clientWidth && over > 4) { el.style.setProperty('--mq', -(over + 16) + 'px'); el.style.setProperty('--mq-t', Math.max(8, (over + 16) / 22 + 4).toFixed(1) + 's'); }
    else { el.style.setProperty('--mq', '0px'); sp.style.animation = 'none'; }
  });
}
function applyMedia(m) {
  media = m && m.title ? m : null;
  mediaAt = Date.now();
  document.body.classList.toggle('playing', !!(media && media.playing));
  document.body.classList.toggle('can-seek', !!(media && media.canSeek && media.durMs));
  const shown = media ? cleanMedia(media) : null;
  const title = shown ? shown.title : 'Nothing playing';
  if (title !== lastTitle) { lastTitle = title; wantLyrics(); }
  $$('.m-title').forEach((el) => { if (el.dataset.t !== title) { el.dataset.t = title; setGlide(el, title); } });
  $$('.m-artist').forEach((el) => { el.textContent = shown ? shown.sub : ''; });
  $$('.m-app').forEach((el) => { el.textContent = media && media.app ? media.app : ''; });
  const app = media && media.app ? media.app : '';
  if (app !== mediaApp) { mediaApp = app; drawMediaLogo(); }
  const id = media && media.artId ? media.artId : null;
  if (id !== artId) {
    artId = id;
    // the cover: sharp in its square, and blurred across the whole card behind it
    $$('.art').forEach((img) => {
      img.classList.remove('on');
      const card = img.closest('.player');
      if (card) card.classList.remove('has-art');
      if (id) {
        img.onload = () => { img.classList.add('on'); if (card) card.classList.add('has-art'); };
        img.onerror = () => { if (card) card.classList.remove('has-art'); };
        img.src = `${API}/art?id=${encodeURIComponent(id)}`;
      } else img.removeAttribute('src');
    });
  }
  advanceMedia();
}
function mediaPos() {
  if (!media) return 0;
  const p = (media.posMs || 0) + (media.playing ? Date.now() - mediaAt : 0);
  return media.durMs ? Math.min(media.durMs, p) : p;
}
function advanceMedia() {
  if (seekingNow) return;
  const dur = media && media.durMs;
  const pos = dur ? mediaPos() : 0;
  $$('.m-bar').forEach((el) => { el.style.width = dur ? ((pos / dur) * 100).toFixed(2) + '%' : '0'; });
  $$('.m-pos').forEach((el) => { el.textContent = dur ? fmtTime(pos) : ''; });
  $$('.m-dur').forEach((el) => { el.textContent = dur ? fmtTime(dur) : ''; });
}
$$('.ctl').forEach((b) => b.addEventListener('click', () => {
  const act = b.dataset.act;
  if (act === 'playpause' && media) {
    media.posMs = (media.posMs || 0) + (media.playing ? Date.now() - mediaAt : 0);
    mediaAt = Date.now();
    media.playing = !media.playing;
    document.body.classList.toggle('playing', media.playing);
  }
  api('/media/' + act, 'POST').then(() => setTimeout(() => api('/state').then(applyState).catch(() => {}), 300)).catch(() => toast('The computer did not answer'));
}));

// drag (or tap) the progress bar to move through the track, when the player allows it
$$('.bar.seek').forEach((bar) => {
  const at = (e) => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))); };
  const show = (f) => {
    $$('.m-bar').forEach((el) => { el.style.width = (f * 100).toFixed(2) + '%'; });
    $$('.m-pos').forEach((el) => { el.textContent = fmtTime(f * media.durMs); });
  };
  const stop = () => { seekingNow = false; document.body.classList.remove('seeking'); };
  bar.addEventListener('pointerdown', (e) => {
    if (!media || !media.canSeek || !media.durMs) return;
    seekingNow = true;
    document.body.classList.add('seeking');
    try { bar.setPointerCapture(e.pointerId); } catch (_) {}
    show(at(e));
    e.preventDefault();
  });
  bar.addEventListener('pointermove', (e) => { if (seekingNow) show(at(e)); });
  bar.addEventListener('pointerup', (e) => {
    if (!seekingNow) return;
    const ms = Math.round(at(e) * media.durMs);
    stop();
    media.posMs = ms;
    mediaAt = Date.now();
    advanceMedia();
    api('/media/seek?ms=' + ms, 'POST').catch(() => toast('The player did not move'));
  });
  bar.addEventListener('pointercancel', stop);
});

// ------------------------------------------------------------------ sessions (Home: Claude only; Sessions page: every agent)
// ?all=1 shows every coding agent's sessions on Home too, not only Claude Code's
const ALL_TOOLS = new URLSearchParams(location.search).get('all') === '1';
const ORDER = { waiting: 0, busy: 1, shell: 1, failed: 2, completed: 3, stopped: 3, idle: 4, unknown: 5, stale: 5 };
const STATUS = { busy: 'Working', shell: 'Running a command', idle: 'Idle', completed: 'Completed', stopped: 'Stopped', failed: 'Failed', unknown: 'Unknown', stale: 'Quiet' };
const TOOLS = { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor', opencode: 'OpenCode', pi: 'Pi', gemini: 'Gemini', copilot: 'Copilot', workbuddy: 'WorkBuddy' };
const toolName = (t) => TOOLS[t] || (t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Agent');
const statusText = (s) => (s.status === 'waiting' ? 'Needs you' + (s.waitingFor ? ' · ' + s.waitingFor : '') : (STATUS[s.status] || s.status || ''));
const bySeverity = (a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || (b.since || 0) - (a.since || 0);

function sessionRow(s, detailed) {
  const name = s.name || s.project || 'Session';
  const line = detailed
    ? [toolName(s.tool), s.project && s.project !== name ? s.project : '', s.model, statusText(s), s.lastTool].filter(Boolean).join(' · ')
    : statusText(s);
  const txt = h('div', 'txt', h('div', 'nm', name), h('div', 'ds', line));
  if (detailed && s.contextWindow && s.lastInputTokens) {
    const pct = clamp((s.lastInputTokens / s.contextWindow) * 100);
    const fill = h('i');
    fill.style.width = pct.toFixed(1) + '%';
    txt.appendChild(h('div', 'ctx', h('div', 'bar', fill), h('span', null, fmtTokens(s.lastInputTokens) + ' / ' + fmtTokens(s.contextWindow))));
  }
  let lead = h('i', 'st');
  if (detailed) {
    const t = TOOL_LOGO[s.tool] || {};
    lead = logoEl('r-ico logo', t.brand, t.proc, TOOL_ICON[s.tool] || 'code', () => api('/work').then(applyWork).catch(() => {}));
    lead.appendChild(h('i', 'st'));
  }
  if (!detailed) txt.firstChild.dataset.st = statusText(s);
  return h('li', 's ' + (s.status || 'unknown'), lead, txt, h('span', 'ago', s.since ? ago(Date.now() - s.since) : ''));
}
// a list row's leading glyph: plain white on a faint plate, with an optional status dot on its corner
const TOOL_ICON = { claude: 'claude', codex: 'terminal', cursor: 'code', gemini: 'code', copilot: 'github', opencode: 'terminal' };
const TOOL_LOGO = { claude: { brand: 'claude' }, codex: { proc: 'Codex' }, copilot: { brand: 'github' }, cursor: { proc: 'Cursor' } };
function rowIcon(name, extra) {
  const el = h('i', 'r-ico');
  el.innerHTML = glyph(name);
  if (extra) el.appendChild(extra);
  return el;
}

function applyWork(w) {
  if (!w || !Array.isArray(w.sessions)) return;
  const all = w.sessions.slice().sort(bySeverity);
  const mine = all.filter((s) => ALL_TOOLS || s.tool === 'claude');
  const ul = clear($('sessions'));
  // Home has room for two; a session that needs you always sorts first
  mine.slice(0, 2).forEach((s) => ul.appendChild(sessionRow(s, false)));
  $('s-empty').hidden = mine.length > 0;

  const list = clear($('all-sessions'));
  all.forEach((s) => list.appendChild(sessionRow(s, true)));
  $('w-empty').hidden = all.length > 0;
  const live = all.filter((s) => s.status === 'busy' || s.status === 'shell' || s.status === 'waiting').length;
  $('w-count').textContent = !all.length ? '' : live ? (all.length > live ? all.length + ' sessions · ' : '') + live + ' working' : all.length + (all.length === 1 ? ' session' : ' sessions') + ', all quiet';
  applyGitHub(w.github);
}

function applyGitHub(g) {
  const msg = $('gh-msg');
  if (!g) { msg.hidden = false; msg.textContent = 'GitHub is not set up on the computer'; return; }
  $('gh-user').textContent = g.user ? '@' + g.user : '';
  // Home's GitHub line, and the contribution graph
  const revs = (g.reviewRequests || []).length;
  $('hx-revs').textContent = String(revs);
  $('hx-prs').textContent = String((g.myPrs || []).length);
  $('hx-notes').textContent = g.notifications != null ? String(g.notifications) : '–';
  $('hx-gh').classList.toggle('alert', revs > 0);
  const prs = (g.myPrs || []).length;
  $('hx-revs-w').textContent = $('gh-revs-w').textContent = revs === 1 ? 'review' : 'reviews';
  $('hx-prs-w').textContent = prs === 1 ? 'PR' : 'PRs';
  if (g.user) loadCalendar(g.user);
  $('gh-notes').textContent = g.notifications != null ? String(g.notifications) : '–';
  $('gh-revs').textContent = String((g.reviewRequests || []).length);
  $('gh-mine').textContent = String((g.myPrs || []).length);
  const list = clear($('gh-list'));
  const ci = { SUCCESS: 'checks pass', FAILURE: 'checks fail', ERROR: 'checks fail', PENDING: 'checks running' };
  const review = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes requested', REVIEW_REQUIRED: 'awaiting review' };
  const row = (p, own) => h('li', 'pr' + (own && /FAIL|ERROR/.test(p.Ci || p.ci || '') ? ' bad' : ''),
    rowIcon(own ? 'pr' : 'eye'),
    h('div', 'txt', h('div', 'nm', p.title || p.Title),
    h('div', 'ds', [(p.repo || p.Repo) + ' #' + (p.number || p.Number), own ? '' : 'review requested' + ((p.author || p.Author) ? ' by ' + (p.author || p.Author) : ''),
      own ? ci[(p.ci || p.Ci || '').toUpperCase()] : '', own ? review[(p.review || p.Review || '').toUpperCase()] : '', (p.draft || p.Draft) ? 'draft' : ''].filter(Boolean).join(' · '))));
  (g.reviewRequests || []).forEach((p) => list.appendChild(row(p, false)));
  (g.myPrs || []).forEach((p) => list.appendChild(row(p, true)));
  (g.notificationItems || []).forEach((n) => list.appendChild(h('li', 'pr', rowIcon('bell'),
    h('div', 'txt', h('div', 'nm', n.title), h('div', 'ds', [n.repo, n.type, n.reason].filter(Boolean).join(' · '))))));
  const empty = !list.children.length;
  msg.hidden = !(g.error || empty);
  msg.textContent = g.error ? g.error : 'Nothing needs your review';
}

$$('[data-go]').forEach((b) => b.addEventListener('click', () => { const i = pages.findIndex((p) => p.dataset.page === b.dataset.go); if (i >= 0) go(i); }));

// ------------------------------------------------------------------ GitHub contribution graph
// github.com/users/<login>/contributions, read by the app (MainActivity: /ghcal/), parsed here and kept for an hour.
let calUser = null, calAt = 0, calBusy = false;
function loadCalendar(user) {
  if (calBusy) return;
  if (user === calUser && Date.now() - calAt < 3600000) return;
  if (calUser === null) {
    try { const c = JSON.parse(localStorage.getItem('dock.ghcal') || 'null'); if (c && c.user === user) { drawCalendar(c); calUser = user; calAt = c.at; if (Date.now() - c.at < 3600000) return; } } catch (_) {}
  }
  calBusy = true;
  fetch('/ghcal/' + encodeURIComponent(user), { headers: HEADERS })
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
    .then((html) => {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const tips = {};
      doc.querySelectorAll('tool-tip[for]').forEach((t) => { tips[t.getAttribute('for')] = t.textContent || ''; });
      const days = [];
      doc.querySelectorAll('td[data-date]').forEach((td) => {
        const m = /^\s*(\d[\d,]*|No)\s+contribution/i.exec(tips[td.id] || '');
        days.push([td.dataset.date, m && m[1] !== 'No' ? parseInt(m[1].replace(/,/g, ''), 10) : 0, Number(td.dataset.level) || 0]);
      });
      if (!days.length) throw new Error('empty');
      days.sort((a, b) => (a[0] < b[0] ? -1 : 1));
      const head = /([\d,]+)\s+contributions?\s+in the last year/i.exec(doc.body ? doc.body.textContent : '');
      const c = { user, at: Date.now(), days, total: head ? parseInt(head[1].replace(/,/g, ''), 10) : days.reduce((n, d) => n + d[1], 0) };
      try { localStorage.setItem('dock.ghcal', JSON.stringify(c)); } catch (_) {}
      calUser = user; calAt = c.at;
      drawCalendar(c);
    })
    .catch(() => {
      calUser = user; calAt = Date.now() - 3300000;   // try again in five minutes
      if (!$('gh-cal').children.length) { const m = $('gh-cal-msg'); m.hidden = false; m.textContent = 'GitHub could not be reached'; }
    })
    .finally(() => { calBusy = false; });
}
function drawCalendar(c) {
  $('gh-cal-msg').hidden = true;
  const days = c.days;
  const today = new Date();
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const todayIso = iso(today);
  const box = clear($('gh-cal'));
  // the first column starts on a Sunday, as on GitHub
  const first = new Date(days[0][0] + 'T12:00');
  for (let k = 0; k < first.getDay(); k++) { const e = h('i'); e.style.visibility = 'hidden'; box.appendChild(e); }
  days.forEach(([d, n, lv]) => { const e = h('i', (lv ? 'l' + lv : '') + (d === todayIso ? ' today' : '')); e.title = n + ' on ' + d; box.appendChild(e); });
  const cols = Math.ceil((first.getDay() + days.length) / 7);
  const months = clear($('gh-months'));
  let last = -1;
  days.forEach(([d], i) => {
    const dt = new Date(d + 'T12:00'), col = Math.floor((first.getDay() + i) / 7);
    if (dt.getDate() <= 7 && dt.getMonth() !== last && col < cols - 2) {
      last = dt.getMonth();
      const sp = h('span', null, dt.toLocaleDateString(undefined, { month: 'short' }));
      sp.style.left = (col / cols * 100).toFixed(2) + '%';
      months.appendChild(sp);
    }
  });
  // streaks: today may still be empty without ending one
  let streak = 0, long = 0, run = 0, best = 0;
  for (let i = days.length - 1, started = false; i >= 0; i--) {
    if (days[i][0] > todayIso) continue;
    if (days[i][1] > 0) { streak++; started = true; } else if (started || days[i][0] !== todayIso) break;
  }
  days.forEach((d) => { run = d[1] > 0 ? run + 1 : 0; long = Math.max(long, run); best = Math.max(best, d[1]); });
  const week = days.filter((d) => d[0] <= todayIso).slice(-7).reduce((n, d) => n + d[1], 0);
  $('gh-total').textContent = c.total.toLocaleString() + ' in the last year';
  $('gs-week').textContent = String(week);
  $('gs-streak').textContent = String(streak);
  $('gs-long').textContent = String(long);
  $('gs-best').textContent = String(best);
}

// ------------------------------------------------------------------ usage (Home: Claude's limits; Agents: every provider)
function limitRow(l, short) {
  const pct = clamp(l.percent);
  const fill = h('i');
  fill.style.width = pct + '%';
  const resets = l.resetsAt ? (short ? '' : 'resets in ') + until(l.resetsAt) : (short ? '' : (l.resetDescription || ''));
  const name = short ? (l.label || '').replace(/\s+session$/i, '') : (l.label || '');
  return h('div', 'lim2' + (pct >= 90 ? ' hot' : ''),
    h('span', 'l-name', name, resets ? h('span', null, ' · ' + resets) : null),
    h('b', null, Math.round(pct) + '%'),
    h('div', 'bar', fill));
}
function applyQuotas(q) {
  const providers = q && Array.isArray(q.providers) ? q.providers : [];
  const claude = providers.find((x) => x.id === 'claude');
  const box1 = clear($('c-limits'));
  ((claude && claude.limits) || []).slice(0, 2).forEach((l) => box1.appendChild(limitRow(l, true)));
  $('c-plan').textContent = claude && claude.plan ? claude.plan : '';
  ckClaude = claude && claude.limits && claude.limits[0] ? claude.limits[0] : null;
  // Home: Codex's limits on one line
  const codex = providers.find((x) => x.id === 'codex');
  $('hx-codex').hidden = !codex;
  if (codex) {
    const logo = $('hx-codex-logo');
    if (!logo.firstChild) { const el = logoEl('badge logo', null, 'Codex', 'terminal', () => { clear(logo); api('/quotas').then(applyQuotas).catch(() => {}); }); logo.replaceChildren(...el.childNodes); }
    const box2 = clear($('hx-codex-lims'));
    (codex.limits || []).slice(0, 2).forEach((l) => {
      const pct = clamp(l.percent), bar = h('i'), fill = h('i');
      fill.style.width = pct + '%';
      bar.appendChild(fill);
      box2.appendChild(h('span', 'hx-lim' + (pct >= 90 ? ' hot' : ''), (l.label || '').replace(/\s+session$/i, '') + ' ', h('b', null, Math.round(pct) + '%'), bar));
    });
    if (!(codex.limits || []).length) box2.appendChild(h('span', null, codex.error || codex.plan || ''));
  }

  const box = clear($('providers'));
  let newest = 0;
  for (const p of providers) {
    newest = Math.max(newest, p.updatedAt || 0);
    const pl = TOOL_LOGO[p.id] || {};
    const sec = h('div', 'prov2', h('div', 'p-top', logoEl('badge logo', pl.brand, pl.proc, 'gauge', () => api('/quotas').then(applyQuotas).catch(() => {})), h('b', null, p.name || p.id), h('span', null, p.plan || '')));
    sec.dataset.id = p.id || '';
    (p.limits || []).forEach((l) => sec.appendChild(limitRow(l)));
    const c = p.codex;
    if (c && c.contextWindow && c.lastInput != null) sec.appendChild(h('div', 'note', [c.model, c.effort, 'context ' + fmtTokens(c.lastInput) + ' / ' + fmtTokens(c.contextWindow)].filter(Boolean).join(' · ')));
    if (p.extra) sec.appendChild(h('div', 'note', p.extra));
    if (p.error) sec.appendChild(h('div', 'note alert', p.error));
    box.appendChild(sec);
  }
  $('u-empty').hidden = providers.length > 0;
  $('u-updated').textContent = newest ? 'updated ' + ago(Date.now() - newest) + (Date.now() - newest < 60000 ? '' : ' ago') : '';
}

// ------------------------------------------------------------------ processes
// Programs only by default: Windows' own processes (the ones it won't let you end, or with no icon) behind "Show system".
// Ending is behind a tap: the row opens and shows End; nothing destructive sits on every row.
let procSort = 'cpu', procData = null, openProc = null, showSystem = false, openTimer = 0;
const procIcons = new Map(); // name -> object URL, or null when it has none (fetched with the panel header)
$$('.p-sort button').forEach((b) => b.addEventListener('click', () => {
  procSort = b.dataset.sort;
  $$('.p-sort button').forEach((x) => x.classList.toggle('on', x === b));
  if (procData) applyProcs(procData);
}));
$('p-all').addEventListener('click', () => {
  showSystem = !showSystem;
  $('p-all').setAttribute('aria-pressed', String(showSystem));
  if (procData) applyProcs(procData);
});
const isSystem = (g) => !!g.locked || !g.hasIcon;
function procIcon(g) {
  if (!g.hasIcon) return null;
  if (procIcons.has(g.name)) return procIcons.get(g.name);
  procIcons.set(g.name, null);
  fetch(`${API}/procs/icon?name=${encodeURIComponent(g.name)}`, { headers: HEADERS })
    .then((r) => (r.ok ? r.blob() : null))
    .then((b) => { if (b) { procIcons.set(g.name, URL.createObjectURL(b)); if (procData) applyProcs(procData); } })
    .catch(() => {});
  return null;
}
function applyProcs(d) {
  if (!d || !Array.isArray(d.groups)) return;
  procData = d;
  const msg = $('p-msg');
  // the agent's first sample after a quiet spell is empty: that is "loading", not "nothing runs"
  if (!d.groups.length) { msg.hidden = false; msg.textContent = 'Loading…'; return; }
  msg.hidden = true;
  const apps = d.groups.filter((g) => !isSystem(g));
  $('p-total').textContent = apps.length + ' programs · ' + d.total + ' processes';
  const groups = (showSystem ? d.groups : apps).slice()
    .sort((a, b) => (procSort === 'mem' ? b.memMb - a.memMb : b.cpu - a.cpu || b.memMb - a.memMb)).slice(0, 40);
  const maxCpu = Math.max(1, ...groups.map((g) => g.cpu)), maxMem = Math.max(1, ...groups.map((g) => g.memMb));
  const ul = clear($('procs'));
  for (const g of groups) {
    const url = procIcon(g);
    const ico = url ? h('img', 'p-ico') : rowIcon(isSystem(g) ? 'chip' : 'app');
    if (url) ico.src = url;
    const fill = h('i');
    fill.style.width = (procSort === 'mem' ? (g.memMb / maxMem) * 100 : (g.cpu / maxCpu) * 100).toFixed(1) + '%';
    const open = openProc === g.name;
    let tail;
    if (open) {
      tail = h('button', 'p-end', 'End');
      tail.addEventListener('click', (e) => { e.stopPropagation(); endGroup(g); });
    } else tail = h('div', 'p-num', h('b', null, g.cpu.toFixed(1) + '%'), fmtMem(g.memMb));
    const li = h('li', 'proc' + (open ? ' open' : ''),
      ico,
      h('div', 'txt', h('div', 'nm', g.title || g.name, g.count > 1 ? h('span', null, ' ×' + g.count) : null), h('div', 'bar', fill)),
      tail);
    li.addEventListener('click', () => {
      if (g.locked) { toast((g.title || g.name) + ' is part of Windows and can’t be ended here'); return; }
      openProc = open ? null : g.name;
      clearTimeout(openTimer);
      if (openProc) openTimer = setTimeout(() => { openProc = null; if (procData) applyProcs(procData); }, 5000);
      applyProcs(procData);
    });
    ul.appendChild(li);
  }
}
function endGroup(g) {
  openProc = null;
  clearTimeout(openTimer);
  api('/procs/kill?name=' + encodeURIComponent(g.name), 'POST', 6000)
    .then(() => toast('Ended ' + (g.title || g.name)))
    .catch((e) => toast(e.message && !/^HTTP|timeout/.test(e.message) ? e.message : 'Could not end ' + (g.title || g.name)))
    .then(() => setTimeout(() => api('/procs?top=60').then(applyProcs).catch(() => {}), 600));
  applyProcs(procData);
}

// ------------------------------------------------------------------ config: shortcuts and the weather's place
let cfg = null;
function applyConfig(r) {
  const c = r && (r.config || r);
  if (!c) return;
  const keyOf = (x) => JSON.stringify([x && x.shortcuts, x && x.weather, x && x.wallpaperRev]);
  const changed = !cfg || keyOf(cfg) !== keyOf(c);
  cfg = c;
  if (!changed) return;
  renderWalls();
  applyWall();
  renderKeys(c.shortcuts || []);
  loadWeather();
}
// a shortcut's name picks a flat glyph, so the grid matches the rest of the page; its emoji only when nothing fits
const KEY_GLYPHS = [
  [/terminal|powershell|\bcmd\b|shell|console/i, 'k-terminal'], [/spotify|music|player/i, 'k-headphones'], [/vs ?code|\bcode\b|editor|\bide\b/i, 'code'],
  [/files?\b|explorer|folder/i, 'k-folder'], [/browser|chrome|edge|brave|firefox|\bweb\b/i, 'k-globe'], [/calc/i, 'k-calc'],
  [/setting|control panel/i, 'k-gear'], [/snip|screenshot|capture/i, 'k-scissors'], [/task ?manager|monitor/i, 'k-pulse'],
  [/unmute|volume/i, 'k-volume'], [/mute/i, 'k-mute'], [/screen ?off|sleep|display off/i, 'k-moon'], [/lock/i, 'k-lock'], [/camera|webcam/i, 'k-camera'],
  [/shut ?down|restart|reboot|power/i, 'k-power'], [/mail|outlook|gmail/i, 'k-mail'], [/discord|chat|slack|teams|whatsapp|telegram/i, 'k-chat'],
  [/game|steam|xbox/i, 'k-game'], [/photo|image|picture/i, 'k-image'], [/download/i, 'k-download'], [/note|notepad|obsidian/i, 'k-note'],
  [/claude/i, 'claude'], [/github/i, 'github'], [/wi-?fi/i, 'k-wifi'], [/bluetooth/i, 'k-bt'], [/display|monitor|screen/i, 'k-monitor'],
];
// the logo or program icon for shortcuts that open a known app
const KEY_BRANDS = [[/spotify/i, 'spotify'], [/discord/i, 'discord'], [/whatsapp/i, 'whatsapp'], [/telegram/i, 'telegram'], [/steam/i, 'steam'],
  [/obsidian/i, 'obsidian'], [/notion/i, 'notion'], [/gmail/i, 'gmail'], [/netflix/i, 'netflix'], [/chrome/i, 'googlechrome'], [/firefox/i, 'firefoxbrowser'],
  [/brave|browser|internet|\bweb\b/i, 'brave'], [/youtube/i, 'youtube'], [/claude/i, 'claude'], [/github/i, 'github']];
const KEY_PROCS = [[/vs ?code|visual studio code/i, 'Code'], [/\bedge\b/i, 'msedge'], [/cursor/i, 'Cursor']];
function renderKeys(list) {
  const box = clear($('keys'));
  for (const k of list) {
    const face = h('span', 'k-face');
    const name = k.label || k.id || '';
    const b = KEY_BRANDS.find(([re]) => re.test(name));
    const pr = !b && KEY_PROCS.find(([re]) => re.test(name));
    const procUrl = pr ? appIcon(pr[1], () => cfg && renderKeys(cfg.shortcuts || [])) : null;
    const g = KEY_GLYPHS.find(([re]) => re.test(name));
    if (b) { const el = h('span', 'k-brand'); el.innerHTML = brandSvg(b[1]); face.appendChild(el); }
    else if (procUrl) { const img = h('img', 'k-img'); img.src = procUrl; img.alt = ''; face.appendChild(img); }
    else if (g) { const el = h('span', 'k-glyph'); el.innerHTML = glyph(g[1]); face.appendChild(el); }
    else face.appendChild(h('span', 'k-letter', name.charAt(0).toUpperCase() || '?'));
    // the program's own icon (or an uploaded picture), when the computer has one for this shortcut
    if (!b && !procUrl && k.iconRev != null) {
      const img = h('img', 'k-img');
      img.alt = '';
      img.onload = () => { face.classList.add('has-img'); };
      img.onerror = () => { img.style.display = 'none'; };
      img.src = `${API}/shortcuts/icon?id=${encodeURIComponent(k.id)}&v=${k.iconRev}`;
      face.appendChild(img);
    }
    const btn = h('button', 'key', face, h('span', 'k-label', name));
    btn.addEventListener('click', () => runKey(k, btn));
    box.appendChild(btn);
  }
  $('k-empty').hidden = list.length > 0;
}
function runKey(k, b) {
  b.classList.add('run');
  api('/run/' + encodeURIComponent(k.id), 'POST', 5000)
    .then(() => { b.classList.remove('run'); b.classList.add('ok'); setTimeout(() => b.classList.remove('ok'), 700); })
    .catch((e) => { b.classList.remove('run'); toast(e.message && !/^HTTP|timeout/.test(e.message) ? e.message : 'Could not run ' + (k.label || k.id)); });
}

// ------------------------------------------------------------------ weather (Open-Meteo; the agent relays it when the phone is offline)
function wxKind(code, day) {
  if (code === 0) return day === 0 ? 'moon' : 'sun';
  if (code <= 2) return 'part';
  if (code === 3) return 'cloud';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'rain';
}
function wxText(code) {
  if (code === 0) return 'Clear';
  if (code <= 2) return 'Partly cloudy';
  if (code === 3) return 'Cloudy';
  if (code === 45 || code === 48) return 'Fog';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'Rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'Snow';
  if (code >= 95) return 'Thunderstorm';
  return '';
}
function wxIcon(el, kind) { el.innerHTML = icon('wx-' + kind); el.className = 'wx-ico wx-' + kind; } // fixed markup, never from the network

let wxLoading = false;
async function loadWeather() {
  const w = cfg && cfg.weather;
  if (!w || w.lat == null || w.lon == null || wxLoading) return;
  const key = w.lat + ',' + w.lon;
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem('dock.wx') || 'null'); } catch (_) {}
  if (cached && cached.key === key) drawWeather(cached.data);
  if (cached && cached.key === key && Date.now() - cached.at < 14 * 60000) return;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(w.lat)}&longitude=${encodeURIComponent(w.lon)}` +
    '&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=6';
  wxLoading = true;
  try {
    let r;
    try { r = await fetch(url, { cache: 'no-store' }); }
    catch (_) { r = await fetch(`${API}/proxy?url=${encodeURIComponent(url)}`, { headers: HEADERS }); }
    const data = await r.json();
    if (!data || !data.current) throw new Error('no forecast');
    localStorage.setItem('dock.wx', JSON.stringify({ key, at: Date.now(), data }));
    drawWeather(data);
  } catch (_) {
    if (!cached) $('wx-desc').textContent = 'Weather unavailable';
  } finally { wxLoading = false; }
}
function drawWeather(d) {
  const f = cfg && cfg.weather && cfg.weather.unit === 'fahrenheit';
  const deg = (c) => Math.round(f ? c * 9 / 5 + 32 : c) + '°';
  const c = d.current;
  wxIcon($('wx-ico'), wxKind(c.weather_code, c.is_day));
  $('wx-temp').textContent = deg(c.temperature_2m);
  const days0 = d.daily || {};
  const today = days0.temperature_2m_max ? ' · ' + deg(days0.temperature_2m_max[0]) + ' / ' + deg(days0.temperature_2m_min[0]) : '';
  $('wx-desc').textContent = wxText(c.weather_code) + today;
  $('wx-city').textContent = (cfg && cfg.weather && cfg.weather.city) || '';
  // Home: now, and the next three days
  ckWx = { kind: wxKind(c.weather_code, c.is_day), temp: deg(c.temperature_2m), text: wxText(c.weather_code) };
  wxIcon($('hw-ico'), wxKind(c.weather_code, c.is_day));
  $('hw-temp').textContent = deg(c.temperature_2m);
  $('hw-desc').textContent = wxText(c.weather_code) + today;
  $('hw-city').textContent = (cfg && cfg.weather && cfg.weather.city) || '';
  const hd = clear($('hw-days'));
  ((days0.time || []).slice(1, 4)).forEach((t, j) => {
    const i = j + 1, ico = h('i');
    wxIcon(ico, wxKind(days0.weather_code[i], 1));
    hd.appendChild(h('li', null, h('span', null, new Date(t + 'T12:00').toLocaleDateString(undefined, { weekday: 'short' })), ico,
      h('span', null, deg(days0.temperature_2m_max[i]) + ' / ' + deg(days0.temperature_2m_min[i]))));
  });
  const ul = clear($('wx-days'));
  const days = d.daily || {};
  (days.time || []).slice(1, 6).forEach((t, j) => {
    const i = j + 1;
    const ico = h('i');
    wxIcon(ico, wxKind(days.weather_code[i], 1));
    const name = new Date(t + 'T12:00').toLocaleDateString(undefined, { weekday: 'short' });
    ul.appendChild(h('li', null, h('span', 'muted', name), ico, h('b', null, deg(days.temperature_2m_max[i])), h('span', 'muted', deg(days.temperature_2m_min[i]))));
  });
}

// ------------------------------------------------------------------ lyrics
// From LRCLIB (lrclib.net: free, open, no account). The phone asks it directly with the song's title and artist only,
// and only while Settings › Lyrics is on. Timed lyrics follow the song; plain ones just scroll.
const lyrCache = new Map();   // "title|artist" -> { synced, lines: [[ms, text]] } or null (none found)
let lyr = null, lyrKey = '', lyrIdx = -1, lyrRetry = 0;
const lyricsOn = () => { try { return localStorage.getItem('dock.lyrics') !== 'off'; } catch (_) { return true; } };
function renderLyrSeg() { $$('#lyr-seg button').forEach((b) => b.classList.toggle('on', (b.dataset.lyr === 'on') === lyricsOn())); }
$$('#lyr-seg button').forEach((b) => b.addEventListener('click', () => {
  try { localStorage.setItem('dock.lyrics', b.dataset.lyr); } catch (_) {}
  renderLyrSeg(); lyrKey = ''; wantLyrics();
}));
renderLyrSeg();
async function lrclib(path) {
  const url = 'https://lrclib.net/api/' + path;
  let r;
  try { r = await fetch(url); } catch (_) { r = await fetch(`${API}/proxy?url=${encodeURIComponent(url)}`, { headers: HEADERS }); }
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('lrclib ' + r.status);
  return r.json();
}
function parseLrc(text) {
  const out = [];
  String(text).split(/\r?\n/).forEach((ln) => {
    const tags = [];
    let m, rest = ln;
    while ((m = /^\[(\d+):(\d+(?:\.\d+)?)\]/.exec(rest))) { tags.push(Math.round((+m[1] * 60 + +m[2]) * 1000)); rest = rest.slice(m[0].length); }
    tags.forEach((ms) => out.push([ms, rest.trim()]));
  });
  return out.sort((a, b) => a[0] - b[0]);
}
async function findLyrics(title, artist, durMs) {
  const enc = encodeURIComponent, flat = (x) => String(x || '').toLowerCase().replace(/\W/g, '');
  let list = (await lrclib('search?track_name=' + enc(title) + (artist ? '&artist_name=' + enc(artist) : ''))) || [];
  if (!list.length) list = (await lrclib('search?q=' + enc((title + ' ' + artist).trim()))) || [];
  const t = flat(title);
  const fit = list.filter((x) => (x.syncedLyrics || x.plainLyrics) && t && (flat(x.trackName).indexOf(t) >= 0 || t.indexOf(flat(x.trackName)) >= 0))
    .filter((x) => !durMs || !x.duration || Math.abs(x.duration * 1000 - durMs) < 8000 || durMs < 30000);
  fit.sort((a, b) => (!!b.syncedLyrics - !!a.syncedLyrics) || (durMs ? Math.abs(a.duration * 1000 - durMs) - Math.abs(b.duration * 1000 - durMs) : 0));
  const best = fit[0];
  if (!best) return null;
  if (best.syncedLyrics) { const lines = parseLrc(best.syncedLyrics); if (lines.length) return { synced: true, lines }; }
  return { synced: false, lines: String(best.plainLyrics || '').split(/\r?\n/).map((x) => [0, x.trim()]) };
}
function wantLyrics() {
  if (!media || !lyricsOn()) { lyrKey = ''; setLyrics(null); return; }
  const sh = cleanMedia(media), artist = sh.sub.split(' · ')[0] || '';
  const key = (sh.title + '|' + artist).toLowerCase();
  if (key === lyrKey) return;
  lyrKey = key;
  if (lyrCache.has(key)) { setLyrics(lyrCache.get(key)); return; }
  setLyrics(null);
  findLyrics(sh.title, artist, media.durMs).then((r) => {
    lyrCache.set(key, r);
    if (lyrCache.size > 40) lyrCache.delete(lyrCache.keys().next().value);
    if (lyrKey === key) setLyrics(r);
  }).catch(() => {
    // LRCLIB unreachable: try this song again in a minute
    clearTimeout(lyrRetry);
    lyrRetry = setTimeout(() => { if (lyrKey === key) { lyrKey = ''; wantLyrics(); } }, 60000);
  });
}
function setLyrics(r) {
  lyr = r && r.lines.length ? r : null;
  lyrIdx = -1;
  const ul = clear($('lyr-lines'));
  ul.style.transform = '';
  if (lyr) lyr.lines.forEach(([, t]) => ul.appendChild(h('li', t ? null : 'gap', t || '')));
  $('lyr').hidden = !lyr;
  $('lyr').classList.toggle('plain', !!lyr && !lyr.synced);
  document.querySelector('.music').classList.toggle('has-lyr', !!lyr);
  $('lyr-view').scrollTop = 0;
  $('ck-lyr').textContent = '';
  if (lyr) syncLyrics(true);
  lensSoon();
}
function syncLyrics(force) {
  if (!lyr || !lyr.synced) return;
  if (!force && !clockOn && pageId() !== 'music') return;
  const pos = mediaPos() + 250;
  let i = -1;
  for (let k = 0; k < lyr.lines.length && lyr.lines[k][0] <= pos; k++) i = k;
  if (i === lyrIdx && !force) return;
  lyrIdx = i;
  const lis = $('lyr-lines').children;
  for (let k = 0; k < lis.length; k++) { lis[k].classList.toggle('on', k === i); lis[k].classList.toggle('past', k < i); }
  const li = lis[Math.max(0, i)], view = $('lyr-view');
  if (li && view.clientHeight) $('lyr-lines').style.transform = 'translateY(' + Math.round(view.clientHeight * 0.36 - li.offsetTop - li.offsetHeight / 2) + 'px)';
  $('ck-lyr').textContent = i >= 0 ? lyr.lines[i][1] : '';
}
setInterval(() => syncLyrics(false), 250);

// ------------------------------------------------------------------ clock
// Black, so the cards (and their glass) aren't drawn at all; dim, and red at night; it drifts a little every minute so
// nothing stays on the same pixels.
var clockOn = false, lastInput = Date.now(), ckWx = null, ckClaude = null, ckMinute = -1;   // var: weather and quotas can arrive before this line runs
const clockAfter = () => { try { const v = localStorage.getItem('dock.clockAfter'); return v == null ? 5 : Number(v) || 0; } catch (_) { return 5; } };
function renderClockSeg() { $$('#clock-seg button').forEach((b) => b.classList.toggle('on', Number(b.dataset.ck) === clockAfter())); }
$$('#clock-seg button').forEach((b) => b.addEventListener('click', () => {
  try { localStorage.setItem('dock.clockAfter', b.dataset.ck); } catch (_) {}
  renderClockSeg();
}));
renderClockSeg();
['pointerdown', 'keydown', 'wheel'].forEach((t) => document.addEventListener(t, () => { lastInput = Date.now(); }, { capture: true, passive: true }));
const isNight = (d) => d.getHours() >= 22 || d.getHours() < 6;
function brightness(v) { try { if (window.Android && window.Android.setBrightness) window.Android.setBrightness(window.__phoneboxKey || '', v); } catch (_) {} }
function showClock() {
  if (clockOn) return;
  clockOn = true;
  ckMinute = -1;
  $('settings').hidden = true;
  $('clock').hidden = false;
  document.body.classList.add('clock-on');
  clockTick(new Date());
  syncLyrics(true);
}
function hideClock() {
  if (!clockOn) return;
  clockOn = false;
  lastInput = Date.now();
  $('clock').hidden = true;
  document.body.classList.remove('clock-on');
  brightness(-1);
  lensSoon();
}
$('clock').addEventListener('click', hideClock);
document.querySelector('.r-top').addEventListener('click', showClock);
function clockTick(d) {
  if (!clockOn) {
    const after = clockAfter();
    if (after && Date.now() - lastInput > after * 60000 && $('ask').hidden && $('settings').hidden) showClock();
    return;
  }
  const night = isNight(d);
  if ($('clock').classList.contains('night') !== night || ckMinute === -1) brightness(night ? 0.02 : 0.18);
  $('clock').classList.toggle('night', night);
  if (d.getMinutes() === ckMinute) return;
  ckMinute = d.getMinutes();
  const h12 = hour12(), H = d.getHours();
  const t = $('ck-time');
  t.textContent = (h12 ? (H % 12 || 12) : pad(H)) + ':' + pad(d.getMinutes());
  if (h12) t.appendChild(h('small', null, H < 12 ? 'AM' : 'PM'));
  $('ck-date').textContent = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const wx = clear($('ck-wx'));
  if (ckWx) { const ico = h('i'); wxIcon(ico, ckWx.kind); wx.append(ico, h('b', null, ckWx.temp), ' ' + ckWx.text); }
  const cl = clear($('ck-claude'));
  if (ckClaude) { const g = h('i'); g.innerHTML = glyph('claude'); cl.append(g, 'Claude ', h('b', null, Math.round(clamp(ckClaude.percent)) + '%')); }
  const sh = media && media.playing ? cleanMedia(media) : null;
  $('ck-np').textContent = sh ? sh.title + (sh.sub ? ' · ' + sh.sub.split(' · ')[0] : '') : '';
  if (!sh) $('ck-lyr').textContent = '';
  $('ck-in').style.transform = 'translate(' + Math.round(Math.random() * 24 - 12) + 'px,' + Math.round(Math.random() * 14 - 7) + 'px)';
}
window.addEventListener('pagehide', () => brightness(-1));

// ------------------------------------------------------------------ wallpaper
// Kept on this phone (localStorage): a built-in picture, the computer's wallpaper (Settings › Display on the PC), or a
// photo picked here, scaled down and stored as a JPEG data URL.
const WALLS = [['dunes', 'Dunes'], ['ribbons', 'Ribbons'], ['orbit', 'Orbit'], ['aurora', 'Aurora'], ['midnight', 'Midnight'], ['graphite', 'Graphite'], ['ember', 'Ember'], ['lagoon', 'Lagoon'], ['bloom', 'Bloom'],
  // minimal abstracts
  ['fold', 'Fold'], ['tide', 'Tide'], ['dawn', 'Dawn'], ['slate', 'Slate'], ['haze', 'Haze'], ['halo', 'Halo'], ['petal', 'Petal'], ['silk', 'Silk']];
function wallChoice() {
  try { return JSON.parse(localStorage.getItem('dock.wall') || 'null') || { kind: 'builtin', id: 'dunes' }; } catch (_) { return { kind: 'builtin', id: 'dunes' }; }
}
function wallUrl(w) {
  if (w.kind === 'photo') return localStorage.getItem('dock.wall.photo');
  if (w.kind === 'computer') return cfg && cfg.wallpaperRev != null ? `${API}/wallpaper?v=${encodeURIComponent(cfg.wallpaperRev)}` : null;
  return 'wallpapers/' + (WALLS.some((x) => x[0] === w.id) ? w.id : 'dunes') + '.jpg';
}
function applyWall() {
  const url = wallUrl(wallChoice()) || wallUrl({ kind: 'builtin', id: 'dunes' });
  $('wall').style.backgroundImage = 'url("' + url.replace(/"/g, '%22') + '")';
  renderWalls();
}
function setWall(w) {
  try { localStorage.setItem('dock.wall', JSON.stringify(w)); } catch (_) {}
  applyWall();
}
function renderWalls() {
  const box = clear($('walls'));
  const cur = wallChoice();
  const tile = (label, thumb, w) => {
    const b = h('button', 'w-tile' + (cur.kind === w.kind && (w.kind !== 'builtin' || cur.id === w.id) ? ' on' : ''), h('span', null, label));
    if (thumb) b.style.backgroundImage = 'url("' + thumb.replace(/"/g, '%22') + '")';
    b.addEventListener('click', () => setWall(w));
    box.appendChild(b);
  };
  WALLS.forEach(([id, label]) => tile(label, 'wallpapers/' + id + '-thumb.jpg', { kind: 'builtin', id }));
  if (cfg && cfg.wallpaperRev != null) tile('From computer', wallUrl({ kind: 'computer' }), { kind: 'computer' });
  if (localStorage.getItem('dock.wall.photo')) tile('My photo', localStorage.getItem('dock.wall.photo'), { kind: 'photo' });
}
$('r-settings').addEventListener('click', () => {
  renderWalls(); $('settings').hidden = false; lensAll();
  // the strip opens at the wallpaper in use
  const on = $('walls').querySelector('.w-tile.on');
  if (on) $('walls').scrollLeft = Math.max(0, on.offsetLeft - 40);
});
$('set-close').addEventListener('click', () => { $('settings').hidden = true; });
$('settings').addEventListener('click', (e) => { if (e.target === $('settings')) $('settings').hidden = true; });
$('w-file').addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    // at most 1920 px on the long side: enough for a phone screen, small enough for localStorage
    const scale = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    let data = c.toDataURL('image/jpeg', 0.85);
    try { localStorage.setItem('dock.wall.photo', data); }
    catch (_) {
      try { data = c.toDataURL('image/jpeg', 0.6); localStorage.setItem('dock.wall.photo', data); }
      catch (__) { toast('That picture is too large to keep'); return; }
    }
    setWall({ kind: 'photo' });
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast('That file is not a picture this phone can open'); };
  img.src = url;
});
applyWall();

// ------------------------------------------------------------------ permission prompts
let asking = null;             // the item on screen
const answered = new Set();    // decided here: kept off the screen even if a poll still lists it
// The agent's clock can differ from the phone's: its times are read against its own "now".
let agentSkew = 0, askTimer = 0, riskArmed = false;
const agentNow = () => Date.now() + agentSkew;
function applyApprovals(r) {
  if (r && r.now) agentSkew = r.now - Date.now();
  const items = (r && Array.isArray(r.items) ? r.items : []).filter((a) => !answered.has(a.id) && (!a.expiresAt || a.expiresAt > agentNow()));
  const next = items[0] || null;
  if (!next) { closeAsk(); return; }
  if (asking && asking.id === next.id) return;
  asking = next;
  riskArmed = false;
  const question = next.kind === 'question';
  const opts = question && Array.isArray(next.options) ? next.options : [];
  $('a-source').textContent = next.source || 'Claude Code';
  $('a-project').textContent = next.project || '';
  $('a-tool').textContent = next.tool || (question ? 'Question' : 'Permission');
  $('a-desc').textContent = next.description || '';
  $('a-risk').hidden = !next.highRisk;
  $('a-detail').textContent = next.detail || '';
  // a permission: Allow / Deny (and Always when the agent offers it); a question: its choices, a typed answer, or Got it
  $('a-allow').hidden = $('a-deny').hidden = question;
  $('a-allow').classList.remove('confirm');
  $('a-allow').textContent = 'Allow';
  $('a-always').hidden = question || !next.always;
  const box = clear($('a-opts'));
  opts.forEach((o) => {
    const b = h('button', 'a-opt', h('b', null, o.label || o.value), o.description ? h('span', null, o.description) : null);
    b.addEventListener('click', () => decide('answer', o.value));
    box.appendChild(b);
  });
  box.hidden = !opts.length;
  $('a-typed').hidden = !(question && next.custom);
  $('a-input').value = '';
  $('a-skip').hidden = !(question && (next.reply || (!opts.length && !next.custom)));
  $('a-skip').textContent = next.reply ? 'Done' : 'Got it';
  $$('#ask .btn').forEach((b) => { b.disabled = false; });
  $('ask').hidden = false;
  hideClock();
  lensAll();
  clearTimeout(askTimer);
  countdown();
}
function closeAsk() {
  asking = null;
  clearTimeout(askTimer);
  if (document.activeElement === $('a-input')) $('a-input').blur();
  $('ask').hidden = true;
}
function countdown() {
  if (!asking) return;
  const left = asking.expiresAt ? asking.expiresAt - agentNow() : null;
  if (left != null && left <= 0) { answered.add(asking.id); closeAsk(); return; }
  $('a-time').textContent = left == null ? '' : 'or in the terminal · ' + fmtTime(left);
  // Always unlocks after the agent's short wait (it checks the time itself too)
  const wait = asking.always && asking.alwaysNotBefore ? asking.alwaysNotBefore - agentNow() : 0;
  $('a-always').disabled = wait > 0;
  $('a-always').textContent = wait > 0 ? 'Always · ' + Math.ceil(wait / 1000) : 'Always';
  askTimer = setTimeout(countdown, 500);
}
function decide(decision, value) {
  if (!asking) return;
  const a = asking;
  answered.add(a.id);
  closeAsk();
  const q = `/approvals/${encodeURIComponent(a.id)}?decision=${encodeURIComponent(decision)}` + (value != null ? '&value=' + encodeURIComponent(value) : '');
  api(q, 'POST', 4000)
    .then(() => toast(decision === 'deny' ? 'Denied' : decision === 'skip' ? 'Left for the terminal' : 'Sent to ' + (a.source || 'Claude Code')))
    .catch(() => { answered.delete(a.id); toast('Not delivered, try again'); })   // the next poll shows it again
    .then(() => api('/approvals').then(applyApprovals).catch(() => {}));
}
// a high-risk request takes a second tap on Allow
$('a-allow').addEventListener('click', () => {
  if (asking && asking.highRisk && !riskArmed) { riskArmed = true; $('a-allow').classList.add('confirm'); $('a-allow').textContent = 'Tap again'; return; }
  decide('allow');
});
$('a-deny').addEventListener('click', () => decide('deny'));
$('a-always').addEventListener('click', () => decide('always'));
$('a-skip').addEventListener('click', () => decide('skip'));
$('a-typed').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('a-input').value.trim();
  if (v) decide('answer', v);
});

// ------------------------------------------------------------------ start
onPage();
setTimeout(lensWarm, 1500);
tick();
setInterval(tick, 1000);
pollState();
pollWork();
pollApprovals();
pollQuotas();
pollConfig();
pollProcs();
