import { webcrypto } from 'node:crypto';

const subtle = webcrypto.subtle;

/** Verifies a raw 64-byte (r‖s) ECDSA P-256 / SHA-256 signature against a raw 65-byte uncompressed public key. */
export async function verifyEcdsa(pkRaw: Uint8Array, message: Uint8Array, sig: Uint8Array): Promise<boolean> {
  if (sig.length !== 64 || pkRaw.length !== 65) return false;
  try {
    const key = await subtle.importKey('raw', pkRaw, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, message);
  } catch {
    return false;
  }
}

/** True if the bytes are a valid uncompressed P-256 point usable for signature verification. */
export async function isP256SigKey(raw: Uint8Array): Promise<boolean> {
  if (raw.length !== 65 || raw[0] !== 0x04) return false;
  try {
    await subtle.importKey('raw', raw, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return true;
  } catch {
    return false;
  }
}

/** True if the bytes are a valid uncompressed P-256 point usable for ECDH. */
export async function isP256EncKey(raw: Uint8Array): Promise<boolean> {
  if (raw.length !== 65 || raw[0] !== 0x04) return false;
  try {
    await subtle.importKey('raw', raw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    return true;
  } catch {
    return false;
  }
}
