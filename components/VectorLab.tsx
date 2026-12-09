"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Database, Eye, Loader2, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { useLang } from "@/lib/i18n";
import type { PGlite } from "@electric-sql/pglite";

// Mesin VEKTOR Database Lab: PostgreSQL asli (PGlite, WASM) +
// ekstensi pgvector, berjalan 100% di browser. Embedding teks juga
// di browser (Transformers.js, model MiniLM-L6 384 dimensi, diunduh
// sekali dari Hugging Face lalu di-cache browser). Alur RAG-nya:
// dokumen -> potongan -> embedding -> simpan sebagai vektor ->
// pertanyaan di-embedding -> pencarian kemiripan kosinus di SQL.
// Tidak ada data yang dikirim ke server mana pun.

const DIM = 384;
const DB_LABEL = "vectorlab";

type DocRow = { id: number; title: string; chunks: number };
type Hit = { title: string; content: string; score: number };

const SAMPLE_DOCS: { title: string; content: string }[] = [
  {
    title: "Vienna Agent",
    content:
      "Vienna Agent adalah backend FastAPI di balik situs Amamiya. Ia menjalankan dua agent berbasis opencode: agent publik untuk pengunjung portofolio memakai model Mercury, dan agent administrator lewat dashboard memakai model DeepSeek. Backend ini juga menyediakan endpoint chat streaming, manajemen provider AI, dan puluhan tool MCP.",
  },
  {
    title: "Database Lab",
    content:
      "Database Lab adalah eksperimen Amamiya Labs tempat basis data berjalan sepenuhnya di browser pengunjung. Mesin SQL-nya memakai SQLite yang dikompilasi ke WebAssembly lewat sql.js. Pengunjung bisa menulis SQL sendiri atau meminta AI menyusun query; query yang gagal dikirim balik ke AI dan diperbaiki otomatis sampai tiga kali percobaan.",
  },
  {
    title: "Bot Discord Vienne",
    content:
      "Vienne adalah bot Discord untuk moderasi komunitas, musik, dan AI. Bot ini memutar musik dari YouTube dengan perintah play, menampilkan lirik lagu, dan punya fitur chat AI yang menjawab lewat backend Vienna Agent. Untuk moderasi, AI hanya boleh mengusulkan tindakan — keputusan akhir selalu di tangan moderator manusia.",
  },
  {
    title: "Kickflip",
    content:
      "Kickflip adalah dashboard komunitas untuk game Roblox bertema skateboard. Stack-nya FastAPI, bot discord.py, dan Next.js dengan basis data PostgreSQL. Verifikasi pemain Roblox dilakukan lewat RoVer sehingga akun Discord dan akun Roblox terhubung otomatis, lengkap dengan role Verified Player.",
  },
  {
    title: "Amamiya Official Website",
    content:
      "Situs portofolio Amamiya dibangun dengan Next.js dan React, menampilkan latar tipografi interaktif berbasis Canvas. Situs ini dwibahasa Inggris dan Indonesia, punya halaman Labs untuk eksperimen, dan dashboard admin untuk mengelola proyek, keahlian, dan provider AI. Domain resminya amamiya.web.id.",
  },
  {
    title: "MCPServer",
    content:
      "MCPServer adalah server Model Context Protocol dengan lebih dari 60 tool yang bisa dipakai agent AI: membaca email Gmail secara read-only, mengelola file, mencari informasi, dan menjalankan berbagai utilitas. Tool-tool ini dipakai agent publik maupun admin lewat Vienna Agent sesuai batas izin masing-masing.",
  },
];

// Potong teks jadi potongan <= ~450 char mengikuti batas kalimat.
function chunkText(content: string): string[] {
  const sentences = content
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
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

type Extractor = (
  text: string,
  opts: { pooling: "mean"; normalize: boolean },
) => Promise<{ data: Float32Array }>;

export default function VectorLab() {
  const { lang } = useLang();
  const id = lang === "id";
  const dbRef = useRef<PGlite | null>(null);
  const extractorRef = useRef<Extractor | null>(null);
  const [dbState, setDbState] = useState<"loading" | "ready" | "error">("loading");
  const [modelState, setModelState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [chunkTotal, setChunkTotal] = useState(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [question, setQuestion] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [searched, setSearched] = useState(false);
  // Penampil vektor: potongan + angka embedding mentah per dokumen
  const [vecView, setVecView] = useState<{
    docId: number;
    title: string;
    chunks: { content: string; dims: number; norm: number; preview: string }[];
  } | null>(null);

  const toggleVectors = async (doc: DocRow) => {
    if (vecView?.docId === doc.id) {
      setVecView(null);
      return;
    }
    const db = dbRef.current;
    if (!db) return;
    try {
      const res = await db.query<{ content: string; embedding: string }>(
        "SELECT content, embedding::text AS embedding FROM chunks WHERE doc_id = $1 ORDER BY id",
        [doc.id],
      );
      setVecView({
        docId: doc.id,
        title: doc.title,
        chunks: res.rows.map((r) => {
          const nums = r.embedding.replace(/^\[|\]$/g, "").split(",").map(Number);
          const norm = Math.sqrt(nums.reduce((a, b) => a + b * b, 0));
          return {
            content: r.content,
            dims: nums.length,
            norm: Number(norm.toFixed(4)),
            preview: `[${nums.slice(0, 6).map((n) => n.toFixed(4)).join(", ")}, …]`,
          };
        }),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const refreshDocs = useCallback(async () => {
    const db = dbRef.current;
    if (!db) return;
    const res = await db.query<DocRow>(
      `SELECT d.id, d.title,
              (SELECT count(*)::int FROM chunks c WHERE c.doc_id = d.id) AS chunks
         FROM documents d ORDER BY d.id`,
    );
    setDocs(res.rows);
    const total = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM chunks");
    setChunkTotal(total.rows[0]?.n ?? 0);
  }, []);

  // Inisialisasi PostgreSQL (WASM) + pgvector sekali saat tab mesin
  // ini pertama dibuka.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const pgMod = await import("@electric-sql/pglite");
        const vecMod = await import("@electric-sql/pglite/vector");
        const db = await pgMod.PGlite.create({
          extensions: { vector: vecMod.vector },
        });
        if (cancelled) return;
        dbRef.current = db as unknown as PGlite;
        await db.query("CREATE EXTENSION IF NOT EXISTS vector");
        await db.query(
          `CREATE TABLE IF NOT EXISTS documents (
             id SERIAL PRIMARY KEY, title TEXT NOT NULL)`,
        );
        await db.query(
          `CREATE TABLE IF NOT EXISTS chunks (
             id SERIAL PRIMARY KEY,
             doc_id INT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
             content TEXT NOT NULL,
             embedding vector(${DIM}))`,
        );
        setDbState("ready");
        await refreshDocs();
      } catch (err) {
        if (!cancelled) {
          setDbState("error");
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshDocs]);

  // Model embedding dimuat MALAS: baru diunduh saat pertama kali
  // benar-benar dibutuhkan (seed / tambah dokumen / cari).
  const embed = useCallback(async (text: string): Promise<number[]> => {
    if (!extractorRef.current) {
      setModelState("loading");
      try {
        const mod = (await import("@huggingface/transformers")) as unknown as {
          pipeline: (
            task: string,
            model: string,
            opts?: object,
          ) => Promise<Extractor>;
        };
        extractorRef.current = await mod.pipeline(
          "feature-extraction",
          "Xenova/all-MiniLM-L6-v2",
          { dtype: "q8" },
        );
        setModelState("ready");
      } catch (err) {
        setModelState("error");
        throw err;
      }
    }
    const out = await extractorRef.current(text, { pooling: "mean", normalize: true });
    return Array.from(out.data);
  }, []);

  const addDocument = useCallback(
    async (docTitle: string, docContent: string) => {
      const db = dbRef.current;
      if (!db || !docTitle.trim() || !docContent.trim()) return;
      const pieces = chunkText(docContent);
      const inserted = await db.query<{ id: number }>(
        "INSERT INTO documents(title) VALUES ($1) RETURNING id",
        [docTitle.trim()],
      );
      const docId = inserted.rows[0].id;
      for (let i = 0; i < pieces.length; i++) {
        setBusy(
          id
            ? `Mengindeks potongan ${i + 1}/${pieces.length}…`
            : `Indexing chunk ${i + 1}/${pieces.length}…`,
        );
        const vec = await embed(pieces[i]);
        await db.query(
          "INSERT INTO chunks(doc_id, content, embedding) VALUES ($1, $2, $3::vector)",
          [docId, pieces[i], `[${vec.join(",")}]`],
        );
      }
      setBusy("");
      await refreshDocs();
    },
    [embed, id, refreshDocs],
  );

  const search = useCallback(
    async (q: string): Promise<Hit[]> => {
      const db = dbRef.current;
      if (!db || !q.trim()) return [];
      const vec = await embed(q.trim());
      const res = await db.query<Hit>(
        `SELECT d.title, c.content,
                1 - (c.embedding <=> $1::vector) AS score
           FROM chunks c JOIN documents d ON d.id = c.doc_id
          ORDER BY c.embedding <=> $1::vector
          LIMIT 5`,
        [`[${vec.join(",")}]`],
      );
      return res.rows;
    },
    [embed],
  );

  // Handle koneksi sesi: proyek lain di tab yang sama (atau konsol)
  // bisa memakai mesin ini lewat window.AmamiyaLab.vector selama
  // sesi/tab ini masih hidup.
  useEffect(() => {
    if (dbState !== "ready") return;
    const w = window as unknown as { AmamiyaLab?: Record<string, unknown> };
    w.AmamiyaLab = {
      ...(w.AmamiyaLab ?? {}),
      vector: {
        add: (t: string, c: string) => addDocument(t, c),
        search: (q: string) => search(q),
        count: () => docs.length,
      },
    };
  }, [dbState, docs.length, addDocument, search]);

  const onSeed = async () => {
    if (busy) return;
    setError("");
    try {
      for (const doc of SAMPLE_DOCS) {
        setBusy(id ? `Mengindeks: ${doc.title}…` : `Indexing: ${doc.title}…`);
        await addDocument(doc.title, doc.content);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };

  const onAdd = async () => {
    if (busy || !title.trim() || !content.trim()) return;
    setError("");
    try {
      await addDocument(title, content);
      setTitle("");
      setContent("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };

  const onDelete = async (docId: number) => {
    const db = dbRef.current;
    if (!db) return;
    await db.query("DELETE FROM documents WHERE id = $1", [docId]);
    await refreshDocs();
  };

  const onSearch = async () => {
    if (busy || !question.trim()) return;
    setError("");
    setBusy(id ? "Mencari…" : "Searching…");
    try {
      setHits(await search(question));
      setSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };

  const btnBase =
    "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <>
      {/* Bilah status mesin vektor */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-line bg-panel px-4 py-3">
        <span
          className={`h-2 w-2 flex-none rounded-full ${
            dbState === "ready" ? "bg-accent" : dbState === "loading" ? "animate-pulse bg-amber-300" : "bg-rose"
          }`}
        />
        <span className="text-[13px] text-fog">
          Database:{" "}
          <span className="font-mono font-bold text-paper">
            {dbState === "error" ? (id ? "Tidak ada basis data" : "No database") : DB_LABEL}
          </span>
        </span>
        <span className="inline-flex flex-none items-center rounded-full border border-accent2/40 px-2.5 py-0.5 text-[11px] font-semibold text-accent2">
          {dbState === "ready" ? (id ? "Aktif" : "Active") : dbState === "loading" ? (id ? "Menyalakan…" : "Starting…") : (id ? "Tidak terhubung" : "Disconnected")}
        </span>
        {dbState === "ready" && (
          <span className="ml-auto font-mono text-[11.5px] text-dim max-[640px]:ml-0">
            PostgreSQL (WASM) · pgvector · {DIM} {id ? "dimensi" : "dims"} · {docs.length}{" "}
            {id ? "dokumen" : "docs"} · {chunkTotal} {id ? "potongan" : "chunks"}
          </span>
        )}
      </div>

      <p className="m-0 mt-4 max-w-[720px] text-[14px] leading-[1.65] text-fog">
        {id
          ? "RAG sepenuhnya di browser: dokumen dipotong, diubah jadi vektor oleh model embedding lokal (MiniLM), disimpan di PostgreSQL + pgvector, lalu pertanyaanmu dicarikan potongan paling mirip maknanya — bukan sekadar cocok kata. Model diunduh sekali dari Hugging Face lalu tersimpan di cache browser."
          : "Fully in-browser RAG: documents are chunked, turned into vectors by a local embedding model (MiniLM), stored in PostgreSQL + pgvector, and your question retrieves the chunks closest in meaning — not just keyword matches. The model downloads once from Hugging Face and is cached by the browser."}
      </p>

      {(busy || modelState === "loading") && (
        <p className="m-0 mt-3 inline-flex items-center gap-2 font-mono text-[12.5px] text-accent2">
          <Loader2 size={13} className="animate-spin" />
          {modelState === "loading" && !busy
            ? id
              ? "Mengunduh model embedding (sekali saja)…"
              : "Downloading the embedding model (one time only)…"
            : busy}
        </p>
      )}
      {error && (
        <p className="m-0 mt-3 rounded-xl border border-rose/40 bg-panel px-3 py-2 font-mono text-[12.5px] whitespace-pre-wrap text-rose">
          {error}
        </p>
      )}

      <div className="mt-4 grid grid-cols-2 gap-4 max-[900px]:grid-cols-1">
        {/* Panel dokumen */}
        <section className="rounded-2xl border border-line bg-panel p-5">
          <div className="flex items-center gap-2">
            <Database size={17} className="text-accent2" />
            <h3 className="m-0 text-[16px] font-bold text-paper">
              {id ? "Dokumen" : "Documents"}
            </h3>
          </div>
          <div className="mt-3 flex flex-col gap-2">
            {docs.length === 0 ? (
              <p className="m-0 text-[13px] leading-[1.6] text-fog">
                {id
                  ? "Belum ada dokumen. Isi data contoh atau tambahkan dokumenmu sendiri."
                  : "No documents yet. Seed the samples or add your own."}
              </p>
            ) : (
              docs.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center gap-2 rounded-xl border border-line2 bg-ink px-3 py-2"
                >
                  <span className="min-w-0 flex-1 truncate font-mono text-[13px] font-bold text-paper">
                    {doc.title}
                  </span>
                  <span className="font-mono text-[11.5px] text-dim">
                    {doc.chunks} {id ? "potongan" : "chunks"}
                  </span>
                  <button
                    type="button"
                    onClick={() => void toggleVectors(doc)}
                    className="inline-flex flex-none cursor-pointer items-center gap-1 rounded-full border border-line2 bg-transparent px-2.5 py-1 text-[11px] font-semibold text-fog transition-colors hover:border-accent2/50 hover:text-paper"
                  >
                    <Eye size={12} />
                    {id ? "Vektor" : "Vectors"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDelete(doc.id)}
                    className="cursor-pointer text-dim transition-colors hover:text-rose"
                    aria-label={`Delete ${doc.title}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))
            )}
          </div>

          {vecView && (
            <div className="mt-3 rounded-xl border border-accent2/40 bg-ink p-3">
              <p className="m-0 font-mono text-[12px] font-bold text-paper">
                {id ? "Vektor dari" : "Vectors of"} “{vecView.title}”
                <span className="ml-2 font-normal text-dim">
                  {vecView.chunks.length} {id ? "potongan" : "chunks"} · {DIM} {id ? "dimensi" : "dims"}
                </span>
              </p>
              <div className="mt-2 flex max-h-[260px] flex-col gap-2 overflow-y-auto pr-1">
                {vecView.chunks.map((c, i) => (
                  <div key={i} className="rounded-lg border border-line2 bg-panel px-3 py-2">
                    <p className="m-0 line-clamp-2 text-[12px] leading-[1.55] text-fog">{c.content}</p>
                    <p className="m-0 mt-1.5 overflow-x-auto font-mono text-[11.5px] whitespace-nowrap text-teal">{c.preview}</p>
                    <p className="m-0 mt-1 font-mono text-[11px] text-dim">
                      {c.dims} {id ? "dimensi" : "dims"} · {id ? "norma" : "norm"} {c.norm}
                    </p>
                  </div>
                ))}
              </div>
              <p className="m-0 mt-2 text-[11.5px] leading-[1.55] text-dim">
                {id
                  ? "Yang tampil hanya 6 angka pertama dari 384 — vektor lengkapnya tersimpan di tabel chunks (kolom embedding)."
                  : "Only the first 6 of 384 numbers are shown — the full vectors live in the chunks table (embedding column)."}
              </p>
            </div>
          )}

          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={id ? "Judul dokumen" : "Document title"}
            className="mt-4 w-full rounded-xl border border-line2 bg-ink px-3 py-2 font-mono text-[13px] text-paper outline-none placeholder:text-dim"
          />
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={id ? "Isi dokumen…" : "Document content…"}
            rows={4}
            className="mt-2 w-full resize-y rounded-xl border border-line2 bg-ink px-3 py-2 font-mono text-[13px] leading-[1.55] text-paper outline-none placeholder:text-dim"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void onAdd()}
              disabled={dbState !== "ready" || !!busy || !title.trim() || !content.trim()}
              className={`${btnBase} border-0 bg-accent text-ink hover:opacity-90`}
            >
              <Plus size={14} />
              {id ? "Tambah & indeks" : "Add & index"}
            </button>
            <button
              type="button"
              onClick={() => void onSeed()}
              disabled={dbState !== "ready" || !!busy}
              className={`${btnBase} border border-line2 bg-transparent text-fog hover:text-paper`}
            >
              <Sparkles size={14} />
              {id ? "Isi data contoh" : "Seed sample docs"}
            </button>
          </div>
        </section>

        {/* Panel pencarian semantik */}
        <section className="flex flex-col rounded-2xl border border-line bg-panel p-5">
          <div className="flex items-center gap-2">
            <Search size={17} className="text-accent2" />
            <h3 className="m-0 text-[16px] font-bold text-paper">
              {id ? "Pencarian semantik" : "Semantic search"}
            </h3>
          </div>
          <div className="mt-3 flex flex-col gap-2.5">
            {hits.length === 0 ? (
              <p className="m-0 text-[13px] leading-[1.6] text-fog">
                {searched
                  ? id
                    ? "Tidak ada hasil. Coba pertanyaan lain atau tambah dokumen dulu."
                    : "No results. Try another question or add documents first."
                  : id
                    ? "Contoh: “backend apa yang menjalankan agent AI di situs ini?” atau “bagaimana verifikasi pemain Roblox bekerja?”"
                    : "Try: “what backend runs the AI agents on this site?” or “how does Roblox player verification work?”"}
              </p>
            ) : (
              hits.map((hit, i) => (
                <article key={i} className="rounded-xl border border-line2 bg-ink px-3 py-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[12.5px] font-bold text-paper">{hit.title}</span>
                    <span className="font-mono text-[11.5px] text-teal">
                      {(hit.score * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line">
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: `${Math.max(0, Math.min(100, hit.score * 100))}%` }}
                    />
                  </div>
                  <p className="m-0 mt-2 text-[12.5px] leading-[1.6] text-fog">{hit.content}</p>
                </article>
              ))
            )}
          </div>
          <div className="mt-auto flex gap-2 pt-4">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void onSearch();
              }}
              placeholder={id ? "Tanyakan sesuatu tentang dokumen…" : "Ask something about the documents…"}
              className="min-w-0 flex-1 rounded-full border border-line2 bg-ink px-4 py-2 text-[13px] text-paper outline-none placeholder:text-dim"
            />
            <button
              type="button"
              onClick={() => void onSearch()}
              disabled={dbState !== "ready" || !!busy || !question.trim() || docs.length === 0}
              className={`${btnBase} flex-none border-0 bg-accent text-ink hover:opacity-90`}
            >
              <Search size={14} />
              {id ? "Cari" : "Search"}
            </button>
          </div>
        </section>
      </div>

      {/* Kartu koneksi sesi */}
      <section className="mt-4 rounded-2xl border border-line bg-panel p-5">
        <h3 className="m-0 text-[16px] font-bold text-paper">
          {id ? "Koneksi sesi" : "Session connection"}
        </h3>
        <p className="m-0 mt-2 max-w-[720px] text-[13px] leading-[1.65] text-fog">
          {id
            ? "Selama tab ini hidup, mesin vektor ini bisa dipakai dari konsol browser atau skrip di halaman yang sama lewat handle berikut — koneksi sementaramu untuk bereksperimen, hilang begitu tab ditutup."
            : "While this tab lives, this vector engine can be used from the browser console or same-page scripts through this handle — your temporary connection for experimenting, gone when the tab closes."}
        </p>
        <pre className="m-0 mt-3 overflow-x-auto rounded-xl border border-line2 bg-ink px-3 py-2.5 font-mono text-[12.5px] leading-[1.6] text-fog">
{`await AmamiyaLab.vector.add("Judul", "Isi dokumen...")
await AmamiyaLab.vector.search("pertanyaanmu")
AmamiyaLab.vector.count()`}
        </pre>
      </section>
    </>
  );
}
