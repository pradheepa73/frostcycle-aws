// start.js: the five screens. All crypto and rules live in fc-core.js and fc-flow.js.
const q = (id) => document.getElementById(id);
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const SAMPLE = ['Anbu', 'Meena', 'Karthik', 'Divya', 'Rahul', 'Sneha'];
let people = [], G = null, L = null, RES = null, tick = null, cur = 1, liveMode = false, useDemo = false;
const lockOpts = () => (liveMode ? { windowSec: 90, margin: 30 } : {});

function go(n) {
  cur = n; clearInterval(tick);
  for (let i = 1; i <= 5; i++) q('s' + i).hidden = i !== n;
  [...q('steps').children].forEach((li, i) => { li.className = i + 1 === n ? 'on' : i + 1 < n ? 'done' : ''; if (i + 1 === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
  q('s' + n).querySelector('h2').focus({ preventScroll: true }); scrollTo({ top: 0 });
}
const nameOf = (P) => G.members.find((m) => m.P === P).name;

// 1. group
function renderPeople() {
  q('chips').replaceChildren(...people.map((p, i) => { const li = mk('li', '', p), b = mk('button', '', '×'); b.setAttribute('aria-label', 'Remove ' + p); b.onclick = () => { people.splice(i, 1); renderPeople(); }; li.append(b); return li; }));
  const n = people.length; q('cnt').textContent = n < FLOW.minMembers ? `${n} added. Add ${FLOW.minMembers - n} more to start.` : n > FLOW.maxMembers ? `${n} added. The limit is ${FLOW.maxMembers}.` : `${n} people in the ring.`;
  q('mk').disabled = n < FLOW.minMembers || n > FLOW.maxMembers;
}
function addPerson() {
  const v = q('nm').value.trim().replace(/\s+/g, ' '), m = q('m1'); m.textContent = '';
  if (!v) return;
  if (people.some((p) => p.toLowerCase() === v.toLowerCase())) { m.textContent = v + ' is already in the group. Use a different spelling for a second person with the same name.'; return; }
  if (people.length >= FLOW.maxMembers) { m.textContent = `The limit is ${FLOW.maxMembers} people.`; return; }
  people.push(v); q('nm').value = ''; renderPeople(); q('nm').focus();
}
q('add').onclick = addPerson; q('nm').onkeydown = (e) => { if (e.key === 'Enter') addPerson(); };
q('sample').onclick = () => { people = [...SAMPLE]; q('m1').textContent = ''; renderPeople(); };
q('mk').onclick = async () => {
  const b = q('mk'); b.disabled = true; b.textContent = 'Creating keys…';
  try { G = await newGroup(people); fillPair(); renderPairs(); go(2); } finally { b.textContent = 'Create the group'; renderPeople(); }
};

// 2. pairs
function opts(sel, skip) { sel.replaceChildren(...G.members.map((m) => { const o = mk('option', '', m.name); o.value = m.P; return o; })); }
function fillPair() { opts(q('pa')); opts(q('pb')); q('pb').selectedIndex = 1; askedBy(); q('m2').textContent = ''; }
function askedBy() { const a = q('pa').value, b = q('pb').value, s = q('pq'); s.replaceChildren(...[a, b].map((P) => { const o = mk('option', '', nameOf(P)); o.value = P; return o; })); }
q('pa').onchange = q('pb').onchange = askedBy;
q('addp').onclick = async () => {
  const m = q('m2'); m.textContent = '';
  try { await addBan(G, q('pa').value, q('pb').value, q('pq').value); renderPairs(); } catch (e) { m.textContent = e.message; }
};
function renderPairs() {
  const n = G.members.length;
  q('pairs').replaceChildren(...G.bans.map((b) => { const li = mk('li'), d = mk('div'), r = mk('button', 'sm', 'Remove'); d.append(mk('b', '', nameOf(b.minP) + ' and ' + nameOf(b.maxP)), mk('small', '', 'asked by ' + nameOf(b.requesterP))); r.onclick = () => { removeBan(G, b.minP, b.maxP); renderPairs(); }; li.append(d, r); return li; }));
  if (!G.bans.length) q('pairs').replaceChildren(mk('li', '', 'No pairs. Everyone can draw everyone else.'));
  q('limits').textContent = `Each person can ask for ${LIMITS.maxBansPerRequester} pairs and be in at most ${n - 4} pairs in a group of ${n}.`;
  const A = groupStatus(G), ok = !A.problems.length, s = q('status'), d = mk('div', 'dot'), t = mk('div'), body = mk('span', '', ok ? `${A.H.toLocaleString()} possible rings (about ${Math.log2(A.H).toFixed(1)} bits). Every person has at least ${A.minDegree} possible givers and receivers.` : A.problems.join('; '));
  t.append(mk('b', '', ok ? 'The draw can always be solved' : 'The draw cannot be made fairly'), body); s.className = 'status chk ' + (ok ? 'ok' : 'bad'); s.replaceChildren(d, t);
  q('tolock').disabled = !ok;
}
q('back2').onclick = () => { G = null; go(1); };
q('tolock').onclick = async () => { liveMode = q('live').checked; useDemo = false; q('tolock').disabled = true; try { L = await startLock(G, lockOpts()); } finally { q('tolock').disabled = false; } renderSign(); go(3); startClock(); };

// 3. lock and sign
const left = () => Math.max(0, L.dV - nowSec());
function startClock() { clearInterval(tick); paintClock(); tick = setInterval(paintClock, 500); }
function paintClock() {
  const s = left(), c = q('cd'); c.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; c.className = s === 0 ? 'out' : s < 60 ? 'low' : '';
  const done = allSigned(L), expired = s === 0 && !done;
  q('relock').hidden = !expired; q('signall').disabled = expired || done; q('todraw').disabled = !done;
  q('m3').textContent = expired ? 'The deadline passed before everyone signed. A signature stamped after the deadline would make this a dead version, so lock the group again.' : '';
  document.querySelectorAll('#signs button').forEach((b) => { b.disabled = expired || b.dataset.done === '1'; });
}
function renderSign() {
  q('lc').textContent = L.preHex.slice(0, 16) + '…' + L.preHex.slice(-8);
  q('signs').replaceChildren(...G.members.map((m) => {
    const li = mk('li'), d = mk('div'), st = mk('span', 'tag'), b = mk('button', 'sm', 'Sign');
    const paint = () => { const done = !!L.lockSigs[m.P]; st.textContent = done ? 'Signed and timestamped' : 'Not signed'; st.className = 'tag' + (done ? ' ok' : ''); b.hidden = done; b.dataset.done = done ? '1' : ''; };
    b.onclick = async () => { b.disabled = true; try { await signLock(G, L, m); } catch (e) { q('m3').textContent = e.message; } paint(); paintClock(); };
    d.append(mk('b', '', m.name), mk('code', '', m.P.slice(0, 6))); li.append(d, st, b); paint(); return li;
  }));
}
q('signall').onclick = async () => { q('signall').disabled = true; for (const m of G.members) { try { await signLock(G, L, m); } catch (e) { q('m3').textContent = e.message; break; } } renderSign(); paintClock(); };
q('relock').onclick = async () => { L = await startLock(G, lockOpts()); renderSign(); startClock(); };
q('todraw').onclick = () => {
  q('d4').textContent = liveMode
    ? `The random number comes from the public drand beacon, round ${L.drandRound}. drand publishes it ${new Date(roundTime(L.drandRound) * 1000).toLocaleTimeString()}, after the lock was made, so nobody could know it in advance and nobody can change it. The draw file carries the beacon's signature, so anyone can check it against drand's public key.`
    : `In a live draw the random number comes from the public drand beacon, round ${L.drandRound}, which is published ${FLOW.margin} seconds after the deadline. Nobody can know it when the lock is made, and nobody can change it afterwards. This demo uses a stand-in number.`;
  q('fetch').textContent = liveMode ? 'Wait for the beacon and draw' : 'Get the random number and draw';
  q('log').replaceChildren(); q('m4').textContent = ''; q('demobeacon').hidden = true; q('fetch').hidden = false; q('fetch').disabled = false; q('toresult').hidden = true; go(4);
};

// 4. draw
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pause = (ms) => new Promise((r) => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms));
function logLine(title, detail) { const li = mk('li'), d = mk('div', 'dot'), t = mk('div'); t.append(mk('b', '', title), mk('span', '', detail)); li.className = 'chk ok'; li.append(d, t); q('log').append(li); }
async function waitForBeacon() {
  const t0 = roundTime(L.drandRound); let line = null;
  for (;;) {
    const s = t0 - nowSec();
    if (s > 0) { if (!line) { logLine('Waiting for drand round ' + L.drandRound, ''); line = q('log').lastChild.querySelector('span'); } line.textContent = `${s} seconds until the round is published`; await sleep(500); continue; }
    try { return await fetchBeacon(L.drandRound); }
    catch (e) { if (e.message === 'not yet published') { await sleep(1500); continue; } throw e; }
  }
}
async function runDraw(useReal) {
  q('fetch').disabled = true; q('demobeacon').hidden = true; q('m4').textContent = ''; q('log').replaceChildren();
  try {
    let rand, sig = null;
    if (useReal) { const r = await waitForBeacon(); rand = r.drandRand; sig = r.drandSig; await pause(300); logLine('Real drand beacon received and verified', 'round ' + L.drandRound + ' from ' + r.from.replace('https://', '') + ', signature checked against the pinned drand key'); logLine('Random number', rand); }
    RES = await drawRing(G, L, rand, sig); const b = RES.bundle;
    if (!useReal) { await pause(500); logLine('Random number received (demo beacon)', b.drandRand); }
    await pause(700); logLine('Seed made from the random number and the lock', RES.seed);
    await pause(700); logLine('One ring chosen from every possible ring', `${RES.count.toLocaleString()} rings were possible, each equally likely`);
    await pause(700); logLine(`All ${G.members.length} people signed the same ring`, 'ring hash ' + RES.ringHash.slice(0, 24) + '…');
    q('fetch').hidden = true; q('toresult').hidden = false; q('toresult').focus();
  } catch (e) {
    q('m4').textContent = e.message === 'unreachable' ? 'Could not reach the drand relays. Check your internet connection and try again, or use the demo number.' : e.message;
    q('fetch').disabled = false; q('fetch').textContent = 'Try again'; q('demobeacon').hidden = !useReal;
  }
}
q('fetch').onclick = () => runDraw(liveMode && !useDemo);
q('demobeacon').onclick = () => { useDemo = true; runDraw(false); };
q('toresult').onclick = () => { renderResult(); go(5); };

// 5. result
function renderResult() {
  q('rv').replaceChildren(mk('small', '', 'Tap your name.'));
  q('who').replaceChildren(...G.members.map((m) => { const li = mk('li'), b = mk('button', '', m.name); b.setAttribute('aria-pressed', 'false'); b.onclick = () => reveal(m, b); li.append(b); return li; }));
  const s = [...G.members.map((m) => m.P)].sort(), w = q('whole'), f = document.createDocumentFragment(); let p = s[0];
  for (let i = 0; i <= s.length; i++) { f.append(mk('u', '', nameOf(p))); if (i < s.length) { f.append(mk('i', '', ' → ')); p = RES.next[p]; } }
  w.replaceChildren(f); q('whole').parentElement.open = false;
}
function reveal(m, btn) {
  const was = btn.getAttribute('aria-pressed') === 'true';
  document.querySelectorAll('#who button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  if (was) { q('rv').replaceChildren(mk('small', '', 'Tap your name.')); return; }
  btn.setAttribute('aria-pressed', 'true');
  q('rv').replaceChildren(mk('small', '', m.name + ', you give a gift to'), mk('div', 'big', nameOf(RES.next[m.P])), mk('code', '', 'your code in the draw file: ' + m.P.slice(0, 6)), mk('small', '', 'Tap your name again to hide this.'));
}
q('verify').onclick = () => { try { sessionStorage.setItem('fc-handoff', JSON.stringify(RES.bundle)); location.href = 'verifier.html'; } catch { q('verify').textContent = 'Download the file, then open it in the verifier'; } };
q('dl').onclick = () => { const a = mk('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(RES.bundle, null, 1)], { type: 'application/json' })); a.download = 'frostcycle-draw-' + RES.bundle.groupId.slice(0, 8) + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
q('again').onclick = () => { people = []; G = L = RES = null; renderPeople(); q('m1').textContent = ''; go(1); };

// snow, same as the verifier
{ const cv = q('sn'), g = cv.getContext('2d'); let W, H; const F = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.8 + .5, v: Math.random() * .0004 + .0001 }));
  const rs = () => { W = cv.width = innerWidth; H = cv.height = innerHeight; }; addEventListener('resize', rs); rs();
  (function t() { g.clearRect(0, 0, W, H); g.fillStyle = '#dff0ffaa'; for (const f of F) { f.y += f.v; if (f.y > 1) f.y = 0; g.beginPath(); g.arc(f.x * W + Math.sin(f.y * 9 + f.x * 20) * 8, f.y * H, f.r, 0, 6.3); g.fill(); } if (!matchMedia('(prefers-reduced-motion: reduce)').matches) requestAnimationFrame(t); })(); }
renderPeople(); go(1);
