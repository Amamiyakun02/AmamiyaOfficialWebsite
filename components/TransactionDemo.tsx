"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Play, RotateCcw, X } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { dbManager } from "@/lib/db-lab/dbManager";

// Demo Transaksi (Database Lab): simulasi flash sale di atas tabel
// SQLite yang sama dengan Database Lab. Banyak pembeli berebut stok
// sedikit secara SERENTAK. Mode naive memisahkan cek dan pengurangan
// (SELECT lalu UPDATE tanpa syarat) sehingga terjadi race condition
// dan stok bisa minus; mode aman memakai satu UPDATE atomik
// bersyarat stok > 0 sehingga stok tidak pernah negatif.

const TABLE = "flashsale_produk";
const PRODUCT_ID = 1;
const PRODUCT_NAME = "Headset Edisi Terbatas";
const DEFAULT_STOCK = 5;
const DEFAULT_BUYERS = 20;
const MAX_BUYERS = 100;
const LOG_LIMIT = 40;

type Mode = "naive" | "safe";
type BuyerState = "waiting" | "processing" | "success" | "rejected";
type Summary = {
  mode: Mode;
  initial: number;
  sold: number;
  rejected: number;
  final: number;
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const jitter = (max: number) => Math.floor(Math.random() * (max + 1));

export default function TransactionDemo() {
  const { lang } = useLang();
  const L = (id: string, en: string) => (lang === "id" ? id : en);

  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState("");
  const [stock, setStock] = useState<number | null>(null);
  const [initialStock, setInitialStock] = useState(DEFAULT_STOCK);
  const [buyerCount, setBuyerCount] = useState(DEFAULT_BUYERS);
  const [mode, setMode] = useState<Mode>("naive");
  const [running, setRunning] = useState(false);
  const [buyers, setBuyers] = useState<BuyerState[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [runError, setRunError] = useState("");

  const runningRef = useRef(false);
  const logRef = useRef<HTMLDivElement | null>(null);

  const pushLog = (line: string) =>
    setLog((prev) => [...prev.slice(-(LOG_LIMIT - 1)), line]);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log]);

  const readStock = async (): Promise<number> => {
    const res = await dbManager.executeQuery(
      `SELECT stok FROM ${TABLE} WHERE id = ${PRODUCT_ID};`,
    );
    return Number(res.rows[0]?.[0] ?? 0);
  };

  // Siapkan tabel demo sekali saat komponen dimuat; produk contoh
  // hanya disisipkan bila tabel masih kosong.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await dbManager.executeQuery(
          `CREATE TABLE IF NOT EXISTS ${TABLE} (
            id INTEGER PRIMARY KEY,
            nama TEXT,
            stok INTEGER
          );`,
        );
        const count = await dbManager.executeQuery(
          `SELECT COUNT(*) FROM ${TABLE};`,
        );
        if (Number(count.rows[0]?.[0] ?? 0) === 0) {
          await dbManager.executeQuery(
            `INSERT OR IGNORE INTO ${TABLE} (id, nama, stok) VALUES (${PRODUCT_ID}, '${PRODUCT_NAME}', ${DEFAULT_STOCK});`,
          );
        }
        const current = await readStock();
        if (!cancelled) {
          setStock(current);
          setReady(true);
        }
      } catch (err) {
        if (!cancelled) {
          setInitError(err instanceof Error ? err.message : String(err));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setBuyer = (idx: number, state: BuyerState) =>
    setBuyers((prev) => {
      const next = [...prev];
      next[idx] = state;
      return next;
    });

  const applyInitialStock = async () => {
    await dbManager.executeQuery(
      `UPDATE ${TABLE} SET stok = ${initialStock} WHERE id = ${PRODUCT_ID};`,
    );
    setStock(initialStock);
  };

  const onReset = async () => {
    if (runningRef.current || !ready) return;
    setRunError("");
    setSummary(null);
    setBuyers([]);
    setLog([]);
    try {
      await applyInitialStock();
      pushLog(
        L(
          `Reset: stok diatur ke ${initialStock}.`,
          `Reset: stock set to ${initialStock}.`,
        ),
      );
    } catch (err) {
      setRunError(err instanceof Error ? err.message : String(err));
    }
  };

  const runSimulation = async () => {
    if (runningRef.current || !ready) return;
    const totalBuyers = Math.min(
      MAX_BUYERS,
      Math.max(1, Math.floor(buyerCount) || 1),
    );
    const startStock = Math.max(0, Math.floor(initialStock) || 0);
    runningRef.current = true;
    setRunning(true);
    setRunError("");
    setSummary(null);
    setLog([]);
    setBuyers(Array<BuyerState>(totalBuyers).fill("waiting"));

    let sold = 0;
    let rejected = 0;

    const refreshStock = async () => {
      try {
        setStock(await readStock());
      } catch {
        /* tampilan stok menyusul di akhir — bukan kegagalan simulasi */
      }
    };

    const naiveBuyer = async (i: number) => {
      const no = i + 1;
      setBuyer(i, "processing");
      try {
        // (1) Baca stok — semua pembeli membaca nilai yang sama
        // sebelum ada yang sempat menulis.
        const seen = await readStock();
        pushLog(
          L(
            `Pembeli #${no} membaca stok=${seen}`,
            `Buyer #${no} reads stock=${seen}`,
          ),
        );
        // (2) Jeda acak: di dunia nyata ini jeda jaringan/proses.
        await sleep(jitter(60));
        if (seen > 0) {
          // (3) Kurangi TANPA syarat — nilai yang dibaca sudah basi.
          await dbManager.executeQuery(
            `UPDATE ${TABLE} SET stok = stok - 1 WHERE id = ${PRODUCT_ID};`,
          );
          sold += 1;
          setBuyer(i, "success");
          const now = await readStock();
          setStock(now);
          pushLog(
            L(
              `Pembeli #${no} berhasil (stok ${now})`,
              `Buyer #${no} succeeded (stock ${now})`,
            ),
          );
        } else {
          rejected += 1;
          setBuyer(i, "rejected");
          pushLog(
            L(
              `Pembeli #${no} DITOLAK — stok habis`,
              `Buyer #${no} REJECTED — out of stock`,
            ),
          );
        }
      } catch (err) {
        rejected += 1;
        setBuyer(i, "rejected");
        pushLog(
          `Pembeli #${no} error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    };

    const safeBuyer = async (i: number) => {
      const no = i + 1;
      setBuyer(i, "processing");
      try {
        await sleep(jitter(40));
        // Satu statement atomik: cek stok > 0 dan kurangi sekaligus.
        // SQLite mengeksekusinya tanpa bisa disela pembeli lain.
        const res = await dbManager.executeQuery(
          `UPDATE ${TABLE} SET stok = stok - 1 WHERE id = ${PRODUCT_ID} AND stok > 0;`,
        );
        if (res.modified === 1) {
          sold += 1;
          setBuyer(i, "success");
          const now = await readStock();
          setStock(now);
          pushLog(
            L(
              `Pembeli #${no} berhasil (stok ${now})`,
              `Buyer #${no} succeeded (stock ${now})`,
            ),
          );
        } else {
          rejected += 1;
          setBuyer(i, "rejected");
          pushLog(
            L(
              `Pembeli #${no} DITOLAK — stok habis`,
              `Buyer #${no} REJECTED — out of stock`,
            ),
          );
        }
      } catch (err) {
        rejected += 1;
        setBuyer(i, "rejected");
        pushLog(
          `Pembeli #${no} error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    };

    try {
      await dbManager.executeQuery(
        `UPDATE ${TABLE} SET stok = ${startStock} WHERE id = ${PRODUCT_ID};`,
      );
      setStock(startStock);
      pushLog(
        L(
          `Mulai: ${totalBuyers} pembeli serentak, stok ${startStock}, mode ${mode === "naive" ? "tanpa transaksi" : "dengan transaksi"}.`,
          `Start: ${totalBuyers} concurrent buyers, stock ${startStock}, mode ${mode === "naive" ? "no transaction" : "with transaction"}.`,
        ),
      );
      const buyerFn = mode === "naive" ? naiveBuyer : safeBuyer;
      await Promise.all(
        Array.from({ length: totalBuyers }, (_, i) => buyerFn(i)),
      );
      // Vonis hanya dari basis data, bukan dari hitungan JS.
      const finalStock = await readStock();
      setStock(finalStock);
      setSummary({
        mode,
        initial: startStock,
        sold,
        rejected,
        final: finalStock,
      });
      pushLog(
        L(
          `Selesai: terjual ${sold}, ditolak ${rejected}, stok akhir ${finalStock} (dari basis data).`,
          `Done: sold ${sold}, rejected ${rejected}, final stock ${finalStock} (from the database).`,
        ),
      );
    } catch (err) {
      setRunError(err instanceof Error ? err.message : String(err));
      await refreshStock();
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  };

  const broken =
    summary !== null &&
    summary.mode === "naive" &&
    (summary.final < 0 || summary.sold > summary.initial);
  const luckyNaive =
    summary !== null && summary.mode === "naive" && !broken;

  const btnBase =
    "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-50";
  const inputCls =
    "w-full rounded-xl border border-line2 bg-ink px-3 py-2 font-mono text-[13px] text-paper outline-none focus:border-accent2/60 disabled:opacity-50";

  return (
    <section className="rounded-2xl border border-line bg-panel p-5">
      <div className="flex items-center gap-2">
        <h3 className="m-0 text-[16px] font-bold text-paper">
          {L("Demo Transaksi — Flash Sale", "Transaction Demo — Flash Sale")}
        </h3>
      </div>
      <p className="m-0 mt-2 max-w-[720px] text-[13.5px] leading-[1.65] text-fog">
        {L(
          "Banyak pembeli berebut stok yang sedikit pada saat yang bersamaan. Bila langkah “cek stok” dan “kurangi stok” terpisah, semua pembeli membaca stok yang sama dan sama-sama merasa berhasil — stok pun minus (race condition). Dengan satu perintah atomik, cek-dan-kurangi tidak bisa disela, jadi stok berhenti tepat di nol.",
          "Many buyers fight over a tiny stock at the same moment. If “check stock” and “decrement stock” are separate steps, every buyer reads the same stock and all of them think they succeeded — the stock goes negative (a race condition). With one atomic statement, check-and-decrement cannot be interrupted, so the stock stops exactly at zero.",
        )}
      </p>

      {initError ? (
        <p className="m-0 mt-4 rounded-xl border border-rose/40 bg-ink px-3 py-2 font-mono text-[12.5px] leading-[1.55] whitespace-pre-wrap text-rose">
          {initError}
        </p>
      ) : (
        <>
          {/* Bilah status mini: tabel + stok saat ini */}
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-line2 bg-ink px-3.5 py-2.5">
            <span
              className={`h-2 w-2 flex-none rounded-full ${ready ? "bg-accent" : "animate-pulse bg-amber-300"}`}
            />
            <span className="font-mono text-[12.5px] text-fog">
              {TABLE} · {PRODUCT_NAME}
            </span>
            <span className="ml-auto flex items-baseline gap-2 max-[640px]:ml-0">
              <span className="text-[11px] font-bold tracking-[0.14em] text-dim">
                {L("STOK SAAT INI", "CURRENT STOCK")}
              </span>
              <span className="font-mono text-[22px] leading-none font-bold text-paper">
                {stock === null ? "…" : stock}
              </span>
            </span>
          </div>

          {/* Kontrol simulasi */}
          <div className="mt-4 grid grid-cols-4 gap-3 max-[900px]:grid-cols-2 max-[520px]:grid-cols-1">
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-bold tracking-[0.14em] text-dim">
                {L("STOK AWAL", "INITIAL STOCK")}
              </span>
              <input
                type="number"
                min={0}
                max={999}
                value={initialStock}
                disabled={running}
                onChange={(e) => setInitialStock(Number(e.target.value))}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-bold tracking-[0.14em] text-dim">
                {L("PEMBELI SERENTAK", "CONCURRENT BUYERS")}
              </span>
              <input
                type="number"
                min={1}
                max={MAX_BUYERS}
                value={buyerCount}
                disabled={running}
                onChange={(e) => setBuyerCount(Number(e.target.value))}
                className={inputCls}
              />
            </label>
            <div className="col-span-2 flex items-end gap-2 max-[900px]:col-span-2 max-[520px]:col-span-1">
              <button
                type="button"
                onClick={() => void runSimulation()}
                disabled={!ready || running}
                className={`${btnBase} border-0 bg-accent text-ink hover:opacity-90`}
              >
                {running ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                {L("Jalankan", "Run")}
              </button>
              <button
                type="button"
                onClick={() => void onReset()}
                disabled={!ready || running}
                className={`${btnBase} border border-line2 bg-transparent text-fog hover:text-paper`}
              >
                <RotateCcw size={14} />
                Reset
              </button>
            </div>
          </div>

          {/* Pilihan mode */}
          <div className="mt-3 grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
            <button
              type="button"
              role="radio"
              aria-checked={mode === "naive"}
              disabled={running}
              onClick={() => setMode("naive")}
              className={`cursor-pointer rounded-xl border p-3 text-left transition-colors disabled:opacity-50 ${
                mode === "naive"
                  ? "border-rose/60 bg-ink"
                  : "border-line2 bg-ink/50 hover:border-line"
              }`}
            >
              <span className={`text-[13px] font-bold ${mode === "naive" ? "text-rose" : "text-paper"}`}>
                {L("Tanpa transaksi", "No transaction")}
              </span>
              <span className="mt-1 block font-mono text-[11.5px] leading-[1.55] text-dim">
                SELECT stok → jeda → UPDATE stok - 1
              </span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === "safe"}
              disabled={running}
              onClick={() => setMode("safe")}
              className={`cursor-pointer rounded-xl border p-3 text-left transition-colors disabled:opacity-50 ${
                mode === "safe"
                  ? "border-accent2/60 bg-ink"
                  : "border-line2 bg-ink/50 hover:border-line"
              }`}
            >
              <span className={`text-[13px] font-bold ${mode === "safe" ? "text-accent2" : "text-paper"}`}>
                {L("Dengan transaksi (atomik)", "With transaction (atomic)")}
              </span>
              <span className="mt-1 block font-mono text-[11.5px] leading-[1.55] text-dim">
                UPDATE … SET stok - 1 WHERE stok &gt; 0
              </span>
            </button>
          </div>

          {runError && (
            <p className="m-0 mt-4 rounded-xl border border-rose/40 bg-ink px-3 py-2 font-mono text-[12.5px] leading-[1.55] whitespace-pre-wrap text-rose">
              {runError}
            </p>
          )}

          {/* Grid chip pembeli */}
          {buyers.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {buyers.map((state, i) => (
                <span
                  key={i}
                  title={`#${i + 1}`}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg border font-mono text-[11px] ${
                    state === "success"
                      ? "border-accent2/50 bg-accent2/10 text-accent2"
                      : state === "rejected"
                        ? "border-rose/50 bg-rose/10 text-rose"
                        : state === "processing"
                          ? "animate-pulse border-amber-300/60 bg-amber-300/10 text-amber-300"
                          : "border-line2 bg-ink text-dim"
                  }`}
                >
                  {state === "success" ? (
                    <Check size={13} />
                  ) : state === "rejected" ? (
                    <X size={13} />
                  ) : (
                    i + 1
                  )}
                </span>
              ))}
            </div>
          )}

          {/* Log kejadian */}
          {log.length > 0 && (
            <div
              ref={logRef}
              className="mt-4 h-44 overflow-y-auto rounded-xl border border-line2 bg-ink px-3 py-2 font-mono text-[12px] leading-[1.7] text-fog"
            >
              {log.map((line, i) => (
                <p key={i} className="m-0 whitespace-pre-wrap">
                  {line}
                </p>
              ))}
            </div>
          )}

          {/* Ringkasan akhir + vonis */}
          {summary && (
            <div className="mt-4 rounded-xl border border-line2 bg-ink p-4">
              <div className="grid grid-cols-4 gap-3 max-[640px]:grid-cols-2">
                {(
                  [
                    [L("Stok awal", "Initial stock"), summary.initial],
                    [L("Berhasil terjual", "Sold"), summary.sold],
                    [L("Ditolak", "Rejected"), summary.rejected],
                    [L("Stok akhir (dari DB)", "Final stock (from DB)"), summary.final],
                  ] as [string, number][]
                ).map(([label, value]) => (
                  <div key={label}>
                    <p className="m-0 text-[11px] font-bold tracking-[0.12em] text-dim">
                      {label}
                    </p>
                    <p className="m-0 mt-1 font-mono text-[20px] leading-none font-bold text-paper">
                      {value}
                    </p>
                  </div>
                ))}
              </div>
              {summary.mode === "safe" ? (
                <p className="m-0 mt-3 text-[13px] leading-[1.6] font-semibold text-accent2">
                  {L(
                    "AMAN: terjual pas sejumlah stok, stok berhenti di 0, sisanya ditolak bersih.",
                    "SAFE: sold exactly up to the stock, stock stops at 0, the rest are cleanly rejected.",
                  )}
                </p>
              ) : broken ? (
                <p className="m-0 mt-3 text-[13px] leading-[1.6] font-semibold text-rose">
                  {L(
                    "RUSAK: oversell — stok minus, data tidak konsisten.",
                    "BROKEN: oversell — negative stock, inconsistent data.",
                  )}
                </p>
              ) : (
                <p className="m-0 mt-3 text-[13px] leading-[1.6] font-semibold text-amber-300">
                  {L(
                    "Kali ini tidak rusak, tapi polanya tetap tidak aman — keberuntungan jeda, bukan jaminan.",
                    "It did not break this time, but the pattern is still unsafe — lucky timing, not a guarantee.",
                  )}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
