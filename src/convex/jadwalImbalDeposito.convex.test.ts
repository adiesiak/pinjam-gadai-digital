/**
 * Uji JADWAL IMBAL DEPOSITO (vesting per batas siklus tanggal 30).
 *
 * Aturan pemilik yang dikunci:
 *   - imbal cair setiap TANGGAL 30 (kalender WIB; Februari = hari terakhir);
 *   - siklus pertama proporsional ("masuk tanggal 20 -> cair 10 hari");
 *   - siklus berikutnya penuh;
 *   - total seluruh baris = hak penuh, sisanya dilunasi saat jatuh tempo;
 *   - sebelum batas siklus pertama, belum ada hak yang cair (bukan akrual harian).
 */
import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  jadwalImbalDeposit,
  keuntunganPenuh,
  keuntunganSeharusnya,
} from "./depositoMesin";
import { AKUN_DANA_CLEARING, appendJournal } from "./ledger";
import schema from "./schema";
import { modules } from "./test.setup";
import { DATE_WIB_UJI, siapkanPengguna } from "./test.helpers";

async function buatDeposito(
  t: ReturnType<typeof convexTest>,
  danaId: Id<"users">,
  opsi: {
    mulai: number;
    tenorBulan: 1 | 3 | 6 | 8 | 12;
    caraCair?: "bulanan" | "akhir";
    jumlah?: number;
    nomor?: string;
  },
) {
  return await t.run((ctx) =>
    ctx.db.insert("deposits", {
      danaId,
      jumlah: opsi.jumlah ?? 1_000_000,
      referensiTransfer: "REF-JADWAL",
      status: "terverifikasi",
      jalur: "manual",
      metodePembayaran: "transfer",
      tanggalTransfer: opsi.mulai,
      statusPencocokan: "dicocokkan",
      dikreditkanPada: opsi.mulai,
      nomorReferensi: opsi.nomor ?? "DEP-JADWAL",
      tenorBulan: opsi.tenorBulan,
      caraCairKeuntungan: opsi.caraCair ?? "bulanan",
      keuntunganDibayarkan: 0,
    }),
  );
}

async function isiKliring(t: ReturnType<typeof convexTest>, jumlah: number) {
  await t.run(async (ctx) => {
    await appendJournal(ctx, {
      jenis: "deposit",
      keterangan: "saldo kliring untuk tes jadwal",
      aktor: "tes",
      lines: [
        { akun: AKUN_DANA_CLEARING, arah: "kredit", jumlah },
        { akun: "platform:TEST_LAWAN", arah: "debit", jumlah },
      ],
    });
  });
}

async function pemilik(t: ReturnType<typeof convexTest>) {
  const p = await siapkanPengguna(t, "Pendana Jadwal", {
    email: `jadwal-${Math.random().toString(36).slice(2, 8)}@pindai.test`,
    role: "dana",
  });
  return p.userId;
}

describe("jadwal imbal — tenor 3 mulai 20 Oktober", () => {
  it("siklus pertama 10/30, dua siklus penuh, lalu pelunasan di jatuh tempo", async () => {
    const t = convexTest(schema, modules);
    const danaId = await pemilik(t);
    const mulai = DATE_WIB_UJI(2026, 10, 20, 0);
    const id = await buatDeposito(t, danaId, { mulai, tenorBulan: 3 });
    const d = await t.run((ctx) => ctx.db.get(id));
    if (d === null) throw new Error("deposito tidak ada");

    const jadwal = jadwalImbalDeposit(d);
    expect(jadwal.map((j) => j.jenis)).toEqual([
      "siklus",
      "siklus",
      "siklus",
      "pelunasan",
    ]);
    expect(jadwal.map((j) => j.tanggal)).toEqual([
      DATE_WIB_UJI(2026, 10, 30, 0),
      DATE_WIB_UJI(2026, 11, 30, 0),
      DATE_WIB_UJI(2026, 12, 30, 0),
      DATE_WIB_UJI(2027, 1, 18, 0),
    ]);
    expect(jadwal.map((j) => j.jumlah)).toEqual([
      78_333, 235_000, 235_000, 156_667,
    ]);
    expect(jadwal[0].parsial).toBe(true);
    expect(jadwal[3].parsial).toBe(false);
    expect(jadwal.reduce((n, j) => n + j.jumlah, 0)).toBe(705_000);
    expect(jadwal[jadwal.length - 1].kumulatif).toBe(keuntunganPenuh(d));

    // Sebelum batas siklus pertama: belum ada yang cair.
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2026, 10, 29, 23))).toBe(0);
    // Tepat pada tanggal 30: siklus pertama cair.
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2026, 10, 30, 0))).toBe(78_333);
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2026, 11, 29, 23))).toBe(78_333);
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2026, 11, 30, 0))).toBe(313_333);
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2026, 12, 30, 0))).toBe(548_333);
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2027, 1, 17, 23))).toBe(548_333);
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2027, 1, 18, 0))).toBe(705_000);
  });
});

describe("jadwal imbal — tenor 1 mulai 10 Desember", () => {
  it("20/30 bagian di 30 Des, sisanya dilunasi 9 Jan", async () => {
    const t = convexTest(schema, modules);
    const danaId = await pemilik(t);
    const id = await buatDeposito(t, danaId, {
      mulai: DATE_WIB_UJI(2026, 12, 10, 0),
      tenorBulan: 1,
    });
    const d = await t.run((ctx) => ctx.db.get(id));
    if (d === null) throw new Error("deposito tidak ada");

    const jadwal = jadwalImbalDeposit(d);
    expect(jadwal.map((j) => j.tanggal)).toEqual([
      DATE_WIB_UJI(2026, 12, 30, 0),
      DATE_WIB_UJI(2027, 1, 9, 0),
    ]);
    expect(jadwal.map((j) => j.jumlah)).toEqual([156_666, 78_334]);
    expect(jadwal.reduce((n, j) => n + j.jumlah, 0)).toBe(235_000);
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2026, 12, 29, 23))).toBe(0);
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2026, 12, 30, 0))).toBe(156_666);
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2027, 1, 9, 0))).toBe(235_000);
  });
});

describe("jadwal imbal — mulai tepat di tanggal 30", () => {
  it("tenor 3 mulai 30 Nov: 30 Des, 30 Jan, lalu pelunasan 28 Feb", async () => {
    const t = convexTest(schema, modules);
    const danaId = await pemilik(t);
    const id = await buatDeposito(t, danaId, {
      mulai: DATE_WIB_UJI(2026, 11, 30, 0),
      tenorBulan: 3,
    });
    const d = await t.run((ctx) => ctx.db.get(id));
    if (d === null) throw new Error("deposito tidak ada");

    const jadwal = jadwalImbalDeposit(d);
    expect(jadwal.map((j) => j.tanggal)).toEqual([
      DATE_WIB_UJI(2026, 12, 30, 0),
      DATE_WIB_UJI(2027, 1, 30, 0),
      DATE_WIB_UJI(2027, 2, 28, 0),
    ]);
    expect(jadwal.map((j) => j.jumlah)).toEqual([235_000, 235_000, 235_000]);
    expect(jadwal.map((j) => j.jenis)).toEqual([
      "siklus",
      "siklus",
      "pelunasan",
    ]);
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2027, 1, 30, 0))).toBe(470_000);
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2027, 2, 28, 0))).toBe(705_000);
  });
});

describe("jadwal imbal — Februari pendek dan siklus yang terpotong jatuh tempo", () => {
  it("mulai 31 Jan: siklus pertama 28/29 bagian, pelunasan menutup kekurangan", async () => {
    const t = convexTest(schema, modules);
    const danaId = await pemilik(t);
    const id = await buatDeposito(t, danaId, {
      mulai: DATE_WIB_UJI(2026, 1, 31, 0),
      tenorBulan: 3,
    });
    const d = await t.run((ctx) => ctx.db.get(id));
    if (d === null) throw new Error("deposito tidak ada");

    const jadwal = jadwalImbalDeposit(d);
    expect(jadwal.map((j) => j.tanggal)).toEqual([
      DATE_WIB_UJI(2026, 2, 28, 0),
      DATE_WIB_UJI(2026, 3, 30, 0),
      DATE_WIB_UJI(2026, 4, 30, 0),
      DATE_WIB_UJI(2026, 5, 1, 0),
    ]);
    expect(jadwal.map((j) => j.jumlah)).toEqual([
      226_896, 235_000, 235_000, 8_104,
    ]);
    expect(jadwal.reduce((n, j) => n + j.jumlah, 0)).toBe(705_000);
  });

  it("mulai 1 Okt: batas 30 Des yang bertepatan dengan jatuh tempo digabung ke pelunasan", async () => {
    const t = convexTest(schema, modules);
    const danaId = await pemilik(t);
    const id = await buatDeposito(t, danaId, {
      mulai: DATE_WIB_UJI(2026, 10, 1, 0),
      tenorBulan: 3,
    });
    const d = await t.run((ctx) => ctx.db.get(id));
    if (d === null) throw new Error("deposito tidak ada");

    const jadwal = jadwalImbalDeposit(d);
    expect(jadwal.map((j) => j.tanggal)).toEqual([
      DATE_WIB_UJI(2026, 10, 30, 0),
      DATE_WIB_UJI(2026, 11, 30, 0),
      DATE_WIB_UJI(2026, 12, 30, 0),
    ]);
    expect(jadwal.map((j) => j.jumlah)).toEqual([227_166, 235_000, 242_834]);
    expect(jadwal[2].jenis).toBe("pelunasan");
    expect(jadwal.reduce((n, j) => n + j.jumlah, 0)).toBe(705_000);
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2026, 12, 30, 0))).toBe(705_000);
  });
});

describe("jadwal imbal — cara cair akhir", () => {
  it("satu baris pelunasan di jatuh tempo sebesar hak penuh", async () => {
    const t = convexTest(schema, modules);
    const danaId = await pemilik(t);
    const mulai = DATE_WIB_UJI(2026, 10, 20, 0);
    const id = await buatDeposito(t, danaId, {
      mulai,
      tenorBulan: 3,
      caraCair: "akhir",
      jumlah: 2_000_000,
      nomor: "DEP-AKHIR",
    });
    const d = await t.run((ctx) => ctx.db.get(id));
    if (d === null) throw new Error("deposito tidak ada");

    const jadwal = jadwalImbalDeposit(d);
    expect(jadwal).toHaveLength(1);
    expect(jadwal[0]).toMatchObject({
      jenis: "pelunasan",
      siklus: null,
      tanggal: DATE_WIB_UJI(2027, 1, 18, 0),
      jumlah: 1_410_000,
      kumulatif: 1_410_000,
      parsial: false,
    });
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2027, 1, 17, 23))).toBe(0);
    expect(keuntunganSeharusnya(d, DATE_WIB_UJI(2027, 1, 18, 0))).toBe(1_410_000);
  });
});

describe("pembayaran mengikuti jadwal (multi-siklus)", () => {
  it("cron membayar tiap batas siklus dan tidak pernah membayar dua kali", async () => {
    vi.useFakeTimers();
    try {
      const t = convexTest(schema, modules);
      await isiKliring(t, 5_000_000);
      const danaId = await pemilik(t);
      const id = await buatDeposito(t, danaId, {
        mulai: DATE_WIB_UJI(2026, 11, 30, 0),
        tenorBulan: 3,
      });

      vi.setSystemTime(new Date(DATE_WIB_UJI(2026, 12, 30, 10)));
      const r1 = await t.mutation(
        internal.depositoMesin.bayarKeuntunganJatuhTempo,
        {},
      );
      expect(r1.totalDibayar).toBe(235_000);

      vi.setSystemTime(new Date(DATE_WIB_UJI(2027, 1, 30, 10)));
      const r2 = await t.mutation(
        internal.depositoMesin.bayarKeuntunganJatuhTempo,
        {},
      );
      expect(r2.totalDibayar).toBe(235_000);

      // Jalankan lagi di tanggal yang sama: tidak membayar dua kali.
      const r2ulang = await t.mutation(
        internal.depositoMesin.bayarKeuntunganJatuhTempo,
        {},
      );
      expect(r2ulang.totalDibayar).toBe(0);

      vi.setSystemTime(new Date(DATE_WIB_UJI(2027, 2, 28, 10)));
      const r3 = await t.mutation(
        internal.depositoMesin.bayarKeuntunganJatuhTempo,
        {},
      );
      expect(r3.totalDibayar).toBe(235_000);
      const d = await t.run((ctx) => ctx.db.get(id));
      expect(d?.keuntunganDibayarkan).toBe(705_000);
    } finally {
      vi.useRealTimers();
    }
  });
});
