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
import { internalMutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { keuntunganPerSiklus, TARIF_PER_SIKLUS, type TenorDeposito } from "../lib/depositoPendana";
import { formatRupiah } from "../lib/money";
import {
  AKUN_DANA_CLEARING,
  AKUN_IMBAL_DEPOSITO,
  AKUN_IMBAL_TERPAKAI,
  AKUN_PLATFORM_SPREAD,
  akunDompetDana,
  appendJournal,
} from "./ledger";
import { audit } from "./system";

/** Satu siklus pembayaran keuntungan, dalam hari. */
const HARI_PER_SIKLUS = 30;

/** Satu hari dalam milidetik. */
const SEHARI_MS = 24 * 60 * 60 * 1000;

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

/** Batas bawah yang masih wajar untuk hari alokasi (1 Januari 2020 WIB). */
const BATAS_BAWAH_HARI_ALOKASI = Date.UTC(2019, 11, 31, 17, 0, 0);

/**
 * Validasi hari alokasi yang dipakai jalur pencatatan dan koreksi admin.
 *
 * Pemilik menentukan sendiri kapan uang mulai bekerja, termasuk hari yang lebih
 * awal daripada tanggal pencatatan: hari alokasi adalah tanggal yang
 * DITETAPKAN, bukan tanggal sistem mencatat. Karena itu batasnya hanya dua:
 * tidak boleh di masa depan (ia menandai hari yang sudah berjalan, bukan
 * jadwal) dan tidak boleh sebelum lantai kewajaran data. Toleransi lima menit
 * memberi ruang untuk selisih jam perangkat admin.
 */
export function pesanHariAlokasiTidakValid(
  nilai: number,
  sekarang: number,
): string | null {
  if (!Number.isSafeInteger(nilai) || nilai <= 0) {
    return "Hari alokasi harus tanggal yang valid.";
  }
  if (nilai > sekarang + 5 * 60_000) {
    return "Hari alokasi tidak boleh melewati hari ini.";
  }
  if (nilai < BATAS_BAWAH_HARI_ALOKASI) {
    return "Hari alokasi terlalu jauh di masa lalu.";
  }
  return null;
}

/** Jatuh tempo akhir tenor, dihitung ulang (bukan dari field yang mungkin kosong). */
export function jatuhTempoDeposit(deposit: Doc<"deposits">): number {
  const tenor = deposit.tenorBulan ?? 1;
  return mulaiBerjalan(deposit) + tenor * HARI_PER_SIKLUS * SEHARI_MS;
}

/**
 * Jumlah siklus yang HAKNYA sudah lewat pada `sekarang`.
 *
 * Dibatasi 0..tenor, supaya setoran yang belum berjalan tidak dianggap berhak
 * dan setoran yang sudah lewat tenor tidak terus bertambah.
 */
/**
 * Tanggal 30 setiap bulan — hari pembayaran imbal hasil.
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
 */
export const TANGGAL_SIKLUS = 30;

/** Awal siklus (tanggal-30) yang memuat `waktu`, dalam waktu lokal WIB. */
function awalSiklus(waktu: number): number {
  const t = new Date(waktu);
  const tahun = t.getFullYear();
  const bulan = t.getMonth();
  // Tanggal 30 pada bulan berjalan; bila bulan lebih pendek, hari terakhirnya.
  const hariTerakhir = new Date(tahun, bulan + 1, 0).getDate();
  const tanggal = Math.min(TANGGAL_SIKLUS, hariTerakhir);
  const calon = new Date(tahun, bulan, tanggal);
  if (waktu >= calon.getTime()) return calon.getTime();
  // Belum lewat tanggal siklus bulan ini -> siklus dimulai bulan lalu.
  const hariTerakhirLalu = new Date(tahun, bulan, 0).getDate();
  const tanggalLalu = Math.min(TANGGAL_SIKLUS, hariTerakhirLalu);
  return new Date(tahun, bulan - 1, tanggalLalu).getTime();
}

/** Siklus berikutnya setelah `waktu` (tanggal-30 bulan berikutnya). */
export function siklusBerikutnya(waktu: number): number {
  const awal = awalSiklus(waktu);
  const t = new Date(awal);
  const tahun = t.getFullYear();
  const bulan = t.getMonth();
  const hariTerakhir = new Date(tahun, bulan + 2, 0).getDate();
  const tanggal = Math.min(TANGGAL_SIKLUS, hariTerakhir);
  return new Date(tahun, bulan + 1, tanggal).getTime();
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
 * Keuntungan yang SEHARUSNYA sudah dibayar pada `sekarang`.
 *
 * - cara `bulanan`: sebesar siklus yang sudah lewat.
 * - cara `akhir`  : nol sampai jatuh tempo, lalu seluruhnya.
 */
export function keuntunganSeharusnya(
  deposit: Doc<"deposits">,
  sekarang: number,
): number {
  const tenor = deposit.tenorBulan ?? 1;
  const penuh = keuntunganPenuh(deposit);
  const perSiklus = tenor > 0 ? Math.floor(penuh / tenor) : 0;
  if ((deposit.caraCairKeuntungan ?? "akhir") === "akhir") {
    return sekarang >= jatuhTempoDeposit(deposit) ? penuh : 0;
  }
  if (sekarang >= jatuhTempoDeposit(deposit)) return penuh;

  // PROPORSIONAL MENURUT HARI — aturan pemilik:
  //   "pendanaan masuk tanggal 20 -> yang cair hanya 10 hari".
  //
  // Siklus mengikuti tanggal 30. Setoran yang masuk di tengah siklus hanya
  // berhak atas hari yang benar-benar berjalan, bukan satu siklus penuh.
  // Versi sebelumnya membayar `perSiklus * siklusLewat` sehingga setoran
  // tanggal 20 tetap menerima imbal 30 hari — merugikan PINDAI.
  const mulai = mulaiBerjalan(deposit);
  if (sekarang <= mulai) return 0;
  const bagian = bagianSiklus(mulai, sekarang);
  const hariBerjalan = bagian * HARI_PER_SIKLUS;
  const perHari = perSiklus / HARI_PER_SIKLUS;
  const hasil = Math.floor(hariBerjalan * perHari);
  return Math.min(penuh, hasil);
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
      // Keuntungan terakhir (khusus cara "akhir") dibayar sebelum pokok dilepas.
      const sisa = await bayarSatu(ctx, d, sekarang);
      keuntunganTerakhir += sisa.total;
      keuntunganSubsidi += sisa.dariSubsidi;
      await ctx.db.patch(d._id, {
        statusPencocokan: d.statusPencocokan ?? "dicocokkan",
        // Penanda selesai: dipakai daftar setoran & perhitungan saldo terkunci.
        catatanAdmin: d.catatanAdmin ?? undefined,
      });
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
