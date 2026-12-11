/**
 * Validasi alasan penolakan yang dipakai bersama seluruh mutation admin.
 *
 * Kenapa dipisah: sebelumnya tiap mutation memutuskan sendiri, sehingga
 * `rejectLoan`/`rejectPawn`/`putuskanRestrukturisasi`/`verifikasiBuktiAngsuran`
 * menerima alasan KOSONG. Klien sudah menolak di layar, tetapi panggilan API
 * langsung (atau aplikasi versi lama) tetap bisa menolak tanpa memberi tahu
 * nasabah alasannya. Validasi klien itu kenyamanan; validasi server ini yang
 * mengikat.
 */

/** Panjang minimal alasan penolakan, dalam karakter setelah trim. */
export const MIN_ALASAN_PENOLAKAN = 5;

/** Panjang maksimal alasan penolakan agar kolom audit tidak membengkak. */
export const MAKS_ALASAN_PENOLAKAN = 500;

/**
 * Rapikan dan periksa alasan penolakan.
 *
 * @param mentah nilai dari argumen mutation (boleh undefined)
 * @param konteks nama tindakan untuk pesan galat, mis. "Penolakan pinjaman"
 * @returns alasan yang sudah di-trim
 * @throws Error bila kosong atau terlalu pendek/panjang
 */
export function wajibAlasanPenolakan(
  mentah: string | undefined,
  konteks: string,
): string {
  const bersih = (mentah ?? "").trim();
  if (bersih.length < MIN_ALASAN_PENOLAKAN) {
    throw new Error(
      `${konteks} wajib disertai alasan minimal ${MIN_ALASAN_PENOLAKAN} karakter.`,
    );
  }
  if (bersih.length > MAKS_ALASAN_PENOLAKAN) {
    throw new Error(
      `Alasan ${konteks.toLowerCase()} maksimal ${MAKS_ALASAN_PENOLAKAN} karakter.`,
    );
  }
  return bersih;
}

/**
 * Versi opsional: alasan boleh kosong, tetapi bila diisi harus memenuhi
 * panjang. Dipakai untuk tindakan yang tidak selalu butuh alasan.
 */
export function opsionalAlasan(
  mentah: string | undefined,
  konteks: string,
): string | undefined {
  const bersih = (mentah ?? "").trim();
  if (bersih === "") return undefined;
  if (bersih.length > MAKS_ALASAN_PENOLAKAN) {
    throw new Error(
      `Alasan ${konteks.toLowerCase()} maksimal ${MAKS_ALASAN_PENOLAKAN} karakter.`,
    );
  }
  return bersih;
}