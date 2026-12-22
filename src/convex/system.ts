import { getAuthUserId } from "@convex-dev/auth/server";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
  MutationCtx,
  QueryCtx,
} from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { requireAdminSession } from "./adminAuthz";
import {
  DEFAULT_CONFIG,
  NISBAH_PENDANA_BATAS,
  RETENSI_AUDIT_BATAS,
  RETENSI_LOKASI_BATAS,
  RETENSI_LOG_WA_BATAS,
  THEME_PRESETS,
  gayaAman,
  tarifBulananDariConfig,
  temaAman,
  type SystemConfig,
  type ThemePreset,
} from "../lib/system-config";
import { GAYA_PRESETS, type GayaPreset } from "../lib/template-gaya";
import { clampPlafon } from "../lib/plafon";
import { kanalAktif } from "../lib/preferensiNotifikasi";
import {
  MARGIN_MURABAHAH_MAX_PERSEN,
  MARGIN_MURABAHAH_MIN_PERSEN,
} from "../lib/syariah/murabahah";
import { matriksHarianUntukKlien } from "../lib/matriksHarianKlien";
import { LATE_FEE_POLICY, tarifBiayaDariAngka } from "../lib/loan";
import { bandingkanConfig, type PerubahanConfig } from "../lib/bandingkanConfig";
import {
  AKSI_PER_JENIS,
  rangkumAuditHapus,
  type JenisHapus,
  type RincianHapus,
} from "../lib/auditHapus";
import type { Id } from "./_generated/dataModel";
import {
  apakahSumberDokumen,
  apakahTabelSnapshot,
  type TabelSnapshot,
} from "../lib/backupTabel";
import type { TabelBackupDrive } from "../lib/backupDrive";

/**
 * Konfigurasi sistem, kill switch, snapshot data, dan audit trail.
 * Semua aksi tulis dicatat ke auditLog (append-only).
 */

export const SYSTEM_SLOT = "global";

export { DEFAULT_CONFIG };
export type { SystemConfig };

async function requireAdmin(ctx: QueryCtx) {
  return requireAdminSession(ctx);
}

/**
 * Tulis satu baris audit trail (append-only).
 *
 * `rincianHapus` diisi khusus oleh aksi PENGHAPUSAN data: angka terstruktur
 * tentang berapa baris turunan yang ikut terhapus dan berapa entri jurnal yang
 * dipertahankan. Kalimatnya tetap ada di `detail`; kolom terstruktur ini yang
 * dijumlahkan panel Audit Trail (lihat lib/auditHapus.ts).
 */
export async function audit(
  ctx: MutationCtx,
  aktorUserId: unknown,
  aktorLabel: string,
  aksi: string,
  target?: string,
  detail?: string,
  rincianHapus?: RincianHapus,
): Promise<void> {
  await ctx.db.insert("auditLog", {
    aktorUserId: typeof aktorUserId === "string" ? (aktorUserId as never) : undefined,
    aktorLabel,
    aksi,
    target,
    detail,
    ...(rincianHapus !== undefined ? { rincianHapus } : {}),
    waktu: Date.now(),
  });
}

/** Baca konfigurasi (fallback default bila belum pernah disimpan). */
export async function getConfig(ctx: QueryCtx): Promise<SystemConfig> {
  const row = await ctx.db
    .query("systemConfig")
    .withIndex("by_slot", (q) => q.eq("slot", SYSTEM_SLOT))
    .first();
  if (row === null) return { ...DEFAULT_CONFIG };
  return {
    versi: row.versi ?? DEFAULT_CONFIG.versi,
    tema: temaAman(row.tema),
    gaya: gayaAman(row.gaya),
    // Data lama (sebelum efek musiman jadi sakelar) menyimpan palet salju /
    // karnival dengan efek menyala. Tanpa nilai eksplisit, perlakukan itu
    // sebagai "menyala" agar kampanye yang sedang berjalan tidak mati sendiri;
    // admin tetap bisa mematikannya, dan pilihan itu tersimpan sebagai false.
    efekMusiman:
      row.efekMusiman ??
      ((row.tema === "salju" || row.tema === "karnival") as boolean),
    killSwitch: row.killSwitch ?? DEFAULT_CONFIG.killSwitch,
    maintenanceMode: row.maintenanceMode ?? DEFAULT_CONFIG.maintenanceMode,
    // Baris yang dibuat sebelum sakelar produk ada tetap dianggap menyala.
    produkPinjamanAktif:
      row.produkPinjamanAktif ?? DEFAULT_CONFIG.produkPinjamanAktif,
    produkKreditAktif:
      row.produkKreditAktif ?? DEFAULT_CONFIG.produkKreditAktif,
    produkGadaiAktif: row.produkGadaiAktif ?? DEFAULT_CONFIG.produkGadaiAktif,
    persenAdmin: row.persenAdmin ?? DEFAULT_CONFIG.persenAdmin,
    persenPlatform: row.persenPlatform ?? DEFAULT_CONFIG.persenPlatform,
    persenBunga: row.persenBunga ?? DEFAULT_CONFIG.persenBunga,
    persenBiayaAdmin: row.persenBiayaAdmin ?? DEFAULT_CONFIG.persenBiayaAdmin,
    persenMarginSyariah:
      row.persenMarginSyariah ?? DEFAULT_CONFIG.persenMarginSyariah,
    persenNisbahPendanaSyariah:
      row.persenNisbahPendanaSyariah ??
      DEFAULT_CONFIG.persenNisbahPendanaSyariah,
    persenBungaBulanan1:
      row.persenBungaBulanan1 ?? DEFAULT_CONFIG.persenBungaBulanan1,
    persenBungaBulanan3:
      row.persenBungaBulanan3 ?? DEFAULT_CONFIG.persenBungaBulanan3,
    persenBungaBulanan6:
      row.persenBungaBulanan6 ?? DEFAULT_CONFIG.persenBungaBulanan6,
    persenBungaBulanan9:
      row.persenBungaBulanan9 ?? DEFAULT_CONFIG.persenBungaBulanan9,
    persenBungaBulanan12:
      row.persenBungaBulanan12 ?? DEFAULT_CONFIG.persenBungaBulanan12,
    persenBiayaLayananBulanan:
      row.persenBiayaLayananBulanan ?? DEFAULT_CONFIG.persenBiayaLayananBulanan,
    persenBiayaAdminCicilanBulanan:
      row.persenBiayaAdminCicilanBulanan ??
      DEFAULT_CONFIG.persenBiayaAdminCicilanBulanan,
    persenAsuransi: row.persenAsuransi ?? DEFAULT_CONFIG.persenAsuransi,
    biayaEkspresTier1: row.biayaEkspresTier1 ?? DEFAULT_CONFIG.biayaEkspresTier1,
    biayaEkspresTier2: row.biayaEkspresTier2 ?? DEFAULT_CONFIG.biayaEkspresTier2,
    biayaEkspresTier3: row.biayaEkspresTier3 ?? DEFAULT_CONFIG.biayaEkspresTier3,
    persenDendaKeterlambatan:
      row.persenDendaKeterlambatan ?? DEFAULT_CONFIG.persenDendaKeterlambatan,
    dendaPelanggaranWa:
      row.dendaPelanggaranWa ?? DEFAULT_CONFIG.dendaPelanggaranWa,
    persenBiayaIntegrasi:
      row.persenBiayaIntegrasi ?? DEFAULT_CONFIG.persenBiayaIntegrasi,
    maxLtvPersen: row.maxLtvPersen ?? DEFAULT_CONFIG.maxLtvPersen,
    sessionTimeoutMenit: row.sessionTimeoutMenit ?? DEFAULT_CONFIG.sessionTimeoutMenit,
    vaultLat: row.vaultLat ?? DEFAULT_CONFIG.vaultLat,
    vaultLng: row.vaultLng ?? DEFAULT_CONFIG.vaultLng,
    gpsMismatchKm: row.gpsMismatchKm ?? DEFAULT_CONFIG.gpsMismatchKm,
    pencairanMaxKm: row.pencairanMaxKm ?? DEFAULT_CONFIG.pencairanMaxKm,
    lokasiWajib: row.lokasiWajib ?? DEFAULT_CONFIG.lokasiWajib,
    lokasiMaxUmurMenit: row.lokasiMaxUmurMenit ?? DEFAULT_CONFIG.lokasiMaxUmurMenit,
    wajibAplikasiNative: row.wajibAplikasiNative ?? DEFAULT_CONFIG.wajibAplikasiNative,
    // Dua sakelar ini GLOBAL: kosong berarti aktif, termasuk untuk baris
    // konfigurasi yang dibuat sebelum kolomnya ada.
    notifWhatsappAktif: kanalAktif(row.notifWhatsappAktif),
    notifEmailAktif: kanalAktif(row.notifEmailAktif),
    // Bawaan MATI: laporan keuangan ke pendana tidak berangkat sendiri.
    laporanPelunasanOtomatis:
      row.laporanPelunasanOtomatis ?? DEFAULT_CONFIG.laporanPelunasanOtomatis,
    retensiLokasiHari: row.retensiLokasiHari ?? DEFAULT_CONFIG.retensiLokasiHari,
    retensiLogWaHari: row.retensiLogWaHari ?? DEFAULT_CONFIG.retensiLogWaHari,
    retensiAuditHari: row.retensiAuditHari ?? DEFAULT_CONFIG.retensiAuditHari,
    plafonPinjaman: row.plafonPinjaman ?? DEFAULT_CONFIG.plafonPinjaman,
    rekeningUsahaNama: row.rekeningUsahaNama ?? DEFAULT_CONFIG.rekeningUsahaNama,
    rekeningUsahaBank: row.rekeningUsahaBank ?? DEFAULT_CONFIG.rekeningUsahaBank,
    rekeningUsahaNomor: row.rekeningUsahaNomor ?? DEFAULT_CONFIG.rekeningUsahaNomor,
    namaBadan: row.namaBadan ?? DEFAULT_CONFIG.namaBadan,
    alamatUsaha: row.alamatUsaha ?? DEFAULT_CONFIG.alamatUsaha,
    emailResmi: row.emailResmi ?? DEFAULT_CONFIG.emailResmi,
    teleponResmi: row.teleponResmi ?? DEFAULT_CONFIG.teleponResmi,
    qrisMerchantNama: row.qrisMerchantNama ?? DEFAULT_CONFIG.qrisMerchantNama,
    qrisImageId: row.qrisImageId ?? null,
    manualDepositEnabled: row.manualDepositEnabled ?? DEFAULT_CONFIG.manualDepositEnabled,
  };
}

/**
 * Gerbang pengiriman notifikasi otomatis — dibaca action cron lewat `runQuery`.
 *
 * Satu sumber untuk WhatsApp dan email supaya dua sakelar admin tidak bisa
 * berbeda pendapat dengan proses yang benar-benar mengirim. Internal: klien
 * tidak perlu (dan tidak boleh) menanyakan keputusan pengiriman secara langsung.
 */
/**
 * Tulis jejak audit pengiriman laporan keuangan (internal, tanpa sesi admin).
 *
 * Action pengirim tidak punya akses db langsung, jadi barisnya ditulis lewat
 * mutasi ini. Aktornya diambil dari `olehUserId` supaya Audit Trail menyebut
 * orang yang meminta, bukan hanya kata "sistem".
 */
export const _auditLaporanPendana = internalMutation({
  args: {
    aksi: v.string(),
    target: v.string(),
    detail: v.string(),
    olehUserId: v.optional(v.id("users")),
  },
  handler: async (ctx, { aksi, target, detail, olehUserId }) => {
    const aktor = olehUserId === undefined ? null : await ctx.db.get(olehUserId);
    await audit(
      ctx,
      olehUserId ?? null,
      aktor?.email ?? aktor?.name ?? "sistem",
      aksi,
      target,
      detail,
    );
    return { ok: true };
  },
});

/**
 * Apakah laporan pelunasan ke pendana boleh berangkat SENDIRI saat lunas.
 * Dibaca action pengirim lewat `runQuery`; admin mematikannya bila ingin
 * mengirim laporan secara manual saja.
 */
export const _laporanPelunasanOtomatis = internalQuery({
  args: {},
  handler: async (ctx): Promise<boolean> => (await getConfig(ctx)).laporanPelunasanOtomatis,
});

export const _kanalNotifikasiAktif = internalQuery({
  args: { kanal: v.union(v.literal("whatsapp"), v.literal("email")) },
  handler: async (ctx, { kanal }): Promise<boolean> => {
    const cfg = await getConfig(ctx);
    return kanal === "whatsapp" ? cfg.notifWhatsappAktif : cfg.notifEmailAktif;
  },
});

/** Tarif denda keterlambatan yang berlaku sekarang (% pokok per hari). */
export async function tarifDendaBerlaku(ctx: QueryCtx): Promise<number> {
  return (await getConfig(ctx)).persenDendaKeterlambatan;
}

/**
 * Data penerimaan pembayaran untuk MERANGKAI PESAN (internal, tanpa gerbang
 * sesi): pengirim otomatis berjalan di action dan tidak punya sesi admin.
 *
 * Hanya field yang benar-benar dipakai template yang keluar dari sini;
 * pengaturan lain (persentase, kill switch, koordinat) tetap di jalur admin.
 */
/** Tarif denda untuk action yang tidak punya akses db langsung (cron). */
export const _tarifDenda = internalQuery({
  args: {},
  handler: async (ctx) => (await getConfig(ctx)).persenDendaKeterlambatan,
});

export const _penerimaanInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const cfg = await getConfig(ctx);
    return {
      rekeningUsahaNama: cfg.rekeningUsahaNama,
      rekeningUsahaBank: cfg.rekeningUsahaBank,
      rekeningUsahaNomor: cfg.rekeningUsahaNomor,
      qrisMerchantNama: cfg.qrisMerchantNama,
    };
  },
});

/**
 * URL QRIS yang aman dikirim ke klien.
 *
 * `ctx.storage.getUrl` melempar galat bila id menunjuk berkas yang sudah
 * dihapus. Dulu galat itu menjatuhkan seluruh query instruksi pembayaran,
 * sehingga peminjam tidak bisa melihat rekening dan tidak bisa membayar sama
 * sekali. QRIS hanya pelengkap: bila tidak terbaca, kembalikan null.
 */
async function urlQrisAman(
  ctx: QueryCtx,
  id: Id<"_storage"> | null | undefined,
): Promise<string | null> {
  if (!id) return null;
  try {
    return await ctx.storage.getUrl(id);
  } catch {
    return null;
  }
}

/** Instruksi penerimaan manual untuk pengguna terautentikasi; tidak menyertakan rahasia. */
export const getPaymentInstructions = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    // Tamu TIDAK dilempar. Aplikasi memanggil query ini saat membuka tagihan,
    // dan galat di sini membuat SELURUH instruksi (termasuk rekening) hilang,
    // sehingga tombol bayar mati. Yang dibagikan hanya rekening usaha — angka
    // yang juga tampil di halaman publik — bukan data akun.
    const row =
      userId === null
        ? null
        : await ctx.db
            .query("systemConfig")
            .withIndex("by_slot", (q) => q.eq("slot", SYSTEM_SLOT))
            .first();
    const namaRekening = row?.rekeningUsahaNama ?? DEFAULT_CONFIG.rekeningUsahaNama;
    const namaBank = row?.rekeningUsahaBank ?? DEFAULT_CONFIG.rekeningUsahaBank;
    const nomorRekening = row?.rekeningUsahaNomor ?? DEFAULT_CONFIG.rekeningUsahaNomor;
    const qrisUrl = await urlQrisAman(ctx, row?.qrisImageId);
    const setoranManualAktif = row?.manualDepositEnabled === true;
    return {
      namaRekening,
      namaBank,
      nomorRekening,
      namaMerchantQris: row?.qrisMerchantNama ?? DEFAULT_CONFIG.qrisMerchantNama,
      qrisUrl,
      tersedia: Boolean(namaRekening && namaBank && nomorRekening),
      setoranManualAktif,
    };
  },
});

/**
 * Template publik saja (palet + gaya + efek musiman); tidak mengekspos
 * konfigurasi operasional. Satu query untuk seluruh bootstrap tampilan supaya
 * halaman publik tidak perlu beberapa perjalanan bolak-balik hanya untuk
 * mengetahui warna dan bentuknya.
 */
export const getThemePublic = query({
  args: {},
  handler: async (ctx) => {
    const cfg = await getConfig(ctx);
    return {
      tema: cfg.tema,
      gaya: cfg.gaya,
      efekMusiman: cfg.efekMusiman,
    };
  },
});

/**
 * Tarif yang benar-benar dipakai mesin pinjaman — untuk Syarat & Ketentuan,
 * FAQ publik, dan label di dashboard. Hanya angka kebijakan: tidak ada
 * rekening, koordinat, sakelar, atau data pengguna.
 */
export const getKetentuanBiaya = query({
  args: {},
  handler: async (ctx) => {
    const cfg = await getConfig(ctx);
    return {
      persenBunga: cfg.persenBunga,
      persenAdmin: cfg.persenAdmin,
      persenPlatform: cfg.persenPlatform,
      persenDendaKeterlambatan: cfg.persenDendaKeterlambatan,
      dendaPelanggaranWa: cfg.dendaPelanggaranWa,
      maksDendaPersen: LATE_FEE_POLICY.maxPercent,
      // Tarif potongan di muka yang dipakai mesin harga. Dikirim sebagai satu
      // objek supaya landing page dan formulir memakai angka yang SAMA dengan
      // server, bukan menyalin persentase ke JSX.
      tarifBiaya: tarifBiayaDariAngka({
        adminPersen: cfg.persenBiayaAdmin,
        asuransiPersen: cfg.persenAsuransi,
        ekspres1: cfg.biayaEkspresTier1,
        ekspres2: cfg.biayaEkspresTier2,
        ekspres3: cfg.biayaEkspresTier3,
      }),
      // Tarif bulanan yang dipakai mesin untuk pengajuan BARU. Pinjaman yang
      // sudah terbit memakai snapshot miliknya sendiri (loans.tarifBulanan).
      tarifBulanan: tarifBulananDariConfig(cfg),
      // Matriks tarif HARIAN: satu sumber untuk web dan aplikasi. Klien tidak
      // lagi menyimpan salinan angka, sehingga pratinjau tidak bisa berbeda dari
      // kontrak server. Lihat `lib/matriksHarianKlien.ts`.
      matriksHarian: matriksHarianUntukKlien(),
      // Margin Murabahah yang dipakai pengajuan BARU. Pengajuan dan akad yang
      // sudah ada menyimpan angkanya sendiri.
      persenMarginSyariah: cfg.persenMarginSyariah,
      persenNisbahPendanaSyariah: cfg.persenNisbahPendanaSyariah,
    };
  },
});

/**
 * Produk pengajuan yang sedang dibuka — dibaca formulir nasabah dan gerbang
 * server. Tanpa data akun dan tanpa tarif: hanya tiga keputusan admin.
 */
export const getProdukAktif = query({
  args: {},
  handler: async (ctx) => {
    const cfg = await getConfig(ctx);
    return {
      pinjaman: cfg.produkPinjamanAktif,
      kredit: cfg.produkKreditAktif,
      gadai: cfg.produkGadaiAktif,
    };
  },
});

/** Konfigurasi untuk semua pengguna ter-autentikasi (status kill switch & maintenance). */
export const getStatusPublic = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const cfg = await getConfig(ctx);
    return {
      killSwitch: cfg.killSwitch,
      maintenanceMode: cfg.maintenanceMode,
      // Gerbang lokasi dibaca dashboard Peminjam sebelum meminta GPS.
      lokasiWajib: cfg.lokasiWajib,
      lokasiMaxUmurMenit: cfg.lokasiMaxUmurMenit,
      wajibAplikasiNative: cfg.wajibAplikasiNative,
    };
  },
});

/** Konfigurasi lengkap + label pelaku — admin. */
export const getConfigAdmin = query({
  args: {},
  handler: async (ctx) => {
    const { userId, user } = await requireAdmin(ctx);
    const cfg = await getConfig(ctx);
    return {
      config: cfg,
      qrisUrl: cfg.qrisImageId ? await ctx.storage.getUrl(cfg.qrisImageId) : null,
      auditTerbaru: await ctx.db.query("auditLog").withIndex("by_waktu").order("desc").take(10),
      diperbaruiOleh: user.email ?? user.name ?? "admin",
      _me: userId,
    };
  },
});

/** Batas baris penghapusan yang dikirim ke panel Audit Trail. */
const BATAS_AUDIT_HAPUS = 100;

/**
 * Daftar penghapusan data untuk panel Audit Trail — admin saja.
 *
 * Dibaca lewat indeks `by_aksi` per aksi hapus, bukan dengan menyaring N entri
 * terbaru: penghapusan itu peristiwa langka, jadi daftar "terbaru saja" akan
 * bolong tanpa terlihat bolong. Angka ringkasannya dihitung lib/auditHapus dari
 * rincian TERSTRUKTUR; baris lama tanpa rincian cukup dilaporkan sebagai
 * `tanpaRincian`, tidak dikarang.
 */
export const auditVerifikasiPembayaran = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, { limit }) => {
    await requireAdmin(ctx);
    const batas = Math.min(Math.max(limit ?? 60, 1), 100);
    const rows = await ctx.db
      .query("auditLog")
      .withIndex("by_aksi", (q) => q.eq("aksi", "verifikasi_tagihan_browser"))
      .order("desc")
      .take(batas);
    return {
      rows: rows.map((row) => ({
        _id: row._id,
        aktorLabel: row.aktorLabel,
        target: row.target ?? null,
        detail: row.detail ?? "",
        waktu: row.waktu,
      })),
      batas,
    };
  },
});

export const auditPenghapusan = query({
  args: {
    jenis: v.optional(
      v.union(
        v.literal("semua"),
        v.literal("pinjaman"),
        v.literal("gadai"),
        v.literal("kredit-barang"),
        v.literal("pinjaman-lama"),
      ),
    ),
  },
  handler: async (ctx, { jenis }) => {
    await requireAdmin(ctx);
    const pilihan: JenisHapus = jenis ?? "semua";
    const perAksi = await Promise.all(
      AKSI_PER_JENIS[pilihan].map((aksi) =>
        ctx.db
          .query("auditLog")
          .withIndex("by_aksi", (q) => q.eq("aksi", aksi))
          .order("desc")
          .take(BATAS_AUDIT_HAPUS),
      ),
    );
    const rows = perAksi
      .flat()
      .sort((a, b) => b.waktu - a.waktu)
      .slice(0, BATAS_AUDIT_HAPUS);
    return {
      jenis: pilihan,
      batas: BATAS_AUDIT_HAPUS,
      rows: rows.map((r) => ({
        _id: r._id,
        aktorLabel: r.aktorLabel,
        aksi: r.aksi,
        target: r.target,
        detail: r.detail,
        waktu: r.waktu,
        rincianHapus: r.rincianHapus,
      })),
      ringkasan: rangkumAuditHapus(rows),
    };
  },
});

/** Konfigurasi tanpa nomor versi — bentuk yang divalidasi & disimpan. */
type ConfigBersih = Omit<SystemConfig, "versi">;

/** Masukan mentah: kolom teks boleh kosong/absen (dinormalkan menjadi ""). */
type ConfigMasuk = Omit<
  SystemConfig,
  | "versi"
  | "retensiLogWaHari"
  | "retensiAuditHari"
  | "rekeningUsahaNama"
  | "rekeningUsahaBank"
  | "rekeningUsahaNomor"
  | "namaBadan"
  | "alamatUsaha"
  | "emailResmi"
  | "teleponResmi"
  | "qrisMerchantNama"
  | "qrisImageId"
> & {
  /** Absen pada snapshot lama; nilai bawaan yang dipakai, bukan penolakan. */
  retensiLogWaHari?: number;
  retensiAuditHari?: number;
  rekeningUsahaNama?: string;
  rekeningUsahaBank?: string;
  rekeningUsahaNomor?: string;
  namaBadan?: string;
  alamatUsaha?: string;
  emailResmi?: string;
  teleponResmi?: string;
  qrisMerchantNama?: string;
  qrisImageId?: Id<"_storage"> | null;
};

/**
 * Validasi + normalkan masukan konfigurasi. SATU tempat dipakai oleh
 * `saveConfig` MAUPUN `rollbackConfig`, supaya nilai lama yang dipulihkan
 * melewati pemeriksaan yang sama dengan nilai baru — bukan jalan pintas.
 */
async function bersihkanConfigMasuk(
  ctx: MutationCtx,
  input: ConfigMasuk,
): Promise<ConfigBersih> {
  if (
    input.persenAdmin < 0 ||
    input.persenPlatform < 0 ||
    input.persenBunga < 0 ||
    input.persenDendaKeterlambatan < 0 ||
    input.persenBiayaIntegrasi < 0
  ) {
    throw new Error("Persentase biaya/bunga tidak boleh negatif.");
  }
  if (input.dendaPelanggaranWa !== undefined && (input.dendaPelanggaranWa < 0 || !Number.isFinite(input.dendaPelanggaranWa))) {
    throw new Error("Denda pelanggaran WA tidak boleh negatif.");
  }
  if (input.persenDendaKeterlambatan > 100) {
    throw new Error("Denda keterlambatan tidak boleh lebih dari 100% per hari.");
  }
  if (input.persenBiayaIntegrasi > 100) {
    throw new Error("Biaya integrasi pinjaman lama tidak boleh lebih dari 100%.");
  }
  if (input.persenBiayaAdmin > 100 || input.persenAsuransi > 100) {
    throw new Error("Biaya admin dan asuransi tidak boleh lebih dari 100%.");
  }
  if (input.persenBiayaAdmin + input.persenAsuransi > 50) {
    throw new Error(
      "Total biaya admin + asuransi di muka maksimal 50% dari pokok.",
    );
  }
  // Snapshot lama (sebelum kolom ini ada) tidak memuat margin syariah; rollback
  // ke snapshot itu mengembalikannya ke bawaan, bukan membiarkan angka sekarang.
  const marginSyariah =
    input.persenMarginSyariah ?? DEFAULT_CONFIG.persenMarginSyariah;
  if (
    !Number.isFinite(marginSyariah) ||
    marginSyariah < MARGIN_MURABAHAH_MIN_PERSEN ||
    marginSyariah > MARGIN_MURABAHAH_MAX_PERSEN
  ) {
    throw new Error(
      `Margin Murabahah harus ${MARGIN_MURABAHAH_MIN_PERSEN}-${MARGIN_MURABAHAH_MAX_PERSEN}% dari harga pokok.`,
    );
  }
  const nisbahPendana =
    input.persenNisbahPendanaSyariah ??
    DEFAULT_CONFIG.persenNisbahPendanaSyariah;
  if (
    !Number.isFinite(nisbahPendana) ||
    nisbahPendana < NISBAH_PENDANA_BATAS.min ||
    nisbahPendana > NISBAH_PENDANA_BATAS.maks
  ) {
    throw new Error(
      `Nisbah pendana harus ${NISBAH_PENDANA_BATAS.min}-${NISBAH_PENDANA_BATAS.maks}% (sisanya ujrah pengelola).`,
    );
  }
  for (const [label, nilai] of [
    ["Bunga bulanan tenor 1 bulan", input.persenBungaBulanan1],
    ["Bunga bulanan tenor 3 bulan", input.persenBungaBulanan3],
    ["Bunga bulanan tenor 6 bulan", input.persenBungaBulanan6],
    ["Bunga bulanan tenor 9 bulan", input.persenBungaBulanan9],
    ["Bunga bulanan tenor 12 bulan", input.persenBungaBulanan12],
    ["Biaya layanan bulanan", input.persenBiayaLayananBulanan],
    ["Biaya admin cicilan", input.persenBiayaAdminCicilanBulanan],
  ] as const) {
    if (!Number.isFinite(nilai) || nilai < 0 || nilai > 100) {
      throw new Error(`${label} harus 0–100%.`);
    }
  }
  if (
    input.persenBiayaLayananBulanan +
      input.persenBiayaAdminCicilanBulanan >
    50
  ) {
    throw new Error(
      "Total biaya layanan bulanan + admin cicilan maksimal 50%.",
    );
  }
  for (const [label, nilai] of [
    ["Tier 1", input.biayaEkspresTier1],
    ["Tier 2", input.biayaEkspresTier2],
    ["Tier 3", input.biayaEkspresTier3],
  ] as const) {
    if (!Number.isSafeInteger(nilai) || nilai < 0 || nilai > 100_000) {
      throw new Error(
        `Biaya ekspres ${label} harus rupiah bulat Rp0–Rp100.000.`,
      );
    }
  }
  if (!Number.isSafeInteger(input.lokasiMaxUmurMenit) || input.lokasiMaxUmurMenit < 1) {
    throw new Error("Batas umur lokasi harus minimal 1 menit.");
  }
  if (input.maxLtvPersen <= 0 || input.maxLtvPersen > 100) {
    throw new Error("LTV maksimum harus di antara 1–100%.");
  }
  if (
    !Number.isSafeInteger(input.retensiLokasiHari) ||
    input.retensiLokasiHari < RETENSI_LOKASI_BATAS.min ||
    input.retensiLokasiHari > RETENSI_LOKASI_BATAS.maks
  ) {
    throw new Error(
      `Retensi jejak lokasi harus ${RETENSI_LOKASI_BATAS.min}–${RETENSI_LOKASI_BATAS.maks} hari.`,
    );
  }
  // Dua ambang retensi baru: snapshot lama belum memuatnya, jadi nilai yang
  // absen memakai bawaan supaya rollback versi lama tetap bisa dipulihkan.
  const retensiLogWa = input.retensiLogWaHari ?? DEFAULT_CONFIG.retensiLogWaHari;
  const retensiAudit = input.retensiAuditHari ?? DEFAULT_CONFIG.retensiAuditHari;
  if (
    !Number.isSafeInteger(retensiLogWa) ||
    retensiLogWa < RETENSI_LOG_WA_BATAS.min ||
    retensiLogWa > RETENSI_LOG_WA_BATAS.maks
  ) {
    throw new Error(
      `Retensi log pesan WhatsApp harus ${RETENSI_LOG_WA_BATAS.min}–${RETENSI_LOG_WA_BATAS.maks} hari.`,
    );
  }
  if (
    !Number.isSafeInteger(retensiAudit) ||
    retensiAudit < RETENSI_AUDIT_BATAS.min ||
    retensiAudit > RETENSI_AUDIT_BATAS.maks
  ) {
    throw new Error(
      `Retensi jejak audit harus ${RETENSI_AUDIT_BATAS.min}–${RETENSI_AUDIT_BATAS.maks} hari.`,
    );
  }
  const nomorUsaha = (input.rekeningUsahaNomor ?? "").trim();
  const digitsOnly = Array.from(nomorUsaha).every(
    (character) => character >= "0" && character <= "9",
  );
  if (nomorUsaha !== "" && (nomorUsaha.length < 6 || nomorUsaha.length > 20 || !digitsOnly)) {
    throw new Error("Nomor rekening usaha harus 6–20 digit angka.");
  }
  if (input.qrisImageId) {
    const metadata = await ctx.storage.getMetadata(input.qrisImageId);
    if (
      !metadata ||
      metadata.size > 5_000_000 ||
      !["image/jpeg", "image/png", "image/webp"].includes(metadata.contentType ?? "")
    ) {
      throw new Error("QRIS harus berupa gambar JPG, PNG, atau WebP maksimal 5 MB.");
    }
  }
  return {
    ...input,
    // Nominal ekspres disimpan sebagai rupiah bulat.
    biayaEkspresTier1: Math.round(input.biayaEkspresTier1),
    biayaEkspresTier2: Math.round(input.biayaEkspresTier2),
    biayaEkspresTier3: Math.round(input.biayaEkspresTier3),
    qrisImageId: input.qrisImageId ?? null,
    retensiLogWaHari: retensiLogWa,
    retensiAuditHari: retensiAudit,
    plafonPinjaman: clampPlafon(input.plafonPinjaman),
    persenMarginSyariah: marginSyariah,
    persenNisbahPendanaSyariah: nisbahPendana,
    rekeningUsahaNama: (input.rekeningUsahaNama ?? "").trim(),
    rekeningUsahaBank: (input.rekeningUsahaBank ?? "").trim(),
    rekeningUsahaNomor: nomorUsaha,
    namaBadan: (input.namaBadan ?? "").trim(),
    alamatUsaha: (input.alamatUsaha ?? "").trim(),
    emailResmi: (input.emailResmi ?? "").trim(),
    teleponResmi: (input.teleponResmi ?? "").trim(),
    qrisMerchantNama: (input.qrisMerchantNama ?? "").trim(),
    // Snapshot lama (sebelum sakelar notifikasi ada) tidak memuat kolom ini.
    // Rollback ke snapshot itu mengembalikannya ke bawaan aktif, bukan
    // membiarkan nilai sekarang secara diam-diam.
    notifWhatsappAktif: kanalAktif(input.notifWhatsappAktif),
    notifEmailAktif: kanalAktif(input.notifEmailAktif),
    laporanPelunasanOtomatis:
      input.laporanPelunasanOtomatis ?? DEFAULT_CONFIG.laporanPelunasanOtomatis,
    // Snapshot lama (sebelum sakelar produk ada) tidak memuat kolom ini.
    // Rollback ke snapshot itu menyalakan kembali produknya, bukan mematikan
    // diam-diam karena nilainya undefined.
    produkPinjamanAktif: input.produkPinjamanAktif ?? true,
    produkKreditAktif: input.produkKreditAktif ?? true,
    produkGadaiAktif: input.produkGadaiAktif ?? true,
  };
}

/** Tulis konfigurasi yang BERLAKU beserta nomor versinya. */
async function tulisConfigBerlaku(
  ctx: MutationCtx,
  cfg: ConfigBersih,
  versi: number,
  now: number,
): Promise<void> {
  const existing = await ctx.db
    .query("systemConfig")
    .withIndex("by_slot", (q) => q.eq("slot", SYSTEM_SLOT))
    .first();
  const patch = { slot: SYSTEM_SLOT, ...cfg, versi, diperbaruiPada: now };
  if (existing === null) {
    await ctx.db.insert("systemConfig", patch);
  } else {
    await ctx.db.patch(existing._id, patch);
  }
}

/** Catat satu baris riwayat (append-only) berisi snapshot lama & baru. */
/** Snapshot konfigurasi untuk dibandingkan — tanpa `versi` (metadata). */
function tanpaKunciVersi(config: ConfigBersih): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(config as unknown as Record<string, unknown>).filter(
      ([kunci]) => kunci !== "versi",
    ),
  );
}

async function catatRiwayatConfig(
  ctx: MutationCtx,
  opsi: {
    versi: number;
    jenis: "simpan" | "rollback";
    dariVersi?: number;
    sebelum: ConfigBersih;
    sesudah: ConfigBersih;
    berlakuSejak: number;
    diubahOleh: string;
    diubahOlehUserId?: Id<"users">;
    catatan?: string;
  },
): Promise<void> {
  // `versi` adalah metadata baris ini sendiri (selalu naik), bukan pengaturan
  // yang diubah admin — dibuang dari daftar perubahan supaya riwayat hanya
  // menampilkan keputusan yang benar-benar diambil.
  const perubahan = bandingkanConfig(
    tanpaKunciVersi(opsi.sebelum),
    tanpaKunciVersi(opsi.sesudah),
  );
  await ctx.db.insert("configRiwayat", {
    slot: SYSTEM_SLOT,
    versi: opsi.versi,
    jenis: opsi.jenis,
    ...(opsi.dariVersi !== undefined ? { dariVersi: opsi.dariVersi } : {}),
    berlakuSejak: opsi.berlakuSejak,
    diubahOleh: opsi.diubahOleh,
    ...(opsi.diubahOlehUserId !== undefined ? { diubahOlehUserId: opsi.diubahOlehUserId } : {}),
    ...(opsi.catatan !== undefined && opsi.catatan !== "" ? { catatan: opsi.catatan } : {}),
    sebelumJson: JSON.stringify(opsi.sebelum),
    sesudahJson: JSON.stringify(opsi.sesudah),
    perubahanJson: JSON.stringify(perubahan),
    dibuatPada: Date.now(),
  });
}

/** Simpan konfigurasi — mencatat versi baru + riwayat + audit. */
export const saveConfig = mutation({
  args: {
    tema: v.union(
      v.literal("tinta"),
      v.literal("pesisir"),
      v.literal("terakota"),
      v.literal("salju"),
      v.literal("karnival"),
    ),
    gaya: v.union(
      v.literal("lembaga"),
      v.literal("tenang"),
      v.literal("komunitas"),
    ),
    efekMusiman: v.boolean(),
    killSwitch: v.boolean(),
    maintenanceMode: v.boolean(),
    /** Opsional: pemanggil lama & snapshot lama mempertahankan nilai berlaku. */
    produkPinjamanAktif: v.optional(v.boolean()),
    produkKreditAktif: v.optional(v.boolean()),
    produkGadaiAktif: v.optional(v.boolean()),
    persenAdmin: v.number(),
    persenPlatform: v.number(),
    persenBunga: v.number(),
    persenBiayaAdmin: v.number(),
    /** Opsional: pemanggil lama tidak mengirimnya — nilai berlaku dipertahankan. */
    persenMarginSyariah: v.optional(v.number()),
    /** Opsional: pemanggil lama tidak mengirimnya — nilai berlaku dipertahankan. */
    persenNisbahPendanaSyariah: v.optional(v.number()),
    persenAsuransi: v.number(),
    biayaEkspresTier1: v.number(),
    biayaEkspresTier2: v.number(),
    biayaEkspresTier3: v.number(),
    persenDendaKeterlambatan: v.number(),
    /** Opsional (pemanggil lama tidak mengirim): nominal denda pelanggaran WA. */
    dendaPelanggaranWa: v.optional(v.number()),
    persenBiayaIntegrasi: v.number(),
    /** Opsional: pemanggil lama tidak mengirimnya — nilai berlaku dipertahankan. */
    persenBungaBulanan1: v.optional(v.number()),
    persenBungaBulanan3: v.optional(v.number()),
    persenBungaBulanan6: v.optional(v.number()),
    persenBungaBulanan9: v.optional(v.number()),
    persenBungaBulanan12: v.optional(v.number()),
    persenBiayaLayananBulanan: v.optional(v.number()),
    persenBiayaAdminCicilanBulanan: v.optional(v.number()),
    /**
     * Alasan perubahan. WAJIB bila salah satu tarif bulanan berubah: angka itu
     * membentuk kontrak baru, jadi riwayat versi harus menyebut alasannya.
     */
    catatan: v.optional(v.string()),
    maxLtvPersen: v.number(),
    sessionTimeoutMenit: v.number(),
    vaultLat: v.number(),
    vaultLng: v.number(),
    gpsMismatchKm: v.number(),
    pencairanMaxKm: v.number(),
    lokasiWajib: v.boolean(),
    lokasiMaxUmurMenit: v.number(),
    wajibAplikasiNative: v.boolean(),
    notifWhatsappAktif: v.boolean(),
    notifEmailAktif: v.boolean(),
    /** Opsional: pemanggil lama (rollback) tidak mengirimnya. */
    laporanPelunasanOtomatis: v.optional(v.boolean()),
    retensiLokasiHari: v.number(),
    /** Opsional: pemanggil lama tidak mengirimnya — nilai berlaku dipertahankan. */
    retensiLogWaHari: v.optional(v.number()),
    retensiAuditHari: v.optional(v.number()),
    plafonPinjaman: v.number(),
    rekeningUsahaNama: v.optional(v.string()),
    rekeningUsahaBank: v.optional(v.string()),
    rekeningUsahaNomor: v.optional(v.string()),
    namaBadan: v.optional(v.string()),
    alamatUsaha: v.optional(v.string()),
    emailResmi: v.optional(v.string()),
    teleponResmi: v.optional(v.string()),
    qrisMerchantNama: v.optional(v.string()),
    qrisImageId: v.optional(v.union(v.id("_storage"), v.null())),
    manualDepositEnabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { userId, user } = await requireAdmin(ctx);
    const label = user.email ?? user.name ?? "admin";
    // Dibaca SEBELUM validasi: kolom tarif bulanan yang tidak dikirim pemanggil
    // lama (mis. snapshot rollback) mempertahankan nilai yang sedang berlaku,
    // bukan diam-diam kembali ke bawaan.
    const prev = await getConfig(ctx);
    const bersih = await bersihkanConfigMasuk(ctx, {
      tema: args.tema,
      gaya: args.gaya,
      efekMusiman: args.efekMusiman,
      killSwitch: args.killSwitch,
      maintenanceMode: args.maintenanceMode,
      produkPinjamanAktif: args.produkPinjamanAktif ?? prev.produkPinjamanAktif,
      produkKreditAktif: args.produkKreditAktif ?? prev.produkKreditAktif,
      produkGadaiAktif: args.produkGadaiAktif ?? prev.produkGadaiAktif,
      persenAdmin: args.persenAdmin,
      persenPlatform: args.persenPlatform,
      persenBunga: args.persenBunga,
      persenBiayaAdmin: args.persenBiayaAdmin,
      persenMarginSyariah: args.persenMarginSyariah ?? prev.persenMarginSyariah,
      persenNisbahPendanaSyariah:
        args.persenNisbahPendanaSyariah ?? prev.persenNisbahPendanaSyariah,
      persenAsuransi: args.persenAsuransi,
      biayaEkspresTier1: args.biayaEkspresTier1,
      biayaEkspresTier2: args.biayaEkspresTier2,
      biayaEkspresTier3: args.biayaEkspresTier3,
      persenDendaKeterlambatan: args.persenDendaKeterlambatan,
      dendaPelanggaranWa: args.dendaPelanggaranWa ?? prev.dendaPelanggaranWa,
      persenBiayaIntegrasi: args.persenBiayaIntegrasi,
      persenBungaBulanan1: args.persenBungaBulanan1 ?? prev.persenBungaBulanan1,
      persenBungaBulanan3: args.persenBungaBulanan3 ?? prev.persenBungaBulanan3,
      persenBungaBulanan6: args.persenBungaBulanan6 ?? prev.persenBungaBulanan6,
      persenBungaBulanan9: args.persenBungaBulanan9 ?? prev.persenBungaBulanan9,
      persenBungaBulanan12: args.persenBungaBulanan12 ?? prev.persenBungaBulanan12,
      persenBiayaLayananBulanan:
        args.persenBiayaLayananBulanan ?? prev.persenBiayaLayananBulanan,
      persenBiayaAdminCicilanBulanan:
        args.persenBiayaAdminCicilanBulanan ??
        prev.persenBiayaAdminCicilanBulanan,
      maxLtvPersen: args.maxLtvPersen,
      sessionTimeoutMenit: args.sessionTimeoutMenit,
      vaultLat: args.vaultLat,
      vaultLng: args.vaultLng,
      gpsMismatchKm: args.gpsMismatchKm,
      pencairanMaxKm: args.pencairanMaxKm,
      lokasiWajib: args.lokasiWajib,
      lokasiMaxUmurMenit: args.lokasiMaxUmurMenit,
      wajibAplikasiNative: args.wajibAplikasiNative,
      notifWhatsappAktif: args.notifWhatsappAktif,
      notifEmailAktif: args.notifEmailAktif,
      laporanPelunasanOtomatis:
        args.laporanPelunasanOtomatis ?? prev.laporanPelunasanOtomatis,
      retensiLokasiHari: args.retensiLokasiHari,
      retensiLogWaHari: args.retensiLogWaHari ?? prev.retensiLogWaHari,
      retensiAuditHari: args.retensiAuditHari ?? prev.retensiAuditHari,
      plafonPinjaman: args.plafonPinjaman,
      rekeningUsahaNama: args.rekeningUsahaNama,
      rekeningUsahaBank: args.rekeningUsahaBank,
      rekeningUsahaNomor: args.rekeningUsahaNomor,
      namaBadan: args.namaBadan,
      alamatUsaha: args.alamatUsaha,
      emailResmi: args.emailResmi,
      teleponResmi: args.teleponResmi,
      qrisMerchantNama: args.qrisMerchantNama,
      qrisImageId: args.qrisImageId,
      manualDepositEnabled: args.manualDepositEnabled,
    });
    const catatan = (args.catatan ?? "").trim();
    // Tarif bulanan membentuk kontrak baru: perubahannya wajib beralasan dan
    // alasannya ikut tersimpan di riwayat versi. Pinjaman yang sudah terbit
    // tidak terpengaruh (angka dibekukan pada snapshot pinjaman).
    const tarifSebelum = tarifBulananDariConfig(prev);
    const tarifSesudah = {
      persenBungaBulanan1: bersih.persenBungaBulanan1,
      persenBungaBulanan3: bersih.persenBungaBulanan3,
      persenBungaBulanan6: bersih.persenBungaBulanan6,
      persenBungaBulanan9: bersih.persenBungaBulanan9,
      persenBungaBulanan12: bersih.persenBungaBulanan12,
      persenBiayaLayananBulanan: bersih.persenBiayaLayananBulanan,
      persenBiayaAdminCicilanBulanan: bersih.persenBiayaAdminCicilanBulanan,
    };
    const tarifBerubah = (
      Object.keys(tarifSebelum) as (keyof typeof tarifSebelum)[]
    ).some((kunci) => tarifSebelum[kunci] !== tarifSesudah[kunci]);
    if (tarifBerubah && catatan === "") {
      throw new Error(
        "Isi catatan perubahan tarif bulanan — jelaskan alasan angka baru sebelum menyimpan.",
      );
    }
    const now = Date.now();
    const versi = prev.versi + 1;
    await tulisConfigBerlaku(ctx, bersih, versi, now);
    await catatRiwayatConfig(ctx, {
      versi,
      jenis: "simpan",
      sebelum: prev,
      sesudah: bersih,
      berlakuSejak: now,
      diubahOleh: label,
      diubahOlehUserId: userId,
      ...(catatan === "" ? {} : { catatan }),
    });
    const killBerubah = bersih.killSwitch !== prev.killSwitch;
    await audit(
      ctx,
      userId,
      label,
      killBerubah ? "kill_switch" : "ubah_config",
      "systemConfig",
      killBerubah
        ? `Kill switch ${bersih.killSwitch ? "DIAKTIFKAN" : "DINONAKTIFKAN"} (versi ${versi})`
        : `Konfigurasi sistem diperbarui ke versi ${versi}`,
    );
    return { ok: true as const, versi };
  },
});

/**
 * Riwayat versi konfigurasi (terbaru lebih dulu).
 *
 * Menyajikan `lama → baru` per kunci (hasil `bandingkanConfig`) supaya panel
 * admin tidak perlu menghitung selisih di klien. Nilai sensitif tidak ada di
 * konfigurasi ini, jadi snapshot boleh dikembalikan apa adanya kepada admin.
 */
export const riwayatConfig = query({
  args: { batas: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const batas = Math.min(Math.max(args.batas ?? 25, 1), 100);
    const rows = await ctx.db
      .query("configRiwayat")
      .withIndex("by_slot_dibuatPada", (q) => q.eq("slot", SYSTEM_SLOT))
      .order("desc")
      .take(batas);
    return rows.map((r) => ({
      versi: r.versi,
      jenis: r.jenis,
      dariVersi: r.dariVersi ?? null,
      berlakuSejak: r.berlakuSejak,
      diubahOleh: r.diubahOleh,
      catatan: r.catatan ?? null,
      dibuatPada: r.dibuatPada,
      perubahan: JSON.parse(r.perubahanJson) as PerubahanConfig[],
    }));
  },
});

/**
 * Kembalikan konfigurasi ke NILAI versi tertentu sebagai VERSI BARU.
 *
 * Riwayat tidak pernah ditulis ulang: rollback menambah baris versi baru yang
 * menyalin nilai versi lama, dengan `dariVersi` sebagai jejak asal. Nilai yang
 * dipulihkan melewati validasi yang sama dengan penyimpanan biasa. Transaksi
 * yang sudah tercatat tetap memakai snapshot parameternya sendiri, sehingga
 * rollback hanya memengaruhi pengajuan BARU.
 */
export const rollbackConfig = mutation({
  args: { versi: v.number(), catatan: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { userId, user } = await requireAdmin(ctx);
    const label = user.email ?? user.name ?? "admin";
    const target = await ctx.db
      .query("configRiwayat")
      .withIndex("by_slot_versi", (q) => q.eq("slot", SYSTEM_SLOT).eq("versi", args.versi))
      .first();
    if (target === null) {
      throw new Error(`Versi ${args.versi} tidak ada di riwayat konfigurasi.`);
    }
    const snapshot = JSON.parse(target.sesudahJson) as ConfigBersih;
    const bersih = await bersihkanConfigMasuk(ctx, snapshot);
    const prev = await getConfig(ctx);
    if (prev.versi === args.versi) {
      throw new Error(`Versi ${args.versi} sedang berlaku — tidak ada yang perlu dikembalikan.`);
    }
    const now = Date.now();
    const versiBaru = prev.versi + 1;
    await tulisConfigBerlaku(ctx, bersih, versiBaru, now);
    const catatan = args.catatan?.trim();
    await catatRiwayatConfig(ctx, {
      versi: versiBaru,
      jenis: "rollback",
      dariVersi: args.versi,
      sebelum: prev,
      sesudah: bersih,
      berlakuSejak: now,
      diubahOleh: label,
      diubahOlehUserId: userId,
      catatan: catatan && catatan !== "" ? catatan : `Rollback ke nilai versi ${args.versi}`,
    });
    await audit(
      ctx,
      userId,
      label,
      "rollback_config",
      "systemConfig",
      `Konfigurasi dikembalikan ke nilai versi ${args.versi} sebagai versi baru ${versiBaru}. Riwayat lama tidak diubah; transaksi lama tetap memakai snapshot parameternya.`,
    );
    return { ok: true as const, versi: versiBaru };
  },
});

/** URL unggahan gambar QRIS; hanya admin aktif yang dapat memintanya. */
export const generatePaymentAssetUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

/**
 * Pilih template visual website untuk seluruh pengunjung.
 *
 * Tiga sumbu yang masing-masing opsional — admin boleh mengubah satu saja:
 *   - `tema`  : palet warna;
 *   - `gaya`  : bentuk (tipografi judul, radius, garis, bayangan, pola hero);
 *   - `efekMusiman` : salju/konfeti di rute publik.
 * Nilai yang tidak dikirim dipertahankan apa adanya, jadi memilih palet tidak
 * diam-diam mereset gaya pilihan admin sebelumnya.
 */
export const setWebsiteTemplate = mutation({
  args: {
    tema: v.optional(
      v.union(
        v.literal("tinta"),
        v.literal("pesisir"),
        v.literal("terakota"),
        v.literal("salju"),
        v.literal("karnival"),
      ),
    ),
    gaya: v.optional(
      v.union(
        v.literal("lembaga"),
        v.literal("tenang"),
        v.literal("komunitas"),
      ),
    ),
    efekMusiman: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { userId, user } = await requireAdmin(ctx);
    const { tema, gaya, efekMusiman } = args;
    if (tema === undefined && gaya === undefined && efekMusiman === undefined) {
      throw new Error("Tidak ada perubahan template untuk disimpan.");
    }
    if (tema !== undefined && !(THEME_PRESETS as readonly string[]).includes(tema)) {
      throw new Error("Template website tidak valid.");
    }
    if (
      gaya !== undefined &&
      !(GAYA_PRESETS as readonly string[]).includes(gaya)
    ) {
      throw new Error("Gaya website tidak valid.");
    }

    const existing = await ctx.db
      .query("systemConfig")
      .withIndex("by_slot", (q) => q.eq("slot", SYSTEM_SLOT))
      .first();
    const patch: Record<string, unknown> = { diperbaruiPada: Date.now() };
    if (tema !== undefined) patch.tema = tema as ThemePreset;
    if (gaya !== undefined) patch.gaya = gaya as GayaPreset;
    if (efekMusiman !== undefined) patch.efekMusiman = efekMusiman;

    const baris = {
      slot: SYSTEM_SLOT,
      diperbaruiPada: patch.diperbaruiPada as number,
      ...(tema !== undefined ? { tema: tema as ThemePreset } : {}),
      ...(gaya !== undefined ? { gaya: gaya as GayaPreset } : {}),
      ...(efekMusiman !== undefined ? { efekMusiman } : {}),
    };
    if (existing === null) {
      await ctx.db.insert("systemConfig", baris);
    } else {
      await ctx.db.patch(existing._id, baris);
    }

    const bagian = [
      tema !== undefined ? `warna ${tema}` : null,
      gaya !== undefined ? `gaya ${gaya}` : null,
      efekMusiman !== undefined
        ? `efek musiman ${efekMusiman ? "aktif" : "nonaktif"}`
        : null,
    ].filter((s): s is string => s !== null);

    await audit(
      ctx,
      userId,
      user.email ?? user.name ?? "admin",
      "template_website",
      "Website publik",
      `Template website diubah: ${bagian.join(", ")}.`,
    );
    return { ok: true };
  },
});

/** Toggle cepat kill switch (tombol merah di header). */
export const setKillSwitch = mutation({
  args: { aktif: v.boolean() },
  handler: async (ctx, { aktif }) => {
    const { userId, user } = await requireAdmin(ctx);
    const existing = await ctx.db
      .query("systemConfig")
      .withIndex("by_slot", (q) => q.eq("slot", SYSTEM_SLOT))
      .first();
    const base = existing ?? { slot: SYSTEM_SLOT, diperbaruiPada: 0 };
    if (existing === null) {
      await ctx.db.insert("systemConfig", {
        ...base,
        killSwitch: aktif,
        diperbaruiPada: Date.now(),
      });
    } else {
      await ctx.db.patch(existing._id, { killSwitch: aktif, diperbaruiPada: Date.now() });
    }
    await audit(
      ctx,
      userId,
      user.email ?? user.name ?? "admin",
      "kill_switch",
      "systemConfig",
      `Emergency kill switch ${aktif ? "DIAKTIFKAN" : "DINONAKTIFKAN"}`,
    );
    return { ok: true };
  },
});

/**
 * Snapshot LENGKAP seluruh data operasional + dokumen — unduh JSON (admin saja).
 *
 * Memuat semua koleksi transaksi (pinjaman, gadai, kredit barang, pembayaran
 * cicilan gadai/kredit, pendanaan, setoran, penarikan, transfer pendana, bukti
 * pembayaran, log WA, jejak lokasi, pengingat, peringatan lokasi, pengumuman,
 * ledger, audit) dan seluruh baris `users` apa adanya, plus daftar dokumen
 * storage (KTP, selfie, slip gaji, foto barang, bukti setoran/pembayaran, QRIS)
 * dengan URL penyimpanan permanen agar berkas bisa diambil kembali dari backup.
 * BERISI DATA PRIBADI — URL itu tidak kedaluwarsa, jadi berkas backup harus
 * diperlakukan sebagai rahasia dan tidak dibagikan.
 *
 * Dibaca PER HALAMAN, bukan satu pembacaan tabel penuh. Satu fungsi Convex
 * hanya boleh membaca ribuan dokumen per eksekusi, dan arsip yang dulu diunduh
 * dengan satu `collect()` per tabel akan berhenti bisa diunduh begitu datanya
 * melewati batas itu — tepat saat backup paling dibutuhkan, dan tanpa pesan
 * yang menjelaskan bahwa arsipnya sudah tidak lengkap. Panel Ekspor meminta
 * halaman berikutnya sampai `kursor` null lalu merangkainya, jadi tetap tidak
 * ada satu baris pun yang terpotong.
 */

/** Ukuran satu halaman snapshot: jauh di bawah batas baca, tetap efisien. */
const HALAMAN_SNAPSHOT = 400;

type HalamanTabel = {
  page: unknown[];
  isDone: boolean;
  continueCursor: string;
};

/**
 * Satu halaman tabel snapshot. Ditulis eksplisit per tabel, bukan lewat nama
 * tabel dinamis, supaya tipe hasilnya nyata dan tabel yang tidak dikenal
 * berhenti di daftar `TABEL_SNAPSHOT`, bukan di query yang mengembalikan kosong.
 */
export async function bacaHalamanSnapshot(
  ctx: QueryCtx,
  tabel: TabelSnapshot | TabelBackupDrive,
  kursor: string | null,
  numItems: number,
): Promise<HalamanTabel> {
  const opsi = { cursor: kursor, numItems };
  switch (tabel) {
    case "loans":
      return await ctx.db.query("loans").paginate(opsi);
    case "pawns":
      return await ctx.db.query("pawns").paginate(opsi);
    case "kreditBarang":
      return await ctx.db.query("kreditBarang").paginate(opsi);
    case "pawnPayments":
      return await ctx.db.query("pawnPayments").paginate(opsi);
    case "kreditPayments":
      return await ctx.db.query("kreditPayments").paginate(opsi);
    case "deposits":
      return await ctx.db.query("deposits").paginate(opsi);
    case "fundings":
      return await ctx.db.query("fundings").paginate(opsi);
    case "kreditFundings":
      return await ctx.db.query("kreditFundings").paginate(opsi);
    case "withdrawals":
      return await ctx.db.query("withdrawals").paginate(opsi);
    case "transferPendana":
      return await ctx.db.query("transferPendana").paginate(opsi);
    case "manualPaymentReceipts":
      return await ctx.db.query("manualPaymentReceipts").paginate(opsi);
    case "waLogs":
      return await ctx.db.query("waLogs").paginate(opsi);
    case "lokasiJejak":
      return await ctx.db.query("lokasiJejak").paginate(opsi);
    case "pengingat":
      return await ctx.db.query("pengingat").paginate(opsi);
    case "lokasiPeringatan":
      return await ctx.db.query("lokasiPeringatan").paginate(opsi);
    case "pengumuman":
      return await ctx.db.query("pengumuman").paginate(opsi);
    case "ledger_entries":
      return await ctx.db.query("ledger_entries").paginate(opsi);
    case "auditLog":
      return await ctx.db.query("auditLog").paginate(opsi);
    case "users":
      return await ctx.db.query("users").paginate(opsi);
    case "nasabahProfil":
      return await ctx.db.query("nasabahProfil").paginate(opsi);
    case "kycProfil":
      return await ctx.db.query("kycProfil").paginate(opsi);
    case "kycRiwayat":
      return await ctx.db.query("kycRiwayat").paginate(opsi);
    case "kycKeputusanOtomatis":
      return await ctx.db.query("kycKeputusanOtomatis").paginate(opsi);
    case "berkasTerverifikasi":
      return await ctx.db.query("berkasTerverifikasi").paginate(opsi);
    case "angsuran":
      return await ctx.db.query("angsuran").paginate(opsi);
    case "gadaiTransfers":
      return await ctx.db.query("gadaiTransfers").paginate(opsi);
    case "pengajuanSyariah":
      return await ctx.db.query("pengajuanSyariah").paginate(opsi);
    case "akadSyariah":
      return await ctx.db.query("akadSyariah").paginate(opsi);
    case "kontrakDigital":
      return await ctx.db.query("kontrakDigital").paginate(opsi);
    case "siklusPendana":
      return await ctx.db.query("siklusPendana").paginate(opsi);
  }
  throw new Error(`Tabel snapshot tidak dikenal: ${String(tabel)}`);
}

/**
 * Satu halaman satu tabel untuk berkas backup. `batas` hanya boleh kecil saat
 * pengujian; panel memakai ukuran bawaan.
 */
export const snapshotBagian = query({
  args: {
    tabel: v.string(),
    kursor: v.optional(v.string()),
    batas: v.optional(v.number()),
  },
  handler: async (ctx, { tabel, kursor, batas }) => {
    await requireAdmin(ctx);
    if (!apakahTabelSnapshot(tabel)) {
      throw new Error(`Tabel snapshot tidak dikenal: ${tabel}`);
    }
    const ukuran = Math.min(1_000, Math.max(1, Math.floor(batas ?? HALAMAN_SNAPSHOT)));
    const halaman = await bacaHalamanSnapshot(ctx, tabel, kursor ?? null, ukuran);
    return {
      baris: halaman.page,
      kursor: halaman.isDone ? null : halaman.continueCursor,
    };
  },
});

/**
 * Satu halaman tautan dokumen penyimpanan untuk berkas backup.
 *
 * Tanpa ini, backup hanya memuat BARIS data sementara foto KTP, selfie, slip
 * gaji, foto barang, dan bukti setoran tetap tinggal di storage. Tautannya
 * sengaja permanen supaya pemulihan masih mungkin — jangan pernah membagikan
 * berkas hasil backup ini.
 *
 * INTERNAL: gerbang otorisasi dan pencatatan audit ada di `snapshotDokumen`
 * (action) di bawah. Query ini tidak boleh dipanggil langsung oleh klien.
 */
export const _halamanDokumenSnapshot = internalQuery({
  args: {
    sumber: v.string(),
    kursor: v.optional(v.string()),
    batas: v.optional(v.number()),
  },
  handler: async (ctx, { sumber, kursor, batas }) => {
    if (!apakahSumberDokumen(sumber)) {
      throw new Error(`Sumber dokumen tidak dikenal: ${sumber}`);
    }
    const ukuran = Math.min(500, Math.max(1, Math.floor(batas ?? HALAMAN_SNAPSHOT)));
    const opsi = { cursor: kursor ?? null, numItems: ukuran };
    const dokumen: Array<{
      jenis: string;
      pemilik: string;
      storageId: string;
      url: string | null;
    }> = [];
    const tambah = async (
      jenis: string,
      pemilik: string,
      id: Id<"_storage"> | undefined | null,
    ) => {
      if (!id) return;
      dokumen.push({ jenis, pemilik, storageId: id, url: await ctx.storage.getUrl(id) });
    };

    // QRIS hanya satu dokumen: dibaca dari konfigurasi, bukan dari tabel transaksi.
    if (sumber === "qris") {
      const cfg = await getConfig(ctx);
      await tambah("qris", "konfigurasi", cfg.qrisImageId);
      return { dokumen, kursor: null };
    }

    if (sumber === "loans") {
      const halaman = await ctx.db.query("loans").paginate(opsi);
      for (const l of halaman.page) {
        await tambah("ktp", l.nomorReferensi, l.dokKtpId);
        await tambah("selfie_ktp", l.nomorReferensi, l.dokSelfieKtpId);
        await tambah("slip_gaji", l.nomorReferensi, l.dokSlipGajiId);
        await tambah("kartu_keluarga", l.nomorReferensi, l.dokKartuKeluargaId);
        await tambah("bukti_domisili", l.nomorReferensi, l.dokBuktiDomisiliId);
      }
      return { dokumen, kursor: halaman.isDone ? null : halaman.continueCursor };
    }

    if (sumber === "pawns") {
      const halaman = await ctx.db.query("pawns").paginate(opsi);
      for (const p of halaman.page) {
        await tambah("foto_barang", p.nomorReferensi, p.fotoBarangId);
      }
      return { dokumen, kursor: halaman.isDone ? null : halaman.continueCursor };
    }

    if (sumber === "manualPaymentReceipts") {
      const halaman = await ctx.db.query("manualPaymentReceipts").paginate(opsi);
      for (const r of halaman.page) {
        await tambah("bukti_pembayaran", r.nomorReferensi, r.buktiPembayaranId);
      }
      return { dokumen, kursor: halaman.isDone ? null : halaman.continueCursor };
    }

    const halaman = await ctx.db.query("deposits").paginate(opsi);
    for (const d of halaman.page) {
      await tambah("bukti_setoran", d.nomorReferensi, d.buktiPembayaranId);
    }
    return { dokumen, kursor: halaman.isDone ? null : halaman.continueCursor };
  },
});

/**
 * Identitas admin yang meminta ekspor dokumen (internal).
 *
 * Sekaligus gerbangnya: `requireAdminSession` menolak non-admin dan sesi yang
 * belum lolos TOTP, jadi action di bawah tidak perlu memeriksa ulang.
 */
export const _adminEksporDokumen = internalQuery({
  args: {},
  handler: async (ctx) => {
    const { userId, user } = await requireAdminSession(ctx);
    return { userId, label: user.email ?? user.name ?? "admin" };
  },
});

/**
 * Catat satu permintaan ekspor tautan dokumen ke audit trail (internal).
 *
 * Ditulis SEBELUM tautan dikembalikan. Kalau penulisan gagal, action gagal —
 * dan itu memang yang diinginkan: ekspor tanpa jejak tidak boleh berhasil.
 */
export const _catatEksporDokumen = internalMutation({
  args: {
    sumber: v.string(),
    jumlah: v.number(),
    aktorLabel: v.string(),
    aktorUserId: v.id("users"),
  },
  handler: async (ctx, { sumber, jumlah, aktorLabel, aktorUserId }) => {
    await ctx.db.insert("auditLog", {
      aktorUserId,
      aktorLabel,
      aksi: "backup_dokumen",
      target: sumber,
      detail: `Ekspor ${jumlah} tautan dokumen (${sumber})`,
      waktu: Date.now(),
    });
  },
});

/**
 * Satu halaman tautan dokumen penyimpanan untuk berkas backup — ACTION.
 *
 * Kenapa action dan bukan query: tautan yang dikembalikan PERMANEN dan membuka
 * KTP, selfie, slip gaji, foto barang, serta bukti setoran tanpa autentikasi.
 * Query tidak boleh menulis, jadi pencatatan audit sebelumnya bergantung pada
 * klien memanggil `catatBackup` sesudahnya — pemanggil yang memakai API Convex
 * langsung bisa memperoleh daftar tautan itu TANPA jejak audit sama sekali.
 *
 * Di sini setiap permintaan mencatat dirinya sendiri sebelum tautan
 * dikembalikan, sehingga tidak ada jalan memperoleh tautan tanpa jejak.
 * Satu panggilan = satu baris audit berisi sumber dan jumlah tautan.
 */
type HasilSnapshotDokumen = {
  dokumen: Array<{
    jenis: string;
    pemilik: string;
    storageId: string;
    url: string | null;
  }>;
  kursor: string | null;
};

export const snapshotDokumen = action({
  args: {
    sumber: v.string(),
    kursor: v.optional(v.string()),
    batas: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<HasilSnapshotDokumen> => {
    const admin = await ctx.runQuery(internal.system._adminEksporDokumen, {});
    const halaman: HasilSnapshotDokumen = await ctx.runQuery(
      internal.system._halamanDokumenSnapshot,
      args,
    );
    await ctx.runMutation(internal.system._catatEksporDokumen, {
      sumber: args.sumber,
      jumlah: halaman.dokumen.length,
      aktorLabel: admin.label,
      aktorUserId: admin.userId,
    });
    return halaman;
  },
});

/**
 * Catatan backup TERAKHIR dari audit trail, atau `null` bila belum pernah ada.
 *
 * Dibaca lewat indeks `by_aksi` dari yang terbaru: panel dan pemeriksa sistem
 * hanya perlu satu baris, bukan riwayat audit penuh. Tanpa indeks, mencari satu
 * catatan backup berarti memindai seluruh tabel audit.
 */
export async function catatanBackupTerakhir(
  ctx: QueryCtx,
): Promise<{ waktu: number; jenis: string | null; oleh: string } | null> {
  const baris = await ctx.db
    .query("auditLog")
    .withIndex("by_aksi", (q) => q.eq("aksi", "backup"))
    .order("desc")
    .first();
  if (baris === null) return null;
  return {
    waktu: baris.waktu,
    jenis: baris.detail ?? null,
    oleh: baris.aktorLabel,
  };
}

/** Catat unduhan backup ke audit trail — dipanggil klien setelah unduh. */
export const catatBackup = mutation({
  args: { jenis: v.string() },
  handler: async (ctx, { jenis }) => {
    const { userId, user } = await requireAdmin(ctx);
    await audit(ctx, userId, user.email ?? user.name ?? "admin", "backup", jenis);
    return { ok: true };
  },
});

/**
 * Backup terakhir untuk tab Ekspor: kapan, jenis apa, oleh siapa.
 * Panel memakainya sebagai penanda kesegaran arsip — bukan menghitung ulang
 * seluruh database hanya untuk mengisi satu baris keterangan.
 */
export const backupTerakhir = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return catatanBackupTerakhir(ctx);
  },
});
