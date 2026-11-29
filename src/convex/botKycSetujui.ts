/**
 * Endpoint bot: putuskan KYC (untuk nomor uji saja).
 *
 * KENAPA DIBATASI KETAT: keputusan KYC di produksi HARUS dari admin di situs.
 * Endpoint ini tidak boleh menjadi jalan pintas yang membuat siapa pun dengan
 * kunci bot bisa meloloskan KYC nasabah nyata.
 *
 * Karena itu ia menolak semua nomor kecuali yang terdaftar di `BOT_NOMOR_UJI`
 * (dipisah koma). Kalau variabel itu kosong, endpoint menolak SEMUA nomor -
 * jadi perilaku bawaannya aman, bukan terbuka.
 *
 * Tujuannya satu: menguji alur pengajuan dari chat tanpa menunggu admin duduk
 * di panel. Untuk itu nomor uji didaftarkan, dan setiap putusan tetap tercatat
 * di audit sebagai `bot-whatsapp`.
 */
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { normalisasiNomor } from "./botApi";
import { tinjauKycInti } from "./kyc";

/** Nomor yang boleh diputuskan lewat bot. Kosong = tidak ada yang boleh. */
function nomorDiizinkan(): string[] {
  const mentah = process.env.BOT_NOMOR_UJI ?? "";
  return mentah
    .split(",")
    .map((n) => normalisasiNomor(n))
    .filter((n) => n !== "");
}

export const _putuskanKycDariBot = internalMutation({
  args: {
    nomor: v.string(),
    keputusan: v.union(v.literal("VERIFIED"), v.literal("REJECTED")),
    catatan: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const nomor = normalisasiNomor(args.nomor);
    const izin = nomorDiizinkan();

    if (izin.length === 0) {
      throw new Error(
        "Putusan KYC lewat bot belum diaktifkan. Keputusan KYC harus dari admin di situs.",
      );
    }
    if (!izin.includes(nomor)) {
      // Sengaja TIDAK menyebut nomor mana yang diizinkan.
      throw new Error(
        "Nomor ini bukan akun uji. Putusan KYC untuk nasabah nyata hanya boleh dari admin di situs.",
      );
    }

    const semua = await ctx.db.query("users").collect();
    const user = semua.find(
      (u) =>
        u.nomorWhatsApp !== undefined &&
        normalisasiNomor(u.nomorWhatsApp) === nomor,
    );
    if (user === undefined) {
      throw new Error("Nomor WhatsApp belum terdaftar.");
    }

    const baris = await ctx.db
      .query("kycProfil")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    if (baris === null) {
      throw new Error("KYC belum dimulai untuk nomor ini.");
    }
    if (baris.status === "VERIFIED") {
      return { ok: true as const, sudah: true, status: "VERIFIED" as const };
    }

    // Aktor: admin pertama (dibutuhkan tinjauKycInti), tapi label audit tetap
    // menandai bahwa putusan datang dari bot supaya tidak menyamar sebagai
    // keputusan manual admin.
    const admin = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("role"), "admin"))
      .first();
    if (admin === null) throw new Error("Tidak ada admin untuk dicatat sebagai aktor.");

    await tinjauKycInti(
      ctx,
      {
        userId: user._id,
        keputusan: args.keputusan,
        catatan:
          args.catatan?.trim() ||
          "Putusan lewat bot pada akun uji (bukan keputusan admin manual).",
      },
      admin._id,
      "bot-whatsapp",
    );

    const sesudah = await ctx.db
      .query("kycProfil")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();

    return {
      ok: true as const,
      sudah: false,
      status: (sesudah?.status ?? null) as string | null,
    };
  },
});
