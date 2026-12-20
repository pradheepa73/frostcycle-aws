// fc-core: FrostCycle v14 codec + exact-uniform ring solver. No imports, no Node APIs: runs in Node, the browser and the offline verifier.
export const SOLVER_VERSION = 'FC14-SOLVER-1';
export const TAG = { P: 'FC14-P', LOCK: 'FC14-LOCK', LOCKSIG: 'FC14-LOCKSIG', SIG: 'FC14-SIG', BAN: 'FC14-BAN', RINGSIG: 'FC14-RINGSIG', SEED: 'FC14-SEED', RING: 'FC14-RING' };
export const LIMITS = { minMembers: 6, minActive: 5, maxMembers: 15, maxBansPerRequester: 2, minDegree: 3, minH: 12 };

// ---- SHA-256 (pure JS, synchronous) ----
const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
export function sha256(data) {
  const l = data.length, padLen = ((l + 9 + 63) >> 6) << 6, m = new Uint8Array(padLen);
  m.set(data); m[l] = 0x80;
  const dv = new DataView(m.buffer); dv.setUint32(padLen - 8, Math.floor(l / 0x20000000)); dv.setUint32(padLen - 4, (l << 3) >>> 0);
  const h = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]), w = new Uint32Array(64);
  const rr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < padLen; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) { const a = w[i-15], b = w[i-2]; w[i] = (w[i-16] + (rr(a,7)^rr(a,18)^(a>>>3)) + w[i-7] + (rr(b,17)^rr(b,19)^(b>>>10))) >>> 0; }
    let [a,b,c,d,e,f,g,hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rr(e,6)^rr(e,11)^rr(e,25)) + ((e&f)^(~e&g)) + K[i] + w[i]) >>> 0, t2 = ((rr(a,2)^rr(a,13)^rr(a,22)) + ((a&b)^(a&c)^(b&c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0]+=a; h[1]+=b; h[2]+=c; h[3]+=d; h[4]+=e; h[5]+=f; h[6]+=g; h[7]+=hh;
  }
  const out = new Uint8Array(32), ov = new DataView(out.buffer); h.forEach((x, i) => ov.setUint32(i * 4, x)); return out;
}

// ---- bytes and encoding (same as fc-codec.ts) ----
const te = new TextEncoder();
export const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export function fromHex(s, len) {
  if (!/^(?:[0-9a-f]{2})*$/.test(s)) throw new Error('invalid hex');
  const o = new Uint8Array(s.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(s.substr(i * 2, 2), 16);
  if (len !== undefined && o.length !== len) throw new Error('unexpected length'); return o;
}
export function fieldBytes(f) {
  if (typeof f === 'string') return te.encode(f);
  if (f instanceof Uint8Array) return f;
  const n = BigInt(f); if (n < 0n || n > 0xffffffffffffffffn) throw new RangeError('integer outside u64 range');
  const o = new Uint8Array(8); new DataView(o.buffer).setBigUint64(0, n); return o;
}
export function enc(...fields) {
  const parts = fields.map(fieldBytes), out = new Uint8Array(parts.reduce((s, p) => s + 4 + p.length, 0)), v = new DataView(out.buffer);
  let o = 0; for (const p of parts) { v.setUint32(o, p.length); o += 4; out.set(p, o); o += p.length; } return out;
}
const cmp = (a, b) => { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; };
export const sortBytes = (l) => [...l].sort(cmp);
export const hashList = (recs) => sha256(enc(recs.length, ...sortBytes(recs)));
export const rosterRecord = (m) => enc(fromHex(m.P, 32), fromHex(m.pkEnc), fromHex(m.pkSig));
export const banRecord = (b) => enc(fromHex(b.minP, 32), fromHex(b.maxP, 32), fromHex(b.requesterP, 32), fromHex(b.sig));
export const hashBans = (bans) => hashList(bans.map(banRecord));
export const hashRoster = (r) => hashList(r.map(rosterRecord));
export const derivePseudonym = (pkEnc, pkSig, salt) => toHex(sha256(enc(TAG.P, pkEnc, pkSig, salt)));
export const computePreCommit = (i) => sha256(enc(TAG.LOCK, i.groupId, hashRoster(i.roster), hashBans(i.bans), i.v, i.dV, i.margin, i.drandRound));
export const banMessage = (g, v, minP, maxP) => enc(TAG.BAN, g, v, fromHex(minP, 32), fromHex(maxP, 32));
export const lockSigMessage = (g, v, pre, n) => enc(TAG.LOCKSIG, g, v, pre, n);
export const stampDigest = (pre, sig) => sha256(enc(TAG.SIG, pre, sig));
export const ringSigMessage = (g, v, ringHash) => enc(TAG.RINGSIG, g, v, ringHash);
export const roundAt = (t, c) => { if (t < c.genesis) throw new RangeError('time is before drand genesis'); return Math.floor((t - c.genesis) / c.period) + 1; };
export const makeSeed = (drandRand, preCommit) => sha256(enc(TAG.SEED, drandRand, preCommit));

// ---- ring solver: exact uniform Hamiltonian cycle over allowed edges ----
export function buildOk(active, bans) {
  const a = [...active].sort(), n = a.length, banned = new Set();
  for (const b of bans) { banned.add(b.minP + ':' + b.maxP); banned.add(b.maxP + ':' + b.minP); }
  const ok = a.map((x, i) => a.map((y, j) => i !== j && !banned.has(x + ':' + y)));
  return { a, n, ok };
}
export function countTable({ n, ok }) {
  const full = (1 << n) - 1, g = new Float64Array((1 << n) * n);
  for (let mask = full; mask >= 1; mask -= 1) {
    if (!(mask & 1)) continue;
    for (let last = 0; last < n; last++) {
      if (!(mask & (1 << last))) continue;
      if (mask === full) { g[mask * n + last] = ok[last][0] ? 1 : 0; continue; }
      let s = 0; for (let j = 1; j < n; j++) if (!(mask & (1 << j)) && ok[last][j]) s += g[(mask | (1 << j)) * n + j];
      g[mask * n + last] = s;
    }
  }
  return g;
}
export function analyse(active, bans) {
  const m = buildOk(active, bans); if (m.n < LIMITS.minActive || m.n > LIMITS.maxMembers) return { ...m, H: 0, minDegree: 0, problems: ['active size ' + m.n + ' outside 5..15'] };
  const H = countTable(m)[1 * m.n + 0]; if (!(H < 2 ** 53)) throw new Error('H exceeds 2^53');
  let minDegree = Infinity; for (let i = 0; i < m.n; i++) { const out = m.ok[i].filter(Boolean).length, inn = m.ok.filter((r) => r[i]).length; minDegree = Math.min(minDegree, out, inn); }
  const problems = []; if (H < LIMITS.minH) problems.push('H=' + H + ' is below ' + LIMITS.minH); if (minDegree < LIMITS.minDegree) problems.push('minimum degree ' + minDegree + ' is below ' + LIMITS.minDegree);
  return { ...m, H, minDegree, problems };
}
export const LIMIT40 = 2 ** 40;
export const limitFor = (total) => Math.floor(LIMIT40 / total) * total;
/** Uniform integer in [0,total) from seed, step and rejection counter. Multiplication/addition only, no 32-bit bit operators on the 40-bit value. */
export function sampleBelow(seed, step, total) {
  const limit = limitFor(total);
  for (let c = 0; ; c++) {
    const b = sha256(enc(seed, step, c)); const r = (((b[0] * 256 + b[1]) * 256 + b[2]) * 256 + b[3]) * 256 + b[4];
    if (r < limit) return r % total;
  }
}
/** Returns Map giver -> receiver (pseudonym hex). */
export function solveRing(active, bans, seed) {
  const A = analyse(active, bans); if (A.problems.length) throw new Error('unsolvable: ' + A.problems.join('; '));
  const { a, n, ok } = A, g = countTable(A), next = {}; let cur = 0, mask = 1;
  for (let step = 0; step < n - 1; step++) {
    const total = g[mask * n + cur]; let r = sampleBelow(seed, step, total);
    for (let j = 1; j < n; j++) {
      if ((mask & (1 << j)) || !ok[cur][j]) continue;
      const w = g[(mask | (1 << j)) * n + j];
      if (r < w) { next[a[cur]] = a[j]; mask |= 1 << j; cur = j; break; } r -= w;
    }
  }
  next[a[cur]] = a[0]; return next;
}
export function ringHashOf(next, active, bans, seed, v) {
  const a = [...active].sort(), canon = enc(a.length, ...a.flatMap((x) => [fromHex(x, 32), fromHex(next[x], 32)]));
  return sha256(enc(TAG.RING, canon, seed, hashList(a.map((x) => fromHex(x, 32))), hashBans(bans), v, SOLVER_VERSION));
}
