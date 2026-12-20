import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";

import {
  KREDIT_BARANG_POKOK_MAKS,
  KREDIT_PRICING,
  KREDIT_TENOR_PENGAJUAN_OPTIONS,
  pokokKreditBarangDalamBatas,
  quoteKreditBarang,
  type KreditBarangQuote,
} from "../lib/kredit";
import { ROLES, type KreditStatusValue } from "./schema";
import { requireAdminSession, requireBukanPratinjau } from "./adminAuthz";
import { audit, getConfig } from "./system";
import { requireGerbangLokasi } from "./lokasi";
import { ensureKodePeminjam } from "./peminjamCode";
import { requireKycTerverifikasi } from "./kyc";
import {
  ambilHasilIdempoten,
  kunciIdempotensiValidator,
  simpanHasilIdempoten,
} from "./idempotensi";
import { formatRupiah } from "../lib/money";
import { tarifBulananDariConfig } from "../lib/system-config";
import { kodeTanggalWIB } from "../lib/waktu";
import { rejectUnverifiedMoneyMovement } from "./paymentGuard";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";

/** Gate: pengguna yang sudah masuk (sesi valid). */
async function penggunaMasuk(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  if (userId === null) throw new Error("Harus masuk terlebih dahulu.");
  const user = await ctx.db.get(userId);
  if (user === null) throw new Error("Pengguna tidak ditemukan.");
  // Super Admin boleh membuka dashboard nasabah untuk menguji fitur (permintaan pemilik produk).
  if (user.isAnonymous === true) {
    throw new Error("Akun tamu hanya dapat melihat informasi. Masuk dengan akun terverifikasi untuk mengakses data dan transaksi.");
  }
  return { userId, user };
}

/** Gate: Peminjam. Akun warisan berperan penyedia dana diperlakukan sebagai Peminjam. */
async function peminjamMasuk(ctx: QueryCtx) {
  return await penggunaMasuk(ctx);
}

/** Gate: admin (tim PINDAI) — untuk verifikasi pengajuan kredit barang. */
async function adminMasuk(ctx: QueryCtx) {
  return (await requireAdminSession(ctx)).userId;
}

/** Nomor referensi kredit barang — mis. KRD-20260927-7QK2. */
function nomorReferensiKredit(now: number): string {
  const tanggal = kodeTanggalWIB(now);
  const suffix = Array.from({ length: 4 }, () =>
    "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".charAt(Math.floor(Math.random() * 32)),
  ).join("");
  return `KRD-${tanggal}-${suffix}`;
}

/** Ringkasan satu pengajuan kredit barang + rincian yang diturunkan dari pricing engine. */
function ringkasKredit(row: Doc<"kreditBarang">, dibayarBulan = 0) {
  let quote: KreditBarangQuote | null = null;
  try {
    quote = quoteKreditBarang({
      hargaBarang: row.hargaBarang,
      dpPersen: row.dpPersen,
      tenorBulan: row.tenorBulan,
      marginPersenPerBulan: row.marginPersenPerBulan,
      tarif: row.tarifBulanan ?? null,
    });
  } catch {
    quote = null;
  }

  let sisaPokokKredit = 0;
  let kewajibanSisa = 0;
  let cicilanBerikut: { bulan: number; pokok: number; margin: number; total: number } | null = null;
  if (quote !== null) {
    for (const r of quote.jadwal) {
      if (r.bulan > dibayarBulan) {
        sisaPokokKredit += r.pokok;
        kewajibanSisa += r.total;
      }
    }
    const berikut = quote.jadwal[dibayarBulan];
    if (berikut !== undefined) {
      cicilanBerikut = { bulan: berikut.bulan, pokok: berikut.pokok, margin: berikut.margin, total: berikut.total };
    }
  }

  return {
    _id: row._id,
    _creationTime: row._creationTime,
    nomorReferensi: row.nomorReferensi,
    namaBarang: row.namaBarang,
    kategori: row.kategori,
    merchant: row.merchant,
    tautanBarang: row.tautanBarang ?? null,
    hargaBarang: row.hargaBarang,
    dpPersen: row.dpPersen,
    tenorBulan: row.tenorBulan,
    marginPersenPerBulan: row.marginPersenPerBulan,
    status: row.status,
    catatanReview: row.catatanReview ?? null,
    catatanPeminjam: row.catatanPeminjam ?? null,
    dibayarBulan,
    totalBulan: row.tenorBulan,
    sisaPokokKredit,
    kewajibanSisa,
    cicilanBerikut,
    dp: quote?.dp ?? null,
    pokokDibiayai: quote?.pokokDibiayai ?? null,
    biayaLayanan: quote?.biayaLayanan ?? null,
    biayaAdmin: quote?.biayaAdmin ?? null,
    biayaPlatform: quote?.biayaPlatform ?? null,
    biayaAdminCicilanTotal: quote?.biayaAdminCicilanTotal ?? null,
    cicilanPerBulan: quote?.cicilanPerBulan ?? null,
    cicilanTerakhir: quote?.cicilanTerakhir ?? null,
    /** Total margin kontrak selama tenor — hak pendana, bukan margin platform. */
    marginKontrak: quote?.marginTotal ?? null,
    totalDibayarKonsumen: quote?.totalDibayarKonsumen ?? null,
    jadwal: quote?.jadwal ?? [],
    totalDiterimaPlatform: quote?.totalDiterima ?? null,
    persenImbalHasil: quote?.persenImbalHasil ?? null,
  };
}

// =====================================================================
// Sisi Peminjam
// =====================================================================

/** Ajukan kredit barang. Nilai final selalu divalidasi dan dihitung server-side. */
export const ajukanKreditBarang = mutation({
  args: {
    namaBarang: v.string(),
    kategori: v.string(),
    merchant: v.string(),
    tautanBarang: v.optional(v.string()),
    hargaBarang: v.number(),
    dpPersen: v.number(),
    tenorBulan: v.number(),
    marginPersenPerBulan: v.number(),
    namaLengkap: v.string(),
    nik: v.string(),
    nomorRekening: v.string(),
    nomorWhatsApp: v.string(),
    catatanPeminjam: v.optional(v.string()),
    /** Kunci idempotensi opsional — lihat `loans.createLoanApplication`. */
    kunciIdempotensi: kunciIdempotensiValidator,
  },
  handler: async (ctx, args) => {
    await requireBukanPratinjau(ctx);
    const { userId, user } = await peminjamMasuk(ctx);
    const hasilLama = await ambilHasilIdempoten<{
      appId: Id<"kreditBarang">;
      nomorReferensi: string;
    }>(ctx, userId, args.kunciIdempotensi, "kredit.create");
    if (hasilLama !== null) return hasilLama;
    // Gerbang KYC wajib: pengajuan finansial hanya dilayani bila modul KYC
    // nasabah sudah VERIFIED (diperiksa server, bukan dari klien).
    await requireKycTerverifikasi(ctx, userId);
    await requireGerbangLokasi(ctx, userId, user);
    // BLACKLIST: nasabah yang memblokir nomor admin/CS atau keluar dari grup
    // WhatsApp PINDAI ditolak untuk semua pengajuan kredit barang.
    if (user.blacklistAktif === true) {
      throw new Error(
        "Pengajuan ditolak: akun Anda masuk daftar hitam karena pelanggaran aturan keanggotaan" +
          (user.blacklistAlasan ? ` (${user.blacklistAlasan})` : "") +
          ". Hubungi petugas PINDAI.",
      );
    }
    // SYARAT AKTIVASI KREDIT BARANG (sama dengan Pinjaman Konvensional):
    // produk cicilan barang hanya untuk Anggota yang sudah masuk grup WhatsApp
    // PINDAI. Dicek server — bukan dari klien.
    if (user.anggotaAktif !== true) {
      throw new Error(
        "Kredit Barang hanya untuk Anggota PINDAI. Hubungi petugas untuk mengaktifkan keanggotaan.",
      );
    }
    if (user.grupWhatsappGabung !== true) {
      throw new Error(
        "Masuk grup WhatsApp PINDAI lebih dulu — syarat aktivasi Kredit Barang.",
      );
    }
    const sys = await getConfig(ctx);
    if (sys.killSwitch) throw new Error("Pengajuan sementara dihentikan oleh sistem (kill switch aktif). Coba lagi nanti.");
    if (!sys.produkKreditAktif) {
      throw new Error(
        "Pengajuan kredit barang sedang ditutup. Pilih pinjaman tunai atau gadai, atau coba lagi nanti.",
      );
    }
    if (!(KREDIT_TENOR_PENGAJUAN_OPTIONS as readonly number[]).includes(args.tenorBulan)) {
      throw new Error(`Tenor kredit barang baru harus ${KREDIT_TENOR_PENGAJUAN_OPTIONS.join(" / ")} bulan (maksimal 6 bulan).`);
    }
    // DP wajib sejak pengajuan: kontrak lama boleh 0%, pengajuan baru tidak.
    if (
      args.dpPersen < KREDIT_PRICING.dpMinPersen ||
      args.dpPersen > KREDIT_PRICING.dpMaxPersen
    ) {
      throw new Error(
        `Uang muka (DP) wajib ${KREDIT_PRICING.dpMinPersen}–${KREDIT_PRICING.dpMaxPersen}% dari harga barang.`,
      );
    }
    const quote = quoteKreditBarang({
      hargaBarang: args.hargaBarang,
      dpPersen: args.dpPersen,
      tenorBulan: args.tenorBulan,
      marginPersenPerBulan: args.marginPersenPerBulan,
      tarif: tarifBulananDariConfig(sys),
    });
    if (!pokokKreditBarangDalamBatas(quote.pokokDibiayai)) {
      throw new Error(`Pokok dibiayai kredit barang maksimal ${formatRupiah(KREDIT_BARANG_POKOK_MAKS)}.`);
    }
    const namaBarang = args.namaBarang.trim();
    if (namaBarang.length < 3) throw new Error("Nama barang wajib diisi (minimal 3 karakter).");
    const merchant = args.merchant.trim();
    if (merchant.length < 3) throw new Error("Isi sumber barang, mis. Shopee, Tokopedia, atau toko mitra.");
    let tautan: string | undefined;
    if (args.tautanBarang !== undefined && args.tautanBarang.trim() !== "") {
      const t = args.tautanBarang.trim();
      if (!/^https?:\/\/\S+$/i.test(t)) throw new Error("Tautan barang harus diawali http:// atau https://.");
      tautan = t;
    }
    // Nama pemohon selalu disimpan UPPERCASE agar konsisten di dashboard.
    const nama = args.namaLengkap.trim().toUpperCase();
    if (nama.length < 3) throw new Error("Nama lengkap wajib diisi (minimal 3 karakter).");
    const nik = args.nik.replace(/\s+/g, "");
    if (!/^\d{16}$/.test(nik)) throw new Error("NIK harus 16 digit angka sesuai KTP.");
    const rekening = args.nomorRekening.trim().replace(/\s+/g, "");
    if (!/^\d{6,20}$/.test(rekening)) throw new Error("Nomor rekening harus 6–20 digit angka.");
    const wa = args.nomorWhatsApp.replace(/[\s+-]/g, "");
    if (!/^62\d{8,13}$/.test(wa)) throw new Error("Nomor WhatsApp wajib format internasional 62… (mis. 6281234567890).");

    if (user.role === undefined || user.role === ROLES.DANA) {
      await ctx.db.patch(userId, { role: ROLES.PEMINJAM });
    }
    await ensureKodePeminjam(ctx, userId);
    const now = Date.now();
    const referensi = nomorReferensiKredit(now);
    const kreditId = await ctx.db.insert("kreditBarang", {
      userId,
      nomorReferensi: referensi,
      namaBarang,
      kategori: args.kategori.trim() || "Lainnya",
      merchant,
      tautanBarang: tautan,
      hargaBarang: quote.hargaBarang,
      dpPersen: args.dpPersen,
      tenorBulan: args.tenorBulan,
      marginPersenPerBulan: args.marginPersenPerBulan,
      tarifBulanan: quote.tarifBulanan,
      status: "diajukan",
      namaLengkap: nama,
      nik,
      nomorRekening: rekening,
      nomorWhatsApp: wa,
      catatanPeminjam: args.catatanPeminjam?.trim() || undefined,
    });
    const hasil = {
      appId: kreditId,
      nomorReferensi: referensi,
      dp: quote.dp,
      pokokDibiayai: quote.pokokDibiayai,
      cicilanPerBulan: quote.cicilanPerBulan,
      totalDibayarKonsumen: quote.totalDibayarKonsumen,
    };
    await simpanHasilIdempoten(ctx, userId, args.kunciIdempotensi, "kredit.create", hasil);
    return hasil;
  },
});

/** Daftar pengajuan kredit barang milik Peminjam (terbaru lebih dulu). */
export const kreditSaya = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await peminjamMasuk(ctx);
    const rows = await ctx.db.query("kreditBarang").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
    const hasil = [];
    for (const row of rows.sort((a, b) => b._creationTime - a._creationTime)) {
      const payments = await ctx.db.query("kreditPayments").withIndex("by_kredit", (q) => q.eq("kreditId", row._id)).collect();
      hasil.push(ringkasKredit(row, payments.length));
    }
    return hasil;
  },
});

/** Cicilan tidak dicatat sebelum settlement pembayaran yang tervalidasi. */
export const bayarCicilanKredit = mutation({
  args: { kreditId: v.id("kreditBarang") },
  handler: async (ctx) => {
    await peminjamMasuk(ctx);
    rejectUnverifiedMoneyMovement();
  },
});

/** Seluruh pengajuan kredit barang + identitas pemohon (khusus admin). */
export const antreanKreditBarang = query({
  args: {},
  handler: async (ctx) => {
    await adminMasuk(ctx);
    const rows = await ctx.db.query("kreditBarang").collect();
    const hasil = [];
    for (const row of rows.sort((a, b) => b._creationTime - a._creationTime)) {
      const pemohon = await ctx.db.get(row.userId);
      const payments = await ctx.db.query("kreditPayments").withIndex("by_kredit", (q) => q.eq("kreditId", row._id)).collect();
      hasil.push({
        ...ringkasKredit(row, payments.length),
        namaLengkap: row.namaLengkap,
        nik: row.nik,
        nomorRekening: row.nomorRekening,
        nomorWhatsApp: row.nomorWhatsApp,
        emailPemohon: pemohon?.email ?? null,
      });
    }
    return hasil;
  },
});

/** Pindahkan status pengajuan kredit barang — hanya admin, tercatat di audit. */
async function setKreditStatus(ctx: MutationCtx, kreditId: Id<"kreditBarang">, status: KreditStatusValue, catatan?: string) {
  const adminId = await adminMasuk(ctx);
  const row = await ctx.db.get(kreditId);
  if (row === null) throw new Error("Pengajuan kredit barang tidak ditemukan.");
  if (status === "diajukan") throw new Error("Status tidak boleh dikembalikan ke diajukan.");
  if (status === "lunas") throw new Error("Status Lunas ditetapkan otomatis oleh sistem saat cicilan terakhir dibayar.");
  if (status === "ditolak" && (!catatan || catatan.trim().length === 0)) throw new Error("Penolakan wajib menyertakan alasan.");
  if (row.status === status) throw new Error("Status pengajuan sudah sama dengan pilihan tersebut.");
  if (status === "ditolak") {
    const fundings = await ctx.db.query("kreditFundings").withIndex("by_kredit", (q) => q.eq("kreditId", kreditId)).collect();
    if (fundings.some((f) => f.status === "dialokasikan")) {
      throw new Error("Pengajuan sudah memiliki alokasi dana tercatat — selesaikan alokasi tersebut sebelum menolak.");
    }
  }
  if (status === "disetujui") await ensureKodePeminjam(ctx, row.userId);
  await ctx.db.patch(kreditId, {
    status,
    // Tanggal acuan hanya diisi saat admin menandai dana tersalurkan.
    ...(status === "didanai" ? { didanaiPada: Date.now() } : {}),
    catatanReview: catatan?.trim() || undefined,
  });
  const admin = await ctx.db.get(adminId);
  await audit(ctx, adminId, admin?.email ?? admin?.name ?? "admin", `kredit_${status}`, row.nomorReferensi, `${row.namaLengkap} — ${row.namaBarang} (${row.merchant}) — ${status}${catatan ? `: ${catatan}` : ""}`);
}

export const tandaiKreditDitinjau = mutation({ args: { kreditId: v.id("kreditBarang") }, handler: (ctx, args) => setKreditStatus(ctx, args.kreditId, "sedang_ditinjau") });
export const setujuiKreditBarang = mutation({ args: { kreditId: v.id("kreditBarang") }, handler: (ctx, args) => setKreditStatus(ctx, args.kreditId, "disetujui") });
/** Admin menandai kredit barang disetujui sebagai berjalan pada ledger internal. */
export const danaiKreditBarang = mutation({ args: { kreditId: v.id("kreditBarang") }, handler: (ctx, args) => setKreditStatus(ctx, args.kreditId, "didanai") });
// Catatan penolakan opsional — sama dengan jalur pinjaman & gadai.
export const tolakKreditBarang = mutation({ args: { kreditId: v.id("kreditBarang"), reason: v.optional(v.string()) }, handler: (ctx, args) => setKreditStatus(ctx, args.kreditId, "ditolak", args.reason) });

/**
 * Super Admin menghapus pengajuan kredit barang yang salah input.
 *
 *  - **Biasa** — ditolak begitu pengajuan sudah berjalan (status didanai/lunas,
 *    tanggal acuan terisi) atau sudah punya alokasi dana/cicilan/jurnal.
 *  - **Menyeluruh** (`bersihkanDana: true`) — admin menyatakan sadar; alokasi
 *    dana dan cicilan ikut dibersihkan agar tidak ada referensi yatim, tetapi
 *    **jurnal ledger TIDAK disentuh** (append-only) dan tetap menjadi riwayat
 *    keuangannya. Angka barisnya dicatat di Audit Trail.
 */
export const hapusKreditBarang = mutation({
  args: {
    kreditId: v.id("kreditBarang"),
    /** Catatan penghapusan opsional — penghapusan tidak boleh tertahan kolom alasan. */
    reason: v.optional(v.string()),
    /** Konfirmasi eksplisit untuk kredit yang sudah punya catatan keuangan. */
    bersihkanDana: v.optional(v.boolean()),
  },
  handler: async (ctx, { kreditId, reason, bersihkanDana }) => {
    const adminId = await adminMasuk(ctx);
    // Catatan tidak wajib; hanya batas atas yang dijaga agar audit tetap terbaca.
    const alasan = (reason ?? "").trim();
    if (alasan.length > 500) throw new Error("Catatan penghapusan maksimal 500 karakter.");
    const row = await ctx.db.get(kreditId);
    if (row === null) throw new Error("Data kredit barang tidak ditemukan.");
    const [payments, fundings, ledger] = await Promise.all([
      ctx.db.query("kreditPayments").withIndex("by_kredit", (q) => q.eq("kreditId", kreditId)).collect(),
      ctx.db.query("kreditFundings").withIndex("by_kredit", (q) => q.eq("kreditId", kreditId)).collect(),
      ctx.db.query("ledger_entries").withIndex("by_akun", (q) => q.eq("akun", `kredit:${kreditId}`)).collect(),
    ]);
    const sudahBerjalan =
      row.status === "didanai" || row.status === "lunas" ||
      row.didanaiPada !== undefined || row.lunasPada !== undefined;
    const adaCatatan =
      sudahBerjalan || payments.length > 0 || fundings.length > 0 || ledger.length > 0;
    if (adaCatatan && bersihkanDana !== true) {
      throw new Error(
        "Data kredit sudah berjalan atau memiliki alokasi, pembayaran, atau jurnal terkait; tidak dihapus agar riwayat tetap utuh. " +
          "Centang \"Hapus menyeluruh\" bila penghapusan ini memang disengaja.",
      );
    }
    // Baris turunan dibersihkan supaya tidak ada alokasi/cicilan yatim yang
    // menunjuk pengajuan yang sudah tidak ada. Jurnal ledger sengaja TIDAK
    // disentuh — itulah catatan keuangan yang tetap menjadi riwayat.
    for (const f of fundings) await ctx.db.delete(f._id);
    for (const p of payments) await ctx.db.delete(p._id);
    const admin = await ctx.db.get(adminId);
    await audit(
      ctx,
      adminId,
      admin?.email ?? admin?.name ?? "admin",
      "kredit_delete",
      row.nomorReferensi,
      `${row.namaLengkap} — ${row.namaBarang} (${row.merchant}), status ${row.status}; alasan: ${alasan}` +
        (adaCatatan
          ? `; PENGHAPUSAN MENYELURUH: ${fundings.length} alokasi dana, ${payments.length} cicilan dihapus; ` +
            `${ledger.length} entri jurnal ledger dipertahankan (append-only).`
          : "; tanpa catatan keuangan"),
      {
        menyeluruh: bersihkanDana === true,
        alokasiDana: fundings.length,
        catatanTransfer: 0,
        buktiBayar: 0,
        pengingat: 0,
        logWhatsapp: 0,
        jejakLokasi: 0,
        jurnalDipertahankan: ledger.length,
      },
    );
    await ctx.db.delete(kreditId);
    return { ok: true };
  },
});
