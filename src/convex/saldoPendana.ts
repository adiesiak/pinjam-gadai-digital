import type { Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { akunTerkunciDeposito } from "./depositoMesin";
import { danaWalletBalance } from "./ledger";
import { kewajibanSiklusAktif } from "./siklusPendana";

export type RincianSaldoPendana = {
  /** Saldo ledger saat ini, sebelum reservasi apa pun. */
  saldo: number;
  /** Pokok + imbal siklus berjalan yang belum boleh ditarik. */
  terkunci: number;
  /**
   * Pokok yang ditahan DEPOSITO berjalan sampai jatuh tempo.
   *
   * Terpisah dari `terkunci` (siklus alokasi) karena sebabnya berbeda: yang ini
   * janji jangka waktu yang dibuat pendana saat menyetor, bukan siklus pinjaman.
   * Ikut mengurangi `bisaDitarik` supaya deposito benar-benar mengunci.
   */
  terkunciDeposito: number;
  /** Penarikan menunggu proses yang sudah memesan saldo. */
  tertahanPenarikan: number;
  /** Saldo yang boleh dipakai untuk alokasi atau penarikan baru. */
  bisaDitarik: number;
};

/**
 * Satu bacaan saldo untuk alokasi, penarikan, dan panel admin.
 *
 * Penarikan yang masih `menunggu_proses` adalah reservasi. Tanpa mengurangi
 * angka itu, pendana bisa mengajukan dua penarikan atau mengalokasikan dana
 * yang sudah dijanjikan keluar; admin lalu menemukan saldo tidak cukup saat
 * mencairkan. `kecualikanPenarikanId` dipakai saat admin memproses satu
 * penarikan: reservasi miliknya sendiri tidak boleh dihitung dua kali.
 */
export async function rincianSaldoPendana(
  ctx: QueryCtx,
  danaId: Id<"users">,
  opsi: { kecualikanPenarikanId?: Id<"withdrawals"> } = {},
): Promise<RincianSaldoPendana> {
  const saldo = await danaWalletBalance(ctx, danaId);
  const terkunci = await kewajibanSiklusAktif(ctx, danaId);
  // Pokok deposito yang masih berjalan juga ditahan. Tanpa ini, deposito hanya
  // label: pendana bisa menyetor 12 bulan lalu menarik pokoknya besok.
  const terkunciDeposito = await akunTerkunciDeposito(ctx, danaId);
  const rows = await ctx.db
    .query("withdrawals")
    .withIndex("by_dana", (q) => q.eq("danaId", danaId))
    .collect();
  const tertahanPenarikan = rows
    .filter(
      (row) =>
        row.status === "menunggu_proses" &&
        row._id !== opsi.kecualikanPenarikanId,
    )
    .reduce((total, row) => total + row.jumlah, 0);
  return {
    saldo,
    terkunci,
    terkunciDeposito,
    tertahanPenarikan,
    bisaDitarik: Math.max(
      0,
      saldo - terkunci - terkunciDeposito - tertahanPenarikan,
    ),
  };
}
