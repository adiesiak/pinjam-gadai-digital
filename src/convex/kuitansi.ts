/**
 * KUITANSI RESMI PINDAI.
 *
 * Kenapa ada: bukti pembayaran yang diunduh nasabah harus bisa DIPERIKSA pihak
 * lain (keluarga, HRD, pengaduan OJK), bukan sekadar gambar buatan aplikasi.
 * Karena itu kuitansi diterbitkan server setelah pembayaran diverifikasi,
 * diberi nomor berurutan, dan disegel dengan sidik jari HMAC-SHA256. Halaman
 * publik `/kuitansi/<nomor>` mencocokkan sidik jari itu — tanpa rahasia.
 *
 * Satu kuitansi = satu dokumen; `by_sumber` mencegah penerbitan ganda untuk
 * pembayaran yang sama (idempoten).
 */
import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, query } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { samarkanRincianKuitansi } from "../lib/kuitansiPublik";

const VERSI_FORMAT = "kuitansi-1";

/**
 * Rahasia penanda tangan WAJIB dari environment.
 *
 * Dulu ada nilai bawaan hardcoded di source; siapa pun yang membaca repo bisa
 * menghitung HMAC yang "sah". Sekarang fail-closed: tanpa rahasia yang cukup
 * panjang, kuitansi tidak diterbitkan/diverifikasi.
 */
function rahasia(): string {
  const nilai = process.env.KUITANSI_SECRET;
  if (nilai === undefined || nilai.trim().length < 32) {
    throw new Error(
      "KUITANSI_SECRET belum diatur (minimal 32 karakter). Kuitansi tidak dapat ditandatangani.",
    );
  }
  return nilai;
}

/** HMAC-SHA256 heksadesimal dari isi kuitansi. */
async function sidikJari(isi: string): Promise<string> {
  const kunci = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(rahasia()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const tanda = await crypto.subtle.sign("HMAC", kunci, new TextEncoder().encode(isi));
  return Array.from(new Uint8Array(tanda))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Isi yang ditandatangani — urutannya tetap agar bisa dihitung ulang. */
function bahanTandaTangan(nomor: string, jumlah: number, dibayarPada: number, sumberId: string): string {
  return [VERSI_FORMAT, nomor, String(jumlah), String(dibayarPada), sumberId].join("|");
}

/**
 * Terbitkan kuitansi untuk satu pembayaran yang SUDAH diverifikasi.
 *
 * Dipanggil dari jalur internal (bukan dari klien): angka dan status diambil
 * dari baris database, bukan dari argumen pemanggil.
 */
export const terbitkan = internalMutation({
  args: {
    userId: v.id("users"),
    jenis: v.union(v.literal("angsuran"), v.literal("pelunasan"), v.literal("ppob")),
    sumberId: v.string(),
    judul: v.string(),
    penerima: v.string(),
    rincian: v.array(v.object({ label: v.string(), nilai: v.string() })),
    jumlah: v.number(),
    dibayarPada: v.number(),
  },
  returns: v.object({ nomor: v.string(), sudahAda: v.boolean() }),
  handler: async (ctx, args) => {
    const lama = await ctx.db
      .query("kuitansi")
      .withIndex("by_sumber", (q) => q.eq("sumberId", args.sumberId))
      .first();
    if (lama !== null) return { nomor: lama.nomor, sudahAda: true };

    // Nomor berurutan per tahun: KWT-2026-000123.
    const tahun = new Date(args.dibayarPada).getUTCFullYear();
    const awalan = `KWT-${tahun}-`;
    const terakhir = await ctx.db
      .query("kuitansi")
      .withIndex("by_nomor")
      .order("desc")
      .collect();
    const urut = terakhir.filter((k) => k.nomor.startsWith(awalan)).length + 1;
    const nomor = awalan + String(urut).padStart(6, "0");

    const dibayarPada = args.dibayarPada;
    const sidik = await sidikJari(bahanTandaTangan(nomor, args.jumlah, dibayarPada, args.sumberId));
    await ctx.db.insert("kuitansi", {
      nomor,
      userId: args.userId,
      jenis: args.jenis,
      sumberId: args.sumberId,
      judul: args.judul.slice(0, 120),
      penerima: args.penerima.slice(0, 80),
      rincian: args.rincian.slice(0, 12).map((r) => ({
        label: r.label.slice(0, 40),
        nilai: r.nilai.slice(0, 60),
      })),
      jumlah: args.jumlah,
      dibayarPada,
      diterbitkanPada: Date.now(),
      sidikJari: sidik,
      versiFormat: VERSI_FORMAT,
    });
    return { nomor, sudahAda: false };
  },
});

/** Daftar kuitansi milik pengguna yang sedang masuk. */
export const milikSaya = query({
  args: {},
  returns: v.array(
    v.object({
      nomor: v.string(),
      jenis: v.string(),
      judul: v.string(),
      jumlah: v.number(),
      dibayarPada: v.number(),
    }),
  ),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return [];
    const rows = await ctx.db
      .query("kuitansi")
      .withIndex("by_user", (q) => q.eq("userId", userId as Id<"users">))
      .order("desc")
      .take(50);
    return rows.map((r: Doc<"kuitansi">) => ({
      nomor: r.nomor,
      jenis: r.jenis,
      judul: r.judul,
      jumlah: r.jumlah,
      dibayarPada: r.dibayarPada,
    }));
  },
});

/**
 * Pemeriksaan PUBLIK sebuah kuitansi (tanpa sesi).
 *
 * Yang dikembalikan hanya fakta dokumen dan hasil pencocokan sidik jari —
 * tidak ada nomor ponsel, NIK, atau rekening. Nomor yang tidak ada menjawab
 * `null` alih-alih galat, supaya halaman verifikasi tidak membocorkan
 * keberadaan nomor lewat perbedaan pesan.
 */
export const periksa = query({
  args: { nomor: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      nomor: v.string(),
      judul: v.string(),
      jumlah: v.number(),
      dibayarPada: v.number(),
      diterbitkanPada: v.number(),
      rincian: v.array(v.object({ label: v.string(), nilai: v.string() })),
      sah: v.boolean(),
    }),
  ),
  handler: async (ctx, args) => {
    const bersih = args.nomor.trim().toUpperCase().slice(0, 40);
    if (bersih === "") return null;
    const row = await ctx.db
      .query("kuitansi")
      .withIndex("by_nomor", (q) => q.eq("nomor", bersih))
      .first();
    if (row === null) return null;
    const harapan = await sidikJari(
      bahanTandaTangan(row.nomor, row.jumlah, row.dibayarPada, row.sumberId),
    );
    return {
      nomor: row.nomor,
      judul: row.judul,
      jumlah: row.jumlah,
      dibayarPada: row.dibayarPada,
      diterbitkanPada: row.diterbitkanPada,
      // Rincian publik SELALU disamarkan saat dibaca, termasuk baris lama
      // yang terlanjur menyimpan nomor tujuan / nomor seri utuh.
      rincian: samarkanRincianKuitansi(row.rincian),
      sah: harapan === row.sidikJari,
    };
  },
});
