"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Maximize2, X } from "lucide-react";
import AssistantChat from "@/components/AssistantChat";
import { useLang } from "@/lib/i18n";
import type { DictKey } from "@/lib/dict";

/* =====================================================================
   IKON MENGAMBANG + QUICK CHAT VIENNA AI ASSISTANT.
   Awalnya (21 Nov 2026 pagi) tombol bulat berlogo vienna.svg ini
   tautan langsung ke /tools/assistant; sore harinya user meminta:
   tombol digeser sedikit ke kiri + diperbesar, dan kliknya membuka
   QUICK CHAT mengambang tepat di atas tombol (dengan chatbox),
   bukan pindah halaman.
   - Panel memakai ulang komponen AssistantChat apa adanya (sesi +
     riwayat localStorage yang SAMA dengan halaman penuh, jadi
     percakapan nyambung di kedua tempat). Komponen baru dimuat
     malas: hanya terpasang sesudah klik pertama, lalu tetap
     terpasang (disembunyikan CSS) supaya isi chat tidak hilang
     saat panel ditutup-buka. Pindah halaman menutup panel.
   - Header panel: avatar + nama, tombol halaman penuh, tombol
     tutup. Saat panel terbuka ikon tombol berubah jadi X.
   - Tampil di semua halaman publik; disembunyikan di dashboard
     (punya AI Agent sendiri), di halaman Assistant itu sendiri,
     dan di seluruh area Lab (/labs, /lab, /lab/*) — Lab akan
     punya asisten khususnya sendiri (keputusan user 29 Nov 2026).
   - QUICK PROMPT HOVER (21 Nov, permintaan user): HANYA saat
     kursor mouse melayang di atas tombol, 3 chip prompt cepat
     muncul di atasnya; klik chip membuka panel dan langsung
     mengirim prompt itu lewat prop quickPrompt AssistantChat.
     (Pemicu fokus keyboard dibuang atas koreksi user: chip jadi
     tertahan tampil sesudah tombol diklik.)
   ===================================================================== */

// Tiga prompt cepat hover — warisan bar QuickPrompt lama di
// section Tools (dihapus 21 Nov 2026 atas keputusan user karena
// fungsinya tergantikan quick chat ini): promptnya yang
// berorientasi pengunjung portofolio dipindah ke sini.
// Prompt cepat kini kunci kamus (lib/dict.ts) — teks yang dikirim
// ke asisten mengikuti bahasa aktif situs.
const QUICK_PROMPT_KEYS: DictKey[] = [
  "fab.prompt1",
  "fab.prompt2",
  "fab.prompt3",
];

export default function AgentFab() {
  const { t } = useLang();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [qp, setQp] = useState<{ text: string; n: number } | null>(null);
  // Chip quick prompt terlihat saat kursor melayang di pembungkus
  // (state, bukan CSS :hover murni — supaya pasti dan teruji).
  const [peek, setPeek] = useState(false);

  // Komponen ini hidup di layout (tidak ikut terpasang ulang saat
  // pindah halaman) — tutup panel tiap kali rute berubah.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  if (
    !pathname ||
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/labs") ||
    pathname === "/lab" ||
    pathname.startsWith("/lab/") ||
    pathname === "/tools/assistant" ||
    // Akar host labs.amamiya.web.id adalah landing /labs yang
    // di-rewrite: usePathname klien membaca "/" sehingga FAB
    // muncul lagi sesudah hidrasi (bug yang sama dengan navbar,
    // dilaporkan user 27 Nov 2026). Cek hostname saat render —
    // di server window tak ada sehingga SSR tidak berubah.
    (typeof window !== "undefined" &&
      window.location.hostname === "labs.amamiya.web.id" &&
      pathname === "/")
  )
    return null;

  const toggle = () => {
    setMounted(true);
    // Menutup panel juga menyembunyikan chip sampai kursor keluar-
    // masuk lagi (di layar sentuh tidak ada mouseleave alami).
    if (open) setPeek(false);
    setOpen((v) => !v);
  };

  const pickPrompt = (text: string) => {
    setMounted(true);
    setOpen(true);
    setQp({ text, n: Date.now() });
  };

  return (
    <>
      {mounted && (
        <section
          className={`agent-panel${open ? " is-open" : ""}`}
          aria-hidden={!open}
          aria-label="Quick chat Vienna AI Assistant"
        >
          <div className="agent-panel-head">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/vienna.svg"
              alt=""
              width={30}
              height={30}
              className="agent-panel-avatar"
            />
            <div className="agent-panel-title">
              <strong>Vienna AI Assistant</strong>
              <span>{t("fab.subtitle")}</span>
            </div>
            <Link
              href="/tools/assistant"
              className="agent-panel-btn"
              aria-label={t("fab.openFull")}
              title={t("fab.fullPage")}
            >
              <Maximize2 size={16} />
            </Link>
            <button
              type="button"
              className="agent-panel-btn"
              onClick={() => setOpen(false)}
              aria-label={t("fab.close")}
              title={t("common.close")}
            >
              <X size={17} />
            </button>
          </div>
          <div className="agent-panel-body">
            <Suspense fallback={null}>
              <AssistantChat quickPrompt={qp} embedded />
            </Suspense>
          </div>
        </section>
      )}
      <div
        className={`agent-fab-wrap${peek ? " is-peek" : ""}`}
        onMouseEnter={() => setPeek(true)}
        onMouseLeave={() => setPeek(false)}
      >
        {!open && (
          <div className="agent-qps" aria-label={t("fab.quickPrompts")}>
            {QUICK_PROMPT_KEYS.map((k) => (
              <button
                key={k}
                type="button"
                className="agent-qp"
                onClick={() => pickPrompt(t(k))}
              >
                {t(k)}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className="agent-fab"
          onClick={toggle}
          aria-expanded={open}
          aria-label={open ? t("fab.closeVienna") : t("fab.openVienna")}
          title="Vienna AI Assistant"
        >
          {open ? (
            <X size={30} />
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src="/vienna.svg" alt="" width={38} height={38} />
          )}
        </button>
      </div>
    </>
  );
}
