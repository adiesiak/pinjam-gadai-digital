/**
 * Uji jalur "Catat Setoran Manual" oleh admin.
 *
 * Kenapa tes ini ada: setoran yang diterima di loket / transfer langsung tidak
 * pernah melewati `requestDeposit`, sehingga tidak ada pengajuan pendana yang
 * bisa dicocokkan. Mutasi baru `alokasiDana.catatSetoranManual` menjadi satu-
 * satunya pintu pencatatan untuk kasus itu. Tes ini membuktikan bahwa pintu
 * tersebut:
 *   - menolak pemanggil yang bukan admin ber-TOTP;
 *   - menolak akun tujuan yang bukan penyedia dana aktif;
 *   - menolak nominal di luar batas setoran;
 *   - menolak referensi mutasi yang sudah dipakai (mencegah kredit ganda);
 *   - menulis baris setoran terverifikasi + tenor + tarif + jurnal + Audit Trail;
 *   - menambah saldo dompet pendana tepat sebesar setoran;
 *   - mengembalikan hanya akun yang layak dipilih di form admin.
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { siapkanPengguna } from "./test.helpers";
import { awalHariWIB } from "../lib/waktu";

const SEHARI = 24 * 60 * 60 * 1000;

function dasar(overrides: Record<string, unknown> = {}) {
  return {
    jumlah: 2_000_000,
    metodePembayaran: "transfer" as const,
    tanggalTransfer: Date.now() - 60_000,
    referensiMutasi: "MUTASI-BNI-20261226",
    tenorBulan: 1 as const,
    caraCairKeuntungan: "akhir" as const,
    ...overrides,
  };
}

describe("catatSetoranManual", () => {
  it("admin mencatat setoran Rp2.000.000: baris terverifikasi, saldo dikreditkan, jurnal seimbang", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Setoran", {
      email: "admin-setoran@pindai.test",
      role: "admin",
    });
    const dana = await siapkanPengguna(t, "CAROLA", {
      email: "carola@pindai.test",
      role: "dana",
    });
    await t.run(async (ctx) => {
      await ctx.db.patch(dana.userId, { nomorWhatsApp: "6281280603032" });
    });

    const hasil = await admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
      danaId: dana.userId,
      ...dasar(),
    });
    expect(hasil.nomorReferensi).toMatch(/^DEP-\d{8}-[A-Z2-9]{4}$/);

    const deposit = await t.run(async (ctx) => {
      const rows = await ctx.db.query("deposits").collect();
      return rows.find((r) => r._id === hasil.depositId);
    });
    expect(deposit).toBeDefined();
    expect(deposit?.status).toBe("terverifikasi");
    expect(deposit?.statusPencocokan).toBe("dicocokkan");
    expect(deposit?.jalur).toBe("manual");
    expect(deposit?.jumlah).toBe(2_000_000);
    expect(deposit?.metodePembayaran).toBe("transfer");
    expect(deposit?.tenorBulan).toBe(1);
    expect(deposit?.caraCairKeuntungan).toBe("akhir");
    expect(deposit?.tarifPersenPerSiklus).toBe(23.5);
    expect(deposit?.keuntunganDibayarkan).toBe(0);
    expect(deposit?.referensiMutasi).toBe("MUTASI-BNI-20261226");
    expect(deposit?.jumlahMutasi).toBe(2_000_000);
    expect(deposit?.dikreditkanPada).toBeTypeOf("number");
    expect(deposit?.dikreditkanOleh).toBe(admin.userId);
    expect(deposit?.jurnalGroupId).toBeTruthy();
    expect(deposit?.jatuhTempo).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);

    // Saldo dompet pendana bertambah tepat Rp2.000.000 dan pokok terkunci
    // karena tenor 1 bulan.
    const dompet = await dana.sesi.query(api.alokasiDana.myWallet, {});
    expect(dompet.saldo).toBe(2_000_000);

    // Jurnal: debit dompet pendana, kredit kliring; total debit = total kredit.
    const jurnal = await t.run(async (ctx) => {
      const rows = await ctx.db.query("ledger_entries").collect();
      return rows.filter((r) => r.groupId === deposit?.jurnalGroupId);
    });
    expect(jurnal).toHaveLength(2);
    const debit = jurnal
      .filter((r) => r.arah === "debit")
      .reduce((n, r) => n + r.jumlah, 0);
    const kredit = jurnal
      .filter((r) => r.arah === "kredit")
      .reduce((n, r) => n + r.jumlah, 0);
    expect(debit).toBe(2_000_000);
    expect(kredit).toBe(2_000_000);
    expect(debit).toBe(kredit);
    expect(jurnal.some((r) => r.akun.startsWith("dana:WALLET:"))).toBe(true);
    expect(jurnal.some((r) => r.akun === "platform:DANA_CLEARING")).toBe(true);

    // Audit Trail memuat aksi dan aktor admin.
    const audit = await t.run(async (ctx) => {
      const rows = await ctx.db.query("auditLog").collect();
      return rows.find((r) => r.aksi === "setoran_manual_dicatat");
    });
    expect(audit).toBeDefined();
    expect(audit?.target).toBe(hasil.nomorReferensi);
    expect(audit?.aktorUserId).toBe(admin.userId);
    expect(audit?.detail).toContain("MUTASI-BNI-20261226");
  });

  it("mendukung metode tunai dan tenor 3 bulan dengan cara cair bulanan", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Tunai", {
      email: "admin-tunai@pindai.test",
      role: "admin",
    });
    const dana = await siapkanPengguna(t, "Pendana Tunai", {
      email: "tunai@pindai.test",
      role: "dana",
    });

    const hasil = await admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
      danaId: dana.userId,
      ...dasar({
        jumlah: 5_000_000,
        metodePembayaran: "tunai",
        referensiMutasi: "TUNAI-LOKET-001",
        tenorBulan: 3,
        caraCairKeuntungan: "bulanan",
      }),
    });
    const deposit = await t.run((ctx) => ctx.db.get(hasil.depositId));
    expect(deposit?.metodePembayaran).toBe("tunai");
    expect(deposit?.tenorBulan).toBe(3);
    expect(deposit?.caraCairKeuntungan).toBe("bulanan");
    expect(deposit?.tarifPersenPerSiklus).toBe(23.5);
    expect(deposit?.jatuhTempo).toBeGreaterThan(Date.now() + 89 * 24 * 60 * 60 * 1000);

    const dompet = await dana.sesi.query(api.alokasiDana.myWallet, {});
    expect(dompet.saldo).toBe(5_000_000);
  });

  it("admin menentukan hari alokasi: jatuh tempo dihitung dari tanggal itu, bukan waktu pencatatan", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Alokasi", {
      email: "admin-alokasi@pindai.test",
      role: "admin",
    });
    const dana = await siapkanPengguna(t, "Pendana Alokasi", {
      email: "pendana-alokasi@pindai.test",
      role: "dana",
    });
    const hariAlokasi = awalHariWIB(Date.now() - 5 * SEHARI);
    const sebelum = Date.now();

    const hasil = await admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
      danaId: dana.userId,
      ...dasar({
        referensiMutasi: "MUTASI-ALOKASI-001",
        tanggalAlokasi: hariAlokasi,
      }),
    });
    const deposit = await t.run((ctx) => ctx.db.get(hasil.depositId));
    expect(deposit?.tanggalAlokasi).toBe(hariAlokasi);
    // Jatuh tempo mengikuti hari alokasi, bukan waktu baris dikreditkan.
    expect(deposit?.jatuhTempo).toBe(hariAlokasi + 30 * SEHARI);
    expect(deposit?.dikreditkanPada).toBeGreaterThanOrEqual(sebelum);

    // Proyeksi dan sisa hari ikut bergeser karena 5 hari sudah berjalan.
    const posisi = await dana.sesi.query(api.alokasiDana.depositoSaya, {});
    expect(posisi.baris[0].mulaiPada).toBe(hariAlokasi);
    expect(posisi.baris[0].tanggalAlokasi).toBe(hariAlokasi);
    expect(posisi.baris[0].jatuhTempo).toBe(hariAlokasi + 30 * SEHARI);
    expect(posisi.baris[0].sisaHari).toBeLessThanOrEqual(25);
    expect(posisi.ringkasan.proyeksiImbal).toBe(470_000);

    // Pemilik boleh menetapkan hari alokasi yang lebih awal daripada tanggal
    // pencatatan: yang penting hari alokasi bukan tanggal di masa depan.
    const lebihAwal = awalHariWIB(Date.now() - 3 * SEHARI);
    const hasilLebihAwal = await admin.sesi.mutation(
      api.alokasiDana.catatSetoranManual,
      {
        danaId: dana.userId,
        ...dasar({
          referensiMutasi: "MUTASI-ALOKASI-002",
          tanggalTransfer: Date.now() - 60_000,
          tanggalAlokasi: lebihAwal,
        }),
      },
    );
    const depositLebihAwal = await t.run((ctx) =>
      ctx.db.get(hasilLebihAwal.depositId),
    );
    expect(depositLebihAwal?.tanggalAlokasi).toBe(lebihAwal);
    expect(depositLebihAwal?.jatuhTempo).toBe(lebihAwal + 30 * SEHARI);

    // Menolak hari alokasi di masa depan.
    await expect(
      admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
        danaId: dana.userId,
        ...dasar({
          referensiMutasi: "MUTASI-ALOKASI-003",
          tanggalAlokasi: Date.now() + 3 * SEHARI,
        }),
      }),
    ).rejects.toThrow(/tidak boleh melewati hari ini/i);
  });

  it("menolak pemanggil yang bukan admin ber-TOTP", async () => {
    const t = convexTest(schema, modules);
    const dana = await siapkanPengguna(t, "Bukan Admin", {
      email: "bukan-admin@pindai.test",
      role: "dana",
    });
    const target = await siapkanPengguna(t, "Target", {
      email: "target@pindai.test",
      role: "dana",
    });

    await expect(
      dana.sesi.mutation(api.alokasiDana.catatSetoranManual, {
        danaId: target.userId,
        ...dasar(),
      }),
    ).rejects.toThrow(/Super Admin/i);
  });

  it("menolak akun tujuan yang bukan penyedia dana aktif", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Target", {
      email: "admin-target@pindai.test",
      role: "admin",
    });
    const nasabah = await siapkanPengguna(t, "Nasabah Biasa", {
      email: "nasabah@pindai.test",
      role: "peminjam",
    });

    await expect(
      admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
        danaId: nasabah.userId,
        ...dasar(),
      }),
    ).rejects.toThrow(/penyedia dana yang aktif/i);
  });

  it("menolak nominal di bawah Rp1.000.000 dan referensi yang sudah dipakai", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Batas", {
      email: "admin-batas@pindai.test",
      role: "admin",
    });
    const dana = await siapkanPengguna(t, "Pendana Batas", {
      email: "batas@pindai.test",
      role: "dana",
    });

    await expect(
      admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
        danaId: dana.userId,
        ...dasar({ jumlah: 999_999, referensiMutasi: "MUTASI-KECIL-001" }),
      }),
    ).rejects.toThrow(/Minimal setoran/i);

    await admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
      danaId: dana.userId,
      ...dasar({ referensiMutasi: "MUTASI-DOUBLE-001" }),
    });
    await expect(
      admin.sesi.mutation(api.alokasiDana.catatSetoranManual, {
        danaId: dana.userId,
        ...dasar({ referensiMutasi: "MUTASI-DOUBLE-001" }),
      }),
    ).rejects.toThrow(/sudah dipakai/i);

    // Kredit hanya terjadi sekali.
    const dompet = await dana.sesi.query(api.alokasiDana.myWallet, {});
    expect(dompet.saldo).toBe(2_000_000);
  });

  it("pilihanPendanaSetoran hanya memuat akun penyedia dana aktif", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Pilihan", {
      email: "admin-pilihan@pindai.test",
      role: "admin",
    });
    const dana = await siapkanPengguna(t, "CAROLA", {
      email: "carola-pilihan@pindai.test",
      role: "dana",
    });
    const nasabah = await siapkanPengguna(t, "Nasabah", {
      email: "nasabah-pilihan@pindai.test",
      role: "peminjam",
    });
    const aktif = await siapkanPengguna(t, "Nasabah Jadi Pendana", {
      email: "aktif-pilihan@pindai.test",
      role: "peminjam",
    });
    await t.run(async (ctx) => {
      await ctx.db.patch(aktif.userId, { pendanaAktif: true });
      await ctx.db.patch(dana.userId, { nomorWhatsApp: "6281280603032" });
    });

    const pilihan = await admin.sesi.query(api.alokasiDana.pilihanPendanaSetoran, {});
    const ids = pilihan.map((p) => p.userId);
    expect(ids).toContain(dana.userId);
    expect(ids).toContain(aktif.userId);
    expect(ids).not.toContain(nasabah.userId);
  });
});
