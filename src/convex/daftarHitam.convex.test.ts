/**
 * Tes integrasi Convex — gerbang akses DAFTAR HITAM.
 *
 * Yang dijaga di sini adalah janji KEAMANAN DATA PRIBADI, bukan tampilan:
 *
 *  1. Tanpa sesi (tamu) tidak ada satu pun data yang keluar.
 *  2. Akun peminjam biasa ditolak, meski sudah login.
 *  3. Pendana yang belum mengajukan akses ditolak.
 *  4. Pengajuan yang masih `menunggu` / `ditolak` / `dicabut` ditolak.
 *  5. Akses disetujui tetapi aturan kerahasiaan BELUM disetujui -> ditolak.
 *     (Dasar hukum: pendana harus tahu larangan menyebarkan data sebelum
 *     melihatnya.)
 *  6. Setelah semua gerbang lolos, pencarian baru mengembalikan hasil.
 *  7. Entri tanpa bukti tidak bisa diverifikasi admin.
 *  8. Penolakan verifikasi wajib beralasan minimal 10 karakter.
 *  9. Hanya admin yang boleh memutuskan akses pendana lain.
 *
 * Bila salah satu tes ini gagal, JANGAN dilemahkan — itu berarti ada jalan
 * membuka data pribadi tanpa kewenangan.
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import schema, { ROLES } from "./schema";
import { buatPengguna, siapkanPengguna } from "./test.helpers";
import { modules } from "./test.setup";

type Konteks = ReturnType<typeof convexTest>;

/**
 * Isi satu baris daftar hitam. Pelapor dibuat lebih dulu karena `pelaporId`
 * wajib dan harus menunjuk pengguna yang benar-benar ada.
 */
async function siapkanDaftar(t: Konteks, denganBukti = true) {
  const pelapor = await buatPengguna(t, "Pelapor Uji", { role: ROLES.DANA });
  const sekarang = Date.now();
  await t.run(async (ctx) => {
    const berkasId = await ctx.storage.store(
      new Blob(["bukti-uji"], { type: "image/png" }),
    );
    await ctx.db.insert("daftarHitam", {
      pelaporId: pelapor.userId,
      namaLengkap: "Surya Darma",
      identitas: "3273010101900001",
      identitasHash: "hash-uji-3273010101900001",
      alamat: "Jl. Uji No. 1",
      kontak: "628111222333",
      jenis: "arisan",
      jumlah: 2_700_000,
      uraian:
        "Laporan uji untuk memastikan gerbang akses daftar hitam bekerja " +
        "sebagaimana janji modulnya.",
      buktiIds: denganBukti ? [berkasId] : [],
      status: "tercatat",
      terverifikasi: false,
      pernyataanTanggungJawab: true,
      dibuatPada: sekarang,
      diperbaruiPada: sekarang,
    });
  });
  return pelapor;
}

/** Pendana yang pengajuan aksesnya sudah dicatat (default: disetujui). */
async function pendanaSiap(
  t: Konteks,
  nama: string,
  opsi: { status?: string; setujuAturan?: boolean } = {},
) {
  const p = await buatPengguna(t, nama, { role: ROLES.DANA });
  await t.run(async (ctx) => {
    await ctx.db.insert("aksesDaftarHitam", {
      userId: p.userId,
      alasanPengajuan: "Memeriksa calon peminjam sebelum menyalurkan dana.",
      status: opsi.status ?? "disetujui",
      setujuAturan: opsi.setujuAturan ?? true,
      diajukanPada: Date.now(),
    });
  });
  return p;
}

describe("daftar hitam — gerbang akses", () => {
  it("tamu (tanpa sesi) tidak bisa mencari", async () => {
    const t = convexTest(schema, modules);
    await siapkanDaftar(t);

    await expect(t.query(api.daftarHitam.cari, { kata: "Surya" })).rejects.toThrow(
      /Masuk sebagai pendana/i,
    );
  });

  it("peminjam biasa ditolak meski sudah login", async () => {
    const t = convexTest(schema, modules);
    await siapkanDaftar(t);
    const peminjam = await buatPengguna(t, "Peminjam Uji", { role: ROLES.PEMINJAM });

    await expect(
      peminjam.sesi.query(api.daftarHitam.cari, { kata: "Surya" }),
    ).rejects.toThrow(/hanya untuk admin dan akun pendana/i);
  });

  it("pendana tanpa pengajuan akses ditolak", async () => {
    const t = convexTest(schema, modules);
    await siapkanDaftar(t);
    const pendana = await buatPengguna(t, "Pendana Uji", { role: ROLES.DANA });

    await expect(
      pendana.sesi.query(api.daftarHitam.cari, { kata: "Surya" }),
    ).rejects.toThrow(/belum diajukan/i);
  });

  it("pengajuan menunggu / ditolak / dicabut ditolak", async () => {
    const t = convexTest(schema, modules);
    await siapkanDaftar(t);

    for (const status of ["menunggu", "ditolak", "dicabut"] as const) {
      const p = await pendanaSiap(t, `Pendana ${status}`, { status });
      await expect(
        p.sesi.query(api.daftarHitam.cari, { kata: "Surya" }),
      ).rejects.toThrow(/menunggu|ditolak|dicabut/i);
    }
  });

  it("akses disetujui tetapi aturan belum disetujui -> ditolak", async () => {
    const t = convexTest(schema, modules);
    await siapkanDaftar(t);
    const p = await pendanaSiap(t, "Pendana Tanpa Aturan", {
      status: "disetujui",
      setujuAturan: false,
    });

    await expect(
      p.sesi.query(api.daftarHitam.cari, { kata: "Surya" }),
    ).rejects.toThrow(/Setujui aturan kerahasiaan/i);
  });

  it("setelah semua gerbang lolos, pencarian mengembalikan hasil", async () => {
    const t = convexTest(schema, modules);
    await siapkanDaftar(t);
    const p = await pendanaSiap(t, "Pendana Siap");

    const hasil = await p.sesi.query(api.daftarHitam.cari, { kata: "Surya" });
    expect(hasil.baris).toHaveLength(1);
    expect(hasil.baris[0].namaLengkap).toBe("Surya Darma");
  });

  it("admin boleh mencari tanpa pengajuan akses", async () => {
    const t = convexTest(schema, modules);
    await siapkanDaftar(t);
  const admin = await siapkanPengguna(t, "Admin Uji", {
    email: "admin-cari-hitam@pindai.test",
    role: ROLES.ADMIN,
  });

    const hasil = await admin.sesi.query(api.daftarHitam.cari, { kata: "Surya" });
    expect(hasil.baris).toHaveLength(1);
  });
});

describe("daftar hitam — verifikasi laporan", () => {
  it("entri tanpa bukti tidak bisa diverifikasi", async () => {
    const t = convexTest(schema, modules);
    await siapkanDaftar(t, false);
  const admin = await siapkanPengguna(t, "Admin Uji", {
    email: "admin-verif-bukti@pindai.test",
    role: ROLES.ADMIN,
  });
    const entri = await t.run((ctx) => ctx.db.query("daftarHitam").first());

    await expect(
      admin.sesi.mutation(api.daftarHitam.verifikasi, {
        id: entri!._id,
        setuju: true,
        catatan: "Bukti diperiksa.",
      }),
    ).rejects.toThrow(/bukti/i);
  });

  it("penolakan wajib beralasan minimal 10 karakter", async () => {
    const t = convexTest(schema, modules);
    await siapkanDaftar(t);
  const admin = await siapkanPengguna(t, "Admin Uji", {
    email: "admin-verif-catatan@pindai.test",
    role: ROLES.ADMIN,
  });
    const entri = await t.run((ctx) => ctx.db.query("daftarHitam").first());

    await expect(
      admin.sesi.mutation(api.daftarHitam.verifikasi, {
        id: entri!._id,
        setuju: false,
        catatan: "pendek",
      }),
    ).rejects.toThrow(/10 karakter/i);
  });

  it("pendana biasa tidak boleh memutuskan akses pendana lain", async () => {
    const t = convexTest(schema, modules);
    await siapkanDaftar(t);
    const a = await pendanaSiap(t, "Pendana A");
    const b = await buatPengguna(t, "Pendana B", { role: ROLES.DANA });
    await t.run(async (ctx) => {
      await ctx.db.insert("aksesDaftarHitam", {
        userId: b.userId,
        alasanPengajuan: "Memeriksa calon peminjam sebelum menyalurkan dana.",
        status: "menunggu",
        setujuAturan: false,
        diajukanPada: Date.now(),
      });
    });

    await expect(
      a.sesi.mutation(api.daftarHitam.putuskanAkses, {
        userId: b.userId,
        setuju: true,
        catatan: "",
      }),
    ).rejects.toThrow();
  });
});
