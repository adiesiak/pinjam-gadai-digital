/**
 * Validasi & status kampanye promosi notifikasi (murni).
 * Run: bun src/lib/promosiNotifikasi.test.ts
 */
import {
  AUDIENS_KAMPANYE,
  TAUTAN_KAMPANYE,
  statusKampanye,
  validasiKampanye,
} from "./promosiNotifikasi";

let lulus = 0;
let gagal = 0;
function cek(syarat: boolean, label: string): void {
  if (syarat) lulus += 1;
  else {
    gagal += 1;
    console.error(`GAGAL ${label}`);
  }
}

const dasar = {
  judul: "Promo akhir bulan",
  isi: "Bunga lebih ringan untuk pengajuan minggu ini.",
  tautan: "/promo",
  audiens: "semua",
  prioritas: 3,
  mulaiPada: 1_800_000_000_000,
  berakhirPada: 1_800_000_000_000 + 86_400_000,
};

// Valid dasar + normalisasi trim.
{
  const hasil = validasiKampanye({ ...dasar, judul: "  Promo akhir bulan  " });
  cek(hasil.ok === true, "isian dasar valid");
  if (hasil.ok) cek(hasil.nilai.judul === "Promo akhir bulan", "judul di-trim");
}

// Judul terlalu pendek / panjang, isi terlalu pendek.
cek(!validasiKampanye({ ...dasar, judul: "ab" }).ok, "judul < 3 ditolak");
cek(!validasiKampanye({ ...dasar, judul: "x".repeat(61) }).ok, "judul > 60 ditolak");
cek(!validasiKampanye({ ...dasar, isi: "abc" }).ok, "isi < 5 ditolak");

// Audiens, prioritas, tautan harus dari daftar.
cek(!validasiKampanye({ ...dasar, audiens: "entah" }).ok, "audiens asing ditolak");
cek(!validasiKampanye({ ...dasar, prioritas: 0 }).ok, "prioritas 0 ditolak");
cek(!validasiKampanye({ ...dasar, prioritas: 6 }).ok, "prioritas 6 ditolak");
cek(!validasiKampanye({ ...dasar, prioritas: 2.5 }).ok, "prioritas pecahan ditolak");
cek(!validasiKampanye({ ...dasar, tautan: "https://contoh.test" }).ok, "tautan eksternal ditolak");
cek(!validasiKampanye({ ...dasar, tautan: "//jahat.test" }).ok, "tautan protocol-relative ditolak");
for (const t of TAUTAN_KAMPANYE) {
  cek(validasiKampanye({ ...dasar, tautan: t.nilai }).ok === true, `tautan ${t.nilai} valid`);
}
for (const a of AUDIENS_KAMPANYE) {
  cek(validasiKampanye({ ...dasar, audiens: a }).ok === true, `audiens ${a} valid`);
}

// Jadwal.
cek(!validasiKampanye({ ...dasar, berakhirPada: dasar.mulaiPada }).ok, "berakhir == mulai ditolak");
cek(!validasiKampanye({ ...dasar, berakhirPada: dasar.mulaiPada - 1 }).ok, "berakhir < mulai ditolak");
cek(
  !validasiKampanye({ ...dasar, berakhirPada: dasar.mulaiPada + 90 * 86_400_000 + 1 }).ok,
  "durasi > 90 hari ditolak",
);
cek(validasiKampanye({ ...dasar, berakhirPada: dasar.mulaiPada + 90 * 86_400_000 }).ok, "durasi 90 hari valid");

// Status kampanye.
const sekarang = 1_800_000_000_000 + 10_000;
cek(statusKampanye({ aktif: false, mulaiPada: sekarang - 1, berakhirPada: sekarang + 1 }, sekarang) === "nonaktif", "nonaktif");
cek(statusKampanye({ aktif: true, mulaiPada: sekarang + 1, berakhirPada: sekarang + 100 }, sekarang) === "terjadwal", "terjadwal");
cek(statusKampanye({ aktif: true, mulaiPada: sekarang - 100, berakhirPada: sekarang + 100 }, sekarang) === "berjalan", "berjalan");
cek(statusKampanye({ aktif: true, mulaiPada: sekarang - 100, berakhirPada: sekarang - 1 }, sekarang) === "selesai", "selesai");

console.log(`promosiNotifikasi: ${lulus} lulus, ${gagal} gagal`);
if (gagal > 0) process.exit(1);
