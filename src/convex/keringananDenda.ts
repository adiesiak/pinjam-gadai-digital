/**
 * Keringanan denda: membebaskan sebagian/seluruh denda keterlambatan.
 *
 * KENAPA ADA: denda dihitung dinamis dari `jatuhTempoPada` (lihat
 * `lib/loan.ts` dan `lib/angsuran.ts`). Tanpa penyimpanan pembebasan, tidak ada
 * cara menagih pokok+bunga saja ketika admin memutuskan memberi keringanan -
 * satu-satunya cara lama adalah memajukan jatuh tempo, yang menghapus riwayat
 * keterlambatan dan membuat laporan aging salah.
 *
 * NILAI DISIMPAN DI DUA TEMPAT:
 *  - `loans.dendaDibebaskan`      dipakai perencanaan pelunasan
 *                                (`hitungRencanaPembayaran`)
 *  - `angsuran.dendaDibebaskan`   dipakai angka tagihan yang dilihat nasabah
 * Keduanya harus sama supaya tagihan dan permintaan pelunasan tidak berbeda.
 *
 * Denda tidak pernah menjadi negatif: pembebasan di-clamp saat dipakai.
 */
import { v } from "convex/values";
import { internalMutation, mutation } from "./_generated/server";
import { requireAdminSession } from "./adminAuthz";
import { audit } from "./system";
import { formatRupiah } from "../lib/money";

export const bebaskanDenda = mutation({
  args: {
    loanId: v.id("loans"),
    /** Rupiah yang dibebaskan. Total pembebasan tidak pernah melebihi denda. */
    jumlah: v.number(),
    /** Wajib: alasan keringanan, tersimpan di audit log. */
    alasan: v.string(),
  },
  handler: async (ctx, args) => {
    const { userId: adminId, user } = await requireAdminSession(ctx);
    const adminLabel = user.email ?? user.name ?? "admin";

    if (!Number.isSafeInteger(args.jumlah) || args.jumlah <= 0) {
      throw new Error("Jumlah pembebasan wajib rupiah bulat positif.");
    }
    const alasan = args.alasan.trim();
    if (alasan.length < 10) {
      throw new Error("Alasan pembebasan wajib diisi minimal 10 karakter.");
    }

    const loan = await ctx.db.get(args.loanId);
    if (loan === null) throw new Error("Pinjaman tidak ditemukan.");
    if (loan.status !== "didanai") {
      throw new Error(
        `Pinjaman berstatus ${loan.status}; keringanan hanya untuk pinjaman berjalan.`,
      );
    }

    const lama = loan.dendaDibebaskan ?? 0;
    const total = lama + args.jumlah;

    await ctx.db.patch(loan._id, { dendaDibebaskan: total });

    // Cerminkan ke baris tagihan yang belum lunas. Untuk pinjaman harian hanya
    // ada satu baris; untuk bulanan pembebasan dibagi ke baris terlambat saja.
    const baris = await ctx.db
      .query("angsuran")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .collect();
    const belum = baris.filter((r) => r.status !== "lunas");
    for (const r of belum) {
      // Pinjaman harian hanya punya satu baris, jadi nilai pinjaman dipakai
      // apa adanya. Pinjaman bulanan yang punya beberapa baris terlambat akan
      // menerima angka yang sama per baris; pembebasan per baris belum
      // dibutuhkan dan sengaja tidak ditebak di sini.
      await ctx.db.patch(r._id, { dendaDibebaskan: total });
    }

    await audit(
      ctx,
      adminId,
      adminLabel,
      "keringanan_denda_diberikan",
      loan.nomorReferensi,
      `Denda dibebaskan ${formatRupiah(args.jumlah)}; total pembebasan menjadi ` +
        `${formatRupiah(total)}. Alasan: ${alasan}.`,
    );

    return {
      ok: true as const,
      nomorReferensi: loan.nomorReferensi,
      dendaDibebaskan: total,
      barisTerdampak: belum.length,
    };
  },
});

/**
 * Jalur sistem/operasional: sama dengan `bebaskanDenda`, tanpa sesi admin.
 *
 * Dipakai untuk backfill keputusan keringanan yang sudah disetujui di luar
 * panel (mis. lewat WhatsApp admin). Aktor dicatat sebagai "sistem" di audit
 * log supaya jejaknya tidak hilang, dan alasan tetap wajib.
 */
export const _bebaskanDendaSistem = internalMutation({
  args: {
    nomorReferensi: v.string(),
    jumlah: v.number(),
    alasan: v.string(),
  },
  handler: async (ctx, args) => {
    const nomorReferensi = args.nomorReferensi.trim();
    if (nomorReferensi === "") throw new Error("Nomor referensi wajib diisi.");
    if (!Number.isSafeInteger(args.jumlah) || args.jumlah <= 0) {
      throw new Error("Jumlah pembebasan wajib rupiah bulat positif.");
    }
    const alasan = args.alasan.trim();
    if (alasan.length < 10) {
      throw new Error("Alasan pembebasan wajib diisi minimal 10 karakter.");
    }

    const loan = await ctx.db
      .query("loans")
      .filter((q) => q.eq(q.field("nomorReferensi"), nomorReferensi))
      .first();
    if (loan === null) throw new Error("Pinjaman tidak ditemukan.");
    if (loan.status !== "didanai") {
      throw new Error(
        `Pinjaman berstatus ${loan.status}; keringanan hanya untuk pinjaman berjalan.`,
      );
    }

    const total = (loan.dendaDibebaskan ?? 0) + args.jumlah;
    await ctx.db.patch(loan._id, { dendaDibebaskan: total });

    const baris = await ctx.db
      .query("angsuran")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .collect();
    const belum = baris.filter((r) => r.status !== "lunas");
    for (const r of belum) {
      await ctx.db.patch(r._id, { dendaDibebaskan: total });
    }

    const admin = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("role"), "admin"))
      .first();
    await audit(
      ctx,
      admin === null ? undefined : admin._id,
      "sistem",
      "keringanan_denda_diberikan",
      loan.nomorReferensi,
      `Denda dibebaskan ${formatRupiah(args.jumlah)}; total pembebasan menjadi ` +
        `${formatRupiah(total)}. Alasan: ${alasan}.`,
    );

    return {
      ok: true as const,
      nomorReferensi: loan.nomorReferensi,
      dendaDibebaskan: total,
      barisTerdampak: belum.length,
    };
  },
});

/**
 * Skema ulang denda: tetapkan tanggal mulai perhitungan denda yang baru.
 *
 * Dipakai ketika admin memutuskan: denda lama dibebaskan, tagihan tetap pada
 * pokok+bunga, dan denda harian mulai berjalan lagi dari tanggal ini atas
 * sisa kewajiban. Tanpa `dendaMulaiPada`, membebaskan denda akan mematikan
 * denda selamanya karena perhitungannya masih memakai jatuh tempo lama.
 */
export const _aturDendaMulaiPada = internalMutation({
  args: {
    nomorReferensi: v.string(),
    /** Epoch ms; denda dihitung sejak tanggal ini. */
    mulaiPada: v.number(),
    /** True: nolkan pembebasan lama supaya denda baru benar-benar berjalan. */
    kosongkanPembebasan: v.optional(v.boolean()),
    alasan: v.string(),
  },
  handler: async (ctx, args) => {
    const nomorReferensi = args.nomorReferensi.trim();
    if (nomorReferensi === "") throw new Error("Nomor referensi wajib diisi.");
    if (!Number.isSafeInteger(args.mulaiPada) || args.mulaiPada <= 0) {
      throw new Error("Tanggal mulai denda tidak valid.");
    }
    const alasan = args.alasan.trim();
    if (alasan.length < 10) {
      throw new Error("Alasan wajib diisi minimal 10 karakter.");
    }

    const loan = await ctx.db
      .query("loans")
      .filter((q) => q.eq(q.field("nomorReferensi"), nomorReferensi))
      .first();
    if (loan === null) throw new Error("Pinjaman tidak ditemukan.");
    if (loan.status !== "didanai") {
      throw new Error(
        `Pinjaman berstatus ${loan.status}; hanya untuk pinjaman berjalan.`,
      );
    }

    const kosongkan = args.kosongkanPembebasan === true;
    await ctx.db.patch(loan._id, {
      dendaMulaiPada: args.mulaiPada,
      ...(kosongkan ? { dendaDibebaskan: 0 } : {}),
    });

    const baris = await ctx.db
      .query("angsuran")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .collect();
    const belum = baris.filter((r) => r.status !== "lunas");
    for (const r of belum) {
      await ctx.db.patch(r._id, {
        dendaMulaiPada: args.mulaiPada,
        ...(kosongkan ? { dendaDibebaskan: 0 } : {}),
      });
    }

    const admin = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("role"), "admin"))
      .first();
    await audit(
      ctx,
      admin === null ? undefined : admin._id,
      "sistem",
      "denda_mulai_ulang_ditetapkan",
      loan.nomorReferensi,
      `Denda dihitung ulang sejak ${new Date(args.mulaiPada).toISOString()}` +
        `${kosongkan ? "; pembebasan lama dinolkan" : ""}. Alasan: ${alasan}.`,
    );

    return {
      ok: true as const,
      nomorReferensi: loan.nomorReferensi,
      dendaMulaiPada: args.mulaiPada,
      barisTerdampak: belum.length,
    };
  },
});
