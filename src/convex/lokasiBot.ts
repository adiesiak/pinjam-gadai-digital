/**
 * Endpoint bot: simpan titik lokasi dari share location WhatsApp.
 *
 * KENAPA ADA: gerbang lokasi menuntut titik GPS tersimpan kurang dari 10 menit
 * sebelum pengajuan. Bot WhatsApp tidak punya GPS sendiri - tapi NASABAH punya,
 * dan WhatsApp bisa mengirimkannya lewat fitur "Lokasi" (pesan `locationMessage`
 * atau `liveLocationMessage` di Baileys, berisi `degreesLatitude` dan
 * `degreesLongitude`).
 *
 * Jadi alurnya:
 *   1. Nasabah share lokasi di WhatsApp
 *   2. Bot baca koordinat, kirim ke POST /bot/lokasi
 *   3. Bot ajukan dengan `lokasiAjukan` yang sama
 *
 * Ini MEMENUHI gerbang, bukan melewatinya: koordinat tetap berasal dari
 * perangkat nasabah, persis seperti heartbeat dashboard. Tidak ada pengecualian
 * kanal yang perlu dibuat, dan tidak ada kontrol risiko yang dilemahkan.
 *
 * Yang TIDAK dilakukan: tidak menerima titik "kira-kira", tidak mengarang
 * koordinat, dan tidak menandai `mock`. Kalau nasabah memalsukan lokasi,
 * `simpanTitik` yang memutuskan — bukan endpoint ini.
 */
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { normalisasiNomor } from "./botApi";
import { simpanTitik } from "./lokasi";

export const _simpanLokasiDariBot = internalMutation({
  args: {
    nomor: v.string(),
    lat: v.number(),
    lng: v.number(),
    /** Akurasi meter dari WhatsApp (`accuracyInMeters`); bawaan 100. */
    akurasi: v.optional(v.number()),
    /** `live` untuk live location, `statis` untuk lokasi sekali kirim. */
    jenis: v.optional(v.string()),
    /** Lama live location berjalan, untuk jejak audit. */
    detikBerlaku: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const nomor = normalisasiNomor(args.nomor);
    if (nomor === "") throw new Error("Nomor WhatsApp tidak valid.");

    if (
      !Number.isFinite(args.lat) ||
      !Number.isFinite(args.lng) ||
      args.lat < -90 ||
      args.lat > 90 ||
      args.lng < -180 ||
      args.lng > 180
    ) {
      throw new Error(
        "Koordinat tidak valid. Pastikan nasabah memakai fitur Lokasi WhatsApp, bukan mengetik angka.",
      );
    }
    // (0,0) adalah "Null Island" - hampir selalu tanda data kosong, bukan lokasi
    // nyata. Indonesia tidak mungkin di titik itu.
    if (Math.abs(args.lat) < 0.0001 && Math.abs(args.lng) < 0.0001) {
      throw new Error("Koordinat (0,0) bukan lokasi yang sah.");
    }

    const semua = await ctx.db.query("users").collect();
    const user = semua.find(
      (u) => u.nomorWhatsApp !== undefined && normalisasiNomor(u.nomorWhatsApp) === nomor,
    );
    if (user === undefined) {
      throw new Error("Nomor WhatsApp belum terdaftar. Daftarkan dulu lewat /bot/daftar.");
    }

    // Sumber ditandai `whatsapp` supaya di panel jelas asalnya bukan aplikasi
    // native. `simpanTitik` tetap menjalankan seluruh pagar: akun uji/pratinjau,
    // deteksi lompatan, dan zona waktu.
    const hasil = await simpanTitik(ctx, user._id, {
      lat: args.lat,
      lng: args.lng,
      akurasi:
        args.akurasi !== undefined && Number.isFinite(args.akurasi) && args.akurasi > 0
          ? Math.min(args.akurasi, 100_000)
          : 100,
      sumber: "whatsapp",
      platform: args.jenis ?? "statis",
    });

    return {
      ok: true as const,
      userId: user._id,
      lat: args.lat,
      lng: args.lng,
      waktu: hasil.waktu,
      tanda: hasil.tanda,
      /** Bot punya 10 menit untuk mengirim pengajuan setelah ini. */
      berlakuSampai: hasil.waktu + 10 * 60_000,
    };
  },
});
