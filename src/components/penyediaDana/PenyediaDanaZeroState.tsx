/**
 * Zero-state ruang pendana: akun yang belum pernah punya setoran atau pinjaman
 * tidak diberi dinding angka Rp0. Yang tampil tiga langkah bernomor dengan satu
 * tombol utama "Mulai setoran".
 */
import { ArrowRight, BookOpen, CheckCircle2, Clock, Landmark, ShieldCheck } from "lucide-react";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { formatRupiah } from "@/lib/money";

export function PenyediaDanaZeroState({
  bolehSetor,
  jalurAktif,
  instruksi,
  onMulaiSetoran,
}: {
  /** Persetujuan risiko versi berlaku sudah tercatat. */
  bolehSetor: boolean;
  /** Penerimaan setoran manual dibuka admin. */
  jalurAktif: boolean;
  instruksi:
    | { namaBank: string; nomorRekening: string; namaRekening: string }
    | null;
  onMulaiSetoran: () => void;
}) {
  const langkah = [
    {
      nomor: "1",
      judul: "Setujui pernyataan risiko",
      selesai: bolehSetor,
      isi:
        "Baca dan setujui pernyataan risiko pendanaan versi terbaru. Persetujuan disimpan di akun Anda dan menjadi syarat sebelum setoran dapat dikirim.",
    },
    {
      nomor: "2",
      judul: "Transfer dan unggah bukti",
      selesai: false,
      isi: `Kirim dana minimal ${formatRupiah(1_000_000)} ke rekening tujuan, lalu unggah bukti transfer lewat formulir setoran.`,
    },
    {
      nomor: "3",
      judul: "Tunggu verifikasi admin",
      selesai: false,
      isi:
        "Admin mencocokkan bukti dengan mutasi bank. Setelah cocok, saldo dikreditkan dan penempatan berjalan sesuai tenor yang Anda pilih.",
    },
  ] as const;

  return (
    <section
      aria-labelledby="judul-mulai-penempatan"
      className="mt-4 rounded-xl border border-emerald-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2
            id="judul-mulai-penempatan"
            className="text-base font-semibold tracking-tight text-navy"
          >
            Mulai penempatan pertama Anda
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-600">
            Tiga langkah untuk mulai mendanai. Belum ada uang yang berpindah
            sampai Anda mengirim setoran dari akun ini.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
          <ShieldCheck className="size-3.5" aria-hidden="true" />
          Akun pendana aktif
        </span>
      </div>

      <ol className="mt-4 grid gap-3 sm:grid-cols-3">
        {langkah.map((item) => (
          <li
            key={item.nomor}
            className="flex flex-col rounded-lg border border-slate-200 bg-slate-50/60 p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-emerald-700 font-mono text-xs font-semibold text-white">
                {item.nomor}
              </span>
              {item.selesai ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  Selesai
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800">
                  <Clock className="size-3.5" aria-hidden="true" />
                  Belum
                </span>
              )}
            </div>
            <h3 className="mt-2 text-sm font-semibold text-navy">{item.judul}</h3>
            <p className="mt-1 text-xs leading-5 text-slate-600">{item.isi}</p>
            {item.nomor === "1" && !bolehSetor && (
              <a
                href="#persetujuan"
                className="mt-2 inline-flex min-h-11 items-center text-xs font-semibold text-emerald-800 underline decoration-gold/50 underline-offset-2 focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              >
                Baca dan setujui risiko
              </a>
            )}
          </li>
        ))}
      </ol>

      {instruksi !== null && (
        <dl className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs">
          <div className="flex items-center gap-1.5">
            <Landmark className="size-3.5 text-emerald-700" aria-hidden="true" />
            <dt className="text-muted-foreground">Rekening tujuan</dt>
            <dd className="font-medium text-navy">{instruksi.namaBank}</dd>
          </div>
          <div>
            <dt className="sr-only">Nomor rekening</dt>
            <dd className="font-mono font-semibold tabular-nums text-navy">
              {instruksi.nomorRekening}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Atas nama</dt>
            <dd className="font-medium text-navy">{instruksi.namaRekening}</dd>
          </div>
        </dl>
      )}

      <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs leading-5 text-amber-950">
        Deposito pendana PINDAI adalah penempatan dana berjangka, bukan deposito
        perbankan dan tidak dijamin LPS. Keuntungan tidak dijanjikan; pokok
        dapat berkurang atau tidak kembali.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          onClick={onMulaiSetoran}
          disabled={!jalurAktif}
          className="min-h-11 gap-1.5 font-semibold"
        >
          Mulai setoran
          <ArrowRight className="size-4" aria-hidden="true" />
        </Button>
        <Link
          to="/pendana/panduan"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-navy hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
        >
          <BookOpen className="size-4" aria-hidden="true" />
          Panduan pendana baru
        </Link>
      </div>
      {!bolehSetor && (
        <p className="mt-2 text-xs leading-5 text-slate-500">
          Tombol ini membuka formulir setoran setelah pernyataan risiko Anda
          disetujui.
        </p>
      )}
      {!jalurAktif && (
        <p className="mt-2 text-xs leading-5 text-amber-800">
          Penerimaan setoran manual belum dibuka admin. Hubungi admin bila Anda
          ingin mulai menempatkan dana.
        </p>
      )}
    </section>
  );
}
