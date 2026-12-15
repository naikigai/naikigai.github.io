# Abhishek Marrivaju: personal website

A hand-written static site: plain HTML, CSS and JavaScript modules.
No framework, no libraries, no build step, no `npm install`. Open
`index.html` through any static server and it runs.

```
index.html          the page skeleton: header, hero, game, sections, footer
css/style.css       all styles, top to bottom in page order
js/main.js          wires everything together and runs the animation loop
js/head.js          the 3D head made of dots (plain canvas 2D, no 3D library)
js/game.js          "Be the router": the rules, then the drawing
js/content.js       every bit of text in Work, Projects, Notebook and Contact
assets/favicon.png  the tab icon
```

## Run it locally

ES modules don't load from `file://`, so serve the folder:

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

## How it fits together

### 1. The head (`js/head.js`)

There's no 3D library. A 3D point is just `(x, y, z)`, and three small steps
turn a list of points into a turning head:

- **Build the shape once** (`buildHead`). Start with points spread evenly
  over a sphere (a "Fibonacci sphere": each point turns by the golden angle).
  Then push them around: stretch into an egg, narrow the jaw, add a bump for
  the nose and dips for the eye sockets. Ears, a neck and shoulders are
  separate groups of points.
- **Shade from a darkness map.** `FACE` is 54 rows of hex characters made
  once from a photo (`0` light, `f` dark). Points on the front look up how
  dark that spot is; the top and back count as hair. Dark spots become big
  orange dots, skin becomes small pale dots. The photo itself isn't in the repo.
- **Every frame** (`frame`): rotate each point by `yaw` (turn left/right)
  and `pitch` (nod), then project it: `screenX = x * scale * camZ / (camZ - z)`.
  Dividing by depth is all perspective is: closer points spread out.
  A point's normal says which way its surface faces; after rotating, its z
  part tells you if it faces the camera, so the back of the head is drawn faint.

Drawing 7,000 circles one by one is slow if you change colour each time, so
points go into "buckets" by colour and brightness and each bucket is filled
in one go. `globalCompositeOperation = 'lighter'` adds overlapping dots
together, which is where the glow comes from.

Interaction: the head eases toward your pointer, dragging spins it (and it
keeps spinning a little when you let go, because the last drag speed decays
by 6% a frame), arrow keys turn it, and a double click gives every dot an
offset along its normal that shrinks back to 0 by 7% a frame.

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

- **`createGame(canvas)`** draws that state and turns clicks and keys into
  `dispatch(i)` calls.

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

- Add a fifth server: one line in `SERVERS` in `game.js`; the layout adapts if you divide the box height by `SERVERS.length`.
- Make autopilot smarter: weigh cost against how close the deadline is.
- Add a "rate limiter" power-up that drops normal requests when the queue is full.
- Change the head's colour, dot count, or swap `ctx.arc` for `ctx.fillRect` for a pixel look.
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
