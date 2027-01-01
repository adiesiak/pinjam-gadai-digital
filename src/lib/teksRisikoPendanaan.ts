/**
 * Satu sumber teks risiko pendanaan: banner, dua belas poin panel risiko, dan
 * versi teksnya.
 *
 * Kenapa dikumpulkan di sini: teks ini muncul di dua permukaan (banner di atas
 * halaman dan panel "Risiko pendanaan"), dan persetujuan pendana disimpan per
 * VERSI teks. Kalau kalimatnya diubah, naikkan `RISK_TEXT_VERSION` supaya
 * pendana yang sudah menyetujui versi lama diminta menyetujui lagi. Teks yang
 * disetujui tidak boleh berbeda dari teks yang dibaca.
 *
 * Nada bahasa: awam, faktual, tanpa klaim yang tidak bisa dibuktikan. Kata
 * "jaminan" hanya dipakai dalam bentuk penyangkalan ("bukan jaminan",
 * "tidak dijamin").
 */

/**
 * Versi teks risiko yang berlaku sekarang. Naikkan bila isinya berubah.
 *
 * Versi 5 (1 Jan 2027): diselaraskan dengan aturan pemilik yang berlaku —
 * tenor deposito 1/3/6/9/12 bulan; tarif imbal 23,5% untuk pinjaman pribadi,
 * sedangkan pinjaman konvensional mengikuti aturan bunga OJK maksimal dan
 * pinjaman syariah mengikuti aturan syariah maksimalnya; imbal cair 30 hari
 * setelah dana dialokasikan dengan cara cair bulanan atau di akhir tenor;
 * setoran tambahan di hari berbeda dihitung terpisah; pembayaran imbal
 * dilakukan manual; bila peminjam telat, pembayaran baru cair 14 hari setelah
 * jatuh tempo; denda harian peminjam 1% untuk 7 hari pertama dan 2% untuk hari
 * ke-8 sampai ke-21; saldo terkunci selama masih dalam masa deposit.
 * Persetujuan versi lama tidak lagi mewakili teks yang dibaca sekarang.
 */
export const RISK_TEXT_VERSION = 5;

/** Id jangkar panel risiko, dipakai tombol "Baca selengkapnya" di banner. */
export const ANCHOR_RISIKO_PENDANAAN = "risiko-pendanaan";

/** Judul panel risiko. */
export const JUDUL_RISIKO_PENDANAAN = "Risiko pendanaan";

/** Teks banner di bawah judul halaman. Tidak bisa ditutup permanen. */
export const TEKS_BANNER_RISIKO =
  "Semua bentuk pendanaan mengandung risiko. Baik penempatan dana ke pinjaman maupun deposito pendana tidak memberikan keuntungan yang pasti. Peminjam dapat terlambat atau gagal membayar; bila itu terjadi, pembayaran baru cair 14 hari setelah jatuh tempo. Imbal dibayar manual 30 hari setelah dana dialokasikan. Keuntungan maupun pokok dana dapat berkurang atau tidak kembali sama sekali. Angka estimasi di halaman ini bukan jaminan. Danai hanya dengan dana yang siap Anda tanggung risikonya.";

/** Satu poin risiko: nomor, judul singkat, dan penjelasan 1-2 kalimat. */
export type PoinRisiko = {
  nomor: number;
  judul: string;
  isi: string;
};

/** Dua belas poin risiko pendanaan, bahasa awam, satu topik per poin. */
export const POIN_RISIKO_PENDANAAN: readonly PoinRisiko[] = [
  {
    nomor: 1,
    judul: "Gagal bayar",
    isi: "Peminjam bisa tidak membayar sama sekali. Bila itu terjadi, PINDAI menutup kekurangan dari akun cadangan platform dan pembayaran cair 14 hari setelah jatuh tempo. Bila dana cadangan tidak mencukupi, pokok atau imbal dapat berkurang atau tidak kembali.",
  },
  {
    nomor: 2,
    judul: "Keterlambatan",
    isi: "Pembayaran peminjam bisa lebih lambat dari jadwal. Peminjam yang telat dikenai denda harian 1% untuk 7 hari pertama dan 2% untuk hari ke-8 sampai ke-21. Pembayaran imbal Anda baru cair 14 hari setelah jatuh tempo.",
  },
  {
    nomor: 3,
    judul: "Keuntungan tidak dijamin",
    isi: "Tarif imbal deposito 23,5% untuk pinjaman pribadi; pinjaman konvensional mengikuti aturan bunga OJK maksimal, dan pinjaman syariah mengikuti aturan syariah maksimalnya. Imbal cair 30 hari setelah dana dialokasikan, bisa dipilih bulanan atau di akhir tenor. Angka berlabel perkiraan adalah proyeksi, bukan janji.",
  },
  {
    nomor: 4,
    judul: "Likuiditas dan tenor",
    isi: "Tenor deposito yang tersedia 1, 3, 6, 9, dan 12 bulan. Pokok terkunci sampai jatuh tempo. Penarikan saldo dompet diproses manual oleh admin; saldo terkunci selama masih dalam masa deposit.",
  },
  {
    nomor: 5,
    judul: "Setoran tambahan",
    isi: "Deposito dapat ditambah lagi nantinya. Setoran yang masuk di hari berbeda dihitung dengan hitungan sendiri-sendiri, memakai tarif dan jadwal masing-masing; tidak digabung menjadi satu periode.",
  },
  {
    nomor: 6,
    judul: "Pembayaran imbal manual",
    isi: "Pembayaran imbal dilakukan manual oleh admin, bukan otomatis, sehingga ada jeda waktu pencatatan. Imbal pinjaman dibayar 30 hari setelah dana dialokasikan; bila peminjam telat, ditambah 14 hari lagi lalu baru cair.",
  },
  {
    nomor: 7,
    judul: "Risiko data dan penilaian peminjam",
    isi: "Data dan penilaian peminjam yang tampil di ruang ini bersumber dari informasi yang diberikan peminjam serta catatan PINDAI. Informasi itu bisa tidak lengkap atau tidak akurat, sehingga penilaiannya bisa keliru.",
  },
  {
    nomor: 8,
    judul: "Risiko gadai dan kredit barang",
    isi: "Pada gadai, nilai taksiran barang bisa turun dan barang bisa rusak atau sulit dijual. Pada kredit barang, nilai barang menyusut lebih cepat daripada sisa kewajibannya.",
  },
  {
    nomor: 9,
    judul: "Risiko operasional dan sistem",
    isi: "Gangguan sistem, kesalahan pencatatan, atau keterbatasan layanan bisa menunda pencatatan, pencairan, atau pembayaran imbal. Pembayaran imbal dan penarikan saldo diproses manual oleh admin, sehingga bisa ada jeda waktu.",
  },
  {
    nomor: 10,
    judul: "Risiko hukum dan regulasi",
    isi: "Aturan yang berlaku bisa berubah, termasuk batas bunga OJK dan ketentuan syariah. Perubahan itu dapat memengaruhi tarif imbal, cara penagihan, penyelesaian pinjaman bermasalah, atau hak Anda sebagai pendana.",
  },
  {
    nomor: 11,
    judul: "Status penjaminan",
    isi: "Dana pendanaan dan deposito tidak dijamin oleh LPS atau pihak lain. Bila peminjam telat atau gagal membayar, kekurangan ditutup dari akun cadangan platform dan pembayaran cair 14 hari setelah jatuh tempo. Bila dana cadangan tidak mencukupi, kerugian tetap dapat terjadi; perlindungan dari pihak lain hanya berlaku bila ada perjanjian tertulis yang menyatakannya.",
  },
  {
    nomor: 12,
    judul: "Catatan internal bukan bukti transaksi",
    isi: "Angka di ruang ini adalah catatan internal PINDAI, bukan bukti transaksi, bukan rekening koran, dan bukan tanda terima pembayaran. Setoran, penarikan, dan pembayaran imbal dicatat manual oleh admin setelah mutasi dicocokkan.",
  },
];

/**
 * Kalimat yang harus dicentang pendana sebelum persetujuannya dicatat.
 *
 * Disalin apa adanya ke catatan server saat disetujui, supaya yang tersimpan
 * bukan sekadar nomor versi: kalimat yang dibaca benar-benar ikut tercatat.
 * Kalimatnya ikut berubah bila `RISK_TEXT_VERSION` naik — perubahan bunyi
 * persetujuan selalu berarti versi baru.
 */
export const PERNYATAAN_PERSETUJUAN =
  "Saya sudah membaca seluruh poin risiko di atas. Saya paham dana pendanaan, baik penempatan ke pinjaman maupun deposito berjangka, tidak dijamin, keuntungannya tidak pasti, pokok dana dapat berkurang atau tidak kembali sama sekali, dan dana deposito terkunci sampai jatuh tempo. Saya paham imbal dibayar manual 30 hari setelah dana dialokasikan dan, bila peminjam telat, baru cair 14 hari setelah jatuh tempo. Saya mendanai dengan dana yang siap saya tanggung risikonya.";

/** Catatan kaki singkat yang diletakkan dekat angka keuntungan. */
export const CATATAN_INTERNAL_SINGKAT =
  "Angka ini catatan internal PINDAI, bukan bukti transaksi. Pokok dan keuntungan dapat tidak kembali jika gagal bayar.";
