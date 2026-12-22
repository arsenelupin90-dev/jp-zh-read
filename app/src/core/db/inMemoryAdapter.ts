import { DatabaseAdapter, SqlRunResult, SqliteFileCodec } from '../types';

type SqlJsDatabase = {
  run: (sql: string, params?: unknown[]) => void;
  exec: (sql: string, params?: unknown[]) => Array<{ columns: string[]; values: unknown[][] }>;
  prepare: (sql: string) => {
    bind: (params?: unknown[]) => boolean;
    step: () => boolean;
    getAsObject: () => Record<string, unknown>;
    free: () => void;
  };
  getRowsModified: () => number;
  export: () => Uint8Array;
  close: () => void;
};

type SqlJsStatic = {
  Database: new (data?: Uint8Array) => SqlJsDatabase;
};

let cachedSqlJsPromise: Promise<SqlJsStatic> | null = null;

async function loadSqlJs(): Promise<SqlJsStatic> {
  if (!cachedSqlJsPromise) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const initSqlJs = require('sql.js') as () => Promise<SqlJsStatic>;
    cachedSqlJsPromise = initSqlJs();
  }
  return cachedSqlJsPromise;
}

function normalizeParams(params?: unknown[]): unknown[] {
  if (!params) return [];
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

/**
 * Pure SQLite in-memory adapter powered by sql.js (WASM) for Jest tests.
 * Executes real SQLite queries identically to expo-sqlite on device.
 */
export class InMemoryDatabaseAdapter implements DatabaseAdapter {
  private db: SqlJsDatabase;
  private inTransaction = false;

  constructor(db: SqlJsDatabase) {
    this.db = db;
  }

  static async create(initialBytes?: Uint8Array): Promise<InMemoryDatabaseAdapter> {
    const SQL = await loadSqlJs();
    const db = initialBytes ? new SQL.Database(initialBytes) : new SQL.Database();
    return new InMemoryDatabaseAdapter(db);
  }

  async execAsync(sql: string): Promise<void> {
    this.db.run(sql);
  }

  async runAsync(sql: string, params?: unknown[]): Promise<SqlRunResult> {
    this.db.run(sql, normalizeParams(params));
    const changes = this.db.getRowsModified();
    let lastInsertRowId: number | undefined;
    try {
      const res = this.db.exec('SELECT last_insert_rowid() AS id');
      if (res.length > 0 && res[0].values.length > 0) {
        const val = res[0].values[0][0];
        if (typeof val === 'number') lastInsertRowId = val;
      }
    } catch {
      // ignore
    }
    return { changes, lastInsertRowId };
  }

  async getFirstAsync<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T | null> {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(normalizeParams(params));
      if (stmt.step()) {
        return stmt.getAsObject() as T;
      }
      return null;
    } finally {
      stmt.free();
    }
  }

  async getAllAsync<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    const rows: T[] = [];
    try {
      stmt.bind(normalizeParams(params));
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  async withTransactionAsync<T>(task: () => Promise<T>): Promise<T> {
    if (this.inTransaction) {
      return task();
    }
    this.inTransaction = true;
    this.db.run('BEGIN TRANSACTION');
    try {
      const result = await task();
      this.db.run('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.run('ROLLBACK');
      } catch {
        // ignore rollback failure if already aborted
      }
      throw err;
    } finally {
      this.inTransaction = false;
    }
  }

  exportBytes(): Uint8Array {
    return this.db.export();
  }

  close(): void {
    this.db.close();
  }
}

/**
 * SqliteFileCodec backed by sql.js for Node/Jest .apkg round-trip tests.
 */
export function createSqlJsFileCodec(): SqliteFileCodec {
  return {
    async createDatabase(build) {
      const adapter = await InMemoryDatabaseAdapter.create();
      try {
        await build(adapter);
        return adapter.exportBytes();
      } finally {
        adapter.close();
      }
    },
    async readDatabase<T>(bytes: Uint8Array, read: (adapter: DatabaseAdapter) => Promise<T>) {
      const adapter = await InMemoryDatabaseAdapter.create(bytes);
      try {
        return await read(adapter);
      } finally {
        adapter.close();
      }
    },
  };
}
