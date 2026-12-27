/**
 * Uji "hari pencairan" pinjaman yang ditentukan admin.
 *
 * Yang dijaga:
 *  - `danaiPinjaman` dan `ubahStatusPinjaman` menerima `tanggalCair`; tanggal
 *    acuan `didanaiPada` dan jatuh tempo angsuran mengikuti tanggal itu, bukan
 *    waktu tombol ditekan;
 *  - `ubahDataPinjaman({ cairkanSekarang: true, tanggalCair })` meneruskan
 *    tanggal yang sama ke jalur pencairan;
 *  - `aturTanggalCair` mengoreksi pinjaman berjalan dan menyusun ulang jadwal
 *    angsuran yang belum dibayar;
 *  - koreksi ditolak bila sudah ada angsuran dibayar/sebagian, ada alokasi
 *    pendana aktif, tanggal di masa depan, atau pemanggil bukan admin;
 *  - tanpa `tanggalCair`, perilaku lama (waktu sekarang) tidak berubah.
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { awalHariWIB } from "../lib/waktu";
import schema from "./schema";
import { modules } from "./test.setup";
import { siapkanPengguna, type KonteksUji } from "./test.helpers";

const SEHARI = 24 * 60 * 60 * 1000;

async function buatPinjaman(
  t: KonteksUji,
  opsi: {
    userId: Id<"users">;
    pendanaId: Id<"users">;
    nomorReferensi: string;
    status: "sedang_direview" | "disetujui" | "didanai";
    diajukanPada?: number;
    didanaiPada?: number;
    tenorHari?: number;
    tenorBulan?: number;
  },
): Promise<Id<"loans">> {
  return t.run((ctx) =>
    ctx.db.insert("loans", {
      userId: opsi.userId,
      pokokPinjaman: 1_000_000,
      pokokDiajukan: 1_000_000,
      tujuan: "modal_usaha",
      namaLengkap: "PEMINJAM TANGGAL CAIR",
      namaBank: "BCA",
      nomorRekening: "1234567890",
      status: opsi.status,
      nomorReferensi: opsi.nomorReferensi,
      tenorHari: opsi.tenorHari ?? 30,
      ...(opsi.tenorBulan === undefined ? {} : { tenorBulan: opsi.tenorBulan }),
      pendanaId: opsi.pendanaId,
      pendanaNama: "PENDANA TANGGAL CAIR",
      ...(opsi.diajukanPada === undefined
        ? {}
        : { diajukanPada: opsi.diajukanPada }),
      ...(opsi.didanaiPada === undefined
        ? {}
        : { didanaiPada: opsi.didanaiPada }),
    }),
  );
}

async function ambilAngsuran(t: KonteksUji, loanId: Id<"loans">) {
  return t.run((ctx) =>
    ctx.db
      .query("angsuran")
      .withIndex("by_loan", (q) => q.eq("loanId", loanId))
      .collect(),
  );
}

describe("tanggal pencairan pinjaman ditentukan admin", () => {
  it("danaiPinjaman: didanaiPada dan jatuh tempo angsuran mengikuti tanggal pilihan admin", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Cair", {
      email: "admin-cair@pindai.test",
      role: "admin",
    });
    const peminjam = await siapkanPengguna(t, "Peminjam Cair", {
      email: "peminjam-cair@pindai.test",
      role: "peminjam",
    });
    const pendana = await siapkanPengguna(t, "Pendana Cair", {
      email: "pendana-cair@pindai.test",
      role: "dana",
    });
    const tanggalCair = awalHariWIB(Date.now() - 4 * SEHARI);
    const loanId = await buatPinjaman(t, {
      userId: peminjam.userId,
      pendanaId: pendana.userId,
      nomorReferensi: "PGD-CAIR-001",
      status: "disetujui",
      diajukanPada: Date.now() - 10 * SEHARI,
    });

    await expect(
      admin.sesi.mutation(api.loans.danaiPinjaman, { loanId, tanggalCair }),
    ).resolves.toEqual({ ok: true });

    const loan = await t.run((ctx) => ctx.db.get(loanId));
    expect(loan?.status).toBe("didanai");
    expect(loan?.didanaiPada).toBe(tanggalCair);
    const angsuran = await ambilAngsuran(t, loanId);
    expect(angsuran).toHaveLength(1);
    expect(angsuran[0].jatuhTempoPada).toBe(tanggalCair + 30 * SEHARI);

    // Menolak tanggal di masa depan.
    const lainId = await buatPinjaman(t, {
      userId: peminjam.userId,
      pendanaId: pendana.userId,
      nomorReferensi: "PGD-CAIR-002",
      status: "disetujui",
      diajukanPada: Date.now() - 10 * SEHARI,
    });
    await expect(
      admin.sesi.mutation(api.loans.danaiPinjaman, {
        loanId: lainId,
        tanggalCair: Date.now() + 2 * SEHARI,
      }),
    ).rejects.toThrow(/tidak boleh melewati hari ini/i);
    // Menolak tanggal sebelum pengajuan.
    await expect(
      admin.sesi.mutation(api.loans.danaiPinjaman, {
        loanId: lainId,
        tanggalCair: awalHariWIB(Date.now() - 12 * SEHARI),
      }),
    ).rejects.toThrow(/sebelum tanggal pengajuan/i);
    expect((await t.run((ctx) => ctx.db.get(lainId)))?.status).toBe("disetujui");
  });

  it("ubahStatusPinjaman ke didanai menerima tanggalCair", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Ubah Cair", {
      email: "admin-ubah-cair@pindai.test",
      role: "admin",
    });
    const peminjam = await siapkanPengguna(t, "Peminjam Ubah Cair", {
      email: "peminjam-ubah-cair@pindai.test",
      role: "peminjam",
    });
    const pendana = await siapkanPengguna(t, "Pendana Ubah Cair", {
      email: "pendana-ubah-cair@pindai.test",
      role: "dana",
    });
    const tanggalCair = awalHariWIB(Date.now() - 2 * SEHARI);
    const loanId = await buatPinjaman(t, {
      userId: peminjam.userId,
      pendanaId: pendana.userId,
      nomorReferensi: "PGD-CAIR-003",
      status: "sedang_direview",
      diajukanPada: Date.now() - 10 * SEHARI,
      tenorBulan: 3,
    });

    await admin.sesi.mutation(api.loans.ubahStatusPinjaman, {
      loanId,
      status: "didanai",
      reason: "cair sesuai tanggal transfer",
      tanggalCair,
    });
    const loan = await t.run((ctx) => ctx.db.get(loanId));
    expect(loan?.didanaiPada).toBe(tanggalCair);
    const angsuran = await ambilAngsuran(t, loanId);
    expect(angsuran.map((a) => a.jatuhTempoPada)).toEqual([
      tanggalCair + 30 * SEHARI,
      tanggalCair + 60 * SEHARI,
      tanggalCair + 90 * SEHARI,
    ]);
  });

  it("ubahDataPinjaman dengan cairkanSekarang meneruskan tanggalCair ke pencairan", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Pendana Cair", {
      email: "admin-pendana-cair@pindai.test",
      role: "admin",
    });
    const peminjam = await siapkanPengguna(t, "Peminjam Pendana Cair", {
      email: "peminjam-pendana-cair@pindai.test",
      role: "peminjam",
    });
    const pendana = await siapkanPengguna(t, "Pendana Dipilih", {
      email: "pendana-dipilih@pindai.test",
      role: "dana",
    });
    const tanggalCair = awalHariWIB(Date.now() - 3 * SEHARI);
    const loanId = await buatPinjaman(t, {
      userId: peminjam.userId,
      pendanaId: pendana.userId,
      nomorReferensi: "PGD-CAIR-004",
      status: "disetujui",
      diajukanPada: Date.now() - 10 * SEHARI,
    });

    const hasil = await admin.sesi.mutation(api.penyediaDana.ubahDataPinjaman, {
      loanId,
      pendanaUserId: pendana.userId,
      cairkanSekarang: true,
      tanggalCair,
    });
    expect(hasil.dicairkan).toBe(true);
    const loan = await t.run((ctx) => ctx.db.get(loanId));
    expect(loan?.didanaiPada).toBe(tanggalCair);
    const angsuran = await ambilAngsuran(t, loanId);
    expect(angsuran[0].jatuhTempoPada).toBe(tanggalCair + 30 * SEHARI);
  });

  it("aturTanggalCair: koreksi tanggal menyusun ulang angsuran yang belum dibayar", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Koreksi Cair", {
      email: "admin-koreksi-cair@pindai.test",
      role: "admin",
    });
    const peminjam = await siapkanPengguna(t, "Peminjam Koreksi Cair", {
      email: "peminjam-koreksi-cair@pindai.test",
      role: "peminjam",
    });
    const pendana = await siapkanPengguna(t, "Pendana Koreksi Cair", {
      email: "pendana-koreksi-cair@pindai.test",
      role: "dana",
    });
    const tanggalAwal = awalHariWIB(Date.now() - 8 * SEHARI);
    const tanggalBaru = awalHariWIB(Date.now() - 3 * SEHARI);
    const loanId = await buatPinjaman(t, {
      userId: peminjam.userId,
      pendanaId: pendana.userId,
      nomorReferensi: "PGD-CAIR-005",
      status: "didanai",
      diajukanPada: Date.now() - 12 * SEHARI,
      didanaiPada: tanggalAwal,
      tenorBulan: 3,
    });
    await t.run(async (ctx) => {
      const jadwal = [
        { nomor: 1, jatuhTempoPada: tanggalAwal + 30 * SEHARI },
        { nomor: 2, jatuhTempoPada: tanggalAwal + 60 * SEHARI },
        { nomor: 3, jatuhTempoPada: tanggalAwal + 90 * SEHARI },
      ];
      for (const baris of jadwal) {
        await ctx.db.insert("angsuran", {
          userId: peminjam.userId,
          loanId,
          nomor: baris.nomor,
          jatuhTempoPada: baris.jatuhTempoPada,
          pokok: 333_333,
          bunga: 100_000,
          biayaAdmin: 0,
          total: 433_333,
          status: "belum_dibayar",
        });
      }
    });

    const hasil = await admin.sesi.mutation(api.loans.aturTanggalCair, {
      loanId,
      tanggalCair: tanggalBaru,
    });
    expect(hasil.ok).toBe(true);
    expect(hasil.didanaiPada).toBe(tanggalBaru);
    expect(hasil.jumlahAngsuran).toBe(3);

    const loan = await t.run((ctx) => ctx.db.get(loanId));
    expect(loan?.didanaiPada).toBe(tanggalBaru);
    const angsuran = await ambilAngsuran(t, loanId);
    expect(angsuran).toHaveLength(3);
    expect(
      angsuran
        .sort((a, b) => a.nomor - b.nomor)
        .map((a) => a.jatuhTempoPada),
    ).toEqual([
      tanggalBaru + 30 * SEHARI,
      tanggalBaru + 60 * SEHARI,
      tanggalBaru + 90 * SEHARI,
    ]);
    expect(angsuran.every((a) => a.status === "belum_dibayar")).toBe(true);

    const audit = await t.run(async (ctx) => {
      const rows = await ctx.db.query("auditLog").collect();
      return rows.find((r) => r.aksi === "loan_tanggal_cair_diubah");
    });
    expect(audit?.target).toBe("PGD-CAIR-005");

    // Idempoten: tanggal yang sama tidak mengubah apa-apa.
    const sama = await admin.sesi.mutation(api.loans.aturTanggalCair, {
      loanId,
      tanggalCair: tanggalBaru,
    });
    expect(sama.jumlahAngsuran).toBe(3);

    // Menolak pemanggil yang bukan admin.
    await expect(
      peminjam.sesi.mutation(api.loans.aturTanggalCair, {
        loanId,
        tanggalCair: tanggalAwal,
      }),
    ).rejects.toThrow(/Super Admin/i);

    // Menolak tanggal di masa depan.
    await expect(
      admin.sesi.mutation(api.loans.aturTanggalCair, {
        loanId,
        tanggalCair: Date.now() + 2 * SEHARI,
      }),
    ).rejects.toThrow(/tidak boleh melewati hari ini/i);
  });

  it("aturTanggalCair menolak pinjaman yang sudah dibayar sebagian, punya alokasi aktif, atau belum didanai", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Tolak Cair", {
      email: "admin-tolak-cair@pindai.test",
      role: "admin",
    });
    const peminjam = await siapkanPengguna(t, "Peminjam Tolak Cair", {
      email: "peminjam-tolak-cair@pindai.test",
      role: "peminjam",
    });
    const pendana = await siapkanPengguna(t, "Pendana Tolak Cair", {
      email: "pendana-tolak-cair@pindai.test",
      role: "dana",
    });
    const tanggalAwal = awalHariWIB(Date.now() - 8 * SEHARI);
    const tanggalBaru = awalHariWIB(Date.now() - 3 * SEHARI);

    const dibayarSebagianId = await buatPinjaman(t, {
      userId: peminjam.userId,
      pendanaId: pendana.userId,
      nomorReferensi: "PGD-CAIR-006",
      status: "didanai",
      diajukanPada: Date.now() - 12 * SEHARI,
      didanaiPada: tanggalAwal,
    });
    await t.run(async (ctx) => {
      await ctx.db.insert("angsuran", {
        userId: peminjam.userId,
        loanId: dibayarSebagianId,
        nomor: 1,
        jatuhTempoPada: tanggalAwal + 30 * SEHARI,
        pokok: 1_000_000,
        bunga: 300_000,
        biayaAdmin: 0,
        total: 1_300_000,
        status: "belum_dibayar",
        dibayarSebagian: 250_000,
      });
    });
    await expect(
      admin.sesi.mutation(api.loans.aturTanggalCair, {
        loanId: dibayarSebagianId,
        tanggalCair: tanggalBaru,
      }),
    ).rejects.toThrow(/sudah ada angsuran yang dibayar/i);

    const dialokasikanId = await buatPinjaman(t, {
      userId: peminjam.userId,
      pendanaId: pendana.userId,
      nomorReferensi: "PGD-CAIR-007",
      status: "didanai",
      diajukanPada: Date.now() - 12 * SEHARI,
      didanaiPada: tanggalAwal,
    });
    await t.run(async (ctx) => {
      await ctx.db.insert("fundings", {
        loanId: dialokasikanId,
        danaId: pendana.userId,
        jumlahAlokasi: 1_000_000,
        imbalHasil: 300_000,
        status: "dialokasikan",
        nomorReferensi: "FND-CAIR-001",
      });
    });
    await expect(
      admin.sesi.mutation(api.loans.aturTanggalCair, {
        loanId: dialokasikanId,
        tanggalCair: tanggalBaru,
      }),
    ).rejects.toThrow(/alokasi dana aktif/i);

    const belumCairId = await buatPinjaman(t, {
      userId: peminjam.userId,
      pendanaId: pendana.userId,
      nomorReferensi: "PGD-CAIR-008",
      status: "disetujui",
      diajukanPada: Date.now() - 12 * SEHARI,
    });
    await expect(
      admin.sesi.mutation(api.loans.aturTanggalCair, {
        loanId: belumCairId,
        tanggalCair: tanggalBaru,
      }),
    ).rejects.toThrow(/sudah berstatus Disalurkan/i);
  });
});
