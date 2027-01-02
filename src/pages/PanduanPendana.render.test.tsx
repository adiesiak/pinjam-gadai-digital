import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";

import PanduanPendana from "./PanduanPendana";

/**
 * Uji markup halaman "Panduan pendana baru".
 * Run: bun src/pages/PanduanPendana.render.test.tsx
 *
 * Yang dijaga:
 *  - panduan publik menampilkan enam langkah dan label layar yang dipakai
 *    pendana, dari formulir minat sampai setoran terverifikasi;
 *  - risiko, batas nominal, format bukti, tenor, dan status tidak langsung
 *    aktif tetap tercetak;
 *  - halaman tidak mengklaim deposito dijamin LPS, tidak menjanjikan imbal,
 *    dan tidak memuat rekening tujuan tetap;
 *  - tautan internal punya rute nyata dan Chat layanan memakai WhatsApp;
 *  - rute /pendana/panduan terdaftar lazy di main.tsx dan ditautkan dari
 *    formulir minat serta ruang pendana.
 */

let lulus = 0;
let gagal = 0;
function ok(syarat: boolean, label: string): void {
  if (syarat) lulus += 1;
  else {
    gagal += 1;
    console.error(`FAIL ${label}`);
  }
}
function ada(html: string, teks: string, label: string): void {
  ok(html.includes(teks), `${label} (memuat "${teks}")`);
}
function tidakAda(html: string, teks: string, label: string): void {
  ok(!html.includes(teks), `${label} (tidak memuat "${teks}")`);
}

const html = renderToStaticMarkup(
  <MemoryRouter initialEntries={["/pendana/panduan"]}>
    <PanduanPendana />
  </MemoryRouter>,
);
const teks = html.replace(/<[^>]*>/g, " ");
const teksKecil = teks.toLowerCase();

// ===== Judul dan label halaman =====
ada(html, "Panduan pendana baru", "label halaman panduan");
ada(html, "Dari minat sampai", "judul utama halaman");
ada(html, "setoran terverifikasi", "judul menyebut setoran terverifikasi");
ada(html, "Enam langkah", "pengantar menyebut enam langkah");

// ===== Enam langkah dan tautan jangkarnya =====
{
  const idLangkah = [...html.matchAll(/id="langkah-(\d)"/g)].map((m) => m[1]);
  ok(idLangkah.length === 6, "halaman memuat tepat enam langkah");
  for (let i = 1; i <= 6; i += 1) {
    ada(html, `id="langkah-${i}"`, `langkah ${i} punya sasaran`);
    ada(html, `href="#langkah-${i}"`, `daftar langkah menautkan langkah ${i}`);
  }
  for (const judul of [
    "Ajukan minat",
    "Terima akun",
    "Setujui risiko",
    "Siapkan dana",
    "Setor dana",
    "Tunggu verifikasi",
  ]) {
    ada(html, judul, `langkah "${judul}" tercantum`);
  }
}

// ===== Label UI penting dari layar sebenarnya =====
ada(html, "Isi formulir minat", "tombol formulir minat");
ada(html, "Masuk ke ruang pendana", "tombol masuk ruang pendana");
ada(html, "formulir minat", "formulir minat disebut");
ada(html, "dibuat admin", "akun dibuat oleh admin, bukan dari formulir");
ada(html, "Persetujuan risiko pendanaan", "panel persetujuan risiko disebut");
ada(html, "Saya menyetujui", "tombol persetujuan risiko disebut");
ada(html, "tab Setoran", "tab Setoran disebut");
ada(html, "Setor dana", "tombol Setor dana disebut");
ada(html, "Mulai setoran", "tombol Mulai setoran disebut");
ada(html, "Lanjut ke transfer", "tombol Lanjut ke transfer disebut");
ada(html, "Kirim setoran", "tombol Kirim setoran disebut");
ada(html, "dua langkah", "formulir setoran dua langkah disebut");
ada(html, "transfer dan bukti", "tahap transfer dan bukti disebut");
ada(html, "Menunggu verifikasi", "status Menunggu verifikasi tampil");
ok(teksKecil.includes("terverifikasi"), "status terverifikasi tampil");
ada(html, "Ditolak", "status Ditolak tampil");
ada(html, "riwayat setoran", "riwayat setoran disebut");
ada(html, "Catatan admin", "Catatan admin disebut");

// ===== Peringatan risiko dan batas penjaminan =====
ada(
  html,
  "bukan deposito perbankan",
  "halaman menyatakan bukan deposito perbankan",
);
ada(html, "tidak dijamin LPS", "halaman menyatakan tidak dijamin LPS");
ada(html, "bukan simpanan yang dijamin LPS", "halaman membedakan simpanan LPS");
ada(html, "Keuntungan tidak dijanjikan", "keuntungan tidak dijanjikan");
ada(html, "pokok dapat berkurang atau tidak kembali", "risiko pokok disebut");
ada(html, "proyeksi, bukan jaminan", "proyeksi dinyatakan bukan jaminan");
ada(
  html,
  "Kapan penempatan mulai berjalan?",
  "FAQ menjelaskan kapan penempatan mulai berjalan",
);
ada(
  html,
  "Jadwal imbal dan status pembayaran tampil",
  "panduan merujuk status pembayaran pada panel deposito",
);

{
  const sebutanLps = [...html.matchAll(/dijamin LPS/g)];
  ok(sebutanLps.length >= 2, "halaman menyebut jaminan LPS untuk disangkal");
  for (const m of sebutanLps) {
    const awal = Math.max(0, (m.index ?? 0) - 40);
    const sebelum = html.slice(awal, m.index ?? 0).toLowerCase();
    const sesudah = html.slice(m.index ?? 0, (m.index ?? 0) + 40);
    ok(
      sebelum.includes("tidak") ||
        sebelum.includes("bukan") ||
        sesudah.includes("?"),
      "setiap sebutan dijamin LPS berupa pertanyaan atau disangkal",
    );
  }
}
for (const janji of [
  "pasti untung",
  "dijamin untung",
  "imbal dijamin",
  "keuntungan dijamin",
  "pasti mendapat imbal",
]) {
  tidakAda(html.toLowerCase(), janji, `tidak menjanjikan "${janji}"`);
}

// ===== Setoran tidak langsung aktif setelah dikirim =====
{
  const tanya = "Apakah setoran langsung aktif setelah dikirim?";
  const posisi = teks.indexOf(tanya);
  ok(posisi >= 0, "FAQ memuat pertanyaan aktivasi langsung setoran");
  const jawaban = teks.slice(posisi, posisi + 400);
  ok(jawaban.includes("Belum."), "FAQ menjawab setoran belum langsung aktif");
  ok(
    jawaban.includes("Menunggu verifikasi"),
    "FAQ menyebut status Menunggu verifikasi setelah dikirim",
  );
}
ada(html, "belum masuk saldo", "saldo belum masuk sebelum verifikasi");
ada(
  html,
  "Setoran baru aktif setelah admin mencocokkan mutasi bank",
  "aktif setelah mutasi bank dicocokkan",
);
ada(html, "mencocokkan bukti dengan mutasi bank", "admin mencocokkan bukti");

// ===== Batas nominal, format bukti, dan tenor =====
ada(html, "Rp 1.000.000", "minimal setoran Rp 1.000.000 tampil");
ada(html, "Rp 500.000.000", "maksimal setoran Rp 500.000.000 tampil");
ada(html, "Minimal Rp 1.000.000", "batas minimal disebut");
ada(html, "maksimal Rp 500.000.000", "batas maksimal disebut");
ada(html, "per setoran", "batas berlaku per setoran");
ada(html, "JPG, PNG, WebP, atau PDF maksimal 5 MB", "format bukti transfer");
ada(html, "1, 3, 6, 9, atau 12 bulan", "pilihan tenor 1/3/6/9/12 bulan");
ada(html, "Satu bulan dihitung 30 hari", "hitungan 30 hari per bulan");
ada(html, "Bulanan", "pilihan cara cair Bulanan");
ada(html, "Di akhir", "pilihan cara cair Di akhir");
ada(
  html,
  "imbal mengikuti jadwal siklus",
  "cara cair bulanan merujuk jadwal siklus",
);
ada(
  html,
  "tidak ada pilihan QRIS atau tunai",
  "formulir hanya menyediakan transfer bank",
);
ada(
  html,
  "kode OTP ke email terdaftar",
  "OTP email disebut sebagai jalur masuk",
);

// ===== Penjelasan inti dan larangan transfer dini =====
ada(html, "Belum membuat akun", "formulir minat belum membuat akun");
ada(html, "belum memindahkan uang", "formulir minat belum memindahkan uang");
ada(html, "membuatkan akun", "admin membuatkan akun");
ada(html, "meminta email Anda", "admin meminta email sebelum membuat akun");
ada(html, "Jangan transfer sebelum akun aktif", "peringatan transfer dini");
ada(
  html,
  "tampil di ruang pendana",
  "rekening tujuan hanya dari ruang pendana",
);
ada(
  teksKecil,
  "pokok terkunci sampai jatuh tempo",
  "pokok terkunci sampai jatuh tempo",
);

// ===== Tidak memuat rekening tujuan tetap =====
{
  for (const bank of [
    "BCA",
    "BRI",
    "BNI",
    "Mandiri",
    "BSI",
    "CIMB",
    "Permata",
    "Danamon",
  ]) {
    ok(
      !new RegExp(`\\b${bank}\\b`).test(teks),
      `halaman tidak mencantumkan rekening bank ${bank}`,
    );
  }
  ok(
    !/\b\d{8,}\b/.test(teks),
    "teks halaman tidak memuat nomor rekening tujuan",
  );
}

// ===== Semua tautan internal menuju rute yang nyata =====
{
  const ruteSah = new Set([
    "/",
    "/auth",
    "/auth?returnTo=%2Fpenyedia-dana",
    "/auth?returnTo=%2Fdashboard%3Ftab%3Dform",
    "/akses-bersama",
    "/aplikasi",
    "/biaya",
    "/cara-kerja",
    "/faq",
    "/keamanan",
    "/layanan",
    "/layanan/gadai",
    "/layanan/kredit-barang",
    "/layanan/pinjaman-tunai",
    "/pemenang",
    "/pendana/daftar",
    "/pendana/panduan",
    "/pinjaman/konvensional",
    "/pinjaman/syariah",
    "/privasi",
    "/syarat-ketentuan",
  ]);
  const href = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  ok(href.length > 10, "halaman memuat tautan navigasi");
  for (const tujuan of href) {
    if (tujuan.startsWith("#")) {
      ok(
        html.includes(`id="${tujuan.slice(1)}"`),
        `tautan jangkar ${tujuan} punya sasaran`,
      );
      continue;
    }
    if (tujuan.startsWith("http")) {
      ok(
        tujuan.startsWith("https://wa.me/6285119574032"),
        `tautan luar ${tujuan} memakai WhatsApp resmi`,
      );
      continue;
    }
    if (tujuan.startsWith("mailto:")) {
      ok(
        tujuan === "mailto:support@pindai.biz.id",
        `tautan email ${tujuan} memakai email resmi`,
      );
      continue;
    }
    ok(ruteSah.has(tujuan), `tautan internal ${tujuan} terdaftar`);
  }
  ok(
    href.filter((tujuan) => tujuan === "/pendana/daftar").length >= 2,
    "formulir minat ditautkan dari beberapa bagian halaman",
  );
  ok(
    href.filter((tujuan) => tujuan === "/auth?returnTo=%2Fpenyedia-dana")
      .length >= 2,
    "tautan masuk ruang pendana dirender",
  );
  ok(
    href.filter((tujuan) => tujuan === "/syarat-ketentuan").length >= 2,
    "Syarat & Ketentuan ditautkan dari peringatan dan bagian akhir",
  );
}

// ===== Chat layanan memakai WhatsApp resmi =====
{
  ada(html, "Chat layanan", "tautan Chat layanan dirender");
  const tautanChat = [...html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)]
    .map((m) => m[0])
    .filter((a) => a.includes("Chat layanan"));
  ok(tautanChat.length >= 1, "Chat layanan adalah tautan yang dapat diklik");
  for (const a of tautanChat) {
    ok(
      a.includes('href="https://wa.me/6285119574032'),
      "Chat layanan menuju WhatsApp resmi",
    );
    ok(a.includes('target="_blank"'), "Chat layanan dibuka di tab baru");
    const rel = /rel="([^"]*)"/.exec(a)?.[1] ?? "";
    ok(
      rel.includes("noopener") && rel.includes("noreferrer"),
      "Chat layanan memakai rel noopener noreferrer",
    );
  }
}

// ===== Rute dan tautan pemasang benar-benar terpasang =====
{
  const shell = readFileSync(
    fileURLToPath(new URL("../main.tsx", import.meta.url)),
    "utf8",
  );
  ada(
    shell,
    'import("./pages/PanduanPendana.tsx")',
    "halaman dimuat lazy seperti halaman lain",
  );
  ok(
    /const PanduanPendana = lazy\(/.test(shell),
    "komponen PanduanPendana dibungkus lazy",
  );
  ada(shell, 'path="/pendana/panduan"', "rute /pendana/panduan terdaftar");
  ada(
    shell,
    "element={<PanduanPendana />}",
    "rute merender komponen PanduanPendana",
  );

  const daftar = readFileSync(
    fileURLToPath(new URL("./PendanaDaftar.tsx", import.meta.url)),
    "utf8",
  );
  ada(daftar, 'to="/pendana/panduan"', "halaman pendaftaran menautkan panduan");

  const ajukan = readFileSync(
    fileURLToPath(
      new URL(
        "../components/penyediaDana/AjukanPenempatan.tsx",
        import.meta.url,
      ),
    ),
    "utf8",
  );
  ada(ajukan, 'to="/pendana/panduan"', "formulir penempatan menautkan panduan");
}

// ===== Tidak ada sisa render yang rusak =====
tidakAda(html, "undefined", "tanpa undefined");
tidakAda(html, "[object Object]", "tanpa objek yang bocor");
tidakAda(html, "NaN", "tanpa NaN");
tidakAda(html, "\u2014", "tanpa tanda pisah panjang");

console.log(`PanduanPendana.render: ${lulus} lulus, ${gagal} gagal`);
if (gagal > 0) process.exit(1);
