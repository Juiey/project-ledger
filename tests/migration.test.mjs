import assert from 'node:assert/strict';
import test from 'node:test';

import { createMemorySqliteConnection, loadModule } from './helpers.mjs';

const { migrateDatabase, SCHEMA_VERSION } = loadModule('db/migrate.js');

test('migrateDatabase initializes schema v2 with foreign keys and STRICT tables, and is idempotent', async () => {
  const conn = createMemorySqliteConnection();
  try {
    const v1 = await migrateDatabase(conn);
    assert.equal(v1, SCHEMA_VERSION);
    assert.equal(SCHEMA_VERSION, 2);

    const fk = await conn.getFirstAsync('PRAGMA foreign_keys;');
    assert.equal(fk.foreign_keys, 1);

    const userVersion = await conn.getFirstAsync('PRAGMA user_version;');
    assert.equal(userVersion.user_version, 2);

    // Re-running migration is safe and idempotent
    const v2 = await migrateDatabase(conn);
    assert.equal(v2, 2);

    // SQLite schema constraints enforce zero-amount and unknown-project rejection at DB level
    await conn.runAsync(
      "INSERT INTO ledger (id, opening_cents, opened_on, currency) VALUES (1, 0, '2026-12-01', 'CNY');",
    );

    await assert.rejects(
      () =>
        conn.runAsync(
          `INSERT INTO entries (id, kind, title, amount_cents, project_id, refund_of, quantity, occurred_on, created_at, updated_at)
           VALUES ('e0', 'expense', '零元测试', 0, NULL, NULL, 1, '2026-12-01', 1, 1);`,
        ),
      /CHECK constraint failed/i,
    );

    await assert.rejects(
      () =>
        conn.runAsync(
          `INSERT INTO entries (id, kind, title, amount_cents, project_id, refund_of, quantity, occurred_on, created_at, updated_at)
           VALUES ('e1', 'expense', '未知项目', 100, 'missing-project', NULL, 1, '2026-12-01', 1, 1);`,
        ),
      /FOREIGN KEY constraint failed/i,
    );

    // Partial foreign-currency fields must be rejected by DB CHECK constraint
    await assert.rejects(
      () =>
        conn.runAsync(
          `INSERT INTO entries (id, kind, title, amount_cents, project_id, refund_of, quantity, occurred_on, original_currency, created_at, updated_at)
           VALUES ('e2', 'expense', '残缺外币字段', 100, NULL, NULL, 1, '2026-12-01', 'USD', 1, 1);`,
        ),
      /CHECK constraint failed/i,
    );
  } finally {
    await conn.closeAsync();
  }
});

test('migrateDatabase upgrades existing v1 database to v2 without losing any data', async () => {
  const conn = createMemorySqliteConnection();
  try {
    await conn.execAsync(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE ledger (
        id            INTEGER PRIMARY KEY CHECK (id = 1),
        opening_cents INTEGER NOT NULL CHECK (opening_cents >= 0),
        opened_on     TEXT    NOT NULL,
        currency      TEXT    NOT NULL DEFAULT 'CNY' CHECK (currency = 'CNY')
      ) STRICT;
      CREATE TABLE projects (
        id            TEXT    PRIMARY KEY,
        name          TEXT    NOT NULL CHECK (length(trim(name)) > 0),
        budget_cents  INTEGER NOT NULL CHECK (budget_cents > 0),
        archived_at   INTEGER,
        created_at    INTEGER NOT NULL,
        updated_at    INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE entries (
        id            TEXT    PRIMARY KEY,
        kind          TEXT    NOT NULL CHECK (kind IN ('expense', 'income', 'refund')),
        title         TEXT    NOT NULL CHECK (length(trim(title)) > 0),
        amount_cents  INTEGER NOT NULL CHECK (amount_cents > 0),
        project_id    TEXT    REFERENCES projects(id) ON DELETE RESTRICT,
        refund_of     TEXT    REFERENCES entries(id)  ON DELETE RESTRICT,
        quantity      INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
        merchant      TEXT,
        note          TEXT,
        occurred_on   TEXT    NOT NULL,
        created_at    INTEGER NOT NULL,
        updated_at    INTEGER NOT NULL,
        CHECK (kind <> 'income'  OR (project_id IS NULL AND refund_of IS NULL AND quantity = 1)),
        CHECK (kind <> 'refund'  OR (project_id IS NULL AND refund_of IS NOT NULL AND quantity = 1)),
        CHECK (kind <> 'expense' OR refund_of IS NULL)
      ) STRICT;
      INSERT INTO ledger (id, opening_cents, opened_on, currency) VALUES (1, 200000, '2026-12-14', 'CNY');
      INSERT INTO projects (id, name, budget_cents, archived_at, created_at, updated_at) VALUES ('p1', '棋牌室', 200000, NULL, 1, 1);
      INSERT INTO entries (id, kind, title, amount_cents, project_id, refund_of, quantity, occurred_on, created_at, updated_at)
        VALUES ('e1', 'expense', '招牌', 27800, 'p1', NULL, 1, '2026-12-14', 1, 1);
      PRAGMA user_version = 1;
    `);

    const migrated = await migrateDatabase(conn);
    assert.equal(migrated, 2);

    const ledgerRow = await conn.getFirstAsync('SELECT * FROM ledger WHERE id = 1;');
    assert.equal(ledgerRow.opening_cents, 200000);
    assert.equal(ledgerRow.currency, 'CNY');

    const entryRow = await conn.getFirstAsync('SELECT * FROM entries WHERE id = ?;', ['e1']);
    assert.equal(entryRow.title, '招牌');
    assert.equal(entryRow.original_currency, null);
    assert.equal(entryRow.original_amount_cents, null);
    assert.equal(entryRow.exchange_rate, null);

    // Can now switch base currency and write foreign-currency entries
    await conn.runAsync("UPDATE ledger SET currency = 'USD' WHERE id = 1;");
    await conn.runAsync(
      `INSERT INTO entries (
         id, kind, title, amount_cents, project_id, refund_of, quantity,
         occurred_on, original_currency, original_amount_cents, exchange_rate, created_at, updated_at
       ) VALUES ('e2', 'expense', '东京配件', 3350, 'p1', NULL, 1, '2026-12-14', 'JPY', 500000, '0.0067', 2, 2);`,
    );
    const fxRow = await conn.getFirstAsync('SELECT * FROM entries WHERE id = ?;', ['e2']);
    assert.equal(fxRow.original_currency, 'JPY');
    assert.equal(fxRow.original_amount_cents, 500000);
    assert.equal(fxRow.exchange_rate, '0.0067');
  } finally {
    await conn.closeAsync();
  }
});

test('migrateDatabase rejects newer database versions without wiping data', async () => {
  const conn = createMemorySqliteConnection();
  try {
    await migrateDatabase(conn);
    await conn.runAsync(
      "INSERT INTO ledger (id, opening_cents, opened_on, currency) VALUES (1, 50000, '2026-12-01', 'CNY');",
    );
    await conn.execAsync('PRAGMA user_version = 99;');

    await assert.rejects(() => migrateDatabase(conn), /高于应用支持版本/);

    const existing = await conn.getFirstAsync('SELECT opening_cents FROM ledger WHERE id = 1;');
    assert.equal(existing.opening_cents, 50000);
  } finally {
    await conn.closeAsync();
  }
});
