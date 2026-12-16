// App: camera / photo input, face tracking, product picker, render loop.
(function () {
  const $ = s => document.querySelector(s);
  const CATS = MT.CATS;
  const catById = id => CATS.find(c => c.id === id);
  const hexOf = shade => shade.find(v => typeof v === 'string' && v[0] === '#');
  const shadeName = shade => shade.length === 3 && typeof shade[2] === 'string' ? shade[0] + ' ' + shade[1] : shade[0];
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

  const S = {
    look: {},          // catId -> { p, s, k }
    cat: 'foundation',
    mode: null,        // null | 'camera' | 'photo'
    P: null, m: null,  // landmarks (source px) and light/skin measures
    split: 0, compare: false, hold: false,
    tracker: null, trackerMode: null, trackerErr: null,
    frames: 0, dirty: true
  };

  const view = $('#view');
  let R = null;
  try { R = new MT.Renderer(view); } catch (e) { S.glErr = e; }
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.setAttribute('playsinline', '');
  const photo = document.createElement('canvas');
  const scratch = document.createElement('canvas');
  const masks = [0, 1, 2].map(() => document.createElement('canvas'));
  const lashCv = document.createElement('canvas');
  const smoother = new MT.Smoother();
  let stream = null;

  // keep the visible frame at the picture's own aspect so the divider lines up
  function fitFrame() {
    const st = $('#stage'), fr = $('#frame');
    if (!S.fw) return;
    const W = st.clientWidth, H = st.clientHeight, k = Math.min(W / S.fw, H / S.fh);
    fr.style.width = Math.floor(S.fw * k) + 'px'; fr.style.height = Math.floor(S.fh * k) + 'px';
  }
  new ResizeObserver(fitFrame).observe($('#stage'));

  // ---------- status ----------
  function status(text, tone) {
    const el = $('#status');
    el.textContent = text || ''; el.hidden = !text; el.dataset.tone = tone || '';
  }

  // ---------- loading the face tracker (everything is served with the app) ----------
  async function fetchBytes(url, expect, onp) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(url + ' answered ' + r.status);
    const total = +r.headers.get('content-length') || expect;
    if (!r.body || !r.body.getReader) { const b = new Uint8Array(await r.arrayBuffer()); onp(b.length, total); return b; }
    const rd = r.body.getReader(); const parts = []; let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onp(got, total); }
    const out = new Uint8Array(got); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.body.appendChild(s); });
  }
  async function loadTracker() {
    const WASM = 14665716, MODEL = 5011525;
    const prog = { a: 0, b: 0 };
    const show = () => { $('#loadMsg').textContent = `Loading face tracking… ${Math.min(99, Math.round((prog.a + prog.b) / (WASM + MODEL) * 100))}%`; };
    const [wasm, modelJson] = await Promise.all([
      fetchBytes('vendor/wasm/vision_wasm_internal.wasm', WASM, g => { prog.a = g; show(); }),
      fetchBytes('models/face_landmarker.json', MODEL, g => { prog.b = g; show(); })
    ]);
    if (!(wasm[0] === 0 && wasm[1] === 0x61 && wasm[2] === 0x73 && wasm[3] === 0x6d)) throw new Error('The tracking engine file did not load correctly');
    const b64 = JSON.parse(new TextDecoder().decode(modelJson)).b64;
    const bin = atob(b64); const model = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) model[i] = bin.charCodeAt(i);
    let last;
    for (const delegate of ['GPU', 'CPU']) {
      try {
        await loadScript('vendor/wasm/vision_wasm_internal.js?d=' + delegate);
        self.Module = { wasmBinary: wasm };
        const fl = await Vision.FaceLandmarker.createFromOptions(
          { wasmLoaderPath: undefined, wasmBinaryPath: 'vendor/wasm/vision_wasm_internal.wasm' },
          { baseOptions: { modelAssetBuffer: model, delegate }, runningMode: 'IMAGE', numFaces: 1 });
        S.tracker = fl; S.trackerMode = 'IMAGE'; S.delegate = delegate;
        return;
      } catch (e) { last = e; console.warn('Face tracker (' + delegate + ') failed:', e); self.Module = undefined; }
    }
    throw last;
  }
  async function setMode(m) { if (S.trackerMode !== m) { await S.tracker.setOptions({ runningMode: m }); S.trackerMode = m; } }

  const ready = loadTracker().then(() => {
    $('#loadMsg').textContent = 'Face tracking is ready.';
    document.body.classList.add('tracker-ready');
    if (S.mode === 'photo') detectPhoto();
  }).catch(e => {
    S.trackerErr = e; console.error(e);
    $('#loadMsg').textContent = 'Face tracking could not start in this browser: ' + (e && e.message || e);
    status('Face tracking could not start', 'bad');
  });

  // ---------- inputs ----------
  function stopCamera() { if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } video.srcObject = null; }
  function showStage(on) { $('#empty').hidden = on; $('#stage').classList.toggle('live', on); $('#stageBar').hidden = !on; }

  async function startCamera() {
    $('#camErr').hidden = true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return camFail();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    } catch (e) { console.warn(e); return camFail(e); }
    video.srcObject = stream;
    try { await video.play(); } catch (e) { console.warn(e); }
    S.mode = 'camera'; S.P = null; S.m = null; smoother.reset();
    showStage(true);
    status(S.tracker ? 'Looking for your face…' : 'Loading face tracking…');
    requestAnimationFrame(loop);
  }
  function camFail() {
    if ($('#empty').hidden) status($('#camErr').textContent, 'bad');
    else $('#camErr').hidden = false;
  }

  async function usePhoto(file) {
    if (!file) return;
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) {
      try { bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); }); }
      catch (e2) { status('That file could not be opened as a picture', 'bad'); return; }
    }
    const bw = bmp.width || bmp.naturalWidth, bh = bmp.height || bmp.naturalHeight;
    const k = Math.min(1, 1600 / Math.max(bw, bh));
    photo.width = Math.round(bw * k); photo.height = Math.round(bh * k);
    photo.getContext('2d').drawImage(bmp, 0, 0, photo.width, photo.height);
    stopCamera();
    S.mode = 'photo'; S.P = null; S.m = null;
    showStage(true);
    S.dirty = true; draw();
    if (S.tracker) detectPhoto(); else status(S.trackerErr ? 'Face tracking could not start' : 'Loading face tracking…', S.trackerErr ? 'bad' : '');
  }
  async function detectPhoto() {
    if (!S.tracker || S.mode !== 'photo') return;
    status('Finding your face…');
    await setMode('IMAGE');
    let res;
    try { res = S.tracker.detect(photo); } catch (e) { console.error(e); status('Face tracking failed on this photo', 'bad'); return; }
    if (!res.faceLandmarks || !res.faceLandmarks.length) { S.P = null; status('No face found. Try a clear, front-facing photo in good light.', 'bad'); draw(); return; }
    S.P = res.faceLandmarks[0].map(p => [p.x * photo.width, p.y * photo.height]);
    S.m = MT.measure(photo, photo.width, photo.height, S.P, scratch);
    status('');
    applyBestMatches();
    renderPanel(); draw();
  }

  // ---------- render ----------
  function lookUniforms() {
    const m = S.m;
    const U = { uIllum: m.illum, uSkin: m.skin, uLip: m.lip || m.skin.map(v => v * 0.75) };
    ['uFnd', 'uFndP', 'uTint', 'uTintP', 'uBlush', 'uBlushP', 'uBronze', 'uHigh', 'uLipC', 'uLipP', 'uGloss', 'uShadow', 'uShadowP', 'uLiner', 'uBrow', 'uLash'].forEach(k => U[k] = [0, 0, 0, 0]);
    const extra = { lash: null };
    for (const cid in S.look) {
      const sel = S.look[cid], cat = catById(cid), pr = cat.products[sel.p], sh = pr.shades[sel.s];
      const col = MT.hexLin(hexOf(sh)), a = pr.opacity * sel.k;
      const v = col.concat([a]);
      switch (cid) {
        case 'foundation': U.uFnd = v; U.uFndP = [pr.keep, pr.finish, 1, 0]; break;
        case 'tint': U.uTint = v; U.uTintP = [pr.keep, pr.finish, 0, 0]; break;
        case 'blush': U.uBlush = v; U.uBlushP = [0, pr.finish, 0, 0]; break;
        case 'bronzer': U.uBronze = v; break;
        case 'highlight': U.uHigh = v; break;
        case 'lips': U.uLipC = v; U.uLipP = [pr.finish, 0, 0, 0]; break;
        case 'gloss': U.uGloss = v; break;
        case 'shadow': U.uShadow = v; U.uShadowP = [0, typeof sh[2] === 'number' ? sh[2] : 0, 0, 0]; break;
        case 'liner': U.uLiner = v; extra.liner = pr; break;
        case 'brows': U.uBrow = v; break;
        case 'lashes': U.uLash = [0, 0, 0, 1]; extra.lash = { lash: pr.lash, hex: hexOf(sh), a: Math.min(1, pr.opacity * (0.35 + 0.65 * sel.k)) }; break;
      }
    }
    return { U, extra };
  }

  function draw() {
    if (!R) return;
    const src = S.mode === 'camera' ? video : photo;
    const w = S.mode === 'camera' ? video.videoWidth : photo.width, h = S.mode === 'camera' ? video.videoHeight : photo.height;
    if (!w || !h) return;
    const mw = Math.max(16, Math.round(w / 2)), mh = Math.max(16, Math.round(h / 2));
    R.resize(w, h, mw, mh);
    if (w !== S.fw || h !== S.fh) { S.fw = w; S.fh = h; fitFrame(); }
    const mirror = S.mode === 'camera';
    const split = S.hold ? 2 : S.compare ? S.split : 0;
    if (!S.P || !S.m || !S.m.skin) { R.render({ src, plain: true, mirror }); return; }
    masks.forEach(c => { if (c.width !== mw || c.height !== mh) { c.width = mw; c.height = mh; } });
    if (lashCv.width !== w || lashCv.height !== h) { lashCv.width = w; lashCv.height = h; }
    const { U, extra } = lookUniforms();
    const info = MT.drawMasks(masks[0], masks[1], masks[2], S.P, mw / w, { liner: extra.liner });
    if (extra.lash) MT.drawLashes(lashCv, S.P, extra.lash.lash, extra.lash.hex, extra.lash.a);
    else lashCv.getContext('2d').clearRect(0, 0, w, h);
    const f = info.faceW;
    const smoky = extra.liner && extra.liner.style.lower ? 0.012 : 0;
    R.render({
      src, mirror, split, u: U, masks, lash: lashCv,
      lowSigma: Math.max(1, f * 0.02),
      sigmas: [[f * 0.032, f * 0.004, f * 0.012], [f * 0.01, f * 0.012, f * 0.008], [f * 0.004, f * (0.0025 + smoky), f * 0.014]]
    });
  }

  let detectFails = 0;
  function loop(t) {
    if (S.mode !== 'camera') return;
    if (video.readyState >= 2 && video.videoWidth) {
      if (S.tracker) {
        try {
          if (S.trackerMode !== 'VIDEO') { setMode('VIDEO').then(() => requestAnimationFrame(loop)); return; }
          const res = S.tracker.detectForVideo(video, performance.now());
          detectFails = 0;
          if (res.faceLandmarks && res.faceLandmarks.length) {
            const raw = res.faceLandmarks[0].map(p => [p.x * video.videoWidth, p.y * video.videoHeight]);
            S.P = smoother.filter(raw, performance.now());
            if (S.frames % 6 === 0 || !S.m) {
              const nm = MT.measure(video, video.videoWidth, video.videoHeight, S.P, scratch);
              if (!S.m || !S.m.skin) { S.m = nm; applyBestMatches(); renderPanel(); }
              else {
                const mix = (a, b, k) => a && b ? a.map((v, i) => v + (b[i] - v) * k) : (b || a);
                S.m = { skin: mix(S.m.skin, nm.skin, 0.2), lip: mix(S.m.lip, nm.lip, 0.2), illum: mix(S.m.illum, nm.illum, 0.15) };
              }
              if (S.frames % 60 === 0) updateMatchNote();
            }
            S.frames++;
            status('');
          } else { S.P = null; smoother.reset(); status('Looking for your face…'); }
        } catch (e) {
          console.error(e);
          if (++detectFails > 30) { status('Face tracking stopped working', 'bad'); }
        }
      }
      draw();
    }
    requestAnimationFrame(loop);
  }

  // ---------- products ----------
  function applyBestMatches() {
    for (const cid of ['foundation', 'tint']) {
      const sel = S.look[cid];
      if (sel && sel.auto) sel.s = bestIdx(cid, sel.p);
    }
  }
  function bestIdx(cid, p) {
    const pr = catById(cid).products[p];
    return S.m && S.m.skin ? MT.bestShade(pr.shades, S.m) : Math.floor(pr.shades.length * 0.4);
  }
  function setItem(cid, p, s, k) {
    const cur = S.look[cid];
    const auto = s < 0;
    if (auto) s = bestIdx(cid, p);
    S.look[cid] = { p, s, k: k != null ? k : cur ? cur.k : 1, auto };
    renderPanel(); draw();
  }
  function applyLook(L) {
    S.look = {};
    for (const cid in L.items) { const [pid, s, k] = L.items[cid]; const p = catById(cid).products.findIndex(x => x.id === pid); if (p >= 0) setItemQuiet(cid, p, s, k); }
    renderPanel(); draw();
  }
  function setItemQuiet(cid, p, s, k) { const auto = s < 0; S.look[cid] = { p, s: auto ? bestIdx(cid, p) : s, k, auto }; }

  function renderPanel() {
    // category chips
    $('#cats').innerHTML = CATS.map(c => `<button type="button" class="chip${c.id === S.cat ? ' on' : ''}" data-cat="${c.id}" aria-pressed="${c.id === S.cat}">${esc(c.name)}${S.look[c.id] ? `<span class="dot" style="background:${hexOf(c.products[S.look[c.id].p].shades[S.look[c.id].s])}"></span>` : ''}</button>`).join('');
    const cat = catById(S.cat), sel = S.look[S.cat];
    const pIdx = sel ? sel.p : (S.viewP && S.viewP[S.cat]) || 0;
    const pr = cat.products[pIdx];
    const best = cat.match && S.m && S.m.skin ? MT.bestShade(pr.shades, S.m) : -1;
    $('#catBody').innerHTML = `
      <p class="hint">${esc(cat.hint)}</p>
      <div class="prods">${cat.products.map((x, i) => `<button type="button" class="prod${i === pIdx ? ' on' : ''}" data-p="${i}"><b>${esc(x.name)}</b><span>${esc(x.tag)}</span><em>$${x.price}</em></button>`).join('')}</div>
      <div class="shades-h"><span>Shade${sel ? ': <b>' + esc(shadeName(pr.shades[sel.s])) + '</b>' : 's'}</span>${best >= 0 ? `<button type="button" class="linkish" data-best="${best}">Closest to your skin: ${esc(shadeName(pr.shades[best]))}</button>` : ''}</div>
      <div class="shades">${pr.shades.map((s, i) => `<button type="button" class="sw${sel && sel.s === i ? ' on' : ''}${i === best ? ' best' : ''}" data-s="${i}" title="${esc(shadeName(s))}" aria-label="${esc(shadeName(s))}" style="--c:${hexOf(s)}"></button>`).join('')}</div>
      <div class="row"><label for="amt">Amount</label><input id="amt" type="range" min="0.1" max="1" step="0.05" value="${sel ? sel.k : 1}" ${sel ? '' : 'disabled'}><button type="button" id="rm" class="ghost" ${sel ? '' : 'disabled'}>Remove</button></div>`;
    // your look
    const items = Object.keys(S.look).map(cid => { const c = catById(cid), x = S.look[cid], p = c.products[x.p]; return { cid, c, p, sh: p.shades[x.s] }; });
    const total = items.reduce((t, i) => t + i.p.price, 0);
    $('#lookList').innerHTML = items.length ? items.map(i => `<li><span class="sdot" style="background:${hexOf(i.sh)}"></span><span><b>${esc(i.c.name)}</b> ${esc(i.p.name)}, ${esc(shadeName(i.sh))}</span><em>$${i.p.price}</em><button type="button" class="x" data-rm="${i.cid}" aria-label="Remove ${esc(i.c.name)}">×</button></li>`).join('') : '<li class="none">Nothing on yet. Pick a shade above or tap a quick look.</li>';
    $('#lookTotal').textContent = items.length ? `${items.length} product${items.length > 1 ? 's' : ''}, $${total}` : '';
    $('#clearAll').hidden = !items.length;
    updateMatchNote();
  }
  function updateMatchNote() {
    const el = $('#matchNote'); if (!el) return;
    el.textContent = S.m && S.m.skin ? '' : 'Shade matching starts once your face is found.';
  }

  // ---------- events ----------
  $('#cats').addEventListener('click', e => { const b = e.target.closest('[data-cat]'); if (!b) return; S.cat = b.dataset.cat; renderPanel(); });
  $('#catBody').addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    const cat = catById(S.cat), sel = S.look[S.cat];
    if (t.dataset.p != null) {
      const p = +t.dataset.p, pr = cat.products[p];
      S.viewP = S.viewP || {}; S.viewP[S.cat] = p;
      const s = cat.match ? -1 : Math.min(sel ? sel.s : 0, pr.shades.length - 1);
      setItem(S.cat, p, s);
    } else if (t.dataset.s != null) {
      const p = sel ? sel.p : (S.viewP && S.viewP[S.cat]) || 0;
      setItem(S.cat, p, +t.dataset.s);
    } else if (t.dataset.best != null) {
      const p = sel ? sel.p : (S.viewP && S.viewP[S.cat]) || 0;
      setItem(S.cat, p, -1);
    } else if (t.id === 'rm') { delete S.look[S.cat]; renderPanel(); draw(); }
  });
  $('#catBody').addEventListener('input', e => { if (e.target.id === 'amt' && S.look[S.cat]) { S.look[S.cat].k = +e.target.value; draw(); } });
  $('#lookList').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (!b) return; delete S.look[b.dataset.rm]; renderPanel(); draw(); });
  $('#clearAll').addEventListener('click', () => { S.look = {}; renderPanel(); draw(); });
  $('#looks').innerHTML = MT.LOOKS.map((L, i) => `<button type="button" class="look" data-look="${i}">${esc(L.name)}</button>`).join('');
  $('#looks').addEventListener('click', e => { const b = e.target.closest('[data-look]'); if (b) applyLook(MT.LOOKS[+b.dataset.look]); });

  $('#camBtn').addEventListener('click', startCamera);
  $('#camBtn2').addEventListener('click', startCamera);
  ['#photo', '#selfie', '#photo2'].forEach(id => $(id).addEventListener('change', e => { usePhoto(e.target.files[0]); e.target.value = ''; }));
  $('#srcBtn').addEventListener('click', () => { stopCamera(); S.mode = null; S.P = null; showStage(false); status(''); });

  // before / after
  const splitEl = $('#split');
  function setSplit(x) { S.split = Math.min(1, Math.max(0, x)); splitEl.style.left = (S.split * 100) + '%'; draw(); }
  $('#cmpBtn').addEventListener('click', () => {
    S.compare = !S.compare; $('#cmpBtn').setAttribute('aria-pressed', S.compare);
    splitEl.hidden = !S.compare; if (S.compare) setSplit(0.5); else draw();
  });
  let dragging = false;
  const fromEvent = e => { const r = $('#frame').getBoundingClientRect(); return (e.clientX - r.left) / r.width; };
  $('#stage').addEventListener('pointerdown', e => { if (!S.compare || e.target.closest('button,label')) return; dragging = true; e.currentTarget.setPointerCapture(e.pointerId); setSplit(fromEvent(e)); });
  $('#stage').addEventListener('pointermove', e => { if (dragging) setSplit(fromEvent(e)); });
  $('#stage').addEventListener('pointerup', () => { dragging = false; });
  splitEl.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') setSplit(S.split - 0.05); if (e.key === 'ArrowRight') setSplit(S.split + 0.05); });
  const hold = $('#holdBtn');
  const holdOn = e => { e.preventDefault(); S.hold = true; draw(); }, holdOff = () => { if (S.hold) { S.hold = false; draw(); } };
  hold.addEventListener('pointerdown', holdOn); hold.addEventListener('pointerup', holdOff); hold.addEventListener('pointerleave', holdOff); hold.addEventListener('pointercancel', holdOff);
  hold.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') holdOn(e); });
  hold.addEventListener('keyup', holdOff);

  if (!R) { console.error(S.glErr); $('#loadMsg').textContent = 'This browser cannot run the makeup renderer (it needs WebGL2).'; }
  renderPanel();
  // test hook
  window.__tryon = { S, ready, usePhoto, applyLook, setItem, draw };
})();
