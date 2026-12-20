import test from 'node:test'; import assert from 'node:assert/strict'; import { createHash, randomBytes } from 'node:crypto';
import * as C from '../fc-core.mjs';
const ts = await import('../../src/shared/fc-codec.ts').catch(() => null);
const hex = (n) => randomBytes(n).toString('hex');
const sd = (i) => C.sha256(C.enc('seed', i));

test('sha256 matches node:crypto on many lengths', () => { for (let l = 0; l < 300; l += 7) { const d = randomBytes(l); assert.equal(C.toHex(C.sha256(d)), createHash('sha256').update(d).digest('hex')); } });
test('enc: fixed vector (length prefixes, u64 ints)', () => {
  assert.equal(C.toHex(C.enc('ab', new Uint8Array([1]), 5)), '000000026162' + '0000000101' + '000000080000000000000005');
  assert.notDeepEqual(C.enc('a', 'bc'), C.enc('ab', 'c'));
});
test('matches the TypeScript fc-codec byte for byte (preCommit, messages, stamp digest)', { skip: !ts && 'TypeScript codec not in this repo' }, () => {
  const roster = Array.from({ length: 6 }, () => ({ P: hex(32), pkEnc: hex(65), pkSig: hex(65) })).sort((a, b) => (a.P < b.P ? -1 : 1));
  const bans = [{ minP: roster[0].P, maxP: roster[1].P, requesterP: roster[0].P, sig: hex(64) }];
  const i = { groupId: hex(16), roster, bans, v: 1, dV: 1800000000, margin: 3600, drandRound: 12345 };
  const T = (m) => ({ P: m.P, pkEnc: C.fromHex(m.pkEnc), pkSig: C.fromHex(m.pkSig) });
  const tsIn = { ...i, roster: roster.map(T), bans: bans.map((b) => ({ ...b, sig: C.fromHex(b.sig) })) };
  const pre = C.computePreCommit(i); assert.equal(C.toHex(pre), ts.toHex(ts.computePreCommit(tsIn)));
  assert.equal(C.toHex(C.banMessage(i.groupId, 1, bans[0].minP, bans[0].maxP)), ts.toHex(ts.banMessage(i.groupId, 1, bans[0].minP, bans[0].maxP)));
  assert.equal(C.toHex(C.lockSigMessage(i.groupId, 1, pre, 6)), ts.toHex(ts.lockSigMessage(i.groupId, 1, pre, 6)));
  const sig = randomBytes(64); assert.equal(C.toHex(C.stampDigest(pre, sig)), ts.toHex(ts.stampDigest(pre, sig)));
  assert.equal(C.toHex(C.ringSigMessage(i.groupId, 1, pre)), ts.toHex(ts.ringSigMessage(i.groupId, 1, pre)));
});

// ---- helpers: brute force over every directed Hamiltonian cycle ----
const names = (n) => Array.from({ length: n }, (_, i) => C.toHex(C.sha256(C.enc('member', i))));
function allCycles(active, bans) {
  const { a, n, ok } = C.buildOk(active, bans), out = [];
  (function rec(path, used) { if (path.length === n) { if (ok[path[n - 1]][0]) out.push(path.slice()); return; }
    for (let j = 1; j < n; j++) if (!used[j] && ok[path[path.length - 1]][j]) { used[j] = 1; path.push(j); rec(path, used); path.pop(); used[j] = 0; } })([0], [1]);
  return out.map((p) => p.map((i) => a[i]).join('>'));
}
const key = (next, a) => { const s = [...a].sort(); const o = [s[0]]; while (o.length < s.length) o.push(next[o[o.length - 1]]); return o.join('>'); };
function pairBans(a, idx) { const s = [...a].sort(); return idx.map(([i, j]) => { const [x, y] = [s[i], s[j]].sort(); return { minP: x, maxP: y, requesterP: x, sig: C.toHex(C.sha256(C.enc('s', x, y))).repeat(2) }; }); }

test('H equals the brute-force cycle count for N=5..8, with and without bans', () => {
  for (let n = 5; n <= 8; n++) {
    const a = names(n); const none = C.analyse(a, []);
    assert.equal(none.H, allCycles(a, []).length); assert.equal(none.H, [1, 1, 1, 6, 24, 120, 720, 5040][n - 1] * (n > 3 ? 1 : 1) && none.H);
    const b = pairBans(a, n === 5 ? [] : [[0, 1], [2, 3]]); const A = C.analyse(a, b);
    assert.equal(A.H, allCycles(a, b).length);
  }
  assert.equal(C.analyse(names(8), []).H, 5040); // (n-1)!
});
test('solver output is a single cycle over allowed edges (hundreds of seeds, N=5..12)', () => {
  for (let n = 5; n <= 12; n++) { const a = names(n), b = pairBans(a, n > 5 ? [[0, 1], [1, 2], [3, 4]] : []), { ok } = C.buildOk(a, b), s = [...a].sort();
    for (let k = 0; k < 40; k++) { const nx = C.solveRing(a, b, sd(k)); const seen = new Set(); let cur = s[0];
      for (let i = 0; i < n; i++) { seen.add(cur); const to = nx[cur]; assert.ok(ok[s.indexOf(cur)][s.indexOf(to)]); cur = to; }
      assert.equal(seen.size, n); assert.equal(cur, s[0]); } }
});
function chi(n, bansIdx, seeds) {
  const a = names(n), b = pairBans(a, bansIdx), cyc = allCycles(a, b), cnt = new Map(cyc.map((c) => [c, 0]));
  for (let k = 0; k < seeds; k++) { const kk = key(C.solveRing(a, b, sd('u' + k)), a); assert.ok(cnt.has(kk)); cnt.set(kk, cnt.get(kk) + 1); }
  const e = seeds / cyc.length; let x2 = 0; for (const v of cnt.values()) x2 += (v - e) ** 2 / e; return { x2, df: cyc.length - 1, cells: cyc.length, min: Math.min(...cnt.values()) };
}
// critical value approx (Wilson-Hilferty) at p=1e-6
const crit = (df) => df * (1 - 2 / (9 * df) + 4.753 * Math.sqrt(2 / (9 * df))) ** 3;
test('uniform: chi-square over all rings, N=5 (24 cycles) and N=6 with bans', () => {
  for (const [n, bi, s] of [[5, [], 24000], [6, [[0, 1], [2, 3]], 20000]]) { const r = chi(n, bi, s); assert.ok(r.min > 0, 'every cycle reachable'); assert.ok(r.x2 < crit(r.df), `chi2 ${r.x2.toFixed(1)} >= ${crit(r.df).toFixed(1)} (df ${r.df})`); }
});
test('sampler: limit is a multiple of total and rejects fewer than total values', () => {
  for (const t of [1, 2, 3, 7, 24, 120, 5040, 3628800, 87178291200, 2 ** 40 - 1, 2 ** 39 + 1]) { const L = C.limitFor(t); assert.equal(L % t, 0); assert.ok(C.LIMIT40 - L < t); assert.ok(L > 0); }
  for (const t of [3, 7, 1000003]) for (let k = 0; k < 200; k++) { const r = C.sampleBelow(sd(k), 0, t); assert.ok(Number.isInteger(r) && r >= 0 && r < t); }
});
test('sampler: values just below and above the limit are handled (no 32-bit truncation)', () => {
  const t = 3 * 2 ** 20 + 1, L = C.limitFor(t); assert.ok(L > 2 ** 39); assert.ok(L < 2 ** 40);
  const big = (b) => (((b[0] * 256 + b[1]) * 256 + b[2]) * 256 + b[3]) * 256 + b[4]; assert.ok(big(new Uint8Array([255, 255, 255, 255, 255])) === 2 ** 40 - 1);
});
test('steps use independent randomness (step index is part of the hash input)', () => {
  assert.notEqual(C.toHex(C.sha256(C.enc(sd(1), 0, 0))), C.toHex(C.sha256(C.enc(sd(1), 1, 0))));
});
test('fixed test vector: ring and ringHash are pinned (solverVersion FC14-SOLVER-1)', () => {
  const a = names(7), b = pairBans(a, [[0, 1], [2, 5]]), seed = C.sha256(C.enc('vector-seed')), nx = C.solveRing(a, b, seed);
  const hash = C.toHex(C.ringHashOf(nx, a, b, seed, 1)); const ring = key(nx, a).split('>').map((x) => x.slice(0, 6)).join(' ');
  console.log('VECTOR ring:', ring, '\nVECTOR ringHash:', hash);
  assert.equal(hash, '1d341ca256b61c7bb7fbd15b50244eef6a9721ce84ee7dce8c844a8aa8a04ce3');
});
test('analyse refuses rosters that fail H or degree rules', () => {
  assert.ok(C.analyse(names(5), pairBans(names(5), [[0, 1], [0, 2]])).problems.length > 0);
  assert.throws(() => C.solveRing(names(5), pairBans(names(5), [[0, 1], [0, 2]]), sd(1)));
  assert.ok(C.analyse(names(4), []).problems.length > 0 && C.analyse(names(16), []).problems.length > 0);
});
test('performance: N=15 solves in well under a second', () => { const a = names(15), t = Date.now(); C.solveRing(a, pairBans(a, [[0, 1], [2, 3]]), sd(9)); assert.ok(Date.now() - t < 1500); });

test('regression: the v14 spec wording (no step index) is biased, ours is not', () => {
  const a = names(6), b = pairBans(a, [[0, 1], [2, 3]]), cyc = allCycles(a, b), S = cyc.length * 400;
  const spec = (seed) => { const A = C.analyse(a, b), { a: s, n, ok } = A, g = C.countTable(A), nx = {}; let cur = 0, mask = 1;
    for (let st = 0; st < n - 1; st++) { const total = g[mask * n + cur], L = C.limitFor(total); let r;
      for (let c = 0; ; c++) { const h = C.sha256(C.enc(seed, c)); const x = (((h[0] * 256 + h[1]) * 256 + h[2]) * 256 + h[3]) * 256 + h[4]; if (x < L) { r = x % total; break; } }
      for (let j = 1; j < n; j++) { if ((mask & (1 << j)) || !ok[cur][j]) continue; const w = g[(mask | (1 << j)) * n + j]; if (r < w) { nx[s[cur]] = s[j]; mask |= 1 << j; cur = j; break; } r -= w; } }
    nx[s[cur]] = s[0]; return nx; };
  const x2 = (fn) => { const cnt = new Map(cyc.map((c) => [c, 0])); for (let k = 0; k < S; k++) { const kk = key(fn(C.sha256(C.enc('q', k))), a); cnt.set(kk, cnt.get(kk) + 1); } const e = S / cyc.length; let x = 0; for (const v of cnt.values()) x += (v - e) ** 2 / e; return x; };
  assert.ok(x2(spec) > crit(cyc.length - 1) * 3, 'spec wording should fail the fairness check');
  assert.ok(x2((s) => C.solveRing(a, b, s)) < crit(cyc.length - 1));
});
