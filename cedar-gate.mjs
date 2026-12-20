// Asks Cedar whether an off-limits pair request is allowed.
// `isAuthorized` is Cedar's function from @cedar-policy/cedar-wasm; it is passed in so the
// same code runs in the browser and in the Node tests.
export function makeGate(isAuthorized, policyText) {
  // Cedar numbers the policies in file order (policy0, policy1, ...); map them back to their @id names.
  const names = [...policyText.matchAll(/@id\("([^"]+)"\)/g)].map((m) => m[1]);
  const nameOf = (id) => names[Number(String(id).replace('policy', ''))] || id;
  return function check({ requester, groupId, requesterInPair, requestsUsed, maxRequests, mostInvolved, maxInvolved }) {
    const ans = isAuthorized({
      principal: { type: 'User', id: requester },
      action: { type: 'Action', id: 'RequestBan' },
      resource: { type: 'Group', id: groupId },
      context: { requesterInPair: !!requesterInPair, requestsUsed, maxRequests, mostInvolved, maxInvolved },
      policies: { staticPolicies: policyText },
      entities: [],
    });
    if (ans.type !== 'success') throw new Error('Cedar error: ' + JSON.stringify(ans.errors));
    const allowed = ans.response.decision === 'allow';
    return { allowed, policies: ans.response.diagnostics.reason.map(nameOf), decision: ans.response.decision };
  };
}
