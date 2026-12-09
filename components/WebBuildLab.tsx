"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Code2, Hammer, Monitor, Play, RefreshCw, RotateCcw, ShieldCheck, Smartphone, Trash2 } from "lucide-react";
import { useLang } from "@/lib/i18n";
import type { EngineId, Experiment } from "@/components/ExperimentLab";
import {
  BRIDGE_FORBIDDEN_RE,
  BRIDGE_MUTATION_RE,
  getExperimentHandle,
  injectSdk,
  type BridgeEngine,
  type BridgeHandle,
} from "@/lib/db-lab/labBridge";
import WebBuildAiPanel from "@/components/WebBuildAiPanel";

// Panel Web Build (Fase 1 blueprint Bridge): user menulis HTML
// vanilla, aplikasi jalan di iframe sandbox (allow-scripts TANPA
// allow-same-origin) dan mengakses basis data eksperimen terikat
// lewat SDK LabDB (JSON-RPC 2.0 over postMessage). Komponen ini
// adalah penjaga gerbangnya: sumber pesan, ikatan, mode izin,
// larangan DROP/TRUNCATE, dan batas ukuran hasil diperiksa di sini.

type Mode = "ro" | "rw";

const METHOD_ENGINE: Record<string, BridgeEngine> = {
  "db.query": "sql",
  "db.add": "vector",
  "db.search": "vector",
  "db.insert": "doc",
  "db.find": "doc",
  "db.get": "cache",
  "db.set": "cache",
  "db.del": "cache",
};
const WRITE_METHODS = new Set(["db.add", "db.insert", "db.set", "db.del"]);
const MAX_RESULT_BYTES = 256 * 1024;
const MAX_ROWS = 200;
const CALL_TIMEOUT_MS = 10_000;

function rpcError(code: number, message: string): Error & { code: number } {
  const e = new Error(message) as Error & { code: number };
  e.code = code;
  return e;
}

async function dispatch(
  handle: BridgeHandle,
  method: string,
  params: Record<string, unknown>,
): Promise<unknown> {
  switch (method) {
    case "db.query": {
      if (typeof params.sql !== "string" || !params.sql.trim())
        throw rpcError(-32602, "params.sql must be a non-empty string");
      const args = Array.isArray(params.args) ? params.args : undefined;
      const res = await handle.query!(params.sql, args);
      if (res.rows.length > MAX_ROWS) {
        return { ...res, rows: res.rows.slice(0, MAX_ROWS), truncated: true };
      }
      return res;
    }
    case "db.add": {
      if (typeof params.title !== "string" || typeof params.content !== "string")
        throw rpcError(-32602, "params.title and params.content must be strings");
      return handle.add!(params.title, params.content);
    }
    case "db.search": {
      if (typeof params.query !== "string")
        throw rpcError(-32602, "params.query must be a string");
      const limit = typeof params.limit === "number" ? params.limit : undefined;
      return handle.search!(params.query, limit);
    }
    case "db.insert": {
      if (!params.doc || typeof params.doc !== "object" || Array.isArray(params.doc))
        throw rpcError(-32602, "params.doc must be an object");
      return handle.insert!(params.doc as Record<string, unknown>);
    }
    case "db.find": {
      const q = typeof params.query === "string" ? params.query : undefined;
      return handle.find!(q);
    }
    case "db.get": {
      if (typeof params.key !== "string") throw rpcError(-32602, "params.key must be a string");
      return handle.get!(params.key);
    }
    case "db.set": {
      if (typeof params.key !== "string" || params.value === undefined)
        throw rpcError(-32602, "params.key and params.value are required");
      const ex = typeof params.exSeconds === "number" ? params.exSeconds : undefined;
      return handle.set!(params.key, String(params.value), ex);
    }
    case "db.del": {
      if (typeof params.key !== "string") throw rpcError(-32602, "params.key must be a string");
      return handle.del!(params.key);
    }
    default:
      throw rpcError(-32601, "unknown method");
  }
}

const SAMPLE_STYLE = `body{font-family:system-ui,sans-serif;background:#0b0e1a;color:#e8ecf8;margin:0;padding:18px}
h3{margin:0 0 6px} p{color:#9db1d9;font-size:13px;line-height:1.6}
table{border-collapse:collapse;margin:6px 0 14px;font-size:12.5px}
td,th{border:1px solid #263157;padding:4px 8px;text-align:left}
th{color:#7ef0c9} input,button,textarea{font:inherit;font-size:13px;border-radius:8px;border:1px solid #263157;background:#10142a;color:#e8ecf8;padding:7px 10px}
button{background:#2ee6a8;color:#06281c;font-weight:700;border:0;cursor:pointer}
.card{border:1px solid #263157;border-radius:10px;padding:10px 12px;margin:8px 0}
.err{color:#ff8fa3} .mono{font-family:ui-monospace,monospace;font-size:12px}`;

export const SAMPLES: Record<EngineId, string> = {
  sql: `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${SAMPLE_STYLE}</style></head>
<body>
<h3>My database contents</h3>
<p id="info">Loading…</p>
<div id="out"></div>
<script>
(async () => {
  const out = document.getElementById('out');
  try {
    const info = await LabDB.info();
    document.getElementById('info').textContent =
      info.name + ' · ' + info.engine + ' · mode: ' + info.mode;
    const t = await LabDB.query(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
    if (!t.rows.length) { out.textContent = 'No tables yet — create one in the experiment console first.'; return; }
    for (const row of t.rows) {
      const name = row[0];
      const r = await LabDB.query('SELECT * FROM "' + name + '" LIMIT 20');
      const h = document.createElement('h4');
      h.textContent = name + ' (' + r.rows.length + ' rows)';
      out.appendChild(h);
      const table = document.createElement('table');
      table.innerHTML = '<tr>' + r.columns.map(c => '<th>' + c + '</th>').join('') + '</tr>' +
        r.rows.map(rw => '<tr>' + rw.map(v => '<td>' + (v === null ? 'NULL' : String(v)) + '</td>').join('') + '</tr>').join('');
      out.appendChild(table);
    }
  } catch (e) {
    out.innerHTML = '<p class="err">Error: ' + e.message + '</p>';
  }
})();
</script>
</body></html>`,
  vector: `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${SAMPLE_STYLE}</style></head>
<body>
<h3>Semantic search</h3>
<p>Ask by meaning — the experiment's vector engine finds the closest chunks.</p>
<input id="q" placeholder="Your question…" size="38">
<button id="go">Search</button>
<div id="out"></div>
<script>
document.getElementById('go').onclick = async () => {
  const out = document.getElementById('out');
  out.innerHTML = 'Searching…';
  try {
    const res = await LabDB.search(document.getElementById('q').value, 5);
    out.innerHTML = res.hits.length
      ? res.hits.map(h =>
          '<div class="card"><b>' + h.title + '</b> · score ' + h.score.toFixed(3) +
          '<br>' + h.content + '</div>').join('')
      : 'No results.';
  } catch (e) {
    out.innerHTML = '<p class="err">Error: ' + e.message + '</p>';
  }
};
</script>
</body></html>`,
  doc: `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${SAMPLE_STYLE}</style></head>
<body>
<h3>My documents</h3>
<p id="info">Loading…</p>
<div id="out"></div>
<button id="add">Add a sample document (needs read-write)</button>
<script>
async function show() {
  const res = await LabDB.find('');
  document.getElementById('info').textContent = res.total + ' document(s)';
  document.getElementById('out').innerHTML = res.items.map(d =>
    '<div class="card mono">' + JSON.stringify(d) + '</div>').join('') || 'No documents yet.';
}
document.getElementById('add').onclick = async () => {
  try {
    await LabDB.insert({ nama: 'Doc from Web Build', dibuat: new Date().toISOString() });
    show();
  } catch (e) { alert(e.message); }
};
show().catch(e => { document.getElementById('info').textContent = 'Error: ' + e.message; });
</script>
</body></html>`,
  cache: `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>${SAMPLE_STYLE}</style></head>
<body>
<h3>Cache playground</h3>
<p>SET needs read-write mode; GET works in any mode.</p>
<input id="k" placeholder="key" size="14">
<input id="v" placeholder="value" size="18">
<button id="set">SET</button>
<button id="get">GET</button>
<p id="out" class="mono"></p>
<script>
const out = document.getElementById('out');
document.getElementById('set').onclick = async () => {
  try {
    await LabDB.set(document.getElementById('k').value, document.getElementById('v').value, 120);
    out.textContent = 'OK — saved for 120 seconds';
  } catch (e) { out.textContent = 'Error: ' + e.message; }
};
document.getElementById('get').onclick = async () => {
  try {
    const r = await LabDB.get(document.getElementById('k').value);
    out.textContent = r.value === null ? '(nil)' : r.value;
  } catch (e) { out.textContent = 'Error: ' + e.message; }
};
</script>
</body></html>`,
};

export default function WebBuildLab({
  experiments,
  ensureMounted,
  onBack,
  projectName,
  demo,
  onDeleteProject,
}: {
  experiments: Experiment[];
  ensureMounted: (name: string) => void;
  onBack: () => void;
  projectName?: string | null;
  demo?: boolean;
  onDeleteProject?: () => void;
}) {
  const { lang } = useLang();
  const id = lang === "id";
  const [bindName, setBindName] = useState<string>("");
  const [mode, setMode] = useState<Mode>("ro");
  const [html, setHtml] = useState("");
  const [srcDoc, setSrcDoc] = useState<string | null>(null);
  const [runSeq, setRunSeq] = useState(0);
  const [log, setLog] = useState<string[]>([]);
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const htmlRef = useRef("");
  htmlRef.current = html;
  const demoRanRef = useRef(false);

  const bound = experiments.find((e) => e.name === bindName) ?? experiments[0];

  // Ikatan awal + pastikan instans eksperimen ter-mount (isinya
  // hidup di komponen ExperimentLab yang disembunyikan induk).
  useEffect(() => {
    if (bound) {
      setBindName(bound.name);
      ensureMounted(bound.name);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bound?.name]);

  useEffect(() => {
    if (bound) setHtml(SAMPLES[bound.engine]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bound?.name, bound?.engine]);

  // Penjaga gerbang bridge: hanya melayani iframe panel ini.
  useEffect(() => {
    const handler = async (e: MessageEvent) => {
      const frame = iframeRef.current;
      if (!frame || e.source !== frame.contentWindow) return;
      const m = e.data as {
        jsonrpc?: string;
        id?: number | string;
        method?: string;
        params?: Record<string, unknown>;
      };
      if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string" || m.id == null) return;
      const rid = m.id;
      const reply = (payload: unknown) =>
        frame.contentWindow?.postMessage(payload, "*");
      const fail = (code: number, message: string) => {
        setLog((prev) => [`✕ ${m.method} — ${message}`, ...prev].slice(0, 6));
        reply({ jsonrpc: "2.0", id: rid, error: { code, message } });
      };
      const params = (m.params ?? {}) as Record<string, unknown>;

      if (!bound) return fail(-32001, "no experiment bound");
      if (m.method === "lab.info") {
        reply({
          jsonrpc: "2.0",
          id: rid,
          result: { name: bound.name, engine: bound.engine, mode },
        });
        return;
      }
      const eng = METHOD_ENGINE[m.method];
      if (!eng) return fail(-32601, "unknown method");
      if (eng !== bound.engine)
        return fail(-32601, `method not available for the ${bound.engine} engine`);
      const handle = getExperimentHandle(bound.name);
      if (!handle) return fail(-32001, "experiment is not running — open it once first");
      if (WRITE_METHODS.has(m.method) && mode === "ro")
        return fail(-32002, "read-only mode: writes are blocked");
      if (m.method === "db.query") {
        const sql = typeof params.sql === "string" ? params.sql : "";
        if (BRIDGE_FORBIDDEN_RE.test(sql))
          return fail(-32002, "DROP/TRUNCATE are never allowed from Web Build");
        if (mode === "ro" && BRIDGE_MUTATION_RE.test(sql))
          return fail(-32002, "read-only mode: mutating SQL is blocked");
      }
      try {
        const result = await Promise.race([
          dispatch(handle, m.method, params),
          new Promise((_, reject) =>
            setTimeout(() => reject(rpcError(-32003, "timeout")), CALL_TIMEOUT_MS),
          ),
        ]);
        if (JSON.stringify(result ?? null).length > MAX_RESULT_BYTES)
          return fail(-32003, "result too large");
        setLog((prev) => [`✓ ${m.method}`, ...prev].slice(0, 6));
        reply({ jsonrpc: "2.0", id: rid, result });
      } catch (err) {
        const coded = err as Error & { code?: number };
        fail(
          typeof coded.code === "number" ? coded.code : -32603,
          err instanceof Error ? err.message : String(err),
        );
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [bound, mode]);

  const run = () => {
    setSrcDoc(injectSdk(html));
    setRunSeq((s) => s + 1);
  };

  // Kode dari AI Agent: pindah ke editor dan langsung dijalankan.
  const applyHtml = (code: string) => {
    setHtml(code);
    setSrcDoc(injectSdk(code));
    setRunSeq((s) => s + 1);
  };

  // Mode demo: contoh bawaan langsung berjalan sekali saat ikatan
  // pertama siap, tanpa user perlu menekan apa pun.
  useEffect(() => {
    if (!demo || !bound || demoRanRef.current) return;
    demoRanRef.current = true;
    const code = SAMPLES[bound.engine];
    setHtml(code);
    setSrcDoc(injectSdk(code));
    setRunSeq((s) => s + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, bound?.name]);

  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="mb-4 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line2 bg-panel px-3.5 py-1.5 text-[12.5px] font-semibold text-fog transition-colors hover:text-paper"
      >
        <ArrowLeft size={13} />
        {id ? "Kembali" : "Back"}
      </button>

      {/* Bilah status proyek */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-line bg-panel px-4 py-3">
        <span className="h-2 w-2 flex-none rounded-full bg-accent" />
        <span className="text-[13px] text-fog">
          {demo ? (
            <>
              Demo: <span className="font-mono font-bold text-paper">Web Build</span>
            </>
          ) : projectName ? (
            <>
              {id ? "Proyek" : "Project"}:{" "}
              <span className="font-mono font-bold text-paper">{projectName}</span>
            </>
          ) : (
            <>
              Web Build <span className="font-mono text-[11px] text-dim">HTML · LabDB bridge</span>
            </>
          )}
        </span>
        {bound && (
          <span className="inline-flex flex-none items-center gap-1.5 rounded-full border border-accent2/40 px-2.5 py-0.5 text-[11px] font-semibold text-accent2">
            <Hammer size={11} />
            {bound.name} · {bound.engine}
          </span>
        )}
        <span className="font-mono text-[11.5px] text-dim">
          {id ? "hanya di tab ini" : "in this tab only"}
        </span>
        {onDeleteProject && (
          <div className="ml-auto flex flex-none items-center gap-2 max-[640px]:ml-0">
            <button
              type="button"
              onClick={onDeleteProject}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line2 bg-transparent px-3 py-1 text-[11.5px] font-semibold text-dim transition-colors hover:border-rose/50 hover:text-rose"
            >
              <Trash2 size={12} />
              {id ? "Hapus proyek" : "Delete project"}
            </button>
          </div>
        )}
      </div>

      <p className="m-0 mt-3 max-w-[760px] text-[13.5px] leading-[1.65] text-fog">
        {id
          ? "Minta aplikasinya ke AI Agent, atau tulis sendiri HTML-nya di editor. Aplikasi berjalan di iframe terkurung (sandbox) dan hanya bisa mengakses eksperimen yang kamu ikatkan, sesuai mode izin yang kamu pilih — semuanya lokal di tab ini."
          : "Ask the AI Agent for your app, or write the HTML yourself in the editor. The app runs in a locked-down (sandboxed) iframe and can only reach the experiment you bind, under the permission mode you choose — all local to this tab."}
      </p>

      {experiments.length === 0 ? (
        <p className="m-0 mt-4 rounded-xl border border-line2 bg-ink px-4 py-3 text-[13px] text-fog">
          {id
            ? "Belum ada eksperimen basis data — buat dulu di Database Lab, isi datanya, lalu kembali ke sini untuk mengikatnya."
            : "No database experiment yet — create one in Database Lab, fill it with data, then come back here to bind it."}
        </p>
      ) : (
        <>
          {/* Bilah ikatan */}
          <div className="mt-4 flex flex-wrap items-center gap-2.5 rounded-2xl border border-line bg-panel px-4 py-3">
            <label className="text-[12px] font-bold tracking-[0.12em] text-accent2">
              {id ? "IKAT KE" : "BIND TO"}
            </label>
            <select
              value={bound?.name ?? ""}
              onChange={(e) => setBindName(e.target.value)}
              className="cursor-pointer rounded-full border border-line2 bg-ink px-3.5 py-1.5 font-mono text-[12.5px] text-paper outline-none"
            >
              {experiments.map((e) => (
                <option key={e.name} value={e.name}>
                  {e.name} · {e.engine}
                </option>
              ))}
            </select>
            <div className="inline-flex overflow-hidden rounded-full border border-line2">
              {(["ro", "rw"] as Mode[]).map((mm) => (
                <button
                  key={mm}
                  type="button"
                  onClick={() => setMode(mm)}
                  className={`cursor-pointer px-3.5 py-1.5 text-[12px] font-semibold transition-colors ${
                    mode === mm ? "bg-accent text-ink" : "bg-transparent text-fog hover:text-paper"
                  }`}
                >
                  {mm === "ro" ? "Read-only" : "Read-write"}
                </button>
              ))}
            </div>
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-dim">
              <ShieldCheck size={12} className="text-accent2" />
              {mode === "ro"
                ? id
                  ? "tulis diblokir · DROP selalu ditolak"
                  : "writes blocked · DROP always rejected"
                : id
                  ? "tulis diizinkan · DROP tetap ditolak"
                  : "writes allowed · DROP still rejected"}
            </span>
          </div>

          {/* Dua kartu atas berukuran SAMA: AI Agent dan editor
              kode. Pratinjau adalah kontainer ketiga di bawah. */}
          <div className="mt-4 grid grid-cols-2 gap-4 max-[900px]:grid-cols-1">
            <WebBuildAiPanel
              projectName={demo ? null : (projectName ?? null)}
              boundName={bound?.name ?? null}
              boundEngine={bound?.engine ?? null}
              htmlRef={htmlRef}
              onApplyHtml={applyHtml}
            />
            <section className="flex h-[560px] flex-col rounded-2xl border border-line bg-panel p-5 max-[900px]:h-auto">
              <div className="flex items-center gap-2">
                <Code2 size={17} className="text-accent2" />
                <h3 className="m-0 text-[16px] font-bold text-paper">
                  {id ? "Editor HTML" : "HTML Editor"}
                </h3>
                <span className="font-mono text-[11px] text-dim">vanilla</span>
              </div>
              <textarea
                value={html}
                onChange={(e) => setHtml(e.target.value)}
                spellCheck={false}
                className="mt-4 min-h-[300px] w-full flex-1 resize-none rounded-xl border border-line2 bg-ink px-3.5 py-3 font-mono text-[12.5px] leading-[1.6] text-paper outline-none"
              />
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={run}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-accent px-5 py-2.5 text-[13.5px] font-semibold text-ink transition-opacity hover:opacity-90"
                >
                  <Play size={15} />
                  {id ? "Jalankan" : "Run"}
                </button>
                <button
                  type="button"
                  onClick={() => bound && setHtml(SAMPLES[bound.engine])}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line2 bg-transparent px-5 py-2.5 text-[13.5px] font-semibold text-fog transition-colors hover:text-paper"
                >
                  <RotateCcw size={14} />
                  {id ? "Muat contoh bawaan" : "Load built-in sample"}
                </button>
              </div>
            </section>
          </div>
        </>
      )}

      {/* Kontainer ketiga: pratinjau web, lebar penuh */}
      <section className="mt-4 rounded-2xl border border-line bg-panel p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Monitor size={17} className="text-accent2" />
          <h3 className="m-0 text-[16px] font-bold text-paper">
            {id ? "Pratinjau Web" : "Web Preview"}
          </h3>
          <div className="ml-auto flex flex-none items-center gap-2">
            <div className="inline-flex overflow-hidden rounded-full border border-line2">
              {(
                [
                  { key: "desktop", icon: Monitor, label: "Desktop" },
                  { key: "phone", icon: Smartphone, label: "HP" },
                ] as const
              ).map(({ key, icon: Icon, label }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDevice(key)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-semibold transition-colors ${
                    device === key ? "bg-accent text-ink" : "bg-transparent text-fog hover:text-paper"
                  }`}
                >
                  <Icon size={13} />
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={run}
              disabled={srcDoc === null}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line2 bg-transparent px-3.5 py-1.5 text-[12px] font-semibold text-fog transition-colors hover:text-paper disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw size={13} />
              {id ? "Muat ulang" : "Reload"}
            </button>
          </div>
        </div>
        {srcDoc !== null ? (
          <div className="mt-4 flex justify-center overflow-hidden rounded-xl border border-line2 bg-[#070912] px-2 py-2">
            <iframe
              key={runSeq}
              ref={iframeRef}
              title="Web Build preview"
              sandbox="allow-scripts"
              srcDoc={srcDoc}
              style={{ width: device === "phone" ? 390 : "100%" }}
              className="h-[430px] max-w-full border-0 bg-[#0b0e1a] transition-[width] duration-300"
            />
          </div>
        ) : (
          <p className="m-0 mt-4 rounded-xl border border-line2 bg-ink px-4 py-3 text-[13px] text-fog">
            {id
              ? "Belum ada yang dijalankan — minta aplikasi ke AI Agent atau tulis kode di editor, lalu tekan Jalankan."
              : "Nothing running yet — ask the AI Agent for an app or write code in the editor, then press Run."}
          </p>
        )}
        {log.length > 0 && (
          <div className="mt-3 rounded-xl border border-line2 bg-ink px-3.5 py-2.5 font-mono text-[11.5px] leading-[1.7] text-dim">
            <p className="m-0 font-bold tracking-[0.12em] text-accent2">
              {id ? "LOG JEMBATAN LABDB" : "LABDB BRIDGE LOG"}
            </p>
            {log.map((l, i) => (
              <p key={i} className="m-0">
                {l}
              </p>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
