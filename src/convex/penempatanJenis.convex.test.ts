/**
 * Uji integrasi penempatan pendana: jenis penempatan, pemecahan setoran,
 * kontrak per alokasi, dan verifikasi grup oleh admin.
 *
 * Menguji jalur uang sungguhan lewat mutation: catatSetoranManual (satu
 * transfer, beberapa alokasi), matchDepositEvidence (satu mutasi -> total
 * grup), dan rejectDeposit (grup ditolak sekaligus).
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { siapkanPengguna } from "./test.helpers";

const SEHARI = 24 * 60 * 60 * 1000;

async function siapkan(t: ReturnType<typeof convexTest>, nama: string) {
  const { sesi: admin } = await siapkanPengguna(t, `admin-${nama}`, {
    email: `admin-${nama}@pindai.test`,
    role: "admin",
  });
  const { userId: danaId, sesi: dana } = await siapkanPengguna(
    t,
    `dana-${nama}`,
    { email: `dana-${nama}@pindai.test`, role: "dana" },
  );
  return { admin, dana, danaId };
}

describe("penempatan: jenis, pecah setoran, kontrak", () => {
  it("catatSetoranManual 2 alokasi membuat 2 kontrak dan satu jurnal", async () => {
    const t = convexTest(schema, modules);
    const { admin, dana, danaId } = await siapkan(t, "pecah");

    const hasil = await admin.mutation(api.alokasiDana.catatSetoranManual, {
      danaId,
      jumlah: 3_000_000,
      metodePembayaran: "transfer",
      tanggalTransfer: Date.now(),
      referensiMutasi: "MUTASI-GRP-001",
      alokasi: [
        {
          jenisPenempatan: "pribadi",
          jumlah: 1_000_000,
          tenorBulan: 1,
          caraCairKeuntungan: "akhir",
        },
        {
          jenisPenempatan: "konvensional",
          jumlah: 2_000_000,
          tenorBulan: 3,
          caraCairKeuntungan: "akhir",
        },
      ],
    });

    expect(hasil.alokasi).toHaveLength(2);
    expect(hasil.grupSetoran).toEqual(expect.any(String));
    expect(hasil.alokasi[0]!.nomorKontrak).not.toBe(hasil.alokasi[1]!.nomorKontrak);
    expect(hasil.alokasi.map((a) => a.jenisPenempatan).sort()).toEqual([
      "konvensional",
      "pribadi",
    ]);

    const rows = await t.run(async (ctx) =>
      (await ctx.db.query("deposits").collect()).filter((d) => d.danaId === danaId),
    );
    expect(rows).toHaveLength(2);
    // Satu transfer -> satu jurnal & satu grup; tiap baris satu kontrak.
    expect(new Set(rows.map((r) => r.jurnalGroupId)).size).toBe(1);
    expect(new Set(rows.map((r) => r.grupSetoran)).size).toBe(1);
    expect(new Set(rows.map((r) => r.nomorKontrak)).size).toBe(2);
    expect(rows.every((r) => r.status === "terverifikasi")).toBe(true);
    const konvensional = rows.find((r) => r.jenisPenempatan === "konvensional");
    expect(konvensional).toMatchObject({
      tenorBulan: 3,
      marginPersenPerSiklus: 1.75,
      tarifPersenPerSiklus: 1.3708,
    });

    // Saldo dompet bertambah sebesar total, bukan dua kali.
    const wallet = await dana.query(api.alokasiDana.myWallet, {});
    expect(wallet.saldo).toBe(3_000_000);

    // Imbal: Pribadi 1 bln 23,5% = 235.000; Konvensional 2 jt 3 bln:
    // marjin 1,75% = 35.000 -> pendana 27.417 per siklus x 3 = 82.251.
    const posisi = await dana.query(api.alokasiDana.depositoSaya, {});
    const pribadi = posisi.baris.find((b) => b.jenisPenempatan === "pribadi");
    const konv = posisi.baris.find((b) => b.jenisPenempatan === "konvensional");
    expect(pribadi?.proyeksiImbal).toBe(235_000);
    expect(konv?.proyeksiImbal).toBe(27_417 * 3);

    // Riwayat pendana membawa kontrak & jenis; panel admin juga.
    const riwayat = await dana.query(api.alokasiDana.myDeposits, {});
    expect(riwayat.filter((d) => d.nomorKontrak !== null)).toHaveLength(2);
    const panel = await admin.query(api.depositoAdmin.daftarDeposito, {});
    expect(panel.baris.filter((b) => b.jenisPenempatan === "konvensional")).toHaveLength(1);
    expect(panel.baris.find((b) => b.jenisPenempatan === "pribadi")?.jenisPenempatan).toBe("pribadi");
  });

  it("menolak total tidak cocok, alokasi di bawah minimal, dan tenor 8 bulan", async () => {
    const t = convexTest(schema, modules);
    const { admin, danaId } = await siapkan(t, "validasi");
    const dasar = {
      danaId,
      jumlah: 1_500_000,
      metodePembayaran: "transfer" as const,
      tanggalTransfer: Date.now(),
      referensiMutasi: "MUTASI-VALIDASI-001",
    };

    await expect(
      admin.mutation(api.alokasiDana.catatSetoranManual, {
        ...dasar,
        alokasi: [
          { jenisPenempatan: "pribadi", jumlah: 1_000_000, tenorBulan: 1, caraCairKeuntungan: "akhir" },
        ],
      }),
    ).rejects.toThrow(/harus sama dengan nominal setoran/i);

    await expect(
      admin.mutation(api.alokasiDana.catatSetoranManual, {
        ...dasar,
        jumlah: 1_000_000,
        alokasi: [
          { jenisPenempatan: "pribadi", jumlah: 999_999, tenorBulan: 1, caraCairKeuntungan: "akhir" },
        ],
      }),
    ).rejects.toThrow(/Minimal satu alokasi/i);

    await expect(
      admin.mutation(api.alokasiDana.catatSetoranManual, {
        ...dasar,
        jumlah: 1_000_000,
        tenorBulan: 8,
        caraCairKeuntungan: "akhir",
      }),
    ).rejects.toThrow(/Tenor 8 bulan tidak lagi tersedia/i);

    const jumlahDeposit = await t.run(async (ctx) =>
      (await ctx.db.query("deposits").collect()).length,
    );
    expect(jumlahDeposit).toBe(0);
  });

  it("matchDepositEvidence memverifikasi seluruh grup & mengkredit total sekali", async () => {
    const t = convexTest(schema, modules);
    const { admin, dana, danaId } = await siapkan(t, "grup");
    const bukti = await t.run((ctx) =>
      ctx.storage.store(new Blob(["bukti grup"], { type: "image/png" })),
    );
    const sekarang = Date.now();
    const grup = "GRP-UJI-VERIFIKASI";

    const ids = await t.run(async (ctx) => {
      const dasar = {
        danaId,
        referensiTransfer: "",
        metodePembayaran: "transfer" as const,
        jalur: "manual" as const,
        tanggalTransfer: sekarang,
        buktiPembayaranId: bukti,
        status: "menunggu_verifikasi" as const,
        tenggatVerifikasi: sekarang + SEHARI,
        grupSetoran: grup,
        caraCairKeuntungan: "akhir" as const,
        keuntunganDibayarkan: 0,
      };
      const a = await ctx.db.insert("deposits", {
        ...dasar,
        jumlah: 1_000_000,
        nomorReferensi: "DEP-GRP-A",
        tenorBulan: 1,
        tarifPersenPerSiklus: 23.5,
        jenisPenempatan: "pribadi",
        nomorKontrak: "KPT-GRP-A",
      });
      const b = await ctx.db.insert("deposits", {
        ...dasar,
        jumlah: 2_000_000,
        nomorReferensi: "DEP-GRP-B",
        tenorBulan: 3,
        tarifPersenPerSiklus: 1.3708,
        jenisPenempatan: "konvensional",
        marginPersenPerSiklus: 1.75,
        nomorKontrak: "KPT-GRP-B",
      });
      return [a, b] as const;
    });

    // `pendingDepositEvidence` memakai storage.getMetadata yang tidak didukung
    // convex-test; yang diuji di sini adalah efek mutation pada baris & saldo.

    // Nominal satu alokasi saja ditolak: yang dicocokkan adalah total grup.
    await expect(
      admin.mutation(api.admin.matchDepositEvidence, {
        depositId: ids[0],
        referensiMutasi: "MUTASI-GRP-SALAH",
        jumlahMutasi: 1_000_000,
      }),
    ).rejects.toThrow(/total setoran grup/i);

    const hasil = await admin.mutation(api.admin.matchDepositEvidence, {
      depositId: ids[0],
      referensiMutasi: "MUTASI-GRP-BENAR",
      jumlahMutasi: 3_000_000,
    });
    expect(hasil.jumlahDikreditkan).toBe(3_000_000);
    expect(hasil.jumlahAlokasi).toBe(2);

    const rows = await t.run(async (ctx) => [
      await ctx.db.get(ids[0]),
      await ctx.db.get(ids[1]),
    ]);
    for (const row of rows) {
      expect(row).toMatchObject({
        status: "terverifikasi",
        statusPencocokan: "dicocokkan",
        referensiMutasi: "MUTASI-GRP-BENAR",
        jumlahMutasi: 3_000_000,
      });
      expect(row?.jurnalGroupId).toEqual(expect.any(String));
    }
    expect(rows[0]?.jurnalGroupId).toBe(rows[1]?.jurnalGroupId);

    const wallet = await dana.query(api.alokasiDana.myWallet, {});
    expect(wallet.saldo).toBe(3_000_000);
    const masihMenunggu = await t.run(async (ctx) =>
      (await ctx.db.query("deposits").collect()).filter(
        (d) => d.status === "menunggu_verifikasi",
      ).length,
    );
    expect(masihMenunggu).toBe(0);

    // Konfirmasi ulang ditolak: tidak ada kredit ganda.
    await expect(
      admin.mutation(api.admin.matchDepositEvidence, {
        depositId: ids[0],
        referensiMutasi: "MUTASI-GRP-BENAR",
        jumlahMutasi: 3_000_000,
      }),
    ).rejects.toThrow(/antrean pencocokan/i);
  });

  it("rejectDeposit menolak seluruh grup tanpa menyentuh saldo", async () => {
    const t = convexTest(schema, modules);
    const { admin, dana, danaId } = await siapkan(t, "tolak");
    const bukti = await t.run((ctx) =>
      ctx.storage.store(new Blob(["bukti tolak"], { type: "image/png" })),
    );
    const sekarang = Date.now();
    const grup = "GRP-UJI-TOLAK";
    const ids = await t.run(async (ctx) => {
      const dasar = {
        danaId,
        jumlah: 1_000_000,
        referensiTransfer: "",
        metodePembayaran: "transfer" as const,
        jalur: "manual" as const,
        tanggalTransfer: sekarang,
        buktiPembayaranId: bukti,
        status: "menunggu_verifikasi" as const,
        tenggatVerifikasi: sekarang + SEHARI,
        grupSetoran: grup,
        caraCairKeuntungan: "akhir" as const,
        keuntunganDibayarkan: 0,
        tenorBulan: 1 as const,
        tarifPersenPerSiklus: 23.5,
        jenisPenempatan: "pribadi" as const,
      };
      const a = await ctx.db.insert("deposits", {
        ...dasar,
        nomorReferensi: "DEP-TOLAK-A",
        nomorKontrak: "KPT-TOLAK-A",
      });
      const b = await ctx.db.insert("deposits", {
        ...dasar,
        nomorReferensi: "DEP-TOLAK-B",
        nomorKontrak: "KPT-TOLAK-B",
      });
      return [a, b] as const;
    });

    await admin.mutation(api.admin.rejectDeposit, {
      depositId: ids[0],
      reason: "Bukti transfer tidak sesuai mutasi.",
    });

    const rows = await t.run(async (ctx) => [
      await ctx.db.get(ids[0]),
      await ctx.db.get(ids[1]),
    ]);
    for (const row of rows) {
      expect(row?.statusPencocokan).toBe("ditolak");
      expect(row?.catatanAdmin).toBe("Bukti transfer tidak sesuai mutasi.");
    }
    const wallet = await dana.query(api.alokasiDana.myWallet, {});
    expect(wallet.saldo).toBe(0);
  });
});
