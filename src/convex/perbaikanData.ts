/**
 * Perbaikan DATA sekali pakai untuk membuka blokir push schema.
 *
 * Latar: Convex menolak SELURUH push bila satu dokumen tidak cocok dengan
 * validator. Dua jenis dokumen lama menghalangi:
 *   1. `lokasiJejak.pratinjauSesiId` menyimpan id tabel lain (bug lama).
 *   2. `users.role = "pendana"` — ejaan lama, hanya pada sesi TAMU anonymous
 *      buatan September 2026 (tanpa nama, WhatsApp, alokasi, atau sesi login).
 *
 * Tidak ada data keuangan yang disentuh; akun beridentitas dilewati.
 */
import { v } from "convex/values";

import { internalMutation } from "./_generated/server";

/** Kosongkan peran sesi tamu berperan "pendana" (ejaan lama). */
export const bersihkanPeranPendanaLama = internalMutation({
  args: { kering: v.optional(v.boolean()) },
  returns: v.object({ ditemukan: v.number(), diubah: v.number() }),
  handler: async (ctx, { kering }) => {
    const users = await ctx.db.query("users").collect();
    const target = users.filter((u) => String(u.role) === "pendana");
    if (kering === true) return { ditemukan: target.length, diubah: 0 };
    let diubah = 0;
    for (const u of target) {
      if (u.isAnonymous !== true) continue;
      await ctx.db.patch(u._id, { role: undefined });
      diubah += 1;
    }
    return { ditemukan: target.length, diubah };
  },
});

/** Kosongkan `pratinjauSesiId` yang menunjuk id dari tabel lain. */
export const bersihkanPratinjauSesiIdSalah = internalMutation({
  args: { kering: v.optional(v.boolean()) },
  returns: v.object({ diperiksa: v.number(), dikosongkan: v.number() }),
  handler: async (ctx, { kering }) => {
    const rows = await ctx.db.query("lokasiJejak").collect();
    const kandidat = rows.filter((r) => r.pratinjauSesiId !== undefined);
    if (kering === true) return { diperiksa: kandidat.length, dikosongkan: 0 };
    let dikosongkan = 0;
    for (const row of kandidat) {
      const ada = await ctx.db
        .query("pratinjauSesi")
        .filter((q) => q.eq(q.field("_id"), row.pratinjauSesiId))
        .first()
        .catch(() => null);
      if (ada !== null) continue;
      await ctx.db.patch(row._id, { pratinjauSesiId: undefined });
      dikosongkan += 1;
    }
    return { diperiksa: kandidat.length, dikosongkan };
  },
});
/**
 * Hapus kuitansi UJI (sumberId berawalan "uji:").
 *
 * Kuitansi uji dibuat saat menguji jalur penerbitan; ia tidak terkait pembayaran
 * nyata sehingga tidak boleh muncul di daftar kuitansi nasabah.
 */
export const hapusKuitansiUji = internalMutation({
  args: { kering: v.optional(v.boolean()) },
  returns: v.object({ ditemukan: v.number(), dihapus: v.number() }),
  handler: async (ctx, { kering }) => {
    const rows = await ctx.db.query("kuitansi").collect();
    const target = rows.filter((r) => r.sumberId.startsWith("uji:"));
    if (kering === true) return { ditemukan: target.length, dihapus: 0 };
    for (const r of target) await ctx.db.delete(r._id);
    return { ditemukan: target.length, dihapus: target.length };
  },
});
/**
 * Isi hadiah kuartal berjalan untuk DEMO/QA (dipanggil manual oleh pemilik).
 *
 * Kenapa internal: panel admin doorprize membutuhkan sesi admin penuh, sementara
 * penyiapan data demo dilakukan dari CLI. Nilai divalidasi ulang dengan aturan
 * yang sama supaya data yang masuk tidak menyimpang dari aturan produk.
 */
export const isiHadiahKuartalDemo = internalMutation({
  args: {
    nama: v.string(),
    kategori: v.union(
      v.literal("GOLD"),
      v.literal("ELECTRONICS"),
      v.literal("VOUCHER"),
      v.literal("OTHER"),
    ),
    nilai: v.number(),
  },
  returns: v.object({ kode: v.string(), hadiah: v.string() }),
  handler: async (ctx, { nama, kategori, nilai }) => {
    const bersih = nama.trim().slice(0, 80);
    if (bersih.length < 3) throw new Error("Nama hadiah minimal 3 karakter.");
    const sekarang = Date.now();
    const tanggal = new Date(sekarang);
    const kuartal = Math.floor(tanggal.getUTCMonth() / 3) + 1;
    const tahun = tanggal.getUTCFullYear();
    const kode = `${tahun}-Q${kuartal}`;
    const lama = await ctx.db
      .query("doorprizePeriode")
      .withIndex("by_kode", (q) => q.eq("kode", kode))
      .first();
    const isi = {
      kode,
      quarter: kuartal,
      year: tahun,
      startDate: Date.UTC(tahun, (kuartal - 1) * 3, 1),
      endDate: Date.UTC(tahun, kuartal * 3, 1) - 1,
      prizeCategory: kategori,
      prizeName: bersih,
      prizeEstimatedValue: Math.max(0, Math.round(nilai)),
      updatedAt: sekarang,
      updatedBy: "demo-seed",
    };
    if (lama === null) {
      await ctx.db.insert("doorprizePeriode", isi);
    } else {
      await ctx.db.patch(lama._id, isi);
    }
    return { kode, hadiah: bersih };
  },
});