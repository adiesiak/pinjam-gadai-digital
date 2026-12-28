/**
 * Rilis APK PINDAI dari proyek Gradle `pindai-android` ke situs.
 *
 * Jalankan:
 *   bun scripts/rilis-pindai-android.ts --catatan "Catatan rilis…"
 *   bun scripts/rilis-pindai-android.ts --tanpa-build --catatan "…"
 *   bun scripts/rilis-pindai-android.ts --cek-prod
 *
 * Kenapa ada: proyek Android aktif ada di repo terpisah (`pindai-android`,
 * Gradle/Kotlin), sedangkan `scripts/rilis-android.ts` lama menargetkan
 * proyek `android/` lama (build.sh + aapt2/d8). Tanpa skrip ini rilis dilakukan
 * manual: salin APK, hitung SHA-256, tulis `public/version.json` — rawan salah
 * ukuran/SHA atau catatan tertinggal.
 *
 * Yang dikerjakan, berurutan:
 *  1. (opsional) bangun `assembleRelease` di repo Android;
 *  2. baca `versionCode`/`versionName` dari `app/build.gradle.kts` dan
 *     silang-cek dengan `aapt2` bila tersedia;
 *  3. salin `app-release.apk` ke `public/pindai.apk`;
 *  4. tulis `public/version.json` (kode, nama, ukuran, SHA-256, catatan);
 *  5. verifikasi hasil tulis; dengan `--cek-prod`, tunggu Vercel lalu
 *     bandingkan versi + SHA-256 yang disajikan produksi.
 *
 * Lokasi repo Android: `--android-dir <path>` atau env `PINDAI_ANDROID_DIR`
 * (bawaan: `../pindai-android` relatif terhadap repo web).
 *
 * Di mesin ber-RAM kecil, bangun APK bisa kehabisan memori saat R8. Setel
 * `GRADLE_JVM_ARGS` (mis. `-Xmx1024m -XX:MaxMetaspaceSize=384m
 * -XX:ReservedCodeCacheSize=128m -XX:TieredStopAtLevel=1 -Dfile.encoding=UTF-8`)
 * atau jalankan `--tanpa-build` setelah APK dibangun terpisah.
 *
 * Catatan: pengumuman pembaruan in-app/WA (`pembaruanAplikasi:umumkan`)
 * sengaja TIDAK dijalankan skrip ini — butuh sesi admin ber-TOTP. Setelah
 * Vercel READY, admin menekan "Umumkan pembaruan" di panel Aplikasi atau
 * menjalankan mutasinya dengan sesi TOTP.
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AKAR = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const SITUS = "https://pindai.biz.id";
const NAMA_APK = "pindai.apk";

function arg(nama: string): string | undefined {
  const i = process.argv.indexOf(nama);
  if (i === -1) return undefined;
  const nilai = process.argv[i + 1];
  return nilai === undefined || nilai.startsWith("--") ? undefined : nilai;
}
function adaFlag(nama: string): boolean {
  return process.argv.includes(nama);
}
function gagal(pesan: string): never {
  console.error(`\n✗ ${pesan}`);
  process.exit(1);
}
function sha256Berkas(berkas: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(berkas)).digest("hex").toUpperCase();
}
function formatByte(n: number): string {
  return n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(2)} MB` : `${n} B`;
}

function cariAapt2(): string | null {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
  if (!sdk) return null;
  const dir = path.join(sdk, "build-tools");
  if (!fs.existsSync(dir)) return null;
  const versi = fs
    .readdirSync(dir)
    .filter((n) => fs.existsSync(path.join(dir, n, process.platform === "win32" ? "aapt2.exe" : "aapt2")))
    .sort()
    .reverse();
  if (versi.length === 0) return null;
  return path.join(dir, versi[0], process.platform === "win32" ? "aapt2.exe" : "aapt2");
}

function bacaGradle(androidDir: string): { kode: number; nama: string } {
  const berkas = path.join(androidDir, "app/build.gradle.kts");
  if (!fs.existsSync(berkas)) gagal(`app/build.gradle.kts tidak ditemukan di ${androidDir}`);
  const isi = fs.readFileSync(berkas, "utf8");
  const kode = Number(/versionCode\s*=\s*(\d+)/.exec(isi)?.[1]);
  const nama = /versionName\s*=\s*"([^"]+)"/.exec(isi)?.[1];
  if (!Number.isInteger(kode) || kode <= 0 || nama === undefined) {
    gagal("versionCode/versionName tidak terbaca dari app/build.gradle.kts.");
  }
  return { kode, nama };
}

function bangunApk(androidDir: string): void {
  console.log("▸ Membangun APK rilis (assembleRelease)…");
  const argGradle = ["assembleRelease", "--console=plain", "--no-daemon", "--max-workers=1"];
  const jvmArgs = process.env.GRADLE_JVM_ARGS;
  if (jvmArgs !== undefined && jvmArgs.trim() !== "") {
    argGradle.push(`-Dorg.gradle.jvmargs=${jvmArgs}`);
  }
  const hasil =
    process.platform === "win32"
      ? spawnSync("cmd.exe", ["/d", "/s", "/c", "gradlew.bat", ...argGradle], {
          cwd: androidDir,
          stdio: "inherit",
        })
      : spawnSync("./gradlew", argGradle, { cwd: androidDir, stdio: "inherit" });
  if (hasil.error) gagal(`Gradle gagal dijalankan: ${hasil.error.message}`);
  if (hasil.status !== 0) gagal(`Gradle assembleRelease gagal (exit ${hasil.status}).`);
}

function bacaJson(berkas: string): Record<string, unknown> | null {
  try {
    return JSON.parse(fs.readFileSync(berkas, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function tidur(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function cekProduksi(kode: number, ukuran: number, sha: string, tungguDetik: number): Promise<void> {
  console.log(`▸ Menunggu produksi menyajikan versi ${kode} (maks ${tungguDetik} dtk)…`);
  const batas = Date.now() + tungguDetik * 1000;
  let terakhir = "(belum terbaca)";
  while (Date.now() < batas) {
    try {
      const res = await fetch(`${SITUS}/version.json?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const j = (await res.json()) as { versionCode?: number; versionName?: string; ukuranByte?: number; sha256?: string };
        terakhir = `kode ${j.versionCode} / ${j.versionName}`;
        if (j.versionCode === kode && j.ukuranByte === ukuran && String(j.sha256).toUpperCase() === sha) {
          const apk = await fetch(`${SITUS}/${NAMA_APK}?t=${Date.now()}`, { cache: "no-store" });
          if (!apk.ok) throw new Error(`HTTP ${apk.status}`);
          const buf = Buffer.from(await apk.arrayBuffer());
          const shaProd = crypto.createHash("sha256").update(buf).digest("hex").toUpperCase();
          if (buf.length === ukuran && shaProd === sha) {
            console.log(`✓ Produksi cocok: version.json ${j.versionCode}/${j.versionName}, ${formatByte(buf.length)}, SHA-256 ${shaProd}`);
            return;
          }
          terakhir = `APK produksi ${formatByte(buf.length)} SHA ${shaProd.slice(0, 12)}… belum sama`;
        }
      } else {
        terakhir = `HTTP ${res.status}`;
      }
    } catch (e) {
      terakhir = e instanceof Error ? e.message : String(e);
    }
    await tidur(8000);
  }
  gagal(`Produksi belum menyajikan versi ${kode} setelah ${tungguDetik} dtk (terakhir: ${terakhir}).`);
}

async function main(): Promise<void> {
  const androidDir = path.resolve(
    arg("--android-dir") ?? process.env.PINDAI_ANDROID_DIR ?? path.resolve(AKAR, "../pindai-android"),
  );
  const apkSumber = path.join(androidDir, "app/build/outputs/apk/release/app-release.apk");
  const apkTujuan = path.join(AKAR, "public", NAMA_APK);
  const versiPath = path.join(AKAR, "public/version.json");
  const tanpaBuild = adaFlag("--tanpa-build");
  const cekProd = adaFlag("--cek-prod");
  const tungguDetik = Number(arg("--tunggu-detik") ?? 240);
  const catatanArg = arg("--catatan");
  const minVersionArg = arg("--min-version");

  if (!fs.existsSync(androidDir)) {
    gagal(`Repo Android tidak ditemukan: ${androidDir}. Setel PINDAI_ANDROID_DIR atau --android-dir.`);
  }
  const versiGradle = bacaGradle(androidDir);
  const lama = bacaJson(versiPath) ?? {};
  const lamaKode = typeof lama.versionCode === "number" ? lama.versionCode : null;
  const lamaNama = typeof lama.versionName === "string" ? lama.versionName : null;
  const lamaCatatan = typeof lama.catatan === "string" ? lama.catatan : "";

  if (!tanpaBuild) {
    bangunApk(androidDir);
  } else if (!fs.existsSync(apkSumber)) {
    gagal(`APK belum ada di ${apkSumber}; jalankan tanpa --tanpa-build atau bangun dulu.`);
  }
  if (!fs.existsSync(apkSumber)) gagal(`APK tidak ditemukan setelah build: ${apkSumber}`);

  // Silang-cek versi di APK dengan Gradle — mencegah APK lama terbit dengan
  // nomor versi baru (atau sebaliknya).
  const aapt2 = cariAapt2();
  if (aapt2 !== null) {
    const badging = spawnSync(aapt2, ["dump", "badging", apkSumber], { encoding: "utf8" });
    if (badging.status === 0) {
      const kodeApk = Number(/versionCode='(\d+)'/.exec(badging.stdout)?.[1]);
      const namaApk = /versionName='([^']+)'/.exec(badging.stdout)?.[1];
      if (kodeApk !== versiGradle.kode || namaApk !== versiGradle.nama) {
        gagal(
          `Versi APK (kode ${kodeApk}, nama ${namaApk}) tidak sama dengan app/build.gradle.kts (kode ${versiGradle.kode}, nama ${versiGradle.nama}).`,
        );
      }
      console.log(`✓ Versi APK terverifikasi via aapt2: ${versiGradle.nama} (kode ${versiGradle.kode})`);
    } else {
      console.log("  (aapt2 gagal membaca APK; silang-cek versi dilewati)");
    }
  } else {
    console.log("  (aapt2 tidak ditemukan; silang-cek versi APK dilewati — set ANDROID_HOME)");
  }

  const ukuran = fs.statSync(apkSumber).size;
  const sha = sha256Berkas(apkSumber);
  const catatan = catatanArg ?? lamaCatatan;
  const versiBerubah = lamaKode !== versiGradle.kode || lamaNama !== versiGradle.nama;
  if (versiBerubah && (catatanArg === undefined || catatanArg.trim() === "")) {
    gagal(
      "Versi berubah — berikan --catatan \"…\" agar catatan rilis di version.json tidak tertinggal dari versi lama.",
    );
  }
  if (catatan.trim() === "") gagal("Catatan rilis kosong; isi --catatan.");

  const minVersionCode = Number(minVersionArg ?? lama.minVersionCode ?? versiGradle.kode);
  if (!Number.isInteger(minVersionCode) || minVersionCode <= 0 || minVersionCode > versiGradle.kode) {
    gagal(`minVersionCode tidak sah: ${minVersionCode} (harus 1..${versiGradle.kode}).`);
  }

  if (
    !versiBerubah &&
    lama.ukuranByte === ukuran &&
    String(lama.sha256 ?? "").toUpperCase() === sha &&
    lama.catatan === catatan &&
    lama.minVersionCode === minVersionCode
  ) {
    console.log(`✓ public/ sudah sesuai APK ${versiGradle.nama} (kode ${versiGradle.kode}, ${formatByte(ukuran)}, SHA-256 ${sha.slice(0, 12)}…).`);
  } else {
    // Salin dulu ke berkas sementara, baru ganti — bila proses terputus di
    // tengah, public/pindai.apk lama tidak tinggal setengah tertulis.
    const sementara = `${apkTujuan}.tmp-${process.pid}`;
    fs.copyFileSync(apkSumber, sementara);
    fs.copyFileSync(sementara, apkTujuan);
    fs.unlinkSync(sementara);
    const baru = {
      versionCode: versiGradle.kode,
      versionName: versiGradle.nama,
      minVersionCode,
      apkUrl: `/${NAMA_APK}`,
      ukuranByte: ukuran,
      sha256: sha,
      catatan: catatan.trim(),
    };
    fs.writeFileSync(versiPath, `${JSON.stringify(baru, null, 2)}\n`, "utf8");
    console.log(
      `✓ public/${NAMA_APK} + public/version.json diperbarui: ${versiGradle.nama} (kode ${versiGradle.kode}), ${formatByte(ukuran)}, SHA-256 ${sha}`,
    );
  }

  // Verifikasi hasil tulis, bukan asumsi.
  const tertulis = bacaJson(versiPath);
  if (tertulis === null) gagal("public/version.json tidak bisa dibaca ulang.");
  const ukuranDisk = fs.statSync(apkTujuan).size;
  const shaDisk = sha256Berkas(apkTujuan);
  if (
    tertulis.versionCode !== versiGradle.kode ||
    tertulis.versionName !== versiGradle.nama ||
    tertulis.ukuranByte !== ukuranDisk ||
    String(tertulis.sha256).toUpperCase() !== shaDisk
  ) {
    gagal("Verifikasi ulang gagal: version.json tidak cocok dengan public/pindai.apk di disk.");
  }
  console.log(`✓ Verifikasi disk: version.json ↔ pindai.apk cocok (${formatByte(ukuranDisk)}).`);

  if (cekProd) {
    await cekProduksi(versiGradle.kode, ukuranDisk, shaDisk, tungguDetik);
  } else {
    console.log("\nLangkah berikutnya:");
    console.log("  1. git add public/pindai.apk public/version.json");
    console.log(`  2. git commit -m "rilis: terbitkan APK PINDAI ${versiGradle.nama} (${versiGradle.kode}) di /aplikasi"`);
    console.log("  3. git push origin main");
    console.log(`  4. bun scripts/rilis-pindai-android.ts --tanpa-build --cek-prod   (setelah Vercel READY)`);
    console.log("  5. Admin menekan \"Umumkan pembaruan\" di panel Aplikasi (butuh TOTP) agar prompt update/notifikasi in-app aktif.");
  }
}

await main();
