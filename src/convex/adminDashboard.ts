import { query } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { requireAdminSession } from "./adminAuthz";
import { ROLES } from "./schema";

/**
 * ===========================================================================
 * DASHBOARD ADMIN (A1)
 * ===========================================================================
 * Satu tempat untuk melihat antrean yang menunggu keputusan manusia. Tanpa ini
 * admin harus membuka banyak layar dan tidak tahu mana yang mendesak.
 *
 * Semua angka dihitung dari tabel yang benar-benar ada; tidak ada angka contoh.
 */

/**
 * Apakah akun ini admin? Dipakai aplikasi untuk menampilkan menu admin.
 *
 * Sengaja query ringan dan TIDAK melempar: aplikasi perlu tahu "ya/tidak"
 * sebelum menampilkan menu, dan error untuk pengguna biasa akan tampak seperti
 * kerusakan aplikasi.
 */
export const apakahAdmin = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return false;
    const user = await ctx.db.get(userId);
    return user?.role === ROLES.ADMIN;
  },
});

/** Angka antrean yang menunggu tindakan admin. */
export const ringkasan = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminSession(ctx);

    const galat = await ctx.db.query("galatAplikasi").collect();
    const galatBaru = galat.filter((r) => (r.status ?? "baru") === "baru").length;

    const hitam = await ctx.db.query("daftarHitam").collect();
    const hitamBelumVerifikasi = hitam.filter((r) => !r.terverifikasi).length;
    const hitamBanding = hitam.filter((r) => r.status === "banding").length;

    const akses = await ctx.db.query("aksesDaftarHitam").collect();
    const aksesMenunggu = akses.filter((r) => r.status === "menunggu").length;

    return {
      laporanGalatBaru: galatBaru,
      daftarHitamBelumVerifikasi: hitamBelumVerifikasi,
      daftarHitamBanding: hitamBanding,
      aksesDaftarHitamMenunggu: aksesMenunggu,
      // Penanda versi dashboard; berguna saat menambah kartu baru.
      versiDashboard: 1,
    };
  },
});