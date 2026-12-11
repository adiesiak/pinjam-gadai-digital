/**
 * Pembayaran SEBAGIAN pinjaman harian.
 *
 * MASALAH YANG DISELESAIKAN: sebelumnya PINDAI hanya mengenal pelunasan penuh
 * (`pelunasan_total`) dan perpanjangan bunga (`bunga_saja`). Nasabah yang
 * menyetor sebagian - mis. Rp 1.000.000 dari kewajiban Rp 2.000.000 - tidak
 * punya jalur pencatatan sama sekali. Akibatnya uang sudah masuk tetapi situs
 * tetap menagih penuh, dan denda terus berjalan dari pokok penuh.
 *
 * DESAIN:
 *  - Angsuran TETAP satu baris dan tetap `belum_dibayar`; yang bertambah adalah
 *    `angsuran.dibayarSebagian`. Dengan begitu jadwal tidak dipecah dan
 *    pelunasan penuh tetap bisa dipakai untuk menutup sisanya.
 *  - `sisaTagihan` menjadi `total - dibayarSebagian`, dan denda dihitung dari
 *    porsi pokok yang belum tertutup (`convex/angsuran.ts`).
 *  - Jurnal: kas masuk (debit `platform:CASH`) dan piutang pinjaman berkurang
 *    (kredit `pinjaman:<loanId>`) sebesar nominal yang dibayar. Denda yang
 *    sudah berjalan TIDAK dilunasi lewat jalur ini; ia tetap dihitung dinamis
 *    sampai pelunasan penuh.
 *
 * IDEMPOTENSI: kunci dari pemanggil disimpan lewat `idempotencyKeys`, sama
 * seperti jalur pembayaran lain, supaya kiriman ulang tidak mencatat dua kali.
 */
import { v } from "convex/values";
import { internalMutation, mutation } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { ambilHasilIdempoten, simpanHasilIdempoten } from "./idempotensi";
import { appendJournal } from "./ledger";
import { audit } from "./system";
import { formatRupiah } from "../lib/money";
import { requireAdminRole } from "./adminAuthz";

type HasilSebagian = {
  ok: true;
  nomorReferensi: string;
  jalur: "harian";
  dibayar: number;
  sisaSetelah: number;
};

const argsSebagian = {
  nomorReferensi: v.string(),
  /** Kunci idempotensi; satu kunci = satu pembayaran. */
  referensi: v.string(),
  jumlah: v.number(),
  tanggal: v.optional(v.number()),
  catatan: v.optional(v.string()),
};

async function inti(
  ctx: Parameters<typeof appendJournal>[0],
  args: {
    nomorReferensi: string;
    referensi: string;
    jumlah: number;
    tanggal?: number;
    catatan?: string;
  },
): Promise<HasilSebagian & { ulangan?: true }> {
  const nomorReferensi = args.nomorReferensi.trim();
  if (nomorReferensi === "") throw new Error("Nomor referensi wajib diisi.");

  const referensi = args.referensi.trim();
  if (referensi.length < 4 || referensi.length > 128) {
    throw new Error("Kunci idempotensi wajib 4-128 karakter.");
  }
  if (!Number.isSafeInteger(args.jumlah) || args.jumlah <= 0) {
    throw new Error("Jumlah pembayaran wajib rupiah bulat positif.");
  }

  const loan = await ctx.db
    .query("loans")
    .filter((q) => q.eq(q.field("nomorReferensi"), nomorReferensi))
    .first();
  if (loan === null) {
    throw new Error(`Pinjaman ${nomorReferensi} tidak ditemukan.`);
  }
  if (loan.status !== "didanai") {
    throw new Error(
      `Pinjaman ${nomorReferensi} berstatus ${loan.status}; pembayaran sebagian hanya untuk pinjaman yang sedang berjalan.`,
    );
  }
  if (loan.tenorBulan !== undefined) {
    throw new Error(
      "Pinjaman bulanan dibayar per angsuran. Gunakan pencatatan angsuran, bukan pembayaran sebagian.",
    );
  }

  const hasilLama = await ambilHasilIdempoten<HasilSebagian>(
    ctx,
    loan.userId,
    referensi,
    "bot.pembayaran_sebagian",
  );
  if (hasilLama !== null) {
    return { ...hasilLama, ulangan: true as const };
  }

  const baris = await ctx.db
    .query("angsuran")
    .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
    .collect();
  const belum = baris.filter((r) => r.status !== "lunas");
  if (belum.length === 0) {
    throw new Error("Pinjaman ini tidak punya tagihan yang belum lunas.");
  }
  if (belum.length > 1) {
    throw new Error(
      "Pinjaman ini punya lebih dari satu tagihan terbuka; pembayaran sebagian hanya untuk pinjaman harian satu tagihan.",
    );
  }
  const tagihan = belum[0]!;
  const sudah = tagihan.dibayarSebagian ?? 0;
  const sisa = Math.max(0, tagihan.total - sudah);
  if (sisa <= 0) {
    throw new Error("Tagihan ini sudah tertutup penuh; catat pelunasan.");
  }
  if (args.jumlah > sisa) {
    throw new Error(
      `Jumlah ${formatRupiah(args.jumlah)} melebihi sisa tagihan ${formatRupiah(sisa)}. Catat pelunasan penuh untuk sisanya.`,
    );
  }
  if (args.jumlah === sisa) {
    throw new Error(
      `Jumlah ${formatRupiah(args.jumlah)} sama dengan sisa tagihan. Gunakan pelunasan penuh (/bot/pembayaran) supaya pinjaman ditutup dan hak pendana diselesaikan.`,
    );
  }

  const admin = await ctx.db
    .query("users")
    .filter((q) => q.eq(q.field("role"), "admin"))
    .first();
  if (admin === null) {
    throw new Error("Tidak ada akun admin untuk mencatat pembayaran ini.");
  }
  const adminLabel = admin.email ?? admin.name ?? "admin";
  const tanggal = args.tanggal ?? Date.now();

  await appendJournal(ctx, {
    jenis: "repayment",
    skema: "pinjaman",
    eventType: "LOAN_REPAYMENT",
    keterangan:
      `Pembayaran sebagian ${loan.nomorReferensi}: ${formatRupiah(args.jumlah)} ` +
      `(sisa ${formatRupiah(sisa)} -> ${formatRupiah(sisa - args.jumlah)})` +
      `${args.catatan === undefined || args.catatan.trim() === "" ? "" : `; ${args.catatan.trim()}`}`,
    aktor: admin._id,
    lines: [
      { akun: "platform:CASH", arah: "debit", jumlah: args.jumlah },
      {
        akun: `pinjaman:${loan._id}`,
        arah: "kredit",
        jumlah: args.jumlah,
      },
    ],
  });

  await ctx.db.patch(tagihan._id, { dibayarSebagian: sudah + args.jumlah });

  await audit(
    ctx,
    admin._id,
    adminLabel,
    "pembayaran_sebagian_dicatat",
    loan.nomorReferensi,
    `Pembayaran sebagian ${formatRupiah(args.jumlah)} pada ${new Date(
      tanggal,
    ).toISOString()}; sisa tagihan menjadi ${formatRupiah(sisa - args.jumlah)}.`,
  );

  const hasil: HasilSebagian = {
    ok: true,
    nomorReferensi,
    jalur: "harian",
    dibayar: args.jumlah,
    sisaSetelah: sisa - args.jumlah,
  };
  await simpanHasilIdempoten(
    ctx,
    loan.userId,
    referensi,
    "bot.pembayaran_sebagian",
    hasil,
  );
  return hasil;
}

/** Jalur bot: dipanggil dari HTTP action `/bot/pembayaran-sebagian`. */
export const _catatPembayaranSebagianDariBot = internalMutation({
  args: argsSebagian,
  handler: async (ctx, args) => inti(ctx, args),
});

/**
 * Jalur panel admin. Memakai fungsi inti yang sama supaya angka bot dan panel
 * tidak pernah berbeda.
 */
export const catatPembayaranSebagian = mutation({
  args: argsSebagian,
  handler: async (ctx, args) => {
    // Mencatat pelunasan adalah kewenangan PETUGAS: angka ini langsung
    // mengurangi kewajiban nasabah dan menulis jurnal. Membiarkannya tanpa
    // otorisasi berarti siapa pun yang menyebut nomor referensi bisa
    // menandai tagihan orang lain sebagai dibayar.
    await requireAdminRole(ctx);
    return inti(ctx, args);
  },
});
