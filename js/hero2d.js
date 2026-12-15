// hero2d.js — the fallback scene for browsers without WebGL (or if three.js
// fails to load). Same simulation, drawn flat on a 2D canvas, with the same
// interface as hero3d.js so main.js doesn't care which one it got.

import { CLIENTS } from './sim.js';

const C = { ink: '#ececee', mut: '#8b8e94', line: '#2d3036', acc: '#ff5a1f', bad: '#ff3b30', warm: '#ffc7a3', retry: '#ffd23f' };

export function create2D(canvas, labelLayer, sim) {
  const ctx = canvas.getContext('2d');
  let W = 1, H = 1, pos = {}, hover = null;

  function resize() {
    const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Leave the top third free for the headline on wide screens.
    const top = W > 900 ? H * 0.3 : H * 0.42, bot = H - 110;
    const mid = (top + bot) / 2, span = bot - top;
    const left = W > 900 ? W * 0.42 : W * 0.1;
    pos.router = { x: left + (W - left) * 0.45, y: mid };
    pos.clients = Array.from({ length: CLIENTS }, (_, i) => ({ x: left, y: top + span * (i + 0.5) / CLIENTS }));
    sim.nodes.forEach((n, i) => { n.x = W - Math.max(40, W * 0.08); n.y = top + span * (i + 0.5) / 4; });
  }

  const lerp = (a, b, t) => a + (b - a) * t;

  function frame() {
    ctx.clearRect(0, 0, W, H);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = C.line;
    for (const c of pos.clients) { ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(pos.router.x, pos.router.y); ctx.stroke(); }
    for (const n of sim.nodes) {
      ctx.setLineDash(n.open ? [4, 6] : []);
      ctx.strokeStyle = n.open ? C.bad : C.line;
      ctx.beginPath(); ctx.moveTo(pos.router.x, pos.router.y); ctx.lineTo(n.x, n.y); ctx.stroke();
    }
    ctx.setLineDash([]);

    ctx.fillStyle = C.mut;
    for (const c of pos.clients) { ctx.beginPath(); ctx.arc(c.x, c.y, 5, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = C.acc;
    ctx.shadowColor = C.acc; ctx.shadowBlur = 24;
    ctx.beginPath(); ctx.arc(pos.router.x, pos.router.y, 14, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;

    ctx.font = '500 13px Geist, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center'; ctx.fillStyle = C.mut;
    ctx.fillText('router', pos.router.x, pos.router.y + 32);

    for (const n of sim.nodes) {
      const r = hover === n ? 15 : 12;
      if (n.flash > 0) {
        ctx.strokeStyle = n.bad ? C.bad : C.acc; ctx.globalAlpha = n.flash; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(n.x, n.y, r + 4 + (1 - n.flash) * 12, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.lineWidth = 2;
      if (n.up) { ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2); ctx.fill(); }
      else {
        ctx.strokeStyle = C.bad; ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(n.x - 6, n.y - 6); ctx.lineTo(n.x + 6, n.y + 6); ctx.moveTo(n.x + 6, n.y - 6); ctx.lineTo(n.x - 6, n.y + 6); ctx.stroke();
      }
      ctx.textAlign = 'right'; ctx.fillStyle = C.ink;
      ctx.fillText(n.id, n.x - r - 10, n.y - 9);
      ctx.fillStyle = n.open || !n.up ? C.bad : C.mut;
      ctx.fillText(!n.up ? 'down' : n.open ? 'breaker open' : `$${n.cost.toFixed(2)} · ${n.lat} ms`, n.x - r - 10, n.y + 9);
    }

    for (const p of sim.packets) {
      const a = p.leg === 0 ? pos.clients[p.client] : pos.router, b = p.leg === 0 ? pos.router : p.node;
      ctx.fillStyle = p.retried ? C.retry : p.leg === 0 ? C.warm : C.acc;
      ctx.beginPath(); ctx.arc(lerp(a.x, b.x, p.t), lerp(a.y, b.y, p.t), 3.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  function pick(clientX, clientY) {
    const r = canvas.getBoundingClientRect(), x = clientX - r.left, y = clientY - r.top;
    return sim.nodes.find(n => Math.hypot(n.x - x, n.y - y) < 30) || null;
  }

  return { kind: '2d', resize, frame, pick, setPointer() {}, setScroll() {}, setHover(n) { hover = n; } };
}
