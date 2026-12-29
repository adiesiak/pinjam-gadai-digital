/**
 * Peta perjalanan pinjaman peminjam — modul MURNI (tanpa React/Convex).
 *
 * Tujuan UX: peminjam selalu tahu "saya sedang di tahap mana" dan "apa yang
 * terjadi berikutnya" tanpa membaca seluruh riwayat. Status kanonik tetap
 * memakai `statusPinjaman.ts` (Ditinjau -> Disalurkan -> Lunas, plus Ditolak /
 * Dibatalkan) — modul ini hanya menurunkannya menjadi langkah visual.
 *
 * Catatan kejujuran produk: PINDAI adalah produk pencatatan; "Disalurkan"
 * berarti admin sudah menandai dana tersalurkan, bukan transfer otomatis.
 * Karena itu langkah memakai kata "Dana ditandai tersalurkan" pada keterangan,
 * bukan menjanjikan pencairan instan.
 */
import { statusKanonik } from "./statusPinjaman";

export type NadaLangkah = "selesai" | "aktif" | "akan_datang" | "gagal";

export type LangkahPerjalanan = {
  kunci: "diajukan" | "ditinjau" | "disalurkan" | "lunas";
  judul: string;
  nada: NadaLangkah;
};

export type RingkasanPerjalanan = {
  langkah: LangkahPerjalanan[];
  /** Kalimat keadaan sekarang + langkah berikutnya. */
  catatan: string;
  /** Label singkat keadaan (untuk badge / aria). */
  label: string;
  /** Nada keseluruhan untuk aksen kartu. */
  nada: "netral" | "proses" | "berjalan" | "selesai" | "gagal";
};

const LANGKAH_DASAR: ReadonlyArray<{ kunci: LangkahPerjalanan["kunci"]; judul: string }> = [
  { kunci: "diajukan", judul: "Pengajuan" },
  { kunci: "ditinjau", judul: "Ditinjau" },
  { kunci: "disalurkan", judul: "Dana disalurkan" },
  { kunci: "lunas", judul: "Lunas" },
];

function denganNada(nada: LangkahPerjalanan["nada"]): LangkahPerjalanan[] {
  return LANGKAH_DASAR.map((l) => ({ kunci: l.kunci, judul: l.judul, nada }));
}

/**
 * Turunkan status tersimpan (termasuk ejaan warisan `sedang_direview`,
 * `disetujui`, `diajukan`) menjadi langkah perjalanan.
 */
export function perjalananPinjaman(status: string): RingkasanPerjalanan {
  const kanonik = statusKanonik(status);

  if (kanonik === "ditolak") {
    return {
      langkah: [
        { kunci: "diajukan", judul: "Pengajuan", nada: "selesai" },
        { kunci: "ditinjau", judul: "Ditinjau", nada: "gagal" },
      ],
      catatan:
        "Pengajuan belum disetujui. Tidak ada kewajiban yang berjalan; Anda dapat mengajukan kembali bila kondisi sudah berubah.",
      label: "Ditolak",
      nada: "gagal",
    };
  }

  if (kanonik === "dibatalkan") {
    return {
      langkah: [
        { kunci: "diajukan", judul: "Pengajuan", nada: "selesai" },
        { kunci: "ditinjau", judul: "Ditinjau", nada: "gagal" },
      ],
      catatan: "Pengajuan dibatalkan. Tidak ada kewajiban yang berjalan.",
      label: "Dibatalkan",
      nada: "gagal",
    };
  }

  if (kanonik === "lunas") {
    const langkah = denganNada("selesai");
    return {
      langkah,
      catatan: "Pinjaman sudah lunas. Tidak ada kewajiban yang berjalan.",
      label: "Lunas",
      nada: "selesai",
    };
  }

  if (kanonik === "didanai") {
    // Tiga langkah pertama selesai; "Lunas" adalah fase yang sedang berjalan.
    const langkah: LangkahPerjalanan[] = LANGKAH_DASAR.map((l, i) => ({
      ...l,
      nada: i < 3 ? "selesai" : "aktif",
    }));
    return {
      langkah,
      catatan:
        "Dana sudah ditandai tersalurkan. Bayar angsuran sesuai jadwal sampai lunas; bukti transfer diverifikasi tim PINDAI.",
      label: "Berjalan",
      nada: "berjalan",
    };
  }

  // Termasuk status tidak dikenal: anggap masih di tahap tinjauan (sama dengan
  // `labelStatusPinjaman` yang mengembalikan "Ditinjau" untuk nilai asing).
  return {
    langkah: [
      { kunci: "diajukan", judul: "Pengajuan", nada: "selesai" },
      { kunci: "ditinjau", judul: "Ditinjau", nada: "aktif" },
      { kunci: "disalurkan", judul: "Dana disalurkan", nada: "akan_datang" },
      { kunci: "lunas", judul: "Lunas", nada: "akan_datang" },
    ],
    catatan:
      "Pengajuan sedang ditinjau tim PINDAI. Anda akan menerima kabar lewat notifikasi atau WhatsApp begitu ada keputusan.",
    label: "Ditinjau",
    nada: "proses",
  };
}

/**
 * Pilih pinjaman yang paling relevan untuk peta perjalanan: yang sedang
 * berjalan (`didanai`) lebih dulu, lalu pengajuan terbaru (`daftar` dianggap
 * sudah terurut terbaru lebih dulu oleh pemanggil).
 */
export function pilihPinjamanUtama<T extends { status: string }>(
  daftar: readonly T[] | undefined,
): T | null {
  if (daftar === undefined || daftar.length === 0) return null;
  return daftar.find((l) => statusKanonik(l.status) === "didanai") ?? daftar[0] ?? null;
}
