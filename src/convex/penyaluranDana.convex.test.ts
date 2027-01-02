/**
 * Uji integrasi penyaluran dana per jenis + mode "ikuti tenor pinjaman".
 *
 * Menguji: kandidat penyaluran, penolakan target tidak sejenis / tenor tidak
 * cocok, mode ikuti pinjaman (tenor & tarif ditetapkan saat penyaluran, pokok
 * terkunci sebelum itu), serta tampilan `penyaluranSaya` untuk pendana.
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import {
  aktifkanTotpUntukSesi,
  buatPengguna,
} from "./test.helpers";

async function siapkan(t: ReturnType<typeof convexTest>, nama: string) {
  const admin = await buatPengguna(t, `Admin ${nama}`, {
    email: `admin-${nama}@pindai.test`,
    role: "admin",
  });
  await aktifkanTotpUntukSesi(t, admin.userId, admin.authSessionId);
  const pendana = await buatPengguna(t, `Pendana ${nama}`, {
    email: `pendana-${nama}@pindai.test`,
    role: "dana",
  });
  const peminjam = await buatPengguna(t, `Peminjam ${nama}`, {
    email: `peminjam-${nama}@pindai.test`,
    role: "peminjam",
  });
  return { admin, pendana, peminjam };
}

async function buatPinjaman(
  t: ReturnType<typeof convexTest>,
  userId: any,
  opsi: { ref: string; tenorBulan?: number; pokok?: number },
) {
  return await t.run(async (ctx) =>
    ctx.db.insert("loans", {
      userId,
      pokokPinjaman: opsi.pokok ?? 2_000_000,
      tujuan: "Uji penyaluran",
      namaLengkap: "Peminjam Uji",
      nomorRekening: "1234567890",
      status: "disetujui",
      nomorReferensi: opsi.ref,
      tenorHari: 30,
      ...(opsi.tenorBulan !== undefined ? { tenorBulan: opsi.tenorBulan } : {}),
    }),
  );
}

describe("penyaluran dana per jenis", () => {
  it("mencatat penyaluran setoran tenor tetap ke pinjaman sejenis & tampil di pendana", async () => {
    const t = convexTest(schema, modules);
    const { admin, pendana, peminjam } = await siapkan(t, "tetap");
    const loanBulanan = await buatPinjaman(t, peminjam.userId, {
      ref: "PGD-SALUR-3BLN",
      tenorBulan: 3,
    });
    const loanHarian = await buatPinjaman(t, peminjam.userId, { ref: "PGD-SALUR-HARIAN" });

    const setor = await admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
      danaId: pendana.userId,
      jumlah: 2_000_000,
      metodePembayaran: "transfer",
      tanggalTransfer: Date.now(),
      referensiMutasi: "MUTASI-SALUR-001",
      jenisPenempatan: "konvensional",
      tenorBulan: 3,
      caraCairKeuntungan: "akhir",
    });

    const kandidat = await admin.sesi.query(api.penyaluranDana.kandidatPenyaluran, {
      jenisPenempatan: "konvensional",
    });
    expect(kandidat.deposit.some((d) => d._id === setor.depositId)).toBe(true);
    expect(kandidat.target.some((x) => x.referensi === "PGD-SALUR-3BLN")).toBe(true);
    // Pinjaman harian (Pribadi) tidak muncul di kandidat Konvensional.
    expect(kandidat.target.some((x) => x.referensi === "PGD-SALUR-HARIAN")).toBe(false);

    // Target tidak sejenis ditolak sebelum tercatat.
    await expect(
      admin.sesi.mutation(api.penyaluranDana.catatPenyaluran, {
        depositId: setor.depositId,
        targetJenis: "pinjaman",
        targetId: loanHarian,
        jumlah: 1_000_000,
      }),
    ).rejects.toThrow(/tidak sejenis/i);

    // Tenor penempatan 3 bulan ≠ tenor pinjaman 1 bulan -> ditolak.
    const loanSatuBulan = await buatPinjaman(t, peminjam.userId, {
      ref: "PGD-SALUR-1BLN",
      tenorBulan: 1,
    });
    await expect(
      admin.sesi.mutation(api.penyaluranDana.catatPenyaluran, {
        depositId: setor.depositId,
        targetJenis: "pinjaman",
        targetId: loanSatuBulan,
        jumlah: 1_000_000,
      }),
    ).rejects.toThrow(/tidak sama dengan tenor pinjaman/i);

    // Melebihi sisa alokasi ditolak.
    await expect(
      admin.sesi.mutation(api.penyaluranDana.catatPenyaluran, {
        depositId: setor.depositId,
        targetJenis: "pinjaman",
        targetId: loanBulanan,
        jumlah: 3_000_000,
      }),
    ).rejects.toThrow(/Melebihi sisa alokasi/i);

    const hasil = await admin.sesi.mutation(api.penyaluranDana.catatPenyaluran, {
      depositId: setor.depositId,
      targetJenis: "pinjaman",
      targetId: loanBulanan,
      jumlah: 2_000_000,
    });
    expect(hasil.ok).toBe(true);
    expect(hasil.tenorBulan).toBe(3);

    const saya = await pendana.sesi.query(api.penyaluranDana.penyaluranSaya, {});
    expect(saya).toHaveLength(1);
    expect(saya[0]).toMatchObject({
      jenisPenempatan: "konvensional",
      jumlah: 2_000_000,
      targetJenis: "pinjaman",
      targetReferensi: "PGD-SALUR-3BLN",
      targetTenorBulan: 3,
    });
    expect(saya[0].depositNomorKontrak).toEqual(expect.any(String));

    const daftar = await admin.sesi.query(api.penyaluranDana.daftarPenyaluran, {});
    expect(daftar).toHaveLength(1);
    expect(daftar[0].pendanaEmail).toBe("pendana-tetap@pindai.test");

    // Sisa alokasi berkurang setelah penyaluran.
    const kandidatSetelah = await admin.sesi.query(
      api.penyaluranDana.kandidatPenyaluran,
      { jenisPenempatan: "konvensional" },
    );
    expect(kandidatSetelah.deposit.some((d) => d._id === setor.depositId)).toBe(false);
  });

  it("mode ikuti pinjaman: tenor/tarif baru terisi saat penyaluran & pokok terkunci sebelumnya", async () => {
    const t = convexTest(schema, modules);
    const { admin, pendana, peminjam } = await siapkan(t, "ikuti");
    const loanBulanan = await buatPinjaman(t, peminjam.userId, {
      ref: "PGD-IKUTI-3BLN",
      tenorBulan: 3,
      pokok: 5_000_000,
    });

    const setor = await admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
      danaId: pendana.userId,
      jumlah: 2_000_000,
      metodePembayaran: "transfer",
      tanggalTransfer: Date.now(),
      referensiMutasi: "MUTASI-IKUTI-001",
      alokasi: [
        {
          jenisPenempatan: "konvensional",
          jumlah: 2_000_000,
          caraCairKeuntungan: "akhir",
          modeTenor: "ikuti_pinjaman",
        },
      ],
    });
    expect(setor.alokasi[0]!.modeTenor).toBe("ikuti_pinjaman");
    expect(setor.alokasi[0]!.tenorBulan).toBeNull();
    expect(setor.alokasi[0]!.tarifPersenPerSiklus).toBeNull();
    expect(setor.alokasi[0]!.jatuhTempo).toBeNull();

    // Sebelum disalurkan: pokok terkunci, belum ada imbal, belum ada tenor.
    const sebelum = await pendana.sesi.query(api.alokasiDana.myWallet, {});
    expect(sebelum.terkunciDeposito).toBe(2_000_000);
    expect(sebelum.bisaDitarik).toBe(0);
    const posisiSebelum = await pendana.sesi.query(api.alokasiDana.depositoSaya, {});
    expect(posisiSebelum.baris[0]).toMatchObject({
      tenorBulan: null,
      modeTenor: "ikuti_pinjaman",
      menungguPenyaluran: true,
    });
    expect(posisiSebelum.baris[0].proyeksiImbal).toBe(0);
    expect(posisiSebelum.baris[0].jatuhTempo).toBeNull();

    // Harus disalurkan penuh ke satu pinjaman.
    await expect(
      admin.sesi.mutation(api.penyaluranDana.catatPenyaluran, {
        depositId: setor.depositId,
        targetJenis: "pinjaman",
        targetId: loanBulanan,
        jumlah: 1_000_000,
      }),
    ).rejects.toThrow(/seluruh alokasi/i);

    const hasil = await admin.sesi.mutation(api.penyaluranDana.catatPenyaluran, {
      depositId: setor.depositId,
      targetJenis: "pinjaman",
      targetId: loanBulanan,
      jumlah: 2_000_000,
    });
    expect(hasil.tenorBulan).toBe(3);

    const deposit = await t.run(async (ctx) => {
      const rows = await ctx.db.query("deposits").collect();
      return rows.find((d) => d._id === setor.depositId) ?? null;
    });
    expect(deposit).toMatchObject({
      tenorBulan: 3,
      jenisPenempatan: "konvensional",
      marginPersenPerSiklus: 1.75,
    });
    expect(deposit?.tarifPersenPerSiklus).toBe(1.3708);
    expect(deposit?.jatuhTempo).toEqual(expect.any(Number));

    // Setelah disalurkan: imbal mengikuti tenor 3 bulan (2 jt, marjin 1,75%).
    // per siklus = floor(2.000.000 * 1,75%) = 35.000 -> pendana 27.417 x 3.
    const posisiSesudah = await pendana.sesi.query(api.alokasiDana.depositoSaya, {});
    expect(posisiSesudah.baris[0].proyeksiImbal).toBe(27_417 * 3);
    expect(posisiSesudah.baris[0].modeTenor).toBe("ikuti_pinjaman");
    const dompetSesudah = await pendana.sesi.query(api.alokasiDana.myWallet, {});
    expect(dompetSesudah.terkunciDeposito).toBe(2_000_000);

    // Penyaluran kedua untuk deposit yang sama ditolak (sudah disalurkan).
    await expect(
      admin.sesi.mutation(api.penyaluranDana.catatPenyaluran, {
        depositId: setor.depositId,
        targetJenis: "pinjaman",
        targetId: loanBulanan,
        jumlah: 2_000_000,
      }),
    ).rejects.toThrow(/Melebihi sisa alokasi/i);
  });

  it("menolak mode ikuti pinjaman untuk Pinjaman Pribadi", async () => {
    const t = convexTest(schema, modules);
    const { admin, pendana } = await siapkan(t, "tolak-pribadi");
    await expect(
      admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
        danaId: pendana.userId,
        jumlah: 1_000_000,
        metodePembayaran: "transfer",
        tanggalTransfer: Date.now(),
        referensiMutasi: "MUTASI-IKUTI-PRIBADI",
        alokasi: [
          {
            jenisPenempatan: "pribadi",
            jumlah: 1_000_000,
            caraCairKeuntungan: "akhir",
            modeTenor: "ikuti_pinjaman",
          },
        ],
      }),
    ).rejects.toThrow(/hanya untuk Pinjaman Konvensional atau Syariah/i);
  });

  it("pendana lain tidak melihat penyaluran milik orang lain", async () => {
    const t = convexTest(schema, modules);
    const { admin, pendana, peminjam } = await siapkan(t, "privasi");
    const lain = await buatPengguna(t, "Pendana Lain", {
      email: "pendana-lain-salur@pindai.test",
      role: "dana",
    });
    const loan = await buatPinjaman(t, peminjam.userId, {
      ref: "PGD-PRIVASI",
      tenorBulan: 1,
    });
    const setor = await admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
      danaId: pendana.userId,
      jumlah: 1_000_000,
      metodePembayaran: "transfer",
      tanggalTransfer: Date.now(),
      referensiMutasi: "MUTASI-PRIVASI",
      jenisPenempatan: "konvensional",
      tenorBulan: 1,
      caraCairKeuntungan: "akhir",
    });
    await admin.sesi.mutation(api.penyaluranDana.catatPenyaluran, {
      depositId: setor.depositId,
      targetJenis: "pinjaman",
      targetId: loan,
      jumlah: 1_000_000,
    });
    const milikLain = await lain.sesi.query(api.penyaluranDana.penyaluranSaya, {});
    expect(milikLain).toHaveLength(0);
  });
});
