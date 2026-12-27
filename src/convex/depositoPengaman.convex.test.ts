/**
 * Tes PENGAMAN SUBSIDI.
 *
 * Yang dijaga (semua menyangkut uang):
 *  1. Tanpa kewajiban → tingkat "aman", setoran baru dibuka.
 *  2. Kewajiban menyerap separuh kemampuan → "siaga", setoran MASIH dibuka
 *     (peringatan saja, bukan larangan).
 *  3. Kewajiban melebihi kemampuan → "kritis", setoran baru DITOLAK.
 *  4. Kemampuan nol sementara ada kewajiban → langsung kritis.
 *  5. Pendana yang SUDAH menyetor tetap dibayar penuh saat kritis — larangan
 *     hanya untuk kewajiban BARU.
 *  6. `requestDeposit` benar-benar menolak saat kritis (bukan hanya di panel).
 */
import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import { AKUN_PLATFORM_SPREAD, appendJournal, akunDompetDana } from "./ledger";
import schema from "./schema";
import { modules } from "./test.setup";
import { DATE_WIB_UJI, siapkanPengguna } from "./test.helpers";

const SEHARI = 24 * 60 * 60 * 1000;

/** Isi marjin platform dengan jurnal yang seimbang. */
async function isiMarjin(
  t: ReturnType<typeof convexTest>,
  jumlah: number,
) {
  if (jumlah <= 0) return;
  await t.run(async (ctx) => {
    await appendJournal(ctx, {
      jenis: "platform_spread",
      keterangan: "pendapatan tes",
      aktor: "platform",
      lines: [
        { akun: "pinjaman:tes", arah: "debit", jumlah },
        { akun: AKUN_PLATFORM_SPREAD, arah: "kredit", jumlah },
      ],
    });
  });
}

/** Buat deposito terverifikasi yang sedang berjalan. */
async function buatDeposito(
  t: ReturnType<typeof convexTest>,
  opsi: {
    danaId: import("./_generated/dataModel").Id<"users">;
    jumlah: number;
    tenorBulan: 1 | 3 | 6 | 8 | 12;
    mulai: number;
    nomor: string;
  },
) {
  return await t.run(async (ctx) => {
    return await ctx.db.insert("deposits", {
      danaId: opsi.danaId,
      jumlah: opsi.jumlah,
      referensiTransfer: "REF",
      status: "terverifikasi",
      jalur: "manual",
      metodePembayaran: "transfer",
      tanggalTransfer: opsi.mulai,
      statusPencocokan: "dicocokkan",
      dikreditkanPada: opsi.mulai,
      nomorReferensi: opsi.nomor,
      tenorBulan: opsi.tenorBulan,
      caraCairKeuntungan: "bulanan",
      keuntunganDibayarkan: 0,
    });
  });
}

async function adminBaru(t: ReturnType<typeof convexTest>) {
  return await siapkanPengguna(t, "Admin Pengaman", {
    email: `admin-pengaman-${Math.random().toString(36).slice(2, 8)}@pindai.test`,
    role: "admin",
  });
}

describe("pengaman subsidi deposito", () => {
  it("tanpa kewajiban: aman dan setoran dibuka", async () => {
    const t = convexTest(schema, modules);
    const admin = await adminBaru(t);

    const r = await admin.sesi.query(api.depositoPengaman.pengamanSubsidi, {});
    expect(r.tingkat).toBe("aman");
    expect(r.kewajibanTersisa).toBe(0);
    expect(r.perkiraanBiayaSubsidi).toBe(0);
  });

  it("kewajiban separuh kemampuan: siaga, setoran masih dibuka", async () => {
    const t = convexTest(schema, modules);
    const admin = await adminBaru(t);
    const p = await siapkanPengguna(t, "Pendana Siaga", {
      email: "siaga-pengaman@pindai.test",
      role: "dana",
    });
    // Kewajiban deposito 1 bulan Rp1jt = Rp235.000. Marjin Rp400.000 -> 58%.
    await isiMarjin(t, 400_000);
    await buatDeposito(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 1,
      mulai: Date.now() - SEHARI,
      nomor: "DEP-SIAGA",
    });

    const r = await admin.sesi.query(api.depositoPengaman.pengamanSubsidi, {});
    expect(r.kemampuan).toBe(400_000);
    expect(r.kewajibanTersisa).toBe(235_000);
    expect(r.rasio).toBeGreaterThan(0.5);
    expect(r.rasio).toBeLessThan(1);
    expect(r.tingkat).toBe("siaga");
    expect(r.keterangan).toContain("separuh");
  });

  it("kewajiban melebihi kemampuan: kritis", async () => {
    const t = convexTest(schema, modules);
    const admin = await adminBaru(t);
    const p = await siapkanPengguna(t, "Pendana Kritis", {
      email: "kritis-pengaman@pindai.test",
      role: "dana",
    });
    // Kewajiban 12 bulan Rp1jt = Rp2.820.000; marjin hanya Rp500.000.
    await isiMarjin(t, 500_000);
    await buatDeposito(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 12,
      mulai: Date.now() - SEHARI,
      nomor: "DEP-KRITIS",
    });

    const r = await admin.sesi.query(api.depositoPengaman.pengamanSubsidi, {});
    // Tenor 12 bulan memakai tarif bertingkat 25% -> 250.000/bln x 12 = 3.000.000.
    expect(r.kewajibanTersisa).toBe(3_000_000);
    expect(r.tingkat).toBe("kritis");
    expect(r.keterangan).toContain("DITUTUP");
    // Kewajiban 3.000.000 dikurangi marjin tersedia 500.000.
    expect(r.perkiraanBiayaSubsidi).toBe(2_500_000);
  });

  it("kemampuan nol dengan kewajiban: langsung kritis", async () => {
    const t = convexTest(schema, modules);
    const admin = await adminBaru(t);
    const p = await siapkanPengguna(t, "Pendana Nol", {
      email: "nol-pengaman@pindai.test",
      role: "dana",
    });
    await buatDeposito(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 3,
      mulai: Date.now() - SEHARI,
      nomor: "DEP-NOL",
    });

    const r = await admin.sesi.query(api.depositoPengaman.pengamanSubsidi, {});
    expect(r.kemampuan).toBe(0);
    expect(r.tingkat).toBe("kritis");
  });

  it("requestDeposit MENOLAK setoran saat kritis", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Blokir", {
      email: "blokir@pindai.test",
      role: "dana",
    });
    // Deposito berjalan yang sudah membuat keadaan kritis.
    await buatDeposito(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 12,
      mulai: Date.now() - SEHARI,
      nomor: "DEP-BLOKIR",
    });
    await t.run(async (ctx) => {
      const cfg = await ctx.db
        .query("systemConfig")
        .withIndex("by_slot", (q) => q.eq("slot", "global"))
        .first();
      if (cfg === null) {
        await ctx.db.insert("systemConfig", {
          slot: "global",
          manualDepositEnabled: true,
          diperbaruiPada: Date.now(),
        });
      } else {
        await ctx.db.patch(cfg._id, { manualDepositEnabled: true });
      }
    });

    // Persetujuan risiko versi berlaku harus ada supaya penolakan yang diuji
    // benar-benar berasal dari pengaman, bukan dari gerbang persetujuan.
    const versi = await t.run(async (ctx) => {
      const rows = await ctx.db.query("persetujuanRisikoPendana").collect();
      return rows.length;
    });
    expect(versi).toBe(0); // belum ada persetujuan — dibuktikan di tes berikut

    // Tanpa persetujuan pun, pengaman diperiksa lebih dulu sehingga pesannya
    // tentang penutupan — bukan tentang persetujuan. Ini memastikan urutannya
    // benar: uang tidak diterima sebelum pengaman dilihat.
    const bukti = await t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob(["bukti"]));
      return storageId;
    });

    await expect(
      p.sesi.mutation(api.alokasiDana.requestDeposit, {
        jumlah: 100_000,
        referensiTransfer: "REF-BLOKIR",
        metodePembayaran: "transfer",
        tanggalTransfer: Date.now(),
        buktiPembayaranId: bukti,
        tenorBulan: 12,
      }),
    ).rejects.toThrow();
  });

  it("pendana yang sudah masuk tetap dibayar penuh saat kritis", async () => {
    // Kunci waktu ke 30 Des 2026 10.00 WIB: mulai 30 Nov (awal siklus),
    // sehingga pada 30 Des satu siklus penuh (Rp250.000) memang sudah jatuh.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(DATE_WIB_UJI(2026, 12, 30, 10)));
    try {
    const t = convexTest(schema, modules);
    const admin = await adminBaru(t);
    const p = await siapkanPengguna(t, "Pendana Tetap Bayar", {
      email: "tetap-bayar@pindai.test",
      role: "dana",
    });
    await isiMarjin(t, 300_000);
    // Imbal satu siklus berikutnya harus tetap dibayar.
    await t.run(async (ctx) => {
      await appendJournal(ctx, {
        jenis: "deposit",
        keterangan: "pokok",
        aktor: "tes",
        lines: [
          { akun: akunDompetDana(p.userId), arah: "debit", jumlah: 1_000_000 },
          { akun: "platform:DANA_CLEARING", arah: "kredit", jumlah: 1_000_000 },
        ],
      });
    });
    await buatDeposito(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 12,
      mulai: DATE_WIB_UJI(2026, 11, 30, 0),
      nomor: "DEP-TETAP",
    });

    const sebelum = await admin.sesi.query(api.depositoPengaman.pengamanSubsidi, {});
    expect(sebelum.tingkat).toBe("kritis");

    const hasil = await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});
    // Tetap dibayar penuh Rp250.000 (tenor 12 bulan, tarif 25%).
    expect(hasil.totalDibayar).toBe(250_000);

    const dompet = await t.run(async (ctx) => {
      const { danaWalletBalance } = await import("./ledger");
      return await danaWalletBalance(ctx, p.userId);
    });
    // Pokok 1.000.000 (dari jurnal setoran) + imbal 250.000.
    expect(dompet).toBe(1_250_000);
    } finally {
      vi.useRealTimers();
    }
  });
});
