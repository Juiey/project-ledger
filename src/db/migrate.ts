import { LedgerError } from '../ledger/types';
import { type SqlConnection } from './sqlite';

export const SCHEMA_VERSION = 1;

const MIGRATION_V1_SQL = `
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  opening_cents INTEGER NOT NULL CHECK (opening_cents BETWEEN 0 AND 99999999999),
  opened_on TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CNY' CHECK (currency = 'CNY')
) STRICT;

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  budget_cents INTEGER NOT NULL CHECK (budget_cents BETWEEN 1 AND 99999999999),
  archived_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('expense','income','refund')),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  amount_cents INTEGER NOT NULL CHECK (amount_cents BETWEEN 1 AND 99999999999),
  project_id TEXT REFERENCES projects(id) ON DELETE RESTRICT,
  refund_of TEXT REFERENCES entries(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  merchant TEXT,
  note TEXT,
  occurred_on TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (kind = 'expense' OR (project_id IS NULL AND quantity = 1)),
  CHECK ((kind = 'refund') = (refund_of IS NOT NULL)),
  CHECK (refund_of IS NULL OR refund_of <> id)
) STRICT;

CREATE INDEX IF NOT EXISTS entries_timeline
  ON entries(occurred_on DESC, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS entries_by_project
  ON entries(project_id, occurred_on DESC);
CREATE INDEX IF NOT EXISTS entries_by_origin
  ON entries(refund_of);

CREATE VIEW IF NOT EXISTS entry_effects AS
SELECT e.id, e.kind, e.occurred_on,
       CASE WHEN e.kind = 'refund' THEN original.project_id
            ELSE e.project_id END AS effective_project_id,
       CASE WHEN e.kind = 'expense' THEN -e.amount_cents
            ELSE e.amount_cents END AS cash_delta,
       CASE e.kind WHEN 'expense' THEN e.amount_cents
                   WHEN 'refund' THEN -e.amount_cents
                   ELSE 0 END AS cost_delta
FROM entries AS e
LEFT JOIN entries AS original ON original.id = e.refund_of;
`;

export async function migrateDatabase(conn: SqlConnection): Promise<number> {
  await conn.execAsync('PRAGMA foreign_keys = ON;');
  await conn.execAsync('PRAGMA journal_mode = WAL;');
  await conn.execAsync('PRAGMA busy_timeout = 5000;');

  const fkRow = await conn.getFirstAsync<{ foreign_keys: number }>('PRAGMA foreign_keys;');
  if (!fkRow || fkRow.foreign_keys !== 1) {
    throw new LedgerError('CONSISTENCY_ERROR', '数据库未能开启外键约束，已中止初始化以保护数据');
  }

  const versionRow = await conn.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  const currentVersion = versionRow?.user_version ?? 0;

  if (currentVersion > SCHEMA_VERSION) {
    throw new LedgerError(
      'CONSISTENCY_ERROR',
      `当前账本数据库版本（v${currentVersion}）高于应用支持版本（v${SCHEMA_VERSION}），已保留原有数据`,
    );
  }

  if (currentVersion < 1) {
    await conn.withTransactionAsync(async () => {
      await conn.execAsync(MIGRATION_V1_SQL);
      await conn.execAsync('PRAGMA user_version = 1;');
    });
  }

  return SCHEMA_VERSION;
}
