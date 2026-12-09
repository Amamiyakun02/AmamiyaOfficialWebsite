// Web Worker Database Lab: sql.js (SQLite WASM) berjalan di sini
// agar kueri berat tidak membekukan UI. Basis data hidup hanya di
// memori worker — menutup tab berarti basis data hilang. Pembatalan
// kueri ditangani manager di main thread dengan terminate + restore.
import initSqlJs, { type Database as SqlJsDatabase, type SqlJsStatic } from "sql.js";

type WorkerRequest = {
  id?: number;
  type: "exec" | "schema" | "export" | "import" | "reset";
  sql?: string;
  bytes?: Uint8Array | ArrayBuffer | number[];
};

// tsconfig situs tidak memuat lib "webworker", jadi permukaan
// global worker yang dipakai didefinisikan sempit di sini.
type WorkerScope = {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: unknown) => void;
};
const ctx = self as unknown as WorkerScope;

export type DbColumn = { name: string; type: string };
export type DbSchema = { tables: { name: string; columns: DbColumn[] }[] };

let SQL: SqlJsStatic | null = null;
let db: SqlJsDatabase | null = null;

function requireDb(): SqlJsDatabase {
  if (!db) throw new Error("Basis data belum siap.");
  return db;
}

function readSchema(database: SqlJsDatabase): DbSchema {
  const tables: DbSchema["tables"] = [];
  const found = database.exec(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  const names = found.length ? found[0].values.map((row) => String(row[0])) : [];
  for (const name of names) {
    const info = database.exec(`PRAGMA table_info("${name.replace(/"/g, '""')}")`);
    const columns: DbColumn[] = info.length
      ? info[0].values.map((row) => ({ name: String(row[1]), type: String(row[2] ?? "") }))
      : [];
    tables.push({ name, columns });
  }
  return { tables };
}

ctx.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, type } = event.data;
  try {
    const database = requireDb();
    if (type === "exec") {
      const results = database.exec(event.data.sql ?? "");
      const last = results.length ? results[results.length - 1] : null;
      ctx.postMessage({
        id,
        ok: true,
        columns: last ? last.columns : [],
        rows: last ? last.values : [],
        modified: database.getRowsModified(),
      });
    } else if (type === "schema") {
      ctx.postMessage({ id, ok: true, schema: readSchema(database) });
    } else if (type === "export") {
      ctx.postMessage({ id, ok: true, bytes: database.export() });
    } else if (type === "import") {
      const raw = event.data.bytes;
      const bytes =
        raw instanceof Uint8Array
          ? raw
          : raw instanceof ArrayBuffer
            ? new Uint8Array(raw)
            : Uint8Array.from(raw ?? []);
      database.close();
      db = new (SQL as SqlJsStatic).Database(bytes);
      ctx.postMessage({ id, ok: true });
    } else if (type === "reset") {
      database.close();
      db = new (SQL as SqlJsStatic).Database();
      ctx.postMessage({ id, ok: true });
    }
  } catch (err) {
    ctx.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};

initSqlJs({ locateFile: () => "/sql-wasm.wasm" })
  .then((sql) => {
    SQL = sql;
    db = new sql.Database();
    ctx.postMessage({ type: "ready" });
  })
  .catch((err: unknown) => {
    ctx.postMessage({
      type: "init-error",
      error: err instanceof Error ? err.message : String(err),
    });
  });
