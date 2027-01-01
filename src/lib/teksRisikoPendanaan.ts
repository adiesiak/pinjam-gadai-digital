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
 * Versi 4 (1 Jan 2027): diselaraskan dengan aturan yang berlaku sekarang —
 * pinjaman siklus pendana 30 hari dengan porsi 47 : 13, deposito pendana
 * berjangka (pokok terkunci sampai jatuh tempo, tenor x 30 hari, imbal per
 * siklus), saldo dompet dengan penarikan manual oleh admin, dan akun cadangan
 * platform yang bukan jaminan. Persetujuan versi lama tidak lagi mewakili teks
 * yang dibaca sekarang.
 */
export const RISK_TEXT_VERSION = 4;

/** Id jangkar panel risiko, dipakai tombol "Baca selengkapnya" di banner. */
export const ANCHOR_RISIKO_PENDANAAN = "risiko-pendanaan";

/** Judul panel risiko. */
export const JUDUL_RISIKO_PENDANAAN = "Risiko pendanaan";

/** Teks banner di bawah judul halaman. Tidak bisa ditutup permanen. */
export const TEKS_BANNER_RISIKO =
  "Semua bentuk pendanaan mengandung risiko. Baik penempatan dana ke pinjaman maupun deposito pendana tidak memberikan keuntungan yang pasti. Peminjam dapat terlambat atau gagal membayar, dan deposito berjangka terkunci sampai jatuh tempo. Keuntungan maupun pokok dana dapat berkurang atau tidak kembali sama sekali. Angka estimasi di halaman ini bukan jaminan. Danai hanya dengan dana yang siap Anda tanggung risikonya.";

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
    isi: "Peminjam bisa tidak membayar sama sekali. Bila itu terjadi, pokok dana yang Anda danai dan imbalnya dapat tidak kembali. Pada siklus 30 hari, kekurangan dapat ditutup lebih dulu dari akun cadangan platform, tetapi cadangan itu bukan jaminan bahwa pokok selalu kembali.",
  },
  {
    nomor: 2,
    judul: "Keterlambatan",
    isi: "Pembayaran peminjam bisa lebih lambat dari jadwal. Siklus pendana 30 hari tetap jatuh tempo sesuai jadwalnya; bila peminjam belum membayar penuh, kekurangan ditutup dari akun cadangan platform dan pemulihan berikutnya masuk kembali ke cadangan itu.",
  },
  {
    nomor: 3,
    judul: "Keuntungan tidak dijamin",
    isi: "Angka imbal berlabel perkiraan adalah hitungan atas pinjaman yang masih berjalan atau proyeksi deposito menurut tarif tenor saat setoran, bukan janji. Imbal pinjaman dicairkan pada jatuh tempo siklus 30 hari, bukan menunggu peminjam melunasi lebih awal; imbal deposito mengikuti jadwal siklus tenor. Bila pemulihan gagal, imbal tetap dapat berkurang atau tidak terbayar.",
  },
  {
    nomor: 4,
    judul: "Likuiditas dan tenor",
    isi: "Dana deposito berjangka terkunci sampai jatuh tempo (tenor x 30 hari dari hari alokasi) dan tidak bisa ditarik lebih awal. Saldo dompet hanya dapat ditarik lewat permintaan penarikan yang dikunci lalu ditransfer manual oleh admin; tidak ada penarikan bebas seperti rekening tabungan.",
  },
  {
    nomor: 5,
    judul: "Konsentrasi",
    isi: "Satu pinjaman didanai satu pendana, jadi seluruh pokok pada satu pinjaman tertahan pada satu peminjam. Pada deposito berjangka, pokok belum dialokasikan ke pinjaman dan terkonsentrasi pada kewajiban PINDAI sampai jatuh tempo.",
  },
  {
    nomor: 6,
    judul: "Porsi platform 21,67% dari marjin",
    isi: "Marjin pinjaman dibagi 47 : 13. Platform menerima 21,67% dari marjin, sehingga keuntungan bersih Anda adalah 78,33% dari marjin. Pada pinjaman harian atau tenor di bawah 30 hari acuan marjinnya 30% flat; pada pinjaman bulanan, gadai, kredit barang, dan syariah mengikuti tarif produk masing-masing. Porsi ini bukan biaya layanan atau biaya admin; keduanya pos terpisah di luar pembagian marjin.",
  },
  {
    nomor: 7,
    judul: "Risiko data dan penilaian peminjam",
    isi: "Skor kepercayaan dan identitas peminjam bersumber dari informasi yang diberikan peminjam serta catatan PINDAI. Informasi itu bisa tidak lengkap atau tidak akurat, sehingga penilaiannya bisa keliru.",
  },
  {
    nomor: 8,
    judul: "Risiko gadai dan kredit barang",
    isi: "Pada gadai, nilai taksiran barang bisa turun dan barang bisa rusak atau sulit dijual. Pada kredit barang, nilai barang menyusut lebih cepat daripada sisa kewajibannya.",
  },
  {
    nomor: 9,
    judul: "Risiko operasional dan sistem",
    isi: "Gangguan sistem, kesalahan pencatatan, atau keterbatasan layanan bisa menunda pencatatan, pencairan, atau pembayaran imbal. Setoran dan penarikan diproses manual oleh admin setelah mutasi dicocokkan, sehingga bisa ada jeda waktu.",
  },
  {
    nomor: 10,
    judul: "Risiko hukum dan regulasi",
    isi: "Aturan yang berlaku bisa berubah. Perubahan itu dapat memengaruhi cara penagihan, penyelesaian pinjaman bermasalah, atau hak Anda sebagai pendana.",
  },
  {
    nomor: 11,
    judul: "Status penjaminan",
    isi: "Dana pendanaan dan deposito tidak dijamin oleh LPS atau pihak lain; akun cadangan platform bukan jaminan. Perlindungan hanya berlaku bila ada perjanjian tertulis yang menyatakannya.",
  },
  {
    nomor: 12,
    judul: "Catatan internal bukan bukti transaksi",
    isi: "Angka di ruang ini adalah catatan internal PINDAI, bukan bukti transaksi, bukan rekening koran, dan bukan tanda terima pembayaran. Setoran, deposito, dan penarikan dicatat manual setelah admin mencocokkan mutasi.",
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
  "Saya sudah membaca seluruh poin risiko di atas. Saya paham dana pendanaan, baik penempatan ke pinjaman maupun deposito berjangka, tidak dijamin, keuntungannya tidak pasti, pokok dana dapat berkurang atau tidak kembali sama sekali, dan dana deposito terkunci sampai jatuh tempo. Saya mendanai dengan dana yang siap saya tanggung risikonya.";

/** Catatan kaki singkat yang diletakkan dekat angka keuntungan. */
export const CATATAN_INTERNAL_SINGKAT =
  "Angka ini catatan internal PINDAI, bukan bukti transaksi. Pokok dan keuntungan dapat tidak kembali jika terjadi gagal bayar.";
