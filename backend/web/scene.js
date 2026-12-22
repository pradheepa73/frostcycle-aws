import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const rnd = (a, b) => a + Math.random() * (b - a);
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Rolling snow dunes; flat near the tree so gifts sit on the ground.
const hash = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
const vnoise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return hash(i, j) * (1 - a) * (1 - b) + hash(i + 1, j) * a * (1 - b) + hash(i, j + 1) * (1 - a) * b + hash(i + 1, j + 1) * a * b; };
const fbm = (x, y, o = 4, ridged = false) => { let s = 0, a = .5, f = 1; for (let i = 0; i < o; i++) { let n = vnoise(x * f + i * 17.3, y * f - i * 9.1); if (ridged) n = 1 - Math.abs(n * 2 - 1); s += n * a; a *= .5; f *= 2.03; } return s; };
// Gentle snow dunes in the valley (flat near the tree), ridged-noise alpine range beyond r=78, tallest behind the scene.
const valley = (x, z) => (Math.sin(x * .18) + Math.sin(z * .23 + 1.3) + Math.sin((x + z) * .11) * 1.4) * .85 * sstep(14, 28, Math.hypot(x, z));
const mount = (x, z) => sstep(78, 235, Math.hypot(x * .85, z)) * (1 + .8 * sstep(0, -170, z)) * (Math.pow(fbm(x * .011 + 3, z * .011, 5, true), 1.6) * 56 + fbm(x * .03, z * .03, 3) * 10);
const dune = (x, z) => valley(x, z) + mount(x, z);
// A spruce: stacked whorls of drooping branch fingers, needle-green vertex colours, snow lying on the upward-facing boughs.
function conifer({ H, R, tiers, seg, thr, seed }) {
  const parts = [], col = new THREE.Color(), snow = new THREE.Color(0xeef3ff);
  for (let k = 0; k < tiers; k++) {
    const f = k / tiers, r = R * (1 - f * .9) + .2, h = H * .24, y0 = H * .09 + f * H * .78, nf = 5 + (k % 3) * 2;
    const g = new THREE.ConeGeometry(r, h, seg, 4, true), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), y = p.getY(i), low = (h / 2 - y) / h, an = Math.atan2(z, x);
      const fing = Math.sqrt(Math.abs(Math.sin(an * nf + k * 1.7 + seed))), w = 1 - .5 * low * (1 - fing) + (hash(Math.round(an * 40), k + seed) - .5) * .1 * low;
      p.setXYZ(i, x * w, y + y0 - low * low * h * .5 * (.4 + .6 * fing), z * w);
    }
    g.computeVertexNormals(); const nr = g.attributes.normal, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const an = Math.atan2(p.getZ(i), p.getX(i)), low = Math.min(1, Math.max(0, .5 - (p.getY(i) - y0) / h)), n = vnoise(an * 4 + k * 3, low * 4 + seed);
      col.setHSL(.36 + n * .05, .5, .06 + .07 * (1 - low) + n * .05).lerp(snow, sstep(thr, thr + .3, nr.getY(i) + (n - .5) * .4 - low * .1) * .9);
      c.set([col.r, col.g, col.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); parts.push(g);
  }
  const t = new THREE.CylinderGeometry(R * .09, R * .15, H * .2, 8); t.translate(0, H * .1, 0);
  t.setAttribute('color', new THREE.BufferAttribute(new Float32Array(t.attributes.position.count * 3).map((_, i) => [.09, .05, .03][i % 3]), 3)); parts.push(t);
  return mergeGeometries(parts);
}
const glow = (c, s = 1) => new THREE.Color(c).multiplyScalar(s); // >1 = HDR, picked up by bloom

function sprite(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export function createScene(canvas) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch { return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .85;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const FOG = 0x7a6a9a;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x120d2e); scene.fog = new THREE.FogExp2(FOG, .0042);
  const cam = new THREE.PerspectiveCamera(50, 1, .1, 400);
  const soft = sprite([[0, '#fff'], [.4, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]);

  // ---- sky: twilight dome (magenta-orange horizon to deep indigo), aurora, stars, moon
  const dome = new THREE.Mesh(new THREE.SphereGeometry(190, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 p;void main(){float h=clamp(normalize(p).y,0.,1.);
      vec3 c=mix(vec3(1.,.58,.46),vec3(.5,.36,.66),smoothstep(0.,.14,h));c=mix(c,vec3(.14,.12,.42),smoothstep(.1,.45,h));c=mix(c,vec3(.025,.03,.14),smoothstep(.4,.95,h));
      gl_FragColor=vec4(c*.62,1.);}`,
  }));
  dome.renderOrder = -1; scene.add(dome);
  const aurora = new THREE.Mesh(new THREE.PlaneGeometry(520, 90, 1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, uniforms: { t: { value: 0 } },
    vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec2 u;uniform float t;
      void main(){float w=sin(u.x*8.+t*.5)*.5+sin(u.x*19.-t*.35)*.25+sin(u.x*41.+t*.8)*.08;
      float b=smoothstep(.05,.5,u.y+w*.18)*smoothstep(1.,.4,u.y+w*.1)*(.6+.4*sin(u.x*60.+t));
      vec3 c=mix(vec3(.05,1.,.55),vec3(.55,.25,1.),clamp(u.y+w*.35,0.,1.));gl_FragColor=vec4(c*b*.28,b*.28);}`,
  }));
  aurora.position.set(0, 82, -270); scene.add(aurora);
  const sp = new Float32Array(1400 * 3);
  for (let i = 0; i < 1400; i++) { const a = rnd(0, 6.283), e = rnd(.12, 1.2); sp.set([Math.cos(a) * 160 * Math.cos(e), 160 * Math.sin(e) + 6, Math.sin(a) * 160 * Math.cos(e)], i * 3); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.4, map: soft, transparent: true, depthWrite: false, fog: false, sizeAttenuation: false })));
  const moon = new THREE.Mesh(new THREE.SphereGeometry(4, 32, 32), new THREE.MeshBasicMaterial({ color: glow(0xdfeaff, 1.8), fog: false }));
  moon.position.set(-55, 50, -90); scene.add(moon);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color: 0x9ec5ff, transparent: true, opacity: .45, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  halo.scale.set(46, 46, 1); halo.position.copy(moon.position); scene.add(halo); moon.visible = halo.visible = false;

  // ---- lighting + shadows
  scene.add(new THREE.HemisphereLight(0x8f9bff, 0x2a2050, .9));
  const rim = new THREE.DirectionalLight(0xffa070, 2.2); rim.position.set(-70, 16, 120); scene.add(rim); // warm sunset glow on the snow
  const key = new THREE.DirectionalLight(0xbcd6ff, 1.6); key.position.set(-22, 38, -18); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28, near: 1, far: 100 }); key.shadow.bias = -.0005;
  scene.add(key);

  // ---- terrain: rock on steep faces, snow everywhere else
  const tg = new THREE.PlaneGeometry(520, 520, 240, 240); tg.rotateX(-Math.PI / 2);
  const tp = tg.attributes.position; for (let i = 0; i < tp.count; i++) tp.setY(i, dune(tp.getX(i), tp.getZ(i)));
  tg.computeVertexNormals();
  const tn = tg.attributes.normal, tc = new Float32Array(tp.count * 3), rock = new THREE.Color(0x454d6e), snowC = new THREE.Color(0xd3dcf3), tcol = new THREE.Color();
  for (let i = 0; i < tp.count; i++) {
    const n = fbm(tp.getX(i) * .08, tp.getZ(i) * .08, 3), steep = sstep(.82, .58, tn.getY(i) + (n - .5) * .25) * sstep(6, 20, tp.getY(i));
    tcol.copy(snowC).multiplyScalar(.9 + .15 * n).lerp(rock, steep * .92); tc.set([tcol.r, tcol.g, tcol.b], i * 3);
  }
  tg.setAttribute('color', new THREE.BufferAttribute(tc, 3));
  const ground = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92 }));
  ground.receiveShadow = true; scene.add(ground);
  const gl = new Float32Array(500 * 3);
  for (let i = 0; i < 500; i++) { const a = rnd(0, 6.283), r = rnd(2, 40); gl.set([Math.cos(a) * r, dune(Math.cos(a) * r, Math.sin(a) * r) + .04, Math.sin(a) * r], i * 3); }
  const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(gl, 3));
  const sparkle = new THREE.Points(gg, new THREE.PointsMaterial({ size: .12, map: soft, color: glow(0xcfe8ff, 2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(sparkle);

  // ---- spruce forest: instanced, clumped by noise, thinning out toward the treeline
  const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
  const kinds = [{ g: conifer({ H: 5.2, R: 1.5, tiers: 9, seg: 14, thr: .55, seed: 1 }), max: 380 }, { g: conifer({ H: 5.2, R: 1.5, tiers: 6, seg: 7, thr: .5, seed: 2 }), max: 1500 }];
  kinds.forEach((k) => { k.m = new THREE.InstancedMesh(k.g, treeMat, k.max); k.n = 0; });
  const d = new THREE.Object3D(), tint = new THREE.Color();
  for (let i = 0; i < 12000; i++) {
    const a = rnd(0, 6.283), r = 34 + Math.pow(Math.random(), .75) * 210, x = Math.cos(a) * r, z = Math.sin(a) * r, y = dune(x, z);
    if (Math.abs(x) < 46 && z < -16 && z > -52) continue; // keep the village clear
    if (Math.random() > (1 - sstep(14, 32, y)) * (.15 + 2.2 * Math.max(0, fbm(x * .03, z * .03, 3) - .36))) continue;
    const k = kinds[r < 110 ? 0 : 1]; if (k.n >= k.max) continue;
    d.position.set(x, y - .15, z); d.rotation.set(rnd(-.05, .05), rnd(0, 6.3), rnd(-.05, .05)); d.scale.set(1, 1, 1).multiplyScalar(rnd(.8, 2)); d.updateMatrix();
    k.m.setMatrixAt(k.n, d.matrix); k.m.setColorAt(k.n++, tint.setScalar(rnd(.7, 1.15)));
  }
  kinds.forEach((k) => { k.m.count = k.n; k.m.frustumCulled = false; scene.add(k.m); });

  // ---- village: snowy cabins with glowing windows
  const hm = { wall: [0x5a3524, 0x6b2f26, 0x3f2a22].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: .9 })), roof: new THREE.MeshStandardMaterial({ color: 0xf3eeff, roughness: .95 }), win: new THREE.MeshBasicMaterial({ color: glow(0xff9a3c, 2.4) }) };
  const bodyG = new THREE.BoxGeometry(4, 2.4, 3), roofG = new THREE.ConeGeometry(3.5, 1.9, 4), winG = new THREE.PlaneGeometry(.8, .9), chG = new THREE.BoxGeometry(.5, 1.2, .5);
  function house(x, z, sc, ry, i) {
    const g = new THREE.Group(); g.position.set(x, dune(x, z), z); g.rotation.y = ry; g.scale.setScalar(sc);
    const w = new THREE.Mesh(bodyG, hm.wall[i % 3]); w.position.y = 1.2; w.castShadow = true;
    const r = new THREE.Mesh(roofG, hm.roof); r.position.y = 3.3; r.rotation.y = Math.PI / 4; r.scale.z = .78; r.castShadow = true;
    const c = new THREE.Mesh(chG, hm.wall[2]); c.position.set(1.1, 3.6, -.4); g.add(w, r, c);
    [-1.1, 1.1].forEach((q) => { const m = new THREE.Mesh(winG, hm.win); m.position.set(q, 1.4, 1.52); g.add(m); });
    scene.add(g); return g;
  }
  for (let i = 0; i < 15; i++) house(-36 + i * 5.2 + rnd(-1, 1), rnd(-48, -22), rnd(.8, 1.3), rnd(-.45, .45), i);
  const hero = house(15, -4, 1.5, -.6, 1), hero2 = house(-19, -7, 1.2, .5, 0);
  for (let i = 0; i < 12; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(.07, 8, 8), new THREE.MeshBasicMaterial({ color: glow(i % 2 ? 0xffb347 : 0xff4d3d, 3.5) })); b.position.set(-2 + i * .36, 2.45, 1.65); hero.add(b); }
  const hearth = new THREE.PointLight(0xff9a3c, 14, 16); hearth.position.set(0, 1.8, 3.5); hero.add(hearth);
  const dl = new Float32Array(140 * 3);
  for (let i = 0; i < 140; i++) dl.set([rnd(-65, 65), rnd(.4, 1.4), rnd(-100, -56)], i * 3);
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dl, 3));
  scene.add(new THREE.Points(dg, new THREE.PointsMaterial({ size: .6, map: soft, color: glow(0xff9a3c, 2.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));

  // ---- Santa's sleigh and reindeer
  const sleigh = new THREE.Group(); sleigh.position.set(-12, dune(-12, 7), 7); sleigh.rotation.y = .7; scene.add(sleigh);
  const goldM = new THREE.MeshStandardMaterial({ color: 0xffd166, metalness: .9, roughness: .25 });
  const M = (c, r = .6) => new THREE.MeshStandardMaterial({ color: c, roughness: r }), red = M(0xb3122e, .5), brown = M(0x6b4423), cream = M(0xf6efe6);
  const add = (geo, mat, x, y, z, rx = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = true; sleigh.add(m); return m; };
  add(new THREE.BoxGeometry(2.4, .7, 1.1), red, 0, .75, 0); add(new THREE.BoxGeometry(2.8, .07, .1), goldM, 0, .25, .45); add(new THREE.BoxGeometry(2.8, .07, .1), goldM, 0, .25, -.45);
  add(new THREE.BoxGeometry(.9, .6, .8), M(0x0f6b4a), -.5, 1.35, 0); // gift sack
  add(new THREE.ConeGeometry(.38, .95, 12), red, .45, 1.45, 0); add(new THREE.SphereGeometry(.2, 12, 12), M(0xf1c7a5), .45, 2.05, 0);
  add(new THREE.SphereGeometry(.22, 12, 12), cream, .6, 1.95, 0).scale.set(.7, 1, 1); add(new THREE.ConeGeometry(.22, .4, 10), red, .45, 2.3, 0); add(new THREE.SphereGeometry(.07, 8, 8), cream, .45, 2.52, 0);
  const deer = new THREE.Group(); deer.position.set(3.6, 0, 0); sleigh.add(deer);
  const dadd = (geo, mat, x, y, z, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.z = rz; m.castShadow = true; deer.add(m); return m; };
  dadd(new THREE.BoxGeometry(1.3, .6, .5), brown, 0, 1.1, 0); [[-.5, -.18], [-.5, .18], [.5, -.18], [.5, .18]].forEach(([x, z]) => dadd(new THREE.CylinderGeometry(.06, .05, .85, 6), brown, x, .5, z));
  dadd(new THREE.BoxGeometry(.28, .7, .25), brown, .65, 1.55, 0, -.4); dadd(new THREE.BoxGeometry(.45, .25, .25), brown, .95, 1.85, 0);
  dadd(new THREE.SphereGeometry(.07, 8, 8), new THREE.MeshBasicMaterial({ color: glow(0xff2020, 5) }), 1.2, 1.85, 0);
  [-.12, .12].forEach((z) => { const a1 = dadd(new THREE.CylinderGeometry(.02, .03, .6, 5), brown, .85, 2.2, z, .3); const a2 = dadd(new THREE.CylinderGeometry(.015, .02, .35, 5), brown, .95, 2.4, z, -.6); a2.position.z = z * 1.6; });

  // ---- snow-covered shrubs in the foreground
  const bushes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0xe9f0ff, roughness: 1 }), 40); let nb = 0;
  for (let i = 0; i < 40; i++) { const a = rnd(.2, 2.9), r = rnd(12, 21), x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.abs(x) < 6) continue;
    d.position.set(x, dune(x, z) + .3, z); d.scale.set(rnd(.8, 1.6), rnd(.5, .9), rnd(.8, 1.5)); d.rotation.y = rnd(0, 6); d.updateMatrix(); bushes.setMatrixAt(nb++, d.matrix); }
  bushes.count = nb; bushes.receiveShadow = true; scene.add(bushes);

  // ---- tree: big, drooping snow-laden boughs, warm string lights, starburst
  const tree = new THREE.Group(); tree.scale.setScalar(1.25); scene.add(tree);
  const H = 10;
  const body = new THREE.Mesh(conifer({ H, R: 3.4, tiers: 16, seg: 80, thr: .78, seed: 3 }), treeMat); body.castShadow = true; tree.add(body);
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(.4), new THREE.MeshBasicMaterial({ color: glow(0xffd76a, 2.6) })); star.position.y = H + 1; tree.add(star);
  const rc = document.createElement('canvas'); rc.width = rc.height = 256; const rx = rc.getContext('2d');
  const rg = rx.createRadialGradient(128, 128, 0, 128, 128, 128); rg.addColorStop(0, 'rgba(255,240,200,1)'); rg.addColorStop(.12, 'rgba(255,170,80,.8)'); rg.addColorStop(1, 'rgba(255,120,40,0)'); rx.fillStyle = rg; rx.fillRect(0, 0, 256, 256);
  rx.translate(128, 128); for (let i = 0; i < 16; i++) { rx.rotate(Math.PI / 8); const lg = rx.createLinearGradient(0, 0, 128, 0); lg.addColorStop(0, 'rgba(255,200,120,.9)'); lg.addColorStop(1, 'rgba(255,150,60,0)'); rx.fillStyle = lg; rx.fillRect(0, -1.5, i % 2 ? 90 : 128, 3); }
  const starburst = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(rc), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, color: glow(0xffffff, .9) }));
  starburst.scale.set(5.5, 5.5, 1); starburst.position.y = H + 1; tree.add(starburst);
  const sl = new THREE.PointLight(0xffa550, 9, 20); sl.position.y = H + .8; tree.add(sl);
  const warm = [0xff7a2a, 0xffb347, 0xff4d3d, 0xff9a4d, 0xffe29a, 0xff7a2a], bulbs = [], bulbGeo = new THREE.SphereGeometry(.075, 8, 8);
  for (let i = 0; i < 320; i++) {
    const k = i / 320, an = k * 58, r = 3.5 * (1 - k * .92) + .3, b = new THREE.Mesh(bulbGeo, new THREE.MeshBasicMaterial({ color: glow(warm[i % 6], 2.4) }));
    b.position.set(Math.cos(an) * r, 1.3 + k * (H - 1.4), Math.sin(an) * r); b.userData.ph = rnd(0, 6.28); tree.add(b); bulbs.push(b);
  }

  // ---- gift ring: wrapped boxes with bows, joined by a golden thread
  const ring = new THREE.Group(); scene.add(ring);
  const wraps = [0x9b1230, 0x0f6b4a, 0x1f4fb4, 0x5a2a91, 0xb8860b, 0x8c97a8];
  let gifts = [];
  function setMembers(n, you = -1) {
    ring.clear(); gifts = []; n = Math.max(0, Math.min(n, 15)); const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, mine = i === you, s = mine ? 1.25 : 1, g = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(1, .9, 1), new THREE.MeshStandardMaterial({ color: mine ? 0xffc83d : wraps[i % 6], roughness: .35, metalness: mine ? .6 : .1, emissive: mine ? 0x3a2600 : 0 })); box.castShadow = true;
      const r1 = new THREE.Mesh(new THREE.BoxGeometry(1.03, .93, .14), goldM), r2 = new THREE.Mesh(new THREE.BoxGeometry(.14, .93, 1.03), goldM);
      const bow = new THREE.Group(); [-1, 1].forEach((q) => { const t = new THREE.Mesh(new THREE.TorusGeometry(.17, .05, 8, 18), goldM); t.position.set(q * .17, .5, 0); t.rotation.set(0, 0, q * .6); bow.add(t); });
      g.add(box, r1, r2, bow); g.scale.setScalar(s); g.userData = { a, ph: rnd(0, 6.28) }; ring.add(g); gifts.push(g);
      pts.push(new THREE.Vector3(Math.cos(a) * 7, .5, Math.sin(a) * 7));
    }
    if (n > 2) ring.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 200, .025, 6, true), new THREE.MeshBasicMaterial({ color: glow(0xffd27a, 2.2) })));
  }
  setMembers(8);

  // ---- coloured light pools on the snow
  const pools = [0xff3d81, 0x3dd6ff, 0xffb347, 0x7dff6b, 0xb68cff].map((c, i) => { const L = new THREE.PointLight(c, 12, 9); const a = (i / 5) * 6.283; L.position.set(Math.cos(a) * 4.2, 1.2, Math.sin(a) * 4.2); scene.add(L); return L; });

  // ---- sky lanterns (festival wishes) and fireworks
  const lc = [0xff8a3d, 0xff4d8d, 0xffd23d, 0x3dd6c6, 0xb06bff], lanterns = [], lGeo = new THREE.CylinderGeometry(.34, .26, .55, 10, 1, true);
  const spawn = (m, any) => { const a = rnd(3.4, 6.0), r = rnd(15, 62); m.position.set(Math.cos(a) * r, any ? rnd(3, 40) : rnd(.5, 2), Math.sin(a) * r); };
  for (let i = 0; i < (calm ? 10 : 26); i++) {
    const m = new THREE.Mesh(lGeo, new THREE.MeshBasicMaterial({ color: glow(lc[i % 5], 2.6), side: THREE.DoubleSide, fog: false }));
    const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color: lc[i % 5], transparent: true, opacity: .4, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); h.scale.set(1.8, 1.8, 1); m.add(h);
    m.userData = { sp: rnd(.5, 1.1), ph: rnd(0, 6.28) }; spawn(m, true); scene.add(m); lanterns.push(m);
  }
  function wish() { const w = lanterns[(Math.random() * lanterns.length) | 0], a = rnd(3.5, 5.9); w.position.set(Math.cos(a) * 9, .6, Math.sin(a) * 9); w.userData.sp = 2.2; burst(); }
  const fw = [];
  for (let i = 0; i < 5; i++) {
    const n = calm ? 40 : 110, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: .5, map: soft, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    pts.frustumCulled = false; pts.visible = false; scene.add(pts); fw.push({ pts, n, v: new Float32Array(n * 3), age: 9 });
  }
  let nextFw = 3;
  function burst() {
    const f = fw.find((x) => x.age >= 2.4) || fw[0], a = rnd(0, 6.283), r = rnd(30, 55), cx = Math.cos(a) * r, cy = rnd(22, 42), cz = Math.sin(a) * r, p = f.pts.geometry.attributes.position.array;
    for (let i = 0; i < f.n; i++) { const u = rnd(0, 6.283), w = Math.acos(rnd(-1, 1)), sp = rnd(6, 11), j = i * 3;
      p[j] = cx; p[j + 1] = cy; p[j + 2] = cz; f.v[j] = Math.sin(w) * Math.cos(u) * sp; f.v[j + 1] = Math.cos(w) * sp; f.v[j + 2] = Math.sin(w) * Math.sin(u) * sp; }
    f.pts.material.color.copy(glow(lc[(Math.random() * 5) | 0], 3.2)); f.age = 0; f.pts.visible = true;
  }

  // ---- snow (two depth layers)
  function snow(N, size, op, speed) {
    const pos = new Float32Array(N * 3), vel = new Float32Array(N);
    for (let i = 0; i < N; i++) { pos.set([rnd(-35, 35), rnd(0, 32), rnd(-35, 35)], i * 3); vel[i] = rnd(.5, 1.5) * speed; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ size, map: soft, transparent: true, opacity: op, depthWrite: false }))); return { geo, vel, N };
  }
  const layers = [snow(calm ? 500 : 2200, .16, .9, 1), snow(calm ? 80 : 320, .8, .4, 1.6)];
  let gust = 0; const shake = () => { gust = 1; };

  // ---- post: bloom makes lights, moon and windows glow
  const size = new THREE.Vector2();
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, cam));
  const bloom = new UnrealBloomPass(size, .5, .6, 1.0); composer.addPass(bloom); composer.addPass(new OutputPass());

  const mouse = { x: 0, y: 0 };
  addEventListener('pointermove', (e) => { mouse.x = e.clientX / innerWidth - .5; mouse.y = e.clientY / innerHeight - .5; });
  function resize() { renderer.setSize(innerWidth, innerHeight, false); composer.setSize(innerWidth, innerHeight); bloom.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
  addEventListener('resize', resize); resize();

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), .05), t = clock.elapsedTime;
    aurora.material.uniforms.t.value = t; gust = Math.max(0, gust - dt * .6);
    for (const L of layers) {
      const p = L.geo.attributes.position.array;
      for (let i = 0; i < L.N; i++) { const j = i * 3; p[j + 1] -= L.vel[i] * dt * (1 + gust * 6); p[j] += (Math.sin(t * .4 + i) * .4 + .25 + gust * 4) * dt;
        if (p[j + 1] < 0) { p[j + 1] = 32; p[j] = rnd(-35, 35); p[j + 2] = rnd(-35, 35); } }
      L.geo.attributes.position.needsUpdate = true;
    }
    sparkle.material.opacity = .5 + .5 * Math.sin(t * 1.7);
    bulbs.forEach((b) => b.scale.setScalar(.75 + .5 * Math.abs(Math.sin(t * 1.6 + b.userData.ph))));
    star.rotation.y = t * .8; starburst.material.rotation = t * .15; sl.intensity = 9 + Math.sin(t * 3) * 1.5; hearth.intensity = 13 + Math.sin(t * 9) * 1.5 + Math.sin(t * 5.3);
    ring.rotation.y = calm ? 0 : t * .1;
    gifts.forEach((g) => { const { a, ph } = g.userData; g.position.set(Math.cos(a) * 7, .45 + (calm ? 0 : Math.sin(t * 1.4 + ph) * .12), Math.sin(a) * 7); g.rotation.y = -a + .4; });
    const ang = mouse.x * .8 + (calm ? 0 : Math.sin(t * .05) * .45), dist = 26 + Math.sin(t * .1) * 1.2;
    cam.position.set(Math.sin(ang) * dist, 7 - mouse.y * 3, Math.cos(ang) * dist); cam.lookAt(0, 6.2, 0);
    pools.forEach((L, i) => { L.intensity = 6 + 2 * Math.sin(t * 1.3 + i * 1.7); });
    for (const m of lanterns) { m.position.y += m.userData.sp * dt; m.position.x += Math.sin(t * .6 + m.userData.ph) * dt * .5; m.rotation.y = t * .3;
      if (m.position.y > 46) { spawn(m, false); m.userData.sp = rnd(.5, 1.1); } }
    if (!calm) { nextFw -= dt; if (nextFw < 0) { burst(); nextFw = rnd(5, 9); } }
    for (const f of fw) if (f.age < 2.4) {
      f.age += dt; const p = f.pts.geometry.attributes.position.array;
      for (let i = 0; i < f.n; i++) { const j = i * 3; f.v[j + 1] -= 6 * dt; f.v[j] *= .985; f.v[j + 2] *= .985; p[j] += f.v[j] * dt; p[j + 1] += f.v[j + 1] * dt; p[j + 2] += f.v[j + 2] * dt; }
      f.pts.geometry.attributes.position.needsUpdate = true; f.pts.material.opacity = Math.max(0, 1 - f.age / 2.4); if (f.age >= 2.4) f.pts.visible = false;
    }
    composer.render();
  });
  return { setMembers, shake, wish, celebrate: burst };
}
