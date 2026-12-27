/**
 * Tes KABAR WHATSAPP DEPOSITO PENDANA (convex-test + vitest).
 *
 * Yang dijaga lewat action yang sama dengan yang dipanggil hook:
 *  - tiga peristiwa (`dikreditkan`, `imbal_dibayar`, `jatuh_tempo`) mengirim
 *    satu pesan ke nomor pendana dan tercatat di `waLogs` dengan kunci sendiri;
 *  - panggilan kedua untuk peristiwa yang sama tidak mengirim lagi;
 *  - `imbal_dibayar` memakai kunci kumulatif sehingga pembayaran berikutnya
 *    tetap mendapat kabar sendiri;
 *  - pesan memuat identitas PINDAI, nama pendana, referensi, nominal, tenor,
 *    tanpa data sensitif dan tanpa em dash;
 *  - kanal nonaktif berhenti tanpa fetch/log/klaim;
 *  - tanpa nomor mencatat `tanpa_nomor` tanpa fetch;
 *  - settings nonaktif menutup klaim sebagai `dinonaktifkan` tanpa fetch;
 *  - API key kosong / gateway gagal menjadi `gagal` tanpa melempar;
 *  - setoran tanpa tenor dan deposit yang hilang menjadi `bukan_deposito`.
 *
 * Gateway diganti `globalThis.fetch`, jadi yang diperiksa adalah permintaan
 * yang benar-benar keluar. Env dan fetch dipulihkan di `afterEach`.
 *
 * Menjalankan: bunx vitest run src/convex/notifikasiDeposito.convex.test.ts
 */
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { siapkanPengguna, type KonteksUji } from "./test.helpers";
import { modules } from "./test.setup";
import {
  susunPesanNotifikasiDeposito,
  type DataPesanNotifikasiDeposito,
} from "./notifikasiDeposito";
import { TARIF_PER_SIKLUS } from "../lib/depositoPendana";

const HARI_MS = 86_400_000;
const TENOR_BULAN = 3;
const TOKEN_UJI = "token-uji-wa-deposito";
const NOMOR_PENDANA = "6281234567890";
/** 15 Januari 2026, 12.00 WIB. Tanggal tetap supaya isi pesan deterministik. */
const MULAI = Date.UTC(2026, 0, 15, 5, 0, 0);
const JATUH_TEMPO = MULAI + TENOR_BULAN * 30 * HARI_MS;

const ASLI_WHATSAPP_API_KEY = process.env.WHATSAPP_API_KEY;
const ASLI_FONNTE_TOKEN = process.env.FONNTE_TOKEN;
const ASLI_FETCH = globalThis.fetch;

type KeluarWa = { target: string; message: string };

/**
 * Gateway Fonnte palsu. Token dibaca dari `WHATSAPP_API_KEY` (nama utama yang
 * dipakai panel admin), jadi `FONNTE_TOKEN` sengaja dihapus. Selalu dipulihkan
 * lewat `pulihkan()` dan `afterEach`.
 */
function pasangGateway(
  opsi: { token?: string | null; respons?: () => Response } = {},
) {
  const asli = globalThis.fetch;
  const keluar: KeluarWa[] = [];
  if (opsi.token === null) {
    delete process.env.WHATSAPP_API_KEY;
    delete process.env.FONNTE_TOKEN;
  } else {
    process.env.WHATSAPP_API_KEY = opsi.token ?? TOKEN_UJI;
    delete process.env.FONNTE_TOKEN;
  }
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    const body = new URLSearchParams(String(init?.body ?? ""));
    keluar.push({
      target: body.get("target") ?? "",
      message: body.get("message") ?? "",
    });
    if (opsi.respons !== undefined) return opsi.respons();
    return new Response(
      JSON.stringify({ status: true, detail: "success! message in queue" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as unknown as typeof fetch;
  return {
    keluar,
    pulihkan: () => {
      globalThis.fetch = asli;
    },
  };
}

afterEach(() => {
  globalThis.fetch = ASLI_FETCH;
  if (ASLI_WHATSAPP_API_KEY === undefined) delete process.env.WHATSAPP_API_KEY;
  else process.env.WHATSAPP_API_KEY = ASLI_WHATSAPP_API_KEY;
  if (ASLI_FONNTE_TOKEN === undefined) delete process.env.FONNTE_TOKEN;
  else process.env.FONNTE_TOKEN = ASLI_FONNTE_TOKEN;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Akun pendana ber-role `dana`; nomor default ditulis lokal agar normalisasi teruji. */
async function seedPendana(
  t: KonteksUji,
  opsi: {
    email: string;
    nama?: string;
    nomorWhatsApp?: string | null;
    kanalWa?: boolean;
  },
) {
  const pengguna = await siapkanPengguna(t, opsi.nama ?? "Rani Pendana", {
    email: opsi.email,
    role: "dana",
  });
  const nomor =
    opsi.nomorWhatsApp === undefined ? "081234567890" : opsi.nomorWhatsApp;
  await t.run((ctx) =>
    ctx.db.patch(pengguna.userId, {
      ...(nomor === null ? {} : { nomorWhatsApp: nomor }),
      ...(opsi.kanalWa === false
        ? { whatsappNotificationEnabled: false }
        : { whatsappNotificationEnabled: true }),
    }),
  );
  return pengguna;
}

/** Sakelar global + konfigurasi gateway aktif (bawaan), siap ditimpa per kasus. */
async function seedLingkungan(
  t: KonteksUji,
  opsi: { notifWhatsappAktif?: boolean; settingsAktif?: boolean } = {},
): Promise<void> {
  await t.run((ctx) =>
    ctx.db.insert("systemConfig", {
      slot: "global",
      notifWhatsappAktif: opsi.notifWhatsappAktif ?? true,
      notifEmailAktif: true,
      diperbaruiPada: Date.now(),
    }),
  );
  await t.run((ctx) =>
    ctx.db.insert("waSettings", {
      slot: "global",
      apiUrl: "https://api.fonnte.com/send",
      authHeader: "Authorization",
      authPrefix: "",
      fieldNomor: "target",
      fieldPesan: "message",
      aktif: opsi.settingsAktif ?? true,
      templatesWa: {},
    }),
  );
}

/**
 * Setoran terverifikasi. `tenorBulan: null` membuat setoran lama tanpa tenor
 * (bukan deposito). Bawaan: Rp1.000.000 tenor 3 bulan, imbal 23,5%/siklus.
 */
async function seedDeposito(
  t: KonteksUji,
  opsi: {
    danaId: Id<"users">;
    nomorReferensi?: string;
    jumlah?: number;
    tenorBulan?: 1 | 3 | 6 | 8 | 12 | null;
    caraCairKeuntungan?: "bulanan" | "akhir";
    mulai?: number;
    keuntunganDibayarkan?: number;
    pokokDilepasPada?: number;
  },
): Promise<Id<"deposits">> {
  const mulai = opsi.mulai ?? MULAI;
  const tenorBulan =
    opsi.tenorBulan === undefined ? TENOR_BULAN : opsi.tenorBulan;
  const caraCair = opsi.caraCairKeuntungan ?? "bulanan";
  return await t.run((ctx) =>
    ctx.db.insert("deposits", {
      danaId: opsi.danaId,
      jumlah: opsi.jumlah ?? 1_000_000,
      referensiTransfer: "REF-UJI-WA-DEPOSITO",
      status: "terverifikasi",
      jalur: "manual",
      metodePembayaran: "transfer",
      tanggalTransfer: mulai,
      statusPencocokan: "dicocokkan",
      dikreditkanPada: mulai,
      nomorReferensi: opsi.nomorReferensi ?? "DEP-UJI-001",
      ...(tenorBulan === null
        ? {}
        : {
            tenorBulan,
            caraCairKeuntungan: caraCair,
            tarifPersenPerSiklus: TARIF_PER_SIKLUS[tenorBulan],
            keuntunganDibayarkan: opsi.keuntunganDibayarkan ?? 0,
          }),
      ...(opsi.pokokDilepasPada === undefined
        ? {}
        : { pokokDilepasPada: opsi.pokokDilepasPada }),
    }),
  );
}

describe("kabar WhatsApp deposito pendana", () => {
  it("dikreditkan: mengirim sekali, log terkirim, panggilan kedua tidak mengirim lagi", async () => {
    const t = convexTest(schema, modules);
    const pendana = await seedPendana(t, {
      email: "dikreditkan@pindai.test",
      nama: "Rani Pendana",
    });
    await seedLingkungan(t);
    const depositId = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "DEP-UJI-DIKREDIT",
    });
    const gateway = pasangGateway();
    try {
      const hasil = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "dikreditkan" },
      );
      expect(hasil.status).toBe("terkirim");
      expect(gateway.keluar).toHaveLength(1);
      expect(gateway.keluar[0].target).toBe(NOMOR_PENDANA);

      const pesan = gateway.keluar[0].message;
      expect(pesan).toContain("PINDAI");
      expect(pesan).toContain("RANI PENDANA");
      expect(pesan).toContain("DEP-UJI-DIKREDIT");
      expect(pesan).toContain("Rp 1.000.000");
      expect(pesan).toContain("Tenor 3 bulan");
      expect(pesan).toContain("15 Januari 2026");
      expect(pesan).toContain("15 April 2026");
      expect(pesan).toContain("Rp 705.000");
      expect(pesan).toContain("23,5% per siklus");
      expect(pesan).toContain("Cara cair: setiap siklus 30 hari");
      expect(pesan).not.toContain("\u2014");
      expect(pesan).not.toMatch(/NIK|rekening/i);

      const logs = await t.run((ctx) => ctx.db.query("waLogs").collect());
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        depositId,
        kunci: "dikreditkan",
        jenis: "deposito_dikreditkan",
        status: "terkirim",
        nomorTujuan: NOMOR_PENDANA,
        isiPesan: pesan,
      });
      expect(logs[0].loanId).toBeUndefined();

      const kedua = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "dikreditkan" },
      );
      expect(kedua.status).toBe("duplikat");
      expect(gateway.keluar).toHaveLength(1);
      expect(
        await t.run((ctx) => ctx.db.query("waLogs").collect()),
      ).toHaveLength(1);
    } finally {
      gateway.pulihkan();
    }
  });

  it("imbal_dibayar: memuat nominal baru, total, sisa, dan kunci kumulatif per pembayaran", async () => {
    const t = convexTest(schema, modules);
    const pendana = await seedPendana(t, {
      email: "imbal-dibayar@pindai.test",
      nama: "Rani Pendana",
    });
    await seedLingkungan(t);
    const depositId = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "DEP-UJI-IMBAL",
      keuntunganDibayarkan: 235_000,
    });
    const gateway = pasangGateway();
    try {
      const pertama = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "imbal_dibayar", jumlah: 235_000 },
      );
      expect(pertama.status).toBe("terkirim");
      expect(gateway.keluar).toHaveLength(1);
      const pesan = gateway.keluar[0].message;
      expect(pesan).toContain(
        "imbal Rp 235.000 untuk deposito DEP-UJI-IMBAL sudah dibayarkan ke dompet",
      );
      expect(pesan).toContain("Total dibayar Rp 235.000 dari Rp 705.000");
      expect(pesan).toContain("sisa Rp 470.000");
      expect(pesan).not.toContain("\u2014");

      const logs = await t.run((ctx) => ctx.db.query("waLogs").collect());
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        depositId,
        kunci: "imbal:235000",
        jenis: "deposito_imbal_dibayar",
        status: "terkirim",
        nomorTujuan: NOMOR_PENDANA,
      });

      // Percobaan ulang untuk pembayaran yang sama tidak mengirim lagi.
      const ulang = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "imbal_dibayar", jumlah: 235_000 },
      );
      expect(ulang.status).toBe("duplikat");
      expect(gateway.keluar).toHaveLength(1);

      // Pembayaran berikutnya menaikkan kumulatif: kunci baru, pesan baru.
      await t.run((ctx) =>
        ctx.db.patch(depositId, { keuntunganDibayarkan: 470_000 }),
      );
      const kedua = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "imbal_dibayar", jumlah: 235_000 },
      );
      expect(kedua.status).toBe("terkirim");
      expect(gateway.keluar).toHaveLength(2);
      expect(gateway.keluar[1].message).toContain(
        "Total dibayar Rp 470.000 dari Rp 705.000",
      );
      expect(gateway.keluar[1].message).toContain("sisa Rp 235.000");
      const semuaLog = await t.run((ctx) => ctx.db.query("waLogs").collect());
      expect(semuaLog.map((row) => row.kunci).sort()).toEqual([
        "imbal:235000",
        "imbal:470000",
      ]);

      // `jumlah` opsional: tanpa nominal baru, kalimat tetap jujur dan tidak
      // memuat "undefined".
      await t.run((ctx) =>
        ctx.db.patch(depositId, { keuntunganDibayarkan: 705_000 }),
      );
      const ketiga = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "imbal_dibayar" },
      );
      expect(ketiga.status).toBe("terkirim");
      expect(gateway.keluar).toHaveLength(3);
      expect(gateway.keluar[2].message).toContain(
        "imbal untuk deposito DEP-UJI-IMBAL sudah dibayarkan ke dompet",
      );
      expect(gateway.keluar[2].message).not.toContain("undefined");
    } finally {
      gateway.pulihkan();
    }
  });

  it("jatuh_tempo: mengabarkan pokok dilepas dan total imbal, hanya sekali", async () => {
    const t = convexTest(schema, modules);
    const pendana = await seedPendana(t, {
      email: "jatuh-tempo@pindai.test",
      nama: "Rani Pendana",
    });
    await seedLingkungan(t);
    const depositId = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "DEP-UJI-JATUH",
      caraCairKeuntungan: "akhir",
      keuntunganDibayarkan: 705_000,
      pokokDilepasPada: JATUH_TEMPO,
    });
    const gateway = pasangGateway();
    try {
      const hasil = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "jatuh_tempo" },
      );
      expect(hasil.status).toBe("terkirim");
      expect(gateway.keluar).toHaveLength(1);
      const pesan = gateway.keluar[0].message;
      expect(pesan).toContain(
        "deposito DEP-UJI-JATUH sebesar Rp 1.000.000 sudah jatuh tempo",
      );
      expect(pesan).toContain(
        "pokok dilepas dan dapat ditarik dari saldo dompet",
      );
      expect(pesan).toContain("Total imbal dibayar Rp 705.000");
      expect(pesan).not.toContain("\u2014");

      const logs = await t.run((ctx) => ctx.db.query("waLogs").collect());
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        depositId,
        kunci: "jatuh_tempo",
        jenis: "deposito_jatuh_tempo",
        status: "terkirim",
      });

      const kedua = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "jatuh_tempo" },
      );
      expect(kedua.status).toBe("duplikat");
      expect(gateway.keluar).toHaveLength(1);
    } finally {
      gateway.pulihkan();
    }
  });

  it("tanpa nomor: mencatat log tanpa_nomor tanpa memanggil gateway", async () => {
    const t = convexTest(schema, modules);
    const pendana = await seedPendana(t, {
      email: "tanpa-nomor@pindai.test",
      nama: "Rani Pendana",
      nomorWhatsApp: null,
    });
    await seedLingkungan(t);
    const depositId = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "DEP-UJI-TANPA-NOMOR",
    });
    const gateway = pasangGateway();
    try {
      const hasil = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "dikreditkan" },
      );
      expect(hasil.status).toBe("tanpa_nomor");
      expect(gateway.keluar).toHaveLength(0);

      const logs = await t.run((ctx) => ctx.db.query("waLogs").collect());
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        depositId,
        kunci: "dikreditkan",
        jenis: "deposito_dikreditkan",
        nomorTujuan: "-",
        isiPesan: "(tidak dikirim)",
        status: "tanpa_nomor",
      });
      expect(logs[0].respon).toMatch(/nomor WhatsApp/i);

      // Klaim yang sama tidak menumpuk baris log; alasannya tetap tanpa_nomor.
      const ulang = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "dikreditkan" },
      );
      expect(ulang.status).toBe("tanpa_nomor");
      expect(gateway.keluar).toHaveLength(0);
      expect(
        await t.run((ctx) => ctx.db.query("waLogs").collect()),
      ).toHaveLength(1);
    } finally {
      gateway.pulihkan();
    }
  });

  it("kanal nonaktif: preferensi pendana mati berarti tanpa fetch dan tanpa log", async () => {
    const t = convexTest(schema, modules);
    const pendana = await seedPendana(t, {
      email: "kanal-mati@pindai.test",
      kanalWa: false,
    });
    await seedLingkungan(t);
    const depositId = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "DEP-UJI-KANAL-MATI",
    });
    const gateway = pasangGateway();
    try {
      const hasil = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "dikreditkan" },
      );
      expect(hasil.status).toBe("kanal_nonaktif");
      expect(gateway.keluar).toHaveLength(0);
      expect(
        await t.run((ctx) => ctx.db.query("waLogs").collect()),
      ).toHaveLength(0);
    } finally {
      gateway.pulihkan();
    }
  });

  it("kanal nonaktif: sakelar global WhatsApp mati juga menahan pengiriman", async () => {
    const t = convexTest(schema, modules);
    const pendana = await seedPendana(t, {
      email: "global-mati@pindai.test",
    });
    await seedLingkungan(t, { notifWhatsappAktif: false });
    const depositId = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "DEP-UJI-GLOBAL-MATI",
    });
    const gateway = pasangGateway();
    try {
      const hasil = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "dikreditkan" },
      );
      expect(hasil.status).toBe("kanal_nonaktif");
      expect(gateway.keluar).toHaveLength(0);
      expect(
        await t.run((ctx) => ctx.db.query("waLogs").collect()),
      ).toHaveLength(0);
    } finally {
      gateway.pulihkan();
    }
  });

  it("settings nonaktif: klaim ditutup dinonaktifkan tanpa fetch", async () => {
    const t = convexTest(schema, modules);
    const pendana = await seedPendana(t, {
      email: "gateway-mati@pindai.test",
    });
    await seedLingkungan(t, { settingsAktif: false });
    const depositId = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "DEP-UJI-GATEWAY-MATI",
    });
    const gateway = pasangGateway();
    try {
      const hasil = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "dikreditkan" },
      );
      expect(hasil.status).toBe("dinonaktifkan");
      expect(gateway.keluar).toHaveLength(0);

      const logs = await t.run((ctx) => ctx.db.query("waLogs").collect());
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        depositId,
        kunci: "dikreditkan",
        jenis: "deposito_dikreditkan",
        status: "dinonaktifkan",
        nomorTujuan: NOMOR_PENDANA,
      });
      expect(logs[0].respon).toMatch(/belum aktif/i);
      // Bukan "(sedang dikirim)": klaim sudah ditutup dengan isi final.
      expect(logs[0].isiPesan).toContain("Rp 1.000.000");
    } finally {
      gateway.pulihkan();
    }
  });

  it("API key kosong: gagal tanpa fetch dengan respon yang jelas", async () => {
    const t = convexTest(schema, modules);
    const pendana = await seedPendana(t, {
      email: "tanpa-api-key@pindai.test",
    });
    await seedLingkungan(t);
    const depositId = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "DEP-UJI-TANPA-KEY",
    });
    const gateway = pasangGateway({ token: null });
    try {
      const hasil = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "dikreditkan" },
      );
      expect(hasil.status).toBe("gagal");
      expect(gateway.keluar).toHaveLength(0);

      const logs = await t.run((ctx) => ctx.db.query("waLogs").collect());
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        depositId,
        kunci: "dikreditkan",
        status: "gagal",
        respon: "WHATSAPP_API_KEY belum diisi di environment.",
      });
      expect(logs[0].isiPesan).toContain("Rp 1.000.000");
    } finally {
      gateway.pulihkan();
    }
  });

  it("kegagalan gateway: action tidak melempar dan klaim ditutup gagal", async () => {
    const t = convexTest(schema, modules);
    const pendana = await seedPendana(t, {
      email: "gateway-gagal@pindai.test",
    });
    await seedLingkungan(t);
    const depositId = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "DEP-UJI-GATEWAY-GAGAL",
    });
    const gateway = pasangGateway({
      respons: () => new Response("mesin mati", { status: 500 }),
    });
    try {
      const hasil = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "dikreditkan" },
      );
      expect(hasil.status).toBe("gagal");
      expect(gateway.keluar).toHaveLength(1);

      const logs = await t.run((ctx) => ctx.db.query("waLogs").collect());
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        depositId,
        kunci: "dikreditkan",
        status: "gagal",
      });
      expect(logs[0].respon).toContain("HTTP 500");
      expect(logs[0].isiPesan).toContain("Rp 1.000.000");

      // Kegagalan tidak membuka klaim baru: panggilan ulang tidak mengirim.
      const ulang = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId, peristiwa: "dikreditkan" },
      );
      expect(ulang.status).toBe("duplikat");
      expect(gateway.keluar).toHaveLength(1);
    } finally {
      gateway.pulihkan();
    }
  });

  it("deposit non-tenor dan deposit yang hilang: bukan_deposito tanpa fetch/log", async () => {
    const t = convexTest(schema, modules);
    const pendana = await seedPendana(t, {
      email: "non-deposito@pindai.test",
    });
    await seedLingkungan(t);
    const nonTenor = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "SETORAN-LAMA-001",
      tenorBulan: null,
    });
    const hilang = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "DEP-UJI-HILANG",
    });
    await t.run((ctx) => ctx.db.delete(hilang));
    const gateway = pasangGateway();
    try {
      const hasilNonTenor = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId: nonTenor, peristiwa: "dikreditkan" },
      );
      expect(hasilNonTenor.status).toBe("bukan_deposito");

      const hasilHilang = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId: hilang, peristiwa: "dikreditkan" },
      );
      expect(hasilHilang.status).toBe("bukan_deposito");

      expect(gateway.keluar).toHaveLength(0);
      expect(
        await t.run((ctx) => ctx.db.query("waLogs").collect()),
      ).toHaveLength(0);
    } finally {
      gateway.pulihkan();
    }
  });

  it("nomor tujuan: KYC lalu Data Diri lalu nomor akun, semuanya dinormalisasi", async () => {
    const t = convexTest(schema, modules);
    await seedLingkungan(t);

    // KYC menang atas nomor akun yang berbeda.
    const kycPendana = await seedPendana(t, {
      email: "kyc-menang@pindai.test",
      nomorWhatsApp: "081111111111",
    });
    await t.run((ctx) =>
      ctx.db.insert("kycProfil", {
        userId: kycPendana.userId,
        status: "VERIFIED",
        namaLengkap: "Rani Pendana",
        nik: "3201234567890003",
        nomorWhatsApp: "081299998888",
        dibuatPada: Date.now(),
        diperbaruiPada: Date.now(),
      }),
    );
    const kycDeposit = await seedDeposito(t, {
      danaId: kycPendana.userId,
      nomorReferensi: "DEP-UJI-KYC",
    });

    // Tanpa KYC, Data Diri menang atas nomor akun.
    const profilPendana = await seedPendana(t, {
      email: "profil-menang@pindai.test",
      nomorWhatsApp: "081122222222",
    });
    await t.run((ctx) =>
      ctx.db.insert("nasabahProfil", {
        userId: profilPendana.userId,
        namaLengkap: "Rani Pendana",
        nik: "3201234567890004",
        nomorWhatsApp: "081277776666",
        diperbaruiPada: Date.now(),
        diperbaruiOlehLabel: "admin",
      }),
    );
    const profilDeposit = await seedDeposito(t, {
      danaId: profilPendana.userId,
      nomorReferensi: "DEP-UJI-PROFIL",
    });

    const gateway = pasangGateway();
    try {
      const hasilKyc = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId: kycDeposit, peristiwa: "dikreditkan" },
      );
      expect(hasilKyc.status).toBe("terkirim");
      expect(gateway.keluar[0].target).toBe("6281299998888");
      expect(gateway.keluar[0].message).not.toContain("3201234567890003");
      expect(gateway.keluar[0].message).not.toMatch(/rekening/i);

      const hasilProfil = await t.action(
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId: profilDeposit, peristiwa: "dikreditkan" },
      );
      expect(hasilProfil.status).toBe("terkirim");
      expect(gateway.keluar[1].target).toBe("6281277776666");
    } finally {
      gateway.pulihkan();
    }
  });
});

describe("penyusun pesan murni", () => {
  const data: DataPesanNotifikasiDeposito = {
    nama: "Rani Pendana",
    deposit: {
      nomorReferensi: "DEP-PESAN-001",
      jumlah: 1_000_000,
      tenorBulan: 3,
      tarifPersenPerSiklus: 23.5,
      caraCairKeuntungan: "bulanan",
      mulaiPada: MULAI,
      jatuhTempo: JATUH_TEMPO,
      keuntunganPenuh: 705_000,
      keuntunganDibayarkan: 235_000,
      keuntunganSeharusnya: 235_000,
    },
  };

  it("dikreditkan memuat identitas PINDAI, nama, nominal, tenor, tanggal, imbal, dan cara cair", () => {
    const pesan = susunPesanNotifikasiDeposito("dikreditkan", data);
    expect(pesan).toContain("PINDAI");
    expect(pesan).toContain("RANI PENDANA");
    expect(pesan).toContain("DEP-PESAN-001");
    expect(pesan).toContain("Rp 1.000.000");
    expect(pesan).toContain("Tenor 3 bulan");
    expect(pesan).toContain("15 Januari 2026");
    expect(pesan).toContain("15 April 2026");
    expect(pesan).toContain("Rp 705.000");
    expect(pesan).toContain("23,5% per siklus");
    expect(pesan).toContain("Cara cair: setiap siklus 30 hari");
    expect(pesan).not.toContain("\u2014");
    expect(pesan).not.toMatch(/NIK|rekening/i);
  });

  it("cara cair akhir disebut sekaligus saat jatuh tempo", () => {
    const pesan = susunPesanNotifikasiDeposito("dikreditkan", {
      ...data,
      deposit: { ...data.deposit, caraCairKeuntungan: "akhir" },
    });
    expect(pesan).toContain("Cara cair: sekaligus saat jatuh tempo");
  });

  it("imbal_dibayar menghitung sisa dan tetap jujur saat jumlah tidak dikirim", () => {
    const denganJumlah = susunPesanNotifikasiDeposito(
      "imbal_dibayar",
      data,
      235_000,
    );
    expect(denganJumlah).toContain(
      "imbal Rp 235.000 untuk deposito DEP-PESAN-001 sudah dibayarkan ke dompet",
    );
    expect(denganJumlah).toContain(
      "Total dibayar Rp 235.000 dari Rp 705.000; sisa Rp 470.000",
    );

    const tanpaJumlah = susunPesanNotifikasiDeposito("imbal_dibayar", data);
    expect(tanpaJumlah).toContain(
      "imbal untuk deposito DEP-PESAN-001 sudah dibayarkan ke dompet",
    );
    expect(tanpaJumlah).toContain(
      "Total dibayar Rp 235.000 dari Rp 705.000; sisa Rp 470.000",
    );
    expect(tanpaJumlah).not.toContain("undefined");
  });

  it("jatuh_tempo menyebut pokok dilepas dan total imbal dibayar", () => {
    const pesan = susunPesanNotifikasiDeposito("jatuh_tempo", {
      ...data,
      deposit: { ...data.deposit, keuntunganDibayarkan: 705_000 },
    });
    expect(pesan).toContain(
      "deposito DEP-PESAN-001 sebesar Rp 1.000.000 sudah jatuh tempo",
    );
    expect(pesan).toContain(
      "pokok dilepas dan dapat ditarik dari saldo dompet",
    );
    expect(pesan).toContain("Total imbal dibayar Rp 705.000");
    expect(pesan).not.toContain("\u2014");
  });
});

describe("internal query dan klaim", () => {
  it("_dataNotifikasi: ringkasan deposit ber-tenor; non-tenor ditandai tenorBulan undefined", async () => {
    vi.useFakeTimers();
    // 1 Mei 2026: seluruh jadwal imbal deposito contoh sudah lewat.
    vi.setSystemTime(Date.UTC(2026, 4, 1, 3, 0, 0));
    const t = convexTest(schema, modules);
    const pendana = await seedPendana(t, {
      email: "data-notif@pindai.test",
      nama: "Rani Pendana",
      nomorWhatsApp: "081234567890",
    });
    const depositId = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "DEP-UJI-DATA",
    });
    const data = await t.query(
      internal.notifikasiDeposito._dataNotifikasi,
      { depositId },
    );
    expect(data).not.toBeNull();
    expect(data?.danaId).toBe(pendana.userId);
    expect(data?.nama).toBe("Rani Pendana");
    expect(data?.nomorWhatsApp).toBe("081234567890");
    expect(data?.deposit).toMatchObject({
      nomorReferensi: "DEP-UJI-DATA",
      jumlah: 1_000_000,
      tenorBulan: 3,
      tarifPersenPerSiklus: 23.5,
      caraCairKeuntungan: "bulanan",
      mulaiPada: MULAI,
      jatuhTempo: JATUH_TEMPO,
      keuntunganPenuh: 705_000,
      keuntunganDibayarkan: 0,
      keuntunganSeharusnya: 705_000,
    });

    const nonTenor = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "SETORAN-LAMA-002",
      tenorBulan: null,
    });
    const dataNonTenor = await t.query(
      internal.notifikasiDeposito._dataNotifikasi,
      { depositId: nonTenor },
    );
    expect(dataNonTenor?.deposit.tenorBulan).toBeUndefined();

    const akanDihapus = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "DEP-UJI-DIHAPUS",
    });
    await t.run((ctx) => ctx.db.delete(akanDihapus));
    expect(
      await t.query(internal.notifikasiDeposito._dataNotifikasi, {
        depositId: akanDihapus,
      }),
    ).toBeNull();
  });

  it("_klaimNotifikasi: satu kunci hanya lolos sekali dan tidak menulis dua baris", async () => {
    const t = convexTest(schema, modules);
    const pendana = await seedPendana(t, {
      email: "klaim@pindai.test",
    });
    const depositId = await seedDeposito(t, {
      danaId: pendana.userId,
      nomorReferensi: "DEP-UJI-KLAIM",
    });

    const pertama = await t.mutation(
      internal.notifikasiDeposito._klaimNotifikasi,
      {
        depositId,
        jenis: "deposito_dikreditkan",
        kunci: "dikreditkan",
        nomorTujuan: NOMOR_PENDANA,
      },
    );
    expect(pertama.klaim).toBe(true);
    if (!pertama.klaim) throw new Error("klaim pertama harus lolos");

    const kedua = await t.mutation(
      internal.notifikasiDeposito._klaimNotifikasi,
      {
        depositId,
        jenis: "deposito_dikreditkan",
        kunci: "dikreditkan",
        nomorTujuan: NOMOR_PENDANA,
      },
    );
    expect(kedua.klaim).toBe(false);

    const logs = await t.run((ctx) => ctx.db.query("waLogs").collect());
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      _id: pertama.logId,
      depositId,
      kunci: "dikreditkan",
      jenis: "deposito_dikreditkan",
      nomorTujuan: NOMOR_PENDANA,
      isiPesan: "(sedang dikirim)",
      status: "mengirim",
    });

    // Kunci lain untuk deposit yang sama tetap boleh diklaim.
    const lain = await t.mutation(
      internal.notifikasiDeposito._klaimNotifikasi,
      {
        depositId,
        jenis: "deposito_jatuh_tempo",
        kunci: "jatuh_tempo",
        nomorTujuan: NOMOR_PENDANA,
      },
    );
    expect(lain.klaim).toBe(true);
    expect(
      await t.run((ctx) => ctx.db.query("waLogs").collect()),
    ).toHaveLength(2);
  });
});
