// hero3d.js — the 3D routing scene, drawn with three.js (loaded as the global THREE).
//
// What you see:
//   - six client dots on the left
//   - the router in the middle: a glowing core inside a spinning wireframe
//   - four upstreams (A–D) on the right, each with its price and latency
//   - every request as a glowing particle with a short tail
//   - a red, crossed-out upstream when it is down, and an orange ring when
//     its circuit breaker is open
//
// It only reads the state in sim.js. main.js calls frame() once per animation
// frame and pick() when someone clicks.

import { CLIENTS } from './sim.js';

const ORANGE = 0xff5a1f, WHITE = 0xf2f2f4, RED = 0xff3b30, DIM = 0x3a3d45, BG = 0x0b0c0e;
const TRAIL = 4;            // points per request: 1 head + 3 tail
const MAX_PACKETS = 700;

// A soft round dot, made on a 2D canvas, used for every glow and particle.
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.65)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function create3D(canvas, labelLayer, sim, opts) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.mobile ? 1.5 : 2));
  renderer.setClearColor(BG, 0);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(BG, 16, 46);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
  const world = new THREE.Group();          // everything that moves with the network
  scene.add(world);
  const tex = glowTexture();

  const glow = (color, size, opacity = 1) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    s.scale.set(size, size, 1);
    return s;
  };

  // ---------- Positions ----------
  const routerPos = new THREE.Vector3(0, 0, 0);
  const clientPos = Array.from({ length: CLIENTS }, (_, i) => {
    const a = (i / (CLIENTS - 1) - 0.5) * 2.4;           // spread on an arc
    return new THREE.Vector3(-7 + Math.abs(a) * 0.9, a * 1.6, Math.sin(i * 2.1) * 1.6);
  });
  const nodePos = [
    new THREE.Vector3(6.4, 2.7, -1.4),
    new THREE.Vector3(7.0, 0.9, 1.3),
    new THREE.Vector3(6.6, -0.9, -0.9),
    new THREE.Vector3(6.0, -2.7, 1.5),
  ];

  // Curved paths: a quadratic Bézier with its middle point lifted a little.
  const arc = (a, b, lift) => {
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.y += lift; mid.z += lift * 0.6;
    return new THREE.QuadraticBezierCurve3(a, mid, b);
  };
  const clientCurves = clientPos.map((p, i) => arc(p, routerPos, (i % 2 ? 1 : -1) * 0.9));
  const nodeCurves = nodePos.map((p, i) => arc(routerPos, p, i < 2 ? 0.8 : -0.8));

  // ---------- Wires ----------
  const wire = (curve, color, opacity) => {
    const g = new THREE.BufferGeometry().setFromPoints(curve.getPoints(48));
    const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
    const line = new THREE.Line(g, m);
    world.add(line);
    return line;
  };
  clientCurves.forEach(c => wire(c, DIM, 0.6));
  const nodeWires = nodeCurves.map(c => wire(c, DIM, 0.8));

  // ---------- Clients ----------
  const clientGeo = new THREE.SphereGeometry(0.13, 16, 12);
  const clientMat = new THREE.MeshBasicMaterial({ color: 0x9a9ea8 });
  clientPos.forEach(p => {
    const m = new THREE.Mesh(clientGeo, clientMat); m.position.copy(p); world.add(m);
    const g = glow(0x9a9ea8, 0.9, 0.5); g.position.copy(p); world.add(g);
  });

  // ---------- Router ----------
  const router = new THREE.Group();
  router.position.copy(routerPos);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.42, 32, 24), new THREE.MeshBasicMaterial({ color: ORANGE }));
  const cage = new THREE.LineSegments(
    new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1.15, 1)),
    new THREE.LineBasicMaterial({ color: ORANGE, transparent: true, opacity: 0.45 }));
  const cage2 = new THREE.LineSegments(
    new THREE.WireframeGeometry(new THREE.OctahedronGeometry(1.7, 0)),
    new THREE.LineBasicMaterial({ color: WHITE, transparent: true, opacity: 0.12 }));
  const routerGlow = glow(ORANGE, 5.5, 0.55);
  router.add(core, cage, cage2, routerGlow);
  world.add(router);

  // ---------- Upstreams ----------
  const ringGeo = new THREE.RingGeometry(0.72, 0.8, 64);
  const ups = sim.nodes.map((n, i) => {
    const g = new THREE.Group();
    g.position.copy(nodePos[i]);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.36, 32, 24), new THREE.MeshBasicMaterial({ color: WHITE }));
    const halo = glow(WHITE, 2.4, 0.35);
    const flash = glow(ORANGE, 3.2, 0);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: ORANGE, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
    ring.visible = false;
    // A cross that shows when the upstream is down.
    const crossGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.5, -0.5, 0), new THREE.Vector3(0.5, 0.5, 0),
      new THREE.Vector3(0.5, -0.5, 0), new THREE.Vector3(-0.5, 0.5, 0)]);
    const cross = new THREE.LineSegments(crossGeo, new THREE.LineBasicMaterial({ color: RED }));
    cross.visible = false;
    // A bigger invisible sphere, so the upstream is easy to click or tap.
    const hit = new THREE.Mesh(new THREE.SphereGeometry(1.0, 12, 8),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    hit.userData.node = n;
    g.add(halo, ball, flash, ring, cross, hit);
    world.add(g);
    return { n, g, ball, halo, flash, ring, cross, hit };
  });
  const hitTargets = ups.map(u => u.hit);

  // ---------- Requests as particles ----------
  const pos = new Float32Array(MAX_PACKETS * TRAIL * 3);
  const col = new Float32Array(MAX_PACKETS * TRAIL * 3);
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const points = new THREE.Points(pGeo, new THREE.PointsMaterial({
    size: 0.34, map: tex, vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  points.frustumCulled = false;
  world.add(points);

  const cWarm = new THREE.Color(0xffc7a3), cHot = new THREE.Color(ORANGE), cRetry = new THREE.Color(0xffd23f);
  const tmp = new THREE.Vector3();

  // ---------- Background: stars and a floor grid ----------
  const starCount = opts.mobile ? 350 : 900;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const r = 24 + Math.random() * 40, th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
    starPos.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * 0.6, r * Math.sin(ph) * Math.sin(th)], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    size: 0.18, map: tex, color: 0x8d929c, transparent: true, opacity: 0.7, depthWrite: false, fog: false }));
  scene.add(stars);

  const grid = new THREE.GridHelper(80, 64, 0x2a2d33, 0x1d1f24);
  grid.position.y = -5;
  grid.material.transparent = true; grid.material.opacity = 0.6;
  scene.add(grid);

  // ---------- Labels: plain HTML placed over the canvas ----------
  const mk = cls => { const d = document.createElement('div'); d.className = 'lbl ' + cls; labelLayer.appendChild(d); return d; };
  const lblRouter = mk('lbl-router'); lblRouter.textContent = 'router';
  const lblClients = mk('lbl-dim'); lblClients.textContent = 'clients';
  const lblNodes = ups.map(() => mk('lbl-node'));
  let W = 1, H = 1;
  const place = (el, v3, dx = 0, dy = 0) => {
    tmp.copy(v3); world.localToWorld(tmp); tmp.project(camera);
    el.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * W + dx}px, ${(-tmp.y * 0.5 + 0.5) * H + dy}px)`;
  };

  // ---------- Camera ----------
  let aspect = 1, baseR = 15, pointer = { x: 0, y: 0 }, eased = { x: 0, y: 0 }, scrollP = 0, hover = null;

  function resize() {
    const r = canvas.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    renderer.setSize(W, H, false);
    aspect = W / H;
    camera.aspect = aspect; camera.updateProjectionMatrix();
    // Back the camera off on narrow screens so the whole network fits.
    baseR = Math.max(15, 9.2 / (Math.tan(THREE.MathUtils.degToRad(21)) * aspect));
    // Fog starts just behind the network, wherever the camera ends up.
    scene.fog.near = baseR + 1; scene.fog.far = baseR + 32;
    // On wide screens, slide the network right so the headline has room.
    world.position.set(aspect > 1.25 ? 2.6 : 0, aspect > 1.25 ? -0.4 : -1.1, 0);
  }

  function frame(dt, t) {
    const motion = !opts.reduced;
    eased.x += (pointer.x - eased.x) * Math.min(1, dt / 400);
    eased.y += (pointer.y - eased.y) * Math.min(1, dt / 400);

    const az = (motion ? Math.sin(t / 9000) * 0.32 : 0) + eased.x * 0.35;
    const el = 0.16 + eased.y * 0.12 + scrollP * 0.45;
    const r = baseR * (1 + scrollP * 0.35);
    camera.position.set(Math.sin(az) * Math.cos(el) * r, Math.sin(el) * r, Math.cos(az) * Math.cos(el) * r);
    camera.lookAt(0, 0, 0);

    if (motion) {
      cage.rotation.y += dt * 0.0004; cage.rotation.x += dt * 0.00015;
      cage2.rotation.y -= dt * 0.00025; cage2.rotation.z += dt * 0.0001;
      stars.rotation.y += dt * 0.00001;
    }
    const busy = Math.min(1, sim.packets.length / 30);
    routerGlow.material.opacity = 0.35 + busy * 0.3 + Math.sin(t / 300) * 0.05;

    // Upstreams reflect their state.
    for (const u of ups) {
      const n = u.n, i = ups.indexOf(u);
      u.ball.material.color.setHex(n.up ? WHITE : RED);
      u.halo.material.color.setHex(n.up ? WHITE : RED);
      u.halo.material.opacity = n.up ? 0.35 : 0.5;
      u.cross.visible = !n.up;
      u.cross.lookAt(camera.position);
      u.ring.visible = n.open;
      u.ring.lookAt(camera.position);
      u.ring.scale.setScalar(1 + Math.sin(t / 180) * 0.06);
      u.flash.material.color.setHex(n.bad ? RED : ORANGE);
      u.flash.material.opacity = n.flash * 0.9;
      u.flash.scale.setScalar(2 + (1 - n.flash) * 2.5);
      const s = hover === n ? 1.25 : 1;
      u.ball.scale.lerp(tmp.set(s, s, s), 0.2);
      nodeWires[i].material.color.setHex(n.open ? RED : n.up ? DIM : 0x6a2a26);
      nodeWires[i].material.opacity = n.open ? 0.35 : 0.8;
    }

    // Write every request (and its tail) into the particle buffer.
    let k = 0;
    for (const p of sim.packets) {
      if (k >= MAX_PACKETS * TRAIL) break;
      const curve = p.leg === 0 ? clientCurves[p.client] : nodeCurves[sim.nodes.indexOf(p.node)];
      const c = p.retried ? cRetry : p.leg === 0 ? cWarm : cHot;
      for (let j = 0; j < TRAIL; j++) {
        const tt = Math.max(0, p.t - j * 0.035);
        curve.getPoint(tt, tmp);
        // a little sideways wobble per request so they don't stack on one line
        tmp.y += (p.seed - 0.5) * 0.25; tmp.z += (p.seed - 0.5) * 0.25;
        pos[k * 3] = tmp.x; pos[k * 3 + 1] = tmp.y; pos[k * 3 + 2] = tmp.z;
        const fade = j === 0 ? 1 : 0.55 - j * 0.15;
        col[k * 3] = c.r * fade; col[k * 3 + 1] = c.g * fade; col[k * 3 + 2] = c.b * fade;
        k++;
      }
    }
    pGeo.setDrawRange(0, k);
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.color.needsUpdate = true;

    renderer.render(scene, camera);

    // Labels follow their objects on screen.
    place(lblRouter, routerPos, 0, 46);
    place(lblClients, clientPos[0], 0, -26);
    ups.forEach((u, i) => {
      const n = u.n, el = lblNodes[i];
      const state = !n.up && n.open ? 'down · breaker open' : !n.up ? 'down' : n.open ? 'breaker open' : `$${n.cost.toFixed(2)} · ${n.lat} ms`;
      const html = `<b>${n.id}</b><span>${state}</span>`;
      if (el.innerHTML !== html) el.innerHTML = html;
      el.classList.toggle('bad', !n.up || n.open);
      el.classList.toggle('hot', hover === n);
      place(el, nodePos[i], 0, 0);
    });
  }

  // Find the upstream under a screen point, if any.
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pick(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hitObj = ray.intersectObjects(hitTargets, false)[0];
    return hitObj ? hitObj.object.userData.node : null;
  }

  return {
    kind: '3d',
    resize, frame, pick,
    setPointer(x, y) { pointer.x = x; pointer.y = y; },   // -1..1 across the hero
    setScroll(p) { scrollP = p; },                         // 0 at top, 1 when hero has scrolled away
    setHover(n) { hover = n; },
  };
}

// True when this browser can create a WebGL context.
export function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
  } catch (e) { return false; }
}
