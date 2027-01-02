/**
 * Tombol unduh kontrak penempatan (PDF) untuk satu alokasi.
 *
 * Kontrak berisi nomor kontrak, jenis penempatan, nominal, tenor, tarif, cara
 * cair, jadwal, dan klausul penting. Di aplikasi Android unduhan blob memakai
 * jembatan aplikasi; di peramban memakai tautan unduh biasa.
 */
import { FileDown, Loader2 } from "lucide-react";
import { useState } from "react";

import { unduhLewatAplikasi } from "@/lib/jembatanAndroid";
import {
  susunKontrakPenempatan,
  type KontrakPenempatan,
} from "@/lib/kontrakPenempatan";
import { susunPdfResmi } from "@/lib/pdfSederhana";
import { cn } from "@/lib/utils";

export function TombolKontrakPenempatan({
  data,
  className,
}: {
  data: KontrakPenempatan;
  className?: string;
}) {
  const [sibuk, setSibuk] = useState(false);

  async function unduh() {
    setSibuk(true);
    try {
      const byte = susunPdfResmi(susunKontrakPenempatan(data));
      const blob = new Blob([new Uint8Array(byte)], {
        type: "application/pdf",
      });
      const nama = `Kontrak-${data.nomorKontrak}.pdf`;
      if (await unduhLewatAplikasi(nama, "application/pdf", blob)) return;
      const url = URL.createObjectURL(blob);
      const tautan = document.createElement("a");
      tautan.href = url;
      tautan.download = nama;
      tautan.rel = "noopener";
      document.body.appendChild(tautan);
      tautan.click();
      tautan.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } finally {
      setSibuk(false);
    }
  }

  return (
    <button
      type="button"
      onClick={unduh}
      disabled={sibuk}
      className={cn(
        "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60",
        className,
      )}
    >
      {sibuk ? (
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
      ) : (
        <FileDown className="size-3.5" aria-hidden="true" />
      )}
      {sibuk ? "Menyiapkan kontrak" : "Unduh kontrak"}
    </button>
  );
}
