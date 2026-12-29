/**
 * Penyamaran rincian kuitansi untuk verifikasi PUBLIK.
 *
 * Kenapa ada: kuitansi PPOB menyimpan nomor tujuan dan nomor seri/token
 * (listrik, voucher, dsb). Halaman publik `/kuitansi/<nomor>` dapat dibuka
 * tanpa sesi dan nomor kuitansi berurutan, jadi menampilkan nilai mentah di
 * sana sama dengan membagikan token yang bisa ditukarkan. Nomor tujuan dan
 * nomor seri hanya boleh dibuka lewat jalur berautentikasi (aplikasi, dengan
 * verifikasi 4 digit terakhir nomor tujuan).
 *
 * Fungsi di sini MURNI supaya bisa diuji tanpa Convex.
 */

/** Label rincian yang nilainya tidak boleh tampil utuh di halaman publik. */
const LABEL_SENSITIF: readonly RegExp[] = [
  /nomor\s*seri/i,
  /no\.?\s*seri/i,
  /\btoken\b/i,
  /nomor\s*tujuan/i,
  /no\.?\s*tujuan/i,
  /nomor\s*pelanggan/i,
  /no\.?\s*pelanggan/i,
  /id\s*pelanggan/i,
  /nomor\s*meter/i,
  /no\.?\s*meter/i,
  /nomor\s*hp/i,
  /nomor\s*rekening/i,
  /referensi\s*mutasi/i,
];

/** Apakah label rincian termasuk yang harus disamarkan di halaman publik? */
export function labelSensitifKuitansi(label: string): boolean {
  return LABEL_SENSITIF.some((pola) => pola.test(label));
}

/**
 * Samarkan satu nilai: hanya 4 karakter terakhir yang terlihat, didahului
 * tanda bintang tetap. Teks pendek (<= 4 karakter) disamarkan seluruhnya agar
 * tidak justru membuka nilai utuh.
 */
export function samarkanNilaiKuitansi(nilai: string): string {
  const teks = nilai.trim();
  if (teks === "") return "";
  if (teks.length <= 4) return "****";
  return "****" + teks.slice(-4);
}

/** Salinan rincian dengan nilai sensitif disamarkan (label tetap). */
export function samarkanRincianKuitansi(
  rincian: ReadonlyArray<{ label: string; nilai: string }>,
): Array<{ label: string; nilai: string }> {
  return rincian.map((baris) =>
    labelSensitifKuitansi(baris.label)
      ? { label: baris.label, nilai: samarkanNilaiKuitansi(baris.nilai) }
      : { label: baris.label, nilai: baris.nilai },
  );
}
