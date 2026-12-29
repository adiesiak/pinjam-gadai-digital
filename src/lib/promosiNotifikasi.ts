/**
 * Kampanye promosi lewat notifikasi ("promo by notification", gaya push
 * marketing). Modul MURNI: validasi, label, status, dan daftar tautan yang
 * diizinkan — dipakai server & panel admin.
 *
 * Batas keamanan: tautan kampanye hanya jalur internal yang dikenal. Admin
 * TIDAK boleh menaruh URL eksternal di notifikasi (bisa dipakai phishing bila
 * akun admin disalahgunakan). Tautan ini juga yang dibuka oleh lonceng web /
 * ketukan notifikasi Android.
 */

export const AUDIENS_KAMPANYE = ["semua", "peminjam", "prospek", "pendana"] as const;
export type AudiensKampanye = (typeof AUDIENS_KAMPANYE)[number];

export const LABEL_AUDIENS: Record<AudiensKampanye, string> = {
  semua: "Semua pengguna terdaftar",
  peminjam: "Peminjam dengan pinjaman berjalan",
  prospek: "Belum punya pinjaman berjalan",
  pendana: "Akun penyedia dana",
};

export const KETERANGAN_AUDIENS: Record<AudiensKampanye, string> = {
  semua: "Semua pengguna (kecuali admin dan akun tamu).",
  peminjam: "Pengguna yang punya pinjaman berstatus berjalan (disalurkan).",
  prospek: "Pengguna non-admin yang belum punya pinjaman berjalan (termasuk yang belum pernah meminjam).",
  pendana: "Akun dengan peran penyedia dana.",
};

/** Tujuan yang diizinkan. Semua jalur internal yang benar-benar ada di app. */
export const TAUTAN_KAMPANYE = [
  { nilai: "/promo", label: "Halaman Promo (voucher & promo berjalan)" },
  { nilai: "/dashboard?tab=form", label: "Formulir pengajuan pinjaman" },
  { nilai: "/ppob", label: "Layanan PPOB / top up" },
  { nilai: "/aplikasi", label: "Halaman unduh aplikasi" },
] as const;

export const PRIORITAS_MAKS = 5;
export const BATAS_JUDUL = 60;
export const BATAS_ISI = 180;
export const MAKS_DURASI_HARI = 90;
/** Batas kampanye belum dibaca yang tampil bersamaan per pengguna. */
export const BATAS_KAMPANYE_BELUM_DIBACA = 2;

export type StatusKampanye = "nonaktif" | "terjadwal" | "berjalan" | "selesai";

export const LABEL_STATUS_KAMPANYE: Record<StatusKampanye, string> = {
  nonaktif: "Draf / dijeda",
  terjadwal: "Terjadwal",
  berjalan: "Berjalan",
  selesai: "Selesai",
};

export function statusKampanye(
  k: { aktif: boolean; mulaiPada: number; berakhirPada: number },
  sekarang: number,
): StatusKampanye {
  if (!k.aktif) return "nonaktif";
  if (k.mulaiPada > sekarang) return "terjadwal";
  if (k.berakhirPada < sekarang) return "selesai";
  return "berjalan";
}

export type IsianKampanye = {
  judul: string;
  isi: string;
  tautan: string;
  audiens: string;
  prioritas: number;
  mulaiPada: number;
  berakhirPada: number;
};

export type HasilValidasiKampanye =
  | { ok: true; nilai: IsianKampanye }
  | { ok: false; alasan: string };

/** Validasi + normalisasi isian kampanye. Pesan menyebut sebab & langkah. */
export function validasiKampanye(input: IsianKampanye): HasilValidasiKampanye {
  const judul = input.judul.trim();
  if (judul.length < 3 || judul.length > BATAS_JUDUL) {
    return { ok: false, alasan: `Judul harus ${3}–${BATAS_JUDUL} karakter.` };
  }
  const isi = input.isi.trim();
  if (isi.length < 5 || isi.length > BATAS_ISI) {
    return { ok: false, alasan: `Isi harus 5–${BATAS_ISI} karakter.` };
  }
  if (!(AUDIENS_KAMPANYE as readonly string[]).includes(input.audiens)) {
    return { ok: false, alasan: "Audiens kampanye tidak dikenali." };
  }
  if (
    !Number.isInteger(input.prioritas) ||
    input.prioritas < 1 ||
    input.prioritas > PRIORITAS_MAKS
  ) {
    return { ok: false, alasan: `Prioritas harus bilangan bulat 1–${PRIORITAS_MAKS}.` };
  }
  if (
    !Number.isFinite(input.mulaiPada) ||
    !Number.isFinite(input.berakhirPada)
  ) {
    return { ok: false, alasan: "Waktu mulai/berakhir tidak valid." };
  }
  if (input.berakhirPada <= input.mulaiPada) {
    return { ok: false, alasan: "Waktu berakhir harus setelah waktu mulai." };
  }
  if (input.berakhirPada - input.mulaiPada > MAKS_DURASI_HARI * 24 * 60 * 60 * 1000) {
    return { ok: false, alasan: `Durasi kampanye maksimal ${MAKS_DURASI_HARI} hari.` };
  }
  const tautan = input.tautan.trim();
  if (!TAUTAN_KAMPANYE.some((t) => t.nilai === tautan)) {
    return {
      ok: false,
      alasan: "Tautan harus salah satu tujuan internal yang tersedia di daftar.",
    };
  }
  return {
    ok: true,
    nilai: {
      judul,
      isi,
      tautan,
      audiens: input.audiens,
      prioritas: input.prioritas,
      mulaiPada: input.mulaiPada,
      berakhirPada: input.berakhirPada,
    },
  };
}
