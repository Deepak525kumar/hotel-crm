/**
 * Seed the fictional production-scale demo tenant (see src/lib/prod-demo.ts).
 *
 *   DEMO_SEED_PASSWORD_HASH='<bcrypt>' node dist/scripts/seed-prod-demo.js --tag demo-20261220 [--dry-run | --refresh-only] [--confirm-prod]
 *
 * The caller hashes the password, so the plain password never reaches the host
 * or its shell history. Anything that is not localhost needs --confirm-prod;
 * take an RDS snapshot first (docs/ops/ROLLBACK.md). Undo with
 * scripts/teardown-prod-demo.ts and the same tag.
 */
import { loadEnv, getEnv } from '../config/env.js';

loadEnv();
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const tag = arg('--tag');
const hash = process.env.DEMO_SEED_PASSWORD_HASH;
const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(getEnv().DATABASE_URL);
if (!tag || !hash?.startsWith('$2')) { console.error('Need --tag demo-<id> and DEMO_SEED_PASSWORD_HASH (bcrypt).'); process.exit(1); }
if (!local && !process.argv.includes('--confirm-prod')) { console.error('Not localhost: pass --confirm-prod after taking a snapshot.'); process.exit(1); }

const { getPrisma } = await import('../lib/db.js');
const { seedDemo, residueOf, refreshDemoAggregates, backdateFutureCheckIns } = await import('../lib/prod-demo.js');
const p = getPrisma();
if (process.argv.includes('--refresh-only')) {
  // Leaderboard aggregates only, for a tenant seeded before refresh existed.
  console.log(JSON.stringify({ tag, checkInsBackdated: await backdateFutureCheckIns(p, tag), aggregatesRefreshed: await refreshDemoAggregates(p, tag) }));
} else if (process.argv.includes('--dry-run')) {
  console.log(JSON.stringify({ dryRun: true, tag, existing: await residueOf(p, tag), plan: '3 staffed groups, 8 hotels, ~92 people, 28 days history' }));
} else {
  const r = await seedDemo(p, { tag, passwordHash: hash });
  console.log(JSON.stringify(r, null, 1));
}
await p.$disconnect();
