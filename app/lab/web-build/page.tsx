import type { Metadata } from "next";
import WebBuildPage from "@/components/WebBuildPage";

export const metadata: Metadata = {
  title: "Web Build (Vibe Coding) | Amamiya",
  description:
    "Bangun aplikasi web sederhana berbekal HTML dan hubungkan ke eksperimen Database Lab lewat jembatan LabDB — semuanya berjalan lokal di browser.",
};

// Eksperimen Web Build (Vibe Coding): panel Web Build yang sama
// seperti di Database Lab, kini berdiri sebagai lab sendiri di
// /lab/web-build. Aplikasi user jalan di iframe sandbox dan
// mengakses basis data eksperimen terikat lewat JSON-RPC 2.0
// over postMessage (SDK LabDB); instans eksperimennya di-mount
// oleh halaman ini juga, jadi koneksinya hidup selama tab ini.
export default function WebBuildLabPage() {
  return <WebBuildPage />;
}
