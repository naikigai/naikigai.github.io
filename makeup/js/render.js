// WebGL2 renderer: blurs the region masks, builds a low-frequency copy of the frame
// for lighting, then paints each product in linear light so skin texture,
// shadows and highlights stay under the makeup.
window.MT = window.MT || {};
(function () {
  const VS = `#version 300 es
in vec2 p; out vec2 vUv;
void main(){ vUv = p*0.5+0.5; gl_Position = vec4(p,0.,1.); }`;

  const COPY = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform float uLod;
void main(){ o = textureLod(uTex, vUv, uLod); }`;

  // separable blur with a different gaussian width per colour channel
  const BLUR = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uStep; uniform vec3 uSigma;
void main(){
  float smax = max(max(uSigma.r,uSigma.g),uSigma.b);
  float st = max(smax*2.6/12., 0.5);
  vec3 s2 = 2.*max(uSigma,vec3(0.35))*max(uSigma,vec3(0.35));
  vec3 acc = vec3(0.), wsum = vec3(0.);
  for(int i=-12;i<=12;i++){
    float x = float(i)*st;
    vec3 w = exp(-vec3(x*x)/s2);
    acc += w*texture(uTex, vUv + uStep*x).rgb; wsum += w;
  }
  o = vec4(acc/wsum, 1.);
}`;

  const COMP = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D uFrame, uLow, uMA, uMB, uMC, uLashTex;
uniform float uMirror, uSplit;
uniform vec3 uIllum, uSkin, uLip;
uniform vec4 uFnd, uFndP, uTint, uTintP, uBlush, uBlushP, uBronze, uHigh, uLipC, uLipP, uGloss, uShadow, uShadowP, uLiner, uBrow, uLash;
vec3 lin(vec3 c){ return mix(c/12.92, pow((c+0.055)/1.055, vec3(2.4)), step(0.04045,c)); }
vec3 srgb(vec3 c){ c = max(c,0.); return mix(c*12.92, 1.055*pow(c, vec3(1./2.4))-0.055, step(0.0031308,c)); }
float lum(vec3 c){ return dot(c, vec3(.2126,.7152,.0722)); }
// paint a pigment layer over skin: colour under this room's light, shaded like the skin below,
// keeping pores and fine shadows (keep) and changing highlight strength by finish
vec3 paintOn(vec3 base, vec3 col, float a, float keep, float fin, float sh, float det){
  float d = det < 1. ? pow(det, keep) : 1. + (det-1.)*max(0.15, 1.+fin*0.7)*keep;
  vec3 t = col*uIllum*sh*d;
  return mix(base, t, clamp(a,0.,1.));
}
void main(){
  vec2 uv = vec2(vUv.x, 1.-vUv.y);
  vec2 su = uMirror > .5 ? vec2(1.-uv.x, uv.y) : uv;
  vec3 f = lin(texture(uFrame, su).rgb);
  if (vUv.x < uSplit) { o = vec4(srgb(f),1.); return; }
  vec3 b = lin(texture(uLow, su).rgb);
  vec4 ma = texture(uMA, su), mb = texture(uMB, su), mc = texture(uMC, su);
  float lb = max(lum(b), 1e-4), lf = lum(f);
  float det = clamp(lf/lb, .25, 4.);
  float skinL = max(lum(uSkin), 1e-4);
  float sh = clamp(lb/skinL, .04, 3.);
  vec2 cb = b.rg/(b.r+b.g+b.b+1e-4), cs = uSkin.rg/(uSkin.r+uSkin.g+uSkin.b+1e-4);
  vec2 cd = cb-cs;
  float skinLike = exp(-dot(cd,cd)/(2.*.045*.045)) * smoothstep(.1,.32,sh);
  vec3 c = f;
  if (uFnd.a > 0.) c = paintOn(c, uFnd.rgb, uFnd.a*ma.r*mix(1.,skinLike,uFndP.z), uFndP.x, uFndP.y, sh, det);
  if (uTint.a > 0.) c = paintOn(c, uTint.rgb, uTint.a*ma.r*skinLike, uTintP.x, uTintP.y, sh, det);
  if (uBronze.a > 0.) c = paintOn(c, uBronze.rgb, uBronze.a*mb.g*skinLike*ma.r, 1., -0.3, sh, det);
  if (uBlush.a > 0.) c = paintOn(c, uBlush.rgb, uBlush.a*mb.r*skinLike*ma.r, 1., uBlushP.y, sh, det);
  if (uHigh.a > 0.) {
    float m = mb.b*uHigh.a*mix(.55,1.,skinLike);
    float lit = .3 + .7*smoothstep(.45,1.3,sh);
    c += uHigh.rgb*uIllum*skinL*m*lit*(.55+.45*min(det,1.6))*.95;
    c *= 1. + m*max(det-1.,0.)*1.6;
  }
  if (uShadow.a > 0. && ma.b > 0.) {
    float a = uShadow.a*ma.b;
    c = paintOn(c, uShadow.rgb, a, .9, -0.4, sh, det);
    float sp = max(uShadowP.y, 0.);
    c += uShadow.rgb*uIllum*sh*a*sp*(.12 + .5*smoothstep(.95,1.35,det));
  }
  if (uBrow.a > 0. && mc.r > 0.) {
    vec3 t = uBrow.rgb*uIllum*clamp(sh*1.25,.05,1.1)*pow(det,1.25);
    c = mix(c, t, uBrow.a*mc.r);
  }
  if (uLiner.a > 0. && mc.g > 0.) {
    vec3 t = uLiner.rgb*uIllum*mix(1.,clamp(sh,.2,1.3),.6)*(.9+.1*det);
    c = mix(c, t, uLiner.a*mc.g);
  }
  float lm = ma.g;
  if (lm > 0. && (uLipC.a > 0. || uGloss.a > 0.)) {
    float lipL = max(lum(uLip), 1e-4);
    float rel = clamp(lf/lipL, .05, 4.);
    float spec = smoothstep(1.08, 1.6, rel) * smoothstep(.45, .9, lm);
    if (uLipC.a > 0.) {
      float fin = uLipP.x;
      float r2 = fin < .5 ? min(mix(1.,rel,.72), 1.1) : fin < 1.5 ? mix(1.,rel,.9) : rel;
      vec3 t = uLipC.rgb*uIllum*r2;
      if (fin > 1.5) t += uIllum*skinL*(spec*.55 + mc.b*.35*smoothstep(.45,.9,lm));
      if (fin > .5 && fin < 1.5) t += uIllum*skinL*spec*.12;
      c = mix(c, t, uLipC.a*lm);
    }
    if (uGloss.a > 0.) {
      vec3 t = uGloss.rgb*uIllum*rel;
      c = mix(c, t, uGloss.a*lm);
      c += uIllum*skinL*smoothstep(.45,.9,lm)*(spec*.6 + mc.b*.55)*min(1.,uGloss.a*4.);
    }
  }
  if (uLash.a > 0.) {
    vec4 L = texture(uLashTex, su);
    c = mix(c, lin(L.rgb)*uIllum*clamp(sh,.35,1.), L.a);
  }
  o = vec4(srgb(c), 1.);
}`;

  function compile(gl, vs, fs) {
    const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); return sh; };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }

  MT.Renderer = class {
    constructor(canvas) {
      const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
      if (!gl) throw new Error('WebGL2 is not available');
      this.gl = gl; this.canvas = canvas;
      this.copy = compile(gl, VS, COPY); this.blur = compile(gl, VS, BLUR); this.comp = compile(gl, VS, COMP);
      const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      this.frame = this.tex(true);
      this.src = [this.tex(), this.tex(), this.tex(), this.tex()]; // mask A, B, C, lashes
      this.w = 0; this.h = 0;
    }
    tex(mip) {
      const gl = this.gl, t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }
    target(w, h) {
      const gl = this.gl, t = this.tex();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { t, fb, w, h };
    }
    resize(w, h, mw, mh) {
      if (w === this.w && h === this.h && mw === this.mw) return;
      const gl = this.gl;
      [this.low, this.lowB, this.m0, this.m1, this.m2, this.mt].forEach(x => { if (x) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.fb); } });
      this.w = w; this.h = h; this.mw = mw; this.mh = mh;
      this.canvas.width = w; this.canvas.height = h;
      const lw = Math.max(8, Math.round(w / 4)), lh = Math.max(8, Math.round(h / 4));
      this.low = this.target(lw, lh); this.lowB = this.target(lw, lh);
      this.m0 = this.target(mw, mh); this.m1 = this.target(mw, mh); this.m2 = this.target(mw, mh); this.mt = this.target(mw, mh);
    }
    draw(prog, out, setup) {
      const gl = this.gl;
      gl.useProgram(prog.p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.fb : null);
      gl.viewport(0, 0, out ? out.w : this.w, out ? out.h : this.h);
      setup(prog.u);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    bind(unit, t, loc) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc, unit); }
    blurInto(srcTex, dst, tmp, sigma) {
      const gl = this.gl;
      this.draw(this.blur, tmp, u => { this.bind(0, srcTex, u.uTex); gl.uniform2f(u.uStep, 1 / dst.w, 0); gl.uniform3fv(u.uSigma, sigma); });
      this.draw(this.blur, dst, u => { this.bind(0, tmp.t, u.uTex); gl.uniform2f(u.uStep, 0, 1 / dst.h); gl.uniform3fv(u.uSigma, sigma); });
    }
    upload(t, img) { const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); }
    // opts: { src, w, h, masks:[A,B,C], lash, sigmas:[vec3,vec3,vec3], lowSigma, u: uniform values, mirror, split, plain }
    render(o) {
      const gl = this.gl;
      this.upload(this.frame, o.src); gl.generateMipmap(gl.TEXTURE_2D);
      if (o.plain) {
        this.draw(this.comp, null, u => { this.bind(0, this.frame, u.uFrame); gl.uniform1f(u.uMirror, o.mirror ? 1 : 0); gl.uniform1f(u.uSplit, 2); });
        return;
      }
      // low-frequency copy of the frame (lighting)
      this.draw(this.copy, this.lowB, u => { this.bind(0, this.frame, u.uTex); gl.uniform1f(u.uLod, 2); });
      this.blurInto(this.lowB.t, this.low, this.mt, [o.lowSigma, o.lowSigma, o.lowSigma]);
      // masks
      const outs = [this.m0, this.m1, this.m2];
      o.masks.forEach((cv, i) => { this.upload(this.src[i], cv); this.blurInto(this.src[i], outs[i], this.mt, o.sigmas[i]); });
      this.upload(this.src[3], o.lash);
      this.draw(this.comp, null, u => {
        this.bind(0, this.frame, u.uFrame); this.bind(1, this.low.t, u.uLow);
        this.bind(2, this.m0.t, u.uMA); this.bind(3, this.m1.t, u.uMB); this.bind(4, this.m2.t, u.uMC); this.bind(5, this.src[3], u.uLashTex);
        gl.uniform1f(u.uMirror, o.mirror ? 1 : 0); gl.uniform1f(u.uSplit, o.split);
        for (const k in o.u) { if (u[k] == null) continue; const v = o.u[k]; if (v.length === 3) gl.uniform3fv(u[k], v); else gl.uniform4fv(u[k], v); }
      });
    }
  };
})();
