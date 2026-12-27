/**
 * Uji INTEGRASI hook notifikasi WhatsApp deposito.
 *
 * Modul `notifikasiDeposito` sudah diuji langsung; berkas ini memastikan
 * pemanggilnya benar-benar menjadwalkan kabar pada tiga peristiwa uang:
 *   - setoran manual dikreditkan (`catatSetoranManual`),
 *   - imbal hasil dibayar (`bayarKeuntunganJatuhTempo`),
 *   - pokok dilepas saat jatuh tempo (`lepasPokokJatuhTempo`), sekali saja.
 */
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import { AKUN_DANA_CLEARING, appendJournal } from "./ledger";
import schema from "./schema";
import { modules } from "./test.setup";
import { DATE_WIB_UJI, siapkanPengguna } from "./test.helpers";

const TOKEN_UJI = "token-uji-hook-wa";
const ASLI_KEY = process.env.WHATSAPP_API_KEY;
const ASLI_FONNTE = process.env.FONNTE_TOKEN;
const ASLI_FETCH = globalThis.fetch;

type KeluarWa = { target: string; message: string };

function pasangGateway() {
  const keluar: KeluarWa[] = [];
  process.env.WHATSAPP_API_KEY = TOKEN_UJI;
  delete process.env.FONNTE_TOKEN;
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    const body = new URLSearchParams(String(init?.body ?? ""));
    keluar.push({
      target: body.get("target") ?? "",
      message: body.get("message") ?? "",
    });
    return new Response(
      JSON.stringify({ status: true, detail: "success! message in queue" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as unknown as typeof fetch;
  return keluar;
}

afterEach(() => {
  globalThis.fetch = ASLI_FETCH;
  if (ASLI_KEY === undefined) delete process.env.WHATSAPP_API_KEY;
  else process.env.WHATSAPP_API_KEY = ASLI_KEY;
  if (ASLI_FONNTE === undefined) delete process.env.FONNTE_TOKEN;
  else process.env.FONNTE_TOKEN = ASLI_FONNTE;
  vi.useRealTimers();
});

async function seedLingkungan(t: ReturnType<typeof convexTest>, adminEmail: string) {
  await t.run(async (ctx) => {
    await ctx.db.insert("systemConfig", {
      slot: "global",
      notifWhatsappAktif: true,
      notifEmailAktif: true,
      manualDepositEnabled: true,
      diperbaruiPada: Date.now(),
    });
    await ctx.db.insert("waSettings", {
      slot: "global",
      apiUrl: "https://api.fonnte.com/send",
      authHeader: "Authorization",
      authPrefix: "",
      fieldNomor: "target",
      fieldPesan: "message",
      aktif: true,
      templatesWa: {},
    });
  });
  const admin = await siapkanPengguna(t, "Admin WA Dep", {
    email: adminEmail,
    role: "admin",
  });
  const dana = await siapkanPengguna(t, "Rani Pendana", {
    email: `dana-${adminEmail}`,
    role: "dana",
  });
  await t.run((ctx) =>
    ctx.db.patch(dana.userId, {
      nomorWhatsApp: "081234567890",
      whatsappNotificationEnabled: true,
      notifWhatsapp: true,
    }),
  );
  return { admin, dana };
}

async function isiKliring(t: ReturnType<typeof convexTest>, jumlah: number) {
  await t.run(async (ctx) => {
    await appendJournal(ctx, {
      jenis: "deposit",
      keterangan: "saldo kliring untuk tes hook WA",
      aktor: "tes",
      lines: [
        { akun: AKUN_DANA_CLEARING, arah: "kredit", jumlah },
        { akun: "platform:TEST_LAWAN", arah: "debit", jumlah },
      ],
    });
  });
}

describe("hook notifikasi WhatsApp deposito", () => {
  it("catatSetoranManual mengirim kabar 'dikreditkan' ke nomor pendana", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(DATE_WIB_UJI(2026, 12, 30, 10)));
    const keluar = pasangGateway();
    const t = convexTest(schema, modules);
    const { admin, dana } = await seedLingkungan(t, "hook-kredit@pindai.test");

    const setoran = await admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
      danaId: dana.userId,
      jumlah: 1_000_000,
      metodePembayaran: "transfer",
      tanggalTransfer: DATE_WIB_UJI(2026, 12, 30, 9),
      referensiMutasi: "MUTASI-HOOK-001",
      tenorBulan: 1,
      caraCairKeuntungan: "akhir",
    });

    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(keluar).toHaveLength(1);
    expect(keluar[0].target).toBe("6281234567890");
    expect(keluar[0].message).toContain(setoran.nomorReferensi);
    expect(keluar[0].message).toContain("sudah dikreditkan");
    const logs = await t.run((ctx) => ctx.db.query("waLogs").collect());
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      jenis: "deposito_dikreditkan",
      status: "terkirim",
      kunci: "dikreditkan",
      depositId: setoran.depositId,
    });
  });

  it("imbal dibayar mengirim kabar sekali; cron berikutnya tidak mengirim lagi", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(DATE_WIB_UJI(2026, 12, 30, 10)));
    const keluar = pasangGateway();
    const t = convexTest(schema, modules);
    const { dana } = await seedLingkungan(t, "hook-imbal@pindai.test");
    await isiKliring(t, 5_000_000);
    // Mulai tepat 30 Nov: siklus pertama (30 Des) penuh Rp235.000.
    await t.run((ctx) =>
      ctx.db.insert("deposits", {
        danaId: dana.userId,
        jumlah: 1_000_000,
        referensiTransfer: "REF-HOOK-IMBAL",
        status: "terverifikasi",
        jalur: "manual",
        metodePembayaran: "transfer",
        tanggalTransfer: DATE_WIB_UJI(2026, 11, 30, 0),
        statusPencocokan: "dicocokkan",
        dikreditkanPada: DATE_WIB_UJI(2026, 11, 30, 0),
        nomorReferensi: "DEP-HOOK-IMBAL",
        tenorBulan: 3,
        caraCairKeuntungan: "bulanan",
        keuntunganDibayarkan: 0,
      }),
    );

    const r1 = await t.mutation(
      internal.depositoMesin.bayarKeuntunganJatuhTempo,
      {},
    );
    expect(r1.totalDibayar).toBe(235_000);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(keluar).toHaveLength(1);
    expect(keluar[0].message).toContain("DEP-HOOK-IMBAL");
    expect(keluar[0].message).toContain("imbal");
    expect(keluar[0].message).toContain("235.000");
    const logs = await t.run((ctx) => ctx.db.query("waLogs").collect());
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      jenis: "deposito_imbal_dibayar",
      status: "terkirim",
      kunci: "imbal:235000",
    });

    const r2 = await t.mutation(
      internal.depositoMesin.bayarKeuntunganJatuhTempo,
      {},
    );
    expect(r2.totalDibayar).toBe(0);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(keluar).toHaveLength(1);
  });

  it("jatuh tempo mengirim kabar pokok dilepas sekali, walau cron diulang", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(DATE_WIB_UJI(2026, 12, 30, 10)));
    const keluar = pasangGateway();
    const t = convexTest(schema, modules);
    const { dana } = await seedLingkungan(t, "hook-jt@pindai.test");
    await isiKliring(t, 5_000_000);
    const id = await t.run((ctx) =>
      ctx.db.insert("deposits", {
        danaId: dana.userId,
        jumlah: 2_000_000,
        referensiTransfer: "REF-HOOK-JT",
        status: "terverifikasi",
        jalur: "manual",
        metodePembayaran: "transfer",
        tanggalTransfer: DATE_WIB_UJI(2026, 11, 1, 0),
        statusPencocokan: "dicocokkan",
        dikreditkanPada: DATE_WIB_UJI(2026, 11, 1, 0),
        nomorReferensi: "DEP-HOOK-JT",
        tenorBulan: 1,
        caraCairKeuntungan: "akhir",
        keuntunganDibayarkan: 0,
      }),
    );

    // Cron imbal (07.05) membayar imbal penuh saat jatuh tempo.
    const bayar = await t.mutation(
      internal.depositoMesin.bayarKeuntunganJatuhTempo,
      {},
    );
    expect(bayar.totalDibayar).toBe(470_000);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(keluar).toHaveLength(1);
    expect(keluar[0].message).toContain("imbal");

    // Cron lepas pokok (07.10) mengabarkan jatuh tempo.
    const lepas1 = await t.mutation(
      internal.depositoMesin.lepasPokokJatuhTempo,
      {},
    );
    expect(lepas1.dilepas).toBe(2_000_000);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(keluar).toHaveLength(2);
    expect(keluar[1].message).toContain("DEP-HOOK-JT");
    expect(keluar[1].message).toContain("jatuh tempo");
    const sesudah = await t.run((ctx) => ctx.db.get(id));
    expect(sesudah?.pokokDilepasPada).toBeTypeOf("number");

    // Dijalankan ulang: tidak ada kabar kedua dan pokok tidak dilepas dua kali.
    const lepas2 = await t.mutation(
      internal.depositoMesin.lepasPokokJatuhTempo,
      {},
    );
    expect(lepas2.dilepas).toBe(0);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(keluar).toHaveLength(2);
  });
});
