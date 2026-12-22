(() => {
const $ = (i) => document.getElementById(i);
const h = (t, a = {}, ...c) => { const e = document.createElement(t); for (const [k, v] of Object.entries(a)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v); } e.append(...c.flat().filter((x) => x != null && x !== false)); return e; };
const WORDS = 'frost snow pine ember lantern river aurora cedar maple owl fox hare wren drift glow spark cocoa mitten scarf sleigh bell holly ivy tinsel candle quilt hearth cabin ridge valley brook ice crystal north star comet moon cloud breeze thaw birch spruce fir berry cinnamon nutmeg ginger apple pear plum honey amber silver gold copper slate stone moss fern reed pond lake bay harbor'.split(' ');
const STEPS = ['Group', 'Off-limits', 'Lock', 'Draw', 'Result'];
const S = { step: 1, names: ['Asha', 'Ben', 'Chitra', 'Dev', 'Esha', 'Farid'], g: null, msg: '', who: null, revealed: false, busy: false };
const roster = () => S.g.members.map(({ P, pkEnc, pkSig }) => ({ P, pkEnc, pkSig })).sort((a, b) => (a.P < b.P ? -1 : 1));
const Ps = () => roster().map((r) => r.P);
const nm = (P) => S.g.byP[P].name;
const keyOf = (b) => b.minP + b.maxP;

async function createGroup() {
  const names = S.names.map((s) => s.trim());
  if (names.length < LIMITS.minMembers || names.length > LIMITS.maxMembers) return say(`A group needs ${LIMITS.minMembers} to ${LIMITS.maxMembers} people.`);
  if (names.some((s) => !s) || new Set(names.map((s) => s.toLowerCase())).size !== names.length) return say('Every person needs a different, non-empty name.');
  S.busy = true; say('Creating keys…'); render();
  const groupId = rnd(16), salt = rnd(16), members = [];
  for (const name of names) {
    const sk = await subtle.generateKey(EC, true, ['sign', 'verify']), ek = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const pkSig = toHex(new Uint8Array(await subtle.exportKey('raw', sk.publicKey))), pkEnc = toHex(new Uint8Array(await subtle.exportKey('raw', ek.publicKey)));
    members.push({ name, P: derivePseudonym(fromHex(pkEnc), fromHex(pkSig), fromHex(salt)), pkEnc, pkSig, priv: sk.privateKey });
  }
  const tsa = await subtle.generateKey(EC, true, ['sign', 'verify']);
  S.g = { groupId, salt, members, byP: Object.fromEntries(members.map((m) => [m.P, m])), tsa, tsaPk: toHex(new Uint8Array(await subtle.exportKey('raw', tsa.publicKey))), bans: [], v: 1, lock: null, lockSigs: {}, stamps: {}, ringSigs: {}, draw: null };
  S.busy = false; S.step = 2; say(''); render();
}
function banProblem(a, b) {
  const g = S.g, n = g.members.length, [x, y] = [a.P, b.P].sort();
  if (a === b) return 'Pick two different people.';
  if (g.bans.some((k) => k.minP === x && k.maxP === y)) return 'That pair is already off-limits.';
  if (g.bans.filter((k) => k.requesterP === a.P).length >= LIMITS.maxBansPerRequester) return `${a.name} already asked for ${LIMITS.maxBansPerRequester} pairs.`;
  const inv = (p) => g.bans.filter((k) => k.minP === p || k.maxP === p).length + 1;
  if (inv(a.P) > n - 4 || inv(b.P) > n - 4) return 'One person would be in too many off-limits pairs.';
  const t = analyse(Ps(), [...g.bans, { minP: x, maxP: y, requesterP: a.P, sig: '00'.repeat(64) }]);
  return t.problems.length ? 'That would leave the draw too tight: ' + t.problems[0] : null;
}
// Asks AWS Cedar (open source policy engine) whether this request is allowed. Falls back to the built-in checks if Cedar cannot load.
async function cedarGate(a, b) {
  const g = S.g, n = g.members.length, F = window.FrostCedar, [x, y] = [a.P, b.P].sort();
  if (!F) return { note: 'Cedar could not load in this browser, so the built-in checks were used.' };
  try { await F.ready; } catch (e) { return { note: 'Cedar could not load in this browser, so the built-in checks were used.' }; }
  const inv = (p) => g.bans.filter((k) => k.minP === p || k.maxP === p).length + 1;
  const r = F.check({ requester: a.P, groupId: g.groupId, requesterInPair: a.P === x || a.P === y, requestsUsed: g.bans.filter((k) => k.requesterP === a.P).length, maxRequests: LIMITS.maxBansPerRequester, mostInvolved: Math.max(inv(a.P), inv(b.P)), maxInvolved: n - 4 });
  if (r.allowed) return { note: `Cedar: allowed by policy "${r.policies.join(', ')}".` };
  const why = r.policies.includes('request-limit') ? `${a.name} already asked for ${LIMITS.maxBansPerRequester} pairs` : r.policies.includes('involvement-cap') ? 'one person would be in too many off-limits pairs' : 'only someone in the pair may request it';
  return { denied: `Cedar denied this request: ${why}${r.policies.length ? ` (policy "${r.policies.join(', ')}")` : ''}.` };
}
async function addBan(a, b) {
  if (a === b) return say('Pick two different people.');
  const c = await cedarGate(a, b); if (c.denied) return say(c.denied);
  const p = banProblem(a, b); if (p) return say(p);
  const g = S.g, [x, y] = [a.P, b.P].sort();
  g.bans.push({ minP: x, maxP: y, requesterP: a.P, sig: await sign(a.priv, banMessage(g.groupId, g.v, x, y)) }); S.cedarNote = c.note; say(''); render();
}
function freeze() {
  const g = S.g, dV = Math.floor(Date.now() / 1000) + 900, margin = 180, drandRound = roundAt(dV + margin, DRAND), r = roster();
  const pre = computePreCommit({ groupId: g.groupId, roster: r, bans: g.bans, v: g.v, dV, margin, drandRound });
  g.lock = { dV, margin, drandRound, pre, preHex: toHex(pre), words: [...pre.slice(0, 6)].map((b) => WORDS[b % WORDS.length]).join(' ') };
  S.headcount = ''; S.step = 3; say(''); render();
}
async function signLock(m) {
  const g = S.g, L = g.lock, now = Math.floor(Date.now() / 1000);
  if (L.dV - now < 60) return say('The deadline is under a minute away, so this version is dead. Start a new group.');
  if (g.lockSigs[m.P]) return;
  const sig = await sign(m.priv, lockSigMessage(g.groupId, g.v, L.pre, g.members.length)), imprint = toHex(stampDigest(L.pre, fromHex(sig))), genTime = Math.floor(Date.now() / 1000);
  g.lockSigs[m.P] = sig; g.stamps[m.P] = { type: 'demo-tsa', imprint, genTime, sig: await sign(g.tsa.privateKey, tsaMsg(imprint, genTime)) }; say(''); render();
}
async function runDraw() {
  const g = S.g; S.busy = true; say('Fetching the randomness round and solving the ring…'); render();
  await new Promise((r) => setTimeout(r, 700));
  const drandRand = rnd(32), seed = makeSeed(fromHex(drandRand), g.lock.pre), act = Ps(), next = solveRing(act, g.bans, seed), rh = ringHashOf(next, act, g.bans, seed, g.v);
  for (const m of g.members) g.ringSigs[m.P] = { ringHash: toHex(rh), sig: await sign(m.priv, ringSigMessage(g.groupId, g.v, rh)) };
  g.draw = { drandRand, next, rh: toHex(rh), A: analyse(act, g.bans) }; S.busy = false; S.step = 5; S.who = null; S.revealed = false; say(''); render();
}
function bundle() {
  const g = S.g, L = g.lock;
  return { format: 'frostcycle-bundle-1', demo: true, groupId: g.groupId, inviteSalt: g.salt, v: g.v, dV: L.dV, margin: L.margin, drandRound: L.drandRound, drandRand: g.draw.drandRand, preCommit: L.preHex, roster: roster(), bans: g.bans, lockSigs: g.lockSigs, stamps: g.stamps, tsaPk: g.tsaPk, ringSigs: g.ringSigs, disputes: [], evidence: [] };
}
function say(m) { S.msg = m; const e = $('msg'); if (e) e.textContent = m; }
const msg = () => h('div', { class: 'err', id: 'msg', role: 'status', 'aria-live': 'polite' }, S.msg);

// ------------------------------------------------------------------ screens
function vGroup() {
  const n = S.names.length;
  return h('section', { class: 'glass' }, h('h2', { class: 't' }, 'Who is in the draw?'), h('p', { class: 'lead' }, `Between ${LIMITS.minMembers} and ${LIMITS.maxMembers} people. Names stay on this device.`),
    h('div', { class: 'names' }, S.names.map((s, i) => h('div', { class: 'nrow' }, h('input', { type: 'text', value: s, maxlength: 24, 'aria-label': 'Name ' + (i + 1), oninput: (e) => { S.names[i] = e.target.value; } }),
      h('button', { 'aria-label': 'Remove ' + (s || 'person'), disabled: n <= LIMITS.minMembers, onclick: () => { S.names.splice(i, 1); render(); } }, '✕')))),
    h('div', { class: 'line' }, h('button', { disabled: n >= LIMITS.maxMembers, onclick: () => { S.names.push(''); render(); } }, '+ Add person'), h('button', { class: 'go', disabled: S.busy, onclick: createGroup }, S.busy ? 'Creating keys…' : 'Create the group')), msg());
}
function vBans() {
  const g = S.g, A = analyse(Ps(), g.bans), opts = () => g.members.map((m) => h('option', { value: m.P }, m.name));
  const a = h('select', { id: 'ba', 'aria-label': 'Who is asking' }, opts()), b = h('select', { id: 'bb', 'aria-label': 'Who they cannot be paired with' }, opts()); b.selectedIndex = 1;
  return h('section', { class: 'glass' }, h('h2', { class: 't' }, 'Off-limits pairs'), h('p', { class: 'lead' }, 'Partners, flatmates, anyone who should not draw each other. Each pair needs a signed request from one of the two people, up to 2 requests each. Nobody else can add one.'),
    h('div', { class: 'line' }, a, h('span', {}, 'cannot give to or receive from'), b, h('button', { onclick: () => addBan(S.g.byP[a.value], S.g.byP[b.value]) }, 'Add pair')),
    msg(),
    h('div', {}, g.bans.length ? g.bans.map((k) => h('div', { class: 'ban' }, h('span', {}, `${nm(k.minP)} ↔ ${nm(k.maxP)}  `, h('small', {}, `(asked by ${nm(k.requesterP)}, signed)`)), h('button', { onclick: () => { g.bans.splice(g.bans.indexOf(k), 1); render(); } }, 'Remove'))) : h('p', { class: 'hint' }, 'No pairs yet. That is fine.')),
    h('div', { class: 'stats' }, h('div', { class: 'stat' }, h('b', {}, A.H.toLocaleString()), h('small', {}, 'possible rings')), h('div', { class: 'stat' }, h('b', {}, Math.log2(A.H).toFixed(1) + ' bits'), h('small', {}, 'anonymity budget')), h('div', { class: 'stat' }, h('b', {}, String(A.minDegree)), h('small', {}, 'fewest options per person'))),
    h('p', { class: 'hint' }, S.cedarNote || 'Every request is checked by AWS Cedar policies (policy/frostcycle.cedar).'), h('button', { class: 'go', disabled: A.problems.length > 0, onclick: freeze }, 'Lock the group →'), h('p', { class: 'hint' }, 'Off-limits pairs are frozen at the lock. After that nobody can add or change one.'));
}
function vLock() {
  const g = S.g, L = g.lock, n = g.members.length, ok = String(S.headcount).trim() === String(n), signed = Object.keys(g.lockSigs).length, mins = Math.max(0, Math.round((L.dV - Date.now() / 1000) / 60));
  const input = h('input', { type: 'text', inputmode: 'numeric', value: S.headcount, maxlength: 2, 'aria-label': 'Headcount', placeholder: 'type the number', style: false, oninput: (e) => { S.headcount = e.target.value; const okNow = e.target.value.trim() === String(n); document.querySelectorAll('[data-sign]').forEach((bt) => { bt.disabled = !okNow || bt.dataset.done === '1'; }); } });
  input.className = 'short';
  return h('section', { class: 'glass' }, h('h2', { class: 't' }, 'Lock and sign'), h('p', { class: 'lead' }, `Everyone signs the same lock: the ${n} people, the ${g.bans.length} off-limits pairs, the deadline and the future randomness round. Each signature is timestamped before the deadline (${mins} min left).`),
    h('p', { class: 'hint' }, 'Safety string: everyone should see these same six words.'), h('div', { class: 'words' }, L.words),
    h('div', { class: 'line' }, h('span', {}, `How many people are in this draw? Count them outside the app, then type that number in the box to unlock Sign:`), input),
    h('div', {}, g.members.map((m) => { const done = !!g.lockSigs[m.P]; return h('div', { class: 'mem' }, h('span', {}, m.name, ' ', h('span', { class: 'pill' + (done ? ' ok' : '') }, done ? 'signed + timestamped' : 'waiting')), h('button', { 'data-sign': 1, 'data-done': done ? 1 : 0, disabled: !ok || done, onclick: () => signLock(m) }, done ? 'Signed' : 'Sign')); })),
    msg(), h('div', { class: 'line' }, h('button', { 'data-sign': 1, 'data-done': signed === n ? 1 : 0, disabled: !ok || signed === n, onclick: async () => { for (const m of g.members) await signLock(m); } }, 'Sign for everyone (demo shortcut)'), h('button', { class: 'go', disabled: signed < n, onclick: () => { S.step = 4; say(''); render(); } }, 'Everyone signed →')));
}
function vDraw() {
  const g = S.g, L = g.lock;
  return h('section', { class: 'glass' }, h('h2', { class: 't' }, 'The draw'), h('p', { class: 'lead' }, `The ring is seeded by a public randomness beacon (drand round ${L.drandRound}) that nobody can pick, mixed with the lock hash. The organizer and the server never see a ring they could change.`),
    h('div', { class: 'stats' }, h('div', { class: 'stat' }, h('b', {}, `${g.members.length} / ${g.members.length}`), h('small', {}, 'signed and timestamped')), h('div', { class: 'stat' }, h('b', {}, String(L.drandRound)), h('small', {}, 'randomness round'))),
    h('p', { class: 'hint' }, 'Demo mode: the beacon is simulated here. The live version fetches the real drand value and checks its signature.'), msg(), h('button', { class: 'go', disabled: S.busy, onclick: runDraw }, S.busy ? 'Drawing…' : 'Draw the ring'));
}
function vResult() {
  const g = S.g, D = g.draw, me = S.who && g.byP[S.who], to = me && D.next[me.P];
  return h('div', {}, h('section', { class: 'glass' }, h('h2', { class: 't' }, 'Your result'), h('p', { class: 'lead' }, 'Everyone gives to exactly one person, and the whole group forms a single loop, so nobody is swapped in a pair. Pick who you are:'),
    h('div', { class: 'who' }, g.members.map((m) => h('button', { class: S.who === m.P ? 'on' : '', onclick: () => { S.who = m.P; S.revealed = false; render(); } }, m.name))),
    me ? h('div', { class: 'reveal' }, S.revealed ? h('div', {}, h('p', { class: 'hint' }, me.name + ', you are the gift-giver for'), h('div', { class: 'big' }, nm(to))) : h('button', { class: 'go', onclick: () => { S.revealed = true; render(); } }, `Reveal ${me.name}'s person`)) : h('p', { class: 'hint' }, 'Only the person you pick is shown. Keep it secret!')),
    h('section', { class: 'glass' }, h('h2', { class: 't' }, 'What the server can see'), h('p', { class: 'lead' }, 'Only pseudonyms, public keys and signatures. No names, no emails.'),
      h('div', { class: 'mono' }, g.members.map((m) => h('div', {}, m.P.slice(0, 8) + ' → ' + D.next[m.P].slice(0, 8)))),
      h('p', { class: 'hint' }, `Ring hash ${D.rh.slice(0, 16)}… · ${D.A.H.toLocaleString()} possible rings · every member signed this same hash.`),
      h('div', { class: 'line' }, h('button', { class: 'go', onclick: () => { localStorage.setItem('fc-bundle', JSON.stringify(bundle())); window.open('verifier.html#session', '_blank'); } }, 'Verify this draw'), h('button', { onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(bundle(), null, 1)], { type: 'application/json' })), download: 'frostcycle-bundle.json' }); a.click(); } }, 'Download bundle'), h('button', { onclick: () => { S.g = null; S.step = 1; S.who = null; render(); } }, 'Start over'))));
}
function render() {
  $('steps').replaceChildren(...STEPS.map((s, i) => h('span', { class: 'step' + (S.step === i + 1 ? ' on' : S.step > i + 1 ? ' done' : '') }, `${i + 1}. ${s}`)));
  $('view').replaceChildren([vGroup, vBans, vLock, vDraw, vResult][S.step - 1]());
}
render();
})();
