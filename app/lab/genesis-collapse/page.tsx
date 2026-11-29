import type { Metadata } from "next";
import GenesisCollapse from "@/components/GenesisCollapse";

export const metadata: Metadata = {
  title: "Genesis & Collapse | Amamiya",
  description:
    "Eksperimen siklus semesta Labs: singularitas, Big Bang, semesta jadi, Big Crunch, lalu lahir kembali.",
};

// Halaman eksperimen Genesis & Collapse (diminta user 29 Nov
// 2026) — seluruh entrance /labs sebagai spesimen Lab yang bisa
// diputar ulang dan diruntuhkan kapan pun.
export default function GenesisCollapsePage() {
  return <GenesisCollapse />;
}
