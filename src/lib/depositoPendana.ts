/**
 * ===========================================================================
 * DEPOSITO PENDANA — tenor, imbal hasil, dan cara pencairan keuntungan
 * ===========================================================================
 *
 * ATURAN TARIF ADA DI `lib/aturanPenempatan.ts` (satu sumber kebenaran):
 * jenis penempatan (pribadi/konvensional/syariah), tenor 1/3/6/9/12, tarif
 * Pinjaman Pribadi flat/bertingkat, dan marjin Konvensional/Syariah yang
 * dibagi 47:13.
 *
 * Modul ini menyimpan rumus tanggal, validasi hari alokasi, serta pembungkus
 * kompatibilitas untuk fungsi lama (`hitungProyeksi`, `proyeksiSemuaTenor`,
 * `keuntunganPerSiklus`). Tenor 8 bulan hanya dipertahankan untuk membaca
 * kontrak yang sudah berjalan lewat `TARIF_PER_SIKLUS` lama.
 *
 * PENTING SOAL TENOR: 23,5% adalah hasil SATU siklus 30 hari. Deposit lebih
 * dari satu bulan dihitung sebagai pengulangan siklus 30 hari (3 bulan = 3
 * siklus, 12 bulan = 12 siklus), bunga sederhana. Khusus Pinjaman Pribadi:
 *   - cair full di akhir tenor (`akhir`)  -> tarif FLAT 23,5% semua tenor;
 *   - cair imbal tiap 30 hari (`bulanan`) -> tarif BERTINGKAT 23,5/23,5/24/
 *     24,5/25% untuk tenor 1/3/6/9/12.
 */

import { TENOR_PENDANA_HARI, bagiHasilPendana } from "./imbalPendana";
import { bagiMargin } from "./kebijakanPinjaman";
import type { Rupiah } from "./money";
import {
  CARA_CAIR,
  HARI_PER_SIKLUS_DEPOSITO,
  SEHARI_MS,
  TARIF_PER_SIKLUS,
  TENOR_DEPOSITO,
  hitungProyeksiPenempatan,
  keuntunganDariTarif,
  type CaraCairKeuntungan,
  type JenisPenempatan,
  type TenorDeposito,
  type TenorPenempatan,
} from "./aturanPenempatan";

export {
  CARA_CAIR,
  HARI_PER_SIKLUS_DEPOSITO,
  SEHARI_MS,
  TARIF_PER_SIKLUS,
  TENOR_DEPOSITO,
};
export type { CaraCairKeuntungan, TenorDeposito };

/** Batas bawah yang masih wajar untuk hari alokasi (1 Januari 2020 WIB). */
export const BATAS_BAWAH_HARI_ALOKASI = Date.UTC(2019, 11, 31, 17, 0, 0);

/** Toleransi selisih jam perangkat admin saat membandingkan "hari ini". */
export const TOLERANSI_HARI_ALOKASI_MS = 5 * 60_000;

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

/**
 * Batas atas yang masih bisa dibayar dari marjin pinjaman yang ada.
 *
 * Marjin 30% per siklus dibagi 47 : 13 → 23,5% untuk pendana. Tarif di atas
 * 23,5 memakai sebagian porsi platform, jadi ia harus tetap di bawah marjin
 * pinjaman 28 hari (34,3%). Nilai ini dipakai tes sebagai pagar: tarif yang
 * melampauinya akan menggigit modal PINDAI, bukan keuntungan.
 */
export const TARIF_MAKS_AMAN = 34.3;

/** Sahkan tenor kiriman klien (tenor baru 1/3/6/9/12). */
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
 * Keuntungan satu siklus menurut TARIF LAMA (kompatibilitas).
 *
 * Setoran baru selalu membawa `tarifPersenPerSiklus` (dan marjin untuk
 * Konvensional/Syariah) sendiri; fungsi ini dipakai pembungkus lama dan
 * fallback baris warisan. Tenor 8 bulan tetap dikenali lewat tabel lama.
 */
export function keuntunganPerSiklus(jumlah: number, tenor: number): Rupiah {
  const tarif = TARIF_PER_SIKLUS[tenor] ?? TARIF_PER_SIKLUS[1];
  return keuntunganDariTarif(jumlah, tarif);
}

/** Hasil satu tenor deposito (bentuk lama, dipertahankan untuk kompatibilitas). */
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
 * Pembungkus kompatibilitas `hitungProyeksi`.
 *
 * Pemanggil baru sebaiknya memakai `hitungProyeksiPenempatan` (jenis + cara
 * cair eksplisit). Bawaan di sini: Pinjaman Pribadi dengan cara cair
 * `bulanan` (bertingkat) agar perilaku lama tetap terbaca. Tenor 8 bulan
 * (warisan) memakai tarif lama.
 */
export function hitungProyeksi(
  jumlah: number,
  tenor: number,
  sekarang: number,
  jenis: JenisPenempatan = "pribadi",
  caraCair: CaraCairKeuntungan = "bulanan",
): ProyeksiDeposito {
  const nominal = Math.max(0, Math.floor(jumlah));
  if ((TENOR_DEPOSITO as readonly number[]).includes(tenor)) {
    const p = hitungProyeksiPenempatan(
      nominal,
      jenis,
      tenor as TenorPenempatan,
      caraCair,
      sekarang,
    );
    return {
      tenorBulan: p.tenorBulan,
      tenorHari: p.tenorHari,
      tarifPersenPerSiklus: p.tarifPersenPerSiklus,
      siklusHari: p.siklusHari,
      keuntunganPerBulan: p.keuntunganPerBulan,
      totalKeuntungan: p.totalKeuntungan,
      totalDiterima: p.totalDiterima,
      jatuhTempo: p.jatuhTempo,
    };
  }
  // Tenor 8 bulan warisan: tarif dari tabel lama, bukan aturan baru.
  const siklus = tenor;
  const perBulan = keuntunganPerSiklus(nominal, tenor);
  const total = perBulan * siklus;
  return {
    tenorBulan: tenor as TenorDeposito,
    tenorHari: tenor * TENOR_PENDANA_HARI,
    tarifPersenPerSiklus: TARIF_PER_SIKLUS[tenor] ?? TARIF_PER_SIKLUS[1],
    siklusHari: HARI_PER_SIKLUS_DEPOSITO,
    keuntunganPerBulan: perBulan,
    totalKeuntungan: total,
    totalDiterima: nominal + total,
    jatuhTempo: sekarang + tenor * TENOR_PENDANA_HARI * SEHARI_MS,
  };
}

/** Proyeksi semua tenor — bentuk lama; pemanggil baru pakai aturanPenempatan. */
export function proyeksiSemuaTenor(
  jumlah: number,
  sekarang: number,
  jenis: JenisPenempatan = "pribadi",
  caraCair: CaraCairKeuntungan = "bulanan",
): ProyeksiDeposito[] {
  return TENOR_DEPOSITO.map((t) =>
    hitungProyeksi(jumlah, t, sekarang, jenis, caraCair),
  );
}

/**
 * Pembagian satu siklus ke pendana dan platform, memakai aturan 47 : 13 dari 60
 * (acuan marjin 30%, jalur Pinjaman Pribadi).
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
 * Periksa bahwa tarif Pribadi 23,5% sama dengan angka website.
 *
 * Hanya berlaku untuk tarif 23,5% (cair full, atau tenor 1/3 bulan pada cara
 * cair bulanan). Tenor bertingkat 6/9/12 memberi tambahan di atas 23,5% dan
 * memang tidak sama dengan jalur website — itu disengaja.
 */
export function tarifCocokDenganWebsite(
  jumlah: number,
  tenor: TenorDeposito,
): boolean {
  return keuntunganPerSiklus(jumlah, tenor) === bagiHasilPendana(jumlah).keuntungan;
}
