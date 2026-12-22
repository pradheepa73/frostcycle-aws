import { describe, expect, it } from 'vitest';
import { validateLockInputs } from '../src/shared/rules';

const members = (n: number) => Array.from({ length: n }, (_, i) => String(i).padStart(64, '0'));
const ban = (m: string[], a: number, b: number, req = a) => ({ minP: m[a]!, maxP: m[b]!, requesterP: m[req]! });

describe('validateLockInputs', () => {
  it('accepts 6 members with no bans', () => {
    expect(validateLockInputs(members(6), [])).toEqual([]);
  });
  it('rejects rosters outside 6..15', () => {
    expect(validateLockInputs(members(5), []).length).toBeGreaterThan(0);
    expect(validateLockInputs(members(16), []).length).toBeGreaterThan(0);
    expect(validateLockInputs(members(15), [])).toEqual([]);
  });
  it('rejects a member who appears in more than N-4 bans (keeps degree >= 3)', () => {
    const m = members(6); // N-4 = 2
    const three = [ban(m, 0, 1), ban(m, 0, 2, 2), ban(m, 0, 3, 3)];
    expect(validateLockInputs(m, three).length).toBeGreaterThan(0);
    expect(validateLockInputs(m, three.slice(0, 2))).toEqual([]);
  });
  it('rejects more than 2 bans per requester', () => {
    const m = members(15);
    const bans = [ban(m, 0, 1), ban(m, 0, 2), ban(m, 0, 3)];
    expect(validateLockInputs(m, bans).some((e) => e.includes('requested more than'))).toBe(true);
  });
  it('rejects non-members, non-canonical pairs, foreign requesters and duplicates', () => {
    const m = members(6);
    expect(validateLockInputs(m, [{ minP: m[0]!, maxP: 'f'.repeat(64), requesterP: m[0]! }]).length).toBeGreaterThan(0);
    expect(validateLockInputs(m, [{ minP: m[2]!, maxP: m[1]!, requesterP: m[1]! }]).length).toBeGreaterThan(0);
    expect(validateLockInputs(m, [{ minP: m[0]!, maxP: m[1]!, requesterP: m[2]! }]).length).toBeGreaterThan(0);
    expect(validateLockInputs(m, [ban(m, 0, 1), ban(m, 0, 1, 1)]).length).toBeGreaterThan(0);
  });
});
