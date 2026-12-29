/// <reference types="vite/client" />
// Rahasia tautan berkas untuk uji: `convex/berkas.ts` menolak menandatangani
// tanpa rahasia asli, dan deployment uji tidak menyetel variabel environment.
process.env.BERKAS_LINK_SECRET ??= "uji-tautan-berkas-lokal";
// Rahasia HMAC kuitansi untuk uji (produksi wajib menyetel sendiri; tanpa ini
// kuitansi fail-closed dan tes tidak bisa menandatangani).
process.env.KUITANSI_SECRET ??= "uji-kuitansi-lokal-minimal-32-karakter-123";

/**
 * Modul Convex untuk convex-test.
 * Pola resmi: glob seluruh file fungsi di src/convex (eksklusi file test &
 * setup agar tidak rekursif) lalu dioper sebagai argumen kedua convexTest().
 */
export const modules = import.meta.glob("./**/!(*.*.*)*.*s");
