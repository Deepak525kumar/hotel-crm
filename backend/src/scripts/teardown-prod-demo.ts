/**
 * Remove a seeded demo tenant completely (see src/lib/prod-demo.ts).
 *
 *   node dist/scripts/teardown-prod-demo.js --tag demo-20261220 [--dry-run]
 *        [--confirm-prod --snapshot <rds-snapshot-id>] [--allow-outside-seed]
 *
 * --dry-run counts what would go, per table, inside a transaction that writes
 * nothing. "nulledOutsideSeed" lists real rows that pointed at seeded data and
 * would have that pointer cleared; "realUserRefs" lists rows that would be
 * deleted but name a real (non-seeded) user. Both should be empty.
 *
 * Off localhost (SR-17, 2026-12-20): a real run needs --snapshot naming the
 * RDS snapshot taken before seeding (the rollback), and REFUSES before
 * writing anything if either list above is non-empty. --allow-outside-seed
 * overrides that only after the rows have been looked at.
 */
import { loadEnv, getEnv } from '../config/env.js';

loadEnv();
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const tag = arg('--tag');
const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(getEnv().DATABASE_URL);
if (!tag) { console.error('Need --tag demo-<id>.'); process.exit(1); }
if (!local && !process.argv.includes('--confirm-prod')) { console.error('Not localhost: pass --confirm-prod.'); process.exit(1); }
const dryRun = process.argv.includes('--dry-run');
const snapshot = arg('--snapshot');
if (!local && !dryRun && !snapshot) { console.error('Not localhost: pass --snapshot <the pre-seed RDS snapshot id> (the rollback).'); process.exit(1); }
const refuseOutsideSeed = !local && !process.argv.includes('--allow-outside-seed');

const { getPrisma } = await import('../lib/db.js');
const { teardownDemo, residueOf } = await import('../lib/prod-demo.js');
const p = getPrisma();
const r = await teardownDemo(p, tag, { dryRun, refuseOutsideSeed });
console.log(JSON.stringify({ dryRun, tag, snapshot, refuseOutsideSeed, ...r, residue: dryRun ? undefined : await residueOf(p, tag) }, null, 1));
await p.$disconnect();
