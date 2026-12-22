// Confirms the pinned drand constants against the chain's own /info endpoint.
// Usage: node scripts/check-drand.mjs [chainHash] [genesis] [period]
const chainHash = process.argv[2] ?? '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971';
const genesis = Number(process.argv[3] ?? 1692803367);
const period = Number(process.argv[4] ?? 3);
const res = await fetch(`https://api.drand.sh/${chainHash}/info`);
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const info = await res.json();
const ok = info.hash === chainHash && info.genesis_time === genesis && info.period === period;
console.log({ hash: info.hash, genesis_time: info.genesis_time, period: info.period, scheme: info.schemeID });
console.log('public_key (commit this into fc-codec for the verifier):', info.public_key);
if (!ok) { console.error('MISMATCH: fix DRAND_* in cdk context before deploying'); process.exit(1); }
console.log('OK: constants match the chain');
