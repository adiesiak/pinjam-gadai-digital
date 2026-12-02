#!/usr/bin/env node
/**
 * Deploy Convex yang menolak jalan dari repo basi.
 *
 * KENAPA ADA: pada 2 Desember 2026 repo lokal tertinggal 16 commit dari
 * `origin/main`. Deploy dari repo basi menghapus indeks tabel yang hanya ada di
 * production (`lokasiPraMasuk`, `kodeTukarAplikasi`) dan berpotensi menimpa
 * fitur yang sudah dipush mesin lain. Gejalanya tidak kelihatan saat deploy -
 * Convex hanya mencetak "Deleted table indexes" di tengah output.
 *
 * Skrip ini menghentikan deploy kalau:
 *   1. `origin/main` punya commit yang belum ada di lokal
 *   2. working tree punya perubahan belum di-commit
 *   3. remote tidak bisa dijangkau (tidak bisa memastikan sinkron)
 *   4. CONVEX_DEPLOYMENT tidak diketahui
 *
 * Pemakaian:
 *   node scripts/deploy-convex.mjs
 *   node scripts/deploy-convex.mjs --allow-dirty   (hanya untuk darurat)
 *
 * Keluaran sengaja ASCII saja: konsol Windows (cp1252) merusak karakter
 * non-ASCII dan bisa menimbulkan mojibake di log.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import process from "node:process";

const allowDirty = process.argv.includes("--allow-dirty");

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function gagal(pesan, saran) {
  console.error(`\nGAGAL: ${pesan}`);
  if (saran) console.error(`  ${saran}`);
  process.exit(1);
}

// 0. Pastikan kita di root repo.
try {
  git(["rev-parse", "--show-toplevel"]);
} catch {
  gagal("bukan direktori git.", "Jalankan dari root repo.");
}

// 1. Ambil keadaan remote terbaru.
try {
  git(["fetch", "origin"]);
} catch {
  gagal(
    "tidak bisa `git fetch origin`.",
    "Tanpa fetch, sinkron tidak bisa dipastikan. Periksa koneksi lalu ulangi.",
  );
}

// 2. Tolak kalau remote lebih baru.
const ketinggalan = Number(git(["rev-list", "--count", "HEAD..origin/main"]));
if (ketinggalan > 0) {
  const daftar = git(["log", "--oneline", "HEAD..origin/main"]);
  console.error(
    `\nGAGAL: lokal tertinggal ${ketinggalan} commit dari origin/main.`,
  );
  console.error("\n  Commit yang belum ada di lokal:");
  for (const baris of daftar.split("\n").slice(0, 20)) {
    console.error(`    ${baris}`);
  }
  console.error(
    "\n  Deploy dari repo basi MENGHAPUS indeks tabel yang hanya ada di production.\n" +
      "  Jalankan dulu:\n" +
      "    git rebase origin/main\n" +
      "  lalu ulangi deploy.",
  );
  process.exit(1);
}

// 3. Tolak working tree kotor: deploy akan mengirim kode yang belum tercatat.
const kotor = git(["status", "--porcelain"])
  .split("\n")
  .filter((b) => b !== "");
if (kotor.length > 0 && !allowDirty) {
  console.error("\nGAGAL: ada perubahan belum di-commit:");
  for (const baris of kotor.slice(0, 20)) console.error(`    ${baris}`);
  console.error(
    "\n  Commit dulu, atau pakai --allow-dirty kalau ini memang darurat.",
  );
  process.exit(1);
}

// 4. Deploy. Semua argumen tambahan diteruskan (mis. --prod).
const tambahan = process.argv.slice(2).filter((a) => a !== "--allow-dirty");
const perintahDeploy = [
  "deploy",
  "--yes",
  "--typecheck",
  "disable",
  "--codegen",
  "disable",
  ...tambahan,
];
console.log(`\n> Deploy: convex ${perintahDeploy.join(" ")}\n`);

// Convex CLI butuh CONVEX_DEPLOYMENT. Ambil dari environment, atau dari
// .env.local (gitignored) supaya skrip ini bisa dipakai tanpa mengekspor env
// lebih dulu. Nama deployment bukan rahasia; kunci API tidak disimpan di sini.
const env = { ...process.env };
if (!env.CONVEX_DEPLOYMENT) {
  try {
    const isi = readFileSync(".env.local", "utf8");
    const cocok = /^CONVEX_DEPLOYMENT=(.+)$/m.exec(isi);
    if (cocok !== null) env.CONVEX_DEPLOYMENT = cocok[1].trim();
  } catch {
    // .env.local belum ada - ditangani di bawah.
  }
}
if (!env.CONVEX_DEPLOYMENT) {
  gagal(
    "CONVEX_DEPLOYMENT belum diset.",
    "Tambahkan ke .env.local: CONVEX_DEPLOYMENT=prod:<nama-deployment>",
  );
}

try {
  // Paling andal: jalankan CLI Convex lokal lewat Node yang sama. Menghindari
  // `npx` (di Windows `npx.cmd` tidak bisa di-spawn tanpa shell) sekaligus
  // menghindari `shell: true` yang menggabungkan argumen tanpa escaping.
  const cliLokal = "node_modules/convex/bin/main.js";
  let perintah;
  let argv;
  let pakaiShell = false;
  if (existsSync(cliLokal)) {
    perintah = process.execPath;
    argv = [cliLokal, ...perintahDeploy];
  } else {
    // Cadangan: npx lewat shell (mis. build tidak punya node_modules).
    perintah = "npx";
    argv = ["--yes", "convex@1.49.0", ...perintahDeploy];
    pakaiShell = true;
  }
  execFileSync(perintah, argv, {
    stdio: "inherit",
    env,
    ...(pakaiShell ? { shell: true } : {}),
  });
} catch (err) {
  const pesan = err instanceof Error ? err.message : String(err);
  // Saat stdio "inherit", galat anak tidak ikut tertangkap; tampilkan pesan
  // spawn-nya supaya kegagalan seperti ENOENT tidak tampak "gagal tanpa sebab".
  console.error(`\nGAGAL: deploy: ${pesan.split("\n")[0]}`);
  if (err !== null && typeof err === "object" && "status" in err) {
    console.error(`  exit code anak: ${String(err.status)}`);
  }
  process.exit(1);
}

// 5. Peringatkan kalau deploy menghapus indeks: itu tanda schema masih beda
//    dari production, dan hampir selalu berarti repo belum sinkron.
console.log(
  "\nOK: deploy selesai. Periksa output di atas: kalau ada baris " +
    '"Deleted table indexes", schema lokal masih berbeda dari production - ' +
    "jangan anggap deploy ini aman.",
);
