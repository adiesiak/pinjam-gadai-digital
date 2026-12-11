/**
 * TES ARAH LEDGER — ditulis SEBELUM kode pembayaran imbal hasil.
 *
 * Berkas ini tidak menguji fitur; ia mengunci ATURAN AKUNTANSI supaya
 * implementasi tidak bisa menebak arah. Kesalahan arah di sini bukan sekadar
 * tes merah: jurnal menjadi tidak seimbang, `appendJournal` menolak, dan
 * SELURUH mutation di-rollback — pembayaran imbal hasil gagal total.
 *
 * ATURAN (dibaca dari `ledger.ts` dan dibuktikan lewat tes di bawah):
 *
 *   Dompet pendana (`dana:WALLET:<id>`)
 *     DEBIT  menambah saldo pendana   (uang MASUK ke pendana)
 *     KREDIT mengurangi saldo pendana (uang KELUAR dari pendana)
 *
 *   Akun sumber dana (`platform:DANA_CLEARING`, `PLATFORM_SPREAD_MARGIN`)
 *     KREDIT menambah saldo sumber    (uang MASUK ke sumber)
 *     DEBIT  mengurangi saldo sumber  (uang KELUAR dari sumber)
 *
 * Maka pembayaran imbal hasil dari sumber mana pun SELALU berbentuk:
 *     dompet pendana : DEBIT
 *     akun sumber    : KREDIT
 * yaitu bentuk yang sama dengan pencairan setoran, dan seimbang.
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { AKUN_DANA_CLEARING, AKUN_PLATFORM_SPREAD, appendJournal, akunDompetDana } from "./ledger";
import schema from "./schema";
import { modules } from "./test.setup";
import { siapkanPengguna } from "./test.helpers";

describe("aturan arah ledger", () => {
  it("dompet pendana: debit menambah, kredit mengurangi", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Arah", {
      email: "arah@pindai.test",
      role: "dana",
    });
    const akunDompet = akunDompetDana(p.userId);

    const saldoDompet = () =>
      t.run(async (ctx) => {
        const { danaWalletBalance } = await import("./ledger");
        return await danaWalletBalance(ctx, p.userId);
      });

    expect(await saldoDompet()).toBe(0);

    await t.run(async (ctx) => {
      await appendJournal(ctx, {
        jenis: "deposit",
        keterangan: "tes debit dompet",
        aktor: "tes",
        lines: [
          { akun: akunDompet, arah: "debit", jumlah: 500_000 },
          { akun: AKUN_DANA_CLEARING, arah: "kredit", jumlah: 500_000 },
        ],
      });
    });
    expect(await saldoDompet()).toBe(500_000);

    await t.run(async (ctx) => {
      await appendJournal(ctx, {
        jenis: "withdrawal",
        keterangan: "tes kredit dompet",
        aktor: "tes",
        lines: [
          { akun: akunDompet, arah: "kredit", jumlah: 200_000 },
          { akun: AKUN_DANA_CLEARING, arah: "debit", jumlah: 200_000 },
        ],
      });
    });
    expect(await saldoDompet()).toBe(300_000);
  });

  it("akun kliring: kredit menambah, debit mengurangi", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Kliring Arah", {
      email: "kliring-arah@pindai.test",
      role: "dana",
    });

    const saldoKliring = () =>
      t.run(async (ctx) => {
        const entries = await ctx.db
          .query("ledger_entries")
          .withIndex("by_akun", (q) => q.eq("akun", AKUN_DANA_CLEARING))
          .collect();
        return entries.reduce(
          (n, e) => n + (e.arah === "kredit" ? e.jumlah : -e.jumlah),
          0,
        );
      });

    // Setoran: pendana menyetor -> kliring bertambah lewat KREDIT.
    await t.run(async (ctx) => {
      await appendJournal(ctx, {
        jenis: "deposit",
        keterangan: "setoran",
        aktor: "tes",
        lines: [
          { akun: akunDompetDana(p.userId), arah: "debit", jumlah: 1_000_000 },
          { akun: AKUN_DANA_CLEARING, arah: "kredit", jumlah: 1_000_000 },
        ],
      });
    });
    expect(await saldoKliring()).toBe(1_000_000);

    // Imbal hasil dibayar: kliring harus BERKURANG. Mencoba dengan DEBIT pada
    // kliring berarti dua sisi debit (dompet juga debit) — jurnal tidak seimbang
    // dan `appendJournal` menolaknya. Itulah bukti kedua: arah pembayaran TIDAK
    // boleh memakai debit pada akun sumber; pasangannya harus kredit.
    await expect(
      t.run(async (ctx) => {
        await appendJournal(ctx, {
          jenis: "deposit_yield",
          keterangan: "imbal hasil (jurnal salah, harus ditolak)",
          aktor: "platform",
          lines: [
            { akun: akunDompetDana(p.userId), arah: "debit", jumlah: 235_000 },
            { akun: AKUN_DANA_CLEARING, arah: "debit", jumlah: 235_000 },
          ],
        });
      }),
    ).rejects.toThrow(/tidak seimbang|total debit atau kredit nol/i);

    // Saldo tetap 1.000.000 karena jurnal gagal dan di-rollback.
    expect(await saldoKliring()).toBe(1_000_000);
  });

  it("pembayaran imbal hasil memakai bentuk dompet debit + sumber kredit", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Bayar", {
      email: "bayar-arah@pindai.test",
      role: "dana",
    });

    await t.run(async (ctx) => {
      await appendJournal(ctx, {
        jenis: "deposit_yield",
        keterangan: "imbal hasil dari kliring",
        aktor: "platform",
        lines: [
          { akun: akunDompetDana(p.userId), arah: "debit", jumlah: 235_000 },
          { akun: AKUN_DANA_CLEARING, arah: "kredit", jumlah: 235_000 },
        ],
      });
    });

    const hasil = await t.run(async (ctx) => {
      const { danaWalletBalance } = await import("./ledger");
      const dompet = await danaWalletBalance(ctx, p.userId);
      const entries = await ctx.db
        .query("ledger_entries")
        .withIndex("by_akun", (q) => q.eq("akun", AKUN_DANA_CLEARING))
        .collect();
      const kliring = entries.reduce(
        (n, e) => n + (e.arah === "kredit" ? e.jumlah : -e.jumlah),
        0,
      );
      return { dompet, kliring };
    });

    // Pendana bertambah 235.000; kliring menjadi +235.000 (uang masuk, bukan
    // keluar). Karena itu memakai kliring untuk MEMBAYAR mengurangi angka ini
    // lewat DEBIT pada jurnal terpisah — bukan dengan membalik arah kredit.
    expect(hasil.dompet).toBe(235_000);
    expect(hasil.kliring).toBe(235_000);
  });

  it("subsidi dari marjin platform: dompet debit + marjin kredit", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Subsidi Arah", {
      email: "subsidi-arah@pindai.test",
      role: "dana",
    });

    // Marjin platform diisi dulu.
    await t.run(async (ctx) => {
      await appendJournal(ctx, {
        jenis: "platform_spread",
        keterangan: "pendapatan",
        aktor: "platform",
        lines: [
          { akun: "pinjaman:tes", arah: "debit", jumlah: 9_000_000 },
          { akun: AKUN_PLATFORM_SPREAD, arah: "kredit", jumlah: 9_000_000 },
        ],
      });
    });

    await t.run(async (ctx) => {
      await appendJournal(ctx, {
        jenis: "deposit_yield",
        keterangan: "imbal hasil dari subsidi",
        aktor: "platform",
        lines: [
          { akun: akunDompetDana(p.userId), arah: "debit", jumlah: 135_000 },
          { akun: AKUN_PLATFORM_SPREAD, arah: "kredit", jumlah: 135_000 },
        ],
      });
    });

    const hasil = await t.run(async (ctx) => {
      const { danaWalletBalance } = await import("./ledger");
      const dompet = await danaWalletBalance(ctx, p.userId);
      const entries = await ctx.db
        .query("ledger_entries")
        .withIndex("by_akun", (q) => q.eq("akun", AKUN_PLATFORM_SPREAD))
        .collect();
      const marjin = entries.reduce(
        (n, e) => n + (e.arah === "kredit" ? e.jumlah : -e.jumlah),
        0,
      );
      return { dompet, marjin };
    });
    expect(hasil.dompet).toBe(135_000);
    expect(hasil.marjin).toBe(9_135_000);
  });
});
