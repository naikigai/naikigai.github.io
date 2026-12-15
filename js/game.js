// game.js: "Be the router", a small game about load balancing.
//
// Requests arrive and wait in a queue. You pick which server handles the
// oldest one (click a server, or press 1-4). Every server is a trade-off:
//
//   A  cheap and slow      B  balanced      C  fast and pricey      D  cheap and fast, but flaky
//
// A request pays you when it's answered before its deadline. It fails if it
// waits too long, if you send it to a server that is down, or to one that is
// full (each server works on 3 at a time). Servers go down now and then, and
// they flicker for a moment first. Five failures use up your error budget.
//
// Autopilot plays with the rules a real router uses: cheapest server that can
// still meet the deadline, plus a circuit breaker that stops sending to a
// server for a while after it fails. It plays the demo before you press Start.
//
// The file has two halves:
//   createEngine()  the rules, with no drawing (so it can be tested in Node)
//   createGame()    draws the engine on a flat canvas and handles clicks and keys
//                   (router3d.js draws the same engine in 3D; this one is the
//                   fallback when WebGL isn't available)

export const SERVERS = [
  { id: 'A', note: 'cheap, slow',  cost: 1, lat: 2400, flaky: 1 },
  { id: 'B', note: 'balanced',     cost: 2, lat: 1400, flaky: 1 },
  { id: 'C', note: 'fast, pricey', cost: 4, lat: 600,  flaky: 1 },
  { id: 'D', note: 'fast, flaky',  cost: 1, lat: 900,  flaky: 3 },
];
export const CAP = 3;            // requests a server works on at once
export const QUEUE_MAX = 8;      // requests the router can hold
export const LIVES = 5;          // error budget
export const FLIGHT = 350;       // ms from router to server
const KINDS = {
  normal: { deadline: 6500, pay: 5 },
  urgent: { deadline: 2800, pay: 10 },
};

export function createEngine(rand = Math.random) {
  const s = {};
  let uid = 0;

  function reset() {
    Object.assign(s, {
      t: 0, money: 0, served: 0, failed: 0, lives: LIVES, over: false,
      queue: [],              // waiting at the router, oldest first
      flying: [],             // on the way to a server
      incoming: [],           // just spawned, travelling to the router (looks only)
      servers: SERVERS.map(d => ({ ...d, state: 'up', until: 0, work: [], breaker: 0, fails: 0 })),
      nextSpawn: 600, nextOutage: 7000 + rand() * 4000,
      events: [],             // things that just happened, for the renderer
      lastAuto: 0,
    });
  }
  reset();

  // How fast requests arrive: one every 1.5 s at first, speeding up to one every 0.3 s.
  const spawnGap = () => Math.max(300, 1500 * Math.pow(0.985, s.t / 1000));
  const urgentShare = () => Math.min(0.42, 0.22 + s.t / 400000);

  function fail(req, why, where) {
    s.failed++; s.lives--;
    s.events.push({ type: 'fail', why, where, kind: req.kind, at: s.t });
    if (s.lives <= 0) s.over = true;
  }

  function spawn() {
    const kind = rand() < urgentShare() ? 'urgent' : 'normal';
    s.incoming.push({ id: ++uid, kind, born: s.t, y: rand() });
  }

  // Send the oldest waiting request to server i. Returns false if the queue is empty.
  function dispatch(i) {
    if (s.over || !s.queue.length) return false;
    const req = s.queue.shift();
    const srv = s.servers[i];
    s.money -= srv.cost;                       // you pay the server either way
    s.flying.push({ ...req, server: i, left: FLIGHT });
    s.events.push({ type: 'send', where: i, at: s.t });
    return true;
  }

  function arrive(req) {
    const srv = s.servers[req.server];
    if (srv.state === 'down') { tripBreaker(srv); return fail(req, 'server down', req.server); }
    if (srv.work.length >= CAP) return fail(req, 'server full', req.server);
    srv.work.push({ ...req, left: srv.lat });
  }

  // Circuit breaker: after a failure, stop sending to that server for a while.
  // Each failure in a row doubles the wait (2.5 s, 5 s, 10 s...), so a dead
  // server gets probed less and less. One success resets it.
  function tripBreaker(srv) { srv.breaker = s.t + 2500 * 2 ** Math.min(srv.fails, 3); srv.fails++; }

  function finish(req, srv, i) {
    if (s.t - req.queued > KINDS[req.kind].deadline) return fail(req, 'too slow', i);
    const pay = KINDS[req.kind].pay;
    s.money += pay; s.served++; srv.fails = 0;
    s.events.push({ type: 'ok', where: i, pay: pay - srv.cost, at: s.t });
  }

  function outages(dt) {
    for (const srv of s.servers) {
      if (srv.state === 'warn' && s.t >= srv.until) {
        srv.state = 'down'; srv.until = s.t + 4500 + rand() * 3000;
        // Work in progress isn't lost: the router retries it, so it goes back
        // to the front of the queue (its deadline keeps running).
        for (const w of srv.work.reverse()) s.queue.unshift({ ...w });
        if (srv.work.length) s.events.push({ type: 'retry', where: s.servers.indexOf(srv), n: srv.work.length, at: s.t });
        srv.work = [];
        s.events.push({ type: 'down', where: s.servers.indexOf(srv), at: s.t });
      } else if (srv.state === 'down' && s.t >= srv.until) {
        srv.state = 'up';
        s.events.push({ type: 'up', where: s.servers.indexOf(srv), at: s.t });
      }
    }
    s.nextOutage -= dt;
    if (s.nextOutage <= 0) {
      s.nextOutage = 7000 + rand() * 5000;
      const ups = s.servers.filter(x => x.state === 'up');
      // Flaky servers are picked more often.
      const total = ups.reduce((a, x) => a + x.flaky, 0);
      let r = rand() * total;
      const pick = ups.find(x => (r -= x.flaky) < 0);
      if (pick && ups.length > 1) { pick.state = 'warn'; pick.until = s.t + 1500; }
    }
  }

  // Autopilot: what a real router would do for the oldest request.
  function autopilot() {
    if (!s.queue.length || s.t - s.lastAuto < 140) return;
    const req = s.queue[0];
    const waited = s.t - req.queued, deadline = KINDS[req.kind].deadline;
    const ok = s.servers
      .map((srv, i) => ({ srv, i }))
      .filter(({ srv }) => srv.state !== 'down')  // health checks tell it which servers are down
      .filter(({ srv }) => s.t >= srv.breaker)    // circuit breaker: skip a server that just failed
      .filter(({ srv, i }) => srv.work.length + s.flying.filter(f => f.server === i).length < CAP);
    if (!ok.length) return;
    const inTime = ok.filter(({ srv }) => waited + FLIGHT + srv.lat < deadline - 150);
    const pool = inTime.length ? inTime : ok;
    pool.sort((a, b) => inTime.length ? (a.srv.cost - b.srv.cost) || (a.srv.lat - b.srv.lat) : a.srv.lat - b.srv.lat);
    dispatch(pool[0].i);
    s.lastAuto = s.t;
  }

  function step(dt, { auto = false } = {}) {
    if (s.over) return;
    s.t += dt;

    s.nextSpawn -= dt;
    if (s.nextSpawn <= 0) { spawn(); s.nextSpawn = spawnGap() * (0.6 + rand() * 0.8); }

    // incoming requests take 600 ms to reach the router, then join the queue
    for (const r of [...s.incoming]) {
      if (s.t - r.born < 600) continue;
      s.incoming.splice(s.incoming.indexOf(r), 1);
      if (s.queue.length >= QUEUE_MAX) fail(r, 'queue full', 'router');
      else s.queue.push({ ...r, queued: s.t });
    }
    // requests that waited past their deadline in the queue time out
    for (const r of [...s.queue]) {
      if (s.t - r.queued > KINDS[r.kind].deadline) {
        s.queue.splice(s.queue.indexOf(r), 1);
        fail(r, 'timed out', 'router');
      }
    }
    for (const f of [...s.flying]) {
      f.left -= dt;
      if (f.left <= 0) { s.flying.splice(s.flying.indexOf(f), 1); arrive(f); }
    }
    s.servers.forEach((srv, i) => {
      for (const w of [...srv.work]) {
        w.left -= dt;
        if (w.left <= 0) { srv.work.splice(srv.work.indexOf(w), 1); finish(w, srv, i); }
      }
    });
    outages(dt);
    if (auto) autopilot();
    if (s.events.length > 60) s.events.splice(0, s.events.length - 60);
  }

  const rate = () => 1000 / spawnGap();
  return { state: s, step, dispatch, reset, rate, KINDS };
}

// ---------------------------------------------------------------------------
// Drawing and input

const ORANGE = '255,90,31', WHITE = '236,236,238', RED = '255,90,80', AMBER = '255,190,60', GREEN = '90,220,140';

export function createGame(canvas, { onUpdate = () => {} } = {}) {
  const ctx = canvas.getContext('2d');
  const engine = createEngine();
  const s = engine.state;
  let mode = 'demo';          // demo (autopilot shows how it works) | play | paused | over
  let auto = true;            // autopilot on?
  let assisted = false;       // did the player use autopilot this round?
  let W = 0, H = 0, dpr = 1, L = null;
  const floats = [];          // floating "+$4" and "server down" texts
  let lastEvent = null;       // the last engine event already turned into a float
  let hoverServer = -1;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    // Layout: queue on the left, router in the middle, servers on the right.
    const narrow = W < 620;
    const boxX = W * (narrow ? 0.42 : 0.62), boxW = W - boxX - Math.max(10, W * 0.025);
    const gap = 10, boxH = (H - 24 - gap * 3) / 4;
    L = {
      narrow, font: narrow ? 12 : 14,
      spawnX: W * 0.03,
      queueX: W * (narrow ? 0.1 : 0.2),
      router: { x: W * (narrow ? 0.25 : 0.38), y: H / 2 },
      boxes: SERVERS.map((_, i) => ({ x: boxX, y: 12 + i * (boxH + gap), w: boxW, h: boxH })),
    };
  }
  resize();
  new ResizeObserver(resize).observe(canvas);

  // ---- input ----
  const serverAt = (x, y) => L.boxes.findIndex(b => x >= b.x - 8 && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
  canvas.addEventListener('pointerdown', (e) => {
    const r = canvas.getBoundingClientRect();
    const i = serverAt(e.clientX - r.left, e.clientY - r.top);
    if (i >= 0) send(i);
  });
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    hoverServer = serverAt(e.clientX - r.left, e.clientY - r.top);
    canvas.style.cursor = hoverServer >= 0 && mode === 'play' ? 'pointer' : '';
  });
  canvas.addEventListener('pointerleave', () => { hoverServer = -1; });

  function send(i) {
    if (mode !== 'play') return;
    if (engine.dispatch(i)) return;
    // one 'queue is empty' note at a time, so mashing keys doesn't stack copies
    const note = floats.find(f => f.text === 'queue is empty');
    if (note) note.t = 0;
    else floats.push({ text: 'queue is empty', x: L.router.x, y: L.router.y - 40, c: WHITE, t: 0 });
  }

  // ---- controls used by main.js ----
  function start() { engine.reset(); floats.length = 0; lastEvent = null; mode = 'play'; auto = false; assisted = false; onUpdate(info()); }
  function togglePause() { if (mode === 'play') mode = 'paused'; else if (mode === 'paused') mode = 'play'; onUpdate(info()); }
  function setAuto(v) {
    if (!v && mode === 'demo') return start();   // switching autopilot off in the demo means you want to play
    auto = v; if (v && mode === 'play') assisted = true; onUpdate(info());
  }
  function info() {
    return { mode, auto, assisted, money: s.money, served: s.served, failed: s.failed,
             lives: s.lives, rate: engine.rate(), t: s.t };
  }

  // ---- update + draw, called every frame by main.js ----
  let lastInfo = 0;
  function frame(dt, now) {
    if (mode === 'demo' || mode === 'play') {
      engine.step(dt, { auto });
      if (s.over) {
        if (mode === 'demo') { engine.reset(); lastEvent = null; }   // the demo just starts again
        else mode = 'over';
      }
    }
    // turn new events into floating text. The engine keeps only its last 60
    // events, so look up the last one we handled instead of keeping a count.
    const from = lastEvent ? s.events.lastIndexOf(lastEvent) + 1 : 0;
    for (let k = from; k < s.events.length; k++) {
      const e = s.events[k];
      // Texts about a server appear just left of its box, on the end of its wire.
      const at = e.where === 'router' ? { x: L.router.x, y: L.router.y - 34 }
        : { x: L.boxes[e.where].x - (L.narrow ? 30 : 60), y: L.boxes[e.where].y + L.boxes[e.where].h / 2 };
      if (e.type === 'ok') floats.push({ text: `+$${e.pay}`, ...at, c: GREEN, t: 0 });
      if (e.type === 'fail') floats.push({ text: e.why, ...at, c: RED, t: 0 });
      if (e.type === 'down') floats.push({ text: `${SERVERS[e.where].id} went down`, ...at, c: RED, t: 0 });
      if (e.type === 'retry') floats.push({ text: `${e.n} retried`, x: L.router.x, y: L.router.y - 30, c: AMBER, t: 0 });
      if (e.type === 'up') floats.push({ text: `${SERVERS[e.where].id} is back`, ...at, c: WHITE, t: 0 });
    }
    if (s.events.length) lastEvent = s.events[s.events.length - 1];
    for (const f of floats) f.t += dt;
    while (floats.length && floats[0].t > 1400) floats.shift();

    if (now - lastInfo > 150) { lastInfo = now; onUpdate(info()); }
    draw(now);
  }

  // ---- drawing helpers ----
  const rgba = (c, a) => `rgba(${c},${a})`;
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function glowDot(x, y, r, c, a = 1) {
    ctx.fillStyle = rgba(c, 0.18 * a); ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, 7); ctx.fill();
    ctx.fillStyle = rgba(c, a); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  // Point on the curve from the router to server i, t from 0 to 1.
  function wire(i, t) {
    const a = L.router, b = L.boxes[i], bx = b.x - 6, by = b.y + b.h / 2;
    const mx = (a.x + bx) / 2, u = 1 - t;
    return { x: u * u * u * a.x + 3 * u * u * t * mx + 3 * u * t * t * mx + t * t * t * bx,
             y: u * u * u * a.y + 3 * u * u * t * a.y + 3 * u * t * t * by + t * t * t * by };
  }
  const colourOf = kind => kind === 'urgent' ? ORANGE : WHITE;

  function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const f = L.font;
    ctx.font = `500 ${f}px Geist, system-ui, sans-serif`;
    ctx.textBaseline = 'middle';

    // wires
    s.servers.forEach((srv, i) => {
      ctx.strokeStyle = srv.state === 'down' ? rgba(RED, 0.25) : rgba(WHITE, i === hoverServer && mode === 'play' ? 0.4 : 0.12);
      ctx.lineWidth = 1.5; ctx.setLineDash(srv.state === 'down' ? [4, 6] : []);
      ctx.beginPath();
      for (let k = 0; k <= 24; k++) { const p = wire(i, k / 24); k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); }
      ctx.stroke();
    });
    ctx.setLineDash([]);

    // incoming requests flying from the left edge to the queue
    for (const r of s.incoming) {
      const t = Math.min(1, (s.t - r.born) / 600), e = t * t * (3 - 2 * t);
      const y0 = 20 + r.y * (H - 40);
      glowDot(L.spawnX + (L.queueX - L.spawnX) * e, y0 + (H / 2 - y0) * e, 4, colourOf(r.kind), 0.4 + 0.6 * t);
    }

    // the queue: oldest at the front (right), each with a ring for time left
    const qn = s.queue.length, spacing = Math.min(28, (H - 80) / QUEUE_MAX);
    s.queue.forEach((r, k) => {
      const x = L.queueX, y = H / 2 + (k - (qn - 1) / 2) * spacing;
      const left = 1 - (s.t - r.queued) / engine.KINDS[r.kind].deadline;
      const c = colourOf(r.kind);
      glowDot(x, y, 6, c, k === 0 ? 1 : 0.7);
      ctx.strokeStyle = rgba(left < 0.3 ? RED : c, 0.9); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, left)); ctx.stroke();
      if (k === 0) { ctx.fillStyle = rgba(WHITE, 0.6); ctx.textAlign = 'left'; ctx.fillText('next', x + 18, y); }
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = rgba(WHITE, 0.45);
    ctx.fillText(`queue ${qn}/${QUEUE_MAX}`, L.queueX, H - 14);

    // the router
    const R = L.router, pulse = 0.5 + 0.5 * Math.sin(now / 300);
    ctx.fillStyle = rgba(ORANGE, 0.1 + 0.08 * pulse);
    ctx.beginPath(); ctx.arc(R.x, R.y, 30, 0, 7); ctx.fill();
    ctx.strokeStyle = rgba(ORANGE, 0.9); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(R.x, R.y, 20, 0, 7); ctx.stroke();
    ctx.fillStyle = rgba(WHITE, 0.9); ctx.fillText('router', R.x, R.y + 44);

    // requests on the wires
    for (const fl of s.flying) {
      const p = wire(fl.server, 1 - Math.max(0, fl.left) / FLIGHT);
      glowDot(p.x, p.y, 5, colourOf(fl.kind));
    }

    // servers
    s.servers.forEach((srv, i) => {
      const b = L.boxes[i];
      const flicker = srv.state === 'warn' && Math.sin(now / 45) > 0;
      const border = srv.state === 'down' ? RED : flicker ? AMBER : (i === hoverServer && mode === 'play' ? ORANGE : WHITE);
      ctx.fillStyle = srv.state === 'down' ? rgba(RED, 0.08) : rgba(WHITE, 0.035);
      roundRect(b.x, b.y, b.w, b.h, 12); ctx.fill();
      ctx.strokeStyle = rgba(border, srv.state === 'up' && border === WHITE ? 0.18 : 0.9); ctx.lineWidth = 1.5;
      roundRect(b.x, b.y, b.w, b.h, 12); ctx.stroke();

      const pad = 12, mid = b.y + b.h / 2;
      // key badge
      ctx.fillStyle = rgba(WHITE, 0.1); roundRect(b.x + pad, mid - 13, 26, 26, 7); ctx.fill();
      ctx.fillStyle = rgba(WHITE, 0.8); ctx.textAlign = 'center'; ctx.fillText(String(i + 1), b.x + pad + 13, mid + 1);
      // name and price
      ctx.textAlign = 'left';
      const tx = b.x + pad + 38;
      ctx.fillStyle = rgba(WHITE, 0.95);
      ctx.font = `600 ${f + 2}px Geist, system-ui, sans-serif`;
      ctx.fillText(srv.id, tx, mid - (L.narrow ? 9 : 10));
      ctx.font = `500 ${f}px Geist, system-ui, sans-serif`;
      ctx.fillStyle = rgba(WHITE, 0.55);
      const status = srv.state === 'down' ? 'down' : srv.state === 'warn' ? 'unstable' : srv.note;
      if (srv.state !== 'up') ctx.fillStyle = rgba(srv.state === 'down' ? RED : AMBER, 0.95);
      ctx.fillText(status, tx + (f + 2) * 1.1, mid - (L.narrow ? 9 : 10));
      ctx.fillStyle = rgba(WHITE, 0.55);
      ctx.fillText(`$${srv.cost} · ${(srv.lat / 1000).toFixed(1)} s`, tx, mid + (L.narrow ? 10 : 12));

      // capacity: 3 slots, each fills as its request is worked on
      // (on a phone they sit on the second line, under the name)
      const slotR = L.narrow ? 6 : 9;
      for (let k = 0; k < CAP; k++) {
        const sx = b.x + b.w - pad - slotR - k * (slotR * 2 + (L.narrow ? 4 : 6)), sy = L.narrow ? mid + 10 : mid;
        const w = srv.work[k];
        ctx.strokeStyle = rgba(WHITE, 0.2); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(sx, sy, slotR, 0, 7); ctx.stroke();
        if (w) {
          const done = 1 - w.left / srv.lat;
          ctx.strokeStyle = rgba(colourOf(w.kind), 1);
          ctx.beginPath(); ctx.arc(sx, sy, slotR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * done); ctx.stroke();
          glowDot(sx, sy, 3, colourOf(w.kind));
        }
      }
    });

    // floating texts rise and fade
    ctx.textAlign = 'center';
    ctx.font = `600 ${f}px Geist, system-ui, sans-serif`;
    for (const fl of floats) {
      const k = fl.t / 1400;
      ctx.fillStyle = rgba(fl.c, 1 - k);
      ctx.fillText(fl.text, fl.x, fl.y - 6 - k * 26);
    }
  }

  return { frame, start, togglePause, setAuto, send, info, resize, get mode() { return mode; } };
}
