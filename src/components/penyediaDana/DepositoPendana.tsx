/**
 * Panel "Deposito pendana & proyeksi imbal" di ruang penyedia dana.
 *
 * Kenapa ada: setoran ber-tenor dicatat mesin deposito (pokok dikunci, imbal
 * dihitung dari tarif tenor), sedangkan kartu "Dana tersalurkan (pinjaman +
 * gadai)" di ruang ini hanya menghitung pinjaman/gadai. Tanpa panel ini,
 * penyedia dana yang baru menyetor Rp2.000.000 melihat "Dana tersalurkan Rp0"
 * dan tidak pernah melihat proyeksi imbal setorannya setelah dialog ditutup.
 *
 * Batas yang dijaga:
 *  - angka proyeksi dihitung SERVER (`alokasiDana.depositoSaya`) dengan fungsi
 *    mesin deposito yang sama dengan pembayaran imbal, bukan dihitung ulang di
 *    peramban;
 *  - deposito TIDAK dihitung sebagai "dana tersalurkan ke peminjam"; itu
 *    definisi pinjaman/gadai, jadi panel ini berdiri terpisah dan menyebut
 *    batasnya;
 *  - proyeksi selalu berlabel "bukan jaminan".
 */
import { CalendarClock, Coins } from "lucide-react";

import { formatRupiah } from "@/lib/money";
import { tanggalRingkas } from "@/pages/penyedia-dana/format";

export type BarisDepositoPendana = {
  _id: string;
  nomorReferensi: string;
  jumlah: number;
  tenorBulan: number;
  tarifPersenPerSiklus: number;
  caraCairKeuntungan: "bulanan" | "akhir";
  dikreditkanPada: number | null;
  jatuhTempo: number;
  adalahDeposito: boolean;
  tahap: "menunggu" | "berjalan" | "selesai" | "ditolak" | null;
  berjalan: boolean;
  mulaiPada: number | null;
  sisaHari: number;
  proyeksiImbal: number;
  imbalDibayarkan: number;
  sisaImbal: number;
  imbalSeharusnya: number;
};

export type RingkasanDepositoPendana = {
  jumlahAktif: number;
  pokokBerjalan: number;
  proyeksiImbal: number;
  totalProyeksiImbal: number;
  totalDiterima: number;
  imbalDibayarkan: number;
  jatuhTempoTerdekat: number | null;
};

export type DataDepositoPendana = {
  sekarang: number;
  baris: BarisDepositoPendana[];
  ringkasan: RingkasanDepositoPendana;
};

const LABEL_TAHAP: Record<
  NonNullable<BarisDepositoPendana["tahap"]>,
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

const SATU_HARI_MS = 24 * 60 * 60 * 1000;

function labelCaraCair(cara: BarisDepositoPendana["caraCairKeuntungan"]): string {
  return cara === "bulanan"
    ? "imbal tiap siklus 30 hari, pokok di akhir"
    : "pokok + seluruh imbal di akhir";
}

function KartuAngka({
  judul,
  nilai,
  catatan,
  kelas,
}: {
  judul: string;
  nilai: string;
  catatan: string;
  kelas: string;
}) {
  return (
    <div className={`rounded-lg border px-3 py-2 ${kelas}`}>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.14em]">
        {judul}
      </dt>
      <dd className="mt-1 text-lg font-semibold leading-tight tabular-nums">
        {nilai}
      </dd>
      <p className="mt-0.5 text-[11px] leading-5 text-slate-600">{catatan}</p>
    </div>
  );
}

/**
 * Murni presentasional supaya bisa dirender & diuji tanpa Convex.
 * `data === undefined` berarti masih dimuat; panel tidak dirender agar tidak
 * ada lompatan tata letak di akun yang memang tidak punya deposito.
 */
export function DepositoPendana({
  data,
}: {
  data: DataDepositoPendana | undefined;
}) {
  if (data === undefined || data.baris.length === 0) return null;
  const r = data.ringkasan;
  const sisaHariTerdekat =
    r.jatuhTempoTerdekat === null
      ? null
      : Math.max(
          0,
          Math.ceil((r.jatuhTempoTerdekat - data.sekarang) / SATU_HARI_MS),
        );

  return (
    <section
      id="deposito"
      aria-labelledby="judul-deposito-pendana"
      className="animate-masuk mt-5 scroll-mt-20 rounded-lg border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-2">
        <h2
          id="judul-deposito-pendana"
          className="flex items-center gap-2 text-sm font-semibold text-navy"
        >
          <Coins className="size-4 text-emerald-700" aria-hidden="true" />
          Deposito &amp; proyeksi imbal
        </h2>
        <p className="text-xs text-muted-foreground">
          {r.jumlahAktif} deposito berjalan
          {r.pokokBerjalan > 0 ? ` · ${formatRupiah(r.pokokBerjalan)} ditempatkan` : ""}
        </p>
      </div>

      {r.jumlahAktif === 0 ? (
        <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
          Belum ada deposito yang sedang berjalan. Setoran yang masih menunggu
          verifikasi atau sudah selesai tetap tampil di daftar bawah.
        </p>
      ) : (
        <dl className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <KartuAngka
            judul="Pokok deposito berjalan"
            nilai={formatRupiah(r.pokokBerjalan)}
            catatan="dana yang sedang dikunci sampai jatuh tempo"
            kelas="border-emerald-200 bg-emerald-50/50 text-emerald-800"
          />
          <KartuAngka
            judul="Proyeksi imbal"
            nilai={formatRupiah(r.proyeksiImbal)}
            catatan="sisa hak imbal yang belum dibayar; perkiraan, bukan jaminan"
            kelas="border-amber-200 bg-amber-50/60 text-amber-800"
          />
          <KartuAngka
            judul="Jatuh tempo terdekat"
            nilai={
              r.jatuhTempoTerdekat === null
                ? "-"
                : tanggalRingkas(r.jatuhTempoTerdekat)
            }
            catatan={
              sisaHariTerdekat === null
                ? "belum ada jatuh tempo"
                : sisaHariTerdekat === 0
                  ? "jatuh tempo hari ini"
                  : `${sisaHariTerdekat} hari lagi`
            }
            kelas="border-slate-200 bg-white text-navy"
          />
          <KartuAngka
            judul="Total diterima saat jatuh tempo"
            nilai={formatRupiah(r.totalDiterima)}
            catatan="pokok + sisa imbal yang belum dibayar"
            kelas="border-slate-200 bg-white text-navy"
          />
        </dl>
      )}

      <ul className="mt-3 divide-y divide-slate-200 border-t border-slate-200">
        {data.baris.map((b) => {
          const meta =
            b.tahap === null
              ? null
              : (LABEL_TAHAP[b.tahap] ?? null);
          return (
            <li
              key={b._id}
              className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2.5 text-xs"
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] text-slate-500">
                    {b.nomorReferensi}
                  </span>
                  <span className="font-semibold tabular-nums text-navy">
                    {formatRupiah(b.jumlah)}
                  </span>
                </p>
                <p className="mt-0.5 text-[11px] leading-5 text-slate-600">
                  Tenor {b.tenorBulan} bulan · tarif {b.tarifPersenPerSiklus}% per
                  siklus 30 hari · {labelCaraCair(b.caraCairKeuntungan)}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-5 text-slate-600">
                  <CalendarClock className="size-3 shrink-0" aria-hidden="true" />
                  {b.mulaiPada !== null && (
                    <span>Mulai {tanggalRingkas(b.mulaiPada)}</span>
                  )}
                  <span>
                    Jatuh tempo {tanggalRingkas(b.jatuhTempo)}
                    {b.berjalan && b.sisaHari > 0
                      ? ` (${b.sisaHari} hari lagi)`
                      : ""}
                  </span>
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                {meta !== null && (
                  <span
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.kelas}`}
                  >
                    {meta.label}
                  </span>
                )}
                <span className="text-[11px] leading-5 text-slate-600">
                  Proyeksi imbal{" "}
                  <strong className="tabular-nums text-navy">
                    {formatRupiah(b.proyeksiImbal)}
                  </strong>
                </span>
                {b.imbalDibayarkan > 0 && (
                  <span className="text-[11px] leading-5 text-slate-600">
                    Sudah dibayar{" "}
                    <strong className="tabular-nums text-emerald-800">
                      {formatRupiah(b.imbalDibayarkan)}
                    </strong>
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <p className="mt-2 max-w-3xl text-xs leading-5 text-muted-foreground">
        Proyeksi imbal memakai tarif tenor yang tersimpan saat setoran dan
        mengikuti jadwal mesin deposito. Angka ini proyeksi, bukan jaminan.
        Deposito berjalan dihitung terpisah dari &quot;Dana tersalurkan (pinjaman
        + gadai)&quot; karena dananya belum dialokasikan ke pinjaman peminjam.
      </p>
    </section>
  );
}
