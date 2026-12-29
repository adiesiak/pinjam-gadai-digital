import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { ROLES } from "./schema";
import { requireAdminSession } from "./adminAuthz";
import { audit } from "./system";
import { tautanBerkas } from "./berkas";

/**
 * ============================================================================
 * DAFTAR HITAM PINDAI
 * ============================================================================
 * Catatan orang yang pernah berutang kepada pendana dan tidak menyelesaikannya
 * (arisan, pinjam pribadi, talangan, rentenir). Dipakai sebagai pemeriksaan
 * sebelum menyalurkan dana — "BI checking" versi internal PINDAI.
 *
 * BEDA dengan catatan pribadi biasa:
 *  - Data LENGKAP: nama, alamat, identitas, bukti foto. TANPA masking.
 *  - TANPA masa berlaku; catatan hidup sampai ditandai lunas atau dihapus.
 *  - TANPA batas jumlah.
 *
 * ATURAN KERAS (dipatuhi kode dan ditampilkan di aplikasi):
 *  1. Hanya akun penyedia dana terverifikasi yang boleh MELIHAT dan MENULIS.
 *     Peminjam biasa tidak bisa membuka daftar ini.
 *  2. Data TIDAK BOLEH DIPUBLIKASIKAN keluar platform (situs lain, grup
 *     WhatsApp, media sosial) tanpa izin. Lihat `ATURAN_KERAHASIAAN`.
 *  3. Setiap catatan WAJIB punya bukti unggahan; tanpa bukti ditolak.
 *  4. Setiap penulisan & perubahan dicatat di audit log.
 *  5. Nama pemilik catatan tetap terlihat oleh pendana lain supaya bisa
 *     ditanya langsung bila perlu — bukan anonim.
 *  6. Yang merasa dicatat keliru bisa mengajukan BANDING; peninjau memutuskan.
 */
export const ATURAN_KERAHASIAAN = [
  "Daftar ini HANYA untuk akun pendana terverifikasi PINDAI.",
  "Data (nama, alamat, identitas, bukti) tidak boleh dipublikasikan ke luar platform — situs lain, grup WhatsApp, atau media sosial — tanpa izin PINDAI.",
  "Daftar ini catatan pengguna berbukti, BUKAN putusan pengadilan. Kebenaran klaim ada pada pelapor.",
  "Pendana wajib melampirkan bukti sebelum menyimpan; laporan tanpa bukti tidak diterima.",
  "Yang merasa dicatat keliru berhak mengajukan banding; catatan yang terbukti salah ditandai.",
] as const;

const PANJANG_MAKS_NAMA = 80;
const PANJANG_MAKS_URAIAN = 1000;
const PANJANG_MAKS_ALAMAT = 200;
const MAKS_BUKTI = 5;

/**
 * Gerbang TINGKAT 1 — peran: admin atau pendana (`dana`).
 *
 * Peran `dana` bisa dinaikkan sendiri lewat `alokasiDana:naikPeranDana`, jadi
 * gerbang ini SENDIRIAN TIDAK CUKUP untuk daftar hitam. Semua operasi data
 * wajib lewat `requireAksesHitam` di bawah.
 */
async function requirePeranPendana(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  if (userId === null) throw new Error("Masuk sebagai pendana untuk membuka daftar hitam.");
  const user = await ctx.db.get(userId);
  if (user === null) throw new Error("Akun tidak ditemukan.");
  const admin = user.role === ROLES.ADMIN;
  if (!admin && user.role !== ROLES.DANA) {
    throw new Error(
      "Daftar hitam hanya untuk admin dan akun pendana. Ajukan diri sebagai pendana lebih dulu.",
    );
  }
  return { userId, user, admin };
}

/**
 * Gerbang TINGKAT 2 — persetujuan admin.
 *
 * Admin lolos otomatis. Pendana hanya lolos bila pengajuan aksesnya berstatus
 * `disetujui`. Penolakan/pencabutan berlaku seketika, termasuk untuk sesi yang
 * masih hidup, karena status dibaca ulang setiap permintaan.
 */
async function requireAksesHitam(ctx: QueryCtx) {
  const { userId, user, admin } = await requirePeranPendana(ctx);
  if (admin) {
    // Admin adalah pintu belakang ke data lengkap daftar hitam; wajib lolos
    // TOTP seperti panel admin lainnya (bukan sekadar peran).
    await requireAdminSession(ctx);
    return { userId, user, admin, akses: null };
  }

  const pengajuan = await ctx.db
    .query("aksesDaftarHitam")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .first();

  if (pengajuan === null) {
    throw new Error(
      "Akses daftar hitam belum diajukan. Ajukan akses, lalu tunggu persetujuan admin.",
    );
  }
  if (pengajuan.status === "menunggu") {
    throw new Error("Pengajuan akses daftar hitam Anda sedang menunggu persetujuan admin.");
  }
  if (pengajuan.status === "ditolak") {
    throw new Error(
      "Pengajuan akses daftar hitam Anda ditolak admin" +
        (pengajuan.catatanAdmin ? `: ${pengajuan.catatanAdmin}` : "."),
    );
  }
  if (pengajuan.status === "dicabut") {
    throw new Error(
      "Akses daftar hitam Anda dicabut admin" +
        (pengajuan.catatanAdmin ? `: ${pengajuan.catatanAdmin}` : "."),
    );
  }
  // #44 — persetujuan aturan wajib dicatat SEBELUM data dibuka. Ini dasar
  // hukum bahwa pendana tahu larangan menyebarkan data.
  if (pengajuan.setujuAturan !== true) {
    throw new Error(
      "Setujui aturan kerahasiaan daftar hitam lebih dulu sebelum membuka data.",
    );
  }
  return { userId, user, admin, akses: pengajuan };
}

/** Sidik jari identitas untuk pencarian; identitas mentah tetap disimpan. */
async function sidikJariIdentitas(mentah: string): Promise<string> {
  const bersih = mentah.replace(/\s+/g, "").toUpperCase();
  const data = new TextEncoder().encode("pindai-daftar-hitam:" + bersih);
  const digest = await crypto.subtle.digest("SHA-256", data as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** URL unggah bukti; hanya pendana. */
export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAksesHitam(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

/** Aturan kerahasiaan untuk ditampilkan apa adanya di aplikasi. */
export const aturan = query({
  args: {},
  returns: v.array(v.string()),
  handler: async () => [...ATURAN_KERAHASIAAN],
});

/** Simpan satu laporan. Bukti wajib minimal satu. */
export const simpan = mutation({
  args: {
    namaLengkap: v.string(),
    identitas: v.optional(v.string()),
    alamat: v.optional(v.string()),
    kontak: v.optional(v.string()),
    sosmed: v.optional(v.string()),
    jenis: v.union(
      v.literal("arisan"),
      v.literal("pinjam_pribadi"),
      v.literal("talangan"),
      v.literal("rentenir"),
      v.literal("lainnya"),
    ),
    jumlah: v.optional(v.number()),
    uraian: v.string(),
    buktiIds: v.array(v.id("_storage")),
    /** #40 — pelapor menyatakan laporan benar dan ia bertanggung jawab. */
    pernyataan: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { userId, user } = await requireAksesHitam(ctx);
    if (args.pernyataan !== true) {
      throw new Error(
        "Centang pernyataan tanggung jawab dulu: laporan palsu bisa berakibat hukum.",
      );
    }

    // #8 — HANYA bukti foto yang wajib. Nama, identitas, alamat, kontak, dan
    // sosmed boleh kosong; laporan tanpa nama tetap berguna karena bukti yang
    // menentukan, dan pendana bisa menelusuri lewat bukti itu.
    let nama = args.namaLengkap.trim();
    if (nama.length > PANJANG_MAKS_NAMA) {
      throw new Error(`Nama maksimal ${PANJANG_MAKS_NAMA} karakter.`);
    }
    if (nama.length === 0) nama = "Tanpa nama";
    let uraian = args.uraian.trim();
    if (uraian.length > PANJANG_MAKS_URAIAN) {
      throw new Error(`Uraian maksimal ${PANJANG_MAKS_URAIAN} karakter.`);
    }
    if (uraian.length === 0) uraian = "Tanpa uraian (bukti dilampirkan).";
    if (args.buktiIds.length === 0) throw new Error("Lampirkan minimal satu bukti foto.");
    if (args.buktiIds.length > MAKS_BUKTI) throw new Error(`Bukti maksimal ${MAKS_BUKTI} berkas.`);
    for (const id of args.buktiIds) {
      if ((await ctx.db.system.get(id)) === null) {
        throw new Error("Salah satu bukti tidak ditemukan di storage. Unggah ulang.");
      }
    }
    if (args.jumlah !== undefined && (!Number.isSafeInteger(args.jumlah) || args.jumlah <= 0)) {
      throw new Error("Jumlah utang wajib rupiah bulat positif.");
    }

    const sekarang = Date.now();
    const identitas = args.identitas?.trim() ?? undefined;
    const id = await ctx.db.insert("daftarHitam", {
      pelaporId: userId,
      namaLengkap: nama,
      identitas: identitas !== undefined && identitas !== "" ? identitas : undefined,
      identitasHash:
        identitas !== undefined && identitas.replace(/\s+/g, "").length >= 4
          ? await sidikJariIdentitas(identitas)
          : undefined,
      alamat: args.alamat?.trim().slice(0, PANJANG_MAKS_ALAMAT) || undefined,
      kontak: args.kontak?.trim().slice(0, 40) || undefined,
      sosmed: args.sosmed?.trim().slice(0, 80) || undefined,
      jenis: args.jenis,
      jumlah: args.jumlah,
      uraian,
      buktiIds: args.buktiIds,
      status: "tercatat",
      // Laporan baru BELUM diverifikasi: hanya admin yang bisa memberi centang.
      terverifikasi: false,
      // #40 — jejak pernyataan pelapor (dasar hukum bila ada sengketa).
      pernyataanTanggungJawab: true,
      pernyataanPada: sekarang,
      dibuatPada: sekarang,
      diperbaruiPada: sekarang,
    });

    await audit(
      ctx,
      userId,
      user.email ?? user.name ?? "pendana",
      "daftar_hitam_simpan",
      `daftarHitam:${id}`,
      `Laporan daftar hitam: ${nama} (${args.jenis}); ${args.buktiIds.length} bukti.`,
    );
    return { id };
  },
});

/**
 * #50 — Skor kelengkapan entri (0–100).
 *
 * Bobot mengikuti nilai pemeriksaan: identitas & alamat menentukan apakah
 * pendana bisa memastikan orang yang benar; bukti menentukan apakah laporan
 * bisa dipertahankan. Nama & uraian sudah wajib, jadi tidak diberi bobot.
 */
function skorKelengkapan(row: {
  identitas?: string;
  alamat?: string;
  kontak?: string;
  jumlah?: number;
  buktiIds: string[];
}): number {
  let skor = 0;
  if (row.identitas !== undefined && row.identitas.trim().length >= 4) skor += 30;
  if (row.alamat !== undefined && row.alamat.trim().length >= 10) skor += 20;
  if (row.kontak !== undefined && row.kontak.trim().length >= 6) skor += 10;
  if (row.jumlah !== undefined && row.jumlah > 0) skor += 10;
  if (row.buktiIds.length >= 1) skor += 20;
  if (row.buktiIds.length >= 2) skor += 10;
  return skor;
}
/** Bentuk tampilan satu baris, termasuk URL bukti (khusus pendana). */
async function tampil(ctx: QueryCtx, row: Doc<"daftarHitam">) {
  const pelapor = await ctx.db.get(row.pelaporId);
  const bukti: string[] = [];
  for (const id of row.buktiIds) {
    // Tautan bertanda tangan berumur pendek, BUKAN URL storage permanen:
    // URL permanen yang pernah tersalin tetap hidup walau akses pendana
    // sudah dicabut (data daftar hitam wajib rahasia).
    const url = await tautanBerkas(id);
    if (url !== null) bukti.push(url);
  }
  return {
    id: String(row._id),
    namaLengkap: row.namaLengkap,
    identitas: row.identitas ?? null,
    alamat: row.alamat ?? null,
    kontak: row.kontak ?? null,
    sosmed: row.sosmed ?? null,
    jenis: row.jenis,
    jumlah: row.jumlah ?? null,
    uraian: row.uraian,
    bukti,
    status: row.status,
    terverifikasi: row.terverifikasi,
    // #50 — skor kelengkapan entri (0–100) agar data lengkap tampil lebih dulu.
    kelengkapan: skorKelengkapan(row),
    pernyataanTanggungJawab: row.pernyataanTanggungJawab === true,
    diverifikasiPada: row.diverifikasiPada ?? null,
    catatanVerifikasi: row.catatanVerifikasi ?? null,
    alasanBanding: row.alasanBanding ?? null,
    bandingPada: row.bandingPada ?? null,
    dibuatPada: row.dibuatPada,
    pelaporNama: pelapor?.name ?? pelapor?.email ?? "pendana",
  };
}

/**
 * Cari di seluruh daftar hitam: nama, identitas (mentah maupun hash), alamat,
 * kontak. Hasil LENGKAP termasuk URL bukti — hanya untuk pendana.
 */
export const cari = query({
  args: {
    kata: v.string(),
    /** Filter jenis utang; kosong = semua jenis. */
    jenis: v.optional(
      v.union(
        v.literal("arisan"),
        v.literal("pinjam_pribadi"),
        v.literal("talangan"),
        v.literal("rentenir"),
        v.literal("lainnya"),
        v.literal("semua"),
      ),
    ),
    /** Filter status; kosong = semua status. */
    status: v.optional(
      v.union(
        v.literal("tercatat"),
        v.literal("lunas"),
        v.literal("banding"),
        v.literal("semua"),
      ),
    ),
    /** true = hanya laporan bercentang PINDAI. */
    hanyaTerverifikasi: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireAksesHitam(ctx);
    const kata = args.kata.trim();
    const jenis = args.jenis ?? "semua";
    const status = args.status ?? "semua";
    const rows = await ctx.db.query("daftarHitam").order("desc").take(2000);

    // --- filter (6) ---
    let cocok = rows;
    if (jenis !== "semua") cocok = cocok.filter((r) => r.jenis === jenis);
    if (status !== "semua") cocok = cocok.filter((r) => r.status === status);
    if (args.hanyaTerverifikasi === true) cocok = cocok.filter((r) => r.terverifikasi);

    // --- pencarian teks ---
    if (kata.length > 0) {
      const hash = kata.replace(/\s+/g, "").length >= 4 ? await sidikJariIdentitas(kata) : null;
      const k = kata.toLowerCase();
      cocok = cocok.filter(
        (r) =>
          r.namaLengkap.toLowerCase().includes(k) ||
          (r.alamat ?? "").toLowerCase().includes(k) ||
          (r.kontak ?? "").toLowerCase().includes(k) ||
          (r.identitas ?? "").replace(/\s+/g, "").toLowerCase().includes(k.replace(/\s+/g, "")) ||
          (hash !== null && r.identitasHash === hash),
      );
    }
    // #50 — data lengkap & terverifikasi lebih dulu: pendana tidak perlu
    // menggulir laporan setengah jadi untuk menemukan yang bisa dipakai.
    cocok = cocok
      .slice()
      .sort(
        (a, b) =>
          Number(b.terverifikasi) - Number(a.terverifikasi) ||
          skorKelengkapan(b) - skorKelengkapan(a),
      );
    const hasil = [];
    for (const r of cocok.slice(0, 200)) hasil.push(await tampil(ctx, r));
    return { total: cocok.length, baris: hasil };
  },
});

/**
 * CARI DUPLIKAT (8) — peringatan sebelum menyimpan laporan baru.
 *
 * Dipanggil aplikasi saat pengguna selesai mengisi nama/identitas. Hasilnya
 * bukan larangan: dua orang bisa bernama sama. Aplikasi menampilkan peringatan
 * supaya pelapor memeriksa dulu, bukan menolak mentah.
 */
export const cekDuplikat = query({
  args: { nama: v.string(), identitas: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireAksesHitam(ctx);
    const nama = args.nama.trim().toLowerCase();
    const identitasBersih = (args.identitas ?? "").replace(/\s+/g, "");
    if (nama.length < 3 && identitasBersih.length < 4) {
      return { adaKemungkinan: false, jumlah: 0, contoh: [] as string[] };
    }
    const hash = identitasBersih.length >= 4 ? await sidikJariIdentitas(args.identitas!) : null;
    const rows = await ctx.db.query("daftarHitam").order("desc").take(2000);
    const cocok = rows.filter((r) => {
      const namaSama = nama.length >= 3 && r.namaLengkap.toLowerCase().includes(nama);
      const idSama =
        identitasBersih.length >= 4 &&
        ((hash !== null && r.identitasHash === hash) ||
          (r.identitas ?? "").replace(/\s+/g, "").toLowerCase().includes(identitasBersih.toLowerCase()));
      return namaSama || idSama;
    });
    // #38 — pisahkan "orang yang sama" dari "namanya kebetulan sama".
    // Identitas berbeda = kemungkinan besar ORANG BERBEDA; ini yang mencegah
    // salah tuduh, kesalahan paling sering pada daftar hitam.
    const samar = (r: { namaLengkap: string }) =>
      r.namaLengkap
        .split(/\s+/)
        .map((k) => (k.length <= 2 ? k : k.slice(0, 2) + "*".repeat(k.length - 2)))
        .join(" ");
    const samaIdentitas = cocok.filter(
      (r) => hash !== null && r.identitasHash === hash,
    );
    const namaSaja = cocok.filter(
      (r) => !(hash !== null && r.identitasHash === hash),
    );
    return {
      adaKemungkinan: cocok.length > 0,
      jumlah: cocok.length,
      /** Laporan dengan identitas yang SAMA — kemungkinan orang yang sama. */
      jumlahSamaIdentitas: samaIdentitas.length,
      /** Nama mirip tapi identitas berbeda/kosong — kemungkinan orang BERBEDA. */
      jumlahNamaSaja: namaSaja.length,
      contoh: cocok.slice(0, 3).map(samar),
      contohNamaSaja: namaSaja.slice(0, 3).map(samar),
    };
  },
});

/** Laporan milik sendiri (termasuk yang berstatus lunas/banding). */
export const milikSaya = query({
  args: {},
  handler: async (ctx) => {
    await requireAksesHitam(ctx);
    const userId = (await getAuthUserId(ctx))!;
    const rows = await ctx.db
      .query("daftarHitam")
      .withIndex("by_pelapor", (q) => q.eq("pelaporId", userId))
      .order("desc")
      .collect();
    const hasil = [];
    for (const r of rows) hasil.push(await tampil(ctx, r));
    return hasil;
  },
});

/** Ringkasan angka untuk kepala layar. */
export const ringkasan = query({
  args: {},
  handler: async (ctx) => {
    await requireAksesHitam(ctx);
    const userId = (await getAuthUserId(ctx))!;
    const semua = await ctx.db.query("daftarHitam").collect();
    return {
      totalNasional: semua.length,
      milikSaya: semua.filter((r) => r.pelaporId === userId).length,
      berbanding: semua.filter((r) => r.status === "banding").length,
    };
  },
});

/** Pelapor menandai utangnya sudah lunas (catatan tetap ada). */
export const tandaiLunas = mutation({
  args: { id: v.id("daftarHitam") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Harus masuk terlebih dahulu.");
    const row = await ctx.db.get(args.id);
    if (row === null) throw new Error("Catatan tidak ditemukan.");
    if (row.pelaporId !== userId) throw new Error("Catatan itu bukan laporan Anda.");
    await ctx.db.patch(args.id, { status: "lunas", diperbaruiPada: Date.now() });
    await audit(ctx, userId, "pendana", "daftar_hitam_lunas", `daftarHitam:${args.id}`, `Utang ${row.namaLengkap} ditandai lunas.`);
    return { ok: true };
  },
});

/** Pelapor menghapus laporannya sendiri (bukti ikut dibersihkan). */
export const hapus = mutation({
  args: { id: v.id("daftarHitam") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Harus masuk terlebih dahulu.");
    const row = await ctx.db.get(args.id);
    if (row === null) throw new Error("Catatan tidak ditemukan.");
    if (row.pelaporId !== userId) throw new Error("Catatan itu bukan laporan Anda.");
    for (const id of row.buktiIds) await ctx.storage.delete(id);
    await ctx.db.delete(args.id);
    await audit(ctx, userId, "pendana", "daftar_hitam_hapus", `daftarHitam:${args.id}`, `Laporan ${row.namaLengkap} dihapus.`);
    return { ok: true };
  },
});

/** Ajukan banding (siapa pun yang masuk, tidak harus pendana). */
export const ajukanBanding = mutation({
  args: { id: v.id("daftarHitam"), alasan: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Masuk untuk mengajukan banding.");
    const alasan = args.alasan.trim();
    if (alasan.length < 20) throw new Error("Alasan banding minimal 20 karakter.");
    const row = await ctx.db.get(args.id);
    if (row === null) throw new Error("Catatan tidak ditemukan.");
    if (row.status === "banding") throw new Error("Banding catatan ini sudah diajukan.");
    await ctx.db.patch(args.id, {
      status: "banding",
      alasanBanding: alasan.slice(0, 600),
      bandingPada: Date.now(),
      diperbaruiPada: Date.now(),
    });
    await audit(ctx, userId, "pengguna", "daftar_hitam_banding", `daftarHitam:${args.id}`, "Banding diajukan.");
    return { ok: true };
  },
});

/** Peninjau (admin) menerima/menolak banding. */
export const putuskanBanding = mutation({
  args: { id: v.id("daftarHitam"), diterima: v.boolean() },
  handler: async (ctx, args) => {
    const { userId } = await requireAdminSession(ctx);
    const row = await ctx.db.get(args.id);
    if (row === null) throw new Error("Catatan tidak ditemukan.");
    await ctx.db.patch(args.id, {
      status: args.diterima ? "lunas" : "tercatat",
      diperbaruiPada: Date.now(),
    });
    await audit(
      ctx,
      userId,
      "admin",
      "daftar_hitam_putuskan",
      `daftarHitam:${args.id}`,
      `Banding ${row.namaLengkap} ${args.diterima ? "diterima" : "ditolak"}.`,
    );
    return { ok: true };
  },
});
/**
 * Catat bahwa seorang pendana MEMBUKA satu entri.
 *
 * Dipanggil klien saat kartu entri dibuka. Satu baris per (entri, pendana):
 * jumlah dinaikkan dan waktu terakhir diperbarui supaya tidak menumpuk.
 * Dibatasi jeda 60 detik agar klik berulang di menit yang sama tidak
 * menambah hitungan; jejak tetap jujur ("dibuka berapa kali").
 */
export const catatAkses = mutation({
  args: { id: v.id("daftarHitam") },
  handler: async (ctx, args) => {
    const { userId } = await requireAksesHitam(ctx);
    const entri = await ctx.db.get(args.id);
    if (entri === null) throw new Error("Catatan tidak ditemukan.");

    const sekarang = Date.now();
    const ada = await ctx.db
      .query("daftarHitamAkses")
      .withIndex("by_entri", (q) => q.eq("daftarHitamId", args.id))
      .collect();
    const milikSaya = ada.find((a) => a.pendanaId === userId);

    if (milikSaya === undefined) {
      await ctx.db.insert("daftarHitamAkses", {
        daftarHitamId: args.id,
        pendanaId: userId,
        jumlah: 1,
        pertamaPada: sekarang,
        terakhirPada: sekarang,
      });
      return { jumlah: 1, baru: true };
    }
    if (sekarang - milikSaya.terakhirPada < 60_000) {
      return { jumlah: milikSaya.jumlah, baru: false };
    }
    await ctx.db.patch(milikSaya._id, {
      jumlah: milikSaya.jumlah + 1,
      terakhirPada: sekarang,
    });
    return { jumlah: milikSaya.jumlah + 1, baru: false };
  },
});

/** Siapa saja pendana yang sudah membuka satu entri (urut terbaru). */
export const aksesEntri = query({
  args: { id: v.id("daftarHitam") },
  handler: async (ctx, args) => {
    await requireAksesHitam(ctx);
    const rows = await ctx.db
      .query("daftarHitamAkses")
      .withIndex("by_entri", (q) => q.eq("daftarHitamId", args.id))
      .order("desc")
      .take(50);
    const hasil = [];
    for (const r of rows) {
      const pendana = await ctx.db.get(r.pendanaId);
      hasil.push({
        pendana: pendana?.name ?? pendana?.email ?? "pendana",
        jumlah: r.jumlah,
        terakhirPada: r.terakhirPada,
      });
    }
    return hasil;
  },
});

/** Riwayat akses milik pendana sendiri (entri apa saja yang ia buka). */
export const aksesSaya = query({
  args: {},
  handler: async (ctx) => {
    await requireAksesHitam(ctx);
    const userId = (await getAuthUserId(ctx))!;
    const rows = await ctx.db
      .query("daftarHitamAkses")
      .withIndex("by_pendana", (q) => q.eq("pendanaId", userId))
      .order("desc")
      .take(100);
    const hasil = [];
    for (const r of rows) {
      const entri = await ctx.db.get(r.daftarHitamId);
      if (entri === null) continue;
      hasil.push({
        id: String(entri._id),
        namaLengkap: entri.namaLengkap,
        jumlah: r.jumlah,
        terakhirPada: r.terakhirPada,
      });
    }
    return hasil;
  },
});
/**
 * ANTREAN VERIFIKASI untuk admin: laporan yang belum diperiksa.
 *
 * Kenapa dipisah: laporan pendana adalah klaim. Centang PINDAI berarti bukti
 * sudah benar-benar dilihat manusia. Tanpa antrean, admin tidak tahu mana yang
 * perlu diperiksa lebih dulu.
 */
export const antreanVerifikasi = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminSession(ctx);
    const rows = await ctx.db.query("daftarHitam").order("asc").collect();
    const belum = rows.filter((r) => !r.terverifikasi);
    const hasil = [];
    for (const r of belum.slice(0, 200)) hasil.push(await tampil(ctx, r));
    return {
      jumlahBelum: belum.length,
      jumlahTerverifikasi: rows.filter((r) => r.terverifikasi).length,
      baris: hasil,
    };
  },
});

/**
 * Admin memverifikasi satu laporan setelah memeriksa buktinya.
 *
 * `setuju=false` dipakai untuk MENOLAK laporan: catatan dicabut dari daftar
 * (status banding) supaya tidak dipakai sebagai dasar menolak calon peminjam.
 * Penolakan wajib beralasan dan tercatat di audit.
 */
export const verifikasi = mutation({
  args: {
    id: v.id("daftarHitam"),
    setuju: v.boolean(),
    catatan: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireAdminSession(ctx);
    const row = await ctx.db.get(args.id);
    if (row === null) throw new Error("Catatan tidak ditemukan.");
    const catatan = (args.catatan ?? "").trim().slice(0, 300);
    if (!args.setuju && catatan.length < 10) {
      throw new Error("Penolakan wajib disertai alasan minimal 10 karakter.");
    }
    if (args.setuju && row.buktiIds.length === 0) {
      throw new Error("Tidak bisa memverifikasi laporan tanpa bukti.");
    }
    const sekarang = Date.now();
    await ctx.db.patch(args.id, {
      terverifikasi: args.setuju,
      diverifikasiOleh: userId,
      diverifikasiPada: sekarang,
      catatanVerifikasi: catatan === "" ? undefined : catatan,
      // Laporan yang ditolak dikeluarkan dari daftar aktif.
      status: args.setuju ? row.status : "banding",
      diperbaruiPada: sekarang,
    });
    await audit(
      ctx,
      userId,
      "admin",
      args.setuju ? "daftar_hitam_verifikasi" : "daftar_hitam_tolak",
      `daftarHitam:${args.id}`,
      `${row.namaLengkap}: ${args.setuju ? "diverifikasi PINDAI" : "ditolak"}${catatan === "" ? "" : " — " + catatan}`,
    );
    return { ok: true };
  },
});
/**
 * ===========================================================================
 * UTAS SANGGAHAN — kedua sisi didengar sebelum keputusan.
 * ===========================================================================
 * Bedanya dengan `ajukanBanding` (satu klik): di sini pihak yang tercatat bisa
 * MENJAWAB isi laporan, pelapor membalas, lalu admin memutuskan dengan melihat
 * seluruh percakapan. Sanggahan membuka status "banding" tanpa menghapus data.
 */

/** Lihat utas sanggahan satu entri (pendana & admin). */
export const utasSanggahan = query({
  args: { id: v.id("daftarHitam") },
  handler: async (ctx, args) => {
    await requireAksesHitam(ctx);
    const rows = await ctx.db
      .query("daftarHitamSanggahan")
      .withIndex("by_entri", (q) => q.eq("daftarHitamId", args.id))
      .order("asc")
      .take(100);
    const hasil = [];
    for (const r of rows) {
      const penulis = await ctx.db.get(r.penulisId);
      hasil.push({
        id: String(r._id),
        peran: r.peran,
        penulis: penulis?.name ?? penulis?.email ?? r.peran,
        isi: r.isi,
        dibuatPada: r.dibuatPada,
      });
    }
    return hasil;
  },
});

/**
 * Tulis sanggahan/bantuan pada utas.
 *
 * Siapa pun yang masuk boleh menanggapi sebagai `tercatat` — karena pihak yang
 * merasa dirugikan mungkin belum punya akun pendana. Pelapor membalas dengan
 * `peran: "pelapor"` (harus pemilik laporan). Admin bisa menulis catatan.
 */
export const tulisSanggahan = mutation({
  args: {
    id: v.id("daftarHitam"),
    isi: v.string(),
    peran: v.union(v.literal("tercatat"), v.literal("pelapor")),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Masuk untuk menyampaikan sanggahan.");
    const isi = args.isi.trim();
    if (isi.length < 20) throw new Error("Sanggahan minimal 20 karakter.");
    if (isi.length > 800) throw new Error("Sanggahan maksimal 800 karakter.");

    const row = await ctx.db.get(args.id);
    if (row === null) throw new Error("Catatan tidak ditemukan.");
    if (args.peran === "pelapor" && row.pelaporId !== userId) {
      throw new Error("Hanya pelapor catatan ini yang bisa membalas sebagai pelapor.");
    }
    if (row.status === "lunas" && args.peran === "tercatat") {
      throw new Error("Catatan ini sudah ditandai lunas; sanggahan tidak diperlukan.");
    }

    const sekarang = Date.now();
    await ctx.db.insert("daftarHitamSanggahan", {
      daftarHitamId: args.id,
      peran: args.peran,
      penulisId: userId,
      isi,
      dibuatPada: sekarang,
    });
    // Sanggahan pertama dari pihak tercatat otomatis membuka status banding.
    if (args.peran === "tercatat" && row.status === "tercatat") {
      await ctx.db.patch(args.id, {
        status: "banding",
        alasanBanding: isi.slice(0, 600),
        bandingPada: sekarang,
        diperbaruiPada: sekarang,
      });
    }
    await audit(
      ctx,
      userId,
      args.peran,
      "daftar_hitam_sanggahan",
      `daftarHitam:${args.id}`,
      `Sanggahan (${args.peran}) pada catatan ${row.namaLengkap}.`,
    );
    return { ok: true };
  },
});
/**
 * ===========================================================================
 * PENGAJUAN & PERSETUJUAN AKSES DAFTAR HITAM
 * ===========================================================================
 * Alur: pendana mengajukan (+alasan) → admin memutuskan → bila disetujui,
 * pendana baru bisa membaca & menulis. Admin bisa mencabut kapan saja.
 */

/** Status akses akun ini (untuk menentukan layar mana yang tampil). */
export const statusAksesSaya = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) {
      return { peran: "tamu", status: null, catatanAdmin: null, setujuAturan: false, nama: null };
    }
    const user = await ctx.db.get(userId);
    if (user === null) {
      return { peran: "tamu", status: null, catatanAdmin: null, setujuAturan: false, nama: null };
    }
    if (user.role === ROLES.ADMIN) {
      return {
        peran: "admin",
        status: "disetujui",
        catatanAdmin: null,
        setujuAturan: true,
        nama: user.name ?? user.email ?? "Admin",
      };
    }
if (user.role !== ROLES.DANA && user.pendanaAktif !== true) {
      return { peran: "bukan_pendana", status: null, catatanAdmin: null, setujuAturan: false, nama: null };
    }
    const pengajuan = await ctx.db
      .query("aksesDaftarHitam")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();
    return {
      peran: "pendana",
      status: pengajuan?.status ?? null,
      catatanAdmin: pengajuan?.catatanAdmin ?? null,
      setujuAturan: pengajuan?.setujuAturan === true,
      nama: user.name ?? user.email ?? "Pendana",
    };
  },
});

/**
 * Pendana mengajukan akses. Wajib beralasan agar admin bisa menilai.
 * Boleh diajukan ulang setelah ditolak/dicabut (status kembali `menunggu`).
 */
export const ajukanAkses = mutation({
  args: { alasan: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Masuk sebagai pendana lebih dulu.");
    const user = await ctx.db.get(userId);
    if (user === null) throw new Error("Akun tidak ditemukan.");
    if (user.role === ROLES.ADMIN) return { status: "disetujui" as const };
if (user.role !== ROLES.DANA && user.pendanaAktif !== true) {
      throw new Error(
        "Hanya akun pendana yang bisa mengajukan akses daftar hitam. Ajukan diri sebagai pendana lebih dulu.",
      );
    }
    const alasan = args.alasan.trim();
    if (alasan.length < 20) throw new Error("Alasan pengajuan minimal 20 karakter.");
    if (alasan.length > 400) throw new Error("Alasan pengajuan maksimal 400 karakter.");

    const sekarang = Date.now();
    const pengajuan = await ctx.db
      .query("aksesDaftarHitam")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();

    if (pengajuan === null) {
      await ctx.db.insert("aksesDaftarHitam", {
        userId,
        status: "menunggu",
        alasanPengajuan: alasan,
        diajukanPada: sekarang,
      });
    } else if (pengajuan.status === "disetujui") {
      return { status: "disetujui" as const };
    } else if (pengajuan.status === "menunggu") {
      throw new Error("Pengajuan Anda masih menunggu persetujuan admin.");
    } else {
      // ditolak / dicabut -> boleh mengajukan ulang
      await ctx.db.patch(pengajuan._id, {
        status: "menunggu",
        alasanPengajuan: alasan,
        diajukanPada: sekarang,
        diputuskanOleh: undefined,
        diputuskanPada: undefined,
        catatanAdmin: undefined,
      });
    }
    await audit(
      ctx,
      userId,
      user.email ?? user.name ?? "pendana",
      "daftar_hitam_ajukan_akses",
      `aksesDaftarHitam:${userId}`,
      `Pendana mengajukan akses daftar hitam: ${alasan}`,
    );
    return { status: "menunggu" as const };
  },
});

/** Antrean pengajuan untuk admin. */
export const antreanAkses = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminSession(ctx);
    const rows = await ctx.db
      .query("aksesDaftarHitam")
      .withIndex("by_status", (q) => q.eq("status", "menunggu"))
      .order("asc")
      .take(100);
    const hasil = [];
    for (const r of rows) {
      const user = await ctx.db.get(r.userId);
      hasil.push({
        userId: String(r.userId),
        nama: user?.name ?? user?.email ?? "pendana",
        email: user?.email ?? null,
        alasan: r.alasanPengajuan,
        diajukanPada: r.diajukanPada,
      });
    }
    const semua = await ctx.db.query("aksesDaftarHitam").collect();
    return {
      jumlahMenunggu: rows.length,
      jumlahDisetujui: semua.filter((x) => x.status === "disetujui").length,
      baris: hasil,
    };
  },
});

/** Admin memutuskan: setuju / tolak / cabut. */
export const putuskanAkses = mutation({
  args: {
    userId: v.id("users"),
    setuju: v.boolean(),
    catatan: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId: adminId } = await requireAdminSession(ctx);
    const user = await ctx.db.get(args.userId);
    if (user === null) throw new Error("Akun pendana tidak ditemukan.");
    if (user.role === ROLES.ADMIN) throw new Error("Akun admin tidak perlu diputuskan.");
if (user.role !== ROLES.DANA && user.pendanaAktif !== true) {
      throw new Error("Akun itu bukan pendana, jadi tidak bisa diberi akses daftar hitam.");
    }
    const catatan = (args.catatan ?? "").trim().slice(0, 300);
    if (!args.setuju && catatan.length < 10) {
      throw new Error("Penolakan/pencabutan wajib disertai alasan minimal 10 karakter.");
    }

    const sekarang = Date.now();
    const pengajuan = await ctx.db
      .query("aksesDaftarHitam")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .first();

    if (pengajuan === null) {
      if (!args.setuju) throw new Error("Belum ada pengajuan untuk ditolak.");
      await ctx.db.insert("aksesDaftarHitam", {
        userId: args.userId,
        status: "disetujui",
        alasanPengajuan: "Diberikan langsung oleh admin.",
        diajukanPada: sekarang,
        diputuskanOleh: adminId,
        diputuskanPada: sekarang,
        catatanAdmin: catatan === "" ? undefined : catatan,
      });
    } else {
      await ctx.db.patch(pengajuan._id, {
        status: args.setuju ? "disetujui" : "ditolak",
        diputuskanOleh: adminId,
        diputuskanPada: sekarang,
        catatanAdmin: catatan === "" ? undefined : catatan,
      });
    }
    await audit(
      ctx,
      adminId,
      "admin",
      args.setuju ? "daftar_hitam_setujui_akses" : "daftar_hitam_tolak_akses",
      `aksesDaftarHitam:${args.userId}`,
      `${user.email ?? user.name ?? args.userId}: ${args.setuju ? "disetujui" : "ditolak"}${catatan === "" ? "" : " — " + catatan}`,
    );
    return { ok: true };
  },
});

/** Admin mencabut akses yang sudah diberikan. Berlaku seketika. */
export const cabutAkses = mutation({
  args: { userId: v.id("users"), catatan: v.string() },
  handler: async (ctx, args) => {
    const { userId: adminId } = await requireAdminSession(ctx);
    const catatan = args.catatan.trim();
    if (catatan.length < 10) throw new Error("Pencabutan wajib disertai alasan minimal 10 karakter.");
    const pengajuan = await ctx.db
      .query("aksesDaftarHitam")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .first();
    if (pengajuan === null || pengajuan.status !== "disetujui") {
      throw new Error("Akun itu tidak sedang punya akses aktif.");
    }
    await ctx.db.patch(pengajuan._id, {
      status: "dicabut",
      diputuskanOleh: adminId,
      diputuskanPada: Date.now(),
      catatanAdmin: catatan.slice(0, 300),
    });
    await audit(
      ctx,
      adminId,
      "admin",
      "daftar_hitam_cabut_akses",
      `aksesDaftarHitam:${args.userId}`,
      `Akses dicabut: ${catatan}`,
    );
    return { ok: true };
  },
});
/**
 * #44 — Pendana menyetujui aturan kerahasiaan.
 *
 * Disimpan beserta waktunya. Tanpa persetujuan ini, seluruh operasi data
 * daftar hitam ditolak server. Admin tidak perlu (aksesnya audit pemerintahan).
 */
export const setujuiAturan = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Masuk sebagai pendana lebih dulu.");
    const user = await ctx.db.get(userId);
    if (user === null) throw new Error("Akun tidak ditemukan.");
    if (user.role === ROLES.ADMIN) return { ok: true };

    const pengajuan = await ctx.db
      .query("aksesDaftarHitam")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();
    if (pengajuan === null || pengajuan.status !== "disetujui") {
      throw new Error("Akses daftar hitam belum disetujui admin.");
    }
    const sekarang = Date.now();
    await ctx.db.patch(pengajuan._id, {
      setujuAturan: true,
      setujuAturanPada: sekarang,
    });
    await audit(
      ctx,
      userId,
      user.email ?? user.name ?? "pendana",
      "daftar_hitam_setuju_aturan",
      `aksesDaftarHitam:${userId}`,
      "Pendana menyetujui aturan kerahasiaan daftar hitam.",
    );
    return { ok: true };
  },
});

/** #55 — kode alasan baku saat pendana menolak calon karena daftar hitam. */
export const KODE_KEPUTUSAN = [
  "wanprestasi",
  "tidak_bayar_arisan",
  "tidak_bayar_talangan",
  "tidak_kooperatif",
  "identitas_palsu",
  "lainnya",
] as const;

/**
 * #55 — Pendana mencatat alasannya menolak calon peminjam.
 *
 * Satu baris per (entri, pendana); bisa diperbarui. Ini melindungi pendana
 * saat ditanya "kenapa saya ditolak" dan memberi PINDAI data apakah daftar
 * hitam ini benar-benar dipakai.
 */
export const catatKeputusan = mutation({
  args: {
    id: v.id("daftarHitam"),
    kode: v.union(
      v.literal("wanprestasi"),
      v.literal("tidak_bayar_arisan"),
      v.literal("tidak_bayar_talangan"),
      v.literal("tidak_kooperatif"),
      v.literal("identitas_palsu"),
      v.literal("lainnya"),
    ),
    catatan: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId, user } = await requireAksesHitam(ctx);
    const entri = await ctx.db.get(args.id);
    if (entri === null) throw new Error("Catatan tidak ditemukan.");
    const catatan = (args.catatan ?? "").trim().slice(0, 300);
    const sekarang = Date.now();

    const ada = await ctx.db
      .query("daftarHitamKeputusan")
      .withIndex("by_entri", (q) => q.eq("daftarHitamId", args.id))
      .collect();
    const milikSaya = ada.find((k) => k.pendanaId === userId);

    if (milikSaya === undefined) {
      await ctx.db.insert("daftarHitamKeputusan", {
        daftarHitamId: args.id,
        pendanaId: userId,
        kode: args.kode,
        catatan: catatan === "" ? undefined : catatan,
        dibuatPada: sekarang,
        diperbaruiPada: sekarang,
      });
    } else {
      await ctx.db.patch(milikSaya._id, {
        kode: args.kode,
        catatan: catatan === "" ? undefined : catatan,
        diperbaruiPada: sekarang,
      });
    }
    await audit(
      ctx,
      userId,
      user.email ?? user.name ?? "pendana",
      "daftar_hitam_keputusan",
      `daftarHitam:${args.id}`,
      `Keputusan ${args.kode} atas ${entri.namaLengkap}.`,
    );
    return { ok: true };
  },
});

/** #55 — ringkasan keputusan atas satu entri (milik sendiri + agregat). */
export const keputusanEntri = query({
  args: { id: v.id("daftarHitam") },
  handler: async (ctx, args) => {
    const { userId } = await requireAksesHitam(ctx);
    const rows = await ctx.db
      .query("daftarHitamKeputusan")
      .withIndex("by_entri", (q) => q.eq("daftarHitamId", args.id))
      .collect();
    const milikSaya = rows.find((k) => k.pendanaId === userId) ?? null;
    // Agregat per kode: memberi gambaran bagaimana pendana lain menilai entri
    // ini, tanpa membuka identitas mereka.
    const hitung: Record<string, number> = {};
    for (const r of rows) hitung[r.kode] = (hitung[r.kode] ?? 0) + 1;
    return {
      keputusanSaya: milikSaya === null
        ? null
        : { kode: milikSaya.kode, catatan: milikSaya.catatan ?? null },
      jumlahPendana: rows.length,
      agregat: Object.entries(hitung).map(([kode, jumlah]) => ({ kode, jumlah })),
    };
  },
});
