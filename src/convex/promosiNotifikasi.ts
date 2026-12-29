/**
 * Kampanye promosi lewat notifikasi (gaya push marketing Shopee), dikelola
 * admin: membuat, menjadwalkan, memilih audiens, prioritas, dan menjeda.
 *
 * Cara kerjanya menyatu dengan pusat notifikasi yang sudah ada:
 *  - Admin menyimpan baris di `promosiNotifikasi`.
 *  - `notifikasi.ts` (`susunNotifikasi`) menyisipkan kampanye yang aktif,
 *    sedang berjalan, dan cocok dengan audiens pengguna sebagai item
 *    `kunci: "promosi:<id>"`, kategori `promo`.
 *  - Lonceng web, pusat notifikasi, dan worker Android (bilah status) langsung
 *    memakainya — tidak perlu tabel notifikasi baru atau perubahan Android.
 *  - Keadaan baca memakai `notifikasiBaca` seperti sumber lain.
 *
 * Anti-spam: maksimal 2 kampanye BELUM DIBACA tampil bersamaan per pengguna
 * (diatur di `notifikasi.ts`). Kampanye yang sudah dibaca tetap tampil tetapi
 * tidak memakan kuota, sehingga kampanye berikutnya muncul setelah yang lama
 * dibaca.
 */
import { v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { requireAdminSession } from "./adminAuthz";
import { audit } from "./system";
import {
  validasiKampanye,
  statusKampanye,
  type AudiensKampanye,
} from "../lib/promosiNotifikasi";

type CalonPenerima = { _id: Id<"users">; role?: string; isAnonymous?: boolean };

/**
 * Kampanye aktif yang sedang berjalan dan cocok untuk satu pengguna, terurut
 * prioritas tertinggi lalu mulai terbaru. Dipakai `notifikasi.ts`.
 */
export async function kampanyeAktifUntukPengguna(
  ctx: QueryCtx,
  userId: Id<"users">,
) {
  const user = await ctx.db.get(userId);
  if (user === null || user.isAnonymous === true || user.role === "admin") return [];
  const sekarang = Date.now();
  const aktif = (
    await ctx.db
      .query("promosiNotifikasi")
      .withIndex("by_aktif", (q) => q.eq("aktif", true))
      .collect()
  )
    .filter((k) => k.mulaiPada <= sekarang && k.berakhirPada >= sekarang)
    .sort((a, b) => b.prioritas - a.prioritas || b.mulaiPada - a.mulaiPada);
  if (aktif.length === 0) return [];

  // Query pinjaman hanya bila ada kampanye yang menyasar peminjam/prospek.
  let punyaPinjamanAktif = false;
  if (aktif.some((k) => k.audiens === "peminjam" || k.audiens === "prospek")) {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    punyaPinjamanAktif = loans.some((l) => l.status === "didanai");
  }

  return aktif.filter((k) => {
    switch (k.audiens as AudiensKampanye) {
      case "semua":
        return true;
      case "pendana":
        return user.role === "dana";
      case "peminjam":
        return punyaPinjamanAktif;
      case "prospek":
        return user.role !== "dana" && !punyaPinjamanAktif;
      default:
        return false;
    }
  });
}

/** Ringkasan status + jumlah penerima + jumlah dibaca untuk panel admin. */
export const daftarKampanye = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminSession(ctx);
    const sekarang = Date.now();
    const rows = await ctx.db.query("promosiNotifikasi").order("desc").take(100);
    const users = (await ctx.db.query("users").collect()) as CalonPenerima[];
    const loans = await ctx.db.query("loans").collect();
    const penggunaBerjalan = new Set(
      loans.filter((l) => l.status === "didanai").map((l) => l.userId),
    );
    const layak = users.filter(
      (u) => u.role !== "admin" && u.isAnonymous !== true,
    );
    const penerimaUntuk = (audiens: string): number => {
      switch (audiens) {
        case "semua":
          return layak.length;
        case "pendana":
          return layak.filter((u) => u.role === "dana").length;
        case "peminjam":
          return layak.filter((u) => penggunaBerjalan.has(u._id)).length;
        case "prospek":
          return layak.filter(
            (u) => u.role !== "dana" && !penggunaBerjalan.has(u._id),
          ).length;
        default:
          return 0;
      }
    };
    const hasil = [];
    for (const r of rows) {
      const dibaca = (
        await ctx.db
          .query("notifikasiBaca")
          .withIndex("by_kunci", (q) => q.eq("kunci", `promosi:${r._id}`))
          .collect()
      ).length;
      hasil.push({
        _id: r._id,
        judul: r.judul,
        isi: r.isi,
        tautan: r.tautan,
        audiens: r.audiens,
        prioritas: r.prioritas,
        mulaiPada: r.mulaiPada,
        berakhirPada: r.berakhirPada,
        aktif: r.aktif,
        dibuatOleh: r.dibuatOleh,
        dibuatPada: r.dibuatPada,
        diperbaruiPada: r.diperbaruiPada,
        status: statusKampanye(r, sekarang),
        penerima: penerimaUntuk(r.audiens),
        dibaca,
      });
    }
    return hasil;
  },
});

const argsIsian = {
  judul: v.string(),
  isi: v.string(),
  tautan: v.string(),
  audiens: v.string(),
  prioritas: v.number(),
  mulaiPada: v.number(),
  berakhirPada: v.number(),
};

export const buatKampanye = mutation({
  args: { ...argsIsian, aktif: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const { userId, user } = await requireAdminSession(ctx);
    const cek = validasiKampanye(args);
    if (!cek.ok) throw new Error(cek.alasan);
    const sekarang = Date.now();
    const aktif = args.aktif === true;
    const id = await ctx.db.insert("promosiNotifikasi", {
      ...cek.nilai,
      aktif,
      dibuatOleh: user.email ?? user.name ?? "admin",
      dibuatPada: sekarang,
      diperbaruiPada: sekarang,
    });
    await audit(
      ctx,
      userId,
      user.email ?? user.name ?? "admin",
      "promosi_notifikasi_buat",
      `promosi:${id}`,
      `Kampanye "${cek.nilai.judul}" dibuat (audiens ${cek.nilai.audiens}, ${aktif ? "aktif" : "draf"}).`,
    );
    return { ok: true as const, id };
  },
});

export const ubahKampanye = mutation({
  args: { id: v.id("promosiNotifikasi"), ...argsIsian },
  handler: async (ctx, args) => {
    const { userId, user } = await requireAdminSession(ctx);
    const row = await ctx.db.get(args.id);
    if (row === null) throw new Error("Kampanye tidak ditemukan.");
    const cek = validasiKampanye(args);
    if (!cek.ok) throw new Error(cek.alasan);
    await ctx.db.patch(args.id, { ...cek.nilai, diperbaruiPada: Date.now() });
    await audit(
      ctx,
      userId,
      user.email ?? user.name ?? "admin",
      "promosi_notifikasi_ubah",
      `promosi:${args.id}`,
      `Kampanye "${cek.nilai.judul}" diubah.`,
    );
    return { ok: true as const };
  },
});

export const aturKampanyeAktif = mutation({
  args: { id: v.id("promosiNotifikasi"), aktif: v.boolean() },
  handler: async (ctx, { id, aktif }) => {
    const { userId, user } = await requireAdminSession(ctx);
    const row = await ctx.db.get(id);
    if (row === null) throw new Error("Kampanye tidak ditemukan.");
    await ctx.db.patch(id, { aktif, diperbaruiPada: Date.now() });
    await audit(
      ctx,
      userId,
      user.email ?? user.name ?? "admin",
      aktif ? "promosi_notifikasi_aktifkan" : "promosi_notifikasi_jeda",
      `promosi:${id}`,
      `Kampanye "${row.judul}" ${aktif ? "diaktifkan" : "dijeda"}.`,
    );
    return { ok: true as const };
  },
});

export const hapusKampanye = mutation({
  args: { id: v.id("promosiNotifikasi") },
  handler: async (ctx, { id }) => {
    const { userId, user } = await requireAdminSession(ctx);
    const row = await ctx.db.get(id);
    if (row === null) throw new Error("Kampanye tidak ditemukan.");
    await ctx.db.delete(id);
    await audit(
      ctx,
      userId,
      user.email ?? user.name ?? "admin",
      "promosi_notifikasi_hapus",
      `promosi:${id}`,
      `Kampanye "${row.judul}" dihapus.`,
    );
    return { ok: true as const };
  },
});
