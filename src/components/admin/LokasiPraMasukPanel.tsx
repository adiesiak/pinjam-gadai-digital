import { useQuery } from "convex/react";
import { MapPin } from "lucide-react";

import { api } from "@/convex/_generated/api";

/**
 * Titik lokasi dari perangkat yang BELUM masuk aplikasi.
 *
 * Dipakai fitur "lokasi langsung": aplikasi mengirim titik tiap ~45 detik sejak
 * layar masuk, jadi admin tahu dari perangkat mana dan di mana aplikasi dibuka
 * walau calon peminjam belum punya akun. Satu baris per perangkat (posisi
 * terakhir), bukan jejak penuh — jejak sudah dicatat `lokasiJejak` setelah masuk.
 */
function formatWaktu(ts: number): string {
  const tanggal = new Date(ts).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const jam = new Date(ts).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${tanggal} ${jam}`;
}

/** Umur titik dalam menit, untuk menandai yang sudah basi. */
function umurMenit(ts: number): number {
  return Math.max(0, Math.round((Date.now() - ts) / 60_000));
}

export function LokasiPraMasukPanel() {
  const data = useQuery(api.lokasi.praMasukTerbaru, {});

  if (data === undefined) {
    return (
      <div className="animate-pulse space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="h-4 w-48 rounded bg-slate-100" />
        <div className="h-3 w-full rounded bg-slate-100" />
      </div>
    );
  }

  return (
    <section aria-labelledby="judul-lokasi-pra-masuk" className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <MapPin className="size-4 text-primary" aria-hidden="true" />
          <h2 id="judul-lokasi-pra-masuk" className="text-sm font-semibold text-navy">
            Lokasi perangkat sebelum masuk
          </h2>
          <span className="ml-auto text-xs tabular-nums text-muted-foreground">
            {data.length} perangkat
          </span>
        </div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Titik terakhir yang dikirim aplikasi dari layar masuk (belum login). Daftar ini
          memperlihatkan dari mana aplikasi dibuka; koordinat dibulatkan 5 desimal
          (~1,1 m).
        </p>

        {data.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-300 px-3 py-6 text-center text-xs text-muted-foreground">
            Belum ada perangkat yang membuka aplikasi.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {data.map((row) => {
              const menit = umurMenit(row.waktu);
              const basi = menit > 15;
              return (
                <li key={row.deviceId} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-xs text-slate-900">{row.deviceId}</p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {row.lat.toFixed(5)}, {row.lng.toFixed(5)} · akurasi ±{row.akurasi} m
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {row.platform} · v{row.versiApp} · {formatWaktu(row.waktu)}
                    </p>
                  </div>
                  <a
                    href={`https://www.google.com/maps?q=${row.lat},${row.lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-primary hover:bg-slate-50"
                  >
                    Peta
                  </a>
                  <span
                    className={
                      basi
                        ? "rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-700"
                        : "rounded-full bg-emerald-50 px-2 py-1 text-xs text-emerald-700"
                    }
                  >
                    {menit < 1 ? "baru" : `${menit} mnt`}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
