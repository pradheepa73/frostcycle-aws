import { createScene } from './scene.js';
import { createJourney } from './journey.js';
import { signIn, signOut, accessToken } from './auth.js';
import { getGroup } from './api.js';

const $ = (id) => document.getElementById(id);
const say = (m) => { $('status').textContent = m; };
$('panel').classList.add('wait');
const photo = await createJourney($('photo'), { onArrive: (yes) => $('panel').classList.toggle('wait', !yes) });
if (!photo) $('panel').classList.remove('wait');
if (photo) $('scene').hidden = true;
const scene = photo ?? createScene($('scene'));
if (!scene) say('WebGL is unavailable, so the 3D scene is off. The app still works.');
$('wish').addEventListener('click', () => scene?.wish());
$('shake').addEventListener('click', () => scene?.shake());

let cfg;
fetch('/config.json', { cache: 'no-store' }).then((r) => r.json()).then((c) => (cfg = c)).catch(() => say('Preview mode: sign-in switches on after you deploy to AWS.'));

let lock = 0; // client-side backoff on top of Cognito's own throttling
$('login').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (Date.now() < lock) return say('Easy there, wait a few seconds.');
  lock = Date.now() + 3000;
  try {
    say('Signing in…');
    await signIn(cfg, $('email').value.trim(), $('pass').value, () => {
      $('totp').hidden = false; say('Enter your authenticator code, then press the button again.');
      return new Promise((res) => $('login').addEventListener('submit', () => res($('totp').value.trim()), { once: true }));
    });
    $('pass').value = '';
    $('login').hidden = true; $('group').hidden = false; $('out').hidden = false;
    say('Welcome. Paste a group id to light the ring.'); armIdle();
  } catch (err) { say(err.message); }
});
$('group').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const g = await getGroup(accessToken(), $('gid').value.trim());
    scene?.setMembers(g.memberCount, g.isMember ? 0 : -1); scene?.celebrate();
    say(`${g.memberCount} members · ${g.state}${g.isOrganizer ? ' · you organise' : ''}${g.pseudonym ? ` · you are ${g.pseudonym.slice(0, 8)}` : ''}`);
  } catch (err) { say(err.message); }
});
function lockUp(msg) {
  signOut(); clearTimeout(idle); $('gid').value = ''; $('group').hidden = true; $('out').hidden = true; $('login').hidden = false; $('totp').hidden = true; say(msg);
}
$('out').addEventListener('click', () => lockUp('Signed out.'));
// Security: auto sign-out after 10 idle minutes, and drop tokens whenever the page is closed or navigated away.
let idle;
function armIdle() { clearTimeout(idle); idle = setTimeout(() => lockUp('Signed out after 10 minutes of inactivity.'), 10 * 60 * 1000); }
['pointerdown', 'keydown'].forEach((ev) => addEventListener(ev, () => { if (!$('out').hidden) armIdle(); }));
addEventListener('pagehide', () => signOut());
