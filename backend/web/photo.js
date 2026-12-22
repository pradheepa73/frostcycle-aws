// Photographic mode: real photo layers with mouse parallax, live snow and warm lantern sparks on top.
// Drop /photos/bg.jpg (required) and optionally trees-mid.png / trees-front.png (transparent cutouts) into web/photos/.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const load = (u) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.decoding = 'async'; i.src = u; });

export async function createPhotoScene(root) {
  const bg = await load('/photos/bg.jpg');
  if (!bg) return null; // no photo supplied: caller falls back to the 3D scene
  const [mid, front] = await Promise.all([load('/photos/trees-mid.png'), load('/photos/trees-front.png')]);
  root.hidden = false; root.replaceChildren();
  const layers = [[bg, .01, 'bg'], [mid, .025, 'mid'], [front, .045, 'front']].filter((l) => l[0]).map(([img, k, c]) => { img.className = `ph ${c}`; img.alt = ''; img.draggable = false; root.append(img); return { img, k }; });
  const cv = document.createElement('canvas'); cv.className = 'ph snow'; root.append(cv);
  const g = cv.getContext('2d'), dpr = Math.min(devicePixelRatio, 2);
  const flakes = Array.from({ length: calm ? 120 : 380 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random(), p: Math.random() * 6 }));
  const sparks = []; let gust = 0, mx = 0, my = 0, sx = 0, sy = 0, W = 0, H = 0, last = performance.now();
  const size = () => { W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); };
  addEventListener('resize', size); size();
  addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; });
  function frame(now) {
    const dt = Math.min((now - last) / 1000, .05); last = now; gust = Math.max(0, gust - dt * .5);
    sx += (mx - sx) * .04; sy += (my - sy) * .04; const drift = calm ? 0 : Math.sin(now / 9000) * .25;
    for (const { img, k } of layers) img.style.transform = `translate3d(${-(sx + drift) * k * W}px,${-sy * k * H * .6}px,0)`;
    g.clearRect(0, 0, W, H); g.globalCompositeOperation = 'source-over'; g.fillStyle = '#fff';
    for (const f of flakes) {
      const d = .35 + f.z * .65;
      f.y += dt * (.04 + .1 * d) * (1 + gust * 6); f.x += dt * (Math.sin(now / 1500 + f.p) * .01 + .012 + gust * .12) * d;
      if (f.y > 1.02) { f.y = -.02; f.x = Math.random(); } if (f.x > 1.02) f.x = -.02;
      g.globalAlpha = .25 + .6 * d; g.beginPath(); g.arc(f.x * W, f.y * H, .6 + 2.6 * d * d, 0, 6.283); g.fill();
    }
    g.globalCompositeOperation = 'lighter';
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]; s.y -= dt * s.v; s.x += Math.sin(now / 700 + s.p) * dt * .02; s.a -= dt * .22;
      if (s.a <= 0) { sparks.splice(i, 1); continue; }
      const r = 14 * s.r, gr = g.createRadialGradient(s.x * W, s.y * H, 0, s.x * W, s.y * H, r);
      gr.addColorStop(0, `rgba(255,200,120,${s.a})`); gr.addColorStop(1, 'rgba(255,140,60,0)'); g.fillStyle = gr; g.globalAlpha = 1; g.fillRect(s.x * W - r, s.y * H - r, r * 2, r * 2);
    }
    if (!calm) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  const release = (n) => { for (let i = 0; i < n; i++) sparks.push({ x: .3 + Math.random() * .4, y: .85 + Math.random() * .1, v: .04 + Math.random() * .06, a: 1, r: .6 + Math.random() * .9, p: Math.random() * 6 }); };
  return { setMembers() {}, shake() { gust = 1; }, wish() { release(10); }, celebrate() { release(24); } };
}
