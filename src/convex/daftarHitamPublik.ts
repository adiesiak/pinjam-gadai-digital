import { query } from "./_generated/server";

/**
 * Cuplikan daftar hitam TANPA sesi.
 *
 * Dipakai untuk memeriksa bahwa data benar-benar terisi dari luar aplikasi
 * (mis. saat uji rilis), dan bisa dipakai halaman publik nanti. Yang
 * dikembalikan hanya nama, jenis, nominal, dan status — tanpa identitas,
 * alamat, atau kontak yang bersifat pribadi.
 */
export const cuplikan = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("daftarHitam").collect();
    return {
      total: rows.length,
      terverifikasi: rows.filter((r) => r.terverifikasi).length,
      semuaBerbukti: rows.every((r) => r.buktiIds.length > 0),
      contoh: rows.slice(0, 8).map((r) => ({
        nama: r.namaLengkap,
        jenis: r.jenis,
        jumlah: r.jumlah ?? 0,
        status: r.status,
        terverifikasi: r.terverifikasi,
        jumlahBukti: r.buktiIds.length,
      })),
    };
  },
});