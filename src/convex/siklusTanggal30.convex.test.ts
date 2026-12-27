/**
 * Uji siklus imbal hasil berbasis TANGGAL 30.
 *
 * Kenapa tanggal tetap, bukan "30 hari sejak setoran": dengan siklus mengikuti
 * kalender, semua pendana menerima imbal di hari yang sama setiap bulan, dan
 * admin bisa menyiapkan dana di satu tanggal. Pendana yang masuk di tengah
 * siklus menerima bagian PROPORSIONAL, bukan imbal penuh.
 */
import { describe, expect, it } from "vitest";

import { DATE_WIB_UJI } from "./test.helpers";
import { bagianSiklus, siklusBerikutnya } from "./depositoMesin";

/**
 * Waktu WIB dari komponen tanggal.
 *
 * Memakai helper eksplisit WIB, bukan `new Date(tahun, bulan - 1, ...)`:
 * mesin siklus kini menghitung dari kalender WIB, jadi tes harus benar di
 * runner berzona apa pun (CI/Convex berjalan di UTC).
 */
function wib(tahun: number, bulan: number, tanggal: number, jam = 0): number {
  return DATE_WIB_UJI(tahun, bulan, tanggal, jam);
}

describe("siklusBerikutnya — tanggal 30", () => {
  it("dari awal bulan menuju tanggal 30 bulan yang sama", () => {
    expect(siklusBerikutnya(wib(2026, 1, 5))).toBe(wib(2026, 1, 30));
  });

  it("dari tanggal 30 menuju tanggal 30 bulan berikutnya", () => {
    expect(siklusBerikutnya(wib(2026, 1, 30))).toBe(wib(2026, 2, 28));
  });

  it("Februari memakai hari terakhir bulan itu", () => {
    // 2026 bukan tahun kabisat -> Februari 28 hari.
    expect(siklusBerikutnya(wib(2026, 2, 1))).toBe(wib(2026, 2, 28));
    // 2028 kabisat -> 29 hari.
    expect(siklusBerikutnya(wib(2028, 2, 1))).toBe(wib(2028, 2, 29));
  });

  it("dari Desember menyeberang ke Januari tahun berikutnya", () => {
    expect(siklusBerikutnya(wib(2026, 12, 31))).toBe(wib(2027, 1, 30));
  });

  it("bulan 31 hari tetap memakai tanggal 30, bukan 31", () => {
    expect(siklusBerikutnya(wib(2026, 5, 1))).toBe(wib(2026, 5, 30));
  });
});

describe("bagianSiklus — proporsional menurut hari", () => {
  it("setoran tepat di tanggal 30 mendapat bagian penuh bila siklus selesai", () => {
    const mulai = wib(2026, 1, 30);
    const akhir = siklusBerikutnya(mulai);
    expect(bagianSiklus(mulai, akhir)).toBe(1);
  });

  it("setoran SESUDAH tanggal 30 hanya mendapat bagian sisa hari", () => {
    // Masuk 5 Feb, siklus berjalan 30 Jan s/d 28 Feb (29 hari).
    // Sisa dari 5 Feb ke 28 Feb = 23 hari -> bagian 23/29.
    const mulai = wib(2026, 2, 5);
    const awal = wib(2026, 1, 30);
    const akhir = wib(2026, 2, 28);
    const bagian = bagianSiklus(mulai, akhir);
    const panjangHari = (akhir - awal) / (24 * 60 * 60 * 1000);
    const sisaHari = (akhir - mulai) / (24 * 60 * 60 * 1000);
    expect(bagian).toBeCloseTo(sisaHari / panjangHari, 5);
    expect(bagian).toBeLessThan(1);
    expect(bagian).toBeGreaterThan(0);
  });

  it("setoran SEBELUM siklus mulai mendapat bagian penuh", () => {
    // Masuk 25 Jan, siklus baru mulai 30 Jan: seluruh siklus jadi haknya.
    const mulai = wib(2026, 1, 25);
    expect(bagianSiklus(mulai, wib(2026, 2, 28))).toBe(1);
  });

  it("setoran hari ini belum menghasilkan imbal (bagian nol)", () => {
    const mulai = wib(2026, 1, 30, 10);
    expect(bagianSiklus(mulai, mulai)).toBe(0);
  });

  it("bagian tidak pernah melebihi 1 walau waktunya jauh di depan", () => {
    const mulai = wib(2026, 1, 30);
    expect(bagianSiklus(mulai, wib(2027, 6, 1))).toBeLessThanOrEqual(1);
  });

  it("bulan pendek: setoran 1 Februari mendapat bagian sisa Februari", () => {
    const mulai = wib(2026, 2, 1);
    const akhir = wib(2026, 2, 28);
    const bagian = bagianSiklus(mulai, akhir);
    expect(bagian).toBeGreaterThan(0);
    expect(bagian).toBeLessThanOrEqual(1);
  });
});

describe("siklus berurutan — selalu 12 siklus setahun", () => {
  it("menyusuri setahun penuh memberi 12 tanggal siklus", () => {
    let waktu = wib(2026, 1, 1);
    const tanggal: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      waktu = siklusBerikutnya(waktu);
      tanggal.push(new Date(waktu).getMonth() + 1);
    }
    // 12 siklus berbeda bulan, tidak ada yang terlewat atau berulang.
    expect(new Set(tanggal).size).toBe(12);
  });
});
