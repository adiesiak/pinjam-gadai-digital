/**
 * Tes MESIN DEPOSITO — bagian yang menyentuh uang.
 *
 * Yang dijaga (semua menyangkut rupiah sungguhan):
 *  1. Pokok yang sedang berjalan TIDAK masuk `bisaDitarik`.
 *  2. Setelah tenor habis, pokok kembali bisa ditarik.
 *  3. Keuntungan cara `bulanan` dibayar bertahap tiap 30 hari, tidak sekaligus.
 *  4. Menjalankan cron berulang TIDAK membayar dua kali (idempoten).
 *  5. Keuntungan tidak pernah melebihi hak penuh selama tenor.
 *  6. Cara `akhir` baru dibayar saat jatuh tempo, dan jumlahnya = hak penuh.
 *  7. Ledger tetap seimbang setelah semua pembayaran.
 */
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import {
  jatuhTempoDeposit,
  keuntunganPenuh,
  keuntunganSeharusnya,
} from "./depositoMesin";
import { rincianSaldoPendana } from "./saldoPendana";
import schema from "./schema";
import { modules } from "./test.setup";
import { DATE_WIB_UJI, siapkanPengguna } from "./test.helpers";

const SEHARI = 24 * 60 * 60 * 1000;
/** 30 hari: satu siklus penuh. */
const SIKLUS = 30 * SEHARI;

/**
 * Buat setoran terverifikasi + jurnalnya, tanpa melewati seluruh alur admin.
 *
 * Yang ditiru PERSIS sama dengan `matchDepositEvidence`: pokok masuk dompet
 * pendana lewat jurnal `deposit` (dompet didebit, kliring dikredit). Kalau
 * bentuk jurnalnya berbeda, tes ini akan berbohong tentang saldo sungguhan.
 */
async function buatSetoran(
  t: ReturnType<typeof convexTest>,
  opsi: {
    danaId: import("./_generated/dataModel").Id<"users">;
    jumlah: number;
    tenorBulan: 1 | 3 | 6 | 8 | 12;
    caraCair: "bulanan" | "akhir";
    mulai: number;
  },
) {
  return await t.run(async (ctx) => {
    const { appendJournal, AKUN_DANA_CLEARING, akunDompetDana } = await import(
      "./ledger"
    );
    const groupId = await appendJournal(ctx, {
      jenis: "deposit",
      keterangan: "tes setoran",
      aktor: "tes",
      lines: [
        { akun: akunDompetDana(opsi.danaId), arah: "debit", jumlah: opsi.jumlah },
        { akun: AKUN_DANA_CLEARING, arah: "kredit", jumlah: opsi.jumlah },
      ],
    });
    const id = await ctx.db.insert("deposits", {
      danaId: opsi.danaId,
      jumlah: opsi.jumlah,
      referensiTransfer: "TEST-REF",
      status: "terverifikasi",
      jalur: "manual",
      metodePembayaran: "transfer",
      tanggalTransfer: opsi.mulai,
      statusPencocokan: "dicocokkan",
      dikreditkanPada: opsi.mulai,
      nomorReferensi: "DEP-TEST",
      tenorBulan: opsi.tenorBulan,
      caraCairKeuntungan: opsi.caraCair,
      keuntunganDibayarkan: 0,
      jurnalGroupId: groupId,
    });
    return id;
  });
}

describe("mesin deposito — penguncian pokok", () => {
  it("pokok yang sedang berjalan tidak bisa ditarik", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Kunci", {
      email: "kunci@pindai.test",
      role: "dana",
    });
    const mulai = Date.now() - 5 * SEHARI;
    await buatSetoran(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 12,
      caraCair: "bulanan",
      mulai,
    });

    const r = await t.run((ctx) => rincianSaldoPendana(ctx, p.userId, {}));
    expect(r.saldo).toBe(1_000_000);
    expect(r.terkunciDeposito).toBe(1_000_000);
    expect(r.bisaDitarik).toBe(0);
  });

  it("penarikan ditolak selama pokok terkunci", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Tarik", {
      email: "tarik-kunci@pindai.test",
      role: "dana",
    });
    await buatSetoran(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 6,
      caraCair: "bulanan",
      mulai: Date.now() - SEHARI,
    });

    await expect(
      p.sesi.mutation(api.alokasiDana.requestWithdrawal, {
        jumlah: 500_000,
        namaBank: "BNI",
        nomorRekening: "1324167013",
      }),
    ).rejects.toThrow();
  });

  it("setelah tenor habis pokok kembali bisa ditarik", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Lunas", {
      email: "lunas@pindai.test",
      role: "dana",
    });
    // Tenor 1 bulan yang mulai 31 hari lalu: sudah lewat jatuh tempo.
    await buatSetoran(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 1,
      caraCair: "akhir",
      mulai: Date.now() - 31 * SEHARI,
    });

    const r = await t.run((ctx) => rincianSaldoPendana(ctx, p.userId, {}));
    expect(r.terkunciDeposito).toBe(0);
    expect(r.bisaDitarik).toBe(1_000_000);
  });
});

describe("mesin deposito — pembayaran keuntungan", () => {
  // Waktu dikunci ke 30 Desember 2026 10.00 WIB supaya tanggal siklus (30)
  // tidak bergantung pada hari saat tes dijalankan.
  const SEKARANG = DATE_WIB_UJI(2026, 12, 30, 10);
  const MULAI_SIKLUS = DATE_WIB_UJI(2026, 11, 30, 0);
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(SEKARANG));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("cara bulanan membayar bertahap, bukan sekaligus", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Bulanan", {
      email: "bulanan@pindai.test",
      role: "dana",
    });
    // Mulai tepat di tanggal siklus 30 Nov: siklus pertama (30 Des) penuh.
    const mulai = MULAI_SIKLUS;
    const id = await buatSetoran(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 3,
      caraCair: "bulanan",
      mulai,
    });

    const hasil = await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});
    expect(hasil.jumlahSetoran).toBe(1);
    // 1 siklus x Rp235.000 (tarif 23,5% tenor 3 bulan).
    expect(hasil.totalDibayar).toBe(235_000);

    const d = await t.run((ctx) => ctx.db.get(id));
    expect(d?.keuntunganDibayarkan).toBe(235_000);
    // Pokok TIDAK ikut dibayar — hanya keuntungan.
    const r = await t.run((ctx) => rincianSaldoPendana(ctx, p.userId, {}));
    expect(r.saldo).toBe(1_235_000);
  });

  it("cron berulang tidak membayar dua kali", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Idempoten", {
      email: "idempoten@pindai.test",
      role: "dana",
    });
    const id = await buatSetoran(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 3,
      caraCair: "bulanan",
      mulai: MULAI_SIKLUS,
    });

    await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});
    const kedua = await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});
    const ketiga = await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});

    expect(kedua.totalDibayar).toBe(0);
    expect(ketiga.totalDibayar).toBe(0);
    const d = await t.run((ctx) => ctx.db.get(id));
    expect(d?.keuntunganDibayarkan).toBe(235_000);
  });

  it("keuntungan tidak pernah melebihi hak penuh selama tenor", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Batas", {
      email: "batas@pindai.test",
      role: "dana",
    });
    // Mulai 400 hari lalu: jauh melewati tenor 3 bulan (90 hari).
    const id = await buatSetoran(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 3,
      caraCair: "bulanan",
      mulai: Date.now() - 400 * SEHARI,
    });

    // Jalankan beberapa kali: cron yang telat berhari-hari pun tidak boleh
    // melampaui hak.
    for (let i = 0; i < 3; i++) {
      await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});
    }

    const d = await t.run((ctx) => ctx.db.get(id));
    const penuh = d === null ? 0 : keuntunganPenuh(d);
    expect(penuh).toBe(235_000 * 3);
    expect(d?.keuntunganDibayarkan).toBe(penuh);
  });

  it("cara akhir baru dibayar saat jatuh tempo sebesar hak penuh", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Akhir", {
      email: "akhir@pindai.test",
      role: "dana",
    });
    // Belum jatuh tempo.
    const belum = await buatSetoran(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 3,
      caraCair: "akhir",
      mulai: Date.now() - SIKLUS - SEHARI,
    });
    const hasil1 = await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});
    expect(hasil1.totalDibayar).toBe(0);
    const d1 = await t.run((ctx) => ctx.db.get(belum));
    expect(d1?.keuntunganDibayarkan).toBe(0);

    // Sudah jatuh tempo (3 bulan = 90 hari).
    const p2 = await siapkanPengguna(t, "Pendana Akhir 2", {
      email: "akhir2@pindai.test",
      role: "dana",
    });
    const sudah = await buatSetoran(t, {
      danaId: p2.userId,
      jumlah: 1_000_000,
      tenorBulan: 1,
      caraCair: "akhir",
      mulai: Date.now() - 31 * SEHARI,
    });
    const hasil2 = await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});
    expect(hasil2.totalDibayar).toBe(235_000);
    const d2 = await t.run((ctx) => ctx.db.get(sudah));
    expect(d2?.keuntunganDibayarkan).toBe(235_000);
  });

  it("ledger tetap seimbang setelah pembayaran", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Ledger", {
      email: "ledger@pindai.test",
      role: "dana",
    });
    await buatSetoran(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 3,
      caraCair: "bulanan",
      mulai: MULAI_SIKLUS,
    });
    await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});

    const totals = await t.run(async (ctx) => {
      const { ledgerTotals } = await import("./ledger");
      return await ledgerTotals(ctx);
    });
    expect(totals.totalDebit).toBe(totals.totalKredit);
  });
});

describe("mesin deposito — perhitungan murni", () => {
  it("keuntunganPenuh = per siklus x tenor", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Hitung", {
      email: "hitung@pindai.test",
      role: "dana",
    });
    const id = await buatSetoran(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 6,
      caraCair: "bulanan",
      mulai: Date.now(),
    });
    const d = await t.run((ctx) => ctx.db.get(id));
    if (d === null) throw new Error("setoran tidak ada");
    // Tenor 6 bulan tarif 24% -> Rp240.000 x 6 = Rp1.440.000.
    expect(keuntunganPenuh(d)).toBe(1_440_000);
    expect(jatuhTempoDeposit(d)).toBe(
      (d.tanggalTransfer ?? 0) + 6 * SIKLUS,
    );
    expect(keuntunganSeharusnya(d, Date.now())).toBe(0);
  });
});
