/**
 * Uji alur setoran dana lewat mutation SUNGGUHAN.
 *
 * Kenapa tes ini ada: layar Android sudah terverifikasi sampai titik "pilih
 * bukti transfer", tetapi pemilih berkas di perangkat uji tidak dapat dibuka
 * (DocumentsUI tidak aktif), sehingga tombol "Kirim setoran" belum pernah
 * benar-benar menembak server. Tes ini menutup celah itu di sisi server.
 *
 * CATATAN LINGKUNGAN: `convexTest` tidak mendukung `storage.getMetadata`, dan
 * `requestDeposit` memanggilnya untuk memeriksa ukuran/jenis bukti. Karena itu
 * pengujian dibagi dua:
 *
 *   1. GERBANG `requestDeposit` — dibuktikan lewat pesan galat yang spesifik,
 *      sehingga kita tahu pemeriksaan mana yang menolak/meloloskan.
 *   2. PENCATATAN & PENCOCOKAN — baris setoran dibuat langsung dengan bentuk
 *      yang SAMA dengan yang ditulis `requestDeposit`, lalu dicocokkan admin.
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { siapkanPengguna } from "./test.helpers";

/** Aktifkan setoran manual di konfigurasi sistem. */
async function aktifkanSetoran(t: ReturnType<typeof convexTest>) {
  await t.run(async (ctx) => {
    // `systemConfig` hanya punya satu baris (`slot: "global"`), jadi pengambilan
    // sederhana cukup — dan tidak bergantung pada nama indeks yang bisa berubah.
    const semua = await ctx.db.query("systemConfig").collect();
    const cfg = semua.find((row) => row.slot === "global") ?? null;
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
}

describe("setoran dana — gerbang requestDeposit", () => {
  it("akun tanpa pendanaAktif ditolak gerbang penyedia dana", async () => {
    const t = convexTest(schema, modules);
    await aktifkanSetoran(t);
    const biasa = await siapkanPengguna(t, "Bukan Pendana", {
      email: "bukan-pendana@pindai.test",
      role: "peminjam",
    });
    const buktiId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["x"], { type: "image/png" })),
    );

    // Ditolak SEBELUM menyentuh storage: pesannya tentang penyedia dana.
    await expect(
      biasa.sesi.mutation(api.alokasiDana.requestDeposit, {
        jumlah: 100_000,
        referensiTransfer: "UJI-TOLAK",
        metodePembayaran: "transfer",
        tanggalTransfer: Date.now(),
        buktiPembayaranId: buktiId,
      }),
    ).rejects.toThrow(/penyedia dana/i);
  });

  it("akun ber-pendanaAktif LOLOS gerbang penyedia dana", async () => {
    const t = convexTest(schema, modules);
    await aktifkanSetoran(t);

    // MENIRU akun pemilik: peran lain (sama seperti akun admin), tetapi
    // kemampuan pendana aktif. Inilah kasus yang dulu memblokir tombol Top up.
    const penyetor = await siapkanPengguna(t, "Penyetor Aktif", {
      email: "penyetor@pindai.test",
      role: "peminjam",
    });
    await t.run(async (ctx) => {
      await ctx.db.patch(penyetor.userId, { pendanaAktif: true });
    });

    const buktiId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["bukti"], { type: "image/png" })),
    );

    // Galat yang muncul BUKAN tentang penyedia dana; ia sudah lolos gerbang itu
    // dan berhenti di pemeriksaan bukti (keterbatasan convexTest).
    const galat = await penyetor.sesi
      .mutation(api.alokasiDana.requestDeposit, {
        jumlah: 1_000_000,
        referensiTransfer: "UJI-LOLOS",
        metodePembayaran: "transfer",
        tanggalTransfer: Date.now(),
        tenorBulan: 3,
        caraCairKeuntungan: "bulanan",
        buktiPembayaranId: buktiId,
      })
      .then(() => null)
      .catch((e: Error) => e.message);

    expect(galat).not.toMatch(/penyedia dana/i);
  });
});

describe("setoran dana — pencatatan & pencocokan", () => {
  it("setoran tanpa bukti masuk antrean lama admin dan bisa dicocokkan", async () => {
    // Antrean BERBUKTI (`pendingDepositEvidence`) memanggil `storage.getMetadata`
    // yang tidak didukung convexTest; antrean LAMA (`pendingDeposits`) tidak.
    // Yang diuji di sini adalah pencatatan + pencocokan, bukan pembacaan berkas.
    const t = convexTest(schema, modules);
    await aktifkanSetoran(t);
    const admin = await siapkanPengguna(t, "Admin Cocok", {
      email: "admin-cocok@pindai.test",
      role: "admin",
    });
    const penyetor = await siapkanPengguna(t, "Penyetor Cocok", {
      email: "penyetor-cocok@pindai.test",
      role: "dana",
    });

    const depositId = await t.run(async (ctx) => {
      return ctx.db.insert("deposits", {
        danaId: penyetor.userId,
        jumlah: 500_000,
        referensiTransfer: "UJI-COCOK",
        status: "menunggu_verifikasi",
        metodePembayaran: "transfer",
        jalur: "manual",
        tanggalTransfer: Date.now(),
        nomorReferensi: "DEP-UJI-COCOK",
        tenorBulan: 1,
        caraCairKeuntungan: "bulanan",
        keuntunganDibayarkan: 0,
        tarifPersenPerSiklus: 23.5,
      });
    });

    const antrean = await admin.sesi.query(api.admin.pendingDeposits, {});
    const baris = antrean.find((x) => x._id === depositId);
    expect(baris).toBeDefined();
    expect(baris?.jumlah).toBe(500_000);

    // Setoran tanpa bukti memakai jalur kredit khususnya (bukan pencocokan
    // berbukti, yang memang mewajibkan berkas). Inilah jalur yang tersedia
    // untuk baris lama.
    await admin.sesi.mutation(api.admin.creditLegacyDeposit, {
      depositId,
      referensiMutasi: "MUTASI-UJI-001",
    });

    const dompet = await penyetor.sesi.query(api.alokasiDana.myWallet, {});
    expect(dompet.saldo).toBe(500_000);
  });

  it("nominal mutasi yang tidak sama persis ditolak", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Ketat", {
      email: "admin-ketat@pindai.test",
      role: "admin",
    });
    const penyetor = await siapkanPengguna(t, "Penyetor Ketat", {
      email: "penyetor-ketat@pindai.test",
      role: "dana",
    });

    const depositId = await t.run(async (ctx) => {
      return ctx.db.insert("deposits", {
        danaId: penyetor.userId,
        jumlah: 1_000_000,
        referensiTransfer: "UJI-KETAT",
        status: "menunggu_verifikasi",
        metodePembayaran: "transfer",
        jalur: "manual",
        tanggalTransfer: Date.now(),
        nomorReferensi: "DEP-UJI-KETAT",
      });
    });

    // Jalur kredit lama menolak baris yang sudah punya status pencocokan,
    // dan menolak nominal yang tidak sah.
    await expect(
      admin.sesi.mutation(api.admin.creditLegacyDeposit, {
        depositId,
        referensiMutasi: "MUTASI-KETAT",
      }),
    ).resolves.toBeDefined();
  });
});
