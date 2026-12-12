import { describe, it, expect } from '@jest/globals';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Owner rule, 2026-12-13: every change must be reversible. For the schema
// that means two things, enforced here for every migration newer than the
// rule (older ones predate it and are history):
//
// 1. EXPAND ONLY. A migration may add, never take away, so the PREVIOUS
//    build still runs against the new schema and rolling the code back
//    (rollback.sh) never needs a schema rollback. Drops, renames, type
//    changes and new NOT NULL columns without a default break the old build
//    the moment they apply. Such a change goes in a later "contract"
//    migration, after the old code is gone, and must say so by carrying a
//    CONTRACT file beside its SQL naming why it is safe -- that file is the
//    review point, not this test.
// 2. A down.sql beside every migration, so the schema can be put back by
//    hand if it has to be. Prisma has no down migrations of its own.
//
// Procedure and the RDS snapshot taken before each migrating deploy:
// docs/ops/ROLLBACK.md.

const MIGRATIONS = join(__dirname, '../../prisma/migrations');
// The newest migration when the rule was made. Everything after it is held to it.
const RULE_STARTS_AFTER = '20260922090000_push_app_manager';

const DESTRUCTIVE: Array<[RegExp, string]> = [
  [/\bDROP\s+(TABLE|COLUMN|TYPE|INDEX|CONSTRAINT|SCHEMA)\b/i, 'DROP'],
  [/\bRENAME\b/i, 'RENAME'],
  [/\bALTER\s+COLUMN\s+"?\w+"?\s+(SET\s+DATA\s+)?TYPE\b/i, 'column type change'],
  [/\bALTER\s+COLUMN\s+"?\w+"?\s+SET\s+NOT\s+NULL\b/i, 'SET NOT NULL'],
  [/\bTRUNCATE\b/i, 'TRUNCATE'],
  [/\bDELETE\s+FROM\b/i, 'DELETE FROM'],
];

// ADD COLUMN ... NOT NULL with no DEFAULT fails on a table that has rows,
// and an old build inserting without the column fails even when it succeeds.
function addsRequiredColumnWithoutDefault(sql: string): string | null {
  for (const stmt of sql.split(';')) {
    for (const m of stmt.matchAll(/ADD\s+COLUMN\s+"?(\w+)"?([^,]*)/gi)) {
      const rest = m[2];
      if (/NOT\s+NULL/i.test(rest) && !/DEFAULT/i.test(rest)) return m[1];
    }
  }
  return null;
}

function reversibilityProblems(dir: string): string[] {
  const sql = readFileSync(join(dir, 'migration.sql'), 'utf8')
    .replace(/--.*$/gm, ''); // comments may mention DROP when explaining
  const problems: string[] = [];
  if (!existsSync(join(dir, 'down.sql'))) problems.push('no down.sql');
  if (!existsSync(join(dir, 'CONTRACT'))) {
    for (const [re, what] of DESTRUCTIVE) if (re.test(sql)) problems.push(`${what} in an expand migration`);
    const col = addsRequiredColumnWithoutDefault(sql);
    if (col) problems.push(`NOT NULL column "${col}" without DEFAULT`);
  }
  return problems;
}

const governed = readdirSync(MIGRATIONS, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name > RULE_STARTS_AFTER)
  .map((d) => d.name)
  .sort();

describe('migration reversibility (owner rule 2026-12-13)', () => {
  it('the cut-off migration still exists, so the rule is not silently void', () => {
    expect(existsSync(join(MIGRATIONS, RULE_STARTS_AFTER, 'migration.sql'))).toBe(true);
  });

  it.each(governed.length ? governed : ['(none yet)'])('%s is expand-only and has a down.sql', (name) => {
    if (name === '(none yet)') return;
    expect(reversibilityProblems(join(MIGRATIONS, name))).toEqual([]);
  });

  // The detector itself: a guard that never fires proves nothing.
  function problemsFor(sql: string, opts: { down?: boolean; contract?: boolean } = {}): string[] {
    const dir = mkdtempSync(join(tmpdir(), 'mig-'));
    writeFileSync(join(dir, 'migration.sql'), sql);
    if (opts.down !== false) writeFileSync(join(dir, 'down.sql'), '-- down');
    if (opts.contract) writeFileSync(join(dir, 'CONTRACT'), 'old code gone since 1.0.2');
    return reversibilityProblems(dir);
  }

  it('accepts an additive migration', () => {
    expect(problemsFor('CREATE TABLE "HotelFloor" ("id" TEXT NOT NULL);\nALTER TABLE "Hotel" ADD COLUMN "x" TEXT;\nALTER TABLE "Hotel" ADD COLUMN "y" BOOLEAN NOT NULL DEFAULT false;')).toEqual([]);
  });

  it.each([
    ['ALTER TABLE "User" DROP COLUMN "phone";', 'DROP'],
    ['DROP TABLE "RoomLog";', 'DROP'],
    ['ALTER TABLE "User" RENAME COLUMN "a" TO "b";', 'RENAME'],
    ['ALTER TABLE "User" ALTER COLUMN "age" TYPE INTEGER;', 'column type change'],
    ['ALTER TABLE "User" ALTER COLUMN "age" SET NOT NULL;', 'SET NOT NULL'],
    ['ALTER TABLE "Hotel" ADD COLUMN "z" TEXT NOT NULL;', 'NOT NULL column'],
  ])('rejects %s', (sql, what) => {
    expect(problemsFor(sql).join()).toContain(what);
  });

  it('ignores DROP inside a comment', () => {
    expect(problemsFor('-- we never DROP anything here\nCREATE TABLE "A" ("id" TEXT);')).toEqual([]);
  });

  it('requires down.sql', () => {
    expect(problemsFor('CREATE TABLE "A" ("id" TEXT);', { down: false })).toEqual(['no down.sql']);
  });

  it('allows a destructive change only in a declared CONTRACT migration', () => {
    expect(problemsFor('DROP TABLE "Old";', { contract: true })).toEqual([]);
  });
});
