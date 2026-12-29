import { describe, expect, it } from "vitest";

import {
  labelSensitifKuitansi,
  samarkanNilaiKuitansi,
  samarkanRincianKuitansi,
} from "./kuitansiPublik";

describe("penyamaran rincian kuitansi publik", () => {
  it("mengenali label sensitif", () => {
    for (const label of [
      "Nomor tujuan",
      "Nomor seri",
      "Token",
      "No. pelanggan",
      "ID pelanggan",
      "Nomor meter",
      "Nomor HP",
      "Referensi mutasi",
    ]) {
      expect(labelSensitifKuitansi(label)).toBe(true);
    }
    for (const label of ["Pesanan", "Produk", "Biaya admin", "Angsuran ke", "Pinjaman"]) {
      expect(labelSensitifKuitansi(label)).toBe(false);
    }
  });

  it("hanya memperlihatkan 4 karakter terakhir; nilai pendek disamarkan penuh", () => {
    expect(samarkanNilaiKuitansi("1234-5678-9012-3456-4321")).toBe("****4321");
    expect(samarkanNilaiKuitansi("081234567890")).toBe("****7890");
    expect(samarkanNilaiKuitansi("1234")).toBe("****");
    expect(samarkanNilaiKuitansi("")).toBe("");
  });

  it("menyamarkan hanya baris sensitif", () => {
    const hasil = samarkanRincianKuitansi([
      { label: "Pesanan", nilai: "PPOB-261229-ABC" },
      { label: "Nomor tujuan", nilai: "081234567890" },
      { label: "Nomor seri", nilai: "1234-5678-9012-3456-4321" },
      { label: "Biaya admin", nilai: "Rp2.500" },
    ]);
    expect(hasil).toEqual([
      { label: "Pesanan", nilai: "PPOB-261229-ABC" },
      { label: "Nomor tujuan", nilai: "****7890" },
      { label: "Nomor seri", nilai: "****4321" },
      { label: "Biaya admin", nilai: "Rp2.500" },
    ]);
  });
});
