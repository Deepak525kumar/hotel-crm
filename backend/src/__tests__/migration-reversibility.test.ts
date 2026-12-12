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

// Split on commas that are not inside parentheses: `DECIMAL(10,2) NOT NULL`
// must stay one clause (a plain split hid the NOT NULL -- hardening review).
function topLevelClauses(stmt: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of stmt) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

// ADD COLUMN ... NOT NULL with no DEFAULT fails on a table that has rows,
// and an old build inserting without the column fails even when it succeeds.
function addsRequiredColumnWithoutDefault(sql: string): string | null {
  for (const stmt of sql.split(';')) {
    for (const clause of topLevelClauses(stmt)) {
      const m = clause.match(/ADD\s+COLUMN\s+"?(\w+)"?([\s\S]*)/i);
      if (m && /NOT\s+NULL/i.test(m[2]!) && !/DEFAULT/i.test(m[2]!)) return m[1]!;
    }
  }
  return null;
}

// A new UNIQUE index or foreign key on a table that ALREADY EXISTS can fail on
// existing rows, and constrains what the previous build may still write.
// Tables created in the same migration are exempt: they are empty and new.
function constrainsExistingTable(sql: string): string | null {
  const created = new Set([...sql.matchAll(/CREATE\s+TABLE\s+"(\w+)"/gi)].map((m) => m[1]));
  for (const m of sql.matchAll(/CREATE\s+UNIQUE\s+INDEX\s+"?\w+"?\s+ON\s+"(\w+)"/gi)) {
    if (!created.has(m[1])) return `unique index on existing table "${m[1]}"`;
  }
  for (const m of sql.matchAll(/ALTER\s+TABLE\s+"(\w+)"\s+ADD\s+CONSTRAINT\s+"?\w+"?\s+FOREIGN\s+KEY/gi)) {
    if (!created.has(m[1])) return `foreign key on existing table "${m[1]}"`;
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
    const constraint = constrainsExistingTable(sql);
    if (constraint) problems.push(constraint);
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

  it('a new table may carry unique indexes and foreign keys', () => {
    expect(problemsFor('CREATE TABLE "N" ("id" TEXT, "h" TEXT);\nCREATE UNIQUE INDEX "N_h_key" ON "N"("h");\nALTER TABLE "N" ADD CONSTRAINT "N_h_fkey" FOREIGN KEY ("h") REFERENCES "Hotel"("id");')).toEqual([]);
  });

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
    ['ALTER TABLE "Pay" ADD COLUMN "a" TEXT, ADD COLUMN "amt" DECIMAL(10,2) NOT NULL;', 'NOT NULL column "amt"'],
    ['CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");', 'unique index on existing table'],
    ['ALTER TABLE "RoomLog" ADD CONSTRAINT "x_fkey" FOREIGN KEY ("a") REFERENCES "B"("id");', 'foreign key on existing table'],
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
