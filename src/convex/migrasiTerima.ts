/**
 * Penerima kiriman migrasi dari dashboard bot.
 *
 * KONTEKS: migrasi 13 pinjaman SUDAH dijalankan dari sisi situs pada 29 Nov
 * 2026. Endpoint ini tidak menggantikannya; ia ada supaya dashboard bot bisa
 * MEMVERIFIKASI bahwa data di kedua sisi memang cocok, dan supaya pengiriman
 * ulang tidak pernah membuat baris ganda.
 *
 * KARENA ITU IDEMPOTEN: kunci alaminya `nomorReferensi`. Pinjaman yang sudah
 * ada dilaporkan sebagai `ada` dan tidak disentuh. Mode `kering` tidak menulis
 * apa pun.
 *
 * Angka tidak dihitung ulang di sini. Pokok, kewajiban, tanggal cair, dan
 * tanggal jatuh tempo dipakai apa adanya dari pengirim, karena itu angka yang
 * sudah disepakati nasabah di bot. Menghitung ulang dengan tarif acuan situs
 * akan menghasilkan nilai mirip tapi tidak sama - dan yang tercatat harus angka
 * yang benar-benar ditagih.
 */
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { audit } from "./system";
import { pastikanAngsuran } from "./angsuranJadwal";

const HARI = 86_400_000;

const pinjamanValidator = v.object({
  ref: v.string(),
  nomor: v.string(),
  nama: v.string(),
  pokok: v.number(),
  kewajiban: v.number(),
  /** YYYY-MM-DD waktu WIB. */
  cair: v.string(),
  /** YYYY-MM-DD waktu WIB. */
  jatuhTempo: v.string(),
  status: v.union(v.literal("aktif"), v.literal("lunas")),
});

function waktu(wibTanggal: string): number {
  return Date.parse(`${wibTanggal}T00:00:00+07:00`);
}

function normalisasi(nomor: string): string {
  const digit = nomor.replace(/[^0-9]/g, "");
  if (digit.startsWith("62")) return digit;
  if (digit.startsWith("0")) return `62${digit.slice(1)}`;
  if (digit.startsWith("8")) return `62${digit}`;
  return digit;
}

/** Periksa saja: tidak menulis apa pun. */
export const _periksaKiriman = internalMutation({
  args: { pinjaman: v.array(pinjamanValidator) },
  handler: async (ctx, args) => {
    const users = await ctx.db.query("users").collect();
    const loans = await ctx.db.query("loans").collect();
    const nomorAda = new Set<string>();
    for (const u of users) {
      if (u.nomorWhatsApp !== undefined) nomorAda.add(normalisasi(u.nomorWhatsApp));
    }
    const refAda = new Set(loans.map((l) => l.nomorReferensi));

    const rincian = args.pinjaman.map((p) => {
      const nomor = normalisasi(p.nomor);
      const beda: string[] = [];
      const sudah = loans.find((l) => l.nomorReferensi === p.ref);
      if (sudah !== undefined) {
        if (sudah.pokokPinjaman !== p.pokok) {
          beda.push(`pokok situs ${sudah.pokokPinjaman} vs kiriman ${p.pokok}`);
        }
        const statusSitus = sudah.status === "lunas" ? "lunas" : "aktif";
        if (statusSitus !== p.status) {
          beda.push(`status situs ${statusSitus} vs kiriman ${p.status}`);
        }
      }
      return {
        ref: p.ref,
        userBaru: !nomorAda.has(nomor),
        pinjamanBaru: sudah === undefined,
        beda,
      };
    });

    const belumAda = rincian.filter((r) => r.pinjamanBaru);
    return {
      ok: true as const,
      mode: "kering" as const,
      penggunaBaru: rincian.filter((r) => r.userBaru).length,
      pinjamanBaru: belumAda.length,
      pinjamanSudahAda: rincian.length - belumAda.length,
      beda: rincian.filter((r) => r.beda.length > 0),
      rincian,
    };
  },
});

/** Tulis: hanya membuat yang belum ada. */
export const _terimaKiriman = internalMutation({
  args: { pinjaman: v.array(pinjamanValidator) },
  handler: async (ctx, args) => {
    const users = await ctx.db.query("users").collect();
    const loans = await ctx.db.query("loans").collect();
    const nomorAda = new Map<string, Id<"users">>();
    for (const u of users) {
      if (u.nomorWhatsApp !== undefined) nomorAda.set(normalisasi(u.nomorWhatsApp), u._id);
    }
    const refAda = new Set(loans.map((l) => l.nomorReferensi));

    const userDibuat: string[] = [];
    const pinjamanDibuat: string[] = [];
    const dilewati: string[] = [];
    let angsuranDibuat = 0;

    // Ejaan nama per nomor: ambil yang pertama agar konsisten.
    const namaPerNomor = new Map<string, string>();
    for (const p of args.pinjaman) {
      const n = normalisasi(p.nomor);
      if (!namaPerNomor.has(n)) namaPerNomor.set(n, p.nama);
    }

    for (const p of args.pinjaman) {
      if (refAda.has(p.ref)) {
        dilewati.push(`${p.ref}: sudah ada`);
        continue;
      }
      const nomor = normalisasi(p.nomor);
      if (nomor.length < 8) {
        dilewati.push(`${p.ref}: nomor tidak valid`);
        continue;
      }
      const cair = waktu(p.cair);
      const jatuhTempo = waktu(p.jatuhTempo);
      if (!Number.isFinite(cair) || !Number.isFinite(jatuhTempo)) {
        dilewati.push(`${p.ref}: tanggal tidak valid`);
        continue;
      }
      if (!Number.isSafeInteger(p.pokok) || p.pokok <= 0) {
        dilewati.push(`${p.ref}: pokok tidak valid`);
        continue;
      }
      if (!Number.isSafeInteger(p.kewajiban) || p.kewajiban < p.pokok) {
        dilewati.push(`${p.ref}: kewajiban tidak valid`);
        continue;
      }
      if (jatuhTempo <= cair) {
        dilewati.push(`${p.ref}: jatuh tempo sebelum cair`);
        continue;
      }

      let userId = nomorAda.get(nomor);
      if (userId === undefined) {
        const nama = namaPerNomor.get(nomor) ?? p.nama;
        userId = await ctx.db.insert("users", {
          name: nama,
          nomorWhatsApp: nomor,
          role: "peminjam",
        } as never);
        nomorAda.set(nomor, userId);
        userDibuat.push(`${nama} <${nomor}>`);
      }

      const tenorHari = Math.round((jatuhTempo - cair) / HARI);
      const bunga = p.kewajiban - p.pokok;

      const loanId = await ctx.db.insert("loans", {
        userId,
        nomorReferensi: p.ref,
        status: p.status === "lunas" ? "lunas" : "didanai",
        pokokPinjaman: p.pokok,
        tenorHari,
        namaLengkap: p.nama,
        nomorWhatsApp: nomor,
        tujuan: "Migrasi dari bot WhatsApp",
        namaBank: "-",
        nomorRekening: "-",
        didanaiPada: cair,
        pendanaNama: "Pendana PINDAI",
      } as never);
      refAda.add(p.ref);

      await pastikanAngsuran(ctx, (await ctx.db.get(loanId)) as never);
      const baris = await ctx.db
        .query("angsuran")
        .withIndex("by_loan", (q) => q.eq("loanId", loanId))
        .collect();
      for (const a of baris) {
        await ctx.db.patch(a._id, {
          pokok: a.nomor === 1 ? p.pokok : a.pokok,
          bunga: a.nomor === 1 ? bunga : a.bunga,
          total: a.nomor === 1 ? p.kewajiban : a.total,
          jatuhTempoPada: a.nomor === 1 ? jatuhTempo : a.jatuhTempoPada,
          ...(p.status === "lunas" ? { status: "lunas" as const } : {}),
        });
        angsuranDibuat += 1;
      }
      pinjamanDibuat.push(`${p.ref} (${p.status}, tenor ${tenorHari}h)`);
    }

    await audit(
      ctx,
      undefined,
      "migrasi-dashboard",
      "migrasi_kirim_diterima",
      "loans",
      `Kiriman migrasi dari dashboard bot: ${pinjamanDibuat.length} pinjaman dibuat, ${userDibuat.length} user baru, ${dilewati.length} dilewati.`,
    );

    return {
      ok: true as const,
      mode: "tulis" as const,
      penggunaBaru: userDibuat.length,
      pinjamanBaru: pinjamanDibuat.length,
      pinjamanDilewati: dilewati.length,
      angsuranDibuat,
      userDibuat,
      pinjamanDibuat,
      dilewati,
    };
  },
});
