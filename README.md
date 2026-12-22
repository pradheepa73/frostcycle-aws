
<div align="center">

# FrostCycle

### A Tamper-Evident, Offline-Verifiable Protocol for Decentralized Gift Exchanges

[![JavaScript](https://img.shields.io/badge/Runtime-ES%20Modules-F7DF1E?style=flat-square&logo=javascript&logoColor=black)](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules)
[![Cedar WASM](https://img.shields.io/badge/Policy-AWS%20Cedar%20WASM%204.16.0-6f42c1?style=flat-square)](https://www.cedarpolicy.com/)
[![Tests](https://img.shields.io/badge/Tests-38%20Core%20%2B%206%20Cedar-brightgreen?style=flat-square)]()
[![Hosted](https://img.shields.io/badge/Hosted-GitHub%20Pages-222?style=flat-square&logo=github)]()
[![Status](https://img.shields.io/badge/Status-Interactive%20Prototype-orange?style=flat-square)]()
[![License](https://img.shields.io/badge/License-All%20Rights%20Reserved-red?style=flat-square)]()

**Live Deployment:** [pradheepa73.github.io/frostcycle-aws](https://pradheepa73.github.io/frostcycle-aws/)

</div>

---

## Table of Contents

1. [Executive Summary](#executive-summary)
2. [Core Objectives](#core-objectives)
3. [Quickstart & Walkthrough](#quickstart--walkthrough-2-minutes)
4. [Protocol Specification & State Machine](#protocol-specification--state-machine)
5. [Threat Model & Security Guarantees](#threat-model--security-guarantees)
6. [AWS Cedar Policy Engine](#aws-cedar-policy-engine)
7. [System Architecture & Components](#system-architecture--components)
8. [Offline Verification & Tamper Demonstration](#offline-verification--tamper-demonstration)
9. [Test Suite & Security Audit Findings](#test-suite--security-audit-findings)
10. [Research Basis & Real-World Case Studies](#research-basis--real-world-case-studies)
11. [Planned AWS Cloud Architecture](#planned-aws-cloud-architecture)
12. [Honest Limitations & Scope](#honest-limitations--scope)
13. [Local Execution & Repository Structure](#local-execution--repository-structure)
14. [Author & References](#author--references)

---

## Executive Summary

**FrostCycle** is a tamper-evident, offline-verifiable Secret Santa protocol designed to minimize trust in a central organizer. Participants cryptographically sign the guest roster and off-limits constraints before a deadline, the assignment ring is derived from a public randomness seed, and any third party can replay the draw offline to verify fairness.

The current repository implements the core protocol logic, length-prefixed cryptographic codec, exact-uniform constrained ring sampler, offline verification engine, browser-side policy enforcement using **AWS Cedar (WASM)**, and a layered 3D interactive web interface. A single-byte modification to signatures, rule hashes, or bundle fields causes the verifier to reject the draw with a `RED` verdict.

---

## Core Objectives

| Objective | Implementation |
| :--- | :--- |
| **Trust Minimization** | No single organizer can inspect all assignments or silently alter the draw. |
| **Policy Enforcement** | Off-limits pair constraints evaluated by AWS Cedar (WASM) in the browser. |
| **Tamper Evidence** | Length-prefixed canonical encoding, SHA-256 hashing, ECDSA signatures, and timestamp bindings. |
| **Offline Verifiability** | Standalone verifier replays the ring from the seed and validates every claim without a backend. |
| **Interactive UX** | 3D winter scenes mapping directly to each layer of the security architecture. |

---

## Quickstart & Walkthrough (2 Minutes)

1. **Explore the 3D Scenes:** Open the live deployment and scroll through the winter scenes; each scene corresponds to a defense layer.
2. **Simulate a Draw:** Click **Start a draw**, configure a group of 6 participants, define off-limits pairs, lock/sign the list, generate the ring, and reveal an individual assignment.
3. **Test Policy Limits:** On the off-limits step, add three pairs from the same user. The third request is automatically denied by the Cedar policy engine.
4. **Verify & Tamper:** Click **Verify this draw**, then use the **Tamper demo** controls. Flipping a single signature invalidates the verification and turns the verdict red.

---

## Protocol Specification & State Machine

```text
JOIN -> BANS -> LOCK_OPEN -> LOCK -> STAMP -> DRAWN -> DELIVER -> VERIFY
```

| Phase | Description | Artifact / Invariant |
| :--- | :--- | :--- |
| **JOIN** | Participants generate ECDH P-256 and ECDSA P-256 keypairs; pseudonym derived via SHA-256 over public keys and invite salt. | Pseudonym `P`, public keys |
| **BANS** | Participants submit symmetric off-limits pair requests within policy caps (max 2/person, global `N-4` cap). | Signed ban requests |
| **LOCK_OPEN** | Server freezes roster and ban list into a write-once version record with deadline `D_v`, margin, and drand round. | `VER#<v>` record |
| **LOCK** | Clients verify roster headcount, safety string, and minimum degree constraints, then sign the canonical `preCommit` hash. | Lock signatures |
| **STAMP** | Each lock signature is bound to a timestamp token; tokens must predate `D_v`. | Timestamp tokens |
| **DRAWN** | Seed derived from drand round + `preCommit`; clients execute exact-uniform Hamiltonian cycle sampler and sign `ringHash`. | `ringHash`, assignment ring |
| **DELIVER** | Receiver encrypts gift card to giver (`pred(P)`) via ECDH -> HKDF-SHA256 -> AES-GCM-256 with AAD binding. | Ciphertext envelope |
| **VERIFY** | Standalone offline verifier replays signatures, bans, timestamps, solver, and ring hash. | Green / Amber / Red verdict |

---

## Threat Model & Security Guarantees

### Adversaries Addressed
- **DB-dump-only attacker:** Cannot map pseudonyms to real identities without KMS HMAC access.
- **Low-privilege AWS or participant snooping:** Cannot decrypt another participant's gift card or forge valid lock/ring signatures.
- **Organizer / server grinding or rigging:** Prevented when members complete roster and ban verification at `LOCK`, because assignment entropy is anchored to a future public randomness round.
- **Tampering at rest:** Detected by the offline verifier through hash commitments, length-prefixed encoding, and signature checks.

### Provable Misbehavior
- Missing or forged lock signature
- Unsigned or replayed ban request
- Modified bundle or mismatched `ringHash`
- Timestamp token later than `D_v`
- Equivocation (same key signing two distinct `preCommit` hashes)

Each condition is deterministically flagged by `core/fc-verify.mjs`.

### Trust Boundaries & Residual Risks
- **AWS account administrator:** An owner with DynamoDB access, KMS `GenerateMac`, and Cognito export can correlate `blindId` values and reconstruct assignments.
- **Pseudonym graph visibility:** The ring is public in pseudonym space; revealing one identity exposes that participant's incoming and outgoing edges.
- **Colluding givers:** Givers who share decrypted cards can link pseudonyms to real identities.
- **Randomness dependency:** Entropy relies on the pinned public drand beacon; collusion among a threshold of drand operators is out of scope.
- **Client-side execution:** The web deployment is part of the trusted computing base.

---

## AWS Cedar Policy Engine

Off-limits pair constraints are formalized in **Cedar**, AWS's open-source authorization policy language (`policy/frostcycle.cedar`), and evaluated client-side via `@cedar-policy/cedar-wasm` **4.16.0** (`vendor/cedar/`).

### Enforced Rules
- Only authorized participants may submit a ban pair.
- Maximum of **2 bans per participant**.
- No participant may appear in more than **`N - 4` bans** (preserving minimum degree >= 3 for the sampler).
- Symmetric expansion of all off-limits edges before solver invocation.

Every **Add pair** action queries Cedar first through `cedar-gate.mjs` and `cedar-browser.mjs`. Execution occurs entirely client-side with no AWS account required. If Cedar WASM initialization fails, the application falls back to built-in validation and surfaces a visible warning.

---

## System Architecture & Components

| Component | Files | Responsibility |
| :--- | :--- | :--- |
| **Core Codec & Solver** | `core/fc-core.mjs` | Length-prefixed canonical encoding, SHA-256 hashing, exact-uniform single-cycle ring sampler with constraint rejection. |
| **Offline Verifier** | `core/fc-verify.mjs`, `verifier.html`, `verifier.js` | Validates pseudonyms, lock hashes, signatures, bans, timestamps, equivocation, and replays the ring from seed. |
| **Interactive Draw UI** | `app.html`, `app.js`, `app.css`, `assets/` | 3D winter scenes, group configuration, policy checks, lock/sign, draw visualization, card reveal. |
| **Cedar Policy** | `policy/frostcycle.cedar` | Formal policy rules and numeric bounds for off-limits pairs. |
| **WASM Bridge** | `cedar-gate.mjs`, `cedar-browser.mjs`, `vendor/cedar/` | Browser-side Cedar policy evaluation. |
| **Test Suites** | `core/test/` | 38 core/verifier tests + 6 Cedar policy tests. |

---

## Offline Verification & Tamper Demonstration

The repository includes two deterministic export bundles:

- `sample-bundle.json` — valid draw bundle (expected verdict: **GREEN / verified**)
- `sample-bundle-TAMPERED.json` — single-field tampered bundle (expected verdict: **RED / rejected**)

### Running the Verifier
1. Serve the repository locally (`npx serve .`) and open `verifier.html`.
2. Load `sample-bundle.json` -> confirm all verification checks pass (`nothing forged`).
3. Load `sample-bundle-TAMPERED.json` or flip a signature/timestamp/ring hash -> confirm verification fails and identifies the tampered field (`RED`).

---

## Test Suite & Security Audit Findings

### Execution

```bash
cd core
node --test test/core.test.mjs test/verify.test.mjs
node --test test/cedar.test.mjs
```

### Coverage Summary
- **Core & Verifier (38 tests):**
  - Exhaustive brute-force ring enumeration for group sizes `N = 5..8` under constraints.
  - Chi-square statistical uniformity test.
  - Pinned deterministic test vectors (`solverVersion = FC14-1`).
  - 25 adversarial attack tests: forged/missing signatures, unsigned bans, flipped ring hashes, biased randomness, equivocation, and dual-lock attacks.
- **Cedar Policies (6 tests):**
  - Allow/deny decision verification for per-user caps and global degree constraints.

### Documented Security Audit Finding
During initial sampler evaluation, reusing the same PRNG output across permutation steps introduced measurable statistical bias (**chi-square = 853** vs. expected ~47). The sampler was remediated by mixing the step counter into the SHA-256 digest stream. A deterministic regression test is included to prevent recurrence.

---

## Research Basis & Real-World Case Studies

No published incident specific to Secret Santa applications was identified. However, the protocol addresses failure modes documented in cryptographic shuffle and internet-voting systems that rely on the same primitives.

### Core Literature
1. **Mauw, Radomirovic & Ryan (Security Protocols Workshop 2010 / LNCS 2014):** Formal Secret Santa protocols, threat modeling around curious organizers and database compromise, and hash commitment designs.
2. **Neff (ACM CCS 2001):** Verifiable secret shuffle — foundation for proving permutation validity without revealing mappings.
3. **Murata et al. (WALCOM 2021):** Uniformly distributed random derangement protocols and fairness analysis.
4. **Bultel et al. (FUN 2018):** Distributed Conspiracy Santa with no trusted third party.
5. **Chystiakov & Riabov (arXiv:2501.06515, 2025):** ZK Secret Santa — cited as future work for zero-knowledge on-chain draws.

### Real-World Cryptographic Failures Informing Design Choices
- **Swiss Post-Scytl (IEEE S&P 2020 — "How Not to Prove Your Election Outcome"):** Demonstrated that proofs which verify are not automatically proofs of correctness. *Design consequence:* FrostCycle explicitly documents what its commitments prove and does not claim full zero-knowledge shuffle correctness.
- **Moscow Internet Voting (Financial Cryptography 2020 — "Breaking the Encryption Scheme of the Moscow Internet Voting System"):** Demonstrated key-recovery attacks against undersized/custom ElGamal parameters. *Design consequence:* FrostCycle uses only standard WebCrypto primitives (`ECDH P-256`, `ECDSA P-256`, `HKDF-SHA256`, `AES-GCM-256`) with canonical length-prefixed encoding.

---

## Planned AWS Cloud Architecture

*AWS Cedar WASM is active in the current browser build. Cloud services below represent the planned multi-device deployment target.*

| Layer | AWS Service | Role |
| :--- | :--- | :--- |
| **Edge** | CloudFront, WAF, strict CSP | Perimeter protection, static delivery |
| **Identity** | Cognito (SRP, email verification) | Participant authentication |
| **Authorization** | API Gateway + Lambda Authorizer | JWT validation and request gating |
| **Pseudonymization** | KMS HMAC (`GenerateMac`) | Computes `blindId = HMAC(sub, groupId)` so raw identities are absent from data rows |
| **Storage** | DynamoDB (single-table, write-once) | Version records, signed bans, signatures, tokens, ciphertext envelopes |
| **Policy** | AWS Cedar | Client-side (and future server-side) rule evaluation |
| **Monitoring** | CloudTrail + CloudWatch alarms | Detection of unexpected KMS usage or write attempts |

---

## Honest Limitations & Scope

| Area | Current Repository State | Future / Production Path |
| :--- | :--- | :--- |
| **Execution Mode** | Local single-device simulation mode; all participants run in one browser context. | Multi-device Cognito + API Gateway + Lambda deployment. |
| **Randomness & Time** | Beacon and timestamp tokens are simulated and flagged amber by the verifier. | Live drand BLS verification + live RFC 3161 TSA relay. |
| **Cedar Scope** | Enforced in browser UI during off-limits pair entry. | Mirror policy checks inside offline verifier and backend. |
| **Hosting** | GitHub Pages static deployment. | AWS Amplify / S3 + CloudFront. |
| **Backend Wiring** | Core crypto, solver, verifier, and Cedar UI are functional; cloud storage/Lambda endpoints are designed and not wired. | Full backend integration in Phase 2. |
| **Key Management** | Non-extractable WebCrypto keys live in browser storage. | Passkey / encrypted backup recovery flow. |

---

## Local Execution & Repository Structure

### Run Locally

```bash
# Serve locally (required for ES modules, WASM, and photo assets)
npx serve .

# Open http://localhost:3000
```

> Do **not** open `index.html` directly via `file://`; browser security policies block WASM and asset loading.

### Repository Layout

```text
frostcycle-aws/
|-- app.html                     # 3D winter scenes & draw interface
|-- app.js / app.css
|-- assets/
|-- verifier.html                # Standalone offline verifier UI
|-- verifier.js / verifier.css
|-- core/
|   |-- fc-core.mjs              # Codec, SHA-256, constrained ring solver
|   |-- fc-verify.mjs            # Offline verification engine
|   `-- test/                    # 38 core/verifier tests + 6 Cedar tests
|-- policy/
|   `-- frostcycle.cedar         # AWS Cedar authorization rules
|-- vendor/cedar/                # @cedar-policy/cedar-wasm 4.16.0 (Apache-2.0)
|-- cedar-gate.mjs
|-- cedar-browser.mjs
|-- sample-bundle.json
|-- sample-bundle-TAMPERED.json
|-- photos/                      # Pexels assets + CREDITS.txt
`-- README.md
```

---

## Author & References

**Author:** Pradheepa M  
**Program:** B.Sc. Computer Science with Cybersecurity  
**Focus:** Applied Cryptography, Verifiable Protocols, Cloud Security, Web Security  

[![LinkedIn](https://img.shields.io/badge/LinkedIn-0A66C2?style=flat-square&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/pradheepa-m-051728372)
[![GitHub](https://img.shields.io/badge/GitHub-181717?style=flat-square&logo=github&logoColor=white)](https://github.com/pradheepa73)
[![Email](https://img.shields.io/badge/Email-D14836?style=flat-square&logo=gmail&logoColor=white)](mailto:pradheepa378@gmail.com)

### Selected References
1. S. Mauw, S. Radomirovic, and P. Y. A. Ryan, *"Security Protocols for Secret Santa,"* Security Protocols Workshop, LNCS, 2010/2014.
2. C. A. Neff, *"A Verifiable Secret Shuffle and its Application to E-Voting,"* ACM CCS, 2001.
3. K. Murata et al., *"Efficient Generation of a Card-Based Uniformly Distributed Random Derangement,"* WALCOM, 2021.
4. T. Haines, S. J. Lewis, O. Pereira, and V. Teague, *"How Not to Prove Your Election Outcome,"* IEEE S&P, 2020.
5. P. Gaudry and A. Golovnev, *"Breaking the Encryption Scheme of the Moscow Internet Voting System,"* Financial Cryptography, 2020.
6. D. Chystiakov and A. Riabov, *"ZK Secret Santa,"* arXiv:2501.06515, 2025.
7. AWS Cedar Policy Language — Open-source authorization specification.

### Credits & Licenses
- **Photography:** Pexels (free license) — see `photos/CREDITS.txt`
- **Cedar Policy Engine:** Apache-2.0 — see `vendor/cedar/NOTICE.txt`
- **Project Code & Documentation:** All Rights Reserved (c) 2026 Pradheepa M
```
