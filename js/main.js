// main.js: wires everything together.
//   1. renders the text sections (content.js)
//   2. creates the 3D head (head3d.js) and the 3D router game (router3d.js).
//      Without WebGL it falls back to the dot head (head.js) and the flat
//      board (game.js), which only need a 2D canvas.
//   3. runs one animation loop that only draws what is on screen
//   4. hooks up the game's buttons, keys and overlay
//   5. small extras: the Hyderabad clock and reveal-on-scroll

import { render } from './content.js';
import { createHead } from './head3d.js';
import { createHead as createDotHead } from './head.js';
import { createGame, LIVES } from './game.js';
import { createRouter3D } from './router3d.js';

const $ = id => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

render();

// ---------- The head and the game ----------
// The head loads its model first, so until it's ready it draws nothing.
let head = { frame() {} };
const head3d = createHead($('head'), { reduced });
head3d.ready.then(() => {
  head = head3d;
  $('head').classList.add('on');
}).catch(e => {
  // No WebGL, or the model didn't load: use the dot head on a fresh canvas
  // (a canvas that already tried WebGL can't switch to 2D drawing).
  console.warn('3D head unavailable, showing the dot head instead:', e.message);
  const old = $('head'), fresh = old.cloneNode(false);
  old.replaceWith(fresh);
  fresh.setAttribute('aria-label', 'A head made of orange dots. Drag it, or focus it and use the arrow keys, to turn it.');
  head = createDotHead(fresh, { reduced });
  fresh.classList.add('on');
});

let game;
try {
  game = createRouter3D($('game'), { onUpdate: showStats, reduced });
} catch (e) {
  console.warn('3D router unavailable, showing the flat board instead:', e.message);
  game = createGame($('game'), { onUpdate: showStats });
}

// ---------- One animation loop ----------
// IntersectionObserver tells us which of the two is on screen, so we skip the
// other one (saves battery, and the game doesn't run while you can't see it).
const onScreen = { hero: true, play: false };
const io = new IntersectionObserver(es => {
  for (const e of es) onScreen[e.target.id] = e.isIntersecting;
});
io.observe($('hero'));
io.observe($('play'));

let last = 0;
function loop(now) {
  // Ask for the next frame first, and draw each part inside try/catch: if one
  // of them throws, the other keeps running instead of the whole loop stopping.
  requestAnimationFrame(loop);
  const dt = Math.min(50, now - (last || now));   // cap dt so a background tab doesn't jump
  last = now;
  if (onScreen.hero) safely('head', () => head.frame(now));
  if (onScreen.play) {
    // With reduced motion, the demo doesn't play by itself; it waits for Start.
    const still = reduced && game.mode === 'demo';
    safely('game', () => game.frame(still ? 0 : dt, now));
  }
}
const reported = new Set();
function safely(name, fn) {
  try { fn(); } catch (e) {
    if (!reported.has(name)) { reported.add(name); console.error(`${name} failed to draw:`, e); }
  }
}
requestAnimationFrame(loop);

// ---------- Game controls ----------
// The best score is kept in localStorage. Some browsers block it (private
// mode, embedded pages), so every use is wrapped in try/catch.
const store = {
  get() { try { return Number(localStorage.getItem('router-best')) || 0; } catch { return 0; } },
  set(v) { try { localStorage.setItem('router-best', String(v)); } catch {} },
};
let best = store.get();
let lastMode = '';

$('gStart').addEventListener('click', () => {
  if (game.mode === 'play' || game.mode === 'paused') game.togglePause();
  else game.start();
});
$('gAuto').addEventListener('click', () => game.setAuto(!game.info().auto));

// Keys 1-4 send a request, P pauses. Only while the game is on screen and
// being played, so the keys don't do anything surprising elsewhere.
addEventListener('keydown', (e) => {
  if (!onScreen.play || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target instanceof Element && e.target.closest('input, textarea')) return;
  if (game.mode === 'play' && e.key >= '1' && e.key <= '4') { e.preventDefault(); game.send(+e.key - 1); }
  if (e.key === 'p' || e.key === 'P') game.togglePause();
});

const money = v => `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-IN')}`;

function showStats(i) {
  $('gMoney').textContent = money(i.money);
  $('gServed').textContent = i.served.toLocaleString('en-IN');
  $('gRate').textContent = `${i.rate.toFixed(1)}/s`;
  $('gLives').innerHTML = Array.from({ length: LIVES }, (_, k) => `<i class="${k < i.lives ? '' : 'gone'}"></i>`).join('');
  $('gLives').setAttribute('aria-label', `${Math.max(0, i.lives)} of ${LIVES} left`);
  $('gAuto').setAttribute('aria-pressed', i.auto);
  $('gStart').textContent = i.mode === 'play' ? 'Pause' : i.mode === 'paused' ? 'Resume' : i.mode === 'over' ? 'Play again' : 'Start';

  // A finished round that you played yourself can set a new best.
  if (i.mode === 'over' && lastMode !== 'over' && !i.assisted && i.money > best) { best = i.money; store.set(best); }
  $('gBest').textContent = best ? money(best) : '–';
  if (i.mode !== lastMode) { lastMode = i.mode; showOverlay(i); }
}

function showOverlay(i) {
  const o = $('overlay');
  o.className = 'overlay';
  o.hidden = false;
  if (i.mode === 'demo') {
    o.innerHTML = `<p>${reduced ? 'Press Start to play: you route each request to a server.' : 'Autopilot is playing a demo. Press Start to take over: you route, and autopilot switches off.'}</p>`;
  } else if (i.mode === 'paused') {
    o.className = 'overlay center';
    o.innerHTML = `<h3>Paused</h3><button type="button" data-act="pause">Resume</button>`;
  } else if (i.mode === 'over') {
    o.className = 'overlay center';
    const note = i.assisted ? 'Autopilot helped this round, so it doesn\'t count toward your best.'
      : i.money >= best && i.money > 0 ? 'That\'s your best yet.' : `Your best is ${money(best)}.`;
    o.innerHTML = `<h3>Out of error budget</h3>
      <p>You served ${i.served} requests and earned ${money(i.money)} in ${Math.round(i.t / 1000)} seconds. ${note}</p>
      <button type="button" class="primary" data-act="start">Play again</button>`;
  } else {
    o.hidden = true;
    o.innerHTML = '';
  }
}
$('overlay').addEventListener('click', (e) => {
  const act = (e.target instanceof Element ? e.target.closest('button') : null)?.dataset.act;
  if (act === 'start') game.start();
  if (act === 'pause') game.togglePause();
});
showStats(game.info());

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

window.siteReady = true;
document.documentElement.classList.add('ready');   // starts the headline animation
