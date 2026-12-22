import { bls12_381 as bls } from '@noble/curves/bls12-381';
import { sha256 } from '@noble/hashes/sha256';
// drand quicknet (bls-unchained-g1-rfc9380): signatures on G1, key on G2, message = SHA-256(round as 8-byte big-endian), randomness = SHA-256(signature).
const DST = 'BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_';
const hex = (u) => Array.from(u, (x) => x.toString(16).padStart(2, '0')).join('');
function verifyBeacon(round, sigHex, randHex, pkHex) {
  try {
    if (!Number.isSafeInteger(round) || round < 1 || !/^[0-9a-f]{96}$/.test(sigHex) || !/^[0-9a-f]{64}$/.test(randHex) || !/^[0-9a-f]{192}$/.test(pkHex)) return false;
    const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(round));
    const ss = bls.shortSignatures;
    if (!ss.verify(sigHex, ss.hash(sha256(b), DST), pkHex)) return false;
    const sig = new Uint8Array(48); for (let i = 0; i < 48; i++) sig[i] = parseInt(sigHex.substr(i * 2, 2), 16);
    return hex(sha256(sig)) === randHex;
  } catch { return false; }
}
globalThis.FCBLS = { verifyBeacon };
