/**
 * ===========================================================================
 * ATURAN PENEMPATAN PENDANA — satu sumber kebenaran
 * ===========================================================================
 *
 * Keputusan pemilik 2 Januari 2027:
 *
 *  1. PENDANA MEMILIH JENIS PENEMPATAN: Pinjaman Pribadi, Pinjaman
 *     Konvensional (bulanan, gadai, kredit barang), atau Pinjaman Syariah.
 *  2. PINJAMAN PRIBADI — acuan marjin 30% per siklus 30 hari, porsi pendana
 *     47/60 = 23,5%.
 *       - "cair full" (pokok + seluruh imbal di akhir tenor / mode `akhir`):
 *         FLAT 23,5% untuk semua tenor.
 *       - "cair imbal saja tiap 30 hari" (mode `bulanan`): BERTINGKAT
 *         23,5% / 23,5% / 24% / 24,5% / 25% untuk tenor 1/3/6/9/12 bulan.
 *  3. KONVENSIONAL — marjin pinjaman mengikuti bank/Kredivo dan DIBAGI 47:13.
 *     Usulan yang disetujui: 1,50 / 1,75 / 2,00 / 2,25 / 2,50 % per bulan
 *     untuk tenor 1/3/6/9/12 bulan (Kredivo 2,6%/bulan, bank KTA 0,89-1,59%).
 *     Pendana menerima 47/60 dari marjin itu; platform 13/60.
 *  4. SYARIAH — marjin 1,60% per bulan (bank syariah murabahah 1,5-1,7%),
 *     dibagi 47:13; qardh 0% tanpa imbal. Ta'zir bukan pendapatan pendana.
 *  5. TENOR 1/3/6/9/12 bulan untuk semua jenis. Tenor 8 bulan hanya berlaku
 *     untuk kontrak lama (snapshot tarif tersimpan di baris setoran).
 *  6. Yang berubah hanya imbal pendana; tarif pinjaman peminjam tidak diubah
 *     oleh modul ini.
 *
 * SEMUA angka rupiah dibulatkan ke bawah. Marjin pinjaman dihitung dulu
 * sebagai rupiah bulat, lalu dibagi 47:13 dengan `bagiMargin`, sehingga tidak
 * ada rupiah yang diciptakan. Untuk Pinjaman Pribadi tarif 23,5% memakai jalur
 * yang sama persis dengan website (30% x 47/60).
 *
 * Modul ini murni (tanpa Convex) supaya server, web, dan tes memakai rumus yang
 * sama. Perubahan angka cukup di file ini.
 */

import { bagiMargin } from "./kebijakanPinjaman";

/** Satu hari dalam milidetik. */
export const SEHARI_MS = 24 * 60 * 60 * 1000;

/** Satu siklus imbal = 30 hari. */
export const HARI_PER_SIKLUS_DEPOSITO = 30;

/** Cara pendana mengambil imbal hasil. */
export const CARA_CAIR = ["bulanan", "akhir"] as const;
export type CaraCairKeuntungan = (typeof CARA_CAIR)[number];

/** Mode pemilihan tenor. */
export const MODE_TENOR = ["tetap", "ikuti_pinjaman"] as const;
export type ModeTenor = (typeof MODE_TENOR)[number];

/** Label mode tenor untuk formulir. */
export const LABEL_MODE_TENOR: Readonly<Record<ModeTenor, string>> = {
  tetap: "Tenor tetap (1/3/6/9/12 bulan)",
  ikuti_pinjaman: "Ikuti tenor pinjaman",
};

/** Tenor penempatan yang berlaku untuk SEMUA jenis (bulan). */
export const TENOR_PENEMPATAN = [1, 3, 6, 9, 12] as const;
export type TenorPenempatan = (typeof TENOR_PENEMPATAN)[number];

/**
 * Alias lama supaya impor yang sudah ada tetap jalan. `TENOR_DEPOSITO` kini
 * berarti tenor penempatan baru (1/3/6/9/12). Tenor 8 bulan TIDAK lagi
 * ditawarkan untuk setoran baru; kontrak lama tetap dibaca lewat snapshot.
 */
export const TENOR_DEPOSITO = TENOR_PENEMPATAN;
export type TenorDeposito = TenorPenempatan;

/** Tenor lama yang masih dibaca untuk kontrak yang sudah berjalan. */
export const TENOR_DEPOSITO_LAMA = [8] as const;

/**
 * Tarif lama per siklus 30 hari — HANYA fallback untuk baris setoran yang
 * dibuat sebelum tarif disimpan (dan untuk tenor 8 legacy). Setoran baru
 * selalu membawa `tarifPersenPerSiklus` snapshot sendiri.
 */
export const TARIF_PER_SIKLUS: Readonly<Record<number, number>> = {
  1: 23.5,
  3: 23.5,
  6: 24.0,
  8: 24.5,
  9: 24.5,
  12: 25.0,
};

/** Jenis penempatan yang dapat dipilih pendana. */
export const JENIS_PENEMPATAN = ["pribadi", "konvensional", "syariah"] as const;
export type JenisPenempatan = (typeof JENIS_PENEMPATAN)[number];

export const LABEL_JENIS_PENEMPATAN: Readonly<Record<JenisPenempatan, string>> = {
  pribadi: "Pinjaman Pribadi",
  konvensional: "Pinjaman Konvensional",
  syariah: "Pinjaman Syariah",
};

export const KETERANGAN_JENIS_PENEMPATAN: Readonly<
  Record<JenisPenempatan, string>
> = {
  pribadi:
    "Dana disalurkan ke pinjaman pribadi harian. Caira full di akhir tenor memberi 23,5% per siklus 30 hari (flat); cair imbal tiap 30 hari memberi tarif bertingkat.",
  konvensional:
    "Dana disalurkan ke pinjaman bulanan, gadai, dan kredit barang. Marjin mengikuti bank/Kredivo 1,50-2,50% per bulan dan dibagi 47:13.",
  syariah:
    "Dana disalurkan ke akad syariah (murabahah/rahn). Marjin 1,60% per bulan dibagi 47:13; tanpa bunga; ta'zir disumbangkan.",
};

/** Minimal satu alokasi penempatan (satu kontrak). */
export const MIN_ALOKASI_PENEMPATAN = 1_000_000;

/** Batas satu alokasi. Total setoran juga mengikuti batas ini. */
export const MAKS_ALOKASI_PENEMPATAN = 500_000_000;

/** Batas jumlah alokasi dalam satu setoran (agar kontrak & antrean tetap wajar). */
export const MAKS_ALOKASI_PER_SETORAN = 10;

/**
 * Marjin pinjaman Konvensional per bulan menurut tenor (persen dari pokok).
 * Rentangnya mengikuti bank KTA (0,89-1,59%/bulan) sampai Kredivo
 * (2,6%/bulan). Marjin inilah yang dibagi 47:13.
 */
export const MARJIN_KONVENSIONAL_PER_BULAN: Readonly<
  Record<TenorPenempatan, number>
> = {
  1: 1.5,
  3: 1.75,
  6: 2.0,
  9: 2.25,
  12: 2.5,
};

/** Marjin pinjaman Syariah per bulan (bank syariah murabahah 1,5-1,7%). */
export const MARJIN_SYARIAH_PER_BULAN: Readonly<
  Record<TenorPenempatan, number>
> = {
  1: 1.6,
  3: 1.6,
  6: 1.6,
  9: 1.6,
  12: 1.6,
};

/** Tarif Pinjaman Pribadi bila imbal diambil tiap 30 hari (bertingkat). */
export const TARIF_PRIBADI_BERTINGKAT: Readonly<
  Record<TenorPenempatan, number>
> = {
  1: 23.5,
  3: 23.5,
  6: 24.0,
  9: 24.5,
  12: 25.0,
};

/** Tarif Pinjaman Pribadi bila pokok + imbal cair sekaligus di akhir (flat). */
export const TARIF_PRIBADI_CAIR_FULL = 23.5;

/** Apakah nilai adalah jenis penempatan yang dikenal. */
export function jenisPenempatanSah(nilai: string): nilai is JenisPenempatan {
  return (JENIS_PENEMPATAN as readonly string[]).includes(nilai);
}

/** Apakah nilai adalah tenor penempatan baru (1/3/6/9/12). */
export function tenorPenempatanSah(nilai: number): nilai is TenorPenempatan {
  return (TENOR_PENEMPATAN as readonly number[]).includes(nilai);
}

/** Apakah nilai adalah tenor lama 8 bulan (hanya kontrak berjalan). */
export function tenorDepositoLamaSah(nilai: number): boolean {
  return nilai === 8;
}

/** Apakah nilai adalah cara cair yang dikenal. */
export function caraCairSah(nilai: string): nilai is CaraCairKeuntungan {
  return (CARA_CAIR as readonly string[]).includes(nilai);
}

/** Label tenor untuk formulir & riwayat. */
export const LABEL_TENOR_PENEMPATAN: Readonly<Record<TenorPenempatan, string>> =
  {
    1: "1 bulan",
    3: "3 bulan",
    6: "6 bulan",
    9: "9 bulan",
    12: "12 bulan",
  };

/** Label cara cair imbal. */
export const LABEL_CARA_CAIR: Readonly<Record<CaraCairKeuntungan, string>> = {
  bulanan: "Imbal tiap 30 hari (pokok di akhir)",
  akhir: "Cair penuh di akhir tenor",
};

/**
 * Marjin pinjaman (persen per siklus 30 hari) yang menjadi dasar pembagian.
 * `null` untuk Pinjaman Pribadi yang tarifnya langsung ditetapkan.
 */
export function marginPenempatanPersen(
  jenis: JenisPenempatan,
  tenor: TenorPenempatan,
): number | null {
  if (jenis === "pribadi") return null;
  return jenis === "konvensional"
    ? MARJIN_KONVENSIONAL_PER_BULAN[tenor]
    : MARJIN_SYARIAH_PER_BULAN[tenor];
}

/**
 * Tarif imbal pendana per siklus 30 hari, dalam persen dari pokok.
 *
 * Untuk Konvensional/Syariah angka ini adalah MARJIN x 47/60 (tampilan),
 * sedangkan rupiahnya dihitung dari marjin bulat lalu `bagiMargin` supaya
 * identik dengan aturan 47:13.
 */
export function tarifPendanaPersen(
  jenis: JenisPenempatan,
  tenor: TenorPenempatan,
  caraCair: CaraCairKeuntungan,
): number {
  if (jenis === "pribadi") {
    return caraCair === "akhir"
      ? TARIF_PRIBADI_CAIR_FULL
      : TARIF_PRIBADI_BERTINGKAT[tenor];
  }
  const marjin = marginPenempatanPersen(jenis, tenor);
  if (marjin === null) return 0;
  return Math.round(marjin * (47 / 60) * 10_000) / 10_000;
}

/**
 * Keuntungan pendana dari satu tarif persen (jalur Pinjaman Pribadi & baris
 * lama). Tarif 23,5% memakai jalur website: 30% marjin x 47/60.
 */
export function keuntunganDariTarif(jumlah: number, tarif: number): number {
  const nominal = Math.max(0, Math.floor(jumlah));
  if (tarif === 23.5) {
    const marjin = Math.floor((nominal * 30) / 100);
    return bagiMargin(marjin).pendana;
  }
  return Math.floor((nominal * tarif) / 100);
}

/**
 * Keuntungan pendana untuk SATU siklus 30 hari menurut jenis, tenor, dan cara
 * cair. Inilah fungsi yang dipakai proyeksi, formulir, dan mesin pembayaran.
 */
export function keuntunganSatuSiklus(
  jumlah: number,
  jenis: JenisPenempatan,
  tenor: TenorPenempatan,
  caraCair: CaraCairKeuntungan,
): number {
  const nominal = Math.max(0, Math.floor(jumlah));
  if (jenis === "pribadi") {
    return keuntunganDariTarif(
      nominal,
      tarifPendanaPersen(jenis, tenor, caraCair),
    );
  }
  const marjinPersen = marginPenempatanPersen(jenis, tenor);
  if (marjinPersen === null) return 0;
  const marjin = Math.floor((nominal * marjinPersen) / 100);
  return bagiMargin(marjin).pendana;
}

/**
 * Bentuk minimal baris setoran yang dibutuhkan untuk menghitung imbal.
 * `jenisPenempatan`/`marginPersenPerSiklus` kosong = baris lama (memakai
 * tarif tersimpan atau tabel lama menurut tenor).
 */
export type SetoranUntukTarif = {
  jumlah: number;
  tenorBulan?: number;
  tarifPersenPerSiklus?: number;
  jenisPenempatan?: JenisPenempatan;
  marginPersenPerSiklus?: number;
};

/**
 * Keuntungan pendana satu siklus untuk satu baris setoran.
 *
 * Baris baru Konvensional/Syariah memakai marjin yang DIBEKUKAN di baris
 * (`marginPersenPerSiklus`) lalu dibagi 47:13; baris lama memakai tarif
 * tersimpan atau tabel lama menurut tenor. Ini titik yang sama dengan
 * `keuntunganPenuh` di mesin deposito.
 */
export function keuntunganPerSiklusSetoran(d: SetoranUntukTarif): number {
  const nominal = Math.max(0, Math.floor(d.jumlah));
  if (
    d.jenisPenempatan !== undefined &&
    d.jenisPenempatan !== "pribadi" &&
    d.marginPersenPerSiklus !== undefined
  ) {
    const marjin = Math.floor((nominal * d.marginPersenPerSiklus) / 100);
    return bagiMargin(marjin).pendana;
  }
  const tenor = d.tenorBulan ?? 1;
  const tarif = d.tarifPersenPerSiklus ?? TARIF_PER_SIKLUS[tenor] ?? 23.5;
  return keuntunganDariTarif(nominal, tarif);
}

/** Hasil satu alokasi penempatan (satu kontrak). */
export type ProyeksiPenempatan = {
  jenisPenempatan: JenisPenempatan;
  tenorBulan: TenorPenempatan;
  /** Lama tenor dalam hari (30 hari x bulan). */
  tenorHari: number;
  /** Tarif imbal pendana per siklus, persen terhadap pokok. */
  tarifPersenPerSiklus: number;
  /** Marjin pinjaman yang menjadi dasar (null untuk Pinjaman Pribadi). */
  marginPersenPerSiklus: number | null;
  siklusHari: number;
  keuntunganPerBulan: number;
  totalKeuntungan: number;
  totalDiterima: number;
  /** Tanggal jatuh tempo (epoch ms). */
  jatuhTempo: number;
};

/** Hitung proyeksi satu alokasi. Pembulatan per siklus lebih dulu. */
export function hitungProyeksiPenempatan(
  jumlah: number,
  jenis: JenisPenempatan,
  tenor: TenorPenempatan,
  caraCair: CaraCairKeuntungan,
  sekarang: number,
): ProyeksiPenempatan {
  const nominal = Math.max(0, Math.floor(jumlah));
  const perBulan = keuntunganSatuSiklus(nominal, jenis, tenor, caraCair);
  const total = perBulan * tenor;
  return {
    jenisPenempatan: jenis,
    tenorBulan: tenor,
    tenorHari: tenor * HARI_PER_SIKLUS_DEPOSITO,
    tarifPersenPerSiklus: tarifPendanaPersen(jenis, tenor, caraCair),
    marginPersenPerSiklus: marginPenempatanPersen(jenis, tenor),
    siklusHari: HARI_PER_SIKLUS_DEPOSITO,
    keuntunganPerBulan: perBulan,
    totalKeuntungan: total,
    totalDiterima: nominal + total,
    jatuhTempo: sekarang + tenor * HARI_PER_SIKLUS_DEPOSITO * SEHARI_MS,
  };
}

/** Proyeksi semua tenor untuk satu jenis & cara cair. */
export function proyeksiSemuaTenorPenempatan(
  jumlah: number,
  jenis: JenisPenempatan,
  caraCair: CaraCairKeuntungan,
  sekarang: number,
): ProyeksiPenempatan[] {
  return TENOR_PENEMPATAN.map((t) =>
    hitungProyeksiPenempatan(jumlah, jenis, t, caraCair, sekarang),
  );
}

/**
 * Rincian pembagian satu siklus untuk tampilan: marjin pinjaman, porsi
 * pendana, porsi platform. Untuk Pinjaman Pribadi bertingkat, porsi pendana
 * mengikuti tarif tenor (bukan 23,5%) dan sisanya menjadi porsi platform.
 */
export function rincianSiklusPenempatan(
  jumlah: number,
  jenis: JenisPenempatan,
  tenor: TenorPenempatan,
  caraCair: CaraCairKeuntungan,
): { marjin: number; porsiPendana: number; porsiPlatform: number } {
  const nominal = Math.max(0, Math.floor(jumlah));
  const porsiPendana = keuntunganSatuSiklus(
    nominal,
    jenis,
    tenor,
    caraCair,
  );
  const marjinPersen = marginPenempatanPersen(jenis, tenor);
  const marjin =
    marjinPersen === null
      ? Math.floor((nominal * 30) / 100)
      : Math.floor((nominal * marjinPersen) / 100);
  return {
    marjin,
    porsiPendana,
    porsiPlatform: Math.max(0, marjin - porsiPendana),
  };
}

/** Satu alokasi yang dikirim pendana saat memecah setoran. */
export type AlokasiPenempatan = {
  jenisPenempatan: JenisPenempatan;
  jumlah: number;
  /** Wajib untuk mode "tetap"; diabaikan untuk "ikuti_pinjaman". */
  tenorBulan?: TenorPenempatan;
  caraCairKeuntungan: CaraCairKeuntungan;
  modeTenor?: ModeTenor;
};

/** Apakah nilai adalah mode tenor yang dikenal. */
export function modeTenorSah(nilai: string): nilai is ModeTenor {
  return (MODE_TENOR as readonly string[]).includes(nilai);
}

/**
 * Validasi satu alokasi. Mengembalikan pesan siap tampil atau `null` bila
 * sah. Dipakai server dan formulir supaya batasnya sama persis.
 */
export function pesanAlokasiPenempatanTidakValid(
  alokasi: {
    jenisPenempatan: string;
    jumlah: number;
    tenorBulan?: number;
    caraCairKeuntungan: string;
    modeTenor?: string;
  },
): string | null {
  if (!jenisPenempatanSah(alokasi.jenisPenempatan)) {
    return "Jenis penempatan tidak dikenal.";
  }
  if (
    !Number.isSafeInteger(alokasi.jumlah) ||
    alokasi.jumlah <= 0
  ) {
    return "Nominal alokasi harus rupiah bulat positif (tanpa desimal).";
  }
  if (alokasi.jumlah < MIN_ALOKASI_PENEMPATAN) {
    return `Minimal satu alokasi Rp${MIN_ALOKASI_PENEMPATAN.toLocaleString("id-ID")}.`;
  }
  if (alokasi.jumlah > MAKS_ALOKASI_PENEMPATAN) {
    return `Maksimal satu alokasi Rp${MAKS_ALOKASI_PENEMPATAN.toLocaleString("id-ID")}.`;
  }
  const mode = alokasi.modeTenor ?? "tetap";
  if (!modeTenorSah(mode)) {
    return "Mode tenor tidak dikenal.";
  }
  if (mode === "ikuti_pinjaman") {
    if (alokasi.jenisPenempatan === "pribadi") {
      return "Mode ikuti tenor pinjaman hanya untuk Pinjaman Konvensional atau Syariah.";
    }
  } else if (!tenorPenempatanSah(alokasi.tenorBulan ?? Number.NaN)) {
    return "Tenor penempatan harus 1, 3, 6, 9, atau 12 bulan.";
  }
  if (!caraCairSah(alokasi.caraCairKeuntungan)) {
    return "Cara cair imbal tidak dikenal.";
  }
  return null;
}
