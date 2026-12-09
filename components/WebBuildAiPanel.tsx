"use client";

import { useRef, useState, type RefObject } from "react";
import { Loader2, Play, Send, Sparkles } from "lucide-react";
import { useLang } from "@/lib/i18n";
import ChatMarkdown, { HighlightedCode } from "@/components/ChatMarkdown";
import type { EngineId } from "@/components/ExperimentLab";

// Panel AI Agent untuk Web Build (Vibe Coding): user meminta
// aplikasi lewat prompt, AI (Mercury via POST /v1/opencode/chat,
// pola yang sama dengan panel AI Database Lab) menjawab dengan
// SATU blok kode berisi satu file HTML utuh. Tombol "Pakai &
// Jalankan" memindahkan kode itu ke editor induk dan langsung
// menjalankannya di pratinjau. HTML editor saat ini ikut dikirim
// (dipotong) supaya AI bisa merevisi, bukan membuat ulang.

type Msg = {
  role: "user" | "assistant" | "system";
  text: string;
  code?: string;
};

const ENGINE_LABEL: Record<EngineId, string> = {
  sql: "SQL · SQLite",
  vector: "Vector · PostgreSQL",
  doc: "Document · NoSQL",
  cache: "Cache · Redis-like",
};

const QUICK_PROMPTS: { en: string; id: string }[] = [
  {
    en: "Build an app that lists the contents of my database",
    id: "Buatkan aplikasi yang menampilkan isi basis dataku",
  },
  {
    en: "Add a form to insert new data",
    id: "Tambahkan form untuk memasukkan data baru",
  },
  {
    en: "Make the design cleaner and nicer",
    id: "Buat tampilannya lebih rapi dan bagus",
  },
];

export default function WebBuildAiPanel({
  projectName,
  boundName,
  boundEngine,
  htmlRef,
  onApplyHtml,
}: {
  projectName: string | null;
  boundName: string | null;
  boundEngine: EngineId | null;
  htmlRef: RefObject<string>;
  onApplyHtml: (code: string) => void;
}) {
  const { lang } = useLang();
  const id = lang === "id";
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const sessionRef = useRef<string | null>(null);

  const send = async (override?: string) => {
    const text = (override ?? input).trim();
    if (!text || busy) return;
    setInput("");
    setBusy(true);
    setMessages((m) => [...m, { role: "user", text }]);
    const currentHtml = (htmlRef.current ?? "").slice(0, 10000);
    const bindInfo = boundName
      ? `Aplikasi terikat ke eksperimen basis data "${boundName}" (mesin ${boundEngine ? ENGINE_LABEL[boundEngine] : "-"}).`
      : "Belum ada eksperimen basis data yang terikat.";
    const context = id
      ? `[Kamu adalah AI Agent di dalam Web Build (Vibe Coding), Amamiya Labs. Nama proyek: "${projectName ?? "Demo"}". ${bindInfo} Tugasmu membantu user membangun aplikasi web sederhana. Aplikasi adalah SATU file HTML vanilla yang berjalan di iframe sandbox dan mengakses basis data terikat HANYA lewat SDK global LabDB (semua async): LabDB.info(), LabDB.query(sql, args?) untuk SQL, LabDB.add(title, content) dan LabDB.search(query, limit?) untuk vektor, LabDB.insert(doc) dan LabDB.find(query?) untuk dokumen, LabDB.get(key), LabDB.set(key, value, exSeconds?), LabDB.del(key) untuk cache. Mode read-only bisa menolak penulisan; DROP/TRUNCATE selalu ditolak. Jika user meminta aplikasi atau revisi, jawab dengan penjelasan singkat lalu TEPAT SATU blok kode \`\`\`html berisi SATU file HTML UTUH (bukan potongan) yang siap jalan. HTML editor saat ini (boleh kosong):\n${currentHtml || "(kosong)"}\nJawab ringkas dalam Bahasa Indonesia.]`
      : `[You are the AI Agent inside Web Build (Vibe Coding), Amamiya Labs. Project name: "${projectName ?? "Demo"}". ${boundName ? `The app is bound to the database experiment "${boundName}" (engine ${boundEngine ? ENGINE_LABEL[boundEngine] : "-"}).` : "No database experiment is bound yet."} You help the user build a simple web app. The app is ONE vanilla HTML file running in a sandboxed iframe that reaches the bound database ONLY through the global LabDB SDK (all async): LabDB.info(), LabDB.query(sql, args?) for SQL, LabDB.add(title, content) and LabDB.search(query, limit?) for vector, LabDB.insert(doc) and LabDB.find(query?) for documents, LabDB.get(key), LabDB.set(key, value, exSeconds?), LabDB.del(key) for cache. Read-only mode may reject writes; DROP/TRUNCATE are always rejected. If the user asks for an app or a revision, answer with a brief explanation then EXACTLY ONE \`\`\`html code block containing ONE COMPLETE HTML file (not a fragment) ready to run. Current editor HTML (may be empty):\n${currentHtml || "(empty)"}\nAnswer concisely in English.]`;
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
      const data = (await res.json()) as {
        response?: string;
        session_id?: string;
        error?: string;
      };
      if (data.session_id) sessionRef.current = data.session_id;
      const reply = (data.response ?? "").trim();
      if (!reply) throw new Error(data.error || "Empty response");
      const blocks = [...reply.matchAll(/```[a-z]*\n?([\s\S]*?)```/g)].map((m) => m[1].trim());
      const code =
        blocks.find((b) => /<!doctype html|<html[\s>]/i.test(b)) ?? blocks[0];
      const cleanText = code
        ? reply.replace(/```[a-z]*\n?[\s\S]*?```/, "").trim()
        : reply;
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          text: cleanText || (id ? "Ini aplikasinya:" : "Here is the app:"),
          code,
        },
      ]);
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

  return (
    <section className="flex h-[560px] flex-col rounded-2xl border border-line bg-panel p-5 max-[900px]:h-auto">
      <div className="flex items-center gap-2">
        <Sparkles size={17} className="text-accent2" />
        <h3 className="m-0 text-[16px] font-bold text-paper">AI Agent</h3>
        <span className="font-mono text-[11px] text-dim">Mercury</span>
      </div>
      <div className="mt-3 flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1 max-[900px]:max-h-[430px]">
        {messages.length === 0 && (
          <p className="m-0 text-[13px] leading-[1.6] text-fog">
            {id
              ? "Minta dibuatkan aplikasinya di sini — misalnya “buatkan aplikasi daftar isi basis dataku”. AI menjawab dengan satu file HTML utuh; klik “Pakai & Jalankan” untuk memindahkannya ke editor dan menjalankannya di pratinjau bawah."
              : "Ask for your app here — for example “build an app that lists my database contents”. The AI answers with one complete HTML file; click “Use & Run” to move it into the editor and run it in the preview below."}
          </p>
        )}
        {messages.map((m, i) =>
          m.role === "system" ? (
            <p
              key={i}
              className="m-0 px-2 text-center font-mono text-[11.5px] leading-[1.6] text-dim"
            >
              {m.text}
            </p>
          ) : (
            <div
              key={i}
              className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
            >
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
                    id ? (
                      "KAMU"
                    ) : (
                      "YOU"
                    )
                  ) : (
                    <>
                      <Sparkles size={10} /> AI
                    </>
                  )}
                </span>
                {m.role === "assistant" ? (
                  <ChatMarkdown text={m.text} />
                ) : (
                  <p className="m-0 whitespace-pre-wrap">{m.text}</p>
                )}
                {m.code && (
                  <>
                    <div className="mt-2 [&_.msg-code]:my-0">
                      <HighlightedCode lang="html" code={m.code} />
                    </div>
                    <button
                      type="button"
                      onClick={() => onApplyHtml(m.code as string)}
                      className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-accent px-3.5 py-1.5 text-[12px] font-semibold text-ink transition-opacity hover:opacity-90"
                    >
                      <Play size={12} />
                      {id ? "Pakai & Jalankan" : "Use & Run"}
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
      <div className="mt-4 flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((qp) => {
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
          placeholder={id ? "Minta aplikasi ke AI…" : "Ask the AI for an app…"}
          className="min-w-0 flex-1 rounded-full border border-line2 bg-ink px-4 py-2 text-[13px] text-paper outline-none placeholder:text-dim"
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={busy || !input.trim()}
          className="inline-flex flex-none cursor-pointer items-center gap-1.5 rounded-full border-0 bg-accent px-4 py-2 text-[13px] font-semibold text-ink transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send size={14} />
          {id ? "Kirim" : "Send"}
        </button>
      </div>
    </section>
  );
}
