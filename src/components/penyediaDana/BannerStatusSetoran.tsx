/**
 * Banner status setoran di puncak ruang pendana.
 *
 * Tugasnya satu: menjawab "uang saya bagaimana?" sebelum angka lain. Setoran
 * yang sedang menunggu verifikasi admin dan setoran yang ditolak (beserta
 * catatannya) mendapat tempat paling atas, dengan aksi yang jelas.
 */
import { Clock, MessageCircle, RefreshCw, TriangleAlert } from "lucide-react";

import { urlChatCs } from "@/lib/kontak";
import { formatRupiah } from "@/lib/money";
import { tanggalRingkas } from "@/pages/penyedia-dana/format";
import type { BarisSetoranPendana } from "@/components/penyediaDana/RiwayatSetoranPendana";

export function BannerStatusSetoran({
  setoran,
  bolehSetor,
  jalurAktif,
  onLihatRiwayat,
  onKirimUlang,
}: {
  setoran: BarisSetoranPendana[];
  bolehSetor: boolean;
  jalurAktif: boolean;
  onLihatRiwayat: () => void;
  onKirimUlang: () => void;
}) {
  const menunggu = setoran.filter(
    (d) =>
      d.status === "menunggu_verifikasi" &&
      d.statusPencocokan !== "ditolak" &&
      d.statusPencocokan !== "dicocokkan",
  );
  const ditolak = setoran.filter(
    (d) =>
      d.status === "ditolak" ||
      d.statusPencocokan === "ditolak" ||
      d.tahap === "ditolak",
  );
  const terbaruDitolak = ditolak.sort((a, b) => b._creationTime - a._creationTime)[0];

  if (menunggu.length === 0 && terbaruDitolak === undefined) return null;

  const totalMenunggu = menunggu.reduce((jumlah, d) => jumlah + d.jumlah, 0);
  const acuan = menunggu[0];

  return (
    <div className="mt-4 space-y-2">
      {menunggu.length > 0 && acuan !== undefined && (
        <section
          role="status"
          aria-live="polite"
          aria-label="Status setoran menunggu verifikasi"
          className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950"
        >
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              <Clock className="size-4 shrink-0" aria-hidden="true" />
              {rupiahBanner(acuan.jumlah)} sedang menunggu verifikasi admin
            </p>
            <p className="mt-1 text-xs leading-5">
              Referensi{" "}
              <span className="font-mono font-semibold">{acuan.nomorReferensi}</span>
              , dikirim {tanggalRingkas(acuan._creationTime)}.
              {menunggu.length > 1
                ? ` Total ${menunggu.length} setoran, ${rupiahBanner(totalMenunggu)}.`
                : ""}{" "}
              Uang belum masuk saldo dan penempatan belum berjalan sampai admin
              mencocokkan bukti dengan mutasi bank.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onLihatRiwayat}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-950 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 focus-visible:ring-offset-2"
              >
                Lihat riwayat setoran
              </button>
              <a
                href={urlChatCs(
                  `Halo, saya ingin menanyakan status setoran ${acuan.nomorReferensi} sebesar ${rupiahBanner(acuan.jumlah)}.`,
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-950 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 focus-visible:ring-offset-2"
              >
                <MessageCircle className="size-3.5" aria-hidden="true" />
                Hubungi admin
              </a>
            </div>
          </div>
        </section>
      )}

      {terbaruDitolak !== undefined && (
        <section
          role="alert"
          aria-label="Setoran ditolak"
          className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-rose-950"
        >
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
              Setoran {terbaruDitolak.nomorReferensi} ditolak
            </p>
            <p className="mt-1 text-xs leading-5">
              {terbaruDitolak.catatanAdmin?.trim()
                ? `Catatan admin: ${terbaruDitolak.catatanAdmin.trim()}`
                : "Hubungi admin untuk mengetahui penyebabnya sebelum mengirim ulang."}
            </p>
            <p className="mt-1 text-xs leading-5">
              Nominal {rupiahBanner(terbaruDitolak.jumlah)}. Uang tidak masuk
              saldo. Periksa kembali bukti dan tanggal transfer sebelum mengirim
              ulang.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onKirimUlang}
                disabled={!bolehSetor || !jalurAktif}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Kirim ulang setoran
              </button>
              {!bolehSetor && (
                <a
                  href="#persetujuan"
                  className="inline-flex min-h-11 items-center text-xs font-semibold text-rose-950 underline underline-offset-2"
                >
                  Setujui risiko dulu
                </a>
              )}
              <a
                href={urlChatCs(
                  `Halo, setoran saya ${terbaruDitolak.nomorReferensi} ditolak. Saya ingin menanyakan langkah berikutnya.`,
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-950 hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-2"
              >
                <MessageCircle className="size-3.5" aria-hidden="true" />
                Hubungi admin
              </a>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

/** Formatter kecil agar pesan WA dan banner memakai angka yang sama. */
function rupiahBanner(nominal: number): string {
  return formatRupiah(nominal);
}
