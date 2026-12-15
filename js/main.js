// main.js — wires everything together:
//   1. renders the text sections (content.js)
//   2. creates the router simulation (sim.js)
//   3. picks the 3D scene, or the 2D fallback if WebGL isn't available
//   4. runs one animation loop, and hooks up the buttons and the pointer
//   5. small extras: the readout, the Hyderabad clock, reveal-on-scroll

import { render } from './content.js';
import { createSim } from './sim.js';
import { create3D, hasWebGL } from './hero3d.js';
import { create2D } from './hero2d.js';
import { createAvatar } from './avatar.js';

const $ = id => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobile = matchMedia('(max-width: 700px)').matches;

render();

// ---------- Simulation + renderer ----------
const sim = createSim();
const canvas = $('scene'), labels = $('labels'), hero = $('hero');

let view;
if (window.THREE && hasWebGL()) {
  try { view = create3D(canvas, labels, sim, { reduced, mobile }); }
  catch (e) { console.warn('3D scene failed, using 2D', e); }
}
if (!view) {
  // A canvas that has given out a WebGL context can't give a 2D one, so swap in a fresh canvas.
  const fresh = canvas.cloneNode(false);
  canvas.replaceWith(fresh);
  labels.innerHTML = '';
  view = create2D(fresh, labels, sim);
}
document.documentElement.dataset.scene = view.kind;
const surface = document.getElementById('scene');
view.resize();   // size it once now, so the first frame has real dimensions

const ro = new ResizeObserver(() => { view.resize(); view.frame(0, performance.now()); });
ro.observe(surface);

// ---------- Animation loop ----------
let paused = reduced, visible = true, raf = 0, last = 0;

function loop(now) {
  const dt = Math.min(64, now - (last || now));
  last = now;
  if (!paused) sim.step(dt);
  view.frame(dt, now);
  raf = requestAnimationFrame(loop);
}
function sync() {
  cancelAnimationFrame(raf);
  last = 0;
  if (visible) raf = requestAnimationFrame(loop);
}
// Stop drawing when the hero is scrolled out of view, to save battery.
const io = new IntersectionObserver(es => { visible = es[0].isIntersecting; sync(); });
io.observe(hero);

// ---------- Controls ----------
const nodeBtns = $('nodeBtns');
function renderNodeBtns() {
  nodeBtns.innerHTML = sim.nodes.map((n, i) =>
    `<button data-i="${i}" class="${n.up ? '' : 'down'}" aria-pressed="${!n.up}">${n.id} ${n.up ? 'up' : 'down'}</button>`).join('');
}
renderNodeBtns();
const toggle = n => { sim.toggle(n); renderNodeBtns(); };
nodeBtns.addEventListener('click', e => { const b = e.target.closest('button'); if (b) toggle(sim.nodes[+b.dataset.i]); });

$('strat').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  sim.strategy = b.dataset.s;
  $('strat').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
});

const play = $('play');
const setPaused = v => { paused = v; play.textContent = v ? 'Play' : 'Pause'; play.setAttribute('aria-pressed', v); };
setPaused(paused);
play.addEventListener('click', () => setPaused(!paused));
$('reset').addEventListener('click', () => { sim.reset(); renderNodeBtns(); });

// Pointer: parallax, hover, and click to take an upstream down.
hero.addEventListener('pointermove', e => {
  const r = hero.getBoundingClientRect();
  if (!reduced) view.setPointer(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
  const n = view.pick(e.clientX, e.clientY);
  view.setHover(n);
  surface.style.cursor = n ? 'pointer' : '';
});
hero.addEventListener('pointerleave', () => { view.setPointer(0, 0); view.setHover(null); });
surface.addEventListener('click', e => { const n = view.pick(e.clientX, e.clientY); if (n) toggle(n); });

// Scroll: the camera pulls back as the hero leaves the screen.
addEventListener('scroll', () => {
  const p = Math.min(1, Math.max(0, scrollY / hero.offsetHeight));
  if (!reduced) view.setScroll(p);
}, { passive: true });

// ---------- Readout ----------
setInterval(() => {
  const s = sim.stats, done = s.ok + s.fail;
  $('rTotal').textContent = done.toLocaleString('en-IN');
  $('rOk').textContent = done ? `${(100 * s.ok / done).toFixed(1)}%` : '100%';
  $('rRetry').textContent = s.retry.toLocaleString('en-IN');
  $('rCost').textContent = `$${s.ok ? (s.cost / s.ok).toFixed(2) : '0.00'}`;
  $('rLat').textContent = `${s.ok ? Math.round(s.lat / s.ok) : 0} ms`;
}, 250);

// ---------- Hyderabad clock ----------
const fmt = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
const tick = () => { $('clock').textContent = `It's ${fmt.format(new Date())} in Hyderabad (IST).`; };
tick();
setInterval(tick, 15000);

// ---------- Reveal on scroll ----------
// Elements with class "reveal" fade up the first time they enter the screen.
const revealer = new IntersectionObserver(es => {
  for (const e of es) if (e.isIntersecting) { e.target.classList.add('in'); revealer.unobserve(e.target); }
}, { rootMargin: '0px 0px -8% 0px' });
document.querySelectorAll('.reveal').forEach(el => revealer.observe(el));

// Dot-matrix portrait: animated in the hero, static in the header.
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
createAvatar(document.getElementById('avatar'), { animate: !reducedMotion });
createAvatar(document.getElementById('avatarMini'), { animate: false });

window.siteReady = true;
document.documentElement.classList.add('ready');   // starts the headline animation
