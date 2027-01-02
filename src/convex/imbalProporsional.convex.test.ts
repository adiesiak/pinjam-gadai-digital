/**
 * Uji bahwa siklus imbal deposito TIDAK lagi diprortakan menurut kalender.
 *
 * Aturan pemilik 2 Jan 2027: imbal cair 30 hari setelah dana dialokasikan.
 * Siklus pertama selalu penuh 30 hari, berapa pun tanggal setoran; tidak ada
 * lagi "masuk tanggal 20 hanya dapat 10 hari".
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

describe("siklus pertama penuh 30 hari, tanpa prorata kalender", () => {
  it("masuk 20 Des: siklus pertama jatuh 19 Jan (bukan 30 Des)", () => {
    const mulai = wib(2026, 12, 20, 9);
    expect(batasSiklus(mulai, 1)).toBe(mulai + 30 * HARI);
    expect(siklusBerlalu(deposit(mulai, 3), wib(2026, 12, 30, 23))).toBe(0);
  });

  it("masuk 1 Des: siklus pertama jatuh 31 Des, bukan 30 Des", () => {
    const mulai = wib(2026, 12, 1, 9);
    expect(batasSiklus(mulai, 1)).toBe(wib(2026, 12, 31, 9));
  });

  it("masuk 25 Des: tetap penuh 30 hari sampai 24 Jan", () => {
    const mulai = wib(2026, 12, 25, 12);
    expect(siklusBerlalu(deposit(mulai, 1), mulai + 29 * HARI)).toBe(0);
    expect(siklusBerlalu(deposit(mulai, 1), mulai + 30 * HARI)).toBe(1);
  });

  it("Februari: masuk 20 Feb, siklus pertama jatuh 22 Mar", () => {
    const mulai = wib(2026, 2, 20, 7);
    expect(batasSiklus(mulai, 1)).toBe(wib(2026, 3, 22, 7));
  });
});
