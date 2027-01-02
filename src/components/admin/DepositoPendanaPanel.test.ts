/**
 * Uji sambungan tab admin "Deposito Pendana".
 * Run: bun src/components/admin/DepositoPendanaPanel.test.ts
 *
 * Komponennya memakai hook Convex, jadi sumbernya diperiksa: tab harus
 * memanggil query deposito admin yang sudah teruji (`daftarDeposito`,
 * `kesehatanKliring`) dan menampilkan status, proyeksi imbal, serta kewajiban
 * yang belum dibayar — bukan menghitung ulang proyeksi di peramban.
 *
 * Ditambah: kartu "Uang masuk dari pendana" memakai ringkasan server, dan
 * tiap baris punya input "Hari alokasi" yang menyimpan lewat mutation
 * `depositoAdmin.aturHariAlokasi` tanpa menghitung ulang jatuh tempo.
 *
 * Ditambah lagi: "Uang masuk dari pendana" memecah total menjadi deposito
 * ber-tenor dan setoran lama tanpa tenor dari field server, dan tiap baris
 * deposito menampilkan "Jadwal imbal" (tanggal, Siklus/Pelunasan, nominal,
 * status) dari `b.jadwalImbal` tanpa menghitung ulang jadwal di peramban.
 */
import { readFileSync } from "node:fs";

let lulus = 0;
let gagal = 0;
function cek(syarat: boolean, label: string): void {
  if (syarat) lulus += 1;
  else {
    gagal += 1;
    console.error(`FAIL ${label}`);
  }
}
function ada(isi: string, teks: string, label: string): void {
  cek(isi.includes(teks), `${label} (memuat "${teks}")`);
}

const panel = readFileSync(
  "src/components/admin/DepositoPendanaPanel.tsx",
  "utf8",
);
const akses = readFileSync(
  "src/components/admin/AksesPenyediaDanaPanel.tsx",
  "utf8",
);

// ===== Sumber angka: query admin yang sudah ada =====
ada(
  panel,
  "api.depositoAdmin.daftarDeposito",
  "daftar deposito dibaca dari query admin",
);
ada(
  panel,
  "api.depositoAdmin.kesehatanKliring",
  "kesehatan kliring dibaca dari query admin",
);
cek(
  !panel.includes("keuntunganPerSiklus") &&
    !panel.includes("hitungProyeksi"),
  "panel tidak menghitung ulang proyeksi di peramban",
);

// ===== Angka dan status yang ditampilkan =====
for (const teks of [
  "Deposito Pendana",
  "Proyeksi imbal",
  "Proyeksi imbal aktif",
  "Pokok terkunci",
  "Deposito aktif",
  "Imbal sudah dibayar",
  "Keuntungan tertunggak",
  "Sisa kewajiban",
  "Saldo kliring",
  "Dibayar dari kliring",
  "Subsidi platform",
  "bukan jaminan",
  "Uang masuk dari pendana",
  "Hari alokasi",
]) {
  ada(panel, teks, `panel memuat "${teks}"`);
}
for (const teks of ["Berjalan", "Menunggu verifikasi", "Selesai", "Ditolak"]) {
  ada(panel, teks, `label tahap "${teks}" tersedia`);
}
ada(
  panel,
  "tidak dihitung sebagai",
  "panel menyatakan deposito tidak masuk dana tersalurkan",
);
cek(
  panel.includes("formatRupiah("),
  "semua nominal diformat dengan helper rupiah bersama",
);
cek(
  /data\.ringkasan\.totalUangMasuk\b/.test(panel) &&
    /data\.ringkasan\.jumlahUangMasuk\b/.test(panel),
  "kartu uang masuk memakai total dan jumlah setoran terverifikasi dari server",
);
ada(
  panel,
  "formatRupiah(data.ringkasan.totalUangMasuk)",
  "total semua uang masuk tetap diformat dengan helper rupiah bersama",
);

// ===== Rincian uang masuk: deposito ber-tenor vs setoran lama =====
for (const field of [
  "totalUangMasukDeposito",
  "jumlahUangMasukDeposito",
  "totalUangMasukNonDeposito",
  "jumlahUangMasukNonDeposito",
]) {
  ada(
    panel,
    `data.ringkasan.${field}`,
    `rincian uang masuk memakai field server ${field}`,
  );
}
for (const [field, label] of [
  ["totalUangMasukDeposito", "nominal deposito ber-tenor"],
  ["totalUangMasukNonDeposito", "nominal setoran lama tanpa tenor"],
] as const) {
  ada(
    panel,
    `formatRupiah(data.ringkasan.${field})`,
    `${label} diformat dengan helper rupiah bersama`,
  );
}
ada(panel, "Deposito ber-tenor", "rincian deposito ber-tenor tampil");
ada(
  panel,
  "Setoran lama (tanpa tenor)",
  "rincian setoran lama tanpa tenor tampil",
);
cek(
  !/totalUangMasuk\s*-\s*(?:data\.ringkasan\.)?totalUangMasukDeposito/.test(
    panel,
  ) &&
    !/jumlahUangMasuk\s*-\s*(?:data\.ringkasan\.)?jumlahUangMasukDeposito/.test(
      panel,
    ),
  "rincian uang masuk memakai field server, bukan hasil pengurangan di peramban",
);

// ===== Jadwal imbal per deposito (hanya daftar ber-tenor) =====
cek(
  panel.includes("b.jadwalImbal") &&
    panel.includes("statusJadwalImbal") &&
    panel.includes("labelBarisJadwal") &&
    panel.includes("DaftarJadwalImbal"),
  "tiap baris deposito menampilkan jadwal imbal dari b.jadwalImbal server",
);
cek(
  /jadwal=\{b\.jadwalImbal/.test(panel) &&
    !panel.includes("ringkasan.jadwalImbal"),
  "jadwal melekat pada baris deposito, bukan pada ringkasan uang masuk",
);
cek(
  panel.indexOf("data.baris.map") <
    panel.indexOf("jadwal={b.jadwalImbal"),
  "jadwal imbal dirender di dalam daftar baris deposito ber-tenor",
);
for (const teks of [
  "Jadwal imbal",
  "Siklus",
  "Pelunasan",
  "Lunas",
  "Lewat",
  "Akan datang",
  "sebagian",
  "Tidak ada jadwal imbal.",
]) {
  ada(panel, teks, `jadwal imbal memuat "${teks}"`);
}
cek(
  panel.includes("keuntunganDibayar >= jadwal.kumulatif") &&
    panel.includes("jadwal.tanggal <= sekarang") &&
    panel.includes("keuntunganSeharusnya >= jadwal.kumulatif"),
  "status jadwal: lunas bila keuntunganDibayar >= kumulatif, lewat bila tanggal <= sekarang atau keuntunganSeharusnya sudah mencakup baris",
);
cek(
  panel.indexOf("keuntunganDibayar >= jadwal.kumulatif") <
    panel.indexOf("jadwal.tanggal <= sekarang"),
  "baris yang sudah dibayar tetap berstatus lunas meskipun tanggalnya sudah lewat",
);
cek(
  panel.includes('jadwal.jenis === "pelunasan"') &&
    panel.includes("jadwal.siklus ?? jadwal.ke") &&
    panel.includes("jadwal.parsial ?") &&
    panel.includes("tanggal(j.tanggal)") &&
    panel.includes("formatRupiah(j.jumlah)") &&
    panel.includes("key={j.ke}") &&
    panel.includes("data.sekarang"),
  "baris jadwal menampilkan tanggal, label Siklus/Pelunasan, nominal, dan penanda sebagian",
);
cek(
  !panel.includes("jadwalImbalDeposit") &&
    !panel.includes("siklusBerikutnya") &&
    !panel.includes("tanggalJatuhTempoDeposit"),
  "panel tidak menyusun ulang jadwal imbal atau jatuh tempo di peramban",
);
cek(
  panel.includes("b.mulaiPada") && panel.includes("b.jatuhTempo"),
  "hari alokasi memakai b.mulaiPada dan jatuh tempo tetap dari b.jatuhTempo",
);
cek(
  panel.includes("api.depositoAdmin.aturHariAlokasi") &&
    panel.includes("depositId: baris._id") &&
    panel.includes("tanggalAlokasi: ms"),
  "simpan hari alokasi memanggil mutation admin dengan depositId dan tanggalAlokasi",
);
cek(
  panel.includes('type="date"') &&
    panel.includes("onClick={() => void simpanHariAlokasi(b)}") &&
    panel.includes("Simpan"),
  "tiap baris punya input tanggal dan tombol Simpan",
);
cek(
  panel.includes("h-11") &&
    panel.includes("max={hariIni}") &&
    panel.includes("min={BATAS_BAWAH_INPUT}"),
  "kontrol hari alokasi memakai target sentuh 44px dan membatasi tanggal",
);
cek(
  panel.includes("BATAS_BAWAH_HARI_ALOKASI") &&
    panel.includes("msKeTanggalInput(BATAS_BAWAH_HARI_ALOKASI)") &&
    !panel.includes("tanggalTransfer"),
  "hari alokasi tidak boleh sebelum 1 Januari 2020 dan tidak dibatasi tanggal transfer",
);
cek(
  panel.includes('from "@/lib/waktu"') &&
    panel.includes("tanggalKeMsWIB") &&
    panel.includes("msKeTanggalInput") &&
    !/function tanggalKeMs\b/.test(panel) &&
    !/function msKeTanggalInput\b/.test(panel),
  "komponen memakai helper kalender WIB bersama, bukan salinan lokal",
);
cek(
  panel.includes("teksKonfirmasiHariAlokasi") &&
    panel.includes("konfirmasiAlokasi") &&
    panel.includes("Ya, simpan hari alokasi") &&
    panel.includes("Batal"),
  "perubahan hari alokasi meminta konfirmasi inline sebelum disimpan",
);
cek(
  panel.includes("jatuhTempoDariHariAlokasi") &&
    panel.includes("Jatuh tempo baru") &&
    panel.includes("tanggal + tenor x 30 hari"),
  "panel menampilkan pratinjau jatuh tempo baru dari hari alokasi + tenor x 30 hari",
);
cek(
  panel.includes("pesanHasilHariAlokasi") &&
    panel.includes("tertunggak") &&
    panel.includes("siklusBerlaku") &&
    panel.includes('"Bayar imbal"'),
  "toast menyebut dampak siklus tertunggak yang dapat dibayar manual",
);
cek(
  panel.includes("api.depositoAdmin.bayarImbalDeposit") &&
    panel.includes("Bayar imbal"),
  "panel admin menyediakan tombol Bayar imbal manual",
);
cek(!panel.includes("—"), "copy panel bebas tanda pisah panjang");

// ===== Tab terpasang di panel Pendana =====
ada(
  akses,
  'import { DepositoPendanaPanel } from "./DepositoPendanaPanel"',
  "komponen diimpor di panel Pendana",
);
ada(
  akses,
  'TabsTrigger value="deposito"',
  "tab Deposito Pendana punya pemicu",
);
ada(
  akses,
  'TabsContent value="deposito"',
  "tab Deposito Pendana punya wadah",
);
ada(akses, "<DepositoPendanaPanel />", "panel dipasang di dalam tab");

const jumlah = lulus + gagal;
console.log(`DepositoPendanaPanel.test: ${lulus}/${jumlah} lulus`);
if (gagal > 0) process.exit(1);
