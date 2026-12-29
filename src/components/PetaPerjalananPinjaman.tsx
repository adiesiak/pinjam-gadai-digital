import { Check, Circle, Clock3, X } from "lucide-react";
import { useId } from "react";

import { perjalananPinjaman } from "@/lib/perjalananPinjaman";
import { formatTanggalWIB } from "@/lib/waktu";

/**
 * Peta perjalanan pinjaman peminjam: Pengajuan -> Ditinjau -> Dana disalurkan
 * -> Lunas. Tampil di beranda agar peminjam langsung tahu tahap sekarang dan
 * langkah berikutnya tanpa membaca riwayat.
 *
 * Batas kejujuran: "Dana disalurkan" berarti admin sudah menandai dana
 * tersalurkan (produk pencatatan), bukan transfer otomatis. Jangan menambah
 * janji "pencairan instan" di sini tanpa rel pembayaran yang mendukungnya.
 */
export function PetaPerjalananPinjaman({
  status,
  nomorReferensi,
  jatuhTempo,
  className = "",
}: {
  status: string;
  nomorReferensi?: string;
  /** Jatuh tempo berikutnya (epoch ms), bila ada. */
  jatuhTempo?: number | null;
  className?: string;
}) {
  const idJudul = useId();
  const peta = perjalananPinjaman(status);

  const nadaBadge: Record<typeof peta.nada, string> = {
    netral: "border-slate-200 bg-slate-50 text-slate-700",
    proses: "border-sky-200 bg-sky-50 text-sky-900",
    berjalan: "border-success-border bg-success-soft text-success-foreground",
    selesai: "border-success-border bg-success-soft text-success-foreground",
    gagal: "border-red-200 bg-red-50 text-red-800",
  };

  const titik: Record<string, string> = {
    selesai: "border-success-border bg-success-soft text-success-foreground",
    aktif: "border-sky-300 bg-sky-100 text-sky-900",
    akan_datang: "border-slate-200 bg-white text-slate-500",
    gagal: "border-red-300 bg-red-50 text-red-700",
  };

  const garis: Record<string, string> = {
    selesai: "bg-success-border",
    aktif: "bg-sky-200",
    akan_datang: "bg-slate-200",
    gagal: "bg-red-200",
  };

  const labelNada = (nada: string): string => {
    if (nada === "selesai") return "selesai";
    if (nada === "aktif") return "sedang berlangsung";
    if (nada === "gagal") return "berhenti di sini";
    return "belum tiba";
  };

  return (
    <section
      aria-labelledby={idJudul}
      className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 id={idJudul} className="text-sm font-semibold text-navy">
            Perjalanan pinjaman
          </h2>
          {nomorReferensi !== undefined && nomorReferensi !== "" && (
            <p className="mt-0.5 font-mono text-xs text-muted-foreground">{nomorReferensi}</p>
          )}
        </div>
        <span
          className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${nadaBadge[peta.nada]}`}
        >
          {peta.label}
        </span>
      </div>

      <ol className="mt-4 grid grid-cols-4 gap-1.5">
        {peta.langkah.map((langkah, i) => {
          const Ikon =
            langkah.nada === "selesai"
              ? Check
              : langkah.nada === "aktif"
                ? Clock3
                : langkah.nada === "gagal"
                  ? X
                  : Circle;
          const akhir = i === peta.langkah.length - 1;
          return (
            <li
              key={langkah.kunci}
              aria-current={langkah.nada === "aktif" ? "step" : undefined}
              className="min-w-0"
            >
              <div className="flex items-center gap-1.5">
                <span
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full border ${titik[langkah.nada]}`}
                >
                  <Ikon className="size-3.5" aria-hidden />
                </span>
                {!akhir && (
                  <span
                    aria-hidden
                    className={`h-0.5 min-w-2 flex-1 rounded-full ${garis[langkah.nada]}`}
                  />
                )}
              </div>
              <p
                className={`mt-1.5 text-xs leading-4 ${
                  langkah.nada === "aktif"
                    ? "font-semibold text-navy"
                    : langkah.nada === "gagal"
                      ? "font-medium text-red-700"
                      : langkah.nada === "selesai"
                        ? "text-navy"
                        : "text-muted-foreground"
                }`}
              >
                {langkah.judul}
                <span className="sr-only">: {labelNada(langkah.nada)}</span>
              </p>
            </li>
          );
        })}
      </ol>

      <p className="mt-3 text-xs leading-5 text-muted-foreground">{peta.catatan}</p>
      {jatuhTempo !== undefined && jatuhTempo !== null && peta.nada === "berjalan" && (
        <p className="mt-1 text-xs leading-5 text-slate-700">
          Jatuh tempo berikutnya:{" "}
          <b className="font-semibold tabular-nums text-navy">{formatTanggalWIB(jatuhTempo)}</b>
        </p>
      )}
    </section>
  );
}
