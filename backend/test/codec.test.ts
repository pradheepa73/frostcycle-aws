import { describe, expect, it } from 'vitest';
import {
  banMessage, computePreCommit, derivePseudonym, enc, fromB64, fromHex, hashList, roundAt, roundTime, sha256, stampDigest, toB64, toHex,
  type RosterMember, type SignedBan,
} from '../src/shared/fc-codec';

const hex = (n: number) => toHex(new Uint8Array(32).fill(n));

describe('enc', () => {
  it('length-prefixes every field', () => {
    expect(toHex(enc('a', 'bc'))).toBe('00000001' + '61' + '00000002' + '6263');
  });
  it('is unambiguous across field boundaries', () => {
    expect(toHex(enc('ab', 'c'))).not.toBe(toHex(enc('a', 'bc')));
  });
  it('encodes integers as 8-byte big-endian and rejects negatives and fractions', () => {
    expect(toHex(enc(258))).toBe('00000008' + '0000000000000102');
    expect(() => enc(-1)).toThrow();
    expect(() => enc(1.5)).toThrow();
  });
});

describe('strict encodings', () => {
  it('rejects uppercase or odd hex and non-canonical base64', () => {
    expect(() => fromHex('AB')).toThrow();
    expect(() => fromHex('abc')).toThrow();
    expect(() => fromB64('AAA')).toThrow();
    expect(toB64(fromB64('AAAA'))).toBe('AAAA');
  });
});

describe('pseudonyms', () => {
  it('are deterministic, 32 bytes and bound to the invite salt', () => {
    const a = new Uint8Array(65).fill(4), b = new Uint8Array(65).fill(5);
    const p1 = derivePseudonym(a, b, new Uint8Array(16).fill(1));
    expect(p1).toMatch(/^[0-9a-f]{64}$/);
    expect(p1).toBe(derivePseudonym(a, b, new Uint8Array(16).fill(1)));
    expect(p1).not.toBe(derivePseudonym(a, b, new Uint8Array(16).fill(2)));
  });
});

describe('preCommit', () => {
  const roster: RosterMember[] = [3, 1, 2].map((n) => ({ P: hex(n), pkEnc: new Uint8Array(65).fill(n), pkSig: new Uint8Array(65).fill(n + 10) }));
  const bans: SignedBan[] = [{ minP: hex(1), maxP: hex(2), requesterP: hex(1), sig: new Uint8Array(64).fill(9) }];
  const base = { groupId: 'a'.repeat(32), roster, bans, v: 1, dV: 1_800_000_000, margin: 3600, drandRound: 123456 };

  it('does not depend on input order', () => {
    const shuffled = { ...base, roster: [...roster].reverse() };
    expect(toHex(computePreCommit(shuffled))).toBe(toHex(computePreCommit(base)));
  });
  it('changes when any input changes', () => {
    const ref = toHex(computePreCommit(base));
    expect(toHex(computePreCommit({ ...base, dV: base.dV + 1 }))).not.toBe(ref);
    expect(toHex(computePreCommit({ ...base, margin: 180 }))).not.toBe(ref);
    expect(toHex(computePreCommit({ ...base, drandRound: 1 }))).not.toBe(ref);
    expect(toHex(computePreCommit({ ...base, bans: [] }))).not.toBe(ref);
    expect(toHex(computePreCommit({ ...base, roster: roster.slice(1) }))).not.toBe(ref);
    expect(toHex(computePreCommit({ ...base, groupId: 'b'.repeat(32) }))).not.toBe(ref);
  });
  it('hashList ignores order but not content', () => {
    const x = new Uint8Array([1]), y = new Uint8Array([2]);
    expect(toHex(hashList([x, y]))).toBe(toHex(hashList([y, x])));
    expect(toHex(hashList([x, y]))).not.toBe(toHex(hashList([x])));
  });
  it('binds the stamp digest to both preCommit and signature', () => {
    const pc = sha256(new Uint8Array([1])), s1 = new Uint8Array(64).fill(1), s2 = new Uint8Array(64).fill(2);
    expect(toHex(stampDigest(pc, s1))).not.toBe(toHex(stampDigest(pc, s2)));
  });
  it('ban messages are canonical (callers pass min,max)', () => {
    expect(toHex(banMessage('g'.repeat(32), 1, hex(1), hex(2)))).not.toBe(toHex(banMessage('g'.repeat(32), 2, hex(1), hex(2))));
  });
});

describe('drand round math', () => {
  const quicknet = { genesis: 1692803367, period: 3 };
  it('round 1 is published at genesis and rounds advance every period', () => {
    expect(roundAt(1692803367, quicknet)).toBe(1);
    expect(roundAt(1692803369, quicknet)).toBe(1);
    expect(roundAt(1692803370, quicknet)).toBe(2);
    expect(roundTime(2, quicknet)).toBe(1692803370);
  });
  it('round time is never later than the instant it was derived from', () => {
    const t = 1_800_000_007;
    expect(roundTime(roundAt(t, quicknet), quicknet)).toBeLessThanOrEqual(t);
    expect(() => roundAt(1, quicknet)).toThrow();
  });
});
