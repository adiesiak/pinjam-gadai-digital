import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireAdminSession } from "./adminAuthz";
import { dendaAngsuran, hariTerlambatAngsuran } from "../lib/angsuran";
import { tarifDendaBerlaku } from "./system";
import type { Rupiah } from "../lib/money";

/**
 * ===========================================================================
 * ANTREAN ADMIN — payload RINGKAS untuk aplikasi
 * ===========================================================================
 * `admin:adminOverview` mengembalikan SELURUH pinjaman lengkap dengan hitungan
 * bunga; payload itu berat untuk HP dan memuat data yang tidak dibutuhkan
 * antrean. Query di sini hanya mengembalikan baris yang MENUNGGU keputusan,
 * dengan field seperlunya.
 *
 * Penjagaan tetap sama dengan panel web: `requireAdminSession` (admin + TOTP
 * per sesi). Aplikasi tidak boleh punya jalan pintas yang tidak dimiliki web.
 */

const PERLU_KEPUTUSAN = new Set(["diajukan", "sedang_direview"]);
const SIAP_CAIR = new Set(["disetujui"]);

/** Antrean pengajuan pinjaman: yang perlu diputuskan + yang siap dicairkan. */
export const pinjaman = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminSession(ctx);
    const loans = await ctx.db.query("loans").collect();
    const baris = [];
    for (const l of loans) {
      const perlu = PERLU_KEPUTUSAN.has(l.status);
      const cair = SIAP_CAIR.has(l.status);
      if (!perlu && !cair) continue;
      const peminjam = await ctx.db.get(l.userId);
      const namaPendana =
        l.pendanaId === undefined
          ? (l.pendanaNama ?? null)
          : ((await ctx.db.get(l.pendanaId))?.name ?? l.pendanaNama ?? null);
      baris.push({
        id: String(l._id),
        nomorReferensi: l.nomorReferensi,
        namaLengkap: l.namaLengkap,
        email: peminjam?.email ?? null,
        pokokPinjaman: l.pokokPinjaman,
        pokokDiajukan: l.pokokDiajukan ?? l.pokokPinjaman,
        tenorHari: l.tenorHari,
        tenorBulan: l.tenorBulan ?? null,
        status: l.status,
        kanal: (l as { kanalPengajuan?: "web" | "bot" }).kanalPengajuan ?? "web",
        tujuan: l.tujuan,
        catatanPeminjam: l.catatanPeminjam ?? null,
        namaBank: l.namaBank ?? null,
        nomorRekening: l.nomorRekening,
        pendanaNama: namaPendana,
        dibuatPada: l._creationTime,
      });
    }
    baris.sort((a, b) => a.dibuatPada - b.dibuatPada);
    return { jumlah: baris.length, baris };
  },
});

/** Antrean pengajuan gadai: yang perlu dinilai/diputuskan. */
export const gadai = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminSession(ctx);
    const pawns = await ctx.db.query("pawns").collect();
    const baris = [];
    for (const p of pawns) {
      if (!["diajukan", "sedang_dinilai", "disetujui"].includes(p.status)) continue;
      const peminjam = await ctx.db.get(p.userId);
      baris.push({
        id: String(p._id),
        nomorReferensi: p.nomorReferensi,
        namaLengkap: p.namaLengkap,
        email: peminjam?.email ?? null,
        status: p.status,
        nilaiTaksiran: p.nilaiTaksiran ?? null,
        pokokGadai: p.pokokGadai ?? null,
        alamatPenilaian: p.alamatPenilaian,
        dibuatPada: p._creationTime,
      });
    }
    baris.sort((a, b) => a.dibuatPada - b.dibuatPada);
    return { jumlah: baris.length, baris };
  },
});

/**
 * Denda berjalan per pinjaman — dasar layar keringanan denda.
 *
 * Angka dihitung SERVER memakai rumus yang sama dengan penagihan
 * (`lib/angsuran.ts`), bukan diperkirakan aplikasi. Hanya pinjaman `didanai`
 * yang punya denda berjalan; pembebasan hanya berlaku untuk pinjaman itu.
 */
export const denda = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminSession(ctx);
    const tarif = await tarifDendaBerlaku(ctx);
    const loans = await ctx.db.query("loans").collect();
    const sekarang = Date.now();
    const baris = [];
    for (const l of loans) {
      if (l.status !== "didanai") continue;
      const angsuran = await ctx.db
        .query("angsuran")
        .withIndex("by_loan", (q) => q.eq("loanId", l._id))
        .collect();
      let total = 0;
      let hariMaks = 0;
      for (const a of angsuran) {
        if (a.status === "lunas") continue;
        const hari = hariTerlambatAngsuran(a.jatuhTempoPada, sekarang);
        if (hari <= 0) continue;
        // Dasar denda = sisa tagihan angsuran itu, BUKAN pokok pinjaman penuh.
        const sisa = Math.max(0, a.total - (a.dibayarSebagian ?? 0));
        total += dendaAngsuran(sisa as Rupiah, a.jatuhTempoPada, sekarang, tarif);
        if (hari > hariMaks) hariMaks = hari;
      }
      if (total <= 0) continue;
      baris.push({
        loanId: String(l._id),
        nomorReferensi: l.nomorReferensi,
        namaLengkap: l.namaLengkap,
        hariTerlambat: hariMaks,
        dendaBerjalan: total,
        dendaDibebaskan: l.dendaDibebaskan ?? 0,
        pokokPinjaman: l.pokokPinjaman,
      });
    }
    baris.sort((a, b) => b.hariTerlambat - a.hariTerlambat);
    return { jumlah: baris.length, tarifPerHari: tarif, baris };
  },
});
/** Hitungan ringkas untuk hub admin (tanpa memuat rincian). */
export const hitung = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminSession(ctx);
    const loans = await ctx.db.query("loans").collect();
    const pawns = await ctx.db.query("pawns").collect();
    return {
      pinjamanMenunggu: loans.filter((l) => PERLU_KEPUTUSAN.has(l.status)).length,
      pinjamanSiapCair: loans.filter((l) => SIAP_CAIR.has(l.status)).length,
      gadaiMenunggu: pawns.filter((p) => ["diajukan", "sedang_dinilai"].includes(p.status)).length,
    };
  },
});

/**
 * DAFTAR SELURUH PINJAMAN untuk admin — termasuk yang BERJALAN dan LUNAS.
 *
 * Kenapa kueri baru: `adminAntrean.pinjaman` sengaja hanya mengirim baris yang
 * menunggu keputusan / siap cair (`if (!perlu && !cair) continue`), sehingga
 * pinjaman `didanai` dan `lunas` TIDAK PERNAH sampai ke aplikasi. Admin yang
 * bekerja dari HP jadi tidak bisa melihat portofolio yang sudah berjalan
 * maupun yang sudah selesai; daftar itu hanya ada di web.
 *
 * Sengaja dibuat RAMPING (bukan `admin.adminOverview`): pengguna HP tidak
 * butuh seluruh hitungan bunga per baris, cukup identitas pinjaman + status.
 * Ringkasan dihitung SEBELUM potong `batas`, supaya angka total tidak berubah
 * hanya karena daftar dibatasi.
 *
 * Penjagaan tetap `requireAdminSession` (admin + TOTP per sesi) — sama dengan
 * layar admin lain. Aplikasi tidak boleh punya jalan pintas yang tidak dimiliki web.
 */
export const daftarPinjaman = query({
  args: {
    cari: v.optional(v.string()),
    status: v.optional(
      v.union(
        v.literal("semua"),
        v.literal("berjalan"),
        v.literal("lunas"),
        v.literal("menunggu"),
        v.literal("ditolak"),
      ),
    ),
    batas: v.optional(v.number()),
  },
  handler: async (ctx, { cari, status, batas }) => {
    await requireAdminSession(ctx);
    const loans = await ctx.db.query("loans").collect();
    const users = await ctx.db.query("users").collect();
    const userPer = new Map(users.map((u) => [u._id, u]));

    const pilih = status ?? "semua";
    const kata = (cari ?? "").trim().toLowerCase();
    const BERJALAN = new Set(["didanai"]);
    const DITOLAK = new Set(["ditolak", "dibatalkan"]);

    const cocokStatus = (s: string): boolean => {
      switch (pilih) {
        case "berjalan":
          return BERJALAN.has(s);
        case "lunas":
          return s === "lunas";
        case "menunggu":
          return PERLU_KEPUTUSAN.has(s) || SIAP_CAIR.has(s);
        case "ditolak":
          return DITOLAK.has(s);
        default:
          return true;
      }
    };

    // Satu baris per pinjaman — bukan agregat per peminjam.
    // CATATAN: filter STATUS diterapkan BELAKANGAN (bukan di sini), supaya
    // `ringkasan` tidak ikut berubah saat petugas berpindah tab. Versi pertama
    // menghitung ringkasan dari hasil filter status, sehingga header berbunyi
    // "6 pinjaman · 0 lunas" saat tab Berjalan dibuka — padahal ada 40 pinjaman
    // lunas di data. Salah dan menyesatkan.
    let semuaBaris = loans.map((l) => {
      const u = userPer.get(l.userId);
      return {
        id: String(l._id),
        nomorReferensi: l.nomorReferensi,
        namaLengkap: l.namaLengkap,
        email: u?.email ?? null,
        nomorWhatsApp: u?.nomorWhatsApp ?? null,
        pokokPinjaman: l.pokokPinjaman,
        status: l.status,
        tenorHari: l.tenorHari,
        kanal: l.kanalPengajuan ?? "web",
        /** Waktu pengajuan (data lama memakai _creationTime). */
        diajukanPada: l.diajukanPada ?? l._creationTime,
        didanaiPada: l.didanaiPada ?? null,
        lunasPada: l.lunasPada ?? null,
      };
    });

    if (kata !== "") {
      semuaBaris = semuaBaris.filter(
        (b) =>
          b.namaLengkap.toLowerCase().includes(kata) ||
          b.nomorReferensi.toLowerCase().includes(kata) ||
          (b.email ?? "").toLowerCase().includes(kata) ||
          (b.nomorWhatsApp ?? "").includes(kata),
      );
    }

    // Ringkasan memakai hasil filter PENCARIAN, tetapi TIDAK terpengaruh
    // `status` maupun `batas`: angka header harus sama di ketiga tab.
    const angka = (s: string): number =>
      semuaBaris.filter((b) => b.status === s).reduce((n, b) => n + b.pokokPinjaman, 0);
    const ringkasan = {
      total: semuaBaris.length,
      berjalan: semuaBaris.filter((b) => BERJALAN.has(b.status)).length,
      lunas: semuaBaris.filter((b) => b.status === "lunas").length,
      menunggu: semuaBaris.filter(
        (b) => PERLU_KEPUTUSAN.has(b.status) || SIAP_CAIR.has(b.status),
      ).length,
      ditolak: semuaBaris.filter((b) => DITOLAK.has(b.status)).length,
      pokokBerjalan: angka("didanai"),
      pokokLunas: angka("lunas"),
    };

    // Daftar yang dikirim = hasil filter status, dari himpunan yang sama.
    const baris = semuaBaris.filter((b) => cocokStatus(b.status));

    // Terbaru lebih dulu.
    baris.sort((a, b) => b.diajukanPada - a.diajukanPada);
    const n = Math.min(Math.max(batas ?? 100, 1), 300);
    return { ringkasan, jumlah: baris.length, baris: baris.slice(0, n) };
  },
});

/**
 * DETAIL satu pinjaman untuk admin: identitas pengajuan + jadwal angsuran.
 *
 * Kenapa di sini dan bukan `admin.adminOverview`: overview mengirim SELURUH
 * pinjaman lengkap dengan hitungan bunga — berat untuk HP dan tidak perlu saat
 * admin hanya membuka satu baris. Query ini dibatasi satu pinjaman.
 *
 * Tidak ada mutasi di sini: layar detail hanya membaca. Keputusan pinjaman
 * tetap lewat `adminAntrean.pinjaman` dan dialog review yang sudah diaudit.
 */
export const detailPinjaman = query({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    await requireAdminSession(ctx);
    const loan = await ctx.db.get(loanId);
    if (loan === null) throw new Error("Pinjaman tidak ditemukan.");

    const user = await ctx.db.get(loan.userId);
    const angsuran = await ctx.db
      .query("angsuran")
      .withIndex("by_loan", (q) => q.eq("loanId", loanId))
      .collect();
    angsuran.sort((a, b) => a.nomor - b.nomor);

    const sekarang = Date.now();
    let totalKewajiban = 0;
    let totalDibayar = 0;
    let jumlahLunas = 0;
    let jumlahTerlambat = 0;
    let jatuhTempoBerikutnya: number | null = null;
    for (const a of angsuran) {
      const sisa = Math.max(0, a.total - (a.dibayarSebagian ?? 0));
      totalKewajiban += a.total;
      if (a.status === "lunas") {
        // Angsuran lunas: yang benar-benar masuk = total + denda yang dibayar.
        totalDibayar += a.total + (a.dendaDibayar ?? 0);
        jumlahLunas += 1;
        continue;
      }
      totalDibayar += a.dibayarSebagian ?? 0;
      if (a.jatuhTempoPada < sekarang) jumlahTerlambat += 1;
      if (jatuhTempoBerikutnya === null || a.jatuhTempoPada < jatuhTempoBerikutnya) {
        jatuhTempoBerikutnya = a.jatuhTempoPada;
      }
      void sisa;
    }

    return {
      pinjaman: {
        id: String(loan._id),
        nomorReferensi: loan.nomorReferensi,
        namaLengkap: loan.namaLengkap,
        email: user?.email ?? null,
        nomorWhatsApp: user?.nomorWhatsApp ?? null,
        pokokPinjaman: loan.pokokPinjaman,
        pokokDiajukan: loan.pokokDiajukan ?? loan.pokokPinjaman,
        status: loan.status,
        tenorHari: loan.tenorHari,
        tujuan: loan.tujuan,
        catatanPeminjam: loan.catatanPeminjam ?? null,
        namaBank: loan.namaBank ?? null,
        nomorRekening: loan.nomorRekening,
        kanal: loan.kanalPengajuan ?? "web",
        diajukanPada: loan.diajukanPada ?? loan._creationTime,
        diputuskanPada: loan.diputuskanPada ?? null,
        didanaiPada: loan.didanaiPada ?? null,
        lunasPada: loan.lunasPada ?? null,
        catatanReview: loan.catatanReview ?? null,
      },
      ringkasan: {
        jumlahAngsuran: angsuran.length,
        jumlahLunas,
        jumlahTerlambat,
        totalKewajiban,
        totalDibayar,
        sisaTagihan: Math.max(0, totalKewajiban - totalDibayar),
        jatuhTempoBerikutnya,
      },
      angsuran: angsuran.map((a) => ({
        nomor: a.nomor,
        jatuhTempoPada: a.jatuhTempoPada,
        pokok: a.pokok,
        bunga: a.bunga,
        biayaAdmin: a.biayaAdmin,
        total: a.total,
        status: a.status,
        dibayarPada: a.dibayarPada ?? null,
        dibayarSebagian: a.dibayarSebagian ?? 0,
        dendaDibayar: a.dendaDibayar ?? 0,
      })),
    };
  },
});