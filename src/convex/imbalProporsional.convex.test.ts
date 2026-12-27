/**
 * Uji imbal PROPORSIONAL menurut hari.
 *
 * Aturan pemilik: "kalau pendanaan masuk tanggal 20, yang cair hanya 10 hari".
 *
 * Siklus mengikuti TANGGAL 30. Setoran yang masuk di tengah siklus hanya
 * dibayar untuk hari yang benar-benar berjalan. Sebelumnya pendana yang masuk
 * tanggal 20 tetap menerima imbal satu siklus penuh (30 hari) — merugikan
 * PINDAI.
 */
import { describe, expect, it } from "vitest";

import { DATE_WIB_UJI } from "./test.helpers";
import { bagianSiklus, siklusBerikutnya } from "./depositoMesin";

function wib(tahun: number, bulan: number, tanggal: number, jam = 0): number {
  return DATE_WIB_UJI(tahun, bulan, tanggal, jam);
}

/** Jumlah hari (pecahan) satu siklus penuh dari awal siklus `waktu`, kalender WIB. */
function panjangSiklus(waktu: number): number {
  const awal = new Date(waktu + 7 * 60 * 60 * 1000);
  const tahun = awal.getUTCFullYear();
  const bulan = awal.getUTCMonth();
  const hariTerakhir = new Date(Date.UTC(tahun, bulan + 1, 0)).getUTCDate();
  const tanggal = Math.min(30, hariTerakhir);
  const mulai = Date.UTC(tahun, bulan, tanggal) - 7 * 60 * 60 * 1000;
  const akhir = siklusBerikutnya(mulai);
  return (akhir - mulai) / (24 * 60 * 60 * 1000);
}

describe("aturan pemilik: masuk tanggal 20 -> cair 10 hari", () => {
  it("masuk 20 Desember, siklus tutup 30 Desember -> tepat 10 hari", () => {
    const mulai = wib(2026, 12, 20);
    const tutup = siklusBerikutnya(wib(2026, 12, 1));
    // Bagian siklus yang berjalan pada saat tutup.
    const bagian = bagianSiklus(mulai, tutup);
    // Siklus 30 Nov -> 30 Des = 30 hari; masuk 1 Des -> 29 hari tersisa.
    const hari = bagian * 30;
    expect(Math.round(hari)).toBe(10);
  });

  it("masuk 1 Desember -> 29 hari (sampai 30 Des)", () => {
    const mulai = wib(2026, 12, 1);
    const tutup = wib(2026, 12, 30);
    const bagian = bagianSiklus(mulai, tutup);
    // Siklus 30 Nov -> 30 Des = 30 hari; masuk 1 Des menyisakan 29 hari.
    const hari = bagian * 30;
    expect(Math.round(hari)).toBe(29);
  });

  it("masuk tepat 30 November -> siklus penuh 30 hari", () => {
    // Siklus 30 Nov -> 30 Des. Masuk tepat di awal siklus = penuh.
    const tutup = wib(2026, 12, 30);
    const bagian = bagianSiklus(wib(2026, 11, 30), tutup);
    expect(bagian).toBe(1);

  });
  it("masuk 25 Desember -> 5 hari", () => {
    const mulai = wib(2026, 12, 25);
    const tutup = siklusBerikutnya(wib(2026, 12, 1));
    const bagian = bagianSiklus(mulai, tutup);
    const hari = bagian * panjangSiklus(wib(2026, 12, 1));
    expect(Math.round(hari)).toBe(5);
  });

  it("Februari: masuk 20 Feb, siklus tutup 28 Feb -> 8 hari", () => {
    const mulai = wib(2026, 2, 20);
    const tutup = siklusBerikutnya(wib(2026, 2, 1));
    const bagian = bagianSiklus(mulai, tutup);
    const hari = bagian * panjangSiklus(wib(2026, 2, 1));
    expect(Math.round(hari)).toBe(8);
  });
});

describe("imbal proporsional terhadap nominal", () => {
  /** Rumus yang dipakai server: perHari = perSiklus / 30. */
  function imbalSeharusnya(
    pokok: number,
    imbalPerSiklus: number,
    mulai: number,
    sekarang: number,
  ): number {
    const bagian = bagianSiklus(mulai, sekarang);
    const hariBerjalan = bagian * 30;
    const perHari = imbalPerSiklus / 30;
    return Math.floor(hariBerjalan * perHari);
  }

  it("Rp1.000.000 @ imbal Rp235.000/siklus, masuk 20 Des -> 10/30 bagian", () => {
    // 235.000 x 10/30 = 78.333,3 -> dibulatkan ke bawah 78.333
    const mulai = wib(2026, 12, 20);
    const tutup = wib(2026, 12, 30);
    expect(imbalSeharusnya(1_000_000, 235_000, mulai, tutup)).toBe(78_333);
  });

  it("siklus penuh memberi imbal penuh", () => {
    const mulai = wib(2026, 11, 30);
    const tutup = wib(2026, 12, 30);
    expect(imbalSeharusnya(1_000_000, 235_000, mulai, tutup)).toBe(235_000);
  });

  it("masuk 29 Des -> 1 hari -> kira-kira sepertigapuluh imbal", () => {
    const mulai = wib(2026, 12, 29);
    const tutup = wib(2026, 12, 30);
    const hasil = imbalSeharusnya(1_000_000, 235_000, mulai, tutup);
    expect(hasil).toBe(7_833);
    expect(hasil).toBeLessThan(235_000);
  });

  it("semakin cepat masuk, semakin besar imbalnya", () => {
    const imbal20 = imbalSeharusnya(1_000_000, 235_000, wib(2026, 12, 20), wib(2026, 12, 30));
    const imbal10 = imbalSeharusnya(1_000_000, 235_000, wib(2026, 12, 10), wib(2026, 12, 30));
    const imbal1 = imbalSeharusnya(1_000_000, 235_000, wib(2026, 12, 1), wib(2026, 12, 30));
    expect(imbal20).toBeLessThan(imbal10);
    expect(imbal10).toBeLessThan(imbal1);
  });
});
