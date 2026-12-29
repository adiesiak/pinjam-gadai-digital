/**
 * Tes integrasi kampanye promosi lewat notifikasi.
 * - Admin ber-TOTP bisa CRUD; non-admin / admin tanpa TOTP ditolak.
 * - Kampanye berjalan + audiens cocok muncul di `notifikasi:daftar` (kategori promo).
 * - Tidak muncul saat nonaktif, terjadwal, kedaluwarsa, atau audiens tidak cocok.
 * - Anti-spam: maks 2 kampanye belum dibaca; yang sudah dibaca tidak memakan kuota.
 * - Statistik `dibaca` bertambah setelah `tandaiDibaca`.
 *
 * Menjalankan: bunx vitest run src/convex/promosiNotifikasi.convex.test.ts
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import schema from "./schema";
import { buatPengguna, siapkanPengguna } from "./test.helpers";
import { modules } from "./test.setup";

const buatKontek = () => convexTest(schema, modules);
const HARI_MS = 24 * 60 * 60 * 1000;

function args(now: number, over: Record<string, unknown> = {}) {
  return {
    judul: "Promo akhir bulan",
    isi: "Bunga lebih ringan untuk pengajuan minggu ini.",
    tautan: "/promo",
    audiens: "semua",
    prioritas: 3,
    mulaiPada: now - 1_000,
    berakhirPada: now + 7 * HARI_MS,
    ...over,
  };
}

async function kunciPromo(sesi: {
  query: (fn: unknown, a: Record<string, unknown>) => Promise<unknown>;
}): Promise<string[]> {
  const hasil = (await sesi.query(api.notifikasi.daftar, {})) as {
    item: Array<{ kunci: string; kategori: string; tautan: string; judul: string }>;
  };
  return hasil.item.filter((i) => i.kunci.startsWith("promosi:")).map((i) => i.kunci);
}

describe("kampanye promosi lewat notifikasi", () => {
  it("admin ber-TOTP membuat kampanye; admin tanpa TOTP dan non-admin ditolak", async () => {
    const t = buatKontek();
    const now = Date.now();
    const admin = await siapkanPengguna(t, "Admin Promo", {
      email: "promo-admin@pindai.test",
      role: "admin",
    });
    const adminTanpaTotp = await buatPengguna(t, "Admin Polos", {
      email: "promo-admin2@pindai.test",
      emailVerificationTime: now,
      role: "admin",
    });
    const peminjam = await siapkanPengguna(t, "Peminjam", {
      email: "promo-user@pindai.test",
      role: "peminjam",
    });

    const dibuat = await admin.sesi.mutation(api.promosiNotifikasi.buatKampanye, {
      ...args(now),
      aktif: true,
    });
    expect(dibuat.ok).toBe(true);

    await expect(
      adminTanpaTotp.sesi.mutation(api.promosiNotifikasi.buatKampanye, args(now)),
    ).rejects.toThrow(/aktifkan TOTP|TOTP/i);
    await expect(
      peminjam.sesi.mutation(api.promosiNotifikasi.buatKampanye, args(now)),
    ).rejects.toThrow(/admin/i);
    await expect(
      peminjam.sesi.query(api.promosiNotifikasi.daftarKampanye, {}),
    ).rejects.toThrow(/admin/i);

    // Validasi server: tautan eksternal & judul pendek ditolak.
    await expect(
      admin.sesi.mutation(api.promosiNotifikasi.buatKampanye, args(now, { tautan: "https://jahat.test" })),
    ).rejects.toThrow(/tautan/i);
    await expect(
      admin.sesi.mutation(api.promosiNotifikasi.buatKampanye, args(now, { judul: "ab" })),
    ).rejects.toThrow(/judul/i);
  });

  it("muncul di notifikasi pengguna sesuai audiens, jadwal, dan status aktif", async () => {
    const t = buatKontek();
    const now = Date.now();
    const admin = await siapkanPengguna(t, "Admin Promo", {
      email: "promo-admin-a@pindai.test",
      role: "admin",
    });
    const peminjam = await siapkanPengguna(t, "Peminjam", {
      email: "promo-user-a@pindai.test",
      role: "peminjam",
    });
    const pendana = await siapkanPengguna(t, "Pendana", {
      email: "promo-dana-a@pindai.test",
      role: "dana",
    });

    const semua = await admin.sesi.mutation(api.promosiNotifikasi.buatKampanye, {
      ...args(now),
      aktif: true,
    });
    const khususPendana = await admin.sesi.mutation(api.promosiNotifikasi.buatKampanye, {
      ...args(now, { audiens: "pendana", judul: "Khusus pendana" }),
      aktif: true,
    });

    const daftarPeminjam = (await peminjam.sesi.query(api.notifikasi.daftar, {})) as {
      item: Array<{ kunci: string; kategori: string; tautan: string; judul: string }>;
    };
    const kunciPeminjam = daftarPeminjam.item.map((i) => i.kunci);
    expect(kunciPeminjam).toContain(`promosi:${semua.id}`);
    expect(kunciPeminjam).not.toContain(`promosi:${khususPendana.id}`);
    const item = daftarPeminjam.item.find((i) => i.kunci === `promosi:${semua.id}`);
    expect(item?.kategori).toBe("promo");
    expect(item?.tautan).toBe("/promo");
    expect(await kunciPromo(pendana.sesi as never)).toEqual(
      expect.arrayContaining([`promosi:${semua.id}`, `promosi:${khususPendana.id}`]),
    );

    // Dijeda -> hilang dari daftar.
    await admin.sesi.mutation(api.promosiNotifikasi.aturKampanyeAktif, {
      id: semua.id,
      aktif: false,
    });
    expect(await kunciPromo(peminjam.sesi as never)).not.toContain(`promosi:${semua.id}`);

    // Terjadwal (mulai di masa depan) tidak dikirim.
    const terjadwal = await admin.sesi.mutation(api.promosiNotifikasi.buatKampanye, {
      ...args(now, { mulaiPada: now + HARI_MS, berakhirPada: now + 2 * HARI_MS, judul: "Nanti" }),
      aktif: true,
    });
    expect(await kunciPromo(peminjam.sesi as never)).not.toContain(`promosi:${terjadwal.id}`);

    // Kedaluwarsa tidak dikirim.
    const lewat = await admin.sesi.mutation(api.promosiNotifikasi.buatKampanye, {
      ...args(now, { mulaiPada: now - 2 * HARI_MS, berakhirPada: now - HARI_MS, judul: "Lewat" }),
      aktif: true,
    });
    expect(await kunciPromo(peminjam.sesi as never)).not.toContain(`promosi:${lewat.id}`);
  });

  it("anti-spam: maksimal 2 belum dibaca; membaca satu membuka kampanye berikutnya", async () => {
    const t = buatKontek();
    const now = Date.now();
    const admin = await siapkanPengguna(t, "Admin Promo", {
      email: "promo-admin-b@pindai.test",
      role: "admin",
    });
    const peminjam = await siapkanPengguna(t, "Peminjam", {
      email: "promo-user-b@pindai.test",
      role: "peminjam",
    });
    const ids: string[] = [];
    for (const [judul, prioritas] of [
      ["Prioritas 5", 5],
      ["Prioritas 4", 4],
      ["Prioritas 3", 3],
    ] as const) {
      const h = await admin.sesi.mutation(api.promosiNotifikasi.buatKampanye, {
        ...args(now, { judul, prioritas }),
        aktif: true,
      });
      ids.push(h.id);
    }

    let kunci = await kunciPromo(peminjam.sesi as never);
    expect(kunci).toHaveLength(2);
    expect(kunci).toContain(`promosi:${ids[0]}`);
    expect(kunci).toContain(`promosi:${ids[1]}`);
    expect(kunci).not.toContain(`promosi:${ids[2]}`);

    // Baca kampanye prioritas tertinggi -> kampanye ke-3 muncul, yang dibaca tetap ada.
    await peminjam.sesi.mutation(api.notifikasi.tandaiDibaca, {
      kunci: `promosi:${ids[0]}`,
    });
    kunci = await kunciPromo(peminjam.sesi as never);
    expect(kunci).toContain(`promosi:${ids[0]}`);
    expect(kunci).toContain(`promosi:${ids[1]}`);
    expect(kunci).toContain(`promosi:${ids[2]}`);

    // Statistik dibaca di panel admin.
    const daftar = (await admin.sesi.query(api.promosiNotifikasi.daftarKampanye, {})) as Array<{
      _id: string;
      judul: string;
      dibaca: number;
    }>;
    expect(daftar.find((k) => k._id === ids[0])?.dibaca).toBe(1);
    expect(daftar.find((k) => k._id === ids[1])?.dibaca).toBe(0);
  });

  it("ubah & hapus kampanye bekerja; kampanye terhapus hilang dari notifikasi", async () => {
    const t = buatKontek();
    const now = Date.now();
    const admin = await siapkanPengguna(t, "Admin Promo", {
      email: "promo-admin-c@pindai.test",
      role: "admin",
    });
    const peminjam = await siapkanPengguna(t, "Peminjam", {
      email: "promo-user-c@pindai.test",
      role: "peminjam",
    });
    const dibuat = await admin.sesi.mutation(api.promosiNotifikasi.buatKampanye, {
      ...args(now),
      aktif: true,
    });
    await admin.sesi.mutation(api.promosiNotifikasi.ubahKampanye, {
      id: dibuat.id,
      ...args(now, { judul: "Judul diperbarui" }),
    });
    const notif = (await peminjam.sesi.query(api.notifikasi.daftar, {})) as {
      item: Array<{ kunci: string; judul: string }>;
    };
    expect(notif.item.find((i) => i.kunci === `promosi:${dibuat.id}`)?.judul).toBe(
      "Judul diperbarui",
    );

    await admin.sesi.mutation(api.promosiNotifikasi.hapusKampanye, { id: dibuat.id });
    expect(await kunciPromo(peminjam.sesi as never)).not.toContain(`promosi:${dibuat.id}`);
  });
});
