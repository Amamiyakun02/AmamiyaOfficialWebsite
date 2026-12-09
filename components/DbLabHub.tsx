"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  Database,
  FileJson2,
  FlaskConical,
  Hammer,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  Waypoints,
  Zap,
} from "lucide-react";
import { useLang } from "@/lib/i18n";
import SectionTitle from "@/components/SectionTitle";
import type { DictKey } from "@/lib/dict";
import DatabaseLab from "@/components/DatabaseLab";
import VectorLab from "@/components/VectorLab";
import DocumentLab from "@/components/DocumentLab";
import CacheLab from "@/components/CacheLab";
import TransactionDemo from "@/components/TransactionDemo";
import ExperimentLab, {
  ENGINE_META,
  type EngineId,
  type Experiment,
} from "@/components/ExperimentLab";
import WebBuildLab from "@/components/WebBuildLab";

// Hub Database Lab. Alur masuk (keputusan user 6 Des 2026):
// pengunjung pertama dihadapkan pada DUA pilihan —
//  1) New Experiment: isi nama basis data, pilih jenis mesin,
//     Create, lalu masuk ruang eksperimen (editor query + AI di
//     sebelahnya). Eksperimen tersimpan di sessionStorage: hidup
//     selama sesi tab ini, bisa dilanjutkan.
//  2) Try Demo: hub lima mesin yang sudah jadi (default demo).
// Chrome halaman (bingkai, judul, intro) tinggal di sini; tiap
// tampilan adalah komponen isi sendiri.

type View =
  | { kind: "entry" }
  | { kind: "demo" }
  | { kind: "exp"; name: string }
  | { kind: "webbuild" };
type DemoEngine = "sql" | "vector" | "doc" | "cache" | "tx";

const DEMO_ENGINES: { id: DemoEngine; key: DictKey; icon: typeof Database }[] = [
  { id: "sql", key: "dblab.engSql", icon: Database },
  { id: "vector", key: "dblab.engVector", icon: Waypoints },
  { id: "doc", key: "dblab.engDoc", icon: FileJson2 },
  { id: "cache", key: "dblab.engCache", icon: Zap },
  { id: "tx", key: "dblab.engTx", icon: ArrowLeftRight },
];

// Daftar eksperimen user (bisa BANYAK — membuat yang baru tidak
// menimpa yang lama). Kunci lama "dblab_experiment" (satu
// eksperimen) dimigrasikan sekali ke daftar baru.
const STORAGE_KEY = "dblab_experiments";
const LEGACY_KEY = "dblab_experiment";

function validExperiment(p: unknown): p is Experiment {
  const e = p as Experiment;
  return !!e && typeof e.name === "string" && !!e.name && !!ENGINE_META[e.engine as EngineId];
}

export function loadExperiments(): Experiment[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const list = (JSON.parse(raw) as unknown[]).filter(validExperiment);
      return list as Experiment[];
    }
    const legacy = sessionStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const parsed: unknown = JSON.parse(legacy);
      if (validExperiment(parsed)) {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify([parsed]));
        sessionStorage.removeItem(LEGACY_KEY);
        return [parsed];
      }
    }
    return [];
  } catch {
    return [];
  }
}

export function persistExperiments(list: Experiment[]) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // penyimpanan sesi tidak tersedia — eksperimen tetap jalan
  }
}

export default function DbLabHub() {
  const { t, lang } = useLang();
  const id = lang === "id";
  const [view, setView] = useState<View>({ kind: "entry" });
  const [demoEngine, setDemoEngine] = useState<DemoEngine>("sql");
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  // Eksperimen yang sudah pernah dibuka pada sesi halaman ini
  // tetap ter-mount (disembunyikan) supaya isinya tidak hilang
  // saat user berpindah antar-eksperimen.
  const [opened, setOpened] = useState<string[]>([]);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizName, setWizName] = useState("");
  const [wizEngine, setWizEngine] = useState<EngineId>("sql");
  const [wizError, setWizError] = useState("");

  useEffect(() => {
    setExperiments(loadExperiments());
  }, []);

  const openExperiment = (name: string) => {
    setOpened((prev) => (prev.includes(name) ? prev : [...prev, name]));
    setView({ kind: "exp", name });
  };

  const createExperiment = () => {
    const name = wizName.trim().replace(/\s+/g, "_").toLowerCase();
    if (!name) return;
    if (experiments.some((e) => e.name === name)) {
      setWizError(
        id
          ? `Nama "${name}" sudah dipakai eksperimen lain — pakai nama lain.`
          : `The name "${name}" is already used by another experiment — pick a different name.`,
      );
      return;
    }
    const exp: Experiment = { name, engine: wizEngine };
    const next = [...experiments, exp];
    setExperiments(next);
    persistExperiments(next);
    setWizardOpen(false);
    setWizName("");
    setWizError("");
    openExperiment(name);
  };

  // Pastikan instans eksperimen ter-mount (untuk Web Build:
  // eksperimen terikat harus hidup walau tidak sedang dibuka).
  const ensureMounted = (name: string) => {
    setOpened((prev) => (prev.includes(name) ? prev : [...prev, name]));
  };

  const deleteExperiment = (name: string) => {
    const next = experiments.filter((e) => e.name !== name);
    setExperiments(next);
    persistExperiments(next);
    setOpened((prev) => prev.filter((n) => n !== name));
    if (view.kind === "exp" && view.name === name) setView({ kind: "entry" });
  };

  const backBtn = (onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      className="mb-4 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line2 bg-panel px-3.5 py-1.5 text-[12.5px] font-semibold text-fog transition-colors hover:text-paper"
    >
      <ArrowLeft size={13} />
      {id ? "Kembali" : "Back"}
    </button>
  );

  return (
    <div className="min-h-0 w-full flex-1 overflow-y-auto">
      <div
        className="min-h-full"
        style={{
          background:
            "radial-gradient(560px 380px at 16% 0%, rgba(0,155,160,0.10), transparent 70%), radial-gradient(640px 420px at 88% 100%, rgba(0,55,150,0.12), transparent 70%), radial-gradient(420px 300px at 74% 8%, rgba(10,24,71,0.14), transparent 70%)",
        }}
      >
        <div className="mx-auto max-w-[1080px] px-4 pt-[18px] pb-14">
          <p className="m-0 mt-2 text-[12px] font-bold tracking-[0.28em] text-accent2">
            {t("labs.kicker")}
          </p>
          <SectionTitle text="Database Lab" />
          <p className="m-0 mt-3 max-w-[860px] text-[15px] leading-[1.65] text-[#9DB1D9]">
            {t("dblab.hubIntro")}
          </p>


          {view.kind === "entry" && (
            <>
              <div className="mt-8 grid grid-cols-2 gap-4 max-[760px]:grid-cols-1">
                {/* Kartu New Experiment */}
                <section className="flex flex-col rounded-2xl border border-line bg-panel p-6">
                  <FlaskConical size={26} className="text-accent2" />
                  <h3 className="m-0 mt-3 text-[19px] font-bold text-paper">New Experiment</h3>
                  <p className="m-0 mt-2 flex-1 text-[13.5px] leading-[1.65] text-fog">
                    {id
                      ? "Buat basis datamu sendiri: beri nama, pilih jenis mesinnya (SQL, vektor, dokumen, atau cache), lalu masuk ke ruang eksperimen — tempat menulis query dengan asisten AI di sebelahnya. Hidup selama sesi tab ini."
                      : "Create your own database: name it, pick an engine (SQL, vector, document, or cache), then enter the experiment room — a query workspace with an AI assistant beside it. Lives for this tab session."}
                  </p>
                  <button
                    type="button"
                    onClick={() => setWizardOpen((v) => !v)}
                    className="mt-5 inline-flex cursor-pointer items-center gap-1.5 self-start rounded-full border-0 bg-accent px-5 py-2.5 text-[13.5px] font-semibold text-ink transition-opacity hover:opacity-90"
                  >
                    <Plus size={15} />
                    {id ? "Buat eksperimen" : "Create experiment"}
                  </button>
                </section>

                {/* Kartu Try Demo */}
                <section className="flex flex-col rounded-2xl border border-line bg-panel p-6">
                  <Play size={26} className="text-accent2" />
                  <h3 className="m-0 mt-3 text-[19px] font-bold text-paper">Try Demo</h3>
                  <p className="m-0 mt-2 flex-1 text-[13.5px] leading-[1.65] text-fog">
                    {id
                      ? "Langsung coba lima mesin yang sudah jadi: SQL + AI, vektor PostgreSQL, dokumen NoSQL, cache mirip Redis, dan demo transaksi anti-stok-minus — semua dengan data contoh, tanpa perlu menyiapkan apa pun."
                      : "Jump straight into the five ready-made engines: SQL + AI, PostgreSQL vector, NoSQL documents, Redis-like cache, and the no-negative-stock transaction demo — all with sample data, nothing to set up."}
                  </p>
                  <button
                    type="button"
                    onClick={() => setView({ kind: "demo" })}
                    className="mt-5 inline-flex cursor-pointer items-center gap-1.5 self-start rounded-full border border-line2 bg-transparent px-5 py-2.5 text-[13.5px] font-semibold text-fog transition-colors hover:text-paper"
                  >
                    <Play size={15} />
                    {id ? "Buka demo" : "Open demo"}
                  </button>
                </section>
              </div>

              {/* Web Build: aplikasi HTML yang menyambung ke
                  basis data eksperimen lewat bridge LabDB */}
              {!wizardOpen && (
                <button
                  type="button"
                  onClick={() => setView({ kind: "webbuild" })}
                  className="mt-4 flex w-full cursor-pointer items-center gap-3 rounded-2xl border border-line bg-panel px-5 py-4 text-left transition-colors hover:border-accent2/60"
                >
                  <Hammer size={18} className="flex-none text-accent2" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14.5px] font-bold text-paper">Web Build</span>
                    <span className="mt-0.5 block text-[12.5px] leading-[1.55] text-fog">
                      {id
                        ? "Buat aplikasi web sederhana yang membaca (dan, bila kamu izinkan, menulis) basis data eksperimenmu — lewat jembatan LabDB, tetap 100% lokal."
                        : "Build a simple web app that reads (and, if you allow it, writes) your experiment's database — through the LabDB bridge, still 100% local."}
                    </span>
                  </span>
                  <span className="flex-none rounded-full border border-line2 px-3 py-1 font-mono text-[11px] font-semibold text-dim">
                    LABDB
                  </span>
                </button>
              )}

              {/* Semua eksperimen tersimpan di sesi ini — bisa
                  banyak, masing-masing bisa dibuka kembali atau
                  dihapus. Isi yang sudah dibuka tetap hidup selama
                  halaman ini terbuka. */}
              {experiments.length > 0 && !wizardOpen && (
                <section className="mt-4 rounded-2xl border border-line bg-panel p-5">
                  <h3 className="m-0 flex items-center gap-2 text-[14px] font-bold text-paper">
                    <FlaskConical size={15} className="text-accent2" />
                    {id ? "Eksperimen tersimpan" : "Saved experiments"}
                    <span className="font-mono text-[11.5px] font-normal text-dim">
                      {experiments.length}
                    </span>
                  </h3>
                  <div className="mt-3 flex flex-col gap-2">
                    {experiments.map((exp) => {
                      const meta = ENGINE_META[exp.engine];
                      const Icon = meta.icon;
                      const isOpen = opened.includes(exp.name);
                      return (
                        <div
                          key={exp.name}
                          className="flex items-center gap-3 rounded-xl border border-line2 bg-ink px-4 py-2.5"
                        >
                          <Icon size={15} className="flex-none text-accent2" />
                          <span className="min-w-0 flex-1 truncate text-[13.5px] text-fog">
                            <span className="font-mono font-bold text-paper">{exp.name}</span>
                            <span className="text-dim"> · {meta.label}</span>
                          </span>
                          {isOpen && (
                            <span className="flex-none rounded-full border border-teal/50 px-2 py-0.5 font-mono text-[10.5px] font-bold text-teal">
                              {id ? "Terbuka" : "Open"}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => openExperiment(exp.name)}
                            className="flex-none cursor-pointer rounded-full border border-accent2/50 bg-transparent px-3.5 py-1.5 text-[12px] font-semibold text-fog transition-colors hover:text-paper"
                          >
                            {id ? "Buka" : "Open"}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteExperiment(exp.name)}
                            aria-label={id ? "Hapus eksperimen" : "Delete experiment"}
                            className="flex-none cursor-pointer rounded-full border border-line2 bg-transparent p-1.5 text-dim transition-colors hover:border-rose/50 hover:text-rose"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Wizard buat eksperimen */}
              {wizardOpen && (
                <section className="mt-4 rounded-2xl border border-line bg-panel p-6">
                  <h3 className="m-0 text-[16px] font-bold text-paper">
                    {id ? "Eksperimen baru" : "New experiment"}
                  </h3>
                  <label className="mt-4 block text-[12px] font-bold tracking-[0.14em] text-accent2">
                    {id ? "NAMA BASIS DATA" : "DATABASE NAME"}
                  </label>
                  <input
                    value={wizName}
                    onChange={(e) => {
                      setWizName(e.target.value);
                      setWizError("");
                    }}
                    placeholder={id ? "mis. toko_saya" : "e.g. my_shop"}
                    className="mt-2 w-full max-w-[420px] rounded-xl border border-line2 bg-ink px-3 py-2.5 font-mono text-[14px] text-paper outline-none placeholder:text-dim"
                  />
                  {wizError && (
                    <p className="m-0 mt-2 text-[12.5px] font-medium text-rose">{wizError}</p>
                  )}
                  <label className="mt-5 block text-[12px] font-bold tracking-[0.14em] text-accent2">
                    {id ? "JENIS BASIS DATA" : "DATABASE TYPE"}
                  </label>
                  <div className="mt-2 grid grid-cols-4 gap-2.5 max-[900px]:grid-cols-2">
                    {(Object.keys(ENGINE_META) as EngineId[]).map((eng) => {
                      const meta = ENGINE_META[eng];
                      const Icon = meta.icon;
                      const active = wizEngine === eng;
                      return (
                        <button
                          key={eng}
                          type="button"
                          onClick={() => setWizEngine(eng)}
                          className={`cursor-pointer rounded-xl border p-3.5 text-left transition-colors ${
                            active
                              ? "border-accent2 bg-ink"
                              : "border-line2 bg-ink/50 hover:border-line"
                          }`}
                        >
                          <Icon size={17} className={active ? "text-teal" : "text-accent2"} />
                          <span className="mt-2 block text-[13.5px] font-bold text-paper">
                            {meta.label}
                          </span>
                          <span className="mt-0.5 block text-[11.5px] leading-[1.5] text-dim">
                            {id ? meta.descId : meta.descEn}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-6 flex gap-2">
                    <button
                      type="button"
                      onClick={createExperiment}
                      disabled={!wizName.trim()}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-accent px-5 py-2.5 text-[13.5px] font-semibold text-ink transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <FlaskConical size={15} />
                      Create
                    </button>
                    <button
                      type="button"
                      onClick={() => setWizardOpen(false)}
                      className="cursor-pointer rounded-full border border-line2 bg-transparent px-5 py-2.5 text-[13.5px] font-semibold text-fog transition-colors hover:text-paper"
                    >
                      {id ? "Batal" : "Cancel"}
                    </button>
                  </div>
                </section>
              )}
            </>
          )}

          {view.kind === "demo" && (
            <>
              {backBtn(() => setView({ kind: "entry" }))}
              <div className="flex flex-wrap gap-2">
                {DEMO_ENGINES.map(({ id: engId, key, icon: Icon }) => (
                  <button
                    key={engId}
                    type="button"
                    onClick={() => setDemoEngine(engId)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-4 py-2 text-[13px] font-semibold transition-colors ${
                      demoEngine === engId
                        ? "border-transparent bg-accent text-ink"
                        : "border-line2 bg-panel text-fog hover:text-paper"
                    }`}
                  >
                    <Icon size={14} />
                    {t(key)}
                  </button>
                ))}
              </div>
              <div className="mt-4">
                {demoEngine === "sql" && <DatabaseLab />}
                {demoEngine === "vector" && <VectorLab />}
                {demoEngine === "doc" && <DocumentLab />}
                {demoEngine === "cache" && <CacheLab />}
                {demoEngine === "tx" && <TransactionDemo />}
              </div>
            </>
          )}

          {view.kind === "webbuild" && (
            <WebBuildLab
              experiments={experiments}
              ensureMounted={ensureMounted}
              onBack={() => setView({ kind: "entry" })}
            />
          )}

          {/* Setiap eksperimen yang sudah dibuka tetap ter-mount
              (yang tidak aktif disembunyikan) — berpindah
              eksperimen tidak membuang isi basis datanya selama
              halaman ini masih terbuka. */}
          {experiments
            .filter((exp) => opened.includes(exp.name))
            .map((exp) => (
              <div
                key={exp.name}
                className={view.kind === "exp" && view.name === exp.name ? "" : "hidden"}
              >
                <ExperimentLab
                  experiment={exp}
                  onDelete={() => deleteExperiment(exp.name)}
                  onBack={() => setView({ kind: "entry" })}
                />
              </div>
            ))}

          {/* Kebijakan data — selalu tampil di dasar halaman, di
              semua tampilan. Isinya JUJUR sesuai arsitektur: basis
              data 100% lokal di browser; satu-satunya pengecualian
              adalah fitur AI, yang memang harus mengirim prompt +
              skema (+ cuplikan hasil terakhir untuk demo SQL) ke
              backend dan provider AI. */}
          <section className="mt-10 rounded-2xl border border-line bg-panel p-6">
            <div className="flex items-center gap-2">
              <ShieldCheck size={18} className="text-accent2" />
              <h3 className="m-0 text-[16px] font-bold text-paper">
                {id ? "Kebijakan Data Lab Ini" : "This Lab's Data Policy"}
              </h3>
            </div>
            <ul className="m-0 mt-3 flex list-none flex-col gap-2.5 p-0 text-[13.5px] leading-[1.65] text-fog">
              <li>
                <strong className="text-paper">
                  {id ? "Basis datamu tidak pernah meninggalkan browser. " : "Your database never leaves your browser. "}
                </strong>
                {id
                  ? "Semua mesin di lab ini — SQLite, PostgreSQL + pgvector, dokumen, dan cache — berjalan sepenuhnya di tab ini memakai WebAssembly. Tidak ada basis data yang diunggah, disimpan, atau dijalankan di server kami."
                  : "Every engine in this lab — SQLite, PostgreSQL + pgvector, documents, and cache — runs entirely in this tab via WebAssembly. No database is uploaded to, stored on, or run by our servers."}
              </li>
              <li>
                <strong className="text-paper">
                  {id ? "Data hilang saat tab ditutup. " : "Data is gone when the tab closes. "}
                </strong>
                {id
                  ? "Seluruh isi basis data hanya hidup di memori tab ini; tidak ada salinan atau cadangan di server. Yang tersimpan di browser hanyalah nama dan jenis eksperimenmu, bukan isinya."
                  : "All database contents live only in this tab's memory; there is no copy or backup on any server. The only thing kept in the browser is your experiment's name and engine type — never its contents."}
              </li>
              <li>
                <strong className="text-paper">
                  {id ? "Satu pengecualian: fitur AI. " : "One exception: the AI features. "}
                </strong>
                {id
                  ? "Jika kamu memakai asisten AI, prompt-mu, skema basis data (nama tabel dan kolom), dan — khusus demo SQL — cuplikan hasil query terakhirmu dikirim melalui backend kami ke provider AI (Mercury dari Inception) semata-mata untuk menyusun query dan jawaban. Di luar jalur AI itu, tidak ada data yang dikirim ke mana pun."
                  : "If you use the AI assistant, your prompt, your database schema (table and column names), and — for the SQL demo only — a snippet of your latest query results are sent through our backend to the AI provider (Mercury by Inception) solely to compose queries and answers. Outside that AI path, no data is sent anywhere."}
              </li>
              <li>
                <strong className="text-paper">
                  {id ? "Kami tidak melatih AI dari datamu. " : "We do not train AI on your data. "}
                </strong>
                {id
                  ? "Data dari lab ini tidak kami pakai untuk melatih model apa pun. Adapun penggunaan di sisi provider AI mengikuti kebijakan provider itu sendiri — hal itu berada di luar kendali kami, dan kami menyampaikannya apa adanya di sini."
                  : "We never use data from this lab to train any model. How the AI provider itself handles data follows that provider's own policy — that part is outside our control, and we state it plainly here."}
              </li>
              <li>
                <strong className="text-paper">
                  {id ? "Model embedding diunduh, bukan datamu yang diunggah. " : "The embedding model is downloaded — your data is not uploaded. "}
                </strong>
                {id
                  ? "Untuk mesin vektor, model embedding (MiniLM) diunduh sekali dari Hugging Face ke browsermu; dokumenmu diubah jadi vektor di perangkatmu sendiri dan tidak pernah dikirim keluar."
                  : "For the vector engine, the embedding model (MiniLM) is downloaded once from Hugging Face to your browser; your documents are turned into vectors on your own device and are never sent out."}
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
