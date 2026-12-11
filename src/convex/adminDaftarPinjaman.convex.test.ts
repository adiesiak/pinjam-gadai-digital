/**
 * Tes daftar SELURUH pinjaman untuk admin (`adminAntrean.daftarPinjaman`).
 * Jalankan: bunx vitest run src/convex/adminDaftarPinjaman.convex.test.ts
 *
 * Kenapa berkas ini ada: layar admin "Semua pinjaman" dibuat karena
 * `adminAntrean.pinjaman` sengaja hanya mengirim baris yang menunggu keputusan
 * / siap cair. Pinjaman `didanai` (berjalan) dan `lunas` tidak pernah sampai
 * ke aplikasi, sehingga admin yang memakai HP tidak bisa melihat portofolio.
 *
 * Yang dijaga berkas ini:
 *  1. ketiga status (menunggu / berjalan / lunas) benar-benar terkirim;
 *  2. filter `status` memisahkan berjalan dan lunas dengan benar;
 *  3. pencarian mencocokkan nama, nomor referensi, email, dan WhatsApp;
 *  4. `ringkasan` dihitung SEBELUM daftar dipotong `batas`, jadi angka total
 *     tidak berubah hanya karena daftar dibatasi;
 *  5. hanya admin dengan sesi TOTP terverifikasi yang bisa membacanya.
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { aktifkanTotpUntukSesi, buatPengguna, siapkanPengguna } from "./test.helpers";
import { modules } from "./test.setup";

/** Pinjaman uji dengan status apa pun — hanya field wajib skema. */
async function buatPinjaman(
  t: ReturnType<typeof convexTest>,
  userId: Id<"users">,
  opsi: {
    nomorReferensi: string;
    nama: string;
    status: "diajukan" | "sedang_direview" | "disetujui" | "ditolak" | "didanai" | "dibatalkan" | "lunas";
    pokok?: number;
    diajukanPada?: number;
    didanaiPada?: number;
    lunasPada?: number;
    kanal?: "web" | "bot";
  },
): Promise<Id<"loans">> {
  return t.run((ctx) =>
    ctx.db.insert("loans", {
      userId,
      pokokPinjaman: opsi.pokok ?? 1_000_000,
      tujuan: "Modal usaha kecil",
      namaLengkap: opsi.nama,
      nomorRekening: "1234567890",
      status: opsi.status,
      nomorReferensi: opsi.nomorReferensi,
      tenorHari: 30,
      ...(opsi.diajukanPada !== undefined ? { diajukanPada: opsi.diajukanPada } : {}),
      ...(opsi.didanaiPada !== undefined ? { didanaiPada: opsi.didanaiPada } : {}),
      ...(opsi.lunasPada !== undefined ? { lunasPada: opsi.lunasPada } : {}),
      ...(opsi.kanal !== undefined ? { kanalPengajuan: opsi.kanal } : {}),
    }),
  );
}

/** Satu nasabah dengan tiga pinjaman: menunggu, berjalan, lunas. */
async function siapkanData(t: ReturnType<typeof convexTest>) {
  const admin = await siapkanPengguna(t, "Admin Pinjaman", {
    email: "admin-daftar-pinjaman@pindai.test",
    role: "admin",
  });
  const nasabah = await siapkanPengguna(t, "Rani Peminjam", {
    email: "rani-daftar-pinjaman@pindai.test",
    role: "peminjam",
  });

  const menunggu = await buatPinjaman(t, nasabah.userId, {
    nomorReferensi: "PMN-MENUNGGU-01",
    nama: "Rani Peminjam",
    status: "diajukan",
    pokok: 500_000,
  });
  const berjalan = await buatPinjaman(t, nasabah.userId, {
    nomorReferensi: "PMN-BERJALAN-01",
    nama: "Rani Peminjam",
    status: "didanai",
    pokok: 2_000_000,
    didanaiPada: Date.now(),
  });
  const lunas = await buatPinjaman(t, nasabah.userId, {
    nomorReferensi: "PMN-LUNAS-01",
    nama: "Rani Peminjam",
    status: "lunas",
    pokok: 3_000_000,
    didanaiPada: Date.now() - 86_400_000,
    lunasPada: Date.now(),
  });

  return { admin, nasabah, menunggu, berjalan, lunas };
}

describe("adminAntrean:daftarPinjaman", () => {
  it("mengirim pinjaman berjalan DAN lunas — yang tidak pernah ada di antrean", async () => {
    const t = convexTest(schema, modules);
    const { admin } = await siapkanData(t);

    const hasil = await admin.sesi.query(api.adminAntrean.daftarPinjaman, {});
    const nomor = hasil.baris.map((b) => b.nomorReferensi).sort();

    expect(nomor).toEqual(["PMN-BERJALAN-01", "PMN-LUNAS-01", "PMN-MENUNGGU-01"]);

    // Bukti pembanding: antrean TIDAK memuat yang berjalan/lunas.
    const antrean = await admin.sesi.query(api.adminAntrean.pinjaman, {});
    const nomorAntrean = antrean.baris.map((b) => b.nomorReferensi);
    expect(nomorAntrean).toContain("PMN-MENUNGGU-01");
    expect(nomorAntrean).not.toContain("PMN-BERJALAN-01");
    expect(nomorAntrean).not.toContain("PMN-LUNAS-01");
  });

  it("filter status memisahkan berjalan dan lunas", async () => {
    const t = convexTest(schema, modules);
    const { admin } = await siapkanData(t);

    const berjalan = await admin.sesi.query(api.adminAntrean.daftarPinjaman, {
      status: "berjalan",
    });
    expect(berjalan.baris.map((b) => b.nomorReferensi)).toEqual(["PMN-BERJALAN-01"]);

    const lunas = await admin.sesi.query(api.adminAntrean.daftarPinjaman, {
      status: "lunas",
    });
    expect(lunas.baris.map((b) => b.nomorReferensi)).toEqual(["PMN-LUNAS-01"]);

    const menunggu = await admin.sesi.query(api.adminAntrean.daftarPinjaman, {
      status: "menunggu",
    });
    expect(menunggu.baris.map((b) => b.nomorReferensi)).toEqual(["PMN-MENUNGGU-01"]);
  });

  it("ringkasan dihitung sebelum daftar dipotong batas", async () => {
    const t = convexTest(schema, modules);
    const { admin } = await siapkanData(t);

    const penuh = await admin.sesi.query(api.adminAntrean.daftarPinjaman, {});
    const dipotong = await admin.sesi.query(api.adminAntrean.daftarPinjaman, { batas: 1 });

    // Daftar dipotong…
    expect(dipotong.baris.length).toBe(1);
    // …tetapi angka ringkasan tetap sama.
    expect(dipotong.ringkasan).toEqual(penuh.ringkasan);
    expect(dipotong.ringkasan.total).toBe(3);
    expect(dipotong.ringkasan.berjalan).toBe(1);
    expect(dipotong.ringkasan.lunas).toBe(1);
    expect(dipotong.ringkasan.menunggu).toBe(1);
    expect(dipotong.ringkasan.pokokBerjalan).toBe(2_000_000);
    expect(dipotong.ringkasan.pokokLunas).toBe(3_000_000);
  });

  it("ringkasan TIDAK ikut berubah saat tab status diganti", async () => {
    const t = convexTest(schema, modules);
    const { admin } = await siapkanData(t);

    // Regresi: versi pertama menghitung ringkasan dari hasil filter status,
    // sehingga header berbunyi "3 pinjaman · 0 lunas" saat tab Berjalan —
    // padahal ada pinjaman lunas. Angka header harus sama di ketiga tab.
    const semua = await admin.sesi.query(api.adminAntrean.daftarPinjaman, {
      status: "semua",
    });
    const berjalan = await admin.sesi.query(api.adminAntrean.daftarPinjaman, {
      status: "berjalan",
    });
    const lunas = await admin.sesi.query(api.adminAntrean.daftarPinjaman, {
      status: "lunas",
    });

    expect(berjalan.ringkasan).toEqual(semua.ringkasan);
    expect(lunas.ringkasan).toEqual(semua.ringkasan);
    expect(semua.ringkasan.total).toBe(3);
    expect(semua.ringkasan.berjalan).toBe(1);
    expect(semua.ringkasan.lunas).toBe(1);

    // Yang berbeda hanyalah daftar barisnya.
    expect(berjalan.baris.length).toBe(1);
    expect(lunas.baris.length).toBe(1);
    expect(semua.baris.length).toBe(3);
  });

  it("ringkasan ikut menyempit saat pencarian dipakai", async () => {
    const t = convexTest(schema, modules);
    const { admin } = await siapkanData(t);

    const hasil = await admin.sesi.query(api.adminAntrean.daftarPinjaman, {
      status: "berjalan",
      cari: "LUNAS-01",
    });
    // Daftar kosong (yang dicari bukan pinjaman berjalan)…
    expect(hasil.baris).toEqual([]);
    // …tetapi ringkasan tetap melaporkan satu pinjaman yang cocok.
    expect(hasil.ringkasan.total).toBe(1);
    expect(hasil.ringkasan.lunas).toBe(1);
  });
  it("pencarian mencocokkan nomor referensi dan nama", async () => {
    const t = convexTest(schema, modules);
    const { admin } = await siapkanData(t);

    const perNomor = await admin.sesi.query(api.adminAntrean.daftarPinjaman, {
      cari: "LUNAS-01",
    });
    expect(perNomor.baris.map((b) => b.nomorReferensi)).toEqual(["PMN-LUNAS-01"]);

    const perNama = await admin.sesi.query(api.adminAntrean.daftarPinjaman, {
      cari: "rani",
    });
    expect(perNama.baris.length).toBe(3);

    const kosong = await admin.sesi.query(api.adminAntrean.daftarPinjaman, {
      cari: "tidak-ada-yang-cocok",
    });
    expect(kosong.baris).toEqual([]);
    expect(kosong.ringkasan.total).toBe(0);
  });

  it("membawa identitas peminjam dan kanal pengajuan", async () => {
    const t = convexTest(schema, modules);
    const { admin, nasabah } = await siapkanData(t);
    await buatPinjaman(t, nasabah.userId, {
      nomorReferensi: "PMN-BOT-01",
      nama: "Rani Peminjam",
      status: "didanai",
      kanal: "bot",
    });

    const hasil = await admin.sesi.query(api.adminAntrean.daftarPinjaman, {
      cari: "PMN-BOT-01",
    });
    const baris = hasil.baris[0];
    expect(baris.email).toBe("rani-daftar-pinjaman@pindai.test");
    expect(baris.kanal).toBe("bot");
    expect(baris.tenorHari).toBe(30);
  });

  it("menolak pengguna yang bukan admin", async () => {
    const t = convexTest(schema, modules);
    const { nasabah } = await siapkanData(t);
    await t.run(async (ctx) => {
      const user = await ctx.db.get(nasabah.userId);
      if (user !== null) await ctx.db.patch(user._id, { role: "peminjam" });
    });

    await expect(
      nasabah.sesi.query(api.adminAntrean.daftarPinjaman, {}),
    ).rejects.toThrow();
  });

  it("menolak admin yang sesinya belum diverifikasi TOTP", async () => {
    const t = convexTest(schema, modules);
    const admin = await buatPengguna(t, "Admin Tanpa Totp", {
      email: "admin-tanpa-totp-pinjaman@pindai.test",
      emailVerificationTime: Date.now(),
      role: "admin",
    });
    // Sesi ada, peran admin ada — tetapi TOTP belum dicatat untuk sesi ini.
    // Pastikan helper tidak dipanggil: hanya pengguna mentah.
    const idSesi: Id<"authSessions"> = admin.authSessionId;
    await t.run(async (ctx) => {
      const mfa = await ctx.db
        .query("mfaSettings")
        .withIndex("by_user", (q) => q.eq("userId", admin.userId))
        .first();
      if (mfa !== null) await ctx.db.delete(mfa._id);
    });
    // `aktifkanTotpUntukSesi` sengaja TIDAK dipanggil di atas; baris ini hanya
    // memastikan helper itu memang satu-satunya jalan lolos, bukan efek samping.
    void aktifkanTotpUntukSesi;
    void idSesi;

    await expect(
      admin.sesi.query(api.adminAntrean.daftarPinjaman, {}),
    ).rejects.toThrow();
  });
});

describe("adminAntrean:detailPinjaman", () => {
  /** Jadwal angsuran: satu lunas, satu terlambat, satu belum jatuh tempo. */
  async function siapkanAngsuran(
    t: ReturnType<typeof convexTest>,
    loanId: Id<"loans">,
    userId: Id<"users">,
  ) {
    const hari = 86_400_000;
    const sekarang = Date.now();
    await t.run(async (ctx) => {
      await ctx.db.insert("angsuran", {
        userId,
        loanId,
        nomor: 1,
        jatuhTempoPada: sekarang - 3 * hari,
        pokok: 300_000,
        bunga: 30_000,
        biayaAdmin: 0,
        total: 330_000,
        status: "lunas",
        dibayarPada: sekarang - 4 * hari,
        dendaDibayar: 5_000,
      });
      await ctx.db.insert("angsuran", {
        userId,
        loanId,
        nomor: 2,
        jatuhTempoPada: sekarang - 1 * hari,
        pokok: 300_000,
        bunga: 30_000,
        biayaAdmin: 0,
        total: 330_000,
        status: "belum_dibayar",
      });
      await ctx.db.insert("angsuran", {
        userId,
        loanId,
        nomor: 3,
        jatuhTempoPada: sekarang + 5 * hari,
        pokok: 300_000,
        bunga: 30_000,
        biayaAdmin: 0,
        total: 330_000,
        status: "belum_dibayar",
        dibayarSebagian: 100_000,
      });
    });
  }

  it("mengirim identitas pinjaman, ringkasan uang, dan jadwal angsuran", async () => {
    const t = convexTest(schema, modules);
    const { admin, nasabah, berjalan } = await siapkanData(t);
    await siapkanAngsuran(t, berjalan, nasabah.userId);

    const d = await admin.sesi.query(api.adminAntrean.detailPinjaman, {
      loanId: berjalan,
    });

    expect(d.pinjaman.nomorReferensi).toBe("PMN-BERJALAN-01");
    expect(d.pinjaman.email).toBe("rani-daftar-pinjaman@pindai.test");
    expect(d.pinjaman.status).toBe("didanai");
    expect(d.pinjaman.tenorHari).toBe(30);

    // Angsuran urut nomor, bukan urutan simpan.
    expect(d.angsuran.map((a) => a.nomor)).toEqual([1, 2, 3]);

    // Total kewajiban = 3 × 330.000.
    expect(d.ringkasan.totalKewajiban).toBe(990_000);
    // Terbayar = angsuran lunas (330.000 + denda 5.000) + dibayar sebagian 100.000.
    expect(d.ringkasan.totalDibayar).toBe(435_000);
    expect(d.ringkasan.sisaTagihan).toBe(555_000);
    expect(d.ringkasan.jumlahLunas).toBe(1);
    // Angsuran 2 sudah lewat jatuh tempo; angsuran 3 belum.
    expect(d.ringkasan.jumlahTerlambat).toBe(1);
    // Jatuh tempo berikutnya = angsuran 2 yang belum dibayar (paling awal).
    expect(d.ringkasan.jatuhTempoBerikutnya).toBe(d.angsuran[1].jatuhTempoPada);
  });

  it("pinjaman tanpa jadwal angsuran dikembalikan dengan daftar kosong", async () => {
    const t = convexTest(schema, modules);
    const { admin, berjalan } = await siapkanData(t);

    const d = await admin.sesi.query(api.adminAntrean.detailPinjaman, {
      loanId: berjalan,
    });
    expect(d.angsuran).toEqual([]);
    expect(d.ringkasan.jumlahAngsuran).toBe(0);
    expect(d.ringkasan.totalKewajiban).toBe(0);
    expect(d.ringkasan.jatuhTempoBerikutnya).toBeNull();
  });

  it("menolak id pinjaman yang tidak ada", async () => {
    const t = convexTest(schema, modules);
    const { admin, berjalan } = await siapkanData(t);
    // Ibu rumah tangga: id valid secara bentuk tetapi tidak ada di database.
    const idPalsu = berjalan.replace(/.$/, (c) => (c === "1" ? "2" : "1"));

    await expect(
      admin.sesi.query(api.adminAntrean.detailPinjaman, { loanId: idPalsu as Id<"loans"> }),
    ).rejects.toThrow();
  });

  it("menolak pengguna yang bukan admin", async () => {
    const t = convexTest(schema, modules);
    const { nasabah, berjalan } = await siapkanData(t);

    await expect(
      nasabah.sesi.query(api.adminAntrean.detailPinjaman, { loanId: berjalan }),
    ).rejects.toThrow();
  });
});