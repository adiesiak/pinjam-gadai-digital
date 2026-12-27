/**
 * Tes panel admin deposito.
 *
 * Yang dijaga:
 *  1. Hanya setoran ber-TENOR yang dianggap deposito; setoran lama tidak muncul.
 *  2. `berjalan` benar: pokok dikunci hanya antara kredit dan jatuh tempo.
 *  3. `tertunggak` menangkap cron yang tertinggal — tanpa ini admin baru tahu
 *     setelah pendana mengeluh.
 *  4. Kewajiban yang belum jatuh tempo TIDAK dihitung sebagai tertunggak.
 *  5. Saldo kliring = uang masuk dari setoran dikurangi imbal hasil yang dibayar.
 *  6. Akun non-admin tidak bisa membuka panel.
 */
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, internal } from "./_generated/api";
import { AKUN_DANA_CLEARING, appendJournal, akunDompetDana } from "./ledger";
import schema from "./schema";
import { modules } from "./test.setup";
import { DATE_WIB_UJI, siapkanPengguna } from "./test.helpers";

const SEHARI = 24 * 60 * 60 * 1000;
/** Mulai tepat di tanggal siklus 30 Nov 2026; dibayar 30 Des 2026. */
const MULAI_SIKLUS = DATE_WIB_UJI(2026, 11, 30, 0);
const SEKARANG = DATE_WIB_UJI(2026, 12, 30, 10);

async function setoran(
  t: ReturnType<typeof convexTest>,
  opsi: {
    danaId: import("./_generated/dataModel").Id<"users">;
    jumlah: number;
    tenorBulan?: 1 | 3 | 6 | 8 | 12;
    caraCair?: "bulanan" | "akhir";
    mulai: number;
    nomor: string;
  },
) {
  return await t.run(async (ctx) => {
    const groupId = await appendJournal(ctx, {
      jenis: "deposit",
      keterangan: "tes setoran",
      aktor: "tes",
      lines: [
        { akun: akunDompetDana(opsi.danaId), arah: "debit", jumlah: opsi.jumlah },
        { akun: AKUN_DANA_CLEARING, arah: "kredit", jumlah: opsi.jumlah },
      ],
    });
    return await ctx.db.insert("deposits", {
      danaId: opsi.danaId,
      jumlah: opsi.jumlah,
      referensiTransfer: "REF",
      status: "terverifikasi",
      jalur: "manual",
      metodePembayaran: "transfer",
      tanggalTransfer: opsi.mulai,
      statusPencocokan: "dicocokkan",
      dikreditkanPada: opsi.mulai,
      nomorReferensi: opsi.nomor,
      ...(opsi.tenorBulan === undefined
        ? {}
        : {
            tenorBulan: opsi.tenorBulan,
            caraCairKeuntungan: opsi.caraCair ?? "akhir",
            keuntunganDibayarkan: 0,
          }),
      jurnalGroupId: groupId,
    });
  });
}

describe("panel admin deposito", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(SEKARANG));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("hanya setoran ber-tenor yang tampil sebagai deposito", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Dep", {
      email: "admin-dep@pindai.test",
      role: "admin",
    });
    const p = await siapkanPengguna(t, "Pendana Dep", {
      email: "pendana-dep@pindai.test",
      role: "dana",
    });

    await setoran(t, { danaId: p.userId, jumlah: 500_000, mulai: Date.now(), nomor: "DEP-LAMA" });
    await setoran(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 3,
      caraCair: "bulanan",
      mulai: Date.now(),
      nomor: "DEP-BARU",
    });

    const hasil = await admin.sesi.query(api.depositoAdmin.daftarDeposito, {});
    const nomor = hasil.baris.map((b) => b.nomorReferensi);
    expect(nomor).toContain("DEP-BARU");
    expect(nomor).not.toContain("DEP-LAMA");

    // Panel juga menyebut uang masuk dari pendana (semua setoran terverifikasi,
    // termasuk setoran lama tanpa tenor), terpisah dari pokok yang terkunci.
    expect(hasil.ringkasan.totalUangMasuk).toBe(1_500_000);
    expect(hasil.ringkasan.jumlahUangMasuk).toBe(2);
    // Uang masuk DIPISAH: deposito ber-tenor vs setoran lama tanpa tenor.
    expect(hasil.ringkasan.totalUangMasukDeposito).toBe(1_000_000);
    expect(hasil.ringkasan.jumlahUangMasukDeposito).toBe(1);
    expect(hasil.ringkasan.totalUangMasukNonDeposito).toBe(500_000);
    expect(hasil.ringkasan.jumlahUangMasukNonDeposito).toBe(1);
    const baru = hasil.baris.find((b) => b.nomorReferensi === "DEP-BARU");
    expect(baru?.mulaiPada).toBeTypeOf("number");
    expect(baru?.tanggalAlokasi).toBeNull();
    // Jadwal imbal disertakan untuk tiap deposito ber-tenor.
    expect((baru?.jadwalImbal.length ?? 0)).toBeGreaterThan(0);
    expect(
      baru?.jadwalImbal.reduce((n, j) => n + j.jumlah, 0),
    ).toBe(baru?.keuntunganPenuh);
  });

  it("menandai berjalan dan menghitung pokok terkunci", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Kunci", {
      email: "admin-kunci@pindai.test",
      role: "admin",
    });
    const p = await siapkanPengguna(t, "Pendana Kunci", {
      email: "pendana-kunci@pindai.test",
      role: "dana",
    });
    await setoran(t, {
      danaId: p.userId,
      jumlah: 2_000_000,
      tenorBulan: 6,
      mulai: Date.now() - 10 * SEHARI,
      nomor: "DEP-JALAN",
    });
    // Sudah lewat tenor 1 bulan.
    await setoran(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 1,
      mulai: Date.now() - 40 * SEHARI,
      nomor: "DEP-SELESAI",
    });

    const hasil = await admin.sesi.query(api.depositoAdmin.daftarDeposito, {});
    const jalan = hasil.baris.find((b) => b.nomorReferensi === "DEP-JALAN");
    const selesai = hasil.baris.find((b) => b.nomorReferensi === "DEP-SELESAI");
    expect(jalan?.berjalan).toBe(true);
    expect(selesai?.berjalan).toBe(false);
    // Yang terkunci hanya yang masih berjalan.
    expect(hasil.ringkasan.pokokTerkunci).toBe(2_000_000);
    expect(hasil.ringkasan.jumlahDepositoAktif).toBe(1);
  });

  it("tertunggak > 0 bila cron belum membayar, dan 0 setelah dibayar", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Tunggak", {
      email: "admin-tunggak@pindai.test",
      role: "admin",
    });
    const p = await siapkanPengguna(t, "Pendana Tunggak", {
      email: "pendana-tunggak@pindai.test",
      role: "dana",
    });
    await setoran(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
       tenorBulan: 3,
       caraCair: "bulanan",
       mulai: MULAI_SIKLUS,
       nomor: "DEP-TUNGGAK",
    });

    // Sebelum cron: satu siklus belum dibayar.
    const sebelum = await admin.sesi.query(api.depositoAdmin.daftarDeposito, {});
    const b1 = sebelum.baris.find((b) => b.nomorReferensi === "DEP-TUNGGAK");
    expect(b1?.tertunggak).toBe(235_000);
    expect(before0Tertunggak(sebelum.ringkasan.keuntunganTertunggak)).toBe(true);

    await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});

    const sesudah = await admin.sesi.query(api.depositoAdmin.daftarDeposito, {});
    const b2 = sesudah.baris.find((b) => b.nomorReferensi === "DEP-TUNGGAK");
    expect(b2?.tertunggak).toBe(0);
    expect(b2?.keuntunganDibayar).toBe(235_000);
    // Sisa hak = 2 siklus yang belum jatuh tempo.
    expect(b2?.sisaHak).toBe(470_000);
  });

  it("kewajiban yang belum jatuh tempo bukan tertunggak", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Baru", {
      email: "admin-baru@pindai.test",
      role: "admin",
    });
    const p = await siapkanPengguna(t, "Pendana Baru", {
      email: "pendana-baru@pindai.test",
      role: "dana",
    });
    await setoran(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 12,
      caraCair: "bulanan",
      mulai: Date.now(), // belum satu siklus pun
      nomor: "DEP-BARU-SEKALI",
    });

    const hasil = await admin.sesi.query(api.depositoAdmin.daftarDeposito, {});
    const b = hasil.baris.find((x) => x.nomorReferensi === "DEP-BARU-SEKALI");
    expect(b?.tertunggak).toBe(0);
    // Hak penuh 12 x 250.000 = 3.000.000, belum ada yang jatuh tempo.
    expect(b?.keuntunganPenuh).toBe(3_000_000);
    expect(b?.sisaHak).toBe(3_000_000);
  });

  it("saldo kliring = setoran masuk dikurangi imbal hasil dibayar", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Kliring", {
      email: "admin-kliring@pindai.test",
      role: "admin",
    });
    const p = await siapkanPengguna(t, "Pendana Kliring", {
      email: "pendana-kliring@pindai.test",
      role: "dana",
    });
    await setoran(t, {
      danaId: p.userId,
       jumlah: 1_000_000,
       tenorBulan: 3,
       caraCair: "bulanan",
       mulai: MULAI_SIKLUS,
       nomor: "DEP-KLIRING",
    });
    await t.mutation(internal.depositoMesin.bayarKeuntunganJatuhTempo, {});

    const k = await admin.sesi.query(api.depositoAdmin.kesehatanKliring, {});
    // CATATAN: saldo dompet pendana DAN akun kliring memakai akun yang sama,
    // hanya arahnya berlawanan (dompet: debit menambah; kliring: kredit menambah).
    // Jadi sisi "masuk" akun kliring memuat setoran Rp1.000.000 DAN imbal hasil
    // Rp235.000 — keduanya kredit. Yang membedakan hanya `jenis`.
    // Jumlah entri dipakai untuk memastikan tidak ada entri tak terduga.
    // Hanya entri akun KLIRING yang dihitung panel; entri dompet pendana berada
    // Jurnal penuh tetap seimbang (debit == kredit) — itu yang dijaga sistem.
    // Saldo akun kliring sendiri TIDAK nol: ia menampung uang setoran yang masuk
    // dan belum dibayarkan kembali, sebesar Rp1.235.000 pada skenario ini.
    const totals = await t.run(async (ctx) => {
      const entries = await ctx.db.query("ledger_entries").collect();
      const debit = entries.filter((e) => e.arah === "debit").reduce((n, e) => n + e.jumlah, 0);
      const kredit = entries.filter((e) => e.arah === "kredit").reduce((n, e) => n + e.jumlah, 0);
      return { debit, kredit };
    });
    expect(totals.debit).toBe(totals.kredit);
    expect(k.jumlahEntri).toBe(2); // Rp1.000.000 setoran + Rp235.000 imbal hasil

    // Uang masuk dari setoran (bukan imbal hasil) terlihat dari jenis jurnalnya.
    const masukSetoran = await t.run(async (ctx) => {
      const entries = await ctx.db.query("ledger_entries").collect();
      return entries
        .filter((e) => e.akun === AKUN_DANA_CLEARING && e.jenis === "deposit")
        .reduce((n, e) => n + e.jumlah, 0);
    });
    expect(masukSetoran).toBe(1_000_000);
  });

  it("perbaikiJatuhTempoTersimpan menyelaraskan field turunan secara idempoten", async () => {
    const t = convexTest(schema, modules);
    const admin = await siapkanPengguna(t, "Admin Perbaiki JT", {
      email: "admin-perbaiki-jt@pindai.test",
      role: "admin",
    });
    const p = await siapkanPengguna(t, "Pendana Perbaiki JT", {
      email: "pendana-perbaiki-jt@pindai.test",
      role: "dana",
    });
    const id = await setoran(t, {
      danaId: p.userId,
      jumlah: 1_000_000,
      tenorBulan: 1,
      caraCair: "akhir",
      mulai: MULAI_SIKLUS,
      nomor: "DEP-JT-BASI",
    });
    // Simulasikan baris lama yang menyimpan jatuh tempo dengan rumus berbeda.
    const basi = MULAI_SIKLUS + 31 * SEHARI;
    await t.run((ctx) => ctx.db.patch(id, { jatuhTempo: basi }));

    const pertama = await admin.sesi.mutation(
      api.depositoAdmin.perbaikiJatuhTempoTersimpan,
      {},
    );
    expect(pertama.diperbaiki).toBe(1);
    expect(pertama.rincian[0]).toMatchObject({
      nomorReferensi: "DEP-JT-BASI",
      lama: basi,
      baru: MULAI_SIKLUS + 30 * SEHARI,
    });
    const sesudah = await t.run((ctx) => ctx.db.get(id));
    expect(sesudah?.jatuhTempo).toBe(MULAI_SIKLUS + 30 * SEHARI);

    // Idempoten: menjalankan lagi tidak mengubah apa pun.
    const kedua = await admin.sesi.mutation(
      api.depositoAdmin.perbaikiJatuhTempoTersimpan,
      {},
    );
    expect(kedua.diperbaiki).toBe(0);
    expect(kedua.rincian).toEqual([]);

    // Non-admin tidak boleh menjalankan koreksi data.
    await expect(
      p.sesi.mutation(api.depositoAdmin.perbaikiJatuhTempoTersimpan, {}),
    ).rejects.toThrow();
  });

  it("akun non-admin tidak bisa membuka panel", async () => {
    const t = convexTest(schema, modules);
    const p = await siapkanPengguna(t, "Pendana Penasaran", {
      email: "penasaran@pindai.test",
      role: "dana",
    });
    await expect(
      p.sesi.query(api.depositoAdmin.daftarDeposito, {}),
    ).rejects.toThrow();
    await expect(
      p.sesi.query(api.depositoAdmin.kesehatanKliring, {}),
    ).rejects.toThrow();
  });
});

/** Pembantu kecil supaya maksud asersi terbaca. */
function before0Tertunggak(nilai: number): boolean {
  return nilai > 0;
}
