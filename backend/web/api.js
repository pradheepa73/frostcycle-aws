const HEX32 = /^[0-9a-f]{32}$/;

export async function getGroup(token, g) {
  if (!HEX32.test(g)) throw new Error('Group id must be 32 lowercase hex characters');
  const r = await fetch(`/api/groups/${g}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!r.ok) throw new Error(r.status === 404 ? 'No such group' : `Request failed (${r.status})`);
  return r.json();
}
