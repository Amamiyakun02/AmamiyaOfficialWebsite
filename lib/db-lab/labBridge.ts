// Bridge Web Build Experiment × Database Lab (Fase 1, blueprint
// 6 Des 2026): aplikasi HTML buatan user berjalan di iframe
// sandbox (allow-scripts, TANPA allow-same-origin) dan mengakses
// basis data eksperimennya lewat JSON-RPC 2.0 over postMessage.
// Induk (DbLabHub/WebBuildLab) adalah penjaga gerbang: memeriksa
// sumber pesan, ikatan eksperimen, mode izin, dan ukuran hasil.
// Semua tetap 100% lokal di browser — tidak ada lalu lintas ke
// server dari bridge ini.

export type BridgeEngine = "sql" | "vector" | "doc" | "cache";

export type BridgeHandle = {
  engine: BridgeEngine;
  query?: (
    sql: string,
    args?: unknown[],
  ) => Promise<{ columns: string[]; rows: unknown[][]; modified: number }>;
  add?: (title: string, content: string) => Promise<{ ok: true }>;
  search?: (
    q: string,
    limit?: number,
  ) => Promise<{ hits: { title: string; content: string; score: number }[] }>;
  insert?: (doc: Record<string, unknown>) => Promise<Record<string, unknown>>;
  find?: (q?: string) => Promise<{ items: Record<string, unknown>[]; total: number }>;
  get?: (key: string) => Promise<{ value: string | null }>;
  set?: (key: string, value: string, exSeconds?: number) => Promise<{ ok: true }>;
  del?: (key: string) => Promise<{ deleted: number }>;
};

// Registry handle eksperimen yang sedang ter-mount, dikunci per
// nama eksperimen: window.AmamiyaLab.experiments[nama] = handle.
type LabWindow = {
  AmamiyaLab?: { experiments?: Record<string, BridgeHandle> };
};

export function getExperimentHandle(name: string): BridgeHandle | undefined {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as LabWindow;
  return w.AmamiyaLab?.experiments?.[name];
}

export function registerExperimentHandle(name: string, handle: BridgeHandle) {
  const w = window as unknown as LabWindow;
  w.AmamiyaLab = w.AmamiyaLab ?? {};
  w.AmamiyaLab.experiments = w.AmamiyaLab.experiments ?? {};
  w.AmamiyaLab.experiments[name] = handle;
}

export function unregisterExperimentHandle(name: string, handle: BridgeHandle) {
  const w = window as unknown as LabWindow;
  if (w.AmamiyaLab?.experiments?.[name] === handle) {
    delete w.AmamiyaLab.experiments[name];
  }
}

// Klasifikasi tulis untuk SQL (pola yang sama dengan dbManager).
export const BRIDGE_MUTATION_RE =
  /\b(CREATE|DROP|ALTER|INSERT|UPDATE|DELETE|REPLACE|VACUUM)\b/i;
// DROP/TRUNCATE ditolak mutlak dari bridge di semua mode.
export const BRIDGE_FORBIDDEN_RE = /\b(DROP|TRUNCATE)\b/i;

// SDK yang disuntikkan ke iframe: hanya membungkus postMessage
// JSON-RPC + mencocokkan id ↔ Promise. Tanpa logika database.
export const LABDB_SDK = `
window.LabDB = (() => {
  let seq = 0;
  const pending = new Map();
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (!m || m.jsonrpc !== "2.0" || m.id == null) return;
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) {
      const err = new Error(m.error.message || ("LabDB error " + m.error.code));
      err.code = m.error.code;
      p.reject(err);
    } else {
      p.resolve(m.result);
    }
  });
  const call = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      parent.postMessage({ jsonrpc: "2.0", id, method, params: params || {} }, "*");
    });
  return {
    info: () => call("lab.info", {}),
    query: (sql, args) => call("db.query", { sql, args }),
    add: (title, content) => call("db.add", { title, content }),
    search: (query, limit) => call("db.search", { query, limit }),
    insert: (doc) => call("db.insert", { doc }),
    find: (query) => call("db.find", { query }),
    get: (key) => call("db.get", { key }),
    set: (key, value, exSeconds) => call("db.set", { key, value, exSeconds }),
    del: (key) => call("db.del", { key }),
  };
})();
`;

// Tempel SDK tepat sesudah <head> bila ada; selain itu bungkus
// HTML user dalam struktur minimal.
export function injectSdk(html: string): string {
  const script = `<script>${LABDB_SDK}</script>`;
  const head = html.match(/<head[^>]*>/i);
  if (head && head.index !== undefined) {
    const at = head.index + head[0].length;
    return html.slice(0, at) + script + html.slice(at);
  }
  if (/<html[^>]*>/i.test(html)) {
    return html.replace(/<html[^>]*>/i, (m) => `${m}<head>${script}</head>`);
  }
  return `<!DOCTYPE html><html><head>${script}</head><body>${html}</body></html>`;
}
