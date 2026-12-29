import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireAdminSession } from "./adminAuthz";

/**
 * Laporan galat aplikasi Android (crash / error tak tertangani).
 *
 * Kenapa ada: sebelumnya kegagalan di perangkat nasabah tidak terlihat sama
 * sekali — tidak ada crash reporting, tidak ada kanal balik. Laporan dikirim
 * aplikasi ke sini supaya bisa dibaca dari panel admin.
 *
 * Aturan yang disengaja:
 *  - Menerima laporan TANPA sesi (crash sering terjadi sebelum login).
 *  - Isi dibatasi panjangnya; ini pesan galat, bukan dump memori.
 *  - Tidak menerima isian formulir, nomor rekening, atau token. Aplikasi
 *    hanya mengirim jejak tumpukan (stack trace) + jenis perangkat.
 */

const BATAS_VERSI = 40;
const BATAS_PESAN = 800;
const BATAS_TUMPUKAN = 6000;
const BATAS_PER_MENIT = 20;

export const kirim = mutation({
  args: {
    versiAplikasi: v.string(),
    versiAndroid: v.string(),
    perangkat: v.string(),
    pesan: v.string(),
    tumpukan: v.string(),
    /** Waktu kejadian di perangkat; dicatat terpisah dari waktu terima. */
    terjadiPada: v.number(),
    /** Kunci acak per perangkat agar laporan yang sama tidak dihitung ganda. */
    kunci: v.string(),
  },
  handler: async (ctx, args) => {
    const sekarang = Date.now();

    // Batas sederhana per perangkat: 20 laporan per menit cukup untuk loop
    // galat beruntun, tetapi menahan pengiriman liar.
    const sejak = sekarang - 60_000;
    const baris = await ctx.db
      .query("galatAplikasi")
      .withIndex("by_kunci", (q) => q.eq("kunci", args.kunci))
      .collect();
    const terbaru = baris.filter((r) => r.diterimaPada > sejak);
    if (terbaru.length >= BATAS_PER_MENIT) {
      return { diterima: false, alasan: "batas_per_menit" as const };
    }

    const potong = (teks: string, batas: number) =>
      teks.length > batas ? teks.slice(0, batas) : teks;

    await ctx.db.insert("galatAplikasi", {
      versiAplikasi: potong(args.versiAplikasi, BATAS_VERSI),
      versiAndroid: potong(args.versiAndroid, BATAS_VERSI),
      perangkat: potong(args.perangkat, BATAS_VERSI),
      pesan: potong(args.pesan, BATAS_PESAN),
      tumpukan: potong(args.tumpukan, BATAS_TUMPUKAN),
      terjadiPada: args.terjadiPada,
      diterimaPada: sekarang,
      kunci: potong(args.kunci, 64),
      // Kolom opsional agar tipe insert===select; diisi saat admin menandai.
      ditinjauPada: undefined,
      ditinjauOleh: undefined,
    });
    return { diterima: true, alasan: null };
  },
});

/** Daftar laporan terbaru untuk panel admin. */
export const daftar = query({
  args: { batas: v.optional(v.number()) },
  handler: async (ctx, { batas }) => {
    await requireAdminSession(ctx);
    const ambil = Math.min(Math.max(batas ?? 50, 1), 200);
    const rows = await ctx.db
      .query("galatAplikasi")
      .withIndex("by_diterima")
      .order("desc")
      .take(ambil);
    const total = (await ctx.db.query("galatAplikasi").collect()).length;
    return {
      batas: ambil,
      total,
      rows: rows.map((r) => ({
        id: String(r._id),
        versiAplikasi: r.versiAplikasi,
        versiAndroid: r.versiAndroid,
        perangkat: r.perangkat,
        pesan: r.pesan,
        tumpukan: r.tumpukan,
        terjadiPada: r.terjadiPada,
        diterimaPada: r.diterimaPada,
        ditinjauPada: r.ditinjauPada ?? null,
        status: r.status ?? "baru",
        catatanAdmin: r.catatanAdmin ?? null,
        dibalasPada: r.dibalasPada ?? null,
      })),
    };
  },
});

/** Tandai laporan sudah ditinjau admin. */
export const tandaiDitinjau = mutation({
  args: { id: v.id("galatAplikasi") },
  handler: async (ctx, { id }) => {
    const { userId } = await requireAdminSession(ctx);
    await ctx.db.patch(id, { ditinjauPada: Date.now(), ditinjauOleh: userId });
    return { ok: true };
  },
});
/** A3 — admin membalas laporan: catatan + status selesai. */
export const balas = mutation({
  args: { id: v.id("galatAplikasi"), catatan: v.string() },
  handler: async (ctx, { id, catatan }) => {
    const { userId } = await requireAdminSession(ctx);
    const teks = catatan.trim();
    if (teks.length < 5) throw new Error("Catatan minimal 5 karakter.");
    const row = await ctx.db.get(id);
    if (row === null) throw new Error("Laporan tidak ditemukan.");
    const sekarang = Date.now();
    await ctx.db.patch(id, {
      catatanAdmin: teks.slice(0, 1000),
      status: "selesai",
      dibalasPada: sekarang,
      dibalasOleh: userId,
      ditinjauPada: row.ditinjauPada ?? sekarang,
      ditinjauOleh: row.ditinjauOleh ?? userId,
    });
    return { ok: true };
  },
});

/**
 * A4 — aksi massal: tandai banyak laporan sekaligus.
 *
 * Dipakai saat sekumpulan error berasal dari satu penyebab yang sama (mis.
 * satu versi aplikasi). Menandai satu per satu membuat antrean menumpuk dan
 * admin berhenti membuka layar ini.
 */
export const tandaiBanyak = mutation({
  args: {
    ids: v.array(v.id("galatAplikasi")),
    status: v.union(v.literal("ditinjau"), v.literal("selesai")),
  },
  handler: async (ctx, { ids, status }) => {
    const { userId } = await requireAdminSession(ctx);
    if (ids.length === 0) throw new Error("Tidak ada laporan yang dipilih.");
    if (ids.length > 100) throw new Error("Maksimal 100 laporan sekaligus.");
    const sekarang = Date.now();
    let jumlah = 0;
    for (const id of ids) {
      const row = await ctx.db.get(id);
      if (row === null) continue;
      await ctx.db.patch(id, {
        status,
        ditinjauPada: row.ditinjauPada ?? sekarang,
        ditinjauOleh: row.ditinjauOleh ?? userId,
      });
      jumlah += 1;
    }
    return { jumlah };
  },
});

/** A1 — angka ringkas untuk dashboard admin (laporan galat saja). */
export const ringkasanGalat = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminSession(ctx);
    const rows = await ctx.db.query("galatAplikasi").collect();
    const hitung = (s: string) => rows.filter((r) => (r.status ?? "baru") === s).length;
    return {
      total: rows.length,
      baru: hitung("baru"),
      ditinjau: hitung("ditinjau"),
      selesai: hitung("selesai"),
    };
  },
});