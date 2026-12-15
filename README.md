# Abhishek Marrivaju: personal website

A hand-written static site: plain HTML, CSS and JavaScript modules, with
three.js for the 3D hero. No framework, no build step, no `npm install`.
Open `index.html` through any static server and it runs.

```
index.html          the page skeleton: header, hero, sections, footer
css/style.css       all styles, top to bottom in page order
js/main.js          wires everything together and runs the animation loop
js/sim.js           the router simulation (pure logic, no drawing)
js/hero3d.js        the 3D scene (three.js)
js/hero2d.js        the flat 2D fallback, same interface as hero3d.js
js/content.js       every bit of text below the hero, as arrays
js/avatar.js        the dot-matrix portrait (no photo is shipped)
assets/favicon.png  the tab icon, a tiny render of the same portrait
```

## Run it locally

ES modules don't load from `file://`, so serve the folder:

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

## How it fits together

### 1. The simulation (`js/sim.js`)

The hero is a toy version of a payments or GPU router. `createSim()` returns
one object holding all the state:

- **`nodes`**: four upstreams (A to D), each with a `cost`, a `lat`ency, and
  whether it is `up` and whether its circuit breaker is `open`.
- **`packets`**: requests in flight. Each one travels in two legs:
  client to router (`leg 0`), then router to an upstream (`leg 1`). `t` goes
  from 0 to 1 along each leg.
- **`choose(skip)`**: picks an upstream by `strategy` (`cheap`, `fast` or
  round robin `rr`), skipping open breakers. When a breaker has been open
  for `PROBE_EVERY` ms, it sends that upstream one probe request instead.
- **`arrive(p)`**: success resets the upstream's failure count and closes
  its breaker. Failure counts up; after `BREAK_AFTER` failures in a row the
  breaker opens. A failed request is retried once on the next best upstream.
- **`step(dt)`**: moves the world forward by `dt` milliseconds.

Nothing in this file knows about the screen. That separation is why the 2D
and 3D views can share it, and you could unit-test it in Node:

```js
import { createSim } from './js/sim.js';
const s = createSim();
s.toggle(s.nodes[0]);          // take A down
for (let i = 0; i < 300; i++) s.step(16);
console.log(s.nodes[0].open);  // true: the breaker opened
```

### 2. The 3D view (`js/hero3d.js`)

`create3D(canvas, labelLayer, sim, opts)` builds a three.js scene once and
returns `{ resize, frame, pick, setPointer, setScroll, setHover }`.

- **Glow** comes from one small radial-gradient texture drawn on a 2D
  canvas (`glowTexture()`), used for sprites and particles with additive
  blending. There's no post-processing, so it's cheap on phones.
- **Paths** are `QuadraticBezierCurve3` arcs. Every request is a point on
  one of those curves at its `t`, plus three fainter points behind it for the
  tail. All requests share one `THREE.Points` buffer that is rewritten each
  frame: one draw call, however busy it gets.
- **State to visuals**: a down upstream turns red with a cross, an open
  breaker shows a pulsing orange ring, and its wire turns red.
- **Labels** are plain HTML divs. Each frame, the 3D position is projected
  to the screen (`vector.project(camera)`) and the div is moved there with a
  CSS transform. HTML text stays crisp and is easy to style.
- **Camera**: drifts slowly, leans toward the pointer (`setPointer`) and
  pulls back as you scroll (`setScroll`). On narrow screens it backs off so
  the whole network fits.
- **Clicking**: a `Raycaster` tests a larger invisible sphere around each
  upstream, so it's easy to hit on a phone.

### 3. The 2D fallback (`js/hero2d.js`)

If WebGL isn't available or three.js didn't load, `main.js` uses
`create2D()` instead. It returns the same set of functions, so nothing else
changes. It draws the same simulation with the canvas 2D API.

### 4. Wiring (`js/main.js`)

- Renders the text sections from `content.js`.
- Chooses the 3D or 2D view, then runs one `requestAnimationFrame` loop:
  `sim.step(dt)` and then `view.frame(dt, now)`.
- An `IntersectionObserver` stops the loop when the hero is off screen.
- Buttons change `sim.strategy`, toggle upstreams, pause and reset.
- Updates the readout four times a second, and the Hyderabad clock.
- Adds `.in` to each `.reveal` element the first time it scrolls into
  view, and `.ready` on `<html>` to start the headline animation.
- People who ask their OS for reduced motion get a paused, still scene.

### 5. Styles (`css/style.css`)

- Colours are CSS variables at the top; the dark theme only swaps them.
- Layout is CSS grid, with `minmax(0, 1fr)` columns so nothing overflows
  on a 360px phone.
- The hero is `position: relative`. The canvas, the labels, the text and
  the control bar are absolutely positioned layers on top of each other.
- Motion: the headline words slide up out of `.mask` spans; `.reveal`
  elements fade up. Both are switched off under `prefers-reduced-motion`.

### 6. The portrait (`js/avatar.js`)

- `GRID` is 36 strings of 36 hex characters. Each one is how dark that
  spot of the face is, `0` empty to `f` darkest. It was made once from a
  photo; the photo itself is not in the repo.
- `createAvatar(canvas)` turns every non-zero cell into a dot. Radius is
  `cell/2 * level^0.8`, so dark areas read as big dots.
- Each dot keeps a home position and a current position. Every frame it
  moves 12% of the way toward its target, which gives the springy
  "assemble" on load and the bounce back after the pointer pushes it.
- The idle ripple is `sin(time - distanceFromCentre)`: the same wave
  reaches outer dots later, so it looks like it travels outward.
- The header copy is the same function with `animate: false`.
- Try: change `color`, or swap `ctx.arc` for `ctx.fillRect` to get a
  pixel-square look.

## Things to fill in

Search `content.js` for `ph(`. Each one is a dashed orange pill on the page:

- Juspay: dates, and one or two things you shipped
- ServiceNow: dates, and what you built
- College name and years
- GPU cost router repo link (once it's public)
- Uprails link or architecture diagram
- Kani / proptest write-up or PR link
- Email, GitHub, LinkedIn, X, and a résumé PDF

## Ideas to try next

- Add a fifth upstream: one line in `sim.js`, one position in `hero3d.js`.
- Add a "weighted" strategy that balances cost against latency.
- Show a small sparkline of success rate over time in the readout.
- Write a short post for each Notebook topic and link it.

## Deploying on GitHub Pages

The site is static, so Pages serves it as is: in the repo go to
Settings → Pages, choose "Deploy from a branch", pick `main` and `/ (root)`.

This repo also holds your Jekyll blog (`_posts/`, `_layouts/`, `_config.yml`).
Jekyll copies `index.html` as is because it has no front matter, so the new
home page and the old posts live side by side. Jekyll only publishes a
post that starts with a front matter block, like this:

    ---
    layout: post
    title: Distributed SQLite
    tags: [databases]
    ---

The posts in `_posts/` don't have one yet, so add it to each post you want
online. `/archive/` groups posts by `tags`. To drop the blog later, delete those
Jekyll files; the home page doesn't depend on them.

Pages on a private repo needs a paid GitHub plan, so on a free account the
repo has to be public first (Settings → General → Danger Zone).
