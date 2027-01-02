/**
 * Uji setoran penempatan di ruang pendana.
 * Run: bun src/components/penyediaDana/AjukanPenempatan.test.ts
 *
 * Komponennya memakai hook Convex, jadi tidak bisa dirender tanpa server.
 * Yang diperiksa di sini: aturan isian yang menahan kiriman sebelum menyentuh
 * jaringan, dan sambungannya ke jalur server yang SUDAH ADA (`requestDeposit`,
 * `myDeposits`, dan antrean pencocokan admin). Perilaku servernya sendiri
 * ditahan `alokasiDana.convex.test.ts`.
 */
import { readFileSync } from "node:fs";

import { validasiSetoran } from "./AjukanPenempatan";

let lulus = 0;
let gagal = 0;
function cek(syarat: boolean, label: string): void {
  if (syarat) lulus += 1;
  else {
    gagal += 1;
    console.error(`FAIL ${label}`);
  }
}

const DASAR = {
  jumlah: 1_000_000,
  tanggal: Date.UTC(2026, 9, 23),
  ukuranBukti: 400_000,
  adaBukti: true,
  sekarang: Date.UTC(2026, 9, 25),
};

// ===== Aturan isian =====
cek(validasiSetoran(DASAR) === null, "isian lengkap diterima");
cek(
  validasiSetoran({ ...DASAR, jumlah: 0 }) !== null,
  "nominal nol ditolak",
);
cek(
  validasiSetoran({ ...DASAR, jumlah: 1_500_000.5 }) !== null,
  "nominal berdesimal ditolak",
);
cek(
  validasiSetoran({ ...DASAR, jumlah: 999_999 }) !== null,
  "nominal di bawah minimal Rp1.000.000 ditolak",
);
cek(
  validasiSetoran({ ...DASAR, jumlah: 500_000_001 }) !== null,
  "nominal di atas batas Rp500.000.000 ditolak",
);
cek(
  validasiSetoran({ ...DASAR, tanggal: DASAR.sekarang + 10 * 60_000 }) !== null,
  "tanggal transfer di masa depan ditolak",
);
cek(
  validasiSetoran({ ...DASAR, tanggal: DASAR.sekarang - 60_000 }) === null,
  "tanggal transfer kemarin tetap diterima",
);
cek(
  validasiSetoran({ ...DASAR, adaBukti: false }) !== null,
  "tanpa bukti transfer ditolak",
);
cek(
  validasiSetoran({ ...DASAR, ukuranBukti: 5_000_001 }) !== null,
  "bukti lebih dari 5 MB ditolak",
);

// ===== Sambungan ke server dan halaman =====
const komponen = readFileSync(
  "src/components/penyediaDana/AjukanPenempatan.tsx",
  "utf8",
);
const halaman = readFileSync("src/pages/PenyediaDana.tsx", "utf8");
const riwayat = readFileSync(
  "src/components/penyediaDana/RiwayatSetoranPendana.tsx",
  "utf8",
);
const banner = readFileSync(
  "src/components/penyediaDana/BannerStatusSetoran.tsx",
  "utf8",
);
const zeroState = readFileSync(
  "src/components/penyediaDana/PenyediaDanaZeroState.tsx",
  "utf8",
);
const pengaturan = readFileSync(
  "src/components/admin/SystemConfigPanel.tsx",
  "utf8",
);

cek(
  komponen.includes("api.alokasiDana.requestDeposit"),
  "setoran dikirim lewat mutation yang sudah teruji",
);
cek(
  komponen.includes("const hasil = await kirimSetoran") &&
    komponen.includes("hasil.nomorReferensi"),
  "hasil requestDeposit ditangkap agar nomor referensi setoran tampil",
);
cek(
  /toast\.success\([\s\S]{0,400}nomor referensi \$\{hasil\.nomorReferensi\}[\s\S]{0,200}menunggu verifikasi/.test(
    komponen,
  ),
  "toast sukses menyebut nomor referensi dan status menunggu verifikasi",
);
cek(
  komponen.includes("api.alokasiDana.myDeposits"),
  "riwayat setoran dibaca dari akun, bukan disimpan di peramban",
);
cek(
  komponen.includes("api.system.getPaymentInstructions"),
  "rekening tujuan dibaca dari pengaturan admin",
);
cek(
  komponen.includes("unggahDokumen"),
  "bukti transfer diunggah lewat helper unggah bersama",
);
cek(
  komponen.includes("instruksi === undefined || !aktif"),
  "tombol setoran terkunci saat setoran manual belum dibuka admin",
);
cek(
  riwayat.includes("menunggu_verifikasi") &&
    riwayat.includes("Menunggu verifikasi") &&
    riwayat.includes("Aktif") &&
    riwayat.includes("Selesai") &&
    riwayat.includes("Ditolak"),
  "status setoran diterjemahkan ke bahasa layar di riwayat",
);
cek(
  /isPendana\s*&&[\s\S]{0,500}<BatasBagian nama="pengajuan penempatan">[\s\S]{0,120}<AjukanPenempatan/.test(
    halaman,
  ),
  "kartu setoran hanya tampil untuk akun pemilik portofolio",
);
cek(
  komponen.includes("statusPersetujuanRisiko") &&
    komponen.includes("perluSetuju") &&
    komponen.includes("bolehSetor"),
  "tombol setoran menunggu persetujuan risiko akun",
);
cek(
  komponen.includes("alokasi: alokasi.map") &&
    komponen.includes("jenisPenempatan: b.jenisPenempatan") &&
    komponen.includes("tenorBulan: b.tenorBulan") &&
    komponen.includes("caraCairKeuntungan: b.caraCair"),
  "rincian alokasi (jenis, nominal, tenor, cara cair) ikut dikirim ke server",
);
cek(
  komponen.includes("hitungProyeksiPenempatan") &&
    komponen.includes("JENIS_PENEMPATAN") &&
    komponen.includes("TENOR_PENEMPATAN") &&
    komponen.includes("CARA_CAIR"),
  "form menampilkan jenis, tenor, cara cair, dan proyeksi imbal dari aturan yang sama dengan server",
);
cek(
  komponen.includes("Tambah alokasi") &&
    komponen.includes("hapusAlokasi") &&
    komponen.includes("MAKS_ALOKASI_PER_SETORAN"),
  "form bisa memecah setoran menjadi beberapa alokasi",
);
cek(
  komponen.includes("nomorKontrak") &&
    komponen.includes("Jatuh tempo terdekat"),
  "layar sukses menampilkan nomor kontrak tiap alokasi",
);
cek(
  komponen.includes("Mode tenor") &&
    komponen.includes("MODE_TENOR") &&
    komponen.includes("LABEL_MODE_TENOR") &&
    komponen.includes("ikuti_pinjaman"),
  "form punya pilihan mode ikuti tenor pinjaman",
);
cek(
  halaman.includes("PinjamanDidanaiSaya"),
  "halaman pendana menampilkan daftar pinjaman yang didanai",
);
cek(
  readFileSync(
    "src/components/admin/AksesPenyediaDanaPanel.tsx",
    "utf8",
  ).includes("PenyaluranDanaPanel"),
  "panel admin punya tab Penyaluran Dana",
);
cek(
  komponen.includes("Minimal {formatRupiah(MIN_SETORAN)}") &&
    !komponen.includes("Minimal Rp100.000"),
  "batas minimal di layar sama dengan batas server (Rp1.000.000)",
);
cek(
  riwayat.includes('metode === "tunai"') && riwayat.includes('"Tunai"'),
  "setoran manual tunai lama tetap tampil dengan label Tunai di riwayat",
);
cek(
  !komponen.includes("—"),
  "copy kartu bebas tanda pisah panjang",
);
cek(
  !komponen.includes('"qris"') && !komponen.includes("referensiTransfer"),
  "form tidak meminta QRIS maupun nomor referensi transfer",
);
cek(
  komponen.includes("Langkah ${langkah} dari 2") &&
    komponen.includes("Lanjut ke transfer") &&
    komponen.includes("Ringkasan setoran"),
  "form setoran dua langkah dengan ringkasan sebelum transfer",
);
cek(
  komponen.includes("Setoran terkirim") &&
    komponen.includes("Salin nomor referensi") &&
    komponen.includes("Lihat riwayat setoran"),
  "layar sukses menampilkan nomor referensi dan langkah berikutnya",
);
cek(
  komponen.includes("Pratinjau bukti transfer") &&
    komponen.includes('role="alert"') &&
    komponen.includes("aria-invalid"),
  "unggah bukti punya pratinjau dan galat inline yang aksesibel",
);
cek(
  komponen.includes("bukan deposito perbankan") &&
    komponen.includes("tidak dijamin LPS"),
  "batas deposito pendana dijelaskan di dekat tombol dan formulir",
);
cek(
  komponen.includes("/pendana/panduan") &&
    zeroState.includes("/pendana/panduan") &&
    banner.includes("menunggu verifikasi"),
  "panduan ditautkan di zero-state, kartu, dan layar sukses",
);
cek(
  /tampilkanKartu=\{tabUtama === "setoran"\}/.test(halaman) &&
    halaman.includes("PenyediaDanaZeroState") &&
    halaman.includes("BannerStatusSetoran"),
  "halaman memakai tab utama, zero-state, dan banner status setoran",
);
cek(
  halaman.includes("pendanaAktif === true") &&
    halaman.includes("user?.pendanaAktif"),
  "gerbang UI pendana mengikuti penanda pendanaAktif dari server",
);
cek(
  pengaturan.includes('upd("manualDepositEnabled"') &&
    pengaturan.includes("cfg-deposit-manual"),
  "admin punya sakelar penerimaan setoran manual",
);

const jumlah = lulus + gagal;
console.log(`AjukanPenempatan.test: ${lulus}/${jumlah} lulus`);
if (gagal > 0) process.exit(1);
