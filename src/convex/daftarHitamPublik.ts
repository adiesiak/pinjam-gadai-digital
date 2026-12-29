import { query } from "./_generated/server";

/**
 * Ringkasan daftar hitam TANPA sesi - hanya ANGKA AGREGAT.
 *
 * Sebelumnya query ini mengembalikan `contoh` berisi nama lengkap, jenis
 * utang, nominal, dan status delapan baris pertama. Daftar hitam adalah data
 * reputasional sensitif; modul induknya sendiri melarang data itu
 * dipublikasikan. Karena itu detail per orang dihapus: yang tersisa hanya
 * jumlah total/terverifikasi untuk keperluan pemeriksaan kesehatan data.
 * Data per orang hanya lewat endpoint berizin admin (`daftarHitam.*`).
 */
export const cuplikan = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("daftarHitam").collect();
    return {
      total: rows.length,
      terverifikasi: rows.filter((r) => r.terverifikasi).length,
      semuaBerbukti: rows.every((r) => r.buktiIds.length > 0),
    };
  },
});
