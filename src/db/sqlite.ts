export type SqlBindValue = string | number | null;

export interface SqlConnection {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: SqlBindValue[]): Promise<{ changes: number }>;
  getFirstAsync<T>(sql: string, params?: SqlBindValue[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params?: SqlBindValue[]): Promise<T[]>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
  closeAsync(): Promise<void>;
}

/**
 * Minimal structural subset of expo-sqlite's SQLiteDatabase so this module
 * stays cleanly decouplable for Node.js tests without importing native Expo code.
 */
export interface ExpoSqliteDatabaseLike {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params: SqlBindValue[]): Promise<{ changes: number }>;
  getFirstAsync<T>(source: string, params: SqlBindValue[]): Promise<T | null>;
  getAllAsync<T>(source: string, params: SqlBindValue[]): Promise<T[]>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
  closeAsync(): Promise<void>;
}

export function createExpoSqliteConnection(db: ExpoSqliteDatabaseLike): SqlConnection {
  return {
    execAsync: (sql: string) => db.execAsync(sql),
    runAsync: (sql: string, params: SqlBindValue[] = []) => db.runAsync(sql, params),
    getFirstAsync: <T>(sql: string, params: SqlBindValue[] = []) => db.getFirstAsync<T>(sql, params),
    getAllAsync: <T>(sql: string, params: SqlBindValue[] = []) => db.getAllAsync<T>(sql, params),
    withTransactionAsync: (task: () => Promise<void>) => db.withTransactionAsync(task),
    closeAsync: () => db.closeAsync(),
  };
}
