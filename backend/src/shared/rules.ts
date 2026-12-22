// Roster and ban rules from sections 3 and 5 of the spec. Pure functions so they can be unit-tested.

export interface BanRef {
  minP: string;
  maxP: string;
  requesterP: string;
}

export const LIMITS = {
  minMembers: 6, // start at 6 so one dropped non-signer still leaves 5
  maxMembers: 15,
  maxBansPerRequester: 2,
  minDegree: 3,
} as const;

/** Returns a list of human-readable problems; empty means the roster and bans are acceptable. */
export function validateLockInputs(members: string[], bans: BanRef[]): string[] {
  const errors: string[] = [];
  const n = members.length;
  if (n < LIMITS.minMembers || n > LIMITS.maxMembers) {
    errors.push(`roster size ${n} is outside ${LIMITS.minMembers}..${LIMITS.maxMembers}`);
  }
  const memberSet = new Set(members);
  const involved = new Map<string, number>();
  const requested = new Map<string, number>();
  const seen = new Set<string>();

  for (const b of bans) {
    if (!memberSet.has(b.minP) || !memberSet.has(b.maxP)) errors.push('a ban references a non-member');
    if (!(b.minP < b.maxP)) errors.push('a ban pair is not in canonical order');
    if (b.requesterP !== b.minP && b.requesterP !== b.maxP) errors.push('a ban requester is not in the pair');
    const key = `${b.minP}:${b.maxP}`;
    if (seen.has(key)) errors.push('duplicate ban pair');
    seen.add(key);
    for (const p of [b.minP, b.maxP]) involved.set(p, (involved.get(p) ?? 0) + 1);
    requested.set(b.requesterP, (requested.get(b.requesterP) ?? 0) + 1);
  }

  for (const m of members) {
    const short = m.slice(0, 8);
    if ((requested.get(m) ?? 0) > LIMITS.maxBansPerRequester) {
      errors.push(`member ${short} requested more than ${LIMITS.maxBansPerRequester} bans`);
    }
    const inv = involved.get(m) ?? 0;
    if (inv > n - 4) errors.push(`member ${short} appears in more than N-4 bans`);
    if (n - 1 - inv < LIMITS.minDegree) errors.push(`member ${short} would have fewer than ${LIMITS.minDegree} allowed neighbours`);
  }
  return [...new Set(errors)];
}
