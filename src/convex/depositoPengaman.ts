/**
 * ===========================================================================
 * PENGAMAN SUBSIDI DEPOSITO
 * ===========================================================================
 *
 * MENGAPA MODUL INI ADA
 *
 * Imbal hasil deposito dijanjikan 23,5% per siklus 30 hari. Pendana menerima
 * angka itu PENUH, apa pun yang terjadi pada portofolio. Sumber pembayarannya
 * berurutan:
 *
 *   1. akun kliring setoran (uang yang disetor pendana sendiri), lalu
 *   2. marjin platform — inilah SUBSIDI yang ditanggung PINDAI.
 *
 * Artinya setiap rupiah deposito menciptakan kewajiban yang TUMBUH lebih cepat
 * daripada sumber dananya. Contoh nyata (dihitung, bukan dikira-kira):
 *
 *   Setoran Rp1.000.000, tenor 12 bulan.
 *   - Kliring hanya menyediakan Rp1.000.000, sementara imbal yang harus dibayar
 *     Rp235.000 x 12 = Rp2.820.000.
 *   - Kekurangan Rp1.820.000 ditanggung marjin platform untuk satu deposito ini
 *     saja, dan itu SEBELUM memperhitungkan deposito lain.
 *
 * Tanpa pengaman, kondisi ini tidak terlihat sampai kas benar-benar habis.
 * Modul ini membuatnya terlihat jauh sebelumnya, dan — yang lebih penting —
 * MEMBATASI kewajiban baru sebelum menumpuk.
 *
 * APA YANG DIHITUNG
 *
 *   `subsidiBerjalan` = total imbal yang sudah dibayar dari marjin platform.
 *   `kewajibanTersisa` = sisa hak imbal seluruh deposito aktif yang BELUM dibayar.
 *   `kemampuan`        = marjin platform yang tersedia sekarang.
 *   `rasio`            = kewajibanTersisa / kemampuan (makin besar makin bahaya).
 *
 * AMBANG
 *   Siaga   : rasio >= 50%  → admin diberi tahu, deposito baru tetap dibuka.
 *   Kritis  : rasio >= 100% → deposito baru DITUTUP. Pendana yang sudah masuk
 *             tetap dibayar penuh; yang dicegah hanya kewajiban BARU.
 *
 * Kenapa menutup, bukan menurunkan imbal: menurunkan imbal secara sepihak pada
 * deposito yang sudah berjalan berarti mengubah janji yang sudah dibuat. Menutup
 * setoran baru adalah tindakan yang jujur — tidak merugikan siapa pun yang sudah
 * menyetor, dan menghentikan pertambahan beban.
 */

import { v } from "convex/values";

import { query } from "./_generated/server";
import { requireAdminSession } from "./adminAuthz";
import {
  jatuhTempoDeposit,
  keuntunganPenuh,
  saldoKliring,
} from "./depositoMesin";
import { AKUN_PLATFORM_SPREAD } from "./ledger";

/** Ambang rasio kewajiban terhadap kemampuan bayar. */
export const AMBANG = {
  /** Kewajiban sudah menyerap separuh kemampuan: beri peringatan. */
  siaga: 0.5,
  /** Kewajiban melebihi kemampuan: tutup penerimaan deposito baru. */
  kritis: 1.0,
} as const;

export type TingkatPengaman = "aman" | "siaga" | "kritis";

export type RingkasanPengaman = {
  /** Marjin platform yang tersedia (kredit menambah, debit mengurangi). */
  kemampuan: number;
  /** Sisa hak imbal seluruh deposito aktif yang belum dibayar. */
  kewajibanTersisa: number;
  /** Imbal yang sudah dibayar memakai marjin platform (subsidi berjalan). */
  subsidiBerjalan: number;
  /** Imbal yang sudah dibayar dari kliring (uang pendana sendiri). */
  dibayarDariKliring: number;
  /** Saldo akun kliring setoran. */
  saldoKliring: number;
  /** Pokok deposito yang sedang berjalan. */
  pokokAktif: number;
  rasio: number;
  tingkat: TingkatPengaman;
  /** Alasan dalam bahasa manusia, siap ditampilkan. */
  keterangan: string;
};

/** Saldo akun pendapatan/marjin platform. */
async function saldoAkun(
  ctx: import("./_generated/server").QueryCtx,
  akun: string,
): Promise<number> {
  const entries = await ctx.db
    .query("ledger_entries")
    .withIndex("by_akun", (q) => q.eq("akun", akun))
    .collect();
  return entries.reduce(
    (n, e) => n + (e.arah === "kredit" ? e.jumlah : -e.jumlah),
    0,
  );
}

/**
 * Ringkasan pengaman — fungsi inti yang dipakai query publik maupun penjaga
 * setoran. Sengaja satu fungsi: kalau perhitungannya bercabang, panel dan
 * penjaga bisa mengambil keputusan berbeda untuk keadaan yang sama.
 */
export async function hitungPengaman(
  ctx: import("./_generated/server").QueryCtx,
  sekarang: number = Date.now(),
): Promise<RingkasanPengaman> {
  // KEMAMPUAN BAYAR = marjin platform + saldo kliring.
  //
  // Versi sebelumnya hanya memakai marjin platform (`PLATFORM_SPREAD_MARGIN`).
  // Akun itu hanya bertambah bila ada pinjaman berjalan yang menghasilkan
  // marjin — pada keadaan portofolio kosong saldonya 0, sehingga RASIO selalu
  // tak terhingga dan SELURUH setoran baru ditolak meski uang pendana sendiri
  // (kliring) cukup untuk menutup imbal hasilnya.
  //
  // Kode ini sudah mengakui hal yang sama di `perkiraanBiayaSubsidi` di bawah:
  // "Yang menutup kewajiban ada DUA: saldo kliring ... dan marjin platform."
  // Sekarang `kemampuan` memakai keduanya, sehingga panel admin dan penjaga
  // setoran memakai dasar yang sama.
  const marjinPlatform = await saldoAkun(ctx, AKUN_PLATFORM_SPREAD);
  const saldoKliringSekarang = await saldoKliring(ctx);
  const kemampuan = marjinPlatform + saldoKliringSekarang;

  const semuaDeposito = await ctx.db.query("deposits").collect();
  const aktif = semuaDeposito.filter(
    (d) =>
      d.status === "terverifikasi" &&
      d.tenorBulan !== undefined &&
      d.dikreditkanPada !== undefined &&
      sekarang < jatuhTempoDeposit(d),
  );

  let kewajibanTersisa = 0;
  let pokokAktif = 0;
  for (const d of aktif) {
    const penuh = keuntunganPenuh(d);
    const sudah = d.keuntunganDibayarkan ?? 0;
    kewajibanTersisa += Math.max(0, penuh - sudah);
    pokokAktif += d.jumlah;
  }

  // Subsidi berjalan dihitung dari jurnal pemakaian marjin pada pembayaran imbal.
  const jurnal = await ctx.db.query("ledger_entries").collect();
  let subsidiBerjalan = 0;
  let dibayarDariKliring = 0;
  for (const e of jurnal) {
    if (e.jenis !== "deposit_yield" || e.arah !== "debit") continue;
    if (e.akun === AKUN_PLATFORM_SPREAD) subsidiBerjalan += e.jumlah;
    else if (e.akun === "platform:DANA_CLEARING") dibayarDariKliring += e.jumlah;
  }

  // Rasio membandingkan kewajiban yang MASIH harus dibayar dengan kemampuan
  // sekarang. Kemampuan nol dengan kewajiban nol dianggap aman (belum ada
  // apa-apa); kemampuan nol dengan kewajiban positif langsung kritis.
  const rasio =
    kewajibanTersisa === 0
      ? 0
      : kemampuan <= 0
        ? Number.POSITIVE_INFINITY
        : kewajibanTersisa / kemampuan;

  const tingkat: TingkatPengaman =
    kewajibanTersisa === 0
      ? "aman"
      : rasio >= AMBANG.kritis
        ? "kritis"
        : rasio >= AMBANG.siaga
          ? "siaga"
          : "aman";

  return {
    kemampuan,
    kewajibanTersisa,
    subsidiBerjalan,
    dibayarDariKliring,
    saldoKliring: saldoKliringSekarang,
    pokokAktif,
    // Infinity tidak bisa dikirim lewat Convex; pakai angka besar yang jelas.
    rasio: Number.isFinite(rasio) ? rasio : 999,
    tingkat,
    keterangan: keteranganPengaman(tingkat, kewajibanTersisa, kemampuan),
  };
}

function keteranganPengaman(
  tingkat: TingkatPengaman,
  kewajiban: number,
  kemampuan: number,
): string {
  if (tingkat === "aman") {
    return kewajiban === 0
      ? "Belum ada kewajiban imbal hasil yang berjalan."
      : "Marjin platform masih menutupi seluruh kewajiban imbal hasil.";
  }
  if (tingkat === "siaga") {
    return (
      "Kewajiban imbal hasil sudah menyerap separuh marjin platform. " +
      "Setoran baru masih dibuka, tetapi biaya subsidi akan naik."
    );
  }
  return (
    "Kewajiban imbal hasil melebihi marjin platform. Setoran deposito baru " +
    "DITUTUP sampai kemampuan bayar pulih. Pendana yang sudah masuk tetap " +
    "dibayar penuh."
  );
}

/**
 * Apakah setoran baru boleh diterima.
 *
 * Dipakai `requestDeposit` SEBELUM menerima uang pendana. Menolak di depan jauh
 * lebih jujur daripada menerima setoran lalu gagal membayar imbal hasilnya.
 */
export async function bolehTerimaSetoranBaru(
  ctx: import("./_generated/server").QueryCtx,
  sekarang: number = Date.now(),
): Promise<{ boleh: boolean; alasan?: string }> {
  const ringkas = await hitungPengaman(ctx, sekarang);
  if (ringkas.tingkat === "kritis") {
    return {
      boleh: false,
      alasan:
        "Penerimaan setoran deposito ditutup sementara: kewajiban imbal hasil " +
        "sudah melebihi kemampuan bayar. Hubungi admin PINDAI.",
    };
  }
  return { boleh: true };
}

/**
 * Ringkasan pengaman untuk panel admin.
 *
 * Angkanya dipakai pemilik untuk memutuskan: lanjut menerima deposito, atau
 * hentikan dulu. Karena itu setiap angka yang mendasari keputusan ditampilkan,
 * bukan hanya kesimpulannya.
 */
export const pengamanSubsidi = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminSession(ctx);
    const ringkas = await hitungPengaman(ctx);
    return {
      ...ringkas,
      ambang: AMBANG,
      /**
       * Perkiraan uang yang harus PINDAI tanggung bila seluruh kewajiban
       * dibayar sekarang.
       *
       * Yang menutup kewajiban ada DUA: saldo kliring (uang pendana sendiri)
       * dan marjin platform. Karena itu keduanya dikurangkan — memakai kliring
       * saja akan melebih-lebihkan biaya dan membuat pengamannya terlalu
       * cepat menutup setoran.
       */
      perkiraanBiayaSubsidi: Math.max(
        0,
        ringkas.kewajibanTersisa - ringkas.saldoKliring - ringkas.kemampuan,
      ),
    };
  },
});

/** Validator tenor yang dipakai modul ini bila pemanggil butuh. */
export const tenorValidator = v.union(
  v.literal(1),
  v.literal(3),
  v.literal(6),
  v.literal(8),
  v.literal(12),
);
