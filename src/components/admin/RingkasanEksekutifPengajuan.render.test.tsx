/**
 * Uji render TIGA KOTAK RINGKAS (executive summary) review pengajuan admin.
 * Run: bun src/components/admin/RingkasanEksekutifPengajuan.render.test.tsx
 *
 * Yang dijaga — inilah janji penyederhanaan UX-nya, jadi harus terbaca di
 * markup, bukan hanya di kode:
 *
 *  1. KOTAK METRIK menyebut nominal, tenor, potongan di muka, bunga, total
 *     pelunasan, serta bank & nomor rekening tujuan. Angkanya diambil dari
 *     `lib/rincianAliranDana` (mesin yang sama dengan ledger), jadi tes ini
 *     membandingkan TAMPILAN dengan angka mesin itu — bukan angka hafalan.
 *  2. KOTAK PROFIL menyebut nama, nomor WhatsApp, status KYC, skor integritas,
 *     dan menyediakan tombol kecil menuju lampiran foto (modal) — bukan gambar
 *     yang memenuhi layar.
 *  3. KOTAK AKSI memuat tepat tiga tindakan: Setujui, Tolak, Kirim Notifikasi
 *     WA; tombol yang tidak sah (mis. pinjaman sudah lunas) dirender NONAKTIF.
 *  4. Bidang "Tanggal pencairan" hanya muncul bila pemanggil mengirim
 *     `tanggalCair` + `onUbahTanggalCair` (prop opsional), punya label yang
 *     terhubung ke input, target sentuh >= 44px, dan petunjuk jadwal angsuran.
 *  5. Konversi tanggal memakai kalender WIB (bukan zona perangkat), dan panel
 *     koreksi menampilkan dampak, mewajibkan alasan, serta meminta konfirmasi
 *     sebelum menyimpan.
 *
 * Komponen dirender lewat react-dom/server (tanpa browser, tanpa Convex).
 */
import { renderToStaticMarkup } from "react-dom/server";

import {
  ALASAN_KOREKSI_MAKS,
  ALASAN_KOREKSI_MIN,
  BidangTanggalPencairan,
  KonfirmasiKoreksiTanggal,
  KotakAksiAdmin,
  KotakMetrikPengajuan,
  KotakProfilNasabah,
  PanelTanggalPencairan,
  alasanKoreksiSah,
  didanaiPadaSah,
  msKeTanggalInputWIB,
  pratinjauDampakKoreksiTanggal,
  tanggalCairAwal,
  tanggalCairKeMs,
  tanggalCairUntukServer,
  tanggalHariIniInput,
} from "./RingkasanEksekutifPengajuan";
import { jadwalAngsuranPinjaman } from "@/lib/angsuran";
import { formatRupiah } from "@/lib/money";
import { rincianPinjamanNyata } from "@/lib/rincianAliranDana";
import {
  formatTanggalWIB,
  msKeTanggalInput,
  tanggalKeMsWIB,
} from "@/lib/waktu";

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
function bersih(html: string, label: string): void {
  ok(!html.includes("undefined"), `${label} tanpa "undefined"`);
  ok(!html.includes("[object Object]"), `${label} tanpa "[object Object]"`);
  ok(!html.includes("NaN"), `${label} tanpa "NaN"`);
}
/** Tag <button> pertama yang memuat label tertentu (untuk memeriksa disabled). */
function tombolDenganLabel(html: string, label: string): string {
  const semua = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
  return semua.find((tag) => tag.includes(label)) ?? "";
}

// ===== 1. Kotak metrik: angka dari mesin uang yang sama dengan ledger =======
const rincian = rincianPinjamanNyata({ pokokPinjaman: 1_000_000, tenorBulan: null });
const metrik = renderToStaticMarkup(
  <KotakMetrikPengajuan
    pokok={1_000_000}
    tenorTeks="30 hari"
    potonganDiMuka={rincian.potonganDiMuka}
    bunga={rincian.imbalHasil}
    totalPelunasan={rincian.totalKembali}
    namaBank="BCA"
    nomorRekening="1234567890"
  />,
);

ada(metrik, "Metrik pengajuan", "judul kotak metrik");
for (const label of [
  "Nominal pokok",
  "Tenor",
  "Potongan di muka",
  "Bunga (Imbal Hasil)",
  "Total pelunasan",
  "Bank / e-wallet tujuan",
  "No. rekening tujuan",
]) {
  ada(metrik, label, `label "${label}"`);
}
ada(metrik, formatRupiah(1_000_000), "nominal pokok tampil");
ada(metrik, "30 hari", "tenor tampil");
ada(metrik, formatRupiah(rincian.potonganDiMuka), "potongan di muka = angka mesin uang");
ada(metrik, formatRupiah(rincian.imbalHasil), "bunga = angka mesin uang");
ada(metrik, formatRupiah(rincian.totalKembali), "total pelunasan = angka mesin uang");
ada(metrik, "BCA", "bank tujuan tampil");
ada(metrik, "1234567890", "nomor rekening tampil");
bersih(metrik, "kotak metrik");

// Bank yang belum tercatat (baris lama) tidak boleh muncul sebagai kosong/aneh.
const metrikTanpaBank = renderToStaticMarkup(
  <KotakMetrikPengajuan
    pokok={500_000}
    tenorTeks="3 bulan"
    potonganDiMuka={10_000}
    bunga={150_000}
    totalPelunasan={650_000}
    namaBank={null}
    nomorRekening="9876543210"
  />,
);
ada(metrikTanpaBank, "Tidak dicatat", "bank kosong ditulis apa adanya");
ada(metrikTanpaBank, "3 bulan", "tenor bulanan tampil");
bersih(metrikTanpaBank, "kotak metrik tanpa bank");

// ===== 2. Kotak profil nasabah =============================================
const profil = renderToStaticMarkup(
  <KotakProfilNasabah
    nama="RANI PEMINJAM"
    nomorWhatsApp="6281234567890"
    statusKyc="VERIFIED"
    skor={72}
    grade="B"
    onLihatLampiran={() => {}}
    lampiranSiap
    jumlahLampiran={3}
  />,
);

ada(profil, "Profil nasabah", "judul kotak profil");
ada(profil, "Nama lengkap", "label nama");
ada(profil, "RANI PEMINJAM", "nama nasabah tampil");
ada(profil, "No. WhatsApp", "label nomor WhatsApp");
ada(profil, "6281234567890", "nomor WhatsApp tampil");
ada(profil, "Status KYC", "label status KYC");
ada(profil, "Terverifikasi", "status KYC VERIFIED diterjemahkan");
ada(profil, "Skor integritas", "label skor integritas");
ada(profil, "72/100", "skor integritas tampil");
ada(profil, "Grade B", "grade risiko tampil");
ada(profil, "Lihat Lampiran Foto KTP/Selfie", "tombol lampiran foto tersedia");
ada(profil, "(3)", "jumlah lampiran disebut");
bersih(profil, "kotak profil");

// Selama query profil belum selesai, jangan menuduh nasabah "belum ada KYC".
const profilMemuat = renderToStaticMarkup(
  <KotakProfilNasabah
    nama="RANI PEMINJAM"
    nomorWhatsApp={null}
    statusKyc={undefined}
    skor={null}
    grade={null}
    onLihatLampiran={() => {}}
    lampiranSiap={false}
  />,
);
ada(profilMemuat, "Memuat…", "status KYC yang belum termuat berstatus memuat");
ok(!profilMemuat.includes("Belum ada KYC"), "belum termuat bukan berarti belum ada KYC");
ada(profilMemuat, "Belum dicatat", "nomor WhatsApp kosong ditulis apa adanya");
ok(
  profilMemuat.includes('disabled=""'),
  "tombol lampiran nonaktif selama lampiran belum siap",
);
bersih(profilMemuat, "kotak profil (memuat)");

const profilTanpaKyc = renderToStaticMarkup(
  <KotakProfilNasabah
    nama="BUDI"
    nomorWhatsApp="628111222333"
    statusKyc={null}
    skor={50}
    skorDinilai={false}
    grade={null}
    onLihatLampiran={() => {}}
    lampiranSiap
  />,
);
ada(profilTanpaKyc, "Belum ada KYC", "nasabah tanpa baris KYC ditulis jelas");
ada(profilTanpaKyc, "belum ada riwayat, skor netral", "skor netral dijelaskan");
bersih(profilTanpaKyc, "kotak profil tanpa KYC");

// ===== 3. Kotak aksi admin =================================================
const aksi = renderToStaticMarkup(
  <KotakAksiAdmin
    busy={null}
    bolehSetujui
    bolehTolak
    bolehKirimWa
    sudahLunas={false}
    onSetujui={() => {}}
    onTolak={() => {}}
    onKirimWa={() => {}}
  />,
);

ada(aksi, "Aksi admin", "judul kotak aksi");
ada(aksi, "Setujui Pengajuan", "tombol setujui tersedia");
ada(aksi, "Tolak", "tombol tolak tersedia");
ada(aksi, "Kirim Notifikasi WA", "tombol notifikasi WA tersedia");
ok(
  aksi.includes("Audit Trail"),
  "keterangan jejak audit ikut tampil (keputusan tidak hilang)",
);
ok(!aksi.includes('disabled=""'), "semua tombol aktif saat keputusan masih mungkin");
bersih(aksi, "kotak aksi");

const aksiLunas = renderToStaticMarkup(
  <KotakAksiAdmin
    busy={null}
    bolehSetujui={false}
    bolehTolak={false}
    bolehKirimWa={false}
    sudahLunas
    setujuTerkunci="Pinjaman sudah lunas — posisinya ditutup."
    waTerkunci="Nomor WhatsApp nasabah belum ada di data KYC."
    onSetujui={() => {}}
    onTolak={() => {}}
    onKirimWa={() => {}}
  />,
);
ada(aksiLunas, "sudah lunas", "status lunas dijelaskan");
ok(
  (aksiLunas.match(/disabled=""/g) ?? []).length === 3,
  "ketiga tombol nonaktif saat pinjaman sudah lunas",
);
ok(
  !aksiLunas.includes("Pinjaman sudah lunas — posisinya ditutup."),
  "alasan tidak diulang saat barisnya sudah lunas",
);
ok(
  !aksiLunas.includes("Nomor WhatsApp nasabah belum ada di data KYC."),
  "alasan WA tidak perlu disebut saat keputusan sudah ditutup",
);
bersih(aksiLunas, "kotak aksi (lunas)");

// Terkunci karena sudah disalurkan (belum lunas): alasan kenapa "Setujui"
// tidak ditawarkan lagi harus terbaca.
const aksiTerkunci = renderToStaticMarkup(
  <KotakAksiAdmin
    busy={null}
    bolehSetujui={false}
    bolehTolak
    bolehKirimWa
    sudahLunas={false}
    setujuTerkunci="Pengajuan sudah disetujui dan dananya ditandai tersalurkan."
    onSetujui={() => {}}
    onTolak={() => {}}
    onKirimWa={() => {}}
  />,
);
ada(
  aksiTerkunci,
  "Pengajuan sudah disetujui dan dananya ditandai tersalurkan.",
  "alasan tombol setujui terkunci disebut",
);
ok(
  (aksiTerkunci.match(/disabled=""/g) ?? []).length === 1,
  "hanya tombol setujui yang nonaktif",
);
bersih(aksiTerkunci, "kotak aksi (terkunci)");

// Baris warisan `disetujui`: keputusannya sudah tercatat, jadi langkah yang
// tersisa diberi label pencairan — bukan "Setujui" untuk kedua kalinya.
const aksiPencairan = renderToStaticMarkup(
  <KotakAksiAdmin
    busy={null}
    labelSetujui="Tandai dana tersalurkan"
    bolehSetujui
    bolehTolak
    bolehKirimWa
    sudahLunas={false}
    onSetujui={() => {}}
    onTolak={() => {}}
    onKirimWa={() => {}}
  />,
);
ada(aksiPencairan, "Tandai dana tersalurkan", "label pencairan dipakai bila diminta");
ok(
  !aksiPencairan.includes("Setujui Pengajuan"),
  "label persetujuan tidak muncul dua kali",
);
bersih(aksiPencairan, "kotak aksi (pencairan)");

const aksiMenungguWa = renderToStaticMarkup(
  <KotakAksiAdmin
    busy="wa"
    bolehSetujui
    bolehTolak
    bolehKirimWa={false}
    sudahLunas={false}
    waTerkunci="Nomor WhatsApp nasabah belum ada di data KYC."
    onSetujui={() => {}}
    onTolak={() => {}}
    onKirimWa={() => {}}
  />,
);
ada(
  aksiMenungguWa,
  "Nomor WhatsApp nasabah belum ada di data KYC.",
  "alasan tombol WA nonaktif disebut",
);
ok(
  (aksiMenungguWa.match(/disabled=""/g) ?? []).length === 3,
  "proses berjalan mengunci ketiga tombol",
);
bersih(aksiMenungguWa, "kotak aksi (menunggu WA)");

// ===== 4. Tanggal pencairan: prop opsional, konversi, dan panel koreksi =====

// Tanpa prop tanggal, kotak aksi lama tidak berubah dan tidak memunculkan isian.
ok(
  !aksi.includes("Tanggal pencairan"),
  "tanpa prop tanggal, kotak aksi tidak menampilkan isian tanggal",
);
ok(
  !aksiLunas.includes("Tanggal pencairan"),
  "status lunas tidak menampilkan isian tanggal",
);

// Konversi tanggal input -> 00.00 WIB dan sebaliknya. Ekspektasi ditulis
// eksplisit dalam UTC agar tes tidak bergantung zona perangkat yang menjalankan.
const tengahMalamWIB = Date.UTC(2026, 11, 26, 17, 0, 0); // 27 Des 2026 00.00 WIB
ok(
  tanggalCairKeMs("2026-12-27") === tengahMalamWIB,
  "tanggal input dibaca sebagai 00.00 WIB",
);
ok(
  tanggalCairKeMs("2026-12-27") === tanggalKeMsWIB("2026-12-27"),
  "tanggalCairKeMs memakai helper kalender WIB bersama",
);
ok(tanggalCairKeMs("2026-02-31") === null, "tanggal mustahil (31 Februari) ditolak");
ok(tanggalCairKeMs("") === null, "tanggal kosong ditolak");
ok(tanggalCairKeMs("27-12-2026") === null, "format tanggal salah ditolak");
ok(
  msKeTanggalInputWIB(tengahMalamWIB) === "2026-12-27",
  "ms 00.00 WIB kembali ke tanggal input yang sama",
);
ok(
  msKeTanggalInputWIB(Date.UTC(2026, 11, 26, 16, 59, 59)) === "2026-12-26",
  "satu detik sebelum 00.00 WIB masih tanggal WIB sebelumnya",
);
ok(
  msKeTanggalInputWIB(Date.UTC(2026, 11, 26, 17, 0, 0)) === "2026-12-27",
  "tepat 00.00 WIB sudah berganti tanggal WIB",
);
ok(
  tanggalHariIniInput() === msKeTanggalInput(Date.now()),
  "batas atas tanggal memakai hari ini WIB",
);
ok(didanaiPadaSah(0) === null, "didanaiPada nol dianggap belum tercatat");
ok(didanaiPadaSah(null) === null, "didanaiPada null dianggap belum tercatat");
ok(
  didanaiPadaSah(tengahMalamWIB) === tengahMalamWIB,
  "didanaiPada sah dipertahankan",
);

// Default: tanggal tersimpan bila ada, selain itu hari ini.
ok(
  tanggalCairAwal(tengahMalamWIB) === "2026-12-27",
  "isian awal mengikuti didanaiPada bila sudah tercatat",
);
ok(
  tanggalCairAwal(null) === msKeTanggalInput(Date.now()),
  "isian awal memakai hari ini bila belum ada tanggal",
);

// Baris yang sudah punya didanaiPada dan tanggalnya tidak diubah admin:
// nilai TERSIMPAN dikirim apa adanya, walau jamnya bukan tengah malam.
const tersimpanSiang = Date.UTC(2026, 11, 27, 8, 30, 0); // 27 Des 2026 15.30 WIB
ok(
  tanggalCairUntukServer("2026-12-27", tersimpanSiang) === tersimpanSiang,
  "tanggal tidak diubah mengirim didanaiPada tersimpan apa adanya",
);
ok(
  tanggalCairUntukServer("2026-12-26", tersimpanSiang) ===
    Date.UTC(2026, 11, 25, 17, 0, 0),
  "tanggal yang diubah admin memakai 00.00 WIB tanggal baru",
);
ok(
  tanggalCairUntukServer("2026-12-27", null) === tengahMalamWIB,
  "tanpa didanaiPada, tanggal isian dikirim sebagai 00.00 WIB",
);
ok(
  tanggalCairUntukServer("", null) === null,
  "isian kosong ditolak sebelum dikirim",
);
// Nilai tersimpan 27 Des 23.30 WIB tetap dianggap tanggal 27 Des (bukan 28).
const tersimpanMalam = Date.UTC(2026, 11, 27, 16, 30, 0); // 27 Des 2026 23.30 WIB
ok(
  tanggalCairUntukServer("2026-12-27", tersimpanMalam) === tersimpanMalam,
  "batas hari WIB, bukan UTC, menentukan tanggal tersimpan yang sama",
);

// Bidang tanggal: label terhubung, target sentuh 44px, petunjuk jadwal.
const bidang = renderToStaticMarkup(
  <BidangTanggalPencairan
    id="tanggal-uji"
    nilai="2026-12-27"
    onUbah={() => {}}
    maks="2026-12-27"
  />,
);
ada(bidang, 'for="tanggal-uji"', "label tanggal terhubung ke input");
ada(bidang, 'id="tanggal-uji"', "input tanggal punya id yang dirujuk label");
ada(bidang, 'type="date"', "memakai input tanggal semantik");
ada(bidang, 'value="2026-12-27"', "nilai tanggal terisi");
ada(bidang, 'max="2026-12-27"', "batas atas tanggal diteruskan");
ada(
  bidang,
  'aria-describedby="tanggal-uji-keterangan"',
  "petunjuk terhubung sebagai aria-describedby",
);
ada(
  bidang,
  "Jadwal angsuran dan jatuh tempo mengikuti tanggal ini",
  "petunjuk menyebut jadwal angsuran mengikuti tanggal",
);
ada(bidang, "h-11", "target sentuh input minimal 44px");
bersih(bidang, "bidang tanggal pencairan");

const bidangNonaktif = renderToStaticMarkup(
  <BidangTanggalPencairan
    id="tanggal-uji"
    nilai=""
    onUbah={() => {}}
    disabled
  />,
);
ok(
  bidangNonaktif.includes('disabled=""'),
  "bidang tanggal nonaktif saat proses berjalan",
);

// Kotak aksi dengan tanggal: isian tampil dan bisa dinonaktifkan.
const aksiDenganTanggal = renderToStaticMarkup(
  <KotakAksiAdmin
    busy={null}
    bolehSetujui
    bolehTolak
    bolehKirimWa
    sudahLunas={false}
    tanggalCair="2026-12-27"
    onUbahTanggalCair={() => {}}
    tanggalCairMaks="2026-12-27"
    onSetujui={() => {}}
    onTolak={() => {}}
    onKirimWa={() => {}}
  />,
);
ada(aksiDenganTanggal, "Tanggal pencairan", "kotak aksi menampilkan isian tanggal");
ada(aksiDenganTanggal, 'id="tanggal-pencairan-aksi"', "isian tanggal aksi punya id");
ada(
  aksiDenganTanggal,
  'value="2026-12-27"',
  "tanggal pencairan terisi di kotak aksi",
);
bersih(aksiDenganTanggal, "kotak aksi dengan tanggal");

const aksiTanggalNonaktif = renderToStaticMarkup(
  <KotakAksiAdmin
    busy={null}
    bolehSetujui
    bolehTolak
    bolehKirimWa
    sudahLunas={false}
    tanggalCair="2026-12-27"
    onUbahTanggalCair={() => {}}
    tanggalCairNonaktif
    onSetujui={() => {}}
    onTolak={() => {}}
    onKirimWa={() => {}}
  />,
);
ok(
  aksiTanggalNonaktif.includes('id="tanggal-pencairan-aksi"') &&
    aksiTanggalNonaktif.includes('disabled=""'),
  "isian tanggal ikut terkunci saat penonaktifan diberikan",
);

// ===== 5. Panel koreksi tanggal pencairan ==================================

// Pratinjau dampak memakai mesin jadwal yang sama dengan server.
const pinjamanBulanan = { pokokPinjaman: 3_000_000, tenorBulan: 3, persenBunga: 8 };
const tanggalTersimpan = tengahMalamWIB; // 27 Des 2026 00.00 WIB
const tanggalBaruMs = Date.UTC(2026, 11, 27, 17, 0, 0); // 28 Des 2026 00.00 WIB
const jadwalBaru = jadwalAngsuranPinjaman({
  ...pinjamanBulanan,
  didanaiPada: tanggalBaruMs,
});
const pratinjau = pratinjauDampakKoreksiTanggal(pinjamanBulanan, tanggalBaruMs);
ok(pratinjau !== null, "pratinjau dampak tersedia untuk pinjaman bulanan");
ok(
  pratinjau?.jumlahAngsuran === jadwalBaru.length && jadwalBaru.length === 3,
  "jumlah angsuran pratinjau sama dengan jadwal mesin angsuran (3 bulan)",
);
ok(
  pratinjau?.jatuhTempoPertama === jadwalBaru[0].jatuhTempoPada,
  "jatuh tempo pertama pratinjau = jadwal mesin angsuran",
);
ok(
  pratinjau?.jatuhTempoTerakhir === jadwalBaru[jadwalBaru.length - 1].jatuhTempoPada,
  "jatuh tempo terakhir pratinjau = jadwal mesin angsuran",
);
ok(
  pratinjau?.jatuhTempoPertama === tanggalBaruMs + 30 * 86_400_000 &&
    pratinjau?.jatuhTempoTerakhir === tanggalBaruMs + 90 * 86_400_000,
  "jadwal bulanan jatuh tempo tiap 30 hari dari tanggal pencairan baru",
);
ok(
  pratinjauDampakKoreksiTanggal(pinjamanBulanan, null) === null,
  "tanggal tidak sah tidak menghasilkan pratinjau",
);
ok(
  pratinjauDampakKoreksiTanggal(null, tanggalBaruMs) === null,
  "tanpa data pinjaman tidak ada pratinjau karangan",
);
const pinjamanHarian = { pokokPinjaman: 1_000_000, tenorHari: 30 };
const pratinjauHarian = pratinjauDampakKoreksiTanggal(pinjamanHarian, tanggalBaruMs);
ok(
  pratinjauHarian?.jumlahAngsuran === 1 &&
    pratinjauHarian?.jatuhTempoPertama ===
      pratinjauHarian?.jatuhTempoTerakhir &&
    pratinjauHarian?.jatuhTempoTerakhir === tanggalBaruMs + 30 * 86_400_000,
  "skema harian: satu angsuran jatuh tempo di akhir tenor",
);

// Alasan koreksi: wajib 5..300 karakter setelah trim, sama dengan server.
ok(ALASAN_KOREKSI_MIN === 5 && ALASAN_KOREKSI_MAKS === 300, "batas alasan 5..300");
ok(!alasanKoreksiSah(""), "alasan kosong ditolak");
ok(!alasanKoreksiSah("    "), "alasan hanya spasi ditolak");
ok(!alasanKoreksiSah("abcd"), "alasan 4 karakter ditolak");
ok(alasanKoreksiSah("abcde"), "alasan 5 karakter diterima");
ok(alasanKoreksiSah("  abcde  "), "panjang alasan dihitung setelah trim");
ok(alasanKoreksiSah("a".repeat(300)), "alasan 300 karakter diterima");
ok(!alasanKoreksiSah("a".repeat(301)), "alasan 301 karakter ditolak");

// Panel dengan tanggal belum diubah: tombol nonaktif, belum ada dampak.
const panelBelumDiubah = renderToStaticMarkup(
  <PanelTanggalPencairan
    nilai="2026-12-27"
    onUbah={() => {}}
    onSimpan={() => {}}
    alasan=""
    onUbahAlasan={() => {}}
    pinjaman={pinjamanBulanan}
    sibuk={false}
    sedangMenyimpan={false}
    hariIni="2026-12-28"
    tanggalTersimpan={tanggalTersimpan}
  />,
);
ada(
  panelBelumDiubah,
  'aria-label="Tanggal pencairan"',
  "panel koreksi punya nama aksesibel",
);
ada(panelBelumDiubah, "Tercatat:", "panel menampilkan tanggal yang tercatat");
ada(
  panelBelumDiubah,
  formatTanggalWIB(tanggalTersimpan),
  "tanggal tercatat diformat Indonesia",
);
ada(panelBelumDiubah, "Tanggal pencairan baru", "label isian koreksi jelas");
ada(panelBelumDiubah, "jadwal angsuran", "panel menegaskan jadwal angsuran ikut tanggal baru");
ada(
  panelBelumDiubah,
  "belum ada angsuran dibayar",
  "panel menjelaskan syarat koreksi",
);
ada(panelBelumDiubah, "Alasan koreksi", "panel menampilkan isian alasan koreksi");
ada(
  panelBelumDiubah,
  'for="tanggal-pencairan-koreksi-alasan"',
  "label alasan terhubung ke isian",
);
ada(
  panelBelumDiubah,
  'id="tanggal-pencairan-koreksi-alasan"',
  "textarea alasan punya id yang dirujuk label",
);
ada(
  panelBelumDiubah,
  'aria-describedby="tanggal-pencairan-koreksi-alasan-petunjuk"',
  "alasan terhubung ke petunjuk sebagai aria-describedby",
);
ada(
  panelBelumDiubah,
  "Wajib 5 sampai 300 karakter",
  "panel menyebut syarat panjang alasan",
);
ok(
  tombolDenganLabel(panelBelumDiubah, "Simpan tanggal pencairan").includes(
    'disabled=""',
  ),
  "tombol simpan nonaktif bila tanggal belum berubah",
);
ada(
  panelBelumDiubah,
  "Pilih tanggal yang berbeda",
  "panel menjelaskan kenapa tombol belum aktif",
);
ok(
  !panelBelumDiubah.includes("Dampak koreksi"),
  "dampak belum ditampilkan selama tanggal belum diubah",
);
ok(
  !panelBelumDiubah.includes("Jadwal angsuran akan disusun ulang"),
  "blok konfirmasi belum tampil sebelum tombol simpan ditekan",
);
bersih(panelBelumDiubah, "panel koreksi tanggal (belum diubah)");

// Panel dengan tanggal baru tetapi alasan kurang: dampak tampil, simpan terkunci.
const panelAlasanKurang = renderToStaticMarkup(
  <PanelTanggalPencairan
    nilai="2026-12-28"
    onUbah={() => {}}
    onSimpan={() => {}}
    alasan="abc"
    onUbahAlasan={() => {}}
    pinjaman={pinjamanBulanan}
    sibuk={false}
    sedangMenyimpan={false}
    hariIni="2026-12-28"
    tanggalTersimpan={tanggalTersimpan}
  />,
);
ada(panelAlasanKurang, "Dampak koreksi", "panel menampilkan ringkasan dampak");
ada(
  panelAlasanKurang,
  formatTanggalWIB(tanggalTersimpan) +
    " → " +
    formatTanggalWIB(tanggalBaruMs),
  "dampak menyebut tanggal lama → baru",
);
ada(panelAlasanKurang, "Jumlah angsuran", "dampak menyebut jumlah angsuran");
ada(panelAlasanKurang, "3 angsuran", "jumlah angsuran tampil dari mesin jadwal");
ada(panelAlasanKurang, "Jatuh tempo pertama", "dampak menyebut jatuh tempo pertama");
ada(
  panelAlasanKurang,
  formatTanggalWIB(jadwalBaru[0].jatuhTempoPada),
  "jatuh tempo pertama tampil",
);
ada(panelAlasanKurang, "Jatuh tempo terakhir", "dampak menyebut jatuh tempo terakhir");
ada(
  panelAlasanKurang,
  formatTanggalWIB(jadwalBaru[jadwalBaru.length - 1].jatuhTempoPada),
  "jatuh tempo terakhir tampil",
);
ok(
  tombolDenganLabel(panelAlasanKurang, "Simpan tanggal pencairan").includes(
    'disabled=""',
  ),
  "tombol simpan nonaktif bila alasan kurang dari 5 karakter",
);
ada(
  panelAlasanKurang,
  "Isi alasan koreksi minimal 5 karakter",
  "panel menjelaskan alasan yang kurang",
);
ok(
  !panelAlasanKurang.includes("Jadwal angsuran akan disusun ulang"),
  "konfirmasi tidak muncul hanya karena alasan belum cukup",
);
bersih(panelAlasanKurang, "panel koreksi tanggal (alasan kurang)");

// Panel siap simpan: tombol aktif, 44px, konfirmasi tetap menunggu klik.
const panelSiapSimpan = renderToStaticMarkup(
  <PanelTanggalPencairan
    nilai="2026-12-28"
    onUbah={() => {}}
    onSimpan={() => {}}
    alasan="Tanggal transfer bank sebenarnya 28 Desember, sesuai mutasi."
    onUbahAlasan={() => {}}
    pinjaman={pinjamanBulanan}
    sibuk={false}
    sedangMenyimpan={false}
    hariIni="2026-12-28"
    tanggalTersimpan={tanggalTersimpan}
  />,
);
const tombolSiap = tombolDenganLabel(panelSiapSimpan, "Simpan tanggal pencairan");
ok(tombolSiap !== "", "tombol simpan koreksi tersedia");
ok(
  !tombolSiap.includes('disabled=""'),
  "tombol simpan aktif bila tanggal berubah dan alasan cukup",
);
ok(tombolSiap.includes("min-h-11"), "tombol simpan koreksi minimal 44px");
ok(
  !panelSiapSimpan.includes("Jadwal angsuran akan disusun ulang"),
  "konfirmasi baru tampil setelah tombol simpan ditekan",
);
bersih(panelSiapSimpan, "panel koreksi tanggal (siap simpan)");

// Panel tanpa data pinjaman: jujur menyebut pratinjau belum bisa dihitung.
const panelTanpaData = renderToStaticMarkup(
  <PanelTanggalPencairan
    nilai="2026-12-28"
    onUbah={() => {}}
    onSimpan={() => {}}
    alasan="Tanggal transfer bank sebenarnya 28 Desember."
    onUbahAlasan={() => {}}
    pinjaman={null}
    sibuk={false}
    sedangMenyimpan={false}
    hariIni="2026-12-28"
    tanggalTersimpan={tanggalTersimpan}
  />,
);
ada(
  panelTanpaData,
  "belum dapat dihitung dari data",
  "pratinjau tidak mengarang angka bila data pinjaman tidak tersedia",
);
bersih(panelTanpaData, "panel koreksi tanggal (tanpa data pinjaman)");

// Tanggal belum tercatat: hanya info, tanpa isian dan tanpa tombol kirim.
const panelBelumTercatat = renderToStaticMarkup(
  <PanelTanggalPencairan
    nilai="2026-12-27"
    onUbah={() => {}}
    onSimpan={() => {}}
    alasan=""
    onUbahAlasan={() => {}}
    pinjaman={pinjamanBulanan}
    sibuk={false}
    sedangMenyimpan={false}
    hariIni="2026-12-27"
    tanggalTersimpan={null}
  />,
);
ada(
  panelBelumTercatat,
  "belum tercatat pada pinjaman ini",
  "panel menyatakan tanggal pencairan belum tercatat",
);
ada(
  panelBelumTercatat,
  "belum bisa dikoreksi",
  "panel menyatakan tanggal belum bisa dikoreksi",
);
ok(
  !panelBelumTercatat.includes("Simpan tanggal pencairan"),
  "tidak ada tombol simpan saat tanggal belum tercatat",
);
ok(
  !panelBelumTercatat.includes("tanggal-pencairan-koreksi-alasan"),
  "tidak ada isian alasan saat tanggal belum tercatat",
);
bersih(panelBelumTercatat, "panel koreksi tanggal (belum tercatat)");

// Saat proses berjalan: input, alasan, dan tombol terkunci.
const panelMenyimpan = renderToStaticMarkup(
  <PanelTanggalPencairan
    nilai="2026-12-28"
    onUbah={() => {}}
    onSimpan={() => {}}
    alasan="Tanggal transfer bank sebenarnya 28 Desember, sesuai mutasi."
    onUbahAlasan={() => {}}
    pinjaman={pinjamanBulanan}
    sibuk
    sedangMenyimpan
    hariIni="2026-12-28"
    tanggalTersimpan={tanggalTersimpan}
  />,
);
ok(
  (panelMenyimpan.match(/disabled=""/g) ?? []).length >= 3,
  "isian tanggal, alasan, dan tombol koreksi terkunci saat proses berjalan",
);
bersih(panelMenyimpan, "panel koreksi tanggal (menyimpan)");

// Langkah konfirmasi: akibat, tanggal lama → baru, tombol Ya & Batal.
const konfirmasiBlok = renderToStaticMarkup(
  <KonfirmasiKoreksiTanggal
    tanggalLama={tanggalTersimpan}
    tanggalBaru={tanggalBaruMs}
    jumlahAngsuran={3}
    sibuk={false}
    sedangMenyimpan={false}
    onSimpan={() => {}}
    onBatal={() => {}}
  />,
);
ada(
  konfirmasiBlok,
  "Jadwal angsuran akan disusun ulang dan rincian baru dikirim ke peminjam.",
  "blok konfirmasi menegaskan jadwal disusun ulang dan rincian dikirim",
);
ada(
  konfirmasiBlok,
  'aria-label="Konfirmasi koreksi tanggal pencairan"',
  "blok konfirmasi punya nama aksesibel",
);
ada(konfirmasiBlok, "Ya, susun ulang jadwal", "tombol konfirmasi tersedia");
ada(konfirmasiBlok, "Batal", "tombol batal tersedia");
ada(
  konfirmasiBlok,
  formatTanggalWIB(tanggalTersimpan),
  "konfirmasi menyebut tanggal lama",
);
ada(
  konfirmasiBlok,
  formatTanggalWIB(tanggalBaruMs),
  "konfirmasi menyebut tanggal baru",
);
ada(
  konfirmasiBlok,
  "rincian resmi baru dikirim lewat WhatsApp",
  "konfirmasi menyebut rincian dikirim ulang ke peminjam",
);
ada(konfirmasiBlok, "min-h-11", "tombol konfirmasi minimal 44px");
ok(
  !konfirmasiBlok.includes('disabled=""'),
  "tombol konfirmasi aktif saat menunggu keputusan admin",
);
bersih(konfirmasiBlok, "blok konfirmasi koreksi tanggal");

const konfirmasiMenyimpan = renderToStaticMarkup(
  <KonfirmasiKoreksiTanggal
    tanggalLama={tanggalTersimpan}
    tanggalBaru={tanggalBaruMs}
    jumlahAngsuran={3}
    sibuk
    sedangMenyimpan
    onSimpan={() => {}}
    onBatal={() => {}}
  />,
);
ok(
  konfirmasiMenyimpan.includes('aria-busy="true"'),
  "tombol Ya menandai proses berjalan untuk pembaca layar",
);
ok(
  (konfirmasiMenyimpan.match(/disabled=""/g) ?? []).length === 2,
  "tombol Ya dan Batal terkunci saat penyimpanan berjalan",
);

console.log(`RingkasanEksekutifPengajuan.render.test: ${passed} lulus, ${failed} gagal`);
if (failed > 0) process.exit(1);
