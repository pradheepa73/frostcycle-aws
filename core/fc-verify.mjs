import { enc, sha256, toHex, fromHex, derivePseudonym, computePreCommit, banMessage, lockSigMessage, stampDigest, ringSigMessage, roundAt, makeSeed, analyse, solveRing, ringHashOf, LIMITS } from './fc-core.mjs';
export const DRAND = { genesis: 1692803367, period: 3 }; // quicknet constants from config.ts; pin the real ones at build time
const subtle = globalThis.crypto.subtle, EC = { name: 'ECDSA', namedCurve: 'P-256' }, SG = { name: 'ECDSA', hash: 'SHA-256' };
const rnd = (n) => toHex(globalThis.crypto.getRandomValues(new Uint8Array(n)));
async function verifySig(pkHex, msg, sigHex) { try { const k = await subtle.importKey('raw', fromHex(pkHex), EC, false, ['verify']); return await subtle.verify(SG, k, fromHex(sigHex, 64), msg); } catch { return false; } }
async function sign(priv, msg) { return toHex(new Uint8Array(await subtle.sign(SG, priv, msg))); }
const tsaMsg = (imprint, genTime) => enc('FC14-DEMO-TSA', fromHex(imprint, 32), genTime);

/** Builds a complete, internally consistent demo bundle (demo TSA key, demo beacon). Returns {bundle, keys}; keys are for tests only. */
export async function makeSample({ n = 6, bans = [[0, 1], [2, 3]], dV = 1798761600, margin = 180, groupId = rnd(16) } = {}) {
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
export const rebuild = async (bundle, keys, patch) => { // test helper: re-sign a modified lock so only the targeted rule fails
  const b = structuredClone(bundle); Object.assign(b, patch);
  const pre = computePreCommit(b); b.preCommit = toHex(pre); for (const m of b.roster) b.lockSigs[m.P] = await sign(keys[m.P], lockSigMessage(b.groupId, b.v, pre, b.roster.length)); return b;
};
export { sign as signWith, tsaMsg };

const S = (id, title, status, detail) => ({ id, title, status, detail });
/** Offline verification. Never trusts a stored ring or ringHash: it recomputes both. status: ok | warn | bad. */
export async function verifyBundle(b) {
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
    add('drand', 'Randomness round (drand)', okR ? 'warn' : 'bad', okR ? 'round number matches D_v + margin. The BLS signature of the beacon is not checked in this offline build.' : `round ${b.drandRound} is not the round for D_v + margin (${want})`); }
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
