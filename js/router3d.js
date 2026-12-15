// router3d.js: "Be the router" drawn in 3D with three.js.
//
// The rules live in game.js (createEngine); this file only draws them and
// turns clicks into moves. It has the same controls as the flat board in
// game.js (createGame), so main.js can use either one: if WebGL isn't
// available, main.js falls back to the flat board.
//
// What's on screen:
//   clients (left)   small lights that send requests
//   the queue        waiting requests in a column, each with a ring that
//                    empties as its deadline gets close (orange = urgent)
//   the router       the spinning orange core in the middle; it spins
//                    faster the longer the queue gets
//   servers (right)  white = up, flickering amber = about to fail, red = down.
//                    The three small moons are its 3 work slots. An orange ring
//                    means the circuit breaker is open (autopilot skips it).
//   the wires        a constant trickle of particles, plus a bright request
//                    with a tail every time one is sent
//
// On a narrow screen the same scene is laid out top to bottom.

import * as THREE from './vendor/three.js';
import { createEngine, SERVERS, CAP, QUEUE_MAX, FLIGHT } from './game.js';

const C = {
  orange: new THREE.Color(0xff5a1f), white: new THREE.Color(0xeceef2), red: new THREE.Color(0xff4a40),
  amber: new THREE.Color(0xffbe3c), green: new THREE.Color(0x5adc8c), dim: new THREE.Color(0x5c606a),
};
const kindColour = kind => kind === 'urgent' ? C.orange : C.white;

// A soft round light, used for every glow in the scene.
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// A cross, shown over a server that is down.
function crossTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff'; g.lineWidth = 7; g.lineCap = 'round';
  g.beginPath(); g.moveTo(18, 18); g.lineTo(46, 46); g.moveTo(46, 18); g.lineTo(18, 46); g.stroke();
  return new THREE.CanvasTexture(c);
}

// A ring that shows how much time a request has left. Drawn by a tiny shader:
// the bright part of the ring is the share of time left, the rest is a faint track.
function timerMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { left: { value: 1 }, colour: { value: new THREE.Color() } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform float left; uniform vec3 colour; varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float a = atan(p.x, p.y);                 // 0 at the top, going clockwise
        if (a < 0.0) a += 6.2831853;
        float band = smoothstep(0.74, 0.8, r) * (1.0 - smoothstep(0.9, 0.96, r));
        float on = step(a, left * 6.2831853);
        float v = band * max(on, 0.16);
        gl_FragColor = vec4(colour * v, v);
      }`,
  });
}

// A lit-looking ball without any lights: bright where it faces you, darker
// toward the edge, with a thin bright rim. Used for the servers and the router core.
function orbMaterial(colour) {
  return new THREE.ShaderMaterial({
    uniforms: { colour: { value: colour.clone() } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 colour; varying vec3 vN; varying vec3 vV;
      void main() {
        float f = max(dot(normalize(vN), normalize(vV)), 0.0);
        float light = 0.28 + 0.72 * pow(f, 0.8) + 0.35 * pow(max(dot(normalize(vN), normalize(vec3(-0.4, 0.6, 0.7))), 0.0), 12.0);
        float rim = pow(1.0 - f, 3.0) * 0.6;
        gl_FragColor = vec4(colour * light + colour * rim, 1.0);
      }`,
  });
}

// Where everything sits. Wide: left to right. Narrow: top to bottom.
function layout(narrow) {
  const v = (x, y, z = 0) => new THREE.Vector3(x, y, z);
  if (!narrow) {
    return {
      narrow, target: v(0.9, 0, 0), halfW: 10.4, halfH: 4.4,
      router: v(0, 0, 0),
      clients: [v(-7.4, 2.8, -1), v(-7.8, 1.3, 0.6), v(-8, -0.2, -0.4), v(-7.8, -1.7, 0.8), v(-7.3, -3.2, -0.6)],
      queue: k => v(-3.6, 2.6 - k * 0.74, 0),
      servers: [v(5.8, 3, -0.6), v(6.3, 1.05, 0.5), v(6.3, -1.05, -0.4), v(5.8, -3, 0.6)],
      floor: -5.2,
    };
  }
  return {
    narrow, target: v(0, 0.3, 0), halfW: 5.2, halfH: 6.3,
    // the bottom of the board is left free for the demo's message
    router: v(0, 0.7, 0),
    clients: [v(-4, 5.3, -0.6), v(-2, 5.6, 0.5), v(0, 5.7, -0.3), v(2, 5.6, 0.4), v(4, 5.3, -0.5)],
    queue: k => v(-3.15 + k * 0.9, 3.55, 0),
    servers: [v(-3.9, -2.5, 0.4), v(-1.3, -2.9, -0.3), v(1.3, -2.9, 0.3), v(3.9, -2.5, -0.4)],
    floor: -5.6,
  };
}

export function createRouter3D(canvas, { onUpdate = () => {}, reduced = false } = {}) {
  // Throws if WebGL isn't there; main.js catches that and uses the flat board.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);

  const engine = createEngine();
  const s = engine.state;
  let mode = 'demo';          // demo (autopilot shows how it works) | play | paused | over
  let auto = true;
  let assisted = false;
  let hover = -1;
  let L = layout(false);
  let W = 1, H = 1;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0e0f12, 22, 60);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
  const glow = glowTexture();
  const additive = (colour, opacity = 1) => new THREE.SpriteMaterial({
    map: glow, color: colour, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending,
  });

  // ---------- scenery: stars and a floor grid ----------
  {
    const n = innerWidth < 700 ? 350 : 900, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = 35 + Math.random() * 30, a = Math.random() * Math.PI * 2, y = (Math.random() - 0.5) * 50;
      p.set([Math.cos(a) * r, y, -Math.abs(Math.sin(a) * r) - 10], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x8a8f99, size: 0.12, fog: false, transparent: true, opacity: 0.7 })));
  }
  const grid = new THREE.GridHelper(80, 60, 0xff5a1f, 0x2a2d33);
  grid.material.transparent = true; grid.material.opacity = 0.22;
  scene.add(grid);

  // ---------- the router ----------
  const router = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.42, 32, 20), orbMaterial(C.orange));
  const cage = new THREE.Mesh(new THREE.IcosahedronGeometry(1.15, 1),
    new THREE.MeshBasicMaterial({ color: C.orange, wireframe: true, transparent: true, opacity: 0.45 }));
  const outer = new THREE.Mesh(new THREE.OctahedronGeometry(1.7, 0),
    new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.12 }));
  const routerGlow = new THREE.Sprite(additive(C.orange, 0.55));
  routerGlow.scale.setScalar(5.5);
  router.add(routerGlow, core, cage, outer);
  scene.add(router);

  // ---------- clients ----------
  const clients = [];
  for (let i = 0; i < 5; i++) {
    // a small bright dot with a soft glow round it
    const c = new THREE.Sprite(additive(C.white, 0.5));
    c.scale.setScalar(0.9);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: C.white }));
    c.add(dot);
    scene.add(c); clients.push(c);
  }

  // ---------- servers ----------
  const cross = crossTexture();
  const servers = SERVERS.map(() => {
    const g = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.3, 28, 18), orbMaterial(C.white));
    const halo = new THREE.Sprite(additive(C.white, 0.35)); halo.scale.setScalar(2);
    const flash = new THREE.Sprite(additive(C.green, 0)); flash.scale.setScalar(3);
    const x = new THREE.Sprite(new THREE.SpriteMaterial({ map: cross, color: C.red, transparent: true, depthWrite: false }));
    x.scale.setScalar(0.9); x.visible = false;
    const breaker = new THREE.Mesh(new THREE.RingGeometry(0.98, 1.06, 48),
      new THREE.MeshBasicMaterial({ color: C.orange, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
    breaker.visible = false;
    const moons = [];
    for (let k = 0; k < CAP; k++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), new THREE.MeshBasicMaterial({ color: C.dim }));
      const mg = new THREE.Sprite(additive(C.white, 0)); mg.scale.setScalar(0.6);
      m.add(mg);
      g.add(m); moons.push({ m, mg, a: k * Math.PI * 2 / CAP });
    }
    // an invisible, larger sphere that is easier to click than the ball
    const hit = new THREE.Mesh(new THREE.SphereGeometry(1.15, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    g.add(halo, flash, ball, x, breaker, hit);
    scene.add(g);
    return { g, ball, halo, flash, x, breaker, moons, hit, flashT: 0 };
  });

  // ---------- wires and the particles that trickle along them ----------
  const curves = SERVERS.map(() => new THREE.QuadraticBezierCurve3(new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()));
  const wires = SERVERS.map(() => {
    const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: C.white, transparent: true, opacity: 0.12 }));
    scene.add(line); return line;
  });
  const DRIFT = 260;
  const drift = Array.from({ length: DRIFT }, (_, i) => ({ w: i % 4, t: Math.random(), v: 0.12 + Math.random() * 0.18 }));
  const driftPos = new Float32Array(DRIFT * 3), driftCol = new Float32Array(DRIFT * 3);
  const driftGeo = new THREE.BufferGeometry();
  driftGeo.setAttribute('position', new THREE.BufferAttribute(driftPos, 3));
  driftGeo.setAttribute('color', new THREE.BufferAttribute(driftCol, 3));
  scene.add(new THREE.Points(driftGeo, new THREE.PointsMaterial({
    size: 0.16, map: glow, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })));

  // ---------- pools of sprites for requests ----------
  function pool(n, size) {
    return Array.from({ length: n }, () => {
      const sp = new THREE.Sprite(additive(C.white, 1));
      sp.scale.setScalar(size); sp.visible = false; scene.add(sp); return sp;
    });
  }
  const TRAIL = 5;
  const flyHeads = pool(30, 0.75), flyTrail = pool(30 * TRAIL, 0.5), incomingPool = pool(20, 0.5);
  // the queue: a glow and a timer ring per slot
  const queueSlots = Array.from({ length: QUEUE_MAX }, () => {
    const dot = new THREE.Sprite(additive(C.white, 1)); dot.scale.setScalar(0.6);
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.78), timerMaterial());
    dot.visible = ring.visible = false;
    scene.add(dot, ring);
    return { dot, ring };
  });
  const queuePos = new Map();             // request id -> where its dot is drawn now (it glides between slots)
  const bursts = pool(16, 1);             // expanding flashes for successes and failures
  const burstState = bursts.map(() => ({ t: 1, max: 2 }));

  // ---------- labels: plain HTML on top of the canvas ----------
  const stage = canvas.parentElement;
  const layer = document.createElement('div');
  layer.className = 'lbls';
  layer.setAttribute('aria-hidden', 'true');
  stage.insertBefore(layer, canvas.nextSibling);
  const el = (cls, html) => { const d = document.createElement('div'); d.className = 'lbl ' + cls; d.innerHTML = html; layer.appendChild(d); return d; };
  const serverLabels = SERVERS.map((srv, i) => {
    const d = el('lbl-node', `<b><kbd>${i + 1}</kbd>${srv.id}</b><span class="st"></span><span>$${srv.cost} · ${(srv.lat / 1000).toFixed(1)} s</span>`);
    return { d, st: d.querySelector('.st'), last: '' };
  });
  const routerLabel = el('lbl-mid', 'router');
  const queueLabel = el('lbl-mid', '');
  const nextLabel = el('lbl-next', 'next');
  const floats = [];
  function float(text, pos, colour) {
    const d = el('lbl-float', text);
    d.style.color = colour;
    floats.push({ d, pos: pos.clone(), t: 0 });
  }

  const v3 = new THREE.Vector3();
  function place(div, pos, dx = 0, dy = 0) {
    v3.copy(pos).project(camera);
    div.style.transform = `translate(${((v3.x + 1) / 2 * W + dx).toFixed(1)}px, ${((1 - v3.y) / 2 * H + dy).toFixed(1)}px)`;
  }

  // ---------- size and layout ----------
  function resize() {
    W = canvas.clientWidth || 1; H = canvas.clientHeight || 1;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    L = layout(W < 620);
    const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.userData.dist = Math.max(L.halfW / (tanH * camera.aspect), L.halfH / tanH);
    camera.updateProjectionMatrix();
    layer.classList.toggle('narrow', L.narrow);

    router.position.copy(L.router);
    L.clients.forEach((p, i) => clients[i].position.copy(p));
    grid.position.y = L.floor;
    servers.forEach((sv, i) => {
      sv.g.position.copy(L.servers[i]);
      // the wire bends away from the straight line, alternately up and down
      const a = L.router, b = L.servers[i];
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const perp = new THREE.Vector3(-(b.y - a.y), b.x - a.x, 0).normalize();
      const bend = (i % 2 ? -1 : 1) * a.distanceTo(b) * 0.12;
      curves[i].v0.copy(a); curves[i].v1.copy(mid.add(perp.multiplyScalar(bend))).setZ(b.z * 0.6); curves[i].v2.copy(b);
      wires[i].geometry.setFromPoints(curves[i].getPoints(40));
    });
  }
  resize();
  new ResizeObserver(resize).observe(canvas);

  // ---------- input ----------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const hits = servers.map(sv => sv.hit);
  function serverAt(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const h = ray.intersectObjects(hits, false)[0];
    return h ? hits.indexOf(h.object) : -1;
  }
  let pointer = { x: 0, y: 0 };
  canvas.addEventListener('pointerdown', e => { const i = serverAt(e); if (i >= 0) send(i); });
  canvas.addEventListener('pointermove', e => {
    hover = serverAt(e);
    canvas.style.cursor = hover >= 0 && mode === 'play' ? 'pointer' : '';
    const r = canvas.getBoundingClientRect();
    pointer = { x: (e.clientX - r.left) / r.width - 0.5, y: (e.clientY - r.top) / r.height - 0.5 };
  });
  canvas.addEventListener('pointerleave', () => { hover = -1; pointer = { x: 0, y: 0 }; });

  function send(i) {
    if (mode !== 'play') return;
    if (engine.dispatch(i)) return;
    // one 'queue is empty' note at a time, so mashing keys doesn't stack copies
    const note = floats.find(f => f.d.textContent === 'queue is empty');
    if (note) note.t = 0;
    else float('queue is empty', L.router, '#eceef2');
  }

  // ---------- controls used by main.js (same as the flat board) ----------
  function start() { engine.reset(); clearFloats(); lastEvent = null; mode = 'play'; auto = false; assisted = false; onUpdate(info()); }
  function togglePause() { if (mode === 'play') mode = 'paused'; else if (mode === 'paused') mode = 'play'; onUpdate(info()); }
  function setAuto(v) {
    if (!v && mode === 'demo') return start();
    auto = v; if (v && mode === 'play') assisted = true; onUpdate(info());
  }
  function info() {
    return { mode, auto, assisted, money: s.money, served: s.served, failed: s.failed, lives: s.lives, rate: engine.rate(), t: s.t };
  }
  function clearFloats() { for (const f of floats) f.d.remove(); floats.length = 0; }

  // ---------- events from the engine become flashes and floating text ----------
  let lastEvent = null;
  function burst(pos, colour, max = 2.2) {
    const k = burstState.findIndex(b => b.t >= 1);
    if (k < 0) return;
    bursts[k].position.copy(pos); bursts[k].material.color.copy(colour); bursts[k].visible = true;
    burstState[k].t = 0; burstState[k].max = max;
  }
  function readEvents() {
    const ev = s.events;
    // Find where we stopped last time. The engine keeps only its last 60
    // events, so we look the last one up instead of keeping a count.
    let from = lastEvent ? ev.lastIndexOf(lastEvent) + 1 : 0;
    for (let k = from; k < ev.length; k++) {
      const e = ev[k];
      const at = e.where === 'router' ? L.router : L.servers[e.where];
      if (e.type === 'ok') { float(`+$${e.pay}`, at, '#5adc8c'); servers[e.where].flashT = 1; }
      if (e.type === 'fail') { float(e.why, at, '#ff6b61'); burst(at, C.red); }
      if (e.type === 'down') { float(`${SERVERS[e.where].id} went down`, at, '#ff6b61'); burst(at, C.red, 3.4); }
      if (e.type === 'up') float(`${SERVERS[e.where].id} is back`, at, '#eceef2');
      if (e.type === 'retry') { float(`${e.n} retried`, L.router, '#ffbe3c'); burst(L.router, C.amber, 3); }
    }
    if (ev.length) lastEvent = ev[ev.length - 1];
  }

  // ---------- every frame ----------
  let spin = 0, lastInfo = 0, warmup = true;
  const tmp = new THREE.Vector3(), cam = new THREE.Vector3();

  function frame(dt, now) {
    if (mode === 'demo' || mode === 'play') {
      engine.step(dt, { auto });
      if (s.over) {
        if (mode === 'demo') { engine.reset(); lastEvent = null; }
        else mode = 'over';
      }
    }
    readEvents();
    if (now - lastInfo > 150) { lastInfo = now; onUpdate(info()); }
    const sec = dt / 1000;

    // camera: a slow drift plus a little parallax from the pointer
    const d = camera.userData.dist;
    cam.set(L.target.x + pointer.x * 1.6 + Math.sin(now / 5200) * 0.5, L.target.y - pointer.y * 1.0 + 1.2, L.target.z + d);
    if (warmup || reduced) camera.position.copy(cam); else camera.position.lerp(cam, 0.05);
    warmup = false;
    camera.lookAt(L.target);

    // router: spins faster as the queue fills, turns red when it's full
    const load = s.queue.length / QUEUE_MAX;
    spin += sec * (0.35 + load * 2.2);
    cage.rotation.set(spin * 0.7, spin, 0);
    outer.rotation.set(-spin * 0.3, -spin * 0.45, spin * 0.2);
    core.material.uniforms.colour.value.copy(C.orange).lerp(C.red, Math.max(0, load - 0.6) * 2.5);
    const pulse = 0.5 + 0.5 * Math.sin(now / 320);
    routerGlow.scale.setScalar(4.8 + pulse * 0.8 + load * 2);
    routerLabel.textContent = 'router';
    place(routerLabel, L.router, 0, L.narrow ? 52 : 72);

    // clients twinkle when a request leaves them
    clients.forEach((c, i) => { c.material.opacity = Math.max(0.35, c.material.opacity - sec * 1.5); c.position.copy(L.clients[i]); });

    // servers
    servers.forEach((sv, i) => {
      const srv = s.servers[i];
      const down = srv.state === 'down', warn = srv.state === 'warn' && Math.sin(now / 45) > 0;
      const hot = i === hover && mode === 'play';
      const col = down ? C.red : warn ? C.amber : hot ? C.orange : C.white;
      sv.ball.material.uniforms.colour.value.copy(col);
      sv.halo.material.color.copy(col);
      sv.halo.material.opacity = down ? 0.5 : hot ? 0.7 : 0.18;
      sv.x.visible = down;
      sv.breaker.visible = s.t < srv.breaker && !down;
      sv.breaker.lookAt(camera.position);
      sv.flashT = Math.max(0, sv.flashT - sec * 2.5);
      sv.flash.material.opacity = sv.flashT * 0.9;
      sv.flash.scale.setScalar(2 + (1 - sv.flashT) * 2.5);
      // the three work slots orbit the server; a busy one lights up in its request's colour
      sv.moons.forEach((mo, k) => {
        mo.a += sec * (0.6 + 1.6 * (srv.work.length / CAP));
        const w = srv.work[k];
        mo.m.position.set(Math.cos(mo.a) * 0.7, Math.sin(mo.a) * 0.7 * 0.35, Math.sin(mo.a) * 0.7);
        mo.m.material.color.copy(w ? kindColour(w.kind) : down ? C.red : C.dim);
        mo.m.scale.setScalar(w ? 1.25 : 0.8);
        mo.mg.material.color.copy(w ? kindColour(w.kind) : C.white);
        mo.mg.material.opacity = w ? 0.5 + 0.5 * (1 - w.left / srv.lat) : 0;
      });
      wires[i].material.color.copy(down ? C.red : hot ? C.orange : C.white);
      wires[i].material.opacity = down ? 0.28 : hot ? 0.45 : 0.13;

      const lb = serverLabels[i];
      const status = down ? 'down' : srv.state === 'warn' ? 'unstable' : sv.breaker.visible ? 'breaker open' : srv.note;
      if (status !== lb.last) { lb.st.textContent = status; lb.last = status; }
      lb.d.classList.toggle('bad', down || srv.state === 'warn');
      lb.d.classList.toggle('hot', hot);
      if (L.narrow) place(lb.d, L.servers[i], 0, 30); else place(lb.d, L.servers[i], 34, 0);
    });

    // the trickle of particles on the wires
    for (let k = 0; k < DRIFT; k++) {
      const p = drift[k], srv = s.servers[p.w];
      p.t += sec * p.v * (srv.state === 'down' ? 0.25 : 1);
      if (p.t > 1) p.t -= 1;
      curves[p.w].getPoint(p.t, tmp);
      driftPos.set([tmp.x, tmp.y, tmp.z], k * 3);
      const c = srv.state === 'down' ? C.red : C.orange;
      const a = 0.35 * Math.sin(Math.PI * p.t);
      driftCol.set([c.r * a, c.g * a, c.b * a], k * 3);
    }
    driftGeo.attributes.position.needsUpdate = driftGeo.attributes.color.needsUpdate = true;

    // incoming: from a client to the end of the queue
    incomingPool.forEach(sp => { sp.visible = false; });
    s.incoming.slice(0, incomingPool.length).forEach((r, k) => {
      const t = Math.min(1, (s.t - r.born) / 600), e = t * t * (3 - 2 * t);
      const ci = Math.min(L.clients.length - 1, Math.floor(r.y * L.clients.length));
      if (t < 0.1) clients[ci].material.opacity = 1;
      const sp = incomingPool[k];
      sp.visible = true;
      sp.position.copy(L.clients[ci]).lerp(L.queue(Math.min(QUEUE_MAX - 1, s.queue.length)), e);
      sp.material.color.copy(kindColour(r.kind));
      sp.material.opacity = 0.4 + 0.6 * t;
    });

    // the queue: dots glide to their slot; the ring shows time left
    const live = new Set();
    queueSlots.forEach((q, k) => {
      const r = s.queue[k];
      q.dot.visible = q.ring.visible = !!r;
      if (!r) return;
      live.add(r.id);
      const target = L.queue(k);
      let p = queuePos.get(r.id);
      if (!p) { p = target.clone(); queuePos.set(r.id, p); }
      p.lerp(target, reduced ? 1 : Math.min(1, sec * 10));
      const left = Math.max(0, 1 - (s.t - r.queued) / engine.KINDS[r.kind].deadline);
      const c = left < 0.3 ? C.red : kindColour(r.kind);
      q.dot.position.copy(p); q.ring.position.copy(p);
      q.ring.quaternion.copy(camera.quaternion);
      q.dot.material.color.copy(c);
      q.dot.scale.setScalar(k === 0 ? 0.75 : 0.55);
      q.ring.material.uniforms.left.value = left;
      q.ring.material.uniforms.colour.value.copy(c);
    });
    for (const id of queuePos.keys()) if (!live.has(id)) queuePos.delete(id);
    nextLabel.style.opacity = s.queue.length ? 1 : 0;
    if (s.queue.length) place(nextLabel, queuePos.get(s.queue[0].id), L.narrow ? 0 : -30, L.narrow ? -26 : 0);
    queueLabel.textContent = `queue ${s.queue.length}/${QUEUE_MAX}`;
    place(queueLabel, L.narrow ? L.queue(QUEUE_MAX - 1).clone().setX(0) : L.queue(QUEUE_MAX - 1), 0, L.narrow ? 30 : 34);

    // requests on their way to a server, each with a short tail
    flyHeads.forEach(sp => { sp.visible = false; });
    flyTrail.forEach(sp => { sp.visible = false; });
    s.flying.slice(0, flyHeads.length).forEach((f, k) => {
      const t = 1 - Math.max(0, f.left) / FLIGHT, c = kindColour(f.kind);
      const head = flyHeads[k];
      curves[f.server].getPoint(t, head.position);
      head.material.color.copy(c); head.visible = true;
      for (let j = 0; j < TRAIL; j++) {
        const tt = t - (j + 1) * 0.035;
        if (tt < 0) break;
        const sp = flyTrail[k * TRAIL + j];
        curves[f.server].getPoint(tt, sp.position);
        sp.material.color.copy(c); sp.material.opacity = 0.7 * (1 - (j + 1) / (TRAIL + 1));
        sp.scale.setScalar(0.5 * (1 - j / (TRAIL + 1)));
        sp.visible = true;
      }
    });

    // flashes
    bursts.forEach((b, k) => {
      const st = burstState[k];
      if (st.t >= 1) { b.visible = false; return; }
      st.t = Math.min(1, st.t + sec * 1.8);
      b.scale.setScalar(0.5 + st.t * st.max);
      b.material.opacity = 1 - st.t;
    });

    // floating texts rise and fade
    for (const f of floats) {
      f.t += dt;
      const k = f.t / 1400;
      f.d.style.opacity = String(Math.max(0, 1 - k));
      place(f.d, f.pos, 0, -40 - k * 30);
    }
    while (floats.length && floats[0].t > 1400) floats.shift().d.remove();

    renderer.render(scene, camera);
  }

  return { frame, start, togglePause, setAuto, send, info, resize, get mode() { return mode; } };
}
