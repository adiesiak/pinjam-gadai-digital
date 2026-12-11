/**
 * Tes deposito pendana — memastikan angka aplikasi SAMA dengan website.
 *
 * Kebijakan tarif yang berlaku: opsi "B moderat" — tenor 1 & 3 bulan memakai
 * 23,5% (aturan website), sedangkan 6/8/12 bulan diberi tambahan kecil supaya
 * pendana punya alasan mengunci dana lebih lama.
 *
 * Yang dijaga:
 *  1. Tenor 1 & 3 bulan persis sama dengan website (Rp235.000 per Rp1.000.000).
 *  2. Tambahan tenor panjang KECIL dan tidak melewati marjin pinjaman.
 *  3. Total = keuntungan per siklus x jumlah siklus (tidak ada selisih pembulatan).
 *  4. Tenor lebih panjang tidak pernah memberi total lebih kecil.
 *  5. Jatuh tempo memakai 30 hari per bulan.
 *  6. `proyeksiDeposito` mengembalikan 5 tenor dengan dua cara cair, dan total
 *     kedua cara cair SAMA — hanya jadwalnya yang berbeda.
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import {
  CARA_CAIR,
  TARIF_MAKS_AMAN,
  TARIF_PER_SIKLUS,
  TENOR_DEPOSITO,
  hitungProyeksi,
  keuntunganPerSiklus,
  proyeksiSemuaTenor,
  rincianSiklus,
  tarifCocokDenganWebsite,
} from "../lib/depositoPendana";
import { bagiHasilPendana, imbalPendana } from "../lib/imbalPendana";
import schema from "./schema";
import { modules } from "./test.setup";
import { siapkanPengguna } from "./test.helpers";

const SEHARI = 24 * 60 * 60 * 1000;

describe("deposito pendana mengikuti angka website", () => {
  it("tenor 1 dan 3 bulan memberi Rp235.000, sama dengan website", () => {
    // `imbalPendana` adalah imbal BRUTO (Rp300.000); hak pendana adalah porsi
    // 47/60 dari marjin, yaitu Rp235.000 — angka "efektif 23,5%" di situs.
    expect(imbalPendana(1_000_000)).toBe(300_000);
    expect(bagiHasilPendana(1_000_000).keuntungan).toBe(235_000);
    for (const tenor of [1, 3] as const) {
      expect(keuntunganPerSiklus(1_000_000, tenor)).toBe(235_000);
      expect(tarifCocokDenganWebsite(1_000_000, tenor)).toBe(true);
    }
  });

  it("tarif bertingkat tetap kecil dan tidak melewati marjin pinjaman", () => {
    for (const tenor of TENOR_DEPOSITO) {
      expect(TARIF_PER_SIKLUS[tenor]).toBeGreaterThanOrEqual(23.5);
      expect(TARIF_PER_SIKLUS[tenor]).toBeLessThanOrEqual(TARIF_MAKS_AMAN);
    }
    // Kenaikan maksimal 1,5 poin dari acuan website.
    expect(TARIF_PER_SIKLUS[12] - TARIF_PER_SIKLUS[1]).toBeLessThanOrEqual(1.5);
    // Tenor lebih panjang tidak pernah lebih rendah.
    const urut = TENOR_DEPOSITO.map((t) => TARIF_PER_SIKLUS[t]);
    for (let i = 1; i < urut.length; i++) {
      expect(urut[i]).toBeGreaterThanOrEqual(urut[i - 1]);
    }
  });

  it("rincian memakai porsi 47:13 — pendana 235.000, platform 65.000", () => {
    const r = rincianSiklus(1_000_000, 1);
    expect(r.marjin).toBe(300_000);
    expect(r.porsiPendana).toBe(235_000);
    expect(r.porsiPlatform).toBe(65_000);
    expect(r.porsiPendana + r.porsiPlatform).toBe(r.marjin);
  });

  it("total = keuntungan per siklus x tenor", () => {
    for (const tenor of TENOR_DEPOSITO) {
      const p = hitungProyeksi(1_000_000, tenor, 0);
      expect(p.totalKeuntungan).toBe(p.keuntunganPerBulan * tenor);
      expect(p.totalDiterima).toBe(1_000_000 + p.totalKeuntungan);
    }
    // 1 bulan: 1 x 235.000. 12 bulan: 12 x 250.000 = 3.000.000.
    expect(hitungProyeksi(1_000_000, 1, 0).totalKeuntungan).toBe(235_000);
    expect(hitungProyeksi(1_000_000, 12, 0).totalKeuntungan).toBe(3_000_000);
  });

  it("tenor lebih panjang tidak pernah memberi total lebih kecil", () => {
    const semua = proyeksiSemuaTenor(1_000_000, 0);
    for (let i = 1; i < semua.length; i++) {
      expect(semua[i].totalKeuntungan).toBeGreaterThanOrEqual(
        semua[i - 1].totalKeuntungan,
      );
    }
  });

  it("jatuh tempo memakai 30 hari per bulan", () => {
    const awal = 1_700_000_000_000;
    expect(hitungProyeksi(100_000, 1, awal).jatuhTempo).toBe(awal + 30 * SEHARI);
    expect(hitungProyeksi(100_000, 12, awal).jatuhTempo).toBe(awal + 360 * SEHARI);
  });
});

describe("proyeksiDeposito (query)", () => {
  it("mengembalikan 5 tenor dengan dua cara cair", async () => {
    const t = convexTest(schema, modules);
    const pendana = await siapkanPengguna(t, "Pendana Deposito", {
      email: "deposito@pindai.test",
      role: "dana",
    });

    const hasil = await pendana.sesi.query(api.alokasiDana.proyeksiDeposito, {
      jumlah: 1_000_000,
    });
    expect(hasil.pilihan.map((p) => p.tenorBulan)).toEqual([1, 3, 6, 8, 12]);
    expect(hasil.caraCair).toEqual([...CARA_CAIR]);

    for (const p of hasil.pilihan) {
      expect(p.tarifPersenPerSiklus).toBe(TARIF_PER_SIKLUS[p.tenorBulan]);
      expect(p.caraCair).toHaveLength(2);
      const bulanan = p.caraCair.find((c) => c.cara === "bulanan");
      const akhir = p.caraCair.find((c) => c.cara === "akhir");
      // Total yang diterima SAMA; yang berbeda hanya jadwalnya.
      expect(bulanan?.totalDiterima).toBe(akhir?.totalDiterima);
      expect(bulanan?.totalKeuntungan).toBe(p.totalKeuntungan);
      // Cara bulanan: keuntungan dibayar tiap bulan, pokok di akhir.
      expect(bulanan?.dibayarTiapBulan).toBe(p.keuntunganPerBulan);
      expect(bulanan?.dibayarDiAkhir).toBe(1_000_000);
      // Cara akhir: semuanya dibayar sekali di akhir.
      expect(akhir?.dibayarTiapBulan).toBe(0);
      expect(akhir?.dibayarDiAkhir).toBe(p.totalDiterima);
    }
  });

  it("akun non-pendana tidak bisa membaca proyeksi", async () => {
    const t = convexTest(schema, modules);
    const nasabah = await siapkanPengguna(t, "Nasabah Deposito", {
      email: "nasabah-deposito@pindai.test",
      role: "peminjam",
    });
    await expect(
      nasabah.sesi.query(api.alokasiDana.proyeksiDeposito, { jumlah: 100_000 }),
    ).rejects.toThrow();
  });
});
