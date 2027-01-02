/**
 * Uji siklus imbal hasil: 30 hari sejak hari alokasi.
 *
 * Aturan pemilik 2 Jan 2027: imbal cair 30 hari setelah dana dialokasikan.
 * Siklus tidak lagi mengikuti kalender tanggal 30; tanggal tutup = hari
 * alokasi + 30 hari x nomor siklus. Berlaku untuk semua bulan (termasuk
 * Februari) dan tidak ada prorata siklus pertama.
 */
import { describe, expect, it } from "vitest";

import { DATE_WIB_UJI } from "./test.helpers";
import { batasSiklus, siklusBerlalu } from "./depositoMesin";

function wib(tahun: number, bulan: number, tanggal: number, jam = 0): number {
  return DATE_WIB_UJI(tahun, bulan, tanggal, jam);
}

const HARI = 24 * 60 * 60 * 1000;

function deposit(mulai: number, tenorBulan: number) {
  return {
    tenorBulan,
    tanggalAlokasi: mulai,
    _creationTime: mulai,
  } as unknown as Parameters<typeof siklusBerlalu>[0];
}

describe("batasSiklus — 30 hari sejak hari alokasi", () => {
  it("siklus 1 jatuh tepat 30 hari setelah alokasi", () => {
    const mulai = wib(2026, 1, 5, 10);
    expect(batasSiklus(mulai, 1)).toBe(mulai + 30 * HARI);
  });

  it("siklus 3 jatuh 90 hari setelah alokasi", () => {
    const mulai = wib(2026, 12, 20, 8);
    expect(batasSiklus(mulai, 3)).toBe(mulai + 90 * HARI);
  });

  it("tidak terpengaruh bulan pendek (Februari) atau bulan 31 hari", () => {
    const mulai = wib(2026, 2, 1, 0);
    expect(batasSiklus(mulai, 1)).toBe(wib(2026, 3, 3, 0));
    const mulaiMei = wib(2026, 5, 1, 0);
    expect(batasSiklus(mulaiMei, 1)).toBe(wib(2026, 5, 31, 0));
  });

  it("jam alokasi ikut menentukan jam cair (bukan dipotong ke 00.00 WIB)", () => {
    const mulai = wib(2026, 1, 5, 14);
    expect(batasSiklus(mulai, 1)).toBe(wib(2026, 2, 4, 14));
  });
});

describe("siklusBerlalu — jumlah siklus 30 hari yang sudah lewat", () => {
  it("belum 30 hari: 0 siklus", () => {
    const mulai = wib(2026, 1, 5, 10);
    expect(siklusBerlalu(deposit(mulai, 3), mulai + 29 * HARI + 23 * 3_600_000)).toBe(0);
  });

  it("tepat 30 hari: 1 siklus", () => {
    const mulai = wib(2026, 1, 5, 10);
    expect(siklusBerlalu(deposit(mulai, 3), mulai + 30 * HARI)).toBe(1);
  });

  it("60 hari: 2 siklus; 90 hari: 3 siklus", () => {
    const mulai = wib(2026, 1, 5, 10);
    expect(siklusBerlalu(deposit(mulai, 6), mulai + 60 * HARI)).toBe(2);
    expect(siklusBerlalu(deposit(mulai, 6), mulai + 90 * HARI)).toBe(3);
  });

  it("dibatasi 0..tenor", () => {
    const mulai = wib(2026, 1, 5, 10);
    expect(siklusBerlalu(deposit(mulai, 3), mulai - HARI)).toBe(0);
    expect(siklusBerlalu(deposit(mulai, 3), mulai + 365 * HARI)).toBe(3);
  });
});
