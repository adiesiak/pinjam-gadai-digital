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

import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { formatRupiah } from "../lib/money";
import { formatTanggalWIB } from "../lib/waktu";
import { tanggalJatuhTempoDeposit } from "../lib/depositoPendana";
import {
  jatuhTempoDeposit,
  jadwalImbalDeposit,
  bayarSatu,
  keuntunganPenuh,
  keuntunganSeharusnya,
  mulaiBerjalan,
  pesanHariAlokasiTidakValid,
  siklusBerlaku,
  tarifTersimpan,
} from "./depositoMesin";
import { requireAdminSession, requireBukanPratinjau } from "./adminAuthz";
import { AKUN_DANA_CLEARING, AKUN_PLATFORM_SPREAD } from "./ledger";
import { audit } from "./system";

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
      .filter(
        (d) => d.tenorBulan !== undefined || d.modeTenor === "ikuti_pinjaman",
      )
      .filter((d) => (args.hanyaAktif === true ? d.dikreditkanPada !== undefined : true))
      .sort((a, b) => b._creationTime - a._creationTime)
      .slice(0, BATAS_BARIS);

    const baris = [];
    for (const d of deposito) {
      const akun = await ctx.db.get(d.danaId);
      const penuh = keuntunganPenuh(d);
      const sudahDibayar = d.keuntunganDibayarkan ?? 0;
      const seharusnya = keuntunganSeharusnya(d, sekarang);
      const ikutiTertunda =
        d.tenorBulan === undefined && d.modeTenor === "ikuti_pinjaman";
      const jatuhTempo =
        d.tenorBulan !== undefined ? jatuhTempoDeposit(d) : null;
      // `berjalan` = pokok benar-benar terkunci. Setoran yang masih
      // `menunggu_verifikasi` BELUM mengunci apa pun, jadi tidak dihitung
      // berjalan — sebelumnya panel menulis "SELESAI" untuk setoran baru,
      // yang menyesatkan admin menjadi mengira prosesnya sudah tuntas.
      const sudahKredit = d.dikreditkanPada !== undefined && d.status === "terverifikasi";
      // Setoran "ikuti pinjaman" yang belum disalurkan tetap terkunci (pokok
      // ditahan) walau belum punya tenor.
      const berjalan =
        sudahKredit &&
        (ikutiTertunda || (jatuhTempo !== null && sekarang < jatuhTempo));

      baris.push({
        _id: d._id,
        nomorReferensi: d.nomorReferensi,
        emailDana: akun?.email ?? null,
        namaDana: akun?.name ?? null,
        jumlah: d.jumlah,
        tenorBulan: d.tenorBulan ?? null,
        modeTenor: d.modeTenor ?? "tetap",
        menungguPenyaluran: sudahKredit && ikutiTertunda,
        tarifPersenPerSiklus:
          d.tenorBulan !== undefined ? tarifTersimpan(d) : null,
        caraCairKeuntungan: d.caraCairKeuntungan ?? "akhir",
        jenisPenempatan: d.jenisPenempatan ?? "pribadi",
        marginPersenPerSiklus: d.marginPersenPerSiklus ?? null,
        nomorKontrak: d.nomorKontrak ?? null,
        grupSetoran: d.grupSetoran ?? null,
        status: d.status,
        dikreditkanPada: d.dikreditkanPada ?? null,
        tanggalAlokasi: d.tanggalAlokasi ?? null,
        /** Hari mulai berjalan yang dipakai mesin (alokasi atau waktu kredit). */
        mulaiPada: mulaiBerjalan(d),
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
        siklusBerlaku:
          berjalan && d.tenorBulan !== undefined
            ? siklusBerlaku(d, sekarang)
            : 0,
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
        /** Jadwal pencairan imbal: tiap 30 hari sejak hari alokasi + pelunasan jatuh tempo. */
        jadwalImbal:
          d.status === "ditolak" ? [] : jadwalImbalDeposit(d),
      });
    }

    const aktif = baris.filter((b) => b.berjalan);
    const terverifikasi = semua.filter((d) => d.status === "terverifikasi");
    const terverifikasiDeposito = terverifikasi.filter(
      (d) => d.tenorBulan !== undefined,
    );
    const terverifikasiNonDeposito = terverifikasi.filter(
      (d) => d.tenorBulan === undefined,
    );
    const menunggu = semua.filter((d) => d.status === "menunggu_verifikasi");
    return {
      sekarang,
      baris,
      terpotong: deposito.length >= BATAS_BARIS,
      ringkasan: {
        /** Uang masuk dari pendana: semua setoran terverifikasi, termasuk setoran lama non-deposito. */
        totalUangMasuk: terverifikasi.reduce((n, d) => n + d.jumlah, 0),
        jumlahUangMasuk: terverifikasi.length,
        /** Rincian uang masuk: deposito ber-tenor. */
        totalUangMasukDeposito: terverifikasiDeposito.reduce(
          (n, d) => n + d.jumlah,
          0,
        ),
        jumlahUangMasukDeposito: terverifikasiDeposito.length,
        /** Rincian uang masuk: setoran lama tanpa tenor. */
        totalUangMasukNonDeposito: terverifikasiNonDeposito.reduce(
          (n, d) => n + d.jumlah,
          0,
        ),
        jumlahUangMasukNonDeposito: terverifikasiNonDeposito.length,
        setoranMenunggu: menunggu.length,
        nominalMenunggu: menunggu.reduce((n, d) => n + d.jumlah, 0),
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
 * Admin menetapkan atau mengoreksi hari alokasi satu deposito.
 *
 * Hari alokasi adalah tanggal uang mulai bekerja: jatuh tempo dan jadwal imbal
 * dihitung dari tanggal ini. Pemilik memakainya untuk menyelaraskan pencairan
 * dengan tanggal sebenarnya, misalnya setoran yang baru dicatat beberapa hari
 * setelah dana diterima.
 *
 * Yang dijaga:
 *  - hanya setoran terverifikasi ber-tenor yang sudah dikreditkan;
 *  - imbal yang sudah dibayarkan menutup pintu koreksi: menggeser tanggal
 *    setelah ada pembayaran bisa membuat hak yang sudah dibayar melebihi
 *    kewajiban baru;
 *  - tanggal tidak boleh di masa depan dan tidak boleh terlalu jauh di masa
 *    lalu (data lama bisa baru dicatat belakangan, jadi tanggal yang
 *    ditetapkan pemilik boleh mendahului waktu pencatatan);
 *  - setiap perubahan tercatat di Audit Trail.
 */
export const aturHariAlokasi = mutation({
  args: {
    depositId: v.id("deposits"),
    tanggalAlokasi: v.number(),
  },
  handler: async (ctx, args) => {
    const { userId: adminId, user: admin } = await requireAdminSession(ctx);
    await requireBukanPratinjau(ctx);

    const d = await ctx.db.get(args.depositId);
    if (d === null) throw new Error("Setoran tidak ditemukan.");
    if (d.tenorBulan === undefined) {
      throw new Error(
        d.modeTenor === "ikuti_pinjaman"
          ? "Setoran mengikuti tenor pinjaman; hari alokasi diatur saat admin menyalurkan dana."
          : "Setoran ini bukan deposito ber-tenor; hari alokasi tidak berlaku.",
      );
    }
    if (d.status !== "terverifikasi" || d.dikreditkanPada === undefined) {
      throw new Error(
        "Hari alokasi hanya dapat diatur untuk deposito yang sudah terverifikasi dan dikreditkan.",
      );
    }
    if ((d.keuntunganDibayarkan ?? 0) > 0) {
      throw new Error(
        "Imbal hasil deposito ini sudah dibayarkan; hari alokasi tidak dapat diubah lagi.",
      );
    }

    const sekarang = Date.now();
    const pesan = pesanHariAlokasiTidakValid(
      args.tanggalAlokasi,
      sekarang,
    );
    if (pesan !== null) throw new Error(pesan);

    const mulaiLama = mulaiBerjalan(d);
    const jatuhTempo = tanggalJatuhTempoDeposit(
      args.tanggalAlokasi,
      d.tenorBulan,
    );

    await ctx.db.patch(args.depositId, {
      tanggalAlokasi: args.tanggalAlokasi,
      jatuhTempo,
    });
    await audit(
      ctx,
      adminId,
      admin.email ?? admin.name ?? "admin",
      "deposit_hari_alokasi_diubah",
      d.nomorReferensi,
      `Hari alokasi ${d.nomorReferensi}: ${formatTanggalWIB(mulaiLama)} → ` +
        `${formatTanggalWIB(args.tanggalAlokasi)}. Jatuh tempo menjadi ` +
        `${formatTanggalWIB(jatuhTempo)}.`,
    );

    // Dampak langsung koreksi hari alokasi: bila hari dimundurkan melewati
    // tanggal siklus, satu/lebih siklus menjadi tertunggak dan cron harian
    // (07.05 WIB) akan membayarnya pada proses berikutnya. Angka ini dikirim
    // agar UI bisa menunjukkan akibatnya, bukan sekadar "tersimpan".
    const sesudah = {
      ...d,
      tanggalAlokasi: args.tanggalAlokasi,
      jatuhTempo,
    };
    const seharusnyaDibayar = keuntunganSeharusnya(sesudah, sekarang);
    const sudahDibayar = d.keuntunganDibayarkan ?? 0;
    return {
      ok: true as const,
      jatuhTempo,
      mulaiPada: args.tanggalAlokasi,
      siklusBerlaku: siklusBerlaku(sesudah, sekarang),
      seharusnyaDibayar,
      sudahDibayar,
      tertunggak: Math.max(0, seharusnyaDibayar - sudahDibayar),
    };
  },
});

/**
 * Admin membayar imbal deposito secara MANUAL.
 *
 * Aturan pemilik 2 Jan 2027: imbal deposito tidak lagi dibayar otomatis oleh
 * cron. Admin menekan "Bayar imbal" untuk satu deposito; yang dibayar adalah
 * SELISIH antara hak yang sudah jatuh tempo (`keuntunganSeharusnya`) dan yang
 * sudah dibayar. Aman ditekan berulang: tidak pernah membayar dua kali.
 */
export const bayarImbalDeposit = mutation({
  args: { depositId: v.id("deposits") },
  handler: async (ctx, { depositId }) => {
    const { userId: adminId, user: admin } = await requireAdminSession(ctx);
    await requireBukanPratinjau(ctx);

    const d = await ctx.db.get(depositId);
    if (d === null) throw new Error("Setoran tidak ditemukan.");
    if (d.tenorBulan === undefined) {
      throw new Error("Setoran ini bukan deposito ber-tenor; tidak punya kewajiban imbal.");
    }
    if (d.status !== "terverifikasi") {
      throw new Error("Hanya deposito terverifikasi yang dapat dibayar imbalnya.");
    }

    const sekarang = Date.now();
    const n = await bayarSatu(ctx, d, sekarang);
    if (n.total > 0) {
      await ctx.scheduler.runAfter(
        0,
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        {
          depositId: d._id,
          peristiwa: "imbal_dibayar" as const,
          jumlah: n.total,
        },
      );
      await audit(
        ctx,
        adminId,
        admin.email ?? admin.name ?? "admin",
        "deposit_imbal_dibayar_manual",
        d.nomorReferensi,
        `Imbal ${formatRupiah(n.total)} dibayar manual untuk ${d.nomorReferensi} ` +
          `(kliring ${formatRupiah(n.dariKliring)}, subsidi ${formatRupiah(n.dariSubsidi)}).`,
      );
    }
    return {
      ok: true as const,
      dibayar: n.total,
      dariKliring: n.dariKliring,
      dariSubsidi: n.dariSubsidi,
    };
  },
});

/**
 * Selaraskan `jatuhTempo` yang TERSIMPAN dengan rumus mesin deposito.
 *
 * Kenapa perlu: sebelum satu rumus dipakai bersama, baris hasil `requestDeposit`
 * atau setoran lama bisa menyimpan jatuh tempo yang dihitung dengan cara
 * berbeda dari `mulaiBerjalan + tenor x 30 hari`. Angka itu adalah field
 * TURUNAN (bukan uang): penguncian pokok, jadwal imbal, dan cron selalu
 * menghitung ulang, tetapi riwayat dan panel admin membaca field tersimpan.
 *
 * Idempoten: baris yang sudah cocok tidak disentuh; menjalankan dua kali tidak
 * mengubah apa pun dan tidak menambah audit kedua kalinya.
 */
export const perbaikiJatuhTempoTersimpan = mutation({
  args: {},
  handler: async (ctx) => {
    const { userId: adminId, user: admin } = await requireAdminSession(ctx);
    await requireBukanPratinjau(ctx);

    const semua = await ctx.db.query("deposits").collect();
    const berTenor = semua.filter((d) => d.tenorBulan !== undefined);
    const rincian: Array<{
      depositId: string;
      nomorReferensi: string;
      lama: number | null;
      baru: number;
    }> = [];

    for (const d of berTenor) {
      const benar = jatuhTempoDeposit(d);
      if (d.jatuhTempo === benar) continue;
      await ctx.db.patch(d._id, { jatuhTempo: benar });
      rincian.push({
        depositId: d._id,
        nomorReferensi: d.nomorReferensi,
        lama: d.jatuhTempo ?? null,
        baru: benar,
      });
    }

    if (rincian.length > 0) {
      await audit(
        ctx,
        adminId,
        admin.email ?? admin.name ?? "admin",
        "deposit_jatuh_tempo_diselaraskan",
        `deposits:${rincian.length}`,
        `Jatuh tempo tersimpan diselaraskan untuk ${rincian.length} deposito: ` +
          rincian
            .map(
              (b) =>
                `${b.nomorReferensi} ${b.lama === null ? "kosong" : formatTanggalWIB(b.lama)} -> ${formatTanggalWIB(b.baru)}`,
            )
            .join("; ") +
          ". Field turunan; saldo, jurnal, dan kewajiban imbal tidak berubah.",
      );
    }

    return {
      ok: true as const,
      diperiksa: berTenor.length,
      diperbaiki: rincian.length,
      rincian,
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
