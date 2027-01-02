/**
 * Uji form admin "Catat Setoran Manual" dan sambungannya ke server.
 * Run: bun src/components/admin/CatatSetoranManual.test.ts
 *
 * Komponen memakai hook Convex, jadi tidak dirender di sini. Yang diperiksa:
 * aturan isian yang menahan kiriman sebelum menyentuh jaringan (fungsi murni
 * `validasiSetoranManual`), serta bahwa form terpasang di tab Setoran dan
 * memanggil mutation server yang benar.
 *
 * Sejak hari alokasi ditambahkan, ikut diuji: hari alokasi adalah tanggal yang
 * DITETAPKAN admin (boleh lebih awal dari tanggal transfer), tidak boleh
 * melewati hari ini, tidak sebelum 1 Januari 2020, serta form mengirim
 * `tanggalAlokasi` yang sama dengan yang dipakai pratinjau jatuh tempo.
 */
import { readFileSync } from "node:fs";

import { validasiSetoranManual } from "./CatatSetoranManual";

let lulus = 0;
let gagal = 0;
function cek(syarat: boolean, label: string): void {
  if (syarat) lulus += 1;
  else {
    gagal += 1;
    console.error(`FAIL ${label}`);
  }
}

const DASAR = {
  danaId: "jx-contoh-pendana",
  jumlah: 2_000_000,
  metode: "transfer" as const,
  tanggal: Date.UTC(2026, 11, 26, 5, 0, 0),
  tanggalAlokasi: Date.UTC(2026, 11, 26, 0, 0, 0),
  referensiMutasi: "MUTASI-BNI-20261226",
  tenorBulan: 1 as const,
  caraCair: "akhir" as const,
  catatan: "",
  setuju: true,
  sekarang: Date.UTC(2026, 11, 26, 15, 0, 0),
};

// ===== Aturan isian =====
cek(validasiSetoranManual(DASAR) === null, "isian lengkap diterima");
cek(
  validasiSetoranManual({ ...DASAR, danaId: "" }) !== null,
  "tanpa akun tujuan ditolak",
);
cek(
  validasiSetoranManual({ ...DASAR, jumlah: 0 }) !== null,
  "nominal nol ditolak",
);
cek(
  validasiSetoranManual({ ...DASAR, jumlah: 1_500_000.5 }) !== null,
  "nominal berdesimal ditolak",
);
cek(
  validasiSetoranManual({ ...DASAR, jumlah: 999_999 }) !== null,
  "nominal di bawah Rp1.000.000 ditolak",
);
cek(
  validasiSetoranManual({ ...DASAR, jumlah: 500_000_001 }) !== null,
  "nominal di atas Rp500.000.000 ditolak",
);
cek(
  validasiSetoranManual({ ...DASAR, referensiMutasi: "  ab  " }) !== null,
  "referensi mutasi terlalu pendek ditolak",
);
cek(
  validasiSetoranManual({ ...DASAR, referensiMutasi: "x".repeat(121) }) !== null,
  "referensi mutasi terlalu panjang ditolak",
);
cek(
  validasiSetoranManual({ ...DASAR, tanggal: DASAR.sekarang + 10 * 60_000 }) !== null,
  "tanggal di masa depan ditolak",
);
cek(
  validasiSetoranManual({ ...DASAR, catatan: "x".repeat(501) }) !== null,
  "catatan lebih dari 500 karakter ditolak",
);
cek(
  validasiSetoranManual({ ...DASAR, setuju: false }) !== null,
  "tanpa konfirmasi dana diterima ditolak",
);
cek(
  validasiSetoranManual({ ...DASAR, metode: "tunai" }) === null,
  "metode tunai diterima",
);
cek(
  validasiSetoranManual({ ...DASAR, tanggalAlokasi: DASAR.tanggal }) === null,
  "hari alokasi sama dengan tanggal dana diterima diterima",
);
cek(
  validasiSetoranManual({
    ...DASAR,
    tanggalAlokasi: Date.UTC(2026, 11, 20, 0, 0, 0),
  }) === null,
  "hari alokasi lebih awal dari tanggal dana diterima tetap diterima",
);
cek(
  validasiSetoranManual({
    ...DASAR,
    tanggalAlokasi: Date.UTC(2019, 11, 31, 16, 0, 0),
  }) !== null,
  "hari alokasi sebelum 1 Januari 2020 ditolak",
);
cek(
  validasiSetoranManual({
    ...DASAR,
    tanggalAlokasi: DASAR.sekarang + 10 * 60_000,
  }) !== null,
  "hari alokasi melewati hari ini ditolak",
);
cek(
  validasiSetoranManual({ ...DASAR, tanggalAlokasi: Number.NaN }) !== null,
  "hari alokasi kosong/tidak valid ditolak",
);

// ===== Sambungan ke server dan panel admin =====
const komponen = readFileSync(
  "src/components/admin/CatatSetoranManual.tsx",
  "utf8",
);
const panel = readFileSync(
  "src/components/admin/AksesPenyediaDanaPanel.tsx",
  "utf8",
);

cek(
  komponen.includes("api.alokasiDana.catatSetoranManual"),
  "form memanggil mutation server catatSetoranManual",
);
cek(
  komponen.includes("api.alokasiDana.pilihanPendanaSetoran"),
  "daftar pendana dibaca dari query admin, bukan data lokal",
);
cek(
  komponen.includes("metodePembayaran: metode") &&
    komponen.includes("tenorBulan,") &&
    komponen.includes("caraCairKeuntungan: caraCair") &&
    komponen.includes("referensiMutasi: referensiMutasi.trim()") &&
    komponen.includes("tanggalAlokasi: alokasiMs"),
  "seluruh isian penting dikirim ke server",
);
cek(
  komponen.includes("Hari alokasi (mulai berjalan)") &&
    komponen.includes('id="manual-hari-alokasi"') &&
    komponen.includes('type="date"'),
  "form punya input hari alokasi bertanggal",
);
cek(
  komponen.includes("Jatuh tempo = hari alokasi + tenor x 30 hari"),
  "pratinjau menyebut jatuh tempo dihitung dari hari alokasi + tenor x 30 hari",
);
cek(
  /hitungProyeksiPenempatan\(\s*nominal,\s*jenisPenempatan,\s*tenorBulan,\s*caraCair,\s*alokasiMs,?\s*\)/.test(
    komponen,
  ),
  "pratinjau jatuh tempo memakai hari alokasi & jenis penempatan, bukan waktu sekarang",
);
cek(
  /setTanggalAlokasi\(hariIni\)/.test(komponen) &&
    /useState\(\(\) => msKeTanggalInput\(Date\.now\(\)\)\)/.test(komponen),
  "reset mengembalikan hari alokasi ke hari ini",
);
cek(
  komponen.includes("BATAS_BAWAH_HARI_ALOKASI") &&
    !komponen.includes("tidak boleh sebelum tanggal dana diterima"),
  "batas hari alokasi hanya valid, tidak melewati hari ini, dan tidak sebelum 2020 (bukan tanggal transfer)",
);
cek(
  komponen.includes('from "@/lib/waktu"') &&
    komponen.includes("tanggalKeMsWIB") &&
    komponen.includes("msKeTanggalInput") &&
    !/function tanggalKeMs\b/.test(komponen) &&
    !/function hariIni\b/.test(komponen),
  "form memakai helper kalender WIB bersama, bukan pembaca tanggal lokal perangkat",
);
cek(
  komponen.includes("<Tooltip") &&
    komponen.includes("Tunai") &&
    komponen.includes("Transfer bank"),
  "metode tunai dan transfer tersedia",
);
cek(
  komponen.includes("danaId as Id<\"users\">"),
  "akun tujuan dikirim sebagai id pengguna",
);
cek(
  panel.includes("import { CatatSetoranManual }") &&
    panel.includes("<CatatSetoranManual />"),
  "form terpasang di panel admin",
);
cek(
  /<TabsTrigger value="setoran-manual"[\s\S]{0,200}Catat Setoran Manual/.test(panel) &&
    /<TabsContent value="setoran-manual"[\s\S]{0,120}<CatatSetoranManual \/>/.test(panel),
  "form punya tab tersendiri bernama Catat Setoran Manual",
);
cek(
  panel.includes("<RekonsiliasiSetoranPendana />"),
  "antrean rekonsiliasi tetap ada",
);
cek(
  !komponen.includes("—"),
  "copy form bebas tanda pisah panjang",
);
cek(
  komponen.includes("tidak diisi di sini"),
  "form tidak mengklaim mengisi persetujuan risiko pendana",
);

const jumlah = lulus + gagal;
console.log(`CatatSetoranManual.test: ${lulus}/${jumlah} lulus`);
if (gagal > 0) process.exit(1);
