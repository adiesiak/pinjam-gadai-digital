import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import schema from "./schema";
import { buatSesi as buatSesiDasar, seedKycTerverifikasiEmail, simpanBerkasUji } from "./test.helpers";
import { modules } from "./test.setup";

/**
 * Aturan keanggotaan & pelanggaran:
 *  - Pinjaman Konvensional (skema bulanan) + Kredit Barang menuntut Anggota
 *    PINDAI + grup WhatsApp.
 *  - Nasabah yang memblokir nomor admin/CS atau keluar dari grup WA masuk
 *    BLACKLIST dan pengajuan apa pun ditolak.
 */

const TITIK = { lat: -6.2, lng: 106.816666, akurasi: 25 };

async function peminjam(
  t: ReturnType<typeof convexTest>,
  email: string,
  status: { anggota?: boolean; grupWa?: boolean } = {},
) {
  const sesi = await buatSesiDasar(t, "peminjam", { email, role: "peminjam" });
  await seedKycTerverifikasiEmail(t, email);
  await sesi.mutation(api.lokasi.catatLokasi, { ...TITIK, sumber: "web" });
  if (status.anggota || status.grupWa) {
    await t.run(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      const user = users.find((row) => row.email === email);
      if (user === undefined) throw new Error("Pengguna uji tidak ditemukan.");
      await ctx.db.patch(user._id, {
        ...(status.anggota ? { anggotaAktif: true } : {}),
        ...(status.grupWa ? { grupWhatsappGabung: true } : {}),
      });
    });
  }
  return sesi;
}

async function buatAdmin(t: ReturnType<typeof convexTest>, email: string) {
  return buatSesiDasar(t, "admin", { email, role: "admin" });
}

describe("syarat Anggota + grup WhatsApp", () => {
  it("Pinjaman Konvensional ditolak bila belum Anggota", async () => {
    const t = convexTest(schema, modules);
    const sesi = await peminjam(t, "bukan-anggota@pindai.test");
    const ktp = await simpanBerkasUji(t, "ktp-anggota");
    const selfie = await simpanBerkasUji(t, "selfie-anggota");
    const slip = await simpanBerkasUji(t, "slip-anggota");
    await expect(
      sesi.mutation(api.loans.createLoanApplication, {
        pokokPinjaman: 100_000,
        tujuan: "Modal usaha kecil",
        namaLengkap: "Rani Peminjam",
        namaBank: "BCA",
        nomorRekening: "1234567890",
        tenorHari: 28,
        tenorBulan: 1,
        nik: "3201234567890003",
        nomorWhatsApp: "628123456791",
        penghasilanBulanan: 4_000_000,
        sumberPenghasilan: "Usaha warung",
        dokKtpId: ktp,
        dokSelfieKtpId: selfie,
        dokSlipGajiId: slip,
        lokasiAjukan: { ...TITIK, waktu: Date.now() },
        persetujuanSyarat: true as const,
        tandaTangan:
          "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
      }),
    ).rejects.toThrow(/Anggota PINDAI/i);
  });

  it("Pinjaman Konvensional ditolak bila belum masuk grup WhatsApp", async () => {
    const t = convexTest(schema, modules);
    const sesi = await peminjam(t, "tanpa-grup@pindai.test", { anggota: true });
    const ktp2 = await simpanBerkasUji(t, "ktp-grup");
    const selfie2 = await simpanBerkasUji(t, "selfie-grup");
    const slip2 = await simpanBerkasUji(t, "slip-grup");
    await expect(
      sesi.mutation(api.loans.createLoanApplication, {
        pokokPinjaman: 100_000,
        tujuan: "Modal usaha kecil",
        namaLengkap: "Rani Peminjam",
        namaBank: "BCA",
        nomorRekening: "1234567890",
        tenorHari: 28,
        tenorBulan: 1,
        nik: "3201234567890003",
        nomorWhatsApp: "628123456791",
        penghasilanBulanan: 4_000_000,
        sumberPenghasilan: "Usaha warung",
        dokKtpId: ktp2,
        dokSelfieKtpId: selfie2,
        dokSlipGajiId: slip2,
        lokasiAjukan: { ...TITIK, waktu: Date.now() },
        persetujuanSyarat: true as const,
        tandaTangan:
          "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
      }),
    ).rejects.toThrow(/grup WhatsApp/i);
  });
});

describe("aktivasi anggota menuntut dokumen KYC", () => {
  it("setAnggota ditolak bila dokumen aktivasi (KK/domisili/ATM) belum ada di KYC", async () => {
    const t = convexTest(schema, modules);
    const admin = await buatAdmin(t, "admin-anggota@pindai.test");
    await peminjam(t, "anggota-tanpa-dok@pindai.test");
    const target = await t.run(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      return users.find((row) => row.email === "anggota-tanpa-dok@pindai.test")!;
    });

    await expect(
      admin.mutation(api.admin.setAnggota, {
        userId: target._id,
        anggota: true,
        grupWhatsappGabung: true,
      }),
    ).rejects.toThrow(/dokumen aktivasi belum lengkap di KYC/i);
  });

  it("setAnggota berhasil bila KK, domisili, dan penitipan ATM sudah di KYC", async () => {
    const t = convexTest(schema, modules);
    const admin = await buatAdmin(t, "admin-anggota2@pindai.test");
    await peminjam(t, "anggota-lengkap@pindai.test");
    const target = await t.run(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      return users.find((row) => row.email === "anggota-lengkap@pindai.test")!;
    });
    const kk = await simpanBerkasUji(t, "kk-anggota");
    const domisili = await simpanBerkasUji(t, "domisili-anggota");
    await t.run(async (ctx) => {
      const kyc = await ctx.db
        .query("kycProfil")
        .withIndex("by_user", (q) => q.eq("userId", target._id))
        .first();
      if (kyc === null) throw new Error("kycProfil uji tidak ditemukan.");
      await ctx.db.patch(kyc._id, {
        dokKartuKeluargaId: kk,
        dokBuktiDomisiliId: domisili,
        atmDititipkan: true,
        nomorTandaTerimaAtm: "ATM/2026/0142",
      });
    });

    await admin.mutation(api.admin.setAnggota, {
      userId: target._id,
      anggota: true,
      grupWhatsappGabung: true,
    });

    const sesudah = await t.run((ctx) => ctx.db.get(target._id));
    expect(sesudah?.anggotaAktif).toBe(true);
    expect(sesudah?.grupWhatsappGabung).toBe(true);
  });
});

describe("blacklist & pelanggaran WA", () => {
  it("catatPelanggaranWa memasang blacklist dan mencatat denda", async () => {
    const t = convexTest(schema, modules);
    const admin = await buatAdmin(t, "admin-pelanggaran@pindai.test");
    const sesi = await peminjam(t, "pelanggar@pindai.test", {
      anggota: true,
      grupWa: true,
    });
    const target = await t.run(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      return users.find((row) => row.email === "pelanggar@pindai.test")!;
    });

    await admin.mutation(api.admin.catatPelanggaranWa, {
      userId: target._id,
      jenis: "blokir_admin",
      denda: 50_000,
    });

    const sesudah = await t.run((ctx) => ctx.db.get(target._id));
    expect(sesudah?.blacklistAktif).toBe(true);
    expect(sesudah?.blacklistAlasan).toMatch(/Memblokir nomor admin/);
    expect(sesudah?.dendaPelanggaran).toBe(50_000);
    expect(sesudah?.anggotaAktif).not.toBe(true);
    expect(sesudah?.grupWhatsappGabung).toBe(false);
    void sesi;
  });

  it("tanpa denda eksplisit, pakai denda pelanggaran dari konfigurasi sistem", async () => {
    const t = convexTest(schema, modules);
    const admin = await buatAdmin(t, "admin-denda@pindai.test");
    await peminjam(t, "denda-bawaan@pindai.test", { anggota: true, grupWa: true });
    const target = await t.run(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      return users.find((row) => row.email === "denda-bawaan@pindai.test")!;
    });

    // Nilai bawaan konfigurasi (DEFAULT_CONFIG.dendaPelanggaranWa = Rp50.000).
    await admin.mutation(api.admin.catatPelanggaranWa, {
      userId: target._id,
      jenis: "blokir_admin",
    });

    const sesudah = await t.run((ctx) => ctx.db.get(target._id));
    expect(sesudah?.dendaPelanggaran).toBe(50_000);
  });

  it("denda eksplisit dari admin menimpa denda bawaan", async () => {
    const t = convexTest(schema, modules);
    const admin = await buatAdmin(t, "admin-denda2@pindai.test");
    await peminjam(t, "denda-eksplisit@pindai.test", { anggota: true, grupWa: true });
    const target = await t.run(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      return users.find((row) => row.email === "denda-eksplisit@pindai.test")!;
    });

    await admin.mutation(api.admin.catatPelanggaranWa, {
      userId: target._id,
      jenis: "keluar_grup",
      denda: 75_000,
    });

    const sesudah = await t.run((ctx) => ctx.db.get(target._id));
    expect(sesudah?.dendaPelanggaran).toBe(75_000);
  });

  it("nasabah blacklist ditolak saat mengajukan kredit barang", async () => {
    const t = convexTest(schema, modules);
    const admin = await buatAdmin(t, "admin-blacklist@pindai.test");
    const sesi = await peminjam(t, "blacklist-kb@pindai.test", {
      anggota: true,
      grupWa: true,
    });
    const target = await t.run(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      return users.find((row) => row.email === "blacklist-kb@pindai.test")!;
    });
    await admin.mutation(api.admin.catatPelanggaranWa, {
      userId: target._id,
      jenis: "keluar_grup",
    });

    await expect(
      sesi.mutation(api.kredit.ajukanKreditBarang, {
        namaBarang: "Kulkas dua pintu",
        kategori: "Elektronik",
        merchant: "Tokopedia",
        hargaBarang: 1_000_000,
        dpPersen: 20,
        tenorBulan: 3,
        marginPersenPerBulan: 3,
        namaLengkap: "Rani Peminjam",
        nik: "3201234567890003",
        nomorRekening: "1234567890",
        nomorWhatsApp: "628123456791",
        kunciIdempotensi: "kunci-blacklist-1",
      }),
    ).rejects.toThrow(/daftar hitam/i);
  });

  it("cabutBlacklist memulihkan hak pengajuan", async () => {
    const t = convexTest(schema, modules);
    const admin = await buatAdmin(t, "admin-cabut@pindai.test");
    const sesi = await peminjam(t, "dipulihkan@pindai.test", {
      anggota: true,
      grupWa: true,
    });
    const target = await t.run(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      return users.find((row) => row.email === "dipulihkan@pindai.test")!;
    });
    await admin.mutation(api.admin.catatPelanggaranWa, {
      userId: target._id,
      jenis: "blokir_admin",
      denda: 25_000,
    });
    await admin.mutation(api.admin.cabutBlacklist, {
      userId: target._id,
      alasan: "Nasabah sudah meminta maaf",
    });

    const sesudah = await t.run((ctx) => ctx.db.get(target._id));
    expect(sesudah?.blacklistAktif).not.toBe(true);
    // Denda yang sudah tercatat TIDAK dihapus saat blacklist dicabut.
    expect(sesudah?.dendaPelanggaran).toBe(25_000);
    void sesi;
  });
});
