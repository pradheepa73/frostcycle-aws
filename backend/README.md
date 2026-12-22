# FrostCycle v14 — AWS backend (CDK + Lambda)

Backend and hosting for the FrostCycle design: pseudonymous identities, consent-gated bans, a signed and
timestamped lock, a drand-seeded draw that the **server never computes**, encrypted cards, and an export
bundle for the offline verifier. The ring solver, the verifier and the web UI are client-side and are not in this repo yet.

## Deploy

```bash
npm install
npm test                      # 23 unit tests
node scripts/check-drand.mjs  # confirms the pinned drand constants against the chain (needs internet)
bash scripts/deploy.sh        # generates .origin-secret once, then cdk deploy
```
Default region is `ap-south-1`. Useful context flags: `-c retain=true` (keep data on destroy),
`-c enableWaf=false`, `-c enableMonitoring=false`, `-c selfSignUp=false`, `-c tsaUrl=...`.

## Winter web app (3D)

`web/` holds the front-end: a three.js snowy festival scene (aurora, glowing tree, gift-box ring sized to your group, snowfall you can shake).
`npm run build:site` bundles it into `site/` with Subresource Integrity hashes; `deploy.sh` runs it for you.
Security choices: no inline JS/CSS (matches the strict CSP), tokens kept in memory only (never localStorage), Cognito SRP + optional TOTP,
group id validated before use, `credentials: omit` and `no-referrer` on API calls, reduced-motion support.
Sign-in and the group view are wired; the ring solver, ban/lock screens, card encryption and verifier are still not built.

## What it creates

| Piece | Detail |
|---|---|
| CloudFront | `/` serves the private S3 site (OAC); `/api/*` goes to API Gateway. Strict CSP, HSTS, no-sniff, frame deny. |
| API Gateway (REST) | Lambda REQUEST authorizer on every route, cache TTL 0, stage throttling, access logs. |
| WAF (regional) | Blocks any request without CloudFront's secret header, per-token rate limit, AWS managed rules. |
| Authorizer Lambda | Verifies the Cognito access token, then `blindId = HMAC_KMS("FC14-BLIND" ‖ sub ‖ groupId)`. **Only role with `kms:GenerateMac`.** |
| API Lambda | All routes. No KMS permissions, `dynamodb:Scan` denied. Never stores or returns the Cognito `sub`. |
| KMS | One HMAC_256 key. Key policy denies `GenerateMac` to everyone but the authorizer role. |
| DynamoDB | Single table (`pk=GROUP#id`, `sk`), PITR, TTL on `BIND#`/`ENV#` rows. |
| Cognito | Email sign-in, 12+ char passwords, optional TOTP MFA, SRP only, token revocation. |
| EventBridge | Alert (to a log group) on any `GenerateMac` call outside the authorizer role. |

## Routes (all under `/api`, all authorized)

| Route | Purpose |
|---|---|
| `PUT /groups/{g}` | Create a group. The client picks a random 128-bit `g`. |
| `GET /groups/{g}` | State, member count, invite salt, your role and pseudonym. |
| `POST /groups/{g}/join` | `{pkEnc, pkSig}` (raw P-256, base64). Server derives `P`. |
| `POST /groups/{g}/bans` | `{v:1, x, y, sig}`. Signed by x or y; max 2 per member. |
| `DELETE /groups/{g}/bans/{minP}/{maxP}` | Requester withdraws a ban before the lock opens. |
| `POST /groups/{g}/lock-open` | Organizer: `{profile, dvMinutes}`. Checks roster and ban rules, writes write-once `VER#1`. |
| `POST /groups/{g}/versions/1/lock-sig` | `{sig}` over `FC14-LOCKSIG`. Closes 60 s before `D_v`. |
| `POST /groups/{g}/versions/1/stamp` | `{forP}`. Server asks the TSA to timestamp `s_i`, only until `D_v`. |
| `POST /groups/{g}/versions/1/beacon` | Caches the drand beacon once its round is published. Clients still verify the BLS signature. |
| `POST /groups/{g}/versions/1/ringsig` | `{ringHash, sig}` within 24 h of the round. A different `ringHash` is a dispute. |
| `PUT /groups/{g}/versions/1/envelopes/{receiverP}` | Upload your encrypted card (one per member). |
| `GET /groups/{g}/bundle` | Export bundle for the verifier. Never includes identity-linking `BIND#` rows. |

## Verified vs not verified

Verified here: TypeScript type-check, 23 unit tests (codec, preCommit, drand math, ban rules, RFC 3161
request/response parsing, ECDSA P-256 verification), and `cdk synth`, with the template inspected for the properties above.

**Not verified (needs your AWS account / internet):** an actual deploy, Lambda reaching the TSA, the drand
constants (run `scripts/check-drand.mjs`), and end-to-end flow with a client.

## Known limits (also in the residuals)

- The origin secret appears in the CloudFormation template and WAF rule. Treat the stack as sensitive, rotate by redeploying.
- Without a custom domain and ACM certificate, CloudFront uses its default certificate and a fixed TLS policy.
- WAF is regional (on the API). A CloudFront-scoped WAF needs a separate `us-east-1` stack.
- The server fetches the beacon but does not verify its BLS signature; clients and the verifier must.
- The RFC 3161 token is stored as the TSA's full reply. The verifier must check its signature, pinned certificate and `genTime < D_v`.
- One version per group (RESTART is a stretch goal and not built).
