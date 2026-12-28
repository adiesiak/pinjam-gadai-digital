/**
 * Uji sumber notifikasi untuk bilah notifikasi Android.
 *
 * Dua kelompok yang dibuktikan di sini:
 *  - Nasabah: pengajuan pinjaman (diajukan/disetujui), KYC yang sedang
 *    ditinjau, dan promo yang sedang berjalan — semuanya dengan `kategori`
 *    yang dipakai aplikasi memilih kanal.
 *  - Admin: antrean yang menunggu tindakan (`daftarAdmin`), isinya minimal
 *    (tanpa nama/email/nominal) dan hanya bisa dibaca akun berperan admin.
 *
 * Menjalankan: bunx vitest run src/convex/notifikasiAndroid.convex.test.ts
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { ADMIN_ROUTE } from "../lib/routes";
import schema from "./schema";
import {
  aktifkanTotpUntukSesi,
  buatPengguna,
  siapkanPengguna,
  simpanBerkasUji,
  type KonteksUji,
} from "./test.helpers";
import { modules } from "./test.setup";

const buatKontek = () => convexTest(schema, modules);

async function pinjaman(
  t: KonteksUji,
  userId: Id<"users">,
  overrides: Record<string, unknown>,
): Promise<Id<"loans">> {
  return await t.run((ctx) =>
    ctx.db.insert("loans", {
      userId,
      pokokPinjaman: 1_000_000,
      tujuan: "Modal usaha",
      namaLengkap: "RANI RAHASIA",
      namaBank: "BCA",
      nomorRekening: "1234567890",
      nomorWhatsApp: "628123456789",
      status: "diajukan",
      nomorReferensi: "PGD-ANDROID-1",
      tenorHari: 30,
      ...overrides,
    } as never),
  );
}

async function profilKyc(
  t: KonteksUji,
  userId: Id<"users">,
  overrides: Record<string, unknown>,
): Promise<Id<"kycProfil">> {
  const sekarang = Date.now();
  return await t.run((ctx) =>
    ctx.db.insert("kycProfil", {
      userId,
      status: "PENDING_REVIEW",
      namaLengkap: "RANI RAHASIA KYC",
      dibuatPada: sekarang,
      diperbaruiPada: sekarang,
      ...overrides,
    } as never),
  );
}

describe("notifikasi Android: sumber nasabah", () => {
  it("pengajuan yang diajukan dan disetujui punya kabar sendiri dengan kategori pengajuan", async () => {
    const t = buatKontek();
    const { sesi, userId } = await siapkanPengguna(t, "nasabah-ajuan", {
      email: "nasabah-ajuan@pindai.test",
      role: "peminjam",
    });
    const sekarang = Date.now();

    const loanDiajukan = await pinjaman(t, userId, {
      nomorReferensi: "PGD-DIAJUKAN",
      status: "diajukan",
    });
    const loanDisetujui = await pinjaman(t, userId, {
      nomorReferensi: "PGD-DISETUJUI",
      status: "disetujui",
      diputuskanPada: sekarang - 5_000,
    });
    const loanDisetujuiTanpaTanggal = await pinjaman(t, userId, {
      nomorReferensi: "PGD-DISETUJUI-LAMA",
      status: "disetujui",
    });
    // Baris warisan tanpa penanda waktu: tidak boleh melahirkan kabar.
    await pinjaman(t, userId, {
      nomorReferensi: "PGD-DITOLAK-LAMA",
      status: "ditolak",
    });
    await pinjaman(t, userId, {
      nomorReferensi: "PGD-BATAL-LAMA",
      status: "dibatalkan",
    });

    const barisDiajukan = await t.run((ctx) => ctx.db.get(loanDiajukan));
    const hasil = await sesi.query(api.notifikasi.daftar, {});
    const peta = new Map(hasil.item.map((it) => [it.kunci, it]));

    const diterima = peta.get(`pinjaman:${loanDiajukan}:diajukan`);
    expect(diterima).toBeDefined();
    expect(diterima?.judul).toBe("Pengajuan pinjaman Anda diterima");
    expect(diterima?.jenis).toBe("info");
    expect(diterima?.kategori).toBe("pengajuan");
    expect(diterima?.tautan).toBe("/dashboard?tab=pinjaman");
    // Waktu pengajuan = creation time baris (sama dengan yang dipakai antrean admin).
    expect(diterima?.waktu).toBe(barisDiajukan?._creationTime);

    const disetujui = peta.get(`pinjaman:${loanDisetujui}:disetujui`);
    expect(disetujui).toBeDefined();
    expect(disetujui?.judul).toBe("Pengajuan pinjaman disetujui");
    expect(disetujui?.jenis).toBe("sukses");
    expect(disetujui?.kategori).toBe("pengajuan");
    expect(disetujui?.waktu).toBe(sekarang - 5_000);
    expect(disetujui?.ringkasan).toContain("PGD-DISETUJUI");

    expect(peta.has(`pinjaman:${loanDisetujuiTanpaTanggal}:disetujui`)).toBe(false);
    expect(hasil.item.filter((it) => it.tautan === "/dashboard?tab=pinjaman").length).toBe(2);

    // Kunci baru bisa ditandai dibaca seperti notifikasi lain.
    const tandai = await sesi.mutation(api.notifikasi.tandaiDibaca, {
      kunci: `pinjaman:${loanDisetujui}:disetujui`,
    });
    expect(tandai).toEqual({ ok: true, sudahDibaca: false });
    const sesudah = await sesi.query(api.notifikasi.daftar, {});
    expect(
      sesudah.item.find((it) => it.kunci === `pinjaman:${loanDisetujui}:disetujui`)?.dibaca,
    ).toBe(true);
  });

  it("KYC PENDING_REVIEW menjadi kabar 'sedang ditinjau'; IN_PROGRESS dan baris tanpa diajukanPada tidak", async () => {
    const t = buatKontek();
    const { sesi, userId } = await siapkanPengguna(t, "nasabah-kyc-proses", {
      email: "nasabah-kyc-proses@pindai.test",
      role: "peminjam",
    });
    const sekarang = Date.now();
    const waktuKirim = sekarang - 60_000;

    const kycId = await profilKyc(t, userId, {
      status: "IN_PROGRESS",
      diajukanPada: undefined,
    });
    const sebelum = await sesi.query(api.notifikasi.daftar, {});
    expect(sebelum.item.filter((it) => it.kategori === "kyc")).toHaveLength(0);

    await t.run((ctx) =>
      ctx.db.patch(kycId, {
        status: "PENDING_REVIEW",
        diajukanPada: waktuKirim,
        diperbaruiPada: waktuKirim,
      } as never),
    );
    const sesudah = await sesi.query(api.notifikasi.daftar, {});
    const kabar = sesudah.item.find(
      (it) => it.kunci === `kycProses:${kycId}:${waktuKirim}`,
    );
    expect(kabar).toBeDefined();
    expect(kabar?.judul).toBe("Verifikasi identitas sedang ditinjau");
    expect(kabar?.jenis).toBe("info");
    expect(kabar?.kategori).toBe("kyc");
    expect(kabar?.waktu).toBe(waktuKirim);
    expect(kabar?.tautan).toBe("/dashboard?tab=kyc");

    // Saat berubah jadi keputusan, kabar "sedang ditinjau" hilang dan kabar
    // keputusan (dari riwayat) muncul.
    const riwayatId = await t.run(async (ctx) => {
      await ctx.db.patch(kycId, {
        status: "VERIFIED",
        diperbaruiPada: sekarang,
      } as never);
      return ctx.db.insert("kycRiwayat", {
        userId,
        dari: "PENDING_REVIEW",
        ke: "VERIFIED",
        aktor: "admin",
        aktorLabel: "petugas@pindai.test",
        alasan: "uji",
        waktu: sekarang,
      });
    });
    const akhir = await sesi.query(api.notifikasi.daftar, {});
    expect(akhir.item.some((it) => it.kunci === `kycProses:${kycId}:${waktuKirim}`)).toBe(false);
    expect(akhir.item.find((it) => it.kunci === `kyc:${riwayatId}`)?.kategori).toBe("kyc");

    // Profil PENDING_REVIEW warisan tanpa `diajukanPada` tidak dikarang tanggalnya.
    const lain = await buatPengguna(t, "nasabah-kyc-lama", {
      email: "nasabah-kyc-lama@pindai.test",
      role: "peminjam",
    });
    await profilKyc(t, lain.userId, { status: "PENDING_REVIEW", diajukanPada: undefined });
    const hasilLain = await lain.sesi.query(api.notifikasi.daftar, {});
    expect(hasilLain.item.filter((it) => it.kategori === "kyc")).toHaveLength(0);
  });

  it("promo yang sedang berjalan dikabarkan; terjadwal, berakhir, nonaktif, dan internal tidak", async () => {
    const t = buatKontek();
    const { sesi } = await siapkanPengguna(t, "nasabah-promo", {
      email: "nasabah-promo@pindai.test",
      role: "peminjam",
    });
    const sekarang = Date.now();
    const besok = sekarang + 86_400_000;

    const promoIds = await t.run(async (ctx) => {
      const dasarBunga = {
        nama: "Promo Uji",
        persenBunga: 12,
        tenor: [7, 14],
        dibuatPada: sekarang,
        diperbaruiPada: sekarang,
        diperbaruiOleh: "uji",
      };
      const berjalan = await ctx.db.insert("promoBunga", {
        ...dasarBunga,
        mulai: sekarang - 60_000,
        selesai: besok,
        aktif: true,
      });
      const terjadwal = await ctx.db.insert("promoBunga", {
        ...dasarBunga,
        nama: "Promo Terjadwal",
        mulai: besok,
        selesai: besok + 86_400_000,
        aktif: true,
      });
      const berakhir = await ctx.db.insert("promoBunga", {
        ...dasarBunga,
        nama: "Promo Berakhir",
        mulai: sekarang - 3 * 86_400_000,
        selesai: sekarang - 86_400_000,
        aktif: true,
      });
      const nonaktif = await ctx.db.insert("promoBunga", {
        ...dasarBunga,
        nama: "Promo Nonaktif",
        mulai: sekarang - 60_000,
        selesai: besok,
        aktif: false,
      });
      const promoPinjamanBerjalan = await ctx.db.insert("promoPinjaman", {
        badge: "Cair cepat",
        judul: "Promo Cair Cepat",
        deskripsi: "Bunga lebih ringan untuk pengajuan minggu ini.",
        mulai: sekarang - 60_000,
        selesai: besok,
        penempatan: ["dashboard"],
        aktif: true,
        dibuatPada: sekarang,
        diperbaruiPada: sekarang,
        diperbaruiOleh: "uji",
      });
      const promoPinjamanInternal = await ctx.db.insert("promoPinjaman", {
        badge: "",
        judul: "Materi internal",
        deskripsi: "Hanya untuk halaman admin.",
        mulai: sekarang - 60_000,
        selesai: besok,
        penempatan: ["promo"],
        aktif: true,
        dibuatPada: sekarang,
        diperbaruiPada: sekarang,
        diperbaruiOleh: "uji",
      });
      return {
        berjalan,
        terjadwal,
        berakhir,
        nonaktif,
        promoPinjamanBerjalan,
        promoPinjamanInternal,
      };
    });

    const hasil = await sesi.query(api.notifikasi.daftar, {});
    const promo = hasil.item.filter((it) => it.kategori === "promo");
    const kunci = promo.map((it) => it.kunci);

    expect(kunci).toContain(`promoBunga:${promoIds.berjalan}`);
    expect(kunci).toContain(`promoPinjaman:${promoIds.promoPinjamanBerjalan}`);
    expect(kunci).not.toContain(`promoBunga:${promoIds.terjadwal}`);
    expect(kunci).not.toContain(`promoBunga:${promoIds.berakhir}`);
    expect(kunci).not.toContain(`promoBunga:${promoIds.nonaktif}`);
    expect(kunci).not.toContain(`promoPinjaman:${promoIds.promoPinjamanInternal}`);

    for (const it of promo) {
      expect(it.tautan).toBe("/dashboard?tab=form");
      expect(it.jenis).toBe("info");
      expect(it.waktu).toBe(sekarang - 60_000);
    }
    const bunga = promo.find((it) => it.kunci === `promoBunga:${promoIds.berjalan}`);
    expect(bunga?.judul).toBe("Promo bunga sedang berjalan");
    expect(bunga?.ringkasan).toContain("Promo Uji");
    expect(bunga?.ringkasan).toContain("bunga 12%");
    expect(bunga?.ringkasan).toContain("7/14");
    const teks = promo.find((it) => it.kunci === `promoPinjaman:${promoIds.promoPinjamanBerjalan}`);
    expect(teks?.judul).toBe("Promo Cair Cepat");
    expect(teks?.ringkasan).toContain("Bunga lebih ringan");
  });

  it("sumber lama tetap punya kategori yang benar", async () => {
    const t = buatKontek();
    const { sesi, userId } = await siapkanPengguna(t, "nasabah-kategori", {
      email: "nasabah-kategori@pindai.test",
      role: "peminjam",
    });
    const sekarang = Date.now();
    await pinjaman(t, userId, {
      status: "didanai",
      didanaiPada: sekarang - 2_000,
      nomorReferensi: "PGD-KATEGORI",
    });
    await t.run(async (ctx) => {
      await ctx.db.insert("pengumuman", {
        slot: "global",
        teks: "Pengumuman uji kategori.",
        aktif: true,
        diperbaruiPada: sekarang - 1_000,
      });
    });

    const hasil = await sesi.query(api.notifikasi.daftar, {});
    const pinjamanItem = hasil.item.find((it) => it.kunci.startsWith("pinjaman:"));
    const pengumuman = hasil.item.find((it) => it.kunci.startsWith("pengumuman:"));
    expect(pinjamanItem?.kategori).toBe("pengajuan");
    expect(pengumuman?.kategori).toBe("umum");
    for (const it of hasil.item) {
      expect(it.kategori).toBeTruthy();
    }
  });
});

describe("notifikasi Android: antrean admin", () => {
  it("admin menerima antrean yang menunggu tindakan tanpa nama, email, atau nominal", async () => {
    const t = buatKontek();
    const admin = await siapkanPengguna(t, "admin-notif-android", {
      email: "admin-notif-android@pindai.test",
      role: "admin",
    });
    const nasabah = await siapkanPengguna(t, "nasabah-antrean", {
      email: "nasabah-antrean@pindai.test",
      role: "peminjam",
    });
    const sekarang = Date.now();
    const buktiId = await simpanBerkasUji(t, "bukti transfer uji");

    const ids = await t.run(async (ctx) => {
      const loanBaru = await ctx.db.insert("loans", {
        userId: nasabah.userId,
        pokokPinjaman: 7_770_000,
        pokokDiajukan: 7_770_000,
        tujuan: "Modal usaha",
        namaLengkap: "RAHASIA NAMA",
        namaBank: "BCA",
        nomorRekening: "1234567890",
        nomorWhatsApp: "628123456789",
        status: "diajukan",
        nomorReferensi: "PGD-ADM-1",
        tenorHari: 30,
      });
      const loanSiap = await ctx.db.insert("loans", {
        userId: nasabah.userId,
        pokokPinjaman: 2_000_000,
        tujuan: "Modal usaha",
        namaLengkap: "RAHASIA NAMA",
        namaBank: "BCA",
        nomorRekening: "1234567890",
        nomorWhatsApp: "628123456789",
        status: "disetujui",
        nomorReferensi: "PGD-ADM-2",
        tenorHari: 30,
        diputuskanPada: sekarang - 4_000,
      });
      const loanSelesai = await ctx.db.insert("loans", {
        userId: nasabah.userId,
        pokokPinjaman: 1_000_000,
        tujuan: "Modal usaha",
        namaLengkap: "RAHASIA NAMA",
        namaBank: "BCA",
        nomorRekening: "1234567890",
        nomorWhatsApp: "628123456789",
        status: "didanai",
        nomorReferensi: "PGD-ADM-3",
        tenorHari: 30,
        didanaiPada: sekarang - 9_000,
      });
      const gadaiBaru = await ctx.db.insert("pawns", {
        userId: nasabah.userId,
        deskripsiBarang: "Kalung emas",
        kategori: "Emas",
        alamatPenilaian: "Jl. Contoh No. 1",
        namaLengkap: "RAHASIA GADAI",
        nomorRekening: "1234567890",
        status: "diajukan",
        nomorReferensi: "PGD-GADAI-1",
      });
      const gadaiLama = await ctx.db.insert("pawns", {
        userId: nasabah.userId,
        deskripsiBarang: "Motor",
        kategori: "Kendaraan",
        alamatPenilaian: "Jl. Contoh No. 2",
        namaLengkap: "RAHASIA GADAI",
        nomorRekening: "1234567890",
        status: "lunas_dilepas",
        nomorReferensi: "PGD-GADAI-2",
      });
      const kreditBaru = await ctx.db.insert("kreditBarang", {
        userId: nasabah.userId,
        nomorReferensi: "KRD-ADM-1",
        namaBarang: "Laptop",
        kategori: "Elektronik",
        merchant: "Toko Uji",
        hargaBarang: 6_000_000,
        dpPersen: 20,
        tenorBulan: 6,
        marginPersenPerBulan: 3,
        status: "diajukan",
        namaLengkap: "RAHASIA KREDIT",
        nik: "3201234567890003",
        nomorRekening: "1234567890",
        nomorWhatsApp: "628123456789",
      });
      const syariahBaru = await ctx.db.insert("pengajuanSyariah", {
        userId: nasabah.userId,
        nomorReferensi: "SYR-ADM-1",
        jenis: "murabahah",
        status: "diajukan",
        namaPeminjam: "RAHASIA SYARIAH",
        pokok: 3_000_000,
        tenorHari: 30,
        tujuan: "Beli barang",
        marginTotal: 300_000,
        totalKewajiban: 3_300_000,
        nisbahPendana: 70,
        nisbahPlatform: 30,
        dibuatPada: sekarang - 3_000,
      });
      const kycPending = await ctx.db.insert("kycProfil", {
        userId: nasabah.userId,
        status: "PENDING_REVIEW",
        namaLengkap: "RAHASIA KYC",
        dibuatPada: sekarang - 8_000,
        diperbaruiPada: sekarang - 8_000,
        diajukanPada: sekarang - 8_000,
      });
      const kycTerbit = await ctx.db.insert("kycProfil", {
        userId: admin.userId,
        status: "VERIFIED",
        namaLengkap: "RAHASIA ADMIN",
        dibuatPada: sekarang - 8_000,
        diperbaruiPada: sekarang - 8_000,
      });
      const setoran = await ctx.db.insert("deposits", {
        danaId: nasabah.userId,
        jumlah: 8_880_000,
        referensiTransfer: "TRF-ADM-1",
        status: "menunggu_verifikasi",
        nomorReferensi: "DEP-ADM-1",
      });
      const setoranDitolak = await ctx.db.insert("deposits", {
        danaId: nasabah.userId,
        jumlah: 1_000_000,
        referensiTransfer: "TRF-ADM-2",
        status: "menunggu_verifikasi",
        statusPencocokan: "ditolak",
        nomorReferensi: "DEP-ADM-2",
      });
      const penarikan = await ctx.db.insert("withdrawals", {
        danaId: nasabah.userId,
        jumlah: 900_000,
        namaBank: "BCA",
        nomorRekening: "1234567890",
        status: "menunggu_proses",
        nomorReferensi: "WD-ADM-1",
      });
      const bukti = await ctx.db.insert("manualPaymentReceipts", {
        userId: nasabah.userId,
        jenis: "pinjaman",
        jumlah: 500_000,
        metodePembayaran: "transfer",
        tanggalTransfer: sekarang - 1_000,
        referensiTransfer: "TRF-BUKTI-1",
        buktiPembayaranId: buktiId,
        status: "menunggu_pencocokan",
        nomorReferensi: "BUKTI-ADM-1",
      });
      const pengaduan = await ctx.db.insert("pengaduanNasabah", {
        userId: nasabah.userId,
        nomorReferensi: "ADU-ADM-1",
        kanal: "aplikasi",
        kategori: "salah_tagih",
        isi: "Nominal berbeda.",
        status: "baru",
        dibuatPada: sekarang - 6_000,
        diperbaruiPada: sekarang - 6_000,
      });
      return {
        loanBaru,
        loanSiap,
        loanSelesai,
        gadaiBaru,
        gadaiLama,
        kreditBaru,
        syariahBaru,
        kycPending,
        kycTerbit,
        setoran,
        setoranDitolak,
        penarikan,
        bukti,
        pengaduan,
      };
    });

    const hasil = await admin.sesi.query(api.notifikasi.daftarAdmin, {});
    const peta = new Map(hasil.item.map((it) => [it.kunci, it]));

    expect(peta.has(`admin:pinjaman:${ids.loanBaru}`)).toBe(true);
    expect(peta.has(`admin:pinjaman:${ids.loanSiap}`)).toBe(true);
    expect(peta.get(`admin:pinjaman:${ids.loanSiap}`)?.judul).toBe(
      "Pinjaman disetujui menunggu pencairan",
    );
    expect(peta.has(`admin:pinjaman:${ids.loanSelesai}`)).toBe(false);
    expect(peta.has(`admin:gadai:${ids.gadaiBaru}`)).toBe(true);
    expect(peta.has(`admin:gadai:${ids.gadaiLama}`)).toBe(false);
    expect(peta.has(`admin:kredit:${ids.kreditBaru}`)).toBe(true);
    expect(peta.has(`admin:syariah:${ids.syariahBaru}`)).toBe(true);
    expect(peta.get(`admin:kyc:${ids.kycPending}`)?.waktu).toBe(sekarang - 8_000);
    expect(peta.has(`admin:kyc:${ids.kycTerbit}`)).toBe(false);
    expect(peta.has(`admin:setoran:${ids.setoran}`)).toBe(true);
    expect(peta.has(`admin:setoran:${ids.setoranDitolak}`)).toBe(false);
    expect(peta.has(`admin:penarikan:${ids.penarikan}`)).toBe(true);
    expect(peta.has(`admin:bukti:${ids.bukti}`)).toBe(true);
    expect(peta.has(`admin:pengaduan:${ids.pengaduan}`)).toBe(true);

    // Isi minimal: tanpa nama, email, atau nominal — aman tampil di layar kunci.
    for (const it of hasil.item) {
      expect(it.kategori).toBe("admin");
      expect(it.dibaca).toBe(false);
      expect(it.tautan.startsWith(ADMIN_ROUTE)).toBe(true);
      expect(it.ringkasan).not.toContain("RAHASIA");
      expect(it.ringkasan).not.toContain("@pindai.test");
      expect(it.ringkasan).not.toContain("7.770.000");
      expect(it.ringkasan).not.toContain("8.880.000");
      expect(it.ringkasan).not.toContain("1234567890");
    }
    expect(hasil.belumDibaca).toBe(hasil.item.length);
    // Terbaru lebih dulu.
    for (let i = 1; i < hasil.item.length; i += 1) {
      expect(hasil.item[i - 1].waktu).toBeGreaterThanOrEqual(hasil.item[i].waktu);
    }

    // Admin menandai satu antrean dibaca: keadaan baca dipakai bersama oleh
    // lonceng web, bilah Android, dan tombol "tandai semua dibaca".
    const kunciKyc = `admin:kyc:${ids.kycPending}`;
    const tandaiKyc = await admin.sesi.mutation(api.notifikasi.tandaiDibaca, {
      kunci: kunciKyc,
    });
    expect(tandaiKyc).toEqual({ ok: true, sudahDibaca: false });
    const sesudahBaca = await admin.sesi.query(api.notifikasi.daftarAdmin, {});
    expect(sesudahBaca.item.find((it) => it.kunci === kunciKyc)?.dibaca).toBe(true);
    expect(sesudahBaca.belumDibaca).toBe(hasil.item.length - 1);

    // "Tandai semua" admin ikut menutup antrean yang belum dibaca.
    const semua = await admin.sesi.mutation(api.notifikasi.tandaiSemuaDibaca, {});
    expect(semua).toEqual({ ok: true, ditandai: hasil.item.length - 1 });
    const sesudahSemua = await admin.sesi.query(api.notifikasi.daftarAdmin, {});
    expect(sesudahSemua.belumDibaca).toBe(0);
    expect(sesudahSemua.item.every((it) => it.dibaca)).toBe(true);

    // Antrean admin tidak bocor ke pusat notifikasi pribadi.
    const pribadi = await admin.sesi.query(api.notifikasi.daftar, {});
    expect(pribadi.item.filter((it) => it.kategori === "admin")).toHaveLength(0);

    // Admin yang belum mengaktifkan TOTP ditolak: antrean admin setingkat
    // panel admin web dan berada di balik TOTP.
    const adminTanpaTotp = await buatPengguna(t, "admin-tanpa-totp", {
      email: "admin-tanpa-totp@pindai.test",
      role: "admin",
    });
    await expect(adminTanpaTotp.sesi.query(api.notifikasi.daftarAdmin, {})).rejects.toThrow(
      /TOTP/,
    );
    // Admin yang sudah mengaktifkan TOTP tetapi belum memverifikasi SESI ini
    // juga ditolak — TOTP terikat pada sesi Auth, bukan sekadar peran.
    const adminSesiLain = await buatPengguna(t, "admin-sesi-lain", {
      email: "admin-sesi-lain@pindai.test",
      role: "admin",
    });
    await aktifkanTotpUntukSesi(t, adminSesiLain.userId, "sesi-admin-lain" as never);
    await expect(
      adminSesiLain.sesi.query(api.notifikasi.daftarAdmin, {}),
    ).rejects.toThrow(/Verifikasi TOTP diperlukan/);

    // Mark-read kunci antrean juga menuntut TOTP: sesi admin tanpa TOTP tidak
    // mendapat oracle keberadaan kunci dan tidak bisa menandai antrean dibaca.
    await expect(
      adminSesiLain.sesi.mutation(api.notifikasi.tandaiDibaca, {
        kunci: `admin:kyc:${ids.kycPending}`,
      }),
    ).rejects.toThrow(/tidak ditemukan/);
    const semuaTanpaTotp = await adminSesiLain.sesi.mutation(
      api.notifikasi.tandaiSemuaDibaca,
      {},
    );
    expect(semuaTanpaTotp).toEqual({ ok: true, ditandai: 0 });
  });

  it("non-admin, tamu, dan sesi tanpa identitas ditolak", async () => {
    const t = buatKontek();
    const nasabah = await siapkanPengguna(t, "bukan-admin", {
      email: "bukan-admin@pindai.test",
      role: "peminjam",
    });
    await expect(nasabah.sesi.query(api.notifikasi.daftarAdmin, {})).rejects.toThrow(
      /Akses khusus Super Admin/,
    );
    await expect(t.query(api.notifikasi.daftarAdmin, {})).rejects.toThrow(
      /Harus masuk terlebih dahulu/,
    );
    // Kunci antrean admin tidak boleh bisa ditandai oleh non-admin.
    await expect(
      nasabah.sesi.mutation(api.notifikasi.tandaiDibaca, {
        kunci: "admin:kyc:tidak-ada",
      }),
    ).rejects.toThrow(/tidak ditemukan/);
  });
});
