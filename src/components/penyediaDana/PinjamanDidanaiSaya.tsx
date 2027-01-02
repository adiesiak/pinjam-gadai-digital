/**
 * "Pinjaman yang Anda danai" — daftar penyaluran atas nama pendana.
 *
 * Sumbernya tabel `penyaluranDana`: admin menautkan alokasi pendana ke pinjaman,
 * gadai, kredit barang, atau akad syariah sejenis. Komponen ini hanya membaca
 * snapshot yang dicatat saat penyaluran (nomor, nama, tenor, status); ia tidak
 * menghitung ulang apa pun dan tidak mengklaim status terkini target.
 */
import { useQuery } from "convex/react";
import { ArrowRightLeft } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { LABEL_JENIS_PENEMPATAN } from "@/lib/aturanPenempatan";
import { formatRupiah } from "@/lib/money";
import { tanggalRingkas } from "@/pages/penyedia-dana/format";

type TargetJenis = "pinjaman" | "gadai" | "kredit" | "syariah";

const LABEL_TARGET: Record<TargetJenis, string> = {
  pinjaman: "Pinjaman",
  gadai: "Gadai",
  kredit: "Kredit barang",
  syariah: "Akad syariah",
};

const LABEL_STATUS: Record<string, string> = {
  disetujui: "Disetujui",
  didanai: "Didanai",
  aktif: "Aktif",
  lunas: "Lunas",
  selesai: "Selesai",
  lunas_dilepas: "Lunas & dilepas",
};

export function PinjamanDidanaiSaya() {
  const daftar = useQuery(api.penyaluranDana.penyaluranSaya, {});
  if (daftar === undefined || daftar.length === 0) return null;

  return (
    <section className="animate-masuk mt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-slate-200 pb-2">
        <h2 className="flex items-baseline gap-2.5 text-base font-semibold tracking-tight text-navy">
          <ArrowRightLeft className="size-4 text-emerald-700" aria-hidden />
          Pinjaman yang Anda danai
        </h2>
        <p className="max-w-md text-xs leading-5 text-muted-foreground">
          Catatan penyaluran alokasi Anda ke pinjaman, gadai, kredit barang, atau
          akad syariah sejenis. Status target adalah snapshot saat penyaluran
          dicatat.
        </p>
      </div>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {daftar.map((p) => (
          <li
            key={p._id}
            className="rounded-xl border border-slate-200 bg-white p-3 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="font-semibold text-navy">
                {LABEL_TARGET[p.targetJenis as TargetJenis]} {p.targetReferensi}
              </p>
              <span className="font-semibold tabular-nums text-navy">
                {formatRupiah(p.jumlah)}
              </span>
            </div>
            <p className="mt-1 text-slate-600">{p.targetNama}</p>
            <p className="mt-1 text-slate-600">
              {LABEL_JENIS_PENEMPATAN[p.jenisPenempatan]} ·{" "}
              {p.targetTenorBulan === null
                ? "harian"
                : `${p.targetTenorBulan} bulan`}{" "}
              · status{" "}
              {LABEL_STATUS[p.targetStatus] ?? p.targetStatus}
            </p>
            <p className="mt-1 text-slate-500">
              Disalurkan {tanggalRingkas(p.dicatatPada)}
              {p.depositNomorKontrak !== null
                ? ` · kontrak ${p.depositNomorKontrak}`
                : ""}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
