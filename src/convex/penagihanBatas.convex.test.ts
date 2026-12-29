/**
 * Uji batas laju pengaduan nasabah.
 *
 * Kenapa penting: setiap pengaduan baru berstatus "baru" memicu notifikasi
 * antrean admin (termasuk bilah Android). Tanpa batas, satu akun bisa
 * membanjiri perangkat admin dan menumpuk baris `pengaduanNasabah`/
 * `pengaduanPesan`. Batas yang diuji:
 *  - maks 5 pengaduan baru per 24 jam per nasabah (yang lebih tua dari 24 jam
 *    tidak dihitung);
 *  - maks 10 pesan nasabah per utas per 10 menit (termasuk pesan pembuka).
 *
 * Menjalankan: bunx vitest run src/convex/penagihanBatas.convex.test.ts
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import schema from "./schema";
import { siapkanPengguna } from "./test.helpers";
import { modules } from "./test.setup";

const buatKontek = () => convexTest(schema, modules);
const ISI = "Nominal tagihan yang muncul berbeda dari yang saya bayar kemarin.";
const HARI_MS = 24 * 60 * 60 * 1000;

describe("batas laju pengaduan nasabah", () => {
  it("membatasi 5 pengaduan baru per 24 jam per nasabah", async () => {
    const t = buatKontek();
    const nasabah = await siapkanPengguna(t, "nasabah-batas", {
      email: "nasabah-batas@pindai.test",
      role: "peminjam",
    });

    for (let i = 0; i < 5; i += 1) {
      const hasil = await nasabah.sesi.mutation(api.penagihan.bukaPengaduanSaya, {
        kategori: "lainnya",
        isi: `${ISI} (pengaduan ${i + 1})`,
      });
      expect(hasil.ok).toBe(true);
      // Tutup segera supaya batas pengaduan TERBUKA (3) tidak memblokir lebih
      // dulu — tes ini menguji batas harian (5).
      await t.run((ctx) => ctx.db.patch(hasil.pengaduanId, { status: "selesai" }));
    }

    await expect(
      nasabah.sesi.mutation(api.penagihan.bukaPengaduanSaya, {
        kategori: "lainnya",
        isi: `${ISI} (pengaduan keenam)`,
      }),
    ).rejects.toThrow(/Batas 5 pengaduan baru per 24 jam/);

    // Jumlah baris tidak bertambah oleh percobaan yang ditolak.
    const jumlah = await t.run(async (ctx) =>
      ctx.db
        .query("pengaduanNasabah")
        .withIndex("by_user", (q) => q.eq("userId", nasabah.userId))
        .collect(),
    );
    expect(jumlah).toHaveLength(5);
  });

  it("pengaduan yang lebih tua dari 24 jam tidak dihitung ke batas", async () => {
    const t = buatKontek();
    const nasabah = await siapkanPengguna(t, "nasabah-batas-lama", {
      email: "nasabah-batas-lama@pindai.test",
      role: "peminjam",
    });
    const sekarang = Date.now();

    // Lima pengaduan lama (25 jam lalu) tidak boleh memblokir pengaduan baru.
    await t.run(async (ctx) => {
      for (let i = 0; i < 5; i += 1) {
        await ctx.db.insert("pengaduanNasabah", {
          userId: nasabah.userId,
          kanal: "aplikasi",
          kategori: "lainnya",
          isi: `${ISI} (lama ${i + 1})`,
          status: "selesai",
          dibuatPada: sekarang - 25 * HARI_MS,
          diperbaruiPada: sekarang - 25 * HARI_MS,
        });
      }
    });

    const hasil = await nasabah.sesi.mutation(api.penagihan.bukaPengaduanSaya, {
      kategori: "lainnya",
      isi: `${ISI} (baru)`,
    });
    expect(hasil.ok).toBe(true);
  });

  it("membatasi 3 pengaduan terbuka per nasabah dan menolak kiriman ganda", async () => {
    const t = buatKontek();
    const nasabah = await siapkanPengguna(t, "nasabah-batas-terbuka", {
      email: "nasabah-batas-terbuka@pindai.test",
      role: "peminjam",
    });

    const satu = await nasabah.sesi.mutation(api.penagihan.bukaPengaduanSaya, {
      kategori: "lainnya",
      isi: `${ISI} (terbuka 1)`,
    });
    expect(satu.ok).toBe(true);

    // Isi sama persis dalam 24 jam ditolak sebagai kiriman ganda.
    await expect(
      nasabah.sesi.mutation(api.penagihan.bukaPengaduanSaya, {
        kategori: "lainnya",
        isi: `  ${ISI}   (TERBUKA 1)  `,
      }),
    ).rejects.toThrow(/isi yang sama sudah dikirim/);

    // Isi berbeda tetap boleh sampai batas 3 pengaduan terbuka.
    await nasabah.sesi.mutation(api.penagihan.bukaPengaduanSaya, {
      kategori: "lainnya",
      isi: `${ISI} (terbuka 2)`,
    });
    await nasabah.sesi.mutation(api.penagihan.bukaPengaduanSaya, {
      kategori: "lainnya",
      isi: `${ISI} (terbuka 3)`,
    });
    await expect(
      nasabah.sesi.mutation(api.penagihan.bukaPengaduanSaya, {
        kategori: "lainnya",
        isi: `${ISI} (terbuka 4)`,
      }),
    ).rejects.toThrow(/Masih ada 3 pengaduan terbuka/);

    // Setelah satu pengaduan ditutup, pengaduan baru diizinkan lagi.
    await t.run((ctx) => ctx.db.patch(satu.pengaduanId, { status: "selesai" }));
    const lagi = await nasabah.sesi.mutation(api.penagihan.bukaPengaduanSaya, {
      kategori: "lainnya",
      isi: `${ISI} (terbuka 4 setelah satu ditutup)`,
    });
    expect(lagi.ok).toBe(true);
  });

  it("membatasi banjir balasan nasabah dalam satu utas (10 pesan / 10 menit)", async () => {
    const t = buatKontek();
    const nasabah = await siapkanPengguna(t, "nasabah-batas-pesan", {
      email: "nasabah-batas-pesan@pindai.test",
      role: "peminjam",
    });

    const { pengaduanId } = await nasabah.sesi.mutation(api.penagihan.bukaPengaduanSaya, {
      kategori: "lainnya",
      isi: ISI,
    });

    // Pesan pembuka sudah 1; sembilan balasan berikutnya membuat total 10.
    for (let i = 0; i < 9; i += 1) {
      const balas = await nasabah.sesi.mutation(api.penagihan.balasPengaduanSaya, {
        pengaduanId,
        isi: `Tambahan keterangan nomor ${i + 1} untuk pengaduan ini.`,
      });
      expect(balas.ok).toBe(true);
    }

    await expect(
      nasabah.sesi.mutation(api.penagihan.balasPengaduanSaya, {
        pengaduanId,
        isi: "Tambahan keterangan yang kesebelas dan seharusnya ditolak.",
      }),
    ).rejects.toThrow(/Terlalu banyak balasan/);
  });

  it("membatasi pengaduan baru lintas akun (40 per jam)", async () => {
    const t = buatKontek();
    const nasabah = await siapkanPengguna(t, "nasabah-batas-global", {
      email: "nasabah-batas-global@pindai.test",
      role: "peminjam",
    });
    // Isi kuota jam ini dengan 40 pengaduan (dibuat langsung, bukan lewat
    // mutasi, supaya tes cepat dan tidak bergantung batas per akun).
    await t.run(async (ctx) => {
      const now = Date.now();
      for (let i = 0; i < 40; i += 1) {
        await ctx.db.insert("pengaduanNasabah", {
          kanal: "sistem",
          kategori: "lainnya",
          isi: `Pengaduan pengisi kuota ${i + 1}`,
          status: "baru",
          dibuatPada: now,
          diperbaruiPada: now,
        });
      }
    });
    await expect(
      nasabah.sesi.mutation(api.penagihan.bukaPengaduanSaya, {
        kategori: "lainnya",
        isi: ISI,
      }),
    ).rejects.toThrow(/Antrean pengaduan sedang padat/);

    // Pengaduan yang lebih tua dari 1 jam tidak dihitung: geser semua baris
    // keluar jendela, lalu pengguna bisa mengirim lagi.
    await t.run(async (ctx) => {
      const rows = await ctx.db.query("pengaduanNasabah").collect();
      const lama = Date.now() - 2 * 60 * 60 * 1000;
      for (const r of rows) {
        await ctx.db.patch(r._id, { dibuatPada: lama });
      }
    });
    const hasil = await nasabah.sesi.mutation(api.penagihan.bukaPengaduanSaya, {
      kategori: "lainnya",
      isi: ISI,
    });
    expect(hasil.ok).toBe(true);
  });
});
