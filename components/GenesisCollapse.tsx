"use client";

import { useEffect, useRef, useState } from "react";
import { ANIM_CSS, LabsLedakan } from "@/components/LabsBody";

// CSS khusus eksperimen. Saat Big Crunch dipicu, logo runtuh
// DULU memakai animasi balikan persis dari entrance "rakit dari
// pusat"-nya (permintaan user 29 Nov 2026): ketiga elemen
// kembali berkumpul ke gugus pusat berskala 0,35 — posisi awal
// keyframes labsPusatA/B/C di ANIM_CSS — sambil memudar; BARU
// sesudah itu grup menyusut ke singularitas (labsRuntuh yang
// sama, diberi jeda 0,8 dtk + durasi 0,7 dtk agar totalnya
// tetap 1,5 dtk). Blok <style> ini dirender SESUDAH ANIM_CSS
// agar aturan animasinya menang pada spesifisitas yang sama.
const GC_CSS = `
.gc-logo-balik .el-a { animation: gcBalikA 0.9s cubic-bezier(0.55, 0, 0.85, 0.36) both; }
.gc-logo-balik .el-b { animation: gcBalikB 0.9s cubic-bezier(0.55, 0, 0.85, 0.36) 0.08s both; }
.gc-logo-balik .el-c { animation: gcBalikC 0.9s cubic-bezier(0.55, 0, 0.85, 0.36) 0.16s both; }
@keyframes gcBalikA { from { transform: none; opacity: 1; } to { transform: translateY(234px) scale(0.35); opacity: 0; } }
@keyframes gcBalikB { from { transform: none; opacity: 1; } to { transform: translate(202px, -91px) scale(0.35); opacity: 0; } }
@keyframes gcBalikC { from { transform: none; opacity: 1; } to { transform: translate(-186px, -81px) scale(0.35); opacity: 0; } }
.gc-runtuh-grup { animation: labsRuntuh 0.7s cubic-bezier(0.55, 0, 0.85, 0.36) 0.8s both; }
`;

// Eksperimen Genesis & Collapse (dibuat user 29 Nov 2026):
// seluruh kosmologi entrance /labs dijadikan spesimen yang bisa
// diputar ulang di dalam Lab — singularitas -> Big Bang (ledakan
// sel serpihan logo) -> logo terakit -> semesta jadi
// (nebula & bintang) -> Big Crunch -> hening -> lahir kembali,
// berputar sebagai siklus. Memakai ulang kanvas LabsLedakan,
// KataRender, dan ANIM_CSS dari LabsBody; waktu koreografinya
// meniru landing persis. Bedanya dari landing: tidak ada tombol
// navigasi — kontrol (label fase, pemicu Big Crunch, putar
// ulang) tinggal di bilah bawah DI LUAR panggung agar tidak
// ikut runtuh. Sesudah Big Crunch selesai, siklus lahir kembali
// otomatis (semesta siklik / Big Bounce).
const FASE_LABEL: [number, string][] = [
  [0, "Singularitas — semua bermula dari satu titik"],
  [400, "Big Bang — ledakan sel serpihan logo"],
  [1300, "Logo terakit di pusat semesta"],
  [3900, "Semesta jadi — nebula & bintang mengendap"],
];

export default function GenesisCollapse() {
  const [siklus, setSiklus] = useState(0);
  const [fase, setFase] = useState(0);
  const [runtuh, setRuntuh] = useState(false);
  const [hidup, setHidup] = useState(false);
  const [label, setLabel] = useState(FASE_LABEL[0][1]);
  const runtuhRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const refGrup = useRef<HTMLDivElement>(null);

  const jadwal = (fn: () => void, ms: number) => {
    timerRef.current.push(setTimeout(fn, ms));
  };
  const bersihTimer = () => {
    timerRef.current.forEach(clearTimeout);
    timerRef.current = [];
  };

  // Koreografi per siklus — waktu mengikuti landing /labs.
  useEffect(() => {
    bersihTimer();
    setFase(0);
    setRuntuh(false);
    setHidup(false);
    setLabel(FASE_LABEL[0][1]);

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setFase(1);
      setHidup(true);
      setLabel("Semesta jadi — statis (gerak dikurangi)");
      return;
    }

    for (const [ms, teks] of FASE_LABEL.slice(1)) jadwal(() => setLabel(teks), ms);
    jadwal(() => setFase(1), 1300);
    jadwal(() => setHidup(true), 3900);
    return () => {
      bersihTimer();
    };
  }, [siklus]);

  const picuCrunch = () => {
    if (!hidup || runtuh) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setSiklus((s) => s + 1);
      return;
    }
    // Grup menyusut ke pusat visual emblem — titik yang sama
    // dengan titik singularitas kanvas (lihat ukurTarget).
    const grup = refGrup.current;
    const svg = grup?.querySelector("svg.labs-logo-pusat");
    if (grup && svg) {
      const g = grup.getBoundingClientRect();
      const r = svg.getBoundingClientRect();
      grup.style.transformOrigin = `${(r.left + r.width / 2 - g.left - 0.0014 * r.width).toFixed(1)}px ${(r.top + r.height / 2 - g.top + 0.147 * r.height).toFixed(1)}px`;
    }
    setRuntuh(true);
    setLabel("Big Crunch — semesta runtuh kembali ke singularitas");
    runtuhRef.current = performance.now();
    jadwal(() => setLabel("Hening — singularitas menunggu"), 1500);
    jadwal(() => {
      runtuhRef.current = 0;
      // runtuh dimatikan dalam batch yang sama dengan ganti
      // siklus: render pertama siklus baru harus bersih dari
      // kelas runtuh, kalau tidak pengukuran dx membaca rect
      // grup yang masih menyusut dan logo lahir di luar pusat.
      setRuntuh(false);
      setFase(0);
      setSiklus((s) => s + 1);
    }, 2400);
  };

  const putarUlang = () => {
    bersihTimer();
    runtuhRef.current = 0;
    setRuntuh(false);
    setFase(0);
    setSiklus((s) => s + 1);
  };

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black px-5">
        <style>{ANIM_CSS}</style>
        <style>{GC_CSS}</style>
        <LabsLedakan key={`cv-${siklus}`} runtuhRef={runtuhRef} />
        <div
          ref={refGrup}
          key={`lk-${siklus}`}
          className={`relative flex flex-col items-center${runtuh ? " gc-runtuh-grup" : ""}`}
        >
          <div
            className="flex items-center"
            style={{
              fontSize: "clamp(30px, 8.9vw, 80px)",
              // Logo digeser naik 0,3256em (= 0,147 x tinggi SVG)
              // agar PUSAT VISUAL emblem — bukan pusat kotaknya —
              // duduk persis di pusat absolut panggung, titik
              // yang sama dengan singularitas dan titik crunch
              // (permintaan user 29 Nov 2026: samakan semuanya
              // ke titik yang benar-benar di tengah).
              transform: "translateY(-0.3256em)",
            }}
          >
            <div className="relative h-[2em] w-[2.3em] flex-none">
              {fase >= 1 && (
                <svg
                  viewBox="99 228 1402 1235"
                  role="img"
                  aria-label="Logo Amamiya"
                  className={`labs-logo-pusat absolute -top-[0.108em] -left-[0.108em] block h-[2.215em] w-[2.515em] max-w-none${runtuh ? " gc-logo-balik" : ""}`}
                >
                  <linearGradient id="lg0" gradientUnits="userSpaceOnUse" x1="797" y1="316" x2="797" y2="1028">
                    <stop offset="0" stopColor="#00ffaa" />
                    <stop offset="1" stopColor="#003796" />
                  </linearGradient>
                  <linearGradient id="lg1" gradientUnits="userSpaceOnUse" x1="183" y1="1387" x2="797" y2="1028">
                    <stop offset="0" stopColor="#00ffaa" />
                    <stop offset="1" stopColor="#003796" />
                  </linearGradient>
                  <linearGradient id="lg2" gradientUnits="userSpaceOnUse" x1="1414" y1="1383" x2="797" y2="1028">
                    <stop offset="0" stopColor="#00ffaa" />
                    <stop offset="1" stopColor="#003796" />
                  </linearGradient>
                  <g className="labs-logo-el el-a">
                    <path fillRule="evenodd" fill="url(#lg0)" d="M470,845 L793,288 L1109,814 L999,966 L939,853 Z M650,732 L882,741 L932,739 L785,499 Z" />
                  </g>
                  <g className="labs-logo-el el-b">
                    <path fillRule="evenodd" fill="url(#lg1)" d="M803,1401 L159,1400 L456,864 L643,883 L575,992 Z M615,1302 L506,1097 L480,1054 L346,1302 Z" />
                  </g>
                  <g className="labs-logo-el el-c">
                    <path fillRule="evenodd" fill="url(#lg2)" d="M1120,835 L1441,1401 L828,1401 L751,1232 L879,1237 Z M1128,1047 L1005,1243 L981,1288 L1262,1280 Z" />
                  </g>
                </svg>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-none flex-wrap items-center justify-between gap-3 border-t border-line bg-panel px-5 py-3">
        <p className="m-0 text-[13px] text-fog">
          <span className="mr-2 font-bold tracking-[0.14em] text-accent2">
            FASE
          </span>
          {label}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={picuCrunch}
            disabled={!hidup || runtuh}
            className="rounded-full border border-accent2/50 bg-accent/10 px-4 py-2 text-[13px] font-semibold text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Picu Big Crunch
          </button>
          <button
            type="button"
            onClick={putarUlang}
            className="rounded-full border border-line bg-transparent px-4 py-2 text-[13px] font-semibold text-paper transition-colors hover:border-accent2/60"
          >
            Putar Ulang
          </button>
        </div>
      </div>
    </div>
  );
}
