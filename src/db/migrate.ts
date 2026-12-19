import { SUPPORTED_CURRENCY_CODES } from '../ledger/currencies';
import { LedgerError } from '../ledger/types';
import { type SqlConnection } from './sqlite';

export const SCHEMA_VERSION = 3;

const CURRENCY_SQL_LIST = SUPPORTED_CURRENCY_CODES.map(code => `'${code}'`).join(',');

const ROOMS_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  sort_order INTEGER NOT NULL CHECK (sort_order >= 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS rooms_name_unique ON rooms(name);
CREATE INDEX IF NOT EXISTS rooms_sort_order ON rooms(sort_order ASC, created_at ASC, id ASC);
`;

const ENTRIES_V3_INDEXES_AND_VIEW_SQL = `
CREATE INDEX IF NOT EXISTS entries_timeline
  ON entries(occurred_on DESC, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS entries_by_project
  ON entries(project_id, occurred_on DESC);
CREATE INDEX IF NOT EXISTS entries_by_origin
  ON entries(refund_of);
CREATE INDEX IF NOT EXISTS entries_by_channel
  ON entries(payment_channel, occurred_on DESC);

DROP VIEW IF EXISTS entry_effects;
CREATE VIEW entry_effects AS
SELECT e.id, e.kind, e.occurred_on,
       CASE WHEN e.kind = 'refund' THEN original.project_id
            ELSE e.project_id END AS effective_project_id,
       CASE WHEN e.kind = 'expense' THEN -e.amount_cents
            ELSE e.amount_cents END AS cash_delta,
       CASE e.kind WHEN 'expense' THEN e.amount_cents
                   WHEN 'refund' THEN -e.amount_cents
                   ELSE 0 END AS cost_delta,
       CASE WHEN e.kind = 'income' THEN e.amount_cents
            ELSE 0 END AS income_delta
FROM entries AS e
LEFT JOIN entries AS original ON original.id = e.refund_of;
`;

function createEntriesTableSql(tableName: string, ifNotExists = false): string {
  const clause = ifNotExists ? 'CREATE TABLE IF NOT EXISTS' : 'CREATE TABLE';
  return `
${clause} ${tableName} (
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
  original_currency TEXT CHECK (original_currency IS NULL OR original_currency IN (${CURRENCY_SQL_LIST})),
  original_amount_cents INTEGER CHECK (original_amount_cents IS NULL OR original_amount_cents BETWEEN 1 AND 99999999999),
  exchange_rate TEXT,
  payment_channel TEXT CHECK (payment_channel IS NULL OR payment_channel IN ('cash','wechat','alipay','douyin','meituan')),
  room_name TEXT CHECK (room_name IS NULL OR length(trim(room_name)) > 0),
  check_in_time TEXT,
  check_out_time TEXT,
  duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 1 AND 1440),
  CHECK (kind = 'expense' OR quantity = 1),
  CHECK (kind <> 'refund' OR project_id IS NULL),
  CHECK ((kind = 'refund') = (refund_of IS NOT NULL)),
  CHECK (refund_of IS NULL OR refund_of <> id),
  CHECK (
    (original_currency IS NULL AND original_amount_cents IS NULL AND exchange_rate IS NULL)
    OR (original_currency IS NOT NULL AND original_amount_cents IS NOT NULL AND exchange_rate IS NOT NULL)
  ),
  CHECK (
    kind = 'income'
    OR (
      payment_channel IS NULL
      AND room_name IS NULL
      AND check_in_time IS NULL
      AND check_out_time IS NULL
      AND duration_minutes IS NULL
    )
  ),
  CHECK (
    (check_in_time IS NULL AND check_out_time IS NULL AND duration_minutes IS NULL)
    OR (
      check_in_time IS NOT NULL
      AND check_out_time IS NOT NULL
      AND length(check_in_time) = 5
      AND length(check_out_time) = 5
      AND duration_minutes IS NOT NULL
    )
  )
) STRICT;
`;
}

const MIGRATION_FRESH_V3_SQL = `
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  opening_cents INTEGER NOT NULL CHECK (opening_cents BETWEEN 0 AND 99999999999),
  opened_on TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CNY' CHECK (currency IN (${CURRENCY_SQL_LIST}))
) STRICT;

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  budget_cents INTEGER NOT NULL CHECK (budget_cents BETWEEN 1 AND 99999999999),
  archived_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

${ROOMS_SCHEMA_SQL}
${createEntriesTableSql('entries', true)}
${ENTRIES_V3_INDEXES_AND_VIEW_SQL}
`;

const MIGRATION_V2_TO_V3_SQL = `
${ROOMS_SCHEMA_SQL}
${createEntriesTableSql('entries_v3', false)}

INSERT INTO entries_v3 (
  id, kind, title, amount_cents, project_id, refund_of, quantity,
  merchant, note, occurred_on, created_at, updated_at,
  original_currency, original_amount_cents, exchange_rate,
  payment_channel, room_name, check_in_time, check_out_time, duration_minutes
)
SELECT
  id, kind, title, amount_cents, project_id, refund_of, quantity,
  merchant, note, occurred_on, created_at, updated_at,
  original_currency, original_amount_cents, exchange_rate,
  NULL, NULL, NULL, NULL, NULL
FROM entries;

DROP VIEW IF EXISTS entry_effects;
DROP TABLE entries;
ALTER TABLE entries_v3 RENAME TO entries;

${ENTRIES_V3_INDEXES_AND_VIEW_SQL}
`;

const MIGRATION_V1_TO_V2_SQL = `
CREATE TABLE ledger_v2 (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  opening_cents INTEGER NOT NULL CHECK (opening_cents BETWEEN 0 AND 99999999999),
  opened_on TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'CNY' CHECK (currency IN (${CURRENCY_SQL_LIST}))
) STRICT;

INSERT INTO ledger_v2 (id, opening_cents, opened_on, currency)
SELECT id, opening_cents, opened_on, currency FROM ledger;

DROP TABLE ledger;
ALTER TABLE ledger_v2 RENAME TO ledger;

ALTER TABLE entries ADD COLUMN original_currency TEXT;
ALTER TABLE entries ADD COLUMN original_amount_cents INTEGER;
ALTER TABLE entries ADD COLUMN exchange_rate TEXT;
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

  let version = currentVersion;

  if (version === 0) {
    await conn.withTransactionAsync(async () => {
      await conn.execAsync(MIGRATION_FRESH_V3_SQL);
      await conn.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION};`);
    });
  } else {
    if (version === 1) {
      await conn.withTransactionAsync(async () => {
        await conn.execAsync(MIGRATION_V1_TO_V2_SQL);
        const fkIssues = await conn.getAllAsync<Record<string, unknown>>('PRAGMA foreign_key_check;');
        if (fkIssues.length > 0) {
          throw new LedgerError('CONSISTENCY_ERROR', '数据库升级 v2 外键校验失败，已保留原数据');
        }
        await conn.execAsync('PRAGMA user_version = 2;');
      });
      version = 2;
    }

    if (version === 2) {
      await conn.execAsync('PRAGMA foreign_keys = OFF;');
      try {
        await conn.withTransactionAsync(async () => {
          await conn.execAsync(MIGRATION_V2_TO_V3_SQL);
          const fkIssues = await conn.getAllAsync<Record<string, unknown>>(
            'PRAGMA foreign_key_check;',
          );
          if (fkIssues.length > 0) {
            throw new LedgerError('CONSISTENCY_ERROR', '数据库升级 v3 外键校验失败，已保留原数据');
          }
          await conn.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION};`);
        });
      } finally {
        await conn.execAsync('PRAGMA foreign_keys = ON;');
      }

      const restoredFkRow = await conn.getFirstAsync<{ foreign_keys: number }>(
        'PRAGMA foreign_keys;',
      );
      if (!restoredFkRow || restoredFkRow.foreign_keys !== 1) {
        throw new LedgerError('CONSISTENCY_ERROR', '数据库升级 v3 后未能恢复外键约束');
      }
    }
  }

  return SCHEMA_VERSION;
}
