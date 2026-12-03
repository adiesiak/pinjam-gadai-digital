import { useQuery } from "convex/react";
import { ArrowLeft, BadgeCheck, FileSearch, ShieldQuestion } from "lucide-react";
import { Link, useParams } from "react-router";

import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import { formatRupiah } from "@/lib/money";

/**
 * Halaman PUBLIK verifikasi kuitansi PINDAI.
 *
 * Alamat ini yang dibuka saat kode QR pada PDF kuitansi dipindai. Halaman
 * hanya menampilkan fakta dokumen (nomor, judul, nominal, tanggal, rincian)
 * dan hasil pencocokan sidik jari HMAC di server — tidak ada nomor ponsel,
 * NIK, atau rekening yang dikirim ke peramban.
 *
 * Nomor yang tidak ada dijawab `null` oleh server, dan halaman menampilkan
 * pesan netral: membuka halaman ini tidak boleh memberi tahu penebak apakah
 * sebuah nomor kuitansi pernah terbit.
 */
export default function VerifikasiKuitansi() {
  const { nomor = "" } = useParams();
  const hasil = useQuery(api.kuitansi.periksa, { nomor });

  return (
    <main className="min-h-screen bg-[#f6f4ec] px-4 py-10 text-slate-900 sm:px-6 sm:py-16">
      <div className="mx-auto w-full max-w-2xl">
        <Link
          to="/"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium text-emerald-900 underline decoration-emerald-800/40 underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-800"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Kembali ke PINDAI
        </Link>

        <section className="mt-6 overflow-hidden rounded-3xl border border-emerald-950/10 bg-white shadow-[0_24px_70px_-48px_rgba(6,78,59,0.55)]">
          <header className="border-b border-emerald-950/10 bg-[#064E3B] px-6 py-6 text-white sm:px-8">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-emerald-100/80">
              Verifikasi kuitansi
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              Kuitansi resmi PINDAI
            </h1>
            <p className="mt-2 max-w-lg text-sm leading-6 text-emerald-50/85">
              Halaman ini memeriksa kuitansi yang diterbitkan server PINDAI.
              Cocokkan nomor dan nominal dengan dokumen yang Anda pegang.
            </p>
          </header>

          <div className="px-6 py-6 sm:px-8 sm:py-8">
            {hasil === undefined ? (
              <div className="space-y-3" role="status" aria-live="polite">
                <span className="sr-only">Memeriksa kuitansi…</span>
                <Skeleton className="h-6 w-44 rounded-lg" />
                <Skeleton className="h-4 w-full rounded-lg" />
                <Skeleton className="h-4 w-2/3 rounded-lg" />
              </div>
            ) : hasil === null ? (
              <div className="flex gap-4">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
                  <ShieldQuestion className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-semibold">Kuitansi tidak ditemukan</p>
                  <p className="mt-1 text-sm leading-6 text-slate-600">
                    Nomor <span className="font-mono">{nomor}</span> tidak tercatat
                    pada penerbitan kuitansi PINDAI. Periksa kembali penulisannya
                    atau hubungi layanan PINDAI.
                  </p>
                </div>
              </div>
            ) : !hasil.sah ? (
              <div className="flex gap-4">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-red-700">
                  <ShieldQuestion className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-semibold">Sidik jari tidak cocok</p>
                  <p className="mt-1 text-sm leading-6 text-slate-600">
                    Kuitansi ini tercatat, tetapi tanda tangan digitalnya tidak
                    cocok dengan isi. Jangan gunakan dokumen ini sebagai bukti
                    pembayaran; hubungi layanan PINDAI.
                  </p>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex gap-4">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                    <BadgeCheck className="size-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-semibold">Kuitansi sah</p>
                    <p className="mt-1 text-sm leading-6 text-slate-600">
                      Diterbitkan server PINDAI dan tanda tangan digitalnya cocok.
                    </p>
                  </div>
                </div>

                <dl className="mt-6 divide-y divide-slate-200 rounded-2xl border border-slate-200">
                  <div className="flex items-center justify-between gap-4 px-4 py-3">
                    <dt className="text-sm text-slate-600">Nomor</dt>
                    <dd className="font-mono text-sm font-semibold">{hasil.nomor}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 px-4 py-3">
                    <dt className="text-sm text-slate-600">Keterangan</dt>
                    <dd className="text-sm font-semibold">{hasil.judul}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 px-4 py-3">
                    <dt className="text-sm text-slate-600">Nominal</dt>
                    <dd className="text-sm font-semibold">{formatRupiah(hasil.jumlah)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 px-4 py-3">
                    <dt className="text-sm text-slate-600">Dibayar pada</dt>
                    <dd className="text-sm font-semibold">
                      {new Date(hasil.dibayarPada).toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" })}
                    </dd>
                  </div>
                </dl>

                <h2 className="mt-6 flex items-center gap-2 text-sm font-semibold">
                  <FileSearch className="size-4" aria-hidden="true" />
                  Rincian
                </h2>
                <dl className="mt-2 divide-y divide-slate-100 rounded-2xl border border-slate-200">
                  {hasil.rincian.map((baris) => (
                    <div key={baris.label} className="flex items-center justify-between gap-4 px-4 py-2.5">
                      <dt className="text-sm text-slate-600">{baris.label}</dt>
                      <dd className="text-sm">{baris.nilai}</dd>
                    </div>
                  ))}
                </dl>

                <p className="mt-6 text-xs leading-5 text-slate-500">
                  Halaman ini tidak menampilkan data pribadi. Untuk pertanyaan,
                  hubungi layanan PINDAI dengan menyebutkan nomor kuitansi di atas.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}