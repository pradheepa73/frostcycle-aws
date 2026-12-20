# FrostCycle: a gift draw you can prove is fair

A winter secret-santa where nobody has to trust the organizer. Everyone signs the guest list and the off-limits pairs, each signature is timestamped before a deadline, and the gift ring is seeded by a public randomness beacon. Anyone can replay the draw offline and see it turn **red** if a single byte was changed.

**Live site:** https://pradheepa73.github.io/frostcycle-aws/ (hosted on GitHub Pages)  
**Demo video:** _paste your video link here_

## Try it (2 minutes)
1. Open the live site and scroll through the winter scenes. Each scene is one layer of the security design.
2. Click **Start a draw**. Create a group of 6, add off-limits pairs, lock and sign, draw the ring, and reveal one person's result.
3. Click **Verify this draw**, then use the **Tamper demo** buttons. Flip one signature and the verdict turns red.

## What is built and tested
- **Codec and solver** (`core/fc-core.mjs`): length-prefixed encoding, SHA-256, and an exact-uniform random single-cycle gift ring (nobody swaps in a pair) that respects off-limits pairs.
- **Offline verifier** (`core/fc-verify.mjs`, `verifier.html`): checks pseudonyms, lock hash, every signature, every off-limits pair, timestamps, double-signing, and replays the ring from the seed.
- **Tests** (`core/test`, 38 tests; run `cd core && node --test test/core.test.mjs test/verify.test.mjs`. One test, the byte-for-byte cross-check against the TypeScript codec of the AWS project, is skipped when that codec is not in the repo): brute-force check of every possible ring for 5 to 8 people, a chi-square fairness test, a pinned test vector, and 25 attack tests (forged or missing signatures, bans without a signed request, flipped ring hash, rigged randomness, two locks signed by one key, and more).
- **Draw screens** (`app.html`): group, off-limits pairs, lock and sign, draw, result.
- **Finding:** the sampler as first specified reused the same random number at every step and was measurably biased (chi-square 853 where about 47 is expected). It now mixes the step number into the hash, and a regression test guards it.

## Honest limits
- The draw screens run in **local demo mode**: all people are simulated on one device and names never leave the browser.
- The randomness beacon and timestamps are **simulated** in the demo. The verifier flags this in amber. Checking the real drand signature and a real RFC 3161 timestamp authority is the next step.
- Cedar is wired into the off-limits step of the draw screens only (not yet the verifier). Encrypted gift cards and the AWS backend (Cognito, Lambda, KMS, DynamoDB) are designed but not wired to these screens.

## Built with AWS open source: Cedar
The off-limits pair rules run on **Cedar**, AWS's open-source policy language. They are written in `policy/frostcycle.cedar` (who may request a pair, the 2-request limit, the N-4 cap). In the draw screens, every **Add pair** click asks Cedar for a decision first (`cedar-gate.mjs`, `cedar-browser.mjs`), using the `@cedar-policy/cedar-wasm` 4.16.0 build in `vendor/cedar/`. It runs in the browser: no AWS account is needed. If Cedar cannot load, the app falls back to its built-in checks and says so. Tests: `cd core && node --test test/cedar.test.mjs`.

## Security design in one line per layer
Edge (CloudFront, WAF, strict CSP) · Identity (Cognito SRP) · Gatekeeper (Lambda authorizer) · Pseudonyms (KMS-blinded ids, no emails in the data table) · Consent (signed off-limits pairs) · Tamper evidence (signatures plus timestamps) · Fair randomness (public drand round).

## Run locally
```
npx serve .
```
Open http://localhost:3000. Do not open `index.html` by double-click; the browser blocks the photos.

Photos are from Pexels (free licence), see `photos/CREDITS.txt`.
