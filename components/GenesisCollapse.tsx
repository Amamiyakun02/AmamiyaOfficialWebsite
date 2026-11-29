"use client";

import { useEffect, useRef, useState } from "react";
import { ANIM_CSS, KataRender, LabsLedakan } from "@/components/LabsBody";

// Eksperimen Genesis & Collapse (dibuat user 29 Nov 2026):
// seluruh kosmologi entrance /labs dijadikan spesimen yang bisa
// diputar ulang di dalam Lab — singularitas -> Big Bang (ledakan
// sel serpihan logo) -> logo terakit -> lockup -> semesta jadi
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
  [500, "Big Bang — ledakan sel serpihan logo"],
  [1700, "Logo terakit di pusat semesta"],
  [3050, "Geser ke lockup — kata dirender huruf demi huruf"],
  [5000, "Semesta jadi — nebula & bintang mengendap"],
];

export default function GenesisCollapse() {
  const [siklus, setSiklus] = useState(0);
  const [fase, setFase] = useState(0);
  const [dx, setDx] = useState(0);
  const [runtuh, setRuntuh] = useState(false);
  const [hidup, setHidup] = useState(false);
  const [label, setLabel] = useState(FASE_LABEL[0][1]);
  const runtuhRef = useRef(0);
  const refLogo = useRef<HTMLDivElement>(null);
  const refStage = useRef<HTMLDivElement>(null);
  const refA = useRef<HTMLParagraphElement>(null);
  const refL = useRef<HTMLParagraphElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout>[]>([]);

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

    // Kalibrasi tinta wordmark (sama seperti LabsBody): geser
    // AMAMIYA/LABS mengikuti metrik font perangkat agar rata
    // atas/bawah terhadap emblem; LABS wajib menempel alas.
    const cv = document.createElement("canvas").getContext("2d");
    if (cv) {
      const sejajarkan = (
        el: HTMLParagraphElement | null,
        kata: string,
        arah: "atas" | "bawah",
      ) => {
        if (!el) return;
        const cs = getComputedStyle(el);
        const fs = parseFloat(cs.fontSize);
        if (!fs) return;
        cv.font = `${cs.fontWeight} ${fs}px ${cs.fontFamily}`;
        const m = cv.measureText(kata);
        if (
          m.fontBoundingBoxAscent === undefined ||
          m.fontBoundingBoxDescent === undefined
        )
          return;
        const baseline =
          (fs - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 +
          m.fontBoundingBoxAscent;
        const celah =
          arah === "atas"
            ? baseline - m.actualBoundingBoxAscent
            : fs - baseline - m.actualBoundingBoxDescent;
        const RAPAT = 0.28;
        const geser = arah === "atas" ? -celah / fs + RAPAT : celah / fs;
        el.style.transform = `translateY(${geser.toFixed(4)}em)`;
      };
      sejajarkan(refA.current, "AMAMIYA", "atas");
      sejajarkan(refL.current, "LABS", "bawah");
    }

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setFase(2);
      setHidup(true);
      setLabel("Semesta jadi — statis (gerak dikurangi)");
      return;
    }

    // Pusat logo diarahkan ke pusat PANGGUNG (bukan window:
    // halaman ini punya header Lab di atas panggung).
    const ukur = () => {
      const el = refLogo.current;
      const st = refStage.current;
      if (!el || !st) return;
      const r = el.getBoundingClientRect();
      const s = st.getBoundingClientRect();
      // Pusat layout = pusat rect dikurangi translasi yang
      // sedang terpasang menurut gaya terhitung (matriks e).
      // Membaca state dx di sini terbukti rapuh: pada render
      // pertama siklus baru fase masih bernilai lama sehingga
      // transform yang terpasang bukan dx, dan dx berlipat.
      const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
      const pusat = r.left + r.width / 2 - m.e;
      setDx(Math.round(s.left + s.width / 2 - pusat));
    };
    ukur();
    window.addEventListener("resize", ukur);
    for (const [ms, teks] of FASE_LABEL.slice(1)) jadwal(() => setLabel(teks), ms);
    jadwal(() => setFase(1), 1700);
    jadwal(() => setFase(2), 3050);
    jadwal(() => setHidup(true), 5000);
    return () => {
      window.removeEventListener("resize", ukur);
      bersihTimer();
    };
  }, [siklus]);

  const picuCrunch = () => {
    if (!hidup || runtuh) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setSiklus((s) => s + 1);
      return;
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
      <div
        ref={refStage}
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black px-5"
      >
        <style>{ANIM_CSS}</style>
        <LabsLedakan key={`cv-${siklus}`} runtuhRef={runtuhRef} />
        <div
          key={`lk-${siklus}`}
          className={`relative flex flex-col items-center${runtuh ? " labs-runtuh-grup" : ""}`}
        >
          <div
            className="flex items-center"
            style={{ fontSize: "clamp(30px, 8.9vw, 80px)" }}
          >
            <div
              ref={refLogo}
              className="relative h-[2em] w-[2.3em] flex-none"
              style={{
                transform:
                  fase === 2 ? "translateX(0px)" : `translateX(${dx}px)`,
                transition:
                  fase === 2
                    ? "transform 0.65s cubic-bezier(0.22, 1, 0.36, 1)"
                    : "none",
              }}
            >
              {fase >= 1 && (
                <svg
                  viewBox="99 228 1402 1235"
                  role="img"
                  aria-label="Logo Amamiya"
                  className="labs-logo-pusat absolute -top-[0.108em] -left-[0.108em] block h-[2.215em] w-[2.515em] max-w-none"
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
            <div className="ml-[0.05em] flex h-[2em] flex-col justify-between">
              <p ref={refA} className="m-0 text-[1em] leading-none font-extrabold tracking-[0.02em] text-paper">
                <KataRender
                  kata="AMAMIYA"
                  mulai={3.75}
                  titik="rgba(238,238,248,0.95)"
                  blokTerang="#C3D2F0"
                  blokGelap="#8298C0"
                />
              </p>
              <p ref={refL} className="m-0 text-[1em] leading-none font-bold tracking-[0.02em] text-accent2">
                <KataRender
                  kata="LABS"
                  kecil="S"
                  mulai={4.25}
                  titik="rgba(0,187,162,0.95)"
                  blokTerang="#00BBA2"
                  blokGelap="#00675A"
                />
              </p>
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
