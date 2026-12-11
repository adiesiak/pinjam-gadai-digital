/**
 * Matriks tarif harian untuk KLIEN — satu sumber, tidak disalin.
 *
 * Sebelum ini angka matriks hidup di DUA tempat: `lib/loan.ts` (server) dan
 * `pricing/MatriksHarian.kt` (Android). Kode Android sendiri menyebutnya
 * "salinan aturan server". Risikonya nyata: kalau salah satu diubah tanpa yang
 * lain, pratinjau di aplikasi bisa lebih murah daripada kontrak server —
 * nasabah melihat satu angka lalu ditagih angka lain.
 *
 * Fungsi ini mengubah matriks milik server menjadi bentuk yang bisa dikirim
 * lewat `system:getKetentuanBiaya`, sehingga aplikasi (dan web) memakai angka
 * yang SAMA tanpa menyimpan salinannya.
 */

import { MATRIKS_HARIAN, PENAMBAHAN_BUNGA_HARIAN_PERSEN } from "./loan";

/** Satu tenor dalam satu tier: tarif DASAR dan tarif FINAL. */
export type TarifHarianTier = {
  readonly tenor: number;
  /** Tarif dasar sebelum penambahan 2 poin. */
  readonly dasarPersen: number;
  /** Tarif yang benar-benar dipakai nasabah (dasar + penambahan). */
  readonly finalPersen: number;
};

/** Satu pita nominal beserta tarifnya. */
export type BarisMatriksHarian = {
  readonly minPokok: number;
  readonly maksPokok: number;
  readonly tenorDefault: number;
  readonly tarif: readonly TarifHarianTier[];
};

/**
 * Matriks harian lengkap, siap dikirim ke klien.
 *
 * Bidang `maksPokok` untuk tier teratas memakai `LOAN_LIMITS.maxPokokPlafon`
 * yang bisa berbeda per konfigurasi; nilainya dikirim apa adanya supaya klien
 * tidak perlu menebak batas atasnya.
 */
export function matriksHarianUntukKlien(): readonly BarisMatriksHarian[] {
  return MATRIKS_HARIAN.map((baris) => ({
    minPokok: baris.minPokok,
    maksPokok: baris.maksPokok,
    tenorDefault: baris.tenorDefault,
    tarif: baris.tarif.map((t) => ({
      tenor: t.tenor,
      dasarPersen: t.persenBunga,
      finalPersen: t.persenBunga + PENAMBAHAN_BUNGA_HARIAN_PERSEN,
    })),
  }));
}
