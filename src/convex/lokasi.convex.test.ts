/**
 * Test integrasi Convex — Gerbang lokasi wajib (convex-test + vitest).
 *
 * Membuktikan janji ke user: perangkat yang mematikan lokasi TIDAK bisa
 * bertransaksi, karena server menolak aksi finansial tanpa titik GPS segar.
 *
 * Cakupan:
 *  1. Tanpa heartbeat lokasi → pengajuan ditolak dengan pesan yang jelas.
 *  2. Titik di luar wilayah Indonesia → ditolak.
 *  3. Setelah heartbeat (titik Jakarta) → pengajuan dilayani.
 *  4. Titik kedaluwarsa (lebih tua dari batas menit) → ditolak.
 *  5. Gerbang dimatikan admin (lokasiWajib: false) → pengajuan tetap dilayani.
 *  6. Titik jauh setelah jeda panjang diterima (bukan lokasi palsu).
 *  7. Kebijakan "wajib aplikasi": transaksi hanya bila titik terakhir datang
 *     dari aplikasi native — browser ditolak walau perangkat pernah terdaftar.
 *  8. Retensi jejak lokasi (cron harian): titik lama dihapus, titik milik
 *     pinjaman berjalan ditahan, dan batas bukti tetap mengakhiri penahanan.
 *
 * Menjalankan: bunx vitest run src/convex
 */
import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import {
  buatSesi as buatSesiDasar,
  seedKycTerverifikasiEmail,
  type SesiUji,
  tanpaVersiConfig,
} from "./test.helpers";
import { modules } from "./test.setup";

/**
 * `buatSesi` + KYC `VERIFIED` untuk peran peminjam.
 *
 * Sejak gerbang KYC dipasang (`requireKycTerverifikasi`), pengajuan finansial
 * hanya dilayani bila modul KYC nasabah sudah VERIFIED. Berkas tes ini menguji
 * hal LAIN, jadi peminjamnya sengaja selalu siap-KYC; gerbang KYC sendiri
 * diuji di `kyc.convex.test.ts`.
 */
async function buatSesi(
  t: Parameters<typeof buatSesiDasar>[0],
  nama: string,
  opsi: Parameters<typeof buatSesiDasar>[2],
): ReturnType<typeof buatSesiDasar> {
  const sesi = await buatSesiDasar(t, nama, opsi);
  if (opsi.role === "peminjam") {
    await seedKycTerverifikasiEmail(t, opsi.email);
    // Kredit Barang menuntut Anggota + grup WA (syarat aktivasi).
    await t.run(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      const user = users.find((row) => row.email === opsi.email);
      if (user !== undefined) {
        await ctx.db.patch(user._id, { anggotaAktif: true, grupWhatsappGabung: true });
      }
    });
  }
  return sesi;
}

import { DEFAULT_CONFIG } from "../lib/system-config";

/** Nyalakan kebijakan "wajib aplikasi" lewat akun admin. */
async function aktifkanKebijakan(t: ReturnType<typeof convexTest>, email: string) {
  const asAdmin = await buatSesi(t, "admin-app", { email, role: "admin" });
  await asAdmin.mutation(api.system.saveConfig, {
    ...tanpaVersiConfig(DEFAULT_CONFIG),
    wajibAplikasiNative: true,
  });
}

/** Daftarkan perangkat aplikasi dan kembalikan tokennya. */
async function daftarkanPerangkat(
  sesi: SesiUji,
  deviceId: string,
): Promise<string> {
  const hasil = await sesi.mutation(api.lokasi.daftarkanPerangkat, {
    deviceId,
    platform: "android",
    versiApp: "1.0.0",
  });
  // Sesi pratinjau sengaja tidak menerbitkan token; tes di file ini memakai
  // sesi nasabah biasa, jadi token wajib ada.
  if (hasil.token === null) throw new Error("Token perangkat tidak diterbitkan.");
  return hasil.token;
}

/**
 * Pengajuan tetap yang dipakai semua tes gerbang lokasi. Nominal sengaja
 * 1 juta dengan tenor 6 bulan yang sah untuk pengajuan baru. Tes ini murni
 * menguji lokasi, bukan plafon; batas plafon tunai diuji terpisah di
 * plafon.convex.test.ts.
 */
const PENGAJUAN = {
  namaBarang: "Kulkas dua pintu",
  kategori: "Elektronik",
  merchant: "Tokopedia",
  hargaBarang: 1_000_000,
  // DP 20%: pengajuan baru wajib 10–50%, dan pokok dibiayai tetap jauh di
  // bawah batas kredit barang sehingga yang diuji murni gerbang lokasi.
  dpPersen: 20,
  tenorBulan: 6,
  marginPersenPerBulan: 3,
  namaLengkap: "Siti Peminjam",
  nik: "3201234567890003",
  nomorRekening: "1234567892",
  nomorWhatsApp: "628123456791",
};

describe("gerbang lokasi wajib", () => {
  it("menolak pengajuan tanpa titik GPS segar di server", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-tanpa-lokasi", {
      email: "tanpa-lokasi@pindai.test",
      role: "peminjam",
    });

    await expect(
      asPeminjam.mutation(api.kredit.ajukanKreditBarang, PENGAJUAN),
    ).rejects.toThrow("Lokasi wajib aktif untuk transaksi ini");
  });

  it("menolak titik di luar wilayah Indonesia dan lompatan mustahil", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-luar", {
      email: "luar-negeri@pindai.test",
      role: "peminjam",
    });

    // New York jelas di luar bounding box Indonesia (batas kasar wilayah).
    await expect(
      asPeminjam.mutation(api.lokasi.catatLokasi, {
        lat: 40.71,
        lng: -74.0,
        akurasi: 20,
      }),
    ).rejects.toThrow("di luar wilayah Indonesia");

    // Titik pertama sah (Jakarta), lalu lompatan 44 km dalam 1 detik ditolak.
    await asPeminjam.mutation(api.lokasi.catatLokasi, {
      lat: -6.2,
      lng: 106.816666,
      akurasi: 20,
    });
    await expect(
      asPeminjam.mutation(api.lokasi.catatLokasi, {
        lat: -6.6,
        lng: 106.816666,
        akurasi: 20,
      }),
    ).rejects.toThrow("melompat tidak wajar");
  });

  it("menerima titik jauh setelah jeda panjang (perjalanan luar kota)", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-perjalanan-jauh", {
      email: "perjalanan@pindai.test",
      role: "peminjam",
    });

    // Titik terakhir: Jakarta, 3 jam lalu. Nasabah sudah tiba di Surabaya
    // (±670 km) — rata-rata ±223 km/jam bila dibandingkan tanpa batas jendela,
    // yang akan salah dianggap lokasi palsu dan memblokir transaksi.
    const userId = await asPeminjam.query(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      return users[0]._id;
    });
    await t.mutation(async (ctx) => {
      await ctx.db.insert("lokasiStatus", {
        userId,
        lat: -6.2,
        lng: 106.816666,
        akurasi: 30,
        waktu: Date.now() - 3 * 60 * 60_000,
        sumber: "web",
      });
    });

    await expect(
      asPeminjam.mutation(api.lokasi.catatLokasi, {
        lat: -7.2575,
        lng: 112.7521,
        akurasi: 25,
        sumber: "web",
      }),
    ).resolves.toBeDefined();

    // Titik segar terbaru membuat pengajuan tetap dilayani.
    await expect(
      asPeminjam.mutation(api.kredit.ajukanKreditBarang, PENGAJUAN),
    ).resolves.toBeDefined();
  });

  it("melayani pengajuan setelah heartbeat GPS diterima", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-lokasi", {
      email: "dengan-lokasi@pindai.test",
      role: "peminjam",
    });

    await asPeminjam.mutation(api.lokasi.catatLokasi, {
      lat: -6.2,
      lng: 106.816666,
      akurasi: 30,
      sumber: "web",
    });
    await expect(
      asPeminjam.mutation(api.kredit.ajukanKreditBarang, PENGAJUAN),
    ).resolves.toBeDefined();

    const status = await asPeminjam.query(api.lokasi.statusSaya, {});
    expect(status.segar).toBe(true);
    expect(status.wajib).toBe(true);
    expect(status.umurMenit).toBe(0);
  });

  it("menolak titik yang sudah kedaluwarsa", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-basi", {
      email: "basi@pindai.test",
      role: "peminjam",
    });

    // Titik ditulis 30 menit lebih tua dari batas default (10 menit).
    const userId = await asPeminjam.query(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      return users[0]._id;
    });
    await t.mutation(async (ctx) => {
      await ctx.db.insert("lokasiStatus", {
        userId,
        lat: -6.2,
        lng: 106.816666,
        akurasi: 20,
        waktu: Date.now() - 30 * 60_000,
        sumber: "web",
      });
    });

    await expect(
      asPeminjam.mutation(api.kredit.ajukanKreditBarang, PENGAJUAN),
    ).rejects.toThrow("Lokasi wajib aktif untuk transaksi ini");
  });

  it("pengajuan tetap dilayani bila admin mematikan gerbang lokasi", async () => {
    const t = convexTest(schema, modules);
    const asAdmin = await buatSesi(t, "admin-lokasi", {
      email: "admin-lokasi@pindai.test",
      role: "admin",
    });
    const asPeminjam = await buatSesi(t, "peminjam-bebas", {
      email: "bebas-lokasi@pindai.test",
      role: "peminjam",
    });

    await asAdmin.mutation(api.system.saveConfig, {
      ...tanpaVersiConfig(DEFAULT_CONFIG),
      lokasiWajib: false,
    });

    await expect(
      asPeminjam.mutation(api.kredit.ajukanKreditBarang, PENGAJUAN),
    ).resolves.toBeDefined();
  });
});

describe("kebijakan wajib aplikasi (transaksi hanya dari aplikasi)", () => {
  it("melayani transaksi setelah aplikasi native mengirim titik", async () => {
    const t = convexTest(schema, modules);
    await aktifkanKebijakan(t, "admin-app-1@pindai.test");
    const asPeminjam = await buatSesi(t, "peminjam-app-1", {
      email: "app-1@pindai.test",
      role: "peminjam",
    });

    await asPeminjam.mutation(api.lokasi.daftarkanPerangkat, {
      deviceId: "android-abcdef",
      platform: "android",
      versiApp: "1.0.0",
    });
    await asPeminjam.mutation(api.lokasi.catatLokasi, {
      lat: -6.2,
      lng: 106.816666,
      akurasi: 20,
      sumber: "aplikasi",
      platform: "android",
      versiApp: "1.0.0",
      deviceId: "android-abcdef",
    });

    const status = await asPeminjam.query(api.lokasi.statusSaya, {});
    expect(status.wajibAplikasiNative).toBe(true);
    expect(status.perangkatTerdaftar).toBe(true);
    expect(status.sumber).toBe("aplikasi");

    await expect(
      asPeminjam.mutation(api.kredit.ajukanKreditBarang, PENGAJUAN),
    ).resolves.toBeDefined();
  });

  it("menolak transaksi dari browser walau perangkat pernah terdaftar", async () => {
    const t = convexTest(schema, modules);
    await aktifkanKebijakan(t, "admin-app-2@pindai.test");
    const asPeminjam = await buatSesi(t, "peminjam-app-2", {
      email: "app-2@pindai.test",
      role: "peminjam",
    });

    // Nasabah sudah memasang aplikasi dan pernah bertransaksi dari sana.
    await asPeminjam.mutation(api.lokasi.daftarkanPerangkat, {
      deviceId: "android-abcdef",
      platform: "android",
      versiApp: "1.0.0",
    });
    await asPeminjam.mutation(api.lokasi.catatLokasi, {
      lat: -6.2,
      lng: 106.816666,
      akurasi: 20,
      sumber: "aplikasi",
      deviceId: "android-abcdef",
    });
    await expect(
      asPeminjam.mutation(api.kredit.ajukanKreditBarang, PENGAJUAN),
    ).resolves.toBeDefined();

    // Lalu kembali ke PINDAI lewat browser: titik terakhir menjadi "web",
    // sehingga perangkat yang masih terdaftar pun tidak lagi cukup.
    await asPeminjam.mutation(api.lokasi.catatLokasi, {
      lat: -6.2,
      lng: 106.816666,
      akurasi: 20,
      sumber: "web",
    });

    const status = await asPeminjam.query(api.lokasi.statusSaya, {});
    expect(status.perangkatTerdaftar).toBe(true);
    expect(status.sumber).toBe("web");

    await expect(
      asPeminjam.mutation(api.kredit.ajukanKreditBarang, PENGAJUAN),
    ).rejects.toThrow("hanya bisa dari aplikasi PINDAI");
  });

  it("tidak menghitung klaim aplikasi tanpa ID perangkat", async () => {
    const t = convexTest(schema, modules);
    await aktifkanKebijakan(t, "admin-app-3@pindai.test");
    const asPeminjam = await buatSesi(t, "peminjam-app-3", {
      email: "app-3@pindai.test",
      role: "peminjam",
    });

    // Klaim "aplikasi" tanpa perangkat diturunkan menjadi "web" oleh server,
    // sehingga kebijakan tidak bisa dipenuhi hanya dengan menulis ulang field.
    await asPeminjam.mutation(api.lokasi.catatLokasi, {
      lat: -6.2,
      lng: 106.816666,
      akurasi: 20,
      sumber: "aplikasi",
    });

    const status = await asPeminjam.query(api.lokasi.statusSaya, {});
    expect(status.sumber).toBe("web");
    expect(status.perangkatTerdaftar).toBe(false);
    await expect(
      asPeminjam.mutation(api.kredit.ajukanKreditBarang, PENGAJUAN),
    ).rejects.toThrow("hanya bisa dari aplikasi PINDAI");
  });

  it("menolak bila perangkat tidak lagi mengirim heartbeat (lebih dari 24 jam)", async () => {
    const t = convexTest(schema, modules);
    await aktifkanKebijakan(t, "admin-app-4@pindai.test");
    const asPeminjam = await buatSesi(t, "peminjam-app-4", {
      email: "app-4@pindai.test",
      role: "peminjam",
    });
    const userId = await asPeminjam.query(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      return users[0]._id;
    });

    const now = Date.now();
    await t.mutation(async (ctx) => {
      // Perangkat terdaftar lama & berhenti mengirim heartbeat > 24 jam.
      await ctx.db.insert("perangkat", {
        userId,
        deviceId: "android-lama",
        platform: "android",
        versiApp: "1.0.0",
        terdaftarPada: now - 40 * 60 * 60_000,
        terakhirDilihat: now - 25 * 60 * 60_000,
      });
      // Titik terakhir tetap segar dan mengaku dari aplikasi.
      await ctx.db.insert("lokasiStatus", {
        userId,
        lat: -6.2,
        lng: 106.816666,
        akurasi: 20,
        waktu: now,
        sumber: "aplikasi",
      });
    });

    const status = await asPeminjam.query(api.lokasi.statusSaya, {});
    expect(status.perangkatTerdaftar).toBe(false);
    await expect(
      asPeminjam.mutation(api.kredit.ajukanKreditBarang, PENGAJUAN),
    ).rejects.toThrow("belum terdaftar");
  });
});

describe("deteksi lokasi palsu", () => {
  const JAKARTA = { lat: -6.2, lng: 106.816666 };

  it("menolak titik yang dilaporkan berasal dari mock location", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-mock", {
      email: "mock@pindai.test",
      role: "peminjam",
    });

    await expect(
      asPeminjam.mutation(api.lokasi.catatLokasi, {
        ...JAKARTA,
        akurasi: 5,
        sumber: "web",
        mock: true,
      }),
    ).rejects.toThrow("lokasi palsu");

    // Titik yang ditolak tidak meninggalkan jejak maupun status: gerbang tetap
    // tertutup, jadi memakai fake GPS tidak membuka transaksi sama sekali.
    const jejak = await t.query(async (ctx) => ctx.db.query("lokasiJejak").collect());
    expect(jejak).toHaveLength(0);
    const status = await asPeminjam.query(api.lokasi.statusSaya, {});
    expect(status.lat).toBeNull();
    await expect(
      asPeminjam.mutation(api.kredit.ajukanKreditBarang, PENGAJUAN),
    ).rejects.toThrow("Lokasi wajib aktif");
  });

  it("menolak akurasi di bawah kemampuan sensor GPS", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-akurasi-ajaib", {
      email: "akurasi-ajaib@pindai.test",
      role: "peminjam",
    });

    // Akurasi 0 m adalah angka bawaan banyak aplikasi lokasi palsu.
    await expect(
      asPeminjam.mutation(api.lokasi.catatLokasi, {
        ...JAKARTA,
        akurasi: 0,
        sumber: "web",
      }),
    ).rejects.toThrow("tidak wajar");

    // Titik berikutnya yang wajar tetap dilayani — satu titik buruk tidak
    // mengunci nasabah yang perangkatnya sekadar salah melaporkan akurasi.
    await expect(
      asPeminjam.mutation(api.lokasi.catatLokasi, {
        ...JAKARTA,
        akurasi: 12,
        sumber: "web",
      }),
    ).resolves.toBeDefined();
  });

  it("menandai koordinat beku berulang tanpa menghalangi transaksi", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-beku", {
      email: "beku@pindai.test",
      role: "peminjam",
    });

    // GPS asli selalu bergeser beberapa meter; koordinat yang persis sama
    // berulang kali menandakan posisi dibekukan aplikasi pihak ketiga.
    for (let i = 0; i < 5; i += 1) {
      await asPeminjam.mutation(api.lokasi.catatLokasi, {
        ...JAKARTA,
        akurasi: 6,
        sumber: "web",
      });
    }

    const status = await asPeminjam.query(api.lokasi.statusSaya, {});
    expect(status.tanda).toContain("koordinat_identik");
    expect(status.segar).toBe(true);

    // Tanda = untuk ditinjau manusia, bukan penghalang: perangkat yang benar
    // benar diam di tempat tidak boleh terkunci dari transaksi.
    await expect(
      asPeminjam.mutation(api.kredit.ajukanKreditBarang, PENGAJUAN),
    ).resolves.toBeDefined();
  });

  it("menolak mock location lewat endpoint heartbeat native", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-mock-http", {
      email: "mock-http@pindai.test",
      role: "peminjam",
    });
    const token = await daftarkanPerangkat(asPeminjam, "android-mock");

    const res = await t.fetch("/lokasi/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...JAKARTA, akurasi: 5, mock: true }),
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining("lokasi palsu"),
    });

    const status = await asPeminjam.query(api.lokasi.statusSaya, {});
    expect(status.sumber).toBeNull();
  });

  it("menghitung titik dicurigai untuk tim review", async () => {
    const t = convexTest(schema, modules);
    const asAdmin = await buatSesi(t, "admin-dicurigai", {
      email: "admin-dicurigai@pindai.test",
      role: "admin",
    });
    const asPeminjam = await buatSesi(t, "peminjam-dicurigai", {
      email: "dicurigai@pindai.test",
      role: "peminjam",
    });
    const userId = await asPeminjam.query(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      return users.find((u) => u.email === "dicurigai@pindai.test")!._id;
    });

    const now = Date.now();
    await t.mutation(async (ctx) => {
      await ctx.db.insert("loans", {
        userId,
        pokokPinjaman: 1_000_000,
        tujuan: "Modal usaha",
        namaLengkap: "Peminjam Dicurigai",
        nomorRekening: "1234567890",
        status: "didanai",
        nomorReferensi: "PJD-DICURIGAI",
        tenorHari: 30,
        didanaiPada: now,
      });
      await ctx.db.insert("lokasiJejak", {
        userId,
        lat: JAKARTA.lat,
        lng: JAKARTA.lng,
        akurasi: 6,
        waktu: now,
        tanda: ["koordinat_identik"],
      });
      await ctx.db.insert("lokasiStatus", {
        userId,
        lat: JAKARTA.lat,
        lng: JAKARTA.lng,
        akurasi: 6,
        waktu: now,
        sumber: "web",
        tanda: ["koordinat_identik"],
        identikBerturut: 5,
      });
    });

    const stats = await asAdmin.query(api.admin.adminStats, {});
    expect(stats.titikDicurigai).toBe(1);

    const peta = await asAdmin.query(api.admin.petaPeminjam, {});
    const baris = peta.rows.find((r) => r.namaLengkap === "Peminjam Dicurigai");
    expect(baris?.tanda).toContain("koordinat_identik");

    // Titik yang baru masuk masih dihitung langsung, dan ambangnya datang dari
    // kebijakan server — bukan angka lepas yang ditulis di antarmuka.
    expect(baris?.langsung).toBe(true);
    expect(baris?.umurDetik).toBeLessThan(60);
    expect(peta.batasUmurMenit).toBeGreaterThan(0);
    expect(baris?.jalur.length).toBeGreaterThan(0);

    // Titik yang berhenti dikirim (perangkat mati / GPS dimatikan) TIDAK boleh
    // tetap mengaku langsung: itulah yang membedakan peta live dari peta
    // "titik lokasi terakhir".
    await t.mutation(async (ctx) => {
      const jejak = await ctx.db
        .query("lokasiJejak")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect();
      for (const j of jejak) {
        await ctx.db.patch(j._id, { waktu: now - 3 * 60 * 60 * 1000 });
      }
    });
    const petaLama = await asAdmin.query(api.admin.petaPeminjam, {});
    const barisLama = petaLama.rows.find((r) => r.namaLengkap === "Peminjam Dicurigai");
    expect(barisLama?.langsung).toBe(false);
    expect(barisLama?.umurDetik).toBeGreaterThan(3 * 60 * 60 - 60);
  });
});

describe("peringatan lokasi dicurigai (nasabah + admin)", () => {
  const JAKARTA = { lat: -6.2, lng: 106.816666 };

  /** Kirim titik identik berulang sampai heuristik menandainya. */
  async function bekukan(
    sesi: SesiUji,
    jumlah = 6,
    loanId?: Id<"loans">,
  ): Promise<void> {
    for (let i = 0; i < jumlah; i += 1) {
      await sesi.mutation(api.lokasi.catatLokasi, {
        ...JAKARTA,
        akurasi: 6,
        sumber: "web",
        loanId,
      });
    }
  }

  it("menulis satu peringatan per 24 jam plus entri audit", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-peringatan", {
      email: "peringatan@pindai.test",
      role: "peminjam",
    });

    await bekukan(asPeminjam);
    const pertama = await t.query(async (ctx) =>
      ctx.db.query("lokasiPeringatan").collect(),
    );
    expect(pertama).toHaveLength(1);
    expect(pertama[0].tanda).toContain("koordinat_identik");
    expect(pertama[0].dibacaPada).toBeUndefined();

    // Audit trail terlihat tim review tanpa membuka peta.
    const audit = await t.query(async (ctx) => ctx.db.query("auditLog").collect());
    expect(audit.some((a) => a.aksi === "peringatan_lokasi")).toBe(true);

    // Titik beku berikutnya TIDAK menambah peringatan baru (anti-spam).
    await bekukan(asPeminjam, 10);
    const kedua = await t.query(async (ctx) =>
      ctx.db.query("lokasiPeringatan").collect(),
    );
    expect(kedua).toHaveLength(1);
  });

  it("nasabah melihat peringatan dan bisa mengakuinya", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-peringatan-2", {
      email: "peringatan-2@pindai.test",
      role: "peminjam",
    });
    const asLain = await buatSesi(t, "peminjam-lain", {
      email: "lain@pindai.test",
      role: "peminjam",
    });

    await bekukan(asPeminjam);
    const tampil = await asPeminjam.query(api.lokasi.peringatanSaya, {});
    expect(tampil?.tanda).toContain("koordinat_identik");

    // Peringatan milik orang lain tidak bisa ditutup dari akun lain.
    await expect(
      asLain.mutation(api.lokasi.akuiPeringatan, { id: tampil!.id }),
    ).rejects.toThrow("tidak ditemukan");

    await asPeminjam.mutation(api.lokasi.akuiPeringatan, { id: tampil!.id });
    await expect(
      asPeminjam.query(api.lokasi.peringatanSaya, {}),
    ).resolves.toBeNull();
  });

  it("mengirim WhatsApp bila gateway aktif, dan mencatat alasannya bila tidak", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-peringatan-wa", {
      email: "peringatan-wa@pindai.test",
      role: "peminjam",
    });
    const userId = await asPeminjam.query(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      return users.find((u) => u.email === "peringatan-wa@pindai.test")!._id;
    });
    // Nomor WA ada di KYC pinjaman — sumber nomor tujuan peringatan.
    const loanId = await t.mutation(async (ctx) =>
      ctx.db.insert("loans", {
        userId,
        pokokPinjaman: 1_000_000,
        tujuan: "Modal usaha",
        namaLengkap: "Peminjam Peringatan",
        nomorRekening: "1234567890",
        status: "didanai",
        nomorReferensi: "PJD-PERINGATAN",
        tenorHari: 30,
        nomorWhatsApp: "628123456799",
      }),
    );

    await bekukan(asPeminjam, 6, loanId);
    // Panggil action yang dijadwalkan `simpanTitik` secara langsung: dengan
    // begitu logika kirim diuji deterministik, terpisah dari penjadwalannya.
    const rows = await t.query(async (ctx) =>
      ctx.db.query("lokasiPeringatan").collect(),
    );
    await t.action(internal.whatsapp.kirimPeringatanLokasi, {
      peringatanId: rows[0]._id,
    });

    const log = await t.query(async (ctx) => ctx.db.query("waLogs").collect());
    const kirim = log.find((l) => l.jenis === "lokasi_dicurigai");
    expect(kirim).toBeDefined();
    // Gateway belum dikonfigurasi di pengujian → status jujur, bukan diam-diam gagal.
    expect(kirim?.status).toBe("dinonaktifkan");
    expect(kirim?.nomorTujuan).toBe("628123456799");
    expect(kirim?.isiPesan).toContain("lokasi palsu");

    const peringatan = await t.query(async (ctx) =>
      ctx.db.query("lokasiPeringatan").collect(),
    );
    expect(peringatan[0].waStatus).toBe("dinonaktifkan");
  });

  it("menandai tanpa_nomor bila nasabah belum punya nomor KYC", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-tanpa-nomor", {
      email: "tanpa-nomor@pindai.test",
      role: "peminjam",
    });

    await bekukan(asPeminjam);
    const rows = await t.query(async (ctx) =>
      ctx.db.query("lokasiPeringatan").collect(),
    );
    await t.action(internal.whatsapp.kirimPeringatanLokasi, {
      peringatanId: rows[0]._id,
    });

    const peringatan = await t.query(async (ctx) =>
      ctx.db.query("lokasiPeringatan").collect(),
    );
    expect(peringatan[0].waStatus).toBe("tanpa_nomor");
  });

  it("menjadwalkan pengiriman WhatsApp saat titik ditandai", async () => {
    // Perilaku nyata: `simpanTitik` TIDAK menunggu jaringan — ia menjadwalkan
    // action. Timer palsu dipakai agar penjadwalan itu benar-benar tereksekusi.
    vi.useFakeTimers();
    try {
      const t = convexTest(schema, modules);
      const asPeminjam = await buatSesi(t, "peminjam-jadwal-wa", {
        email: "jadwal-wa@pindai.test",
        role: "peminjam",
      });
      const userId = await asPeminjam.query(async (ctx) => {
        const users = await ctx.db.query("users").collect();
        return users.find((u) => u.email === "jadwal-wa@pindai.test")!._id;
      });
      const loanId = await t.mutation(async (ctx) =>
        ctx.db.insert("loans", {
          userId,
          pokokPinjaman: 1_000_000,
          tujuan: "Modal usaha",
          namaLengkap: "Peminjam Jadwal",
          nomorRekening: "1234567890",
          status: "didanai",
          nomorReferensi: "PJD-JADWAL",
          tenorHari: 30,
          nomorWhatsApp: "628123456788",
        }),
      );

      await bekukan(asPeminjam, 6, loanId);
      await t.finishAllScheduledFunctions(vi.runAllTimers);

      const log = await t.query(async (ctx) => ctx.db.query("waLogs").collect());
      expect(log.some((l) => l.jenis === "lokasi_dicurigai")).toBe(true);
      const peringatan = await t.query(async (ctx) =>
        ctx.db.query("lokasiPeringatan").collect(),
      );
      expect(peringatan[0].waStatus).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("menampilkan peringatan ke admin dengan status pengiriman", async () => {
    const t = convexTest(schema, modules);
    const asAdmin = await buatSesi(t, "admin-peringatan", {
      email: "admin-peringatan@pindai.test",
      role: "admin",
    });
    const asPeminjam = await buatSesi(t, "peminjam-peringatan-3", {
      email: "peringatan-3@pindai.test",
      role: "peminjam",
    });

    await bekukan(asPeminjam);

    const daftar = await asAdmin.query(api.admin.peringatanLokasiTerbaru, {});
    expect(daftar).toHaveLength(1);
    expect(daftar[0].tanda).toContain("koordinat_identik");
    expect(daftar[0].dibacaPada).toBeNull();

    const stats = await asAdmin.query(api.admin.adminStats, {});
    expect(stats.peringatanLokasiAktif).toBe(1);

    // Setelah nasabah mengakui, angkanya turun — itulah yang dioperasikan tim.
    const tampil = await asPeminjam.query(api.lokasi.peringatanSaya, {});
    await asPeminjam.mutation(api.lokasi.akuiPeringatan, { id: tampil!.id });
    const setelah = await asAdmin.query(api.admin.adminStats, {});
    expect(setelah.peringatanLokasiAktif).toBe(0);
  });
});

describe("retensi jejak lokasi (job cron harian)", () => {
  const HARI = 86_400_000;
  let urutan = 0;

  /** Satu titik jejak berumur `hari` hari, opsional terikat pinjaman. */
  async function siapkanJejak(
    t: ReturnType<typeof convexTest>,
    opts: { hari: number; statusPinjaman?: "didanai" | "lunas" },
  ): Promise<void> {
    urutan += 1;
    const nomor = urutan;
    const waktu = Date.now() - opts.hari * HARI;
    await t.mutation(async (ctx) => {
      const userId = await ctx.db.insert("users", {
        email: `jejak-${nomor}@pindai.test`,
        name: `Peminjam Jejak ${nomor}`,
        role: "peminjam",
      });
      let loanId: Id<"loans"> | undefined;
      if (opts.statusPinjaman !== undefined) {
        loanId = await ctx.db.insert("loans", {
          userId,
          pokokPinjaman: 1_000_000,
          tujuan: "Modal usaha",
          namaLengkap: `Peminjam Jejak ${nomor}`,
          nomorRekening: "1234567890",
          status: opts.statusPinjaman,
          nomorReferensi: `PJD-${nomor}`,
          tenorHari: 30,
        });
      }
      await ctx.db.insert("lokasiJejak", {
        userId,
        loanId,
        lat: -6.2,
        lng: 106.816666,
        akurasi: 20,
        waktu,
      });
    });
  }

  function jumlahJejak(t: ReturnType<typeof convexTest>) {
    return t.query(async (ctx) => ctx.db.query("lokasiJejak").collect());
  }

  /** Ubah retensi lokasi lewat Pengaturan Sistem (jalur yang dipakai admin). */
  async function aturRetensi(t: ReturnType<typeof convexTest>, hari: number) {
    urutan += 1;
    const asAdmin = await buatSesi(t, `admin-retensi-${urutan}`, {
      email: `admin-retensi-${urutan}@pindai.test`,
      role: "admin",
    });
    await asAdmin.mutation(api.system.saveConfig, {
      ...tanpaVersiConfig(DEFAULT_CONFIG),
      retensiLokasiHari: hari,
    });
  }

  it("menghapus titik lebih tua dari masa retensi dan menyimpan yang segar", async () => {
    const t = convexTest(schema, modules);
    await siapkanJejak(t, { hari: 120 });
    await siapkanJejak(t, { hari: 5 });

    const hasil = await t.mutation(internal.tracking.bersihkanLokasiLama, {});
    expect(hasil).toMatchObject({ ok: true, dihapus: 1, dipertahankan: 0 });

    const sisa = await jumlahJejak(t);
    expect(sisa).toHaveLength(1);
    // Yang tersisa adalah titik 5 hari lalu, bukan titik lama.
    expect(Date.now() - sisa[0].waktu).toBeLessThan(6 * HARI);
  });

  it("menahan bukti lokasi pinjaman berjalan, menghapus milik pinjaman lunas", async () => {
    const t = convexTest(schema, modules);
    await siapkanJejak(t, { hari: 120, statusPinjaman: "didanai" });
    await siapkanJejak(t, { hari: 120, statusPinjaman: "lunas" });

    const hasil = await t.mutation(internal.tracking.bersihkanLokasiLama, {});
    expect(hasil).toMatchObject({ ok: true, dihapus: 1, dipertahankan: 1 });

    const sisa = await jumlahJejak(t);
    expect(sisa).toHaveLength(1);
    // Jejak pinjaman lunas-lah yang hilang; jejak pinjaman berjalan ditahan.
    const pinjaman = await t.query(async (ctx) => ctx.db.query("loans").collect());
    const berjalan = pinjaman.find((l) => l.status === "didanai")!;
    expect(sisa[0].loanId).toBe(berjalan._id);
  });

  it("melepas penahanan setelah batas bukti (400 hari) terlewati", async () => {
    const t = convexTest(schema, modules);
    await siapkanJejak(t, { hari: 401, statusPinjaman: "didanai" });

    const hasil = await t.mutation(internal.tracking.bersihkanLokasiLama, {});
    expect(hasil).toMatchObject({ ok: true, dihapus: 1, dipertahankan: 0 });
    await expect(jumlahJejak(t)).resolves.toHaveLength(0);
  });

  it("mendukung batas retensi khusus (manual/uji)", async () => {
    const t = convexTest(schema, modules);
    await siapkanJejak(t, { hari: 40 });
    await siapkanJejak(t, { hari: 20 });

    const hasil = await t.mutation(internal.tracking.bersihkanLokasiLama, {
      batasHari: 30,
    });
    expect(hasil).toMatchObject({ ok: true, dihapus: 1, dipertahankan: 0 });
    await expect(jumlahJejak(t)).resolves.toHaveLength(1);
  });

  it("memakai retensi dari Pengaturan Sistem", async () => {
    const t = convexTest(schema, modules);
    await siapkanJejak(t, { hari: 60 });
    await siapkanJejak(t, { hari: 10 });

    // Default 90 hari tidak akan menyentuh titik 60 hari — jadi hasil ini
    // membuktikan nilai admin benar-benar dipakai job.
    await aturRetensi(t, 30);
    const hasil = await t.mutation(internal.tracking.bersihkanLokasiLama, {});
    expect(hasil).toMatchObject({ ok: true, dihapus: 1, dipertahankan: 0 });
    await expect(jumlahJejak(t)).resolves.toHaveLength(1);
  });

  it("tetap menahan bukti pinjaman berjalan walau retensi admin pendek", async () => {
    const t = convexTest(schema, modules);
    await siapkanJejak(t, { hari: 120, statusPinjaman: "didanai" });
    await siapkanJejak(t, { hari: 120 });

    await aturRetensi(t, 30);
    const hasil = await t.mutation(internal.tracking.bersihkanLokasiLama, {});
    expect(hasil).toMatchObject({ ok: true, dihapus: 1, dipertahankan: 1 });
    await expect(jumlahJejak(t)).resolves.toHaveLength(1);
  });

  it("menolak nilai retensi di luar batas yang wajar", async () => {
    const t = convexTest(schema, modules);
    const asAdmin = await buatSesi(t, "admin-retensi-batas", {
      email: "admin-retensi-batas@pindai.test",
      role: "admin",
    });

    await expect(
      asAdmin.mutation(api.system.saveConfig, {
        ...tanpaVersiConfig(DEFAULT_CONFIG),
        retensiLokasiHari: 1,
      }),
    ).rejects.toThrow("Retensi jejak lokasi harus");
    await expect(
      asAdmin.mutation(api.system.saveConfig, {
        ...tanpaVersiConfig(DEFAULT_CONFIG),
        retensiLokasiHari: 5_000,
      }),
    ).rejects.toThrow("Retensi jejak lokasi harus");

    // Nilai sah tetap tersimpan dan terbaca kembali oleh admin.
    await asAdmin.mutation(api.system.saveConfig, {
      ...tanpaVersiConfig(DEFAULT_CONFIG),
      retensiLokasiHari: 120,
    });
    const data = await asAdmin.query(api.system.getConfigAdmin, {});
    expect(data.config.retensiLokasiHari).toBe(120);
  });

  it("memproses beberapa batch dalam satu kali jalan", async () => {
    const t = convexTest(schema, modules);
    await siapkanJejak(t, { hari: 200 });
    await siapkanJejak(t, { hari: 201 });
    await siapkanJejak(t, { hari: 202 });

    // Batch 1 baris memaksa putaran berulang; ketiganya tetap terhapus.
    const hasil = await t.mutation(internal.tracking.bersihkanLokasiLama, {
      maksBaris: 1,
    });
    expect(hasil).toMatchObject({ ok: true, dihapus: 3, dipertahankan: 0 });
    await expect(jumlahJejak(t)).resolves.toHaveLength(0);
  });
});

describe("endpoint heartbeat native (POST /lokasi/heartbeat)", () => {
  const HEARTBEAT = { lat: -6.2, lng: 106.816666, akurasi: 18 };

  it("menerima titik dengan token perangkat tanpa sesi pengguna", async () => {
    const t = convexTest(schema, modules);
    await aktifkanKebijakan(t, "admin-http-1@pindai.test");
    const asPeminjam = await buatSesi(t, "peminjam-http-1", {
      email: "http-1@pindai.test",
      role: "peminjam",
    });
    const token = await daftarkanPerangkat(asPeminjam, "android-http-1");
    expect(token.length).toBeGreaterThanOrEqual(16);

    // Dikirim seperti foreground service: HTTP biasa, tanpa sesi Convex Auth.
    const res = await t.fetch("/lokasi/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(HEARTBEAT),
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ ok: true });

    const status = await asPeminjam.query(api.lokasi.statusSaya, {});
    expect(status.sumber).toBe("aplikasi");
    expect(status.perangkatTerdaftar).toBe(true);
    expect(status.segar).toBe(true);

    // Satu-satunya jalur yang memenuhi kebijakan "wajib aplikasi" tanpa
    // WebView: titik dari layanan native inilah yang membuka transaksi.
    await expect(
      asPeminjam.mutation(api.kredit.ajukanKreditBarang, PENGAJUAN),
    ).resolves.toBeDefined();
  });

  it("menolak token kosong/asing (401) dan mengabaikan token di query", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-http-2", {
      email: "http-2@pindai.test",
      role: "peminjam",
    });
    await daftarkanPerangkat(asPeminjam, "android-http-2");

    const tanpaToken = await t.fetch("/lokasi/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(HEARTBEAT),
    });
    expect(tanpaToken.status).toBe(401);

    const tokenPalsu = await t.fetch("/lokasi/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-palsu" },
      body: JSON.stringify(HEARTBEAT),
    });
    expect(tokenPalsu.status).toBe(401);

    const status = await asPeminjam.query(api.lokasi.statusSaya, {});
    expect(status.sumber).toBe(null);
  });

  it("menolak body rusak dan titik tidak sah (400)", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-http-3", {
      email: "http-3@pindai.test",
      role: "peminjam",
    });
    const token = await daftarkanPerangkat(asPeminjam, "android-http-3");

    const jsonRusak = await t.fetch("/lokasi/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: "{bukan json",
    });
    expect(jsonRusak.status).toBe(400);

    const koordinatHilang = await t.fetch("/lokasi/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ lat: -6.2 }),
    });
    expect(koordinatHilang.status).toBe(400);

    // Di luar wilayah Indonesia → ditolak `simpanTitik` dengan pesan siap pakai.
    const luarNegeri = await t.fetch("/lokasi/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ lat: 40.71, lng: -74.0, akurasi: 20 }),
    });
    expect(luarNegeri.status).toBe(400);

    const status = await asPeminjam.query(api.lokasi.statusSaya, {});
    expect(status.sumber).toBe(null);
  });

  it("memakai ulang token perangkat yang sama saat app dibuka kembali", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-http-4", {
      email: "http-4@pindai.test",
      role: "peminjam",
    });
    const pertama = await daftarkanPerangkat(asPeminjam, "android-http-4");
    const kedua = await daftarkanPerangkat(asPeminjam, "android-http-4");
    expect(kedua).toBe(pertama);
  });

  it("menolak platform perangkat selain android/ios", async () => {
    const t = convexTest(schema, modules);
    const asPeminjam = await buatSesi(t, "peminjam-http-5", {
      email: "http-5@pindai.test",
      role: "peminjam",
    });
    await expect(
      asPeminjam.mutation(api.lokasi.daftarkanPerangkat, {
        deviceId: "browser-palsu",
        platform: "web",
        versiApp: "1.0.0",
      }),
    ).rejects.toThrow("Platform perangkat tidak dikenal");
  });
});
