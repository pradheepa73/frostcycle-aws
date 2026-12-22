import { test, describe } from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import { createHash } from 'node:crypto';
import { FC, read, names, flipHex, makeDraw } from './helpers.mjs';

describe('codec and hashes (fixed vectors)', () => {
  test('SHA-256 of "abc" is the published vector', () => assert.equal(FC.toHex(FC.sha256(new TextEncoder().encode('abc'))), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'));
  test('SHA-256 matches Node at the padding edges', () => { for (const l of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000]) { const b = Buffer.alloc(l, l & 255); assert.equal(FC.toHex(FC.sha256(new Uint8Array(b))), createHash('sha256').update(b).digest('hex'), 'length ' + l); } });
  test('enc("ab", 1) is length-prefixed, integers are 8 bytes', () => assert.equal(FC.toHex(FC.enc('ab', 1)), '00000002616200000008' + '0000000000000001'));
  test('enc has no concatenation ambiguity', () => assert.notEqual(FC.toHex(FC.enc('ab', 'c')), FC.toHex(FC.enc('a', 'bc'))));
  test('fc-core.js is exactly the core of verifier.js', () => { const v = read('verifier.js'), c = read('fc-core.js'); assert.equal(c.slice(c.indexOf('\n') + 1), v.slice(0, v.indexOf('const signWith = sign;'))); });
});

describe('solver', () => {
  const ids = (n) => Array.from({ length: n }, (_, i) => (i + 10).toString(16).padStart(2, '0').repeat(32));
  const brute = (n, banned) => { let c = 0; const used = Array(n).fill(false); used[0] = true; const ok = (i, j) => i !== j && !banned.has(i + ',' + j) && !banned.has(j + ',' + i);
    (function rec(cur, k) { if (k === n) { if (ok(cur, 0)) c++; return; } for (let j = 1; j < n; j++) if (!used[j] && ok(cur, j)) { used[j] = true; rec(j, k + 1); used[j] = false; } })(0, 1); return c; };
  for (const n of [5, 6, 7, 8]) test(`ring count equals brute force, n=${n} with bans`, () => {
    const P = ids(n), pairs = [[0, 1], [2, 3]], A = FC.analyse(P, pairs.map(([a, b]) => ({ minP: P[a], maxP: P[b] })));
    assert.equal(A.H, brute(n, new Set(pairs.map(([a, b]) => a + ',' + b)))); });
  const fair = (n, pairs, trials) => { const P = ids(n), bn = pairs.map(([a, b]) => ({ minP: P[a], maxP: P[b] })), H = FC.analyse(P, bn).H, cnt = new Map();
    for (let i = 0; i < trials; i++) { const nx = FC.solveRing(P, bn, FC.sha256(FC.enc('fair', i))); let p = P[0]; const seen = new Set();
      for (let k = 0; k < n; k++) { seen.add(p); assert.ok(!bn.some((b) => (b.minP === p && b.maxP === nx[p]) || (b.maxP === p && b.minP === nx[p])), 'banned edge used'); p = nx[p]; }
      assert.ok(seen.size === n && p === P[0], 'not a single cycle'); const key = P.map((x) => nx[x]).join(''); cnt.set(key, (cnt.get(key) || 0) + 1); }
    const e = trials / H; let chi = 0; for (const v of cnt.values()) chi += (v - e) ** 2 / e; chi += (H - cnt.size) * e; return { H, seen: cnt.size, chi, df: H - 1 }; };
  for (const [n, pairs] of [[5, []], [6, [[0, 1], [2, 3]]]]) test(`every ring is reachable and the spread is even, n=${n}`, () => { const r = fair(n, pairs, 12000); assert.equal(r.seen, r.H); assert.ok(Math.abs(r.chi - r.df) < 5 * Math.sqrt(2 * r.df), `chi2 ${r.chi} df ${r.df}`); });
  test('rejection-sampling limit is a multiple of the total', () => { for (const t of [3, 12, 48, 1000, 99991]) { const l = FC.limitFor(t); assert.equal(l % t, 0); assert.ok(2 ** 40 - l < t); } });
});

describe('the app flow produces draws the verifier accepts', () => {
  for (const [n, pairs] of [[6, []], [6, [[0, 1], [2, 3]]], [8, [[0, 1], [0, 2], [3, 4], [5, 6]]], [15, [[0, 1], [1, 2], [3, 4], [5, 6], [7, 8], [9, 10]]]])
    test(`n=${n}, ${pairs.length} pairs: no failed check, ring replays to the same hash`, async () => {
      const { R, bundle } = await makeDraw(n, pairs), v = await FC.verifyBundle(bundle);
      assert.deepEqual(v.checks.filter((c) => c.status === 'bad'), []); assert.equal(v.verdict, 'amber'); assert.equal(v.ring.hash, R.ringHash); assert.equal(v.checks.find((c) => c.id === 'ring').status, 'ok'); });
  test('the bundle survives a JSON round trip', async () => { const { bundle } = await makeDraw(); assert.equal((await FC.verifyBundle(JSON.parse(JSON.stringify(bundle)))).verdict, 'amber'); });
  test('pair rules: self, duplicate, third request, over-involvement', async () => {
    const G = await FC.newGroup(names(6)), P = G.members.map((m) => m.P);
    assert.ok(FC.banProblem(G, P[0], P[0], P[0])); await FC.addBan(G, P[0], P[1], P[0]); assert.match(FC.banProblem(G, P[1], P[0], P[1]), /already/);
    await FC.addBan(G, P[0], P[2], P[0]); assert.match(FC.banProblem(G, P[0], P[3], P[0]), /at most 2/); assert.match(FC.banProblem(G, P[4], P[0], P[4]), /at most 2 pairs/); });
  test('every pair set the app accepts stays solvable', async () => { const G = await FC.newGroup(names(6)), P = G.members.map((m) => m.P);
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) if (!FC.banProblem(G, P[i], P[j], P[i])) await FC.addBan(G, P[i], P[j], P[i]); assert.deepEqual(FC.groupStatus(G).problems, []); });
  test('signing at or after the deadline is refused; no draw before everyone signs', async () => {
    const G = await FC.newGroup(names(6)), L = await FC.startLock(G, { now: 1800000000 });
    await assert.rejects(FC.signLock(G, L, G.members[0], { now: L.dV }), /deadline/); await assert.rejects(FC.drawRing(G, L), /sign/); });
});

describe('attacks turn the verdict red', () => {
  const cases = {
    'a missing lock signature': (b) => { delete b.lockSigs[b.roster[0].P]; },
    "someone else's lock signature pasted in": (b) => { b.lockSigs[b.roster[0].P] = b.lockSigs[b.roster[1].P]; },
    'a flipped lock signature': (b) => { b.lockSigs[b.roster[0].P] = flipHex(b.lockSigs[b.roster[0].P]); },
    'a ban with a forged request': (b) => { const [x, y] = [b.roster[4].P, b.roster[5].P].sort(); b.bans.push({ minP: x, maxP: y, requesterP: x, sig: b.bans[0].sig }); },
    'a ban whose requester is outside the pair': (b) => { b.bans[0].requesterP = b.roster[5].P; },
    'a flipped ring hash': (b) => { const r = b.ringSigs[b.roster[1].P]; r.ringHash = flipHex(r.ringHash); },
    'rigged randomness': (b) => { b.drandRand = flipHex(b.drandRand); },
    'a moved deadline': (b) => { b.dV += 5; },
    'a removed member': (b) => { b.roster.pop(); },
    'a forged later timestamp': (b) => { b.stamps[b.roster[0].P].genTime = b.dV + 1; },
    'a signed dispute': (b) => { b.disputes.push({ P: b.roster[0].P, ringHash: '00'.repeat(32) }); },
    'a swapped timestamp key': (b, other) => { b.tsaPk = other.tsaPk; },
  };
  for (const [name, f] of Object.entries(cases)) test(name, async () => { const { bundle } = await makeDraw(), other = (await makeDraw()).bundle; f(bundle, other); assert.equal((await FC.verifyBundle(bundle)).verdict, 'red'); });
  test('one key signing two locks (equivocation)', async () => { const { G, bundle } = await makeDraw(), k = G.members[2], o = FC.toHex(FC.sha256(FC.enc('other lock')));
    bundle.evidence.push({ P: k.P, preCommit: o, sig: await FC.sign(k.priv, FC.lockSigMessage(bundle.groupId, bundle.v, FC.fromHex(o), bundle.roster.length)) });
    const v = await FC.verifyBundle(bundle); assert.equal(v.verdict, 'red'); assert.equal(v.checks.find((c) => c.id === 'equiv').status, 'bad'); });
  test('a missing timestamp token makes a DEAD version, never green', async () => { const { bundle } = await makeDraw(); delete bundle.stamps[bundle.roster[0].P]; const v = await FC.verifyBundle(bundle); assert.ok(v.dead); assert.notEqual(v.verdict, 'green'); });
  test('known limit: a bundle with its own timestamp key is amber, not green', async () => assert.equal((await FC.verifyBundle((await makeDraw()).bundle)).verdict, 'amber'));
});

describe('frozen sample bundle', () => {
  const sample = () => JSON.parse(read('../site/sample-bundle.json'));
  test('verifies amber with the ring pinned, so a solver change is caught', async () => { const v = await FC.verifyBundle(sample());
    assert.equal(v.verdict, 'amber'); assert.equal(v.ring.hash, '5639adda9a714721ebfe542176ccc0db32b0b0f074c27baa7746a38e415bdc99'); });
});

describe('check my code', () => {
  test('a clean draw checks out for every member', async () => { const { bundle } = await makeDraw(); for (const m of bundle.roster) { const r = await FC.checkMember(bundle, m.P.slice(0, 8)); assert.ok(r.ok, JSON.stringify(r.lines.filter((l) => !l.ok))); assert.equal(r.lines.length, 5); } });
  test('rejects short, non-hex and unknown codes', async () => { const { bundle } = await makeDraw(); for (const c of ['ab', 'zzzzzz', '']) assert.ok((await FC.checkMember(bundle, c)).error); assert.match((await FC.checkMember(bundle, '000000')).error ?? '', /No one|more than one|Type/i); });
  test("flags a tampered lock signature for that person only", async () => { const { bundle } = await makeDraw(), P = bundle.roster[0].P; bundle.lockSigs[P] = flipHex(bundle.lockSigs[P]);
    assert.equal((await FC.checkMember(bundle, P.slice(0, 8))).ok, false); });
  test('flags a missing timestamp for that person', async () => { const { bundle } = await makeDraw(), P = bundle.roster[1].P; delete bundle.stamps[P]; assert.equal((await FC.checkMember(bundle, P.slice(0, 8))).ok, false); });
  test('says when someone has not signed the ring yet', async () => { const { bundle } = await makeDraw(), P = bundle.roster[1].P; delete bundle.ringSigs[P]; const r = await FC.checkMember(bundle, P.slice(0, 8)); assert.equal(r.ok, false); assert.match(r.lines.at(-1).text, /not signed the ring/); });
});

// Real beacons published by the drand quicknet chain (public data, fetched from api.drand.sh / drand.cloudflare.com).
const BEACONS = [
  { round: 1000, signature: 'b44679b9a59af2ec876b1a6b1ad52ea9b1615fc3982b19576350f93447cb1125e342b73a8dd2bacbe47e4b6b63ed5e39', randomness: 'fe290beca10872ef2fb164d2aa4442de4566183ec51c56ff3cd603d930e54fdd' },
  { round: 28287623, signature: 'b8373db37b68d4ffa9695374602425cfb53d4e42da014d9694489a7482ee7f729503647cad14a0036a5d6a3848ec2723', randomness: 'd13ab911ffaadb51e5b6b032363b53a1573b23e10a167dbb22675316874fc7dc' },
  { round: 28978829, signature: 'ae0d3cf68ae16945f741a138b8bddab0c212b664aa9e547e1593c0587d59f432f9293b002fa984009374cf71c6067d85', randomness: '5cce7f3bde68d41380dfa4dd0bd345b15857d1a37bd340c34f10db65cbc777bc' },
];
const asJson = (j, status = 200) => ({ ok: status === 200, status, json: async () => j });

describe('real drand beacon', () => {
  for (const b of BEACONS) {
    test(`real round ${b.round} verifies against the pinned key`, () => assert.equal(FC.FCBLS.verifyBeacon(b.round, b.signature, b.randomness, FC.DRAND_PK), true));
    test(`round ${b.round} is rejected for another round, a flipped signature or a different random number`, () => {
      assert.equal(FC.FCBLS.verifyBeacon(b.round + 1, b.signature, b.randomness, FC.DRAND_PK), false);
      assert.equal(FC.FCBLS.verifyBeacon(b.round, flipHex(b.signature), b.randomness, FC.DRAND_PK), false);
      assert.equal(FC.FCBLS.verifyBeacon(b.round, b.signature, flipHex(b.randomness), FC.DRAND_PK), false); });
  }
  test('garbage input returns false instead of throwing', () => { for (const x of [[0, 'zz', 'zz'], [5, '', ''], [NaN, 'a'.repeat(96), 'b'.repeat(64)]]) assert.equal(FC.FCBLS.verifyBeacon(x[0], x[1], x[2], FC.DRAND_PK), false); });

  // A whole draw that uses the real round 28978829, checked by the verifier.
  const real = BEACONS[2];
  async function realDraw() {
    const G = await FC.newGroup(names(6)); for (const [i, j] of [[0, 1], [2, 3]]) await FC.addBan(G, G.members[i].P, G.members[j].P, G.members[i].P);
    const target = FC.roundTime(real.round), now = target - 90 - 30, L = await FC.startLock(G, { now, windowSec: 90, margin: 30 });
    assert.equal(L.drandRound, real.round);
    for (const m of G.members) await FC.signLock(G, L, m, { now: now + 5 });
    const R = await FC.drawRing(G, L, real.randomness, real.signature); return { G, L, R, bundle: JSON.parse(JSON.stringify(R.bundle)) };
  }
  test('a draw made from the real beacon: the drand check is green and nothing fails', async () => {
    const { bundle } = await realDraw(), v = await FC.verifyBundle(bundle), d = v.checks.find((c) => c.id === 'drand');
    assert.equal(d.status, 'ok'); assert.deepEqual(v.checks.filter((c) => c.status === 'bad'), []); assert.equal(v.checks.find((c) => c.id === 'ring').status, 'ok'); });
  test('the same draw with the beacon signature flipped is red', async () => { const { bundle } = await realDraw(); bundle.drandSig = flipHex(bundle.drandSig); assert.equal((await FC.verifyBundle(bundle)).verdict, 'red'); });
  test('swapping the random number for a chosen one is red even if the seed is recomputed by the attacker', async () => { const { bundle } = await realDraw(); bundle.drandRand = flipHex(bundle.drandRand); const v = await FC.verifyBundle(bundle); assert.equal(v.checks.find((c) => c.id === 'drand').status, 'bad'); assert.equal(v.verdict, 'red'); });
  test('the draw refuses a beacon that does not verify', async () => { const G = await FC.newGroup(names(6)), L = await FC.startLock(G, { now: FC.roundTime(real.round) - 120, windowSec: 90, margin: 30 });
    for (const m of G.members) await FC.signLock(G, L, m, { now: FC.roundTime(real.round) - 115 }); await assert.rejects(FC.drawRing(G, L, flipHex(real.randomness), real.signature), /does not verify/); });
  test('a beacon signature the verifier cannot check (no BLS library) is amber, not green or red', async () => {
    const { bundle } = await realDraw(), lib = globalThis.FCBLS; try { globalThis.FCBLS = undefined; const d = (await FC.verifyBundle(bundle)).checks.find((c) => c.id === 'drand'); assert.equal(d.status, 'warn'); } finally { globalThis.FCBLS = lib; } });
  test('a demo bundle with no beacon signature stays amber and says so', async () => { const d = (await FC.verifyBundle((await makeDraw()).bundle)).checks.find((c) => c.id === 'drand'); assert.equal(d.status, 'warn'); assert.match(d.detail, /no beacon signature/); });

  describe('fetching from the relays', () => {
    const url = (b) => new RegExp(`/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971/public/${b.round}$`);
    test('returns a verified beacon', async () => { const b = BEACONS[0], seen = []; const r = await FC.fetchBeacon(b.round, { relays: ['https://r1'], fetchImpl: async (u) => { seen.push(u); return asJson(b); } });
      assert.equal(r.drandRand, b.randomness); assert.match(seen[0], url(b)); });
    test('falls through a failing relay to the next one', async () => { const b = BEACONS[1]; let n = 0; const r = await FC.fetchBeacon(b.round, { relays: ['https://down', 'https://up'], fetchImpl: async (u) => { n++; if (u.includes('down')) throw new Error('net'); return asJson(b); } }); assert.equal(r.from, 'https://up'); assert.equal(n, 2); });
    test('says "not yet published" before the round exists', async () => { await assert.rejects(FC.fetchBeacon(5, { relays: ['https://r1', 'https://r2'], fetchImpl: async () => asJson({}, 404) }), /not yet published/); });
    test('says "unreachable" when no relay answers', async () => { await assert.rejects(FC.fetchBeacon(5, { relays: ['https://r1'], fetchImpl: async () => { throw new Error('offline'); } }), /unreachable/); });
    test('rejects a relay that serves a forged beacon', async () => { const b = BEACONS[0]; await assert.rejects(FC.fetchBeacon(b.round, { relays: ['https://evil'], fetchImpl: async () => asJson({ ...b, randomness: flipHex(b.randomness) }) }), /does not verify/); });
    test('rejects a relay that serves a different round', async () => { const b = BEACONS[0]; await assert.rejects(FC.fetchBeacon(b.round, { relays: ['https://evil'], fetchImpl: async () => asJson(BEACONS[1]) }), /does not verify/); });
  });
});
