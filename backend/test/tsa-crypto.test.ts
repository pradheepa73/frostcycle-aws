import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isP256EncKey, isP256SigKey, verifyEcdsa } from '../src/shared/crypto';
import { enc, lockSigMessage } from '../src/shared/fc-codec';
import { buildTimestampReq, parseTimestampResp, containsBytes } from '../src/shared/tsa';

describe('RFC 3161 request', () => {
  const digest = new Uint8Array(32).map((_, i) => i);
  it('is 69 bytes of well-formed DER with a positive nonce', () => {
    const req = buildTimestampReq(digest, new Uint8Array(8).fill(0xff));
    expect(req.length).toBe(69);
    expect([...req.slice(0, 7)]).toEqual([0x30, 0x43, 0x02, 0x01, 0x01, 0x30, 0x31]);
    expect(containsBytes(req, digest)).toBe(true);
    expect(req[req.length - 13]! & 0x80).toBe(0); // first nonce byte (before 8 nonce bytes + 01 01 ff)
  });
  it('rejects bad digest and nonce sizes', () => {
    expect(() => buildTimestampReq(new Uint8Array(31))).toThrow();
    expect(() => buildTimestampReq(digest, new Uint8Array(7))).toThrow();
  });
});

describe('RFC 3161 response parsing', () => {
  const resp = (status: number, token: boolean) => {
    const info = [0x30, 0x03, 0x02, 0x01, status];
    const tok = token ? [0x30, 0x02, 0x05, 0x00] : [];
    const body = [...info, ...tok];
    return Uint8Array.from([0x30, body.length, ...body]);
  };
  it('reads granted status and token presence', () => {
    expect(parseTimestampResp(resp(0, true))).toEqual({ status: 0, hasToken: true });
    expect(parseTimestampResp(resp(2, false))).toEqual({ status: 2, hasToken: false });
  });
  it('rejects garbage', () => {
    expect(() => parseTimestampResp(Uint8Array.from([1, 2, 3]))).toThrow();
    expect(() => parseTimestampResp(Uint8Array.from([0x30, 0x10, 0x30]))).toThrow();
  });
});

describe('ECDSA P-256 (WebCrypto raw r‖s format)', () => {
  it('verifies a lock signature and rejects tampering', async () => {
    const kp = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pk = new Uint8Array(await webcrypto.subtle.exportKey('raw', kp.publicKey));
    const pc = new Uint8Array(32).fill(7);
    const msg = lockSigMessage('a'.repeat(32), 1, pc, 6);
    const sig = new Uint8Array(await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, msg));
    expect(sig.length).toBe(64);
    expect(await verifyEcdsa(pk, msg, sig)).toBe(true);
    expect(await verifyEcdsa(pk, lockSigMessage('a'.repeat(32), 1, pc, 7), sig)).toBe(false); // N is covered
    expect(await verifyEcdsa(pk, enc('other'), sig)).toBe(false);
    const bad = Uint8Array.from(sig); bad[0] = bad[0]! ^ 1;
    expect(await verifyEcdsa(pk, msg, bad)).toBe(false);
  });
  it('validates P-256 points', async () => {
    const kp = await webcrypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const pk = new Uint8Array(await webcrypto.subtle.exportKey('raw', kp.publicKey));
    expect(await isP256EncKey(pk)).toBe(true);
    expect(await isP256SigKey(pk)).toBe(true);
    expect(await isP256EncKey(new Uint8Array(65).fill(4))).toBe(false); // not on the curve
    expect(await isP256EncKey(pk.slice(0, 64))).toBe(false);
  });
});
