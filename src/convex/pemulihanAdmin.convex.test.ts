/**
 * Tes kode pemulihan TOTP admin + "keluarkan semua perangkat".
 *
 * Alur yang diuji:
 *  - Aktivasi TOTP menghasilkan 8 kode pemulihan; server hanya menyimpan hash.
 *  - Kode pemulihan valid membuka gate TOTP (sekali pakai) dan tidak bisa
 *    dipakai ulang; percobaan salah dibatasi.
 *  - `buatKodePemulihan` mengganti seluruh kode lama dan menolak kode TOTP
 *    yang sudah terpakai (anti-replay).
 *  - `keluarkanSemuaPerangkat` menghapus sesi Auth perangkat lain, mencabut
 *    token perangkat tepercaya lain, dan mempertahankan sesi saat ini.
 *
 * Menjalankan: bunx vitest run src/convex/pemulihanAdmin.convex.test.ts
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import { totpAt, totpNow } from "../lib/totp";
import schema from "./schema";
import {
  buatPengguna,
  buatSesiLain,
  siapkanPengguna,
} from "./test.helpers";
import { modules } from "./test.setup";
import { hashTokenPerangkat } from "./security";

const buatKontek = () => convexTest(schema, modules);

describe("kode pemulihan TOTP admin", () => {
  it("membuat 8 kode saat aktivasi, menyimpan hash saja, dan membuka gate sekali pakai", async () => {
    const t = buatKontek();
    const admin = await buatPengguna(t, "Admin Pulih", {
      email: "pulih-1@pindai.test",
      emailVerificationTime: Date.now(),
      role: "admin",
    });

    const mulai = await admin.sesi.mutation(api.security.startTotpSetup, {});
    const konfirmasi = await admin.sesi.mutation(api.security.confirmTotpSetup, {
      kode: await totpNow(mulai.secret),
    });
    expect(konfirmasi.ok).toBe(true);
    expect(konfirmasi.kodePemulihan).toHaveLength(8);
    for (const kode of konfirmasi.kodePemulihan) {
      expect(kode).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    }

    // Server hanya menyimpan hash SHA-256, bukan kode mentah.
    const mfa = await t.run((ctx) => ctx.db.query("mfaSettings").collect());
    expect(mfa).toHaveLength(1);
    const hashes = mfa[0].recoveryCodeHashes ?? [];
    expect(hashes).toHaveLength(8);
    for (const h of hashes) expect(h).toMatch(/^[0-9a-f]{64}$/);
    for (const kode of konfirmasi.kodePemulihan) {
      expect(hashes).not.toContain(kode);
      expect(hashes).not.toContain(kode.replace("-", "").toLowerCase());
    }
    expect(
      (await admin.sesi.query(api.security.myTotpStatus, {})).jumlahKodePemulihan,
    ).toBe(8);

    // Sesi baru (perangkat lain) belum lolos gate.
    const lain = await buatSesiLain(t, "Browser Lain", admin.userId);
    expect((await lain.sesi.query(api.security.totpGateStatus, {})).verified).toBe(false);

    // Kode pemulihan diterima walau formatnya huruf kecil / berspasi.
    const pakai = await lain.sesi.mutation(api.security.pakaiKodePemulihan, {
      kode: `  ${konfirmasi.kodePemulihan[0].toLowerCase().replace("-", " - ")}  `,
      perangkat: "Browser Lain",
      ip: "127.0.0.1",
    });
    expect(pakai).toMatchObject({ ok: true, sisa: 7 });
    expect((await lain.sesi.query(api.security.totpGateStatus, {})).verified).toBe(true);
    await expect(lain.sesi.query(api.security.assertAdminSession, {})).resolves.toEqual({
      ok: true,
    });

    // Kode yang sama tidak bisa dipakai dua kali.
    const ulang = await lain.sesi.mutation(api.security.pakaiKodePemulihan, {
      kode: konfirmasi.kodePemulihan[0],
      perangkat: "Browser Lain",
      ip: "127.0.0.1",
    });
    expect(ulang).toMatchObject({ ok: false, sisa: 7 });
    expect(
      (await admin.sesi.query(api.security.myTotpStatus, {})).jumlahKodePemulihan,
    ).toBe(7);
  });

  it("membuat ulang kode pemulihan: kode lama gugur dan kode TOTP bekas ditolak", async () => {
    const t = buatKontek();
    const admin = await buatPengguna(t, "Admin Pulih 2", {
      email: "pulih-2@pindai.test",
      emailVerificationTime: Date.now(),
      role: "admin",
    });
    const mulai = await admin.sesi.mutation(api.security.startTotpSetup, {});
    const hasilAwal = await admin.sesi.mutation(api.security.confirmTotpSetup, {
      kode: await totpNow(mulai.secret),
    });
    const kodeLama = hasilAwal.kodePemulihan[0];

    // Simulasikan kode TOTP yang sudah dipakai di jendela ini.
    const counter = Math.floor(Date.now() / 30_000);
    const kodeSekarang = await totpAt(mulai.secret, counter);
    await t.run(async (ctx) => {
      const m = await ctx.db.query("mfaSettings").first();
      if (m !== null) await ctx.db.patch(m._id, { totpLastCounter: counter });
    });
    const bekas = await admin.sesi.mutation(api.security.buatKodePemulihan, {
      kode: kodeSekarang,
    });
    expect(bekas.ok).toBe(false);

    // Jendela berikutnya: kode TOTP sah -> 8 kode baru menggantikan yang lama.
    await t.run(async (ctx) => {
      const m = await ctx.db.query("mfaSettings").first();
      if (m !== null) await ctx.db.patch(m._id, { totpLastCounter: counter - 1 });
    });
    const baru = await admin.sesi.mutation(api.security.buatKodePemulihan, {
      kode: kodeSekarang,
    });
    expect(baru.ok).toBe(true);
    if (!baru.ok) throw new Error("Pembuatan ulang kode pemulihan gagal.");
    expect(baru.kodePemulihan).toHaveLength(8);
    expect(baru.kodePemulihan).not.toContain(kodeLama);

    const lain = await buatSesiLain(t, "Browser Lain 2", admin.userId);
    const lamaDitolak = await lain.sesi.mutation(api.security.pakaiKodePemulihan, {
      kode: kodeLama,
      perangkat: "Browser Lain 2",
      ip: "127.0.0.1",
    });
    expect(lamaDitolak.ok).toBe(false);
    const baruDiterima = await lain.sesi.mutation(api.security.pakaiKodePemulihan, {
      kode: baru.kodePemulihan[0],
      perangkat: "Browser Lain 2",
      ip: "127.0.0.1",
    });
    expect(baruDiterima).toMatchObject({ ok: true, sisa: 7 });
  });
});

describe("keluarkan semua perangkat", () => {
  it("menghapus sesi Auth & perangkat tepercaya lain, mempertahankan sesi saat ini", async () => {
    const t = buatKontek();
    const admin = await siapkanPengguna(t, "Admin Keluar", {
      email: "keluar-1@pindai.test",
      role: "admin",
    });
    const lain = await buatSesiLain(t, "HP Lain", admin.userId);
    const tokenIni = "token-perangkat-ini-0123456789abcdef";
    const tokenLain = "token-perangkat-lain-0123456789abcdef";
    const hashIni = await hashTokenPerangkat(tokenIni);
    const hashLain = await hashTokenPerangkat(tokenLain);

    await t.run(async (ctx) => {
      const now = Date.now();
      await ctx.db.insert("trustedDevices", {
        userId: admin.userId,
        tokenHash: hashIni,
        perangkat: "Perangkat Ini",
        dibuatPada: now,
        kedaluwarsaPada: now + 86_400_000,
      });
      await ctx.db.insert("trustedDevices", {
        userId: admin.userId,
        tokenHash: hashLain,
        perangkat: "Perangkat Lain",
        dibuatPada: now,
        kedaluwarsaPada: now + 86_400_000,
      });
      await ctx.db.insert("sessions", {
        userId: admin.userId,
        sessionId: "sesi-web-ini",
        perangkat: "Ini",
        ip: "127.0.0.1",
        waktuMulai: now,
      });
      await ctx.db.insert("sessions", {
        userId: admin.userId,
        sessionId: "sesi-web-lain",
        perangkat: "Lain",
        ip: "127.0.0.2",
        waktuMulai: now,
      });
    });

    const hasil = await admin.sesi.mutation(api.security.keluarkanSemuaPerangkat, {
      sessionId: "sesi-web-ini",
      tokenPerangkat: tokenIni,
    });
    expect(hasil).toEqual({
      ok: true,
      sesiDiakhiri: 1,
      sesiAuthDicabut: 1,
      perangkatDicabut: 1,
    });

    // Sesi Auth perangkat lain dihapus; sesi saat ini tetap ada.
    const authTersisa = await t.run((ctx) =>
      ctx.db
        .query("authSessions")
        .withIndex("userId", (q) => q.eq("userId", admin.userId))
        .collect(),
    );
    expect(authTersisa.map((s) => s._id)).toEqual([admin.authSessionId]);

    // Baris sessions: sesi web ini hidup, sesi lain diakhiri.
    const sesiWeb = await t.run((ctx) =>
      ctx.db
        .query("sessions")
        .withIndex("by_user", (q) => q.eq("userId", admin.userId))
        .collect(),
    );
    expect(sesiWeb.find((s) => s.sessionId === "sesi-web-ini")?.waktuBerakhir).toBeUndefined();
    expect(sesiWeb.find((s) => s.sessionId === "sesi-web-lain")?.waktuBerakhir).toBeDefined();

    // Token perangkat: milik perangkat ini utuh, milik perangkat lain dicabut.
    const perangkat = await t.run((ctx) =>
      ctx.db
        .query("trustedDevices")
        .withIndex("by_user", (q) => q.eq("userId", admin.userId))
        .collect(),
    );
    expect(perangkat.find((d) => d.tokenHash === hashIni)?.dicabutPada).toBeUndefined();
    expect(perangkat.find((d) => d.tokenHash === hashLain)?.dicabutPada).toBeDefined();

    // Sesi saat ini tetap boleh memakai panel admin.
    await expect(admin.sesi.query(api.security.assertAdminSession, {})).resolves.toEqual({
      ok: true,
    });
    // Identitas uji convex-test tidak membaca baris authSessions, tetapi
    // server menolak sesi yang sesinya sudah dihapus: getCurrentAuthSessionId
    // memeriksa barisnya ada dan belum kedaluwarsa.
    await expect(lain.sesi.query(api.security.assertAdminSession, {})).rejects.toThrow(
      /Verifikasi TOTP|Akses admin|masuk/i,
    );
  });
});
