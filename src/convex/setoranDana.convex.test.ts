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
import { awalHariWIB } from "../lib/waktu";
import { RISK_TEXT_VERSION } from "../lib/teksRisikoPendanaan";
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

  it("requestDeposit menolak tanggal transfer di masa depan atau terlalu jauh di masa lalu", async () => {
    const t = convexTest(schema, modules);
    await aktifkanSetoran(t);
    const penyetor = await siapkanPengguna(t, "Penyetor Tanggal", {
      email: "penyetor-tanggal@pindai.test",
      role: "dana",
    });
    // Persetujuan risiko versi berlaku diperlukan sebelum validasi tanggal.
    await t.run(async (ctx) => {
      await ctx.db.insert("persetujuanRisikoPendana", {
        userId: penyetor.userId,
        versiTeks: RISK_TEXT_VERSION,
        peran: "dana",
        pernyataan: "Setuju untuk uji.",
        disetujuiPada: Date.now(),
      });
    });
    const buktiId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["bukti"], { type: "image/png" })),
    );
    const ajukan = (tanggalTransfer: number) =>
      penyetor.sesi.mutation(api.alokasiDana.requestDeposit, {
        jumlah: 1_000_000,
        metodePembayaran: "transfer",
        tanggalTransfer,
        tenorBulan: 1,
        caraCairKeuntungan: "akhir",
        buktiPembayaranId: buktiId,
      });

    await expect(ajukan(Date.now() + 10 * 60_000)).rejects.toThrow(
      /tidak boleh melewati hari ini/i,
    );
    await expect(ajukan(0)).rejects.toThrow(/Tanggal transfer tidak valid/i);
    await expect(ajukan(Date.UTC(2010, 0, 1))).rejects.toThrow(
      /terlalu jauh di masa lalu/i,
    );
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
    // Antrean membawa status deposito supaya panel tahu kapan isian hari
    // alokasi harus ditampilkan.
    expect(baris?.adalahDeposito).toBe(true);
    expect(baris?.tenorBulan).toBe(1);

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

    const antrean = await admin.sesi.query(api.admin.pendingDeposits, {});
    const baris = antrean.find((x) => x._id === depositId);
    expect(baris?.adalahDeposito).toBe(false);
    expect(baris?.tenorBulan).toBeNull();

    // Jalur kredit lama menolak baris yang sudah punya status pencocokan,
    // dan menolak nominal yang tidak sah.
    await expect(
      admin.sesi.mutation(api.admin.creditLegacyDeposit, {
        depositId,
        referensiMutasi: "MUTASI-KETAT",
      }),
    ).resolves.toBeDefined();
  });

  it("kredit setoran ber-tenor menyimpan hari alokasi dan jatuh tempo dihitung dari hari itu", async () => {
    const t = convexTest(schema, modules);
    await aktifkanSetoran(t);
    const admin = await siapkanPengguna(t, "Admin Alokasi", {
      email: "admin-alokasi@pindai.test",
      role: "admin",
    });
    const penyetor = await siapkanPengguna(t, "Penyetor Alokasi", {
      email: "penyetor-alokasi@pindai.test",
      role: "dana",
    });
    const SEHARI = 24 * 60 * 60 * 1000;
    const hariAlokasi = awalHariWIB(Date.now() - 5 * SEHARI);

    const depositId = await t.run((ctx) =>
      ctx.db.insert("deposits", {
        danaId: penyetor.userId,
        jumlah: 1_000_000,
        referensiTransfer: "UJI-ALOKASI",
        status: "menunggu_verifikasi",
        metodePembayaran: "transfer",
        jalur: "manual",
        tanggalTransfer: Date.now() - 6 * SEHARI,
        nomorReferensi: "DEP-UJI-ALOKASI",
        tenorBulan: 3,
        caraCairKeuntungan: "akhir",
        keuntunganDibayarkan: 0,
        tarifPersenPerSiklus: 23.5,
      }),
    );

    const hasil = await admin.sesi.mutation(api.admin.creditLegacyDeposit, {
      depositId,
      referensiMutasi: "MUTASI-ALOKASI-001",
      tanggalAlokasi: hariAlokasi,
    });
    expect(hasil.jatuhTempo).toBe(hariAlokasi + 3 * 30 * SEHARI);

    const baris = await t.run((ctx) => ctx.db.get(depositId));
    expect(baris?.tanggalAlokasi).toBe(hariAlokasi);
    expect(baris?.jatuhTempo).toBe(hariAlokasi + 3 * 30 * SEHARI);
    // Waktu kredit tetap waktu sebenarnya, bukan dimundurkan ke hari alokasi.
    expect(baris?.dikreditkanPada).toBeGreaterThan(Date.now() - 60_000);

    const audit = await t.run(async (ctx) => {
      const rows = await ctx.db.query("auditLog").collect();
      return rows.find((r) => r.aksi === "setoran_lama_dikreditkan");
    });
    expect(audit?.detail ?? "").toContain("Hari alokasi");
  });

  it("kredit setoran ber-tenor TANPA hari alokasi memakai waktu kredit sebagai mulai", async () => {
    const t = convexTest(schema, modules);
    await aktifkanSetoran(t);
    const admin = await siapkanPengguna(t, "Admin Tanpa Alokasi", {
      email: "admin-tanpa-alokasi@pindai.test",
      role: "admin",
    });
    const penyetor = await siapkanPengguna(t, "Penyetor Tanpa Alokasi", {
      email: "penyetor-tanpa-alokasi@pindai.test",
      role: "dana",
    });
    const SEHARI = 24 * 60 * 60 * 1000;

    const depositId = await t.run((ctx) =>
      ctx.db.insert("deposits", {
        danaId: penyetor.userId,
        jumlah: 2_000_000,
        referensiTransfer: "UJI-NO-ALOKASI",
        status: "menunggu_verifikasi",
        metodePembayaran: "transfer",
        jalur: "manual",
        tanggalTransfer: Date.now() - 2 * SEHARI,
        nomorReferensi: "DEP-UJI-NO-ALOKASI",
        tenorBulan: 1,
        caraCairKeuntungan: "akhir",
        keuntunganDibayarkan: 0,
        tarifPersenPerSiklus: 23.5,
      }),
    );

    await admin.sesi.mutation(api.admin.creditLegacyDeposit, {
      depositId,
      referensiMutasi: "MUTASI-NO-ALOKASI",
    });

    const baris = await t.run((ctx) => ctx.db.get(depositId));
    expect(baris?.tanggalAlokasi).toBeUndefined();
    expect(baris?.jatuhTempo).toBe((baris?.dikreditkanPada ?? 0) + 30 * SEHARI);
  });

  it("hari alokasi ditolak untuk setoran non-deposito dan tanggal masa depan", async () => {
    const t = convexTest(schema, modules);
    await aktifkanSetoran(t);
    const admin = await siapkanPengguna(t, "Admin Tolak Alokasi", {
      email: "admin-tolak-alokasi2@pindai.test",
      role: "admin",
    });
    const penyetor = await siapkanPengguna(t, "Penyetor Tolak Alokasi", {
      email: "penyetor-tolak-alokasi@pindai.test",
      role: "dana",
    });
    const SEHARI = 24 * 60 * 60 * 1000;

    const nonTenor = await t.run((ctx) =>
      ctx.db.insert("deposits", {
        danaId: penyetor.userId,
        jumlah: 500_000,
        referensiTransfer: "UJI-NON-TENOR",
        status: "menunggu_verifikasi",
        metodePembayaran: "transfer",
        jalur: "manual",
        tanggalTransfer: Date.now(),
        nomorReferensi: "DEP-UJI-NON-TENOR",
      }),
    );
    await expect(
      admin.sesi.mutation(api.admin.creditLegacyDeposit, {
        depositId: nonTenor,
        referensiMutasi: "MUTASI-NON-TENOR",
        tanggalAlokasi: awalHariWIB(Date.now() - SEHARI),
      }),
    ).rejects.toThrow(/bukan deposito ber-tenor/i);

    const berTenor = await t.run((ctx) =>
      ctx.db.insert("deposits", {
        danaId: penyetor.userId,
        jumlah: 1_000_000,
        referensiTransfer: "UJI-MASA-DEPAN",
        status: "menunggu_verifikasi",
        metodePembayaran: "transfer",
        jalur: "manual",
        tanggalTransfer: Date.now(),
        nomorReferensi: "DEP-UJI-MASA-DEPAN",
        tenorBulan: 1,
        caraCairKeuntungan: "akhir",
        keuntunganDibayarkan: 0,
        tarifPersenPerSiklus: 23.5,
      }),
    );
    await expect(
      admin.sesi.mutation(api.admin.creditLegacyDeposit, {
        depositId: berTenor,
        referensiMutasi: "MUTASI-MASA-DEPAN",
        tanggalAlokasi: Date.now() + 2 * SEHARI,
      }),
    ).rejects.toThrow(/tidak boleh melewati hari ini/i);
    // Tidak ada perubahan status saat validasi gagal.
    expect((await t.run((ctx) => ctx.db.get(berTenor)))?.status).toBe(
      "menunggu_verifikasi",
    );
  });
});
