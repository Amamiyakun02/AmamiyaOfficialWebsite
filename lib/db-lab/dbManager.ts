// Pembungkus worker sql.js di main thread (Database Lab).
// Cancel query: sql.js tidak punya API batal — bila exec melewati
// timeout, worker di-terminate, worker baru dibuat, dan basis data
// dipulihkan dari cadangan export terakhir (diperbarui sesudah
// setiap exec yang mengubah data / menjalankan DDL-DML).
import type { DbSchema } from "./db.worker";

export type { DbSchema };
export type ExecResult = {
  columns: string[];
  rows: unknown[][];
  modified: number;
};

type Pending = {
  resolve: (value: never) => void;
  reject: (err: Error) => void;
};

const MUTATION_RE = /\b(CREATE|DROP|ALTER|INSERT|UPDATE|DELETE|REPLACE|VACUUM)\b/i;

function toBytes(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (Array.isArray(raw)) return Uint8Array.from(raw as number[]);
  return new Uint8Array();
}

export class DatabaseLabManager {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private backup: Uint8Array | null = null;

  private ensureWorker(): Promise<void> {
    if (this.worker && this.readyPromise) return this.readyPromise;
    const worker = new Worker(new URL("./db.worker.ts", import.meta.url), {
      type: "module",
    });
    this.worker = worker;
    this.readyPromise = new Promise<void>((resolve, reject) => {
      const onMessage = (event: MessageEvent<Record<string, unknown>>) => {
        const data = event.data;
        if (data.type === "ready") {
          resolve();
          return;
        }
        if (data.type === "init-error") {
          reject(new Error(String(data.error ?? "Worker gagal dimulai.")));
          return;
        }
        const id = typeof data.id === "number" ? data.id : null;
        if (id === null) return;
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        if (data.ok) entry.resolve(data as never);
        else entry.reject(new Error(String(data.error ?? "Kesalahan worker.")));
      };
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", (event) => {
        const err = new Error(event.message || "Worker mengalami kesalahan.");
        for (const entry of this.pending.values()) entry.reject(err);
        this.pending.clear();
        reject(err);
      });
    });
    return this.readyPromise;
  }

  private async call(
    message: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    await this.ensureWorker();
    const id = this.nextId++;
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (value: never) => void,
        reject,
      });
      this.worker?.postMessage({ ...message, id });
    });
  }

  private async callWithTimeout(
    message: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<Record<string, unknown>> {
    await this.ensureWorker();
    const id = this.nextId++;
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("__DBLAB_TIMEOUT__"));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: ((value: never) => {
          window.clearTimeout(timer);
          resolve(value);
        }) as (value: never) => void,
        reject: (err: Error) => {
          window.clearTimeout(timer);
          reject(err);
        },
      });
      this.worker?.postMessage({ ...message, id });
    });
  }

  private async respawnWithRestore(): Promise<void> {
    this.worker?.terminate();
    this.worker = null;
    this.readyPromise = null;
    for (const entry of this.pending.values()) {
      entry.reject(new Error("Worker dimulai ulang."));
    }
    this.pending.clear();
    await this.ensureWorker();
    if (this.backup) {
      await this.call({ type: "import", bytes: this.backup });
    }
  }

  private async refreshBackup(): Promise<void> {
    try {
      const res = await this.call({ type: "export" });
      this.backup = toBytes(res.bytes);
    } catch {
      /* cadangan lama tetap dipakai — bukan kegagalan kueri */
    }
  }

  async executeQuery(sql: string, timeoutMs = 5000): Promise<ExecResult> {
    let res: Record<string, unknown>;
    try {
      res = await this.callWithTimeout({ type: "exec", sql }, timeoutMs);
    } catch (err) {
      if (err instanceof Error && err.message === "__DBLAB_TIMEOUT__") {
        await this.respawnWithRestore();
        throw new Error(
          `Kueri melewati ${Math.round(timeoutMs / 1000)} detik dan dibatalkan. Basis data dipulihkan ke keadaan terakhir sebelum kueri ini.`,
        );
      }
      throw err;
    }
    const result: ExecResult = {
      columns: (res.columns as string[]) ?? [],
      rows: (res.rows as unknown[][]) ?? [],
      modified: typeof res.modified === "number" ? res.modified : 0,
    };
    if (result.modified > 0 || MUTATION_RE.test(sql)) {
      await this.refreshBackup();
    }
    return result;
  }

  async getLocalSchema(): Promise<DbSchema> {
    const res = await this.call({ type: "schema" });
    return (res.schema as DbSchema) ?? { tables: [] };
  }

  async getSizeBytes(): Promise<number> {
    const res = await this.call({ type: "export" });
    return toBytes(res.bytes).length;
  }

  async resetDatabase(): Promise<void> {
    await this.call({ type: "reset" });
    this.backup = null;
    await this.refreshBackup();
  }
}

// Nama basis data lab — basis data SQLite-nya sendiri anonim
// (in-memory di worker), nama ini identitasnya untuk user:
// ditampilkan di bilah status agar user selalu tahu sedang
// berada di basis data apa (atau tidak terhubung sama sekali).
export const DB_NAME = "lab.db";

export const dbManager = new DatabaseLabManager();

// Potong hasil kueri untuk konteks AI: maksimal 50 baris DAN
// representasi teks maksimal 5 KB (mana yang tercapai lebih dulu).
export function truncateResult(
  columns: string[],
  rows: unknown[][],
  maxRows = 50,
  maxChars = 5 * 1024,
): string {
  const shown = rows.slice(0, maxRows);
  const lines: string[] = [columns.join(" | ")];
  for (const row of shown) {
    lines.push(
      row.map((v) => (v === null || v === undefined ? "NULL" : String(v))).join(" | "),
    );
  }
  if (rows.length > shown.length) {
    lines.push(`(… ${shown.length} dari ${rows.length} baris)`);
  }
  let text = lines.join("\n");
  if (text.length > maxChars) {
    text = `${text.slice(0, maxChars)}\n(…terpotong pada 5 KB)`;
  }
  return text;
}
