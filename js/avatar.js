// avatar.js: a dot-matrix portrait drawn on a canvas.
//
// The GRID below is a 36x36 map made once from a photo: each character is how
// dark that cell is, from '0' (empty) to 'f' (darkest). We never ship the photo,
// only these numbers, so the face reads as a stylized pattern, not a picture.
//
// Each cell becomes one orange dot whose size follows its darkness.
// Animation (skipped when the visitor prefers reduced motion):
//   1. assemble: dots fly in from random spots and settle into the face
//   2. idle: a slow ripple makes the dots breathe
//   3. pointer: dots near the mouse get pushed away, then spring back

const GRID = [
  '00000000000000ffffffee00000000000000',
  '00000000000fffffffffffff800000000000',
  '000000000ffffffffffffffffa0000000000',
  '0000000fffffffffffffffffffb000000000',
  '000000effffffffffffffffffff800000000',
  '00000afffffffffffffffffffffe10000000',
  '00003fffffffffffffffffffffff60000000',
  '0000bfffffffffffffffffffffffb0000000',
  '0000effffffffffffffffffffffff5000000',
  '0000fffffffffffffffffffffffffa000000',
  '0001ffffffffffffeeeffffffffffd000000',
  '0000efffffffffda989abceffffffc000000',
  '0000effffffffc755433458bcffffb000000',
  '0000cffffedca754333334558ffff7000000',
  '00007fffecb97543332334558ffff1000000',
  '00001effc9764433333223457eff90000000',
  '00000efdcca75322322124698bff30000000',
  '00007ffdeeefeb75456acedccafe50000000',
  '00008fecccdffffedfdffd9778ec60000000',
  '00004bebeebe9eecaacbbfae97d830000000',
  '00001ad9aa887bb84698686a76c610000000',
  '000009c8666667963555555457b500000000',
  '00000ad8654447843543433347c500000000',
  '000009e9644348623553233348b600000000',
  '000003da753248522453223459a300000000',
  '0000004b86436ab4496423346a3000000000',
  '0000001c98656ada9c843456870000000000',
  '0000000cb88669ba99745667a40000000000',
  '0000000bca9bcb978aa97778a00000000000',
  '00000008dabfecb99acdb87a900000000000',
  '00000003dbbdca7568aba88a400000000000',
  '00000001dcbbab8568899897000000000000',
  '00000002dcbbabdeca8888a4000000000000',
  '000000000dcba877668889a3000000000000',
  '00000000000ca9987788aa91000000000000',
  '00000000000000ddcaaab800000000000000'
];
const N = GRID.length;

export function createAvatar(canvas, { color = '#ff5a1f', animate = true } = {}) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = canvas.clientWidth || Number(canvas.getAttribute('width')) || 64;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  ctx.scale(dpr, dpr);

  const cell = size / N;
  const dots = [];
  GRID.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const v = parseInt(ch, 16) / 15;
      if (v <= 0) return;
      const hx = (x + 0.5) * cell, hy = (y + 0.5) * cell;   // home position
      const a = Math.random() * Math.PI * 2, d = size * (0.4 + Math.random() * 0.5);
      dots.push({
        hx, hy, v,
        r: cell * 0.5 * Math.pow(v, 0.8),
        x: animate ? size / 2 + Math.cos(a) * d : hx,          // start scattered
        y: animate ? size / 2 + Math.sin(a) * d : hy,
        delay: Math.random() * 500,
      });
    });
  });

  const pointer = { x: -1e3, y: -1e3 };
  if (animate) {
    canvas.addEventListener('pointermove', (e) => {
      const b = canvas.getBoundingClientRect();
      pointer.x = e.clientX - b.left; pointer.y = e.clientY - b.top;
    });
    canvas.addEventListener('pointerleave', () => { pointer.x = pointer.y = -1e3; });
  }

  function draw(t) {
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = color;
    for (const d of dots) {
      let tx = d.hx, ty = d.hy, r = d.r;
      if (animate) {
        // idle ripple: a wave travelling outward from the centre
        const dist = Math.hypot(d.hx - size / 2, d.hy - size / 2);
        r *= 0.85 + 0.15 * Math.sin(t / 600 - dist / (cell * 3));
        // push away from the pointer
        const px = d.hx - pointer.x, py = d.hy - pointer.y, pd = Math.hypot(px, py);
        const reach = size * 0.22;
        if (pd < reach && pd > 0.01) {
          const push = (1 - pd / reach) * cell * 2.2;
          tx += (px / pd) * push; ty += (py / pd) * push;
        }
        // ease toward the target once this dot's delay has passed
        const k = t > d.delay ? 0.12 : 0;
        d.x += (tx - d.x) * k; d.y += (ty - d.y) * k;
      }
      ctx.beginPath();
      ctx.arc(d.x, d.y, Math.max(0.3, r), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (!animate) { draw(0); return { stop() {} }; }

  let raf = 0, visible = true;
  const start = performance.now();
  const loop = (now) => { if (visible) draw(now - start); raf = requestAnimationFrame(loop); };
  raf = requestAnimationFrame(loop);
  // stop drawing while the avatar is scrolled off-screen
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(canvas);
  return { stop() { cancelAnimationFrame(raf); } };
}
