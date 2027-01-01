import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdminSession } from "./adminAuthz";
import {
  dendaAngsuran,
  hariTerlambatAngsuran,
  sisaHariAngsuran,
} from "../lib/angsuran";
import { LATE_FEE_POLICY, persenDendaHari } from "../lib/loan";
import type { Rupiah } from "../lib/money";
import { tarifDendaBerlaku } from "./system";

/**
 * ===========================================================================
 * SKOR KREDIT, RINCIAN DENDA, SIMULASI PELUNASAN
 * ===========================================================================
 * Semua angka dihitung SERVER dari data pinjaman yang tercatat, memakai rumus
 * denda yang SAMA dengan penagihan (`lib/loan.ts`). Aplikasi tidak menghitung
 * ulang: kalau layar dan tagihan berbeda, yang dipercaya nasabah adalah
 * tagihannya, dan selisih itu menjadi sengketa.
 */

const DAY_MS = 86_400_000;

/** Pinjaman + seluruh angsurannya; hanya boleh dibuka pemilik atau admin. */
async function pinjamanMilik(ctx: QueryCtx, loanId: Id<"loans">) {
  const userId = await getAuthUserId(ctx);
  if (userId === null) throw new Error("Harus masuk terlebih dahulu.");
  const loan = await ctx.db.get(loanId);
  if (loan === null) throw new Error("Pinjaman tidak ditemukan.");
  if (loan.userId !== userId) await requireAdminSession(ctx);
  const angsuran = await ctx.db
    .query("angsuran")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .collect();
  angsuran.sort((a, b) => a.nomor - b.nomor);
  return { userId, loan, angsuran };
}

/** Beban tagihan satu angsuran: total dikurangi yang sudah dibayar sebagian. */
function sisaTagihan(a: Doc<"angsuran">): number {
  return Math.max(0, a.total - (a.dibayarSebagian ?? 0));
}

/**
 * #P1 — SKOR KREDIT NASABAH.
 *
 * Skor dihitung dari perilaku pembayaran pada pinjaman PINDAI sendiri, bukan
 * dari data pihak ketiga. Tujuannya dua: memberi nasabah umpan balik yang
 * jelas, dan memberi pendana sinyal yang bisa dipertanggungjawabkan.
 *
 * Skala 0–100 dengan dasar 60:
 *  + pinjaman lunas tepat waktu  : +8 per pinjaman (maks +24)
 *  + tidak punya tunggakan       : +8
 *  − angsuran terlambat          : −6 per angsuran (maks −30)
 *  − sedang menunggak hari ini   : −10
 *  − rata-rata hari terlambat    : −1 per hari (maks −20)
 */
export const skorSaya = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;

    const loans = await ctx.db
      .query("loans")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const angsuran: Doc<"angsuran">[] = [];
    for (const loan of loans) {
      const rows = await ctx.db
        .query("angsuran")
        .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
        .collect();
      angsuran.push(...rows);
    }

    const sekarang = Date.now();
    let lunasTepat = 0;
    let lunasTelat = 0;
    let sedangTerlambat = 0;
    let totalHariTerlambat = 0;
    let jumlahTerlambat = 0;

    for (const a of angsuran) {
      if (a.status === "lunas" || a.status === "menunggu_verifikasi") {
        // Dibayar: telat atau tidak, dilihat dari tanggal bayar.
        const bayar = a.dibayarPada ?? a.jatuhTempoPada;
        const hari = hariTerlambatAngsuran(a.jatuhTempoPada, bayar);
        if (hari > 0) {
          lunasTelat += 1;
          totalHariTerlambat += hari;
          jumlahTerlambat += 1;
        } else {
          lunasTepat += 1;
        }
      } else {
        const hari = hariTerlambatAngsuran(a.jatuhTempoPada, sekarang);
        if (hari > 0) {
          sedangTerlambat += 1;
          totalHariTerlambat += hari;
          jumlahTerlambat += 1;
        }
      }
    }

    // Pinjaman yang seluruh angsurannya sudah dibayar dianggap lunas.
    const pinjamanLunas = loans.filter((loan) => {
      const rows = angsuran.filter((a) => a.loanId === loan._id);
      return rows.length > 0 && rows.every((a) => a.status === "lunas");
    }).length;

    const rataHariTerlambat = jumlahTerlambat === 0 ? 0 : totalHariTerlambat / jumlahTerlambat;

    let skor = 60;
    skor += Math.min(24, lunasTepat === 0 ? 0 : Math.min(pinjamanLunas, 3) * 8);
    if (sedangTerlambat === 0) skor += 8;
    skor -= Math.min(30, lunasTelat * 6);
    if (sedangTerlambat > 0) skor -= 10;
    skor -= Math.min(20, Math.round(rataHariTerlambat));
    skor = Math.max(0, Math.min(100, skor));

    const faktor: { label: string; dampak: "positif" | "negatif" | "netral"; detail: string }[] = [];
    if (pinjamanLunas > 0) {
      faktor.push({
        label: "Pinjaman lunas",
        dampak: "positif",
        detail: `${pinjamanLunas} pinjaman sudah lunas.`,
      });
    }
    if (lunasTepat > 0) {
      faktor.push({
        label: "Bayar tepat waktu",
        dampak: "positif",
        detail: `${lunasTepat} angsuran dibayar tanpa terlambat.`,
      });
    }
    if (lunasTelat > 0) {
      faktor.push({
        label: "Pernah terlambat",
        dampak: "negatif",
        detail: `${lunasTelat} angsuran dibayar setelah jatuh tempo.`,
      });
    }
    if (sedangTerlambat > 0) {
      faktor.push({
        label: "Sedang menunggak",
        dampak: "negatif",
        detail: `${sedangTerlambat} angsuran belum dibayar dan sudah lewat jatuh tempo.`,
      });
    }
    if (faktor.length === 0) {
      faktor.push({
        label: "Belum ada riwayat",
        dampak: "netral",
        detail: "Skor akan terbentuk setelah pinjaman pertama berjalan.",
      });
    }

    const { label, band } =
      skor >= 80
        ? { label: "Sangat baik", band: "A" }
        : skor >= 65
          ? { label: "Baik", band: "B" }
          : skor >= 50
            ? { label: "Cukup", band: "C" }
            : skor >= 35
              ? { label: "Kurang", band: "D" }
              : { label: "Buruk", band: "E" };

    return {
      skor,
      band,
      label,
      faktor,
      ringkasan: {
        jumlahPinjaman: loans.length,
        pinjamanLunas,
        totalAngsuran: angsuran.length,
        angsuranTepatWaktu: lunasTepat,
        angsuranTerlambat: lunasTelat,
        angsuranMenunggak: sedangTerlambat,
        rataHariTerlambat: Math.round(rataHariTerlambat * 10) / 10,
      },
      catatan:
        "Skor ini dihitung PINDAI dari riwayat pembayaran Anda di PINDAI. " +
        "Bukan skor BI Checking/SLIK OJK dan tidak dibagikan ke lembaga lain.",
    };
  },
});

/**
 * #P4 — RINCIAN DENDA TRANSPARAN.
 *
 * Menampilkan rumus yang BENAR-BENAR dipakai penagihan: tarif bertingkat
 * (normal sampai hari ke-7, lalu naik), dasar perhitungan (pokok angsuran,
 * bukan pokok pinjaman), dan batas maksimum 100%. Sengketa denda hampir selalu
 * berawal dari nasabah yang tidak tahu cara hitungnya.
 */
export const rincianDenda = query({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const { angsuran } = await pinjamanMilik(ctx, loanId);
    const sekarang = Date.now();
    // Tarif denda mengikuti Pengaturan Sistem, bukan konstanta kode: admin bisa
    // mengubahnya, dan layar ini harus menampilkan tarif yang BENAR-BENAR ditagih.
    const tarif = await tarifDendaBerlaku(ctx);

    const baris = [];
    let totalDenda = 0;
    for (const a of angsuran) {
      if (a.status === "lunas") continue;
      const hari = hariTerlambatAngsuran(a.jatuhTempoPada, sekarang);
      if (hari <= 0) continue;
      const dasar = sisaTagihan(a);
      const persen = persenDendaHari(hari, tarif);
      const denda = dendaAngsuran(dasar as Rupiah, a.jatuhTempoPada, sekarang, tarif);
      totalDenda += denda;
      baris.push({
        nomor: a.nomor,
        jatuhTempoPada: a.jatuhTempoPada,
        hariTerlambat: hari,
        dasar: dasar,
        persenDenda: Math.round(persen * 10) / 10,
        denda,
        batasDenda: dasar,
      });
    }

    return {
      kebijakan: {
        tarifNormal: tarif,
        hariTarifNormal: LATE_FEE_POLICY.hariTarifNormal,
        tarifSetelah: LATE_FEE_POLICY.percentPerDaySetelah,
        batasPersen: LATE_FEE_POLICY.maxPercent,
        dasarPerhitungan: "pokok angsuran yang terlambat (bukan pokok pinjaman penuh)",
      },
      penjelasan: [
        `Denda ${tarif}% per hari untuk ${LATE_FEE_POLICY.hariTarifNormal} hari pertama.`,
        `Hari ke-${LATE_FEE_POLICY.hariTarifNormal + 1} sampai ke-21: ${LATE_FEE_POLICY.percentPerDaySetelah}% per hari; setelah hari ke-21 tetap ${LATE_FEE_POLICY.percentPerDaySetelah}% per hari.`,
        `Dihitung dari pokok angsuran yang terlambat, bukan seluruh pinjaman.`,
        `Denda berhenti bertambah saat mencapai ${LATE_FEE_POLICY.maxPercent}% dari pokok angsuran itu.`,
        "Denda tidak menambah pokok pinjaman dan tidak berbunga.",
      ],
      totalDenda,
      baris,
    };
  },
});

/**
 * #P3 — SIMULASI PELUNASAN DIPERCEPAT.
 *
 * Menjawab satu pertanyaan: "kalau saya lunasi sekarang, berapa persisnya?"
 * Yang ditampilkan hanya kewajiban yang TERCATAT (sisa angsuran + denda
 * berjalan). PINDAI belum menerapkan diskon bunga untuk pelunasan dipercepat,
 * dan aplikasi tidak boleh mengarang penghematan yang tidak ada.
 */
export const simulasiPelunasan = query({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const { angsuran } = await pinjamanMilik(ctx, loanId);
    const sekarang = Date.now();
    const tarif = await tarifDendaBerlaku(ctx);

    let sisaPokok = 0;
    let sisaBunga = 0;
    let sisaBiayaAdmin = 0;
    let sisaTotal = 0;
    let dendaSekarang = 0;
    let angsuranTersisa = 0;

    for (const a of angsuran) {
      if (a.status === "lunas") continue;
      const bagian = sisaTagihan(a);
      if (bagian <= 0) continue;
      const proporsi = bagian / Math.max(1, a.total);
      sisaPokok += Math.round(a.pokok * proporsi);
      sisaBunga += Math.round(a.bunga * proporsi);
      sisaBiayaAdmin += Math.round(a.biayaAdmin * proporsi);
      sisaTotal += bagian;
      dendaSekarang += dendaAngsuran(bagian as Rupiah, a.jatuhTempoPada, sekarang, tarif);
      angsuranTersisa += 1;
    }

    // Proyeksi: berapa denda bertambah bila menunggu beberapa hari.
    const proyeksi = [3, 7, 14].map((hari) => {
      const nanti = sekarang + hari * DAY_MS;
      let denda = 0;
      for (const a of angsuran) {
        if (a.status === "lunas") continue;
        const bagian = sisaTagihan(a);
        if (bagian <= 0) continue;
        denda += dendaAngsuran(bagian as Rupiah, a.jatuhTempoPada, nanti, tarif);
      }
      return { hari, denda, total: sisaTotal + denda };
    });

    const angsuranTerdekat = angsuran
      .filter((a) => a.status !== "lunas")
      .sort((a, b) => a.jatuhTempoPada - b.jatuhTempoPada)[0];

    return {
      angsuranTersisa,
      sisaPokok,
      sisaBunga,
      sisaBiayaAdmin,
      sisaTotal,
      dendaSekarang,
      totalJikaLunasSekarang: sisaTotal + dendaSekarang,
      proyeksi,
      jatuhTempoTerdekat:
        angsuranTerdekat === undefined
          ? null
          : {
              nomor: angsuranTerdekat.nomor,
              jatuhTempoPada: angsuranTerdekat.jatuhTempoPada,
              sisaHari: sisaHariAngsuran(angsuranTerdekat.jatuhTempoPada, sekarang),
              tagihan: sisaTagihan(angsuranTerdekat),
            },
      catatan:
        "Angka ini adalah kewajiban yang tercatat: sisa pokok, bunga, biaya admin, " +
        "dan denda berjalan. PINDAI belum menerapkan diskon bunga untuk pelunasan " +
        "dipercepat, jadi tidak ada potongan yang ditampilkan.",
    };
  },
});
