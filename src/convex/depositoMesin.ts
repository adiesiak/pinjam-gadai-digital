/**
 * ===========================================================================
 * MESIN DEPOSITO PENDANA — penguncian pokok & pembayaran keuntungan
 * ===========================================================================
 *
 * Tiga tugas modul ini, dan hanya tiga:
 *
 *  1. `akunTerkunciDeposito` — berapa rupiah pokok pendana yang SEDANG dikunci
 *     deposito aktif. Dipakai `rincianSaldoPendana` supaya pokok itu tidak
 *     muncul sebagai `bisaDitarik`. Tanpa ini, deposito hanya label: pendana
 *     bisa menyetor 12 bulan lalu menariknya besok.
 *
 *  2. `bayarKeuntunganJatuhTempo` — membayar keuntungan satu siklus (30 hari)
 *     untuk deposito dengan cara cair `bulanan`. Keuntungan masuk ke dompet
 *     pendana lewat jurnal `deposit` (dompet didebit, kliring dikredit), aturan
 *     akun yang SAMA dengan pencairan setoran. Tidak ada jalur uang kedua.
 *
 *  3. `lepasPokokJatuhTempo` — saat tenor selesai, pokok dilepas dari
 *     penguncian. Bila cara cair `akhir`, sisa keuntungan dibayar sekaligus.
 *
 * ATURAN UANG YANG DIPEGANG:
 *  - Append-only: `keuntunganDibayarkan` hanya boleh NAIK, dan tidak pernah
 *    melebihi hak penuh (keuntungan per siklus x jumlah siklus). Pembayaran
 *    dihitung dari SELISIH, bukan dari jadwal, sehingga cron yang terlewat
 *    atau terjalankan dua kali tidak merusak angka.
 *  - Jurnal harus seimbang; `appendJournal` menolak yang tidak.
 *  - Pembulatan ke bawah: pendana tidak pernah dijanjikan lebih dari haknya.
 *
 * WAKTU: jatuh tempo tiap siklus dihitung dari hari alokasi (`tanggalAlokasi`)
 * yang ditetapkan admin; bila belum diatur, dari waktu saldo dikreditkan atau
 * tanggal transfer. Semua fungsi di sini memakai `mulaiBerjalan` supaya angka
 * layar, cron, dan penguncian pokok tidak pernah memakai acuan berbeda.
 */

import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import {
  keuntunganPerSiklus,
  pesanHariAlokasiTidakValid,
  TARIF_PER_SIKLUS,
  tanggalJatuhTempoDeposit,
  type BarisJadwalImbal,
  type TenorDeposito,
} from "../lib/depositoPendana";
import { formatRupiah } from "../lib/money";
import { OFFSET_WIB_MS } from "../lib/waktu";
import {
  AKUN_DANA_CLEARING,
  AKUN_IMBAL_DEPOSITO,
  AKUN_IMBAL_TERPAKAI,
  AKUN_PLATFORM_SPREAD,
  akunDompetDana,
  appendJournal,
} from "./ledger";
import { audit } from "./system";

/**
 * Judul untuk keuntungan yang dijanjikan pada satu setoran.
 *
 * Memakai `tarifPersenPerSiklus` yang DIBEKUKAN di baris setoran. Bila baris lama
 * belum punya nilai itu, jatuh ke tarif menurut tenornya.
 */
export function tarifTersimpan(
  deposit: Pick<Doc<"deposits">, "tenorBulan" | "tarifPersenPerSiklus">,
): number {
  const tenor = (deposit.tenorBulan ?? 1) as TenorDeposito;
  return deposit.tarifPersenPerSiklus ?? TARIF_PER_SIKLUS[tenor];
}

/**
 * Keuntungan penuh satu setoran selama tenor.
 *
 * Dihitung per siklus lalu dikali jumlah siklus — rumus yang sama dengan layar
 * top up, supaya angka yang dijanjikan dan angka yang dibayar tidak bisa
 * berselisih.
 */
export function keuntunganPenuh(deposit: Doc<"deposits">): number {
  const tenor = (deposit.tenorBulan ?? 1) as TenorDeposito;
  const tarif = tarifTersimpan(deposit);
  // Bila tarif sama dengan tarif menurut tenor, pakai fungsi yang sama dengan
  // proyeksi (termasuk jalur 47:13 untuk 23,5%) agar hasilnya identik.
  const perSiklus =
    tarif === TARIF_PER_SIKLUS[tenor]
      ? keuntunganPerSiklus(deposit.jumlah, tenor)
      : Math.floor((deposit.jumlah * tarif) / 100);
  return perSiklus * tenor;
}

/**
 * Tanggal setoran dianggap mulai berjalan.
 *
 * Urutannya: hari alokasi yang ditetapkan admin, lalu waktu saldo dikreditkan,
 * lalu tanggal transfer, lalu waktu baris dibuat. `tanggalAlokasi` sengaja
 * didahulukan supaya jatuh tempo dan jadwal imbal bisa diatur pemilik tanpa
 * mengubah kapan saldo benar-benar masuk ke dompet pendana.
 */
export function mulaiBerjalan(deposit: Doc<"deposits">): number {
  return (
    deposit.tanggalAlokasi ??
    deposit.dikreditkanPada ??
    deposit.tanggalTransfer ??
    deposit._creationTime
  );
}

// Validasi hari alokasi kini tinggal di `lib/depositoPendana` supaya panel admin
// dan server memakai batas yang sama persis. Ekspor ulang menjaga pemanggil lama.
export { pesanHariAlokasiTidakValid };

/** Jatuh tempo akhir tenor, dihitung ulang (bukan dari field yang mungkin kosong). */
export function jatuhTempoDeposit(deposit: Doc<"deposits">): number {
  const tenor = deposit.tenorBulan ?? 1;
  return tanggalJatuhTempoDeposit(mulaiBerjalan(deposit), tenor);
}

/**
 * Jumlah siklus yang HAKNYA sudah lewat pada `sekarang`.
 *
 * Dibatasi 0..tenor, supaya setoran yang belum berjalan tidak dianggap berhak
 * dan setoran yang sudah lewat tenor tidak terus bertambah.
 */
/**
 * Tanggal 30 setiap bulan (kalender WIB) — hari pembayaran imbal hasil.
 *
 * Kenapa tanggal tetap, bukan "30 hari sejak setoran": pendana yang menyetor
 * di hari berbeda akan menerima imbal di hari berbeda pula, sehingga laporan
 * keuangan tidak punya satu titik potong yang jelas. Dengan siklus tanggal-30,
 * SEMUA pendana menerima di hari yang sama setiap bulan, dan admin bisa
 * menyiapkan dana di satu tanggal.
 *
 * Bila bulan tidak punya tanggal 30 (Februari), dipakai hari terakhir bulan itu.
 * Imbal dihitung PROPORSIONAL terhadap hari yang benar-benar berjalan, bukan
 * penuh — pendana yang masuk tanggal 25 hanya mendapat 5/30 bagian untuk
 * siklus pertama.
 *
 * PENTING: batas siklus dihitung dari KALENDER WIB, bukan zona waktu runtime
 * server. Convex berjalan di UTC; memakai getter `new Date(...)` biasa membuat
 * siklus tutup pukul 07.00 WIB (tengah malam UTC), bukan 00.00 WIB — berbeda
 * dari tanggal yang dibaca admin dan bisa menggeser hari pembayaran.
 */
export const TANGGAL_SIKLUS = 30;

/** Epoch ms pukul 00.00 WIB pada tanggal kalender (tahun, bulan 0..11, tanggal). */
function msTanggalSiklusWIB(tahun: number, bulan: number, tanggal: number): number {
  return Date.UTC(tahun, bulan, tanggal) - OFFSET_WIB_MS;
}

/** Awal siklus (tanggal-30) yang memuat `waktu`, dalam kalender WIB. */
function awalSiklus(waktu: number): number {
  const t = new Date(waktu + OFFSET_WIB_MS);
  const tahun = t.getUTCFullYear();
  const bulan = t.getUTCMonth();
  // Tanggal 30 pada bulan berjalan; bila bulan lebih pendek, hari terakhirnya.
  const hariTerakhir = new Date(Date.UTC(tahun, bulan + 1, 0)).getUTCDate();
  const tanggal = Math.min(TANGGAL_SIKLUS, hariTerakhir);
  const calon = msTanggalSiklusWIB(tahun, bulan, tanggal);
  if (waktu >= calon) return calon;
  // Belum lewat tanggal siklus bulan ini -> siklus dimulai bulan lalu.
  const hariTerakhirLalu = new Date(Date.UTC(tahun, bulan, 0)).getUTCDate();
  const tanggalLalu = Math.min(TANGGAL_SIKLUS, hariTerakhirLalu);
  return msTanggalSiklusWIB(tahun, bulan - 1, tanggalLalu);
}

/** Siklus berikutnya setelah `waktu` (tanggal-30 bulan berikutnya), kalender WIB. */
export function siklusBerikutnya(waktu: number): number {
  const awal = awalSiklus(waktu);
  const t = new Date(awal + OFFSET_WIB_MS);
  const tahun = t.getUTCFullYear();
  const bulan = t.getUTCMonth();
  const hariTerakhir = new Date(Date.UTC(tahun, bulan + 2, 0)).getUTCDate();
  const tanggal = Math.min(TANGGAL_SIKLUS, hariTerakhir);
  return msTanggalSiklusWIB(tahun, bulan + 1, tanggal);
}

/**
 * Bagian (0..1) satu siklus yang sudah berjalan sejak `mulai`.
 *
 * Dipakai untuk imbal PROPORSIONAL: pendana yang masuk di tengah siklus tidak
 * menerima imbal penuh untuk siklus pertamanya.
 */
export function bagianSiklus(mulai: number, sekarang: number): number {
  if (sekarang <= mulai) return 0;
  const awal = awalSiklus(mulai);
  const akhir = siklusBerikutnya(awal);
  const panjang = akhir - awal;
  if (panjang <= 0) return 0;
  // PENTING: hitung dari `mulai`, bukan dari `awal`.
  //
  // Setoran yang masuk SESUDAH tanggal siklus hanya berhak atas hari yang
  // benar-benar berjalan. Versi sebelumnya memakai `awal`, sehingga setoran
  // 5 Februari mendapat bagian penuh siklus 30 Jan-28 Feb — pendana dibayar
  // untuk 25 hari saat uangnya baru masuk 23 hari sebelum siklus tutup.
  const sejak = Math.max(mulai, awal);
  return Math.max(0, Math.min(1, (sekarang - sejak) / panjang));
}

export function siklusBerlalu(deposit: Doc<"deposits">, sekarang: number): number {
  const tenor = deposit.tenorBulan ?? 1;
  const mulai = mulaiBerjalan(deposit);
  if (sekarang < mulai) return 0;
  // Siklus mengikuti TANGGAL 30, bukan 30 hari sejak setoran: hitung berapa kali
  // tanggal siklus sudah terlewati antara `mulai` dan `sekarang`.
  let lewat = 0;
  let batas = siklusBerikutnya(mulai);
  while (batas <= sekarang && lewat < tenor) {
    lewat += 1;
    batas = siklusBerikutnya(batas);
  }
  return lewat;
}

/**
 * Jadwal imbal SATU setoran ber-tenor — sumber yang sama dengan pembayaran.
 *
 * Aturan pemilik:
 *   - imbal cair setiap TANGGAL 30 (kalender WIB; Februari = hari terakhir);
 *   - siklus pertama PROPORSIONAL menurut hari yang benar-benar berjalan
 *     ("masuk tanggal 20 berarti siklus pertama hanya dihitung 10 hari");
 *   - siklus berikutnya dihitung penuh;
 *   - total seluruh jadwal = hak penuh (`keuntunganPenuh`), dan sisa yang belum
 *     terbayar saat jatuh tempo dilunasi pada baris `pelunasan`.
 *
 * Kenapa dijadwalkan per batas siklus, bukan akrual harian: batas siklus adalah
 * tanggal 30, jadi hak yang sudah "vesting" hanya berubah pada tanggal itu dan
 * pada jatuh tempo. Dengan begitu cron harian membayar tepat pada saat janji
 * pemilik (cair tiap tanggal 30), bukan mencicil setiap hari.
 *
 * Baris pelunasan selalu jatuh pada `jatuhTempoDeposit` = mulai + tenor x 30
 * hari. Batas siklus yang jatuh TEPAT pada tanggal itu tidak dibuat baris
 * terpisah; seluruh sisanya digabung ke baris pelunasan supaya tidak ada dua
 * pembayaran di tanggal yang sama.
 */
export function jadwalImbalDeposit(
  deposit: Doc<"deposits">,
): BarisJadwalImbal[] {
  const tenor = deposit.tenorBulan ?? 0;
  if (deposit.tenorBulan === undefined || tenor <= 0) return [];
  const penuh = keuntunganPenuh(deposit);
  const perSiklus = Math.floor(penuh / tenor);
  const mulai = mulaiBerjalan(deposit);
  const jatuhTempo = jatuhTempoDeposit(deposit);
  if ((deposit.caraCairKeuntungan ?? "akhir") === "akhir") {
    if (penuh <= 0) return [];
    return [
      {
        ke: 1,
        jenis: "pelunasan",
        siklus: null,
        tanggal: jatuhTempo,
        jumlah: penuh,
        kumulatif: penuh,
        parsial: false,
      },
    ];
  }
  const baris: BarisJadwalImbal[] = [];
  let kumulatif = 0;
  let siklus = 1;
  let batas = siklusBerikutnya(mulai);
  while (siklus <= tenor && batas < jatuhTempo) {
    const bagian =
      siklus === 1 ? bagianSiklus(mulai, batas) : 1;
    const target = Math.min(
      penuh,
      kumulatif + Math.floor(perSiklus * bagian),
    );
    const jumlah = target - kumulatif;
    if (jumlah > 0) {
      kumulatif = target;
      baris.push({
        ke: baris.length + 1,
        jenis: "siklus",
        siklus,
        tanggal: batas,
        jumlah,
        kumulatif,
        parsial: siklus === 1 && bagian < 1,
      });
    }
    siklus += 1;
    batas = siklusBerikutnya(batas);
  }
  const sisa = penuh - kumulatif;
  if (sisa > 0) {
    baris.push({
      ke: baris.length + 1,
      jenis: "pelunasan",
      siklus: null,
      tanggal: jatuhTempo,
      jumlah: sisa,
      kumulatif: penuh,
      parsial: false,
    });
  }
  return baris;
}

/**
 * Keuntungan yang SEHARUSNYA sudah dibayar pada `sekarang`.
 *
 * Diturunkan langsung dari `jadwalImbalDeposit`: jumlah baris yang tanggalnya
 * sudah lewat. Dengan begitu jadwal yang ditampilkan ke pendana dan angka yang
 * dibayar cron tidak mungkin berbeda rumus.
 */
export function keuntunganSeharusnya(
  deposit: Doc<"deposits">,
  sekarang: number,
): number {
  let total = 0;
  for (const baris of jadwalImbalDeposit(deposit)) {
    if (baris.tanggal <= sekarang) total += baris.jumlah;
  }
  return Math.min(keuntunganPenuh(deposit), total);
}

/**
 * Setoran yang sedang MENAHAN pokok pendana.
 *
 * PENTING — bukan semua setoran adalah deposito:
 *
 *  - Setoran lama (dan semua setoran sebelum fitur tenor ada) hanya menambah
 *    saldo; pendana berhak menariknya kapan saja. Itu perilaku yang sudah
 *    berjalan dan tidak boleh berubah karena fitur baru.
 *  - Setoran yang MEMILIH tenor (disimpan sebagai `tenorBulan`) adalah janji
 *    jangka waktu: pokok ditahan sampai jatuh tempo.
 *
 * Karena itu filter utamanya `tenorBulan !== undefined`, bukan status setoran.
 * Tanpa pembedaan ini, mengaktifkan deposito akan diam-diam mengunci saldo
 * semua pendana lama — uang mereka tiba-tiba tidak bisa ditarik.
 */
async function setoranAktif(
  ctx: QueryCtx,
  danaId: Id<"users">,
): Promise<Doc<"deposits">[]> {
  const semua = await ctx.db
    .query("deposits")
    .withIndex("by_dana", (q) => q.eq("danaId", danaId))
    .collect();
  return semua.filter(
    (d) =>
      d.dikreditkanPada !== undefined &&
      d.status === "terverifikasi" &&
      d.tenorBulan !== undefined,
  );
}

/**
 * Pokok yang SEDANG dikunci deposito untuk satu pendana.
 *
 * Dipakai `rincianSaldoPendana`. Bila angka ini salah, pendana bisa menarik
 * pokok yang seharusnya ditahan — jadi ia sengaja dihitung dari ledger baris
 * setoran, bukan dari cache.
 */
export async function akunTerkunciDeposito(
  ctx: QueryCtx,
  danaId: Id<"users">,
  sekarang: number = Date.now(),
): Promise<number> {
  const aktif = await setoranAktif(ctx, danaId);
  let terkunci = 0;
  for (const d of aktif) {
    if (sekarang < jatuhTempoDeposit(d)) terkunci += d.jumlah;
  }
  return terkunci;
}

/**
 * Sumber dana pembayaran imbal hasil.
 *
 * Ini inti kebijakan "opsi C": imbal hasil 23,5%/bulan JAUH melebihi marjin yang
 * dihasilkan pinjaman pada volume sekarang, sehingga sebagian pembayaran pasti
 * disubsidi. Alih-alih menyembunyikannya, setiap rupiah diberi label sumbernya:
 *
 *   `kliring` — dibayar dari akun kliring setoran (uang pendana sendiri).
 *   `subsidi` — dibayar dari marjin platform, karena kliring tidak cukup.
 *
 * Konsekuensi ledger (penting, jangan diubah tanpa memahami):
 *   - Dompet pendana : DEBIT menambah saldo.
 *   - Akun sumber   : KREDIT menambah saldo, DEBIT mengurangi.
 * Jadi imbal hasil memakai DEBIT kliring dan DEBIT platform_spread; lawannya
 * dompet pendana (DEBIT). Jurnalnya tetap seimbang karena debit == kredit.
 */
const AKUN_SUMBER = {
  kliring: AKUN_DANA_CLEARING,
  subsidi: AKUN_PLATFORM_SPREAD,
} as const;

export type SumberDanaImbal = keyof typeof AKUN_SUMBER;


/**
 * Saldo akun kliring menurut arah yang benar.
 *
 * Kliring adalah akun "sumber": kredit menambah, debit mengurangi.
 */
export async function saldoKliring(ctx: QueryCtx): Promise<number> {
  const entries = await ctx.db
    .query("ledger_entries")
    .withIndex("by_akun", (q) => q.eq("akun", AKUN_DANA_CLEARING))
    .collect();
  let saldo = 0;
  for (const e of entries) {
    saldo += e.arah === "kredit" ? e.jumlah : -e.jumlah;
  }
  return saldo;
}


/**
 * Bayar keuntungan yang sudah jatuh tempo untuk SATU setoran.
 *
 * Mengembalikan jumlah yang dibayarkan beserta sumbernya.
 * Aman dijalankan berulang: yang dibayar adalah SELISIH antara hak seharusnya
 * dan yang sudah dibayar, dan selisih negatif diabaikan.
 *
 * PEMBAGIAN SUMBER: rupiah kosong di akun kliring tidak boleh menghentikan
 * pembayaran — pendana sudah menyetor uang dan berhak atas imbalnya. Kekurangan
 * ditutup dari marjin platform dan dicatat sebagai `subsidi`, sehingga pemilik
 * bisa melihat berapa besar yang ia tanggung. Itu pilihan sadar pemilik
 * (opsi C), bukan efek samping.
 */
async function bayarSatu(
  ctx: MutationCtx,
  deposit: Doc<"deposits">,
  sekarang: number,
): Promise<{ total: number; dariKliring: number; dariSubsidi: number }> {
  const seharusnya = keuntunganSeharusnya(deposit, sekarang);
  const sudah = deposit.keuntunganDibayarkan ?? 0;
  const kurang = seharusnya - sudah;
  if (kurang <= 0) return { total: 0, dariKliring: 0, dariSubsidi: 0 };

  const tersedia = Math.max(0, await saldoKliring(ctx));
  const dariKliring = Math.min(tersedia, kurang);
  const dariSubsidi = kurang - dariKliring;

  // PEMBAYARAN KE PENDANA — satu jurnal, satu debit dan satu kredit:
  //
  //   dompet pendana        DEBIT   (uang masuk ke pendana; debit menambah)
  //   kewajiban imbal hasil KREDIT  (kewajiban platform bertambah)
  //
  // Akun SUMBER tidak boleh muncul di sisi kredit di sini: kliring dan marjin
  // juga bertambah lewat kredit, sehingga memakainya langsung justru membuat
  // saldo sumber BERTAMBAH setiap kali imbal dibayar. Pemakaian sumber dicatat
  // di jurnal pemisah sesudahnya, yang mendebit akun sumber.
  const groupId = await appendJournal(ctx, {
    jenis: "deposit_yield",
    keterangan:
      `Imbal hasil deposito ${deposit.nomorReferensi} siklus ke-` +
      `${siklusBerlaku(deposit, sekarang)} dari ${deposit.tenorBulan ?? 1} · ${formatRupiah(kurang)}`,
    aktor: "platform",
    lines: [
      { akun: akunDompetDana(deposit.danaId), arah: "debit", jumlah: kurang },
      { akun: AKUN_IMBAL_DEPOSITO, arah: "kredit", jumlah: kurang },
    ],
  });

  // PEMAKAIAN SUMBER DANA — jurnal terpisah per sumber, supaya saldo sumber
  // benar-benar berkurang dan asal uangnya bisa ditelusuri.
  //
  //   akun sumber          DEBIT   (saldo sumber berkurang)
  //   akun penampung saldo KREDIT  (memisahkan "uang sudah dipakai" dari
  //                                 kewajiban yang sudah dibayar)
  //
  // Keduanya seimbang, dan kewajiban bersih setelah pembayaran penuh kembali nol.
  if (dariKliring > 0) {
    await appendJournal(ctx, {
      jenis: "deposit_yield",
      keterangan: `Pemakaian saldo kliring setoran untuk imbal ${deposit.nomorReferensi}`,
      aktor: "platform",
      lines: [
        { akun: AKUN_SUMBER.kliring, arah: "debit", jumlah: dariKliring },
        { akun: AKUN_IMBAL_TERPAKAI, arah: "kredit", jumlah: dariKliring },
      ],
    });
  }
  if (dariSubsidi > 0) {
    await appendJournal(ctx, {
      jenis: "deposit_yield",
      keterangan:
        `Subsidi PINDAI (marjin platform) untuk imbal ${deposit.nomorReferensi} · ` +
        `${formatRupiah(dariSubsidi)}`,
      aktor: "platform",
      lines: [
        { akun: AKUN_SUMBER.subsidi, arah: "debit", jumlah: dariSubsidi },
        { akun: AKUN_IMBAL_TERPAKAI, arah: "kredit", jumlah: dariSubsidi },
      ],
    });
  }

  await ctx.db.patch(deposit._id, {
    keuntunganDibayarkan: sudah + kurang,
    // Jurnal terakhir dicatat supaya jejaknya bisa ditelusuri dari baris setoran.
    jurnalGroupId: deposit.jurnalGroupId ?? groupId,
    // Field turunan diselaraskan setiap kali mesin menyentuh baris ini, supaya
    // riwayat tidak menyimpan jatuh tempo yang berbeda dari yang dipakai mesin.
    jatuhTempo: jatuhTempoDeposit(deposit),
  });
  return { total: kurang, dariKliring, dariSubsidi };
}

/** Nomor siklus yang sedang dibayar (1..tenor), untuk teks jurnal. */
export function siklusBerlaku(deposit: Doc<"deposits">, sekarang: number): number {
  const n = siklusBerlalu(deposit, sekarang);
  return Math.min(Math.max(1, n), deposit.tenorBulan ?? 1);
}

/**
 * Bayar keuntungan jatuh tempo untuk SEMUA setoran (cron harian).
 *
 * Dijalankan sekali sehari; setiap setoran hanya dibayar bagian yang memang
 * sudah lewat. Mengembalikan ringkasan supaya admin bisa melihat bahwa cron
 * benar-benar berjalan.
 */
export const bayarKeuntunganJatuhTempo = internalMutation({
  args: {},
  handler: async (ctx) => {
    const sekarang = Date.now();
    // Hanya setoran ber-tenor yang punya kewajiban imbal hasil / penguncian.
    const semua = (await ctx.db.query("deposits").collect()).filter(
      (d) => d.status === "terverifikasi" && d.tenorBulan !== undefined,
    );

    let dibayar = 0;
    let dariKliring = 0;
    let dariSubsidi = 0;
    let jumlahSetoran = 0;
    for (const d of semua) {
      const n = await bayarSatu(ctx, d, sekarang);
      dariKliring += n.dariKliring;
      dariSubsidi += n.dariSubsidi;
      if (n.total > 0) {
        dibayar += n.total;
        jumlahSetoran += 1;
        // Kabari pendana lewat WhatsApp. Dijadwalkan sebagai action supaya
        // mutasi tetap atomik dan kegagalan gateway tidak membatalkan pembayaran.
        await ctx.scheduler.runAfter(
          0,
          internal.notifikasiDeposito.kirimNotifikasiDeposito,
          {
            depositId: d._id,
            peristiwa: "imbal_dibayar" as const,
            jumlah: n.total,
          },
        );
      }
    }
    return { sekarang, jumlahSetoran, totalDibayar: dibayar, dariKliring, dariSubsidi };
  },
});

/**
 * Lepas pokok setoran yang sudah jatuh tempo.
 *
 * Tidak ada uang yang berpindah di sini: pokok SUDAH ada di dompet pendana
 * sejak setoran dicocokkan. Yang berubah hanya status baris setoran menjadi
 * `selesai`, sehingga `akunTerkunciDeposito` berhenti menahannya. Untuk cara
 * cair `akhir`, sisa keuntungan dibayar lebih dulu.
 */
export const lepasPokokJatuhTempo = internalMutation({
  args: {},
  handler: async (ctx) => {
    const sekarang = Date.now();
    // Hanya setoran ber-tenor yang punya kewajiban imbal hasil / penguncian.
    const semua = (await ctx.db.query("deposits").collect()).filter(
      (d) => d.status === "terverifikasi" && d.tenorBulan !== undefined,
    );

    let dilepas = 0;
    let keuntunganTerakhir = 0;
    let keuntunganSubsidi = 0;
    for (const d of semua) {
      if (sekarang < jatuhTempoDeposit(d)) continue;
      // Pokok hanya dilepas SEKALI; penanda ini juga mencegah kabar WhatsApp
      // jatuh tempo terkirim berulang setiap hari.
      if (d.pokokDilepasPada !== undefined) continue;
      // Keuntungan terakhir (khusus cara "akhir") dibayar sebelum pokok dilepas.
      const sisa = await bayarSatu(ctx, d, sekarang);
      keuntunganTerakhir += sisa.total;
      keuntunganSubsidi += sisa.dariSubsidi;
      if (sisa.total > 0) {
        await ctx.scheduler.runAfter(
          0,
          internal.notifikasiDeposito.kirimNotifikasiDeposito,
          {
            depositId: d._id,
            peristiwa: "imbal_dibayar" as const,
            jumlah: sisa.total,
          },
        );
      }
      await ctx.db.patch(d._id, {
        statusPencocokan: d.statusPencocokan ?? "dicocokkan",
        // Penanda selesai: dipakai daftar setoran & perhitungan saldo terkunci.
        catatanAdmin: d.catatanAdmin ?? undefined,
        jatuhTempo: jatuhTempoDeposit(d),
        pokokDilepasPada: sekarang,
      });
      await ctx.scheduler.runAfter(
        0,
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        {
          depositId: d._id,
          peristiwa: "jatuh_tempo" as const,
        },
      );
      dilepas += d.jumlah;
    }
    return { sekarang, dilepas, keuntunganTerakhir, keuntunganSubsidi };
  },
});

/**
 * Periksa satu setoran tanpa menulis apa pun — untuk panel admin.
 *
 * Menjawab: berapa hak penuh, berapa yang sudah dibayar, dan berapa yang
 * seharusnya sudah masuk pada saat ini. Dipakai untuk menemukan setoran yang
 * tertinggal bayar tanpa menunggu cron.
 */
export async function statusKeuntunganDeposit(
  ctx: QueryCtx,
  deposit: Doc<"deposits">,
  sekarang: number = Date.now(),
) {
  return {
    tenorBulan: deposit.tenorBulan ?? 1,
    tarifPersenPerSiklus: tarifTersimpan(deposit),
    keuntunganPenuh: keuntunganPenuh(deposit),
    sudahDibayar: deposit.keuntunganDibayarkan ?? 0,
    seharusnyaDibayar: keuntunganSeharusnya(deposit, sekarang),
    jatuhTempo: jatuhTempoDeposit(deposit),
    siklusBerlalu: siklusBerlalu(deposit, sekarang),
  };
}

/** Tipe argumen yang dipakai audit supaya nama aksi tidak salah ketik. */
export const AKSI_AUDIT = {
  keuntunganDepositoDibayar: "deposito_keuntungan_dibayar",
} as const;

/** Catat audit pembayaran keuntungan (dipakai cron bila perlu jejak admin). */
export async function catatAuditPembayaran(
  ctx: MutationCtx,
  deposit: Doc<"deposits">,
  jumlah: number,
  sekarang: number,
): Promise<void> {
  await audit(
    ctx,
    "platform",
    "sistem",
    AKSI_AUDIT.keuntunganDepositoDibayar,
    deposit.nomorReferensi,
    `Imbal hasil ${formatRupiah(jumlah)} untuk siklus ke-${siklusBerlaku(deposit, sekarang)}.`,
  );
}

/** Validator tenor yang dipakai mutation admin bila perlu. */
export const tenorValidator = v.union(
  v.literal(1),
  v.literal(3),
  v.literal(6),
  v.literal(8),
  v.literal(12),
);
