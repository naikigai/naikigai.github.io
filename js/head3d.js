// head3d.js: the 3D head in the hero, drawn with three.js (WebGL).
//
// The base is a real head scan: "Infinite, 3D Head Scan" by Lee Perry-Smith
// (Infinite-Realities), CC BY 3.0, from the three.js examples. tools/README.md
// explains how it was changed offline: the face slimmed, the eyes opened, a
// new skin texture painted in a brown skin tone, thick brows, a moustache and
// a T-shirt. The result is assets/head.json plus three textures.
//
// In the browser this file:
//   1. reads head.json into a mesh (positions, normals, texture coordinates)
//   2. grows hair: a dark layer over the scalp, then thousands of thin
//      strands on top of it, combed forward and to one side
//   3. adds two eyeballs that follow your pointer
//   4. lights it like a portrait: warm key light, orange rim, cool back light
//   5. turns the head when you drag it, the way a person does: the shoulders
//      turn a little, the neck twists, and the head carries the rest.

import * as THREE from './vendor/three.js';

const asset = name => new URL(`../assets/${name}`, import.meta.url).href;

// The neck's own axis (scan units, after head.json's centring). The head turns
// around a vertical line through the middle of the neck, not the face.
const PIVOT = { y: -2.4, z: -0.75 };
const BODY_SHARE = 0.3;      // how much of a turn the shoulders take
const MAX_YAW = 1.0, MIN_PITCH = -0.3, MAX_PITCH = 0.32;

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

// Small smooth 3D noise (0..1), used so neighbouring strands bend together.
function noise3(x, y, z) {
  const h = (a, b, c) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
           l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v), w);
}

// A random number generator with a fixed seed, so the hair is the same on
// every visit.
function seeded(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------- Hair strands ----------
// Each strand starts at a random point on the scalp and is grown in a few
// short steps: first along the way the hair is combed (forward and to the
// right on top, down on the sides and back), lifted off the scalp for
// volume, then pulled down a little more each step, with a slight wave.
// Strands that start close together share their direction and lift (through
// smooth noise), so they form locks instead of looking like fur.
const STEPS = 7;
function growStrands(h, count) {
  const rand = seeded(20261215);
  const { pos, nor, hair, idx } = h;
  // The scalp's triangles, picked in proportion to their area so the strands
  // spread evenly.
  const tris = [], area = [];
  let total = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    if (hair[a] + hair[b] + hair[c] < 0.03) continue;
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    total += Math.hypot(cx, cy, cz) / 2;
    tris.push(a, b, c); area.push(total);
  }

  // The scalp points, in a coarse 3D grid so we can find the ones near any
  // spot quickly. Strands use them to stay on top of the hair's volume.
  const scalp = [];
  for (let i = 0; i < hair.length; i++) if (hair[i] > 0) scalp.push(i);
  const CELL = 0.6, grid = new Map();
  const cellOf = (x, y, z) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`;
  for (const i of scalp) {
    const key = cellOf(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(i);
  }
  // How far point q is above the scalp, and the scalp's normal and hair
  // thickness there: a blend of the nearest scalp points' values.
  const near = { h: 0, t: 0, n: [0, 0, 0], ok: false };
  function probe(q) {
    const gx = Math.floor(q[0] / CELL), gy = Math.floor(q[1] / CELL), gz = Math.floor(q[2] / CELL);
    let ws = 0, hs = 0, ts = 0, nx = 0, ny = 0, nz = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const list = grid.get(`${gx + dx},${gy + dy},${gz + dz}`);
      if (!list) continue;
      for (const i of list) {
        const ex = q[0] - pos[i * 3], ey = q[1] - pos[i * 3 + 1], ez = q[2] - pos[i * 3 + 2];
        const d2 = ex * ex + ey * ey + ez * ez;
        const w = 1 / (d2 * d2 + 1e-4);
        ws += w;
        hs += w * (ex * nor[i * 3] + ey * nor[i * 3 + 1] + ez * nor[i * 3 + 2]);
        ts += w * hair[i];
        nx += w * nor[i * 3]; ny += w * nor[i * 3 + 1]; nz += w * nor[i * 3 + 2];
      }
    }
    near.ok = ws > 0;
    if (!near.ok) return near;
    const l = Math.hypot(nx, ny, nz) || 1;
    near.h = hs / ws; near.t = ts / ws; near.n[0] = nx / l; near.n[1] = ny / l; near.n[2] = nz / l;
    return near;
  }

  const P = STEPS + 1;                     // points per strand
  const out = {
    pos: new Float32Array(count * P * 3), dir: new Float32Array(count * P * 3),
    nor: new Float32Array(count * 3), seed: new Float32Array(count), depth: new Float32Array(count), last: new Float32Array(count).fill(STEPS), n: 0,
  };
  const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; a[0] /= l; a[1] /= l; a[2] /= l; return a; };

  let tries = 0;
  while (out.n < count && tries++ < count * 4) {
    // pick a triangle, then a point in it
    const r = rand() * total;
    let lo = 0, hi = area.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (area[m] < r) lo = m + 1; else hi = m; }
    const a = tris[lo * 3], b = tris[lo * 3 + 1], c = tris[lo * 3 + 2];
    let u = rand(), w = rand();
    if (u + w > 1) { u = 1 - u; w = 1 - w; }
    const s = 1 - u - w;
    const hv = hair[a] * s + hair[b] * u + hair[c] * w;          // hair thickness here, 0..0.6
    const density = smooth(0.0, 0.06, hv);
    if (rand() > density) continue;                                // fewer strands near the hairline
    const p = [0, 1, 2].map(k => pos[a * 3 + k] * s + pos[b * 3 + k] * u + pos[c * 3 + k] * w);
    const n = norm([0, 1, 2].map(k => nor[a * 3 + k] * s + nor[b * 3 + k] * u + nor[c * 3 + k] * w));

    // Where on the head: "top" is 1 on the crown and the front, 0 on the
    // sides and back (normals tell us which way the scalp faces).
    const top = smooth(0.3, 0.75, n[1] + 0.5 * Math.max(0, n[2]));
    // Which way the hair is combed here, before it's flattened onto the
    // scalp: forward and to the right on top, down and back on the sides.
    const front = smooth(0.4, 0.85, n[2]);                          // the part over the forehead
    const flow = [0, 1, 2].map(k => [0.3 * top, -0.75 * (1 - top), 0.9 * top - 0.7 * (1 - top)][k] * (1 - front) + [0.3, -1, 0.1][k] * front);
    // Neighbouring strands turn together (locks); each one also a little alone.
    const lock = noise3(p[0] * 2.6 + 7, p[1] * 2.6, p[2] * 2.6) - 0.5;
    const lock2 = noise3(p[0] * 2.6 - 3, p[1] * 2.6 + 5, p[2] * 2.6) - 0.5;
    // flatten the flow onto the scalp: t = flow minus its part along the normal
    const d0 = flow[0] * n[0] + flow[1] * n[1] + flow[2] * n[2];
    let t = norm([flow[0] - n[0] * d0, flow[1] - n[1] * d0, flow[2] - n[2] * d0]);
    let bx = norm([n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]]);
    const turn = lock * 0.9 + (rand() - 0.5) * 0.5;
    t = norm([0, 1, 2].map(k => t[k] * Math.cos(turn) + bx[k] * Math.sin(turn)));
    bx = norm([n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]]);

    // Each strand settles at its own height inside the hair's volume (a
    // share of the hair's thickness there), so together they fill it. No
    // strand may rise above the volume's outer edge, which is what gives the
    // hairstyle a clean shape instead of a fuzzy ball.
    const layer = 0.55 + 0.45 * rand();
    const lift = 0.2 + 0.25 * top;                                   // radians off the scalp at the root
    const len = (0.38 + 0.72 * top) * (0.8 + 0.4 * rand()) * (0.45 + 0.55 * density);
    // Over the forehead the fringe ends above the brows. Each lock ends at
    // its own height, so the edge is uneven, not cut straight.
    const tuft = noise3(p[0] * 7 + 1, p[1] * 7, p[2] * 7);           // small locks, so the edge is pointed
    // A triangle wave across the forehead makes pointed locks; noise moves them.
    const wv = p[0] * 2.3 + 0.8 * lock2 + 0.3;
    const clump = Math.abs(wv - Math.floor(wv) - 0.5) * 2;           // 0 at a lock's tip, 1 between locks
    const floor = 0.6 + 0.3 * clump + 0.12 * tuft + 0.04 * rand() + 0.08 * (p[0] + 1) * 0.5 - 0.5 * smooth(0.75, 1.25, Math.abs(p[0]));   // the temples hang lower
    const step = len / STEPS;
    const gravity = 0.6 + 0.4 * (1 - top);
    const wave = 0.25 + 0.25 * rand(), phase = lock * 10 + rand() * 1.2;

    const dir = norm([0, 1, 2].map(k => t[k] * Math.cos(lift) + n[k] * Math.sin(lift)));
    // start just under the dark under-layer
    const q = [0, 1, 2].map(k => p[k] + n[k] * hv * 0.3);
    const base = out.n * P * 3;
    let ended = false;          // once a strand has ended, its last points sit on its tip
    for (let k = 0; k < P; k++) {
      out.pos[base + k * 3] = q[0]; out.pos[base + k * 3 + 1] = q[1]; out.pos[base + k * 3 + 2] = q[2];
      if (ended) continue;
      // next direction: pulled down, and swung side to side for the wave
      const sw = Math.sin(phase + k * 1.3) * wave * 0.45;
      dir[0] += bx[0] * sw; dir[1] += bx[1] * sw - gravity * step; dir[2] += bx[2] * sw;
      norm(dir);
      if (q[2] > 0.2 && q[1] + dir[1] * step < floor) { ended = true; out.last[out.n] = k; continue; }
      q[0] += dir[0] * step; q[1] += dir[1] * step; q[2] += dir[2] * step;
      // Keep the strand inside its band of the volume: push it up if it
      // dipped under its layer, down if it rose past the outer edge, and
      // turn it to run along the surface.
      const pr = probe(q);
      if (!pr.ok) continue;

      const lo = pr.t * layer + 0.015, hi = pr.t * 1.02 + 0.03;
      const fix = pr.h < lo ? lo - pr.h : pr.h > hi ? hi - pr.h : 0;
      if (fix) {
        q[0] += pr.n[0] * fix; q[1] += pr.n[1] * fix; q[2] += pr.n[2] * fix;
        const dn = dir[0] * pr.n[0] + dir[1] * pr.n[1] + dir[2] * pr.n[2];
        if (dn * fix < 0) { dir[0] -= pr.n[0] * dn; dir[1] -= pr.n[1] * dn; dir[2] -= pr.n[2] * dn; norm(dir); }
      }
    }
    // the direction at each point: toward its neighbours (smooth along the strand)
    for (let k = 0; k < P; k++) {
      const i0 = base + Math.max(0, k - 1) * 3, i1 = base + Math.min(P - 1, k + 1) * 3;
      const d = norm([out.pos[i1] - out.pos[i0], out.pos[i1 + 1] - out.pos[i0 + 1], out.pos[i1 + 2] - out.pos[i0 + 2]]);
      out.dir[base + k * 3] = d[0]; out.dir[base + k * 3 + 1] = d[1]; out.dir[base + k * 3 + 2] = d[2];
    }
    out.nor[out.n * 3] = n[0]; out.nor[out.n * 3 + 1] = n[1]; out.nor[out.n * 3 + 2] = n[2];
    out.seed[out.n] = rand();
    out.depth[out.n] = (1 - (layer - 0.55) / 0.45) * density;   // edge strands are on the outside
    out.n++;
  }
  return out;
}

// The strands are drawn as thin ribbons that always face the camera. Each
// strand point becomes two vertices, pushed apart sideways in the vertex
// shader. Lighting uses the classic hair model (Kajiya-Kay): a strand catches
// light in a band across its length, which is what makes hair look like hair
// and not like a smooth surface.
function strandMesh(s, lights) {
  const P = STEPS + 1, V = s.n * P * 2;
  const pos = new Float32Array(V * 3), dir = new Float32Array(V * 3), rootN = new Float32Array(V * 3);
  const side = new Float32Array(V), along = new Float32Array(V), seed = new Float32Array(V), depth = new Float32Array(V);
  for (let i = 0; i < s.n; i++) for (let k = 0; k < P; k++) for (let e = 0; e < 2; e++) {
    const vi = (i * P + k) * 2 + e, src = (i * P + k) * 3;
    for (let c = 0; c < 3; c++) { pos[vi * 3 + c] = s.pos[src + c]; dir[vi * 3 + c] = s.dir[src + c]; rootN[vi * 3 + c] = s.nor[i * 3 + c]; }
    side[vi] = e ? 1 : -1; along[vi] = Math.min(1, k / Math.max(1, s.last[i])); seed[vi] = s.seed[i]; depth[vi] = s.depth[i];
  }
  const index = new Uint32Array(s.n * STEPS * 6);
  let j = 0;
  for (let i = 0; i < s.n; i++) for (let k = 0; k < STEPS; k++) {
    const a = (i * P + k) * 2;
    index[j++] = a; index[j++] = a + 1; index[j++] = a + 2;
    index[j++] = a + 1; index[j++] = a + 3; index[j++] = a + 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('strandDir', new THREE.BufferAttribute(dir, 3));
  geo.setAttribute('rootN', new THREE.BufferAttribute(rootN, 3));
  geo.setAttribute('side', new THREE.BufferAttribute(side, 1));
  geo.setAttribute('along', new THREE.BufferAttribute(along, 1));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  geo.setAttribute('depth', new THREE.BufferAttribute(depth, 1));
  geo.setIndex(new THREE.BufferAttribute(index, 1));

  const uniforms = { width: { value: 0.016 } };
  lights.forEach((l, i) => {
    uniforms[`lDir${i}`] = { value: l.position.clone().normalize() };
    uniforms[`lCol${i}`] = { value: l.color.clone().multiplyScalar(l.intensity) };
  });
  const mat = new THREE.ShaderMaterial({
    uniforms,
    alphaToCoverage: true,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      attribute vec3 strandDir; attribute vec3 rootN;
      attribute float side; attribute float along; attribute float seed; attribute float depth;
      uniform float width;
      varying vec3 vT; varying vec3 vN; varying vec3 vPos; varying float vAlong; varying float vSeed; varying float vSide; varying float vDepth;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec3 T = normalize(mat3(modelMatrix) * strandDir);
        vec3 V = normalize(cameraPosition - wp.xyz);
        vec3 S = normalize(cross(T, V));
        // thick at the root, a fine point at the tip
        wp.xyz += S * side * width * (1.0 - 0.8 * along) * (0.6 + 0.8 * seed);
        vT = T; vN = normalize(mat3(modelMatrix) * rootN); vPos = wp.xyz;
        vAlong = along; vSeed = seed; vSide = side; vDepth = depth;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 lDir0; uniform vec3 lCol0; uniform vec3 lDir1; uniform vec3 lCol1; uniform vec3 lDir2; uniform vec3 lCol2;
      varying vec3 vT; varying vec3 vN; varying vec3 vPos; varying float vAlong; varying float vSeed; varying float vSide; varying float vDepth;
      vec3 base; vec3 T; vec3 N; vec3 V;
      vec3 light(vec3 L, vec3 C, float edgeOnly) {
        float wrap = clamp(dot(N, L) * 0.85 + 0.15, 0.0, 1.0);        // soft: hair lets light through
        vec3 H = normalize(L + V);
        float th = dot(T, H);
        float spec1 = pow(sqrt(max(0.0, 1.0 - th * th)), 90.0);       // sharp white shine
        float th2 = dot(normalize(T - N * 0.25), H);
        float spec2 = pow(sqrt(max(0.0, 1.0 - th2 * th2)), 22.0);     // broader, coloured by the hair
        float back = pow(max(0.0, dot(V, -L)), 6.0);                   // glow when the light is behind
        // lights from behind only reach the outline of the hair
        C *= mix(1.0, pow(1.0 - abs(dot(N, V)), 1.5), edgeOnly);
        return C * (base * wrap * 0.32 + vec3(0.035) * spec1 * wrap + base * 0.8 * spec2 * wrap + base * 0.8 * back);
      }
      void main() {
        T = normalize(vT); N = normalize(vN); V = normalize(cameraPosition - vPos);
        base = vec3(0.010, 0.0075, 0.0065) * (0.6 + 0.8 * vSeed);     // black with a little brown
        float ao = 1.0 - 0.7 * vDepth * (1.0 - smoothstep(0.0, 0.8, vAlong));   // darker deep in the hair
        vec3 col = base * vec3(0.3, 0.3, 0.34) * ao;                     // a little ambient light
        col += (light(lDir0, lCol0, 0.0) + light(lDir1, lCol1, 1.0) + light(lDir2, lCol2, 1.0)) * ao;
        // soft edges across the ribbon and at the tip
        float a = (1.0 - vSide * vSide * 0.5) * (1.0 - smoothstep(0.8, 1.0, vAlong) * 0.5);
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

// The eyeball's texture: white, a dark brown iris and a black pupil, drawn so
// the iris sits on the eyeball's +z side (where three.js puts u = 0.25).
function eyeTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  const sclera = g.createLinearGradient(0, 0, 0, 256);
  sclera.addColorStop(0, '#4a3a32'); sclera.addColorStop(0.42, '#b3a395'); sclera.addColorStop(1, '#a29283');
  g.fillStyle = sclera; g.fillRect(0, 0, 512, 256);
  const cx = 128, cy = 128, r = 48;
  // the white gets darker away from the iris, so the corners aren't bright
  const shade = g.createRadialGradient(cx, cy, r, cx, cy, 190);
  shade.addColorStop(0, 'rgba(40,25,18,0)'); shade.addColorStop(1, 'rgba(40,25,18,0.75)');
  g.fillStyle = shade; g.fillRect(0, 0, 512, 256);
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
  const narrow = Math.min(innerWidth, innerHeight) < 700;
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
  const rim = new THREE.DirectionalLight(0xff5a1f, 4.2);      // the site's orange, from behind left
  rim.position.set(-3.5, 2.5, -9);
  rim.castShadow = true;           // so it can't shine through the head onto the face
  rim.shadow.mapSize.set(1024, 1024);
  Object.assign(rim.shadow.camera, { left: -5, right: 5, top: 5, bottom: -6, near: 1, far: 30 });
  rim.shadow.bias = -0.0005; rim.shadow.normalBias = 0.02;
  const back = new THREE.DirectionalLight(0xc8d4ff, 0.7);     // a cool edge on the other side
  back.position.set(6, 1, -5);
  const fill = new THREE.HemisphereLight(0x9aa0b0, 0x24160e, 0.55);
  scene.add(key, rim, back, fill);

  // The figure, in three nested parts so each can turn on its own:
  //   bust  - the shoulders; turns a little, around the neck's axis
  //   model - the scan itself (the skin is bent on the CPU, see deform())
  //   head  - things that ride on the head without bending: eyes and hair
  const bust = new THREE.Group();
  bust.position.z = PIVOT.z;
  const model = new THREE.Group();
  model.position.z = -PIVOT.z;
  bust.add(model);
  const headPivot = new THREE.Group();
  headPivot.position.set(0, PIVOT.y, PIVOT.z);
  const headParts = new THREE.Group();
  headParts.position.set(0, -PIVOT.y, -PIVOT.z);
  headPivot.add(headParts);
  model.add(headPivot);
  scene.add(bust);

  let skin, eyes = [], base, weights;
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
      map, normalMap, normalScale: new THREE.Vector2(0.5, 0.5), roughnessMap: roughMap, roughness: 1,
      sheen: 0.15, sheenColor: new THREE.Color(0xc06a40), sheenRoughness: 0.5,
    });
    skin = new THREE.Mesh(geo, skinMat);
    skin.castShadow = skin.receiveShadow = true;
    skin.frustumCulled = false;
    model.add(skin);
    base = { pos: h.pos, nor: h.nor };
    weights = neckWeights(h.pos);

    // The hair, part 1: a dark layer over the scalp, half as thick as the
    // hair, so no skin shows between the strands. It only covers the head,
    // so it rides along with the head and never bends.
    const keep = [], slot = new Int32Array(h.meta.count).fill(-1);
    for (let i = 0; i < h.meta.count; i++) if (h.hair[i] > 0) { slot[i] = keep.length; keep.push(i); }
    const up = [], un = [], ui = [];
    for (const i of keep) {
      const d = h.hair[i] * 0.45;
      for (let c = 0; c < 3; c++) { up.push(h.pos[i * 3 + c] + h.nor[i * 3 + c] * d); un.push(h.nor[i * 3 + c]); }
    }
    for (let t = 0; t < h.meta.tris; t++) {
      const a = slot[h.idx[t * 3]], b = slot[h.idx[t * 3 + 1]], c = slot[h.idx[t * 3 + 2]];
      if (a >= 0 && b >= 0 && c >= 0 && Math.min(h.hair[keep[a]], h.hair[keep[b]], h.hair[keep[c]]) > 0.07) ui.push(a, b, c);
    }
    const ugeo = new THREE.BufferGeometry();
    ugeo.setAttribute('position', new THREE.Float32BufferAttribute(up, 3));
    ugeo.setAttribute('normal', new THREE.Float32BufferAttribute(un, 3));
    ugeo.setIndex(ui);
    const under = new THREE.Mesh(ugeo, new THREE.MeshStandardMaterial({ color: 0x0b0807, roughness: 0.9 }));
    under.receiveShadow = true;
    headParts.add(under);

    // The hair, part 2: the strands (fewer on small screens).
    headParts.add(strandMesh(growStrands(h, narrow ? 14000 : 28000), [key, rim, back]));

    // The eyes: they ride on the head and look toward the pointer.
    const eyeMat = new THREE.MeshPhysicalMaterial({ map: eyeTexture(), roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.08 });
    for (const e of h.meta.eyes) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(e.r, 40, 28), eyeMat);
      m.position.set(e.c[0], e.c[1], e.c[2]);
      m.receiveShadow = true;
      headParts.add(m);
      eyes.push(m);
    }
    resize();
    return true;
  })();

  // How much each point of the skin follows the head: 0 at the collar, 1
  // from the jaw and the base of the skull up, smooth along the neck. Both
  // ends slope, because the neck starts lower at the front than at the back.
  function neckWeights(pos) {
    const w = new Float32Array(pos.length / 3);
    for (let i = 0; i < w.length; i++) {
      const y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      w[i] = smooth(-3.37 - 0.26 * z, -1.985 - 0.43 * z, y);
    }
    return w;
  }

  // Bend the skin: every point turns by its weight's share of the neck's
  // turn, around the neck's axis. Points with weight 1 turn exactly like the
  // head group, so the hair and eyes stay attached.
  function deform(geo, b, w, yaw, pitch) {
    const P = geo.attributes.position.array, N = geo.attributes.normal.array;
    for (let i = 0; i < w.length; i++) {
      const k = w[i], j = i * 3;
      if (k === 0) continue;
      const cy = Math.cos(yaw * k), sy = Math.sin(yaw * k), cp = Math.cos(pitch * k), sp = Math.sin(pitch * k);
      for (const [src, dst, isPos] of [[b.pos, P, true], [b.nor, N, false]]) {
        const x = src[j], y = src[j + 1] - (isPos ? PIVOT.y : 0), z = src[j + 2] - (isPos ? PIVOT.z : 0);
        // pitch (around x), then yaw (around y)
        const y1 = y * cp - z * sp, z1 = y * sp + z * cp;
        dst[j] = x * cy + z1 * sy;
        dst[j + 1] = y1 + (isPos ? PIVOT.y : 0);
        dst[j + 2] = -x * sy + z1 * cy + (isPos ? PIVOT.z : 0);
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
  const clampYaw = v => Math.max(-MAX_YAW, Math.min(MAX_YAW, v));       // about 57 degrees each way
  const clampPitch = v => Math.max(MIN_PITCH, Math.min(MAX_PITCH, v));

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

  // Jump straight to a pose and hold it, with no easing (used by tests).
  function pose(yaw, pitch = 0) {
    target.yaw = turn.yaw = clampYaw(yaw); target.pitch = turn.pitch = clampPitch(pitch);
    turn.vyaw = turn.vpitch = 0; lastDrag = performance.now() + 1e9;
  }

  const tmp = new THREE.Vector3();
  let last = 0;
  function frame(now) {
    if (!skin) return;
    const dt = Math.min(50, now - (last || now)); last = now;

    // When you're not dragging, the head drifts back to looking at your pointer.
    if (!dragging && now - lastDrag > 1600) {
      const idle = reduced ? 0 : Math.sin(now / 2600) * 0.06;
      target.yaw += (pointer.x * 0.55 + idle - target.yaw) * Math.min(1, dt / 900);
      target.pitch += (pointer.y * 0.2 - target.pitch) * Math.min(1, dt / 900);
    }
    // A spring moves the head toward the target, so it eases and overshoots a touch.
    const k = reduced ? 1 : Math.min(1, dt / 16);
    turn.vyaw = (turn.vyaw + (target.yaw - turn.yaw) * 0.08 * k) * 0.78;
    turn.vpitch = (turn.vpitch + (target.pitch - turn.pitch) * 0.08 * k) * 0.78;
    turn.yaw += turn.vyaw; turn.pitch += turn.vpitch;
    if (reduced) { turn.yaw = target.yaw; turn.pitch = target.pitch; }

    if (Math.abs(turn.yaw - applied.yaw) > 1e-4 || Math.abs(turn.pitch - applied.pitch) > 1e-4 || isNaN(applied.yaw)) {
      // the shoulders take part of the turn; the neck twists the rest
      const neckYaw = turn.yaw * (1 - BODY_SHARE);
      bust.rotation.y = turn.yaw * BODY_SHARE;
      deform(skin.geometry, base, weights, neckYaw, turn.pitch);
      headPivot.rotation.set(turn.pitch, neckYaw, 0, 'YXZ');
      applied = { yaw: turn.yaw, pitch: turn.pitch };
    }
    // Eyes look at a point in front of the face, pushed toward the pointer.
    tmp.set(pointer.x * 7, -pointer.y * 4 + 0.5, 14);
    for (const e of eyes) e.lookAt(tmp);

    renderer.render(scene, camera);
  }

  return { frame, ready, resize, pose };
}
