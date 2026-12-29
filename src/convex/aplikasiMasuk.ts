import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation } from "./_generated/server";
import { v } from "convex/values";

/**
 * Jembatan sesi Google di situs → aplikasi Android.
 *
 * Alur:
 * 1. Pengguna masuk lewat Google di `/auth/aplikasi` pada situs.
 * 2. Situs memanggil `buatKode` dengan refresh token sesinya (disimpan di
 *    localStorage Convex Auth) dan menerima kode 10 karakter.
 * 3. Situs menampilkan tombol `pindai://masuk?kode=XXXX`.
 * 4. Aplikasi menukar kode lewat `tukarKode`, lalu memakai refresh token itu
 *    pada `auth:signIn` untuk membuat sesinya sendiri.
 *
 * Batas keamanan: kode hanya berlaku 5 menit, hanya sekali tukar, dan kode lama
 * milik pengguna yang sama dihapus saat kode baru dibuat. Refresh token TIDAK
 * pernah dikirim ke peramban lain; hanya disimpan singkat di server sampai
 * ditukar. Ini bukan pengganti OAuth langsung, tetapi jembatan praktis karena
 * Convex Auth menolak `redirectTo` ke skema `pindai://`.
 */

const ALFABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function kodeAcak(panjang: number): string {
  // Kode ini adalah kredensial sesi (ditukar menjadi refresh token), jadi
  // WAJIB dari sumber acak kriptografis. Math.random() dapat diprediksi dari
  // output yang teramati. Alfabet 32 karakter membagi 256 dengan rata sehingga
  // modulo tidak bias.
  const bytes = new Uint8Array(panjang);
  crypto.getRandomValues(bytes);
  let hasil = "";
  for (const b of bytes) hasil += ALFABET[b % ALFABET.length];
  return hasil;
}

/** Simpan refresh token sesi situs dan terbitkan kode sekali pakai. */
export const buatKode = mutation({
  args: { refreshToken: v.string() },
  returns: v.object({ kode: v.string(), kedaluwarsa: v.number() }),
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Harus masuk terlebih dahulu.");
    const token = args.refreshToken.trim();
    if (token.length < 20) throw new Error("Refresh token tidak sah.");

    // Satu kode aktif per pengguna: hapus yang lama agar tidak menumpuk.
    const lama = await ctx.db
      .query("kodeTukarAplikasi")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const row of lama) await ctx.db.delete(row._id);

    const sekarang = Date.now();
    const kedaluwarsa = sekarang + 5 * 60_000;
    const kode = kodeAcak(10);
    await ctx.db.insert("kodeTukarAplikasi", {
      kode,
      userId,
      refreshToken: token,
      kedaluwarsa,
      dipakai: false,
      dibuatPada: sekarang,
    });
    return { kode, kedaluwarsa };
  },
});

/** Tukar kode menjadi refresh token (publik, sekali pakai, 5 menit). */
export const tukarKode = mutation({
  args: { kode: v.string() },
  returns: v.object({ refreshToken: v.string() }),
  handler: async (ctx, args) => {
    const kode = args.kode.trim().toUpperCase();
    if (kode.length !== 10) throw new Error("Kode aplikasi tidak valid.");

    const baris = await ctx.db
      .query("kodeTukarAplikasi")
      .withIndex("by_kode", (q) => q.eq("kode", kode))
      .first();
    if (baris === null) throw new Error("Kode aplikasi tidak ditemukan atau sudah dipakai.");
    if (baris.dipakai) throw new Error("Kode aplikasi sudah dipakai. Minta kode baru dari situs.");
    if (baris.kedaluwarsa < Date.now()) {
      throw new Error("Kode aplikasi kedaluwarsa. Minta kode baru dari situs.");
    }

    await ctx.db.patch(baris._id, { dipakai: true });
    return { refreshToken: baris.refreshToken };
  },
});
