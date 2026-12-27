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
 *  7. jadwal imbal dari mesin deposito tampil untuk deposito berjalan/selesai,
 *     dengan status lunas/jatuh tempo/akan datang, tanda "sebagian", dan tidak
 *     pernah muncul untuk deposito ditolak, non-tenor, atau yang belum aktif.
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
      jadwalImbal: [
        {
          ke: 1,
          jenis: "pelunasan",
          siklus: null,
          tanggal: JATUH_TEMPO,
          jumlah: 470_000,
          kumulatif: 470_000,
          parsial: false,
        },
      ],
    },
  ],
  ringkasan: {
    totalUangMasuk: 2_500_000,
    totalUangMasukDeposito: 2_000_000,
    jumlahUangMasukDeposito: 1,
    totalUangMasukNonDeposito: 500_000,
    jumlahUangMasukNonDeposito: 1,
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
ada(
  html,
  "Rp 500.000 setoran lama tanpa tenor",
  "setoran lama tanpa tenor dijelaskan terpisah dari deposito ber-tenor",
);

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
ada(html, "Jadwal imbal", "jadwal imbal tampil untuk deposito berjalan");
ada(html, ">Pelunasan</span>", "baris pelunasan tampil di jadwal imbal");
ada(html, ">Akan datang</span>", "status akan datang tampil di jadwal imbal");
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
        jumlahUangMasukDeposito: 0,
        totalUangMasukNonDeposito: 0,
        jumlahUangMasukNonDeposito: 0,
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
        jumlahUangMasukDeposito: 0,
        totalUangMasukNonDeposito: 0,
        jumlahUangMasukNonDeposito: 0,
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
tidakAda(
  menunggu,
  "Jadwal imbal",
  "setoran menunggu verifikasi belum menampilkan jadwal imbal",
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

// ===== Jadwal imbal: siklus bulanan, sebagian, dan tiga status =====
const SEHARI = 24 * 60 * 60 * 1000;
const BULANAN: DataDepositoPendana = {
  sekarang: SEKARANG,
  baris: [
    {
      ...CAROLA.baris[0],
      _id: "dep-3",
      nomorReferensi: "DEP-BULANAN-3",
      tenorBulan: 3,
      tarifPersenPerSiklus: 24,
      caraCairKeuntungan: "bulanan",
      proyeksiImbal: 400_000,
      imbalDibayarkan: 100_000,
      sisaImbal: 300_000,
      imbalSeharusnya: 100_000,
      jadwalImbal: [
        {
          ke: 1,
          jenis: "siklus",
          siklus: 1,
          tanggal: SEKARANG - 20 * SEHARI,
          jumlah: 100_000,
          kumulatif: 100_000,
          parsial: true,
        },
        {
          ke: 2,
          jenis: "siklus",
          siklus: 2,
          tanggal: SEKARANG - 2 * SEHARI,
          jumlah: 100_000,
          kumulatif: 200_000,
          parsial: false,
        },
        {
          ke: 3,
          jenis: "siklus",
          siklus: 3,
          tanggal: SEKARANG + 10 * SEHARI,
          jumlah: 100_000,
          kumulatif: 300_000,
          parsial: false,
        },
        {
          ke: 4,
          jenis: "pelunasan",
          siklus: null,
          tanggal: SEKARANG + 40 * SEHARI,
          jumlah: 100_000,
          kumulatif: 400_000,
          parsial: false,
        },
      ],
    },
  ],
  ringkasan: {
    ...CAROLA.ringkasan,
    jumlahAktif: 1,
    pokokBerjalan: 2_000_000,
    proyeksiImbal: 300_000,
    totalProyeksiImbal: 400_000,
    totalDiterima: 2_300_000,
    imbalDibayarkan: 100_000,
  },
};
const htmlBulanan = renderToStaticMarkup(<DepositoPendana data={BULANAN} />);
ada(htmlBulanan, "Jadwal imbal", "jadwal imbal siklus bulanan tampil");
ada(htmlBulanan, "Siklus ke-1", "baris siklus pertama tampil");
ada(htmlBulanan, "Siklus ke-2", "baris siklus kedua tampil");
ada(htmlBulanan, "Siklus ke-3", "baris siklus ketiga tampil");
ada(htmlBulanan, ">Pelunasan</span>", "baris pelunasan ikut tampil");
ada(htmlBulanan, ">sebagian</span>", "siklus proporsional ditandai sebagian");
ada(
  htmlBulanan,
  ">Sudah dibayar</span>",
  "baris yang sudah dibayar berstatus Sudah dibayar",
);
ada(
  htmlBulanan,
  ">Saat jatuh tempo</span>",
  "baris yang lewat tanggal berstatus Saat jatuh tempo",
);
ada(htmlBulanan, ">Akan datang</span>", "baris mendatang berstatus Akan datang");
tidakAda(htmlBulanan, "undefined", "jadwal imbal tanpa undefined");
tidakAda(htmlBulanan, "NaN", "jadwal imbal tanpa NaN");

// ===== Jadwal imbal untuk deposito selesai =====
const selesai = renderToStaticMarkup(
  <DepositoPendana
    data={{
      ...CAROLA,
      baris: [
        {
          ...CAROLA.baris[0],
          _id: "dep-4",
          nomorReferensi: "DEP-SELESAI",
          tahap: "selesai",
          berjalan: false,
          sisaHari: 0,
          imbalDibayarkan: 470_000,
          sisaImbal: 0,
          imbalSeharusnya: 470_000,
        },
      ],
    }}
  />,
);
ada(selesai, "Jadwal imbal", "deposito selesai tetap menampilkan jadwal imbal");
ada(
  selesai,
  ">Sudah dibayar</span>",
  "jadwal deposito selesai berstatus Sudah dibayar",
);

// ===== Jadwal imbal tidak tampil untuk setoran ditolak / non-tenor =====
const ditolak = renderToStaticMarkup(
  <DepositoPendana
    data={{
      ...CAROLA,
      baris: [
        {
          ...CAROLA.baris[0],
          _id: "dep-5",
          nomorReferensi: "DEP-DITOLAK",
          tahap: "ditolak",
          berjalan: false,
          sisaHari: 0,
          // Server boleh mengirim jadwal untuk setoran ditolak; UI tetap tidak
          // boleh menampilkannya seolah deposito aktif.
          jadwalImbal: CAROLA.baris[0].jadwalImbal,
        },
      ],
    }}
  />,
);
tidakAda(
  ditolak,
  "Jadwal imbal",
  "deposito ditolak tidak menampilkan jadwal imbal",
);
tidakAda(
  ditolak,
  ">Pelunasan</span>",
  "deposito ditolak tidak menampilkan baris jadwal",
);

const nonTenor = renderToStaticMarkup(
  <DepositoPendana
    data={{
      ...CAROLA,
      baris: [
        {
          ...CAROLA.baris[0],
          _id: "dep-6",
          nomorReferensi: "DEP-NON-TENOR",
          tenorBulan: 0,
          adalahDeposito: false,
          tahap: null,
          berjalan: false,
          sisaHari: 0,
          proyeksiImbal: 0,
          sisaImbal: 0,
          imbalSeharusnya: 0,
          // Jangan biarkan jadwal warisan memaksa panel menampilkannya.
          jadwalImbal: CAROLA.baris[0].jadwalImbal,
        },
      ],
    }}
  />,
);
tidakAda(
  nonTenor,
  "Jadwal imbal",
  "setoran non-tenor tidak menampilkan jadwal imbal",
);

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
  cek(
    heroPendana.includes("Saldo dompet") &&
      heroPendana.includes("dompet.saldo") &&
      heroPendana.includes("dompet.bisaDitarik") &&
      heroPendana.includes("dompet.terkunciDeposito") &&
      heroPendana.includes("dompet.tertahanPenarikan"),
    "hero pendana menampilkan saldo dompet beserta rinciannya",
  );
}

// ===== Pendana deposito-saja: blok pinjaman disembunyikan =====
{
  cek(
    halaman.includes(
      "const pendanaDepositoSaja = isPendana && punyaDeposito && tidakAdaPinjaman",
    ) &&
      halaman.includes("dompet?.posisiAlokasi ?? 0") &&
      halaman.includes("totalUangMasukDeposito ?? 0"),
    "kondisi pendana deposito-saja memakai dompet dan daftar pinjaman",
  );
  const labelPinjaman = halaman.indexOf(
    'label="Proyeksi imbal pinjaman (perkiraan)"',
  );
  cek(
    labelPinjaman !== -1 &&
      halaman
        .slice(Math.max(0, labelPinjaman - 300), labelPinjaman)
        .includes("!pendanaDepositoSaja"),
    "proyeksi imbal pinjaman disembunyikan untuk pendana deposito-saja",
  );
  const idxDaftar = halaman.indexOf("nomor={8}");
  cek(
    idxDaftar !== -1 &&
      halaman
        .slice(Math.max(0, idxDaftar - 400), idxDaftar)
        .includes("!pendanaDepositoSaja"),
    "daftar pinjaman disembunyikan untuk pendana deposito-saja",
  );
  const idxSedang = halaman.indexOf('aria-labelledby="judul-sedang-berjalan"');
  cek(
    idxSedang !== -1 &&
      halaman
        .slice(Math.max(0, idxSedang - 400), idxSedang)
        .includes("!pendanaDepositoSaja"),
    "section Sedang berjalan disembunyikan untuk pendana deposito-saja",
  );
  // Pengelola (admin/pemantau) tetap mendapat blok lama apa adanya.
  const awalPengelola = halaman.indexOf(
    'label="Dana tersalurkan (pinjaman + gadai)"',
  );
  const idxAdminKeuntungan = halaman.indexOf(
    'label="Keuntungan dibukukan (pinjaman tunai)"',
    awalPengelola,
  );
  cek(
    awalPengelola !== -1 &&
      idxAdminKeuntungan !== -1 &&
      !halaman
        .slice(Math.max(0, idxAdminKeuntungan - 300), idxAdminKeuntungan)
        .includes("!pendanaDepositoSaja"),
    "blok pemeriksaan admin dan pemantau tidak ikut disembunyikan",
  );
  cek(
    halaman.includes("api.alokasiDana.myWallet") &&
      /role === "dana"\s*\?\s*\{\}\s*:\s*\("skip" as const\)/.test(
        halaman.slice(
          halaman.indexOf("api.alokasiDana.myWallet"),
          halaman.indexOf("api.alokasiDana.myWallet") + 200,
        ),
      ),
    "dompet hanya dibaca untuk peran pendana, peran lain melewatinya",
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
