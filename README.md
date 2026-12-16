# Abhishek Marrivaju: personal website

A hand-written static site: plain HTML, CSS and JavaScript modules, with
[three.js](https://threejs.org) for the 3D. No framework and no build step
for the site itself. Open `index.html` through any static server and it runs.

```
index.html           the page skeleton: header, hero, game, sections, footer
css/style.css        all styles, top to bottom in page order
js/main.js           wires everything together and runs the animation loop
js/head3d.js         the 3D head: loads the model, lights it, turns it
js/router3d.js       "Be the router" drawn in 3D
js/game.js           the game's rules (createEngine), plus a flat 2D board
                     used when WebGL isn't available
js/head.js           a head made of dots, the fallback when WebGL isn't available
js/content.js        every bit of text in Work, Projects, Notebook and Contact
js/vendor/three.js   the parts of three.js the site uses, in one file
assets/head.json     the head's shape (see tools/README.md)
assets/skin.jpg      its colour texture; normal.jpg and rough.jpg add detail
assets/favicon.png   the tab icon
tools/               the scripts that made the head files and three.js bundle
```

## Run it locally

ES modules don't load from `file://`, so serve the folder:

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

## How it fits together

### 1. The head (`js/head3d.js`)

The head is a real 3D scan of a person (the "Infinite" head by Lee
Perry-Smith, CC BY 3.0), reshaped toward my photo (slimmer face and jaw,
open dark eyes) with the front of the face painted from my photo: my
skin, brows and moustache. Thick dark hair and a T-shirt are added.
`tools/README.md` explains how those files were made. In the browser:

- **Loading:** `head.json` is decoded into arrays: positions, normals (which
  way each point of the surface faces), texture coordinates, triangles.
- **Skin:** `MeshPhysicalMaterial` with three textures: colour (`skin.jpg`),
  a normal map that fakes small bumps like pores (`normal.jpg`), and how
  shiny each spot is (`rough.jpg`).
- **Lights:** a soft key light from the front that casts shadows, an
  orange rim light from behind (the site's colour), a cool one on the other
  side, and a soft "room" reflection so the skin isn't flat.
- **Hair:** about 28,000 separate strands (14,000 on a phone), grown in
  JavaScript when the page loads. Each one starts at a random spot on the
  scalp, is combed a set way (up and back from the forehead, back on top,
  down and back on the sides), sags a little, and is kept inside the hair's
  volume so together they form a haircut, not a fuzzy ball. Strands near
  the hairline are shorter and thinner, so the edge looks like real hair
  growing in, and the forehead shows. Each strand is a thin ribbon that always faces the camera, lit with
  the classic hair model (Kajiya-Kay): hair catches light in a band across
  its length, not in a round spot like skin. A dark layer under the strands
  hides the scalp.
- **Eyes:** two spheres with a painted iris, inside a group that turns with
  the head; each frame they `lookAt` a point toward your pointer.
- **Turning:** dragging changes a target yaw/pitch; the real values follow
  it like a spring. The head turns around a point in the middle of the neck
  (not the middle of the face), and the shoulders take 30% of the turn, the
  way people really turn. On the neck each point turns by a weight between
  0 and 1, so the neck twists smoothly with no bulge.
- **`pose(yaw, pitch)`:** jumps straight to a pose. The tests use it, and a
  later effect (a sneeze) can too.

If WebGL is missing or the model can't load, `main.js` swaps in the dot head
from `js/head.js`, which only needs a 2D canvas.

### 2. The game (`js/game.js`)

Split in two halves on purpose:

- **`createEngine()`** is only the rules: the queue, the servers, money,
  lives and outages, moved forward by `step(dt)`. No drawing, no DOM, so you
  can run it in Node and test it:

  ```js
  import { createEngine } from './js/game.js';
  const e = createEngine();
  for (let t = 0; t < 60000; t += 16) e.step(16, { auto: true });
  console.log(e.state.served, e.state.failed, e.state.money);
  ```

- **Drawing:** `js/router3d.js` draws that state in 3D: clients on the
  left, the queue with a ring per request that empties as its deadline gets
  close, the spinning router (faster as the queue fills), the wires with a
  trickle of particles, and the servers. A server's three small moons are
  its 3 work slots; an orange ring means its circuit breaker is open; red
  with a cross means it's down. Labels and the "+$4" texts are HTML on top
  of the canvas, placed by projecting 3D points to the screen. Clicks find
  the server with a `Raycaster` (a line from the camera through the pointer).
  `createGame(canvas)` in `game.js` is the flat version, used without WebGL.
  Both have the same controls (`start`, `send`, `setAuto`...), so `main.js`
  doesn't care which one it got.

The ideas in it are the ones a real router deals with:

- **Trade-offs:** A is cheap and slow, C is fast and pricey, D is cheap and
  fast but goes down more often. Urgent (orange) requests have a 2.8 s
  deadline, normal ones 6.5 s.
- **Capacity:** each server works on 3 requests at once. A 4th gets a
  "server full" error, like an HTTP 503.
- **Retries:** when a server goes down, the work it was doing goes back to
  the front of the queue instead of failing.
- **Circuit breaker** (autopilot): after a server fails, stop sending to it
  for 2.5 s, then 5, 10, 20 if it keeps failing. One success resets it.
- **Error budget:** 5 failures and the round ends, like an SLO.

Autopilot picks the cheapest server that can still meet the deadline, skips
servers its health checks say are down and servers whose breaker is open.
It plays the demo until you press Start.

### 3. Wiring (`js/main.js`)

One `requestAnimationFrame` loop. An `IntersectionObserver` tracks whether
the hero and the game are on screen, and the loop only updates what you can
see. `main.js` also fills the score bar, shows the overlay (demo, paused,
game over), keeps your best score in `localStorage`, and handles keys:
`1` to `4` send, `P` pauses, only while the game is on screen.

### 4. Styles (`css/style.css`)

- Colours are CSS variables at the top; the dark theme only swaps them.
  The hero and the game always use the fixed "night" colours.
- The hero is a two-column grid on wide screens (head, then text) and one
  column on phones. `minmax(0, 1fr)` columns keep long words from
  overflowing.
- Motion: the name slides up out of `.mask` spans, `.fade` and `.reveal`
  elements fade up. All of it is off under `prefers-reduced-motion`, and the
  game demo waits for Start.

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

- Add a fifth server: one line in `SERVERS` in `game.js`, plus a position in `layout()` in `router3d.js`.
- Make autopilot smarter: weigh cost against how close the deadline is.
- Add a "rate limiter" power-up that drops normal requests when the queue is full.
- Use your own face: make a `.glb` avatar from a photo with a photo-to-avatar tool and load it with three.js's `GLTFLoader` in `head3d.js`.
- Change the router's colours or speeds in `router3d.js` (the `C` colours at the top, `spin` in `frame`).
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

## Credits

- Head: based on the "Infinite" 3D head scan by Lee Perry-Smith
  (Infinite-Realities, www.ir-ltd.net), licensed under
  [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), from the three.js
  examples. Reshaped and repainted for this site.
- 3D: [three.js](https://threejs.org) (MIT licence).
