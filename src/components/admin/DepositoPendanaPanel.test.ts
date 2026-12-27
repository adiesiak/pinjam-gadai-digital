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
  panel.includes("data.ringkasan.totalUangMasuk") &&
    panel.includes("data.ringkasan.jumlahUangMasuk"),
  "kartu uang masuk memakai total dan jumlah setoran terverifikasi dari server",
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
    panel.includes("proses harian berikutnya"),
  "toast menyebut dampak siklus tertunggak yang akan dibayar proses harian",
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
