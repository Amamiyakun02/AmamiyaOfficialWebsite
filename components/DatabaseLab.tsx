"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronsUpDown,
  Database,
  Loader2,
  Play,
  RotateCcw,
  Search,
  Send,
  Sparkles,
} from "lucide-react";
import { useLang } from "@/lib/i18n";
import ChatMarkdown from "@/components/ChatMarkdown";
import { DB_NAME, dbManager, type DbSchema } from "@/lib/db-lab/dbManager";
import { agentController } from "@/lib/db-lab/agentController";
import type { DictKey } from "@/lib/dict";

// Eksperimen Labs ketiga: Database Lab. SQLite (sql.js/WASM)
// berjalan di Web Worker di browser pengunjung; backend hanya
// jembatan ke AI — skema dikirim, query diterima, dieksekusi lokal.

const SEED_SQL = `CREATE TABLE IF NOT EXISTS produk (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT,
  harga INTEGER,
  stok INTEGER
);
CREATE TABLE IF NOT EXISTS pesanan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  produk_id INTEGER,
  jumlah INTEGER,
  tanggal TEXT
);
DELETE FROM produk;
DELETE FROM pesanan;
INSERT INTO produk (nama, harga, stok) VALUES
  ('Kopi Tubruk 200g', 28000, 40),
  ('Teh Melati 100g', 15000, 75),
  ('Gula Aren 1kg', 32000, 25),
  ('Mie Instan Goreng', 3500, 200),
  ('Beras Pulen 5kg', 68000, 12),
  ('Minyak Goreng 2L', 42000, 30);
INSERT INTO pesanan (produk_id, jumlah, tanggal) VALUES
  (1, 3, '2026-12-01'),
  (4, 10, '2026-12-02'),
  (5, 1, '2026-12-03');
SELECT * FROM produk ORDER BY id;`;

const EXAMPLE_KEYS: DictKey[] = ["dblab.ex1", "dblab.ex2", "dblab.ex3", "dblab.ex4"];
const CONTENTS_LIMIT = 20;

type ChatMsg = { role: "user" | "assistant" | "system"; text: string };
type TableContent = { name: string; columns: string[]; rows: unknown[][]; total: number };

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export default function DatabaseLab() {
  const { t } = useLang();
  const [schema, setSchema] = useState<DbSchema>({ tables: [] });
  const [contents, setContents] = useState<TableContent[]>([]);
  const contentsLoadRef = useRef(0);
  const [dbState, setDbState] = useState<"loading" | "ready" | "error">("loading");
  const [dbSize, setDbSize] = useState(0);
  const dbReady = dbState === "ready";
  const [sql, setSql] = useState("");
  const [execError, setExecError] = useState("");
  const [running, setRunning] = useState(false);

  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [aiState, setAiState] = useState<"checking" | "ready" | "unavailable">("checking");
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const pushMsg = useCallback((role: ChatMsg["role"], text: string) => {
    setMessages((prev) => [...prev, { role, text }]);
  }, []);

  // Isi data tiap tabel untuk panel "Isi tabel" — nama tabel
  // berasal dari skema (sqlite_master), tetap dikutip aman.
  const loadContents = useCallback(async (tables: DbSchema["tables"]) => {
    const loadId = ++contentsLoadRef.current;
    const out: { name: string; columns: string[]; rows: unknown[][]; total: number }[] = [];
    for (const table of tables) {
      const ident = `"${table.name.replace(/"/g, '""')}"`;
      try {
        const countRes = await dbManager.executeQuery(`SELECT COUNT(*) AS n FROM ${ident};`);
        const total = Number(countRes.rows[0]?.[0] ?? 0);
        const dataRes = await dbManager.executeQuery(
          `SELECT * FROM ${ident} LIMIT ${CONTENTS_LIMIT + 1};`,
        );
        out.push({
          name: table.name,
          columns: dataRes.columns,
          rows: dataRes.rows,
          total: Number.isFinite(total) ? total : dataRes.rows.length,
        });
      } catch {
        out.push({ name: table.name, columns: [], rows: [], total: 0 });
      }
    }
    if (contentsLoadRef.current === loadId) setContents(out);
  }, []);

  const refreshSchema = useCallback(async () => {
    try {
      const next = await dbManager.getLocalSchema();
      setSchema(next);
      setDbState("ready");
      void loadContents(next.tables);
      try {
        setDbSize(await dbManager.getSizeBytes());
      } catch {
        /* ukuran hanya info bilah status — abaikan bila gagal */
      }
    } catch {
      // Gagal sebelum pernah siap = mesin tidak terhubung; sesudah
      // siap, panel tetap menampilkan keadaan terakhir.
      setDbState((prev) => (prev === "ready" ? prev : "error"));
    }
  }, [loadContents]);

  useEffect(() => {
    void refreshSchema();
  }, [refreshSchema]);

  useEffect(() => {
    let alive = true;
    agentController
      .initSession()
      .then(() => {
        if (alive) setAiState("ready");
      })
      .catch(() => {
        if (alive) setAiState("unavailable");
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, chatBusy]);

  // Sesudah eksekusi berhasil: cukup segarkan skema + isi tabel —
  // kontainer besar di bawah adalah satu-satunya tempat hasil dan
  // isi basis data ditampilkan sekarang.
  const applyResult = useCallback(() => {
    setExecError("");
    void refreshSchema();
  }, [refreshSchema]);

  const runSql = useCallback(
    async (text: string) => {
      const query = text.trim();
      if (!query || running) return;
      setRunning(true);
      setExecError("");
      try {
        await dbManager.executeQuery(query);
        applyResult();
      } catch (err) {
        setExecError(err instanceof Error ? err.message : String(err));
        void refreshSchema();
      } finally {
        setRunning(false);
      }
    },
    [applyResult, refreshSchema, running],
  );

  // Seed berjalan DIAM-DIAM: skrip contoh TIDAK dibuang ke editor
  // dan hasilnya TIDAK memenuhi panel Result kartu editor. Datanya
  // langsung masuk basis data, lalu kontainer besar di bawah yang
  // menampilkannya (muncul begitu daftar tabel terisi).
  const onSeed = useCallback(async () => {
    if (running) return;
    setRunning(true);
    setExecError("");
    try {
      await dbManager.executeQuery(SEED_SQL);
      await refreshSchema();
    } catch (err) {
      setExecError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }, [refreshSchema, running]);

  const onReset = useCallback(async () => {
    if (running) return;
    setRunning(true);
    try {
      await dbManager.resetDatabase();
      setExecError("");
      await refreshSchema();
    } catch (err) {
      setExecError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }, [refreshSchema, running]);

  const sendChat = useCallback(async () => {
    const prompt = chatInput.trim();
    if (!prompt || chatBusy || aiState !== "ready") return;
    pushMsg("user", prompt);
    setChatInput("");
    setChatBusy(true);
    await agentController.ask(prompt, {
      onReply: (reply) => pushMsg("assistant", reply),
      onQuery: (query, attempt) => {
        setSql(query);
        pushMsg(
          "system",
          attempt > 1
            ? `${t("dblab.retryAttempt", { attempt, max: 3 })}\n${query}`
            : `${t("dblab.queryLabel")}\n${query}`,
        );
      },
      onResult: (res) => {
        applyResult();
        pushMsg(
          "system",
          res.columns.length > 0
            ? t("dblab.resultRows", { n: res.rows.length })
            : t("dblab.rowsAffected", { n: res.modified }),
        );
      },
      onError: (message) => pushMsg("system", message),
    });
    setChatBusy(false);
  }, [aiState, applyResult, chatBusy, chatInput, pushMsg, t]);

  const btnBase =
    "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-50";

  // Chrome halaman (bingkai, judul, tab mesin) kini disediakan
  // DbLabHub; komponen ini adalah ISI mesin SQL saja: bilah status
  // + dua kartu + kontainer besar isi tabel.
  return (
    <>
      {/* Bilah status lokasi: user selalu tahu sedang berada di
          basis data apa — atau tidak terhubung sama sekali. */}
          <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-line bg-panel px-4 py-3">
            <span
              className={`h-2 w-2 flex-none rounded-full ${
                dbState === "ready"
                  ? "bg-accent"
                  : dbState === "loading"
                    ? "animate-pulse bg-amber-300"
                    : "bg-rose"
              }`}
            />
            <span className="text-[13px] text-fog">
              {t("dblab.statusLabel")}:{" "}
              <span className="font-mono font-bold text-paper">
                {dbState === "error" ? t("dblab.statusNone") : DB_NAME}
              </span>
            </span>
            <span
              className={`inline-flex flex-none items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                dbState === "ready"
                  ? "border-accent2/40 text-accent2"
                  : "border-line2 text-dim"
              }`}
            >
              {dbState === "ready"
                ? t("dblab.statusActive")
                : dbState === "loading"
                  ? t("dblab.statusLoading")
                  : t("dblab.statusOff")}
            </span>
            {dbState === "ready" && (
              <span className="ml-auto font-mono text-[11.5px] text-dim max-[640px]:ml-0">
                {t("dblab.statusMeta", {
                  tables: schema.tables.length,
                  size: formatBytes(dbSize),
                })}
              </span>
            )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-4 max-[900px]:grid-cols-1">
            {/* Panel basis data */}
            <section className="rounded-2xl border border-line bg-panel p-5">
              <div className="flex items-center gap-2">
                <Database size={17} className="text-accent2" />
                <h3 className="m-0 text-[16px] font-bold text-paper">{t("dblab.dbPanel")}</h3>
              </div>
              <p className="m-0 mt-2 text-[12.5px] leading-[1.55] text-dim">
                {dbReady ? t("dblab.dbReady") : t("dblab.dbLoading")}
              </p>

              <h4 className="m-0 mt-5 text-[12px] font-bold tracking-[0.14em] text-accent2">
                {t("dblab.schemaTitle")}
              </h4>
              {schema.tables.length === 0 ? (
                <p className="m-0 mt-2 text-[13px] leading-[1.6] text-fog">{t("dblab.noTables")}</p>
              ) : (
                <ul className="m-0 mt-2 flex list-none flex-col gap-2 p-0">
                  {schema.tables.map((table) => (
                    <li key={table.name} className="rounded-xl border border-line2 bg-ink px-3 py-2">
                      <span className="font-mono text-[13px] font-bold text-paper">{table.name}</span>
                      <span className="mt-0.5 block font-mono text-[11.5px] leading-[1.6] text-dim">
                        {table.columns.map((c) => `${c.name} ${c.type}`.trim()).join(" · ")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <label
                htmlFor="dblab-sql"
                className="m-0 mt-5 block text-[12px] font-bold tracking-[0.14em] text-accent2"
              >
                {t("dblab.sqlEditor")}
              </label>
              <textarea
                id="dblab-sql"
                value={sql}
                onChange={(e) => setSql(e.target.value)}
                rows={6}
                spellCheck={false}
                placeholder={t("dblab.sqlPlaceholder")}
                className="mt-2 w-full resize-y rounded-xl border border-line2 bg-ink p-3 font-mono text-[13px] leading-[1.55] text-paper outline-none placeholder:text-dim focus:border-accent2"
              />
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void runSql(sql)}
                  disabled={running || !sql.trim()}
                  className={`${btnBase} border-0 bg-accent text-ink hover:opacity-90`}
                >
                  {running ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                  {running ? t("dblab.running") : t("dblab.run")}
                </button>
                <button
                  type="button"
                  onClick={onSeed}
                  disabled={running}
                  className={`${btnBase} border border-line2 bg-transparent text-fog hover:text-paper`}
                >
                  {t("dblab.seed")}
                </button>
                <button
                  type="button"
                  onClick={() => void onReset()}
                  disabled={running}
                  className={`${btnBase} border border-line2 bg-transparent text-fog hover:text-paper`}
                >
                  <RotateCcw size={14} />
                  {t("dblab.reset")}
                </button>
              </div>

              {/* Hasil eksekusi TIDAK lagi ditampilkan sebagai tabel
                  di kartu ini (permintaan user): hasil dan perubahan
                  data terlihat di kontainer besar di bawah, yang
                  diperbarui tiap eksekusi. Di sini hanya error yang
                  tetap ditampilkan supaya kegagalan tidak senyap. */}
              {execError && (
                <p className="m-0 mt-5 rounded-xl border border-rose/40 bg-ink px-3 py-2 font-mono text-[12.5px] leading-[1.55] whitespace-pre-wrap text-rose">
                  {execError}
                </p>
              )}
            </section>

            {/* Panel chat AI */}
            <section className="flex flex-col rounded-2xl border border-line bg-panel p-5">
              <div className="flex items-center gap-2">
                <Sparkles size={17} className="text-accent2" />
                <h3 className="m-0 text-[16px] font-bold text-paper">{t("dblab.aiPanel")}</h3>
              </div>

              {aiState === "checking" && (
                <p className="m-0 mt-3 inline-flex items-center gap-2 text-[12.5px] text-dim">
                  <Loader2 size={13} className="animate-spin" /> {t("dblab.aiChecking")}
                </p>
              )}
              {aiState === "unavailable" && (
                <p className="m-0 mt-3 rounded-xl border border-line2 bg-ink px-3 py-2 text-[12.5px] leading-[1.55] text-fog">
                  {t("dblab.aiUnavailable")}
                </p>
              )}

              <div
                ref={chatScrollRef}
                className="mt-4 flex max-h-[430px] min-h-[220px] flex-1 flex-col gap-2 overflow-y-auto pr-1"
              >
                {messages.length === 0 ? (
                  <p className="m-0 text-[13px] leading-[1.6] text-dim">{t("dblab.chatEmpty")}</p>
                ) : (
                  messages.map((msg, i) => (
                    <div
                      key={i}
                      className={
                        msg.role === "user"
                          ? "ml-auto max-w-[92%] rounded-xl bg-[#14264d] px-3 py-2 text-[13px] leading-[1.55] whitespace-pre-wrap text-paper"
                          : msg.role === "assistant"
                            ? "mr-auto max-w-[92%] rounded-xl border border-line2 bg-ink px-3 py-2 text-[13px] leading-[1.55] whitespace-pre-wrap text-fog"
                            : "mr-auto max-w-[92%] rounded-xl border border-dashed border-line2 bg-transparent px-3 py-2 font-mono text-[12px] leading-[1.55] whitespace-pre-wrap text-dim"
                      }
                    >
                      {msg.role === "assistant" ? (
                        // Markdown + syntax highlighting yang sama
                        // dengan chat Assistant & dashboard
                        <ChatMarkdown text={msg.text} />
                      ) : (
                        msg.text
                      )}
                    </div>
                  ))
                )}
                {chatBusy && (
                  <p className="m-0 inline-flex items-center gap-2 text-[12.5px] text-dim">
                    <Loader2 size={13} className="animate-spin" /> {t("dblab.thinking")}
                  </p>
                )}
              </div>

              <div className="mt-4 flex flex-wrap gap-1.5">
                {EXAMPLE_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setChatInput(t(key))}
                    disabled={aiState !== "ready" || chatBusy}
                    className="cursor-pointer rounded-full border border-line2 bg-transparent px-3 py-1.5 text-[12px] text-fog transition-colors hover:text-paper disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {t(key)}
                  </button>
                ))}
              </div>

              <div className="mt-3 flex gap-2">
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void sendChat();
                    }
                  }}
                  disabled={aiState !== "ready" || chatBusy}
                  placeholder={t("dblab.chatPlaceholder")}
                  className="min-w-0 flex-1 rounded-full border border-line2 bg-ink px-4 py-2.5 text-[13.5px] text-paper outline-none placeholder:text-dim focus:border-accent2 disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={() => void sendChat()}
                  disabled={aiState !== "ready" || chatBusy || !chatInput.trim()}
                  className={`${btnBase} flex-none border-0 bg-accent text-ink hover:opacity-90`}
                >
                  <Send size={14} />
                  {t("dblab.send")}
                </button>
              </div>
            </section>
          </div>

          {/* Panel isi tabel: kartu BARU yang MUNCUL di bawah dua
              kartu utama begitu ada tabel di basis data (sebelumnya
              tidak dirender sama sekali). Kartu per tabel berisi DATA
              sungguhan, memuat ulang tiap skema berubah. */}
          {contents.length > 0 && (
            <section className="mt-4 rounded-2xl border border-line bg-panel p-5">
              {/* Kepala kartu = identitas basis data lengkap: nama,
                  status aktif, dan meta (mesin, jumlah tabel, ukuran);
                  di bawahnya kartu-kartu tabel berisi data lengkap. */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Database size={17} className="text-accent2" />
                <h3 className="m-0 font-mono text-[16px] font-bold text-paper">
                  {t("dblab.statusLabel")}: {DB_NAME}
                </h3>
                <span className="rounded-full border border-teal/50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal">
                  {t("dblab.statusActive")}
                </span>
                <span className="ml-auto font-mono text-[11.5px] text-dim max-[700px]:ml-0">
                  {t("dblab.statusMeta", {
                    tables: schema.tables.length,
                    size: formatBytes(dbSize),
                  })}
                </span>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-4 max-[900px]:grid-cols-1">
                {contents.map((table, ti) => (
                  <TableCard
                    key={table.name}
                    table={table}
                    wide={ti % 2 === 0}
                  />
                ))}
              </div>
            </section>
          )}
    </>
  );
}

// Kartu satu tabel di kontainer basis data: INTERAKTIF — judul
// kolom bisa diklik untuk mengurutkan (naik/turun, angka diurutkan
// sebagai angka, NULL selalu di bawah), ada kotak cari yang
// menyaring baris secara langsung, dan baris menyala saat dihover.
// Semua interaksi lokal di sisi klien atas baris yang sudah
// dimuat; data sumbernya sendiri tetap dari basis data sungguhan.
function TableCard({ table, wide }: { table: TableContent; wide: boolean }) {
  const { t } = useLang();
  const [sortIdx, setSortIdx] = useState<number | null>(null);
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [query, setQuery] = useState("");

  // Data tabel berubah (eksekusi/seed/reset) -> interaksi mulai bersih.
  useEffect(() => {
    setSortIdx(null);
    setSortDir(1);
    setQuery("");
  }, [table]);

  const q = query.trim().toLowerCase();
  const filtered =
    q === ""
      ? table.rows
      : table.rows.filter((row) =>
          row.some((v) => String(v ?? "").toLowerCase().includes(q)),
        );
  const shown =
    sortIdx === null
      ? filtered
      : [...filtered].sort((a, b) => {
          const av = a[sortIdx];
          const bv = b[sortIdx];
          if (av === null || av === undefined) return 1;
          if (bv === null || bv === undefined) return -1;
          const an = typeof av === "number" ? av : Number(av);
          const bn = typeof bv === "number" ? bv : Number(bv);
          const cmp =
            !Number.isNaN(an) && !Number.isNaN(bn) && av !== "" && bv !== ""
              ? an - bn
              : String(av).localeCompare(String(bv));
          return cmp * sortDir;
        });

  const onSort = (i: number) => {
    if (sortIdx !== i) {
      setSortIdx(i);
      setSortDir(1);
    } else if (sortDir === 1) {
      setSortDir(-1);
    } else {
      setSortIdx(null);
      setSortDir(1);
    }
  };

  return (
    <article
      className={`overflow-hidden rounded-xl border border-line2 bg-ink ${
        wide ? "col-span-2" : "col-span-1"
      } max-[900px]:col-span-1`}
    >
      <header className="border-b border-line px-3 py-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-mono text-[13.5px] font-bold text-paper">{table.name}</span>
          <span className="font-mono text-[11.5px] text-dim">
            {t("dblab.showingRows", { n: shown.length, total: table.total })}
          </span>
        </div>
        {table.total > 0 && (
          <label className="mt-2 flex items-center gap-1.5 rounded-full border border-line2 bg-panel px-2.5 py-1">
            <Search size={12} className="flex-none text-dim" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("dblab.searchRows")}
              className="w-full bg-transparent font-mono text-[12px] text-paper outline-none placeholder:text-dim"
            />
          </label>
        )}
      </header>
      {table.total === 0 || table.rows.length === 0 ? (
        <p className="m-0 px-3 py-3 text-[12.5px] text-dim">{t("dblab.tableEmpty")}</p>
      ) : shown.length === 0 ? (
        <p className="m-0 px-3 py-3 text-[12.5px] text-dim">{t("dblab.noRows")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse font-mono text-[12.5px]">
            <thead>
              <tr className="bg-panel">
                {table.columns.map((col, i) => (
                  <th key={i} className="border-b border-line p-0 text-left">
                    <button
                      type="button"
                      onClick={() => onSort(i)}
                      className={`flex w-full cursor-pointer items-center gap-1 px-2.5 py-1.5 text-left transition-colors hover:text-paper ${
                        sortIdx === i ? "text-teal" : "text-fog"
                      }`}
                    >
                      {col}
                      {sortIdx === i ? (
                        sortDir === 1 ? (
                          <ArrowUp size={11} />
                        ) : (
                          <ArrowDown size={11} />
                        )
                      ) : (
                        <ChevronsUpDown size={11} className="opacity-50" />
                      )}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, CONTENTS_LIMIT).map((row, ri) => (
                <tr key={ri} className="transition-colors hover:bg-panel">
                  {row.map((value, ci) => (
                    <td
                      key={ci}
                      className="border-b border-line/40 px-2.5 py-1.5 whitespace-nowrap text-fog"
                    >
                      {value === null || value === undefined ? "NULL" : String(value)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}
