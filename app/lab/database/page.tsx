import type { Metadata } from "next";
import DbLabHub from "@/components/DbLabHub";

export const metadata: Metadata = {
  title: "Database Lab | Amamiya",
  description:
    "Eksperimen basis data multi-mesin yang berjalan di browser: SQLite, PostgreSQL + pgvector, dokumen NoSQL, cache mirip Redis, dan demo transaksi anti-stok-minus.",
};

// Halaman Database Lab kini hub banyak mesin (DbLabHub): SQL
// (SQLite/sql.js), Vektor (PGlite + pgvector + embedding lokal),
// Dokumen (LokiJS), Cache (mirip Redis), dan Demo Transaksi —
// semuanya client-side, hidup hanya selama tab/sesi ini.
export default function DatabaseLabPage() {
  return <DbLabHub />;
}
