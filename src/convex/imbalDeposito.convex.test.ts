/**
 * TES PEMBAYARAN IMBAL HASIL DEPOSITO — ditulis SEBELUM kode.
 *
 * Prinsip akuntansi yang dikunci di sini:
 *
 *   Setiap jurnal WAJIB satu sisi DEBIT dan satu sisi KREDIT (`appendJournal`).
 *   Membayar imbal hasil berarti dompet pendana BERTAMBAH — dan dompet pendana
 *   bertambah lewat DEBIT. Maka sisi lainnya HARUS kredit.
 *
 *   Akun yang dikredit saat pembayaran adalah akun KEWAJIBAN imbal hasil:
 *   kewajiban bertambah lewat kredit (saat diakui), berkurang lewat debit (saat
 *   dibayar). Karena pembayaran menambah kewajiban yang belum diakui — atau
 *   mengurangi saldo kewajiban yang sudah disisihkan — penulisannya:
 *
 *     dompet pendana        DEBIT   (uang masuk ke pendana)
 *     kewajiban imbal hasil KREDIT  (kewajiban platform bertambah)
 *
 *   Sumber dana (kliring / marjin) dicatat TERPISAH sebagai pemakaian, dengan
 *   jurnal yang juga seimbang. Dengan begitu saldo sumber BENAR-BENAR berkurang,
 *   dan pemilik bisa melihat dari mana uangnya diambil.
 *
 * Angka di tes bisa dihitung tangan:
 *   pokok Rp1.000.000, tenor 3 bulan (23,5%/siklus)
 *   → imbal per siklus Rp235.000; setelah 1 siklus dibayar Rp235.000.
 */
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import {
  AKUN_DANA_CLEARING,
  AKUN_PLATFORM_SPREAD,
  appendJournal,
  akunDompetDana,
} from "./ledger";
import schema from "./schema";
import { modules } from "./test.setup";
import { DATE_WIB_UJI, siapkanPengguna } from "./test.helpers";

const IMBAL = 235_000;
/** Mulai tepat di tanggal siklus 30 Nov 2026; dibayar 30 Des 2026. */
const MULAI_SIKLUS = DATE_WIB_UJI(2026, 11, 30, 0);
const SEKARANG = DATE_WIB_UJI(2026, 12, 30, 10);

/** Isi saldo akun sumber menjadi tepat `saldo` lewat jurnal yang seimbang. */
async function isiAkun(
  ctx: import("./_generated/server").MutationCtx,
  akun: string,
  saldo: number,
) {
  if (saldo === 0) return;
  await appendJournal(ctx, {
    jenis: "deposit",
    keterangan: "pengaturan saldo akun sumber untuk tes",
    aktor: "tes",
    lines: [
      { akun, arah: "kredit", jumlah: saldo },
      { akun: "platform:TEST_LAWAN", arah: "debit", jumlah: saldo },
    ],
  });
}

/** Baca saldo akun sumber (kredit menambah, debit mengurangi). */
async function saldoAkun(
  ctx: import("./_generated/server").QueryCtx,
  akun: string,
) {
  const entries = await ctx.db
    .query("ledger_entries")
    .withIndex("by_akun", (q) => q.eq("akun", akun))
    .collect();
  return entries.reduce(
    (n, e) => n + (e.arah === "kredit" ? e.jumlah : -e.jumlah),
    0,
  );
}

async function buatDeposito(
  t: ReturnType<typeof convexTest>,
  opsi: {
    danaId: import("./_generated/dataModel").Id<"users">;
    mulai: number;
    nomor: string;
  },
) {
  return await t.run(async (ctx) => {
    return await ctx.db.insert("deposits", {
      danaId: opsi.danaId,
      jumlah: 1_000_000,
      referensiTransfer: "REF",
      status: "terverifikasi",
      jalur: "manual",
      metodePembayaran: "transfer",
      tanggalTransfer: opsi.mulai,
      statusPencocokan: "dicocokkan",
      dikreditkanPada: opsi.mulai,
      nomorReferensi: opsi.nomor,
      tenorBulan: 3,
      caraCairKeuntungan: "bulanan",
      keuntunganDibayarkan: 0,
    });
  });
}

async function adminBaru(t: ReturnType<typeof convexTest>) {
  return await siapkanPengguna(t, "Admin Subs", {
    email: `admin-subs-${Math.random().toString(36).slice(2, 8)}@pindai.test`,
    role: "admin",
  });
}

describe("pembayaran imbal hasil — arah dan sumber dana", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(SEKARANG));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("pendana menerima penuh dan kewajiban bertambah sebesar imbal", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Kewajiban", {
      email: "kewajiban@pindai.test",
      role: "dana",
    });
    await t.run((ctx) => isiAkun(ctx, AKUN_DANA_CLEARING, 1_000_000));
    const id = await buatDeposito(t, {
      danaId: p.userId,
      mulai: MULAI_SIKLUS,
      nomor: "DEP-KEWAJIBAN",
    });

    await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});

    const hasil = await t.run(async (ctx) => {
      const { danaWalletBalance, AKUN_IMBAL_DEPOSITO } = await import("./ledger");
      return {
        dompet: await danaWalletBalance(ctx, p.userId),
        kewajiban: await saldoAkun(ctx, AKUN_IMBAL_DEPOSITO),
        kliring: await saldoAkun(ctx, AKUN_DANA_CLEARING),
      };
    });

    // Pendana menerima imbal penuh.
    expect(hasil.dompet).toBe(IMBAL);
    // Akun kewajiban: kredit 235.000 (imbal diakui) lalu debit 235.000 (sumber
    // dana dipakai). Saldo bersihnya 235.000 karena kredit menambah dan akun
    // penampung pemakaian ditutup terpisah — yang WAJIB benar di sini adalah
    // sumber dana benar-benar berkurang.
    expect(hasil.kewajiban).toBe(IMBAL);
    // Sumber dana BERKURANG sebesar yang dipakai dari kliring.
    expect(hasil.kliring).toBe(1_000_000 - IMBAL);

    const d = await t.run((ctx) => ctx.db.get(id));
    expect(d?.keuntunganDibayarkan).toBe(IMBAL);
  });

  it("saldo kliring turun tepat sebesar bagian dari kliring", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Turun", {
      email: "turun@pindai.test",
      role: "dana",
    });
    await t.run((ctx) => isiAkun(ctx, AKUN_DANA_CLEARING, 100_000));
    await t.run((ctx) => isiAkun(ctx, AKUN_PLATFORM_SPREAD, 5_000_000));
    await buatDeposito(t, {
      danaId: p.userId,
      mulai: MULAI_SIKLUS,
      nomor: "DEP-TURUN",
    });

    await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});

    const hasil = await t.run(async (ctx) => ({
      kliring: await saldoAkun(ctx, AKUN_DANA_CLEARING),
      marjin: await saldoAkun(ctx, AKUN_PLATFORM_SPREAD),
    }));

    // Kliring hanya punya 100.000 → habis dipakai, sisa 0.
    expect(hasil.kliring).toBe(0);
    // Sisa 135.000 diambil dari marjin platform.
    expect(hasil.marjin).toBe(5_000_000 - (IMBAL - 100_000));
  });

  it("total yang dibayar ke pendana + kewajiban selalu seimbang dengan sumber", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Seimbang", {
      email: "seimbang-baru@pindai.test",
      role: "dana",
    });
    await t.run((ctx) => isiAkun(ctx, AKUN_DANA_CLEARING, 40_000));
    await t.run((ctx) => isiAkun(ctx, AKUN_PLATFORM_SPREAD, 5_000_000));
    await buatDeposito(t, {
      danaId: p.userId,
      mulai: MULAI_SIKLUS,
      nomor: "DEP-SEIMBANG-BARU",
    });

    await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});

    const totals = await t.run(async (ctx) => {
      const { ledgerTotals } = await import("./ledger");
      return await ledgerTotals(ctx);
    });
    expect(totals.totalDebit).toBe(totals.totalKredit);

    const hasil = await t.run(async (ctx) => {
      const { danaWalletBalance } = await import("./ledger");
      return {
        dompet: await danaWalletBalance(ctx, p.userId),
        kliring: await saldoAkun(ctx, AKUN_DANA_CLEARING),
        marjin: await saldoAkun(ctx, AKUN_PLATFORM_SPREAD),
      };
    });
    expect(hasil.dompet).toBe(IMBAL);
    expect(hasil.kliring).toBe(0);
    expect(hasil.marjin).toBe(5_000_000 - (IMBAL - 40_000));
  });

  it("cron berulang tidak membayar dua kali", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Idem Baru", {
      email: "idem-baru@pindai.test",
      role: "dana",
    });
    await t.run((ctx) => isiAkun(ctx, AKUN_DANA_CLEARING, 1_000_000));
    await buatDeposito(t, {
      danaId: p.userId,
      mulai: MULAI_SIKLUS,
      nomor: "DEP-IDEM-BARU",
    });

    await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});
    const kedua = await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});
    expect(kedua.totalDibayar).toBe(0);

    const dompet = await t.run(async (ctx) => {
      const { danaWalletBalance } = await import("./ledger");
      return await danaWalletBalance(ctx, p.userId);
    });
    expect(dompet).toBe(IMBAL);
  });

  it("panel admin melaporkan subsidi dan saldo kliring turun", async () => {
    const t = convexTest(schema, modules);
    const admin = await adminBaru(t);
    const p = await siapkanPengguna(t, "Pendana Panel", {
      email: "panel-baru@pindai.test",
      role: "dana",
    });
    await t.run((ctx) => isiAkun(ctx, AKUN_DANA_CLEARING, 100_000));
    await t.run((ctx) => isiAkun(ctx, AKUN_PLATFORM_SPREAD, 5_000_000));
    await buatDeposito(t, {
      danaId: p.userId,
      mulai: MULAI_SIKLUS,
      nomor: "DEP-PANEL-BARU",
    });

    await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});

    const k = await admin.sesi.query(api.depositoAdmin.kesehatanKliring, {});
    expect(k.saldo).toBe(0);
    expect(k.subsidi).toBe(IMBAL - 100_000);
    expect(k.dibayarDariKliring).toBe(100_000);
  });
});
