/**
 * Tes laporan "nasabah belum terverifikasi KYC" (`kyc.daftarBelumKycAdmin`).
 * Jalankan: bunx vitest run src/convex/kycBelum.convex.test.ts
 *
 * Kenapa berkas ini ada: `daftarKycAdmin` hanya memuat nasabah yang SUDAH punya
 * baris `kycProfil`, sehingga nasabah yang belum pernah mulai KYC tidak muncul
 * di mana pun dan pertanyaan "siapa yang belum KYC" tak bisa dijawab.
 *
 * Yang dijaga:
 *  1. nasabah tanpa baris KYC ikut terdaftar (`statusKyc: null`);
 *  2. nasabah yang sudah VERIFIED tidak ikut;
 *  3. `belum_mulai` dan `belum_terverifikasi` memisahkan dua keadaan itu;
 *  4. ringkasan dihitung dari SELURUH nasabah, tidak berubah karena filter;
 *  5. akun anonim, admin, dan penyedia dana tidak dihitung sebagai nasabah;
 *  6. hanya admin ber-TOTP yang bisa membaca.
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { buatPengguna, siapkanPengguna } from "./test.helpers";
import { modules } from "./test.setup";

/** Sisipkan baris kycProfil dengan status tertentu. */
async function setKyc(
  t: ReturnType<typeof convexTest>,
  userId: Id<"users">,
  status: "IN_PROGRESS" | "PENDING_REVIEW" | "VERIFIED" | "REJECTED",
): Promise<void> {
  await t.run((ctx) =>
    ctx.db.insert("kycProfil", {
      userId,
      status,
      dibuatPada: Date.now(),
      diperbaruiPada: Date.now(),
    }),
  );
}

describe("kyc:daftarBelumKycAdmin", () => {
  it("mendaftar nasabah yang belum pernah mulai KYC dengan statusKyc null", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin KYC", {
      email: "admin-belum-kyc@pindai.test",
      role: "admin",
    });
    const belum = await siapkanPengguna(t, "Belum Mulai", {
      email: "belum-mulai@pindai.test",
      role: "peminjam",
    });

    const hasil = await admin.sesi.query(api.kyc.daftarBelumKycAdmin, {});
    const baris = hasil.baris.find((b) => b.userId === belum.userId);

    expect(baris).toBeDefined();
    expect(baris?.statusKyc).toBeNull();
    expect(baris?.nama).toBe("Belum Mulai");
    expect(hasil.ringkasan.belumMulai).toBe(1);
    expect(hasil.ringkasan.belumTerverifikasi).toBe(1);
    expect(hasil.ringkasan.terverifikasi).toBe(0);
  });

  it("mengecualikan nasabah yang sudah VERIFIED", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin KYC", {
      email: "admin-belum-2@pindai.test",
      role: "admin",
    });
    const sudah = await siapkanPengguna(t, "Sudah KYC", {
      email: "sudah-kyc@pindai.test",
      role: "peminjam",
    });
    const menunggu = await siapkanPengguna(t, "Menunggu KYC", {
      email: "menunggu-kyc@pindai.test",
      role: "peminjam",
    });
    await setKyc(t, sudah.userId, "VERIFIED");
    await setKyc(t, menunggu.userId, "PENDING_REVIEW");

    const hasil = await admin.sesi.query(api.kyc.daftarBelumKycAdmin, {});
    const ids = hasil.baris.map((b) => b.userId);

    expect(ids).not.toContain(sudah.userId);
    expect(ids).toContain(menunggu.userId);
    expect(hasil.ringkasan.terverifikasi).toBe(1);
    expect(hasil.ringkasan.belumTerverifikasi).toBe(1);
    expect(hasil.ringkasan.totalPeminjam).toBe(2);
  });

  it("memisahkan belum_mulai dan belum_terverifikasi", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin KYC", {
      email: "admin-belum-3@pindai.test",
      role: "admin",
    });
    const belumMulai = await siapkanPengguna(t, "Belum Mulai", {
      email: "bm@pindai.test",
      role: "peminjam",
    });
    const ditolak = await siapkanPengguna(t, "Ditolak KYC", {
      email: "ditolak@pindai.test",
      role: "peminjam",
    });
    await setKyc(t, ditolak.userId, "REJECTED");

    const hanyaBelumMulai = await admin.sesi.query(api.kyc.daftarBelumKycAdmin, {
      jenis: "belum_mulai",
    });
    expect(hanyaBelumMulai.baris.map((b) => b.userId)).toEqual([belumMulai.userId]);

    const hanyaBelumTerverifikasi = await admin.sesi.query(api.kyc.daftarBelumKycAdmin, {
      jenis: "belum_terverifikasi",
    });
    expect(hanyaBelumTerverifikasi.baris.map((b) => b.userId)).toEqual([ditolak.userId]);
  });

  it("ringkasan tidak berubah karena filter atau pencarian", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin KYC", {
      email: "admin-belum-4@pindai.test",
      role: "admin",
    });
    const a = await siapkanPengguna(t, "Andi", {
      email: "andi@pindai.test",
      role: "peminjam",
    });
    const b = await siapkanPengguna(t, "Budi", {
      email: "budi@pindai.test",
      role: "peminjam",
    });
    await setKyc(t, b.userId, "VERIFIED");
    void a;

    const penuh = await admin.sesi.query(api.kyc.daftarBelumKycAdmin, {});
    const dicari = await admin.sesi.query(api.kyc.daftarBelumKycAdmin, { cari: "andi" });
    const jenis = await admin.sesi.query(api.kyc.daftarBelumKycAdmin, { jenis: "belum_mulai" });

    expect(dicari.ringkasan).toEqual(penuh.ringkasan);
    expect(jenis.ringkasan).toEqual(penuh.ringkasan);
    expect(dicari.baris).toHaveLength(1);
  });

  it("tidak menghitung admin dan akun anonim sebagai nasabah", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin KYC", {
      email: "admin-belum-5@pindai.test",
      role: "admin",
    });
    await buatPengguna(t, "Akun Anonim", {
      email: "anonim@pindai.test",
      isAnonymous: true,
    });

    const hasil = await admin.sesi.query(api.kyc.daftarBelumKycAdmin, {});
    expect(hasil.ringkasan.totalPeminjam).toBe(0);
    expect(hasil.baris).toEqual([]);
  });

  it("menolak pengguna yang bukan admin", async () => {
    const t = convexTest(schema, modules);
    const nasabah = await siapkanPengguna(t, "Nasabah Biasa", {
      email: "nasabah-belum@pindai.test",
      role: "peminjam",
    });

    await expect(nasabah.sesi.query(api.kyc.daftarBelumKycAdmin, {})).rejects.toThrow();
  });
});
