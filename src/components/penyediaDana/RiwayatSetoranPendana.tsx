/**
 * Riwayat setoran pendana: daftar lengkap setoran milik akun ini, dengan
 * saringan status. Murni presentasional supaya bisa diuji tanpa Convex.
 *
 * Sumber datanya `alokasiDana.myDeposits` (akun yang sedang masuk). Komponen
 * ini tidak menghitung ulang imbal atau jatuh tempo: angka proyeksi dan tanggal
 * datang dari mesin deposito di server.
 */
import {
  CheckCircle2,
  Clock,
  Download,
  History,
  Hourglass,
  XCircle,
} from "lucide-react";
import { useState } from "react";

import { formatRupiah } from "@/lib/money";
import { tanggalRingkas } from "@/pages/penyedia-dana/format";
import { LABEL_JENIS_PENEMPATAN } from "@/lib/aturanPenempatan";
import { TombolKontrakPenempatan } from "@/components/penyediaDana/TombolKontrakPenempatan";

export type BarisSetoranPendana = {
  _id: string;
  _creationTime: number;
  jumlah: number;
  referensiTransfer: string;
  status: "menunggu_verifikasi" | "terverifikasi" | "ditolak";
  statusPencocokan: "dicocokkan" | "ditolak" | null;
  metodePembayaran: "transfer" | "qris" | "tunai" | null;
  tanggalTransfer: number | null;
  catatanAdmin: string | null;
  dikreditkanPada: number | null;
  nomorReferensi: string;
  tenorBulan: number | null;
  jatuhTempo: number | null;
  caraCairKeuntungan: "bulanan" | "akhir";
  keuntunganDibayarkan: number;
  tarifPersenPerSiklus: number | null;
  modeTenor?: "tetap" | "ikuti_pinjaman";
  menungguPenyaluran?: boolean;
  jenisPenempatan?: "pribadi" | "konvensional" | "syariah";
  nomorKontrak?: string | null;
  grupSetoran?: string | null;
  buktiUrl: string | null;
  adalahDeposito: boolean;
  tahap: "menunggu" | "berjalan" | "selesai" | "ditolak" | null;
  berjalan: boolean;
  tanggalAlokasi: number | null;
  mulaiPada: number | null;
  sisaHari: number;
  proyeksiImbal: number;
  imbalDibayarkan: number;
  sisaImbal: number;
  imbalSeharusnya: number;
  jadwalImbal: {
    ke: number;
    jenis: "siklus" | "pelunasan";
    siklus: number | null;
    tanggal: number;
    jumlah: number;
    kumulatif: number;
    parsial: boolean;
  }[];
};

type Saringan = "semua" | "menunggu" | "aktif" | "selesai" | "ditolak";

const SARINGAN: { id: Saringan; label: string }[] = [
  { id: "semua", label: "Semua" },
  { id: "menunggu", label: "Menunggu" },
  { id: "aktif", label: "Aktif" },
  { id: "selesai", label: "Selesai" },
  { id: "ditolak", label: "Ditolak" },
];

type Kategori = Exclude<Saringan, "semua">;

const META_KATEGORI: Record<
  Kategori,
  { label: string; kelas: string; ikon: typeof Clock }
> = {
  menunggu: {
    label: "Menunggu verifikasi",
    kelas: "border-amber-200 bg-amber-50 text-amber-900",
    ikon: Hourglass,
  },
  aktif: {
    label: "Aktif",
    kelas: "border-success-border bg-success-soft text-success-foreground",
    ikon: CheckCircle2,
  },
  selesai: {
    label: "Selesai",
    kelas: "border-slate-200 bg-slate-100 text-slate-700",
    ikon: CheckCircle2,
  },
  ditolak: {
    label: "Ditolak",
    kelas: "border-rose-200 bg-rose-50 text-rose-900",
    ikon: XCircle,
  },
};

function kategoriSetoran(d: BarisSetoranPendana): Kategori {
  if (
    d.status === "ditolak" ||
    d.statusPencocokan === "ditolak" ||
    d.tahap === "ditolak"
  ) {
    return "ditolak";
  }
  if (d.status === "menunggu_verifikasi") return "menunggu";
  if (d.tahap === "berjalan" || d.berjalan) return "aktif";
  return "selesai";
}

function labelMetode(metode: BarisSetoranPendana["metodePembayaran"]): string {
  if (metode === "qris") return "QRIS";
  if (metode === "tunai") return "Tunai";
  return "Transfer bank";
}

export function RiwayatSetoranPendana({
  setoran,
  onKirimUlang,
}: {
  setoran: BarisSetoranPendana[] | undefined;
  onKirimUlang?: () => void;
}) {
  const [saringan, setSaringan] = useState<Saringan>("semua");
  const daftar = setoran ?? [];

  if (setoran === undefined) {
    return (
      <section
        id="riwayat-setoran"
        aria-labelledby="judul-riwayat-setoran"
        className="mt-4 scroll-mt-20"
      >
        <p className="py-4 text-xs text-muted-foreground">Memuat riwayat setoran...</p>
      </section>
    );
  }

  if (daftar.length === 0) {
    return (
      <section
        id="riwayat-setoran"
        aria-labelledby="judul-riwayat-setoran"
        className="mt-4 scroll-mt-20 border-t border-slate-200 pt-3"
      >
        <h3
          id="judul-riwayat-setoran"
          className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
        >
          <History className="size-3.5 text-emerald-700" aria-hidden="true" />
          Riwayat setoran
        </h3>
        <p className="mt-2 text-xs leading-5 text-slate-600">
          Belum ada setoran. Riwayat akan menampilkan semua setoran Anda beserta
          statusnya setelah Anda mengirim setoran pertama.
        </p>
      </section>
    );
  }

  const jumlahPer = {
    semua: daftar.length,
    menunggu: daftar.filter((d) => kategoriSetoran(d) === "menunggu").length,
    aktif: daftar.filter((d) => kategoriSetoran(d) === "aktif").length,
    selesai: daftar.filter((d) => kategoriSetoran(d) === "selesai").length,
    ditolak: daftar.filter((d) => kategoriSetoran(d) === "ditolak").length,
  };
  const tampil =
    saringan === "semua"
      ? daftar
      : daftar.filter((d) => kategoriSetoran(d) === saringan);

  return (
    <section
      id="riwayat-setoran"
      aria-labelledby="judul-riwayat-setoran"
      className="mt-4 scroll-mt-20 border-t border-slate-200 pt-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id="judul-riwayat-setoran"
          className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
        >
          <History className="size-3.5 text-emerald-700" aria-hidden="true" />
          Riwayat setoran
          <span className="font-normal normal-case tracking-normal text-muted-foreground">
            ({daftar.length})
          </span>
        </h3>
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Saring riwayat setoran"
        >
          {SARINGAN.map((pilihan) => {
            const aktif = saringan === pilihan.id;
            return (
              <button
                key={pilihan.id}
                type="button"
                aria-pressed={aktif}
                onClick={() => setSaringan(pilihan.id)}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 ${
                  aktif
                    ? "border-emerald-700 bg-emerald-700 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {pilihan.label}
                <span
                  className={`tabular-nums ${aktif ? "text-white/85" : "text-slate-500"}`}
                >
                  {jumlahPer[pilihan.id]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {tampil.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-center text-xs leading-5 text-slate-600">
          Tidak ada setoran dengan status ini.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-200 border-t border-slate-200">
          {tampil.map((d) => {
            const kategori = kategoriSetoran(d);
            const meta = META_KATEGORI[kategori];
            const Ikon = meta.ikon;
            return (
              <li
                key={d._id}
                className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-mono text-xs text-slate-500">
                      {d.nomorReferensi}
                    </span>
                    <span className="text-base font-semibold tabular-nums text-navy">
                      {formatRupiah(d.jumlah)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${meta.kelas}`}
                    >
                      <Ikon className="size-3" aria-hidden="true" />
                      {meta.label}
                    </span>
                  </p>
                  <p className="mt-1 text-xs leading-5 text-slate-600">
                    {d.adalahDeposito
                      ? `${LABEL_JENIS_PENEMPATAN[d.jenisPenempatan ?? "pribadi"]} · ${
                          d.tenorBulan === null
                            ? "ikuti tenor pinjaman (menunggu penyaluran)"
                            : `Tenor ${d.tenorBulan} bulan`
                        } · ${d.caraCairKeuntungan === "bulanan" ? "imbal tiap siklus 30 hari" : "imbal di akhir"} · `
                      : "Setoran lama tanpa tenor · "}
                    {labelMetode(d.metodePembayaran)}
                  </p>
                  {d.adalahDeposito && d.nomorKontrak != null && (
                    <p className="mt-0.5 text-xs leading-5 text-slate-600">
                      Kontrak{" "}
                      <span className="font-mono font-semibold text-navy">
                        {d.nomorKontrak}
                      </span>
                      {d.status === "menunggu_verifikasi"
                        ? " · terbit setelah setoran dicocokkan admin"
                        : d.status === "ditolak"
                          ? " · dibatalkan"
                          : " · aktif"}
                    </p>
                  )}
                  <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs leading-5 text-slate-600">
                    <span>Dikirim {tanggalRingkas(d._creationTime)}</span>
                    {d.tanggalTransfer !== null && (
                      <span>Tanggal transfer {tanggalRingkas(d.tanggalTransfer)}</span>
                    )}
                    {d.jatuhTempo !== null && (
                      <span>Jatuh tempo {tanggalRingkas(d.jatuhTempo)}</span>
                    )}
                  </p>
                  {d.adalahDeposito &&
                    d.status !== "ditolak" &&
                    d.proyeksiImbal > 0 && (
                      <p className="mt-0.5 text-xs leading-5 text-slate-600">
                        Proyeksi imbal{" "}
                        <strong className="font-semibold tabular-nums text-navy">
                          {formatRupiah(d.proyeksiImbal)}
                        </strong>
                        {d.imbalDibayarkan > 0
                          ? ` · sudah dibayar ${formatRupiah(d.imbalDibayarkan)}`
                          : ""}
                        {" · bukan jaminan"}
                      </p>
                    )}
                  {d.catatanAdmin !== null && d.catatanAdmin.trim() !== "" && (
                    <p className="mt-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs leading-5 text-slate-700">
                      <strong className="font-semibold">Catatan admin:</strong>{" "}
                      {d.catatanAdmin}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {d.adalahDeposito && d.nomorKontrak != null && (
                    <TombolKontrakPenempatan
                      data={{
                        nomorKontrak: d.nomorKontrak,
                        nomorReferensi: d.nomorReferensi,
                        jenisPenempatan: d.jenisPenempatan ?? "pribadi",
                        jumlah: d.jumlah,
                        tenorBulan: d.tenorBulan,
                        tarifPersenPerSiklus: d.tarifPersenPerSiklus,
                        caraCairKeuntungan: d.caraCairKeuntungan,
                        tanggalTransfer: d.tanggalTransfer,
                        jatuhTempo: d.jatuhTempo,
                        proyeksiImbal: d.proyeksiImbal,
                        dibuatPada: d._creationTime,
                        dibayarkan: d.imbalDibayarkan,
                      }}
                    />
                  )}
                  {d.buktiUrl !== null && (
                    <a
                      href={d.buktiUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
                    >
                      <Download className="size-3.5" aria-hidden="true" />
                      Unduh bukti
                    </a>
                  )}
                  {kategori === "ditolak" && onKirimUlang !== undefined && (
                    <button
                      type="button"
                      onClick={onKirimUlang}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
                    >
                      Kirim ulang setoran
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-2 text-xs leading-5 text-slate-500">
        Menampilkan {tampil.length} dari {daftar.length} setoran. Status
        &ldquo;Aktif&rdquo; berarti setoran sudah dikreditkan dan belum jatuh tempo.
      </p>
    </section>
  );
}
