/**
 * Uji posisi deposito pendana (`alokasiDana.depositoSaya`) dan proyeksi imbal
 * di riwayat setoran (`alokasiDana.myDeposits`).
 *
 * Kenapa tes ini ada: kartu "Dana tersalurkan (pinjaman + gadai)" hanya
 * menghitung pinjaman/gadai, jadi setoran ber-tenor Rp2.000.000 milik CAROLA
 * tampak sebagai Rp0 di ruang pendana. Panel "Deposito & proyeksi imbal"
 * membaca angka dari sini; tes menjaga agar:
 *   - pokok berjalan adalah pokok yang sudah dikreditkan dan belum jatuh tempo;
 *   - proyeksi imbal memakai mesin deposito (2 juta tenor 1 bulan -> Rp470.000);
 *   - setoran yang menunggu verifikasi / warisan tanpa tenor / sudah lewat
 *     tenor tidak dihitung sebagai pokok berjalan;
 *   - query hanya boleh dibaca pemilik akun penyedia dana.
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { siapkanPengguna } from "./test.helpers";
import { awalHariWIB } from "../lib/waktu";

const SEHARI = 24 * 60 * 60 * 1000;

function dasar(overrides: Record<string, unknown> = {}) {
  return {
    jumlah: 2_000_000,
    metodePembayaran: "transfer" as const,
    tanggalTransfer: Date.now() - 60_000,
    referensiMutasi: "MUTASI-BNI-20261226",
    tenorBulan: 1 as const,
    caraCairKeuntungan: "akhir" as const,
    ...overrides,
  };
}

describe("depositoSaya — panel Deposito & proyeksi imbal", () => {
  it("setoran Rp2.000.000 tenor 1 bulan: pokok berjalan Rp2.000.000, proyeksi imbal Rp470.000", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Deposito", {
      email: "admin-deposito@pindai.test",
      role: "admin",
    });
    const dana = await siapkanPengguna(t, "CAROLA", {
      email: "carola-deposito@pindai.test",
      role: "dana",
    });

    const setoran = await admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
      danaId: dana.userId,
      ...dasar(),
    });
    const tersimpan = await t.run((ctx) => ctx.db.get(setoran.depositId));

    const hasil = await dana.sesi.query(api.alokasiDana.depositoSaya, {});
    expect(hasil.baris).toHaveLength(1);
    const baris = hasil.baris[0];
    expect(baris.nomorReferensi).toBe(setoran.nomorReferensi);
    expect(baris.jumlah).toBe(2_000_000);
    expect(baris.tenorBulan).toBe(1);
    expect(baris.tarifPersenPerSiklus).toBe(23.5);
    expect(baris.caraCairKeuntungan).toBe("akhir");
    expect(baris.tahap).toBe("berjalan");
    expect(baris.berjalan).toBe(true);
    expect(baris.adalahDeposito).toBe(true);
    expect(baris.proyeksiImbal).toBe(470_000);
    expect(baris.imbalDibayarkan).toBe(0);
    expect(baris.sisaImbal).toBe(470_000);
    expect(baris.sisaHari).toBeGreaterThanOrEqual(29);
    expect(baris.sisaHari).toBeLessThanOrEqual(30);
    expect(baris.jatuhTempo).toBe(tersimpan?.jatuhTempo);

    expect(hasil.ringkasan.jumlahAktif).toBe(1);
    expect(hasil.ringkasan.pokokBerjalan).toBe(2_000_000);
    expect(hasil.ringkasan.proyeksiImbal).toBe(470_000);
    expect(hasil.ringkasan.totalProyeksiImbal).toBe(470_000);
    expect(hasil.ringkasan.totalDiterima).toBe(2_470_000);
    expect(hasil.ringkasan.imbalDibayarkan).toBe(0);
    expect(hasil.ringkasan.jatuhTempoTerdekat).toBe(baris.jatuhTempo);
    // Uang masuk dari pendana: setoran terverifikasi ini sudah dihitung.
    expect(hasil.ringkasan.totalUangMasuk).toBe(2_000_000);
    expect(hasil.ringkasan.totalUangMasukDeposito).toBe(2_000_000);
    expect(hasil.ringkasan.jumlahUangMasuk).toBe(1);
    expect(hasil.ringkasan.setoranMenunggu).toBe(0);
    expect(hasil.ringkasan.nominalMenunggu).toBe(0);
    expect(baris.tanggalAlokasi).toBeNull();
    expect(baris.mulaiPada).toBe(tersimpan?.dikreditkanPada);

    // Riwayat setoran memuat field proyeksi yang sama untuk ditampilkan di
    // daftar riwayat ruang pendana.
    const riwayat = await dana.sesi.query(api.alokasiDana.myDeposits, {});
    expect(riwayat).toHaveLength(1);
    expect(riwayat[0]).toMatchObject({
      nomorReferensi: setoran.nomorReferensi,
      adalahDeposito: true,
      tahap: "berjalan",
      berjalan: true,
      proyeksiImbal: 470_000,
      sisaImbal: 470_000,
    });
  });

  it("setoran menunggu verifikasi dan setoran lama tanpa tenor tidak dihitung sebagai pokok berjalan", async () => {
    const t = convexTest(schema, modules);
    const dana = await siapkanPengguna(t, "Pendana Belum Aktif", {
      email: "belum-aktif@pindai.test",
      role: "dana",
    });
    const sekarang = Date.now();

    await t.run(async (ctx) => {
      await ctx.db.insert("deposits", {
        danaId: dana.userId,
        jumlah: 1_500_000,
        referensiTransfer: "REF-PENDING",
        status: "menunggu_verifikasi",
        metodePembayaran: "transfer",
        tanggalTransfer: sekarang,
        nomorReferensi: "DEP-MENUNGGU",
        tenorBulan: 3,
        caraCairKeuntungan: "bulanan",
        keuntunganDibayarkan: 0,
        tarifPersenPerSiklus: 24,
      });
      await ctx.db.insert("deposits", {
        danaId: dana.userId,
        jumlah: 5_000_000,
        referensiTransfer: "REF-LAMA",
        status: "terverifikasi",
        metodePembayaran: "transfer",
        tanggalTransfer: sekarang - 1_000,
        nomorReferensi: "DEP-LAMA",
        statusPencocokan: "dicocokkan",
        dikreditkanPada: sekarang - 1_000,
      });
    });

    const hasil = await dana.sesi.query(api.alokasiDana.depositoSaya, {});
    // Hanya baris ber-tenor yang masuk daftar deposito; setoran lama tanpa
    // tenor tetap tampil di riwayat myDeposits tetapi bukan deposito.
    expect(hasil.baris.map((b) => b.nomorReferensi)).toEqual(["DEP-MENUNGGU"]);
    expect(hasil.baris[0].tahap).toBe("menunggu");
    expect(hasil.baris[0].berjalan).toBe(false);
    expect(hasil.ringkasan.jumlahAktif).toBe(0);
    expect(hasil.ringkasan.pokokBerjalan).toBe(0);
    expect(hasil.ringkasan.proyeksiImbal).toBe(0);
    expect(hasil.ringkasan.totalDiterima).toBe(0);
    expect(hasil.ringkasan.jatuhTempoTerdekat).toBeNull();
    // Uang masuk hanya menghitung setoran TERVERIFIKASI: setoran lama
    // Rp5.000.000 ikut, setoran yang masih menunggu tidak.
    expect(hasil.ringkasan.totalUangMasuk).toBe(5_000_000);
    expect(hasil.ringkasan.totalUangMasukDeposito).toBe(0);
    expect(hasil.ringkasan.jumlahUangMasuk).toBe(1);
    expect(hasil.ringkasan.setoranMenunggu).toBe(1);
    expect(hasil.ringkasan.nominalMenunggu).toBe(1_500_000);

    const riwayat = await dana.sesi.query(api.alokasiDana.myDeposits, {});
    const lama = riwayat.find((r) => r.nomorReferensi === "DEP-LAMA");
    expect(lama?.adalahDeposito).toBe(false);
    expect(lama?.tahap).toBeNull();
    expect(lama?.proyeksiImbal).toBe(0);
  });

  it("deposito yang sudah lewat jatuh tempo tetap tampil sebagai selesai tetapi tidak dihitung berjalan", async () => {
    const t = convexTest(schema, modules);
    const dana = await siapkanPengguna(t, "Pendana Selesai", {
      email: "selesai@pindai.test",
      role: "dana",
    });
    const sekarang = Date.now();

    await t.run(async (ctx) => {
      await ctx.db.insert("deposits", {
        danaId: dana.userId,
        jumlah: 2_000_000,
        referensiTransfer: "REF-SELESAI",
        status: "terverifikasi",
        metodePembayaran: "transfer",
        tanggalTransfer: sekarang - 40 * SEHARI,
        nomorReferensi: "DEP-SELESAI",
        statusPencocokan: "dicocokkan",
        dikreditkanPada: sekarang - 40 * SEHARI,
        tenorBulan: 1,
        caraCairKeuntungan: "akhir",
        keuntunganDibayarkan: 470_000,
        tarifPersenPerSiklus: 23.5,
      });
    });

    const hasil = await dana.sesi.query(api.alokasiDana.depositoSaya, {});
    expect(hasil.baris).toHaveLength(1);
    expect(hasil.baris[0].nomorReferensi).toBe("DEP-SELESAI");
    expect(hasil.baris[0].tahap).toBe("selesai");
    expect(hasil.baris[0].berjalan).toBe(false);
    expect(hasil.baris[0].sisaHari).toBe(0);
    expect(hasil.ringkasan.jumlahAktif).toBe(0);
    expect(hasil.ringkasan.pokokBerjalan).toBe(0);
    expect(hasil.ringkasan.proyeksiImbal).toBe(0);
    expect(hasil.ringkasan.imbalDibayarkan).toBe(470_000);
  });

  it("hanya pemilik akun penyedia dana yang dapat membaca posisi deposito", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Tanpa Deposito", {
      email: "admin-tanpa-deposit@pindai.test",
      role: "admin",
    });
    const peminjam = await siapkanPengguna(t, "Peminjam Tanpa Deposito", {
      email: "peminjam-tanpa-deposit@pindai.test",
      role: "peminjam",
    });

    await expect(
      admin.sesi.query(api.alokasiDana.depositoSaya, {}),
    ).rejects.toThrow(/penyedia dana/i);
    await expect(
      peminjam.sesi.query(api.alokasiDana.depositoSaya, {}),
    ).rejects.toThrow(/penyedia dana/i);
  });

  it("admin dapat memindahkan hari alokasi; jatuh tempo dan jadwal imbal mengikuti tanggal baru", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Alokasi Dep", {
      email: "admin-alokasi-dep@pindai.test",
      role: "admin",
    });
    const dana = await siapkanPengguna(t, "Pendana Alokasi Dep", {
      email: "dana-alokasi-dep@pindai.test",
      role: "dana",
    });
    const setoran = await admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
      danaId: dana.userId,
      ...dasar({ referensiMutasi: "MUTASI-ATUR-001" }),
    });
    const awal = await dana.sesi.query(api.alokasiDana.depositoSaya, {});
    const jatuhTempoAwal = awal.baris[0].jatuhTempo ?? 0;

    // Geser hari alokasi 4 hari ke belakang.
    const hariBaru = awalHariWIB(Date.now() - 4 * SEHARI);
    const hasil = await admin.sesi.mutation(api.depositoAdmin.aturHariAlokasi, {
      depositId: setoran.depositId,
      tanggalAlokasi: hariBaru,
    });
    expect(hasil.ok).toBe(true);
    expect(hasil.jatuhTempo).toBe(hariBaru + 30 * SEHARI);
    expect(hasil.jatuhTempo).toBeLessThan(jatuhTempoAwal);

    const sesudah = await dana.sesi.query(api.alokasiDana.depositoSaya, {});
    expect(sesudah.baris[0].mulaiPada).toBe(hariBaru);
    expect(sesudah.baris[0].tanggalAlokasi).toBe(hariBaru);
    expect(sesudah.baris[0].jatuhTempo).toBe(hariBaru + 30 * SEHARI);
    expect(sesudah.baris[0].sisaHari).toBeLessThanOrEqual(26);
    // Pokok tetap berjalan; proyeksi imbal tidak berubah karena tarif tetap.
    expect(sesudah.ringkasan.pokokBerjalan).toBe(2_000_000);
    expect(sesudah.ringkasan.proyeksiImbal).toBe(470_000);

    const riwayat = await dana.sesi.query(api.alokasiDana.myDeposits, {});
    expect(riwayat[0].tanggalAlokasi).toBe(hariBaru);
    expect(riwayat[0].mulaiPada).toBe(hariBaru);
    expect(riwayat[0].jatuhTempo).toBe(hariBaru + 30 * SEHARI);

    const audit = await t.run(async (ctx) => {
      const rows = await ctx.db.query("auditLog").collect();
      return rows.find((r) => r.aksi === "deposit_hari_alokasi_diubah");
    });
    expect(audit?.target).toBe(setoran.nomorReferensi);
    expect(audit?.aktorUserId).toBe(admin.userId);
  });

  it("hari alokasi ditolak untuk setoran non-deposito, yang belum terverifikasi, atau yang sudah dibayar imbalnya", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Tolak Alokasi", {
      email: "admin-tolak-alokasi@pindai.test",
      role: "admin",
    });
    const dana = await siapkanPengguna(t, "Pendana Tolak Alokasi", {
      email: "dana-tolak-alokasi@pindai.test",
      role: "dana",
    });
    const sekarang = Date.now();
    const hari = awalHariWIB(sekarang - SEHARI);
    const ids = await t.run(async (ctx) => {
      const tanpaTenor = await ctx.db.insert("deposits", {
        danaId: dana.userId,
        jumlah: 1_000_000,
        referensiTransfer: "REF-NON",
        status: "terverifikasi",
        metodePembayaran: "transfer",
        tanggalTransfer: sekarang - SEHARI,
        nomorReferensi: "DEP-NON",
        statusPencocokan: "dicocokkan",
        dikreditkanPada: sekarang - SEHARI,
      });
      const menunggu = await ctx.db.insert("deposits", {
        danaId: dana.userId,
        jumlah: 1_000_000,
        referensiTransfer: "REF-TUNGGU",
        status: "menunggu_verifikasi",
        metodePembayaran: "transfer",
        tanggalTransfer: sekarang - SEHARI,
        nomorReferensi: "DEP-TUNGGU",
        tenorBulan: 1,
        caraCairKeuntungan: "akhir",
        keuntunganDibayarkan: 0,
        tarifPersenPerSiklus: 23.5,
      });
      const sudahDibayar = await ctx.db.insert("deposits", {
        danaId: dana.userId,
        jumlah: 1_000_000,
        referensiTransfer: "REF-BAYAR",
        status: "terverifikasi",
        metodePembayaran: "transfer",
        tanggalTransfer: sekarang - 40 * SEHARI,
        nomorReferensi: "DEP-BAYAR",
        statusPencocokan: "dicocokkan",
        dikreditkanPada: sekarang - 40 * SEHARI,
        tenorBulan: 1,
        caraCairKeuntungan: "akhir",
        keuntunganDibayarkan: 235_000,
        tarifPersenPerSiklus: 23.5,
      });
      return { tanpaTenor, menunggu, sudahDibayar };
    });

    await expect(
      admin.sesi.mutation(api.depositoAdmin.aturHariAlokasi, {
        depositId: ids.tanpaTenor,
        tanggalAlokasi: hari,
      }),
    ).rejects.toThrow(/bukan deposito ber-tenor/i);
    await expect(
      admin.sesi.mutation(api.depositoAdmin.aturHariAlokasi, {
        depositId: ids.menunggu,
        tanggalAlokasi: hari,
      }),
    ).rejects.toThrow(/sudah terverifikasi/i);
    await expect(
      admin.sesi.mutation(api.depositoAdmin.aturHariAlokasi, {
        depositId: ids.sudahDibayar,
        tanggalAlokasi: hari,
      }),
    ).rejects.toThrow(/sudah dibayarkan/i);

    // Non-admin tidak bisa memindahkan hari alokasi.
    const setoran = await admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
      danaId: dana.userId,
      ...dasar({ referensiMutasi: "MUTASI-ATUR-002" }),
    });
      await expect(
        dana.sesi.mutation(api.depositoAdmin.aturHariAlokasi, {
          depositId: setoran.depositId,
          tanggalAlokasi: hari,
        }),
      ).rejects.toThrow(/Super Admin/i);
    });

    it("aturHariAlokasi mengembalikan dampak siklus yang langsung tertunggak saat hari dimundurkan", async () => {
      const t = convexTest(schema, modules);
      const admin = await siapkanPengguna(t, "Admin Dampak Alokasi", {
        email: "admin-dampak-alokasi@pindai.test",
        role: "admin",
      });
      const dana = await siapkanPengguna(t, "Pendana Dampak Alokasi", {
        email: "dana-dampak-alokasi@pindai.test",
        role: "dana",
      });
      const setoran = await admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
        danaId: dana.userId,
        ...dasar({ referensiMutasi: "MUTASI-DAMPAK-001" }),
      });

      // Mundurkan 40 hari: melewati satu tanggal siklus (tanggal 30), jadi satu
      // siklus menjadi hak pendana dan akan dibayar cron berikutnya.
      const hariLalu = awalHariWIB(Date.now() - 40 * SEHARI);
      const hasil = await admin.sesi.mutation(api.depositoAdmin.aturHariAlokasi, {
        depositId: setoran.depositId,
        tanggalAlokasi: hariLalu,
      });
      expect(hasil.ok).toBe(true);
      expect(hasil.jatuhTempo).toBe(hariLalu + 30 * SEHARI);
      expect(hasil.siklusBerlaku).toBeGreaterThanOrEqual(1);
      expect(hasil.seharusnyaDibayar).toBeGreaterThan(0);
      expect(hasil.sudahDibayar).toBe(0);
      expect(hasil.tertunggak).toBe(hasil.seharusnyaDibayar);
      // Jangkar awal 30 hari sebelum jatuh tempo (setoran masuk 30 hari lalu).
      expect(hasil.tertunggak).toBe(470_000);
    });
  });
