/**
 * Uji sambungan tanggal pencairan pada dialog review pinjaman admin.
 * Run: bun src/components/admin/LoanReviewDialog.tanggalCair.test.ts
 *
 * Dialog memakai hook Convex sehingga tidak dirender di luar aplikasi. Yang
 * dijaga di sini adalah kontrak sambungannya:
 *  - isian "Tanggal pencairan" memakai tanggal tersimpan bila ada, selain itu
 *    hari ini, dan direset saat baris berganti;
 *  - `tanggalCair` dikirim ke fund(), ubahStatus(..., didanai), dan
 *    simpanPendana(cairkanSekarang) — termasuk pemilihan pendana satu-klik;
 *  - pinjaman berstatus Disalurkan memakai panel koreksi `aturTanggalCair`,
 *    sedangkan status lunas tidak diberi isian tanggal;
 *  - tombol footer "Tandai dana tersalurkan" hanya untuk tahap tinjauan.
 * Konversi tanggal (tengah malam lokal, nilai tersimpan yang dikirim apa
 * adanya) diuji tuntas di RingkasanEksekutifPengajuan.render.test.tsx.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { STATUS_TERKUNCI } from "@/lib/statusPinjaman";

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

const sumber = readFileSync(
  fileURLToPath(new URL("./LoanReviewDialog.tsx", import.meta.url)),
  "utf8",
);
/** Teks tanpa komentar, supaya penjelasan di docblock tidak dihitung sebagai kode. */
const kode = sumber
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");

const shared = readFileSync(
  fileURLToPath(new URL("./admin-shared.tsx", import.meta.url)),
  "utf8",
);
const admin = readFileSync(
  fileURLToPath(new URL("../../convex/admin.ts", import.meta.url)),
  "utf8",
);

// ===== 1. Data baris: didanaiPada tersedia di LoanRow dan adminOverview =====
cek(
  /didanaiPada\?: number \| null;/.test(shared),
  "LoanRow memuat didanaiPada?: number | null",
);
ada(
  admin,
  "didanaiPada: l.didanaiPada ?? null,",
  "adminOverview mengirim didanaiPada pada loanRows",
);

// ===== 2. State tanggal: default dari didanaiPada, reset per baris =====
cek(
  /const \[tanggalCair, setTanggalCair\] = useState<string>\(\(\) =>\s*tanggalCairAwal\(row\?\.didanaiPada\),?\s*\);/m.test(
    kode,
  ),
  "state tanggalCair default memakai tanggalCairAwal(row?.didanaiPada)",
);
const reset = kode.match(/setTanggalCair\(tanggalCairAwal\(row\?\.didanaiPada\)\)/g) ?? [];
cek(
  reset.length >= 1,
  "tanggalCair direset saat row._id berubah",
);
cek(
  /const \[idTerakhir, setIdTerakhir\] = useState[\s\S]*?setTanggalCair\(tanggalCairAwal\(row\?\.didanaiPada\)\)/.test(
    kode,
  ),
  "reset tanggal berada di blok penyesuaian baris (idBaris !== idTerakhir)",
);

// ===== 3. Semua tombol pencairan membawa tanggalCair =====
cek(
  /tanggalCairUntukServer\(\s*tanggalCair,\s*row\.didanaiPada,?\s*\)/.test(kode),
  "tanggal yang dikirim dihitung dengan tanggalCairUntukServer",
);
const fundDenganTanggal = kode.match(
  /fund\(\{\s*loanId: row\._id,\s*tanggalCair: tanggalCairMs,?\s*\}\)/g,
) ?? [];
cek(
  fundDenganTanggal.length >= 3,
  `fund() menerima tanggalCair di semua jalur pencairan (ditemukan ${fundDenganTanggal.length}, harap >= 3)`,
);
cek(
  /ubahStatus\(\{\s*loanId: row\._id,\s*status: "didanai",\s*tanggalCair: tanggalCairMs,?\s*\}\)/.test(
    kode,
  ),
  "ubahStatus ke didanai mengirim tanggalCair",
);
cek(
  /cairkanSekarang: true,\s*tanggalCair: tanggalCairMs/.test(kode),
  "simpanPendana(cairkanSekarang) mengirim tanggalCair",
);
cek(
  /await fund\(\{\s*loanId: row\._id,\s*tanggalCair: tanggalCairMs,?\s*\}\)/.test(kode),
  "pemilihan pendana satu-klik meneruskan tanggalCair lewat fund()",
);
cek(
  !/pilihDanSalurkan[\s\S]*?simpanPendana\(\{[\s\S]*?cairkanSekarang: true\}\)/.test(kode),
  "jalur cairkanSekarang tidak lagi mengirim tanpa tanggalCair",
);

// ===== 4. Isian tanggal: tidak muncul untuk lunas; dua titik pakai state sama =====
ada(
  kode,
  "tanggalCair={bolehSetujui ? tanggalCair : undefined}",
  "isian tanggal kotak aksi hanya diberikan saat bolehSetujui",
);
ada(
  kode,
  "onUbahTanggalCair={bolehSetujui ? setTanggalCair : undefined}",
  "pengubah tanggal kotak aksi memakai state yang sama",
);
cek(
  /id="tanggal-pencairan-salurkan"[\s\S]*?nilai=\{tanggalCair\}[\s\S]*?onUbah=\{setTanggalCair\}/.test(
    kode,
  ),
  "kartu Pendana & pencairan memakai tanggalCair yang sama",
);
cek(
  /\{bisaSalurkan && \([\s\S]{0,200}?id="tanggal-pencairan-salurkan"/.test(kode),
  "isian tanggal tab Aliran hanya ditampilkan saat bisaSalurkan",
);
cek(
  /row\.status === "didanai"\s*&&\s*\(\s*<PanelTanggalPencairan/.test(kode),
  "panel Tanggal pencairan dirender hanya untuk status didanai",
);
// Status lunas/dibatalkan terkunci: `bolehSetujui` (yang menjadi gerbang
// isian tanggal di kotak aksi) memakai STATUS_TERKUNCI, dan kartu Aliran
// hanya menampilkan isian saat bisaSalurkan. Panel koreksi hanya untuk didanai.
cek(
  STATUS_TERKUNCI.includes("lunas") && STATUS_TERKUNCI.includes("dibatalkan"),
  "status lunas/dibatalkan termasuk STATUS_TERKUNCI",
);
cek(
  /const bolehSetujui = row\.status !== "didanai" && !STATUS_TERKUNCI\.includes\(row\.status\);/.test(
    kode,
  ),
  "bolehSetujui memakai STATUS_TERKUNCI sebagai gerbang isian tanggal",
);

// ===== 5. Koreksi tanggal pinjaman berjalan =====
ada(
  kode,
  "useMutation(api.loans.aturTanggalCair)",
  "panel koreksi memakai mutation loans.aturTanggalCair",
);
cek(
  /aturTanggalCair\(\{\s*loanId: row\._id,\s*tanggalCair: tanggalCairMs,?\s*\}\)/.test(
    kode,
  ),
  "aturTanggalCair dipanggil dengan loanId dan tanggalCair",
);
cek(
  /const simpanKoreksiTanggalCair = async[\s\S]*?catch \(err\)[\s\S]*?setError\(/.test(
    kode,
  ),
  "galat server koreksi tanggal ditampilkan lewat state error (kotak galat)",
);
cek(
  kode.includes('setBusy("tanggal-cair")') &&
    kode.includes('sedangMenyimpan={busy === "tanggal-cair"}'),
  "proses simpan koreksi ditandai busy dan diteruskan ke panel",
);
cek(
  /tanggalTersimpan=\{didanaiPadaSah\(row\.didanaiPada\)\}/.test(kode),
  "panel menampilkan didanaiPada tersimpan",
);

// ===== 6. Footer hanya menawarkan pencairan untuk tahap tinjauan =====
cek(
  /\{diTahapTinjauan\(row\.status\) && \(\s*<Button[\s\S]*?Tandai dana tersalurkan/.test(kode),
  "tombol footer Tandai dana tersalurkan hanya untuk diTahapTinjauan",
);
cek(
  !/row\.status !== "didanai"[\s\S]{0,160}Tandai dana tersalurkan/.test(kode),
  "tombol footer tidak lagi memakai syarat lama row.status !== didanai",
);
cek(
  /const tanggalCairMs = ambilTanggalCair\(\);[\s\S]{0,260}?fund\(\{\s*loanId: row\._id,\s*tanggalCair: tanggalCairMs,?\s*\}\)/.test(
    kode,
  ),
  "tombol footer mengirim tanggalCair yang sudah divalidasi",
);

console.log(`LoanReviewDialog.tanggalCair.test: ${lulus}/${lulus + gagal} lulus`);
if (gagal > 0) process.exit(1);
