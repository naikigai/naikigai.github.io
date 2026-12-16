# tools: how the 3D files are made

The site itself has no build step. These scripts made two kinds of files
once, and you only need them again if you want to change those files.

## 1. `js/vendor/three.js` from `three-entry.js`

three.js is big, so the site ships only the parts it uses, bundled into one
ES module. `three-entry.js` lists them. To rebuild (three 0.187):

```
npm install three@0.187 esbuild
npx esbuild three-entry.js --bundle --format=esm --minify --legal-comments=inline --outfile=../js/vendor/three.js
```

If you use something new from three.js in the site, add its name to the
list first, or the import comes back `undefined`.

## 2. The head: `build_head.py` (+ `mesh.py`)

The head starts from a real 3D scan of a person, the "Infinite" head by
Lee Perry-Smith (Infinite-Realities), shared under Creative Commons
Attribution 3.0 and used in the three.js examples. CC BY means you can
change it and publish it as long as you credit it, which the site's footer
and the main README do.

Get these three files from the three.js repository
(`examples/models/gltf/LeePerrySmith/`) into a folder called `scan`:

```
LeePerrySmith.glb
Map-COL.jpg
Infinite-Level_02_Tangent_SmoothUV.jpg
```

Then, with Python 3, numpy and Pillow:

```
SCAN_DIR=scan OUT_DIR=../assets python3 build_head.py
```

It writes `head.json`, `skin.jpg`, `rough.jpg` and `normal.jpg` into
`assets/`. What it does, in order:

- **Loads the mesh** (`mesh.py` reads the .glb: positions, normals, texture
  coordinates, triangles).
- **Slims the face**: pulls each point toward the middle a little, more on
  the jaw and the lower cheeks, and moves the soft part under the chin back toward the neck.
- **Opens the eyes**: the scan has them closed. For each eye it picks the
  points inside an almond shape (in 3D, seen from the front) and pushes them
  back into the head; an eyeball is placed behind, so it shows through.
- **Marks regions** per point: where the hair grows (a hairline height that
  changes around the head: `HL_AT` are angles around the head, `HL_Y` the
  heights), how thick the hair is (thinner toward its lower edge on the
  sides, so it lies close to the head), where the T-shirt is. The shirt's
  edge and the hair painted on the scalp are worked out per pixel of the
  texture, not per point, so their edges are clean.
- **Paints a new skin texture**: the front of the face comes from my photo
  (`PHOTO`, by default `abhi.png` next to the scan). Each texture pixel knows
  where it sits on the head, and a map lines that spot up with the photo:
  across, by the two eyes; down, by a few rows matched by hand (hairline,
  brows, eyes, base of the nose, mouth, chin). Only plain skin, brows and
  moustache are taken, with a soft edge, and only where the head faces the
  front. The photo's own shading is divided out (so the 3D lights do it),
  and the scan's pores are kept on top. Everywhere else the scan's skin
  gets one even colour, matched to the photo where the two meet, so there
  is no seam. Then lash lines, dark hair colour on the scalp and the shirt.
  "Rasterising" means: for every pixel of the texture, find which triangle
  covers it in texture space and blend that triangle's corner values.
- **Writes `head.json`**: a small binary file (see the top of
  `js/head3d.js` for the layout), stored as base64 text so every host serves
  it. Positions are 16-bit integers and normals 8-bit, so it's about 320 KB
  instead of over 1 MB of plain numbers.

Numbers to play with: the hairline (`HL_Y`), hair thickness (`thick`), the
photo rows (`PY_ROWS` and `SCAN_Y`), and the eye almond (`lim`).

Run it with your own photo: `PHOTO=me.png SCAN_DIR=scan OUT_DIR=../assets python3 build_head.py`.
A straight-on photo works best; then move `PY_ROWS` to your photo's rows.
