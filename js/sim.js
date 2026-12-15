// sim.js — the router simulation, with no drawing code at all.
//
// Requests travel in two legs:
//   leg 0: client -> router
//   leg 1: router -> upstream
// The router picks an upstream by strategy, skips upstreams whose circuit
// breaker is open, retries a failed request once on the next best upstream,
// and every few seconds sends one "probe" to an open breaker to see if the
// upstream has recovered.
//
// Both renderers (hero3d.js and hero2d.js) only READ this state, so the
// logic lives in one place.

export const BREAK_AFTER = 3;     // consecutive failures before the breaker opens
export const PROBE_EVERY = 2500;  // ms between probes to an open breaker
export const SPAWN_EVERY = 160;   // ms between new requests
export const CLIENTS = 6;         // how many client dots send requests

export function createSim() {
  const nodes = [
    { id: 'A', cost: 0.40, lat: 160 },
    { id: 'B', cost: 0.65, lat: 90 },
    { id: 'C', cost: 0.90, lat: 45 },
    { id: 'D', cost: 0.55, lat: 120 },
  ].map(n => ({ ...n, up: true, fails: 0, open: false, probeAt: 0, flash: 0, bad: false }));

  const sim = {
    nodes,
    packets: [],
    strategy: 'cheap',
    stats: { ok: 0, fail: 0, retry: 0, cost: 0, lat: 0 },
    clock: 0,          // simulated time in ms
    rr: 0,             // round-robin cursor
    spawnT: 0,

    // Pick an upstream. `skip` is the one that just failed (for retries).
    choose(skip) {
      const probe = nodes.find(n => n.open && n !== skip && sim.clock >= n.probeAt);
      if (probe) { probe.probeAt = sim.clock + PROBE_EVERY; return probe; }
      const live = nodes.filter(n => !n.open && n !== skip);
      if (!live.length) return null;
      if (sim.strategy === 'cheap') return live.reduce((a, b) => (b.cost < a.cost ? b : a));
      if (sim.strategy === 'fast') return live.reduce((a, b) => (b.lat < a.lat ? b : a));
      return live[sim.rr++ % live.length];
    },

    spawn() {
      sim.packets.push({
        leg: 0, t: 0, node: null, retried: false, failed: false,
        client: Math.floor(Math.random() * CLIENTS),
        seed: Math.random(),           // renderers use this for small variations
      });
    },

    // A request reached its upstream.
    arrive(p) {
      const n = p.node;
      n.flash = 1;
      if (n.up) {
        sim.stats.ok++; sim.stats.cost += n.cost; sim.stats.lat += n.lat;
        n.fails = 0; n.open = false; n.bad = false;   // a success closes the breaker
        return;
      }
      n.bad = true; n.fails++;
      if (n.fails >= BREAK_AFTER && !n.open) { n.open = true; n.probeAt = sim.clock + PROBE_EVERY; }
      const next = !p.retried && sim.choose(n);
      if (next) {
        sim.stats.retry++;
        sim.packets.push({ leg: 1, t: 0, node: next, retried: true, failed: false, client: p.client, seed: p.seed, from: n });
      } else {
        sim.stats.fail++;
      }
    },

    // Advance the world by dt milliseconds.
    step(dt) {
      sim.clock += dt;
      sim.spawnT += dt;
      while (sim.spawnT >= SPAWN_EVERY) { sim.spawnT -= SPAWN_EVERY; sim.spawn(); }

      for (const p of sim.packets) {
        // leg 1 takes longer on slower upstreams, so latency is visible
        const dur = p.leg === 0 ? 650 : 450 + p.node.lat * 4;
        p.t += dt / dur;
        if (p.t < 1) continue;
        if (p.leg === 0) {
          p.node = sim.choose(null);
          if (p.node) { p.leg = 1; p.t = 0; }
          else { sim.stats.fail++; p.done = true; }
        } else {
          sim.arrive(p);
          p.done = true;
        }
      }
      sim.packets = sim.packets.filter(p => !p.done);
      for (const n of nodes) n.flash = Math.max(0, n.flash - dt / 600);
    },

    toggle(n) { n.up = !n.up; },

    reset() {
      Object.assign(sim.stats, { ok: 0, fail: 0, retry: 0, cost: 0, lat: 0 });
      sim.packets = [];
      for (const n of nodes) Object.assign(n, { up: true, fails: 0, open: false, bad: false, flash: 0 });
    },
  };
  return sim;
}
