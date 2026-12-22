// GENERATED from verifier.js (everything before "const signWith"). Do not edit by hand: change verifier.js, then rebuild.
// fc-core: FrostCycle v14 codec + exact-uniform ring solver. No imports, no Node APIs: runs in Node, the browser and the offline verifier.
const SOLVER_VERSION = 'FC14-SOLVER-1';
const TAG = { P: 'FC14-P', LOCK: 'FC14-LOCK', LOCKSIG: 'FC14-LOCKSIG', SIG: 'FC14-SIG', BAN: 'FC14-BAN', RINGSIG: 'FC14-RINGSIG', SEED: 'FC14-SEED', RING: 'FC14-RING' };
const LIMITS = { minMembers: 6, minActive: 5, maxMembers: 15, maxBansPerRequester: 2, minDegree: 3, minH: 12 };

// ---- SHA-256 (pure JS, synchronous) ----
const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
function sha256(data) {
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
const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
function fromHex(s, len) {
  if (!/^(?:[0-9a-f]{2})*$/.test(s)) throw new Error('invalid hex');
  const o = new Uint8Array(s.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(s.substr(i * 2, 2), 16);
  if (len !== undefined && o.length !== len) throw new Error('unexpected length'); return o;
}
function fieldBytes(f) {
  if (typeof f === 'string') return te.encode(f);
  if (f instanceof Uint8Array) return f;
  const n = BigInt(f); if (n < 0n || n > 0xffffffffffffffffn) throw new RangeError('integer outside u64 range');
  const o = new Uint8Array(8); new DataView(o.buffer).setBigUint64(0, n); return o;
}
function enc(...fields) {
  const parts = fields.map(fieldBytes), out = new Uint8Array(parts.reduce((s, p) => s + 4 + p.length, 0)), v = new DataView(out.buffer);
  let o = 0; for (const p of parts) { v.setUint32(o, p.length); o += 4; out.set(p, o); o += p.length; } return out;
}
const cmp = (a, b) => { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; };
const sortBytes = (l) => [...l].sort(cmp);
const hashList = (recs) => sha256(enc(recs.length, ...sortBytes(recs)));
const rosterRecord = (m) => enc(fromHex(m.P, 32), fromHex(m.pkEnc), fromHex(m.pkSig));
const banRecord = (b) => enc(fromHex(b.minP, 32), fromHex(b.maxP, 32), fromHex(b.requesterP, 32), fromHex(b.sig));
const hashBans = (bans) => hashList(bans.map(banRecord));
const hashRoster = (r) => hashList(r.map(rosterRecord));
const derivePseudonym = (pkEnc, pkSig, salt) => toHex(sha256(enc(TAG.P, pkEnc, pkSig, salt)));
const computePreCommit = (i) => sha256(enc(TAG.LOCK, i.groupId, hashRoster(i.roster), hashBans(i.bans), i.v, i.dV, i.margin, i.drandRound));
const banMessage = (g, v, minP, maxP) => enc(TAG.BAN, g, v, fromHex(minP, 32), fromHex(maxP, 32));
const lockSigMessage = (g, v, pre, n) => enc(TAG.LOCKSIG, g, v, pre, n);
const stampDigest = (pre, sig) => sha256(enc(TAG.SIG, pre, sig));
const ringSigMessage = (g, v, ringHash) => enc(TAG.RINGSIG, g, v, ringHash);
const roundAt = (t, c) => { if (t < c.genesis) throw new RangeError('time is before drand genesis'); return Math.floor((t - c.genesis) / c.period) + 1; };
const makeSeed = (drandRand, preCommit) => sha256(enc(TAG.SEED, drandRand, preCommit));

// ---- ring solver: exact uniform Hamiltonian cycle over allowed edges ----
function buildOk(active, bans) {
  const a = [...active].sort(), n = a.length, banned = new Set();
  for (const b of bans) { banned.add(b.minP + ':' + b.maxP); banned.add(b.maxP + ':' + b.minP); }
  const ok = a.map((x, i) => a.map((y, j) => i !== j && !banned.has(x + ':' + y)));
  return { a, n, ok };
}
function countTable({ n, ok }) {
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
function analyse(active, bans) {
  const m = buildOk(active, bans); if (m.n < LIMITS.minActive || m.n > LIMITS.maxMembers) return { ...m, H: 0, minDegree: 0, problems: ['active size ' + m.n + ' outside 5..15'] };
  const H = countTable(m)[1 * m.n + 0]; if (!(H < 2 ** 53)) throw new Error('H exceeds 2^53');
  let minDegree = Infinity; for (let i = 0; i < m.n; i++) { const out = m.ok[i].filter(Boolean).length, inn = m.ok.filter((r) => r[i]).length; minDegree = Math.min(minDegree, out, inn); }
  const problems = []; if (H < LIMITS.minH) problems.push('H=' + H + ' is below ' + LIMITS.minH); if (minDegree < LIMITS.minDegree) problems.push('minimum degree ' + minDegree + ' is below ' + LIMITS.minDegree);
  return { ...m, H, minDegree, problems };
}
const LIMIT40 = 2 ** 40;
const limitFor = (total) => Math.floor(LIMIT40 / total) * total;
/** Uniform integer in [0,total) from seed, step and rejection counter. Multiplication/addition only, no 32-bit bit operators on the 40-bit value. */
function sampleBelow(seed, step, total) {
  const limit = limitFor(total);
  for (let c = 0; ; c++) {
    const b = sha256(enc(seed, step, c)); const r = (((b[0] * 256 + b[1]) * 256 + b[2]) * 256 + b[3]) * 256 + b[4];
    if (r < limit) return r % total;
  }
}
/** Returns Map giver -> receiver (pseudonym hex). */
function solveRing(active, bans, seed) {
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
function ringHashOf(next, active, bans, seed, v) {
  const a = [...active].sort(), canon = enc(a.length, ...a.flatMap((x) => [fromHex(x, 32), fromHex(next[x], 32)]));
  return sha256(enc(TAG.RING, canon, seed, hashList(a.map((x) => fromHex(x, 32))), hashBans(bans), v, SOLVER_VERSION));
}

const DRAND = { genesis: 1692803367, period: 3 }; // drand quicknet
const DRAND_CHAIN = '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971';
const DRAND_PK = '83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a'; // pinned quicknet public key (G2)
const subtle = globalThis.crypto.subtle, EC = { name: 'ECDSA', namedCurve: 'P-256' }, SG = { name: 'ECDSA', hash: 'SHA-256' };
const rnd = (n) => toHex(globalThis.crypto.getRandomValues(new Uint8Array(n)));
async function verifySig(pkHex, msg, sigHex) { try { const k = await subtle.importKey('raw', fromHex(pkHex), EC, false, ['verify']); return await subtle.verify(SG, k, fromHex(sigHex, 64), msg); } catch { return false; } }
async function sign(priv, msg) { return toHex(new Uint8Array(await subtle.sign(SG, priv, msg))); }
const tsaMsg = (imprint, genTime) => enc('FC14-DEMO-TSA', fromHex(imprint, 32), genTime);

/** Builds a complete, internally consistent demo bundle (demo TSA key, demo beacon). Returns {bundle, keys}; keys are for tests only. */
async function makeSample({ n = 6, bans = [[0, 1], [2, 3]], dV = 1798761600, margin = 180, groupId = rnd(16) } = {}) {
  const salt = rnd(16), members = [];
  for (let i = 0; i < n; i++) {
    const sk = await subtle.generateKey(EC, true, ['sign', 'verify']), ek = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const pkSig = toHex(new Uint8Array(await subtle.exportKey('raw', sk.publicKey))), pkEnc = toHex(new Uint8Array(await subtle.exportKey('raw', ek.publicKey)));
    members.push({ P: derivePseudonym(fromHex(pkEnc), fromHex(pkSig), fromHex(salt)), pkEnc, pkSig, priv: sk.privateKey });
  }
  members.sort((a, b) => (a.P < b.P ? -1 : 1));
  const roster = members.map(({ P, pkEnc, pkSig }) => ({ P, pkEnc, pkSig })), v = 1, drandRound = roundAt(dV + margin, DRAND), signedBans = [];
  for (const [i, j] of bans) { const [x, y] = [members[i].P, members[j].P].sort(); const req = members.find((m) => m.P === x); signedBans.push({ minP: x, maxP: y, requesterP: x, sig: await sign(req.priv, banMessage(groupId, v, x, y)) }); }
  const pre = computePreCommit({ groupId, roster, bans: signedBans, v, dV, margin, drandRound }), preHex = toHex(pre);
  const tsa = await subtle.generateKey(EC, true, ['sign', 'verify']), tsaPk = toHex(new Uint8Array(await subtle.exportKey('raw', tsa.publicKey)));
  const lockSigs = {}, stamps = {}, ringSigs = {};
  let k = 0; for (const m of members) { lockSigs[m.P] = await sign(m.priv, lockSigMessage(groupId, v, pre, n)); const imprint = toHex(stampDigest(pre, fromHex(lockSigs[m.P]))), genTime = dV - 600 + 30 * k++; stamps[m.P] = { type: 'demo-tsa', imprint, genTime, sig: await sign(tsa.privateKey, tsaMsg(imprint, genTime)) }; }
  const drandRand = rnd(32), seed = makeSeed(fromHex(drandRand), pre), next = solveRing(roster.map((r) => r.P), signedBans, seed), rh = ringHashOf(next, roster.map((r) => r.P), signedBans, seed, v);
  for (const m of members) ringSigs[m.P] = { ringHash: toHex(rh), sig: await sign(m.priv, ringSigMessage(groupId, v, rh)) };
  const bundle = { format: 'frostcycle-bundle-1', demo: true, groupId, inviteSalt: salt, v, dV, margin, drandRound, drandRand, preCommit: preHex, roster, bans: signedBans, lockSigs, stamps, tsaPk, ringSigs, disputes: [], evidence: [] };
  return { bundle, keys: Object.fromEntries(members.map((m) => [m.P, m.priv])), tsaKey: tsa.privateKey, members };
}
const rebuild = async (bundle, keys, patch) => { // test helper: re-sign a modified lock so only the targeted rule fails
  const b = structuredClone(bundle); Object.assign(b, patch);
  const pre = computePreCommit(b); b.preCommit = toHex(pre); for (const m of b.roster) b.lockSigs[m.P] = await sign(keys[m.P], lockSigMessage(b.groupId, b.v, pre, b.roster.length)); return b;
};

const S = (id, title, status, detail) => ({ id, title, status, detail });
/** Offline verification. Never trusts a stored ring or ringHash: it recomputes both. status: ok | warn | bad. */
async function verifyBundle(b) {
  const C = [], add = (...a) => C.push(S(...a)); let dead = false, ring = null;
  const R = b.roster || [], n = R.length, byP = Object.fromEntries(R.map((m) => [m.P, m])), short = (p) => p.slice(0, 6);
  // 1 roster
  { const issues = []; if (n < LIMITS.minMembers || n > LIMITS.maxMembers) issues.push(`roster size ${n} is outside ${LIMITS.minMembers}..${LIMITS.maxMembers}`);
    if (b.inviteSalt) for (const m of R) if (m.P !== derivePseudonym(fromHex(m.pkEnc), fromHex(m.pkSig), fromHex(b.inviteSalt))) issues.push(`pseudonym ${short(m.P)} does not match its keys`);
    add('roster', 'Roster and pseudonyms', issues.length ? 'bad' : b.inviteSalt ? 'ok' : 'warn', issues.join('; ') || (b.inviteSalt ? `${n} members, every pseudonym derives from its keys` : 'invite salt missing: pseudonyms not re-derived')); }
  // 2 preCommit
  let pre; try { pre = computePreCommit(b); } catch (e) { pre = new Uint8Array(32); }
  add('precommit', 'Lock hash (preCommit)', toHex(pre) === b.preCommit ? 'ok' : 'bad', toHex(pre) === b.preCommit ? 'recomputed from roster, bans, deadline and drand round: matches' : 'recomputed hash differs from the stored one: roster, bans or deadline were changed');
  // 3 drand
  { let want; try { want = roundAt(b.dV + b.margin, DRAND); } catch { want = -1; } const okR = want === b.drandRound;
    if (!okR) add('drand', 'Randomness round (drand)', 'bad', `round ${b.drandRound} is not the round for D_v + margin (${want})`);
    else if (b.drandSig) {
      const lib = globalThis.FCBLS;
      if (!lib) add('drand', 'Randomness round (drand)', 'warn', 'round number matches. The bundle carries the beacon signature, but the BLS library did not load, so it was not checked.');
      else { const good = lib.verifyBeacon(b.drandRound, b.drandSig, b.drandRand, DRAND_PK);
        add('drand', 'Randomness round (drand)', good ? 'ok' : 'bad', good ? `round ${b.drandRound} carries a valid BLS signature from the pinned drand quicknet key, and the random number is the hash of that signature` : 'the beacon signature does not verify against the pinned drand key, or the random number is not the hash of the signature'); } }
    else add('drand', 'Randomness round (drand)', 'warn', 'round number matches D_v + margin. This bundle stores no beacon signature (demo beacon), so the random number is not proven to be public.'); }
  // 4 lock signatures
  { const bad = [], miss = []; for (const m of R) { const s = b.lockSigs?.[m.P]; if (!s) miss.push(short(m.P)); else if (!(await verifySig(m.pkSig, lockSigMessage(b.groupId, b.v, pre, n), s))) bad.push(short(m.P)); }
    add('locksigs', 'Lock signatures', bad.length || miss.length ? 'bad' : 'ok', bad.length || miss.length ? `${bad.length ? 'invalid signature from ' + bad.join(', ') : ''}${bad.length && miss.length ? '; ' : ''}${miss.length ? 'missing signature from ' + miss.join(', ') : ''}` : `all ${n} members signed this exact lock`); }
  // 5 bans
  { const issues = [], req = {}, inv = {}, seen = new Set();
    for (const x of b.bans || []) { const key = x.minP + x.maxP; if (seen.has(key)) issues.push('duplicate ban'); seen.add(key);
      if (!byP[x.minP] || !byP[x.maxP]) { issues.push('ban names a non-member'); continue; } if (!(x.minP < x.maxP)) issues.push('ban pair not in canonical order');
      if (x.requesterP !== x.minP && x.requesterP !== x.maxP) { issues.push(`ban ${short(x.minP)}-${short(x.maxP)} has no requester inside the pair`); continue; }
      if (!(await verifySig(byP[x.requesterP].pkSig, banMessage(b.groupId, b.v, x.minP, x.maxP), x.sig))) issues.push(`ban ${short(x.minP)}-${short(x.maxP)} has no valid signed request`);
      req[x.requesterP] = (req[x.requesterP] || 0) + 1; for (const p of [x.minP, x.maxP]) inv[p] = (inv[p] || 0) + 1; }
    for (const p of Object.keys(req)) if (req[p] > LIMITS.maxBansPerRequester) issues.push(`${short(p)} requested more than ${LIMITS.maxBansPerRequester} bans`);
    for (const p of Object.keys(inv)) if (inv[p] > n - 4) issues.push(`${short(p)} appears in more than N-4 bans`);
    add('bans', 'Off-limits pairs', issues.length ? 'bad' : 'ok', issues.join('; ') || `${(b.bans || []).length} bans, each signed by one of its two people, within the caps`); }
  // 6 H and degree
  const A = analyse(R.map((m) => m.P), b.bans || []);
  add('h', 'The draw can always be solved', A.problems.length ? 'bad' : 'ok', A.problems.join('; ') || `${A.H.toLocaleString()} possible rings (about ${Math.log2(A.H).toFixed(1)} bits), minimum ${A.minDegree} allowed givers and receivers per person`);
  // 7 timestamps
  { const bad = [], late = [], miss = []; for (const m of R) { const t = b.stamps?.[m.P], ls = b.lockSigs?.[m.P]; if (!t || !ls) { miss.push(short(m.P)); continue; }
      const imp = toHex(stampDigest(pre, fromHex(ls)));
      if (t.imprint !== imp || !(await verifySig(b.tsaPk, tsaMsg(t.imprint, t.genTime), t.sig))) bad.push(short(m.P)); else if (!(t.genTime < b.dV)) late.push(short(m.P)); }
    dead = !!(miss.length || late.length);
    add('stamps', 'Timestamps (all before the deadline)', bad.length ? 'bad' : dead ? 'warn' : 'warn', bad.length ? `token for ${bad.join(', ')} does not verify` : dead ? `DEAD version: ${[miss.length && 'no token for ' + miss.join(', '), late.length && 'token after D_v for ' + late.join(', ')].filter(Boolean).join('; ')}. No draw is valid.` : 'every signature has a token earlier than D_v. These are demo tokens: the TSA key comes from the bundle and is not pinned.'); }
  // 8 equivocation
  { const hits = []; for (const e of b.evidence || []) { const m = byP[e.P]; if (m && e.preCommit !== b.preCommit && (await verifySig(m.pkSig, lockSigMessage(b.groupId, b.v, fromHex(e.preCommit, 32), n), e.sig))) hits.push(short(e.P)); }
    add('equiv', 'One signature per lock', hits.length ? 'bad' : 'ok', hits.length ? `${hits.join(', ')} signed two different locks (equivocation)` : 'no member signed two different locks'); }
  // 9 ring replay
  if (C.some((c) => c.id !== 'stamps' && c.status === 'bad' && ['roster', 'precommit', 'locksigs', 'bans', 'h'].includes(c.id))) add('ring', 'Gift ring replay', 'warn', 'skipped: earlier checks failed, so there is no valid lock to draw from');
  else if (dead) add('ring', 'Gift ring replay', 'warn', 'skipped: the version is DEAD, so no draw counts');
  else { const act = R.map((m) => m.P), seed = makeSeed(fromHex(b.drandRand, 32), pre), next = solveRing(act, b.bans || [], seed), rh = toHex(ringHashOf(next, act, b.bans || [], seed, b.v)), issues = [], unsigned = [];
    for (const m of R) { const r = b.ringSigs?.[m.P]; if (!r) { unsigned.push(short(m.P)); continue; } if (r.ringHash !== rh) issues.push(`${short(m.P)} signed a different ring hash`); else if (!(await verifySig(m.pkSig, ringSigMessage(b.groupId, b.v, fromHex(rh, 32)), r.sig))) issues.push(`${short(m.P)} ring signature is invalid`); }
    for (const d of b.disputes || []) if (d.ringHash !== rh) issues.push(`${short(d.P)} filed a signed dispute`);
    ring = { hash: rh, next }; add('ring', 'Gift ring replay', issues.length ? 'bad' : unsigned.length ? 'warn' : 'ok', issues.join('; ') || (unsigned.length ? `ring recomputed (${rh.slice(0, 12)}…); not yet confirmed by ${unsigned.join(', ')}` : `ring recomputed from the seed (${rh.slice(0, 12)}…) and every member signed the same hash`)); }
  if (b.margin < 1800) add('profile', 'Demo profile', 'warn', 'margin under 30 minutes: demo profile, not for a real draw');
  const verdict = C.some((c) => c.status === 'bad') ? 'red' : C.some((c) => c.status === 'warn') ? 'amber' : 'green';
  return { verdict, dead, checks: C, ring };
}

/** "Check my code": what the bundle proves about one person. Takes the first characters of a pseudonym (the code shown on the result screen). */
async function checkMember(b, code) {
  const c = String(code || '').trim().toLowerCase(), R = b.roster || [], n = R.length;
  if (c.length < 4 || !/^[0-9a-f]+$/.test(c)) return { error: 'Type at least 4 characters of your code, using only 0-9 and a-f.' };
  const hits = R.filter((m) => m.P.startsWith(c));
  if (!hits.length) return { error: 'No one in this draw has that code.' };
  if (hits.length > 1) return { error: 'More than one person matches. Type more characters.' };
  const m = hits[0], L = [], add = (ok, text) => L.push({ ok, text });
  let pre; try { pre = computePreCommit(b); } catch { pre = new Uint8Array(32); }
  const lockHolds = toHex(pre) === b.preCommit, ls = b.lockSigs?.[m.P];
  const derives = !b.inviteSalt || m.P === derivePseudonym(fromHex(m.pkEnc), fromHex(m.pkSig), fromHex(b.inviteSalt));
  add(derives, derives ? 'Your code is derived from your own keys.' : 'Your code does not match your keys.');
  const sigOk = !!ls && lockHolds && await verifySig(m.pkSig, lockSigMessage(b.groupId, b.v, pre, n), ls);
  add(sigOk, sigOk ? 'You signed this exact lock: the group, the pairs and the deadline.' : !ls ? 'There is no lock signature from you.' : !lockHolds ? 'The lock was changed after the signatures were made.' : 'Your lock signature is not valid.');
  const t = b.stamps?.[m.P]; let stOk = false;
  if (t && ls) stOk = t.imprint === toHex(stampDigest(pre, fromHex(ls))) && await verifySig(b.tsaPk, tsaMsg(t.imprint, t.genTime), t.sig);
  const early = !!t && t.genTime < b.dV;
  add(stOk && early, !t ? 'There is no timestamp token for your signature, so this version is dead.' : !stOk ? 'Your timestamp token does not verify.' : early ? 'Your signature was timestamped before the deadline (demo timestamp key).' : 'Your signature was timestamped after the deadline, so this version is dead.');
  const mine = (b.bans || []).filter((x) => x.minP === m.P || x.maxP === m.P); let bansOk = true;
  for (const x of mine) { const r = byPOf(R, x.requesterP); if (!r || (x.requesterP !== x.minP && x.requesterP !== x.maxP) || !(await verifySig(r.pkSig, banMessage(b.groupId, b.v, x.minP, x.maxP), x.sig))) bansOk = false; }
  add(bansOk, mine.length ? (bansOk ? `${mine.length} off-limits pair${mine.length > 1 ? 's' : ''} involve you, each signed by one of its two people.` : 'An off-limits pair involving you has no valid signed request.') : 'No off-limits pair involves you.');
  const rs = b.ringSigs?.[m.P];
  if (!(sigOk && stOk && early && bansOk)) add(false, 'The ring was not checked because an earlier check failed.');
  else { try { const act = R.map((x) => x.P), seed = makeSeed(fromHex(b.drandRand, 32), pre), rh = toHex(ringHashOf(solveRing(act, b.bans || [], seed), act, b.bans || [], seed, b.v));
      const ok = !!rs && rs.ringHash === rh && await verifySig(m.pkSig, ringSigMessage(b.groupId, b.v, fromHex(rh, 32)), rs.sig);
      add(ok, ok ? 'You signed the same gift ring that this file reproduces from the random number.' : !rs ? 'You have not signed the ring yet.' : 'Your ring signature does not match the ring this file reproduces.'); }
    catch { add(false, 'The ring could not be reproduced from this file.'); } }
  return { code: m.P.slice(0, 6), lines: L, ok: L.every((x) => x.ok) };
}
const byPOf = (R, P) => R.find((x) => x.P === P);

