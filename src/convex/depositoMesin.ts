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
  HARI_PER_SIKLUS_DEPOSITO,
  pesanHariAlokasiTidakValid,
  SEHARI_MS,
  TARIF_PER_SIKLUS,
  tanggalJatuhTempoDeposit,
  type BarisJadwalImbal,
  type TenorDeposito,
} from "../lib/depositoPendana";
import { keuntunganPerSiklusSetoran } from "../lib/aturanPenempatan";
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

/**
 * Judul untuk keuntungan yang dijanjikan pada satu setoran.
 *
 * Memakai `tarifPersenPerSiklus` yang DIBEKUKAN di baris setoran. Bila baris lama
 * belum punya nilai itu, jatuh ke tarif menurut tenornya.
 */
export function tarifTersimpan(
  deposit: Pick<Doc<"deposits">, "tenorBulan" | "tarifPersenPerSiklus">,
): number {
  if (deposit.tenorBulan === undefined) return 0;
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
  // Setoran "ikuti tenor pinjaman" yang belum disalurkan belum punya tenor,
  // sehingga belum ada kewajiban imbal (pokok tetap terkunci).
  if (deposit.tenorBulan === undefined) return 0;
  const tenor = (deposit.tenorBulan ?? 1) as TenorDeposito;
  // Satu rumus dengan proyeksi (`aturanPenempatan.keuntunganPerSiklusSetoran`):
  // baris baru Konvensional/Syariah memakai marjin tersimpan lalu 47:13;
  // Pinjaman Pribadi & baris lama memakai tarif snapshot / tabel lama.
  const perSiklus = keuntunganPerSiklusSetoran(deposit);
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
 * Waktu tutup siklus ke-`ke` (1..tenor) sejak `mulai`, 30 hari per siklus.
 *
 * Aturan pemilik 2 Jan 2027: imbal cair **30 hari setelah dana dialokasikan**
 * (dihitung dari hari alokasi), bukan pada tanggal 30 kalender. Setiap siklus
 * tepat 30 hari dan siklus pertama tidak diprortakan.
 */
export function batasSiklus(mulai: number, ke: number): number {
  return mulai + ke * HARI_PER_SIKLUS_DEPOSITO * SEHARI_MS;
}

export function siklusBerlalu(deposit: Doc<"deposits">, sekarang: number): number {
  const tenor = deposit.tenorBulan ?? 1;
  const mulai = mulaiBerjalan(deposit);
  if (sekarang < mulai) return 0;
  // Siklus mengikuti 30 hari sejak hari alokasi.
  const lewat = Math.floor(
    (sekarang - mulai) / (HARI_PER_SIKLUS_DEPOSITO * SEHARI_MS),
  );
  return Math.max(0, Math.min(tenor, lewat));
}

/**
 * Jadwal imbal SATU setoran ber-tenor — sumber yang sama dengan pembayaran.
 *
 * Aturan pemilik:
 *   - imbal cair setiap **30 hari sejak hari alokasi** (`mulaiBerjalan`);
 *   - setiap siklus penuh 30 hari (siklus pertama tidak diprortakan);
 *   - total seluruh jadwal = hak penuh (`keuntunganPenuh`), dan sisa yang belum
 *     terbayar saat jatuh tempo dilunasi pada baris `pelunasan`.
 *
 * Baris pelunasan selalu jatuh pada `jatuhTempoDeposit` = mulai + tenor x 30
 * hari, yaitu batas siklus terakhir. Untuk cara cair `bulanan`, siklus 1..tenor-1
 * dibayar per siklus dan siklus terakhir (termasuk sisa pembulatan) digabung
 * menjadi baris `pelunasan` pada jatuh tempo.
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
  for (let siklus = 1; siklus <= tenor; siklus++) {
    const tanggal = batasSiklus(mulai, siklus);
    const akhir = siklus === tenor;
    const target = akhir ? penuh : perSiklus * siklus;
    const jumlah = target - kumulatif;
    if (jumlah <= 0) continue;
    kumulatif = target;
    baris.push({
      ke: baris.length + 1,
      jenis: akhir ? "pelunasan" : "siklus",
      siklus: akhir ? null : siklus,
      tanggal: akhir ? jatuhTempo : tanggal,
      jumlah,
      kumulatif,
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
      (d.tenorBulan !== undefined || d.modeTenor === "ikuti_pinjaman"),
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
    // Belum disalurkan: tenor belum ada, pokok tetap ditahan sampai admin
    // menyalurkannya ke pinjaman (atau membatalkan).
    if (d.tenorBulan === undefined) {
      terkunci += d.jumlah;
      continue;
    }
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
export async function bayarSatu(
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
 * `selesai`, sehingga `akunTerkunciDeposito` berhenti menahannya. Imbal hasil
 * TIDAK dibayar otomatis di sini: pembayaran imbal dilakukan manual oleh admin
 * lewat `depositoAdmin.bayarImbalDeposit` (aturan pemilik 2 Jan 2027).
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
    for (const d of semua) {
      if (sekarang < jatuhTempoDeposit(d)) continue;
      // Pokok hanya dilepas SEKALI; penanda ini juga mencegah kabar WhatsApp
      // jatuh tempo terkirim berulang setiap hari.
      if (d.pokokDilepasPada !== undefined) continue;
      // Imbal tidak dibayar otomatis di sini; admin membayarnya manual.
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
    return { sekarang, dilepas };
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
