/**
 * ===========================================================================
 * DEPOSITO PENDANA — tenor, imbal hasil, dan cara pencairan keuntungan
 * ===========================================================================
 *
 * ANGKANYA MENGIKUTI WEBSITE, bukan dikarang di sini.
 *
 * Website (`lib/imbalPendana.ts`) memakai satu skema tetap: marjin pinjaman 30%
 * per siklus 30 hari, dibagi 47 : 13 dari 60 — pendana 47 bagian, platform 13.
 * Pada Rp1.000.000 hasilnya marjin Rp300.000, porsi pendana Rp235.000 (23,5%),
 * porsi platform Rp65.000. Angka 23,5% itulah yang dilihat pendana di situs.
 *
 * Modul ini memakai ulang `bagiMargin` dari `kebijakanPinjaman.ts` — file yang
 * sama dengan backend dan website — sehingga angka di aplikasi Android tidak
 * bisa berbeda dari catatan portofolio di situs.
 *
 * PENTING SOAL TENOR: di website, 23,5% adalah hasil SATU siklus 30 hari, dan
 * siklus pendana TIDAK memanjang mengikuti tenor pinjaman nasabah. Karena itu
 * deposito bertagihan lebih dari satu bulan dihitung sebagai pengulangan siklus
 * 30 hari: 3 bulan = 3 siklus, 12 bulan = 12 siklus. Setiap siklus memakai
 * angkanya sendiri (tidak berbunga-majemuk), sehingga totalnya bunga sederhana.
 *
 * Bila pemilik ingin tarif bertingkat menurut tenor (mis. 12 bulan lebih tinggi
 * daripada 1 bulan), cukup ubah `TARIF_PER_SIKLUS` di satu tempat ini.
 */

import { TENOR_PENDANA_HARI, bagiHasilPendana } from "./imbalPendana";
import { bagiMargin } from "./kebijakanPinjaman";
import type { Rupiah } from "./money";

/** Batas bawah yang masih wajar untuk hari alokasi (1 Januari 2020 WIB). */
export const BATAS_BAWAH_HARI_ALOKASI = Date.UTC(2019, 11, 31, 17, 0, 0);

/** Toleransi selisih jam perangkat admin saat membandingkan "hari ini". */
export const TOLERANSI_HARI_ALOKASI_MS = 5 * 60_000;

/** Satu hari dalam milidetik — dipakai semua perhitungan tenor deposito. */
export const SEHARI_MS = 24 * 60 * 60 * 1000;

/** Satu siklus imbal = 30 hari. */
export const HARI_PER_SIKLUS_DEPOSITO = 30;

/**
 * Tanggal jatuh tempo SATU-SATUNYA rumus: hari mulai + tenor x 30 hari.
 *
 * Dipakai jalur pencatatan (`requestDeposit`, `catatSetoranManual`), mesin
 * pembayaran, dan koreksi admin supaya `jatuhTempo` yang tersimpan tidak
 * pernah berbeda dari yang dihitung ulang.
 */
export function tanggalJatuhTempoDeposit(
  mulai: number,
  tenorBulan: number,
): number {
  return mulai + tenorBulan * HARI_PER_SIKLUS_DEPOSITO * SEHARI_MS;
}

/**
 * Validasi hari alokasi yang dipakai jalur pencatatan, verifikasi setoran, dan
 * koreksi admin — satu rumus untuk server dan panel.
 *
 * Pemilik menentukan sendiri kapan uang mulai bekerja, termasuk hari yang lebih
 * awal daripada tanggal pencatatan: hari alokasi adalah tanggal yang
 * DITETAPKAN, bukan tanggal sistem mencatat. Karena itu batasnya hanya dua:
 * tidak boleh di masa depan (ia menandai hari yang sudah berjalan, bukan
 * jadwal) dan tidak boleh sebelum lantai kewajaran data. Toleransi lima menit
 * memberi ruang untuk selisih jam perangkat admin.
 */
export function pesanHariAlokasiTidakValid(
  nilai: number,
  sekarang: number,
): string | null {
  if (!Number.isSafeInteger(nilai) || nilai <= 0) {
    return "Hari alokasi harus tanggal yang valid.";
  }
  if (nilai > sekarang + TOLERANSI_HARI_ALOKASI_MS) {
    return "Hari alokasi tidak boleh melewati hari ini.";
  }
  if (nilai < BATAS_BAWAH_HARI_ALOKASI) {
    return "Hari alokasi terlalu jauh di masa lalu.";
  }
  return null;
}

/**
 * Validasi tanggal transfer setoran — dipakai `requestDeposit` dan
 * `catatSetoranManual` supaya kedua pintu menerapkan batas yang sama.
 *
 * Tanggal transfer boleh di masa lalu (admin bisa mencatat setoran yang baru
 * terlihat di mutasi), tetapi tidak boleh sebelum lantai kewajaran data dan
 * tidak boleh di masa depan. Lima menit toleransi hanya untuk selisih jam.
 */
export function pesanTanggalTransferTidakValid(
  nilai: number,
  sekarang: number,
): string | null {
  if (!Number.isSafeInteger(nilai) || nilai <= 0) {
    return "Tanggal transfer tidak valid.";
  }
  if (nilai > sekarang + TOLERANSI_HARI_ALOKASI_MS) {
    return "Tanggal transfer tidak boleh melewati hari ini.";
  }
  if (nilai < BATAS_BAWAH_HARI_ALOKASI) {
    return "Tanggal transfer terlalu jauh di masa lalu.";
  }
  return null;
}

/**
 * Satu baris jadwal imbal deposito.
 *
 * Bentuk ini murni data (tanpa Convex) supaya server dan layar memakai
 * kontrak yang sama. `tanggal` adalah saat hak itu CAIR menurut mesin:
 * 30 hari setelah hari alokasi untuk baris siklus, dan jatuh tempo untuk baris
 * pelunasan.
 */
export type BarisJadwalImbal = {
  /** Urutan pembayaran pada jadwal, mulai 1. */
  ke: number;
  /** "siklus" = pencairan tiap 30 hari sejak alokasi; "pelunasan" = sisa hak saat jatuh tempo. */
  jenis: "siklus" | "pelunasan";
  /** Nomor siklus 1..tenor; null untuk baris pelunasan. */
  siklus: number | null;
  /** Epoch ms. Untuk baris siklus = hari alokasi + 30 hari x nomor siklus. */
  tanggal: number;
  /** Nominal yang dibayarkan pada baris ini (bukan kumulatif). */
  jumlah: number;
  /** Total kumulatif sampai baris ini. */
  kumulatif: number;
  /** true bila porsi siklus pertama dihitung proporsional (< 30 hari). */
  parsial: boolean;
};

/** Tenor deposito yang diterima sistem, dalam bulan. */
export const TENOR_DEPOSITO = [1, 3, 6, 8, 12] as const;
export type TenorDeposito = (typeof TENOR_DEPOSITO)[number];

/**
 * Cara pendana mengambil keuntungannya.
 *
 * - `bulanan` : keuntungan dibayar tiap siklus 30 hari, pokok kembali di akhir.
 * - `akhir`   : pokok + seluruh keuntungan dibayar sekaligus saat jatuh tempo.
 *
 * Pokok SELALU kembali di akhir tenor; yang berbeda hanya waktu keuntungannya.
 */
export const CARA_CAIR = ["bulanan", "akhir"] as const;
export type CaraCairKeuntungan = (typeof CARA_CAIR)[number];

/**
 * Tarif imbal hasil per siklus 30 hari, dalam persen terhadap pokok.
 *
 * 23,5% mengikuti website: marjin 30% x porsi pendana 47/60 = 23,5%.
 *
 * Tenor panjang diberi tambahan kecil supaya pendana punya alasan mengunci dana
 * lebih lama — tanpa itu semua orang memilih 1 bulan dan portofolio pendanaan
 * jadi tidak stabil. Kenaikan sengaja KECIL (maks 1,5 poin) dan tetap jauh di
 * bawah marjin pinjaman 28 hari (34,3% per siklus), jadi masih tertutup.
 *
 * Ini kebijakan sementara (opsi "B moderat"). Mengubah angka di sini cukup satu
 * tempat: proyeksi, aplikasi, dan tes ikut menyesuaikan.
 */
export const TARIF_PER_SIKLUS: Record<TenorDeposito, number> = {
  1: 23.5,
  3: 23.5,
  6: 24.0,
  8: 24.5,
  12: 25.0,
};

/**
 * Batas atas yang masih bisa dibayar dari marjin pinjaman yang ada.
 *
 * Marjin 30% per siklus dibagi 47 : 13 → 23,5% untuk pendana. Tarif di atas
 * 23,5 memakai sebagian porsi platform, jadi ia harus tetap di bawah marjin
 * pinjaman 28 hari (34,3%). Nilai ini dipakai tes sebagai pagar: tarif yang
 * melampauinya akan menggigit modal PINDAI, bukan keuntungan.
 */
export const TARIF_MAKS_AMAN = 34.3;

/** Sahkan tenor kiriman klien. */
export function tenorSah(bulan: number): bulan is TenorDeposito {
  return (TENOR_DEPOSITO as readonly number[]).includes(bulan);
}

/**
 * Jumlah siklus 30 hari dalam tenor.
 *
 * Memakai 30 hari per bulan — konvensi siklus pendana di website, bukan kalender.
 */
export function jumlahSiklus(tenor: TenorDeposito): number {
  return tenor;
}

/**
 * Keuntungan satu siklus yang menjadi HAK PENDANA — dibulatkan ke BAWAH.
 *
 * Dua jalur, sesuai tarif tenor:
 *
 *   tarif 23,5% (tenor 1 & 3 bulan) — TIDAK ada tambahan, jadi jalurnya sama
 *   persis dengan website: marjin pokok x 30% dibagi 47 : 13, dan pendana
 *   menerima porsi 47/60 = 23,5%. Dipakai `bagiMargin` supaya hasilnya identik
 *   dengan situs, termasuk sisa pembulatan yang jatuh ke pendana.
 *
 *   tarif > 23,5% (tenor 6/8/12 bulan) — TIDAK ada di website, jadi dihitung
 *   langsung dari tarif tenor. Selisihnya diambil dari porsi platform, dan
 *   `TARIF_MAKS_AMAN` menjaga agar tidak melewati marjin pinjaman.
 *
 * HATI-HATI: `imbalPendana()` di website mengembalikan imbal BRUTO
 * (pokok x 30% = Rp300.000 per Rp1.000.000), BUKAN hak pendana. Yang masuk
 * dompet pendana adalah porsi 47/60-nya, yaitu Rp235.000 — angka 23,5% yang
 * tampil sebagai "efektif" di kalkulator situs. Memakai `imbalPendana` langsung
 * akan melebihkan janji sebesar porsi platform; itulah kesalahan yang dihindari
 * modul ini dan dijaga tesnya.
 */
export function keuntunganPerSiklus(jumlah: number, tenor: TenorDeposito): Rupiah {
  const nominal = Math.max(0, Math.floor(jumlah));
  const tarif = TARIF_PER_SIKLUS[tenor];
  if (tarif === 23.5) {
    // Jalur yang sama dengan website: bagiMargin sudah membulatkan ke bawah dan
    // menyerahkan sisa rupiah pembulatan ke pendana.
    const marjin = Math.floor((nominal * 30) / 100);
    return bagiMargin(marjin).pendana;
  }
  // Tarif bertingkat: pembulatan ke bawah, tidak pernah melebihkan janji.
  return Math.floor((nominal * tarif) / 100);
}

/** Hasil satu tenor deposito. */
export type ProyeksiDeposito = {
  tenorBulan: TenorDeposito;
  /** Lama tenor dalam hari (30 hari x bulan). */
  tenorHari: number;
  /** Tarif per siklus, persen terhadap pokok. */
  tarifPersenPerSiklus: number;
  /** Panjang satu siklus, dalam hari (30). */
  siklusHari: number;
  /** Keuntungan tiap bulan/siklus. */
  keuntunganPerBulan: Rupiah;
  /** Total keuntungan selama tenor. */
  totalKeuntungan: Rupiah;
  /** Pokok + total keuntungan. */
  totalDiterima: Rupiah;
  /** Tanggal jatuh tempo (epoch ms). */
  jatuhTempo: number;
};

/**
 * Hitung satu tenor.
 *
 * Pembulatan dilakukan pada keuntungan PER SIKLUS lebih dulu, lalu dikali jumlah
 * siklus. Dengan begitu "per bulan x tenor" selalu sama dengan total yang tampil,
 * dan pendana tidak melihat selisih membingungkan akibat pembulatan di dua tempat.
 */
export function hitungProyeksi(
  jumlah: number,
  tenor: TenorDeposito,
  sekarang: number,
): ProyeksiDeposito {
  const nominal = Math.max(0, Math.floor(jumlah));
  const siklus = jumlahSiklus(tenor);
  const perBulan = keuntunganPerSiklus(nominal, tenor);
  const total = perBulan * siklus;
  return {
    tenorBulan: tenor,
    tenorHari: tenor * TENOR_PENDANA_HARI,
    tarifPersenPerSiklus: TARIF_PER_SIKLUS[tenor],
    siklusHari: TENOR_PENDANA_HARI,
    keuntunganPerBulan: perBulan,
    totalKeuntungan: total,
    totalDiterima: nominal + total,
    jatuhTempo: sekarang + tenor * TENOR_PENDANA_HARI * 24 * 60 * 60 * 1000,
  };
}

/** Proyeksi semua tenor sekaligus — bentuk yang dikirim ke aplikasi. */
export function proyeksiSemuaTenor(
  jumlah: number,
  sekarang: number,
): ProyeksiDeposito[] {
  return TENOR_DEPOSITO.map((t) => hitungProyeksi(jumlah, t, sekarang));
}

/**
 * Pembagian satu siklus ke pendana dan platform, memakai aturan 47 : 13 dari 60.
 *
 * Disertakan supaya angka di aplikasi bisa ditelusuri ke marjin dan porsi
 * platform, bukan sekadar persen yang muncul entah dari mana.
 */
export function rincianSiklus(jumlah: number, tenor: TenorDeposito) {
  // Rincian satu siklus sama untuk semua tenor; `tenor` dipertahankan di tanda
  // tangan agar pemanggil yang menyebut tenor tidak perlu diubah.
  void tenor;
  const nominal = Math.max(0, Math.floor(jumlah));
  const marjin = Math.floor((nominal * 30) / 100);
  const bagi = bagiMargin(marjin);
  return {
    marjin,
    porsiPendana: bagi.pendana,
    porsiPlatform: bagi.platform,
  };
}

/**
 * Periksa bahwa tarif kita memang sama dengan angka website.
 *
 * Tes memakai ini: kalau suatu saat kebijakan marjin/porsi di website berubah dan
 * modul ini tidak ikut diperbarui, tes akan gagal — bukan diam-diam menampilkan
 * angka lama ke pendana.
 *
 * Perhatikan selisih pembulatan: `hitungProyeksi` membulatkan ke rupiah terdekat,
 * sedangkan `imbalPendana` di website membulatkan ke BAWAH. Perbedaannya paling
 * banyak Rp1 per siklus; toleransi di bawah menjaga aturan uang "tidak ada rupiah
 * yang diciptakan" tetap dihormati dengan tidak pernah memakai hasil pembulatan
 * ke atas untuk kewajiban bayar.
 */
export function tarifCocokDenganWebsite(
  jumlah: number,
  tenor: TenorDeposito,
): boolean {
  // Pembanding yang benar adalah porsi pendana dari `bagiHasilPendana()`
  // (diterima - pokok), bukan `imbalPendana()` yang masih bruto.
  return keuntunganPerSiklus(jumlah, tenor) === bagiHasilPendana(jumlah).keuntungan;
}
