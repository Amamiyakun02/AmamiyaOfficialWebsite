"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Play, Trash2, Zap } from "lucide-react";
import { useLang } from "@/lib/i18n";

// Mesin Cache gaya Redis untuk Database Lab: implementasi mini
// murni di file ini (Map + parser perintah), jalan 100% di
// browser, hanya selama tab ini hidup. TTL dihitung dari
// Date.now; key kedaluwarsa dibersihkan malas saat diakses dan
// disapu berkala tiap detik. Handle sesi: window.AmamiyaLab.cache.

type Entry = { value: string; expiresAt: number | null };
type Store = Map<string, Entry>;
type Row = { key: string; value: string; expiresAt: number | null };
type HistoryLine = { cmd: string; reply: string; error: boolean };

function alive(store: Store, key: string): Entry | null {
  const e = store.get(key);
  if (!e) return null;
  if (e.expiresAt !== null && e.expiresAt <= Date.now()) {
    store.delete(key);
    return null;
  }
  return e;
}

function sweep(store: Store) {
  const now = Date.now();
  for (const [k, e] of store) {
    if (e.expiresAt !== null && e.expiresAt <= now) store.delete(k);
  }
}

const ERR_ARGS = (cmd: string) =>
  `(error) ERR wrong number of arguments for '${cmd}' command`;

// Jalankan satu perintah teks; kembalikan balasan bergaya Redis.
function execute(store: Store, input: string): string {
  const tokens = input.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return "";
  const cmd = tokens[0].toUpperCase();
  const args = tokens.slice(1);

  switch (cmd) {
    case "SET": {
      if (args.length < 2) return ERR_ARGS("set");
      const key = args[0];
      const exIdx = args.findIndex((a, i) => i >= 2 && a.toUpperCase() === "EX");
      let expiresAt: number | null = null;
      let valueTokens = args.slice(1);
      if (exIdx >= 0) {
        const sec = Number(args[exIdx + 1]);
        if (!Number.isFinite(sec) || sec <= 0) return "(error) ERR invalid expire time in 'set'";
        expiresAt = Date.now() + sec * 1000;
        valueTokens = args.slice(1, exIdx);
        if (valueTokens.length === 0) return ERR_ARGS("set");
      }
      store.set(key, { value: valueTokens.join(" "), expiresAt });
      return "OK";
    }
    case "GET": {
      if (args.length < 1) return ERR_ARGS("get");
      const e = alive(store, args[0]);
      return e ? e.value : "(nil)";
    }
    case "DEL": {
      if (args.length < 1) return ERR_ARGS("del");
      let n = 0;
      for (const k of args) {
        if (alive(store, k)) {
          store.delete(k);
          n++;
        }
      }
      return String(n);
    }
    case "EXISTS": {
      if (args.length < 1) return ERR_ARGS("exists");
      let n = 0;
      for (const k of args) if (alive(store, k)) n++;
      return String(n);
    }
    case "EXPIRE": {
      if (args.length < 2) return ERR_ARGS("expire");
      const sec = Number(args[1]);
      if (!Number.isFinite(sec)) return "(error) ERR value is not an integer or out of range";
      const e = alive(store, args[0]);
      if (!e) return "0";
      if (sec <= 0) {
        store.delete(args[0]);
        return "1";
      }
      e.expiresAt = Date.now() + sec * 1000;
      return "1";
    }
    case "TTL": {
      if (args.length < 1) return ERR_ARGS("ttl");
      const e = alive(store, args[0]);
      if (!e) return "-2";
      if (e.expiresAt === null) return "-1";
      return String(Math.max(0, Math.floor((e.expiresAt - Date.now()) / 1000)));
    }
    case "KEYS": {
      sweep(store);
      const keys = [...store.keys()];
      if (keys.length === 0) return "(empty list or set)";
      return keys.map((k, i) => `${i + 1}) "${k}"`).join("\n");
    }
    case "FLUSHALL": {
      store.clear();
      return "OK";
    }
    case "INCR": {
      if (args.length < 1) return ERR_ARGS("incr");
      const e = alive(store, args[0]);
      if (!e) {
        store.set(args[0], { value: "1", expiresAt: null });
        return "1";
      }
      if (!/^-?\d+$/.test(e.value)) return "(error) ERR value is not an integer or out of range";
      const next = parseInt(e.value, 10) + 1;
      e.value = String(next);
      return String(next);
    }
    default:
      return `(error) ERR unknown command '${tokens[0]}'`;
  }
}

const QUICK_COMMANDS = ["SET halo dunia", "GET halo", "SET sesi abc EX 30", "TTL sesi", "KEYS *"];

export default function CacheLab() {
  const { lang } = useLang();
  const id = lang === "id";

  const storeRef = useRef<Store>(new Map());
  const [history, setHistory] = useState<HistoryLine[]>([]);
  const [input, setInput] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const refreshRows = useCallback(() => {
    sweep(storeRef.current);
    setRows(
      [...storeRef.current.entries()].map(([key, e]) => ({
        key,
        value: e.value,
        expiresAt: e.expiresAt,
      })),
    );
    setNow(Date.now());
  }, []);

  // Segarkan tampilan tiap detik: TTL berjalan + sapu kedaluwarsa.
  useEffect(() => {
    const timer = setInterval(refreshRows, 1000);
    return () => clearInterval(timer);
  }, [refreshRows]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [history]);

  const run = useCallback(
    (raw: string) => {
      const cmd = raw.trim();
      if (!cmd) return;
      const reply = execute(storeRef.current, cmd);
      setHistory((prev) => [...prev.slice(-99), { cmd, reply, error: reply.startsWith("(error)") }]);
      refreshRows();
    },
    [refreshRows],
  );

  const onRunInput = useCallback(() => {
    run(input);
    setInput("");
  }, [run, input]);

  const onDeleteRow = useCallback(
    (key: string) => {
      run(`DEL ${key}`);
    },
    [run],
  );

  // Handle koneksi sesi: AmamiyaLab.cache.get/set/del dari konsol.
  useEffect(() => {
    const store = storeRef.current;
    const w = window as unknown as { AmamiyaLab?: Record<string, unknown> };
    w.AmamiyaLab = {
      ...(w.AmamiyaLab ?? {}),
      cache: {
        get: (key: string) => {
          const e = alive(store, key);
          return e ? e.value : null;
        },
        set: (key: string, value: string, exSeconds?: number) => {
          store.set(key, {
            value: String(value),
            expiresAt: exSeconds ? Date.now() + exSeconds * 1000 : null,
          });
          refreshRows();
          return "OK";
        },
        del: (key: string) => {
          const had = alive(store, key) !== null;
          store.delete(key);
          refreshRows();
          return had ? 1 : 0;
        },
      },
    };
  }, [refreshRows]);

  const btnBase =
    "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="w-full">
      {/* Bilah status mini */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-line bg-panel px-4 py-3">
        <span className="h-2 w-2 flex-none rounded-full bg-accent" />
        <span className="text-[13px] text-fog">
          Cache · <span className="font-mono font-bold text-paper">Redis-like</span>
        </span>
        <span className="inline-flex flex-none items-center rounded-full border border-accent2/40 px-2.5 py-0.5 text-[11px] font-semibold text-accent2">
          {id ? "Aktif" : "Active"}
        </span>
        <span className="ml-auto font-mono text-[11.5px] text-dim max-[640px]:ml-0">
          {id ? "hanya di tab ini" : "in this tab only"} · {rows.length}{" "}
          {id ? "key aktif" : "active keys"}
        </span>
      </div>

      {/* Konsol perintah */}
      <section className="mt-4 rounded-2xl border border-line bg-panel p-5">
        <div className="flex items-center gap-2">
          <Zap size={17} className="text-accent2" />
          <h3 className="m-0 text-[16px] font-bold text-paper">
            {id ? "Konsol perintah" : "Command console"}
          </h3>
        </div>
        <p className="m-0 mt-2 font-mono text-[11.5px] leading-[1.6] text-dim">
          SET · GET · DEL · EXISTS · EXPIRE · TTL · KEYS * · FLUSHALL · INCR
        </p>

        <div
          ref={scrollRef}
          className="mt-3 h-[240px] overflow-y-auto rounded-xl border border-line2 bg-ink p-3 font-mono text-[12.5px] leading-[1.6]"
        >
          {history.length === 0 ? (
            <p className="m-0 text-dim">
              {id
                ? "Belum ada perintah. Coba tombol contoh di bawah, atau ketik SET nama Amamiya lalu GET nama."
                : "No commands yet. Try the quick examples below, or type SET name Amamiya then GET name."}
            </p>
          ) : (
            history.map((line, i) => (
              <div key={i} className="mb-1.5">
                <p className="m-0 whitespace-pre-wrap text-paper">
                  <span className="text-accent2">&gt;</span> {line.cmd}
                </p>
                <p className={`m-0 whitespace-pre-wrap ${line.error ? "text-rose" : "text-fog"}`}>
                  {line.reply}
                </p>
              </div>
            ))
          )}
        </div>

        <div className="mt-3 flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onRunInput();
            }}
            spellCheck={false}
            placeholder="SET kunci nilai EX 60"
            className="w-full rounded-xl border border-line2 bg-ink px-3 py-2 font-mono text-[13px] text-paper outline-none placeholder:text-dim focus:border-accent2"
          />
          <button
            type="button"
            onClick={onRunInput}
            disabled={!input.trim()}
            className={`${btnBase} flex-none border-0 bg-accent text-ink hover:opacity-90`}
          >
            <Play size={14} />
            Run
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {QUICK_COMMANDS.map((qc) => (
            <button
              key={qc}
              type="button"
              onClick={() => run(qc)}
              className="cursor-pointer rounded-full border border-line2 bg-transparent px-3 py-1 font-mono text-[11.5px] text-fog transition-colors hover:text-paper"
            >
              {qc}
            </button>
          ))}
        </div>
      </section>

      {/* Tabel key aktif */}
      <section className="mt-4 rounded-2xl border border-line bg-panel p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="m-0 text-[16px] font-bold text-paper">{id ? "Key aktif" : "Active keys"}</h3>
          <span className="font-mono text-[11.5px] text-dim">
            {rows.length} {id ? "key" : "keys"}
          </span>
        </div>
        {rows.length === 0 ? (
          <p className="m-0 mt-3 text-[13px] leading-[1.6] text-fog">
            {id
              ? "Cache kosong. Jalankan SET untuk menyimpan key pertama."
              : "Cache is empty. Run SET to store your first key."}
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-line2">
            <table className="w-full border-collapse font-mono text-[12.5px]">
              <thead>
                <tr className="bg-panel">
                  <th className="border-b border-line px-2.5 py-1.5 text-left text-fog">key</th>
                  <th className="border-b border-line px-2.5 py-1.5 text-left text-fog">value</th>
                  <th className="border-b border-line px-2.5 py-1.5 text-left text-fog">TTL</th>
                  <th className="border-b border-line px-2.5 py-1.5" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key} className="transition-colors hover:bg-panel">
                    <td className="border-b border-line/40 px-2.5 py-1.5 whitespace-nowrap text-paper">
                      {row.key}
                    </td>
                    <td className="border-b border-line/40 px-2.5 py-1.5 whitespace-nowrap text-fog">
                      {row.value}
                    </td>
                    <td className="border-b border-line/40 px-2.5 py-1.5 whitespace-nowrap text-fog">
                      {row.expiresAt === null
                        ? "no expiry"
                        : `${Math.max(0, Math.ceil((row.expiresAt - now) / 1000))}s`}
                    </td>
                    <td className="border-b border-line/40 px-2.5 py-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onDeleteRow(row.key)}
                        aria-label={`DEL ${row.key}`}
                        className="cursor-pointer text-dim transition-colors hover:text-rose"
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
