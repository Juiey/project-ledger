import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buildRoot = path.resolve(__dirname, '../.expo/test-dist/src');
const require = createRequire(import.meta.url);

export function loadModule(relPath) {
  return require(path.join(buildRoot, relPath));
}

export function createMemorySqliteConnection() {
  const db = new DatabaseSync(':memory:');
  let inTx = false;

  return {
    rawDb: db,
    async execAsync(sql) {
      db.exec(sql);
    },
    async runAsync(sql, params = []) {
      const stmt = db.prepare(sql);
      const res = stmt.run(...params);
      return { changes: Number(res.changes ?? 0) };
    },
    async getFirstAsync(sql, params = []) {
      const stmt = db.prepare(sql);
      const row = stmt.get(...params);
      return row === undefined ? null : { ...row };
    },
    async getAllAsync(sql, params = []) {
      const stmt = db.prepare(sql);
      return stmt.all(...params).map(r => ({ ...r }));
    },
    async withTransactionAsync(task) {
      if (inTx) {
        return task();
      }
      db.exec('BEGIN IMMEDIATE;');
      inTx = true;
      try {
        await task();
        db.exec('COMMIT;');
      } catch (err) {
        try {
          db.exec('ROLLBACK;');
        } catch {
          // ignore rollback error
        }
        throw err;
      } finally {
        inTx = false;
      }
    },
    async closeAsync() {
      db.close();
    },
  };
}

export async function createTestStore(options = {}) {
  const { LedgerStore } = loadModule('db/ledger-store.js');
  const conn = createMemorySqliteConnection();
  let tick = 1_700_000_000_000;
  let seq = 1;
  const store = new LedgerStore(conn, {
    getToday: options.getToday ?? (() => '2026-12-14'),
    nowMs: options.nowMs ?? (() => (tick += 1000)),
    generateId: options.generateId ?? (() => `id-${seq++}`),
  });
  await store.init();
  return { store, conn };
}
