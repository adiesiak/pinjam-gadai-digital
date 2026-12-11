/**
 * ===========================================================================
 * DEPOSITO PENDANA — panel admin
 * ===========================================================================
 *
 * Kenapa panel ini ada: penguncian pokok dan pembayaran imbal hasil berjalan
 * otomatis lewat cron, jadi tanpa layar ini pemilik tidak bisa melihat apa yang
 * sedang terjadi pada uang pendana — berapa yang terkunci, siapa yang jatuh
 * tempo kapan, dan apakah ada yang telat bayar.
 *
 * Yang ditampilkan SENGAJA bukan ringkasan saja: daftar per deposito, karena
 * pertanyaan yang paling sering muncul saat ada angka aneh selalu menyangkut
 * SATU pendana tertentu ("kenapa saldo si X tidak bisa ditarik?").
 *
 * Semua angka di sini dihitung dari fungsi yang SAMA dengan mesin pembayaran
 * (`depositoMesin`). Panel tidak boleh punya rumus sendiri: dua rumus untuk
 * kewajiban uang yang sama adalah cara paling cepat membuat angka layar dan
 * angka jurnal berselisih.
 */

import { v } from "convex/values";

import { query } from "./_generated/server";
import {
  jatuhTempoDeposit,
  keuntunganPenuh,
  keuntunganSeharusnya,
  siklusBerlaku,
  tarifTersimpan,
} from "./depositoMesin";
import { requireAdminSession } from "./adminAuthz";
import { AKUN_DANA_CLEARING, AKUN_PLATFORM_SPREAD } from "./ledger";

/** Batas baris yang dikirim supaya panel tidak menarik seluruh riwayat. */
const BATAS_BARIS = 200;

/**
 * Daftar deposito untuk panel admin.
 *
 * `hanyaAktif` menyaring yang pokoknya masih terkunci. Tanpa filter, riwayat
 * setoran lama (yang bukan deposito) akan memenuhi layar dan menyembunyikan
 * yang benar-benar perlu diurus.
 */
export const daftarDeposito = query({
  args: { hanyaAktif: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    await requireAdminSession(ctx);
    const sekarang = Date.now();

    const semua = await ctx.db.query("deposits").collect();
    // Hanya setoran yang MEMILIH tenor yang merupakan deposito. Setoran lama
    // hanya menambah saldo dan tidak punya kewajiban imbal hasil.
    const deposito = semua
      .filter((d) => d.tenorBulan !== undefined)
      .filter((d) => (args.hanyaAktif === true ? d.dikreditkanPada !== undefined : true))
      .sort((a, b) => b._creationTime - a._creationTime)
      .slice(0, BATAS_BARIS);

    const baris = [];
    for (const d of deposito) {
      const akun = await ctx.db.get(d.danaId);
      const penuh = keuntunganPenuh(d);
      const sudahDibayar = d.keuntunganDibayarkan ?? 0;
      const seharusnya = keuntunganSeharusnya(d, sekarang);
      const jatuhTempo = jatuhTempoDeposit(d);
      // `berjalan` = pokok benar-benar terkunci. Setoran yang masih
      // `menunggu_verifikasi` BELUM mengunci apa pun, jadi tidak dihitung
      // berjalan — sebelumnya panel menulis "SELESAI" untuk setoran baru,
      // yang menyesatkan admin menjadi mengira prosesnya sudah tuntas.
      const sudahKredit = d.dikreditkanPada !== undefined && d.status === "terverifikasi";
      const berjalan = sudahKredit && sekarang < jatuhTempo;

      baris.push({
        _id: d._id,
        nomorReferensi: d.nomorReferensi,
        emailDana: akun?.email ?? null,
        namaDana: akun?.name ?? null,
        jumlah: d.jumlah,
        tenorBulan: d.tenorBulan ?? 1,
        tarifPersenPerSiklus: tarifTersimpan(d),
        caraCairKeuntungan: d.caraCairKeuntungan ?? "akhir",
        status: d.status,
        dikreditkanPada: d.dikreditkanPada ?? null,
        /** `menunggu_verifikasi` = belum jadi deposito; pokok belum dikunci. */
        /** Tahap yang dibaca panel: menunggu | berjalan | selesai | ditolak. */
        tahap:
          d.status === "ditolak"
            ? "ditolak"
            : d.status === "menunggu_verifikasi"
              ? "menunggu"
              : berjalan
                ? "berjalan"
                : "selesai",
        berjalan,
        jatuhTempo,
        /** Siklus yang sudah lewat (0..tenor). */
        siklusBerlaku: berjalan ? siklusBerlaku(d, sekarang) : 0,
        keuntunganPenuh: penuh,
        keuntunganDibayar: sudahDibayar,
        keuntunganSeharusnya: seharusnya,
        /**
         * Selisih > 0 berarti cron tertinggal membayar. Admin bisa melihatnya
         * tanpa menunggu putaran berikutnya.
         */
        tertunggak: Math.max(0, seharusnya - sudahDibayar),
        /** Sisa hak yang belum dibayar (bagian yang memang belum jatuh tempo). */
        sisaHak: Math.max(0, penuh - Math.max(sudahDibayar, seharusnya)),
      });
    }

    const aktif = baris.filter((b) => b.berjalan);
    return {
      sekarang,
      baris,
      terpotong: deposito.length >= BATAS_BARIS,
      ringkasan: {
        jumlahDepositoAktif: aktif.length,
        pokokTerkunci: aktif.reduce((n, b) => n + b.jumlah, 0),
        keuntunganDibayar: baris.reduce((n, b) => n + b.keuntunganDibayar, 0),
        keuntunganTertunggak: baris.reduce((n, b) => n + b.tertunggak, 0),
        /** Kewajiban yang belum jatuh tempo — bukan utang jatuh tempo hari ini. */
        sisaKewajiban: aktif.reduce((n, b) => n + b.sisaHak, 0),
      },
    };
  },
});

/**
 * Kesehatan sumber dana imbal hasil.
 *
 * Imbal hasil deposito dibayar dari DUA sumber (lihat `depositoMesin`):
 *  - akun kliring setoran — uang pendana sendiri;
 *  - marjin platform (`PLATFORM_SPREAD_MARGIN`) — SUBSIDI yang ditanggung PINDAI.
 *
 * Angka `subsidi` di sini adalah biaya nyata kebijakan opsi C. Ia perlu terlihat
 * setiap hari, karena bertambah diam-diam setiap kali imbal hasil dibayar.
 */
export const kesehatanKliring = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminSession(ctx);
    const hitung = async (akun: string) => {
      const entries = await ctx.db
        .query("ledger_entries")
        .withIndex("by_akun", (q) => q.eq("akun", akun))
        .collect();
      // Akun SUMBER dan akun PENDAPATAN punya arah saldo yang sama: KREDIT
      // menambah, DEBIT mengurangi. (Dompet pendana kebalikannya — itu dihitung
      // `danaWalletBalance`, bukan di sini.) Pemakaian akun sumber pada jurnal
      // imbal hasil juga memakai kredit, sesuai `appendJournal`.
      let masuk = 0;
      let keluar = 0;
      for (const e of entries) {
        if (e.arah === "kredit") masuk += e.jumlah;
        else keluar += e.jumlah;
      }
      return { masuk, keluar, saldo: masuk - keluar, jumlahEntri: entries.length };
    };

    const kliring = await hitung(AKUN_DANA_CLEARING);
    const platform = await hitung(AKUN_PLATFORM_SPREAD);

    // Subsidi & pemakaian kliring dihitung dari jurnal PEMAKAIAN SUMBER DANA:
    // akun sumber didebit (saldo berkurang) saat uangnya dipakai membayar imbal.
    // Arahnya DEBIT karena sumber bertambah lewat kredit — aturan itu diuji di
    // `arahLedger.convex.test.ts`, bukan ditebak.
    const imbal = await ctx.db.query("ledger_entries").collect();
    let subsidi = 0;
    let dibayarKliring = 0;
    for (const e of imbal) {
      if (e.jenis !== "deposit_yield" || e.arah !== "debit") continue;
      if (e.akun === AKUN_PLATFORM_SPREAD) subsidi += e.jumlah;
      if (e.akun === AKUN_DANA_CLEARING) dibayarKliring += e.jumlah;
    }

    return {
      akun: AKUN_DANA_CLEARING,
      masuk: kliring.masuk,
      keluar: kliring.keluar,
      // Saldo kliring bisa NEGATIF setelah subsidi: itu artinya uang setoran
      // sudah habis dipakai dan sisanya ditanggung marjin platform.
      saldo: kliring.saldo,
      jumlahEntri: kliring.jumlahEntri,
      platformSpreadSaldo: platform.saldo,
      /** Total imbal hasil yang dibayar dari uang pendana sendiri. */
      dibayarDariKliring: dibayarKliring,
      /** Total imbal hasil yang ditanggung PINDAI (biaya kebijakan opsi C). */
      subsidi,
    };
  },
});
