/**
 * Panel admin "Deposito Pendana" - posisi deposito berjalan + proyeksi imbal.
 *
 * Kenapa ada: mesin deposito menyimpan pokok terkunci dan kewajiban imbal
 * (`depositoAdmin.daftarDeposito` / `kesehatanKliring`), tetapi sebelumnya
 * tidak ada layar admin di website yang menampilkannya. Pemilik hanya bisa
 * melihat setoran lewat antrean pencocokan; setelah dikreditkan, deposito
 * berjalan dan proyeksi imbalnya tidak terlihat lagi.
 *
 * Tiga hal yang diurus layar ini di luar ringkasan angka:
 *  - "Uang masuk dari pendana": seluruh setoran terverifikasi, dipecah menjadi
 *    deposito ber-tenor dan setoran lama tanpa tenor. Setoran tanpa tenor tidak
 *    muncul sebagai deposito; tanpa rincian ini, uang yang sudah masuk tetapi
 *    bukan deposito hilang dari pandangan pemilik.
 *  - "Jadwal imbal": tanggal dan nominal pencairan tiap siklus (30 hari sejak hari alokasi)
 *    serta pelunasan saat jatuh tempo, dengan status Lunas, Lewat, atau Akan
 *    datang. Jadwal dihitung server dari mesin yang sama dengan pembayaran;
 *    panel hanya menampilkan, tidak menghitung ulang nominal.
 *  - "Hari alokasi": tanggal deposito mulai berjalan. Jatuh tempo dihitung
 *    server dari hari alokasi + tenor x 30 hari, jadi admin bisa mengoreksi
 *    tanggal mulai tanpa menghitung ulang kewajiban di peramban. Hari alokasi
 *    adalah tanggal yang DITETAPKAN pemilik, bukan tanggal pencatatan, jadi
 *    boleh lebih awal dari tanggal transfer. Batasnya hanya tidak melewati
 *    hari ini dan tidak sebelum 1 Januari 2020 (dua-duanya ditegakkan server).
 *
 * Semua angka dihitung server dari fungsi `depositoMesin` yang sama dengan
 * pembayaran imbal; panel ini tidak menghitung ulang proyeksi sendiri.
 */
import { useMutation, useQuery } from "convex/react";
import { Coins, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  BATAS_BAWAH_HARI_ALOKASI,
  pesanHariAlokasiTidakValid,
  type BarisJadwalImbal,
} from "@/lib/depositoPendana";
import { formatRupiah } from "@/lib/money";
import {
  formatTanggalWIB,
  msKeTanggalInput,
  tanggalKeMsWIB,
} from "@/lib/waktu";

/** Panjang satu siklus tenor, sama dengan `depositoMesin.HARI_PER_SIKLUS`. */
const HARI_PER_SIKLUS = 30;
const SEHARI_MS = 24 * 60 * 60 * 1000;

/** Nilai `min` input tanggal: 1 Januari 2020 WIB dari batas bersama. */
const BATAS_BAWAH_INPUT = msKeTanggalInput(BATAS_BAWAH_HARI_ALOKASI);

/** Tanggal pendek bahasa Indonesia menurut kalender WIB. */
function tanggal(ms: number): string {
  return formatTanggalWIB(ms, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * Jatuh tempo baru dari hari alokasi + tenor x 30 hari, mengikuti rumus
 * server (`depositoMesin.jatuhTempoDeposit`). Dipakai untuk pratinjau dan
 * konfirmasi sebelum menyimpan; angka final tetap dari hasil mutation.
 */
export function jatuhTempoDariHariAlokasi(
  tanggalAlokasiMs: number,
  tenorBulan: number,
): number | null {
  if (
    !Number.isSafeInteger(tanggalAlokasiMs) ||
    tanggalAlokasiMs <= 0 ||
    !Number.isSafeInteger(tenorBulan) ||
    tenorBulan <= 0
  ) {
    return null;
  }
  return tanggalAlokasiMs + tenorBulan * HARI_PER_SIKLUS * SEHARI_MS;
}

/**
 * Kalimat konfirmasi inline sebelum hari alokasi yang berubah disimpan.
 * `null` bila tanggal baru atau tenor belum sah.
 */
export function teksKonfirmasiHariAlokasi(
  mulaiPadaMs: number,
  tanggalBaruMs: number | null,
  tenorBulan: number,
): string | null {
  if (tanggalBaruMs === null) return null;
  const jatuhTempo = jatuhTempoDariHariAlokasi(tanggalBaruMs, tenorBulan);
  if (jatuhTempo === null) return null;
  return (
    `Hari alokasi lama ${tanggal(mulaiPadaMs)} → ${tanggal(tanggalBaruMs)}, ` +
    `jatuh tempo baru ${tanggal(jatuhTempo)} (tenor ${tenorBulan} x 30 hari).`
  );
}

export type HasilAturHariAlokasi = {
  jatuhTempo?: number | null;
  siklusBerlaku?: number | null;
  seharusnyaDibayar?: number | null;
  sudahDibayar?: number | null;
  tertunggak?: number | null;
};

/**
 * Pesan toast setelah mutation berhasil. Jatuh tempo baru selalu disebut;
 * bila `tertunggak > 0`, sebutkan jumlah siklus yang sudah berjalan dan
 * imbal yang langsung tertunggak; admin membayarnya manual lewat tombol
 * "Bayar imbal".
 * `seharusnyaDibayar > 0` dengan `tertunggak === 0` tidak memicu warning.
 */
export function pesanHasilHariAlokasi(
  nomorReferensi: string,
  hasil: HasilAturHariAlokasi | null | undefined,
): { nada: "sukses" | "peringatan"; pesan: string } {
  const jatuhTempoBaru =
    typeof hasil?.jatuhTempo === "number" ? tanggal(hasil.jatuhTempo) : null;
  const dasar =
    jatuhTempoBaru === null
      ? `Hari alokasi ${nomorReferensi} disimpan.`
      : `Hari alokasi ${nomorReferensi} disimpan. Jatuh tempo baru: ${jatuhTempoBaru}.`;
  const tertunggak =
    typeof hasil?.tertunggak === "number" &&
    Number.isSafeInteger(hasil.tertunggak) &&
    hasil.tertunggak > 0
      ? hasil.tertunggak
      : 0;
  if (tertunggak === 0) {
    return { nada: "sukses", pesan: dasar };
  }
  const siklusBerlaku =
    typeof hasil?.siklusBerlaku === "number" &&
    Number.isSafeInteger(hasil.siklusBerlaku) &&
    hasil.siklusBerlaku >= 0
      ? hasil.siklusBerlaku
      : 0;
  return {
    nada: "peringatan",
    pesan:
      `${dasar} ${siklusBerlaku} siklus sudah berjalan; imbal tertunggak ` +
      `${formatRupiah(tertunggak)} dapat dibayar manual lewat tombol ` +
      `"Bayar imbal".`,
  };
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

/** Status tampilan satu baris jadwal imbal, bukan status pembayaran resmi. */
export type StatusJadwalImbal = "lunas" | "lewat" | "akan-datang";

/**
 * Status satu baris jadwal imbal untuk admin.
 *
 * Aturannya sengaja sederhana dan tidak menghitung ulang nominal:
 *  - "lunas" bila imbal yang sudah dibayar (`keuntunganDibayar`) sudah
 *    mencapai kumulatif baris jadwal;
 *  - "lewat" bila tanggal baris sudah lewat (`tanggal <= sekarang`) atau
 *    server sudah menghitungnya sebagai hak yang seharusnya dibayar
 *    (`keuntunganSeharusnya >= kumulatif`), tetapi belum lunas;
 *  - "akan-datang" bila belum jatuh tempo.
 *
 * `keuntunganSeharusnya` dipakai sebagai penguat karena server menurunkannya
 * dari baris jadwal yang sama, jadi status tetap selaras dengan angka
 * tertunggak ketika jam peramban bergeser.
 */
function statusJadwalImbal(
  baris: { keuntunganDibayar: number; keuntunganSeharusnya: number },
  jadwal: Pick<BarisJadwalImbal, "tanggal" | "kumulatif">,
  sekarang: number,
): StatusJadwalImbal {
  if (baris.keuntunganDibayar >= jadwal.kumulatif) return "lunas";
  const sudahJatuhTempo =
    jadwal.tanggal <= sekarang ||
    baris.keuntunganSeharusnya >= jadwal.kumulatif;
  if (sudahJatuhTempo) return "lewat";
  return "akan-datang";
}

/** Label jenis satu baris jadwal: "Siklus N" atau "Pelunasan". */
function labelBarisJadwal(
  jadwal: Pick<BarisJadwalImbal, "jenis" | "siklus" | "ke" | "parsial">,
): string {
  if (jadwal.jenis === "pelunasan") return "Pelunasan";
  const nomor = jadwal.siklus ?? jadwal.ke;
  return jadwal.parsial ? `Siklus ${nomor} (sebagian)` : `Siklus ${nomor}`;
}

const LABEL_STATUS_JADWAL: Record<
  StatusJadwalImbal,
  { label: string; kelas: string }
> = {
  lunas: {
    label: "Lunas",
    kelas: "border-success-border bg-success-soft text-success-foreground",
  },
  lewat: {
    label: "Lewat",
    kelas: "border-amber-300 bg-amber-50 text-amber-900",
  },
  "akan-datang": {
    label: "Akan datang",
    kelas: "border-slate-200 bg-slate-50 text-slate-600",
  },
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
      <p className="text-xs font-semibold uppercase tracking-[0.14em]">
        {judul}
      </p>
      <p className="mt-1 text-lg font-semibold leading-tight tabular-nums">
        {nilai}
      </p>
      <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
        {catatan}
      </p>
    </div>
  );
}

/**
 * Jadwal imbal satu deposito untuk kolom tabel admin.
 *
 * Nominal dan tanggal selalu dari `jadwalImbal` server; komponen ini hanya
 * memilih label dan status tampilan. Daftar kosong (mis. setoran ditolak)
 * ditulis sebagai keterangan, bukan baris palsu.
 */
function DaftarJadwalImbal({
  nomorReferensi,
  jadwal,
  keuntunganDibayar,
  keuntunganSeharusnya,
  sekarang,
}: {
  nomorReferensi: string;
  jadwal: BarisJadwalImbal[];
  keuntunganDibayar: number;
  keuntunganSeharusnya: number;
  sekarang: number;
}) {
  if (jadwal.length === 0) {
    return (
      <p className="text-xs leading-5 text-muted-foreground">
        Tidak ada jadwal imbal.
      </p>
    );
  }
  return (
    <ol
      aria-label={`Jadwal imbal ${nomorReferensi}`}
      className="min-w-[19rem] space-y-1.5"
    >
      {jadwal.map((j) => {
        const status = statusJadwalImbal(
          { keuntunganDibayar, keuntunganSeharusnya },
          j,
          sekarang,
        );
        const tampilan = LABEL_STATUS_JADWAL[status];
        return (
          <li
            key={j.ke}
            className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-5"
          >
            <span className="whitespace-nowrap tabular-nums text-slate-600">
              {tanggal(j.tanggal)}
            </span>
            <span className="font-medium text-navy">
              {labelBarisJadwal(j)}
            </span>
            <span className="ml-auto whitespace-nowrap font-semibold tabular-nums text-emerald-800">
              {formatRupiah(j.jumlah)}
            </span>
            <span
              className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-xs font-medium leading-4 ${tampilan.kelas}`}
            >
              {tampilan.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function DepositoPendanaPanel() {
  const data = useQuery(api.depositoAdmin.daftarDeposito, {});
  const kliring = useQuery(api.depositoAdmin.kesehatanKliring, {});
  const aturHariAlokasi = useMutation(api.depositoAdmin.aturHariAlokasi);
  const bayarImbal = useMutation(api.depositoAdmin.bayarImbalDeposit);

  // Draf per baris: kunci `_id` deposit -> tanggal `YYYY-MM-DD` yang belum
  // disimpan. Baris yang tidak punya draf membaca `mulaiPada` dari server.
  const [drafAlokasi, setDrafAlokasi] = useState<Record<string, string>>({});
  const [menyimpanAlokasi, setMenyimpanAlokasi] = useState<string | null>(null);
  const [membayarImbal, setMembayarImbal] = useState<string | null>(null);
  // Baris yang sedang menunggu konfirmasi inline karena tanggalnya berubah.
  const [konfirmasiAlokasi, setKonfirmasiAlokasi] = useState<string | null>(
    null,
  );
  // Jam acuan dikunci saat panel dipasang: batas atas input tanggal dan
  // validasi "tidak melewati hari ini" memakai acuan yang sama, dan render
  // tetap murni (tidak memanggil jam sistem berulang kali).
  const [sekarang] = useState(() => Date.now());

  async function bayarImbalBaris(baris: { _id: string; nomorReferensi: string }) {
    setMembayarImbal(baris._id);
    try {
      const hasil = await bayarImbal({
        depositId: baris._id as Id<"deposits">,
      });
      if (hasil.dibayar > 0) {
        toast.success(
          `Imbal ${formatRupiah(hasil.dibayar)} dibayar untuk ${baris.nomorReferensi}.`,
        );
      } else {
        toast.info("Belum ada imbal yang jatuh tempo untuk dibayar.");
      }
    } catch (galat) {
      toast.error(
        galat instanceof Error ? galat.message : "Gagal membayar imbal.",
      );
    } finally {
      setMembayarImbal(null);
    }
  }

  async function simpanHariAlokasi(baris: {
    _id: string;
    nomorReferensi: string;
    mulaiPada: number;
  }) {
    const nilai = drafAlokasi[baris._id] ?? msKeTanggalInput(baris.mulaiPada);
    const ms = tanggalKeMsWIB(nilai);
    if (ms === null) {
      toast.error("Pilih hari alokasi terlebih dahulu.");
      return;
    }
    const pesanValidasi = pesanHariAlokasiTidakValid(ms, sekarang);
    if (pesanValidasi !== null) {
      toast.error(pesanValidasi);
      return;
    }
    const berubah = msKeTanggalInput(baris.mulaiPada) !== nilai;
    // Tanggal yang berbeda harus dikonfirmasi lebih dulu; tanggal yang sama
    // langsung disimpan seperti sebelumnya.
    if (berubah && konfirmasiAlokasi !== baris._id) {
      setKonfirmasiAlokasi(baris._id);
      return;
    }
    setMenyimpanAlokasi(baris._id);
    try {
      const hasil = await aturHariAlokasi({
        depositId: baris._id as Id<"deposits">,
        tanggalAlokasi: ms,
      });
      const kabar = pesanHasilHariAlokasi(baris.nomorReferensi, hasil);
      if (kabar.nada === "peringatan") toast.warning(kabar.pesan);
      else toast.success(kabar.pesan);
      // Draf dihapus supaya input kembali membaca `mulaiPada` terbaru dari
      // server. Bila server menolak, draf tetap ada agar admin bisa koreksi.
      setDrafAlokasi((lama) => {
        const baru = { ...lama };
        delete baru[baris._id];
        return baru;
      });
      setKonfirmasiAlokasi(null);
    } catch (galat) {
      setKonfirmasiAlokasi(null);
      toast.error(
        galat instanceof Error ? galat.message : "Hari alokasi gagal disimpan.",
      );
    } finally {
      setMenyimpanAlokasi(null);
    }
  }

  if (data === undefined || kliring === undefined) {
    return (
      <div className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground sm:p-6">
        Memuat posisi deposito pendana...
      </div>
    );
  }

  const aktif = data.baris.filter((b) => b.berjalan);
  const proyeksiAktif = aktif.reduce((n, b) => n + b.keuntunganPenuh, 0);
  const hariIni = msKeTanggalInput(sekarang);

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
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600">
            {data.baris.length} deposito tercatat
            {data.terpotong ? " (200 terbaru)" : ""}
          </span>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {/*
            Total uang masuk tetap satu angka dari server; rincian di bawahnya
            memisahkan deposito ber-tenor dari setoran lama tanpa tenor supaya
            admin tidak mengira semua uang masuk punya kewajiban imbal.
          */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-3.5 py-3 text-emerald-800 sm:col-span-2 lg:col-span-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
              <p className="text-xs font-semibold uppercase tracking-[0.14em]">
                Uang masuk dari pendana
              </p>
              <p className="text-lg font-semibold leading-tight tabular-nums">
                {formatRupiah(data.ringkasan.totalUangMasuk)}
              </p>
            </div>
            <p className="mt-0.5 text-xs leading-5 text-emerald-900">
              {data.ringkasan.jumlahUangMasuk} setoran terverifikasi, termasuk
              setoran tanpa tenor
            </p>
            <dl className="mt-2 grid gap-1.5 border-t border-emerald-200/80 pt-2 sm:grid-cols-2 sm:gap-x-4">
              <div>
                <dt className="text-xs font-medium text-emerald-900">
                  Deposito ber-tenor
                </dt>
                <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-xs leading-5 text-emerald-900">
                  <span className="font-semibold tabular-nums">
                    {formatRupiah(data.ringkasan.totalUangMasukDeposito)}
                  </span>
                  <span className="text-slate-600">
                    {data.ringkasan.jumlahUangMasukDeposito} setoran
                  </span>
                </dd>
              </div>
              <div className="sm:border-l sm:border-emerald-200/80 sm:pl-4">
                <dt className="text-xs font-medium text-emerald-900">
                  Setoran lama (tanpa tenor)
                </dt>
                <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-xs leading-5 text-emerald-900">
                  <span className="font-semibold tabular-nums">
                    {formatRupiah(data.ringkasan.totalUangMasukNonDeposito)}
                  </span>
                  <span className="text-slate-600">
                    {data.ringkasan.jumlahUangMasukNonDeposito} setoran
                  </span>
                </dd>
              </div>
            </dl>
          </div>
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

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs leading-5 text-slate-600">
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
          Hari alokasi adalah tanggal deposito mulai berjalan; jatuh tempo
          dihitung dari hari alokasi + tenor x 30 hari. Jadwal imbal memuat
          tanggal, label Siklus atau Pelunasan, nominal, dan status tiap baris:
          Lunas bila keuntungan yang sudah dibayar mencapai kumulatif baris,
          Lewat bila tanggalnya sudah lewat tetapi belum lunas, dan Akan datang
          bila belum jatuh tempo. Jadwal hanya untuk deposito ber-tenor;
          setoran lama tanpa tenor tidak punya kewajiban imbal. Tanda sebagian
          pada Siklus berarti porsi siklus pertama dihitung proporsional.
        </p>

        {data.baris.length === 0 ? (
          <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3 py-4 text-xs text-slate-600">
            Belum ada deposito ber-tenor yang tercatat.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[1500px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-[0.08em] text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Deposito</th>
                  <th className="py-2 pr-3 font-medium">Pendana</th>
                  <th className="py-2 pr-3 font-medium">Nominal</th>
                  <th className="py-2 pr-3 font-medium">Tenor / tarif</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Hari alokasi</th>
                  <th className="py-2 pr-3 font-medium">Jatuh tempo</th>
                  <th className="py-2 pr-3 font-medium">Jadwal imbal</th>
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
                  // Server mengirim `mulaiPada` sebagai hari alokasi efektif
                  // (tanggalAlokasi, atau fallback ke tanggal kredit/transfer).
                  // Fallback di sini hanya menjaga baris lama tetap terbaca.
                  const mulai =
                    b.mulaiPada ??
                    b.tanggalAlokasi ??
                    b.dikreditkanPada ??
                    b.jatuhTempo;
                  // Aturan server: hanya deposito terverifikasi yang sudah
                  // dikreditkan dan belum pernah dibayar imbalnya yang boleh
                  // diubah hari alokasinya. Kunci di UI supaya admin tidak
                  // menabrak galat yang sudah bisa dipastikan dari baris ini.
                  const bisaAtur =
                    b.status === "terverifikasi" &&
                    b.dikreditkanPada !== null &&
                    b.keuntunganDibayar === 0 &&
                    b.tenorBulan !== null;
                  const alasanTerkunci =
                    b.tenorBulan === null
                      ? "Tenor mengikuti pinjaman; hari alokasi diatur saat admin menyalurkan dana."
                      : b.status !== "terverifikasi" || b.dikreditkanPada === null
                        ? "Hari alokasi hanya untuk deposito terverifikasi yang sudah dikreditkan."
                        : b.keuntunganDibayar > 0
                          ? "Imbal sudah dibayar; hari alokasi terkunci."
                          : null;
                  const tanggalTersimpan = msKeTanggalInput(mulai);
                  const nilaiDraf = drafAlokasi[b._id] ?? tanggalTersimpan;
                  const msDraf = tanggalKeMsWIB(nilaiDraf);
                  const tanggalBerubah =
                    nilaiDraf.trim() !== tanggalTersimpan;
                  const jatuhTempoPratinjau =
                    tanggalBerubah && msDraf !== null && b.tenorBulan !== null
                      ? jatuhTempoDariHariAlokasi(msDraf, b.tenorBulan)
                      : null;
                  const teksKonfirmasi =
                    b.tenorBulan === null
                      ? null
                      : teksKonfirmasiHariAlokasi(
                          mulai,
                          tanggalBerubah ? msDraf : null,
                          b.tenorBulan,
                        );
                  const konfirmasiTerbuka =
                    konfirmasiAlokasi === b._id && teksKonfirmasi !== null;
                  const idPratinjau = `pratinjau-alokasi-${b._id}`;
                  const idKonfirmasi = `konfirmasi-alokasi-${b._id}`;
                  return (
                    <tr
                      key={b._id}
                      className="border-b border-slate-100 align-top last:border-b-0"
                    >
                      <td className="py-2.5 pr-3">
                        <p className="font-mono text-xs text-slate-500">
                          {b.nomorReferensi}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {CARA_CAIR[b.caraCairKeuntungan]}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-navy">
                          {b.namaDana ?? "Tanpa nama"}
                        </p>
                        {b.emailDana !== null && (
                          <p className="mt-0.5 break-all text-xs text-muted-foreground">
                            {b.emailDana}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 font-semibold tabular-nums text-navy">
                        {formatRupiah(b.jumlah)}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-slate-600">
                        {b.tenorBulan === null
                          ? "Ikuti pinjaman"
                          : `${b.tenorBulan} bulan`}
                        <br />
                        {b.tarifPersenPerSiklus}% / siklus 30 hari
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${meta.kelas}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <label
                          htmlFor={`hari-alokasi-${b._id}`}
                          className="block text-xs font-medium text-slate-600"
                        >
                          Hari alokasi
                        </label>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <Input
                            id={`hari-alokasi-${b._id}`}
                            type="date"
                            className="h-11 w-[9.5rem] tabular-nums"
                            value={nilaiDraf}
                            max={hariIni}
                            min={BATAS_BAWAH_INPUT}
                            aria-label={`Hari alokasi ${b.nomorReferensi}`}
                            aria-describedby={
                              konfirmasiTerbuka
                                ? idKonfirmasi
                                : tanggalBerubah &&
                                    jatuhTempoPratinjau !== null
                                  ? idPratinjau
                                  : undefined
                            }
                            disabled={!bisaAtur || menyimpanAlokasi !== null}
                            onChange={(e) => {
                              setDrafAlokasi((lama) => ({
                                ...lama,
                                [b._id]: e.target.value,
                              }));
                              setKonfirmasiAlokasi((lama) =>
                                lama === b._id ? null : lama,
                              );
                            }}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="min-h-11"
                            loading={menyimpanAlokasi === b._id}
                            disabled={
                              !bisaAtur ||
                              menyimpanAlokasi !== null ||
                              konfirmasiTerbuka
                            }
                            aria-expanded={konfirmasiTerbuka}
                            aria-controls={
                              konfirmasiTerbuka ? idKonfirmasi : undefined
                            }
                            onClick={() => void simpanHariAlokasi(b)}
                          >
                            Simpan
                          </Button>
                        </div>
                        {tanggalBerubah && jatuhTempoPratinjau !== null && (
                          <p
                            id={idPratinjau}
                            className="mt-1.5 max-w-[15rem] text-xs leading-5 text-muted-foreground"
                          >
                            Jatuh tempo baru:{" "}
                            <strong className="font-semibold tabular-nums text-navy">
                              {tanggal(jatuhTempoPratinjau)}
                            </strong>{" "}
                            (tanggal + tenor x 30 hari, {b.tenorBulan} bulan).
                          </p>
                        )}
                        {konfirmasiTerbuka && teksKonfirmasi !== null && (
                          <div
                            id={idKonfirmasi}
                            role="group"
                            aria-label={`Konfirmasi perubahan hari alokasi ${b.nomorReferensi}`}
                            className="mt-2 max-w-[19rem] rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900"
                          >
                            <p className="flex items-start gap-1.5">
                              <TriangleAlert
                                className="mt-0.5 size-3.5 shrink-0"
                                aria-hidden
                              />
                              <span>
                                {teksKonfirmasi} Jatuh tempo dan jadwal imbal
                                dihitung ulang server. Imbal yang menjadi
                                tertunggak dapat dibayar manual lewat tombol
                                Bayar imbal. Perubahan tercatat di Audit Trail.
                              </span>
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <Button
                                type="button"
                                size="sm"
                                className="min-h-11"
                                loading={menyimpanAlokasi === b._id}
                                disabled={menyimpanAlokasi !== null}
                                onClick={() => void simpanHariAlokasi(b)}
                              >
                                Ya, simpan hari alokasi
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="min-h-11"
                                disabled={menyimpanAlokasi !== null}
                                onClick={() => setKonfirmasiAlokasi(null)}
                              >
                                Batal
                              </Button>
                            </div>
                          </div>
                        )}
                        {alasanTerkunci !== null && (
                          <p className="mt-1 max-w-[15rem] text-xs leading-5 text-muted-foreground">
                            {alasanTerkunci}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-slate-600">
                        {b.jatuhTempo === null
                          ? "Menunggu penyaluran"
                          : tanggal(b.jatuhTempo)}
                        <br />
                        <span className="text-xs text-muted-foreground">
                          mulai {tanggal(mulai)}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 align-top">
                        {/*
                          `data.baris` dari server hanya berisi setoran ber-tenor,
                          jadi jadwal selalu melekat pada baris deposito dan tidak
                          pernah dibuat untuk setoran lama tanpa tenor.
                        */}
                        <DaftarJadwalImbal
                          nomorReferensi={b.nomorReferensi}
                          jadwal={b.jadwalImbal ?? []}
                          keuntunganDibayar={b.keuntunganDibayar}
                          keuntunganSeharusnya={b.keuntunganSeharusnya}
                          sekarang={data.sekarang}
                        />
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
                        {b.tertunggak > 0 && (
                          <div className="mt-1 flex justify-end">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="min-h-11"
                              loading={membayarImbal === b._id}
                              disabled={membayarImbal !== null}
                              onClick={() => void bayarImbalBaris(b)}
                            >
                              Bayar imbal
                            </Button>
                          </div>
                        )}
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
