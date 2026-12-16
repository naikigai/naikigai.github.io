// Face geometry: landmark index sets, smoothing, the region masks and the lash overlay.
// Landmarks are MediaPipe Face Landmarker's 478 points, in source-image pixels.
window.MT = window.MT || {};
(function () {
  const I = {
    oval: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109],
    lipsOut: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185],
    lipsIn: [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191],
    // per eye, upper and lower lid from outer corner to inner corner, brow lines from outer to inner
    eyes: [
      { up: [33, 246, 161, 160, 159, 158, 157, 173, 133], lo: [33, 7, 163, 144, 145, 153, 154, 155, 133], browUp: [70, 63, 105, 66, 107], browLo: [46, 53, 52, 65, 55], cheek: [50, 187], ear: 234, hl: 116, temple: 54, jaw: 172, mouth: 61 },
      { up: [263, 466, 388, 387, 386, 385, 384, 398, 362], lo: [263, 249, 390, 373, 374, 380, 381, 382, 362], browUp: [300, 293, 334, 296, 336], browLo: [276, 283, 282, 295, 285], cheek: [280, 411], ear: 454, hl: 345, temple: 284, jaw: 397, mouth: 291 }
    ],
    skinSamples: [50, 280, 101, 330, 205, 425, 199, 175, 151],
    lipPairs: [[0, 13], [37, 82], [267, 312], [39, 81], [269, 311], [17, 14], [84, 87], [314, 317], [181, 178], [405, 402]]
  };
  MT.IDX = I;

  // ---- small vector helpers -------------------------------------------------
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const mul = (a, s) => [a[0] * s, a[1] * s];
  const len = a => Math.hypot(a[0], a[1]);
  const nrm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const centroid = ps => { let x = 0, y = 0; for (const p of ps) { x += p[0]; y += p[1]; } return [x / ps.length, y / ps.length]; };
  MT.vec = { sub, add, mul, len, nrm, lerp, centroid };

  // Catmull-Rom resample of an open polyline into n points
  function resample(ps, n) {
    const out = [];
    const m = ps.length - 1;
    for (let k = 0; k < n; k++) {
      const t = (k / (n - 1)) * m;
      const i = Math.min(Math.floor(t), m - 1), u = t - i;
      const p0 = ps[Math.max(i - 1, 0)], p1 = ps[i], p2 = ps[i + 1], p3 = ps[Math.min(i + 2, m)];
      const u2 = u * u, u3 = u2 * u;
      out.push([0, 1].map(j => 0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * u + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * u2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * u3)));
    }
    return out;
  }

  // ---- One Euro filter: steady when still, quick when moving ------------------
  MT.Smoother = class {
    constructor(minCutoff = 1.4, beta = 0.04, dCutoff = 1.0) { this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff; this.x = null; }
    reset() { this.x = null; }
    static alpha(cut, dt) { const tau = 1 / (2 * Math.PI * cut); return 1 / (1 + tau / dt); }
    filter(pts, tMs) {
      const n = pts.length * 2;
      if (!this.x || this.x.length !== n || tMs - this.t > 500) {
        this.x = new Float64Array(n); this.dx = new Float64Array(n);
        for (let i = 0; i < pts.length; i++) { this.x[2 * i] = pts[i][0]; this.x[2 * i + 1] = pts[i][1]; }
        this.t = tMs; return pts.map(p => [p[0], p[1]]);
      }
      const dt = Math.max((tMs - this.t) / 1000, 1 / 120); this.t = tMs;
      const ad = MT.Smoother.alpha(this.dCutoff, dt);
      const out = new Array(pts.length);
      for (let i = 0; i < pts.length; i++) {
        const o = [0, 0];
        for (let j = 0; j < 2; j++) {
          const k = 2 * i + j, v = pts[i][j];
          const d = (v - this.x[k]) / dt;
          this.dx[k] += ad * (d - this.dx[k]);
          const a = MT.Smoother.alpha(this.minCutoff + this.beta * Math.abs(this.dx[k]), dt);
          this.x[k] += a * (v - this.x[k]);
          o[j] = this.x[k];
        }
        out[i] = o;
      }
      return out;
    }
  };

  // ---- geometry summary -----------------------------------------------------
  MT.faceInfo = function (P) {
    const faceW = len(sub(P[454], P[234]));
    const up = nrm(sub(P[10], P[152]));
    const roll = Math.atan2(P[263][1] - P[33][1], P[263][0] - P[33][0]);
    return { faceW, up, roll };
  };

  // ---- path helpers -----------------------------------------------------------
  function smoothClosed(ctx, ps) {
    const n = ps.length;
    ctx.beginPath();
    const m0 = lerp(ps[n - 1], ps[0], 0.5);
    ctx.moveTo(m0[0], m0[1]);
    for (let i = 0; i < n; i++) {
      const p = ps[i], q = ps[(i + 1) % n], m = lerp(p, q, 0.5);
      ctx.quadraticCurveTo(p[0], p[1], m[0], m[1]);
    }
    ctx.closePath();
  }
  function scaleAbout(ps, s, c) { c = c || centroid(ps); return ps.map(p => add(c, mul(sub(p, c), s))); }
  function fillShape(ctx, ps, color, op, smooth = true) {
    ctx.globalCompositeOperation = op;
    ctx.fillStyle = color;
    if (smooth) smoothClosed(ctx, ps); else { ctx.beginPath(); ps.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); }
    ctx.fill();
  }
  // soft elliptical blob, added into one colour channel
  function blob(ctx, c, rx, ry, ang, rgb, a) {
    if (rx < 0.5 || ry < 0.5) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(c[0], c[1]); ctx.rotate(ang); ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    const col = (k) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${k})`;
    g.addColorStop(0, col(a)); g.addColorStop(0.35, col(a * 0.78)); g.addColorStop(0.7, col(a * 0.3)); g.addColorStop(1, col(0));
    ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  const angOf = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  const pick = (P, ids) => ids.map(i => P[i]);

  function eyeGeom(P, e) {
    const up = pick(P, e.up), lo = pick(P, e.lo);
    const outer = up[0], inner = up[up.length - 1];
    const ring = up.concat(lo.slice(1, -1).reverse());
    const c = centroid(ring);
    const w = len(sub(outer, inner));
    return { up, lo, outer, inner, ring, c, w };
  }

  // Mask A: R skin (face minus eyes, brows and lips), G lips, B eyeshadow
  // Mask B: R blush, G bronzer, B highlighter
  // Mask C: R brows, G eyeliner, B lip gloss highlight spots
  MT.drawMasks = function (cA, cB, cC, P0, scale, look) {
    const P = P0.map(p => [p[0] * scale, p[1] * scale]);
    const info = MT.faceInfo(P), fw = info.faceW, up = info.up;
    for (const c of [cA, cB, cC]) {
      const x = c.getContext('2d');
      x.globalCompositeOperation = 'source-over'; x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
    }
    const a = cA.getContext('2d'), b = cB.getContext('2d'), cc = cC.getContext('2d');
    const eyes = I.eyes.map(e => eyeGeom(P, e));
    const lipsOut = pick(P, I.lipsOut), lipsIn = pick(P, I.lipsIn);

    // skin
    const oval = pick(P, I.oval);
    fillShape(a, scaleAbout(oval, 0.965), 'rgb(255,0,0)', 'lighter');
    for (const g of eyes) fillShape(a, scaleAbout(g.ring, 1.3), 'rgb(0,255,255)', 'multiply');
    I.eyes.forEach(e => {
      const brow = pick(P, e.browUp).concat(pick(P, e.browLo).reverse());
      fillShape(a, scaleAbout(brow, 1.1), 'rgb(0,255,255)', 'multiply');
    });
    fillShape(a, scaleAbout(lipsOut, 1.05), 'rgb(0,255,255)', 'multiply');

    // lips
    fillShape(a, lipsOut, 'rgb(0,255,0)', 'lighter');
    fillShape(a, scaleAbout(lipsIn, 1.08), 'rgb(255,0,255)', 'multiply');

    // eyeshadow: from the lash line up toward the brow, widest at the outer corner
    I.eyes.forEach((e, k) => {
      const g = eyes[k];
      const lid = resample(g.up, 14);
      const brow = resample(pick(P, e.browLo), 14);
      const top = lid.map((p, i) => {
        const s = i / 13; // 0 outer .. 1 inner
        const h = 0.62 - 0.22 * s;
        return lerp(p, brow[i], h);
      });
      const outerX = add(g.outer, add(mul(nrm(sub(g.outer, g.inner)), g.w * 0.16), mul(up, g.w * 0.08)));
      fillShape(a, [outerX].concat(lid, top.reverse()), 'rgb(0,0,255)', 'lighter');
      fillShape(a, scaleAbout(g.ring, 1.04), 'rgb(255,255,0)', 'multiply');
    });

    // blush, bronzer, highlighter
    const nose = P[4];
    I.eyes.forEach((e, k) => {
      const g = eyes[k];
      const ch = lerp(P[e.cheek[0]], P[e.cheek[1]], 0.28);
      const toEar = angOf(nose, P[e.ear]);
      blob(b, ch, fw * 0.17, fw * 0.12, toEar - 0.35 * (k ? -1 : 1), [255, 0, 0], 1);
      // bronzer: hollow under the cheekbone, temple, jaw
      const hollow = lerp(lerp(P[e.ear], P[e.mouth], 0.36), P[e.jaw], 0.18);
      blob(b, hollow, fw * 0.19, fw * 0.065, angOf(P[e.ear], P[e.mouth]), [0, 255, 0], 1);
      blob(b, P[e.temple], fw * 0.1, fw * 0.08, 0, [0, 255, 0], 0.7);
      blob(b, lerp(P[e.jaw], P[152], 0.25), fw * 0.12, fw * 0.045, angOf(P[e.jaw], P[152]), [0, 255, 0], 0.55);
      // highlighter: top of cheekbone and brow bone
      const hl = lerp(P[e.hl], P[e.cheek[0]], 0.45);
      blob(b, hl, fw * 0.075, fw * 0.03, angOf(P[e.cheek[0]], P[e.ear]) + 0.25 * (k ? 1 : -1), [0, 0, 255], 1);
      const bb = lerp(P[e.browLo[1]], g.up[2], 0.35);
      blob(b, bb, g.w * 0.35, g.w * 0.12, angOf(g.inner, g.outer), [0, 0, 255], 0.55);
    });
    const nb0 = P[6], nb1 = P[195];
    blob(b, lerp(nb0, nb1, 0.5), len(sub(nb1, nb0)) * 0.7, fw * 0.018, angOf(nb0, nb1), [0, 0, 255], 0.8);
    blob(b, add(P[0], mul(sub(P[0], P[13]), 0.45)), fw * 0.025, fw * 0.012, info.roll, [0, 0, 255], 0.7);

    // brows
    I.eyes.forEach(e => {
      const brow = pick(P, e.browUp).concat(pick(P, e.browLo).reverse());
      fillShape(cc, brow, 'rgb(255,0,0)', 'lighter');
    });

    // eyeliner
    const lin = look.liner && look.liner.style;
    if (lin) {
      eyes.forEach(g => {
        const lid = resample(g.up.slice().reverse(), 24); // inner -> outer
        const lower = [], upper = [];
        lid.forEach((p, i) => {
          const s = i / 23;
          const n = nrm(add(nrm(sub(p, g.c)), mul(up, 0.6)));
          const t = g.w * lin.th * (0.25 + 0.75 * Math.pow(s, 1.4));
          lower.push(add(p, mul(n, -g.w * 0.012)));
          upper.push(add(p, mul(n, t)));
        });
        const side = nrm(sub(g.outer, g.inner));
        const shape = lower.slice();
        if (lin.wing > 0) {
          const d = nrm(add(side, mul(up, lin.lift)));
          shape.push(add(g.outer, mul(d, g.w * lin.wing)));
        }
        fillShape(cc, shape.concat(upper.reverse()), 'rgb(0,255,0)', 'lighter', false);
        if (lin.lower) {
          const lo = resample(g.lo.slice().reverse(), 18);
          const band = lo.map(p => add(p, mul(nrm(sub(p, g.c)), g.w * 0.035)));
          fillShape(cc, lo.map(p => add(p, mul(nrm(sub(p, g.c)), -g.w * 0.008))).concat(band.reverse()), 'rgb(0,255,0)', 'lighter', false);
        }
      });
    }

    // gloss highlight spots on the lips
    const lipW = len(sub(P[291], P[61]));
    const ang = angOf(P[61], P[291]);
    const lowC = lerp(P[14], P[17], 0.38);
    blob(cc, lowC, lipW * 0.17, len(sub(P[17], P[14])) * 0.22, ang, [0, 0, 255], 1);
    const upC = lerp(P[0], P[13], 0.5);
    const side = mul(nrm(sub(P[291], P[61])), lipW * 0.13);
    blob(cc, add(upC, side), lipW * 0.06, len(sub(P[0], P[13])) * 0.16, ang, [0, 0, 255], 0.6);
    blob(cc, sub(upC, side), lipW * 0.06, len(sub(P[0], P[13])) * 0.16, ang, [0, 0, 255], 0.6);

    return { faceW: fw };
  };

  // ---- lashes: tapered strands drawn on a transparent overlay -----------------
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function strand(ctx, p, ctrl, end, w0) {
    const L = [], R = [];
    const N = 7;
    for (let i = 0; i <= N; i++) {
      const t = i / N, u = 1 - t;
      const q = [u * u * p[0] + 2 * u * t * ctrl[0] + t * t * end[0], u * u * p[1] + 2 * u * t * ctrl[1] + t * t * end[1]];
      const d = nrm([2 * u * (ctrl[0] - p[0]) + 2 * t * (end[0] - ctrl[0]), 2 * u * (ctrl[1] - p[1]) + 2 * t * (end[1] - ctrl[1])]);
      const w = w0 * (1 - 0.88 * t) * 0.5;
      L.push([q[0] - d[1] * w, q[1] + d[0] * w]); R.push([q[0] + d[1] * w, q[1] - d[0] * w]);
    }
    ctx.beginPath();
    L.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]));
    for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
    ctx.closePath(); ctx.fill();
  }
  MT.drawLashes = function (cv, P, lash, color, alpha) {
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (!lash) return;
    const info = MT.faceInfo(P), up = info.up;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = color; ctx.strokeStyle = color; ctx.globalAlpha = alpha;
    I.eyes.forEach((e, k) => {
      const g = eyeGeom(P, e);
      if (g.w < 4) return;
      const lid = resample(g.up.slice().reverse(), 40); // inner -> outer
      const side = nrm(sub(g.outer, g.inner));
      const r = rng(9137 + k * 7919);
      // darker lash line at the roots
      ctx.lineWidth = g.w * 0.028 * lash.th; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath(); lid.slice(4).forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke();
      for (let i = 0; i < lash.n; i++) {
        const s = Math.min(1, 0.06 + 0.94 * (i + r() * 0.8) / lash.n);
        const idx = s * 39, i0 = Math.floor(idx), i1 = Math.min(i0 + 1, 39);
        const p = lerp(lid[i0], lid[i1], idx - i0);
        const n = nrm(sub(p, g.c));
        const flare = lash.flare || 0.25;
        const dir = nrm(add(add(mul(n, 0.75), mul(up, 0.55)), mul(side, (s - 0.45) * (0.9 + flare))));
        const shape = lash.flare ? 0.4 + 0.75 * Math.pow(s, 0.9) * (1 + flare * 0.25) : 0.42 + 0.7 * Math.sin(Math.min(s * 1.25, 1) * Math.PI * 0.62);
        const L = g.w * 0.17 * lash.len * shape * (0.85 + r() * 0.3);
        const ctrl = add(p, mul(nrm(add(n, mul(up, -0.1))), L * 0.55));
        const end = add(p, mul(dir, L));
        strand(ctx, p, ctrl, end, g.w * 0.013 * lash.th * (0.8 + r() * 0.4));
      }
      if (lash.lower) {
        const lo = resample(g.lo.slice().reverse(), 30);
        for (let i = 0; i < 20; i++) {
          const s = 0.3 + 0.68 * (i + r()) / 20;
          const p = lo[Math.min(29, Math.round(s * 29))];
          const n = nrm(sub(p, g.c));
          const dir = nrm(add(add(n, mul(up, -0.35)), mul(side, (s - 0.5) * 0.6)));
          const L = g.w * 0.1 * (0.6 + 0.6 * s) * (0.8 + r() * 0.4);
          strand(ctx, p, add(p, mul(n, L * 0.5)), add(p, mul(dir, L)), g.w * 0.008 * lash.th);
        }
      }
    });
    ctx.globalAlpha = 1;
  };

  // ---- colour helpers ---------------------------------------------------------
  const toLin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  MT.hexLin = function (hex) { const n = parseInt(hex.slice(1), 16); return [toLin(n >> 16 & 255), toLin(n >> 8 & 255), toLin(n & 255)]; };
  MT.lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  MT.linLab = function (c) {
    const X = (0.4124 * c[0] + 0.3576 * c[1] + 0.1805 * c[2]) / 0.95047;
    const Y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const Z = (0.0193 * c[0] + 0.1192 * c[1] + 0.9505 * c[2]) / 1.08883;
    const f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
  };

  // ---- reading skin, lip and light colour from the frame -------------------------
  // Returns linear-RGB means. The light colour comes from the eye whites, which are close
  // to neutral; when they can't be read reliably the light is treated as neutral.
  MT.measure = function (src, sw, sh, P, scratch) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const i of I.oval) { const p = P[i]; x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    const pad = (x1 - x0) * 0.08;
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(sw, x1 + pad); y1 = Math.min(sh, y1 + pad);
    const cw = Math.max(1, x1 - x0), ch = Math.max(1, y1 - y0);
    const s = Math.min(1, 320 / cw);
    const W = Math.max(1, Math.round(cw * s)), H = Math.max(1, Math.round(ch * s));
    scratch.width = W; scratch.height = H;
    const x = scratch.getContext('2d', { willReadFrequently: true });
    x.drawImage(src, x0, y0, cw, ch, 0, 0, W, H);
    const d = x.getImageData(0, 0, W, H).data;
    const at = (p, r = 1) => {
      const cx = Math.round((p[0] - x0) * s), cy = Math.round((p[1] - y0) * s); const acc = [0, 0, 0]; let n = 0;
      for (let yy = cy - r; yy <= cy + r; yy++) for (let xx = cx - r; xx <= cx + r; xx++) {
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const o = (yy * W + xx) * 4; acc[0] += toLin(d[o]); acc[1] += toLin(d[o + 1]); acc[2] += toLin(d[o + 2]); n++;
      }
      return n ? acc.map(v => v / n) : null;
    };
    const trimmed = (list, lo = 0.2, hi = 0.2) => {
      list = list.filter(Boolean).sort((a, b) => MT.lum(a) - MT.lum(b));
      const use = list.slice(Math.floor(list.length * lo), list.length - Math.floor(list.length * hi));
      const u = use.length ? use : list;
      return u.length ? [0, 1, 2].map(j => u.reduce((t, c) => t + c[j], 0) / u.length) : null;
    };
    const rr = Math.max(1, Math.round(cw * s * 0.012));
    const skin = trimmed(I.skinSamples.map(i => at(P[i], rr)));
    const lip = trimmed(I.lipPairs.map(([a, b]) => at(lerp(P[a], P[b], 0.5), 0)));
    // eye whites: points between each corner and the iris; keep the brightest half
    const sc = [];
    let eyeW = 0;
    I.eyes.forEach(e => {
      const o = P[e.up[0]], n = P[e.up[e.up.length - 1]], mid = lerp(o, n, 0.5);
      eyeW = Math.max(eyeW, len(sub(o, n)) * s);
      const iris = P.length > 473 ? (len(sub(P[468], mid)) < len(sub(P[473], mid)) ? P[468] : P[473]) : mid;
      for (const t of [0.3, 0.42, 0.54]) { sc.push(at(lerp(o, iris, t), 0)); sc.push(at(lerp(n, iris, t), 0)); }
    });
    const sclera = eyeW >= 18 ? trimmed(sc, 0.5, 0.08) : null;
    const unit = c => { const l = MT.lum(c) || 1e-4; return c.map(v => v / l); };
    let illum = [1, 1, 1];
    if (sclera && skin && MT.lum(sclera) > MT.lum(skin) * 0.5) {
      illum = unit(sclera).map(v => Math.min(1.2, Math.max(0.82, 1 + (v - 1) * 0.5)));
      illum = unit(illum);
    }
    return { skin, lip, illum };
  };

  // best-matching shade for the measured skin (light colour removed)
  MT.bestShade = function (shades, m) {
    if (!m || !m.skin) return 0;
    const alb = m.skin.map((v, j) => v / m.illum[j]);
    const L0 = MT.linLab(alb);
    let best = 0, bd = 1e9;
    shades.forEach((s, i) => {
      const L1 = MT.linLab(MT.hexLin(s[2] || s[1]));
      const dd = (L0[0] - L1[0]) ** 2 * 1.0 + (L0[1] - L1[1]) ** 2 * 0.6 + (L0[2] - L1[2]) ** 2 * 0.8;
      if (dd < bd) { bd = dd; best = i; }
    });
    return best;
  };
})();
