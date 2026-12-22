// Loads the same files the browser loads (site/fc-core.js and site/fc-flow.js) so the tests exercise the real code.
import fs from 'node:fs'; import vm from 'node:vm'; import { webcrypto } from 'node:crypto';
if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
export const SITE = new URL('../site/', import.meta.url);
export const read = (f) => fs.readFileSync(new URL(f, SITE), 'utf8');
vm.runInThisContext(read('fc-bls.js'));
vm.runInThisContext(read('fc-core.js') + '\n' + read('fc-flow.js') + `
;globalThis.FC = { sha256, enc, toHex, fromHex, analyse, solveRing, makeSeed, verifyBundle, checkMember, newGroup, addBan, banProblem, startLock, signLock, drawRing, groupStatus, sign, lockSigMessage, limitFor, makeSample, LIMITS, fetchBeacon, roundTime, DRAND, DRAND_PK, FCBLS: globalThis.FCBLS };`);
export const FC = globalThis.FC;
export const names = (n) => Array.from({ length: n }, (_, i) => 'P' + (i + 1));
export const flipHex = (h) => (h[0] === 'a' ? 'b' : 'a') + h.slice(1);
/** A complete draw made through the same steps as the app. pairs: [indexA, indexB] (asked by A). */
export async function makeDraw(n = 6, pairs = [[0, 1], [2, 3]]) {
  const G = await FC.newGroup(names(n));
  for (const [i, j] of pairs) await FC.addBan(G, G.members[i].P, G.members[j].P, G.members[i].P);
  const L = await FC.startLock(G); for (const m of G.members) await FC.signLock(G, L, m);
  const R = await FC.drawRing(G, L); return { G, L, R, bundle: JSON.parse(JSON.stringify(R.bundle)) };
}
