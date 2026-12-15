// head3d.js: the 3D head in the hero, drawn with three.js (WebGL).
//
// The base is a real head scan: "Infinite, 3D Head Scan" by Lee Perry-Smith
// (Infinite-Realities), CC BY 3.0, from the three.js examples. tools/ in the
// README explains how it was changed offline: the face slimmed, the eyes
// opened, a new skin texture painted with darker skin, thick brows, a
// moustache, short dark hair on the scalp and a T-shirt. The result is
// assets/head.json plus three textures.
//
// In the browser this file:
//   1. reads head.json into a mesh (positions, normals, texture coordinates)
//   2. grows a hair layer: the scalp pushed outward by a per-vertex thickness
//   3. adds two eyeballs that follow your pointer
//   4. lights it like a portrait: warm key light, orange rim, cool back light
//   5. turns the head when you drag it. Only the head turns: each vertex has a
//      weight (1 on the head, 0 on the shoulders) and turns by that share of
//      the angle, so the neck twists smoothly.

import * as THREE from './vendor/three.js';

const asset = name => new URL(`../assets/${name}`, import.meta.url).href;
const NECK_Y = -2.6;           // the head turns around the neck, at this height (scan units)

// ---------- Reading head.json ----------
// head.json holds one field, "data": a small binary file written as base64
// text (so any host serves it; base64 is 4 characters for every 3 bytes).
// The binary layout: "HEAD", JSON length, JSON (counts, scale, eye positions), then
// Int16 positions, Int8 normals, Uint16 texture coords, Uint8 hair thickness
// and Uint16 triangle indices, each padded to 4 bytes.
async function loadHead() {
  const { data } = await (await fetch(asset('head.json'))).json();
  const bin = atob(data), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const buf = bytes.buffer;
  const dv = new DataView(buf);
  const jsonLen = dv.getUint32(4, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, jsonLen)));
  let off = 8 + jsonLen;
  const take = (Type, n) => { const a = new Type(buf, off, n); off += Math.ceil(a.byteLength / 4) * 4; return a; };
  const n = meta.count;
  const p16 = take(Int16Array, n * 3), n8 = take(Int8Array, n * 3), uv16 = take(Uint16Array, n * 2);
  const hair8 = take(Uint8Array, n), idx = take(Uint16Array, meta.tris * 3);
  const pos = Float32Array.from(p16, v => v * meta.scale);
  const nor = Float32Array.from(n8, v => v / 127);
  const uv = Float32Array.from(uv16, v => v / 65535);
  const hair = Float32Array.from(hair8, v => v / 255 * meta.hairMax);
  return { meta, pos, nor, uv, hair, idx };
}

// Small smooth 3D noise, used to make the hair a little uneven.
function noise3(x, y, z) {
  const h = (a, b, c) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
           l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v), w);
}

// Strands for the hair: short light streaks on black, mostly along the
// texture's v axis. Used both as the hair's bump map and as its alpha map.
function strandTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
  g.lineCap = 'round';
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * 512, y = Math.random() * 512;
    const v = 120 + Math.random() * 135, len = 14 + Math.random() * 34;
    g.strokeStyle = `rgb(${v},${v},${v})`;
    g.lineWidth = 1 + Math.random() * 2.2;
    const bend = (Math.random() - 0.5) * 8;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + bend, y + len / 2, x + bend * 1.6, y + len); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(7, 7);
  return t;
}

// The eyeball's texture: white, a dark brown iris and a black pupil, drawn so
// the iris sits on the eyeball's +z side (where three.js puts u = 0.25).
function eyeTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  const sclera = g.createLinearGradient(0, 0, 0, 256);
  sclera.addColorStop(0, '#5e4c42'); sclera.addColorStop(0.4, '#c8bcb1'); sclera.addColorStop(1, '#b9ada2');
  g.fillStyle = sclera; g.fillRect(0, 0, 512, 256);
  const cx = 128, cy = 128, r = 40;
  const iris = g.createRadialGradient(cx, cy, 4, cx, cy, r);
  iris.addColorStop(0, '#000'); iris.addColorStop(0.32, '#0b0604'); iris.addColorStop(0.36, '#3a2213');
  iris.addColorStop(0.8, '#24140b'); iris.addColorStop(1, '#0a0503');
  g.fillStyle = iris; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createHead(canvas, { reduced = false } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch (e) {
    return { frame() {}, ready: Promise.reject(new Error('WebGL is not available')) };
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  camera.position.set(0, -0.2, 17);
  camera.lookAt(0, -0.9, 0);

  // Soft reflections from a simple room, so the skin isn't flat.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.28;

  // ---------- Lights ----------
  const key = new THREE.DirectionalLight(0xfff0e4, 2.6);
  key.position.set(4, 5, 8);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -6, near: 1, far: 30 });
  key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
  const rim = new THREE.DirectionalLight(0xff5a1f, 5.5);      // the site's orange, from behind left
  rim.position.set(-6, 3, -6);
  const back = new THREE.DirectionalLight(0xc8d4ff, 0.7);     // a cool edge on the other side
  back.position.set(6, 1, -5);
  const fill = new THREE.HemisphereLight(0x9aa0b0, 0x24160e, 0.55);
  scene.add(key, rim, back, fill);

  const bust = new THREE.Group();      // everything that belongs to the figure
  scene.add(bust);

  let skin, hairMesh, eyeGroup, eyes = [], base, weights, hairBase, hairWeights;
  let W = 1, H = 1;

  // ---------- Turning ----------
  // yaw/pitch: where the head is now; target: where it's heading.
  const turn = { yaw: 0, pitch: 0, vyaw: 0, vpitch: 0 };
  const target = { yaw: 0, pitch: 0 };
  const pointer = { x: 0, y: 0 };          // -1..1 across the canvas
  let dragging = false, dragFrom = null, lastDrag = 0, applied = { yaw: NaN, pitch: NaN };

  const ready = (async () => {
    const [h, map, normalMap, roughMap] = await Promise.all([
      loadHead(),
      new THREE.TextureLoader().loadAsync(asset('skin.jpg')),
      new THREE.TextureLoader().loadAsync(asset('normal.jpg')),
      new THREE.TextureLoader().loadAsync(asset('rough.jpg')),
    ]);
    map.colorSpace = THREE.SRGBColorSpace;
    for (const t of [map, normalMap, roughMap]) t.anisotropy = 4;

    // The skin
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(h.pos.slice(), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(h.nor.slice(), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(h.uv, 2));
    geo.setIndex(new THREE.BufferAttribute(h.idx, 1));
    const skinMat = new THREE.MeshPhysicalMaterial({
      map, normalMap, normalScale: new THREE.Vector2(0.55, 0.55), roughnessMap: roughMap, roughness: 1,
      sheen: 0.12, sheenColor: new THREE.Color(0xff9a70), sheenRoughness: 0.5,
    });
    skin = new THREE.Mesh(geo, skinMat);
    skin.castShadow = skin.receiveShadow = true;
    skin.frustumCulled = false;
    bust.add(skin);
    base = { pos: h.pos, nor: h.nor };
    weights = headWeights(h.pos);

    // The hair is a stack of layers over the scalp (a trick used for fur):
    // a solid inner layer, then thin outer layers that only keep the pixels
    // where a strand texture is dense enough. Higher layers keep fewer, so
    // the outside of the hair is soft and uneven instead of a smooth helmet.
    const LAYERS = [0.62, 0.74, 0.84, 0.93, 1.02, 1.1, 1.18];
    const hp = [], hn = [], huv = [], hcol = [], hidx = [], keep = [];
    for (let i = 0; i < h.meta.count; i++) if (h.hair[i] > 0) keep.push(i);
    const slot = new Int32Array(h.meta.count).fill(-1);
    keep.forEach((i, k) => { slot[i] = k; });
    LAYERS.forEach((f, layer) => {
      const first = hp.length / 3;
      for (const i of keep) {
        const x = h.pos[i * 3], y = h.pos[i * 3 + 1], z = h.pos[i * 3 + 2];
        const nx = h.nor[i * 3], ny = h.nor[i * 3 + 1], nz = h.nor[i * 3 + 2];
        const lumpy = 0.7 + 0.6 * noise3(x * 2.2 + 3, y * 2.2, z * 2.2);
        const d = h.hair[i] * lumpy * f;
        // toward the tips the hair falls forward and down a little (the fringe)
        const front = Math.max(0, nz) * Math.min(1, Math.max(0, (y - 0.6) / 0.9));
        const fall = h.hair[i] * f * f * front * 0.7;
        hp.push(x + nx * d, y + ny * d - fall, z + nz * d + fall * 0.5);
        hn.push(nx, ny, nz);
        huv.push(h.uv[i * 2], h.uv[i * 2 + 1]);
        // vertex alpha: the strand texture is multiplied by this and anything
        // under 0.5 is cut away, so each layer outward is sparser
        // clumps: some patches keep more layers than others, so the outline is tufty
        const clump = 0.7 + 0.6 * noise3(x * 3.3 - 5, y * 3.3 + 2, z * 3.3);
        // near the hairline the hair thins out into separate strands
        const edge = Math.min(1, h.hair[i] / 0.22);
        hcol.push(1, 1, 1, (layer === 0 ? 4 : (1.25 - layer * 0.09) * clump) * (0.45 + 0.55 * edge * edge));
      }
      for (let t = 0; t < h.meta.tris; t++) {
        const a = slot[h.idx[t * 3]], b = slot[h.idx[t * 3 + 1]], c = slot[h.idx[t * 3 + 2]];
        if (a >= 0 && b >= 0 && c >= 0) hidx.push(first + a, first + b, first + c);
      }
    });
    const hgeo = new THREE.BufferGeometry();
    hgeo.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3));
    hgeo.setAttribute('normal', new THREE.Float32BufferAttribute(hn, 3));
    hgeo.setAttribute('uv', new THREE.Float32BufferAttribute(huv, 2));
    hgeo.setAttribute('color', new THREE.Float32BufferAttribute(hcol, 4));
    hgeo.setIndex(hidx);
    const strands = strandTexture();
    hairMesh = new THREE.Mesh(hgeo, new THREE.MeshPhysicalMaterial({
      color: 0x0d0a09, roughness: 0.55, vertexColors: true, alphaMap: strands, alphaTest: 0.5,
      bumpMap: strands, bumpScale: 0.7, side: THREE.DoubleSide,
      sheen: 0.45, sheenColor: new THREE.Color(0x5a3e2c), sheenRoughness: 0.35,
    }));
    hairMesh.receiveShadow = true;
    hairMesh.frustumCulled = false;
    bust.add(hairMesh);
    hairBase = { pos: Float32Array.from(hp), nor: Float32Array.from(hn) };
    hairWeights = headWeights(hairBase.pos);

    // The eyes: they turn with the head (they're in a group that gets the
    // head's full turn) and look toward the pointer.
    eyeGroup = new THREE.Group();
    eyeGroup.position.y = NECK_Y;          // it turns around the neck, like the head
    bust.add(eyeGroup);
    const eyeMat = new THREE.MeshPhysicalMaterial({ map: eyeTexture(), roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.08 });
    for (const e of h.meta.eyes) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(e.r, 40, 28), eyeMat);
      m.position.set(e.c[0], e.c[1] - NECK_Y, e.c[2]);
      m.receiveShadow = true;
      eyeGroup.add(m);
      eyes.push(m);
    }
    resize();
    return true;
  })();

  // 1 for points on the head, 0 on the shoulders, smooth across the neck.
  function headWeights(pos) {
    const w = new Float32Array(pos.length / 3);
    for (let i = 0; i < w.length; i++) {
      // 0 at the collar, 1 from the bottom of the chin up: only the neck twists
      const t = Math.min(1, Math.max(0, (pos[i * 3 + 1] - (NECK_Y - 0.65)) / 1.05));
      w[i] = t * t * (3 - 2 * t);
    }
    return w;
  }

  // Turn every vertex by its weight's share of yaw and pitch, around the neck.
  function deform(geo, b, w, yaw, pitch) {
    const P = geo.attributes.position.array, N = geo.attributes.normal.array;
    for (let i = 0; i < w.length; i++) {
      const k = w[i], j = i * 3;
      if (k === 0) continue;
      const cy = Math.cos(yaw * k), sy = Math.sin(yaw * k), cp = Math.cos(pitch * k), sp = Math.sin(pitch * k);
      for (const [src, dst, isPos] of [[b.pos, P, true], [b.nor, N, false]]) {
        const x = src[j], y = src[j + 1] - (isPos ? NECK_Y : 0), z = src[j + 2];
        // pitch (around x), then yaw (around y)
        const y1 = y * cp - z * sp, z1 = y * sp + z * cp;
        dst[j] = x * cy + z1 * sy;
        dst[j + 1] = y1 + (isPos ? NECK_Y : 0);
        dst[j + 2] = -x * sy + z1 * cy;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.normal.needsUpdate = true;
  }

  // ---------- Input ----------
  canvas.addEventListener('pointerdown', e => {
    dragging = true; dragFrom = { x: e.clientX, y: e.clientY, yaw: target.yaw, pitch: target.pitch };
    canvas.setPointerCapture?.(e.pointerId);
  });
  addEventListener('pointermove', e => {
    const r = canvas.getBoundingClientRect();
    pointer.x = Math.max(-1.5, Math.min(1.5, ((e.clientX - r.left) / r.width) * 2 - 1));
    pointer.y = Math.max(-1.5, Math.min(1.5, ((e.clientY - r.top) / r.height) * 2 - 1));
    if (!dragging) return;
    target.yaw = clampYaw(dragFrom.yaw + (e.clientX - dragFrom.x) * 0.008);
    target.pitch = clampPitch(dragFrom.pitch + (e.clientY - dragFrom.y) * 0.005);
    lastDrag = performance.now();
  });
  const stop = () => { dragging = false; };
  addEventListener('pointerup', stop);
  addEventListener('pointercancel', stop);
  canvas.addEventListener('keydown', e => {
    const step = { ArrowLeft: [-0.25, 0], ArrowRight: [0.25, 0], ArrowUp: [0, -0.12], ArrowDown: [0, 0.12] }[e.key];
    if (!step) return;
    e.preventDefault();
    target.yaw = clampYaw(target.yaw + step[0]); target.pitch = clampPitch(target.pitch + step[1]);
    lastDrag = performance.now();
  });
  const clampYaw = v => Math.max(-1.0, Math.min(1.0, v));       // about 57 degrees each way
  const clampPitch = v => Math.max(-0.35, Math.min(0.4, v));

  function resize() {
    const r = canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    W = r.width; H = r.height;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    // Keep the head and shoulders in frame on narrow and wide canvases alike.
    camera.fov = W / H < 0.8 ? 34 : 28;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);

  const tmp = new THREE.Vector3();
  let last = 0;
  function frame(now) {
    if (!skin) return;
    const dt = Math.min(50, now - (last || now)); last = now;

    // When you're not dragging, the head drifts back to looking at your pointer.
    if (!dragging && now - lastDrag > 1600) {
      const idle = reduced ? 0 : Math.sin(now / 2600) * 0.06;
      target.yaw += (pointer.x * 0.55 + idle - target.yaw) * Math.min(1, dt / 900);
      target.pitch += (pointer.y * 0.22 - target.pitch) * Math.min(1, dt / 900);
    }
    // A spring moves the head toward the target, so it eases and overshoots a touch.
    const k = reduced ? 1 : Math.min(1, dt / 16);
    turn.vyaw = (turn.vyaw + (target.yaw - turn.yaw) * 0.08 * k) * 0.78;
    turn.vpitch = (turn.vpitch + (target.pitch - turn.pitch) * 0.08 * k) * 0.78;
    turn.yaw += turn.vyaw; turn.pitch += turn.vpitch;
    if (reduced) { turn.yaw = target.yaw; turn.pitch = target.pitch; }

    if (Math.abs(turn.yaw - applied.yaw) > 1e-4 || Math.abs(turn.pitch - applied.pitch) > 1e-4 || isNaN(applied.yaw)) {
      deform(skin.geometry, base, weights, turn.yaw, turn.pitch);
      deform(hairMesh.geometry, hairBase, hairWeights, turn.yaw, turn.pitch);
      // the eyes get the head's full turn, around the same neck point
      eyeGroup.rotation.set(turn.pitch, turn.yaw, 0, 'YXZ');
      applied = { yaw: turn.yaw, pitch: turn.pitch };
    }
    // Eyes look at a point in front of the face, pushed toward the pointer.
    tmp.set(pointer.x * 7, -pointer.y * 4 + 0.5, 14);
    for (const e of eyes) e.lookAt(tmp);

    renderer.render(scene, camera);
  }

  return { frame, ready, resize };
}
