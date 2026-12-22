import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { PROFILES, SIGN_CUTOFF_SECONDS, SIGNING_WINDOW_AFTER_ROUND, config, type ProfileName } from '../shared/config';
import { isP256EncKey, isP256SigKey, verifyEcdsa } from '../shared/crypto';
import { deleteItem, getItem, groupKey, putOnce, queryAll, queryPrefix, table, transact, type Item } from '../shared/db';
import {
  banMessage,
  computePreCommit,
  derivePseudonym,
  envSigMessage,
  fromB64,
  fromHex,
  lockSigMessage,
  ringSigMessage,
  roundAt,
  roundTime,
  stampDigest,
  toB64,
  toHex,
  type RosterMember,
  type SignedBan,
} from '../shared/fc-codec';
import { HttpError } from '../shared/http';
import { LIMITS, validateLockInputs } from '../shared/rules';
import { requestTimestamp } from '../shared/tsa';

export interface Ctx {
  g: string;
  blindId: string;
  params: Record<string, string | undefined>;
  body: unknown;
}
export interface Reply {
  status: number;
  body: unknown;
}

const now = () => Math.floor(Date.now() / 1000);

// ---------------------------------------------------------------- validation helpers

const hex32 = z.string().regex(/^[0-9a-f]{64}$/, 'expected 32 bytes of lowercase hex');
const b64 = (maxBytes: number, exact?: number) =>
  z
    .string()
    .max(Math.ceil((maxBytes * 4) / 3) + 4)
    .superRefine((s, ctx) => {
      try {
        const len = fromB64(s).length;
        if (len > maxBytes || (exact !== undefined && len !== exact)) ctx.addIssue({ code: 'custom', message: 'wrong length' });
      } catch {
        ctx.addIssue({ code: 'custom', message: 'invalid base64' });
      }
    });

function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) throw new HttpError(400, 'BAD_REQUEST', r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return r.data;
}

function requireVersion(ctx: Ctx): 1 {
  // The built version has exactly one version per group (RESTART is a stretch goal).
  if (ctx.params.v !== '1') throw new HttpError(404, 'NO_VERSION', 'unknown version');
  return 1;
}

async function getMeta(g: string): Promise<Item> {
  const meta = await getItem(g, 'META');
  if (!meta) throw new HttpError(404, 'NO_GROUP', 'group not found');
  return meta;
}

async function getMember(g: string, blindId: string): Promise<Item> {
  const bind = await getItem(g, `BIND#${blindId}`);
  if (!bind) throw new HttpError(403, 'NOT_MEMBER', 'you have not joined this group');
  return bind;
}

async function getVer(g: string): Promise<Item> {
  const ver = await getItem(g, 'VER#1');
  if (!ver) throw new HttpError(409, 'NOT_LOCKED', 'the lock has not been opened');
  return ver;
}

const ttlFromNow = () => now() + config.retainDays * 86400;

// ---------------------------------------------------------------- groups

/** PUT /groups/{g} — the client picks a random 128-bit groupId so the authorizer can blind against it. */
export async function createGroup(ctx: Ctx): Promise<Reply> {
  const inviteSalt = toHex(randomBytes(16));
  const created = await putOnce({
    pk: groupKey(ctx.g),
    sk: 'META',
    state: 'OPEN',
    organizerBlindId: ctx.blindId,
    inviteSalt,
    memberCount: 0,
    currentVersion: 0,
    createdAt: now(),
  });
  if (!created) throw new HttpError(409, 'EXISTS', 'group already exists');
  return { status: 201, body: { groupId: ctx.g, inviteSalt } };
}

/** GET /groups/{g} — knowing the 128-bit groupId is the invite. */
export async function getGroup(ctx: Ctx): Promise<Reply> {
  const meta = await getMeta(ctx.g);
  const bind = await getItem(ctx.g, `BIND#${ctx.blindId}`);
  return {
    status: 200,
    body: {
      groupId: ctx.g,
      state: meta.state,
      memberCount: meta.memberCount,
      currentVersion: meta.currentVersion,
      inviteSalt: meta.inviteSalt,
      isOrganizer: meta.organizerBlindId === ctx.blindId,
      isMember: Boolean(bind),
      pseudonym: bind?.P,
    },
  };
}

const JoinBody = z.object({ pkEnc: b64(65, 65), pkSig: b64(65, 65) });

/** POST /groups/{g}/join */
export async function join(ctx: Ctx): Promise<Reply> {
  const body = parse(JoinBody, ctx.body);
  const meta = await getMeta(ctx.g);
  if (meta.state !== 'OPEN') throw new HttpError(409, 'CLOSED', 'the group is no longer accepting members');

  const pkEnc = fromB64(body.pkEnc);
  const pkSig = fromB64(body.pkSig);
  if (!(await isP256EncKey(pkEnc)) || !(await isP256SigKey(pkSig))) {
    throw new HttpError(400, 'BAD_KEY', 'public keys must be valid uncompressed P-256 points');
  }
  const P = derivePseudonym(pkEnc, pkSig, fromHex(meta.inviteSalt, 16));
  const pk = groupKey(ctx.g);
  const ttl = ttlFromNow();

  const ok = await transact([
    { Put: { TableName: table(), Item: { pk, sk: `BIND#${ctx.blindId}`, P, pkEnc: body.pkEnc, pkSig: body.pkSig, ttl }, ConditionExpression: 'attribute_not_exists(pk)' } },
    { Put: { TableName: table(), Item: { pk, sk: `PSEUDO#${P}`, P, pkEnc: body.pkEnc, pkSig: body.pkSig, joinedAt: now() }, ConditionExpression: 'attribute_not_exists(pk)' } },
    {
      Update: {
        TableName: table(),
        Key: { pk, sk: 'META' },
        UpdateExpression: 'ADD memberCount :one',
        ConditionExpression: '#s = :open AND memberCount < :max',
        ExpressionAttributeNames: { '#s': 'state' },
        ExpressionAttributeValues: { ':one': 1, ':open': 'OPEN', ':max': LIMITS.maxMembers },
      },
    },
  ]);
  if (!ok) throw new HttpError(409, 'JOIN_REJECTED', 'already joined, group full, or group closed');
  return { status: 201, body: { P } };
}

// ---------------------------------------------------------------- bans

const BanBody = z.object({ v: z.literal(1), x: hex32, y: hex32, sig: b64(64, 64) });

/** POST /groups/{g}/bans — a signed, symmetric off-limits pair requested by one of its two members. */
export async function addBan(ctx: Ctx): Promise<Reply> {
  const body = parse(BanBody, ctx.body);
  const meta = await getMeta(ctx.g);
  if (meta.state !== 'OPEN') throw new HttpError(409, 'FROZEN', 'bans are frozen once the lock is open');
  const me = await getMember(ctx.g, ctx.blindId);

  const [minP, maxP] = body.x < body.y ? [body.x, body.y] : [body.y, body.x];
  if (minP === maxP) throw new HttpError(400, 'BAD_PAIR', 'a ban needs two different members');
  if (me.P !== minP && me.P !== maxP) throw new HttpError(403, 'NOT_YOUR_PAIR', 'you can only request bans involving yourself');
  const other = await getItem(ctx.g, `PSEUDO#${me.P === minP ? maxP : minP}`);
  if (!other) throw new HttpError(404, 'NO_MEMBER', 'the other member has not joined');

  const sig = fromB64(body.sig);
  if (!(await verifyEcdsa(fromB64(me.pkSig), banMessage(ctx.g, 1, minP, maxP), sig))) {
    throw new HttpError(400, 'BAD_SIGNATURE', 'ban signature does not verify');
  }
  const mine = (await queryPrefix(ctx.g, 'BAN#1#')).filter((b) => b.requesterP === me.P);
  if (mine.length >= LIMITS.maxBansPerRequester) throw new HttpError(409, 'BAN_CAP', `at most ${LIMITS.maxBansPerRequester} bans per member`);

  const stored = await putOnce({ pk: groupKey(ctx.g), sk: `BAN#1#${minP}#${maxP}`, minP, maxP, requesterP: me.P, sig: body.sig });
  if (!stored) throw new HttpError(409, 'DUPLICATE', 'this pair is already banned');
  return { status: 201, body: { minP, maxP } };
}

/** DELETE /groups/{g}/bans/{minP}/{maxP} — only the requester, only before the lock opens. */
export async function deleteBan(ctx: Ctx): Promise<Reply> {
  const meta = await getMeta(ctx.g);
  if (meta.state !== 'OPEN') throw new HttpError(409, 'FROZEN', 'bans are frozen once the lock is open');
  const me = await getMember(ctx.g, ctx.blindId);
  const { minP, maxP } = ctx.params;
  if (!minP || !maxP || !/^[0-9a-f]{64}$/.test(minP) || !/^[0-9a-f]{64}$/.test(maxP)) throw new HttpError(400, 'BAD_PAIR', 'bad pair');
  const ban = await getItem(ctx.g, `BAN#1#${minP}#${maxP}`);
  if (!ban) throw new HttpError(404, 'NO_BAN', 'ban not found');
  if (ban.requesterP !== me.P) throw new HttpError(403, 'NOT_REQUESTER', 'only the requester can withdraw a ban');
  await deleteItem(ctx.g, `BAN#1#${minP}#${maxP}`);
  return { status: 200, body: { deleted: true } };
}

// ---------------------------------------------------------------- lock

const LockOpenBody = z.object({
  profile: z.enum(['production', 'demo']).default('production'),
  dvMinutes: z.number().int().positive().optional(),
});

/** POST /groups/{g}/lock-open — organizer only. Freezes bans and writes the write-once VER#1 row. */
export async function lockOpen(ctx: Ctx): Promise<Reply> {
  const body = parse(LockOpenBody, ctx.body);
  const meta = await getMeta(ctx.g);
  if (meta.organizerBlindId !== ctx.blindId) throw new HttpError(403, 'NOT_ORGANIZER', 'only the organizer can open the lock');
  if (meta.state !== 'OPEN') throw new HttpError(409, 'ALREADY_LOCKED', 'the lock is already open');

  const profile = PROFILES[body.profile as ProfileName];
  const minutes = body.dvMinutes ?? profile.defaultMinutes;
  if (minutes < profile.minMinutes || minutes > profile.maxMinutes) {
    throw new HttpError(400, 'BAD_DEADLINE', `dvMinutes must be ${profile.minMinutes}..${profile.maxMinutes} for the ${body.profile} profile`);
  }

  const pseudo = await queryPrefix(ctx.g, 'PSEUDO#');
  const banItems = await queryPrefix(ctx.g, 'BAN#1#');
  const problems = validateLockInputs(
    pseudo.map((m) => m.P),
    banItems.map((b) => ({ minP: b.minP, maxP: b.maxP, requesterP: b.requesterP })),
  );
  if (problems.length) throw new HttpError(409, 'LOCK_RULES', 'roster or bans break the rules', { problems });

  const dV = now() + minutes * 60;
  const drandRound = roundAt(dV + profile.margin, config.drand);
  const roster: RosterMember[] = pseudo.map((m) => ({ P: m.P, pkEnc: fromB64(m.pkEnc), pkSig: fromB64(m.pkSig) }));
  const bans: SignedBan[] = banItems.map((b) => ({ minP: b.minP, maxP: b.maxP, requesterP: b.requesterP, sig: fromB64(b.sig) }));
  const preCommit = toHex(
    computePreCommit({ groupId: ctx.g, roster, bans, v: 1, dV, margin: profile.margin, drandRound }),
  );

  const pk = groupKey(ctx.g);
  const ver = {
    pk,
    sk: 'VER#1',
    v: 1,
    n: roster.length,
    profile: body.profile,
    dV,
    margin: profile.margin,
    drandRound,
    roster: pseudo
      .map((m) => ({ P: m.P, pkEnc: m.pkEnc, pkSig: m.pkSig }))
      .sort((a, b) => (a.P < b.P ? -1 : 1)),
    bans: banItems
      .map((b) => ({ minP: b.minP, maxP: b.maxP, requesterP: b.requesterP, sig: b.sig }))
      .sort((a, b) => (`${a.minP}${a.maxP}` < `${b.minP}${b.maxP}` ? -1 : 1)),
    preCommit,
    createdAt: now(),
  };
  const ok = await transact([
    { Put: { TableName: table(), Item: ver, ConditionExpression: 'attribute_not_exists(pk)' } },
    {
      Update: {
        TableName: table(),
        Key: { pk, sk: 'META' },
        UpdateExpression: 'SET #s = :locked, currentVersion = :one',
        ConditionExpression: '#s = :open',
        ExpressionAttributeNames: { '#s': 'state' },
        ExpressionAttributeValues: { ':locked': 'LOCKED', ':open': 'OPEN', ':one': 1 },
      },
    },
  ]);
  if (!ok) throw new HttpError(409, 'ALREADY_LOCKED', 'the lock is already open');
  return { status: 201, body: { ...ver, pk: undefined } };
}

const SigBody = z.object({ sig: b64(64, 64) });

/** POST /groups/{g}/versions/{v}/lock-sig */
export async function lockSig(ctx: Ctx): Promise<Reply> {
  requireVersion(ctx);
  const body = parse(SigBody, ctx.body);
  const me = await getMember(ctx.g, ctx.blindId);
  const ver = await getVer(ctx.g);
  if (now() > ver.dV - SIGN_CUTOFF_SECONDS) throw new HttpError(409, 'SIGN_CLOSED', 'the signing window has closed');
  const sig = fromB64(body.sig);
  const msg = lockSigMessage(ctx.g, 1, fromHex(ver.preCommit, 32), ver.n);
  if (!(await verifyEcdsa(fromB64(me.pkSig), msg, sig))) throw new HttpError(400, 'BAD_SIGNATURE', 'lock signature does not verify');
  const stored = await putOnce({ pk: groupKey(ctx.g), sk: `LOCKSIG#1#${me.P}`, P: me.P, sig: body.sig, at: now() });
  if (!stored) throw new HttpError(409, 'ALREADY_SIGNED', 'this member already signed');
  return { status: 201, body: { P: me.P } };
}

const StampBody = z.object({ forP: hex32 });

/** POST /groups/{g}/versions/{v}/stamp — any member may stamp any signature, until D_v. */
export async function stamp(ctx: Ctx): Promise<Reply> {
  requireVersion(ctx);
  const body = parse(StampBody, ctx.body);
  await getMember(ctx.g, ctx.blindId);
  const ver = await getVer(ctx.g);
  const existing = await getItem(ctx.g, `STAMP#1#${body.forP}`);
  if (existing) return { status: 200, body: { forP: body.forP, s: existing.s, tsr: existing.tsr } };
  const lock = await getItem(ctx.g, `LOCKSIG#1#${body.forP}`);
  if (!lock) throw new HttpError(404, 'NO_SIGNATURE', 'that member has not signed yet');
  if (now() > ver.dV) throw new HttpError(409, 'STAMP_CLOSED', 'timestamps are only accepted before D_v');

  const digest = stampDigest(fromHex(ver.preCommit, 32), fromB64(lock.sig));
  let tsr: Uint8Array;
  try {
    tsr = await requestTimestamp(config.tsaUrl, digest);
  } catch (e) {
    throw new HttpError(502, 'TSA_FAILED', `timestamp authority unavailable: ${(e as Error).message}`);
  }
  const item = { pk: groupKey(ctx.g), sk: `STAMP#1#${body.forP}`, forP: body.forP, s: toHex(digest), tsr: toB64(tsr), requestedAt: now() };
  await putOnce(item); // a concurrent stamp for the same signature is harmless
  return { status: 201, body: { forP: body.forP, s: item.s, tsr: item.tsr } };
}

// ---------------------------------------------------------------- randomness

/** POST /groups/{g}/versions/{v}/beacon — caches the drand beacon. Clients still verify the BLS signature themselves. */
export async function beacon(ctx: Ctx): Promise<Reply> {
  requireVersion(ctx);
  await getMember(ctx.g, ctx.blindId);
  const ver = await getVer(ctx.g);
  const round: number = ver.drandRound;
  const existing = await getItem(ctx.g, `BEACON#${round}`);
  if (existing) return { status: 200, body: { round, randomness: existing.randomness, signature: existing.signature } };

  const availableAt = roundTime(round, config.drand);
  if (now() < availableAt) throw new HttpError(409, 'ROUND_NOT_PUBLISHED', 'the drand round is not published yet', { availableAt });

  let fetched: { randomness: string; signature: string } | undefined;
  for (const base of config.drandBaseUrls) {
    try {
      const res = await fetch(`${base}/${config.drandChainHash}/public/${round}`, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) continue;
      const j = (await res.json()) as { round?: number; randomness?: string; signature?: string };
      if (j.round === round && /^[0-9a-f]{64}$/.test(j.randomness ?? '') && /^[0-9a-f]+$/.test(j.signature ?? '')) {
        fetched = { randomness: j.randomness!, signature: j.signature! };
        break;
      }
    } catch {
      /* try the next relay */
    }
  }
  if (!fetched) throw new HttpError(502, 'DRAND_UNAVAILABLE', 'could not fetch the beacon; retry later (no fallback entropy is used)');
  await putOnce({ pk: groupKey(ctx.g), sk: `BEACON#${round}`, round, ...fetched, fetchedAt: now() });
  return { status: 201, body: { round, ...fetched } };
}

const RingSigBody = z.object({ ringHash: hex32, sig: b64(64, 64) });

/** POST /groups/{g}/versions/{v}/ringsig — a member signs the ringHash they computed. A different ringHash is a dispute. */
export async function ringSig(ctx: Ctx): Promise<Reply> {
  requireVersion(ctx);
  const body = parse(RingSigBody, ctx.body);
  const me = await getMember(ctx.g, ctx.blindId);
  const ver = await getVer(ctx.g);
  if (!(await getItem(ctx.g, `BEACON#${ver.drandRound}`))) throw new HttpError(409, 'NOT_DRAWN', 'the beacon is not available yet');
  if (now() > roundTime(ver.drandRound, config.drand) + SIGNING_WINDOW_AFTER_ROUND) {
    throw new HttpError(409, 'RINGSIG_CLOSED', 'the 24 hour ringHash window has closed');
  }
  const msg = ringSigMessage(ctx.g, 1, fromHex(body.ringHash, 32));
  if (!(await verifyEcdsa(fromB64(me.pkSig), msg, fromB64(body.sig)))) throw new HttpError(400, 'BAD_SIGNATURE', 'ringHash signature does not verify');
  const stored = await putOnce({ pk: groupKey(ctx.g), sk: `RINGSIG#1#${me.P}`, P: me.P, ringHash: body.ringHash, sig: body.sig, at: now() });
  if (!stored) throw new HttpError(409, 'ALREADY_SIGNED', 'this member already signed a ringHash');
  return { status: 201, body: { P: me.P } };
}

// ---------------------------------------------------------------- cards

const EnvelopeBody = z.object({
  epk: b64(65, 65),
  iv: b64(12, 12),
  salt: b64(32),
  ciphertext: b64(6000),
  aad: b64(512),
  sig: b64(64, 64),
});

/** PUT /groups/{g}/versions/{v}/envelopes/{receiverP} — a receiver uploads their card, encrypted to their giver. */
export async function putEnvelope(ctx: Ctx): Promise<Reply> {
  requireVersion(ctx);
  const body = parse(EnvelopeBody, ctx.body);
  const me = await getMember(ctx.g, ctx.blindId);
  if (ctx.params.receiverP !== me.P) throw new HttpError(403, 'NOT_YOURS', 'you can only upload your own card');
  const ver = await getVer(ctx.g);
  if (!(await getItem(ctx.g, `BEACON#${ver.drandRound}`))) throw new HttpError(409, 'NOT_DRAWN', 'the draw has not happened yet');

  const msg = envSigMessage(ctx.g, 1, fromB64(body.aad), fromB64(body.epk), fromB64(body.iv), fromB64(body.salt), fromB64(body.ciphertext));
  if (!(await verifyEcdsa(fromB64(me.pkSig), msg, fromB64(body.sig)))) throw new HttpError(400, 'BAD_SIGNATURE', 'envelope signature does not verify');
  const stored = await putOnce({ pk: groupKey(ctx.g), sk: `ENV#1#${me.P}`, receiverP: me.P, ...body, revealCount: 0, at: now(), ttl: now() + config.retainDays * 86400 });
  if (!stored) throw new HttpError(409, 'ALREADY_UPLOADED', 'one envelope per member');
  return { status: 201, body: { receiverP: me.P } };
}

// ---------------------------------------------------------------- export bundle

/** GET /groups/{g}/bundle — everything the offline verifier needs. BIND rows (identity linkage) are never returned. */
export async function bundle(ctx: Ctx): Promise<Reply> {
  await getMember(ctx.g, ctx.blindId);
  const items = await queryAll(ctx.g);
  const rows = items
    .filter((i) => !String(i.sk).startsWith('BIND#'))
    .map((i) => {
      const { pk: _pk, ttl: _ttl, organizerBlindId: _o, ...rest } = i;
      return rest;
    });
  return { status: 200, body: { groupId: ctx.g, serverTime: now(), drand: { chainHash: config.drandChainHash, ...config.drand }, rows } };
}
