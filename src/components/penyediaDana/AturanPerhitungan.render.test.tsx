/**
 * Uji render panel "Aturan perhitungan" di ruang pendana.
 * Run: bun src/components/penyediaDana/AturanPerhitungan.render.test.tsx
 *
 * Yang dijaga:
 * 1. skema pendana dinyatakan TETAP: tenor 30 hari, Imbal Hasil 30% flat, dan
 *    angkanya tidak mengikuti tenor/bunga/perpanjangan nasabah;
 * 2. rincian tenor nasabah (7/14/28) tidak lagi muncul di panel pendana;
 * 3. istilah, dasar biaya platform, dan penyangkalan risiko tetap terbaca;
 * 4. klaim yang tidak bisa dibuktikan tidak kembali.
 * 5. peran "pendana" menjelaskan uang masuk, hari alokasi, dan proyeksi imbal
 *    tanpa menyebut "Dana tersalurkan"; peran "pengelola" (bawaan) tetap
 *    memakai tujuh judul lama.
 */
import { renderToStaticMarkup } from "react-dom/server";

import { AturanPerhitungan } from "./AturanPerhitungan";

let passed = 0;
let failed = 0;
function ok(syarat: boolean, label: string): void {
  if (syarat) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${label}`);
  }
}
function ada(html: string, teks: string, label: string): void {
  ok(html.includes(teks), `${label} (memuat "${teks}")`);
}
function tidakAda(html: string, teks: string, label: string): void {
  ok(!html.includes(teks), `${label} (tidak memuat "${teks}")`);
}
function bersih(html: string, label: string): void {
  ok(!html.includes("undefined"), `${label} tanpa "undefined"`);
  ok(!html.includes("[object Object]"), `${label} tanpa "[object Object]"`);
  ok(!html.includes("NaN"), `${label} tanpa "NaN"`);
}

const SEMUA = [1, 2, 3, 4, 5, 6, 7, 8];
const html = renderToStaticMarkup(<AturanPerhitungan bukaAwal={SEMUA} />);

// ===== Judul + ringkasan skema tetap =====
ada(html, "Aturan perhitungan", "judul panel");
ada(
  html,
  "siklus 30 hari · porsi pendana 78,33% · porsi platform 21,67%",
  "porsi margin disebut di kepala panel",
);
tidakAda(html, "potongan admin", "istilah lama tidak tertinggal");
tidakAda(html, "keuntungan admin", "istilah keuntungan admin tidak dipakai");
ada(html, "Buka aturan yang ingin Anda periksa", "cara memakai panel dijelaskan");
ok(
  (html.match(/data-slot="accordion-item"/g) ?? []).length === 8,
  "delapan aturan, tidak lebih",
);

// ===== Tiap aturan terisi =====
for (const judul of [
  "Porsi pendana 78,33% dari marjin",
  "Porsi platform (21,67%)",
  "Jenis penempatan dan tarif imbal",
  "Dibukukan (lunas) vs Perkiraan (belum lunas)",
  "Dana tersalurkan dan masih berjalan",
  "Tenor penempatan 1/3/6/9/12",
  "Waktu pencairan siklus",
  "Cara membaca kolom dan baris total",
]) {
  ada(html, judul, `judul aturan "${judul}"`);
}

// 1. Skema tetap: contoh 1 juta → 300 ribu → 1,3 juta.
ada(html, "30% flat", "imbal hasil dinyatakan flat 30%");
ada(html, "Rp 1.000.000", "contoh pokok disebut");
ada(html, "Rp 300.000", "contoh Imbal Hasil 30% disebut");
ada(html, "Rp 1.300.000", "contoh total pengembalian disebut");
ada(html, "tidak berubah", "sifat tetap dinyatakan");
ada(html, "memperpanjang tenor", "perpanjangan disebut tidak mengubah hak");
ada(html, "mencicil pokok", "cicil pokok disebut tidak mengubah hak");
ada(html, "satu pinjaman = satu pendana", "model alokasi disebut");

// Tidak ada lagi rincian tenor/bunga nasabah di panel pendana.
for (const teks of [
  "7 hari 30%",
  "14 hari 35%",
  "28 hari 40%",
  "Di bawah Rp500.000",
  "Rp500.000 sampai Rp999.999",
  "7, 14, atau 28 hari",
]) {
  tidakAda(html, teks, `rincian tenor nasabah "${teks}" tidak tampil`);
}

// 2. Biaya platform.
ada(html, "21,67%</strong> dari", "porsi platform disebut");
ada(html, "marjin pinjaman", "dasar porsi platform: marjin pinjaman");
ada(html, "pokok kembali utuh", "konsekuensi biaya pada pokok dijelaskan");
ada(html, "bukan jaminan", "biaya platform tidak diklaim sebagai jaminan");
ada(html, "tidak dijamin oleh LPS", "status penjaminan dinyatakan apa adanya");
ada(html, "Risiko pendanaan", "pembaca diarahkan ke bagian risikonya");

// 3. Istilah inti halaman.
ada(html, "Dibukukan (lunas)", "istilah dibukukan memakai label tabel");
ada(html, "Perkiraan (belum lunas)", "istilah perkiraan memakai label tabel");
ada(html, "sudah final dan menjadi haknya", "arti dibukukan dijelaskan");
ada(html, "belum menjadi uang pendana", "arti perkiraan dijelaskan");

// 4. Modal vs pokok yang belum kembali.
ada(html, "Dana tersalurkan", "dana tersalurkan dijelaskan");
ada(html, "Masih berjalan", "masih berjalan dijelaskan");
ada(html, "catatan penyaluran, bukan laba", "dana tersalurkan dibedakan dari laba");

// 5. Tenor pendana 30 hari, bukan tenor pinjaman nasabah.
ada(html, "30 hari", "tenor acuan pendana disebut");
ada(html, "1, 3, 6, 9, dan 12 bulan", "tenor penempatan baru disebut");
ada(html, "admin menyalurkan ke", "penyaluran ke pinjaman sejenis dijelaskan");
ada(html, "Ikuti tenor pinjaman", "mode ikuti tenor pinjaman dijelaskan");
ada(html, "Tenor 8 bulan hanya dibaca untuk kontrak lama", "tenor 8 bulan hanya kontrak lama");
ada(html, "mengubah nominal, status, maupun tanggal siklus hak pendana", "keterpisahan dinyatakan");

// 6. Waktu pencairan siklus dan batas jaminannya.
ada(html, "jatuh tempo siklus 30 hari", "waktu pencairan siklus disebut");
ada(html, "bukan bukti mutasi bank", "catatan transfer dibedakan dari bukti mutasi");
ada(html, "14 hari setelah jatuh tempo", "masa tunggu 14 hari untuk yang telat disebut");
ada(html, "tepat waktu", "pembayaran tepat waktu dibedakan dari yang telat");

// 6b. Jenis penempatan dan tarif baru.
ada(html, "Jenis penempatan dan tarif imbal", "aturan jenis penempatan ada");
ada(html, "Pinjaman Pribadi", "jenis Pribadi disebut");
ada(html, "Pinjaman Konvensional", "jenis Konvensional disebut");
ada(html, "Pinjaman Syariah", "jenis Syariah disebut");
ada(html, "23,5%", "tarif Pribadi 23,5% disebut");
ada(html, "bertingkat", "tarif bertingkat Pribadi disebut");
ada(html, "1,50-2,50% per bulan", "marjin Konvensional mengikuti bank/Kredivo");
ada(html, "1,60% per bulan", "marjin Syariah disebut");
ada(html, "disumbangkan ke dana sosial", "ta'zir syariah disumbangkan");
ada(html, "47 : 13", "pembagian 47:13 disebut");

// 7. Cara membaca tabel.
ada(html, "baris total menjumlahkan baris yang sedang tampil", "baris total dijelaskan");
ada(html, "bukan klaim total sepanjang masa", "batas cakupan angka dinyatakan");

bersih(html, "markup panel aturan");

// ===== Klaim terlarang =====
tidakAda(html, "14 hari kerja", "tidak ada janji cair dalam 14 hari kerja");
ok(!html.toLowerCase().includes("asuransi"), "tidak ada klaim asuransi");
tidakAda(html, "jaminan pokok", "tidak ada klaim jaminan pokok");
tidakAda(html, "pasti untung", "tidak ada klaim keuntungan pasti");
{
  const kalimat = html.split(/[.!?]/).filter((s) => s.includes("jaminan"));
  ok(kalimat.length > 0, "kata jaminan masih dipakai untuk menyangkal");
  ok(
    kalimat.every((s) => s.includes("bukan jaminan") || s.includes("tidak dijamin")),
    'kata "jaminan" hanya muncul dalam bentuk penyangkalan',
  );
}

// ===== Tertutup secara bawaan =====
{
  const tertutup = renderToStaticMarkup(<AturanPerhitungan />);
  ada(tertutup, "Aturan perhitungan", "judul terlihat saat tertutup");
  ada(
    tertutup,
    "siklus 30 hari · porsi pendana 78,33% · porsi platform 21,67%",
    "ringkasan skema terbaca tanpa membuka panel",
  );
  ada(tertutup, 'aria-expanded="false"', "tombol menyatakan keadaan tertutup");
  ada(tertutup, ">Buka<", "satu tindakan untuk membukanya");
  ok(!tertutup.includes("bukan jaminan"), "isi aturan tidak mendorong halaman ke bawah");
}

// ===== Porsi margin tetap, tanpa pengaturan biaya lama =====
{
  const lain = renderToStaticMarkup(<AturanPerhitungan bukaAwal={SEMUA} />);
  ada(lain, "21,67%</strong> dari", "porsi platform tetap 21,67%");
  ada(
    lain,
    "siklus 30 hari · porsi pendana 78,33% · porsi platform 21,67%",
    "porsi tetap sama di setiap render",
  );
  tidakAda(lain, "pengaturan biaya lama", "tidak ada rujukan ke tarif lama");
  bersih(lain, "markup panel aturan");
}

// ===== Peran pendana: uang masuk, hari alokasi, proyeksi imbal =====
{
  const pendana = renderToStaticMarkup(
    <AturanPerhitungan peran="pendana" bukaAwal={SEMUA} />,
  );
  ok(
    (pendana.match(/data-slot="accordion-item"/g) ?? []).length === 8,
    "peran pendana tetap punya delapan aturan",
  );
  ada(
    pendana,
    "Uang masuk dari pendana dan proyeksi imbal",
    "aturan keempat pendana berjudul uang masuk dan proyeksi imbal",
  );
  ada(pendana, "semua setoran yang sudah terverifikasi", "uang masuk adalah setoran terverifikasi");
  ada(pendana, "Hari alokasi", "hari alokasi dijelaskan untuk pendana");
  ada(
    pendana,
    "ditambah tenor × 30 hari",
    "jatuh tempo dihitung dari hari alokasi ditambah tenor 30 hari",
  );
  ada(pendana, "perkiraan, bukan jaminan", "proyeksi imbal diberi batas bukan jaminan");
  ada(pendana, "Proyeksi imbal pinjaman", "proyeksi imbal pinjaman dibedakan dari nisbah syariah");
  ada(pendana, "Setoran boleh dipecah", "pemecahan setoran dijelaskan");
  ada(pendana, "nomor kontrak sendiri", "kontrak per alokasi dijelaskan");
  ada(pendana, "Rp 1.000.000", "minimal alokasi Rp1.000.000 disebut");
  ada(pendana, "Pinjaman Pribadi", "jenis penempatan disebut pada peran pendana");
  tidakAda(
    pendana,
    "Dana tersalurkan",
    "istilah Dana tersalurkan tidak dipakai pada panel aturan pendana",
  );
  {
    const kalimat = pendana.split(/[.!?]/).filter((s) => s.includes("jaminan"));
    ok(kalimat.length > 0, "kata jaminan tetap dipakai untuk menyangkal pada peran pendana");
    ok(
      kalimat.every((s) => s.includes("bukan jaminan") || s.includes("tidak dijamin")),
      'kata "jaminan" pada peran pendana hanya muncul dalam bentuk penyangkalan',
    );
  }
  bersih(pendana, "markup panel aturan untuk pendana");
}

console.log(`AturanPerhitungan.render.test: ${passed} lulus, ${failed} gagal`);
if (failed > 0) process.exit(1);
