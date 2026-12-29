import { Check, Circle, Clock3 } from "lucide-react";

/**
 * Langkah verifikasi pembayaran manual yang selalu terlihat oleh nasabah:
 * Bukti terkirim -> Dicocokkan tim -> Terverifikasi.
 *
 * Tujuan: ketika status `menunggu_verifikasi`, nasabah tahu bahwa ia tidak
 * perlu mengirim ulang dan apa yang sedang terjadi. Saat rel pembayaran
 * otomatis (VA/auto-debit) tersedia, komponen ini dapat dipakai ulang dengan
 * sumber status otomatis tanpa mengubah bahasa ke nasabah.
 */
export function LangkahVerifikasiPembayaran({
  tahap = "menunggu",
}: {
  tahap?: "menunggu" | "selesai";
}) {
  const langkah = [
    { judul: "Bukti terkirim", nada: "selesai" as const },
    {
      judul: "Dicocokkan tim",
      nada: tahap === "selesai" ? ("selesai" as const) : ("aktif" as const),
    },
    {
      judul: "Terverifikasi",
      nada: tahap === "selesai" ? ("selesai" as const) : ("akan_datang" as const),
    },
  ];

  const titik: Record<string, string> = {
    selesai: "border-success-border bg-success-soft text-success-foreground",
    aktif: "border-sky-300 bg-sky-100 text-sky-900",
    akan_datang: "border-slate-200 bg-white text-slate-500",
  };
  const garis: Record<string, string> = {
    selesai: "bg-success-border",
    aktif: "bg-sky-200",
    akan_datang: "bg-slate-200",
  };

  return (
    <ol
      role="list"
      aria-label="Status verifikasi pembayaran"
      className="grid grid-cols-3 gap-1.5"
    >
      {langkah.map((l, i) => {
        const Ikon = l.nada === "selesai" ? Check : l.nada === "aktif" ? Clock3 : Circle;
        const akhir = i === langkah.length - 1;
        return (
          <li
            key={l.judul}
            aria-current={l.nada === "aktif" ? "step" : undefined}
            className="min-w-0"
          >
            <div className="flex items-center gap-1.5">
              <span
                className={`flex size-6 shrink-0 items-center justify-center rounded-full border ${titik[l.nada]}`}
              >
                <Ikon className="size-3.5" aria-hidden />
              </span>
              {!akhir && (
                <span
                  aria-hidden
                  className={`h-0.5 min-w-2 flex-1 rounded-full ${garis[l.nada]}`}
                />
              )}
            </div>
            <p
              className={`mt-1.5 text-xs leading-4 ${
                l.nada === "aktif"
                  ? "font-semibold text-navy"
                  : l.nada === "selesai"
                    ? "text-navy"
                    : "text-muted-foreground"
              }`}
            >
              {l.judul}
              <span className="sr-only">
                : {l.nada === "selesai" ? "selesai" : l.nada === "aktif" ? "sedang berlangsung" : "belum tiba"}
              </span>
            </p>
          </li>
        );
      })}
    </ol>
  );
}
