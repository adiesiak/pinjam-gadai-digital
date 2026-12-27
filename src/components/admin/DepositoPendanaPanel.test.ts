/**
 * Uji sambungan tab admin "Deposito Pendana".
 * Run: bun src/components/admin/DepositoPendanaPanel.test.ts
 *
 * Komponennya memakai hook Convex, jadi sumbernya diperiksa: tab harus
 * memanggil query deposito admin yang sudah teruji (`daftarDeposito`,
 * `kesehatanKliring`) dan menampilkan status, proyeksi imbal, serta kewajiban
 * yang belum dibayar — bukan menghitung ulang proyeksi di peramban.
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
