/**
 * Uji retensi `notifikasiBaca`.
 *
 * Yang dijaga:
 *  - baris >90 hari yang kuncinya sudah tidak ada di daftar nyata pemiliknya
 *    DIHAPUS (kunci yatim: pengingat lewat, promo berakhir, antrean selesai);
 *  - baris >90 hari yang kuncinya MASIH muncul di daftar TIDAK dihapus —
 *    menghapusnya akan membuat notifikasi lama kembali "belum dibaca" dan
 *    berbunyi ulang di bilah Android;
 *  - baris yang belum 90 hari tidak disentuh;
 *  - denyut cron tercatat.
 *
 * Menjalankan: bunx vitest run src/convex/notifikasiRetensi.convex.test.ts
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { internal } from "./_generated/api";
import { api } from "./_generated/api";
import schema from "./schema";
import { buatPengguna, siapkanPengguna } from "./test.helpers";
import { modules } from "./test.setup";

const HARI_MS = 24 * 60 * 60 * 1000;

describe("retensi status baca notifikasi", () => {
  it("menghapus kunci yatim >90 hari, mempertahankan kunci yang masih berlaku dan baris baru", async () => {
    const t = convexTest(schema, modules);
    const sekarang = Date.now();
    const { sesi, userId } = await siapkanPengguna(t, "nasabah-retensi", {
      email: "nasabah-retensi@pindai.test",
      role: "peminjam",
    });

    // Pengumuman aktif -> menghasilkan kunci nyata `pengumuman:<waktu>`.
    await t.run((ctx) =>
      ctx.db.insert("pengumuman", {
        slot: "global",
        teks: "Pengumuman untuk uji retensi.",
        aktif: true,
        diperbaruiPada: sekarang - 5_000,
      } as never),
    );
    const daftar = await sesi.query(api.notifikasi.daftar, {});
    const kunciHidup = daftar.item.map((it) => it.kunci).find((k) => k.startsWith("pengumuman:"));
    expect(kunciHidup).toBeDefined();

    await t.run(async (ctx) => {
      // Kunci yatim lama (promo sudah tidak ada di data) -> harus dihapus.
      await ctx.db.insert("notifikasiBaca", {
        userId,
        kunci: "promoBunga:promo-lama",
        sumber: "promo",
        dibacaPada: sekarang - 120 * HARI_MS,
      });
      // Kunci yatim lama untuk antrean admin yang sudah selesai -> dihapus.
      await ctx.db.insert("notifikasiBaca", {
        userId,
        kunci: "admin:kyc:kt-lama",
        sumber: "admin",
        dibacaPada: sekarang - 150 * HARI_MS,
      });
      // Kunci HIDUP lama (pengumuman masih aktif) -> harus dipertahankan.
      await ctx.db.insert("notifikasiBaca", {
        userId,
        kunci: kunciHidup as string,
        sumber: "pengumuman",
        dibacaPada: sekarang - 120 * HARI_MS,
      });
      // Baris baru (belum 90 hari) -> dipertahankan.
      await ctx.db.insert("notifikasiBaca", {
        userId,
        kunci: "promoBunga:promo-baru",
        sumber: "promo",
        dibacaPada: sekarang - 10 * HARI_MS,
      });
    });

    const hasil = await t.mutation(internal.retensi.bersihkanNotifikasiBaca, {});
    expect(hasil.dihapus).toBe(2);
    expect(hasil.disimpan).toBe(1);

    const sisa = await t.run(async (ctx) => ctx.db.query("notifikasiBaca").collect());
    const kunciSisa = sisa.map((r) => r.kunci).sort();
    expect(kunciSisa).toEqual([kunciHidup, "promoBunga:promo-baru"].sort());

    // Baris baca yang dipertahankan tetap membuat notifikasi hidup "dibaca".
    const sesudah = await sesi.query(api.notifikasi.daftar, {});
    expect(sesudah.item.find((it) => it.kunci === kunciHidup)?.dibaca).toBe(true);
  });

  it("kunci admin yang masih ada di antrean tidak dihapus; yang sudah selesai dihapus", async () => {
    const t = convexTest(schema, modules);
    const sekarang = Date.now();
    const admin = await siapkanPengguna(t, "admin-retensi", {
      email: "admin-retensi@pindai.test",
      role: "admin",
    });
    const nasabah = await buatPengguna(t, "nasabah-antrean-retensi", {
      email: "nasabah-antrean-retensi@pindai.test",
      role: "peminjam",
    });

    const kycId = await t.run((ctx) =>
      ctx.db.insert("kycProfil", {
        userId: nasabah.userId,
        status: "PENDING_REVIEW",
        namaLengkap: "RANI RETENSI",
        dibuatPada: sekarang - 100 * HARI_MS,
        diperbaruiPada: sekarang - 100 * HARI_MS,
        diajukanPada: sekarang - 100 * HARI_MS,
      } as never),
    );

    await t.run(async (ctx) => {
      // Antrean KYC yang masih PENDING_REVIEW: kunci admin:kyc:<id> masih berlaku.
      await ctx.db.insert("notifikasiBaca", {
        userId: admin.userId,
        kunci: `admin:kyc:${kycId}`,
        sumber: "admin",
        dibacaPada: sekarang - 120 * HARI_MS,
      });
      // Antrean yang sudah tidak ada.
      await ctx.db.insert("notifikasiBaca", {
        userId: admin.userId,
        kunci: "admin:kyc:sudah-selesai",
        sumber: "admin",
        dibacaPada: sekarang - 120 * HARI_MS,
      });
    });

    const hasil = await t.mutation(internal.retensi.bersihkanNotifikasiBaca, {});
    expect(hasil.dihapus).toBe(1);
    expect(hasil.disimpan).toBe(1);

    const sisa = await t.run(async (ctx) => ctx.db.query("notifikasiBaca").collect());
    expect(sisa.map((r) => r.kunci)).toEqual([`admin:kyc:${kycId}`]);

    // Read-state admin yang dipertahankan tetap terbaca di daftar admin.
    const daftarAdmin = await admin.sesi.query(api.notifikasi.daftarAdmin, {});
    expect(daftarAdmin.item.find((it) => it.kunci === `admin:kyc:${kycId}`)?.dibaca).toBe(true);
  });

  it("mencatat denyut cron retensi notifikasi", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.retensi.bersihkanNotifikasiBaca, {});
    const denyut = await t.run((ctx) => ctx.db.query("cronDenyut").collect());
    const baris = denyut.find((d) => d.nama === "retensi-notifikasi-baca");
    expect(baris?.jumlah).toBe(1);
    expect(baris?.terakhirPada).toBeTypeOf("number");
  });
});
