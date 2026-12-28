/**
 * Retensi data pribadi & jejak operasional.
 *
 * Dua tabel ini tumbuh tanpa batas sebelum ada job-nya: `waLogs` menyimpan
 * nomor tujuan dan ISI pesan yang dikirim ke nasabah, `auditLog` menyimpan
 * jejak "siapa melakukan apa". Keduanya dibersihkan job harian memakai ambang
 * yang diatur admin di Pengaturan Sistem.
 *
 * Tiap putaran menghapus maksimal 500 baris supaya transaksi tidak menembus
 * batas eksekusi Convex; sisanya dilanjutkan putaran berikutnya. Denyutnya
 * dicatat supaya panel kesehatan bisa menandai job yang berhenti berjalan.
 */
import { internalMutation, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { catatDenyut } from "./monitoring";
import { susunNotifikasi, susunNotifikasiAdmin } from "./notifikasi";
import { getConfig } from "./system";

/** Baris per putaran, sama dengan job retensi lain. */
const BATCH = 500;

const HARI_MS = 24 * 60 * 60 * 1000;

/** Buang isi pesan WhatsApp yang lebih tua dari ambang admin. */
export const bersihkanLogWhatsapp = internalMutation({
  args: {},
  handler: async (ctx) => {
    const { retensiLogWaHari } = await getConfig(ctx);
    const batas = Date.now() - retensiLogWaHari * HARI_MS;
    const lama = await ctx.db
      .query("waLogs")
      .withIndex("by_waktu", (q) => q.lt("waktu", batas))
      .take(BATCH);
    for (const baris of lama) {
      await ctx.db.delete(baris._id);
    }
    await catatDenyut(ctx, "retensi-log-wa");
    return { dihapus: lama.length };
  },
});

/**
 * Buang jejak audit yang lebih tua dari ambang admin.
 *
 * Riwayat konfigurasi (`configRiwayat`) sengaja tidak disentuh: itu yang
 * menjelaskan tarif mana yang berlaku pada satu tanggal, dan ukurannya bertambah
 * hanya saat admin menyimpan pengaturan.
 */
export const bersihkanAudit = internalMutation({
  args: {},
  handler: async (ctx) => {
    const { retensiAuditHari } = await getConfig(ctx);
    const batas = Date.now() - retensiAuditHari * HARI_MS;
    const lama = await ctx.db
      .query("auditLog")
      .withIndex("by_waktu", (q) => q.lt("waktu", batas))
      .take(BATCH);
    for (const baris of lama) {
      await ctx.db.delete(baris._id);
    }
    await catatDenyut(ctx, "retensi-audit");
    return { dihapus: lama.length };
  },
});

/**
 * Retensi baris status baca notifikasi (`notifikasiBaca`).
 *
 * Kenapa perlu: `susunNotifikasi` menghitung daftar dari sumbernya; baris
 * `notifikasiBaca` hanya menyimpan "sudah dibaca" untuk kunci yang MASIH ada
 * di daftar. Kunci yang sudah tidak berlaku (pengingat lewat, promo berakhir,
 * pinjaman lunas, antrean admin selesai) meninggalkan baris yatim permanen.
 * Tanpa pembersihan, tabel ini tumbuh terus seumur aplikasi.
 *
 * Aturan yang dipilih:
 *  - hanya baris yang lebih tua dari `RETENSI_NOTIFIKASI_HARI` (90 hari) yang
 *    menjadi kandidat;
 *  - kunci yang masih muncul di daftar nyata pemiliknya TIDAK dihapus:
 *    menghapus baris baca untuk notifikasi yang masih ada akan membuatnya
 *    kembali "belum dibaca" dan bisa berbunyi ulang di bilah Android. Daftar
 *    diperiksa lewat `susunNotifikasi`/`susunNotifikasiAdmin` — sumber yang
 *    sama dengan layar;
 *  - kunci yatim (tidak ada lagi di daftar) dihapus; maksimal 500 baris per
 *    putaran seperti job retensi lain.
 */
const RETENSI_NOTIFIKASI_HARI = 90;

export const bersihkanNotifikasiBaca = internalMutation({
  args: {},
  handler: async (ctx) => {
    const batas = Date.now() - RETENSI_NOTIFIKASI_HARI * HARI_MS;
    const kandidat = await ctx.db
      .query("notifikasiBaca")
      .withIndex("by_dibacaPada", (q) => q.lt("dibacaPada", batas))
      .take(BATCH);
    // Kelompokkan per pengguna: `susunNotifikasi` cukup dihitung SEKALI per
    // pengguna, bukan sekali per baris baca.
    const perPengguna = new Map<Id<"users">, typeof kandidat>();
    for (const baris of kandidat) {
      const daftar = perPengguna.get(baris.userId) ?? [];
      daftar.push(baris);
      perPengguna.set(baris.userId, daftar);
    }
    let dihapus = 0;
    let disimpan = 0;
    for (const [userId, daftar] of perPengguna) {
      let kunciAktif: Set<string> | null = null;
      try {
        kunciAktif = await kunciAktifPengguna(ctx, userId);
      } catch {
        // Ragu → jangan hapus satu pun baris pengguna ini. Lebih baik baris
        // yatim tersisa daripada notifikasi hidup kehilangan status baca lalu
        // berbunyi ulang.
        kunciAktif = null;
      }
      for (const baris of daftar) {
        if (kunciAktif !== null && !kunciAktif.has(baris.kunci)) {
          await ctx.db.delete(baris._id);
          dihapus += 1;
        } else {
          disimpan += 1;
        }
      }
    }
    await catatDenyut(ctx, "retensi-notifikasi-baca");
    return { dihapus, disimpan };
  },
});

/**
 * Semua kunci notifikasi yang MASIH berlaku bagi satu pengguna.
 *
 * Memakai `susunNotifikasi`/`susunNotifikasiAdmin` — sumber yang sama dengan
 * layar — bukan salinan aturan. Kunci `admin:` ikut dihitung untuk akun admin
 * yang antreannya masih ada. Dipanggil sekali per pengguna yang punya baris
 * baca >90 hari.
 */
async function kunciAktifPengguna(
  ctx: MutationCtx,
  userId: Id<"users">,
): Promise<Set<string>> {
  const { item } = await susunNotifikasi(ctx, userId);
  const kunci = new Set(item.map((it) => it.kunci));
  const user = await ctx.db.get(userId);
  if (user !== null && user.role === "admin") {
    const admin = await susunNotifikasiAdmin(ctx, userId);
    for (const it of admin.item) kunci.add(it.kunci);
  }
  return kunci;
}
