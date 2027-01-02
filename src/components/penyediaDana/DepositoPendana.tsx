/**
 * Panel "Deposito pendana & proyeksi imbal" di ruang penyedia dana.
 *
 * Kenapa ada: setoran ber-tenor dicatat mesin deposito (pokok dikunci, imbal
 * dihitung dari tarif tenor dan hari alokasi), sedangkan ringkasan pinjaman di
 * ruang ini hanya menghitung pinjaman/gadai. Tanpa panel ini, penyedia dana
 * yang baru menyetor Rp2.000.000 tidak melihat pokok, hari alokasi, dan
 * proyeksi imbal setorannya setelah dialog ditutup.
 *
 * Batas yang dijaga:
 *  - angka proyeksi dihitung SERVER (`alokasiDana.depositoSaya`) dengan fungsi
 *    mesin deposito yang sama dengan pembayaran imbal, bukan dihitung ulang di
 *    peramban;
 *  - "Uang masuk dari pendana" adalah SEMUA setoran terverifikasi yang sudah
 *    masuk, termasuk setoran lama tanpa tenor; deposito berjalan adalah pokok
 *    yang terkunci sampai jatuh tempo dan belum dialokasikan ke pinjaman
 *    peminjam;
 *  - hari alokasi tiap setoran ditampilkan apa adanya dari server (tanggal
 *    yang ditetapkan admin, atau waktu kredit bila belum diatur) dan menjadi
 *    dasar jatuh tempo: hari alokasi + tenor x 30 hari;
 *  - jadwal imbal dihitung mesin deposito yang sama dengan pembayaran, jadi
 *    tanggal cair, nominal per baris, dan status "Sudah dibayar" tidak bisa
 *    berbeda dari yang benar-benar dibayarkan;
 *  - proyeksi selalu berlabel "bukan jaminan".
 */
import { CalendarClock, Coins } from "lucide-react";

import { formatRupiah } from "@/lib/money";
import { tanggalRingkas } from "@/pages/penyedia-dana/format";

/**
 * Satu baris jadwal imbal dari mesin deposito (`alokasiDana.depositoSaya`).
 *
 * `tanggal` adalah saat hak itu cair: 30 hari sejak hari alokasi untuk baris
 * `siklus`, dan jatuh tempo untuk baris `pelunasan`. `kumulatif` dipakai untuk menentukan
 * status sudah dibayar terhadap total `imbalDibayarkan` setoran.
 */
export type BarisJadwalImbal = {
  /** Urutan pembayaran pada jadwal, mulai 1. */
  ke: number;
  /** "siklus" = pencairan tiap 30 hari sejak alokasi; "pelunasan" = sisa hak saat jatuh tempo. */
  jenis: "siklus" | "pelunasan";
  /** Nomor siklus 1..tenor; null untuk baris pelunasan. */
  siklus: number | null;
  tanggal: number;
  /** Nominal yang dibayarkan pada baris ini (bukan kumulatif). */
  jumlah: number;
  /** Total kumulatif sampai baris ini. */
  kumulatif: number;
  /** true bila porsi siklus pertama dihitung proporsional (< 30 hari). */
  parsial: boolean;
};

export type BarisDepositoPendana = {
  _id: string;
  nomorReferensi: string;
  jumlah: number;
  tenorBulan: number | null;
  tarifPersenPerSiklus: number | null;
  modeTenor?: "tetap" | "ikuti_pinjaman";
  menungguPenyaluran?: boolean;
  caraCairKeuntungan: "bulanan" | "akhir";
  dikreditkanPada: number | null;
  jatuhTempo: number | null;
  adalahDeposito: boolean;
  tahap: "menunggu" | "berjalan" | "selesai" | "ditolak" | null;
  berjalan: boolean;
  /** Hari alokasi yang ditetapkan admin; null = memakai tanggal kredit. */
  tanggalAlokasi: number | null;
  /** Tanggal mulai berjalan yang dipakai server: hari alokasi bila ada. */
  mulaiPada: number | null;
  sisaHari: number;
  proyeksiImbal: number;
  imbalDibayarkan: number;
  sisaImbal: number;
  imbalSeharusnya: number;
  /** Jadwal pencairan imbal per tanggal siklus + pelunasan jatuh tempo. */
  jadwalImbal: BarisJadwalImbal[];
};

export type RingkasanDepositoPendana = {
  /** Semua setoran terverifikasi yang sudah masuk, termasuk tanpa tenor. */
  totalUangMasuk: number;
  /** Bagian uang masuk yang berupa deposito ber-tenor. */
  totalUangMasukDeposito: number;
  /** Banyak setoran ber-tenor yang sudah terverifikasi. */
  jumlahUangMasukDeposito: number;
  /** Setoran lama (tanpa tenor) yang sudah terverifikasi. */
  totalUangMasukNonDeposito: number;
  jumlahUangMasukNonDeposito: number;
  jumlahUangMasuk: number;
  /** Setoran yang sudah diklaim tetapi belum dicocokkan admin. */
  setoranMenunggu: number;
  nominalMenunggu: number;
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

/** Label satu baris jadwal: "Siklus ke-N" untuk siklus, "Pelunasan" untuk sisanya. */
function labelJadwalImbal(jadwal: BarisJadwalImbal): string {
  if (jadwal.jenis === "pelunasan") return "Pelunasan";
  return `Siklus ke-${jadwal.siklus ?? jadwal.ke}`;
}

/**
 * Status satu baris jadwal terhadap uang yang sudah dibayarkan.
 *
 * `imbalDibayarkan >= kumulatif` berarti kewajiban sampai baris itu sudah
 * lunas; selain itu baris yang tanggalnya sudah lewat disebut "Saat jatuh
 * tempo" (menunggu pencairan) dan sisanya "Akan datang".
 */
function statusJadwalImbal(
  baris: BarisDepositoPendana,
  jadwal: BarisJadwalImbal,
  sekarang: number,
): { label: string; kelas: string } {
  if (baris.imbalDibayarkan >= jadwal.kumulatif) {
    return {
      label: "Sudah dibayar",
      kelas: "border-success-border bg-success-soft text-success-foreground",
    };
  }
  if (jadwal.tanggal <= sekarang) {
    return {
      label: "Saat jatuh tempo",
      kelas: "border-amber-200 bg-amber-50 text-amber-900",
    };
  }
  return {
    label: "Akan datang",
    kelas: "border-slate-200 bg-slate-50 text-slate-600",
  };
}

/**
 * Jadwal hanya ditampilkan untuk deposito ber-tenor yang sudah berjalan atau
 * selesai. Setoran non-tenor tidak punya kewajiban imbal; setoran yang ditolak
 * tidak boleh terlihat seperti deposito aktif; setoran yang masih menunggu
 * verifikasi belum mulai berjalan.
 */
function tampilkanJadwalImbal(
  baris: BarisDepositoPendana,
  jadwal: readonly BarisJadwalImbal[],
): boolean {
  return (
    baris.adalahDeposito &&
    baris.tahap !== "ditolak" &&
    (baris.tahap === "berjalan" || baris.tahap === "selesai") &&
    jadwal.length > 0
  );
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
      <dt className="text-xs font-semibold uppercase tracking-[0.14em]">
        {judul}
      </dt>
      <dd className="mt-1 text-lg font-semibold leading-tight tabular-nums">
        {nilai}
      </dd>
      <p className="mt-0.5 text-xs leading-5 text-slate-600">{catatan}</p>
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
  const catatanUangMasuk =
    r.jumlahUangMasuk === 0
      ? "belum ada setoran terverifikasi yang masuk"
      : `${r.jumlahUangMasuk} setoran terverifikasi sudah masuk${
          r.totalUangMasukDeposito > 0
            ? `; ${formatRupiah(r.totalUangMasukDeposito)} di antaranya deposito ber-tenor`
            : ""
        }${
          r.totalUangMasukNonDeposito > 0
            ? `; ${formatRupiah(r.totalUangMasukNonDeposito)} setoran lama tanpa tenor`
            : ""
        }`;
  // Imbal berikutnya yang belum dibayar, diambil dari jadwal mesin deposito
  // (bukan dihitung ulang di peramban). Hanya deposito yang sedang berjalan.
  const jadwalBerikutnya = data.baris
    .filter((b) => b.berjalan)
    .flatMap((b) =>
      (b.jadwalImbal ?? [])
        .filter((j) => j.kumulatif > b.imbalDibayarkan)
        .map((j) => ({ ...j, nomorReferensi: b.nomorReferensi })),
    )
    .sort((a, b) => a.tanggal - b.tanggal)[0];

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

      <dl className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <KartuAngka
          judul="Uang masuk dari pendana"
          nilai={formatRupiah(r.totalUangMasuk)}
          catatan={catatanUangMasuk}
          kelas="border-emerald-200 bg-emerald-50/50 text-emerald-800 sm:col-span-2 lg:col-span-4"
        />
        {r.jumlahAktif > 0 && (
          <>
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
          </>
        )}
      </dl>

      {jadwalBerikutnya !== undefined && (
        <p
          className={`mt-3 rounded-lg border px-3 py-2 text-xs leading-5 ${
            jadwalBerikutnya.tanggal <= data.sekarang
              ? "border-amber-200 bg-amber-50/70 text-amber-950"
              : "border-emerald-200 bg-emerald-50/50 text-emerald-950"
          }`}
        >
          {jadwalBerikutnya.tanggal <= data.sekarang
            ? `Imbal ${formatRupiah(jadwalBerikutnya.jumlah)} untuk ${jadwalBerikutnya.nomorReferensi} sudah jatuh tempo dan menunggu pembayaran admin.`
            : `Imbal berikutnya cair ${tanggalRingkas(jadwalBerikutnya.tanggal)} sebesar ${formatRupiah(jadwalBerikutnya.jumlah)} untuk ${jadwalBerikutnya.nomorReferensi}.`}{" "}
          Angka ini proyeksi, bukan jaminan.
        </p>
      )}

      {r.jumlahAktif === 0 && (
        <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
          Belum ada deposito yang sedang berjalan. Setoran yang masih menunggu
          verifikasi atau sudah selesai tetap tampil di daftar bawah.
        </p>
      )}

      {r.setoranMenunggu > 0 && (
        <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs leading-5 text-amber-950">
          {r.setoranMenunggu} setoran menunggu verifikasi (
          {formatRupiah(r.nominalMenunggu)}) belum dihitung sebagai uang masuk
          sampai admin mencocokkan mutasi.
        </p>
      )}

      <ul className="mt-3 divide-y divide-slate-200 border-t border-slate-200">
        {data.baris.map((b) => {
          const meta =
            b.tahap === null
              ? null
              : (LABEL_TAHAP[b.tahap] ?? null);
          // Hari alokasi diutamakan dari tanggal yang ditetapkan admin; bila
          // belum diatur, server mengisi `mulaiPada` dari waktu kredit.
          const hariAlokasi = b.tanggalAlokasi ?? b.mulaiPada;
          // Data warisan atau server lama bisa belum membawa jadwal; jangan
          // sampai panel gagal hanya karena field baru belum ada.
          const jadwalImbal = b.jadwalImbal ?? [];
          const tampilJadwal = tampilkanJadwalImbal(b, jadwalImbal);
          return (
            <li
              key={b._id}
              className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2.5 text-xs"
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-slate-500">
                    {b.nomorReferensi}
                  </span>
                  <span className="font-semibold tabular-nums text-navy">
                    {formatRupiah(b.jumlah)}
                  </span>
                </p>
                <p className="mt-0.5 text-xs leading-5 text-slate-600">
                  {b.tenorBulan === null
                    ? "Menunggu penyaluran · tenor mengikuti pinjaman"
                    : `Tenor ${b.tenorBulan} bulan · tarif ${b.tarifPersenPerSiklus ?? 0}% per siklus 30 hari`}{" "}
                  · {labelCaraCair(b.caraCairKeuntungan)}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-5 text-slate-600">
                  <CalendarClock className="size-3 shrink-0" aria-hidden="true" />
                  {hariAlokasi !== null && (
                    <span>Hari alokasi {tanggalRingkas(hariAlokasi)}</span>
                  )}
                  <span>
                    {b.jatuhTempo === null
                      ? "Menunggu penyaluran"
                      : `Jatuh tempo ${tanggalRingkas(b.jatuhTempo)}`}
                    {b.jatuhTempo !== null && b.berjalan && b.sisaHari > 0
                      ? ` (${b.sisaHari} hari lagi)`
                      : ""}
                  </span>
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                {meta !== null && (
                  <span
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${meta.kelas}`}
                  >
                    {meta.label}
                  </span>
                )}
                <span className="text-xs leading-5 text-slate-600">
                  Proyeksi imbal{" "}
                  <strong className="tabular-nums text-navy">
                    {formatRupiah(b.proyeksiImbal)}
                  </strong>
                </span>
                {b.imbalDibayarkan > 0 && (
                  <span className="text-xs leading-5 text-slate-600">
                    Sudah dibayar{" "}
                    <strong className="tabular-nums text-emerald-800">
                      {formatRupiah(b.imbalDibayarkan)}
                    </strong>
                  </span>
                )}
              </div>
              {tampilJadwal && (
                <div className="basis-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-600">
                    Jadwal imbal
                  </p>
                  <ol className="mt-1.5 divide-y divide-slate-200 border-t border-slate-200">
                    {jadwalImbal.map((j) => {
                      const status = statusJadwalImbal(b, j, data.sekarang);
                      return (
                        <li
                          key={j.ke}
                          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5 text-xs"
                        >
                          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="tabular-nums text-slate-600">
                              {tanggalRingkas(j.tanggal)}
                            </span>
                            <span className="font-medium text-navy">
                              {labelJadwalImbal(j)}
                            </span>
                            {j.parsial && (
                              <span className="rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-900">
                                sebagian
                              </span>
                            )}
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            <span className="font-semibold tabular-nums text-navy">
                              {formatRupiah(j.jumlah)}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${status.kelas}`}
                            >
                              {status.label}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <p className="mt-2 max-w-3xl text-xs leading-5 text-muted-foreground">
        Proyeksi imbal memakai tarif tenor yang tersimpan saat setoran dan
        mengikuti jadwal mesin deposito. Jadwal pencairan imbal menampilkan
        tanggal cair tiap siklus dan pelunasan saat jatuh tempo; status
        "Sudah dibayar" mengikuti imbal yang sudah tercatat dibayarkan. Angka
        ini proyeksi, bukan jaminan. Hari alokasi adalah tanggal mulai
        berjalan yang ditetapkan admin; jatuh tempo dihitung dari hari alokasi
        ditambah tenor × 30 hari. Deposito berjalan adalah pokok yang terkunci
        sampai jatuh tempo dan belum dialokasikan ke pinjaman peminjam.
        Deposito pendana PINDAI adalah penempatan dana berjangka, bukan deposito
        perbankan dan tidak dijamin LPS.
      </p>
    </section>
  );
}
