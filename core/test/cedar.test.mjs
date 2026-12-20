import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initSync, isAuthorized, getCedarVersion } from '../../vendor/cedar/cedar_wasm.js';
import { makeGate } from '../../cedar-gate.mjs';

initSync({ module: readFileSync(new URL('../../vendor/cedar/cedar_wasm_bg.wasm', import.meta.url)) });
const policy = readFileSync(new URL('../../policy/frostcycle.cedar', import.meta.url), 'utf8');
const check = makeGate(isAuthorized, policy);
const ok = { requester: 'p1', groupId: 'g1', requesterInPair: true, requestsUsed: 0, maxRequests: 2, mostInvolved: 1, maxInvolved: 2 };

test('cedar loads', () => assert.ok(getCedarVersion()));
test('a person in the pair may request it', () => { const r = check(ok); assert.equal(r.allowed, true); assert.deepEqual(r.policies, ['requester-must-be-in-pair']); });
test('someone outside the pair is denied (no permit matches)', () => { const r = check({ ...ok, requesterInPair: false }); assert.equal(r.allowed, false); assert.deepEqual(r.policies, []); });
test('third request from one person is denied by request-limit', () => { const r = check({ ...ok, requestsUsed: 2 }); assert.equal(r.allowed, false); assert.deepEqual(r.policies, ['request-limit']); });
test('second request is still allowed', () => assert.equal(check({ ...ok, requestsUsed: 1 }).allowed, true));
test('too many pairs for one person is denied by involvement-cap', () => { const r = check({ ...ok, mostInvolved: 3 }); assert.equal(r.allowed, false); assert.deepEqual(r.policies, ['involvement-cap']); });
