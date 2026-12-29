/**
 * Tes peta perjalanan pinjaman peminjam (murni).
 *
 * Run: bun src/lib/perjalananPinjaman.test.ts
 */
import { perjalananPinjaman, pilihPinjamanUtama } from "./perjalananPinjaman";

let lulus = 0;
let gagal = 0;
function cek(syarat: boolean, label: string): void {
  if (syarat) lulus += 1;
  else {
    gagal += 1;
    console.error(`GAGAL ${label}`);
  }
}
function sama(aktual: unknown, harapan: unknown, label: string): void {
  cek(JSON.stringify(aktual) === JSON.stringify(harapan), `${label} (aktual ${JSON.stringify(aktual)})`);
}

// ditinjau: dua langkah pertama tuntas, peninjauan aktif, sisanya menunggu.
{
  const hasil = perjalananPinjaman("sedang_direview");
  cek(hasil.label === "Ditinjau", "label ditinjau");
  sama(hasil.langkah.map((l) => l.nada), ["selesai", "aktif", "akan_datang", "akan_datang"], "nada ditinjau");
  cek(/sedang ditinjau/i.test(hasil.catatan), "catatan ditinjau");
  // Ejaan warisan diperlakukan sama.
  sama(perjalananPinjaman("diajukan").langkah.map((l) => l.nada), hasil.langkah.map((l) => l.nada), "ejaan warisan diajukan");
}

// didanai: tiga langkah selesai, fase Lunas berjalan; jujur soal penandaan admin.
{
  const hasil = perjalananPinjaman("didanai");
  cek(hasil.label === "Berjalan", "label berjalan");
  sama(hasil.langkah.map((l) => l.nada), ["selesai", "selesai", "selesai", "aktif"], "nada berjalan");
  cek(/ditandai tersalurkan/i.test(hasil.catatan), "catatan jujur penandaan");
}

// lunas: semua langkah selesai.
{
  const hasil = perjalananPinjaman("lunas");
  cek(hasil.nada === "selesai", "nada lunas");
  cek(hasil.langkah.every((l) => l.nada === "selesai"), "semua langkah lunas selesai");
}

// ditolak & dibatalkan berhenti di tinjauan dengan nada gagal.
for (const status of ["ditolak", "dibatalkan"]) {
  const hasil = perjalananPinjaman(status);
  cek(hasil.nada === "gagal", `nada ${status}`);
  cek(hasil.langkah.length === 2, `dua langkah ${status}`);
  cek(hasil.langkah[1]?.nada === "gagal", `langkah tinjauan ${status} gagal`);
}

// Status tak dikenal tidak pernah mengarang "lunas".
{
  const hasil = perjalananPinjaman("status-aneh");
  cek(hasil.label === "Ditinjau", "status asing = ditinjau");
  cek(hasil.langkah[1]?.nada === "aktif", "status asing meninjau");
}

// Pilih pinjaman utama: yang berjalan lebih dulu, lalu pengajuan terbaru.
{
  cek(pilihPinjamanUtama(undefined) === null, "undefined -> null");
  cek(pilihPinjamanUtama([]) === null, "kosong -> null");
  const daftar = [
    { _id: "baru", status: "sedang_direview" },
    { _id: "jalan", status: "didanai" },
    { _id: "lama", status: "lunas" },
  ];
  cek(pilihPinjamanUtama(daftar)?._id === "jalan", "dahulukan yang berjalan");
  cek(
    pilihPinjamanUtama([
      { _id: "baru", status: "sedang_direview" },
      { _id: "lama", status: "lunas" },
    ])?._id === "baru",
    "tanpa yang berjalan -> terbaru",
  );
}

console.log(`perjalananPinjaman: ${lulus} lulus, ${gagal} gagal`);
if (gagal > 0) process.exit(1);
