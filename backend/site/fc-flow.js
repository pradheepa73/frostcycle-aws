// fc-flow.js: the draw procedure with no DOM. Load after fc-core.js. Follows makeSample() step for step,
// so a draw made here is checked by verifyBundle() with the same rules as the offline verifier.
const FLOW = { v: 1, margin: 180, window: 600, minMembers: LIMITS.minMembers, maxMembers: LIMITS.maxMembers };
const nowSec = () => Math.floor(Date.now() / 1000);

/** Creates keys for every person. Members are sorted by pseudonym, as in the sample bundle. */
async function newGroup(names) {
  if (names.length < FLOW.minMembers || names.length > FLOW.maxMembers) throw new Error(`a group needs ${FLOW.minMembers} to ${FLOW.maxMembers} people`);
  const salt = rnd(16), groupId = rnd(16), members = [];
  for (const name of names) {
    const sk = await subtle.generateKey(EC, true, ['sign', 'verify']), ek = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const pkSig = toHex(new Uint8Array(await subtle.exportKey('raw', sk.publicKey))), pkEnc = toHex(new Uint8Array(await subtle.exportKey('raw', ek.publicKey)));
    members.push({ name, P: derivePseudonym(fromHex(pkEnc), fromHex(pkSig), fromHex(salt)), pkEnc, pkSig, priv: sk.privateKey });
  }
  members.sort((a, b) => (a.P < b.P ? -1 : 1));
  return { groupId, salt, members, bans: [] };
}

/** Returns a plain-language reason a pair cannot be added, or null. requesterP is one of the two people. */
function banProblem(G, aP, bP, requesterP) {
  const n = G.members.length;
  if (!aP || !bP || aP === bP) return 'Pick two different people.';
  if (requesterP !== aP && requesterP !== bP) return 'The person who asked must be one of the two.';
  const [x, y] = [aP, bP].sort();
  if (G.bans.some((b) => b.minP === x && b.maxP === y)) return 'That pair is already on the list.';
  const mine = G.bans.filter((b) => b.requesterP === requesterP).length;
  if (mine >= LIMITS.maxBansPerRequester) return `Each person can ask for at most ${LIMITS.maxBansPerRequester} pairs.`;
  for (const p of [x, y]) if (G.bans.filter((b) => b.minP === p || b.maxP === p).length + 1 > n - 4) return `One person can be in at most ${n - 4} pairs in a group of ${n}.`;
  const A = analyse(G.members.map((m) => m.P), [...G.bans, { minP: x, maxP: y }]);
  if (A.problems.length) return 'With this pair there would be too few possible rings, so the draw could not be made fairly.';
  return null;
}
/** Adds a pair signed by the person who asked. Throws with the same reason banProblem gives. */
async function addBan(G, aP, bP, requesterP) {
  const why = banProblem(G, aP, bP, requesterP); if (why) throw new Error(why);
  const [x, y] = [aP, bP].sort(), req = G.members.find((m) => m.P === requesterP);
  G.bans.push({ minP: x, maxP: y, requesterP, sig: await sign(req.priv, banMessage(G.groupId, FLOW.v, x, y)) });
}
const removeBan = (G, minP, maxP) => { G.bans = G.bans.filter((b) => !(b.minP === minP && b.maxP === maxP)); };
const groupStatus = (G) => analyse(G.members.map((m) => m.P), G.bans);

/** Fixes the group, the pairs and the deadline into one lock hash. Signatures are collected afterwards. */
async function startLock(G, { windowSec = FLOW.window, margin = FLOW.margin, now = nowSec() } = {}) {
  const dV = now + windowSec, roster = G.members.map(({ P, pkEnc, pkSig }) => ({ P, pkEnc, pkSig })), bans = G.bans.map((b) => ({ ...b }));
  const drandRound = roundAt(dV + margin, DRAND), pre = computePreCommit({ groupId: G.groupId, roster, bans, v: FLOW.v, dV, margin, drandRound });
  const tsa = await subtle.generateKey(EC, true, ['sign', 'verify']), tsaPk = toHex(new Uint8Array(await subtle.exportKey('raw', tsa.publicKey)));
  return { v: FLOW.v, dV, margin, drandRound, roster, bans, pre, preHex: toHex(pre), tsaKey: tsa.privateKey, tsaPk, lockSigs: {}, stamps: {} };
}
/** One person signs this exact lock and gets a timestamp token. Refuses once the deadline has passed. */
async function signLock(G, L, member, { now = nowSec() } = {}) {
  if (L.lockSigs[member.P]) return;
  if (!(now < L.dV)) throw new Error('The deadline has passed. Lock the group again to get a new one.');
  const sig = await sign(member.priv, lockSigMessage(G.groupId, L.v, L.pre, L.roster.length));
  const imprint = toHex(stampDigest(L.pre, fromHex(sig))), genTime = now;
  L.stamps[member.P] = { type: 'demo-tsa', imprint, genTime, sig: await sign(L.tsaKey, tsaMsg(imprint, genTime)) };
  L.lockSigs[member.P] = sig;
}
const allSigned = (L) => L.roster.every((m) => L.lockSigs[m.P] && L.stamps[m.P]);

/** Draws the ring from the beacon value and the lock, has every person sign its hash, and returns the full bundle. */
async function drawRing(G, L, drandRand = rnd(32), drandSig = null) {
  if (!allSigned(L)) throw new Error('Everyone must sign the lock before the draw.');
  if (drandSig) { if (!globalThis.FCBLS || !FCBLS.verifyBeacon(L.drandRound, drandSig, drandRand, DRAND_PK)) throw new Error('The beacon signature does not verify, so the draw was not made.'); }
  const act = L.roster.map((m) => m.P), seed = makeSeed(fromHex(drandRand, 32), L.pre), next = solveRing(act, L.bans, seed), rh = ringHashOf(next, act, L.bans, seed, L.v), ringSigs = {};
  for (const m of G.members) ringSigs[m.P] = { ringHash: toHex(rh), sig: await sign(m.priv, ringSigMessage(G.groupId, L.v, rh)) };
  const bundle = { format: 'frostcycle-bundle-1', demo: true, groupId: G.groupId, inviteSalt: G.salt, v: L.v, dV: L.dV, margin: L.margin, drandRound: L.drandRound, drandRand, ...(drandSig ? { drandSig } : {}), preCommit: L.preHex, roster: L.roster, bans: L.bans, lockSigs: L.lockSigs, stamps: L.stamps, tsaPk: L.tsaPk, ringSigs, disputes: [], evidence: [] };
  return { bundle, next, ringHash: toHex(rh), seed: toHex(seed), count: analyse(act, L.bans).H };
}

// ---- real drand beacon (quicknet) ----
const RELAYS = ['https://api.drand.sh', 'https://api2.drand.sh', 'https://api3.drand.sh', 'https://drand.cloudflare.com'];
const roundTime = (r) => DRAND.genesis + (r - 1) * DRAND.period;
/** Fetches one round and checks it against the pinned key. Throws 'not yet published' before the round exists, 'unreachable' when no relay answers. */
async function fetchBeacon(round, { fetchImpl = globalThis.fetch, relays = RELAYS } = {}) {
  if (!globalThis.FCBLS) throw new Error('The BLS library did not load.');
  let early = false, bad = null;
  for (const base of relays) {
    try {
      const res = await fetchImpl(`${base}/${DRAND_CHAIN}/public/${round}`);
      if (res.status === 404 || res.status === 425) { early = true; continue; }
      if (!res.ok) continue;
      const j = await res.json();
      if (j.round !== round || !FCBLS.verifyBeacon(round, j.signature, j.randomness, DRAND_PK)) { bad = base; continue; }
      return { drandRand: j.randomness, drandSig: j.signature, from: base };
    } catch { /* try the next relay */ }
  }
  if (bad) throw new Error('A relay returned a beacon that does not verify against the pinned key.');
  throw new Error(early ? 'not yet published' : 'unreachable');
}
