import assert from 'node:assert/strict';
import test from 'node:test';

import { createMemorySqliteConnection, loadModule } from './helpers.mjs';

const { migrateDatabase, SCHEMA_VERSION } = loadModule('db/migrate.js');
const { LedgerStore } = loadModule('db/ledger-store.js');

test('migrateDatabase initializes schema v3 with foreign keys, STRICT tables, rooms table, and entry constraints, and is idempotent', async () => {
  const conn = createMemorySqliteConnection();
  try {
    const v1 = await migrateDatabase(conn);
    assert.equal(v1, SCHEMA_VERSION);
    assert.equal(SCHEMA_VERSION, 3);

    const fk = await conn.getFirstAsync('PRAGMA foreign_keys;');
    assert.equal(fk.foreign_keys, 1);

    const userVersion = await conn.getFirstAsync('PRAGMA user_version;');
    assert.equal(userVersion.user_version, 3);

    // Re-running migration is safe and idempotent
    const v2 = await migrateDatabase(conn);
    assert.equal(v2, 3);

    // SQLite schema constraints enforce zero-amount and unknown-project rejection at DB level
    await conn.runAsync(
      "INSERT INTO ledger (id, opening_cents, opened_on, currency) VALUES (1, 0, '2026-12-01', 'CNY');",
    );
    await conn.runAsync(
      "INSERT INTO projects (id, name, budget_cents, archived_at, created_at, updated_at) VALUES ('p1', '棋牌室', 500000, NULL, 1, 1);",
    );

    // rooms table enforces non-empty name and unique room name index
    await conn.runAsync(
      "INSERT INTO rooms (id, name, sort_order, created_at, updated_at) VALUES ('r1', '888', 0, 1, 1);",
    );
    await assert.rejects(
      () =>
        conn.runAsync(
          "INSERT INTO rooms (id, name, sort_order, created_at, updated_at) VALUES ('r2', '888', 1, 2, 2);",
        ),
      /UNIQUE constraint failed/i,
    );
    await assert.rejects(
      () =>
        conn.runAsync(
          "INSERT INTO rooms (id, name, sort_order, created_at, updated_at) VALUES ('r3', '   ', 2, 2, 2);",
        ),
      /CHECK constraint failed/i,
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

    // Income allows project_id, payment_channel, room_name, and paired session fields
    await conn.runAsync(
      `INSERT INTO entries (
         id, kind, title, amount_cents, project_id, refund_of, quantity,
         occurred_on, payment_channel, room_name, check_in_time, check_out_time, duration_minutes,
         created_at, updated_at
       ) VALUES ('i-proj', 'income', '888房 · 房费', 28000, 'p1', NULL, 1, '2026-12-01', 'wechat', '888', '22:00', '02:30', 270, 1, 1);`,
    );

    // Expense and refund must NOT carry payment_channel / room_name / session fields
    await assert.rejects(
      () =>
        conn.runAsync(
          `INSERT INTO entries (
             id, kind, title, amount_cents, project_id, refund_of, quantity,
             occurred_on, payment_channel, created_at, updated_at
           ) VALUES ('e-bad-ch', 'expense', '支出带渠道', 1000, 'p1', NULL, 1, '2026-12-01', 'wechat', 1, 1);`,
        ),
      /CHECK constraint failed/i,
    );
    await assert.rejects(
      () =>
        conn.runAsync(
          `INSERT INTO entries (
             id, kind, title, amount_cents, project_id, refund_of, quantity,
             occurred_on, room_name, created_at, updated_at
           ) VALUES ('e-bad-room', 'expense', '支出带房间', 1000, 'p1', NULL, 1, '2026-12-01', '888', 1, 1);`,
        ),
      /CHECK constraint failed/i,
    );
    await conn.runAsync(
      `INSERT INTO entries (id, kind, title, amount_cents, project_id, refund_of, quantity, occurred_on, created_at, updated_at)
       VALUES ('e-ok', 'expense', '麻将桌', 10000, 'p1', NULL, 1, '2026-12-01', 1, 1);`,
    );
    await assert.rejects(
      () =>
        conn.runAsync(
          `INSERT INTO entries (
             id, kind, title, amount_cents, project_id, refund_of, quantity,
             occurred_on, payment_channel, created_at, updated_at
           ) VALUES ('r-bad-ch', 'refund', '退款带渠道', 1000, NULL, 'e-ok', 1, '2026-12-01', 'cash', 1, 1);`,
        ),
      /CHECK constraint failed/i,
    );

    // Unsupported payment_channel and incomplete/out-of-range session fields rejected
    await assert.rejects(
      () =>
        conn.runAsync(
          `INSERT INTO entries (
             id, kind, title, amount_cents, project_id, refund_of, quantity,
             occurred_on, payment_channel, created_at, updated_at
           ) VALUES ('i-bad-ch', 'income', '非法渠道', 1000, NULL, NULL, 1, '2026-12-01', 'bank', 1, 1);`,
        ),
      /CHECK constraint failed/i,
    );
    await assert.rejects(
      () =>
        conn.runAsync(
          `INSERT INTO entries (
             id, kind, title, amount_cents, project_id, refund_of, quantity,
             occurred_on, check_in_time, created_at, updated_at
           ) VALUES ('i-half-sess', 'income', '缺离场时间', 1000, NULL, NULL, 1, '2026-12-01', '22:00', 1, 1);`,
        ),
      /CHECK constraint failed/i,
    );
    await assert.rejects(
      () =>
        conn.runAsync(
          `INSERT INTO entries (
             id, kind, title, amount_cents, project_id, refund_of, quantity,
             occurred_on, check_in_time, check_out_time, duration_minutes, created_at, updated_at
           ) VALUES ('i-bad-dur', 'income', '超长时段', 1000, NULL, NULL, 1, '2026-12-01', '22:00', '22:00', 1441, 1, 1);`,
        ),
      /CHECK constraint failed/i,
    );

    // entry_effects view exposes income_delta accurately
    await conn.runAsync(
      `INSERT INTO entries (id, kind, title, amount_cents, project_id, refund_of, quantity, occurred_on, created_at, updated_at)
       VALUES ('r-ok', 'refund', '配件退款', 2000, NULL, 'e-ok', 1, '2026-12-02', 1, 1);`,
    );
    const incEff = await conn.getFirstAsync('SELECT * FROM entry_effects WHERE id = ?;', ['i-proj']);
    assert.equal(incEff.effective_project_id, 'p1');
    assert.equal(incEff.cash_delta, 28000);
    assert.equal(incEff.cost_delta, 0);
    assert.equal(incEff.income_delta, 28000);

    const refEff = await conn.getFirstAsync('SELECT * FROM entry_effects WHERE id = ?;', ['r-ok']);
    assert.equal(refEff.effective_project_id, 'p1');
    assert.equal(refEff.cost_delta, -2000);
    assert.equal(refEff.income_delta, 0);
  } finally {
    await conn.closeAsync();
  }
});

test('migrateDatabase upgrades existing v2 database with linked refunds to v3 losslessly', async () => {
  const conn = createMemorySqliteConnection();
  try {
    await conn.execAsync(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE ledger (
        id            INTEGER PRIMARY KEY CHECK (id = 1),
        opening_cents INTEGER NOT NULL CHECK (opening_cents >= 0),
        opened_on     TEXT    NOT NULL,
        currency      TEXT    NOT NULL DEFAULT 'CNY' CHECK (currency IN ('CNY','USD','HKD','EUR','JPY','GBP','SGD','AUD','CAD','KRW','TWD'))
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
        id                    TEXT    PRIMARY KEY,
        kind                  TEXT    NOT NULL CHECK (kind IN ('expense', 'income', 'refund')),
        title                 TEXT    NOT NULL CHECK (length(trim(title)) > 0),
        amount_cents          INTEGER NOT NULL CHECK (amount_cents BETWEEN 1 AND 99999999999),
        project_id            TEXT    REFERENCES projects(id) ON DELETE RESTRICT,
        refund_of             TEXT    REFERENCES entries(id)  ON DELETE RESTRICT,
        quantity              INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
        merchant              TEXT,
        note                  TEXT,
        occurred_on           TEXT    NOT NULL,
        created_at            INTEGER NOT NULL,
        updated_at            INTEGER NOT NULL,
        original_currency     TEXT,
        original_amount_cents INTEGER,
        exchange_rate         TEXT,
        CHECK (kind <> 'income'  OR (project_id IS NULL AND refund_of IS NULL AND quantity = 1)),
        CHECK (kind <> 'refund'  OR (project_id IS NULL AND refund_of IS NOT NULL AND quantity = 1)),
        CHECK (kind <> 'expense' OR refund_of IS NULL)
      ) STRICT;
      CREATE VIEW entry_effects AS
      SELECT e.id, e.kind, e.occurred_on,
             CASE WHEN e.kind = 'refund' THEN original.project_id ELSE e.project_id END AS effective_project_id,
             CASE WHEN e.kind = 'expense' THEN -e.amount_cents ELSE e.amount_cents END AS cash_delta,
             CASE WHEN e.kind = 'expense' THEN e.amount_cents WHEN e.kind = 'refund' THEN -e.amount_cents ELSE 0 END AS cost_delta
      FROM entries AS e LEFT JOIN entries AS original ON original.id = e.refund_of;

      INSERT INTO ledger (id, opening_cents, opened_on, currency) VALUES (1, 500000, '2026-12-01', 'CNY');
      INSERT INTO projects (id, name, budget_cents, archived_at, created_at, updated_at) VALUES ('p1', '棋牌室筹备', 300000, NULL, 1, 1);
      INSERT INTO entries (id, kind, title, amount_cents, project_id, refund_of, quantity, occurred_on, created_at, updated_at)
        VALUES ('e1', 'expense', '自动麻将机', 120000, 'p1', NULL, 1, '2026-12-02', 2, 2);
      INSERT INTO entries (id, kind, title, amount_cents, project_id, refund_of, quantity, occurred_on, created_at, updated_at)
        VALUES ('r1', 'refund', '麻将机安装返现', 10000, NULL, 'e1', 1, '2026-12-03', 3, 3);
      INSERT INTO entries (id, kind, title, amount_cents, project_id, refund_of, quantity, occurred_on, created_at, updated_at)
        VALUES ('i1', 'income', '试营业收入', 50000, NULL, NULL, 1, '2026-12-04', 4, 4);
      PRAGMA user_version = 2;
    `);

    const migrated = await migrateDatabase(conn);
    assert.equal(migrated, 3);

    const fk = await conn.getFirstAsync('PRAGMA foreign_keys;');
    assert.equal(fk.foreign_keys, 1);
    const fkIssues = await conn.getAllAsync('PRAGMA foreign_key_check;');
    assert.equal(fkIssues.length, 0);

    const roomsCount = await conn.getFirstAsync('SELECT COUNT(*) AS cnt FROM rooms;');
    assert.equal(roomsCount.cnt, 0);

    const rows = await conn.getAllAsync('SELECT * FROM entries ORDER BY created_at ASC;');
    assert.equal(rows.length, 3);
    assert.equal(rows[1].refund_of, 'e1');
    assert.equal(rows[2].payment_channel, null);
    assert.equal(rows[2].room_name, null);
    assert.equal(rows[2].duration_minutes, null);

    // Self-referencing ON DELETE RESTRICT on refund_of remains active after table rebuild
    await assert.rejects(
      () => conn.runAsync("DELETE FROM entries WHERE id = 'e1';"),
      /FOREIGN KEY constraint failed/i,
    );

    const refEff = await conn.getFirstAsync('SELECT * FROM entry_effects WHERE id = ?;', ['r1']);
    assert.equal(refEff.effective_project_id, 'p1');
    assert.equal(refEff.cost_delta, -10000);
    assert.equal(refEff.income_delta, 0);

    const incEff = await conn.getFirstAsync('SELECT * FROM entry_effects WHERE id = ?;', ['i1']);
    assert.equal(incEff.income_delta, 50000);

    // Project-linked income with channel/room/session now works on migrated v3 DB
    await conn.runAsync(
      `INSERT INTO entries (
         id, kind, title, amount_cents, project_id, refund_of, quantity,
         occurred_on, payment_channel, room_name, check_in_time, check_out_time, duration_minutes,
         created_at, updated_at
       ) VALUES ('i2', 'income', '888房 · 房费', 20000, 'p1', NULL, 1, '2026-12-05', 'alipay', '888', '20:00', '00:00', 240, 5, 5);`,
    );
    const i2Eff = await conn.getFirstAsync('SELECT * FROM entry_effects WHERE id = ?;', ['i2']);
    assert.equal(i2Eff.effective_project_id, 'p1');
    assert.equal(i2Eff.income_delta, 20000);

    // Directly wrap migrated DB in LedgerStore: update legacy v2 income ('i1') with project/channel/session, then delete it
    const store = new LedgerStore(conn, { getToday: () => '2026-12-14' });
    await store.init();
    const updatedLegacy = await store.updateEntry({
      id: 'i1',
      title: '',
      amountCents: 60000,
      projectId: 'p1',
      paymentChannel: 'wechat',
      roomName: '666',
      checkInTime: '21:00',
      checkOutTime: '01:30',
      occurredOn: '2026-12-04',
    });
    assert.equal(updatedLegacy.title, '666房 · 房费');
    assert.equal(updatedLegacy.effectiveProjectId, 'p1');
    assert.equal(updatedLegacy.paymentChannel, 'wechat');
    assert.equal(updatedLegacy.durationMinutes, 270);
    assert.equal((await store.getProject('p1')).incomeCents, 80000);

    await store.deleteEntry('i1');
    assert.equal(await store.getEntryDetail('i1'), null);
    assert.equal((await store.getProject('p1')).incomeCents, 20000);
  } finally {
    await conn.closeAsync();
  }
});

test('migrateDatabase v2 -> v3 rollback on foreign key failure restores PRAGMA foreign_keys = 1 and keeps user_version = 2', async () => {
  const conn = createMemorySqliteConnection();
  try {
    await conn.execAsync(`
      PRAGMA foreign_keys = OFF;
      CREATE TABLE ledger (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        opening_cents INTEGER NOT NULL,
        opened_on TEXT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'CNY'
      ) STRICT;
      CREATE TABLE projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        budget_cents INTEGER NOT NULL,
        archived_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE entries (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        project_id TEXT REFERENCES projects(id) ON DELETE RESTRICT,
        refund_of TEXT REFERENCES entries(id) ON DELETE RESTRICT,
        quantity INTEGER NOT NULL DEFAULT 1,
        merchant TEXT,
        note TEXT,
        occurred_on TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        original_currency TEXT,
        original_amount_cents INTEGER,
        exchange_rate TEXT
      ) STRICT;
      INSERT INTO ledger (id, opening_cents, opened_on, currency) VALUES (1, 10000, '2026-12-01', 'CNY');
      INSERT INTO entries (id, kind, title, amount_cents, project_id, refund_of, quantity, occurred_on, created_at, updated_at)
        VALUES ('e-orphan', 'expense', '孤儿项目支出', 5000, 'missing-p', NULL, 1, '2026-12-01', 1, 1);
      PRAGMA user_version = 2;
      PRAGMA foreign_keys = ON;
    `);

    await assert.rejects(() => migrateDatabase(conn), err => err.code === 'CONSISTENCY_ERROR');

    const fk = await conn.getFirstAsync('PRAGMA foreign_keys;');
    assert.equal(fk.foreign_keys, 1);
    const uv = await conn.getFirstAsync('PRAGMA user_version;');
    assert.equal(uv.user_version, 2);
    const row = await conn.getFirstAsync('SELECT id, title FROM entries WHERE id = ?;', ['e-orphan']);
    assert.equal(row.title, '孤儿项目支出');
    const roomsTbl = await conn.getFirstAsync(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'rooms';",
    );
    assert.equal(roomsTbl, null);
  } finally {
    await conn.closeAsync();
  }
});

test('migrateDatabase upgrades existing v1 database to v3 without losing any data', async () => {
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
    assert.equal(migrated, 3);

    const fk = await conn.getFirstAsync('PRAGMA foreign_keys;');
    assert.equal(fk.foreign_keys, 1);

    const ledgerRow = await conn.getFirstAsync('SELECT * FROM ledger WHERE id = 1;');
    assert.equal(ledgerRow.opening_cents, 200000);
    assert.equal(ledgerRow.currency, 'CNY');

    const entryRow = await conn.getFirstAsync('SELECT * FROM entries WHERE id = ?;', ['e1']);
    assert.equal(entryRow.title, '招牌');
    assert.equal(entryRow.original_currency, null);
    assert.equal(entryRow.original_amount_cents, null);
    assert.equal(entryRow.exchange_rate, null);
    assert.equal(entryRow.payment_channel, null);
    assert.equal(entryRow.room_name, null);
    assert.equal(entryRow.duration_minutes, null);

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
