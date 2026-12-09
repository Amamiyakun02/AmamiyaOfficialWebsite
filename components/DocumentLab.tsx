"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Eraser, FileJson, Play, Plus, Search } from "lucide-react";
import Loki from "lokijs";
import { useLang } from "@/lib/i18n";

// Mesin Document (NoSQL) untuk Database Lab: koleksi dokumen
// LokiJS yang hidup 100% di browser (in-memory, hanya tab ini).
// Query mini bergaya Mongo: kosong = semua, field:value,
// field:>angka, field:<angka. Handle sesi diekspos di
// window.AmamiyaLab.document untuk dipakai dari konsol browser.

type Doc = Record<string, unknown>;

const RESULT_LIMIT = 20;

const SAMPLE_DOCS: Doc[] = [
  { nama: "Kopi Tubruk 200g", harga: 28000, stok: 40, kategori: "minuman" },
  { nama: "Teh Melati 100g", harga: 15000, stok: 75, kategori: "minuman" },
  { nama: "Gula Aren 1kg", harga: 32000, stok: 25, kategori: "bahan" },
  { nama: "Mie Instan Goreng", harga: 3500, stok: 200, kategori: "makanan" },
  { nama: "Beras Pulen 5kg", harga: 68000, stok: 12, kategori: "bahan" },
  { nama: "Minyak Goreng 2L", harga: 42000, stok: 30, kategori: "bahan" },
];

const DEFAULT_JSON = `{
  "nama": "Susu Segar 1L",
  "harga": 21000,
  "stok": 18,
  "kategori": "minuman"
}`;

// Buang field internal LokiJS ($loki, meta) dari tampilan/handle.
function clean(doc: Doc): Doc {
  const { $loki, meta, ...rest } = doc as Doc & { $loki?: unknown; meta?: unknown };
  void $loki;
  void meta;
  return rest;
}

// Ubah query mini menjadi filter LokiJS; null = format tidak dikenal.
function parseQuery(q: string): Record<string, unknown> | null {
  const s = q.trim();
  if (s === "") return {};
  const idx = s.indexOf(":");
  if (idx <= 0) return null;
  const field = s.slice(0, idx).trim();
  const raw = s.slice(idx + 1).trim();
  if (!field || raw === "") return null;
  if (raw.startsWith(">") || raw.startsWith("<")) {
    const n = Number(raw.slice(1));
    if (!Number.isFinite(n)) return null;
    return { [field]: raw.startsWith(">") ? { $gt: n } : { $lt: n } };
  }
  const n = Number(raw);
  return { [field]: Number.isFinite(n) && raw !== "" ? n : raw };
}

export default function DocumentLab() {
  const { lang } = useLang();
  const id = lang === "id";

  const collRef = useRef<Loki.Collection<Doc> | null>(null);
  if (collRef.current === null) {
    const db = new Loki("amamiya-document-lab");
    collRef.current = db.addCollection<Doc>("documents");
  }

  const [count, setCount] = useState(0);
  const [jsonText, setJsonText] = useState(DEFAULT_JSON);
  const [insertError, setInsertError] = useState("");
  const [query, setQuery] = useState("");
  const [queryError, setQueryError] = useState("");
  const [results, setResults] = useState<Doc[]>([]);
  const [resultTotal, setResultTotal] = useState(0);

  const runQuery = useCallback((q: string) => {
    const coll = collRef.current;
    if (!coll) return;
    const filter = parseQuery(q);
    if (filter === null) {
      setQueryError(
        id
          ? "Format query tidak dikenal — pakai field:value, field:>angka, atau field:<angka."
          : "Unknown query format — use field:value, field:>number, or field:<number.",
      );
      return;
    }
    setQueryError("");
    const found = coll.find(filter).map(clean);
    setResultTotal(found.length);
    setResults(found.slice(0, RESULT_LIMIT));
    setCount(coll.count());
  }, [id]);

  // Query awal: tampilkan semua (masih kosong).
  useEffect(() => {
    runQuery("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = useCallback(() => runQuery(query), [runQuery, query]);

  const onInsert = useCallback(() => {
    const coll = collRef.current;
    if (!coll) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch (err) {
      setInsertError(
        (id ? "JSON tidak valid: " : "Invalid JSON: ") +
          (err instanceof Error ? err.message : String(err)),
      );
      return;
    }
    if (parsed === null || typeof parsed !== "object") {
      setInsertError(id ? "Dokumen harus berupa objek JSON." : "Document must be a JSON object.");
      return;
    }
    setInsertError("");
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item === "object") coll.insert(item as Doc);
      }
    } else {
      coll.insert(parsed as Doc);
    }
    refresh();
  }, [jsonText, id, refresh]);

  const onSeed = useCallback(() => {
    const coll = collRef.current;
    if (!coll) return;
    coll.clear();
    for (const doc of SAMPLE_DOCS) coll.insert({ ...doc });
    setInsertError("");
    refresh();
  }, [refresh]);

  const onClear = useCallback(() => {
    collRef.current?.clear();
    refresh();
  }, [refresh]);

  // Handle koneksi sesi: bisa dipakai dari konsol browser selama
  // tab ini hidup — AmamiyaLab.document.insert/find/count.
  useEffect(() => {
    const coll = collRef.current;
    if (!coll) return;
    const w = window as unknown as { AmamiyaLab?: Record<string, unknown> };
    w.AmamiyaLab = {
      ...(w.AmamiyaLab ?? {}),
      document: {
        insert: (doc: Doc) => {
          const inserted = coll.insert(doc);
          setCount(coll.count());
          return clean(inserted as Doc);
        },
        find: (q?: string) => {
          const filter = q === undefined ? {} : parseQuery(q);
          if (filter === null) return [];
          return coll.find(filter).map(clean);
        },
        count: () => coll.count(),
      },
    };
  }, []);

  const btnBase =
    "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="w-full">
      {/* Bilah status mini */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-line bg-panel px-4 py-3">
        <span className="h-2 w-2 flex-none rounded-full bg-accent" />
        <span className="text-[13px] text-fog">
          Document Store · <span className="font-mono font-bold text-paper">LokiJS</span>
        </span>
        <span className="inline-flex flex-none items-center rounded-full border border-accent2/40 px-2.5 py-0.5 text-[11px] font-semibold text-accent2">
          {id ? "Aktif" : "Active"}
        </span>
        <span className="ml-auto font-mono text-[11.5px] text-dim max-[640px]:ml-0">
          {id ? "hanya di tab ini" : "in this tab only"} · {count}{" "}
          {id ? "dokumen" : "documents"}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4 max-[900px]:grid-cols-1">
        {/* Panel tambah dokumen */}
        <section className="rounded-2xl border border-line bg-panel p-5">
          <div className="flex items-center gap-2">
            <FileJson size={17} className="text-accent2" />
            <h3 className="m-0 text-[16px] font-bold text-paper">
              {id ? "Tambah dokumen" : "Add document"}
            </h3>
          </div>
          <p className="m-0 mt-2 text-[12.5px] leading-[1.55] text-dim">
            {id
              ? "Tulis dokumen sebagai JSON — objek tunggal atau array objek."
              : "Write a document as JSON — a single object or an array of objects."}
          </p>
          <textarea
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            rows={8}
            spellCheck={false}
            className="mt-3 w-full resize-y rounded-xl border border-line2 bg-ink p-3 font-mono text-[13px] leading-[1.55] text-paper outline-none placeholder:text-dim focus:border-accent2"
          />
          {insertError && (
            <p className="m-0 mt-3 rounded-xl border border-rose/40 bg-ink px-3 py-2 font-mono text-[12.5px] leading-[1.55] whitespace-pre-wrap text-rose">
              {insertError}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onInsert}
              className={`${btnBase} border-0 bg-accent text-ink hover:opacity-90`}
            >
              <Plus size={14} />
              Insert
            </button>
            <button
              type="button"
              onClick={onSeed}
              className={`${btnBase} border border-line2 bg-transparent text-fog hover:text-paper`}
            >
              Seed sample data
            </button>
            <button
              type="button"
              onClick={onClear}
              className={`${btnBase} border border-line2 bg-transparent text-fog hover:text-paper`}
            >
              <Eraser size={14} />
              Clear
            </button>
          </div>
        </section>

        {/* Panel query */}
        <section className="rounded-2xl border border-line bg-panel p-5">
          <div className="flex items-center gap-2">
            <Search size={17} className="text-accent2" />
            <h3 className="m-0 text-[16px] font-bold text-paper">Query</h3>
          </div>
          <p className="m-0 mt-2 text-[12.5px] leading-[1.55] text-dim">
            {id ? "Gaya Mongo sederhana:" : "Simple Mongo-style:"}{" "}
            <span className="font-mono text-fog">field:value</span>,{" "}
            <span className="font-mono text-fog">field:&gt;angka</span>,{" "}
            <span className="font-mono text-fog">field:&lt;angka</span>
            {id ? " — kosongkan untuk semua dokumen." : " — leave empty for all documents."}
          </p>
          <div className="mt-3 flex gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") runQuery(query);
              }}
              spellCheck={false}
              placeholder="kategori:minuman · harga:>20000"
              className="w-full rounded-xl border border-line2 bg-ink px-3 py-2 font-mono text-[13px] text-paper outline-none placeholder:text-dim focus:border-accent2"
            />
            <button
              type="button"
              onClick={() => runQuery(query)}
              className={`${btnBase} flex-none border-0 bg-accent text-ink hover:opacity-90`}
            >
              <Play size={14} />
              Run
            </button>
          </div>
          {queryError && (
            <p className="m-0 mt-3 rounded-xl border border-rose/40 bg-ink px-3 py-2 font-mono text-[12.5px] leading-[1.55] whitespace-pre-wrap text-rose">
              {queryError}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {["", "kategori:bahan", "harga:>20000", "stok:<30"].map((ex) => (
              <button
                key={ex || "all"}
                type="button"
                onClick={() => {
                  setQuery(ex);
                  runQuery(ex);
                }}
                className="cursor-pointer rounded-full border border-line2 bg-transparent px-3 py-1 font-mono text-[11.5px] text-fog transition-colors hover:text-paper"
              >
                {ex === "" ? (id ? "(semua)" : "(all)") : ex}
              </button>
            ))}
          </div>
          <p className="m-0 mt-4 text-[12.5px] leading-[1.55] text-dim">
            {id
              ? "Koleksi: documents · Hasil maks 20 dokumen per query."
              : "Collection: documents · Results capped at 20 documents per query."}
          </p>
        </section>
      </div>

      {/* Panel hasil lebar penuh */}
      <section className="mt-4 rounded-2xl border border-line bg-panel p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="m-0 text-[16px] font-bold text-paper">{id ? "Hasil" : "Results"}</h3>
          <span className="font-mono text-[11.5px] text-dim">
            {id ? "Menampilkan" : "Showing"} {results.length} {id ? "dari" : "of"} {resultTotal}{" "}
            {id ? "dokumen" : "documents"}
          </span>
        </div>
        {results.length === 0 ? (
          <p className="m-0 mt-3 text-[13px] leading-[1.6] text-fog">
            {id
              ? "Belum ada dokumen yang cocok. Coba Seed sample data atau Insert dokumen baru."
              : "No matching documents yet. Try Seed sample data or Insert a new document."}
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-4 max-[900px]:grid-cols-1">
            {results.map((doc, i) => (
              <article key={i} className="overflow-hidden rounded-xl border border-line2 bg-ink">
                <pre className="m-0 overflow-x-auto p-3 font-mono text-[12.5px] leading-[1.6] text-fog">
                  {JSON.stringify(doc, null, 2)}
                </pre>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
