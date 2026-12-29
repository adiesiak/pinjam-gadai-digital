import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { formatRupiahAman } from "../lib/money";
import { formatTanggalWIB } from "../lib/waktu";
import { kunciNotifikasiPembaruan } from "../lib/pembaruanAplikasi";
import { LABEL_STATUS_KYC, type StatusKyc } from "../lib/kycStatus";
import { LABEL_STATUS_PENGADUAN } from "../lib/penagihan";
import type { KategoriNotifikasi } from "../lib/notifikasi";
import { JENIS_PROMO_BUNGA, jenisPromoBunga } from "../lib/promoBunga";
import { ADMIN_ROUTE } from "../lib/routes";
import { requireAdminSession } from "./adminAuthz";
import { pinjamanLunasMilikPendana } from "./penyediaDana";
import { kampanyeAktifUntukPengguna } from "./promosiNotifikasi";
import { BATAS_KAMPANYE_BELUM_DIBACA } from "../lib/promosiNotifikasi";

/**
 * Pusat notifikasi in-app PINDAI.
 *
 * RANCANGAN YANG SENGAJA DIPILIH
 *
 * Modul ini **tidak memiliki tabel notifikasi**. Daftarnya selalu DIHITUNG
 * ULANG dari data yang sudah ada di aplikasi:
 *
 * | Sumber                 | Jenis notifikasi        | Keadaan baca              |
 * | ---------------------- | ----------------------- | ------------------------- |
 * | `pengingat`            | info / peringatan / error | `notifikasiBaca`        |
 * | `lokasiPeringatan`     | peringatan              | `dibacaPada` (bawaan tabel)|
 * | `manualPaymentReceipts`| info / sukses / error   | `notifikasiBaca`          |
 * | `pengumuman` (CMS)     | info                    | `notifikasiBaca`          |
 * | `pengaduanNasabah` + `pengaduanPesan` | info / sukses / peringatan | `notifikasiBaca` |
 * | `kycRiwayat`           | info / sukses / peringatan | `notifikasiBaca`        |
 * | `loans` (status berubah) | info / sukses / peringatan | `notifikasiBaca`      |
 * | `pembaruanAplikasi`    | info                    | `notifikasiBaca`          |
 * | `voucher` (H-3)        | peringatan              | `notifikasiBaca`          |
 * | `doorprizeUndian`      | sukses                  | `notifikasiBaca`          |
 * | `promoBunga` / `promoPinjaman` (sedang berjalan) | info | `notifikasiBaca` |
 * | `kycProfil` (PENDING_REVIEW) | info               | `notifikasiBaca`          |
 *
 * Admin punya query terpisah `daftarAdmin` untuk antrean yang menunggu
 * tindakan. Isinya SENGAJA hanya nomor referensi tanpa nama, email, atau
 * nominal, dan dijaga `requireAdminSession` — sesi admin yang sudah lolos
 * TOTP, sama seperti panel admin web. Worker Android memakai sesi yang sama
 * dengan aplikasi; admin perlu memverifikasi TOTP sekali di perangkat agar
 * antrean admin ikut berbunyi. Bila belum, worker melewati antrean admin dan
 * tetap mengirim notifikasi nasabah (tidak gagal total).
 *
 * Konsekuensinya penting dan disengaja:
 *
 * 1. **Tidak ada notifikasi palsu.** Kalau sumbernya tidak ada, notifikasinya
 *    tidak ada. Tidak ada baris "selamat datang" atau pesan contoh yang dibuat
 *    hanya supaya panelnya terlihat penuh.
 * 2. **Tidak ada klaim pengiriman.** Modul ini tidak mengirim WhatsApp, email,
 *    atau push. Status pengiriman WA yang pernah terjadi tetap dibaca dari
 *    `lokasiPeringatan.waStatus` dan dilaporkan apa adanya — bukan diasumsikan.
 * 3. **Tidak ada scheduler baru.** Notifikasi dibuat oleh proses yang sudah ada
 *    (cron pengingat, heuristik lokasi, pencocokan admin), bukan oleh modul ini.
 *
 * `notifikasiBaca` hanya menyimpan keadaan milik pengguna (kunci mana yang sudah
 * dibaca dan kapan). Untuk peringatan lokasi, keadaan baca tetap `dibacaPada`
 * pada tabelnya sendiri supaya banner dashboard dan pusat notifikasi tidak
 * pernah berbeda pendapat.
 */

export type NotifikasiJenis = "info" | "sukses" | "peringatan" | "error";

export type NotifikasiItem = {
  /** Identitas stabil sumber (mis. "pengingat:<id>") — dasar keadaan baca. */
  kunci: string;
  jenis: NotifikasiJenis;
  judul: string;
  ringkasan: string;
  /** Waktu menurut server (epoch ms) — dasar urutan. */
  waktu: number;
  /** Rute dalam aplikasi untuk membuka detail terkait. */
  tautan: string;
  dibaca: boolean;
  /** Kelompok kanal notifikasi; selalu diisi saat dikirim ke klien. */
  kategori: KategoriNotifikasi;
};

/** Batas per sumber, supaya satu sumber tidak menelan seluruh daftar. */
const BATAS_PER_SUMBER = 6;
/** Batas total item yang dikirim ke klien. */
const BATAS_TOTAL = 18;
/** Batas pinjaman yang diperiksa pengingatnya (paling baru lebih dulu). */
const BATAS_PINJAMAN = 25;
/** Batas keputusan KYC terakhir yang diperiksa (paling baru lebih dulu). */
const BATAS_RIWAYAT_KYC = 5;
/** Batas pengaduan yang diperiksa kabar terbarunya (paling baru lebih dulu). */
const BATAS_PENGADUAN = 8;
/** Batas pesan petugas yang diperiksa per pengaduan. */
const BATAS_PESAN_PENGADUAN = 4;
/** Batas voucher yang diperiksa umur berlakunya. */
const BATAS_VOUCHER = 12;
/** Voucher diingatkan mulai H-3 sebelum masa berlakunya habis. */
const VOUCHER_INGAT_HARI = 3;
/** Batas undian terakhir yang diperiksa untuk kabar kemenangan. */
const BATAS_UNDIAN = 12;
/** Batas promo berjalan yang dikabarkan per tabel. */
const BATAS_PROMO = 3;
/** Batas antrean admin per sumber. */
const BATAS_ADMIN_PER_SUMBER = 4;
/** Batas total item pada daftar admin. */
const BATAS_ADMIN_TOTAL = 14;

/** Notifikasi beserta rujukan internalnya — dipakai untuk menandai dibaca. */
type ItemInternal = Omit<NotifikasiItem, "kategori"> & {
  sumber:
    | "pengingat"
    | "pengingatAngsuran"
    | "lokasi"
    | "bukti"
    | "pengumuman"
    | "pengaduan"
    | "kyc"
    | "pinjaman"
    | "pendana"
    | "pembaruan"
    | "voucher"
    | "undian"
    | "promo"
    | "kampanye"
    | "admin";
  /** Id baris sumber, bila sumbernya berbaris (pengingat/lokasi/bukti). */
  ref: string | null;
};

/**
 * Kelompok kanal untuk satu sumber notifikasi nasabah.
 *
 * Dipetakan di server (bukan ditebak dari awalan kunci di aplikasi) supaya
 * penamaan kunci bebas berubah tanpa memindahkan kanal pengguna.
 */
function kategoriUntuk(sumber: ItemInternal["sumber"]): KategoriNotifikasi {
  switch (sumber) {
    case "pengingat":
    case "pengingatAngsuran":
      return "tagihan";
    case "lokasi":
    case "pengaduan":
      return "akun";
    case "bukti":
    case "pendana":
      return "pembayaran";
    case "pengumuman":
    case "pembaruan":
    case "undian":
      return "umum";
    case "kyc":
      return "kyc";
    case "pinjaman":
      return "pengajuan";
    case "voucher":
    case "promo":
    case "kampanye":
      return "promo";
    case "admin":
      return "admin";
  }
}

/** Sesi wajib: hanya pengguna masuk non-tamu yang punya notifikasi. */
async function requirePengguna(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  if (userId === null) throw new Error("Harus masuk terlebih dahulu.");
  const user = await ctx.db.get(userId);
  if (user === null) throw new Error("Pengguna tidak ditemukan.");
  if (user.isAnonymous === true) {
    throw new Error(
      "Akun tamu hanya dapat melihat informasi. Masuk dengan akun terverifikasi untuk membuka notifikasi.",
    );
  }
  return { userId, user };
}

/** Label waktu relatif sebagai kalimat pengantar — bukan status, bukan janji. */
function kalimatWaktu(waktu: number, sekarang: number): string {
  const menit = Math.floor((sekarang - waktu) / 60_000);
  if (menit < 1) return "baru saja";
  if (menit < 60) return `${menit} menit lalu`;
  const jam = Math.floor(menit / 60);
  if (jam < 24) return `${jam} jam lalu`;
  const hari = Math.floor(jam / 24);
  return `${hari} hari lalu`;
}

/**
 * Bangun daftar notifikasi dari sumber aslinya.
 *
 * Dipakai baik oleh `daftar` (query) maupun oleh penanda dibaca (mutation),
 * sehingga kunci yang boleh ditandai SELALU sama dengan yang sedang terlihat
 * pengguna — tidak ada cara menandai notifikasi yang tidak pernah ada.
 */
export async function susunNotifikasi(
  ctx: QueryCtx,
  userId: Id<"users">,
): Promise<{ item: ItemInternal[]; belumDibaca: number }> {
  const sekarang = Date.now();
  const item: ItemInternal[] = [];

  // ===== Sumber 1: pengingat jatuh tempo (ditulis cron, bukan oleh modul ini)
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  const pinjamanTerbaru = loans
    .sort((a, b) => b._creationTime - a._creationTime)
    .slice(0, BATAS_PINJAMAN);
  const referensiPinjaman = new Map<string, string>(
    pinjamanTerbaru.map((loan) => [loan._id, loan.nomorReferensi]),
  );

  const pengingatPerPinjaman = await Promise.all(
    pinjamanTerbaru.map((loan) =>
      ctx.db
        .query("pengingat")
        .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
        .collect(),
    ),
  );
  const pengingat = pengingatPerPinjaman
    .flat()
    .sort((a, b) => b.waktu - a.waktu)
    .slice(0, BATAS_PER_SUMBER);

  for (const p of pengingat) {
    const referensi = referensiPinjaman.get(p.loanId) ?? "catatan pinjaman";
    const nominal = formatRupiahAman(p.jumlahKewajiban);
    const jenis: NotifikasiJenis =
      p.jenis === "terlambat" ? "error" : p.jenis === "jatuh_tempo" ? "peringatan" : "info";
    const judul =
      p.jenis === "terlambat"
        ? `Catatan pinjaman terlambat ${Math.abs(p.sisaHari)} hari`
        : p.jenis === "jatuh_tempo"
          ? "Jatuh tempo hari ini"
          : `Jatuh tempo ${p.sisaHari} hari lagi`;
    item.push({
      kunci: `pengingat:${p._id}`,
      sumber: "pengingat",
      ref: p._id,
      jenis,
      judul,
      ringkasan: `Pengingat internal untuk ${referensi} · kewajiban tercatat ${nominal} · ${kalimatWaktu(p.waktu, sekarang)}.`,
      waktu: p.waktu,
      tautan: "/dashboard?tab=jadwal",
      dibaca: false, // ditentukan di bawah dari tabel baca
    });
  }

  // ===== Sumber 2: peringatan pola koordinat (keadaan baca: `dibacaPada`)
  const peringatanLokasi = await ctx.db
    .query("lokasiPeringatan")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  for (const w of peringatanLokasi.sort((a, b) => b.waktu - a.waktu).slice(0, BATAS_PER_SUMBER)) {
    const wa =
      w.waStatus === "terkirim"
        ? "Peringatan WhatsApp tercatat terkirim."
        : w.waStatus === "gagal"
          ? "Percobaan kirim WhatsApp tercatat gagal."
          : w.waStatus === "tanpa_nomor"
            ? "Belum ada nomor WhatsApp lengkap untuk diberi tahu."
            : "Belum ada catatan pengiriman WhatsApp.";
    item.push({
      kunci: `lokasi:${w._id}`,
      sumber: "lokasi",
      ref: w._id,
      jenis: "peringatan",
      judul: "Koordinat perangkat tercatat berulang",
      ringkasan: `Penanda otomatis pada ${w.tanda.join(", ") || "pola koordinat"} · ${wa} · ${kalimatWaktu(w.waktu, sekarang)}.`,
      waktu: w.waktu,
      tautan: "/dashboard",
      dibaca: w.dibacaPada !== undefined,
    });
  }

  // ===== Sumber 3: bukti pembayaran manual yang sudah dikirim nasabah
  const bukti = await ctx.db
    .query("manualPaymentReceipts")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  for (const r of bukti.sort((a, b) => b._creationTime - a._creationTime).slice(0, BATAS_PER_SUMBER)) {
    const jenis: NotifikasiJenis =
      r.status === "dicocokkan" ? "sukses" : r.status === "ditolak" ? "error" : "info";
    const judul =
      r.status === "dicocokkan"
        ? "Bukti pembayaran dicocokkan"
        : r.status === "ditolak"
          ? "Bukti pembayaran ditolak admin"
          : "Bukti pembayaran menunggu pencocokan";
    const catatan = r.catatanAdmin ? ` Catatan admin: ${r.catatanAdmin}` : "";
    item.push({
      kunci: `bukti:${r._id}`,
      sumber: "bukti",
      ref: r._id,
      jenis,
      judul,
      ringkasan: `Bukti ${formatRupiahAman(r.jumlah)} untuk ${r.nomorReferensi} · status ${r.status.replace(/_/g, " ")} · ${kalimatWaktu(r._creationTime, sekarang)}.${catatan}`,
      waktu: r.dicocokkanPada ?? r._creationTime,
      tautan: "/dashboard?tab=riwayat",
      dibaca: false,
    });
  }

  // ===== Sumber 3b: pengingat angsuran H-3 / hari-H / H+1
  const pengingatAngsuran = await ctx.db
    .query("pengingatAngsuran")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .take(BATAS_PER_SUMBER);
  for (const p of pengingatAngsuran) {
    const angsuran = await ctx.db.get(p.angsuranId);
    if (angsuran === null) continue;
    const loan = await ctx.db.get(p.loanId);
    const jenis: NotifikasiJenis =
      p.sisaHari < 0 ? "error" : p.sisaHari === 0 ? "peringatan" : "info";
    const judul =
      p.sisaHari < 0
        ? "Angsuran sudah lewat jatuh tempo"
        : p.sisaHari === 0
          ? "Angsuran jatuh tempo hari ini"
          : `Angsuran jatuh tempo ${p.sisaHari} hari lagi`;
    item.push({
      kunci: `pengingatAngsuran:${p._id}`,
      sumber: "pengingatAngsuran",
      ref: p._id,
      jenis,
      judul,
      ringkasan: `Angsuran ${angsuran.nomor} · ${loan?.nomorReferensi ?? "pinjaman"} · ${formatRupiahAman(p.jumlahKewajiban)} · jatuh tempo ${formatTanggalWIB(angsuran.jatuhTempoPada)} · ${kalimatWaktu(p.waktu, sekarang)}.`,
      waktu: p.waktu,
      tautan: "/dashboard?tab=cicilan",
      dibaca: false,
    });
  }

  // ===== Sumber 4: pengumuman CMS (satu baris global)
  const pengumuman = await ctx.db
    .query("pengumuman")
    .withIndex("by_slot", (q) => q.eq("slot", "global"))
    .first();
  if (pengumuman !== null && pengumuman.aktif !== false && (pengumuman.teks ?? "").trim() !== "") {
    item.push({
      kunci: `pengumuman:${pengumuman.diperbaruiPada}`,
      sumber: "pengumuman",
      ref: null,
      jenis: "info",
      judul: "Pengumuman PINDAI",
      ringkasan: pengumuman.teks?.trim() ?? "",
      waktu: pengumuman.diperbaruiPada,
      // Tautan CMS dipakai hanya bila menunjuk rute internal aplikasi. `//host`
      // dan `/\host` adalah trik protokol-relatif yang dibaca peramban sebagai
      // situs lain; data lama bisa saja belum melewati validasi simpan.
      tautan:
        pengumuman.tautan &&
        pengumuman.tautan.startsWith("/") &&
        !pengumuman.tautan.startsWith("//") &&
        !pengumuman.tautan.startsWith("/\\")
          ? pengumuman.tautan
          : "/dashboard",
      dibaca: false,
    });
  }

  // ===== Sumber 5: pengaduan nasabah (helpdesk dua arah)
  //
  // Yang menjadi notifikasi HANYA perbuatan PETUGAS pada pengaduan nasabah:
  // perpindahan status dan balasan. Pesan yang nasabah tulis sendiri tidak
  // pernah muncul sebagai notifikasi untuk dirinya — memberitahukan orang atas
  // tulisannya sendiri adalah kebisingan, bukan informasi.
  const pengaduan = await ctx.db
    .query("pengaduanNasabah")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  const pengaduanTerbaru = [...pengaduan]
    .sort((a, b) => b.diperbaruiPada - a.diperbaruiPada)
    .slice(0, BATAS_PENGADUAN);

  const itemPengaduan: ItemInternal[] = [];
  for (const p of pengaduanTerbaru) {
    const statusLabel =
      LABEL_STATUS_PENGADUAN[p.status as keyof typeof LABEL_STATUS_PENGADUAN] ?? p.status;
    // Status "baru" berarti belum ada petugas yang menyentuhnya — itu keadaan
    // pengaduan yang baru dikirim sendiri.
    if (p.status !== "baru" && p.petugasLabel !== undefined) {
      const jenis: NotifikasiJenis =
        p.status === "selesai" ? "sukses" : p.status === "ditolak" ? "peringatan" : "info";
      const penyelesaian = (p.penyelesaian ?? "").trim();
      itemPengaduan.push({
        kunci: `pengaduan-status:${p._id}:${p.status}`,
        sumber: "pengaduan",
        ref: p._id,
        jenis,
        judul: `Pengaduan Anda berstatus ${statusLabel}`,
        ringkasan: `${p.nomorReferensi ?? "pengaduan umum"} · ditangani ${p.petugasLabel} · ${kalimatWaktu(p.ditutupPada ?? p.diperbaruiPada, sekarang)}.${
          penyelesaian === "" ? "" : ` Penyelesaian: ${penyelesaian}`
        }`,
        waktu: p.ditutupPada ?? p.diperbaruiPada,
        tautan: "/dashboard?tab=bantuan",
        dibaca: false,
      });
    }

    const pesan = await ctx.db
      .query("pengaduanPesan")
      .withIndex("by_pengaduan_dibuatPada", (q) => q.eq("pengaduanId", p._id))
      .order("desc")
      .take(BATAS_PESAN_PENGADUAN);
    for (const m of pesan) {
      if (m.arah !== "petugas") continue;
      itemPengaduan.push({
        kunci: `pengaduan-pesan:${m._id}`,
        sumber: "pengaduan",
        ref: m._id,
        jenis: "info",
        judul: "Ada balasan pada pengaduan Anda",
        ringkasan: `${p.nomorReferensi ?? "pengaduan umum"} · ${m.penulisLabel} · ${kalimatWaktu(m.dibuatPada, sekarang)}. ${m.isi}`,
        waktu: m.dibuatPada,
        tautan: "/dashboard?tab=bantuan",
        dibaca: false,
      });
    }
  }
  item.push(...itemPengaduan.slice(0, BATAS_PER_SUMBER));

  // ===== Sumber 6: keputusan KYC (verifikasi identitas)
  //
  // Sumbernya `kycRiwayat` — catatan transisi yang sudah ada dan append-only.
  // Yang menjadi notifikasi hanya KEPUTUSAN yang mengubah nasib pengajuan:
  // VERIFIED (lolos), REJECTED (ditolak), NEEDS_CORRECTION (perlu diperbaiki),
  // dan REVERIFICATION_REQUIRED (perlu diulang). Transisi ke IN_PROGRESS/
  // NOT_STARTED dilewati karena itu langkah nasabah sendiri, bukan kabar.
  const riwayatKyc = await ctx.db
    .query("kycRiwayat")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .take(BATAS_RIWAYAT_KYC);
  const itemKyc: ItemInternal[] = [];
  for (const r of riwayatKyc) {
    const keputusan: NotifikasiJenis | null =
      r.ke === "VERIFIED"
        ? "sukses"
        : r.ke === "REJECTED"
          ? "peringatan"
          : r.ke === "NEEDS_CORRECTION" || r.ke === "REVERIFICATION_REQUIRED"
            ? "peringatan"
            : null;
    if (keputusan === null) continue;
    const judulKyc =
      r.ke === "VERIFIED"
        ? "Verifikasi identitas Anda selesai"
        : r.ke === "REJECTED"
          ? "Verifikasi identitas Anda ditolak"
          : r.ke === "NEEDS_CORRECTION"
            ? "Verifikasi identitas perlu diperbaiki"
            : "Verifikasi identitas perlu diulang";
    itemKyc.push({
      kunci: `kyc:${r._id}`,
      sumber: "kyc",
      ref: r._id,
      jenis: keputusan,
      judul: judulKyc,
      ringkasan: `${LABEL_STATUS_KYC[r.ke as StatusKyc] ?? r.ke} · diputuskan oleh ${r.aktorLabel} · ${kalimatWaktu(r.waktu, sekarang)}.${
        r.catatan === undefined || r.catatan.trim() === "" ? "" : ` Catatan: ${r.catatan.trim()}`
      }`,
      waktu: r.waktu,
      tautan: "/dashboard?tab=kyc",
      dibaca: false,
    });
  }
  item.push(...itemKyc);

  // ===== Sumber 6b: pengajuan KYC yang sedang menunggu tinjauan
  //
  // Sumbernya `kycProfil` (keadaan SEKARANG), bukan `kycRiwayat`: yang perlu
  // diketahui nasabah adalah "berkas saya sedang ditinjau", dan status itu bisa
  // berakhir tanpa transisi baru. Transisi IN_PROGRESS tetap tidak dikabarkan;
  // hanya PENDING_REVIEW yang berarti berkas sudah lengkap dan menunggu petugas.
  // Waktu memakai `diajukanPada` (ditulis saat status masuk PENDING_REVIEW) —
  // baris lama tanpa penanda dilewati, bukan diberi tanggal karangan.
  const kycProfilSaya = await ctx.db
    .query("kycProfil")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .first();
  if (
    kycProfilSaya !== null &&
    kycProfilSaya.status === "PENDING_REVIEW" &&
    kycProfilSaya.diajukanPada !== undefined
  ) {
    const waktuKirim = kycProfilSaya.diajukanPada;
    item.push({
      // Kunci memuat `diajukanPada`: pengiriman ulang setelah perbaikan adalah
      // peristiwa baru, sedangkan status yang sama tidak mengulang kabar.
      kunci: `kycProses:${kycProfilSaya._id}:${waktuKirim}`,
      sumber: "kyc",
      ref: kycProfilSaya._id,
      jenis: "info",
      judul: "Verifikasi identitas sedang ditinjau",
      ringkasan: `Berkas dikirim ${kalimatWaktu(waktuKirim, sekarang)} dan sedang menunggu tinjauan petugas. Tidak ada yang perlu Anda lakukan sekarang; hasilnya akan muncul di pusat notifikasi.`,
      waktu: waktuKirim,
      tautan: "/dashboard?tab=kyc",
      dibaca: false,
    });
  }

  // ===== Sumber 7: status pinjaman berubah
  //
  // Waktunya diambil dari tanggal yang MEMANG menandai perpindahan itu
  // (didanaiPada/lunasPada/dibatalkanPada) atau `diputuskanPada` untuk keputusan
  // admin (ditolak/ditinjau/disetujui). Baris lama tanpa penanda dilewati — lebih
  // baik tidak ada notifikasi daripada notifikasi bertanggal karangan.
  // Khusus `diajukan`, waktu pengajuan memang `_creationTime` barisnya (sama
  // dengan yang dipakai antrean admin), jadi fallback itu sah dan bukan karangan.
  const itemPinjaman: ItemInternal[] = [];
  for (const loan of pinjamanTerbaru) {
    if (loan.status === "diajukan") {
      const waktu = loan.diajukanPada ?? loan._creationTime;
      itemPinjaman.push({
        kunci: `pinjaman:${loan._id}:diajukan`,
        sumber: "pinjaman",
        ref: loan._id,
        jenis: "info",
        judul: "Pengajuan pinjaman Anda diterima",
        ringkasan: `${loan.nomorReferensi} · diterima ${kalimatWaktu(waktu, sekarang)}. Pengajuan menunggu tinjauan petugas; kabar berikutnya muncul di pusat notifikasi.`,
        waktu,
        tautan: "/dashboard?tab=pinjaman",
        dibaca: false,
      });
      continue;
    }
    if (loan.status === "disetujui") {
      const waktu = loan.diputuskanPada;
      if (waktu === undefined) continue;
      itemPinjaman.push({
        kunci: `pinjaman:${loan._id}:disetujui`,
        sumber: "pinjaman",
        ref: loan._id,
        jenis: "sukses",
        judul: "Pengajuan pinjaman disetujui",
        ringkasan: `${loan.nomorReferensi} · disetujui ${kalimatWaktu(waktu, sekarang)}. Dana akan dicairkan setelah proses pencairan selesai.`,
        waktu,
        tautan: "/dashboard?tab=pinjaman",
        dibaca: false,
      });
      continue;
    }
    if (loan.status === "dibatalkan") {
      const waktu = loan.dibatalkanPada ?? loan.diputuskanPada;
      if (waktu === undefined) continue;
      itemPinjaman.push({
        kunci: `pinjaman:${loan._id}:dibatalkan`,
        sumber: "pinjaman",
        ref: loan._id,
        jenis: "info",
        judul: "Pengajuan Anda dibatalkan",
        ringkasan: `${loan.nomorReferensi} · ${kalimatWaktu(waktu, sekarang)}. Catatan ini bukan utang; hubungi tim PINDAI bila perlu pengajuan baru.`,
        waktu,
        tautan: "/dashboard?tab=pinjaman",
        dibaca: false,
      });
      continue;
    }
    if (loan.status === "ditolak") {
      const waktu = loan.diputuskanPada ?? loan.lunasPada;
      if (waktu === undefined) continue;
      const catatan = (loan.catatanReview ?? "").trim();
      itemPinjaman.push({
        kunci: `pinjaman:${loan._id}:ditolak`,
        sumber: "pinjaman",
        ref: loan._id,
        jenis: "peringatan",
        judul: "Pengajuan pinjaman ditolak",
        ringkasan: `${loan.nomorReferensi} · diputuskan ${kalimatWaktu(waktu, sekarang)}.${
          catatan === "" ? "" : ` Catatan petugas: ${catatan}`
        }`,
        waktu,
        tautan: "/dashboard?tab=pinjaman",
        dibaca: false,
      });
      continue;
    }
    if (loan.status === "lunas") {
      const waktu = loan.lunasPada;
      if (waktu === undefined) continue;
      itemPinjaman.push({
        kunci: `pinjaman:${loan._id}:lunas`,
        sumber: "pinjaman",
        ref: loan._id,
        jenis: "sukses",
        judul: "Pinjaman tercatat lunas",
        ringkasan: `${loan.nomorReferensi} · ${kalimatWaktu(waktu, sekarang)}. Kewajiban pada catatan PINDAI sudah terpenuhi; perpindahan dana ditangani di luar aplikasi.`,
        waktu,
        tautan: "/dashboard?tab=pinjaman",
        dibaca: false,
      });
      continue;
    }
    if (loan.status === "didanai" && loan.didanaiPada !== undefined) {
      const label = referensiPinjaman.get(loan._id) ?? loan.nomorReferensi;
      itemPinjaman.push({
        kunci: `pinjaman:${loan._id}:didanai`,
        sumber: "pinjaman",
        ref: loan._id,
        jenis: "sukses",
        judul: "Pinjaman Anda mulai berjalan",
        ringkasan: `${label} · dicatat berjalan ${kalimatWaktu(loan.didanaiPada, sekarang)}. Jadwal angsuran dan total kewajiban dapat dilihat pada tab Jadwal.`,
        waktu: loan.didanaiPada,
        tautan: "/dashboard?tab=jadwal",
        dibaca: false,
      });
      continue;
    }
    if (loan.status === "sedang_direview" && loan.diputuskanPada !== undefined) {
      itemPinjaman.push({
        kunci: `pinjaman:${loan._id}:ditinjau`,
        sumber: "pinjaman",
        ref: loan._id,
        jenis: "info",
        judul: "Pengajuan pinjaman sedang ditinjau",
        ringkasan: `${loan.nomorReferensi} · masuk peninjauan ${kalimatWaktu(loan.diputuskanPada, sekarang)}. Tidak ada yang perlu Anda lakukan sekarang.`,
        waktu: loan.diputuskanPada,
        tautan: "/dashboard?tab=pinjaman",
        dibaca: false,
      });
    }
  }
  item.push(...itemPinjaman.slice(0, BATAS_PER_SUMBER));

  // ===== Sumber 7b: promo yang SEDANG berjalan
  //
  // Hanya kampanye aktif yang rentangnya sudah mulai dan belum selesai. Promo
  // terjadwal atau sudah berakhir tidak dikabarkan; keduanya bukan tawaran yang
  // bisa dipakai sekarang. Kunci per baris + waktu `mulai` membuat satu
  // kampanye hanya muncul sekali di puncak daftar.
  const promoBungaBerjalan = (
    await ctx.db
      .query("promoBunga")
      .withIndex("by_aktif", (q) => q.eq("aktif", true))
      .collect()
  )
    .filter((p) => p.mulai <= sekarang && p.selesai >= sekarang)
    .sort((a, b) => b.mulai - a.mulai)
    .slice(0, BATAS_PROMO);
  for (const p of promoBungaBerjalan) {
    const jenis = jenisPromoBunga(p);
    const labelJenis =
      JENIS_PROMO_BUNGA.find((j) => j.value === jenis)?.label ?? jenis;
    const angka =
      jenis === "bunga_pengganti"
        ? `bunga ${p.persenBunga}%`
        : jenis === "potongan_bunga"
          ? `potongan ${p.potonganPersen ?? 0}%`
          : "bebas biaya admin";
    const daftarTenor =
      p.tenor.length > 0 ? ` · tenor ${p.tenor.join("/")} hari` : "";
    item.push({
      kunci: `promoBunga:${p._id}`,
      sumber: "promo",
      ref: p._id,
      jenis: "info",
      judul: "Promo bunga sedang berjalan",
      ringkasan: `${p.nama} · ${labelJenis} (${angka})${daftarTenor} · berlaku sampai ${formatTanggalWIB(p.selesai)}.`,
      waktu: p.mulai,
      tautan: "/dashboard?tab=form",
      dibaca: false,
    });
  }
  const promoPinjamanBerjalan = (
    await ctx.db
      .query("promoPinjaman")
      .withIndex("by_aktif", (q) => q.eq("aktif", true))
      .collect()
  )
    .filter(
      (p) =>
        p.aktif &&
        p.mulai <= sekarang &&
        p.selesai >= sekarang &&
        // Penempatan "promo" khusus halaman internal admin; kampanye yang hanya
        // di sana bukan tawaran untuk nasabah.
        p.penempatan.some((tempat) => tempat !== "promo"),
    )
    .sort((a, b) => b.mulai - a.mulai)
    .slice(0, BATAS_PROMO);
  for (const p of promoPinjamanBerjalan) {
    item.push({
      kunci: `promoPinjaman:${p._id}`,
      sumber: "promo",
      ref: p._id,
      jenis: "info",
      judul: p.judul.trim() || "Promo pinjaman sedang berjalan",
      ringkasan: `${p.deskripsi.trim()} · berlaku sampai ${formatTanggalWIB(p.selesai)}.`.trim(),
      waktu: p.mulai,
      tautan: "/dashboard?tab=form",
      dibaca: false,
    });
  }

  // ===== Sumber 7c: kampanye promosi lewat notifikasi (dibuat admin) =====
  //
  // Kampanye aktif + sedang berjalan + cocok audiens. Kunci stabil per baris
  // (`promosi:<id>`) sehingga dibaca/ditandai lewat jalur `notifikasiBaca`
  // yang sama. Anti-spam: hanya `BATAS_KAMPANYE_BELUM_DIBACA` kampanye yang
  // belum dibaca boleh tampil bersamaan; sisanya menunggu sampai yang lama
  // dibaca (atau kampanye lama berakhir).
  const kampanye = await kampanyeAktifUntukPengguna(ctx, userId);
  let kampanyeBelumDibaca = 0;
  for (const k of kampanye) {
    const sudah = await ctx.db
      .query("notifikasiBaca")
      .withIndex("by_user_kunci", (q) => q.eq("userId", userId).eq("kunci", `promosi:${k._id}`))
      .first();
    if (sudah === null) {
      if (kampanyeBelumDibaca >= BATAS_KAMPANYE_BELUM_DIBACA) continue;
      kampanyeBelumDibaca += 1;
    }
    item.push({
      kunci: `promosi:${k._id}`,
      sumber: "kampanye",
      ref: k._id,
      jenis: "info",
      judul: k.judul,
      ringkasan: k.isi,
      waktu: k.mulaiPada,
      tautan: k.tautan,
      dibaca: false,
    });
  }

  // ===== Sumber 8: pinjaman yang DIDANAI akun ini tercatat lunas
  //
  // Khusus akun penyedia dana. Kepemilikannya dibaca lewat aturan yang sama
  // dengan ruang pendana (`pinjamanLunasMilikPendana`), jadi kabar ini tidak
  // pernah menyebut pinjaman yang tidak tampil di portofolionya. Yang bisa
  // ditulis hanya angka yang memang tersimpan di pinjamannya.
  const pengguna = await ctx.db.get(userId);
  if (pengguna !== null) {
    const lunasPendana = (await pinjamanLunasMilikPendana(ctx, pengguna, userId)).sort(
      (a, b) => (b.lunasPada ?? 0) - (a.lunasPada ?? 0),
    );
    for (const loan of lunasPendana.slice(0, BATAS_PER_SUMBER)) {
      const waktu = loan.lunasPada;
      if (waktu === undefined) continue;
      item.push({
        kunci: `pendana:${loan._id}:lunas`,
        sumber: "pendana",
        ref: loan._id,
        jenis: "sukses",
        judul: "Pinjaman yang Anda danai tercatat lunas",
        ringkasan: `${loan.nomorReferensi} · pokok ${formatRupiahAman(loan.pokokPinjaman)} · ${kalimatWaktu(waktu, sekarang)}. Hasil dananya tercatat di ruang pendana.`,
        waktu,
        tautan: "/penyedia-dana",
        dibaca: false,
      });
    }
  }

  // ===== Sumber 8b: cicilan kredit barang yang didanai akun ini tercatat
  //
  // Sumbernya alokasi (`kreditFundings`), bukan pengajuan: pendana hanya boleh
  // menerima kabar dari kredit yang porsinya memang miliknya. Yang dilaporkan
  // cicilan TERAKHIR per alokasi — bukan setiap baris lama — supaya pusat
  // notifikasi tidak dibanjiri riwayat cicilan yang sudah lewat.
  if (pengguna !== null) {
    const alokasiKredit = await ctx.db
      .query("kreditFundings")
      .withIndex("by_dana", (q) => q.eq("danaId", userId))
      .collect();
    for (const f of alokasiKredit.filter((a) => a.status !== "dibatalkan").slice(0, 8)) {
      const kredit = await ctx.db.get(f.kreditId);
      if (kredit === null) continue;
      const terakhir = await ctx.db
        .query("kreditPayments")
        .withIndex("by_kredit", (q) => q.eq("kreditId", f.kreditId))
        .order("desc")
        .first();
      if (terakhir === null || terakhir.waktu <= f._creationTime) continue;
      item.push({
        kunci: `pendana:kredit:${f.kreditId}:${terakhir.bulanKe}`,
        sumber: "pendana",
        ref: f.kreditId,
        jenis: terakhir.bulanKe >= kredit.tenorBulan ? "sukses" : "info",
        judul:
          terakhir.bulanKe >= kredit.tenorBulan
            ? "Kredit yang Anda danai tercatat lunas"
            : "Cicilan kredit yang Anda danai sudah dibayar",
        ringkasan: `${kredit.nomorReferensi} · ${kredit.namaBarang} · cicilan ${terakhir.bulanKe}/${kredit.tenorBulan} sebesar ${formatRupiahAman(terakhir.totalDibayar)} · ${kalimatWaktu(terakhir.waktu, sekarang)}. Progres dan hak Imbal Hasil terlihat di ruang pendana.`,
        waktu: terakhir.waktu,
        tautan: "/penyedia-dana",
        dibaca: false,
      });
    }
  }

  // ===== Sumber 9: versi aplikasi Android yang baru diumumkan
  //
  // Sumbernya `pembaruanAplikasi` — baris yang HANYA ditulis admin saat benar-
  // benar mengumumkan versi. Tidak ada pengecekan versi di sini: server tidak
  // tahu APK mana yang sedang dipasang penerima, dan menebaknya akan membuat
  // notifikasi muncul untuk orang yang sudah memakai versi itu. Kuncinya
  // `pembaruan:<versionCode>` sehingga satu versi hanya satu kabar per akun.
  const versiTerbaru = await ctx.db
    .query("pembaruanAplikasi")
    .withIndex("by_versiKode")
    .order("desc")
    .first();
  if (versiTerbaru !== null) {
    const catatan = (versiTerbaru.catatan ?? "").trim();
    item.push({
      kunci: kunciNotifikasiPembaruan(versiTerbaru.versiKode),
      sumber: "pembaruan",
      ref: versiTerbaru._id,
      jenis: "info",
      judul: `PINDAI ${versiTerbaru.versiNama} sudah bisa dipasang`,
      ringkasan: `Versi baru diumumkan ${kalimatWaktu(versiTerbaru.diumumkanPada, sekarang)}.${
        catatan === "" ? "" : ` ${catatan}`
      } Buka halaman aplikasi untuk mengunduh dan memasang.`,
      waktu: versiTerbaru.diumumkanPada,
      tautan: "/aplikasi",
      dibaca: false,
    });
  }

  // ===== Sumber: voucher yang hampir kedaluwarsa (H-3) =====
  // Dihitung dari masa berlaku voucher itu sendiri, bukan dari baris pengingat:
  // tidak ada scheduler baru, dan memperpanjang voucher otomatis memindahkan
  // pengingatnya. Voucher yang sudah habis kuotanya tidak diingatkan — tidak ada
  // yang bisa diselamatkan dari kedaluwarsa.
  const voucherSaya = await ctx.db
    .query("voucher")
    .withIndex("by_pemilik", (q) => q.eq("pemilikId", userId))
    .collect();
  const batasIngat = sekarang + VOUCHER_INGAT_HARI * 86_400_000;
  const voucherHampir = voucherSaya
    .filter(
      (row) =>
        row.status === "aktif" &&
        row.terpakai < row.batasPemakaian &&
        row.berlakuSampai >= sekarang &&
        row.berlakuSampai <= batasIngat,
    )
    .sort((a, b) => a.berlakuSampai - b.berlakuSampai)
    .slice(0, BATAS_VOUCHER);
  for (const row of voucherHampir) {
    const sisaHari = Math.max(
      1,
      Math.ceil((row.berlakuSampai - sekarang) / 86_400_000),
    );
    item.push({
      kunci: `voucher:${row._id}:h3`,
      sumber: "voucher",
      ref: row._id,
      jenis: "peringatan",
      judul: "Voucher hampir kedaluwarsa",
      ringkasan: `${row.judul} (${row.kode}) berlaku sampai ${formatTanggalWIB(
        row.berlakuSampai,
      )} — ${sisaHari} hari lagi. Pakai pada pengajuan berikutnya sebelum hangus.`,
      // Waktu notifikasi adalah saat pengingat mulai berlaku, bukan sekarang:
      // tanpa ini item berpindah ke puncak daftar setiap kali halaman dibuka.
      waktu: Math.min(sekarang, row.berlakuSampai - VOUCHER_INGAT_HARI * 86_400_000),
      tautan: "/dashboard?tab=form",
      dibaca: false,
    });
  }

  // ===== Sumber: undian yang dimenangkan akun ini =====
  // Undian lama tetap muncul (bukan hanya kuartal berjalan): pemenang yang baru
  // membuka aplikasi setelah sebulan tetap harus tahu, dan status penyerahan
  // hadiahnya adalah bagian dari kabar itu. Tidak ada pemenang karangan —
  // sumbernya baris `doorprizeUndian` yang benar-benar ditulis saat pengundian.
  const undianTerakhir = await ctx.db
    .query("doorprizeUndian")
    .withIndex("by_diundiPada")
    .order("desc")
    .take(BATAS_UNDIAN);
  for (const row of undianTerakhir) {
    if (row.pemilikId !== userId) continue;
    const diserahkanPada = row.hadiahDiserahkanPada;
    item.push({
      kunci: `undian:${row._id}`,
      sumber: "undian",
      ref: row._id,
      jenis: "sukses",
      judul: `Anda menang undian ${row.periode}`,
      ringkasan:
        diserahkanPada === undefined
          ? `Hadiah ${row.hadiah} tercatat atas nama Anda. Petugas menghubungi nomor terdaftar untuk penyerahannya; tidak ada biaya apa pun untuk menerima hadiah.`
          : `Hadiah ${row.hadiah} sudah dicatat diserahkan pada ${formatTanggalWIB(diserahkanPada)}.`,
      waktu: row.diundiPada,
      tautan: "/dashboard?tab=ringkasan",
      dibaca: false,
    });
  }

  // ===== Keadaan baca untuk sumber yang memakai tabel `notifikasiBaca`
  const baca = await ctx.db
    .query("notifikasiBaca")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  const sudahDibaca = new Set(baca.map((b) => b.kunci));

  const lengkap = item.map((it) =>
    it.sumber === "lokasi" ? it : { ...it, dibaca: sudahDibaca.has(it.kunci) },
  );

  // Urutan SELALU menurut waktu server, terbaru lebih dulu.
  const terurut = lengkap.sort((a, b) => b.waktu - a.waktu);
  // Yang BELUM dibaca tidak boleh terpotong oleh item yang sudah dibaca dan
  // lebih baru: ambil semua unread lebih dulu (sampai batas), baru isi sisa
  // kuota dengan item terbaru lain. Tanpa ini, pengguna dengan banyak item
  // terbaca bisa kehilangan notifikasi lama yang belum sempat dibaca — dan
  // worker Android tidak akan pernah melihatnya.
  const terpilih = terurut.filter((it) => !it.dibaca).slice(0, BATAS_TOTAL);
  const sudahTerpilih = new Set(terpilih.map((it) => it.kunci));
  for (const it of terurut) {
    if (terpilih.length >= BATAS_TOTAL) break;
    if (sudahTerpilih.has(it.kunci)) continue;
    terpilih.push(it);
    sudahTerpilih.add(it.kunci);
  }
  terpilih.sort((a, b) => b.waktu - a.waktu);

  return {
    item: terpilih,
    // Cacah sebenarnya dari seluruh daftar, bukan hanya yang tampil di jendela
    // terbatas — badge lonceng tidak boleh berbohong saat item terpotong.
    belumDibaca: lengkap.filter((it) => !it.dibaca).length,
  };
}

/**
 * Daftar notifikasi pengguna yang sedang masuk, terurut menurut waktu server
 * (terbaru lebih dulu) dan dibatasi jumlahnya.
 */
export const daftar = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requirePengguna(ctx);
    const { item, belumDibaca } = await susunNotifikasi(ctx, userId);
    // `sumber`/`ref` adalah urusan internal — klien hanya perlu kuncinya.
    return {
      item: item.map(({ kunci, jenis, judul, ringkasan, waktu, tautan, dibaca, sumber }) => ({
        kunci,
        jenis,
        judul,
        ringkasan,
        waktu,
        tautan,
        dibaca,
        kategori: kategoriUntuk(sumber),
      })),
      belumDibaca,
    };
  },
});

/**
 * Susun antrean admin yang menunggu tindakan untuk bilah notifikasi.
 *
 * Keamanan yang sengaja dipilih:
 *  - Dijaga `requireAdminSession` (peran admin + TOTP terverifikasi pada sesi
 *    ini), bukan `requireAdminRole` saja: tanpa TOTP, sesi admin yang dicuri
 *    atau belum diverifikasi tidak boleh membaca antrean. Di web, panel admin
 *    memang sudah berada di balik `TotpGate`. Di Android, admin memverifikasi
 *    TOTP sekali pada sesi perangkat; worker memakai sesi itu dan bila gagal
 *    (TOTP belum/tidak lagi berlaku) ia melewati antrean admin tanpa
 *    menggagalkan notifikasi nasabah.
 *  - Isi MINIMAL: hanya jenis antrean, nomor referensi, dan umur. Tidak ada
 *    nama, email, nomor telepon, nomor rekening, atau nominal — jadi salinan
 *    yang tampil di layar kunci tidak membuka data pribadi/keuangan.
 *  - Status baca disimpan di `notifikasiBaca` per admin (kunci `admin:...`),
 *    sama seperti notifikasi nasabah. Dengan begitu lonceng web, bilah Android,
 *    dan tombol "tandai semua dibaca" berbagi keadaan yang sama. Item tetap
 *    hilang sendiri saat antreannya selesai; kunci stabil mencegah notifikasi
 *    antrean yang sama berbunyi ulang.
 */
export async function susunNotifikasiAdmin(
  ctx: QueryCtx,
  userId: Id<"users">,
): Promise<{ item: NotifikasiItem[]; belumDibaca: number }> {
  const sekarang = Date.now();
  const item: NotifikasiItem[] = [];
  const tautan = (tab: string) => `${ADMIN_ROUTE}?tab=${tab}`;
  const baca = await ctx.db
    .query("notifikasiBaca")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  const sudahDibaca = new Set(
    baca.map((b) => b.kunci).filter((k) => k.startsWith("admin:")),
  );
  const tambah = (
    kunci: string,
    judul: string,
    ringkasan: string,
    waktu: number,
    tautanTujuan: string,
  ) => {
    item.push({
      kunci,
      jenis: "info",
      judul,
      ringkasan,
      waktu,
      tautan: tautanTujuan,
      dibaca: sudahDibaca.has(kunci),
      kategori: "admin",
    });
  };

  // ===== 1. Pinjaman yang menunggu keputusan / pencairan
  for (const status of ["diajukan", "sedang_direview", "disetujui"] as const) {
    const rows = await ctx.db
      .query("loans")
      .withIndex("by_status", (q) => q.eq("status", status))
      .order("desc")
      .take(BATAS_ADMIN_PER_SUMBER);
    for (const l of rows) {
      const waktu = l.diajukanPada ?? l._creationTime;
      tambah(
        `admin:pinjaman:${l._id}`,
        status === "disetujui"
          ? "Pinjaman disetujui menunggu pencairan"
          : "Pengajuan pinjaman menunggu ditinjau",
        `${l.nomorReferensi} · ${kalimatWaktu(waktu, sekarang)}.`,
        waktu,
        tautan("konvensional"),
      );
    }
  }

  // ===== 2. Gadai yang menunggu penilaian / keputusan
  for (const status of ["diajukan", "sedang_dinilai", "disetujui"] as const) {
    const rows = await ctx.db
      .query("pawns")
      .withIndex("by_status", (q) => q.eq("status", status))
      .order("desc")
      .take(BATAS_ADMIN_PER_SUMBER);
    for (const p of rows) {
      tambah(
        `admin:gadai:${p._id}`,
        status === "disetujui"
          ? "Gadai disetujui menunggu pencairan"
          : "Pengajuan gadai menunggu ditinjau",
        `${p.nomorReferensi} · ${kalimatWaktu(p._creationTime, sekarang)}.`,
        p._creationTime,
        tautan("gadai"),
      );
    }
  }

  // ===== 3. Kredit barang yang menunggu keputusan / pencairan
  for (const status of ["diajukan", "sedang_ditinjau", "disetujui"] as const) {
    const rows = await ctx.db
      .query("kreditBarang")
      .withIndex("by_status", (q) => q.eq("status", status))
      .order("desc")
      .take(BATAS_ADMIN_PER_SUMBER);
    for (const k of rows) {
      tambah(
        `admin:kredit:${k._id}`,
        status === "disetujui"
          ? "Kredit barang disetujui menunggu pencairan"
          : "Pengajuan kredit barang menunggu ditinjau",
        `${k.nomorReferensi} · ${kalimatWaktu(k._creationTime, sekarang)}.`,
        k._creationTime,
        tautan("kredit"),
      );
    }
  }

  // ===== 4. Pengajuan syariah yang menunggu keputusan
  {
    const rows = await ctx.db
      .query("pengajuanSyariah")
      .withIndex("by_status", (q) => q.eq("status", "diajukan"))
      .order("desc")
      .take(BATAS_ADMIN_PER_SUMBER);
    for (const s of rows) {
      tambah(
        `admin:syariah:${s._id}`,
        "Pengajuan syariah menunggu ditinjau",
        `${s.nomorReferensi} · ${kalimatWaktu(s.dibuatPada, sekarang)}.`,
        s.dibuatPada,
        tautan("syariah"),
      );
    }
  }

  // ===== 5. Verifikasi KYC yang menunggu ditinjau
  {
    const rows = (
      await ctx.db
        .query("kycProfil")
        .withIndex("by_status", (q) => q.eq("status", "PENDING_REVIEW"))
        .collect()
    )
      .sort(
        (a, b) =>
          (b.diajukanPada ?? b._creationTime) - (a.diajukanPada ?? a._creationTime),
      )
      .slice(0, BATAS_ADMIN_PER_SUMBER);
    for (const k of rows) {
      const waktu = k.diajukanPada ?? k._creationTime;
      tambah(
        `admin:kyc:${k._id}`,
        "Verifikasi KYC menunggu ditinjau",
        `Diajukan ${kalimatWaktu(waktu, sekarang)}.`,
        waktu,
        tautan("kyc"),
      );
    }
  }

  // ===== 6. Setoran pendana yang menunggu verifikasi
  {
    // Sama seperti `pendingDeposits`/`pendingDepositEvidence`: hanya baris yang
    // BELUM diputuskan (`statusPencocokan` kosong). Setoran yang ditolak tetap
    // berstatus `menunggu_verifikasi` dengan `statusPencocokan: "ditolak"`.
    const rows = (
      await ctx.db
        .query("deposits")
        .withIndex("by_status", (q) => q.eq("status", "menunggu_verifikasi"))
        .order("desc")
        .take(40)
    )
      .filter((d) => d.statusPencocokan === undefined)
      .slice(0, BATAS_ADMIN_PER_SUMBER);
    for (const d of rows) {
      tambah(
        `admin:setoran:${d._id}`,
        d.buktiPembayaranId === undefined
          ? "Setoran pendana menunggu verifikasi"
          : "Bukti setoran pendana menunggu dicocokkan",
        `${d.nomorReferensi} · ${kalimatWaktu(d._creationTime, sekarang)}.`,
        d._creationTime,
        tautan("akses"),
      );
    }
  }

  // ===== 7. Penarikan pendana yang menunggu diproses
  {
    const rows = await ctx.db
      .query("withdrawals")
      .withIndex("by_status", (q) => q.eq("status", "menunggu_proses"))
      .order("desc")
      .take(BATAS_ADMIN_PER_SUMBER);
    for (const w of rows) {
      tambah(
        `admin:penarikan:${w._id}`,
        "Penarikan pendana menunggu diproses",
        `${w.nomorReferensi} · ${kalimatWaktu(w._creationTime, sekarang)}.`,
        w._creationTime,
        tautan("akses"),
      );
    }
  }

  // ===== 8. Bukti pembayaran yang menunggu pencocokan
  {
    const rows = await ctx.db
      .query("manualPaymentReceipts")
      .withIndex("by_status", (q) => q.eq("status", "menunggu_pencocokan"))
      .order("desc")
      .take(BATAS_ADMIN_PER_SUMBER);
    for (const r of rows) {
      const tujuan =
        r.jenis === "kredit_barang"
          ? tautan("kredit")
          : r.jenis === "gadai"
            ? tautan("gadai")
            : tautan("rekonsiliasi");
      tambah(
        `admin:bukti:${r._id}`,
        "Bukti pembayaran menunggu pencocokan",
        `${r.nomorReferensi} · ${labelJenisBukti(r.jenis)} · ${kalimatWaktu(r._creationTime, sekarang)}.`,
        r._creationTime,
        tujuan,
      );
    }
  }

  // ===== 9. Pengaduan nasabah yang belum disentuh petugas
  {
    const rows = await ctx.db
      .query("pengaduanNasabah")
      .withIndex("by_status", (q) => q.eq("status", "baru"))
      .order("desc")
      .take(BATAS_ADMIN_PER_SUMBER);
    for (const p of rows) {
      tambah(
        `admin:pengaduan:${p._id}`,
        "Pengaduan nasabah baru",
        `${p.nomorReferensi ?? "Pengaduan"} · ${kalimatWaktu(p.dibuatPada, sekarang)}.`,
        p.dibuatPada,
        // Panel penagihan/pengaduan belum menjadi modul menu web; server web
        // jatuh ke meja kerja. Aplikasi Android memetakan `penagihan` ke layar
        // Penagihan yang memang memuat tab Pengaduan.
        tautan("penagihan"),
      );
    }
  }

  const terurut = item.sort((a, b) => b.waktu - a.waktu);
  // Sama seperti daftar nasabah: yang belum dibaca tidak boleh terpotong oleh
  // item yang sudah dibaca dan lebih baru.
  const terpilih = terurut.filter((it) => !it.dibaca).slice(0, BATAS_ADMIN_TOTAL);
  const sudahTerpilih = new Set(terpilih.map((it) => it.kunci));
  for (const it of terurut) {
    if (terpilih.length >= BATAS_ADMIN_TOTAL) break;
    if (sudahTerpilih.has(it.kunci)) continue;
    terpilih.push(it);
    sudahTerpilih.add(it.kunci);
  }
  terpilih.sort((a, b) => b.waktu - a.waktu);
  return {
    item: terpilih,
    belumDibaca: terurut.filter((it) => !it.dibaca).length,
  };
}

/** Label jenis bukti untuk ringkasan admin — tanpa nominal atau nama. */
function labelJenisBukti(jenis: string): string {
  return jenis === "kredit_barang"
    ? "cicilan kredit barang"
    : jenis === "gadai"
      ? "pembayaran gadai"
      : "angsuran pinjaman";
}

/**
 * Antrean admin yang menunggu tindakan, untuk notifikasi bilah Android.
 *
 * Bukan pengganti pusat notifikasi nasabah (`daftar`): admin tetap dapat
 * notifikasi pribadinya lewat `daftar`, sedangkan query ini khusus pekerjaan
 * antrean. Tidak ada tanda baca di sini — item hilang saat antrean selesai.
 */
export const daftarAdmin = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireAdminSession(ctx);
    return await susunNotifikasiAdmin(ctx, userId);
  },
});

/**
 * Satu notifikasi yang cocok dengan kunci pada daftar yang sedang berlaku.
 *
 * Untuk akun admin, kunci antrean (`admin:...`) juga dicari di daftar admin —
 * tanpa ini, mengetuk notifikasi antrean di bilah Android atau menekan
 * "Dibaca" di lonceng web selalu ditolak "tidak ditemukan". Kunci admin
 * menuntut sesi ber-TOTP yang sama dengan `daftarAdmin`: sesi admin tanpa TOTP
 * tidak boleh mendapat oracle "kunci ini ada" atau menandai antrean dibaca.
 */
async function cariItem(
  ctx: QueryCtx,
  userId: Id<"users">,
  kunci: string,
): Promise<ItemInternal | null> {
  const { item } = await susunNotifikasi(ctx, userId);
  const ketemu = item.find((it) => it.kunci === kunci);
  if (ketemu !== undefined) return ketemu;
  if (!kunci.startsWith("admin:")) return null;
  try {
    await requireAdminSession(ctx);
  } catch {
    // Bukan admin, atau sesi admin belum/tidak lagi TOTP-verified → jangan
    // mengungkap keberadaan kunci antrean.
    return null;
  }
  const admin = await susunNotifikasiAdmin(ctx, userId);
  const antrean = admin.item.find((it) => it.kunci === kunci);
  if (antrean !== undefined) {
    return {
      kunci: antrean.kunci,
      jenis: antrean.jenis,
      judul: antrean.judul,
      ringkasan: antrean.ringkasan,
      waktu: antrean.waktu,
      tautan: antrean.tautan,
      dibaca: antrean.dibaca,
      sumber: "admin",
      ref: null,
    };
  }
  return null;
}

/**
 * Catat bahwa satu notifikasi sudah dibaca.
 *
 * Peringatan lokasi memakai kolom `dibacaPada` pada barisnya sendiri (sumber
 * yang sama dengan banner dashboard); sumber lain menulis satu baris
 * `notifikasiBaca`. Tidak ada pembaruan optimistis di klien: keadaan baca
 * berasal dari server, dan Convex menyiarkan hasilnya kembali.
 */
async function catatDibaca(
  ctx: MutationCtx,
  userId: Id<"users">,
  item: ItemInternal,
  sekarang: number,
): Promise<void> {
  if (item.sumber === "lokasi" && item.ref !== null) {
    const baris = await ctx.db.get(item.ref as Id<"lokasiPeringatan">);
    if (baris !== null && baris.dibacaPada === undefined) {
      await ctx.db.patch(baris._id, { dibacaPada: sekarang });
    }
    return;
  }
  const ada = await ctx.db
    .query("notifikasiBaca")
    .withIndex("by_user_kunci", (q) => q.eq("userId", userId).eq("kunci", item.kunci))
    .first();
  if (ada === null) {
    await ctx.db.insert("notifikasiBaca", {
      userId,
      kunci: item.kunci,
      sumber: item.sumber,
      dibacaPada: sekarang,
    });
  }
}

/** Tandai SATU notifikasi sebagai sudah dibaca. */
export const tandaiDibaca = mutation({
  args: { kunci: v.string() },
  handler: async (ctx, { kunci }) => {
    const { userId } = await requirePengguna(ctx);
    const item = await cariItem(ctx, userId, kunci);
    if (item === null) {
      // Kunci yang tidak (lagi) ada di daftar ditolak: klien yang basi tidak
      // boleh menumpuk baris baca untuk notifikasi yang sudah tidak berlaku.
      throw new Error("Notifikasi tidak ditemukan atau sudah tidak berlaku.");
    }
    if (item.dibaca) return { ok: true as const, sudahDibaca: true };
    await catatDibaca(ctx, userId, item, Date.now());
    return { ok: true as const, sudahDibaca: false };
  },
});

/**
 * Tandai SEMUA notifikasi yang sedang belum dibaca.
 *
 * Daftarnya dihitung server, bukan dikirim klien: klien tidak bisa menandai
 * notifikasi yang bukan miliknya, dan tidak ada notifikasi yang terlewat karena
 * daftar di layar sudah basi.
 */
export const tandaiSemuaDibaca = mutation({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requirePengguna(ctx);
    const { item } = await susunNotifikasi(ctx, userId);
    const sekarang = Date.now();
    let ditandai = 0;
    for (const it of item) {
      if (it.dibaca) continue;
      await catatDibaca(ctx, userId, it, sekarang);
      ditandai += 1;
    }
    // Admin: "tandai semua" juga menutup antrean di lonceng yang sama, asalkan
    // sesi admin ini sudah TOTP-verified — sesi admin tanpa TOTP tidak boleh
    // menandai antrean dibaca (dan tidak mendapat hitungan antreannya).
    let adminTerverifikasi = false;
    try {
      await requireAdminSession(ctx);
      adminTerverifikasi = true;
    } catch {
      adminTerverifikasi = false;
    }
    if (adminTerverifikasi) {
      const admin = await susunNotifikasiAdmin(ctx, userId);
      for (const it of admin.item) {
        if (it.dibaca) continue;
        await catatDibaca(
          ctx,
          userId,
          {
            kunci: it.kunci,
            jenis: it.jenis,
            judul: it.judul,
            ringkasan: it.ringkasan,
            waktu: it.waktu,
            tautan: it.tautan,
            dibaca: it.dibaca,
            sumber: "admin",
            ref: null,
          },
          sekarang,
        );
        ditandai += 1;
      }
    }
    return { ok: true as const, ditandai };
  },
});
