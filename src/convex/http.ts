import { httpRouter } from "convex/server";

import { api, internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { auth } from "./auth";
import { periksaTautanBerkas } from "./berkas";
import { kunciBot, samaAman } from "./botApi";

const http = httpRouter();

auth.addHttpRoutes(http);

/**
 * Endpoint heartbeat lokasi untuk layanan native.
 *
 * Kenapa ini ada padahal sudah ada mutasi `lokasi.catatLokasi`: Android
 * membatasi permintaan jaringan yang berasal dari WebView setelah ±5 menit
 * aplikasi di latar belakang, sedangkan permintaan HTTP native tidak. Layanan
 * lokasi (foreground service Android / Background Modes iOS) juga tidak
 * memegang sesi Convex Auth, jadi ia mengirim titik dengan token perangkat.
 *
 * Alur: klien native → POST /lokasi/heartbeat (token) → `heartbeatNative`
 * (internal mutation) → `simpanTitik` (validasi wilayah, akurasi, lompatan,
 * dan deteksi mock location dari field `mock`).
 * Sumber titik ditetapkan SERVER sebagai "aplikasi", bukan diklaim klien.
 */

/** Batas ukuran body — cukup untuk satu titik, menutup body raksasa. */
const MAX_BODY_BYTE = 2_048;

/**
 * Header CORS. Aman memakai "*" karena endpoint ini diautentikasi token
 * (bukan cookie), sehingga tidak ada kredensial yang ikut terkirim otomatis.
 */
const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

function balas(status: number, isi: unknown): Response {
  return new Response(JSON.stringify(isi), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

/**
 * Ubah galat Convex menjadi pesan yang layak dibaca nasabah di WhatsApp.
 *
 * Convex membungkus galat dari fungsi dengan awalan teknis seperti
 * `Uncaught Error: ` atau `[CONVEX M(loans:...)] `. Teks itu tidak berguna bagi
 * nasabah, dan lebih buruk: terlihat seperti aplikasi rusak padahal pesannya
 * justru sedang menjelaskan kenapa pengajuan ditolak.
 *
 * Yang dibuang hanya pembungkusnya; isi pesannya dipertahankan apa adanya
 * supaya bot bisa menyampaikannya bulat-bulat.
 */
function pesanUntukNasabah(err: unknown, cadangan: string): string {
  const mentah = err instanceof Error ? err.message : "";
  if (mentah.trim() === "") return cadangan;

  // Galat validasi Convex membocorkan nama validator, path, dan daftar field
  // internal. Itu tidak boleh sampai ke nasabah: isinya panjang, tidak
  // terbaca, dan menunjukkan struktur internal. Ganti dengan pesan yang bisa
  // ditindaklanjuti.
  if (
    /ArgumentValidationError|ValidatorError/i.test(mentah) ||
    /missing the required field/i.test(mentah) ||
    /^Validator:/m.test(mentah)
  ) {
    const field = /required field `([^`]+)`/i.exec(mentah)?.[1];
    return field !== undefined
      ? `Data yang dikirim belum lengkap: \`${field}\` wajib diisi.`
      : "Data yang dikirim belum lengkap atau formatnya tidak sesuai. Periksa kembali isian wajib.";
  }

  return (
    mentah
      // `Uncaught Error: ` di awal.
      .replace(/^Uncaught\s+(Error|ConvexError):\s*/i, "")
      // `[CONVEX M(loans:createLoanApplication)] ` dan sejenisnya.
      .replace(/^\[CONVEX [^\]]*\]\s*/i, "")
      // `[Request ID: ...] ` kadang ikut menempel.
      .replace(/^\[Request ID:[^\]]*\]\s*/i, "")
      // Baris stack trace (`    at handler (../src/convex/x.ts:47:8)`) ikut
      // terbawa di sebagian galat Convex. Isinya membocorkan path file dan
      // nomor baris internal - tidak berguna bagi nasabah, dan tidak boleh
      // terlihat. Buang setiap baris yang dimulai dengan `at `.
      .replace(/\n\s+at\s+[^\n]*/g, "")
      .trim() || cadangan
  );
}

/**
 * Header CORS untuk endpoint BACA (pengaturan aplikasi). Aman `*` karena
 * endpointnya publik dan tidak menerima kredensial apa pun.
 */
const CORS_BACA: Record<string, string> = {
  ...CORS,
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

/** Token dari header `Authorization: Bearer ...` atau field `token`. */
function tokenDari(request: Request, isi: Record<string, unknown>): string {
  const otorisasi = request.headers.get("Authorization") ?? "";
  if (otorisasi.toLowerCase().startsWith("bearer ")) {
    const dariHeader = otorisasi.slice(7).trim();
    if (dariHeader !== "") return dariHeader;
  }
  return typeof isi.token === "string" ? isi.token.trim() : "";
}

function angkaMasuk(isi: Record<string, unknown>, kunci: string): number | null {
  const nilai = isi[kunci];
  return typeof nilai === "number" && Number.isFinite(nilai) ? nilai : null;
}

/**
 * Baca body teks dengan batas BYTE yang ditegakkan SEBELUM/DImemori penuh.
 *
 * `request.text()` membaca seluruh body ke memori lebih dulu, jadi batas yang
 * diperiksa setelahnya tidak melindungi dari body raksasa. Helper ini menolak
 * lewat Content-Length bila ada, lalu membaca stream potong per potong dan
 * berhenti begitu melewati batas. Panjang dihitung dalam byte UTF-8, bukan
 * jumlah karakter UTF-16 (`mentah.length` bisa beberapa kali lebih kecil untuk
 * karakter multi-byte).
 *
 * Mengembalikan null bila terlalu besar.
 */
async function bacaTeksBerbatas(request: Request, maxByte: number): Promise<string | null> {
  const panjang = request.headers.get("content-length");
  if (panjang !== null) {
    const angka = Number(panjang);
    if (Number.isFinite(angka) && angka > maxByte) return null;
  }
  if (request.body === null) return "";
  const pembaca = request.body.getReader();
  const potongan: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await pembaca.read();
    if (done) break;
    if (value === undefined) continue;
    total += value.byteLength;
    if (total > maxByte) {
      await pembaca.cancel().catch(() => undefined);
      return null;
    }
    potongan.push(value);
  }
  const gabungan = new Uint8Array(total);
  let posisi = 0;
  for (const bagian of potongan) {
    gabungan.set(bagian, posisi);
    posisi += bagian.byteLength;
  }
  return new TextDecoder().decode(gabungan);
}

http.route({
  path: "/lokasi/heartbeat",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: CORS })),
});

http.route({
  path: "/lokasi/heartbeat",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const mentah = await bacaTeksBerbatas(request, MAX_BODY_BYTE);
    if (mentah === null) {
      return balas(413, { ok: false, error: "Body terlalu besar." });
    }

    let diurai: unknown;
    try {
      diurai = JSON.parse(mentah);
    } catch {
      return balas(400, { ok: false, error: "Body harus berupa JSON." });
    }
    if (typeof diurai !== "object" || diurai === null || Array.isArray(diurai)) {
      return balas(400, { ok: false, error: "Body harus berupa objek JSON." });
    }
    const isi = diurai as Record<string, unknown>;

    const token = tokenDari(request, isi);
    if (token === "") {
      return balas(401, { ok: false, error: "Token perangkat wajib dikirim." });
    }

    const lat = angkaMasuk(isi, "lat");
    const lng = angkaMasuk(isi, "lng");
    const akurasi = angkaMasuk(isi, "akurasi");
    if (lat === null || lng === null || akurasi === null) {
      return balas(400, {
        ok: false,
        error: "`lat`, `lng`, dan `akurasi` wajib berupa angka.",
      });
    }

    try {
      const hasil = await ctx.runMutation(internal.lokasi.heartbeatNative, {
        token,
        lat,
        lng,
        akurasi,
        platform: typeof isi.platform === "string" ? isi.platform : undefined,
        versiApp: typeof isi.versiApp === "string" ? isi.versiApp : undefined,
        // Perangkat yang jujur melaporkan mock location-nya sendiri; titik itu
        // ditolak `simpanTitik` (yang juga punya heuristik tanpa kerja sama
        // klien: akurasi mustahil & lompatan tidak wajar).
        mock: isi.mock === true ? true : undefined,
      });
      if (!hasil.ok) {
        return balas(401, { ok: false, error: "Token perangkat tidak dikenal." });
      }
      return balas(200, { ok: true, waktu: hasil.waktu });
    } catch (err) {
      // Validasi titik (di luar wilayah, akurasi buruk, lompatan mustahil)
      // berasal dari `simpanTitik`; pesannya sudah siap ditampilkan ke pengguna.
      const pesan = err instanceof Error ? err.message : "Gagal menyimpan titik lokasi.";
      return balas(400, { ok: false, error: pesan });
    }
  }),
});

/**
 * Pengaturan aplikasi Android untuk klien apa pun.
 *
 * Kenapa lewat HTTP, bukan hanya query Convex: aplikasi Android boleh jadi
 * pembungkus WebView/native yang tidak memakai SDK Convex (mis. Kotlin, Flutter,
 * atau Capacitor). Endpoint GET sederhana ini memuat splash screen, logo, nama,
 * dan warna yang diatur admin dari panel — jadi ganti splash/logo tidak perlu
 * build ulang: aplikasi cukup memuat ulang endpoint ini saat dibuka.
 *
 * Isinya sama persis dengan `api.androidApp.asetAktif` (satu sumber di
 * lib/asetAndroidApp), tidak ada data sensitif, dan tanpa autentikasi.
 */
http.route({
  path: "/api/aplikasi-android",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: CORS_BACA })),
});

http.route({
  path: "/api/aplikasi-android",
  method: "GET",
  handler: httpAction(async (ctx) => {
    try {
      const data = await ctx.runQuery(api.androidApp.asetAktif, {});
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: {
          ...CORS_BACA,
          "Content-Type": "application/json",
          // Selalu segar: aplikasi memakainya sebagai sumber aset saat dibuka.
          "Cache-Control": "no-store",
        },
      });
    } catch (err) {
      const pesan = err instanceof Error ? err.message : "Gagal membaca pengaturan aplikasi.";
      return new Response(JSON.stringify({ ok: false, error: pesan }), {
        status: 500,
        headers: { ...CORS_BACA, "Content-Type": "application/json" },
      });
    }
  }),
});

/**
 * ENDPOINT HALAMAN CEK STATUS (tautan WhatsApp).
 *
 * Kenapa lewat HTTP action, bukan mutasi Convex biasa: hanya HTTP action yang
 * memegang header permintaan, sehingga **IP pemakai** bisa dibaca server
 * (`x-forwarded-for` / `cf-connecting-ip`) — bukan diklaim klien. Audit
 * verifikasi memang harus bisa dipertanggungjawabkan siapa-dari-mana, dan IP
 * yang dikirim klien tidak bisa dipercaya.
 *
 * Ketiganya publik (peminjam belum tentu punya akun aktif) tetapi tidak pernah
 * menerima kredensial: otorisasinya adalah token tautan 128 bit milik satu
 * pinjaman, dan setiap batas (jeda ping, kuota harian, jumlah unggahan)
 * ditegakkan di mutasi internal, bukan di klien.
 */

/** Batas body JSON endpoint cek-status — cukup untuk satu titik/verifikasi. */
const MAX_BODY_CEK_STATUS = 2_048;

/** IP pemakai dari header proxy; string kosong bila tidak ada. */
function ipPemakai(request: Request): string {
  const diteruskan = (request.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() ?? "";
  const kandidat = diteruskan !== "" ? diteruskan : (request.headers.get("cf-connecting-ip") ?? "").trim();
  return kandidat.slice(0, 64);
}

/** User agent pemakai (dipotong agar tidak membengkakkan baris audit). */
function uaPemakai(request: Request): string {
  return (request.headers.get("user-agent") ?? "").slice(0, 200);
}

/**
 * IP pemakai menurut server, untuk log anomali masuk (TOTP, klaim akun lama).
 *
 * Peramban tidak bisa membaca header proxy sendiri, jadi sebelum ini halaman
 * menanyakan IP-nya ke layanan pihak ketiga — permintaan itu diblokir CSP dan
 * mengirim alamat pemakai ke luar. Endpoint ini menjawab dari header yang sama
 * dengan `/api/cek-status/*`, tanpa pihak ketiga. Publik dan tanpa kredensial:
 * isinya hanya alamat pemanggil itu sendiri.
 */
http.route({
  path: "/api/klien/ip",
  method: "GET",
  handler: httpAction(async (_ctx, request) => {
    return new Response(JSON.stringify({ ip: ipPemakai(request) }), {
      status: 200,
      headers: {
        ...CORS_BACA,
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  }),
});

/** Urai body JSON objek dengan batas ukuran; null bila tidak sah. */
function uraiObjek(mentah: string): Record<string, unknown> | null {
  if (mentah.length > MAX_BODY_CEK_STATUS) return null;
  try {
    const nilai: unknown = JSON.parse(mentah);
    if (typeof nilai !== "object" || nilai === null || Array.isArray(nilai)) return null;
    return nilai as Record<string, unknown>;
  } catch {
    return null;
  }
}

for (const lokasiCekStatus of ["/api/cek-status/titik", "/api/cek-status/url-unggah", "/api/cek-status/verifikasi"]) {
  http.route({
    path: lokasiCekStatus,
    method: "OPTIONS",
    handler: httpAction(async () => new Response(null, { status: 204, headers: CORS })),
  });
}

http.route({
  path: "/api/cek-status/url-unggah",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const mentahCek = await bacaTeksBerbatas(request, MAX_BODY_CEK_STATUS);
    if (mentahCek === null) return balas(413, { ok: false, error: "Body terlalu besar." });
    const isi = uraiObjek(mentahCek);
    if (isi === null) return balas(400, { ok: false, error: "Body harus berupa objek JSON yang wajar." });
    const token = typeof isi.token === "string" ? isi.token : "";
    try {
      const hasil = await ctx.runMutation(internal.tautanStatus.urlUnggahSelfie, { token });
      if (!hasil.ok) return balas(403, { ok: false, error: hasil.pesan });
      return balas(200, { ok: true, url: hasil.url, maksByte: hasil.maksByte });
    } catch (err) {
      const pesan = err instanceof Error ? err.message : "Gagal menyiapkan unggahan foto.";
      return balas(400, { ok: false, error: pesan });
    }
  }),
});

http.route({
  path: "/api/cek-status/titik",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const mentahCek = await bacaTeksBerbatas(request, MAX_BODY_CEK_STATUS);
    if (mentahCek === null) return balas(413, { ok: false, error: "Body terlalu besar." });
    const isi = uraiObjek(mentahCek);
    if (isi === null) return balas(400, { ok: false, error: "Body harus berupa objek JSON yang wajar." });
    const token = typeof isi.token === "string" ? isi.token : "";
    const lat = angkaMasuk(isi, "lat");
    const lng = angkaMasuk(isi, "lng");
    const akurasi = angkaMasuk(isi, "akurasi");
    if (lat === null || lng === null || akurasi === null) {
      return balas(400, { ok: false, error: "`lat`, `lng`, dan `akurasi` wajib berupa angka." });
    }
    try {
      const hasil = await ctx.runMutation(internal.tautanStatus.updateBorrowerLiveLocation, {
        token,
        lat,
        lng,
        akurasi,
        ipAddress: ipPemakai(request),
        userAgent: uaPemakai(request),
      });
      // Ping yang terlalu rapat diabaikan dengan status 200: itu bukan galat
      // pengguna, dan klien tidak perlu menampilkan apa pun.
      if (!hasil.ok) return balas(200, { ok: false, diabaikan: true, error: hasil.pesan });
      return balas(200, { ok: true, waktu: hasil.waktu, catatan: hasil.catatan });
    } catch (err) {
      const pesan = err instanceof Error ? err.message : "Gagal menyimpan titik lokasi.";
      return balas(400, { ok: false, error: pesan });
    }
  }),
});

http.route({
  path: "/api/cek-status/verifikasi",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const mentahCek = await bacaTeksBerbatas(request, MAX_BODY_CEK_STATUS);
    if (mentahCek === null) return balas(413, { ok: false, error: "Body terlalu besar." });
    const isi = uraiObjek(mentahCek);
    if (isi === null) return balas(400, { ok: false, error: "Body harus berupa objek JSON yang wajar." });
    const token = typeof isi.token === "string" ? isi.token : "";
    const fileId = typeof isi.fileId === "string" ? isi.fileId : "";
    const diambilPada = angkaMasuk(isi, "diambilPada");
    if (fileId === "" || diambilPada === null) {
      return balas(400, { ok: false, error: "`fileId` dan `diambilPada` wajib dikirim." });
    }
    // Bentuk ID penyimpanan disaring DI SINI (panjang & karakter) supaya
    // permintaan yang jelas ngawur tidak sampai ke penyimpanan; kebenaran ID-nya
    // sendiri diperiksa mutasi lewat keberadaan baris `_storage`.
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(fileId)) {
      return balas(400, {
        ok: false,
        error: "ID berkas foto tidak sah. Ambil ulang foto verifikasi dari halaman ini.",
      });
    }
    const lat = angkaMasuk(isi, "lat");
    const lng = angkaMasuk(isi, "lng");
    const akurasi = angkaMasuk(isi, "akurasi");
    try {
      const hasil = await ctx.runMutation(internal.tautanStatus.catatVerifikasi, {
        token,
        // Mutasi memverifikasi bahwa berkasnya benar-benar ada dan ukurannya
        // wajar; ID yang tidak ada berakhir sebagai pesan jujur ke peminjam.
        selfieFileId: fileId,
        diambilPada,
        ...(lat !== null ? { lat } : {}),
        ...(lng !== null ? { lng } : {}),
        ...(akurasi !== null ? { akurasi } : {}),
        ipAddress: ipPemakai(request),
        userAgent: uaPemakai(request),
      });
      if (!hasil.ok) return balas(400, { ok: false, error: hasil.pesan });
      return balas(200, { ok: true, waktu: hasil.waktu });
    } catch (err) {
      const pesan = err instanceof Error ? err.message : "Gagal menyimpan verifikasi.";
      return balas(400, { ok: false, error: pesan });
    }
  }),
});

/**
 * Penyaji berkas sensitif (KTP, selfie, slip, foto jaminan).
 *
 * Bukan `ctx.storage.getUrl()`: URL penyimpanan Convex permanen dan terbuka
 * bagi siapa pun yang memegangnya. Tautan di sini harus membawa tanda tangan
 * berumur pendek yang dibuat `berkas.tautanBerkas`, jadi tautan yang pernah
 * diteruskan berhenti bekerja setelah satu jam.
 */
http.route({
  path: "/berkas",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const id = url.searchParams.get("id") ?? "";
    const exp = Number(url.searchParams.get("exp"));
    const sig = url.searchParams.get("sig") ?? "";

    // Rahasia yang hilang bukan tautan palsu: bedakan jawabannya supaya admin
    // membaca "konfigurasi belum lengkap", bukan "tautan kedaluwarsa".
    let sah: boolean;
    try {
      sah = await periksaTautanBerkas({ id, exp, sig });
    } catch (galat) {
      console.error("Tautan berkas tidak bisa diverifikasi:", galat);
      return new Response(
        "Berkas belum bisa disajikan: rahasia penanda tangan tautan belum diset di environment deployment.",
        {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
        },
      );
    }
    if (!sah) {
      return new Response("Tautan berkas tidak valid atau sudah kedaluwarsa.", {
        status: 403,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    // Bentuk ID disaring sebelum menyentuh penyimpanan; tanda tangan di atas
    // sudah memastikan ID ini yang diterbitkan server, bukan tebakan pemanggil.
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) {
      return new Response("Berkas tidak ditemukan.", {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    const blob = await ctx.storage.get(id as Id<"_storage">);
    if (blob === null) {
      return new Response("Berkas tidak ditemukan.", {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    return new Response(blob, {
      headers: {
        "Content-Type": blob.type || "application/octet-stream",
        "Content-Disposition": "inline",
        // Jangan disimpan di cache publik: tautannya pribadi dan berumur pendek.
        "Cache-Control": "private, max-age=60",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }),
});

/**
 * Webhook status transaksi dari server pulsa/H2H.
 *
 * Ditandatangani HMAC-SHA1 atas body MENTAH, sesuai format Digiflazz:
 * `X-Hub-Signature: sha1=<hex>`. Body diperiksa sebelum diurai, karena
 * mengurai lalu menyusun ulang JSON akan mengubah byte dan membuat tanda tangan
 * yang sah terlihat palsu.
 *
 * Tanpa `PPOB_H2H_WEBHOOK_SECRET` endpoint ini MENOLAK semua permintaan:
 * status pesanan adalah dasar pengiriman barang digital, jadi pintu tanpa
 * verifikasi lebih berbahaya daripada webhook yang tidak aktif.
 */
http.route({
  path: "/ppob/webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const mentah = await bacaTeksBerbatas(request, 16_384);
    if (mentah === null) {
      return balas(413, { ok: false, error: "Body terlalu besar." });
    }

    const header = request.headers.get("X-Hub-Signature") ?? "";
    const tanda = header.toLowerCase().startsWith("sha1=")
      ? header.slice(5).trim()
      : "";
    if (tanda === "") {
      return balas(401, { ok: false, error: "Tanda tangan webhook tidak ada." });
    }
    // HMAC-SHA1 dihitung di action Node: Web Crypto runtime HTTP tidak
    // menjamin SHA-1, sedangkan Digiflazz menandatangani dengan SHA-1.
    const verifikasi = await ctx.runAction(internal.ppobH2h.verifikasiWebhook, {
      body: mentah,
      tanda,
    });
    if (!verifikasi.siap) {
      return balas(503, {
        ok: false,
        error: "PPOB_H2H_WEBHOOK_SECRET belum diisi di environment.",
      });
    }
    if (!verifikasi.cocok) {
      return balas(401, { ok: false, error: "Tanda tangan webhook tidak cocok." });
    }

    let diurai: unknown;
    try {
      diurai = JSON.parse(mentah);
    } catch {
      return balas(400, { ok: false, error: "Body harus berupa JSON." });
    }
    if (typeof diurai !== "object" || diurai === null) {
      return balas(400, { ok: false, error: "Body harus berupa objek JSON." });
    }

    const akar = diurai as Record<string, unknown>;
    const data =
      typeof akar.data === "object" && akar.data !== null
        ? (akar.data as Record<string, unknown>)
        : akar;
    const refId = typeof data.ref_id === "string" ? data.ref_id.trim() : "";
    const status = typeof data.status === "string" ? data.status.trim() : "";
    if (refId === "" || status === "") {
      return balas(400, { ok: false, error: "`ref_id` dan `status` wajib ada." });
    }

    try {
      const hasil = await ctx.runMutation(internal.ppob.terapkanStatus, {
        refId,
        status,
        ...(typeof data.rc === "string" || typeof data.rc === "number"
          ? { rc: String(data.rc) }
          : {}),
        ...(typeof data.sn === "string" && data.sn.trim() !== ""
          ? { sn: data.sn.trim() }
          : {}),
        ...(typeof data.message === "string" && data.message.trim() !== ""
          ? { pesan: data.message.trim() }
          : {}),
      });
      // Pesanan yang tidak dikenal tetap dijawab 200: bukan tugas provider
      // mengulang selamanya untuk referensi yang memang bukan miliknya.
      return balas(200, { ...hasil, ok: true });
    } catch (err) {
      return balas(500, {
        ok: false,
        error: err instanceof Error ? err.message : "Gagal menyimpan status.",
      });
    }
  }),
});

/* ==========================================================================
 * API BOT WHATSAPP
 *
 * Bot berjalan di VPS terpisah. Endpoint ini membuatnya menjadi KLIEN Convex,
 * bukan sistem kedua: pengajuan dari bot ditulis ke tabel `loans` yang sama
 * dengan website, lewat fungsi inti yang sama.
 *
 * Semua endpoint menuntut `BOT_API_KEY`. Bila kunci belum dikonfigurasi,
 * endpoint MENOLAK semua permintaan - bukan menerima tanpa verifikasi.
 * ========================================================================== */

/** Verifikasi header Authorization terhadap BOT_API_KEY. */
function kunciSah(request: Request): { siap: boolean; cocok: boolean } {
  const diharapkan = kunciBot();
  if (diharapkan === "") return { siap: false, cocok: false };
  const header = request.headers.get("Authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ")
    ? header.slice(7).trim()
    : "";
  return { siap: true, cocok: token !== "" && samaAman(token, diharapkan) };
}

/** Tolak dengan pesan seragam supaya tidak membocorkan keadaan kunci. */
function tolakKunci(v: { siap: boolean; cocok: boolean }): Response | null {
  if (!v.siap) {
    return balas(503, {
      ok: false,
      error: "BOT_API_KEY belum diisi di environment.",
    });
  }
  if (!v.cocok) {
    return balas(401, { ok: false, error: "Kunci API bot tidak sah." });
  }
  return null;
}

/** Baca body JSON dengan batas ukuran. */
async function bodyJson(
  request: Request,
): Promise<Record<string, unknown> | Response> {
  const mentah = await bacaTeksBerbatas(request, 262_144);
  if (mentah === null) {
    return balas(413, { ok: false, error: "Body terlalu besar." });
  }
  try {
    const diurai: unknown = JSON.parse(mentah);
    if (typeof diurai !== "object" || diurai === null || Array.isArray(diurai)) {
      return balas(400, { ok: false, error: "Body harus berupa objek JSON." });
    }
    return diurai as Record<string, unknown>;
  } catch {
    return balas(400, { ok: false, error: "Body bukan JSON yang sah." });
  }
}

http.route({
  path: "/bot/daftar",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const ditolak = tolakKunci(kunciSah(request));
    if (ditolak !== null) return ditolak;

    const body = await bodyJson(request);
    if (body instanceof Response) return body;

    const nomor = typeof body.nomor === "string" ? body.nomor : "";
    const nama = typeof body.nama === "string" ? body.nama : "";
    if (nomor === "" || nama === "") {
      return balas(400, { ok: false, error: "`nomor` dan `nama` wajib diisi." });
    }

    try {
      const hasil = await ctx.runMutation(internal.botApi._daftarDariBot, {
        nomor,
        nama,
      });
      return balas(200, hasil);
    } catch (err) {
      return balas(400, {
        ok: false,
        error: pesanUntukNasabah(err, "Pendaftaran gagal."),
      });
    }
  }),
});

http.route({
  path: "/bot/unggah-url",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const ditolak = tolakKunci(kunciSah(request));
    if (ditolak !== null) return ditolak;

    try {
      const url = await ctx.runMutation(internal.botApi._buatUrlUnggah, {});
      return balas(200, { ok: true, urlUnggah: url });
    } catch (err) {
      return balas(500, {
        ok: false,
        error: pesanUntukNasabah(err, "Gagal membuat URL unggah."),
      });
    }
  }),
});

http.route({
  path: "/bot/status",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const ditolak = tolakKunci(kunciSah(request));
    if (ditolak !== null) return ditolak;

    const nomor = new URL(request.url).searchParams.get("nomor") ?? "";
    if (nomor === "") {
      return balas(400, { ok: false, error: "Parameter `nomor` wajib ada." });
    }

    const hasil = await ctx.runQuery(internal.botApi._statusPengajuan, { nomor });
    return balas(200, hasil);
  }),
});

http.route({
  path: "/bot/pengajuan",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const ditolak = tolakKunci(kunciSah(request));
    if (ditolak !== null) return ditolak;

    const body = await bodyJson(request);
    if (body instanceof Response) return body;

    const nomor = typeof body.nomor === "string" ? body.nomor : "";
    if (nomor === "") {
      return balas(400, { ok: false, error: "`nomor` wajib diisi." });
    }

    // Pemetaan nomor -> user dilakukan di sini, BUKAN dengan menerima `userId`
    // dari bot: bot tidak boleh bisa mengajukan atas nama orang lain hanya
    // dengan menebak ID.
    const user = await ctx.runQuery(internal.botApi._cariUserByNomor, { nomor });
    if (user === null) {
      return balas(404, {
        ok: false,
        error:
          "Nomor WhatsApp belum terdaftar. Daftarkan dulu lewat /bot/daftar.",
      });
    }

    const data = body.data;
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      return balas(400, { ok: false, error: "`data` wajib berupa objek." });
    }

    try {
      const hasil = await ctx.runMutation(internal.loans._ajukanDariBot, {
        userId: user.userId,
        // Validator tujuan memeriksa bentuknya; Convex menolak field tak dikenal
        // dan tipe yang salah sebelum inti pengajuan dijalankan.
        data: data as never,
      });
      return balas(200, hasil);
    } catch (err) {
      return balas(400, {
        ok: false,
        error: pesanUntukNasabah(err, "Pengajuan ditolak."),
      });
    }
  }),
});

http.route({
  path: "/bot/tagihan",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const ditolak = tolakKunci(kunciSah(request));
    if (ditolak !== null) return ditolak;

    const nomor = new URL(request.url).searchParams.get("nomor") ?? "";
    if (nomor === "") {
      return balas(400, { ok: false, error: "Parameter `nomor` wajib ada." });
    }

    const hasil = await ctx.runQuery(internal.botApi._tagihanBot, { nomor });
    return balas(200, hasil);
  }),
});

http.route({
  path: "/bot/pencairan",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const ditolak = tolakKunci(kunciSah(request));
    if (ditolak !== null) return ditolak;

    const body = await bodyJson(request);
    if (body instanceof Response) return body;

    const nomorReferensi =
      typeof body.nomorReferensi === "string" ? body.nomorReferensi.trim() : "";
    if (nomorReferensi === "") {
      return balas(400, {
        ok: false,
        error: "`nomorReferensi` wajib diisi.",
      });
    }
    const catatan =
      typeof body.catatan === "string" ? body.catatan : undefined;

    try {
      const hasil = await ctx.runMutation(internal.loans._danaiDariBot, {
        nomorReferensi,
        ...(catatan !== undefined ? { catatan } : {}),
      });
      return balas(200, hasil);
    } catch (err) {
      return balas(400, {
        ok: false,
        error: pesanUntukNasabah(err, "Pencairan ditolak."),
      });
    }
  }),
});

http.route({
  path: "/bot/pembayaran",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const ditolak = tolakKunci(kunciSah(request));
    if (ditolak !== null) return ditolak;

    const body = await bodyJson(request);
    if (body instanceof Response) return body;

    const nomorReferensi =
      typeof body.nomorReferensi === "string" ? body.nomorReferensi.trim() : "";
    const referensi =
      typeof body.referensi === "string" ? body.referensi.trim() : "";
    const jumlahMutasi =
      typeof body.jumlah === "number" ? body.jumlah : Number.NaN;

    if (nomorReferensi === "") {
      return balas(400, { ok: false, error: "`nomorReferensi` wajib diisi." });
    }
    if (referensi === "") {
      return balas(400, {
        ok: false,
        error: "`referensi` wajib diisi (dipakai sebagai kunci idempotensi).",
      });
    }
    if (!Number.isSafeInteger(jumlahMutasi) || jumlahMutasi <= 0) {
      return balas(400, {
        ok: false,
        error: "`jumlah` wajib rupiah bulat positif.",
      });
    }

    const tanggal =
      typeof body.tanggal === "number" ? body.tanggal : undefined;
    const catatan = typeof body.catatan === "string" ? body.catatan : undefined;

    try {
      const hasil = await ctx.runMutation(internal.botBayar._catatPembayaranDariBot, {
        nomorReferensi,
        referensi,
        jumlahMutasi,
        ...(tanggal !== undefined ? { tanggal } : {}),
        ...(catatan !== undefined ? { catatan } : {}),
      });

      // Nominal tidak sama persis: bukan galat sistem, tapi bot perlu tahu
      // berapa yang SEHARUSNYA dibayar supaya bisa memberi tahu nasabah.
      if (hasil.ok === false) {
        return balas(409, hasil);
      }
      return balas(200, hasil);
    } catch (err) {
      return balas(400, {
        ok: false,
        error: pesanUntukNasabah(err, "Pembayaran ditolak."),
      });
    }
  }),
});

/**
 * Pembayaran SEBAGIAN pinjaman harian.
 *
 * Jalur pelunasan penuh (`/bot/pembayaran`) menolak nominal yang tidak sama
 * persis dengan sisa tagihan. Akibatnya cicilan nasabah - uang yang SUDAH
 * diterima admin - tidak punya tempat mencatat, dan situs tetap menagih
 * penuh. Endpoint ini menerima nominal apa pun yang lebih kecil dari sisa,
 * lalu mengembalikan sisa terbaru supaya bot bisa memberi tahu nasabah.
 */
http.route({
  path: "/bot/pembayaran-sebagian",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const ditolak = tolakKunci(kunciSah(request));
    if (ditolak !== null) return ditolak;

    const body = await bodyJson(request);
    if (body instanceof Response) return body;

    const nomorReferensi =
      typeof body.nomorReferensi === "string" ? body.nomorReferensi.trim() : "";
    const referensi =
      typeof body.referensi === "string" ? body.referensi.trim() : "";
    const jumlah = typeof body.jumlah === "number" ? body.jumlah : Number.NaN;

    if (nomorReferensi === "") {
      return balas(400, { ok: false, error: "`nomorReferensi` wajib diisi." });
    }
    if (referensi === "") {
      return balas(400, {
        ok: false,
        error: "`referensi` wajib diisi (dipakai sebagai kunci idempotensi).",
      });
    }
    if (!Number.isSafeInteger(jumlah) || jumlah <= 0) {
      return balas(400, {
        ok: false,
        error: "`jumlah` wajib rupiah bulat positif.",
      });
    }

    const tanggal = typeof body.tanggal === "number" ? body.tanggal : undefined;
    const catatan = typeof body.catatan === "string" ? body.catatan : undefined;

    try {
      const hasil = await ctx.runMutation(
        internal.pembayaranSebagian._catatPembayaranSebagianDariBot,
        {
          nomorReferensi,
          referensi,
          jumlah,
          ...(tanggal !== undefined ? { tanggal } : {}),
          ...(catatan !== undefined ? { catatan } : {}),
        },
      );
      return balas(200, hasil);
    } catch (err) {
      return balas(400, {
        ok: false,
        error: pesanUntukNasabah(err, "Pembayaran sebagian ditolak."),
      });
    }
  }),
});

http.route({
  path: "/bot/kyc",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const ditolak = tolakKunci(kunciSah(request));
    if (ditolak !== null) return ditolak;

    const body = await bodyJson(request);
    if (body instanceof Response) return body;

    const teks = (k: string) => (typeof body[k] === "string" ? body[k] : "");
    const wajib = [
      "nomor",
      "namaLengkap",
      "nik",
      "alamat",
      "pekerjaan",
      "sumberPenghasilan",
      "namaBank",
      "nomorRekening",
      "ktpId",
      "selfieKtpId",
      "buktiPenghasilanId",
    ];
    const kurang = wajib.filter((k) => teks(k).trim() === "");
    if (kurang.length > 0) {
      return balas(400, {
        ok: false,
        error: `Field wajib kosong: ${kurang.join(", ")}.`,
      });
    }
    if (body.persetujuan !== true) {
      return balas(400, {
        ok: false,
        error:
          "`persetujuan` wajib true. Bot harus benar-benar menanyakan persetujuan pemrosesan data pribadi, bukan mengirimkannya sendiri.",
      });
    }
    if (
      typeof body.penghasilanBulanan !== "number" ||
      !Number.isSafeInteger(body.penghasilanBulanan) ||
      body.penghasilanBulanan <= 0
    ) {
      return balas(400, {
        ok: false,
        error: "`penghasilanBulanan` wajib rupiah bulat positif.",
      });
    }

    try {
      // Pemilik berkas harus diketahui SEBELUM penanda ditulis: penanda mencatat
      // siapa pemilik sah storage itu.
      const pemilik = await ctx.runQuery(internal.botApi._cariUserByNomor, {
        nomor: teks("nomor"),
      });
      if (pemilik === null) {
        return balas(404, {
          ok: false,
          error:
            "Nomor WhatsApp belum terdaftar. Daftarkan dulu lewat /bot/daftar.",
        });
      }

      // Periksa isi ketiga berkas lebih dulu.
      //
      // WAJIB: `pastikanBerkasTerverifikasi` di kyc.ts menolak storageId yang
      // tidak punya baris di `berkasTerverifikasi`, dan baris itu hanya ditulis
      // oleh pemeriksaan isi. Tanpa langkah ini `/bot/kyc` gagal untuk siapa pun
      // dengan pesan "belum diperiksa server" - jalur WhatsApp berhenti tepat di
      // titik yang endpoint ini dimaksudkan untuk membuka.
      const berkas: Array<[string, string]> = [
        [teks("ktpId"), "Foto KTP"],
        [teks("selfieKtpId"), "Selfie dengan KTP"],
        [teks("buktiPenghasilanId"), "Bukti penghasilan"],
      ];
      for (const [id, label] of berkas) {
        await ctx.runAction(internal.berkasIdentitas._periksaBerkasBot, {
          id: id as never,
          label,
          userId: pemilik.userId,
        });
      }

      const hasil = await ctx.runMutation(internal.botKyc._simpanKycDariBot, {
        nomor: teks("nomor"),
        namaLengkap: teks("namaLengkap"),
        nik: teks("nik"),
        alamat: teks("alamat"),
        pekerjaan: teks("pekerjaan"),
        penghasilanBulanan: body.penghasilanBulanan,
        sumberPenghasilan: teks("sumberPenghasilan"),
        namaBank: teks("namaBank"),
        nomorRekening: teks("nomorRekening"),
        ktpId: teks("ktpId") as never,
        selfieKtpId: teks("selfieKtpId") as never,
        buktiPenghasilanId: teks("buktiPenghasilanId") as never,
        persetujuan: true,
        ...(teks("namaKontakDarurat") !== ""
          ? { namaKontakDarurat: teks("namaKontakDarurat") }
          : {}),
        ...(teks("nomorKontakDarurat") !== ""
          ? { nomorKontakDarurat: teks("nomorKontakDarurat") }
          : {}),
        ...(teks("hubunganKontakDarurat") !== ""
          ? { hubunganKontakDarurat: teks("hubunganKontakDarurat") }
          : {}),
      });
      return balas(200, hasil);
    } catch (err) {
      return balas(400, {
        ok: false,
        error: pesanUntukNasabah(err, "KYC ditolak."),
      });
    }
  }),
});

/**
 * Penerima kiriman migrasi dari dashboard bot.
 *
 * Token SENGAJA terpisah dari BOT_API_KEY: kiriman migrasi bisa membuat
 * pinjaman dan pengguna, sedangkan bot WhatsApp sehari-hari tidak boleh punya
 * kemampuan itu. Satu kunci yang bocor seharusnya tidak memberi keduanya.
 *
 * Migrasi 13 pinjaman sudah dijalankan dari sisi situs pada 29 Nov 2026, jadi
 * endpoint ini idempoten: pinjaman yang sudah ada dilaporkan `ada` dan tidak
 * disentuh. Mode `kering` tidak menulis apa pun.
 */
http.route({
  path: "/migrasi-bot",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const diharapkan = process.env.MIGRASI_TOKEN;
    if (diharapkan === undefined || diharapkan.trim() === "") {
      return balas(503, {
        ok: false,
        error: "Endpoint migrasi belum dikonfigurasi (MIGRASI_TOKEN kosong).",
      });
    }
    const header = request.headers.get("Authorization") ?? "";
    const cocok = /^Bearer\s+(.+)$/i.exec(header.trim());
    if (cocok === null || !samaAman(cocok[1]!.trim(), diharapkan)) {
      return balas(401, { ok: false, error: "Token migrasi tidak sah." });
    }

    const body = await bodyJson(request);
    if (body instanceof Response) return body;

    const mode = body.mode === "tulis" ? "tulis" : "kering";
    if (!Array.isArray(body.pinjaman)) {
      return balas(400, {
        ok: false,
        error: "`pinjaman` wajib berupa array.",
      });
    }
    if (body.pinjaman.length === 0) {
      return balas(400, { ok: false, error: "`pinjaman` kosong." });
    }
    if (body.pinjaman.length > 500) {
      return balas(400, {
        ok: false,
        error: "Terlalu banyak baris dalam satu kiriman (maksimal 500).",
      });
    }

    // Validasi bentuk tiap baris sebelum menyentuh database. Baris yang cacat
    // ditolak seluruh kiriman: lebih baik gagal utuh daripada setengah masuk.
    const bersih: Array<{
      ref: string;
      nomor: string;
      nama: string;
      pokok: number;
      kewajiban: number;
      cair: string;
      jatuhTempo: string;
      status: "aktif" | "lunas";
    }> = [];
    for (let i = 0; i < body.pinjaman.length; i += 1) {
      const b = body.pinjaman[i] as Record<string, unknown>;
      const teks = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : "");
      if (teks("ref") === "" || teks("nomor") === "" || teks("cair") === "") {
        return balas(400, {
          ok: false,
          error: `Baris ke-${i + 1}: \`ref\`, \`nomor\`, dan \`cair\` wajib ada.`,
        });
      }
      if (typeof b.pokok !== "number" || typeof b.kewajiban !== "number") {
        return balas(400, {
          ok: false,
          error: `Baris ke-${i + 1}: \`pokok\` dan \`kewajiban\` wajib angka.`,
        });
      }
      const status = b.status === "lunas" ? "lunas" : "aktif";
      bersih.push({
        ref: teks("ref"),
        nomor: teks("nomor"),
        nama: teks("nama") || teks("nomor"),
        pokok: b.pokok,
        kewajiban: b.kewajiban,
        cair: teks("cair"),
        jatuhTempo: teks("jatuhTempo") || teks("cair"),
        status,
      });
    }

    try {
      const hasil =
        mode === "tulis"
          ? await ctx.runMutation(internal.migrasiTerima._terimaKiriman, { pinjaman: bersih })
          : await ctx.runMutation(internal.migrasiTerima._periksaKiriman, { pinjaman: bersih });
      return balas(200, hasil);
    } catch (err) {
      return balas(400, {
        ok: false,
        error: pesanUntukNasabah(err, "Kiriman migrasi ditolak."),
      });
    }
  }),
});

/**
 * Simpan titik lokasi dari share location WhatsApp.
 *
 * Bot membaca `degreesLatitude`/`degreesLongitude` dari pesan lokasi, lalu
 * mengirimnya ke sini. Setelah ini bot punya 10 menit untuk mengirim
 * `/bot/pengajuan` dengan `lokasiAjukan` yang sama.
 *
 * Ini memenuhi gerbang lokasi dengan koordinat NYATA dari perangkat nasabah,
 * bukan dengan mengecualikan kanal bot.
 */
http.route({
  path: "/bot/lokasi",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const ditolak = tolakKunci(kunciSah(request));
    if (ditolak !== null) return ditolak;

    const body = await bodyJson(request);
    if (body instanceof Response) return body;

    const nomor = typeof body.nomor === "string" ? body.nomor.trim() : "";
    if (nomor === "") {
      return balas(400, { ok: false, error: "`nomor` wajib diisi." });
    }
    if (typeof body.lat !== "number" || typeof body.lng !== "number") {
      return balas(400, {
        ok: false,
        error:
          "`lat` dan `lng` wajib angka. Ambil dari `degreesLatitude`/`degreesLongitude` pada message.locationMessage atau liveLocationMessage.",
      });
    }

    try {
      const hasil = await ctx.runMutation(internal.lokasiBot._simpanLokasiDariBot, {
        nomor,
        lat: body.lat,
        lng: body.lng,
        ...(typeof body.akurasi === "number" ? { akurasi: body.akurasi } : {}),
        ...(typeof body.jenis === "string" ? { jenis: body.jenis } : {}),
        ...(typeof body.detikBerlaku === "number"
          ? { detikBerlaku: body.detikBerlaku }
          : {}),
      });
      return balas(200, hasil);
    } catch (err) {
      return balas(400, {
        ok: false,
        error: pesanUntukNasabah(err, "Lokasi ditolak."),
      });
    }
  }),
});

/**
 * Putuskan KYC dari bot - HANYA untuk nomor uji.
 *
 * Keputusan KYC di produksi tetap harus dari admin di situs. Endpoint ini ada
 * supaya alur pengajuan bisa diuji ujung-ke-ujung tanpa menunggu admin, dan ia
 * menolak setiap nomor yang tidak terdaftar di `BOT_NOMOR_UJI`. Variabel kosong
 * berarti endpoint menolak semua - perilaku bawaan aman, bukan terbuka.
 */
http.route({
  path: "/bot/kyc-setujui",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const ditolak = tolakKunci(kunciSah(request));
    if (ditolak !== null) return ditolak;

    const body = await bodyJson(request);
    if (body instanceof Response) return body;

    const nomor = typeof body.nomor === "string" ? body.nomor.trim() : "";
    if (nomor === "") {
      return balas(400, { ok: false, error: "`nomor` wajib diisi." });
    }
    const keputusan = body.keputusan;
    if (keputusan !== "VERIFIED" && keputusan !== "REJECTED") {
      return balas(400, {
        ok: false,
        error: "`keputusan` wajib \"VERIFIED\" atau \"REJECTED\".",
      });
    }

    try {
      const hasil = await ctx.runMutation(internal.botKycSetujui._putuskanKycDariBot, {
        nomor,
        keputusan,
        ...(typeof body.catatan === "string" ? { catatan: body.catatan } : {}),
      });
      return balas(200, hasil);
    } catch (err) {
      return balas(403, {
        ok: false,
        error: pesanUntukNasabah(err, "Putusan KYC ditolak."),
      });
    }
  }),
});

/**
 * Ubah status pinjaman dari bot - HANYA untuk pinjaman akun uji.
 *
 * Mutation publik (approveLoan, markLoanInReview, rejectLoan) tetap menuntut
 * admin login. Endpoint ini memberi aktor sistem supaya alur chat bisa diuji
 * ujung-ke-ujung tanpa admin di panel, dan menolak setiap pinjaman yang bukan
 * milik nomor di `BOT_NOMOR_UJI`. Variabel kosong berarti menolak semua.
 *
 * Seluruh validasi transisi tetap berjalan - yang diganti hanya aktornya.
 */
http.route({
  path: "/bot/persetujuan",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const ditolak = tolakKunci(kunciSah(request));
    if (ditolak !== null) return ditolak;

    const body = await bodyJson(request);
    if (body instanceof Response) return body;

    const nomorReferensi =
      typeof body.nomorReferensi === "string" ? body.nomorReferensi.trim() : "";
    if (nomorReferensi === "") {
      return balas(400, { ok: false, error: "`nomorReferensi` wajib diisi." });
    }
    if (typeof body.status !== "string" || body.status === "") {
      return balas(400, {
        ok: false,
        error:
          "`status` wajib diisi (mis. \"sedang_direview\", \"disetujui\", \"ditolak\").",
      });
    }

    try {
      const hasil = await ctx.runMutation(internal.loans._setStatusDariBot, {
        nomorReferensi,
        status: body.status as never,
        ...(typeof body.catatan === "string" ? { catatan: body.catatan } : {}),
      });
      return balas(200, hasil);
    } catch (err) {
      return balas(403, {
        ok: false,
        error: pesanUntukNasabah(err, "Perubahan status ditolak."),
      });
    }
  }),
});

export default http;
