/**
 * Uji render panel "Deposito & proyeksi imbal" di ruang pendana.
 * Run: bun src/components/penyediaDana/DepositoPendana.render.test.tsx
 *
 * Yang dijaga:
 *  1. setoran Rp2.000.000 tenor 1 bulan tampil sebagai pokok berjalan
 *     Rp2.000.000, proyeksi imbal Rp470.000, dan jatuh tempo 25 Jan 2027;
 *  2. "Uang masuk dari pendana" menampilkan total setoran terverifikasi
 *     (`totalUangMasuk`), bukan pokok yang sedang terkunci;
 *  3. setiap baris menyebut "Hari alokasi" dari `mulaiPada`/`tanggalAlokasi`,
 *     status "Berjalan" terbaca, dan proyeksi diberi label "bukan jaminan";
 *  4. panel menyatakan batasnya: deposito belum dialokasikan ke pinjaman
 *     peminjam dan tidak menyebut "Dana tersalurkan" di permukaan pendana;
 *  5. akun tanpa deposito tidak menampilkan panel (tidak ada lompatan layout);
 *  6. halaman ruang pendana benar-benar memasang panel ini dan membaca
 *     `api.alokasiDana.depositoSaya`, sementara blok "Dana tersalurkan
 *     (pinjaman + gadai)" tetap ada untuk admin dan pemantau.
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
      tanggalAlokasi: MULAI,
      mulaiPada: MULAI,
      sisaHari: 30,
      proyeksiImbal: 470_000,
      imbalDibayarkan: 0,
      sisaImbal: 470_000,
      imbalSeharusnya: 0,
    },
  ],
  ringkasan: {
    totalUangMasuk: 2_500_000,
    totalUangMasukDeposito: 2_000_000,
    jumlahUangMasuk: 2,
    setoranMenunggu: 0,
    nominalMenunggu: 0,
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
ada(html, "Uang masuk dari pendana", "label uang masuk dari pendana");
ada(html, "Rp 2.500.000", "total uang masuk Rp2.500.000 tampil");
ada(
  html,
  "2 setoran terverifikasi sudah masuk",
  "jumlah setoran terverifikasi dijelaskan",
);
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
ada(html, "Hari alokasi", "label hari alokasi tampil per baris");
ada(
  html,
  `Hari alokasi ${tanggalRingkas(MULAI)}`,
  "hari alokasi memakai tanggal yang ditetapkan admin",
);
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
  "batas deposito terhadap pinjaman peminjam dinyatakan",
);
tidakAda(
  html,
  "Dana tersalurkan",
  "permukaan pendana tidak lagi menyebut dana tersalurkan",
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
        totalUangMasuk: 0,
        totalUangMasukDeposito: 0,
        jumlahUangMasuk: 0,
        setoranMenunggu: 0,
        nominalMenunggu: 0,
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
          tanggalAlokasi: null,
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
        totalUangMasuk: 0,
        totalUangMasukDeposito: 0,
        jumlahUangMasuk: 0,
        setoranMenunggu: 1,
        nominalMenunggu: 2_000_000,
      },
    }}
  />,
);
ada(menunggu, "Belum ada deposito yang sedang berjalan", "keadaan belum aktif");
ada(menunggu, "Menunggu verifikasi", "status menunggu verifikasi tampil");
ada(menunggu, "DEP-MENUNGGU", "setoran menunggu tetap tampil di daftar");
tidakAda(menunggu, "Pokok deposito berjalan", "ringkasan aktif tidak tampil");
ada(menunggu, "Uang masuk dari pendana", "uang masuk tetap tampil saat menunggu");
ada(
  menunggu,
  "1 setoran menunggu verifikasi",
  "setoran menunggu verifikasi tidak dihitung sebagai uang masuk",
);

// ===== Hari alokasi jatuh ke mulaiPada bila tanggalAlokasi belum diatur =====
{
  const fallback = renderToStaticMarkup(
    <DepositoPendana
      data={{
        ...CAROLA,
        baris: [
          {
            ...CAROLA.baris[0],
            tanggalAlokasi: null,
            mulaiPada: MULAI,
            dikreditkanPada: MULAI,
          },
        ],
      }}
    />,
  );
  ada(
    fallback,
    `Hari alokasi ${tanggalRingkas(MULAI)}`,
    "hari alokasi memakai mulaiPada bila tanggalAlokasi kosong",
  );
}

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
  "blok dana tersalurkan tetap tersedia untuk admin dan pemantau",
);
cek(
  halaman.includes('label="Uang masuk dari pendana"'),
  "ringkasan atas pendana menampilkan uang masuk dari pendana",
);
cek(
  halaman.includes('label="Proyeksi imbal pinjaman (perkiraan)"'),
  "ringkasan atas pendana menampilkan proyeksi imbal pinjaman",
);
cek(
  halaman.includes('label="Imbal deposito sudah dibayar"'),
  "ringkasan atas pendana memisahkan imbal yang sudah dibayar",
);
cek(
  halaman.includes('label="Setoran menunggu verifikasi"'),
  "ringkasan atas pendana menampilkan setoran yang menunggu verifikasi",
);
{
  // Blok pendana dan blok pengelola dipisah: angka lama hanya untuk pengelola.
  const mulaiPendana = halaman.indexOf('label="Uang masuk dari pendana"');
  const awalPengelola = halaman.indexOf(
    'label="Dana tersalurkan (pinjaman + gadai)"',
  );
  const pemisah = halaman.indexOf(") : (", mulaiPendana);
  cek(
    mulaiPendana !== -1 &&
      pemisah !== -1 &&
      pemisah < awalPengelola &&
      awalPengelola !== -1,
    "blok pendana dan blok pengelola dipisah",
  );
  const heroPendana = halaman.slice(mulaiPendana, pemisah);
  cek(
    !heroPendana.includes("Dana tersalurkan"),
    "hero pendana tidak memuat angka dana tersalurkan",
  );
  cek(
    !heroPendana.includes("Masih berjalan (pinjaman + gadai)"),
    "hero pendana tidak memuat angka masih berjalan (pinjaman + gadai)",
  );
  cek(
    heroPendana.includes('label="Deposito berjalan (pokok terkunci)"'),
    "hero pendana memuat deposito berjalan (pokok terkunci)",
  );
  cek(
    heroPendana.includes('label="Proyeksi imbal deposito (perkiraan)"'),
    "hero pendana memuat proyeksi imbal deposito (perkiraan)",
  );
}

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
