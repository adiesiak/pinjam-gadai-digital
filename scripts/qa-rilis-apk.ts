/**
 * Penjaga berkas rilis APK di `public/`.
 * Jalankan: bun scripts/qa-rilis-apk.ts
 *
 * Kenapa ada: `/aplikasi`, `/version.json`, dan APK yang diunduh pengguna harus
 * menceritakan hal yang sama. Rilis manual pernah berisiko salah ukuran/SHA,
 * catatan tertinggal, atau APK lama tertinggal saat version.json sudah naik.
 * Skrip ini membandingkan `public/version.json` dengan `public/pindai.apk`
 * yang benar-benar ada di disk, memakai validator halaman `/aplikasi`
 * (`bacaInfoUnduhan`) — bukan aturan kedua yang bisa berbeda.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { bacaInfoUnduhan } from "../src/lib/unduhAplikasi";

const AKAR = process.cwd();
const versiPath = path.join(AKAR, "public/version.json");
const apkPath = path.join(AKAR, "public/pindai.apk");

let lulus = 0;
let gagal = 0;
function cek(syarat: boolean, label: string, info?: string): void {
  if (syarat) {
    lulus += 1;
  } else {
    gagal += 1;
    console.error(`FAIL ${label}${info === undefined ? "" : ` — ${info}`}`);
  }
}

const mentah = fs.existsSync(versiPath) ? fs.readFileSync(versiPath, "utf8") : "";
let json: Record<string, unknown> = {};
try {
  json = JSON.parse(mentah) as Record<string, unknown>;
} catch {
  cek(false, "public/version.json adalah JSON sah");
}

const info = bacaInfoUnduhan(json);
cek(info !== null, "version.json lolos validator halaman /aplikasi (bacaInfoUnduhan)");
cek(info?.tautan === "/pindai.apk", "apkUrl menunjuk /pindai.apk", String(info?.tautan));
cek(fs.existsSync(apkPath), "public/pindai.apk ada");
cek((json.minVersionCode as number | undefined) !== undefined && Number.isInteger(json.minVersionCode), "minVersionCode bilangan bulat");
cek(
  typeof json.minVersionCode === "number" && typeof json.versionCode === "number" && json.minVersionCode <= json.versionCode,
  "minVersionCode <= versionCode",
);
cek(typeof json.catatan === "string" && json.catatan.trim().length >= 20, "catatan rilis terisi (min. 20 karakter)");

if (fs.existsSync(apkPath)) {
  const buf = fs.readFileSync(apkPath);
  const sha = crypto.createHash("sha256").update(buf).digest("hex").toUpperCase();
  cek(buf.length > 0, "APK tidak kosong");
  cek(buf.subarray(0, 2).toString("latin1") === "PK", "APK berawalan arsip ZIP (PK)");
  cek(json.ukuranByte === buf.length, "ukuranByte sama dengan ukuran APK di disk", `${String(json.ukuranByte)} vs ${buf.length}`);
  cek(String(json.sha256 ?? "").toUpperCase() === sha, "SHA-256 version.json sama dengan APK di disk", `${String(json.sha256).slice(0, 12)}… vs ${sha.slice(0, 12)}…`);
  cek(buf.length > 5_000_000, "ukuran APK wajar (> 5 MB)");
}

console.log(`qa-rilis-apk: ${lulus} lulus, ${gagal} gagal`);
if (gagal > 0) process.exit(1);
