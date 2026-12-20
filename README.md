
<div align="center">

# FrostCycle

### Verifiable Fair-Exchange Protocol for Decentralized Gift Draws

[![JavaScript](https://img.shields.io/badge/JavaScript-ES%20Modules-F7DF1E?style=flat-square&logo=javascript&logoColor=black)]()
[![Cedar WASM](https://img.shields.io/badge/Policy-Cedar%20WASM%204.16.0-6f42c1?style=flat-square)]()
[![Tests](https://img.shields.io/badge/tests-38%20core%20%2B%206%20Cedar-brightgreen?style=flat-square)]()
[![Hosted](https://img.shields.io/badge/Hosted-GitHub%20Pages-222?style=flat-square&logo=github)]()
[![Status](https://img.shields.io/badge/Status-Interactive%20Prototype-orange?style=flat-square)]()

**Live Deployment:** [pradheepa73.github.io/frostcycle-aws](https://pradheepa73.github.io/frostcycle-aws/)  
**Demonstration Video:** *Coming soon*

</div>

---

## Executive Summary

**FrostCycle** is a tamper-evident, verifiable Secret Santa protocol designed to remove trust in a central organizer. Participants cryptographically sign the guest list and off-limits pairs before a deadline, the gift assignment ring is derived from a public randomness beacon, and any third party can replay the draw offline to verify fairness. A single-byte modification in signatures, hashes, or rules causes the verifier to reject the draw (RED verdict).

This project represents a **first 3D interactive web implementation**, combining layered winter scenes with browser-side policy enforcement and cryptographic verification.

---

## Core Objectives

| Objective | Implementation |
| :--- | :--- |
| **Trust Minimization** | No single organizer can see every name or rig the outcome. |
| **Policy Enforcement** | Off-limits pair constraints evaluated by AWS Cedar (WASM) in the browser. |
| **Tamper Evidence** | Length-prefixed codec, SHA-256 hashing, signatures, and timestamp bindings. |
| **Offline Verifiability** | Standalone verifier replays the ring from the seed and validates every claim. |
| **Interactive UX** | 3D winter scenes mapping directly to each layer of the security design. |

---

## Quickstart & Walkthrough (2 Minutes)

1. **Explore the 3D Scenes:** Open the live deployment and scroll through the winter scenes; each scene corresponds to a defense layer.
2. **Simulate a Draw:** Click **Start a draw**, configure a group of 6 participants, define off-limits pairs, lock/sign the list, generate the ring, and reveal an individual assignment.
3. **Test Policy Limits:** On the off-limits step, add three pairs from the same user. The third request is automatically denied by the Cedar policy engine.
4. **Verify & Tamper:** Click **Verify this draw**, then use the **Tamper demo** controls. Flipping a single signature invalidates the verification and turns the verdict red.

---

## AWS Cedar Policy Engine

Off-limits pair rules are written in **Cedar**, AWS's open-source authorization policy language (`policy/frostcycle.cedar`), governing:

- Authorized pair requesters
- Per-person request limits (max 2)
- Global N-4 cap

Every **Add pair** action queries Cedar first via `cedar-gate.mjs` and `cedar-browser.mjs`, using `@cedar-policy/cedar-wasm` **4.16.0** (`vendor/cedar/`). Execution occurs entirely client-side with no AWS account required. If Cedar fails to initialize, the application falls back to built-in validation and surfaces a warning.

---

## System Components & Verification

| Component | Files | Responsibility |
| :--- | :--- | :--- |
| **Codec & Solver** | `core/fc-core.mjs` | Length-prefixed encoding, SHA-256, exact-uniform single-cycle ring sampler respecting off-limits constraints. |
| **Offline Verifier** | `core/fc-verify.mjs`, `verifier.html` | Validates pseudonyms, lock hash, signatures, off-limits constraints, timestamps, double-signing, and replays the ring from seed. |
| **Draw UI** | `app.html` | 3D winter scenes, group management, rule entry, lock/sign, draw, and reveal screens. |
| **Cedar Policies** | `policy/frostcycle.cedar` | Authorization rules and numeric limits for off-limits pairs. |
| **Test Suites** | `core/test/` | 38 core/verifier tests + 6 Cedar policy tests. |

---

## Test Suite & Security Audit Findings

### Execution

```bash
cd core
node --test test/core.test.mjs test/verify.test.mjs
node --test test/cedar.test.mjs
```

### Coverage Highlights
- **Core / Verifier (38 tests):**
  - Brute-force verification of all possible rings for group sizes 5 through 8.
  - Chi-square statistical fairness test.
  - Pinned deterministic test vector.
  - 25 adversarial attack tests: forged/missing signatures, unsigned bans, flipped ring hashes, biased randomness, dual locks signed by one key.
- **Cedar Policies (6 tests):**
  - Unit tests validating policy allow/deny decisions.

### Documented Audit Finding
The initial sampler design reused the same random value across each step, introducing measurable statistical bias (**chi-square = 853** vs. expected **~47**). The implementation was remediated by mixing the step index into the hash digest; a regression test now guards against recurrence.

---

## Honest Limitations

| Area | Current State | Planned Mitigation |
| :--- | :--- | :--- |
| **Execution Mode** | Local demo mode (all participants simulated on one device; names stay in browser). | Multi-device backend integration. |
| **Randomness & Time** | Beacon and timestamps are simulated; verifier flags amber status. | Integrate live drand round and RFC 3161 TSA. |
| **Cedar Scope** | Enforced on off-limits step in draw UI only. | Extend Cedar verification into offline verifier. |
| **Hosting** | GitHub Pages. | Migrate to AWS Amplify. |
| **Backend & Storage** | Encrypted gift cards and AWS backend (Cognito, Lambda, KMS, DynamoDB) designed, not wired. | Phase 2 production wiring. |

---

## Planned AWS Security Architecture

*Cedar is the currently active AWS component. Layers below are architectural targets.*

| Layer | AWS Service | Role |
| :--- | :--- | :--- |
| **Edge** | CloudFront, WAF, strict CSP | Perimeter protection and content delivery |
| **Identity** | Cognito (SRP) | Participant authentication |
| **Gatekeeper** | Lambda Authorizer | Token and request validation |
| **Pseudonyms** | KMS-blinded IDs | Privacy-preserving identifiers (no emails in data table) |
| **Consent** | Signed off-limits pairs | Explicit participant rule agreement |
| **Tamper Evidence** | Signatures + timestamps | Immutable audit trail |
| **Fair Randomness** | Public drand round | Verifiable public entropy |

---

## Repository Structure

```text
frostcycle-aws/
|-- app.html                     # 3D winter scenes & draw interface
|-- verifier.html                # Standalone offline verification UI
|-- core/
|   |-- fc-core.mjs              # Codec, SHA-256, solver
|   |-- fc-verify.mjs            # Verification engine
|   `-- test/                    # 38 core/verifier tests + 6 Cedar tests
|-- policy/
|   `-- frostcycle.cedar         # AWS Cedar policy definitions
|-- vendor/cedar/                # @cedar-policy/cedar-wasm 4.16.0 (Apache-2.0)
|-- cedar-gate.mjs               # Browser Cedar invocation
|-- cedar-browser.mjs            # WASM bridge
|-- photos/                      # Pexels assets + CREDITS.txt
`-- README.md
```

---

## Local Execution

```bash
npx serve .
```

Open **http://localhost:3000**.

> **Note:** Do not open `index.html` directly via the `file://` protocol; browser CORS policies will block photo assets.

---

## About the Author

**Pradheepa M**  
B.Sc. Computer Science with Cybersecurity  
Aspiring Cybersecurity Analyst | Python • Linux • Networking • Web Security

Built as a first interactive 3D web experience, integrating verifiable cryptography, browser-side Cedar policies, and tamper-evident draw verification.

[![LinkedIn](https://img.shields.io/badge/LinkedIn-0A66C2?style=flat-square&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/pradheepa-m-051728372)
[![GitHub](https://img.shields.io/badge/GitHub-181717?style=flat-square&logo=github&logoColor=white)](https://github.com/pradheepa73)
[![Email](https://img.shields.io/badge/Email-D14836?style=flat-square&logo=gmail&logoColor=white)](mailto:pradheepa378@gmail.com)

---

## Credits & Licenses

- **Photography:** Pexels (free license) — see `photos/CREDITS.txt`
- **Cedar Policy Engine:** Apache-2.0 — see `vendor/cedar/NOTICE.txt`
```
