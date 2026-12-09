"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Database,
  Download,
  Eye,
  FileJson2,
  Loader2,
  Play,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Waypoints,
  Zap,
} from "lucide-react";
import { useLang } from "@/lib/i18n";
import ChatMarkdown, { HighlightedCode } from "@/components/ChatMarkdown";
import {
  registerExperimentHandle,
  unregisterExperimentHandle,
  type BridgeHandle,
} from "@/lib/db-lab/labBridge";

// Ruang eksperimen Database Lab (alur New Experiment): satu basis
// data buatan user — nama + jenis mesin dipilihnya sendiri — dengan
// konsol query di kiri dan asisten AI di kanan. Semua mesin hidup
// di tab ini saja (in-memory / WASM), sesuai konsep lab.
//
// Asisten AI memakai endpoint publik yang sama dengan asisten
// situs (POST /v1/opencode/chat, Mercury): konteks mesin + skema /
// keadaan dikirim di dalam prompt, dan bila AI menjawab dengan
// satu blok kode, blok itu bisa dijalankan langsung ke konsol.

export type EngineId = "sql" | "vector" | "doc" | "cache";
export type Experiment = { name: string; engine: EngineId };

export const ENGINE_META: Record<
  EngineId,
  { label: string; descEn: string; descId: string; icon: typeof Database }
> = {
  sql: {
    label: "SQL · SQLite",
    descEn: "Relational tables, SQL queries",
    descId: "Tabel relasional, query SQL",
    icon: Database,
  },
  vector: {
    label: "Vector · PostgreSQL",
    descEn: "Embeddings & semantic search",
    descId: "Embedding & pencarian semantik",
    icon: Waypoints,
  },
  doc: {
    label: "Document · NoSQL",
    descEn: "JSON documents, flexible fields",
    descId: "Dokumen JSON, field fleksibel",
    icon: FileJson2,
  },
  cache: {
    label: "Cache · Redis-like",
    descEn: "Key-value with expiry (TTL)",
    descId: "Key-value dengan kedaluwarsa (TTL)",
    icon: Zap,
  },
};

type ConsoleHandle = {
  runFromAi: (text: string) => Promise<string>;
  summary: () => string;
};

// Muatan kontainer hasil di bawah dua kartu: setiap konsol mesin
// melaporkan keluaran eksekusinya ke sini (satu-satunya tempat
// hasil ditampilkan, mengikuti pola demo SQL).
type ExpResult =
  | { kind: "table"; columns: string[]; rows: unknown[][] }
  | { kind: "docs"; items: Record<string, unknown>[]; total: number; meta?: string }
  | { kind: "hits"; hits: { title: string; content: string; score: number }[] }
  | { kind: "keys"; entries: { key: string; value: string; ttl: string }[] }
  | { kind: "text"; text: string };

const btnBase =
  "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-50";
const inputCls =
  "w-full rounded-xl border border-line2 bg-ink px-3 py-2 font-mono text-[13px] text-paper outline-none placeholder:text-dim";
const areaCls =
  "w-full resize-y rounded-xl border border-line2 bg-ink px-3 py-2 font-mono text-[13px] leading-[1.55] text-paper outline-none placeholder:text-dim";

/* ---------------- SQL (sql.js, instans sendiri) ---------------- */

function SqlConsole({
  name,
  handleRef,
  onResult,
}: {
  name: string;
  handleRef: React.RefObject<ConsoleHandle | null>;
  onResult: (r: ExpResult) => void;
}) {
  const { lang } = useLang();
  const id = lang === "id";
  const dbRef = useRef<{
    exec: (s: string) => { columns: string[]; values: unknown[][] }[];
    run: (s: string) => void;
    getRowsModified: () => number;
    export: () => Uint8Array;
    close: () => void;
    prepare: (s: string) => {
      bind: (a: unknown[]) => void;
      step: () => boolean;
      get: () => unknown[];
      getColumnNames: () => string[];
      free: () => boolean;
    };
  } | null>(null);
  const sqlCtorRef = useRef<{ Database: new (data?: Uint8Array) => NonNullable<typeof dbRef.current> } | null>(null);
  const [ready, setReady] = useState(false);
  const [tables, setTables] = useState<{ name: string; cols: string; rows: number }[]>([]);
  const [editor, setEditor] = useState("CREATE TABLE produk (id INTEGER PRIMARY KEY, nama TEXT, harga INTEGER);");
  const [error, setError] = useState("");

  const refreshSchema = useCallback(() => {
    const db = dbRef.current;
    if (!db) return;
    try {
      const res = db.exec(
        "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      );
      const rows = res[0]?.values ?? [];
      setTables(
        rows.map((r) => {
          const tname = String(r[0]);
          const quoted = tname.replace(/"/g, '""');
          const info = db.exec(`PRAGMA table_info("${quoted}")`);
          const cols = (info[0]?.values ?? []).map((c) => String(c[1])).join(", ");
          let count = 0;
          try {
            const c = db.exec(`SELECT COUNT(*) FROM "${quoted}"`);
            count = Number(c[0]?.values[0]?.[0] ?? 0);
          } catch {
            count = 0;
          }
          return { name: tname, cols, rows: count };
        }),
      );
    } catch {
      // skema gagal dibaca — biarkan tampilan terakhir
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const initSqlJs = (await import("sql.js")).default;
      const SQL = await initSqlJs({ locateFile: () => "/sql-wasm.wasm" });
      if (cancelled) return;
      sqlCtorRef.current = SQL as unknown as NonNullable<typeof sqlCtorRef.current>;
      dbRef.current = new SQL.Database() as unknown as NonNullable<typeof dbRef.current>;
      setReady(true);
      refreshSchema();
    })().catch((err) => setError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [refreshSchema]);

  const run = useCallback(
    async (text: string): Promise<string> => {
      const db = dbRef.current;
      const q = text.trim();
      if (!db || !q) return "";
      setError("");
      try {
        const res = db.exec(q);
        const last = res[res.length - 1];
        if (last && last.columns.length > 0) {
          onResult({ kind: "table", columns: last.columns, rows: last.values });
        } else {
          const modified = db.getRowsModified();
          onResult({
            kind: "text",
            text: `OK — ${modified} ${id ? "baris terpengaruh" : "rows affected"}`,
          });
        }
        refreshSchema();
        return last
          ? `OK — ${last.values.length} ${id ? "baris" : "rows"}`
          : "OK";
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg);
        refreshSchema();
        return `Error: ${msg}`;
      }
    },
    [id, refreshSchema, onResult],
  );

  useEffect(() => {
    handleRef.current = {
      runFromAi: async (text) => {
        setEditor(text);
        return run(text);
      },
      summary: () =>
        tables.length
          ? tables.map((t) => `${t.name}(${t.cols})`).join("; ")
          : id
            ? "belum ada tabel"
            : "no tables yet",
    };
  }, [handleRef, run, tables, id]);

  // Handle bridge Web Build: query SQL mentah (dengan args terikat
  // lewat prepare/bind bila ada) untuk aplikasi di iframe.
  useEffect(() => {
    const bridge: BridgeHandle = {
      engine: "sql",
      query: async (sql, args) => {
        const db = dbRef.current;
        if (!db) throw new Error("database not ready");
        let out: { columns: string[]; rows: unknown[][]; modified: number };
        if (args && args.length) {
          const stmt = db.prepare(sql);
          try {
            stmt.bind(args);
            const rows: unknown[][] = [];
            while (stmt.step()) rows.push(stmt.get());
            out = { columns: stmt.getColumnNames(), rows, modified: db.getRowsModified() };
          } finally {
            stmt.free();
          }
        } else {
          const res = db.exec(sql);
          const last = res[res.length - 1];
          out = {
            columns: last?.columns ?? [],
            rows: last?.values ?? [],
            modified: db.getRowsModified(),
          };
        }
        refreshSchema();
        return out;
      },
    };
    registerExperimentHandle(name, bridge);
    return () => unregisterExperimentHandle(name, bridge);
  }, [name, refreshSchema]);

  const downloadBackup = () => {
    const db = dbRef.current;
    if (!db) return;
    const bytes = db.export();
    downloadBlob(new Blob([bytes as BlobPart], { type: "application/vnd.sqlite3" }), `${name}.db`);
  };

  const uploadBackup = async (file: File) => {
    const SQL = sqlCtorRef.current;
    if (!SQL) return;
    setError("");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const loaded = new SQL.Database(bytes);
      // sentuh skemanya — file yang bukan SQLite akan melempar di sini
      loaded.exec("SELECT name FROM sqlite_master LIMIT 1");
      dbRef.current?.close();
      dbRef.current = loaded as unknown as NonNullable<typeof dbRef.current>;
      setReady(true);
      refreshSchema();
      onResult({
        kind: "text",
        text: id
          ? `Backup dimuat dari "${file.name}" — isi basis data diganti dengan isi file.`
          : `Backup loaded from "${file.name}" — the database contents were replaced with the file's.`,
      });
    } catch {
      setError(
        id
          ? "File itu bukan basis data SQLite yang valid — muat file .db hasil Unduh backup."
          : "That file is not a valid SQLite database — load a .db file from Download backup.",
      );
    }
  };

  return (
    <div>
      <BackupBar id={id} accept=".db,.sqlite,.sqlite3" disabled={!ready} onDownload={downloadBackup} onUpload={(f) => void uploadBackup(f)} />
      {/* Daftar tabel: area ini yang men-scroll (maks ~3 kartu)
          supaya kartu konsol tidak memanjang saat tabel banyak.
          Jumlah baris per tabel ikut ditampilkan dan disegarkan
          otomatis sesudah tiap eksekusi (refreshSchema). */}
      <div className="flex max-h-[172px] flex-col gap-2 overflow-y-auto pr-1">
        {tables.map((t) => (
          <div key={t.name} className="flex-none rounded-xl border border-line2 bg-ink px-3 py-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate font-mono text-[13px] font-bold text-paper">{t.name}</span>
              <span className="flex-none font-mono text-[11px] text-teal">
                {t.rows} {id ? "baris" : "rows"}
              </span>
            </div>
            <span className="block truncate font-mono text-[11.5px] text-dim">{t.cols}</span>
          </div>
        ))}
        {ready && tables.length === 0 && (
          <p className="m-0 text-[12.5px] text-dim">
            {id ? "Belum ada tabel — buat lewat SQL atau minta AI." : "No tables yet — create one via SQL or ask the AI."}
          </p>
        )}
      </div>
      <textarea value={editor} onChange={(e) => setEditor(e.target.value)} rows={5} className={`${areaCls} mt-3`} spellCheck={false} />
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => void run(editor)} disabled={!ready} className={`${btnBase} border-0 bg-accent text-ink hover:opacity-90`}>
          <Play size={14} /> Run
        </button>
      </div>
      {error && (
        <p className="m-0 mt-3 rounded-xl border border-rose/40 bg-ink px-3 py-2 font-mono text-[12.5px] whitespace-pre-wrap text-rose">{error}</p>
      )}
      <p className="m-0 mt-2 font-mono text-[11.5px] text-dim">
        SQLite (WASM) · {name} · {id ? "hasil tampil di kontainer bawah" : "results appear in the container below"}
      </p>
    </div>
  );
}

/* ---------------- Vektor (PGlite + pgvector) ---------------- */

function chunkText(content: string): string[] {
  const sentences = content.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const chunks: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (cur && cur.length + s.length + 1 > 450) {
      chunks.push(cur);
      cur = s;
    } else {
      cur = cur ? `${cur} ${s}` : s;
    }
  }
  if (cur) chunks.push(cur);
  return chunks.length ? chunks : [content.trim()];
}

type Extractor = (text: string, opts: { pooling: "mean"; normalize: boolean }) => Promise<{ data: Float32Array }>;

function VectorConsole({
  name,
  handleRef,
  onResult,
}: {
  name: string;
  handleRef: React.RefObject<ConsoleHandle | null>;
  onResult: (r: ExpResult) => void;
}) {
  const { lang } = useLang();
  const id = lang === "id";
  const dbRef = useRef<{ query: <T>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }> } | null>(null);
  const extractorRef = useRef<Extractor | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [docs, setDocs] = useState<{ id: number; title: string; chunks: number }[]>([]);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [question, setQuestion] = useState("");

  const refresh = useCallback(async () => {
    const db = dbRef.current;
    if (!db) return;
    const res = await db.query<{ id: number; title: string; chunks: number }>(
      "SELECT d.id, d.title, (SELECT count(*)::int FROM chunks c WHERE c.doc_id = d.id) AS chunks FROM documents d ORDER BY d.id",
    );
    setDocs(res.rows);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const pgMod = await import("@electric-sql/pglite");
      const vecMod = await import("@electric-sql/pglite/vector");
      const db = await pgMod.PGlite.create({ extensions: { vector: vecMod.vector } });
      if (cancelled) return;
      dbRef.current = db as unknown as NonNullable<typeof dbRef.current>;
      await db.query("CREATE EXTENSION IF NOT EXISTS vector");
      await db.query("CREATE TABLE IF NOT EXISTS documents (id SERIAL PRIMARY KEY, title TEXT NOT NULL)");
      await db.query(
        "CREATE TABLE IF NOT EXISTS chunks (id SERIAL PRIMARY KEY, doc_id INT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, content TEXT NOT NULL, embedding vector(384))",
      );
      setReady(true);
      await refresh();
    })().catch((err) => setError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const embed = useCallback(async (text: string): Promise<number[]> => {
    if (!extractorRef.current) {
      setBusy(id ? "Mengunduh model embedding (sekali saja)…" : "Downloading embedding model (one time)…");
      const mod = (await import("@huggingface/transformers")) as unknown as {
        pipeline: (task: string, model: string, opts?: object) => Promise<Extractor>;
      };
      extractorRef.current = await mod.pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", { dtype: "q8" });
    }
    const out = await extractorRef.current(text, { pooling: "mean", normalize: true });
    return Array.from(out.data);
  }, [id]);

  const doSearch = useCallback(
    async (q: string) => {
      const db = dbRef.current;
      if (!db || !q.trim()) return [] as { title: string; content: string; score: number }[];
      const vec = await embed(q.trim());
      const res = await db.query<{ title: string; content: string; score: number }>(
        `SELECT d.title, c.content, 1 - (c.embedding <=> $1::vector) AS score
           FROM chunks c JOIN documents d ON d.id = c.doc_id
          ORDER BY c.embedding <=> $1::vector LIMIT 5`,
        [`[${vec.join(",")}]`],
      );
      return res.rows;
    },
    [embed],
  );

  // Inti penambahan dokumen — dipakai tombol UI dan bridge Web Build.
  const insertDoc = useCallback(
    async (t: string, c: string, onProgress?: (msg: string) => void) => {
      const db = dbRef.current;
      if (!db) throw new Error("database not ready");
      const pieces = chunkText(c);
      const ins = await db.query<{ id: number }>("INSERT INTO documents(title) VALUES ($1) RETURNING id", [t]);
      for (let i = 0; i < pieces.length; i++) {
        onProgress?.(`${id ? "Mengindeks" : "Indexing"} ${i + 1}/${pieces.length}…`);
        const vec = await embed(pieces[i]);
        await db.query("INSERT INTO chunks(doc_id, content, embedding) VALUES ($1, $2, $3::vector)", [ins.rows[0].id, pieces[i], `[${vec.join(",")}]`]);
      }
      await refresh();
    },
    [embed, refresh, id],
  );

  const addDoc = async () => {
    if (!dbRef.current || !title.trim() || !content.trim() || busy) return;
    setError("");
    try {
      await insertDoc(title.trim(), content, setBusy);
      setTitle("");
      setContent("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };

  const onSearch = async () => {
    if (busy) return;
    setError("");
    setBusy(id ? "Mencari…" : "Searching…");
    try {
      onResult({ kind: "hits", hits: await doSearch(question) });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };

  useEffect(() => {
    handleRef.current = {
      runFromAi: async (text) => {
        setQuestion(text);
        const rows = await doSearch(text);
        onResult({ kind: "hits", hits: rows });
        return rows.length ? `OK — ${rows.length} ${id ? "hasil" : "results"}` : id ? "Tidak ada hasil" : "No results";
      },
      summary: () =>
        docs.length
          ? `${docs.length} ${id ? "dokumen" : "docs"}: ${docs.map((d) => d.title).join(", ")}`
          : id
            ? "belum ada dokumen"
            : "no documents yet",
    };
  }, [handleRef, doSearch, docs, id, onResult]);

  // Handle bridge Web Build: tambah dokumen + pencarian makna.
  useEffect(() => {
    const bridge: BridgeHandle = {
      engine: "vector",
      add: async (t, c) => {
        await insertDoc(t, c);
        return { ok: true };
      },
      search: async (q, limit) => {
        const hits = await doSearch(q);
        return { hits: hits.slice(0, Math.max(1, Math.min(limit ?? 5, 20))) };
      },
    };
    registerExperimentHandle(name, bridge);
    return () => unregisterExperimentHandle(name, bridge);
  }, [name, insertDoc, doSearch]);

  const downloadBackup = async () => {
    const db = dbRef.current;
    if (!db) return;
    const res = await db.query<{ doc_id: number; title: string; content: string }>(
      "SELECT d.id AS doc_id, d.title, c.content FROM documents d JOIN chunks c ON c.doc_id = d.id ORDER BY d.id, c.id",
    );
    const grouped: { title: string; chunks: string[] }[] = [];
    let lastId = -1;
    for (const row of res.rows) {
      if (row.doc_id === lastId && grouped.length) grouped[grouped.length - 1].chunks.push(row.content);
      else grouped.push({ title: row.title, chunks: [row.content] });
      lastId = row.doc_id;
    }
    downloadBlob(
      new Blob([makeBackup("vector", name, { docs: grouped })], { type: "application/json" }),
      `${name}-backup.json`,
    );
  };

  const uploadBackup = async (file: File) => {
    const db = dbRef.current;
    if (!db || busy) return;
    setError("");
    try {
      const data = parseBackup(await file.text(), "vector", id) as {
        docs?: { title: string; chunks: string[] }[];
      };
      const list = data?.docs ?? [];
      await db.query("DELETE FROM chunks");
      await db.query("DELETE FROM documents");
      let done = 0;
      for (const doc of list) {
        const ins = await db.query<{ id: number }>("INSERT INTO documents(title) VALUES ($1) RETURNING id", [doc.title]);
        for (const piece of doc.chunks) {
          done++;
          setBusy(`${id ? "Memulihkan" : "Restoring"} ${doc.title} · ${done}…`);
          const vec = await embed(piece);
          await db.query("INSERT INTO chunks(doc_id, content, embedding) VALUES ($1, $2, $3::vector)", [ins.rows[0].id, piece, `[${vec.join(",")}]`]);
        }
      }
      await refresh();
      onResult({
        kind: "text",
        text: id
          ? `Backup dimuat dari "${file.name}" — ${list.length} dokumen dipulihkan dan diindeks ulang.`
          : `Backup loaded from "${file.name}" — ${list.length} documents restored and re-indexed.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };

  const showVectors = async (docId: number, docTitle: string) => {
    const db = dbRef.current;
    if (!db) return;
    setError("");
    try {
      const res = await db.query<{ content: string; embedding: string }>(
        "SELECT content, embedding::text AS embedding FROM chunks WHERE doc_id = $1 ORDER BY id",
        [docId],
      );
      const items = res.rows.map((r, i) => {
        const nums = r.embedding.replace(/^\[|\]$/g, "").split(",").map(Number);
        const norm = Math.sqrt(nums.reduce((a, b) => a + b * b, 0));
        return {
          dokumen: docTitle,
          potongan: i + 1,
          isi: r.content,
          dimensi: nums.length,
          norma: Number(norm.toFixed(4)),
          vektor: `[${nums.slice(0, 6).map((n) => n.toFixed(4)).join(", ")}, …]`,
        };
      });
      onResult({
        kind: "docs",
        items,
        total: items.length,
        meta: id ? `vektor dari "${docTitle}"` : `vectors of "${docTitle}"`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div>
      <BackupBar id={id} accept=".json,application/json" disabled={!ready || !!busy} onDownload={() => void downloadBackup()} onUpload={(f) => void uploadBackup(f)} />
      <div className="flex flex-col gap-2">
        {docs.map((d) => (
          <div key={d.id} className="flex items-center gap-2 rounded-xl border border-line2 bg-ink px-3 py-2">
            <span className="min-w-0 flex-1 truncate font-mono text-[13px] font-bold text-paper">{d.title}</span>
            <span className="flex-none font-mono text-[11.5px] text-dim">{d.chunks} {id ? "potongan" : "chunks"}</span>
            <button
              type="button"
              onClick={() => void showVectors(d.id, d.title)}
              className="inline-flex flex-none cursor-pointer items-center gap-1 rounded-full border border-line2 bg-transparent px-2.5 py-1 text-[11px] font-semibold text-fog transition-colors hover:border-accent2/50 hover:text-paper"
            >
              <Eye size={12} />
              {id ? "Vektor" : "Vectors"}
            </button>
          </div>
        ))}
        {ready && docs.length === 0 && (
          <p className="m-0 text-[12.5px] text-dim">{id ? "Belum ada dokumen." : "No documents yet."}</p>
        )}
      </div>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={id ? "Judul dokumen" : "Document title"} className={`${inputCls} mt-3`} />
      <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={3} placeholder={id ? "Isi dokumen…" : "Document content…"} className={`${areaCls} mt-2`} />
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => void addDoc()} disabled={!ready || !!busy || !title.trim() || !content.trim()} className={`${btnBase} border-0 bg-accent text-ink hover:opacity-90`}>
          {id ? "Tambah & indeks" : "Add & index"}
        </button>
      </div>
      <div className="mt-4 flex gap-2">
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void onSearch()}
          placeholder={id ? "Cari berdasarkan makna…" : "Search by meaning…"}
          className="min-w-0 flex-1 rounded-full border border-line2 bg-ink px-4 py-2 text-[13px] text-paper outline-none placeholder:text-dim"
        />
        <button type="button" onClick={() => void onSearch()} disabled={!ready || !!busy || !question.trim()} className={`${btnBase} flex-none border-0 bg-accent text-ink hover:opacity-90`}>
          {id ? "Cari" : "Search"}
        </button>
      </div>
      {busy && (
        <p className="m-0 mt-2 inline-flex items-center gap-2 font-mono text-[12px] text-accent2">
          <Loader2 size={12} className="animate-spin" /> {busy}
        </p>
      )}
      {error && (
        <p className="m-0 mt-3 rounded-xl border border-rose/40 bg-ink px-3 py-2 font-mono text-[12.5px] whitespace-pre-wrap text-rose">{error}</p>
      )}
      <p className="m-0 mt-2 font-mono text-[11.5px] text-dim">
        PostgreSQL + pgvector · {id ? "hasil pencarian tampil di kontainer bawah" : "search results appear in the container below"}
      </p>
    </div>
  );
}

/* ---------------- Dokumen (LokiJS) ---------------- */

function DocConsole({
  name,
  handleRef,
  onResult,
}: {
  name: string;
  handleRef: React.RefObject<ConsoleHandle | null>;
  onResult: (r: ExpResult) => void;
}) {
  const { lang } = useLang();
  const id = lang === "id";
  const collRef = useRef<{ insert: (d: object | object[]) => void; chain: () => { find: (q: object) => { data: () => Record<string, unknown>[] }; data: () => Record<string, unknown>[] }; count: () => number; clear: () => void } | null>(null);
  const [ready, setReady] = useState(false);
  const [json, setJson] = useState('{\n  "nama": "Kopi Tubruk 200g",\n  "harga": 28000,\n  "kategori": "minuman"\n}');
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");

  // Inti query dokumen (murni, tanpa efek tampilan) — dipakai
  // konsol, panel AI, dan bridge Web Build.
  const queryDocs = useCallback(
    (q: string): Record<string, unknown>[] => {
      const coll = collRef.current;
      if (!coll) return [];
      const clean = (arr: Record<string, unknown>[]) =>
        arr.map((d) => {
          const copy = { ...d };
          delete copy.$loki;
          delete copy.meta;
          return copy;
        });
      const text = q.trim();
      let out: Record<string, unknown>[];
      if (!text) {
        out = coll.chain().data();
      } else {
        const m = text.match(/^([\w.]+)\s*:\s*(>=|<=|>|<)?\s*(.+)$/);
        if (!m) throw new Error(id ? "Format: field:nilai, field:>angka, field:<angka" : "Format: field:value, field:>number, field:<number");
        const [, field, op, raw] = m;
        const num = Number(raw);
        const value = raw !== "" && !Number.isNaN(num) ? num : raw;
        const cond: Record<string, unknown> =
          op === ">" ? { [field]: { $gt: value } } : op === "<" ? { [field]: { $lt: value } } : op === ">=" ? { [field]: { $gte: value } } : op === "<=" ? { [field]: { $lte: value } } : { [field]: value };
        out = coll.chain().find(cond).data();
      }
      return clean(out);
    },
    [id],
  );

  const applyQuery = useCallback(
    (q: string): Record<string, unknown>[] => {
      const cleaned = queryDocs(q);
      const coll = collRef.current;
      if (coll) onResult({ kind: "docs", items: cleaned.slice(0, 20), total: coll.count() });
      return cleaned;
    },
    [queryDocs, onResult],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const Loki = (await import("lokijs")).default;
      if (cancelled) return;
      const db = new Loki(name);
      collRef.current = db.addCollection("docs") as unknown as NonNullable<typeof collRef.current>;
      setReady(true);
      applyQuery("");
    })();
    return () => {
      cancelled = true;
    };
  }, [name, applyQuery]);

  const insert = () => {
    const coll = collRef.current;
    if (!coll) return;
    setError("");
    try {
      const parsed = JSON.parse(json) as object | object[];
      coll.insert(parsed);
      applyQuery(query);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    handleRef.current = {
      runFromAi: async (text) => {
        setQuery(text);
        try {
          const out = applyQuery(text);
          return `OK — ${out.length} ${id ? "dokumen cocok" : "matching docs"}`;
        } catch (err) {
          return `Error: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
      summary: () => {
        const coll = collRef.current;
        if (!coll || coll.count() === 0) return id ? "belum ada dokumen" : "no documents yet";
        const first = coll.chain().data()[0] ?? {};
        return `${coll.count()} ${id ? "dokumen" : "docs"}; ${id ? "field contoh" : "sample fields"}: ${Object.keys(first).filter((k) => k !== "$loki" && k !== "meta").join(", ")}`;
      },
    };
  }, [handleRef, applyQuery, id]);

  // Handle bridge Web Build: sisip + cari dokumen.
  useEffect(() => {
    const bridge: BridgeHandle = {
      engine: "doc",
      insert: async (doc) => {
        const coll = collRef.current;
        if (!coll) throw new Error("database not ready");
        const stored: Record<string, unknown> = { ...doc };
        coll.insert(stored);
        applyQuery(query);
        const clean = { ...stored };
        delete clean.$loki;
        delete clean.meta;
        return clean;
      },
      find: async (q) => {
        const coll = collRef.current;
        if (!coll) throw new Error("database not ready");
        const items = queryDocs(q ?? "");
        return { items: items.slice(0, 50), total: coll.count() };
      },
    };
    registerExperimentHandle(name, bridge);
    return () => unregisterExperimentHandle(name, bridge);
  }, [name, queryDocs, applyQuery, query]);

  const downloadBackup = () => {
    const coll = collRef.current;
    if (!coll) return;
    const cleaned = coll.chain().data().map((d) => {
      const copy = { ...d };
      delete copy.$loki;
      delete copy.meta;
      return copy;
    });
    downloadBlob(
      new Blob([makeBackup("doc", name, { docs: cleaned })], { type: "application/json" }),
      `${name}-backup.json`,
    );
  };

  const uploadBackup = async (file: File) => {
    const coll = collRef.current;
    if (!coll) return;
    setError("");
    try {
      const data = parseBackup(await file.text(), "doc", id) as { docs?: Record<string, unknown>[] };
      const list = data?.docs ?? [];
      coll.clear();
      if (list.length) coll.insert(list);
      applyQuery("");
      onResult({
        kind: "text",
        text: id
          ? `Backup dimuat dari "${file.name}" — ${list.length} dokumen dipulihkan.`
          : `Backup loaded from "${file.name}" — ${list.length} documents restored.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div>
      <BackupBar id={id} accept=".json,application/json" disabled={!ready} onDownload={downloadBackup} onUpload={(f) => void uploadBackup(f)} />
      <textarea value={json} onChange={(e) => setJson(e.target.value)} rows={5} className={areaCls} spellCheck={false} />
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={insert} disabled={!ready} className={`${btnBase} border-0 bg-accent text-ink hover:opacity-90`}>
          Insert JSON
        </button>
        <button
          type="button"
          onClick={() => { collRef.current?.clear(); applyQuery(""); }}
          disabled={!ready}
          className={`${btnBase} border border-line2 bg-transparent text-fog hover:text-paper`}
        >
          Clear
        </button>
      </div>
      <div className="mt-4 flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              try { setError(""); applyQuery(query); } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
            }
          }}
          placeholder={id ? "Query: field:nilai · field:>angka (Enter)" : "Query: field:value · field:>number (Enter)"}
          className="min-w-0 flex-1 rounded-full border border-line2 bg-ink px-4 py-2 font-mono text-[12.5px] text-paper outline-none placeholder:text-dim"
        />
      </div>
      {error && (
        <p className="m-0 mt-3 rounded-xl border border-rose/40 bg-ink px-3 py-2 font-mono text-[12.5px] whitespace-pre-wrap text-rose">{error}</p>
      )}
      <p className="m-0 mt-3 font-mono text-[11.5px] text-dim">
        LokiJS · {name} · {id ? "hasil query tampil di kontainer bawah" : "query results appear in the container below"}
      </p>
    </div>
  );
}

/* ---------------- Cache (mini-Redis) ---------------- */

type CacheEntry = { value: string; expiresAt: number | null };

function CacheConsole({
  name,
  handleRef,
  onResult,
}: {
  name: string;
  handleRef: React.RefObject<ConsoleHandle | null>;
  onResult: (r: ExpResult) => void;
}) {
  const { lang } = useLang();
  const id = lang === "id";
  const storeRef = useRef(new Map<string, CacheEntry>());
  const [lines, setLines] = useState<{ cmd: string; out: string; err: boolean }[]>([]);
  const [cmd, setCmd] = useState("");
  const [, setTick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setTick((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const runCommand = useCallback((line: string): { out: string; err: boolean } => {
    const store = storeRef.current;
    const now = Date.now();
    const alive = (k: string) => {
      const e = store.get(k);
      if (!e) return undefined;
      if (e.expiresAt !== null && e.expiresAt <= now) {
        store.delete(k);
        return undefined;
      }
      return e;
    };
    const parts = line.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return { out: "", err: false };
    const [rawCmd, ...args] = parts;
    const c = rawCmd.toUpperCase();
    try {
      switch (c) {
        case "SET": {
          if (args.length < 2) throw new Error("SET key value [EX seconds]");
          let expiresAt: number | null = null;
          const rest = args.slice(2);
          const exIdx = rest.findIndex((x) => x.toUpperCase() === "EX");
          if (exIdx >= 0) {
            const secs = Number(rest[exIdx + 1]);
            if (!Number.isFinite(secs) || secs <= 0) throw new Error("invalid EX");
            expiresAt = now + secs * 1000;
          }
          store.set(args[0], { value: args[1], expiresAt });
          return { out: "OK", err: false };
        }
        case "GET": {
          const e = alive(args[0]);
          return { out: e ? e.value : "(nil)", err: false };
        }
        case "DEL": {
          let n = 0;
          for (const k of args) if (alive(k)) { store.delete(k); n++; }
          return { out: String(n), err: false };
        }
        case "EXISTS":
          return { out: alive(args[0]) ? "1" : "0", err: false };
        case "EXPIRE": {
          const e = alive(args[0]);
          if (!e) return { out: "0", err: false };
          e.expiresAt = now + Number(args[1]) * 1000;
          return { out: "1", err: false };
        }
        case "TTL": {
          const e = alive(args[0]);
          if (!e) return { out: "-2", err: false };
          if (e.expiresAt === null) return { out: "-1", err: false };
          return { out: String(Math.max(0, Math.floor((e.expiresAt - now) / 1000))), err: false };
        }
        case "KEYS": {
          const keys = [...store.keys()].filter((k) => alive(k));
          return { out: keys.length ? keys.map((k, i) => `${i + 1}) ${k}`).join("\n") : "(empty list or set)", err: false };
        }
        case "INCR": {
          const e = alive(args[0]);
          const cur = e ? Number(e.value) : 0;
          if (Number.isNaN(cur)) throw new Error("value is not an integer or out of range");
          const next = cur + 1;
          store.set(args[0], { value: String(next), expiresAt: e?.expiresAt ?? null });
          return { out: String(next), err: false };
        }
        case "FLUSHALL":
          store.clear();
          return { out: "OK", err: false };
        default:
          return { out: `ERR unknown command '${rawCmd}'`, err: true };
      }
    } catch (err) {
      return { out: `ERR ${err instanceof Error ? err.message : String(err)}`, err: true };
    }
  }, []);

  const submit = useCallback(
    (line: string) => {
      const r = runCommand(line);
      if (line.trim()) {
        setLines((prev) => [...prev.slice(-39), { cmd: line, out: r.out, err: r.err }]);
        const nowMs = Date.now();
        const entries = [...storeRef.current.entries()]
          .filter(([, e]) => e.expiresAt === null || e.expiresAt > nowMs)
          .map(([key, e]) => ({
            key,
            value: e.value,
            ttl: e.expiresAt === null ? "no expiry" : `${Math.max(0, Math.floor((e.expiresAt - nowMs) / 1000))}s`,
          }));
        onResult({ kind: "keys", entries });
      }
      return r;
    },
    [runCommand, onResult],
  );

  useEffect(() => {
    handleRef.current = {
      runFromAi: async (text) => {
        const first = text.split("\n")[0];
        const r = submit(first);
        return r.err ? `Error: ${r.out}` : `OK — ${r.out}`;
      },
      summary: () => {
        const keys = [...storeRef.current.keys()];
        return keys.length ? `Keys: ${keys.join(", ")}` : id ? "cache kosong" : "cache is empty";
      },
    };
  }, [handleRef, submit, id]);

  const downloadBackup = () => {
    const now = Date.now();
    const entries = [...storeRef.current.entries()]
      .filter(([, e]) => e.expiresAt === null || e.expiresAt > now)
      .map(([key, e]) => ({ key, value: e.value, expiresAt: e.expiresAt }));
    downloadBlob(
      new Blob([makeBackup("cache", name, { entries })], { type: "application/json" }),
      `${name}-backup.json`,
    );
  };

  const uploadBackup = async (file: File) => {
    try {
      const data = parseBackup(await file.text(), "cache", id) as {
        entries?: { key: string; value: string; expiresAt: number | null }[];
      };
      const list = data?.entries ?? [];
      const now = Date.now();
      storeRef.current.clear();
      let restored = 0;
      for (const e of list) {
        // key yang masa berlakunya sudah lewat tidak dihidupkan lagi
        if (e.expiresAt !== null && e.expiresAt <= now) continue;
        storeRef.current.set(e.key, { value: e.value, expiresAt: e.expiresAt });
        restored++;
      }
      setLines((prev) => [
        ...prev.slice(-39),
        {
          cmd: id ? `muat backup "${file.name}"` : `load backup "${file.name}"`,
          out: id ? `OK — ${restored} key dipulihkan` : `OK — ${restored} keys restored`,
          err: false,
        },
      ]);
      submit("KEYS");
    } catch (err) {
      setLines((prev) => [
        ...prev.slice(-39),
        { cmd: id ? "muat backup" : "load backup", out: `ERR ${err instanceof Error ? err.message : String(err)}`, err: true },
      ]);
    }
  };

  // Handle bridge Web Build: get/set/del langsung ke store,
  // menghormati kedaluwarsa yang sama dengan konsol.
  useEffect(() => {
    const aliveEntry = (key: string): CacheEntry | undefined => {
      const e = storeRef.current.get(key);
      if (!e) return undefined;
      if (e.expiresAt !== null && e.expiresAt <= Date.now()) {
        storeRef.current.delete(key);
        return undefined;
      }
      return e;
    };
    const bridge: BridgeHandle = {
      engine: "cache",
      get: async (key) => ({ value: aliveEntry(key)?.value ?? null }),
      set: async (key, value, exSeconds) => {
        storeRef.current.set(key, {
          value,
          expiresAt: exSeconds && exSeconds > 0 ? Date.now() + exSeconds * 1000 : null,
        });
        setTick((v) => v + 1);
        return { ok: true };
      },
      del: async (key) => {
        const had = aliveEntry(key);
        storeRef.current.delete(key);
        setTick((v) => v + 1);
        return { deleted: had ? 1 : 0 };
      },
    };
    registerExperimentHandle(name, bridge);
    return () => unregisterExperimentHandle(name, bridge);
  }, [name]);

  return (
    <div>
      <BackupBar id={id} accept=".json,application/json" onDownload={downloadBackup} onUpload={(f) => void uploadBackup(f)} />
      <div className="max-h-[220px] overflow-y-auto rounded-xl border border-line2 bg-ink px-3 py-2 font-mono text-[12.5px] leading-[1.7]">
        {lines.length === 0 && <p className="m-0 text-dim">SET nama Maireza EX 60 · GET nama · TTL nama · KEYS *</p>}
        {lines.map((l, i) => (
          <div key={i}>
            <span className="text-teal">&gt; {l.cmd}</span>
            <br />
            <span className={l.err ? "whitespace-pre-wrap text-rose" : "whitespace-pre-wrap text-fog"}>{l.out}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <input
          value={cmd}
          onChange={(e) => setCmd(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && cmd.trim()) {
              submit(cmd);
              setCmd("");
            }
          }}
          placeholder={id ? "Perintah cache… (Enter)" : "Cache command… (Enter)"}
          className="min-w-0 flex-1 rounded-full border border-line2 bg-ink px-4 py-2 font-mono text-[12.5px] text-paper outline-none placeholder:text-dim"
        />
        <button
          type="button"
          onClick={() => { if (cmd.trim()) { submit(cmd); setCmd(""); } }}
          className={`${btnBase} flex-none border-0 bg-accent text-ink hover:opacity-90`}
        >
          Run
        </button>
      </div>
      <p className="m-0 mt-3 font-mono text-[11.5px] text-dim">
        Redis-like · {id ? "daftar key aktif tampil di kontainer bawah" : "active keys appear in the container below"}
      </p>
    </div>
  );
}

/* ---------------- Panel AI ---------------- */

type AiMsg = { role: "user" | "assistant" | "system"; text: string; code?: string };

/* ---------------- Backup: unduh & muat file basis data ----------------
   Cara user membawa basis datanya antar-sesi: unduh sebagai file,
   lalu muat lagi di sesi berikutnya. SQL memakai format SQLite
   asli (.db — bisa dibuka tool SQLite mana pun); mesin lain
   memakai JSON ber-header Amamiya agar jenis mesinnya bisa
   divalidasi saat dimuat. Semua proses 100% di browser. */

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

type LabBackup = {
  app: "amamiya-database-lab";
  kind: EngineId;
  version: 1;
  name: string;
  exportedAt: string;
  data: unknown;
};

function makeBackup(kind: EngineId, name: string, data: unknown): string {
  const payload: LabBackup = {
    app: "amamiya-database-lab",
    kind,
    version: 1,
    name,
    exportedAt: new Date().toISOString(),
    data,
  };
  return JSON.stringify(payload, null, 2);
}

function parseBackup(text: string, kind: EngineId, id: boolean): unknown {
  let parsed: Partial<LabBackup>;
  try {
    parsed = JSON.parse(text) as Partial<LabBackup>;
  } catch {
    throw new Error(id ? "File tidak valid — bukan file backup JSON." : "Invalid file — not a JSON backup file.");
  }
  if (!parsed || parsed.app !== "amamiya-database-lab") {
    throw new Error(id ? "File ini bukan backup Database Lab." : "This file is not a Database Lab backup.");
  }
  if (parsed.kind !== kind) {
    throw new Error(
      id
        ? `Backup ini untuk mesin "${parsed.kind}", bukan "${kind}" — muat di eksperimen dengan jenis yang sama.`
        : `This backup is for the "${parsed.kind}" engine, not "${kind}" — load it in an experiment of the same type.`,
    );
  }
  return parsed.data;
}

function BackupBar({
  id,
  accept,
  disabled,
  onDownload,
  onUpload,
}: {
  id: boolean;
  accept: string;
  disabled?: boolean;
  onDownload: () => void;
  onUpload: (file: File) => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const btn =
    "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line2 bg-transparent px-3 py-1.5 text-[12px] font-semibold text-fog transition-colors hover:border-accent2/50 hover:text-paper disabled:cursor-not-allowed disabled:opacity-50";
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <button type="button" onClick={onDownload} disabled={disabled} className={btn}>
        <Download size={13} />
        {id ? "Unduh backup" : "Download backup"}
      </button>
      <button type="button" onClick={() => fileRef.current?.click()} disabled={disabled} className={btn}>
        <Upload size={13} />
        {id ? "Muat backup" : "Load backup"}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onUpload(f);
        }}
      />
      <span className="font-mono text-[11px] text-dim">
        {id ? "simpan file-nya, muat lagi di sesi berikutnya" : "save the file, load it again in a later session"}
      </span>
    </div>
  );
}

// Prompt cepat per mesin — relevan dengan kemampuan konsolnya.
const QUICK_PROMPTS: Record<EngineId, { id: string; en: string }[]> = {
  sql: [
    { id: "Buatkan tabel produk dan isi 5 data contoh", en: "Create a produk table and insert 5 sample rows" },
    { id: "Tulis query untuk melihat isi semua tabel", en: "Write a query to view the contents of all tables" },
    { id: "Jelaskan skema basis data saya saat ini", en: "Explain my current database schema" },
  ],
  vector: [
    { id: "Pertanyaan apa yang cocok untuk dokumen-dokumen saya?", en: "What questions suit my documents?" },
    { id: "Dokumen apa yang sebaiknya saya tambahkan berikutnya?", en: "What document should I add next?" },
    { id: "Bagaimana cara kerja pencarian vektor di sini?", en: "How does vector search work here?" },
  ],
  doc: [
    { id: "Query untuk menampilkan semua dokumen", en: "Query to show all documents" },
    { id: "Query dokumen dengan harga di atas 20000", en: "Query documents with harga above 20000" },
    { id: "Field apa saja yang ada di dokumen saya?", en: "What fields exist in my documents?" },
  ],
  cache: [
    { id: "Simpan key 'sesi' bernilai 'aktif' selama 60 detik", en: "Store key 'sesi' with value 'aktif' for 60 seconds" },
    { id: "Perintah untuk melihat semua key yang aktif", en: "Command to list all active keys" },
    { id: "Apa beda EXPIRE dan TTL?", en: "What is the difference between EXPIRE and TTL?" },
  ],
};

function AiPanel({
  experiment,
  handleRef,
}: {
  experiment: Experiment;
  handleRef: React.RefObject<ConsoleHandle | null>;
}) {
  const { lang } = useLang();
  const id = lang === "id";
  const [messages, setMessages] = useState<AiMsg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const sessionRef = useRef<string | null>(null);
  const meta = ENGINE_META[experiment.engine];

  const send = async (override?: string) => {
    const text = (override ?? input).trim();
    if (!text || busy) return;
    setInput("");
    setBusy(true);
    setMessages((m) => [...m, { role: "user", text }]);
    const summary = handleRef.current?.summary() ?? "-";
    const context = id
      ? `[Kamu adalah asisten AI di dalam Database Lab (eksperimen milik user). Mesin basis data aktif: ${meta.label}. Nama basis data: "${experiment.name}". Keadaan basis data saat ini: ${summary}. Bantu user menulis dan memahami query untuk mesin ini. Jika jawabanmu berupa SATU query/perintah yang bisa langsung dijalankan di konsol mesin ini, sertakan tepat satu blok kode (triple backtick) berisi query/perintahnya SAJA tanpa penjelasan di dalam blok. Jawab ringkas dalam Bahasa Indonesia.]`
      : `[You are the AI assistant inside Database Lab (the user's experiment). Active database engine: ${meta.label}. Database name: "${experiment.name}". Current database state: ${summary}. Help the user write and understand queries for this engine. If your answer is a SINGLE query/command that can be run directly in this engine's console, include exactly one code block (triple backticks) containing ONLY the query/command. Answer concisely in English.]`;
    try {
      const res = await fetch("/v1/opencode/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: `${context}\n\n${text}`,
          session_id: sessionRef.current ?? undefined,
          role: "public",
        }),
      });
      const data = (await res.json()) as { response?: string; session_id?: string; error?: string };
      if (data.session_id) sessionRef.current = data.session_id;
      const reply = (data.response ?? "").trim();
      if (!reply) throw new Error(data.error || "Empty response");
      const match = reply.match(/```[a-z]*\n?([\s\S]*?)```/);
      const code = match ? match[1].trim() : undefined;
      const cleanText = code ? reply.replace(/```[a-z]*\n?[\s\S]*?```/, "").trim() : reply;
      setMessages((m) => [...m, { role: "assistant", text: cleanText || (id ? "Ini query-nya:" : "Here is the query:"), code }]);
    } catch (err) {
      setMessages((m) => [
        ...m,
        {
          role: "system",
          text: id
            ? `AI tidak terjangkau (${err instanceof Error ? err.message : String(err)}). Pastikan backend situs berjalan, lalu coba lagi.`
            : `AI unreachable (${err instanceof Error ? err.message : String(err)}). Make sure the site backend is running, then try again.`,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const runCode = async (code: string) => {
    const handle = handleRef.current;
    if (!handle) return;
    setMessages((m) => [...m, { role: "system", text: `> ${code.split("\n")[0]}` }]);
    const feedback = await handle.runFromAi(code);
    setMessages((m) => [...m, { role: "system", text: feedback }]);
  };

  return (
    <section className="flex h-[560px] flex-col rounded-2xl border border-line bg-panel p-5 max-[900px]:h-auto">
      <div className="flex items-center gap-2">
        <Sparkles size={17} className="text-accent2" />
        <h3 className="m-0 text-[16px] font-bold text-paper">AI Assistant</h3>
        <span className="font-mono text-[11px] text-dim">Mercury</span>
      </div>
      <div className="mt-3 flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1 max-[900px]:max-h-[430px]">
        {messages.length === 0 && (
          <p className="m-0 text-[13px] leading-[1.6] text-fog">
            {id
              ? `Minta dibuatkan query untuk mesin ${meta.label} — misalnya ${experiment.engine === "sql" ? "“buatkan tabel produk dan isi 3 contoh”" : experiment.engine === "cache" ? "“simpan key sesi dengan masa 60 detik”" : experiment.engine === "doc" ? "“query untuk harga di atas 20000”" : "“pertanyaan apa yang cocok untuk dokumen-dokumen ini?”"} — lalu jalankan blok kodenya langsung dari sini.`
              : `Ask for a query for the ${meta.label} engine, then run its code block right from here.`}
          </p>
        )}
        {messages.map((m, i) =>
          m.role === "system" ? (
            <p key={i} className="m-0 px-2 text-center font-mono text-[11.5px] leading-[1.6] text-dim">
              {m.text}
            </p>
          ) : (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-[1.6] ${
                  m.role === "user"
                    ? "rounded-br-md bg-accent font-medium text-ink"
                    : "rounded-bl-md border border-line2 bg-ink text-fog"
                }`}
              >
                <span
                  className={`mb-1 flex items-center gap-1 text-[10px] font-bold tracking-[0.14em] ${
                    m.role === "user" ? "text-ink/60" : "text-accent2"
                  }`}
                >
                  {m.role === "user" ? (
                    id ? "KAMU" : "YOU"
                  ) : (
                    <>
                      <Sparkles size={10} /> AI
                    </>
                  )}
                </span>
                {m.role === "assistant" ? (
                  // Render markdown + highlight yang sama dengan
                  // chat Assistant & dashboard (ChatMarkdown bersama)
                  <ChatMarkdown text={m.text} />
                ) : (
                  <p className="m-0 whitespace-pre-wrap">{m.text}</p>
                )}
                {m.code && (
                  <>
                    <div className="mt-2 [&_.msg-code]:my-0">
                      <HighlightedCode
                        lang={experiment.engine === "doc" ? "json" : experiment.engine === "cache" ? "bash" : "sql"}
                        code={m.code}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void runCode(m.code as string)}
                      className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-accent px-3.5 py-1.5 text-[12px] font-semibold text-ink transition-opacity hover:opacity-90"
                    >
                      <Play size={12} />
                      {id ? "Jalankan di konsol" : "Run in console"}
                    </button>
                  </>
                )}
              </div>
            </div>
          ),
        )}
        {busy && (
          <p className="m-0 inline-flex items-center gap-2 font-mono text-[12px] text-accent2">
            <Loader2 size={12} className="animate-spin" />
            {id ? "AI berpikir…" : "AI is thinking…"}
          </p>
        )}
      </div>
      {/* Prompt cepat sesuai mesin aktif — klik langsung terkirim. */}
      <div className="mt-4 flex flex-wrap gap-1.5">
        {QUICK_PROMPTS[experiment.engine].map((qp) => {
          const label = id ? qp.id : qp.en;
          return (
            <button
              key={label}
              type="button"
              disabled={busy}
              onClick={() => void send(label)}
              className="cursor-pointer rounded-full border border-line2 bg-ink px-3 py-1.5 text-[11.5px] font-medium text-fog transition-colors hover:border-accent2/50 hover:text-paper disabled:cursor-not-allowed disabled:opacity-50"
            >
              {label}
            </button>
          );
        })}
      </div>
      <div className="mt-2.5 flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void send()}
          placeholder={id ? "Minta query ke AI…" : "Ask the AI for a query…"}
          className="min-w-0 flex-1 rounded-full border border-line2 bg-ink px-4 py-2 text-[13px] text-paper outline-none placeholder:text-dim"
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={busy || !input.trim()}
          className={`${btnBase} flex-none border-0 bg-accent text-ink hover:opacity-90`}
        >
          <Send size={14} />
          {id ? "Kirim" : "Send"}
        </button>
      </div>
    </section>
  );
}

/* ---------------- Komponen utama eksperimen ---------------- */

/* Kontainer hasil: kartu ketiga, lebar penuh selebar gabungan
   dua kartu di atasnya, muncul setelah eksekusi pertama. */
function ResultContainer({ result }: { result: ExpResult }) {
  const { lang } = useLang();
  const id = lang === "id";
  return (
    <section className="mt-4 rounded-2xl border border-line bg-panel p-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="m-0 text-[16px] font-bold text-paper">{id ? "Hasil eksekusi" : "Result"}</h3>
        <span className="font-mono text-[11.5px] text-dim">
          {result.kind === "table" &&
            `${result.rows.length} ${id ? "baris" : "rows"}`}
          {result.kind === "docs" &&
            (result.meta ??
              `${result.items.length} ${id ? "dari" : "of"} ${result.total} ${id ? "dokumen" : "docs"}`)}
          {result.kind === "hits" && `${result.hits.length} ${id ? "potongan terdekat" : "closest chunks"}`}
          {result.kind === "keys" && `${result.entries.length} key`}
        </span>
      </div>

      {result.kind === "table" &&
        (result.rows.length === 0 ? (
          <p className="m-0 mt-3 text-[13px] text-fog">{id ? "Query berhasil, tidak ada baris." : "Query succeeded, no rows."}</p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-line2">
            <table className="w-full border-collapse font-mono text-[12.5px]">
              <thead>
                <tr className="bg-ink">
                  {result.columns.map((c, i) => (
                    <th key={i} className="border-b border-line px-2.5 py-1.5 text-left text-fog">{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.slice(0, 50).map((row, ri) => (
                  <tr key={ri} className="transition-colors hover:bg-ink/60">
                    {row.map((v, ci) => (
                      <td key={ci} className="border-b border-line/40 px-2.5 py-1.5 whitespace-nowrap text-fog">
                        {v === null || v === undefined ? "NULL" : String(v)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

      {result.kind === "docs" &&
        (result.items.length === 0 ? (
          <p className="m-0 mt-3 text-[13px] text-fog">{id ? "Tidak ada dokumen yang cocok." : "No matching documents."}</p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-3 max-[760px]:grid-cols-1">
            {result.items.map((d, i) => (
              <pre key={i} className="m-0 overflow-x-auto rounded-xl border border-line2 bg-ink px-3 py-2 font-mono text-[12px] leading-[1.55] text-fog">
                {JSON.stringify(d, null, 2)}
              </pre>
            ))}
          </div>
        ))}

      {result.kind === "hits" &&
        (result.hits.length === 0 ? (
          <p className="m-0 mt-3 text-[13px] text-fog">{id ? "Tidak ada hasil pencarian." : "No search results."}</p>
        ) : (
          <div className="mt-3 flex flex-col gap-2.5">
            {result.hits.map((h, i) => (
              <article key={i} className="rounded-xl border border-line2 bg-ink px-3 py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono text-[12.5px] font-bold text-paper">{h.title}</span>
                  <span className="font-mono text-[11.5px] text-teal">{(h.score * 100).toFixed(1)}%</span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(100, h.score * 100))}%` }} />
                </div>
                <p className="m-0 mt-2 text-[12.5px] leading-[1.6] text-fog">{h.content}</p>
              </article>
            ))}
          </div>
        ))}

      {result.kind === "keys" &&
        (result.entries.length === 0 ? (
          <p className="m-0 mt-3 text-[13px] text-fog">{id ? "Cache kosong." : "Cache is empty."}</p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-line2">
            <table className="w-full border-collapse font-mono text-[12.5px]">
              <thead>
                <tr className="bg-ink">
                  <th className="border-b border-line px-2.5 py-1.5 text-left text-fog">key</th>
                  <th className="border-b border-line px-2.5 py-1.5 text-left text-fog">value</th>
                  <th className="border-b border-line px-2.5 py-1.5 text-left text-fog">TTL</th>
                </tr>
              </thead>
              <tbody>
                {result.entries.map((e) => (
                  <tr key={e.key}>
                    <td className="border-b border-line/40 px-2.5 py-1.5 font-bold whitespace-nowrap text-paper">{e.key}</td>
                    <td className="border-b border-line/40 px-2.5 py-1.5 text-fog">{e.value}</td>
                    <td className="border-b border-line/40 px-2.5 py-1.5 whitespace-nowrap text-dim">{e.ttl}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

      {result.kind === "text" && (
        <p className="m-0 mt-3 font-mono text-[13px] text-fog">{result.text}</p>
      )}
    </section>
  );
}

export default function ExperimentLab({
  experiment,
  onDelete,
  onBack,
}: {
  experiment: Experiment;
  onDelete: () => void;
  onBack?: () => void;
}) {
  const { lang } = useLang();
  const id = lang === "id";
  const handleRef = useRef<ConsoleHandle | null>(null);
  const [result, setResult] = useState<ExpResult | null>(null);
  const meta = ENGINE_META[experiment.engine];
  const Icon = meta.icon;

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-line bg-panel px-4 py-3">
        <span className="h-2 w-2 flex-none rounded-full bg-accent" />
        <span className="text-[13px] text-fog">
          Database: <span className="font-mono font-bold text-paper">{experiment.name}</span>
        </span>
        <span className="inline-flex flex-none items-center gap-1.5 rounded-full border border-accent2/40 px-2.5 py-0.5 text-[11px] font-semibold text-accent2">
          <Icon size={11} />
          {meta.label}
        </span>
        <span className="font-mono text-[11.5px] text-dim">
          {id ? "hanya di tab ini" : "in this tab only"}
        </span>
        <div className="ml-auto flex flex-none items-center gap-2 max-[640px]:ml-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line2 bg-transparent px-3 py-1 text-[11.5px] font-semibold text-dim transition-colors hover:border-accent2/50 hover:text-paper"
            >
              <ArrowLeft size={12} />
              {id ? "Kembali" : "Back"}
            </button>
          )}
          <button
            type="button"
            onClick={onDelete}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line2 bg-transparent px-3 py-1 text-[11.5px] font-semibold text-dim transition-colors hover:border-rose/50 hover:text-rose"
          >
            <Trash2 size={12} />
            {id ? "Hapus eksperimen" : "Delete experiment"}
          </button>
        </div>
      </div>

      {/* Dua kartu atas berukuran SAMA (grid meregang): konsol
          query dan AI Agent. Hasil eksekusi TIDAK di dalam kartu —
          ia tampil di kontainer ketiga lebar penuh di bawah. */}
      <div className="mt-4 grid grid-cols-2 gap-4 max-[900px]:grid-cols-1">
        <section className="flex h-[560px] flex-col rounded-2xl border border-line bg-panel p-5 max-[900px]:h-auto">
          <div className="flex items-center gap-2">
            <Icon size={17} className="text-accent2" />
            <h3 className="m-0 text-[16px] font-bold text-paper">
              {id ? "Konsol query" : "Query console"} · {experiment.name}
            </h3>
          </div>
          <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-0.5">
            {experiment.engine === "sql" && <SqlConsole name={experiment.name} handleRef={handleRef} onResult={setResult} />}
            {experiment.engine === "vector" && <VectorConsole name={experiment.name} handleRef={handleRef} onResult={setResult} />}
            {experiment.engine === "doc" && <DocConsole name={experiment.name} handleRef={handleRef} onResult={setResult} />}
            {experiment.engine === "cache" && <CacheConsole name={experiment.name} handleRef={handleRef} onResult={setResult} />}
          </div>
        </section>
        <AiPanel experiment={experiment} handleRef={handleRef} />
      </div>

      {result && <ResultContainer result={result} />}
    </>
  );
}
