"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FlaskConical, Hammer, Play, Plus, Trash2 } from "lucide-react";
import { useLang } from "@/lib/i18n";
import ExperimentLab, { type Experiment } from "@/components/ExperimentLab";
import WebBuildLab from "@/components/WebBuildLab";
import { loadExperiments, persistExperiments } from "@/components/DbLabHub";

// Halaman mandiri Web Build (Vibe Coding) di /lab/web-build.
// Alur masuk meniru Database Lab (keputusan user 7 Des 2026):
//   1) Layar masuk: dua kartu — Create Project dan Try Demo.
//   2) Create: user WAJIB mengisi nama proyek dulu, baru masuk
//      ruang proyek (AI Agent + editor + pratinjau pola 3
//      kontainer). Nama proyek tersimpan di sessionStorage tab.
//   3) Try Demo: langsung masuk ruangan dengan contoh bawaan
//      yang sudah berjalan, tanpa nama proyek.
// Eksperimen Database Lab tersimpan (daftar sessionStorage yang
// sama) bisa diikat ke aplikasi di ruangan; instans terikat
// di-mount halaman ini juga — yang aktif tampil sebagai ruang
// eksperimen penuh di bawah panel, sisanya tersembunyi.
//
// Catatan jujur arsitektur: ISI basis data hidup di memori tab
// pada halaman tempat instansnya di-mount. Berpindah halaman
// me-mount instans baru yang kosong — isi dari halaman Database
// Lab tidak ikut terbawa; pakai Unduh/Muat backup di ruang
// eksperimen untuk memindahkannya.

type View = { kind: "entry" } | { kind: "room" } | { kind: "demo" };

const PROJECT_KEY = "webbuild_project";

type Project = { name: string };

function loadProject(): Project | null {
  try {
    const raw = sessionStorage.getItem(PROJECT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Project;
    if (!parsed || typeof parsed.name !== "string" || !parsed.name) return null;
    return parsed;
  } catch {
    return null;
  }
}

export default function WebBuildPage() {
  const { lang } = useLang();
  const id = lang === "id";
  const router = useRouter();
  const [view, setView] = useState<View>({ kind: "entry" });
  const [project, setProject] = useState<Project | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizName, setWizName] = useState("");
  const [wizError, setWizError] = useState("");
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [opened, setOpened] = useState<string[]>([]);
  const [activeName, setActiveName] = useState<string | null>(null);

  useEffect(() => {
    setExperiments(loadExperiments());
    setProject(loadProject());
  }, []);

  const createProject = () => {
    const name = wizName.trim();
    if (!name) {
      setWizError(id ? "Nama proyek wajib diisi." : "Project name is required.");
      return;
    }
    const proj: Project = { name };
    try {
      sessionStorage.setItem(PROJECT_KEY, JSON.stringify(proj));
    } catch {
      // penyimpanan sesi tidak tersedia — proyek tetap jalan
    }
    setProject(proj);
    setWizardOpen(false);
    setWizName("");
    setWizError("");
    setView({ kind: "room" });
  };

  const deleteProject = () => {
    try {
      sessionStorage.removeItem(PROJECT_KEY);
    } catch {
      // abaikan
    }
    setProject(null);
    setView({ kind: "entry" });
  };

  // Dipanggil WebBuildLab saat ikatan dipilih: pastikan instans
  // eksperimen itu hidup di halaman ini dan jadikan ia yang aktif.
  const ensureMounted = (name: string) => {
    setOpened((prev) => (prev.includes(name) ? prev : [...prev, name]));
    setActiveName(name);
  };

  const deleteExperiment = (name: string) => {
    const next = experiments.filter((e) => e.name !== name);
    setExperiments(next);
    persistExperiments(next);
    setOpened((prev) => prev.filter((n) => n !== name));
    if (activeName === name) setActiveName(null);
  };

  const panel = (demo: boolean) => (
    <>
      <WebBuildLab
        experiments={experiments}
        ensureMounted={ensureMounted}
        onBack={() => setView({ kind: "entry" })}
        projectName={demo ? null : (project?.name ?? null)}
        demo={demo}
        onDeleteProject={demo ? undefined : deleteProject}
      />

      {/* Ruang eksperimen terikat: instans yang sama dengan yang
          dilayani jembatan LabDB. Yang aktif tampil penuh di
          bawah panel; sisanya tersembunyi tapi tetap hidup
          selama halaman ini terbuka. */}
      {experiments
        .filter((exp) => opened.includes(exp.name))
        .map((exp) => (
          <div key={exp.name} className={exp.name === activeName ? "mt-8" : "hidden"}>
            <ExperimentLab
              experiment={exp}
              onDelete={() => deleteExperiment(exp.name)}
              onBack={() => router.push("/lab/database")}
            />
          </div>
        ))}
    </>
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
          {view.kind === "entry" && (
            <>
              <div className="mt-8 grid grid-cols-2 gap-4 max-[760px]:grid-cols-1">
                {/* Kartu Create Project */}
                <section className="flex flex-col rounded-2xl border border-line bg-panel p-6">
                  <Hammer size={26} className="text-accent2" />
                  <h3 className="m-0 mt-3 text-[19px] font-bold text-paper">
                    Create Project
                  </h3>
                  <p className="m-0 mt-2 flex-1 text-[13.5px] leading-[1.65] text-fog">
                    {id
                      ? "Buat proyek aplikasimu sendiri: beri nama dulu, lalu masuk ke ruang proyek — AI Agent yang membantumu membangun, editor HTML, dan pratinjau web, dengan basis data eksperimenmu terhubung lewat LabDB. Hidup selama sesi tab ini."
                      : "Create your own app project: name it first, then enter the project room — an AI Agent that helps you build, an HTML editor, and a web preview, with your experiment's database connected through LabDB. Lives for this tab session."}
                  </p>
                  <button
                    type="button"
                    onClick={() => setWizardOpen((v) => !v)}
                    className="mt-5 inline-flex cursor-pointer items-center gap-1.5 self-start rounded-full border-0 bg-accent px-5 py-2.5 text-[13.5px] font-semibold text-ink transition-opacity hover:opacity-90"
                  >
                    <Plus size={15} />
                    {id ? "Buat proyek" : "Create project"}
                  </button>
                </section>

                {/* Kartu Try Demo */}
                <section className="flex flex-col rounded-2xl border border-line bg-panel p-6">
                  <Play size={26} className="text-accent2" />
                  <h3 className="m-0 mt-3 text-[19px] font-bold text-paper">Try Demo</h3>
                  <p className="m-0 mt-2 flex-1 text-[13.5px] leading-[1.65] text-fog">
                    {id
                      ? "Langsung coba tanpa membuat proyek: contoh aplikasi bawaan sudah terisi dan berjalan, terhubung ke eksperimen basis data pilihanmu — rasakan dulu alurnya, baru buat proyekmu sendiri."
                      : "Jump straight in without creating a project: a built-in sample app is loaded and running, connected to the database experiment you bind — feel the flow first, then create your own project."}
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

              {/* Wizard nama proyek — langkah wajib Create */}
              {wizardOpen && (
                <section className="mt-4 rounded-2xl border border-line bg-panel p-6">
                  <h3 className="m-0 flex items-center gap-2 text-[15px] font-bold text-paper">
                    <Hammer size={16} className="text-accent2" />
                    {id ? "Nama proyekmu" : "Name your project"}
                  </h3>
                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    <input
                      value={wizName}
                      onChange={(e) => setWizName(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && createProject()}
                      placeholder={id ? "mis. toko_saya" : "e.g. my_shop"}
                      autoFocus
                      className="min-w-[240px] flex-1 rounded-xl border border-line2 bg-ink px-3.5 py-2.5 font-mono text-[13.5px] text-paper outline-none placeholder:text-dim"
                    />
                    <button
                      type="button"
                      onClick={createProject}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-accent px-5 py-2.5 text-[13.5px] font-semibold text-ink transition-opacity hover:opacity-90"
                    >
                      <Plus size={15} />
                      {id ? "Buat & masuk" : "Create & enter"}
                    </button>
                  </div>
                  {wizError && (
                    <p className="m-0 mt-3 rounded-xl border border-rose/40 bg-ink px-3 py-2 text-[12.5px] text-rose">
                      {wizError}
                    </p>
                  )}
                  {experiments.length === 0 && (
                    <p className="m-0 mt-3 text-[12.5px] leading-[1.6] text-dim">
                      {id
                        ? "Catatan: belum ada eksperimen basis data di sesi ini. Proyek tetap bisa dibuat; untuk menyambungkan aplikasinya ke basis data, buat dulu eksperimennya di Database Lab pada tab yang sama."
                        : "Note: no database experiment exists in this session yet. You can still create the project; to connect its app to a database, create the experiment in Database Lab in the same tab first."}
                    </p>
                  )}
                </section>
              )}

              {/* Proyek tersimpan di sesi ini */}
              {project && !wizardOpen && (
                <section className="mt-4 rounded-2xl border border-line bg-panel p-5">
                  <h3 className="m-0 flex items-center gap-2 text-[14px] font-bold text-paper">
                    <FlaskConical size={15} className="text-accent2" />
                    {id ? "Proyek tersimpan" : "Saved project"}
                  </h3>
                  <div className="mt-3 flex items-center gap-3 rounded-xl border border-line2 bg-ink px-4 py-2.5">
                    <Hammer size={15} className="flex-none text-accent2" />
                    <span className="min-w-0 flex-1 truncate font-mono text-[13.5px] font-bold text-paper">
                      {project.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setView({ kind: "room" })}
                      className="flex-none cursor-pointer rounded-full border border-line2 bg-transparent px-3.5 py-1.5 text-[12px] font-semibold text-fog transition-colors hover:text-paper"
                    >
                      {id ? "Buka" : "Open"}
                    </button>
                    <button
                      type="button"
                      onClick={deleteProject}
                      aria-label={id ? "Hapus proyek" : "Delete project"}
                      className="flex-none cursor-pointer rounded-full border border-line2 bg-transparent p-1.5 text-dim transition-colors hover:border-rose/50 hover:text-rose"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </section>
              )}

              {/* Pintu ke Database Lab untuk membuat eksperimen */}
              {experiments.length === 0 && !wizardOpen && (
                <p className="m-0 mt-4 text-[12.5px] leading-[1.6] text-dim">
                  {id ? (
                    <>
                      Belum ada eksperimen basis data di sesi ini —{" "}
                      <Link href="/lab/database" className="font-semibold text-accent2">
                        buat dulu di Database Lab
                      </Link>{" "}
                      supaya aplikasimu punya basis data untuk disambungkan.
                    </>
                  ) : (
                    <>
                      No database experiment in this session yet —{" "}
                      <Link href="/lab/database" className="font-semibold text-accent2">
                        create one in Database Lab
                      </Link>{" "}
                      so your app has a database to connect to.
                    </>
                  )}
                </p>
              )}
            </>
          )}

          {view.kind === "room" && panel(false)}
          {view.kind === "demo" && panel(true)}
        </div>
      </div>
    </div>
  );
}
