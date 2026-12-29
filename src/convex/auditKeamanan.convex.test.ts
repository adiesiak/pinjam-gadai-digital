/**
 * Tes regresi untuk temuan audit keamanan (di luar modul notifikasi):
 *  - Operasi admin yang dulu hanya `requireAdminRole` kini menuntut TOTP
 *    (admin tanpa TOTP / sesi belum terverifikasi ditolak).
 *  - `daftarHitamPublik.cuplikan` hanya mengembalikan angka agregat.
 *  - Jalur pemulihan rate-limit kata sandi admin ikut terkena lockout TOTP.
 *  - `disableTotp` terkena lockout/anti-replay.
 *  - Rotasi authenticator mencabut perangkat tepercaya lama.
 *
 * Menjalankan: bunx vitest run src/convex/auditKeamanan.convex.test.ts
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api, internal } from "./_generated/api";
import { totpNow } from "../lib/totp";
import schema from "./schema";
import {
  TEST_TOTP_SECRET,
  aktifkanTotpUntukSesi,
  buatPengguna,
  siapkanPengguna,
} from "./test.helpers";
import { modules } from "./test.setup";

const buatKontek = () => convexTest(schema, modules);

describe("penutupan temuan audit keamanan", () => {
  it("admin tanpa TOTP ditolak di operasi yang sebelumnya role-only", async () => {
    const t = buatKontek();
    const admin = await buatPengguna(t, "Admin Tanpa TOTP", {
      email: "audit-admin-no-totp@pindai.test",
      emailVerificationTime: Date.now(),
      role: "admin",
    });
    // Array FUNGSI (bukan promise yang dibuat lebih dulu): promise yang
    // menolak sebelum `expect` terpasang akan dianggap unhandled rejection.
    const tolak: Array<() => Promise<unknown>> = [
      () => admin.sesi.query(api.adminDashboard.ringkasan, {}),
      () => admin.sesi.query(api.angsuran.daftarBuktiAngsuran, {}),
      () => admin.sesi.query(api.daftarHitam.antreanVerifikasi, {}),
      () => admin.sesi.query(api.daftarHitam.antreanAkses, {}),
      () => admin.sesi.query(api.doorprize.ringkasanAdmin, {}),
      () => admin.sesi.query(api.laporanGalat.daftar, {}),
      () => admin.sesi.query(api.laporanGalat.ringkasanGalat, {}),
      () => admin.sesi.query(api.matchingQueue.ringkasanAntrean, {}),
      () => admin.sesi.query(api.perpanjanganPinjaman.daftarPembayaranPinjaman, {}),
    ];
    for (const p of tolak) {
      await expect(p()).rejects.toThrow(/aktifkan TOTP/i);
    }
  });

  it("admin ber-TOTP tetapi sesi belum diverifikasi juga ditolak (query & mutasi)", async () => {
    const t = buatKontek();
    const admin = await buatPengguna(t, "Admin Belum Verifikasi", {
      email: "audit-admin-unverified@pindai.test",
      emailVerificationTime: Date.now(),
      role: "admin",
    });
    await aktifkanTotpUntukSesi(t, admin.userId, admin.authSessionId, []);

    await expect(admin.sesi.query(api.adminDashboard.ringkasan, {})).rejects.toThrow(
      /TOTP diperlukan/i,
    );
    await expect(admin.sesi.query(api.laporanGalat.daftar, {})).rejects.toThrow(
      /TOTP diperlukan/i,
    );
    await expect(admin.sesi.query(api.matchingQueue.ringkasanAntrean, {})).rejects.toThrow(
      /TOTP diperlukan/i,
    );
    // Mutasi tulis: guard harus jalan SEBELUM validasi isi.
    await expect(
      admin.sesi.mutation(api.laporanGalat.tandaiBanyak, {
        ids: [],
        status: "selesai",
      }),
    ).rejects.toThrow(/TOTP diperlukan/i);
  });

  it("cuplikan daftar hitam publik hanya mengembalikan angka agregat", async () => {
    const t = buatKontek();
    const hasil = await t.query(api.daftarHitamPublik.cuplikan, {});
    expect(Object.keys(hasil).sort()).toEqual(["semuaBerbukti", "terverifikasi", "total"]);
    expect(hasil).toEqual({ total: 0, terverifikasi: 0, semuaBerbukti: true });
  });

  it("jalur pemulihan batas kata sandi admin dibatasi lockout TOTP", async () => {
    const t = buatKontek();
    const admin = await buatPengguna(t, "Admin Kunci", {
      email: "audit-lockout@pindai.test",
      emailVerificationTime: Date.now(),
      role: "admin",
    });
    await t.run((ctx) =>
      ctx.db.insert("mfaSettings", { userId: admin.userId, totpSecret: TEST_TOTP_SECRET }),
    );
    for (let i = 0; i < 5; i += 1) {
      const hasil = await t.mutation(internal.security.bukaBatasKataSandiDenganTotp, {
        email: "audit-lockout@pindai.test",
        kode: "000000",
      });
      expect(hasil.ok).toBe(false);
    }
    const mfa = await t.run((ctx) => ctx.db.query("mfaSettings").first());
    expect(mfa?.totpTerkunciSampai ?? 0).toBeGreaterThan(Date.now());

    // Bahkan kode TOTP yang sah ditolak selama terkunci.
    const sah = await t.mutation(internal.security.bukaBatasKataSandiDenganTotp, {
      email: "audit-lockout@pindai.test",
      kode: await totpNow(TEST_TOTP_SECRET),
    });
    expect(sah.ok).toBe(false);
  });

  it("disableTotp terkena lockout dan 2FA tetap aktif", async () => {
    const t = buatKontek();
    const admin = await siapkanPengguna(t, "Admin Disable", {
      email: "audit-disable-totp@pindai.test",
      role: "admin",
    });
    for (let i = 0; i < 5; i += 1) {
      const hasil = await admin.sesi.mutation(api.security.disableTotp, { kode: "000000" });
      expect(hasil.ok).toBe(false);
    }
    await expect(
      admin.sesi.mutation(api.security.disableTotp, {
        kode: await totpNow(TEST_TOTP_SECRET),
      }),
    ).rejects.toThrow(/dikunci/i);
    expect((await admin.sesi.query(api.security.myTotpStatus, {})).aktif).toBe(true);
  });

  it("rotasi authenticator mencabut perangkat tepercaya lama", async () => {
    const t = buatKontek();
    const admin = await siapkanPengguna(t, "Admin Rotasi", {
      email: "audit-rotasi-totp@pindai.test",
      role: "admin",
    });
    await t.run(async (ctx) => {
      const now = Date.now();
      await ctx.db.insert("trustedDevices", {
        userId: admin.userId,
        tokenHash: "b".repeat(64),
        perangkat: "Perangkat Lama",
        dibuatPada: now,
        kedaluwarsaPada: now + 86_400_000,
      });
    });
    const mulai = await admin.sesi.mutation(api.security.startTotpSetup, {});
    const hasil = await admin.sesi.mutation(api.security.confirmTotpSetup, {
      kode: await totpNow(mulai.secret),
    });
    expect(hasil.ok).toBe(true);
    const perangkat = await t.run((ctx) => ctx.db.query("trustedDevices").collect());
    expect(perangkat.length).toBeGreaterThan(0);
    expect(perangkat.every((d) => d.dicabutPada !== undefined)).toBe(true);
  });
});
