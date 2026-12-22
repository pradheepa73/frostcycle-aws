// Interactive fly-through. Scroll / swipe / arrow keys move the camera forward through the photo layers (each one a layer of the app's security),
// in cold blue light, filling the whole window. The gate photo has its arch cut out, so the next scene is visible through it as you pass.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const rnd = (a, b) => a + Math.random() * (b - a), clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const SC = [
  { f: '01-valley.jpg', vp: [.32, .62], zm: 1.5, tn: .15, h: 'Edge', d: 'CloudFront, WAF rate limits and a strict content-security policy sit in front of everything.' },
  { f: '02-forest.jpg', vp: [.25, .80], zm: 1.5, tn: .2, h: 'Identity', d: 'Sign-in uses Cognito SRP, with an optional authenticator code.' },
  { f: '03-clearing.jpg', vp: [.50, .68], zm: 1.5, tn: .35, h: 'Gatekeeper', d: 'An authorizer checks every API request before any other code runs.' },
  { f: '04-canopy.jpg', vp: [.50, .55], zm: 1.5, tn: .3, h: 'Pseudonyms', d: 'A KMS key blinds identities, so real names and emails stay out of the data tables.' },
  { f: '05-hillside.jpg', vp: [.50, .55], zm: 1.5, tn: .75, h: 'Tamper evidence', d: 'The roster is locked with every member\u2019s signature and an independent timestamp.' },
  { f: '06-lights.jpg', vp: [.58, .55], zm: 0, tn: .1 },
];
const LAST = SC.length - 1;
const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FS = `precision highp float;uniform sampler2D T;uniform vec2 res,img,foc,vp;uniform float z,a,t,tn;
void main(){
  vec2 s=vec2(gl_FragCoord.x/res.x,1.-gl_FragCoord.y/res.y);
  float sc=max(res.x/img.x,res.y/img.y);
  vec2 u=foc+(s-.5)*res/(sc*img), r=u-vp;
  float d=clamp(length(r*vec2(1.,.8))*1.6,0.,1.);              // fake depth: far from the vanishing point = closer to camera
  u=clamp(vp+r/(1.04+z*mix(.35,1.5,d)),.002,.998);              // dolly forward: near things grow faster than far ones
  vec2 px=1.3/img; vec4 c=texture2D(T,u);
  vec3 n=(texture2D(T,u+vec2(px.x,0.)).rgb+texture2D(T,u-vec2(px.x,0.)).rgb+texture2D(T,u+vec2(0.,px.y)).rgb+texture2D(T,u-vec2(0.,px.y)).rgb)*.25;
  vec3 col=clamp(c.rgb+(c.rgb-n)*.5,0.,1.5);                    // light sharpen: the photos are upscaled
  float l=dot(col,vec3(.299,.587,.114));
  vec3 cold=mix(vec3(.01,.04,.13),vec3(.62,.82,1.),smoothstep(0.,.9,l));
  float warm=smoothstep(.04,.3,col.r-col.b);
  vec3 b=mix(col,cold*(.5+l*.9),tn);
  b=mix(b,col.bgr*vec3(.8,1.,1.2),warm*.3);                      // warm lamps become blue light
  b+=vec3(.05,.16,.34)*exp(-pow((u.y-vp.y)*5.,2.))*.8;           // cold haze at the horizon line
  b+=vec3(.15,.4,.9)*pow(l,4.)*.45;                              // blue glow on highlights
  vec2 q=s-.5; b*=1.-dot(q,q)*.9;
  b+=(fract(sin(dot(s*res+t,vec2(12.9898,78.233)))*43758.5453)-.5)*.035;
  float al=c.a*a; gl_FragColor=vec4(b*al,al);}`;

export async function createJourney(root, { onArrive }) {
  const cv = document.createElement('canvas'); cv.className = 'gl';
  const gl = cv.getContext('webgl', { antialias: false, alpha: false }); if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {}; ['res', 'img', 'foc', 'vp', 'z', 'a', 't', 'tn'].forEach((n) => (U[n] = gl.getUniformLocation(pr, n)));
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const tex = await Promise.all(SC.map((s) => new Promise((res) => {
    const im = new Image(); im.onerror = () => res(null);
    im.onload = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
      [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
      res({ t, w: im.naturalWidth, h: im.naturalHeight }); };
    im.src = `/photos/${s.f}`;
  })));
  if (tex.some((x) => !x)) return null; // photos missing: caller falls back to the 3D scene
  root.hidden = false; root.replaceChildren();
  const sn = document.createElement('canvas'); sn.className = 'snow';
  const hud = document.createElement('div'); hud.id = 'hud'; hud.innerHTML = '<small></small><h2></h2><p></p>';
  const hint = document.createElement('div'); hint.id = 'hint'; hint.textContent = 'Scroll to move forward';
  const rail = document.createElement('nav'); rail.id = 'rail'; rail.setAttribute('aria-label', 'Journey');
  const skip = document.createElement('button'); skip.id = 'skip'; skip.type = 'button'; skip.textContent = 'Skip to sign in';
  SC.forEach((s, i) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', s.h ? `${i + 1}: ${s.h}` : 'Sign in'); b.addEventListener('click', () => (target = i)); rail.append(b); });
  root.append(cv, sn, hud, hint, rail, skip);
  const [hs, hh, hp] = hud.children, dots = [...rail.children], g = sn.getContext('2d');

  let W = 1, H = 1, dpr = 1, T = calm ? LAST : 0, target = T, vT = 0, mx = .5, my = .5, smx = .5, smy = .5, gust = 0, arrived = null, last = performance.now();
  const sparks = [], F = Array.from({ length: calm ? 80 : 240 }, () => ({ x: rnd(-1.5, 1.5), y: rnd(-1, 1), z: Math.random() }));
  const size = () => { dpr = Math.min(devicePixelRatio, 1.75); W = innerWidth; H = innerHeight; cv.width = sn.width = W * dpr; cv.height = sn.height = H * dpr; gl.viewport(0, 0, cv.width, cv.height); g.setTransform(dpr, 0, 0, dpr, 0, 0); };
  addEventListener('resize', size); size();
  const go = (d) => { target = clamp(target + d, 0, LAST); };
  addEventListener('wheel', (e) => { e.preventDefault(); go(e.deltaY * (e.deltaMode ? .03 : .0011)); }, { passive: false });
  addEventListener('keydown', (e) => { if (e.target.closest?.('input,textarea,select,button')) return; const k = { ArrowDown: .35, PageDown: .6, ' ': .6, ArrowUp: -.35, PageUp: -.6 }[e.key]; if (k) { e.preventDefault(); go(k); } });
  let ty = null; addEventListener('touchstart', (e) => (ty = e.touches[0].clientY), { passive: true });
  addEventListener('touchmove', (e) => { if (ty === null || e.target.closest?.('input,form')) return; const y = e.touches[0].clientY; go((ty - y) / (H * 1.1)); ty = y; }, { passive: true });
  addEventListener('pointermove', (e) => { mx = e.clientX / W; my = e.clientY / H; });
  skip.addEventListener('click', () => (target = LAST));

  function draw(i, z, a, time, blend) {
    const s = SC[i], x = tex[i]; gl.bindTexture(gl.TEXTURE_2D, x.t); blend ? gl.enable(gl.BLEND) : gl.disable(gl.BLEND);
    const sc = Math.max(cv.width / x.w, cv.height / x.h), vx = cv.width / (sc * x.w), vy = cv.height / (sc * x.h);
    const fx = clamp(s.vp[0] + (smx - .5) * (1 - vx) * .6, vx / 2, 1 - vx / 2), fy = clamp(s.vp[1] + (smy - .5) * (1 - vy) * .6, vy / 2, 1 - vy / 2); // mouse looks around inside the photo
    gl.uniform2f(U.res, cv.width, cv.height); gl.uniform2f(U.img, x.w, x.h); gl.uniform2f(U.foc, fx, fy); gl.uniform2f(U.vp, s.vp[0], s.vp[1]);
    gl.uniform1f(U.z, z); gl.uniform1f(U.a, a); gl.uniform1f(U.tn, s.tn); gl.uniform1f(U.t, time % 100); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function frame(now) {
    const dt = Math.min((now - last) / 1000, .05) || .016, time = now / 1000; last = now;
    const prev = T; T += (target - T) * (1 - Math.exp(-dt * 4.5)); vT += (((T - prev) / dt) - vT) * .2; gust = Math.max(0, gust - dt * .5);
    smx += (mx - smx) * .05; smy += (my - smy) * .05;
    const i = Math.min(Math.floor(T), LAST), t = i === LAST ? 0 : T - i, amb = .04 + .03 * Math.sin(time * .4), A = SC[i];
    if (i < LAST) draw(i + 1, amb, 1, time, false);
    draw(i, A.zm * t + amb, i === LAST ? 1 : A.hole ? 1 - sstep(.9, 1, t) : 1 - sstep(.55, .98, t), time, i < LAST);
    // HUD, rail, hint, sign-in handoff
    const near = Math.round(T), on = near < LAST && Math.abs(T - near) < .22;
    hud.classList.toggle('on', on); if (on && hh.textContent !== SC[near].h) { hs.textContent = `Layer ${near + 1} of ${LAST}`; hh.textContent = SC[near].h; hp.textContent = SC[near].d; }
    dots.forEach((d, k) => d.classList.toggle('on', k === near)); hint.classList.toggle('off', T > .25); skip.hidden = T > LAST - .5;
    const arr = T > LAST - .12; if (arr !== arrived) { arrived = arr; onArrive(arr); }
    // snow that flies past the camera as you move
    g.clearRect(0, 0, W, H); g.globalCompositeOperation = 'source-over'; g.fillStyle = g.strokeStyle = '#dff0ff'; g.lineCap = 'round';
    const sp = .035 + vT * .5 + gust * .4;
    for (const f of F) {
      f.z -= sp * dt; f.y += dt * .03; if (f.z < .05 || f.z > 1.02 || f.y > 1.2) { f.z = f.z < .5 ? 1 : .08; f.x = rnd(-1.5, 1.5); f.y = rnd(-1, 1); }
      const sx = W / 2 + (f.x / f.z) * W * .08, sy = H / 2 + (f.y / f.z) * W * .08;
      if (sx < -20 || sx > W + 20 || sy < -20 || sy > H + 20) { f.z = 1; continue; }
      g.globalAlpha = Math.min(1, (1 - f.z) * 1.8) * .85; const r = .5 + 1.4 / (1 + f.z * 5);
      if (Math.abs(vT) > .25) { const k = (sp * .05) / f.z; g.lineWidth = r; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx - (sx - W / 2) * k, sy - (sy - H / 2) * k); g.stroke(); } else { g.beginPath(); g.arc(sx, sy, r, 0, 6.283); g.fill(); }
    }
    g.globalCompositeOperation = 'lighter';
    for (let k = sparks.length - 1; k >= 0; k--) { const p = sparks[k]; p.y -= dt * p.v; p.a -= dt * .22; if (p.a <= 0) { sparks.splice(k, 1); continue; }
      const r = 14 * p.r, gr = g.createRadialGradient(p.x * W, p.y * H, 0, p.x * W, p.y * H, r); gr.addColorStop(0, `rgba(150,210,255,${p.a})`); gr.addColorStop(1, 'rgba(60,120,255,0)'); g.fillStyle = gr; g.globalAlpha = 1; g.fillRect(p.x * W - r, p.y * H - r, r * 2, r * 2); }
    if (!calm) requestAnimationFrame(frame); else setTimeout(() => requestAnimationFrame(frame), 120);
  }
  requestAnimationFrame(frame); requestAnimationFrame(() => root.classList.add('ready'));
  const release = (n) => { for (let k = 0; k < n; k++) sparks.push({ x: .3 + Math.random() * .4, y: .85 + Math.random() * .1, v: .04 + Math.random() * .06, a: 1, r: .6 + Math.random() * .9 }); };
  return { setMembers() {}, shake() { gust = 1; }, wish() { release(10); }, celebrate() { release(24); } };
}
