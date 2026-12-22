// fc-codec: the single source of truth for FrostCycle v14 encoding, hashing and message formats.
// The browser app, the Lambdas and the offline verifier must all use these exact definitions.
import { createHash } from 'node:crypto';

export const TAG = {
  P: 'FC14-P',
  LOCK: 'FC14-LOCK',
  LOCKSIG: 'FC14-LOCKSIG',
  SIG: 'FC14-SIG',
  BAN: 'FC14-BAN',
  BLIND: 'FC14-BLIND',
  RINGSIG: 'FC14-RINGSIG',
  ENVSIG: 'FC14-ENVSIG',
} as const;

export type Field = string | Uint8Array | number | bigint;

const textEncoder = new TextEncoder();

/** Strings -> UTF-8, bytes -> as is, integers -> 8-byte big-endian (u64). */
export function fieldBytes(f: Field): Uint8Array {
  if (typeof f === 'string') return textEncoder.encode(f);
  if (f instanceof Uint8Array) return f;
  const n = BigInt(f);
  if (n < 0n || n > 0xffffffffffffffffn) throw new RangeError('integer outside u64 range');
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, n);
  return out;
}

/** enc(x1..xn): every field is a 4-byte big-endian length followed by its bytes. "‖" in the spec means enc. */
export function enc(...fields: Field[]): Uint8Array {
  const parts = fields.map(fieldBytes);
  const total = parts.reduce((sum, p) => sum + 4 + p.length, 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let offset = 0;
  for (const p of parts) {
    view.setUint32(offset, p.length);
    offset += 4;
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

export function sha256(data: Uint8Array): Uint8Array {
  return new Uint8Array(createHash('sha256').update(data).digest());
}

export function toHex(b: Uint8Array): string {
  return Buffer.from(b).toString('hex');
}

export function fromHex(s: string, expectedLen?: number): Uint8Array {
  if (!/^(?:[0-9a-f]{2})*$/.test(s)) throw new Error('invalid hex');
  const out = new Uint8Array(Buffer.from(s, 'hex'));
  if (expectedLen !== undefined && out.length !== expectedLen) throw new Error('unexpected length');
  return out;
}

export function toB64(b: Uint8Array): string {
  return Buffer.from(b).toString('base64');
}

/** Strict base64: rejects anything that does not round-trip. */
export function fromB64(s: string): Uint8Array {
  const buf = Buffer.from(s, 'base64');
  if (buf.toString('base64') !== s) throw new Error('invalid base64');
  return new Uint8Array(buf);
}

export function sortBytes(list: Uint8Array[]): Uint8Array[] {
  return [...list].sort((a, b) => Buffer.compare(a, b));
}

/** H(enc(count, sorted records...)) — sets are always sorted by raw bytes before hashing. */
export function hashList(records: Uint8Array[]): Uint8Array {
  return sha256(enc(records.length, ...sortBytes(records)));
}

// ---------------------------------------------------------------- identities

/** P = H("FC14-P" ‖ pkEnc ‖ pkSig ‖ inviteSalt), hex. */
export function derivePseudonym(pkEnc: Uint8Array, pkSig: Uint8Array, inviteSalt: Uint8Array): string {
  return toHex(sha256(enc(TAG.P, pkEnc, pkSig, inviteSalt)));
}

/** Message the authorizer MACs with the KMS HMAC key to get blindId. */
export function blindMessage(cognitoSub: string, groupId: string): Uint8Array {
  return enc(TAG.BLIND, cognitoSub, groupId);
}

// ---------------------------------------------------------------- lock inputs

export interface RosterMember {
  P: string; // hex
  pkEnc: Uint8Array;
  pkSig: Uint8Array;
}

export interface SignedBan {
  minP: string; // hex, minP < maxP
  maxP: string;
  requesterP: string;
  sig: Uint8Array;
}

export function rosterRecord(m: RosterMember): Uint8Array {
  return enc(fromHex(m.P, 32), m.pkEnc, m.pkSig);
}

export function banRecord(b: SignedBan): Uint8Array {
  return enc(fromHex(b.minP, 32), fromHex(b.maxP, 32), fromHex(b.requesterP, 32), b.sig);
}

export function hashBans(bans: SignedBan[]): Uint8Array {
  return hashList(bans.map(banRecord));
}

export interface LockInputs {
  groupId: string;
  roster: RosterMember[];
  bans: SignedBan[];
  v: number;
  dV: number; // unix seconds
  margin: number; // seconds
  drandRound: number;
}

/** preCommit = H("FC14-LOCK" ‖ groupId ‖ H(sorted roster) ‖ H(sorted signed bans) ‖ v ‖ D_v ‖ margin ‖ drandRound) */
export function computePreCommit(i: LockInputs): Uint8Array {
  return sha256(
    enc(
      TAG.LOCK,
      i.groupId,
      hashList(i.roster.map(rosterRecord)),
      hashBans(i.bans),
      i.v,
      i.dV,
      i.margin,
      i.drandRound,
    ),
  );
}

// ---------------------------------------------------------------- signed messages

/** Ban pair is symmetric, so it is always signed in canonical (min, max) order. */
export function banMessage(groupId: string, v: number, minP: string, maxP: string): Uint8Array {
  return enc(TAG.BAN, groupId, v, fromHex(minP, 32), fromHex(maxP, 32));
}

/** The lock signature also covers N. */
export function lockSigMessage(groupId: string, v: number, preCommit: Uint8Array, n: number): Uint8Array {
  return enc(TAG.LOCKSIG, groupId, v, preCommit, n);
}

/** s_i = H("FC14-SIG" ‖ preCommit ‖ sig_i): the value that gets an RFC 3161 token. */
export function stampDigest(preCommit: Uint8Array, lockSig: Uint8Array): Uint8Array {
  return sha256(enc(TAG.SIG, preCommit, lockSig));
}

export function ringSigMessage(groupId: string, v: number, ringHash: Uint8Array): Uint8Array {
  return enc(TAG.RINGSIG, groupId, v, ringHash);
}

export function envSigMessage(
  groupId: string,
  v: number,
  aad: Uint8Array,
  epk: Uint8Array,
  iv: Uint8Array,
  salt: Uint8Array,
  ciphertext: Uint8Array,
): Uint8Array {
  return enc(TAG.ENVSIG, groupId, v, aad, epk, iv, salt, ciphertext);
}

// ---------------------------------------------------------------- drand

export interface DrandChain {
  genesis: number; // unix seconds
  period: number; // seconds
}

/** round(t) = floor((t - genesis) / period) + 1 */
export function roundAt(unixSeconds: number, chain: DrandChain): number {
  if (unixSeconds < chain.genesis) throw new RangeError('time is before drand genesis');
  return Math.floor((unixSeconds - chain.genesis) / chain.period) + 1;
}

/** Publish time of a round: genesis + (round - 1) * period. */
export function roundTime(round: number, chain: DrandChain): number {
  return chain.genesis + (round - 1) * chain.period;
}
