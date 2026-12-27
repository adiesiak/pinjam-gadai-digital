/**
 * Uji render panel "Deposito & proyeksi imbal" di ruang pendana.
 * Run: bun src/components/penyediaDana/DepositoPendana.render.test.tsx
 *
 * Yang dijaga:
 *  1. setoran Rp2.000.000 tenor 1 bulan tampil sebagai pokok berjalan
 *     Rp2.000.000, proyeksi imbal Rp470.000, dan jatuh tempo 25 Jan 2027;
 *  2. status "Berjalan" terbaca dan proyeksi diberi label "bukan jaminan";
 *  3. panel menyatakan batasnya: deposito belum dialokasikan ke pinjaman
 *     peminjam, jadi tidak dicampur ke "Dana tersalurkan (pinjaman + gadai)";
 *  4. akun tanpa deposito tidak menampilkan panel (tidak ada lompatan layout);
 *  5. halaman ruang pendana benar-benar memasang panel ini dan membaca
 *     `api.alokasiDana.depositoSaya`.
 */
import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";

import {
  DepositoPendana,
  type DataDepositoPendana,
} from "./DepositoPendana";
import { tanggalRingkas } from "@/pages/penyedia-dana/format";

let lulus = 0;
let gagal = 0;
function cek(syarat: boolean, label: string): void {
  if (syarat) lulus += 1;
  else {
    gagal += 1;
    console.error(`FAIL ${label}`);
  }
}
function ada(html: string, teks: string, label: string): void {
  cek(html.includes(teks), `${label} (memuat "${teks}")`);
}
function tidakAda(html: string, teks: string, label: string): void {
  cek(!html.includes(teks), `${label} (tidak memuat "${teks}")`);
}

const SEKARANG = Date.UTC(2026, 11, 27, 4, 0, 0);
const JATUH_TEMPO = Date.UTC(2027, 0, 25, 16, 6, 26);
const MULAI = Date.UTC(2026, 11, 26, 16, 6, 26);

const CAROLA: DataDepositoPendana = {
  sekarang: SEKARANG,
  baris: [
    {
      _id: "dep-1",
      nomorReferensi: "DEP-20261226-WML5",
      jumlah: 2_000_000,
      tenorBulan: 1,
      tarifPersenPerSiklus: 23.5,
      caraCairKeuntungan: "akhir",
      dikreditkanPada: MULAI,
      jatuhTempo: JATUH_TEMPO,
      adalahDeposito: true,
      tahap: "berjalan",
      berjalan: true,
      mulaiPada: MULAI,
      sisaHari: 30,
      proyeksiImbal: 470_000,
      imbalDibayarkan: 0,
      sisaImbal: 470_000,
      imbalSeharusnya: 0,
    },
  ],
  ringkasan: {
    jumlahAktif: 1,
    pokokBerjalan: 2_000_000,
    proyeksiImbal: 470_000,
    totalProyeksiImbal: 470_000,
    totalDiterima: 2_470_000,
    imbalDibayarkan: 0,
    jatuhTempoTerdekat: JATUH_TEMPO,
  },
};

const html = renderToStaticMarkup(<DepositoPendana data={CAROLA} />);

// ===== Identitas panel =====
ada(html, "Deposito &amp; proyeksi imbal", "judul panel");
ada(html, "1 deposito berjalan", "jumlah deposito berjalan");
ada(html, 'id="deposito"', "penanda bagian untuk tautan");

// ===== Angka yang diminta =====
ada(html, "Pokok deposito berjalan", "label pokok berjalan");
ada(html, "Rp 2.000.000", "pokok Rp2.000.000 tampil");
ada(html, "Proyeksi imbal", "label proyeksi imbal");
ada(html, "Rp 470.000", "proyeksi imbal Rp470.000 tampil");
ada(
  html,
  "Jatuh tempo terdekat",
  "label jatuh tempo terdekat",
);
ada(
  html,
  tanggalRingkas(JATUH_TEMPO),
  "tanggal jatuh tempo (25 Jan 2027) tampil",
);
ada(html, "Total diterima saat jatuh tempo", "label total diterima");
ada(html, "Rp 2.470.000", "total pokok + sisa imbal tampil");

// ===== Status dan rincian setoran =====
ada(html, "DEP-20261226-WML5", "nomor referensi setoran tampil");
ada(html, "Tenor 1 bulan", "tenor tampil");
ada(html, "23.5% per", "tarif per siklus tampil");
ada(html, "pokok + seluruh imbal di akhir", "cara cair di akhir dijelaskan");
ada(html, "Berjalan", "status berjalan tampil");
ada(html, "Proyeksi imbal", "rincian proyeksi per setoran tampil");
ada(
  html,
  "bukan jaminan",
  "proyeksi diberi label bukan jaminan",
);
ada(
  html,
  "belum dialokasikan ke pinjaman peminjam",
  "batas deposito terhadap dana tersalurkan dinyatakan",
);
ada(
  html,
  "Dana tersalurkan (pinjaman",
  "panel merujuk nama kartu dana tersalurkan",
);
tidakAda(html, "undefined", "tanpa undefined");
tidakAda(html, "NaN", "tanpa NaN");
tidakAda(html, "[object Object]", "tanpa [object Object]");

// ===== Tanpa deposito: panel tidak dirender =====
const kosong = renderToStaticMarkup(
  <DepositoPendana
    data={{
      sekarang: SEKARANG,
      baris: [],
      ringkasan: {
        jumlahAktif: 0,
        pokokBerjalan: 0,
        proyeksiImbal: 0,
        totalProyeksiImbal: 0,
        totalDiterima: 0,
        imbalDibayarkan: 0,
        jatuhTempoTerdekat: null,
      },
    }}
  />,
);
cek(kosong === "", "tanpa deposito, panel tidak dirender");
cek(
  renderToStaticMarkup(<DepositoPendana data={undefined} />) === "",
  "saat data belum dimuat, panel tidak dirender",
);

// ===== Setoran menunggu verifikasi =====
const menunggu = renderToStaticMarkup(
  <DepositoPendana
    data={{
      sekarang: SEKARANG,
      baris: [
        {
          ...CAROLA.baris[0],
          _id: "dep-2",
          nomorReferensi: "DEP-MENUNGGU",
          tahap: "menunggu",
          berjalan: false,
          sisaHari: 0,
          dikreditkanPada: null,
          mulaiPada: null,
        },
      ],
      ringkasan: {
        jumlahAktif: 0,
        pokokBerjalan: 0,
        proyeksiImbal: 0,
        totalProyeksiImbal: 0,
        totalDiterima: 0,
        imbalDibayarkan: 0,
        jatuhTempoTerdekat: null,
      },
    }}
  />,
);
ada(menunggu, "Belum ada deposito yang sedang berjalan", "keadaan belum aktif");
ada(menunggu, "Menunggu verifikasi", "status menunggu verifikasi tampil");
ada(menunggu, "DEP-MENUNGGU", "setoran menunggu tetap tampil di daftar");
tidakAda(menunggu, "Pokok deposito berjalan", "ringkasan aktif tidak tampil");

// ===== Halaman ruang pendana memasang panel ini =====
const halaman = readFileSync("src/pages/PenyediaDana.tsx", "utf8");
cek(
  halaman.includes("api.alokasiDana.depositoSaya"),
  "halaman membaca query deposito pendana",
);
cek(
  halaman.includes("<DepositoPendana data={depositoSaya} />"),
  "halaman memasang panel deposito",
);
cek(
  halaman.includes('label="Deposito berjalan (pokok terkunci)"'),
  "ringkasan atas menampilkan pokok deposito berjalan",
);
cek(
  halaman.includes('label="Proyeksi imbal deposito (perkiraan)"'),
  "ringkasan atas menampilkan proyeksi imbal deposito",
);
cek(
  halaman.includes('label="Dana tersalurkan (pinjaman + gadai)"'),
  "kartu dana tersalurkan tetap menghitung pinjaman + gadai",
);

// Riwayat setoran ikut menampilkan proyeksi imbal.
const ajukan = readFileSync(
  "src/components/penyediaDana/AjukanPenempatan.tsx",
  "utf8",
);
cek(
  ajukan.includes("d.adalahDeposito &&") &&
    ajukan.includes("d.proyeksiImbal > 0") &&
    ajukan.includes('d.status !== "ditolak"'),
  "riwayat setoran menampilkan proyeksi imbal untuk setoran ber-tenor",
);
cek(
  ajukan.includes("tanggalRingkas(d.jatuhTempo)"),
  "riwayat setoran menampilkan jatuh tempo",
);

const jumlah = lulus + gagal;
console.log(`DepositoPendana.render.test: ${lulus}/${jumlah} lulus`);
if (gagal > 0) process.exit(1);
