// head.js: a 3D head made of glowing dots, drawn with the plain canvas 2D API.
//
// No 3D library here. Each dot is a point (x, y, z). Every frame we:
//   1. rotate it by the head's yaw (left/right) and pitch (up/down),
//   2. project it onto the screen with simple perspective (divide by depth),
//   3. draw it brighter when its surface faces the camera.
//
// The shape is a sphere pushed around: squashed into an egg, a narrower jaw,
// a nose bump, eye sockets, ears, then a neck and shoulders.
// The shading comes from FACE below: a small darkness map made once from a
// photo ('0' light .. 'f' dark). Dark spots (hair, brows, eyes, beard) become
// big orange dots; skin stays as faint small dots. The photo itself isn't shipped.
//
// Interaction: the head looks toward your pointer, you can drag it to spin it,
// arrow keys turn it, and a double click scatters the dots so they fly back.

const FACE = [
  '71000000000027abddddccccc9300000016dffff',
  '000000000269cdddddddcdddccb7200000017eff',
  '000000016ceeedddddddddddddcdb500000002af',
  '00000029eedddddddddddddddddddc8000000005',
  '000003ceeeeeeeeeddeedeeeddddddd810000000',
  '00004cedeeeeeeeedddeeeeeeeeddddd91000000',
  '0002beeeeeeeeeeeeeeeeeddeeeeddddda200000',
  '0008eeefffeeeeeeeeeefeeeeeeeeedddc600000',
  '103eeeffffffffffffeeefeeeeeeeeeedda30000',
  '00afeffffffffffffeeeeeeeeeeeeeeeddc50000',
  '06feefeffffffffffeefeeeeeeeeeeeedde81000',
  '1bfeffffffffffffffeeeffeeeeeeeeeeeeb3100',
  '4eeeffffffffffffffeeeffffffeeeeeeeee8110',
  '5eeffffffffffffffeeffffffeffefeeeeeec300',
  '6effffffffffffffeefffffffffffffeeeeec610',
  '6fefffffffeffffffeeeeeffffffefeeeeeed810',
  '6ffffffffffeeffedccbbbdddeeeeeeeeeede911',
  '5effffffffeeeedca998889aabbceeeeeeede801',
  '4effffffffeeedb977766656668abbcddeeee701',
  '4effffffedddcb9776655555566788beeeeee601',
  '2cfffffdcbba987765555555566677aeeeeeb211',
  '08ffffebbaa9877655555555566677aeeeee8111',
  '03efffcbaa98766555555555566677aeeeed4011',
  '11bffeba88766655555555555556679ceee81111',
  '11bffcbbbb976555555555445567888aeee40111',
  '16dffbdffffedb8555555578accdddb9eec61111',
  '19dfebbaaabdffdbc889aadeedb98898dea83111',
  '18cfeabbccdeedddfededccddba88788ce983111',
  '169ddabee9ef9adccbaaaab9dfcbc988cc672111',
  '158cc9abb89a7adba9778ab69b68c987bb552111',
  '147bb9999988889a9766887877788777ba541111',
  '137ab987777777898656776676666677b9541111',
  '138bc987666667887556666665555677b9531111',
  '128bc987666666886556765555555568b8631111',
  '116bc987665557886456765555555678b8721111',
  '113ada87655557875445675445555679a8511111',
  '1124aa9876555888544567644555667a95211111',
  '11116b987765699d956b97655566678a41111111',
  '11215ba9886668bcc89cb8655666779711111111',
  '11214ba99877779aaa989766666788a511111111',
  '22212aba988879aa98999866777889a311111111',
  '222229baa99abba98789aa9888888a8111111111',
  '222217caa9bdcba998899abb98888b6111111111',
  '222214bbaabcccca999abcbba8889b4111111111',
  '222222abaabbba87667789aa9888a82111111111',
  '2222229baaaaaaa8655788999899941211111111',
  '2222229cbbaaaabcbbbba8889999622211111111',
  '2222229cbbaaa99abcaa98888999512211111111',
  '222223abcbbaa987777778889999512221111111',
  '222225aabcbaa998887788899999412221111111',
  '222226a9abcbaaaaa9988899aa98412222211111',
  '222238999abcbbbcccbaaaaaa888412222211211',
  '3446899999abcccddcccbaa98878632222222222',
  '568aa9888899abcccbbba9988778982222223222'
];
const FC = FACE[0].length, FR = FACE.length;

// Darkness of the photo at model coordinates (x, y), 0..1.
// Model x runs -0.78..0.78 across the face, y runs 1.05 (top of hair) .. -1 (chin).
function photo(x, y) {
  const u = Math.round(18.5 + (x / 0.78) * 19.5);
  const v = Math.round(((1.05 - y) / 2.05) * 46);
  if (u < 0 || u >= FC || v < 0 || v >= FR) return 0.35;
  return parseInt(FACE[v][u], 16) / 15;
}

const gauss = (a, s) => Math.exp(-(a / s) * (a / s));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Builds every dot once. Each dot: position, surface normal, darkness, and
// "part" (0 head, 1 neck, 2 shoulders). Exported so it can be tested in Node.
export function buildHead(count = 2600) {
  const pts = [];
  const golden = Math.PI * (3 - Math.sqrt(5));

  // Head: points spread evenly over a sphere (a "Fibonacci sphere"), then reshaped.
  for (let i = 0; i < count; i++) {
    const dy = 1 - (i + 0.5) * 2 / count;
    const r = Math.sqrt(1 - dy * dy), a = i * golden;
    const dx = Math.cos(a) * r, dz = Math.sin(a) * r;

    let x = dx * 0.78, y = dy * 1.05, z = dz * 0.88;
    if (y < 0) {                                   // jaw gets narrower toward the chin
      const t = Math.min(1, -y / 1.05);
      x *= 1 - 0.34 * t * t;
      z *= 1 - 0.12 * t;
      if (dz > 0) z += 0.05 * t;
    }
    if (dz > 0.3) {                                // face features, front only
      const f = smooth(0.3, 0.7, dz);
      z += f * 0.17 * gauss(x, 0.085) * gauss(y + 0.2, 0.2);                  // nose
      z -= f * 0.07 * gauss(Math.abs(x) - 0.3, 0.13) * gauss(y - 0.1, 0.1);  // eye sockets
      z += f * 0.035 * gauss(y - 0.24, 0.06) * gauss(x, 0.4);                 // brow ridge
      z += f * 0.035 * gauss(y + 0.56, 0.06) * gauss(x, 0.18);                // lips
    }

    // Shading: the photo on the front, "hair" on the top and back, skin elsewhere.
    const back = y > 0.05 ? 0.95 : (dz < -0.25 && y > -0.45 ? 0.85 : 0.38);
    const w = smooth(0.0, 0.45, dz);
    const dark = w * photo(dx * 0.78, dy * 1.05) + (1 - w) * back;
    pts.push({ x, y, z, nx: dx, ny: dy, nz: dz, dark, part: 0 });
  }

  // Ears: two small flattened blobs on the sides.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1);
      const ex = Math.sin(b) * Math.cos(a), ey = Math.cos(b), ez = Math.sin(b) * Math.sin(a);
      pts.push({ x: side * 0.76 + ex * 0.06, y: 0.02 + ey * 0.17, z: -0.04 + ez * 0.09,
                 nx: side * 0.9, ny: ey * 0.3, nz: ez * 0.3, dark: 0.4, part: 0 });
    }
  }

  // Neck: a short tube under the head.
  for (let i = 0; i < 300; i++) {
    const a = (i * golden) % (Math.PI * 2), t = (i + 0.5) / 300;
    pts.push({ x: Math.cos(a) * 0.34, y: -0.7 - t * 0.85, z: -0.12 + Math.sin(a) * 0.3,
               nx: Math.cos(a), ny: 0, nz: Math.sin(a), dark: 0.36, part: 1 });
  }

  // Shoulders: rings that widen as they go down, like the top of a T-shirt.
  for (let i = 0; i < 900; i++) {
    const a = (i * golden) % (Math.PI * 2), s = (i + 0.5) / 900;
    const rx = 0.42 + 1.05 * Math.sqrt(s), rz = 0.34 + 0.3 * s;
    pts.push({ x: Math.cos(a) * rx, y: -1.5 - 0.42 * Math.pow(s, 0.7), z: -0.12 + Math.sin(a) * rz,
               nx: Math.cos(a) * 0.8, ny: 0.5, nz: Math.sin(a), dark: 0.55, part: 2 });
  }
  return pts;
}

// Turns a point by yaw (around the vertical axis) then pitch (around the
// horizontal axis), about a pivot at the base of the head.
export const PIVOT_Y = -0.55;
export function rotate(x, y, z, cy, sy, cp, sp) {
  y -= PIVOT_Y;
  const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;   // yaw
  const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;  // pitch
  return [x1, y2 + PIVOT_Y, z2];
}

// How much a surface normal faces the camera after rotation (1 = straight at us).
// Normals are directions, so they turn without the pivot.
function facingOf(nx, ny, nz, cy, sy, cp, sp) {
  const z1 = -nx * sy + nz * cy;
  return ny * sp + z1 * cp;
}

export function createHead(canvas, { reduced = false } = {}) {
  const ctx = canvas.getContext('2d');
  const pts = buildHead(matchMedia('(max-width: 700px)').matches ? 3200 : 5200);
  // Each dot also has an offset that springs back to 0 (used for assemble and scatter).
  for (const p of pts) {
    const a = Math.random() * Math.PI * 2, b = Math.random() * Math.PI, d = reduced ? 0 : 2.5 + Math.random() * 2;
    p.ox = Math.sin(b) * Math.cos(a) * d; p.oy = Math.cos(b) * d; p.oz = Math.sin(b) * Math.sin(a) * d;
  }

  let W = 0, H = 0, dpr = 1;
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  resize();
  new ResizeObserver(resize).observe(canvas);

  // ---- rotation state ----
  let yaw = 0, pitch = 0, vyaw = 0, vpitch = 0;
  let lookYaw = 0, lookPitch = 0, hasPointer = false;
  let dragging = false, lastX = 0, lastY = 0, lastTouch = -1e9;
  const hover = { x: -1e4, y: -1e4 };

  // Look toward the pointer, wherever it is on the page.
  addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height * 0.42;
    lookYaw = clamp((e.clientX - cx) / (innerWidth * 0.5), -1, 1) * 0.75;
    lookPitch = clamp((e.clientY - cy) / (innerHeight * 0.6), -1, 1) * 0.35;
    hasPointer = e.pointerType === 'mouse';
    hover.x = e.clientX - r.left; hover.y = e.clientY - r.top;
    if (!dragging) return;
    vyaw = (e.clientX - lastX) * 0.01;
    vpitch = (e.clientY - lastY) * 0.006;
    yaw += vyaw; pitch = clamp(pitch + vpitch, -0.7, 0.7);
    lastX = e.clientX; lastY = e.clientY; lastTouch = performance.now();
  });
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true; vyaw = vpitch = 0;
    lastX = e.clientX; lastY = e.clientY; lastTouch = performance.now();
    canvas.setPointerCapture(e.pointerId);
  });
  const stop = () => { dragging = false; lastTouch = performance.now(); };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
  canvas.addEventListener('pointerleave', () => { if (!dragging) hover.x = hover.y = -1e4; });
  canvas.addEventListener('dblclick', scatter);

  // Arrow keys turn the head too, when the canvas has focus.
  canvas.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: [-0.3, 0], ArrowRight: [0.3, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key];
    if (!k) return;
    e.preventDefault();
    yaw += k[0]; pitch = clamp(pitch + k[1], -0.7, 0.7); vyaw = vpitch = 0; lastTouch = performance.now();
  });

  function scatter() {
    if (reduced) return;
    for (const p of pts) {
      const k = 0.6 + Math.random() * 1.6;
      p.ox += p.nx * k; p.oy += p.ny * k; p.oz += p.nz * k;
    }
  }

  // Dots are grouped into "buckets" by colour and brightness, so we change
  // fillStyle ~20 times a frame instead of once per dot.
  const LEVELS = 10;
  const buckets = Array.from({ length: LEVELS * 2 }, () => []);
  const colours = ['255,90,31', '255,214,196'];   // orange for features, pale for skin

  function frame(now) {
    // 1. update rotation
    if (!dragging) {
      if (now - lastTouch > 1400) {
        // Ease toward where the pointer is (or sway gently on touch screens).
        const ty = hasPointer ? lookYaw : (reduced ? 0.3 : 0.4 * Math.sin(now / 2600));
        const tp = hasPointer ? lookPitch : (reduced ? 0 : 0.08 * Math.sin(now / 3300));
        const target = ty + Math.PI * 2 * Math.round((yaw - ty) / (Math.PI * 2)); // nearest full turn
        yaw += (target - yaw) * 0.05;
        pitch += (tp - pitch) * 0.05;
      } else {
        yaw += vyaw; pitch = clamp(pitch + vpitch, -0.7, 0.7);  // keep spinning after release
        vyaw *= 0.94; vpitch *= 0.9;
      }
    }

    // 2. project every dot and drop it in a bucket
    for (const b of buckets) b.length = 0;
    const scale = Math.min(W, H * 0.92) * 0.32;
    const cx = W / 2, cy = H * 0.38, camZ = 4.2;
    const head = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
    const ny = yaw * 0.6, neck = [Math.cos(ny), Math.sin(ny), Math.cos(pitch * 0.4), Math.sin(pitch * 0.4)];
    const by = yaw * 0.25, body = [Math.cos(by), Math.sin(by), 1, 0];
    const base = Math.max(0.9, scale * 0.012);

    for (const p of pts) {
      p.ox *= 0.93; p.oy *= 0.93; p.oz *= 0.93;    // spring back toward the shape
      const R = p.part === 0 ? head : p.part === 1 ? neck : body;
      const [x, y, z] = rotate(p.x + p.ox, p.y + p.oy, p.z + p.oz, R[0], R[1], R[2], R[3]);
      const facing = facingOf(p.nx, p.ny, p.nz, R[0], R[1], R[2], R[3]);
      // A dot flying in from the load animation can pass the camera. Skip it:
      // a negative depth would give a negative circle size, and canvas throws on that.
      if (camZ - z < 0.6) continue;
      const persp = camZ / (camZ - z);
      const sx = cx + x * scale * persp, sy = cy - y * scale * persp;

      const feature = clamp((p.dark - 0.42) / 0.53, 0, 1);  // 0 skin .. 1 hair, brows, eyes
      let alpha = facing > 0 ? 0.28 + 0.72 * facing : 0.05 + 0.08 * (1 + facing);
      alpha *= 0.62 + 0.38 * feature;
      if (p.part === 2) alpha *= 0.55;
      const dh = Math.hypot(sx - hover.x, sy - hover.y);
      if (dh < 70) alpha = Math.min(1, alpha + (1 - dh / 70) * 0.5);   // glow under the pointer

      const r = Math.max(0.3, base * persp * (0.8 + 1.0 * feature));
      const level = clamp(Math.round(alpha * (LEVELS - 1)), 0, LEVELS - 1);
      buckets[(feature > 0.25 ? 0 : LEVELS) + level].push(sx, sy, r);
    }

    // 3. draw; "lighter" blending makes overlapping dots glow
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    buckets.forEach((b, i) => {
      if (!b.length) return;
      const level = i % LEVELS, colour = colours[i < LEVELS ? 0 : 1];
      ctx.fillStyle = `rgba(${colour},${((level + 1) / LEVELS).toFixed(2)})`;
      ctx.beginPath();
      for (let k = 0; k < b.length; k += 3) {
        ctx.moveTo(b[k] + b[k + 2], b[k + 1]);
        ctx.arc(b[k], b[k + 1], b[k + 2], 0, Math.PI * 2);
      }
      ctx.fill();
    });
    ctx.globalCompositeOperation = 'source-over';
  }

  return { frame, scatter, resize };
}
