// Minimal RFC 3161 client: builds a TimeStampReq for a SHA-256 digest and sanity-checks the reply.
// Full verification (signature, certificate pinning, genTime) happens in the offline verifier, not here.
import { randomBytes } from 'node:crypto';

const SHA256_ALGID = [0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00];

/**
 * TimeStampReq ::= SEQUENCE { version 1, messageImprint { sha256, digest }, nonce INTEGER, certReq TRUE }
 * Total length is always 69 bytes for a SHA-256 digest and an 8-byte nonce.
 */
export function buildTimestampReq(digest: Uint8Array, nonce: Uint8Array = randomBytes(8)): Uint8Array {
  if (digest.length !== 32) throw new Error('digest must be 32 bytes');
  if (nonce.length !== 8) throw new Error('nonce must be 8 bytes');
  const n = Uint8Array.from(nonce);
  n[0] = (n[0]! & 0x7f) | 0x40; // positive, minimal DER INTEGER
  const imprint = [0x30, 0x31, ...SHA256_ALGID, 0x04, 0x20, ...digest];
  const body = [0x02, 0x01, 0x01, ...imprint, 0x02, 0x08, ...n, 0x01, 0x01, 0xff];
  return Uint8Array.from([0x30, body.length, ...body]);
}

interface Tlv {
  tag: number;
  start: number;
  end: number;
}

function readTlv(buf: Uint8Array, off: number): Tlv {
  if (off + 2 > buf.length) throw new Error('truncated DER');
  const tag = buf[off]!;
  let len = buf[off + 1]!;
  let p = off + 2;
  if (len >= 0x80) {
    const n = len - 0x80;
    if (n === 0 || n > 4 || p + n > buf.length) throw new Error('bad DER length');
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[p + i]!;
    p += n;
  }
  const end = p + len;
  if (end > buf.length) throw new Error('DER length exceeds buffer');
  return { tag, start: p, end };
}

/** TimeStampResp ::= SEQUENCE { status PKIStatusInfo, timeStampToken OPTIONAL }. Status 0/1 means granted. */
export function parseTimestampResp(resp: Uint8Array): { status: number; hasToken: boolean } {
  const outer = readTlv(resp, 0);
  if (outer.tag !== 0x30) throw new Error('not a TimeStampResp');
  const info = readTlv(resp, outer.start);
  if (info.tag !== 0x30) throw new Error('missing PKIStatusInfo');
  const status = readTlv(resp, info.start);
  if (status.tag !== 0x02 || status.end - status.start !== 1) throw new Error('bad status');
  return { status: resp[status.start]!, hasToken: info.end < outer.end };
}

export function containsBytes(haystack: Uint8Array, needle: Uint8Array): boolean {
  return Buffer.from(haystack).indexOf(Buffer.from(needle)) !== -1;
}

/** Sends the request to a TSA and returns the raw DER TimeStampResp after basic sanity checks. */
export async function requestTimestamp(url: string, digest: Uint8Array, timeoutMs = 8000): Promise<Uint8Array> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/timestamp-query' },
    body: buildTimestampReq(digest),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`TSA returned HTTP ${res.status}`);
  const resp = new Uint8Array(await res.arrayBuffer());
  if (resp.length > 64 * 1024) throw new Error('TSA response too large');
  const parsed = parseTimestampResp(resp);
  if (parsed.status > 1 || !parsed.hasToken) throw new Error(`TSA did not grant the timestamp (status ${parsed.status})`);
  if (!containsBytes(resp, digest)) throw new Error('TSA response does not contain the requested digest');
  return resp;
}
