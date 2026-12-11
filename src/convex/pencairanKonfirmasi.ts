import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query } from "./_generated/server";
import { audit } from "./system";

/**
 * ===========================================================================
 * K5 — KONFIRMASI PENERIMAAN DANA PENCAIRAN (dengan verifikasi wajah)
 * ===========================================================================
 * Pencairan adalah titik paling rawan: kalau rekening atau akun diambil alih,
 * uang keluar tanpa pemiliknya tahu. Karena itu penerimaan dana dicatat
 * SEPIHAK oleh peminjam, disertai verifikasi wajah, sebagai bukti bila nanti
 * ada sanggahan "saya tidak pernah menerima dana".
 *
 * Bukan pengaman dana (dana sudah ditransfer admin), melainkan bukti
 * persetujuan/knowledge peminjam — dan penanda bagi admin bahwa pencairan
 * sudah dikonfirmasi.
 */

/** Status konfirmasi satu pinjaman (untuk menentukan tombol di aplikasi). */
export const status = query({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Harus masuk terlebih dahulu.");
    const loan = await ctx.db.get(loanId);
    if (loan === null) throw new Error("Pinjaman tidak ditemukan.");
    if (loan.userId !== userId) throw new Error("Pinjaman itu bukan milik akun Anda.");
    return {
      statusPinjaman: loan.status,
      sudahDikonfirmasi: loan.konfirmasiDanaDiterimaPada !== undefined,
      dikonfirmasiPada: loan.konfirmasiDanaDiterimaPada ?? null,
      wajahTerverifikasiPada: loan.konfirmasiWajahPada ?? null,
    };
  },
});

/**
 * Peminjam mengonfirmasi dana sudah masuk ke rekeningnya.
 *
 * Wajib menyertakan penanda verifikasi wajah yang baru dilakukan. Server tidak
 * bisa memeriksa ulang wajah, jadi yang dicatat adalah WAKTU verifikasi; admin
 * tetap bisa meninjau. Ini jujur: yang disimpan adalah pernyataan peminjam,
 * bukan klaim bahwa server memverifikasi wajahnya.
 */
export const konfirmasi = mutation({
  args: {
    loanId: v.id("loans"),
    /** Usia verifikasi wajah dalam detik (diisi klien dari sesi liveness). */
    wajahUmurDetik: v.number(),
  },
  handler: async (ctx, { loanId, wajahUmurDetik }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Harus masuk terlebih dahulu.");
    const loan = await ctx.db.get(loanId);
    if (loan === null) throw new Error("Pinjaman tidak ditemukan.");
    if (loan.userId !== userId) throw new Error("Pinjaman itu bukan milik akun Anda.");

    // Hanya pinjaman yang dananya sudah disalurkan yang bisa dikonfirmasi.
    if (loan.status !== "didanai") {
      throw new Error(
        "Dana pencairan belum ditandai tersalurkan. Konfirmasi tersedia setelah status pinjaman 'didanai'.",
      );
    }
    if (loan.konfirmasiDanaDiterimaPada !== undefined) {
      return { sudah: true, pada: loan.konfirmasiDanaDiterimaPada };
    }
    // Verifikasi wajah harus BARU: maksimal 5 menit. Tanpa batas ini, sesi
    // liveness lama bisa dipakai ulang untuk konfirmasi di kemudian hari.
    if (!Number.isFinite(wajahUmurDetik) || wajahUmurDetik < 0 || wajahUmurDetik > 300) {
      throw new Error("Verifikasi wajah harus dilakukan ulang (maksimal 5 menit lalu).");
    }

    const sekarang = Date.now();
    await ctx.db.patch(loanId, {
      konfirmasiDanaDiterimaPada: sekarang,
      konfirmasiWajahPada: sekarang - Math.round(wajahUmurDetik * 1000),
    });
    await audit(
      ctx,
      userId,
      loan.namaLengkap,
      "konfirmasi_dana_diterima",
      `loans:${loanId}`,
      `Peminjam mengonfirmasi dana pencairan diterima (wajah ${Math.round(wajahUmurDetik)} detik lalu).`,
    );
    return { sudah: false, pada: sekarang };
  },
});