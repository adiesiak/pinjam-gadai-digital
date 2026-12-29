/**
 * Tes verifikasi publik kuitansi: nomor seri/token dan nomor tujuan TIDAK
 * boleh tampil utuh di halaman `/kuitansi/<nomor>` (tanpa sesi, nomor
 * berurutan sehingga bisa dienumerasi).
 *
 * Menjalankan: bunx vitest run src/convex/kuitansiPublik.convex.test.ts
 */
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";

import { api, internal } from "./_generated/api";
import schema from "./schema";
import { buatPengguna } from "./test.helpers";
import { modules } from "./test.setup";

describe("kuitansi publik tidak membocorkan kredensial PPOB", () => {
  it("periksa menyamarkan nomor tujuan, nomor seri, dan referensi mutasi", async () => {
    const t = convexTest(schema, modules);
    const nasabah = await buatPengguna(t, "Nasabah Kuitansi", {
      email: "kuitansi-publik@pindai.test",
      emailVerificationTime: Date.now(),
      role: "peminjam",
    });
    const terbit = await t.mutation(internal.kuitansi.terbitkan, {
      userId: nasabah.userId,
      jenis: "ppob",
      sumberId: "ppob:uji-kuitansi-1",
      judul: "Token Listrik 100.000 - PPOB-261229-ABC",
      penerima: "Nasabah Kuitansi",
      rincian: [
        { label: "Pesanan", nilai: "PPOB-261229-ABC" },
        { label: "Produk", nilai: "Token Listrik 100.000" },
        { label: "Nomor tujuan", nilai: "081234567890" },
        { label: "Nomor seri", nilai: "1234-5678-9012-3456-4321" },
        { label: "Referensi mutasi", nilai: "MUT-8899-XX" },
        { label: "Biaya admin", nilai: "Rp2.500" },
      ],
      jumlah: 102_500,
      dibayarPada: Date.now(),
    });

    const publik = await t.query(api.kuitansi.periksa, { nomor: terbit.nomor });
    expect(publik).not.toBeNull();
    expect(publik?.sah).toBe(true);
    const rincian = publik?.rincian ?? [];
    const cari = (label: string) => rincian.find((r) => r.label === label)?.nilai;
    expect(cari("Nomor tujuan")).toBe("****7890");
    expect(cari("Nomor seri")).toBe("****4321");
    expect(cari("Referensi mutasi")).toBe("****9-XX");
    expect(cari("Pesanan")).toBe("PPOB-261229-ABC");
    expect(cari("Biaya admin")).toBe("Rp2.500");
    // Nilai mentah tidak boleh muncul di keluaran publik mana pun.
    const teks = JSON.stringify(publik);
    expect(teks).not.toContain("081234567890");
    expect(teks).not.toContain("1234-5678-9012-3456-4321");
    expect(teks).not.toContain("MUT-8899-XX");
  });
});
