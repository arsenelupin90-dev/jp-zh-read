import { ContentPack, DatabaseAdapter } from '../types';
import { AppRepository } from './repository';

type ExpoSqliteDbLike = {
  execAsync: (sql: string) => Promise<void>;
  runAsync: (
    sql: string,
    params?: unknown[]
  ) => Promise<{ changes: number; lastInsertRowId: number }>;
  getFirstAsync: <T>(sql: string, params?: unknown[]) => Promise<T | null>;
  getAllAsync: <T>(sql: string, params?: unknown[]) => Promise<T[]>;
  withTransactionAsync: (task: () => Promise<void>) => Promise<void>;
};

export function createExpoSqliteAdapter(db: ExpoSqliteDbLike): DatabaseAdapter {
  let inTransaction = false;
  return {
    execAsync: (sql) => db.execAsync(sql),
    runAsync: (sql, params) => db.runAsync(sql, params ?? []),
    getFirstAsync: (sql, params) => db.getFirstAsync(sql, params ?? []),
    getAllAsync: (sql, params) => db.getAllAsync(sql, params ?? []),
    async withTransactionAsync<T>(task: () => Promise<T>): Promise<T> {
      if (inTransaction) {
        return task();
      }
      inTransaction = true;
      let result!: T;
      try {
        await db.withTransactionAsync(async () => {
          result = await task();
        });
        return result;
      } finally {
        inTransaction = false;
      }
    },
  };
}

let cachedInit: Promise<{
  repository: AppRepository;
  seeded: boolean;
  db: DatabaseAdapter;
}> | null = null;

/**
 * Opens the offline SQLite database on device, runs schema migrations,
 * creates default decks ("Tiếng Nhật", "Tiếng Trung"), and auto-seeds
 * app/assets/seed_pack.json on first boot.
 */
export function initializeAppDatabase(
  dbName: string = 'jp_zh_reader.db'
): Promise<{
  repository: AppRepository;
  seeded: boolean;
  db: DatabaseAdapter;
}> {
  if (cachedInit) return cachedInit;

  cachedInit = (async () => {
    // Lazy require so Node/Jest never loads native expo-sqlite
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const SQLite = require('expo-sqlite') as {
      openDatabaseAsync: (name: string) => Promise<ExpoSqliteDbLike>;
    };
    const nativeDb = await SQLite.openDatabaseAsync(dbName);
    try {
      await nativeDb.execAsync(
        'PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA cache_size = -16000; PRAGMA temp_store = MEMORY;'
      );
    } catch {
      // Ignore unsupported PRAGMAs on older/restricted SQLite builds
    }
    const adapter = createExpoSqliteAdapter(nativeDb);
    const repository = new AppRepository(adapter);

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const seedPack = require('../../../assets/seed_pack.json') as ContentPack;
    const { seeded } = await repository.initialize(seedPack);

    return { repository, seeded, db: adapter };
  })();

  return cachedInit;
}
