/** Run: bun src/lib/kontrakPenempatan.test.ts */
import { susunKontrakPenempatan } from "./kontrakPenempatan";
import { susunPdfResmi, teksPdf } from "./pdfSederhana";

let passed = 0;
let failed = 0;
function cek(syarat: boolean, label: string): void {
  if (syarat) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${label}`);
  }
}

const dasar = {
  nomorKontrak: "KPT-20270102-ABCD",
  nomorReferensi: "DEP-20270102-EFGH",
  namaPendana: "Pendana Uji",
  jenisPenempatan: "pribadi" as const,
  jumlah: 1_000_000,
  tenorBulan: 6,
  tarifPersenPerSiklus: 23.5,
  caraCairKeuntungan: "akhir" as const,
  tanggalTransfer: Date.UTC(2027, 0, 1, 17, 0),
  jatuhTempo: Date.UTC(2027, 6, 1, 17, 0),
  proyeksiImbal: 1_410_000,
  dibuatPada: Date.UTC(2027, 0, 2, 2, 0),
  dibayarkan: 0,
};

const pribadi = teksPdf(susunPdfResmi(susunKontrakPenempatan(dasar)));
cek(pribadi.includes("KPT-20270102-ABCD"), "nomor kontrak tercetak");
cek(pribadi.includes("DEP-20270102-EFGH"), "nomor referensi setoran tercetak");
cek(pribadi.includes("Pinjaman Pribadi"), "jenis penempatan tercetak");
cek(pribadi.includes("6 bulan"), "tenor tercetak");
cek(pribadi.includes("23,5%"), "tarif tercetak");
cek(pribadi.includes("Cair penuh di akhir tenor"), "cara cair tercetak");
cek(pribadi.includes("Rp 1.000.000"), "nominal tercetak");
cek(pribadi.includes("Rp 1.410.000"), "proyeksi imbal tercetak");
cek(pribadi.includes("bukan jaminan"), "penyangkalan jaminan tercetak");
cek(pribadi.includes("tidak dijamin oleh LPS") || pribadi.includes("tidak dijamin"), "status LPS tercetak");
cek(pribadi.includes("PSrE"), "catatan tanda tangan elektronik tercetak");
cek(pribadi.includes("23,5% / 23,5% / 24% / 24,5% / 25%"), "klausul tarif bertingkat Pribadi tercetak");

const konvensional = teksPdf(
  susunPdfResmi(
    susunKontrakPenempatan({
      ...dasar,
      nomorKontrak: "KPT-20270102-KONV",
      jenisPenempatan: "konvensional",
      tenorBulan: 12,
      tarifPersenPerSiklus: 1.9583,
      marginPersenPerSiklus: 2.5,
      proyeksiImbal: 235_008,
    }),
  ),
);
cek(konvensional.includes("Pinjaman Konvensional"), "kontrak konvensional menyebut jenis");
cek(konvensional.includes("Marjin pinjaman acuan"), "kontrak konvensional memuat marjin");
cek(konvensional.includes("2,5%"), "marjin 2,5% per bulan tercetak");
cek(konvensional.includes("47 : 13"), "pembagian 47:13 tercetak");

const syariah = teksPdf(
  susunPdfResmi(
    susunKontrakPenempatan({
      ...dasar,
      nomorKontrak: "KPT-20270102-SYAR",
      jenisPenempatan: "syariah",
      tenorBulan: 9,
      tarifPersenPerSiklus: 1.2533,
      marginPersenPerSiklus: 1.6,
      proyeksiImbal: 112_806,
      dibuatPada: Date.UTC(2027, 0, 2, 2, 0),
    }),
  ),
);
cek(syariah.includes("Pinjaman Syariah"), "kontrak syariah menyebut jenis");
cek(syariah.includes("1,6%"), "marjin syariah 1,6% tercetak");
cek(syariah.includes("ta'zir") || syariah.includes("ta\u2019zir"), "klausul ta'zir tercetak");
cek(syariah.includes("disumbangkan"), "ta'zir disumbangkan tercetak");

// Mode ikuti pinjaman: kontrak terbit tanpa tenor; jadwal menyusul saat penyaluran.
const ikuti = teksPdf(
  susunPdfResmi(
    susunKontrakPenempatan({
      ...dasar,
      nomorKontrak: "KPT-20270102-IKUTI",
      jenisPenempatan: "konvensional",
      tenorBulan: null,
      tarifPersenPerSiklus: null,
      marginPersenPerSiklus: null,
      jatuhTempo: null,
      proyeksiImbal: 0,
    }),
  ),
);
cek(ikuti.includes("Mengikuti tenor pinjaman"), "kontrak ikuti pinjaman menyebut tenor mengikuti");
cek(ikuti.includes("Menunggu penyaluran"), "kontrak ikuti pinjaman menyebut menunggu penyaluran");
cek(ikuti.includes("KPT-20270102-IKUTI"), "nomor kontrak ikuti pinjaman tercetak");

if (failed > 0) {
  console.error(`\n${failed} gagal, ${passed} lulus`);
  throw new Error(`${failed} tes kontrak penempatan gagal`);
}
console.log(`kontrakPenempatan: ${passed} lulus`);
