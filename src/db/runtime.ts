import * as Crypto from 'expo-crypto';
import * as SQLite from 'expo-sqlite';

import { LedgerStore } from './ledger-store';
import { createExpoSqliteConnection } from './sqlite';

const DATABASE_NAME = 'project-ledger.db';

let storePromise: Promise<LedgerStore> | null = null;

export function generateDraftId(): string {
  return Crypto.randomUUID();
}

export async function getRuntimeLedgerStore(): Promise<LedgerStore> {
  if (!storePromise) {
    storePromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
      const conn = createExpoSqliteConnection(db);
      const store = new LedgerStore(conn, {
        generateId: () => Crypto.randomUUID(),
      });
      try {
        await store.init();
        return store;
      } catch (err) {
        try {
          await conn.closeAsync();
        } catch {
          // Preserve original error
        }
        throw err;
      }
    })().catch(err => {
      storePromise = null;
      throw err;
    });
  }
  return storePromise;
}

export function resetRuntimeLedgerStorePromise(): void {
  storePromise = null;
}
