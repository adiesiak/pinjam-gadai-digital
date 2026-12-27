/**
 * Panel admin "Deposito Pendana" — posisi deposito berjalan + proyeksi imbal.
 *
 * Kenapa ada: mesin deposito menyimpan pokok terkunci dan kewajiban imbal
 * (`depositoAdmin.daftarDeposito` / `kesehatanKliring`), tetapi sebelumnya
 * tidak ada layar admin di website yang menampilkannya. Pemilik hanya bisa
 * melihat setoran lewat antrean pencocokan; setelah dikreditkan, deposito
 * berjalan dan proyeksi imbalnya tidak terlihat lagi.
 *
 * Semua angka dihitung server dari fungsi `depositoMesin` yang sama dengan
 * pembayaran imbal; panel ini tidak menghitung ulang proyeksi sendiri.
 */
import { useQuery } from "convex/react";
import { Coins, TriangleAlert } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { formatRupiah } from "@/lib/money";

function tanggal(ms: number): string {
  return new Date(ms).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const LABEL_TAHAP: Record<
  "berjalan" | "menunggu" | "selesai" | "ditolak",
  { label: string; kelas: string }
> = {
  berjalan: {
    label: "Berjalan",
    kelas: "border-emerald-200 bg-emerald-50 text-emerald-900",
  },
  menunggu: {
    label: "Menunggu verifikasi",
    kelas: "border-amber-200 bg-amber-50 text-amber-900",
  },
  selesai: {
    label: "Selesai",
    kelas: "border-slate-200 bg-slate-100 text-slate-700",
  },
  ditolak: {
    label: "Ditolak",
    kelas: "border-rose-200 bg-rose-50 text-rose-900",
  },
};

const CARA_CAIR: Record<"bulanan" | "akhir", string> = {
  bulanan: "Imbal bulanan",
  akhir: "Imbal di akhir",
};

function Kartu({
  judul,
  nilai,
  catatan,
  kelas = "border-border bg-card text-navy",
}: {
  judul: string;
  nilai: string;
  catatan: string;
  kelas?: string;
}) {
  return (
    <div className={`rounded-xl border px-3.5 py-3 ${kelas}`}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em]">
        {judul}
      </p>
      <p className="mt-1 text-lg font-semibold leading-tight tabular-nums">
        {nilai}
      </p>
      <p className="mt-0.5 text-[11px] leading-5 text-muted-foreground">
        {catatan}
      </p>
    </div>
  );
}

export function DepositoPendanaPanel() {
  const data = useQuery(api.depositoAdmin.daftarDeposito, {});
  const kliring = useQuery(api.depositoAdmin.kesehatanKliring, {});

  if (data === undefined || kliring === undefined) {
    return (
      <div className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground sm:p-6">
        Memuat posisi deposito pendana...
      </div>
    );
  }

  const aktif = data.baris.filter((b) => b.berjalan);
  const proyeksiAktif = aktif.reduce((n, b) => n + b.keuntunganPenuh, 0);

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 max-w-2xl">
            <h3 className="flex items-center gap-2 font-bold text-slate-900">
              <Coins className="size-4 text-emerald-700" aria-hidden />
              Deposito Pendana &amp; Proyeksi Imbal
            </h3>
            <p className="mt-1 text-xs leading-6 text-muted-foreground">
              Posisi setoran ber-tenor yang sedang berjalan, proyeksi imbal
              menurut tarif yang tersimpan saat setoran, dan kewajiban yang belum
              dibayar. Dana deposito belum dialokasikan ke pinjaman peminjam,
              jadi tidak dihitung sebagai &quot;Dana tersalurkan (pinjaman +
              gadai)&quot;.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">
            {data.baris.length} deposito tercatat
            {data.terpotong ? " (200 terbaru)" : ""}
          </span>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <Kartu
            judul="Deposito aktif"
            nilai={`${data.ringkasan.jumlahDepositoAktif} deposito`}
            catatan="sudah dikreditkan dan belum jatuh tempo"
            kelas="border-emerald-200 bg-emerald-50/50 text-emerald-800"
          />
          <Kartu
            judul="Pokok terkunci"
            nilai={formatRupiah(data.ringkasan.pokokTerkunci)}
            catatan="pokok deposito aktif sampai jatuh tempo"
            kelas="border-emerald-200 bg-emerald-50/50 text-emerald-800"
          />
          <Kartu
            judul="Proyeksi imbal aktif"
            nilai={formatRupiah(proyeksiAktif)}
            catatan="total hak imbal seluruh tenor untuk deposito berjalan; perkiraan, bukan jaminan"
            kelas="border-amber-200 bg-amber-50/60 text-amber-800"
          />
          <Kartu
            judul="Imbal sudah dibayar"
            nilai={formatRupiah(data.ringkasan.keuntunganDibayar)}
            catatan="akumulasi imbal yang sudah masuk dompet pendana"
          />
          <Kartu
            judul="Keuntungan tertunggak"
            nilai={formatRupiah(data.ringkasan.keuntunganTertunggak)}
            catatan="bagian yang sudah menjadi hak tetapi belum dibayar"
            kelas={
              data.ringkasan.keuntunganTertunggak > 0
                ? "border-amber-300 bg-amber-50 text-amber-900"
                : "border-border bg-card text-navy"
            }
          />
          <Kartu
            judul="Sisa kewajiban"
            nilai={formatRupiah(data.ringkasan.sisaKewajiban)}
            catatan="hak imbal deposito aktif yang belum jatuh tempo"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px] leading-5 text-slate-600">
          <span>
            Saldo kliring:{" "}
            <strong className="tabular-nums text-navy">
              {formatRupiah(kliring.saldo)}
            </strong>
          </span>
          <span>
            Dibayar dari kliring:{" "}
            <strong className="tabular-nums text-navy">
              {formatRupiah(kliring.dibayarDariKliring)}
            </strong>
          </span>
          <span>
            Subsidi platform:{" "}
            <strong className="tabular-nums text-navy">
              {formatRupiah(kliring.subsidi)}
            </strong>
          </span>
          {kliring.saldo < 0 && (
            <span className="inline-flex items-center gap-1 font-medium text-amber-800">
              <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
              Saldo kliring negatif: imbal sudah melampaui uang setoran.
            </span>
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h4 className="text-sm font-semibold text-navy">Daftar deposito</h4>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Proyeksi imbal = hak penuh selama tenor sesuai tarif yang tersimpan.
          Tertunggak = hak yang sudah lewat jadwal tetapi belum dibayar.
        </p>

        {data.baris.length === 0 ? (
          <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3 py-4 text-xs text-slate-600">
            Belum ada deposito ber-tenor yang tercatat.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Deposito</th>
                  <th className="py-2 pr-3 font-medium">Pendana</th>
                  <th className="py-2 pr-3 font-medium">Nominal</th>
                  <th className="py-2 pr-3 font-medium">Tenor / tarif</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Jatuh tempo</th>
                  <th className="py-2 pr-3 text-right font-medium">
                    Proyeksi imbal
                  </th>
                  <th className="py-2 pr-3 text-right font-medium">Dibayar</th>
                  <th className="py-2 pr-3 text-right font-medium">Sisa hak</th>
                  <th className="py-2 text-right font-medium">Tertunggak</th>
                </tr>
              </thead>
              <tbody>
                {data.baris.map((b) => {
                  const meta =
                    LABEL_TAHAP[b.tahap as keyof typeof LABEL_TAHAP] ?? {
                      label: b.tahap,
                      kelas: "border-slate-200 bg-slate-100 text-slate-700",
                    };
                  return (
                    <tr
                      key={b._id}
                      className="border-b border-slate-100 align-top last:border-b-0"
                    >
                      <td className="py-2.5 pr-3">
                        <p className="font-mono text-[11px] text-slate-500">
                          {b.nomorReferensi}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          {CARA_CAIR[b.caraCairKeuntungan]}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-navy">
                          {b.namaDana ?? "Tanpa nama"}
                        </p>
                        {b.emailDana !== null && (
                          <p className="mt-0.5 break-all text-[11px] text-muted-foreground">
                            {b.emailDana}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 font-semibold tabular-nums text-navy">
                        {formatRupiah(b.jumlah)}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-slate-600">
                        {b.tenorBulan} bulan
                        <br />
                        {b.tarifPersenPerSiklus}% / siklus 30 hari
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.kelas}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-slate-600">
                        {tanggal(b.jatuhTempo)}
                        <br />
                        <span className="text-[11px] text-muted-foreground">
                          mulai {tanggal(b.dikreditkanPada ?? b.jatuhTempo - b.tenorBulan * 30 * 24 * 60 * 60 * 1000)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-right font-semibold tabular-nums text-navy">
                        {formatRupiah(b.keuntunganPenuh)}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-right tabular-nums text-slate-600">
                        {formatRupiah(b.keuntunganDibayar)}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-right tabular-nums text-slate-600">
                        {formatRupiah(b.sisaHak)}
                      </td>
                      <td
                        className={`whitespace-nowrap py-2.5 text-right tabular-nums ${
                          b.tertunggak > 0
                            ? "font-semibold text-amber-800"
                            : "text-slate-600"
                        }`}
                      >
                        {formatRupiah(b.tertunggak)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
