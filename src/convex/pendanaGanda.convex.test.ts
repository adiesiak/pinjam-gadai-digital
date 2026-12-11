/**
 * Tes: peminjam bisa menjadi penyedia dana TANPA kehilangan peran peminjam.
 *
 * Kenapa tes ini ada: dulu satu-satunya jalan menjadi pendana adalah mengganti
 * `role` menjadi `dana`. Akibatnya akun nasabah kehilangan akses fitur peminjam,
 * lalu saat ia mengajukan pinjaman perannya dikembalikan dan akses pendana
 * hilang — akses dompet jadi hilang-timbul.
 *
 * Yang dijaga di sini:
 *  1. `naikPeranDana` TIDAK mengubah `role`;
 *  2. peran `peminjam` tetap bisa mendanai setelah penanda aktif;
 *  3. akun lama ber-role `dana` tetap dihormati;
 *  4. nasabah tetap terhitung sebagai nasabah di admin setelah jadi pendana;
 *  5. pemanggilan kedua idempoten (`already: true`).
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { siapkanPengguna } from "./test.helpers";

describe("naikPeranDana — pendana tanpa kehilangan peran peminjam", () => {
  it("tidak mengubah role peminjam dan menandai pendanaAktif", async () => {
    const t = convexTest(schema, modules);
    const nasabah = await siapkanPengguna(t, "Nasabah Jadi Pendana", {
      email: "nasabah-pendana@pindai.test",
      role: "peminjam",
    });

    const hasil = await nasabah.sesi.mutation(api.alokasiDana.naikPeranDana, {});
    expect(hasil.already).toBe(false);

    const user = await t.run((ctx) => ctx.db.get(nasabah.userId));
    expect(user?.role).toBe("peminjam");
    expect(user?.pendanaAktif).toBe(true);
  });

  it("dompet pendana bisa dibuka setelah penanda aktif", async () => {
    const t = convexTest(schema, modules);
    const nasabah = await siapkanPengguna(t, "Nasabah Dompet", {
      email: "nasabah-dompet@pindai.test",
      role: "peminjam",
    });

    // Sebelum naik: dompet penyedia dana tertutup.
    await expect(nasabah.sesi.query(api.alokasiDana.myWallet, {})).rejects.toThrow();

    await nasabah.sesi.mutation(api.alokasiDana.naikPeranDana, {});

    // Sesudah naik: dompet terbaca, dengan saldo nol.
    const dompet = await nasabah.sesi.query(api.alokasiDana.myWallet, {});
    expect(dompet.saldo).toBe(0);
  });

  it("akun lama ber-role dana tetap dihormati dan idempoten", async () => {
    const t = convexTest(schema, modules);
    const pendanaLama = await siapkanPengguna(t, "Pendana Lama", {
      email: "pendana-lama@pindai.test",
      role: "dana",
    });

    const hasil = await pendanaLama.sesi.mutation(api.alokasiDana.naikPeranDana, {});
    expect(hasil.already).toBe(true);

    const user = await t.run((ctx) => ctx.db.get(pendanaLama.userId));
    expect(user?.role).toBe("dana");
  });

  it("akun admin tidak perlu menjadi penyedia dana", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Uji", {
      email: "admin-pendana@pindai.test",
      role: "admin",
    });

    await expect(admin.sesi.mutation(api.alokasiDana.naikPeranDana, {})).rejects.toThrow();
  });

  it("nasabah yang jadi pendana tetap terhitung nasabah di daftar admin", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Daftar", {
      email: "admin-daftar@pindai.test",
      role: "admin",
    });
    // Peran pendana dicatat pada akun yang tetap ber-role peminjam.
    const nasabah = await siapkanPengguna(t, "Nasabah Ganda", {
      email: "nasabah-ganda@pindai.test",
      role: "peminjam",
    });
    await nasabah.sesi.mutation(api.alokasiDana.naikPeranDana, {});

    const daftar = await admin.sesi.query(api.kyc.daftarBelumKycAdmin, { cari: "Nasabah Ganda" });
    expect(daftar.baris.map((b) => b.userId)).toContain(nasabah.userId);
  });
});
