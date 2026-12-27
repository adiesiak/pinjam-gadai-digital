/**
 * Uji isian "Hari alokasi (mulai berjalan)" di antrean Rekonsiliasi Setoran
 * Pendana. Run: bun src/components/admin/RekonsiliasiSetoranPendana.test.ts
 *
 * Komponen memakai hook Convex sehingga tidak dirender di sini. Yang diperiksa
 * dua lapis:
 *  - fungsi murni (default tanggal, validasi pra-kirim, pratinjau jatuh tempo,
 *    dan penambahan jatuh tempo ke toast) diuji langsung dengan nilai nyata;
 *  - kontrak sambungan ketiga form (kartu bukti, kartu setoran lama, kartu siap
 *    kredit) diperiksa dari sumber: tanggalAlokasi dikirim ke ketiga mutation,
 *    hanya untuk setoran `adalahDeposito`, berbatas min/max, target 44px, dan
 *    petunjuk terhubung ke isian lewat aria-describedby.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  bacaHariAlokasi,
  denganJatuhTempo,
  pratinjauJatuhTempo,
  tanggalAlokasiAwal,
} from "./RekonsiliasiSetoranPendana";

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
  fileURLToPath(new URL("./RekonsiliasiSetoranPendana.tsx", import.meta.url)),
  "utf8",
);
/** Teks tanpa komentar, supaya docblock tidak dihitung sebagai kode. */
const kode = sumber
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");
/** Kode dengan spasi dirapatkan, untuk kalimat JSX yang terpotong baris. */
const kodeRapat = kode.replace(/\s+/g, " ");

const SEHARI = 86_400_000;
const SEKARANG = Date.UTC(2026, 11, 27, 5, 0, 0); // 27 Des 2026 12.00 WIB

// ===== 1. Default: tanggal transfer (WIB), selain itu hari ini WIB =====
cek(
  tanggalAlokasiAwal(Date.UTC(2026, 11, 20, 5, 0, 0), SEKARANG) ===
    "2026-12-20",
  "default hari alokasi mengikuti tanggal transfer menurut kalender WIB",
);
cek(
  tanggalAlokasiAwal(Date.UTC(2026, 11, 20, 18, 30, 0), SEKARANG) ===
    "2026-12-21",
  "tanggal transfer malam WIB (lewat tengah malam UTC) tetap tanggal WIB-nya",
);
cek(
  tanggalAlokasiAwal(null, SEKARANG) === "2026-12-27",
  "tanpa tanggal transfer, default hari alokasi = hari ini WIB",
);
cek(
  tanggalAlokasiAwal(Date.UTC(2019, 5, 1, 5, 0, 0), SEKARANG) === "2026-12-27",
  "tanggal transfer sebelum 2020 tidak dipakai; default kembali ke hari ini",
);
cek(
  tanggalAlokasiAwal(SEKARANG + 3 * SEHARI, SEKARANG) === "2026-12-27",
  "tanggal transfer di masa depan tidak dipakai; default kembali ke hari ini",
);

// ===== 2. Validasi pra-kirim memakai aturan server =====
const alokasiSah = bacaHariAlokasi(true, "2026-12-20", SEKARANG);
cek(
  alokasiSah.ok &&
    alokasiSah.ms === Date.UTC(2026, 11, 19, 17, 0, 0),
  "tanggal sah dibaca sebagai 00.00 WIB dan lolos validasi",
);
const masaDepan = bacaHariAlokasi(true, "2026-12-28", SEKARANG);
cek(
  !masaDepan.ok && masaDepan.pesan === "Hari alokasi tidak boleh melewati hari ini.",
  "hari alokasi setelah hari ini ditolak sebelum mutation dipanggil",
);
const terlaluLama = bacaHariAlokasi(true, "2019-12-31", SEKARANG);
cek(
  !terlaluLama.ok &&
    terlaluLama.pesan === "Hari alokasi terlalu jauh di masa lalu.",
  "hari alokasi sebelum 1 Januari 2020 ditolak",
);
const kosong = bacaHariAlokasi(true, "", SEKARANG);
cek(
  !kosong.ok && kosong.pesan === "Hari alokasi harus tanggal yang valid.",
  "hari alokasi kosong/tidak terbaca ditolak",
);
const mustahil = bacaHariAlokasi(true, "2026-02-31", SEKARANG);
cek(
  !mustahil.ok,
  "tanggal mustahil (31 Februari) ditolak",
);
const nonTenor = bacaHariAlokasi(false, "", SEKARANG);
cek(
  nonTenor.ok && nonTenor.ms === null,
  "setoran non-tenor tidak memvalidasi dan tidak mengirim tanggalAlokasi",
);
const nonTenorSah = bacaHariAlokasi(false, "2026-12-20", SEKARANG);
cek(
  nonTenorSah.ok && nonTenorSah.ms === null,
  "setoran non-tenor tetap tidak mengirim tanggalAlokasi walau tanggal terisi",
);

// ===== 3. Pratinjau jatuh tempo = hari alokasi + tenor x 30 hari =====
const mulai = Date.UTC(2026, 11, 19, 17, 0, 0); // 20 Des 2026 00.00 WIB
cek(
  pratinjauJatuhTempo(1, mulai) === mulai + 30 * SEHARI,
  "pratinjau tenor 1 bulan = hari alokasi + 30 hari",
);
cek(
  pratinjauJatuhTempo(3, mulai) === mulai + 90 * SEHARI,
  "pratinjau tenor 3 bulan = hari alokasi + 90 hari",
);
cek(
  pratinjauJatuhTempo(12, mulai) === mulai + 360 * SEHARI,
  "pratinjau tenor 12 bulan = hari alokasi + 360 hari",
);
cek(
  pratinjauJatuhTempo(1, null) === null,
  "pratinjau kosong bila hari alokasi belum terbaca",
);

// ===== 4. Toast menyebut jatuh tempo baru hanya bila server mengirim angka =====
const toastDasar = "Setoran dicocokkan dan saldo pendana dikreditkan.";
const toastDenganTempo = denganJatuhTempo(
  toastDasar,
  Date.UTC(2027, 0, 18, 17, 0, 0),
);
cek(
  toastDenganTempo.startsWith(toastDasar) &&
    toastDenganTempo.includes("Jatuh tempo baru:") &&
    toastDenganTempo.includes("2027"),
  "toast sukses menyebut jatuh tempo baru dalam format tanggal WIB",
);
cek(
  denganJatuhTempo(toastDasar, null) === toastDasar,
  "toast tanpa jatuh tempo tidak menambah kalimat kosong",
);

// ===== 5. Ketiga mutation menerima tanggalAlokasi =====
ada(
  kode,
  "api.admin.matchDepositEvidence",
  "kartu bukti memakai mutation matchDepositEvidence",
);
ada(
  kode,
  "api.admin.creditLegacyDeposit",
  "kartu setoran lama memakai mutation creditLegacyDeposit",
);
ada(
  kode,
  "api.admin.creditMatchedDeposit",
  "kartu siap kredit memakai mutation creditMatchedDeposit",
);
const kirimAlokasi = kode.match(
  /\.\.\.\(alokasi\.ms !== null \? \{ tanggalAlokasi: alokasi\.ms \} : \{\}\)/g,
) ?? [];
cek(
  kirimAlokasi.length === 3,
  `ketiga mutation mengirim tanggalAlokasi lewat alokasi.ms (ditemukan ${kirimAlokasi.length}, harap 3)`,
);
const bacaAlokasi = kode.match(
  /bacaHariAlokasi\(\s*row\.adalahDeposito,\s*tanggalAlokasi,\s*Date\.now\(\),?\s*\)/g,
) ?? [];
cek(
  bacaAlokasi.length === 3,
  `validasi pra-kirim dijalankan di ketiga form (ditemukan ${bacaAlokasi.length}, harap 3)`,
);
const gagalAlokasi = kode.match(
  /if \(!alokasi\.ok\) \{\s*setGalat\(alokasi\.pesan\);\s*return;\s*\}/g,
) ?? [];
cek(
  gagalAlokasi.length === 3,
  `pesan galat hari alokasi tampil lewat setGalat di ketiga form (ditemukan ${gagalAlokasi.length}, harap 3)`,
);
cek(
  !/cocokkan\(\{[\s\S]{0,200}tanggalAlokasi: tanggalAlokasi/.test(kode),
  "yang dikirim ke server adalah epoch ms (alokasi.ms), bukan string draf",
);
cek(
  !/kredit\(\{\s*depositId: row\._id\s*\}\)/.test(kode),
  "creditMatchedDeposit tidak lagi dipanggil tanpa tanggalAlokasi",
);

// ===== 6. Default dari tanggal transfer dipasang di state ketiga kartu =====
const awalState = kode.match(
  /useState\(\(\) =>\s*tanggalAlokasiAwal\(row\.tanggalTransfer, Date\.now\(\)\),?\s*\)/g,
) ?? [];
cek(
  awalState.length >= 2,
  `state hari alokasi default memakai tanggal transfer (ditemukan ${awalState.length}, harap 2 kartu)`,
);
cek(
  kode.includes("tanggalAlokasiAwal") &&
    kode.includes("msKeTanggalInput(tanggalTransfer)"),
  "default membaca tanggal transfer sebagai kalender WIB yang sama dengan input",
);
cek(
  /useState\(\(\) =>\s*tanggalAlokasiAwal\(row\.tanggalTransfer, Date\.now\(\)\)/.test(
    kode,
  ) && kode.includes("const [tanggalAlokasi, setTanggalAlokasi] = useState"),
  "draf hari alokasi disimpan di state per kartu",
);

// ===== 7. Isian hanya untuk setoran ber-tenor (adalahDeposito) =====
const gerbangDeposito = kode.match(/\{row\.adalahDeposito && \(/g) ?? [];
cek(
  gerbangDeposito.length === 3,
  `isian hari alokasi digerbang row.adalahDeposito di ketiga form (ditemukan ${gerbangDeposito.length}, harap 3)`,
);
for (const id of ["alokasi-setoran-", "alokasi-lama-", "alokasi-kredit-"]) {
  ada(kode, id, `form memiliki id isian hari alokasi "${id}"`);
}
cek(
  kode.includes("adalahDeposito: row.adalahDeposito") &&
    /pendingDepositEvidence/.test(kode) &&
    /pendingDeposits/.test(kode) &&
    /pendingDepositCredits/.test(kode),
  "baris dari ketiga query membawa adalahDeposito ke kartu",
);
cek(
  kode.includes("tenorBulan: row.tenorBulan") &&
    kode.includes("tenorBulan={row.tenorBulan ?? 1}"),
  "tenor dari server diteruskan ke isian dan pratinjau",
);

// ===== 8. Atribut aksesibilitas dan batas tanggal =====
ada(
  kode,
  "Hari alokasi (mulai berjalan)",
  "label isian memakai teks yang diminta",
);
cek(
  /<Label htmlFor=\{id\}>Hari alokasi \(mulai berjalan\)<\/Label>/.test(kode) &&
    /id=\{id\}[\s\S]{0,120}type="date"/.test(kode),
  "label terhubung ke input lewat htmlFor/id",
);
cek(
  kode.includes('type="date"') &&
    kode.includes('min="2020-01-01"') &&
    kode.includes("useState(() => msKeTanggalInput(Date.now()))") &&
    kode.includes("max={maksHariIni}"),
  "isian bertipe date dengan min 2020-01-01 dan max hari ini WIB",
);
cek(
  kode.includes("h-11 min-h-11 tabular-nums"),
  "target sentuh isian minimal 44px (h-11/min-h-11)",
);
cek(
  kode.includes("aria-describedby={petunjukId}") &&
    kode.includes("id={petunjukId}"),
  "petunjuk terhubung ke isian lewat aria-describedby",
);
cek(
  kode.includes("focus-visible:ring") || kode.includes("focus-glow"),
  "fokus keyboard terlihat lewat cincin fokus Input bersama",
);
cek(
  !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(sumber),
  "tidak memakai emoji sebagai ikon",
);
cek(!sumber.includes("—"), "copy bebas tanda pisah panjang");

// ===== 9. Teks petunjuk: tenor dan rumus jatuh tempo =====
ada(
  kode,
  "Tenor {tenorBulan} bulan.",
  "petunjuk menyebut tenor setoran",
);
ada(
  kode,
  "Jatuh tempo = hari alokasi + tenor x 30 hari",
  "petunjuk menyebut rumus jatuh tempo",
);
cek(
  kodeRapat.includes(
    "Hari alokasi boleh lebih awal dari tanggal transfer, tetapi tidak melewati hari ini.",
  ),
  "petunjuk menjelaskan hari alokasi boleh lebih awal dan tidak melewati hari ini",
);
cek(
  /formatTanggalWIB\([\s\S]{0,120}jatuhTempoMs/.test(kode),
  "pratinjau jatuh tempo memakai formatTanggalWIB (tanggal WIB)",
);

// ===== 10. Toast memakai jatuh tempo dari hasil mutation =====
const toastHasil = kode.match(/denganJatuhTempo\(/g) ?? [];
cek(
  toastHasil.length === 4,
  `denganJatuhTempo dipakai di definisi dan ketiga toast sukses (ditemukan ${toastHasil.length}, harap 4)`,
);
cek(
  (kode.match(/hasil\.jatuhTempo/g) ?? []).length === 3,
  "ketiga pemanggilan mutation membaca hasil.jatuhTempo",
);
cek(
  kode.includes("formatTanggalWIB(jatuhTempo)"),
  "jatuh tempo baru diformat sebagai tanggal WIB",
);

console.log(
  `RekonsiliasiSetoranPendana.test: ${lulus}/${lulus + gagal} lulus`,
);
if (gagal > 0) process.exit(1);
