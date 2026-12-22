function env(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`missing environment variable ${name}`);
  return v;
}

export const config = {
  get tableName() {
    return env('TABLE_NAME');
  },
  get tsaUrl() {
    return env('TSA_URL', 'http://timestamp.digicert.com');
  },
  get drandBaseUrls() {
    return env('DRAND_BASE_URLS', 'https://api.drand.sh,https://drand.cloudflare.com').split(',');
  },
  // Defaults are drand quicknet. Verify them with scripts/check-drand.mjs before relying on them.
  get drandChainHash() {
    return env('DRAND_CHAIN_HASH', '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971');
  },
  get drand() {
    return {
      genesis: Number(env('DRAND_GENESIS', '1692803367')),
      period: Number(env('DRAND_PERIOD', '3')),
    };
  },
  get retainDays() {
    return Number(env('RETAIN_DAYS', '30'));
  },
};

/** Lock profiles. Tokens must be earlier than D_v, so margin only covers timestamp clock skew. */
export const PROFILES = {
  production: { margin: 3600, minMinutes: 60, maxMinutes: 4320, defaultMinutes: 1440 },
  demo: { margin: 180, minMinutes: 5, maxMinutes: 60, defaultMinutes: 10 },
} as const;

export type ProfileName = keyof typeof PROFILES;

/** Clients must not sign when fewer than this many seconds remain before D_v. */
export const SIGN_CUTOFF_SECONDS = 60;
export const SIGNING_WINDOW_AFTER_ROUND = 24 * 3600;
