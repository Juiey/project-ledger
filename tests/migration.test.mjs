import assert from 'node:assert/strict';
import test from 'node:test';

import { createMemorySqliteConnection, loadModule } from './helpers.mjs';

const { migrateDatabase, SCHEMA_VERSION } = loadModule('db/migrate.js');

test('migrateDatabase initializes schema v1 with foreign keys and STRICT tables, and is idempotent', async () => {
  const conn = createMemorySqliteConnection();
  try {
    const v1 = await migrateDatabase(conn);
    assert.equal(v1, SCHEMA_VERSION);

    const fk = await conn.getFirstAsync('PRAGMA foreign_keys;');
    assert.equal(fk.foreign_keys, 1);

    const userVersion = await conn.getFirstAsync('PRAGMA user_version;');
    assert.equal(userVersion.user_version, 1);

    // Re-running migration is safe and idempotent
    const v2 = await migrateDatabase(conn);
    assert.equal(v2, 1);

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
