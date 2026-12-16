# Try-on mirror

A virtual makeup try-on that runs entirely in the browser. Pick a product and a shade and it is painted onto your face, live from the camera or on a selfie.

Covers foundation, skin tint, blush, bronzer, highlighter, lipstick, lip gloss, eyeshadow, eyeliner, mascara and false lashes, and brows. Four quick looks (Natural, Office, Red lip, Evening) combine them. A before/after slider and a "hold for bare face" button let you compare.

Nothing is uploaded anywhere: the face tracker and the rendering run on your device.

## Run it with the live camera

Browsers only allow the camera on `https://` or `localhost`, so serve the folder locally:

```
cd makeup_tryon
python3 -m http.server 8000
```

Then open http://localhost:8000 and press **Start camera**. (`npx serve .` works too.)

To use it on a phone, host the folder on any https static host (GitHub Pages, Netlify, Cloudflare Pages).

## How it works

- **Face tracking:** MediaPipe Face Landmarker (478 points, `vendor/`), loaded from local files. The model is stored as base64 JSON in `models/face_landmarker.json`.
- **Masks (`js/face.js`):** soft masks for skin, lips, eyelids, cheeks, contour, highlight, brows and liner are drawn from the landmarks, then blurred by different amounts per product so edges fade like real makeup. Lashes are drawn as individual tapered hairs along the lash line.
- **Rendering (`js/render.js`, WebGL2):** works in linear light. The photo is split into lighting (a blurred copy) and detail (pores, fine shadows). Each product replaces the skin's colour under the same lighting, keeps some of the detail depending on coverage, and adds its own finish: matte, satin, dewy, gloss or shimmer.
- **Shade matching:** skin and lip colour are sampled from the cheeks, forehead and lips, the room light is estimated from the whites of the eyes, and the closest foundation and tint shades are suggested.

## Sample catalogue

Product names, prices and shades in `js/catalog.js` are made up. A real shop would load each brand's own shade data (colour, coverage, finish) into the same format.

## Known limits

- Hands, hair or glasses in front of the face are not detected, so makeup is painted over them.
- Shade matching and lighting are estimates from one camera, and depend on its white balance and auto exposure.
- Lashes are drawn, not physically simulated, and shimmer has no moving sparkle.
- Very side-on poses and strong shadows across the face reduce accuracy.
