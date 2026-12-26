/**
 * Uji form admin "Catat Setoran Manual" dan sambungannya ke server.
 * Run: bun src/components/admin/CatatSetoranManual.test.ts
 *
 * Komponen memakai hook Convex, jadi tidak dirender di sini. Yang diperiksa:
 * aturan isian yang menahan kiriman sebelum menyentuh jaringan (fungsi murni
 * `validasiSetoranManual`), serta bahwa form terpasang di tab Setoran dan
 * memanggil mutation server yang benar.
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
    komponen.includes("referensiMutasi: referensiMutasi.trim()"),
  "seluruh isian penting dikirim ke server",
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
