import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { ROLES } from "./schema";
import {
  DEFAULT_TENOR_HARI,
  pelunasanPinjaman,
  quotePinjaman,
  simulasiBulananPinjaman,
} from "../lib/loan";
import { hitungSimulasiBulanan } from "../lib/bulanan";
import {
  hakImbalHasilPerAlokasi,
  KREDIT_TENOR_BIAYA_ADMIN_PLATFORM,
  KREDIT_TENOR_PENGAJUAN_OPTIONS,
  quoteKreditBarang,
} from "../lib/kredit";
import { formatRupiah, type Rupiah } from "../lib/money";
import { formatTanggalWIB, kodeTanggalWIB } from "../lib/waktu";
import { hitungBiayaPencairan } from "../lib/withdrawal";
import {
  CARA_CAIR,
  TARIF_PER_SIKLUS,
  pesanTanggalTransferTidakValid,
  tanggalJatuhTempoDeposit,
  type BarisJadwalImbal,
} from "../lib/depositoPendana";
import {
  JENIS_PENEMPATAN,
  MAKS_ALOKASI_PER_SETORAN,
  MIN_ALOKASI_PENEMPATAN,
  SEHARI_MS,
  TENOR_PENEMPATAN,
  keuntunganSatuSiklus,
  marginPenempatanPersen,
  pesanAlokasiPenempatanTidakValid,
  tarifPendanaPersen,
  tenorPenempatanSah,
  type CaraCairKeuntungan,
  type JenisPenempatan,
  type ModeTenor,
  type TenorPenempatan,
} from "../lib/aturanPenempatan";
import {
  JALUR_OTOMATIS_AKTIF,
  PESAN_JALUR_OTOMATIS,
} from "../lib/jalurPembayaran";
import { kunciNamaPendana, pinjamanMilikPendana } from "./pendanaKepemilikan";
import {
  PERSEN_IMBAL_PENDANA,
  TENOR_PENDANA_HARI,
  siklusPendanaan,
  statusPendanaan as labelStatusPendanaan,
} from "../lib/imbalPendana";
import {
  AKUN_DANA_CLEARING,
  AKUN_PLATFORM_DIRECT_REVENUE,
  akunDompetDana,
  appendJournal,
} from "./ledger";
import { requireAdminSession, requireBukanPratinjau } from "./adminAuthz";
import { audit, getConfig } from "./system";
import { rejectUnverifiedMoneyMovement } from "./paymentGuard";
import { pastikanAngsuran } from "./angsuranJadwal";
import { beriTiketPendanaan } from "./doorprize";
import { buatSiklusUntukAlokasi } from "./siklusPendana";
import { rincianSaldoPendana } from "./saldoPendana";
import { bolehTerimaSetoranBaru } from "./depositoPengaman";
import {
  jatuhTempoDeposit,
  jadwalImbalDeposit,
  keuntunganPenuh,
  keuntunganSeharusnya,
  mulaiBerjalan,
  pesanHariAlokasiTidakValid,
  tarifTersimpan,
} from "./depositoMesin";
import {
  jatuhTempoSiklus,
  potonganPutaran,
  sisaHariSiklus,
} from "../lib/siklusPendana";
import { bagiMargin } from "../lib/kebijakanPinjaman";
import { RISK_TEXT_VERSION } from "../lib/teksRisikoPendanaan";

/** Rentang bisnis alokasi pendanaan per transaksi. */
export const MIN_ALOKASI = 100_000;
export const MAX_ALOKASI = 500_000_000;

/**
 * Minimal SETORAN DANA (top up dompet pendana) — berbeda dari minimal alokasi.
 *
 * Alasan dipisah: kewajiban imbal hasil deposito adalah 23,5% per siklus. Setoran
 * kecil membuat biaya pencocokan mutasi oleh admin (yang manual, satu per satu)
 * lebih besar daripada nilainya, dan proyeksi imbal hasilnya tidak bermakna bagi
 * pendana. Rp1.000.000 menjaga agar setiap setoran layak dikerjakan.
 */
export const MIN_SETORAN = 1_000_000;


/** Batas waktu admin memproses setoran & penarikan: 1x24 jam. */
export const TENGGAT_PROSES_MS = 24 * 60 * 60 * 1000;

/**
 * Validator satu alokasi penempatan (untuk setoran yang dipecah).
 *
 * Jenis, tenor, dan cara cair memakai literal yang sama dengan schema supaya
 * Convex dapat memvalidasi sebelum handler berjalan; pesan ramah tetap
 * diberikan `pesanAlokasiPenempatanTidakValid`.
 */
const alokasiPenempatanArg = v.object({
  jenisPenempatan: v.union(
    v.literal("pribadi"),
    v.literal("konvensional"),
    v.literal("syariah"),
  ),
  jumlah: v.number(),
  tenorBulan: v.optional(
    v.union(
      v.literal(1),
      v.literal(3),
      v.literal(6),
      v.literal(9),
      v.literal(12),
    ),
  ),
  caraCairKeuntungan: v.union(v.literal("bulanan"), v.literal("akhir")),
  modeTenor: v.optional(
    v.union(v.literal("tetap"), v.literal("ikuti_pinjaman")),
  ),
});

type AlokasiTervalidasi = {
  jenisPenempatan: JenisPenempatan;
  jumlah: number;
  tenorBulan?: TenorPenempatan;
  caraCairKeuntungan: CaraCairKeuntungan;
  modeTenor?: ModeTenor;
};

/**
 * Susun daftar alokasi final dari argumen setoran.
 *
 * - Bila `alokasi` diisi: validasi tiap baris, total harus sama dengan
 *   `jumlah` transfer, maksimal `MAKS_ALOKASI_PER_SETORAN` baris.
 * - Bila tidak: satu alokasi dari argumen lama. `jenisPenempatan` kosong =
 *   Pribadi (aplikasi versi lama); tenor 8 bulan ditolak untuk setoran baru.
 */
function susunAlokasiSetoran(args: {
  jumlah: number;
  jenisPenempatan?: JenisPenempatan;
  tenorBulan?: number;
  caraCairKeuntungan?: CaraCairKeuntungan;
  modeTenor?: ModeTenor;
  alokasi?: AlokasiTervalidasi[];
}): AlokasiTervalidasi[] {
  if (args.alokasi !== undefined && args.alokasi.length > 0) {
    if (args.alokasi.length > MAKS_ALOKASI_PER_SETORAN) {
      throw new Error(
        `Maksimal ${MAKS_ALOKASI_PER_SETORAN} alokasi dalam satu setoran.`,
      );
    }
    const hasil: AlokasiTervalidasi[] = [];
    for (const a of args.alokasi) {
      const pesan = pesanAlokasiPenempatanTidakValid(a);
      if (pesan !== null) throw new Error(pesan);
      hasil.push(a);
    }
    const total = hasil.reduce((n, a) => n + a.jumlah, 0);
    if (total !== args.jumlah) {
      throw new Error(
        `Total alokasi (${formatRupiah(total)}) harus sama dengan nominal setoran (${formatRupiah(args.jumlah)}).`,
      );
    }
    return hasil;
  }
  const jenis = args.jenisPenempatan ?? "pribadi";
  if (!(JENIS_PENEMPATAN as readonly string[]).includes(jenis)) {
    throw new Error("Jenis penempatan tidak dikenal.");
  }
  const caraCair = args.caraCairKeuntungan ?? "akhir";
  const mode = args.modeTenor ?? "tetap";
  if (mode === "ikuti_pinjaman") {
    if (jenis === "pribadi") {
      throw new Error(
        "Mode ikuti tenor pinjaman hanya untuk Pinjaman Konvensional atau Syariah.",
      );
    }
    return [
      {
        jenisPenempatan: jenis,
        jumlah: args.jumlah,
        caraCairKeuntungan: caraCair,
        modeTenor: mode,
      },
    ];
  }
  const tenor = args.tenorBulan ?? 1;
  if (!tenorPenempatanSah(tenor)) {
    if (tenor === 8) {
      throw new Error(
        "Tenor 8 bulan tidak lagi tersedia untuk setoran baru. Pilih tenor 1, 3, 6, 9, atau 12 bulan.",
      );
    }
    throw new Error("Tenor penempatan harus 1, 3, 6, 9, atau 12 bulan.");
  }
  return [
    {
      jenisPenempatan: jenis,
      jumlah: args.jumlah,
      tenorBulan: tenor,
      caraCairKeuntungan: caraCair,
      modeTenor: "tetap",
    },
  ];
}
function validateSetoran(amount: Rupiah): void {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error("Jumlah setoran harus rupiah bulat positif (tanpa desimal).");
  }
  if (amount < MIN_SETORAN) {
    throw new Error(`Minimal setoran ${formatRupiah(MIN_SETORAN)}.`);
  }
  if (amount > MAX_ALOKASI) {
    throw new Error(`Setoran maksimal ${formatRupiah(MAX_ALOKASI)} per transaksi.`);
  }
}

function validateRupiahAmount(amount: Rupiah, label: string): void {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error(`${label} harus rupiah bulat positif (tanpa desimal).`);
  }
  if (amount < MIN_ALOKASI || amount > MAX_ALOKASI) {
    throw new Error(
      `${label} harus antara ${formatRupiah(MIN_ALOKASI)} dan ${formatRupiah(MAX_ALOKASI)}.`,
    );
  }
}

async function requireUser(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  if (userId === null) throw new Error("Harus masuk terlebih dahulu.");
  const user = await ctx.db.get(userId);
  if (user === null) throw new Error("Pengguna tidak ditemukan.");
  if (user.isAnonymous === true) {
    throw new Error("Akun tamu hanya dapat melihat informasi. Masuk dengan akun terverifikasi untuk mengakses ruang penyedia dana.");
  }
  return { userId, user };
}

async function requireDana(ctx: QueryCtx) {
  const { userId, user } = await requireUser(ctx);
  if (user.role !== ROLES.DANA && user.pendanaAktif !== true) {
    // Dua jalan menjadi pendana: peran lama `dana`, atau penanda kemampuan
    // `pendanaAktif` bagi akun yang tetap menjadi nasabah. Lihat schema.
    throw new Error("Hanya akun penyedia dana yang dapat melakukan tindakan ini.");
  }
  return { userId, user };
}

/**
 * Gerbang OTP WhatsApp untuk transaksi finansial penyedia dana. Bila penyedia
 * dana mengaktifkan proteksi (`mfaSettings.waOtpWajib`), alokasi dana &
 * penarikan hanya boleh jalan dengan IZIN sekali pakai yang diterbitkan
 * `otpWhatsapp.verifikasiOtpWa` setelah kode benar-benar dicocokkan (hash,
 * masa berlaku, batas percobaan, terikat nomor & tujuan).
 *
 * Kenapa izin, bukan mencocokkan kode di sini: melempar dari mutation
 * membatalkan seluruh tulisan transaksi, termasuk hitungan percobaan. Kalau
 * kode dicocokkan di dalam mutation finansial, kode salah tidak akan pernah
 * terhitung — praktis tanpa batas percobaan. Karena itu verifikasi terjadi di
 * mutation-nya sendiri, dan di sini hanya dihabiskan (sekali pakai).
 */
async function requireWaOtpIfEnabled(ctx: MutationCtx, userId: Id<"users">) {
  const mfa = await ctx.db
    .query("mfaSettings")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .first();
  if (mfa?.waOtpWajib !== true) return; // proteksi belum diaktifkan

  if ((mfa.waOtpTerverifikasiSampai ?? 0) > Date.now()) {
    // Sekali pakai: izin langsung dihabiskan agar satu verifikasi tidak
    // dipakai dua transaksi.
    await ctx.db.patch(mfa._id, { waOtpTerverifikasiSampai: undefined });
    return;
  }

  throw new Error(
    "Transaksi memerlukan verifikasi OTP WhatsApp: minta kode, masukkan lewat " +
      "verifikasi OTP (satu kode sekali pakai), lalu ulangi transaksi ini.",
  );
}

/**
 * Ringkasan pinjaman untuk ditampilkan ke penyedia dana — SATU sumber kebenaran
 * untuk skema harian (pokok + bunga) dan skema bulanan (bunga flat per tenor).
 * Imbal
 * Hasil penyedia dana = 30% pokok (harian) atau Σ bunga bulanan; potongan di
 * muka kini selalu 2% (biaya admin 2%, biaya platform dihapus) dan SELURUH
 * biaya dipotong di muka.
 */
type BarisJadwalDana = {
  bulan: number | null;
  hariKe: number | null;
  pokok: number;
  imbalHasil: number;
  biayaLayanan: number;
  biayaAdmin: number;
  biayaPlatform: number;
  total: number;
  sisaPokok: number;
};

type RingkasanPinjaman = {
  skemaBulanan: boolean;
  tenorHari: number;
  tenorBulan: number | null;
  imbalHasilTotal: number;
  totalKewajiban: number;
  cicilanPerBulan: number | null;
  biayaAdmin: number;
  biayaPlatform: number;
  /** Biaya pencairan ekspres (harian); nol pada skema bulanan & data lama. */
  biayaExpress: number;
  totalPotonganDiMuka: number;
  biayaLayananTotal: number;
  /** Biaya admin 2% per cicilan (semua tenor resmi; nol pada tenor warisan). */
  biayaAdminCicilanTotal: number;
  danaDiterimaPeminjam: number;
  jadwalPelunasan: BarisJadwalDana[];
  simulasiCicilanBulanan: BarisJadwalDana[];
  catatanJadwal: string;
};

function ringkasPinjaman(loan: {
  pokokPinjaman: number;
  tenorHari?: number;
  tenorBulan?: number;
  persenBunga?: number;
}): RingkasanPinjaman {
  if (loan.tenorBulan !== undefined) {
    const sim = simulasiBulananPinjaman({
      pokokPinjaman: loan.pokokPinjaman,
      tenorBulan: loan.tenorBulan,
      persenBunga: loan.persenBunga,
    });
    const tenorHari = loan.tenorBulan * 30;
    return {
      skemaBulanan: true,
      tenorHari,
      tenorBulan: loan.tenorBulan,
      imbalHasilTotal: sim.bungaTotal,
      totalKewajiban: sim.totalPengembalian,
      cicilanPerBulan: sim.cicilanPerBulan,
      biayaAdmin: sim.biayaAdminTotal,
      biayaPlatform: sim.biayaPlatformTotal,
      biayaExpress: 0,
      totalPotonganDiMuka: sim.potonganDiMuka,
      biayaLayananTotal: sim.biayaLayananTotal,
      biayaAdminCicilanTotal: sim.biayaAdminCicilanTotal,
      danaDiterimaPeminjam: sim.danaDiterima,
      // Backend saat ini mencatat satu pelunasan penuh di akhir tenor.
      jadwalPelunasan: [
        {
          bulan: loan.tenorBulan,
          hariKe: tenorHari,
          pokok: loan.pokokPinjaman,
          imbalHasil: sim.bungaTotal,
          // Biaya tenor dipotong di muka; setiap pembayaran bulanan resmi
          // menambahkan biaya admin 2% yang dibayar bersama cicilan.
          biayaLayanan: 0,
          biayaAdmin: sim.biayaAdminCicilanTotal,
          biayaPlatform: 0,
          total: sim.totalPengembalian,
          sisaPokok: 0,
        },
      ],
      // Ringkasan terpisah agar tidak disalahartikan sebagai cicilan yang sudah ditagih.
      simulasiCicilanBulanan: sim.jadwal.map((c) => ({
        bulan: c.bulan,
        hariKe: null,
        pokok: c.pokok,
        imbalHasil: c.bunga,
        biayaLayanan: c.biayaLayanan,
        biayaAdmin: c.biayaAdminCicilan,
        biayaPlatform: c.biayaPlatform,
        total: c.total,
        sisaPokok: c.sisaPokok,
      })),
      catatanJadwal:
        "Biaya admin 2% (biaya platform dihapus) untuk tenor 3/6 bulan (atau biaya layanan 2% untuk tenor 1) dipotong di muka dari dana yang diterima; setiap pembayaran bulanan (tenor 1, 3, dan 6 bulan) dikenai tambahan biaya admin 2% dari nominal cicilan.",
    };
  }
  const q = quotePinjaman(loan);
  const tenorHari = loan.tenorHari ?? DEFAULT_TENOR_HARI;
  return {
    skemaBulanan: false,
    tenorHari,
    tenorBulan: null,
    imbalHasilTotal: q.bunga,
    totalKewajiban: q.totalKewajibanPelunasan,
    cicilanPerBulan: null,
    biayaAdmin: q.biayaAdmin,
    biayaPlatform: q.biayaPlatform,
    biayaExpress: q.biayaExpress,
    totalPotonganDiMuka: q.totalPotonganDiMuka,
    biayaLayananTotal: 0,
    biayaAdminCicilanTotal: 0,
    danaDiterimaPeminjam: q.danaBersihDitransfer,
    jadwalPelunasan: [
      {
        bulan: null,
        hariKe: tenorHari,
        pokok: loan.pokokPinjaman,
        imbalHasil: q.bunga,
        biayaLayanan: 0,
        biayaAdmin: 0,
        biayaPlatform: 0,
        total: q.totalKewajibanPelunasan,
        sisaPokok: 0,
      },
    ],
    simulasiCicilanBulanan: [],
    catatanJadwal: "Proyeksi satu kali pelunasan pada akhir tenor; bukan tagihan atau bukti transaksi.",
  };
}

function statusPersetujuanTim(status: string): string {
  if (status === "disetujui" || status === "didanai" || status === "lunas") {
    return "Disetujui tim PINDAI";
  }
  if (status === "ditolak") return "Tidak disetujui tim PINDAI";
  return "Menunggu review tim PINDAI";
}

function referenceNumber(prefix: string): string {
  const date = kodeTanggalWIB(Date.now());
  const suffix = Array.from({ length: 4 }, () =>
    "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".charAt(Math.floor(Math.random() * 32)),
  ).join("");
  return `${prefix}-${date}-${suffix}`;
}

// =====================================================================
// Peran penyedia dana
// =====================================================================

/**
 * Proyeksi deposito untuk SEMUA tenor dan KEDUA cara cair keuntungan.
 *
 * Angkanya mengikuti website (`lib/imbalPendana.ts`): marjin 30% per siklus
 * 30 hari, dibagi 47 : 13 → pendana menerima 23,5% per siklus. Rp1.000.000
 * memberi Rp235.000 tiap siklus, sama dengan kalkulator di situs.
 *
 * Tenor 3/6/8/12 bulan = pengulangan siklus 30 hari, sesuai aturan siklus
 * pendana di website yang tidak memanjang mengikuti tenor pinjaman nasabah.
 *
 * Hasilnya PROYEKSI, bukan jaminan: hasil akhir bergantung pada pinjaman yang
 * benar-benar berjalan dan dibayar.
 */
export const proyeksiDeposito = query({
  args: {
    jumlah: v.number(),
    /** Jenis penempatan yang dipilih; kosong = Pribadi (kompatibel versi lama). */
    jenisPenempatan: v.optional(
      v.union(
        v.literal("pribadi"),
        v.literal("konvensional"),
        v.literal("syariah"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    await requireDana(ctx);
    const nominal = Math.max(0, Math.floor(args.jumlah));
    const jenis: JenisPenempatan = args.jenisPenempatan ?? "pribadi";
    const sekarang = Date.now();
    return {
      jumlah: nominal,
      jenisPenempatan: jenis,
      caraCair: [...CARA_CAIR],
      pilihan: TENOR_PENEMPATAN.map((tenor) => {
        // Tarif Pribadi bisa berbeda per cara cair; hitung masing-masing.
        const caraCair = CARA_CAIR.map((cara) => {
          const perSiklus = keuntunganSatuSiklus(nominal, jenis, tenor, cara);
          const total = perSiklus * tenor;
          return {
            cara,
            tarifPersenPerSiklus: tarifPendanaPersen(jenis, tenor, cara),
            /**
             * `bulanan`: keuntungan dibayar tiap siklus, pokok di akhir.
             * `akhir`  : pokok + seluruh keuntungan dibayar sekali di akhir.
             */
            dibayarTiapBulan: cara === "bulanan" ? perSiklus : 0,
            dibayarDiAkhir: cara === "bulanan" ? nominal : nominal + total,
            totalKeuntungan: total,
            totalDiterima: nominal + total,
          };
        });
        // Bidang atas mengikuti cara "akhir" (cair full); layar memilih
        // rincian yang tepat dari array `caraCair`.
        const cairFull = caraCair.find((c) => c.cara === "akhir")!;
        return {
          tenorBulan: tenor,
          tenorHari: tenor * 30,
          siklusHari: 30,
          tarifPersenPerSiklus: cairFull.tarifPersenPerSiklus,
          marginPersenPerSiklus: marginPenempatanPersen(jenis, tenor),
          keuntunganPerBulan: cairFull.totalKeuntungan / tenor,
          totalKeuntungan: cairFull.totalKeuntungan,
          totalDiterima: cairFull.totalDiterima,
          jatuhTempo: sekarang + tenor * 30 * SEHARI_MS,
          caraCair,
        };
      }),
    };
  },
});

/**
 * Naik peran menjadi penyedia dana. Sekali menjadi penyedia dana, peran tidak
 * bisa diubah sendiri.
 *
 * Ini adalah alur onboarding mandiri yang memang diuji, bukan eskalasi ke
 * admin: peran `dana` hanya membuka ruang lihat-saja dengan data pemohon yang
 * sudah disamarkan. Tetap dicatat di auditLog supaya admin bisa meninjau akun
 * yang naik peran tanpa melalui undangan.
 */
export const naikPeranDana = mutation({
  args: {},
  handler: async (ctx) => {
    const { userId, user } = await requireUser(ctx);
    if (user.role === ROLES.ADMIN) {
      throw new Error("Akun admin tidak perlu menjadi penyedia dana.");
    }    if (user.role === ROLES.DANA || user.pendanaAktif === true) {
      return { already: true };
    }
    // PENTING: `role` TIDAK diubah. Dulu di sini peran diganti menjadi `dana`,
    // sehingga akun nasabah kehilangan akses fitur peminjam (dan sebaliknya saat
    // ia mengajukan pinjaman lagi). Sekarang kemampuan pendana ditandai terpisah
    // supaya satu akun bisa menjadi nasabah SEKALIGUS pendana.
    await ctx.db.patch(userId, { pendanaAktif: true });
    await ctx.db.insert("auditLog", {
      aktorUserId: userId,
      aktorLabel: user.email ?? user.name ?? userId,
      aksi: "naik_peran_dana_mandiri",
      target: user.email ?? userId,
      detail:
        "Akun mengaktifkan kemampuan penyedia dana sendiri (peran akun tidak diubah; " +
        "nasabah tetap bisa mengajukan pinjaman).",
      waktu: Date.now(),
    });
    return { already: false };
  },
});
/**
 * Aktifkan/matikan kemampuan penyedia dana pada SATU akun — oleh admin.
 *
 * Kenapa perlu jalur admin terpisah: `naikPeranDana` adalah jalur MANDIRI dan
 * sengaja menolak akun admin ("akun admin tidak perlu menjadi penyedia dana").
 * Akibatnya pemilik yang memakai akun admin untuk menguji fitur pendana tidak
 * punya jalan sama sekali, dan tombol Top up di aplikasinya selalu ditolak
 * server dengan "bukan penyedia dana".
 *
 * Yang diubah HANYA `pendanaAktif`; `role` tidak disentuh, sehingga akun admin
 * tetap admin. Kemampuan pendana memang penanda terpisah (lihat schema).
 *
 * Setiap perubahan dicatat di auditLog: membuka akses dompet adalah keputusan
 * yang harus bisa ditelusuri siapa dan kapan.
 */
export const aturKemampuanPendana = mutation({
  args: {
    userId: v.id("users"),
    aktif: v.boolean(),
    alasan: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId: adminId, user: admin } = await requireAdminSession(ctx);
    const target = await ctx.db.get(args.userId);
    if (target === null) throw new Error("Akun tidak ditemukan.");
    if (target.isAnonymous === true) {
      throw new Error("Akun tamu tidak dapat diberi kemampuan pendana.");
    }

    const sudahAktif = target.pendanaAktif === true || target.role === ROLES.DANA;
    if (sudahAktif === args.aktif) {
      return { ok: true, sudahSesuai: true };
    }

    await ctx.db.patch(args.userId, { pendanaAktif: args.aktif });
    await audit(
      ctx,
      adminId,
      admin.email ?? admin.name ?? "admin",
      args.aktif ? "kemampuan_pendana_diaktifkan" : "kemampuan_pendana_dimatikan",
      target.email ?? target.nomorWhatsApp ?? String(args.userId),
      (args.alasan?.trim() || "Diatur admin dari panel") +
        `; role akun tidak diubah (${target.role ?? "tanpa peran"}).`,
    );
    return { ok: true, sudahSesuai: false };
  },
});

// =====================================================================
// Setoran dana
// =====================================================================

/** URL unggahan bukti setoran; hanya akun penyedia dana yang dapat memintanya. */
export const generateDepositUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireDana(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

/** Ajukan setoran dana (penyedia dana) — menunggu pencocokan manual sebelum saldo dikreditkan. */
export const requestDeposit = mutation({
  args: {
    jumlah: v.number(),
    /** Opsional: pendana tidak lagi diminta mengisi nomor referensi transfer. */
    referensiTransfer: v.optional(v.string()),
    metodePembayaran: v.union(v.literal("qris"), v.literal("transfer")),
    tanggalTransfer: v.number(),
    /**
     * Tenor penempatan dalam bulan: 1, 3, 6, 9, atau 12 (aturan baru).
     * Literal 8 hanya dipertahankan agar aplikasi lama mendapat pesan jelas;
     * handler menolaknya untuk setoran baru. Opsional = 1 bulan.
     */
    tenorBulan: v.optional(
      v.union(
        v.literal(1),
        v.literal(3),
        v.literal(6),
        v.literal(8),
        v.literal(9),
        v.literal(12),
      ),
    ),
    /**
     * Cara pendana mengambil keuntungan: tiap bulan atau sekaligus di akhir.
     * Opsional; aplikasi lama tanpa nilai ini dianggap "akhir".
     */
    caraCairKeuntungan: v.optional(
      v.union(v.literal("bulanan"), v.literal("akhir")),
    ),
    /**
     * Jenis penempatan yang dipilih pendana. Kosong = aplikasi versi lama:
     * Pinjaman Pribadi (kompatibel).
     */
    jenisPenempatan: v.optional(
      v.union(
        v.literal("pribadi"),
        v.literal("konvensional"),
        v.literal("syariah"),
      ),
    ),
    /**
     * Mode tenor: "tetap" (bawaan) atau "ikuti_pinjaman" — tenor & tarif
     * mengikuti pinjaman yang disalurkan admin (khusus Konvensional/Syariah).
     */
    modeTenor: v.optional(
      v.union(v.literal("tetap"), v.literal("ikuti_pinjaman")),
    ),
    /**
     * Rincian alokasi bila SETORAN DIINDAK ke beberapa jenis/tenor. Bila diisi,
     * `jumlah` adalah total transfer dan harus sama dengan jumlah alokasi.
     * Setiap alokasi menjadi satu baris setoran + satu kontrak sendiri.
     */
    alokasi: v.optional(v.array(alokasiPenempatanArg)),
    buktiPembayaranId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    // Setoran dicatat atas nama pendana. Pratinjau tidak boleh membuat klaim
    // setoran yang tidak pernah ia kirim.
    await requireBukanPratinjau(ctx);
    const { userId } = await requireDana(ctx);
    const config = await ctx.db
      .query("systemConfig")
      .withIndex("by_slot", (q) => q.eq("slot", "global"))
      .first();
    if (config?.manualDepositEnabled !== true) {
      throw new Error("Penerimaan setoran penyedia dana belum diaktifkan tim operasional.");
    }
    // PENGAMAN SUBSIDI — diperiksa SEBELUM uang pendana diterima.
    //
    // Imbal hasil deposito (23,5% per siklus) melebihi marjin yang dihasilkan
    // portofolio pada volume sekarang, sehingga selisihnya disubsidi PINDAI.
    // Bila kewajiban yang sudah berjalan melebihi kemampuan bayar, setoran baru
    // ditutup: menolak di depan lebih jujur daripada menerima uang lalu gagal
    // membayar imbal hasilnya. Pendana yang SUDAH masuk tidak terpengaruh.
    const izin = await bolehTerimaSetoranBaru(ctx);
    if (!izin.boleh) throw new Error(izin.alasan ?? "Setoran deposito ditutup sementara.");
    // Setoran adalah langkah pertama yang mengikat uang. Persetujuan risiko
    // versi yang berlaku harus sudah tercatat atas nama akun ini — bukan hanya
    // ditampilkan di halaman. UI juga menggerbangi tombolnya, tetapi server
    // tetap memeriksa supaya permintaan langsung tidak bisa melewatinya.
    const persetujuan = await ctx.db
      .query("persetujuanRisikoPendana")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    if (!persetujuan.some((baris) => baris.versiTeks === RISK_TEXT_VERSION)) {
      throw new Error(
        "Setujui pernyataan risiko pendanaan versi terbaru dulu sebelum mengirim setoran.",
      );
    }
    if (args.metodePembayaran === "qris" &&
      (!config.qrisImageId || !(await ctx.storage.getUrl(config.qrisImageId)))) {
      throw new Error("QRIS belum tersedia; pilih transfer atau hubungi admin.");
    }
    // Minimal setoran Rp1.000.000 — lihat `MIN_SETORAN`.
    validateSetoran(args.jumlah);
    // Nomor referensi TIDAK lagi wajib: pendana cukup mengunggah bukti, dan
    // admin mencocokkan dari mutasi bank. Bila diisi, batas panjangnya tetap
    // dijaga supaya tidak ada teks liar masuk ke database.
    const ref = (args.referensiTransfer ?? "").trim();
    if (ref.length > 120) {
      throw new Error("Nomor referensi terlalu panjang (maksimal 120 karakter).");
    }
    const pesanTanggal = pesanTanggalTransferTidakValid(
      args.tanggalTransfer,
      Date.now(),
    );
    if (pesanTanggal !== null) {
      throw new Error(pesanTanggal);
    }
    const metadata = await ctx.storage.getMetadata(args.buktiPembayaranId);
    if (!metadata || metadata.size > 5_000_000 ||
      !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(metadata.contentType ?? "")) {
      throw new Error("Bukti harus berupa JPG, PNG, WebP, atau PDF maksimal 5 MB.");
    }

    // Pecah setoran menjadi alokasi (bila diminta). Total harus sama persis
    // dengan nominal transfer supaya admin dapat mencocokkan SATU mutasi.
    const alokasi = susunAlokasiSetoran({
      jumlah: args.jumlah,
      ...(args.jenisPenempatan !== undefined
        ? { jenisPenempatan: args.jenisPenempatan }
        : {}),
      ...(args.tenorBulan !== undefined ? { tenorBulan: args.tenorBulan } : {}),
      ...(args.caraCairKeuntungan !== undefined
        ? { caraCairKeuntungan: args.caraCairKeuntungan }
        : {}),
      ...(args.modeTenor !== undefined ? { modeTenor: args.modeTenor } : {}),
      ...(args.alokasi !== undefined ? { alokasi: args.alokasi } : {}),
    });
    const grupSetoran =
      alokasi.length > 1 ? referenceNumber("GRP") : undefined;
    const hasil: Array<{
      depositId: Id<"deposits">;
      nomorReferensi: string;
      nomorKontrak: string;
      jenisPenempatan: JenisPenempatan;
      jumlah: number;
      tenorBulan: TenorPenempatan | null;
      tarifPersenPerSiklus: number | null;
      caraCairKeuntungan: CaraCairKeuntungan;
      jatuhTempo: number | null;
      modeTenor: ModeTenor;
    }> = [];
    for (const a of alokasi) {
      const mode = a.modeTenor ?? "tetap";
      const ikutiPinjaman = mode === "ikuti_pinjaman";
      // Mode ikuti pinjaman: tenor & tarif ditentukan saat admin menyalurkan
      // dana ke pinjaman sejenis. Sebelum itu tenor kosong; pokok tetap terkunci.
      const tenorBulan = ikutiPinjaman ? undefined : a.tenorBulan;
      const nomorReferensi = referenceNumber("DEP");
      const nomorKontrak = referenceNumber("KPT");
      const tarifPersenPerSiklus =
        tenorBulan !== undefined
          ? tarifPendanaPersen(
              a.jenisPenempatan,
              tenorBulan,
              a.caraCairKeuntungan,
            )
          : undefined;
      const marjin =
        tenorBulan !== undefined
          ? marginPenempatanPersen(a.jenisPenempatan, tenorBulan)
          : undefined;
      // Jatuh tempo memakai 30 hari per bulan (konvensi deposito, bukan kalender).
      const jatuhTempo =
        tenorBulan !== undefined
          ? tanggalJatuhTempoDeposit(args.tanggalTransfer, tenorBulan)
          : undefined;
      const depositId = await ctx.db.insert("deposits", {
        danaId: userId,
        jumlah: a.jumlah,
        referensiTransfer: ref,
        metodePembayaran: args.metodePembayaran,
        jalur: "manual",
        tanggalTransfer: args.tanggalTransfer,
        buktiPembayaranId: args.buktiPembayaranId,
        status: "menunggu_verifikasi",
        tenggatVerifikasi: Date.now() + TENGGAT_PROSES_MS,
        nomorReferensi,
        modeTenor: mode,
        ...(tenorBulan !== undefined
          ? { tenorBulan, jatuhTempo, tarifPersenPerSiklus }
          : {}),
        caraCairKeuntungan: a.caraCairKeuntungan,
        keuntunganDibayarkan: 0,
        jenisPenempatan: a.jenisPenempatan,
        ...(marjin !== undefined && marjin !== null
          ? { marginPersenPerSiklus: marjin }
          : {}),
        nomorKontrak,
        ...(grupSetoran !== undefined ? { grupSetoran } : {}),
      });
      hasil.push({
        depositId,
        nomorReferensi,
        nomorKontrak,
        jenisPenempatan: a.jenisPenempatan,
        jumlah: a.jumlah,
        tenorBulan: tenorBulan ?? null,
        tarifPersenPerSiklus: tarifPersenPerSiklus ?? null,
        caraCairKeuntungan: a.caraCairKeuntungan,
        jatuhTempo: jatuhTempo ?? null,
        modeTenor: mode,
      });
    }
    const pertama = hasil[0]!;
    // Nomor referensi dikembalikan supaya layar bisa menampilkannya di konfirmasi
    // dan pendana bisa menyebutkannya saat menghubungi admin.
    return {
      depositId: pertama.depositId,
      nomorReferensi: pertama.nomorReferensi,
      ...(grupSetoran !== undefined ? { grupSetoran } : {}),
      alokasi: hasil,
    };
  },
});

/**
 * Catat setoran manual yang SUDAH diterima tim operasional (transfer/tunai).
 *
 * Kenapa jalur ini ada: `requestDeposit` adalah jalur pendana mengajukan
 * setoran dari akunnya sendiri (dengan bukti unggahan) lalu admin mencocokkan
 * mutasi. Uang yang diterima di loket atau ditransfer langsung kepada pemilik
 * tidak punya pengajuan seperti itu; mencatatnya sebagai "menunggu" membuat
 * saldo pendana dan buku besar tertinggal dari uang yang sudah ada.
 *
 * Karena admin menjadi sumber catatan, semua pagar tetap dipasang:
 *  - wajib sesi admin TOTP (`requireAdminSession`), bukan sekadar peran admin;
 *  - akun tujuan harus penyedia dana aktif (peran `dana` atau `pendanaAktif`);
 *  - nominal mengikuti batas setoran yang sama dengan `requestDeposit`;
 *  - pengaman subsidi diperiksa lebih dulu (kewajiban baru tidak boleh
 *    menumpuk saat kemampuan bayar sudah kritis);
 *  - nomor referensi mutasi wajib dan tidak boleh dipakai dua kali, sehingga
 *    klik ganda atau input ulang tidak mengkredit dua kali;
 *  - tenor, cara cair, dan tarif dibekukan pada baris setoran seperti setoran
 *    biasa, lalu jurnal debit dompet pendana / kredit kliring ditulis dalam
 *    transaksi yang sama dengan barisnya.
 *
 * Yang TIDAK dilakukan di sini: memalsukan persetujuan risiko pendana. Untuk
 * setoran yang diterima di luar aplikasi, admin mencatat konfirmasi bahwa
 * pendana sudah dijelaskan; persetujuan risiko di aplikasi tetap milik pendana
 * dan dapat ia berikan saat pertama kali membuka ruang pendana.
 */
export const catatSetoranManual = mutation({
  args: {
    danaId: v.id("users"),
    jumlah: v.number(),
    metodePembayaran: v.union(v.literal("transfer"), v.literal("tunai")),
    tanggalTransfer: v.number(),
    referensiMutasi: v.string(),
    /** Tenor (1/3/6/9/12). Opsional bila `alokasi` diisi. */
    tenorBulan: v.optional(
      v.union(
        v.literal(1),
        v.literal(3),
        v.literal(6),
        v.literal(8),
        v.literal(9),
        v.literal(12),
      ),
    ),
    caraCairKeuntungan: v.optional(
      v.union(v.literal("bulanan"), v.literal("akhir")),
    ),
    /** Jenis penempatan; kosong = Pribadi (kompatibel). */
    jenisPenempatan: v.optional(
      v.union(
        v.literal("pribadi"),
        v.literal("konvensional"),
        v.literal("syariah"),
      ),
    ),
    /** Mode tenor: "tetap" (bawaan) atau "ikuti_pinjaman". */
    modeTenor: v.optional(
      v.union(v.literal("tetap"), v.literal("ikuti_pinjaman")),
    ),
    /** Rincian alokasi bila setoran dipecah (total = `jumlah`). */
    alokasi: v.optional(v.array(alokasiPenempatanArg)),
    /**
     * Hari alokasi (mulai berjalan) pilihan admin. Bila kosong, mesin memakai
     * waktu saldo dikreditkan seperti perilaku lama.
     */
    tanggalAlokasi: v.optional(v.number()),
    catatan: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId: adminId, user: admin } = await requireAdminSession(ctx);
    await requireBukanPratinjau(ctx);

    const dana = await ctx.db.get(args.danaId);
    if (
      dana === null ||
      dana.isAnonymous === true ||
      (dana.role !== ROLES.DANA && dana.pendanaAktif !== true)
    ) {
      throw new Error(
        "Akun tujuan harus akun penyedia dana yang aktif (peran dana atau pendanaAktif).",
      );
    }

    validateSetoran(args.jumlah);
    const pesanTanggal = pesanTanggalTransferTidakValid(
      args.tanggalTransfer,
      Date.now(),
    );
    if (pesanTanggal !== null) {
      throw new Error(pesanTanggal);
    }
    if (args.tanggalAlokasi !== undefined) {
      const pesanAlokasi = pesanHariAlokasiTidakValid(
        args.tanggalAlokasi,
        Date.now(),
      );
      if (pesanAlokasi !== null) throw new Error(pesanAlokasi);
    }
    const reference = args.referensiMutasi.trim();
    if (reference.length < 4 || reference.length > 120) {
      throw new Error("Referensi mutasi wajib 4-120 karakter.");
    }
    const catatan = (args.catatan ?? "").trim();
    if (catatan.length > 500) {
      throw new Error("Catatan admin maksimal 500 karakter.");
    }

    // Nomor mutasi bank yang sama tidak boleh mengkredit dua setoran. Ini
    // menahan klik ganda dan input ulang tanpa mengunci admin pada satu akun:
    // satu mutasi memang hanya milik satu setoran.
    const semuaSetoran = await ctx.db.query("deposits").collect();
    if (
      semuaSetoran.some(
        (d) =>
          (d.referensiMutasi ?? "").trim().toLowerCase() ===
          reference.toLowerCase(),
      )
    ) {
      throw new Error(
        "Referensi mutasi sudah dipakai setoran lain. Periksa kembali nomor mutasinya.",
      );
    }

    // Uang sudah diterima, tetapi kewajiban imbal hasil baru tetap harus
    // melewati pengaman yang sama dengan setoran dari aplikasi.
    const izin = await bolehTerimaSetoranBaru(ctx);
    if (!izin.boleh) throw new Error(izin.alasan ?? "Setoran deposito ditutup sementara.");

    const daftarAlokasi = susunAlokasiSetoran({
      jumlah: args.jumlah,
      ...(args.jenisPenempatan !== undefined
        ? { jenisPenempatan: args.jenisPenempatan }
        : {}),
      ...(args.tenorBulan !== undefined ? { tenorBulan: args.tenorBulan } : {}),
      ...(args.caraCairKeuntungan !== undefined
        ? { caraCairKeuntungan: args.caraCairKeuntungan }
        : {}),
      ...(args.modeTenor !== undefined ? { modeTenor: args.modeTenor } : {}),
      ...(args.alokasi !== undefined ? { alokasi: args.alokasi } : {}),
    });
    const grupSetoran =
      daftarAlokasi.length > 1 ? referenceNumber("GRP") : undefined;
    const sekarang = Date.now();
    // Mesin deposito menghitung jatuh tempo dari hari alokasi (bila diisi) atau
    // waktu kredit; simpan nilai yang sama supaya yang tampil di riwayat tidak
    // berbeda dari yang dipakai cron.
    const mulai = args.tanggalAlokasi ?? sekarang;
    const groupId = await appendJournal(ctx, {
      jenis: "deposit",
      keterangan:
        `Setoran manual ${reference} diterima - ${formatRupiah(args.jumlah)}` +
        (daftarAlokasi.length > 1 ? ` (${daftarAlokasi.length} alokasi)` : ""),
      aktor: adminId,
      lines: [
        { akun: akunDompetDana(args.danaId), arah: "debit", jumlah: args.jumlah },
        { akun: AKUN_DANA_CLEARING, arah: "kredit", jumlah: args.jumlah },
      ],
    });
    const hasil: Array<{
      depositId: Id<"deposits">;
      nomorReferensi: string;
      nomorKontrak: string;
      jenisPenempatan: JenisPenempatan;
      jumlah: number;
      tenorBulan: TenorPenempatan | null;
      tarifPersenPerSiklus: number | null;
      caraCairKeuntungan: CaraCairKeuntungan;
      jatuhTempo: number | null;
      modeTenor: ModeTenor;
    }> = [];
    for (const a of daftarAlokasi) {
      const mode = a.modeTenor ?? "tetap";
      const ikutiPinjaman = mode === "ikuti_pinjaman";
      const tenorBulan = ikutiPinjaman ? undefined : a.tenorBulan;
      const nomorReferensi = referenceNumber("DEP");
      const nomorKontrak = referenceNumber("KPT");
      const tarifPersenPerSiklus =
        tenorBulan !== undefined
          ? tarifPendanaPersen(
              a.jenisPenempatan,
              tenorBulan,
              a.caraCairKeuntungan,
            )
          : undefined;
      const marjin =
        tenorBulan !== undefined
          ? marginPenempatanPersen(a.jenisPenempatan, tenorBulan)
          : undefined;
      const jatuhTempo =
        tenorBulan !== undefined
          ? tanggalJatuhTempoDeposit(mulai, tenorBulan)
          : undefined;
      const depositId = await ctx.db.insert("deposits", {
        danaId: args.danaId,
        jumlah: a.jumlah,
        referensiTransfer: "",
        metodePembayaran: args.metodePembayaran,
        jalur: "manual",
        tanggalTransfer: args.tanggalTransfer,
        status: "terverifikasi",
        statusPencocokan: "dicocokkan",
        referensiMutasi: reference,
        jumlahMutasi: args.jumlah,
        dicocokkanPada: sekarang,
        dicocokkanOleh: adminId,
        dikreditkanPada: sekarang,
        dikreditkanOleh: adminId,
        ...(args.tanggalAlokasi !== undefined
          ? { tanggalAlokasi: args.tanggalAlokasi }
          : {}),
        jurnalGroupId: groupId,
        nomorReferensi,
        modeTenor: mode,
        ...(tenorBulan !== undefined
          ? { tenorBulan, jatuhTempo, tarifPersenPerSiklus }
          : {}),
        caraCairKeuntungan: a.caraCairKeuntungan,
        keuntunganDibayarkan: 0,
        jenisPenempatan: a.jenisPenempatan,
        ...(marjin !== undefined && marjin !== null
          ? { marginPersenPerSiklus: marjin }
          : {}),
        nomorKontrak,
        ...(grupSetoran !== undefined ? { grupSetoran } : {}),
        ...(catatan !== "" ? { catatanAdmin: catatan } : {}),
      });
      hasil.push({
        depositId,
        nomorReferensi,
        nomorKontrak,
        jenisPenempatan: a.jenisPenempatan,
        jumlah: a.jumlah,
        tenorBulan: tenorBulan ?? null,
        tarifPersenPerSiklus: tarifPersenPerSiklus ?? null,
        caraCairKeuntungan: a.caraCairKeuntungan,
        jatuhTempo: jatuhTempo ?? null,
        modeTenor: mode,
      });
    }

    const pertama = hasil[0]!;
    await audit(
      ctx,
      adminId,
      admin.email ?? admin.name ?? "admin",
      "setoran_manual_dicatat",
      pertama.nomorReferensi,
      `${dana.name ?? dana.email ?? args.danaId} - ${formatRupiah(args.jumlah)}, ` +
        `${args.metodePembayaran}, ${daftarAlokasi.length} alokasi (` +
        daftarAlokasi
          .map(
            (a) =>
              `${a.jenisPenempatan} ${
                a.modeTenor === "ikuti_pinjaman"
                  ? "ikuti pinjaman"
                  : `${a.tenorBulan} bln`
              } ${a.caraCairKeuntungan}`,
          )
          .join("; ") +
        `), ref ${reference}. ` +
        (args.tanggalAlokasi !== undefined
          ? `Hari alokasi ${formatTanggalWIB(args.tanggalAlokasi)}. `
          : "") +
        `Saldo dompet pendana dikreditkan; jurnal tercatat.` +
        (catatan !== "" ? ` Catatan: ${catatan}` : ""),
    );

    // Kabari pendana lewat WhatsApp; dijadwalkan supaya kegagalan gateway tidak
    // membatalkan kredit setoran yang sudah sah.
    for (const b of hasil) {
      await ctx.scheduler.runAfter(
        0,
        internal.notifikasiDeposito.kirimNotifikasiDeposito,
        { depositId: b.depositId, peristiwa: "dikreditkan" as const },
      );
    }

    return {
      depositId: pertama.depositId,
      nomorReferensi: pertama.nomorReferensi,
      ...(grupSetoran !== undefined ? { grupSetoran } : {}),
      alokasi: hasil,
    };
  },
});

/**
 * Pilihan akun penyedia dana untuk form "Catat setoran manual" di panel admin.
 *
 * Sengaja ringan: form hanya butuh identitas dan nomor kontak, bukan rekap
 * portofolio. Akun yang tidak bisa menerima setoran (tamu, nasabah biasa,
 * admin tanpa `pendanaAktif`) tidak ikut supaya admin tidak memilih akun yang
 * pasti ditolak server.
 */
export const pilihanPendanaSetoran = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminSession(ctx);
    const pengguna = await ctx.db.query("users").take(500);
    return pengguna
      .filter(
        (u) =>
          u.isAnonymous !== true &&
          (u.role === ROLES.DANA || u.pendanaAktif === true),
      )
      .map((u) => ({
        userId: u._id,
        nama: (u.name ?? u.email ?? u.nomorWhatsApp ?? "Penyedia dana").trim(),
        email: u.email ?? null,
        nomorWhatsApp: u.nomorWhatsApp ?? null,
      }))
      .sort((a, b) => a.nama.localeCompare(b.nama, "id"));
  },
});

/**
 * Rute setoran otomatis. Sengaja fail-closed: tidak membuat setoran, tidak
 * mengubah saldo, dan tidak menulis ledger sampai adapter penyedia terpasang.
 */
export const requestDepositOtomatis = mutation({
  args: { jumlah: v.number() },
  handler: async (ctx) => {
    await requireBukanPratinjau(ctx);
    await requireDana(ctx);
    if (!JALUR_OTOMATIS_AKTIF) throw new Error(PESAN_JALUR_OTOMATIS);
    throw new Error(
      "Adapter penyedia pembayaran otomatis belum terpasang; setoran tidak dibuat.",
    );
  },
});

/** Riwayat + status setoran milik penyedia dana. */
export const myDeposits = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireDana(ctx);
    const sekarang = Date.now();
    const rows = await ctx.db
      .query("deposits")
      .withIndex("by_dana", (q) => q.eq("danaId", userId))
      .collect();
    const urut = rows.sort((a, b) => b._creationTime - a._creationTime);
    return await Promise.all(
      urut.map(async (d) => ({
        _id: d._id,
        _creationTime: d._creationTime,
        jumlah: d.jumlah,
        referensiTransfer: d.referensiTransfer,
        status: d.status,
        statusPencocokan: d.statusPencocokan ?? null,
        metodePembayaran: d.metodePembayaran ?? null,
        tanggalTransfer: d.tanggalTransfer ?? null,
        catatanAdmin: d.catatanAdmin ?? null,
        dikreditkanPada: d.dikreditkanPada ?? null,
        nomorReferensi: d.nomorReferensi,
        tenorBulan: d.tenorBulan ?? null,
        jatuhTempo:
          d.tenorBulan !== undefined
            ? jatuhTempoDeposit(d)
            : (d.jatuhTempo ?? null),
        caraCairKeuntungan: d.caraCairKeuntungan ?? "akhir",
        keuntunganDibayarkan: d.keuntunganDibayarkan ?? 0,
        tarifPersenPerSiklus:
          d.tarifPersenPerSiklus ??
          (d.tenorBulan !== undefined
            ? TARIF_PER_SIKLUS[d.tenorBulan]
            : null),
        jenisPenempatan: d.jenisPenempatan ?? "pribadi",
        marginPersenPerSiklus: d.marginPersenPerSiklus ?? null,
        nomorKontrak: d.nomorKontrak ?? null,
        grupSetoran: d.grupSetoran ?? null,
        // Tautan bukti hanya untuk pemilik setoran; dipakai riwayat agar
        // pendana bisa mengunduh bukti yang pernah ia unggah.
        buktiUrl:
          d.buktiPembayaranId === undefined
            ? null
            : await ctx.storage.getUrl(d.buktiPembayaranId),
        ...proyeksiDepositoPendana(d, sekarang),
      })),
    );
  },
});

/**
 * Proyeksi imbal satu setoran deposito untuk pemiliknya.
 *
 * Hanya setoran yang MEMILIH tenor (`tenorBulan` tersimpan) yang merupakan
 * deposito. Setoran lama tanpa tenor hanya menambah saldo dan tidak punya
 * kewajiban imbal, jadi baris warisan mengembalikan `null` untuk angka
 * proyeksinya — bukan 0 yang bisa disalahartikan sebagai "imbalnya nol".
 *
 * Angkanya memakai fungsi mesin deposito yang SAMA dengan pembayaran imbal
 * (`keuntunganPenuh`, `jatuhTempoDeposit`, `keuntunganSeharusnya`), supaya
 * proyeksi di halaman tidak bisa berbeda dari kewajiban yang dibayar.
 */
type ProyeksiDepositoPendana = {
  adalahDeposito: boolean;
  /** "ikuti_pinjaman" = tenor & tarif menunggu penyaluran admin. */
  modeTenor: ModeTenor;
  /** Terverifikasi tetapi belum disalurkan (pokok terkunci, belum ada tenor). */
  menungguPenyaluran: boolean;
  tahap: "menunggu" | "berjalan" | "selesai" | "ditolak" | null;
  berjalan: boolean;
  /** Hari alokasi yang ditetapkan admin; null = memakai tanggal kredit. */
  tanggalAlokasi: number | null;
  mulaiPada: number | null;
  sisaHari: number;
  proyeksiImbal: number;
  imbalDibayarkan: number;
  sisaImbal: number;
  imbalSeharusnya: number;
  /** Jadwal pencairan imbal per tanggal siklus + pelunasan jatuh tempo. */
  jadwalImbal: BarisJadwalImbal[];
};

const SATU_HARI_MS = 24 * 60 * 60 * 1000;

function proyeksiDepositoPendana(
  d: Doc<"deposits">,
  sekarang: number,
): ProyeksiDepositoPendana {
  if (d.tenorBulan === undefined && d.modeTenor === "ikuti_pinjaman") {
    const dikreditkan =
      d.status === "terverifikasi" && d.dikreditkanPada !== undefined;
    return {
      adalahDeposito: true,
      modeTenor: "ikuti_pinjaman",
      menungguPenyaluran: dikreditkan,
      tahap:
        d.status === "ditolak"
          ? "ditolak"
          : d.status === "menunggu_verifikasi"
            ? "menunggu"
            : "berjalan",
      berjalan: dikreditkan,
      tanggalAlokasi: d.tanggalAlokasi ?? null,
      mulaiPada: null,
      sisaHari: 0,
      proyeksiImbal: 0,
      imbalDibayarkan: d.keuntunganDibayarkan ?? 0,
      sisaImbal: 0,
      imbalSeharusnya: 0,
      jadwalImbal: [],
    };
  }
  if (d.tenorBulan === undefined) {
    return {
      adalahDeposito: false,
      modeTenor: "tetap",
      menungguPenyaluran: false,
      tahap: null,
      berjalan: false,
      tanggalAlokasi: d.tanggalAlokasi ?? null,
      mulaiPada: null,
      sisaHari: 0,
      proyeksiImbal: 0,
      imbalDibayarkan: 0,
      sisaImbal: 0,
      imbalSeharusnya: 0,
      jadwalImbal: [],
    };
  }
  const penuh = keuntunganPenuh(d);
  const dibayar = d.keuntunganDibayarkan ?? 0;
  const jatuhTempo = jatuhTempoDeposit(d);
  const dikreditkan =
    d.status === "terverifikasi" && d.dikreditkanPada !== undefined;
  const berjalan = dikreditkan && sekarang < jatuhTempo;
  const tahap =
    d.status === "ditolak"
      ? "ditolak"
      : d.status === "menunggu_verifikasi"
        ? "menunggu"
        : berjalan
          ? "berjalan"
          : "selesai";
  return {
    adalahDeposito: true,
    modeTenor: d.modeTenor ?? "tetap",
    menungguPenyaluran: false,
    tahap,
    berjalan,
    tanggalAlokasi: d.tanggalAlokasi ?? null,
    mulaiPada: mulaiBerjalan(d),
    sisaHari: berjalan
      ? Math.max(0, Math.ceil((jatuhTempo - sekarang) / SATU_HARI_MS))
      : 0,
    proyeksiImbal: penuh,
    imbalDibayarkan: dibayar,
    sisaImbal: Math.max(0, penuh - dibayar),
    imbalSeharusnya: keuntunganSeharusnya(d, sekarang),
    jadwalImbal: jadwalImbalDeposit(d),
  };
}

/**
 * Posisi deposito milik pendana yang sedang masuk, untuk panel "Deposito &
 * proyeksi imbal" di ruang pendana.
 *
 * Yang dijumlahkan hanya deposito yang SEDANG BERJALAN (sudah dikreditkan dan
 * belum jatuh tempo). Deposito yang masih menunggu verifikasi belum mengunci
 * pokok; yang sudah lewat tenor tampil di daftar tetapi tidak lagi dihitung
 * sebagai pokok berjalan.
 */
export const depositoSaya = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireDana(ctx);
    const sekarang = Date.now();
    const rows = await ctx.db
      .query("deposits")
      .withIndex("by_dana", (q) => q.eq("danaId", userId))
      .collect();
    const baris = rows
      .filter(
        (d) => d.tenorBulan !== undefined || d.modeTenor === "ikuti_pinjaman",
      )
      .sort((a, b) => b._creationTime - a._creationTime)
      .map((d) => ({
        _id: d._id,
        nomorReferensi: d.nomorReferensi,
        jumlah: d.jumlah,
        tenorBulan: d.tenorBulan ?? null,
        tarifPersenPerSiklus:
          d.tenorBulan !== undefined ? tarifTersimpan(d) : null,
        caraCairKeuntungan: d.caraCairKeuntungan ?? "akhir",
        jenisPenempatan: d.jenisPenempatan ?? "pribadi",
        marginPersenPerSiklus: d.marginPersenPerSiklus ?? null,
        nomorKontrak: d.nomorKontrak ?? null,
        grupSetoran: d.grupSetoran ?? null,
        dikreditkanPada: d.dikreditkanPada ?? null,
        jatuhTempo:
          d.tenorBulan !== undefined ? jatuhTempoDeposit(d) : (d.jatuhTempo ?? null),
        ...proyeksiDepositoPendana(d, sekarang),
      }));
    const aktif = baris.filter((b) => b.berjalan);
    const terverifikasi = rows.filter((d) => d.status === "terverifikasi");
    const terverifikasiDeposito = terverifikasi.filter(
      (d) => d.tenorBulan !== undefined || d.modeTenor === "ikuti_pinjaman",
    );
    const terverifikasiNonDeposito = terverifikasi.filter(
      (d) => d.tenorBulan === undefined && d.modeTenor !== "ikuti_pinjaman",
    );
    const menunggu = rows.filter((d) => d.status === "menunggu_verifikasi");
    return {
      sekarang,
      baris,
      ringkasan: {
        /**
         * Uang yang sudah benar-benar masuk dari pendana: semua setoran
         * terverifikasi, termasuk setoran lama tanpa tenor. Ini angka
         * "uang masuk dari pendana", bukan pokok yang sedang dikunci.
         */
        totalUangMasuk: terverifikasi.reduce((n, d) => n + d.jumlah, 0),
        /** Bagian uang masuk yang berupa deposito ber-tenor. */
        totalUangMasukDeposito: terverifikasiDeposito.reduce(
          (n, d) => n + d.jumlah,
          0,
        ),
        jumlahUangMasukDeposito: terverifikasiDeposito.length,
        /** Setoran lama (tanpa tenor) yang sudah terverifikasi. */
        totalUangMasukNonDeposito: terverifikasiNonDeposito.reduce(
          (n, d) => n + d.jumlah,
          0,
        ),
        jumlahUangMasukNonDeposito: terverifikasiNonDeposito.length,
        jumlahUangMasuk: terverifikasi.length,
        /** Setoran yang sudah diklaim tetapi belum dicocokkan admin. */
        setoranMenunggu: menunggu.length,
        nominalMenunggu: menunggu.reduce((n, d) => n + d.jumlah, 0),
        jumlahAktif: aktif.length,
        /** Pokok deposito yang sedang dikunci sampai jatuh tempo. */
        pokokBerjalan: aktif.reduce((n, b) => n + b.jumlah, 0),
        /** Sisa hak imbal yang belum dibayar; inilah proyeksi imbal di layar. */
        proyeksiImbal: aktif.reduce((n, b) => n + b.sisaImbal, 0),
        /** Total hak imbal seluruh tenor untuk deposito yang sedang berjalan. */
        totalProyeksiImbal: aktif.reduce((n, b) => n + b.proyeksiImbal, 0),
        /** Pokok + sisa imbal yang akan diterima saat jatuh tempo. */
        totalDiterima: aktif.reduce((n, b) => n + b.jumlah + b.sisaImbal, 0),
        imbalDibayarkan: baris.reduce((n, b) => n + b.imbalDibayarkan, 0),
        jatuhTempoTerdekat: (() => {
          const daftar = aktif
            .map((b) => b.jatuhTempo)
            .filter((x): x is number => x !== null);
          return daftar.length === 0 ? null : Math.min(...daftar);
        })(),
      },
    };
  },
});

/**
 * Dompet penyedia dana: saldo aktual dibaca langsung dari ledger (bukan field
 * cache), plus posisi alokasi aktif.
 */
export const myWallet = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireDana(ctx);
    const rincian = await rincianSaldoPendana(ctx, userId);

    const fundings = await ctx.db
      .query("fundings")
      .withIndex("by_dana", (q) => q.eq("danaId", userId))
      .collect();
    const user = await ctx.db.get(userId);
    const namaKunci = kunciNamaPendana(user ?? {});
    /**
     * Dompet menghitung uang yang BENAR-BENAR keluar dari dompet ini. Baris
     * alokasi yang pinjamannya sudah dipindah ke pendana lain tidak lagi
     * dihitung di sini — posisinya berpindah ke pemilik baru (lihat
     * `myPortfolio`/`myFundingContracts`). Jadi dompet dan portofolio memakai
     * aturan kepemilikan yang sama, tanpa mengubah saldo ledger.
     */
    const active: Doc<"fundings">[] = [];
    for (const f of fundings) {
      if (f.status !== "dialokasikan") continue;
      // Putaran modal adalah pekerjaan admin di dalam satu siklus, bukan
      // penempatan baru milik pendana; jangan dihitung dua kali.
      if (f.peranSiklus === "putar") continue;
      const loan = await ctx.db.get(f.loanId);
      if (loan !== null && !pinjamanMilikPendana(loan, userId, namaKunci)) continue;
      active.push(f);
    }

    // Alokasi Kredit Barang (Skema C) dihitung pada ringkasan yang sama agar
    // dana yang dipindahkan dari dompet tidak "hilang" dari total penyedia dana.
    const kreditFundings = await ctx.db
      .query("kreditFundings")
      .withIndex("by_dana", (q) => q.eq("danaId", userId))
      .collect();
    const kreditAktif = kreditFundings.filter((f) => f.status === "dialokasikan");

    const danaBekerja =
      active.reduce((acc, f) => acc + f.jumlahAlokasi, 0) +
      kreditAktif.reduce((acc, f) => acc + f.jumlahAlokasi, 0);
    const imbalHasilDiharapkan =
      active.reduce((acc, f) => acc + f.imbalHasil, 0) +
      kreditAktif.reduce((acc, f) => acc + f.imbalHasil, 0);
    return {
      ...rincian,
      posisiAlokasi: active.length + kreditAktif.length,
      danaBekerja,
      imbalHasilDiharapkan,
    };
  },
});

// =====================================================================
// Marketplace pendanaan
// =====================================================================

/**
 * Daftar pinjaman terbuka untuk didanai: disetujui tim, belum didanai.
 * `sisaKebutuhan` dihitung live dari alokasi aktif — Zero Fake Data.
 */
export const marketplace = query({
  args: {},
  handler: async (ctx) => {
    await requireDana(ctx);

    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status", (q) => q.eq("status", "disetujui"))
      .collect();

    const rows = [];
    for (const loan of loans) {
      const peminjam = await ctx.db.get(loan.userId);
      // Jangan tampilkan data warisan yang belum memiliki kode pseudonim.
      // Admin dapat menerbitkannya bertahap lewat panel Backup & Keamanan.
      if (peminjam?.kodePeminjam === undefined) continue;

      const fundings = await ctx.db
        .query("fundings")
        .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
        .collect();
      const terkumpul = fundings
        .filter((f) => f.status === "dialokasikan")
        .reduce((acc, f) => acc + f.jumlahAlokasi, 0);
      const ringkas = ringkasPinjaman(loan);

      rows.push({
        _id: loan._id,
        nomorReferensi: loan.nomorReferensi,
        kodePeminjam: peminjam.kodePeminjam,
        statusVerifikasi: "Disetujui tim PINDAI",
        tujuan: loan.tujuan,
        pokokPinjaman: loan.pokokPinjaman,
        ...ringkas,
        terkumpul,
        sisaKebutuhan: loan.pokokPinjaman - terkumpul,
        danaBersih: ringkas.danaDiterimaPeminjam,
        bunga: ringkas.imbalHasilTotal,
        // Proyeksi pendana mengikuti marjin pinjaman ini, lalu dibagi 47 : 13.
        tenorPendanaHari: TENOR_PENDANA_HARI,
        persenImbalPendana: PERSEN_IMBAL_PENDANA,
        imbalPendana: siklusPendanaan(loan.pokokPinjaman, loan).imbalHasil,
        _creationTime: loan._creationTime,
      });
    }
    return rows.sort((a, b) => b._creationTime - a._creationTime);
  },
});

/**
 * Selesaikan pendanaan begitu alokasi terakhir menutup pokok pinjaman.
 *
 * Dipakai dua pintu: alokasi pendana biasa dan putaran modal siklus oleh
 * admin. Idempoten lewat status pinjaman — pinjaman yang sudah `didanai`
 * tidak dicairkan dua kali.
 */
async function selesaikanPendanaanPenuh(
  ctx: MutationCtx,
  loan: Doc<"loans">,
): Promise<void> {
  if (loan.status !== "disetujui") return;
  const ringkasPenuh = ringkasPinjaman(loan);
  const now = Date.now();

  // Jurnal biaya: potongan di muka untuk KEDUA skema (harian dari quoteLoan:
  // admin 2% + biaya ekspres; bulanan dari mesin bulanan). Seluruhnya
  // pendapatan platform langsung — akunnya dipisah dari `platform:FEE` (denda
  // & biaya cicilan) agar laporan margin jujur.
  if (ringkasPenuh.totalPotonganDiMuka > 0) {
    await appendJournal(ctx, {
      jenis: "platform_fee",
      skema: "pinjaman",
      keterangan:
        ringkasPenuh.biayaExpress > 0
          ? `Biaya admin & pencairan ekspres ${loan.nomorReferensi}`
          : `Biaya admin & platform ${loan.nomorReferensi}`,
      aktor: "platform",
      lines: [
        {
          akun: AKUN_PLATFORM_DIRECT_REVENUE,
          arah: "debit",
          jumlah: ringkasPenuh.totalPotonganDiMuka,
        },
        {
          akun: `pinjaman:${loan._id}`,
          arah: "kredit",
          jumlah: ringkasPenuh.totalPotonganDiMuka,
        },
      ],
    });
  }

  // Jurnal pencairan ke Peminjam — KEDUA skema memakai dana bersih setelah
  // potongan di muka: harian 98% pokok; bulanan pokok − 2% (admin 2% untuk
  // tenor 3/6, atau layanan 2% untuk tenor 1).
  await appendJournal(ctx, {
    jenis: "disbursement",
    skema: "pinjaman",
    keterangan: ringkasPenuh.skemaBulanan
      ? `Pencairan pokok penuh ${loan.nomorReferensi} (skema bulanan)`
      : `Pencairan dana bersih ${loan.nomorReferensi}`,
    aktor: "platform",
    lines: [
      {
        akun: `peminjam:${loan.userId}`,
        arah: "debit",
        jumlah: ringkasPenuh.danaDiterimaPeminjam,
      },
      {
        akun: `pinjaman:${loan._id}`,
        arah: "kredit",
        jumlah: ringkasPenuh.danaDiterimaPeminjam,
      },
    ],
  });

  // Hak tiap penyedia dana = porsi 47 : 13 dari marjin bagian alokasinya.
  // Snapshot disamakan dengan pinjaman yang baru ditutup supaya perpanjangan
  // atau cicil pokok di sisi peminjam tidak mengubah catatan hak pendana.
  // Baca ulang alokasi dari DB — snapshot lama tidak memuat baris yang baru
  // di-insert mutation ini.
  const fundingsTerbaru = await ctx.db
    .query("fundings")
    .withIndex("by_loan", (q2) => q2.eq("loanId", loan._id))
    .collect();
  const aktif = fundingsTerbaru.filter((x) => x.status === "dialokasikan");
  for (const f of aktif) {
    const siklus = siklusPendanaan(f.jumlahAlokasi, loan);
    if (
      f.imbalHasil !== siklus.imbalHasil ||
      f.potonganAdmin !== siklus.potonganAdmin ||
      f.periodDuration !== siklus.periodDuration ||
      f.expectedReturnRate !== siklus.expectedReturnRate ||
      f.lenderProfit !== siklus.lenderProfit
    ) {
      await ctx.db.patch(f._id, { ...siklus });
    }
  }

  // Dana masuk lewat dompet aplikasi, jadi penanda "dana di luar aplikasi"
  // dilepas bila pinjaman ini sebelumnya dicatat manual.
  await ctx.db.patch(loan._id, {
    status: "didanai",
    didanaiPada: now,
    pendanaanLuarAplikasi: undefined,
  });
  const loanSetelah = await ctx.db.get(loan._id);
  if (loanSetelah !== null) await pastikanAngsuran(ctx, loanSetelah);
}

/**
 * Alokasikan dana ke pinjaman — ANTI-OVERFUNDING atomik:
 * 1. Baca ulang seluruh alokasi aktif pinjaman DI DALAM mutation ini. Bila
 *    sudah ada alokasi dari penyedia dana LAIN, permintaan ditolak: satu
 *    pinjaman hanya dilayani satu pendana.
 * 2. Validasi sisa kebutuhan (melempar error → seluruh transaksi rollback).
 * 3. Kurangi saldo dompet dari ledger (saldo tidak boleh kurang).
 * 4. Bila pinjaman terpenuhi penuh: catat disbursement + fee ke ledger,
 *    potong porsi penyedia dana, dan ubah status pinjaman menjadi "didanai".
 * Convex mengeksekusi satu mutation secara transaksional & serial —
 * dua penyedia dana yang berlomba tidak dapat melebihi sisa kebutuhan.
 */
export const allocateFunding = mutation({
  args: {
    loanId: v.id("loans"),
    jumlah: v.number(),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireDana(ctx);
    rejectUnverifiedMoneyMovement();
    validateRupiahAmount(args.jumlah, "Jumlah alokasi");
    await requireWaOtpIfEnabled(ctx, userId);

    // 1. Pinjaman harus terbuka untuk pendanaan.
    const loan = await ctx.db.get(args.loanId);
    if (loan === null) throw new Error("Pinjaman tidak ditemukan.");
    if (loan.status !== "disetujui") {
      throw new Error(
        "Hanya pinjaman berstatus Disetujui yang dapat didanai.",
      );
    }

    // 2. ANTI-OVERFUNDING: hitung ulang total alokasi aktif saat ini.
    const fundings = await ctx.db
      .query("fundings")
      .withIndex("by_loan", (q) => q.eq("loanId", args.loanId))
      .collect();
    const aktifPinjaman = fundings.filter((f) => f.status === "dialokasikan");
    // Satu pinjaman dilayani SATU penyedia dana. Alokasi dari pendana lain
    // ditolak sebelum uang bergerak, supaya laporan per pendana tidak perlu
    // menebak pemilik dan hak tidak terbagi ke dua siklus berbeda.
    const pendanaLain = aktifPinjaman.find((f) => f.danaId !== userId);
    if (pendanaLain !== undefined) {
      const pemilik = await ctx.db.get(pendanaLain.danaId);
      throw new Error(
        `Pinjaman ini sudah didanai oleh ${pemilik?.name?.trim() || "penyedia dana lain"}. Satu pinjaman hanya boleh didanai satu penyedia dana.`,
      );
    }
    const terkumpul = aktifPinjaman.reduce((acc, f) => acc + f.jumlahAlokasi, 0);
    const sisa = loan.pokokPinjaman - terkumpul;
    if (sisa <= 0) {
      throw new Error("Pinjaman ini sudah terpenuhi penuh oleh penyedia dana lain.");
    }
    if (args.jumlah > sisa) {
      throw new Error(
        `Melebihi sisa kebutuhan. Sisa: ${formatRupiah(sisa)}. Kurangi jumlah alokasi Anda.`,
      );
    }

    // 3. Saldo dompet dari ledger — tidak boleh minus, dan dana yang masih
    //    terikat siklus berjalan tidak boleh ditempatkan dua kali menjadi
    //    siklus baru (satu rupiah tidak boleh punya dua hak imbal).
    const { saldo, terkunci, tertahanPenarikan, bisaDitarik } =
      await rincianSaldoPendana(ctx, userId);
    if (bisaDitarik < args.jumlah) {
      throw new Error(
        `Saldo tidak cukup. Saldo bisa ditempatkan: ${formatRupiah(
          bisaDitarik,
        )}, alokasi: ${formatRupiah(args.jumlah)}${
          terkunci > 0
            ? `. Saldo dompet ${formatRupiah(saldo)}, terkunci di siklus berjalan ${formatRupiah(terkunci)}`
            : ""
        }${
          tertahanPenarikan > 0
            ? `, tertahan untuk penarikan ${formatRupiah(tertahanPenarikan)}`
            : ""
        }.`,
      );
    }

    // 4. Tulis posisi alokasi. Hak pendana = porsi 47 : 13 dari marjin bagian
    //    alokasinya; promo bunga tidak menurunkan angka ini karena marjinnya
    //    diambil dari tarif normal pinjaman. Snapshot inilah yang dibayar.
    const siklusHak = siklusPendanaan(args.jumlah, loan);
    const sekarang = Date.now();
    const siklusId = await buatSiklusUntukAlokasi(ctx, {
      pendanaId: userId,
      pokok: args.jumlah,
      sekarang,
      imbal: siklusHak.imbalHasil,
      potongan: siklusHak.potonganAdmin,
    });
    const fndRef = referenceNumber("FND");
    await ctx.db.insert("fundings", {
      loanId: args.loanId,
      danaId: userId,
      jumlahAlokasi: args.jumlah,
      ...siklusHak,
      siklusId,
      peranSiklus: "utama",
      /** Porsi platform atas marjin, dipotong sekali per siklus. */
      potonganAdmin: siklusHak.potonganAdmin,
      status: "dialokasikan",
      nomorReferensi: fndRef,
    });

    // Tiket doorprize triwulanan: satu per kelipatan Rp1 juta penempatan dana.
    // Diberikan saat dana ditempatkan (pendanaan aktif), bukan menunggu
    // pelunasan; pemanggilan lama di jalur pelunasan tetap idempoten pada
    // referensi yang sama sehingga tiket tidak pernah berlipat.
    await beriTiketPendanaan(ctx, {
      pemilikId: userId,
      nomorReferensi: fndRef,
      jumlahAlokasi: args.jumlah,
      waktu: Date.now(),
    });

    // 5. Jurnal: dana pindah dari dompet penyedia dana ke akun pinjaman.
    await appendJournal(ctx, {
      jenis: "disbursement",
      skema: "pinjaman",
      keterangan: `Alokasi pendanaan ${fndRef} ke ${loan.nomorReferensi}`,
      aktor: userId,
      lines: [
        { akun: `pinjaman:${args.loanId}`, arah: "debit", jumlah: args.jumlah },
        { akun: akunDompetDana(userId), arah: "kredit", jumlah: args.jumlah },
      ],
    });

    // 6. Bila penuh: cairkan dana bersih + potong fee platform.
    const terkumpulSetelah = terkumpul + args.jumlah;
    if (terkumpulSetelah === loan.pokokPinjaman) {
      await selesaikanPendanaanPenuh(ctx, loan);
    }

    return { success: true, terkumpulSetelah };
  },
});

/**
 * PUTAR MODAL SIKLUS — admin menempatkan pokok siklus yang sudah kembali ke
 * pinjaman baru TANPA menambah hak pendana.
 *
 * Alurnya mengikuti alokasi biasa (dana masuk ke akun pinjaman dan pinjaman
 * dicairkan bila penuh), tetapi:
 *  - dananya berasal dari modal siklus yang sudah kembali. Dompet pendana dan
 *    `totalCair` siklus TIDAK disentuh: hak pendana tetap utuh dan terkunci
 *    sampai jatuh tempo;
 *  - jurnal putaran memakai `platform:GUARANTEE` sebagai sumber dana. Kas
 *    investor sudah berada di platform, dan akun jaminan mencatat posisi
 *    modal kerja platform yang dipakai lagi;
 *  - saat pinjaman baru lunas, pokok kembali ke `modalSiapPutar` dan seluruh
 *    Imbal Hasil pinjaman itu menjadi pendapatan platform. Baris `putar`
 *    tidak tampil sebagai portofolio baru di ruang pendana.
 */
export const putarModalSiklus = mutation({
  args: {
    siklusId: v.id("siklusPendana"),
    loanId: v.id("loans"),
    jumlah: v.number(),
  },
  handler: async (ctx, args) => {
    const { userId: adminId, user: admin } = await requireAdminSession(ctx);
    rejectUnverifiedMoneyMovement();

    if (!Number.isSafeInteger(args.jumlah) || args.jumlah <= 0) {
      throw new Error("Jumlah putaran harus rupiah bulat positif.");
    }

    const siklus = await ctx.db.get(args.siklusId);
    if (siklus === null) throw new Error("Siklus pendana tidak ditemukan.");
    if (siklus.status !== "berjalan") {
      throw new Error("Siklus ini sudah selesai, modal tidak bisa diputar lagi.");
    }
    const sekarang = Date.now();
    if (sekarang >= siklus.jatuhTempoPada) {
      throw new Error(
        "Siklus sudah jatuh tempo. Cairkan siklus, bukan memutar modalnya.",
      );
    }
    const siap = siklus.modalSiapPutar ?? 0;
    if (siap < args.jumlah) {
      throw new Error(
        `Modal siap diputar hanya ${formatRupiah(siap)}. ` +
          "Tunggu pinjaman berikutnya lunas atau kurangi jumlah putaran.",
      );
    }
    const loan = await ctx.db.get(args.loanId);
    if (loan === null) throw new Error("Pinjaman tidak ditemukan.");
    if (loan.status !== "disetujui") {
      throw new Error("Hanya pinjaman berstatus Disetujui yang dapat didanai.");
    }

    // Tenor pinjaman harus selesai sebelum siklus pendana jatuh tempo, supaya
    // modal yang diputar punya waktu kembali dan payout hari ke-30 tidak
    // bergantung pada pinjaman yang masih berjalan.
    const tenorHari =
      loan.tenorBulan !== undefined
        ? loan.tenorBulan * 30
        : (loan.tenorHari ?? 7);
    const sisaHari = sisaHariSiklus(siklus.jatuhTempoPada, sekarang);
    if (tenorHari > sisaHari) {
      throw new Error(
        `Tenor pinjaman ${tenorHari} hari melewati sisa siklus ${sisaHari} hari. ` +
          "Pilih pinjaman yang jatuh temponya lebih dulu.",
      );
    }

    const fundings = await ctx.db
      .query("fundings")
      .withIndex("by_loan", (q) => q.eq("loanId", args.loanId))
      .collect();
    const terkumpul = fundings
      .filter((f) => f.status === "dialokasikan")
      .reduce((acc, f) => acc + f.jumlahAlokasi, 0);
    const sisa = loan.pokokPinjaman - terkumpul;
    if (sisa <= 0) {
      throw new Error("Pinjaman ini sudah terpenuhi penuh.");
    }
    if (args.jumlah > sisa) {
      throw new Error(
        `Melebihi sisa kebutuhan pinjaman. Sisa: ${formatRupiah(sisa)}.`,
      );
    }

    const siklusHak = siklusPendanaan(args.jumlah, loan);
    const fndRef = referenceNumber("FND");
    await ctx.db.insert("fundings", {
      loanId: args.loanId,
      danaId: siklus.pendanaId,
      jumlahAlokasi: args.jumlah,
      ...siklusHak,
      siklusId: args.siklusId,
      peranSiklus: "putar",
      potonganAdmin: potonganPutaran(siklus.potongan, siklus.pokok, args.jumlah),
      status: "dialokasikan",
      nomorReferensi: fndRef,
    });

    // Kas investor sudah dipegang platform dan haknya terkunci sampai jatuh
    // tempo. Putaran dibukukan dari akun jaminan platform, bukan dari dompet
    // pendana, supaya saldo dan riwayat pendana tidak berubah.
    await appendJournal(ctx, {
      jenis: "disbursement",
      skema: "pinjaman",
      keterangan: `Putar modal siklus ${fndRef} ke ${loan.nomorReferensi}`,
      aktor: admin.email ?? admin.name ?? "admin",
      lines: [
        { akun: `pinjaman:${args.loanId}`, arah: "debit", jumlah: args.jumlah },
        {
          akun: "platform:GUARANTEE",
          arah: "kredit",
          jumlah: args.jumlah,
        },
      ],
    });

    await ctx.db.patch(args.siklusId, {
      modalSiapPutar: siap - args.jumlah,
      modalDikerjakan: (siklus.modalDikerjakan ?? 0) + args.jumlah,
      jumlahPutaran: (siklus.jumlahPutaran ?? 0) + 1,
    });

    const terkumpulSetelah = terkumpul + args.jumlah;
    if (terkumpulSetelah === loan.pokokPinjaman) {
      await selesaikanPendanaanPenuh(ctx, loan);
    }

    await audit(
      ctx,
      adminId,
      admin.email ?? admin.name ?? "admin",
      "putar_modal_siklus",
      args.siklusId,
      `Putar ${formatRupiah(args.jumlah)} ke ${loan.nomorReferensi}; ` +
        `sisa modal siap putar ${formatRupiah(siap - args.jumlah)}`,
    );

    return {
      success: true as const,
      nomorReferensi: fndRef,
      terkumpulSetelah,
      sisaModalSiapPutar: siap - args.jumlah,
    };
  },
});

/**
 * Pinjaman yang masih terbuka untuk putaran modal admin.
 * Hanya baris yang belum terpenuhi penuh; angka sisa dihitung live.
 */
export const pinjamanTerbukaAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminSession(ctx);
    // Panel admin hanya butuh pilihan terbaru; batasi pembacaan supaya
    // halaman tidak memindai seluruh arsip pengajuan.
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status", (q) => q.eq("status", "disetujui"))
      .order("desc")
      .take(25);

    const rows = [];
    for (const loan of loans) {
      const fundings = await ctx.db
        .query("fundings")
        .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
        .collect();
      const terkumpul = fundings
        .filter((f) => f.status === "dialokasikan")
        .reduce((acc, f) => acc + f.jumlahAlokasi, 0);
      const sisaKebutuhan = loan.pokokPinjaman - terkumpul;
      if (sisaKebutuhan <= 0) continue;
      const peminjam = await ctx.db.get(loan.userId);
      rows.push({
        _id: loan._id,
        nomorReferensi: loan.nomorReferensi,
        kodePeminjam: peminjam?.kodePeminjam ?? null,
        tujuan: loan.tujuan,
        pokokPinjaman: loan.pokokPinjaman,
        sisaKebutuhan,
        tenorHari: loan.tenorHari ?? null,
        tenorBulan: loan.tenorBulan ?? null,
        _creationTime: loan._creationTime,
      });
    }
    return rows.sort((a, b) => b._creationTime - a._creationTime);
  },
});

// =====================================================================
// Penarikan dana (withdrawal) ke rekening pribadi penyedia dana
// =====================================================================

/** Ajukan penarikan saldo dompet ke rekening bank pribadi penyedia dana. */
export const requestWithdrawal = mutation({
  args: {
    jumlah: v.number(),
    namaBank: v.string(),
    nomorRekening: v.string(),
  },
  returns: v.object({ nomorReferensi: v.string() }),
  handler: async (ctx, args) => {
    const { userId } = await requireDana(ctx);
    await requireWaOtpIfEnabled(ctx, userId);

    if (!Number.isSafeInteger(args.jumlah) || args.jumlah <= 0) {
      throw new Error("Jumlah penarikan harus rupiah bulat positif.");
    }
    const bank = args.namaBank.trim();
    const rek = args.nomorRekening.trim().replace(/\s+/g, "");
    if (bank.length < 2) {
      throw new Error("Nama bank wajib diisi (mis. BCA, Mandiri).");
    }
    if (!/^\d{6,20}$/.test(rek)) {
      throw new Error("Nomor rekening harus 6–20 digit angka.");
    }

    // Saldo dicek di sini dan divalidasi ulang saat admin memproses. Penarikan
    // yang masih mengantre ikut mengurangi `bisaDitarik`, sehingga satu rupiah
    // tidak bisa dijanjikan keluar dua kali.
    const { saldo, terkunci, tertahanPenarikan, bisaDitarik } =
      await rincianSaldoPendana(ctx, userId);
    if (args.jumlah > bisaDitarik) {
      throw new Error(
        `Saldo yang bisa ditarik ${formatRupiah(bisaDitarik)}. ` +
          `Saldo dompet ${formatRupiah(saldo)}${
            terkunci > 0
              ? `, terkunci di siklus berjalan ${formatRupiah(terkunci)}`
              : ""
          }${
            tertahanPenarikan > 0
              ? `, tertahan untuk penarikan ${formatRupiah(tertahanPenarikan)}`
              : ""
          }.`,
      );
    }

    const biaya = hitungBiayaPencairan(args.jumlah);
    const nomorReferensi = referenceNumber("WDR");
    await ctx.db.insert("withdrawals", {
      danaId: userId,
      jumlah: args.jumlah,
      namaBank: bank,
      nomorRekening: rek,
      status: "menunggu_proses",
      jalur: "manual",
      biayaPencairan: biaya.biayaPencairan,
      jumlahBersih: biaya.jumlahBersih,
      nomorReferensi,
      tenggatProses: Date.now() + TENGGAT_PROSES_MS,
    });
    return { nomorReferensi };
  },
});

/**
 * Rute penarikan otomatis. Fail-closed: tidak membuat permintaan, tidak
 * mengunci saldo, dan tidak menulis ledger sampai payout provider terpasang.
 */
export const requestWithdrawalOtomatis = mutation({
  args: {
    jumlah: v.number(),
    namaBank: v.string(),
    nomorRekening: v.string(),
  },
  handler: async (ctx) => {
    await requireDana(ctx);
    if (!JALUR_OTOMATIS_AKTIF) throw new Error(PESAN_JALUR_OTOMATIS);
    throw new Error(
      "Adapter payout otomatis belum terpasang; penarikan tidak dibuat.",
    );
  },
});

/** Batalkan permintaan penarikan yang masih menunggu diproses. */
export const cancelWithdrawal = mutation({
  args: { withdrawalId: v.id("withdrawals") },
  handler: async (ctx, args) => {
    const { userId } = await requireDana(ctx);
    const w = await ctx.db.get(args.withdrawalId);
    if (w === null || w.danaId !== userId) {
      throw new Error("Permintaan penarikan tidak ditemukan.");
    }
    if (w.status !== "menunggu_proses") {
      throw new Error("Permintaan yang sudah diproses tidak dapat dibatalkan.");
    }
    await ctx.db.patch(args.withdrawalId, { status: "ditolak", catatanAdmin: "Dibatalkan oleh penyedia dana" });
  },
});

/** Riwayat penarikan milik penyedia dana. */
export const myWithdrawals = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireDana(ctx);
    const rows = await ctx.db
      .query("withdrawals")
      .withIndex("by_dana", (q) => q.eq("danaId", userId))
      .collect();
    return rows
      .sort((a, b) => b._creationTime - a._creationTime)
      .map((w) => {
        const biayaPencairan =
          w.biayaPencairan ??
          (Number.isSafeInteger(w.jumlah) && w.jumlah > 0
            ? hitungBiayaPencairan(w.jumlah).biayaPencairan
            : 0);
        return {
          _id: w._id,
          _creationTime: w._creationTime,
          nomorReferensi: w.nomorReferensi,
          jumlah: w.jumlah,
          /** Snapshot biaya saat permintaan; baris lama memakai tarif berlaku. */
          jumlahBruto: w.jumlah,
          biayaPencairan,
          jumlahBersih: w.jumlahBersih ?? w.jumlah - biayaPencairan,
          namaBank: w.namaBank,
          nomorRekening: w.nomorRekening,
          status: w.status,
          jalur: w.jalur ?? "manual",
          referensiTransfer: w.referensiTransfer ?? null,
          diprosesPada: w.diprosesPada ?? null,
          catatanAdmin: w.catatanAdmin ?? null,
        };
      });
  },
});

/**
 * Portofolio penyedia dana: status pelunasan live dan kode peminjam pseudonim.
 * Data identitas, alamat, koordinat, serta lokasi penyimpanan jaminan tidak
 * disertakan dalam payload ini.
 */
export const myPortfolio = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireDana(ctx);
    const user = await ctx.db.get(userId);
    const namaKunci = kunciNamaPendana(user ?? {});
    const cfg = await getConfig(ctx);
    const now = Date.now();
    const result = [];
    const sudahMasuk = new Set<string>();

    /**
     * Satu bentuk baris portofolio untuk kedua sumber kepemilikan, supaya
     * baris alokasi lama dan pinjaman model baru tidak pernah berbeda tampilan.
     */
    const baris = async (
      loan: Doc<"loans">,
      meta: {
        _id: Id<"fundings"> | Id<"loans">;
        nomorReferensi: string;
        jumlahAlokasi: number;
        imbalHasil: number;
        statusAlokasi: string;
      },
    ) => {
      const peminjam = await ctx.db.get(loan.userId);
      if (peminjam?.kodePeminjam === undefined) return null;
      // Satu sumber kebenaran pelunasan: skema harian & bulanan sekaligus.
      const rep = pelunasanPinjaman(loan, now, cfg.persenDendaKeterlambatan);
      // Siklus pendana dihitung dari tanggal pendanaan, BUKAN dari tenor
      // pinjaman. Admin boleh mengubah tenor pinjaman, tetapi tanggal return
      // 30 hari yang dijanjikan ke pendana tidak boleh ikut bergeser.
      const jatuhTempoPendanaPada =
        loan.didanaiPada === undefined
          ? null
          : jatuhTempoSiklus(loan.didanaiPada);
      const sisaHariPendana =
        jatuhTempoPendanaPada === null
          ? null
          : sisaHariSiklus(jatuhTempoPendanaPada, now);
      const hariTerlambatPendana =
        sisaHariPendana === null ? 0 : Math.max(0, -sisaHariPendana);
      // Status pelunasan dari sudut pandang penyedia dana.
      const statusPelunasan: "lancar" | "berjalan" | "menunggak" =
        loan.status === "lunas"
          ? "lancar"
          : rep === null || rep.hariTerlambat <= 0
            ? "berjalan"
            : "menunggak";
      return {
        _id: meta._id,
        nomorReferensi: meta.nomorReferensi,
        loanId: loan._id,
        loanRef: loan.nomorReferensi,
        kodePeminjam: peminjam.kodePeminjam,
        statusVerifikasi: "Disetujui tim PINDAI",
        tujuan: loan.tujuan,
        pokokPinjaman: loan.pokokPinjaman,
        jumlahAlokasi: meta.jumlahAlokasi,
        // Hak pendana selalu dihitung dari pokok alokasi, bukan dari tenor atau
        // bunga pinjaman yang bisa berubah karena perpanjangan/cicil pokok.
        ...siklusPendanaan(meta.jumlahAlokasi, loan),
        tenorPendanaHari: TENOR_PENDANA_HARI,
        persenImbalPendana: PERSEN_IMBAL_PENDANA,
        statusPendanaan: labelStatusPendanaan(meta.statusAlokasi, loan.status),
        statusAlokasi: meta.statusAlokasi,
        statusPinjaman: loan.status,
        statusPelunasan,
        ...ringkasPinjaman(loan),
        pelunasan:
          rep === null
            ? null
            : {
                jatuhTempoPada: rep.jatuhTempoPada,
                sisaHari: rep.sisaHari,
                hariTerlambat: rep.hariTerlambat,
                dendaTerlambat: rep.dendaTerlambat,
                totalKewajibanPelunasan: rep.totalKewajibanPelunasan,
                totalKewajibanDenganPenalti: rep.totalKewajibanDenganPenalti,
                jatuhTempoPendanaPada,
                sisaHariPendana,
                hariTerlambatPendana,
              },
      };
    };

    // 1. Baris alokasi (model lama) — hanya yang pemiliknya MASIH akun ini.
    //    Pinjaman yang sudah dipindah ke pendana lain tidak lagi ikut terhitung.
    const fundings = await ctx.db
      .query("fundings")
      .withIndex("by_dana", (q) => q.eq("danaId", userId))
      .collect();
    for (const f of fundings.sort((a, b) => b._creationTime - a._creationTime)) {
      if (f.status !== "dialokasikan" && f.status !== "selesai") continue;
      // Baris putaran modal dikelola di balik layar; pendana tetap melihat
      // satu posisi siklus dengan hak yang sudah dijanjikan.
      if (f.peranSiklus === "putar") continue;
      const loan = await ctx.db.get(f.loanId);
      if (loan === null) continue;
      if (!pinjamanMilikPendana(loan, userId, namaKunci)) continue;
      const isi = await baris(loan, {
        _id: f._id,
        nomorReferensi: f.nomorReferensi,
        jumlahAlokasi: f.jumlahAlokasi,
        imbalHasil: f.imbalHasil,
        statusAlokasi: f.status,
      });
      if (isi === null) continue;
      sudahMasuk.add(loan._id);
      result.push(isi);
    }

    // 2. Pinjaman yang ditetapkan lewat model 1 pinjaman = 1 pendana (ruang
    //    penyedia dana) tetap tampil walau belum punya baris alokasi lama,
    //    sehingga dua sisi benar-benar terhubung.
    const kanonik = await ctx.db
      .query("loans")
      .withIndex("by_pendana", (q) => q.eq("pendanaId", userId))
      .collect();
    for (const loan of kanonik.sort(
      (a, b) => (b.didanaiPada ?? b._creationTime) - (a.didanaiPada ?? a._creationTime),
    )) {
      if (sudahMasuk.has(loan._id)) continue;
      if (loan.status !== "didanai" && loan.status !== "lunas") continue;
      const isi = await baris(loan, {
        _id: loan._id,
        nomorReferensi: loan.nomorReferensi,
        jumlahAlokasi: loan.pokokPinjaman,
        // Model 1 pinjaman = 1 pendana tidak menyimpan baris alokasi; haknya
        // dihitung dari marjin pinjaman yang sama.
        imbalHasil: siklusPendanaan(loan.pokokPinjaman, loan).imbalHasil,
        statusAlokasi: "dialokasikan",
      });
      if (isi === null) continue;
      result.push(isi);
    }

    return result;
  },
});

/**
 * Dokumen perjanjian pendanaan milik penyedia dana: satu entri per alokasi yang
 * sudah terikat pada pinjaman disetujui/didanai/lunas.
 */
export const myFundingContracts = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireDana(ctx);
    const user = await ctx.db.get(userId);
    const namaKunci = kunciNamaPendana(user ?? {});
    const result = [];
    const sudahMasuk = new Set<string>();

    /** Pinjaman yang belum berkontrak tidak pernah muncul sebagai perjanjian. */
    const belumBerkontrak = (status: string) =>
      status === "diajukan" || status === "sedang_direview" || status === "ditolak";

    const baris = async (
      loan: Doc<"loans">,
      meta: {
        _id: Id<"fundings"> | Id<"loans">;
        nomorReferensi: string;
        jumlahAlokasi: number;
        imbalHasil: number;
        statusAlokasi: string;
        createdAt: number;
      },
    ) => {
      const peminjam = await ctx.db.get(loan.userId);
      if (peminjam?.kodePeminjam === undefined) return null;
      return {
        _id: meta._id,
        nomorReferensi: meta.nomorReferensi,
        loanRef: loan.nomorReferensi,
        kodePeminjam: peminjam.kodePeminjam,
        tujuan: loan.tujuan,
        jumlahAlokasi: meta.jumlahAlokasi,
        ...siklusPendanaan(meta.jumlahAlokasi, loan),
        tenorPendanaHari: TENOR_PENDANA_HARI,
        persenImbalPendana: PERSEN_IMBAL_PENDANA,
        statusPendanaan: labelStatusPendanaan(meta.statusAlokasi, loan.status),
        statusAlokasi: meta.statusAlokasi,
        statusPinjaman: loan.status,
        ...ringkasPinjaman(loan),
        pokokPinjaman: loan.pokokPinjaman,
        createdAt: meta.createdAt,
      };
    };

    // 1. Baris alokasi (model lama) milik akun ini dan masih menjadi haknya.
    const fundings = await ctx.db
      .query("fundings")
      .withIndex("by_dana", (q) => q.eq("danaId", userId))
      .collect();
    for (const f of fundings.sort((a, b) => b._creationTime - a._creationTime)) {
      if (f.status !== "dialokasikan" && f.status !== "selesai") continue;
      // Baris putaran modal dikelola di balik layar; pendana tetap melihat
      // satu posisi siklus dengan hak yang sudah dijanjikan.
      if (f.peranSiklus === "putar") continue;
      const loan = await ctx.db.get(f.loanId);
      if (loan === null) continue;
      if (belumBerkontrak(loan.status)) continue;
      if (!pinjamanMilikPendana(loan, userId, namaKunci)) continue;
      const isi = await baris(loan, {
        _id: f._id,
        nomorReferensi: f.nomorReferensi,
        jumlahAlokasi: f.jumlahAlokasi,
        imbalHasil: f.imbalHasil,
        statusAlokasi: f.status,
        createdAt: f._creationTime,
      });
      if (isi === null) continue;
      sudahMasuk.add(loan._id);
      result.push(isi);
    }

    // 2. Pinjaman model baru (1 pinjaman = 1 pendana) tetap punya perjanjian
    //    walau belum pernah melalui alokasi dompet.
    const kanonik = await ctx.db
      .query("loans")
      .withIndex("by_pendana", (q) => q.eq("pendanaId", userId))
      .collect();
    for (const loan of kanonik) {
      if (sudahMasuk.has(loan._id)) continue;
      if (belumBerkontrak(loan.status)) continue;
      const isi = await baris(loan, {
        _id: loan._id,
        nomorReferensi: loan.nomorReferensi,
        jumlahAlokasi: loan.pokokPinjaman,
        imbalHasil: siklusPendanaan(loan.pokokPinjaman, loan).imbalHasil,
        statusAlokasi: "dialokasikan",
        createdAt: loan.didanaiPada ?? loan.diajukanPada ?? loan._creationTime,
      });
      if (isi === null) continue;
      result.push(isi);
    }

    return result.sort((a, b) => b.createdAt - a.createdAt);
  },
});

/**
 * Riwayat alokasi milik penyedia dana — mencakup pinjaman tunai DAN kredit barang,
 * agar seluruh perpindahan dana dari dompet terlihat di satu tempat.
 */
export const myFundings = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireDana(ctx);
    const rows = await ctx.db
      .query("fundings")
      .withIndex("by_dana", (q) => q.eq("danaId", userId))
      .collect();
    const result: Array<{
      _id: Id<"fundings"> | Id<"kreditFundings"> | Id<"loans">;
      _creationTime: number;
      nomorReferensi: string;
      jumlahAlokasi: number;
      imbalHasil: number;
      status: string;
      loanRef: string;
      loanStatus: string;
      jenis: "pinjaman" | "kredit";
    }> = [];
    for (const f of rows) {
      const loan = await ctx.db.get(f.loanId);
      result.push({
        _id: f._id,
        _creationTime: f._creationTime,
        nomorReferensi: f.nomorReferensi,
        jumlahAlokasi: f.jumlahAlokasi,
        imbalHasil: f.imbalHasil,
        status: f.status,
        loanRef: loan?.nomorReferensi ?? "-",
        loanStatus: loan?.status ?? "-",
        jenis: "pinjaman",
      });
    }
    const kreditRows = await ctx.db
      .query("kreditFundings")
      .withIndex("by_dana", (q) => q.eq("danaId", userId))
      .collect();
    for (const f of kreditRows) {
      const kredit = await ctx.db.get(f.kreditId);
      result.push({
        _id: f._id,
        _creationTime: f._creationTime,
        nomorReferensi: f.nomorReferensi,
        jumlahAlokasi: f.jumlahAlokasi,
        imbalHasil: f.imbalHasil,
        status: f.status,
        loanRef: kredit?.nomorReferensi ?? "-",
        loanStatus: kredit?.status ?? "-",
        jenis: "kredit",
      });
    }

    // Sumber kedua: model 1 pinjaman = 1 pendana. Tabel `fundings` bisa KOSONG
    // sementara pendana tetap punya portofolio, karena model itu tidak menulis
    // baris alokasi. Tanpa blok ini "Dana masuk" tampil kosong padahal tab
    // Portofolio berisi 12 baris — persis yang terjadi di perangkat.
    const sudahMasuk = new Set(result.map((r) => r.loanRef));
    const kanonik = await ctx.db
      .query("loans")
      .withIndex("by_pendana", (q) => q.eq("pendanaId", userId))
      .collect();
    for (const loan of kanonik) {
      if (loan.status !== "didanai" && loan.status !== "lunas") continue;
      if (sudahMasuk.has(loan.nomorReferensi)) continue;
      result.push({
        _id: loan._id,
        _creationTime: loan.didanaiPada ?? loan._creationTime,
        nomorReferensi: loan.nomorReferensi,
        jumlahAlokasi: loan.pokokPinjaman,
        imbalHasil: siklusPendanaan(loan.pokokPinjaman, loan).imbalHasil,
        // Status alokasi mengikuti pinjaman: pinjaman lunas berarti dana
        // pendana sudah selesai bekerja, bukan "Bekerja".
        status: loan.status === "lunas" ? "selesai" : "dialokasikan",
        loanRef: loan.nomorReferensi,
        loanStatus: loan.status,
        jenis: "pinjaman",
      });
    }

    return result.sort((a, b) => b._creationTime - a._creationTime);
  },
});

// =====================================================================
// Kredit Barang (Skema C) — peluang pendanaan & Alokasi Dana
// =====================================================================

/** Akun ledger merchant tujuan pembayaran barang (mis. merchant:SHOPEE). */
function akunMerchant(merchant: string): string {
  const kode = merchant
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `merchant:${kode || "MITRA"}`;
}

/**
 * Peluang pendanaan Kredit Barang: pengajuan yang sudah disetujui tim dan
 * belum terpenuhi penuh oleh penyedia dana. Sisa kebutuhan dihitung live dari
 * alokasi aktif (Zero Fake Data); identitas hanya berupa kode peminjam.
 */
export const marketplaceKredit = query({
  args: {},
  handler: async (ctx) => {
    await requireDana(ctx);
    const rows = await ctx.db
      .query("kreditBarang")
      .withIndex("by_status", (q) => q.eq("status", "disetujui"))
      .collect();

    const hasil = [];
    for (const k of rows) {
      const peminjam = await ctx.db.get(k.userId);
      if (peminjam?.kodePeminjam === undefined) continue;

      let quote;
      try {
        quote = quoteKreditBarang({
          hargaBarang: k.hargaBarang,
          dpPersen: k.dpPersen,
          tenorBulan: k.tenorBulan,
          marginPersenPerBulan: k.marginPersenPerBulan,
          tarif: k.tarifBulanan ?? null,
        });
      } catch {
        continue; // data warisan di luar rentang skema — lewati
      }
      const fundings = await ctx.db
        .query("kreditFundings")
        .withIndex("by_kredit", (q) => q.eq("kreditId", k._id))
        .collect();
      const terkumpul = fundings
        .filter((f) => f.status === "dialokasikan")
        .reduce((acc, f) => acc + f.jumlahAlokasi, 0);
      const simulasiBulanan = (
        KREDIT_TENOR_PENGAJUAN_OPTIONS as readonly number[]
      ).includes(k.tenorBulan)
        ? hitungSimulasiBulanan(quote.pokokDibiayai, k.tenorBulan, {
            tenorBiayaAdminPlatform: KREDIT_TENOR_BIAYA_ADMIN_PLATFORM,
            tarif: k.tarifBulanan ?? null,
          })
        : null;
      const jadwalPembayaran = quote.jadwal.map((c) => ({
        bulan: c.bulan,
        pokok: c.pokok,
        imbalHasil: c.margin,
        biayaLayanan: c.biayaLayanan,
        biayaAdmin: c.biayaAdmin,
        biayaPlatform: c.biayaPlatform,
        total: c.total,
        sisaPokok: c.sisaPokok,
      }));
      // Seluruh tenor membayar biaya layanan di muka.
      const biayaLayananDiMuka = quote.biayaLayanan;

      hasil.push({
        _id: k._id,
        _creationTime: k._creationTime,
        nomorReferensi: k.nomorReferensi,
        kodePeminjam: peminjam.kodePeminjam,
        statusVerifikasi: "Disetujui tim PINDAI",
        namaBarang: k.namaBarang,
        kategori: k.kategori,
        merchant: k.merchant,
        hargaBarang: quote.hargaBarang,
        dp: quote.dp,
        dpPersen: k.dpPersen,
        pokokDibiayai: quote.pokokDibiayai,
        tenorBulan: k.tenorBulan,
        marginPersenPerBulan: k.marginPersenPerBulan,
        cicilanPerBulan: quote.cicilanPerBulan,
        imbalHasilTotal: quote.marginTotal,
        persenImbalHasil: quote.persenImbalHasil,
        persenImbalHasilTahunan: quote.persenImbalHasilTahunan,
        biayaLayanan: quote.biayaLayanan,
        biayaAdmin: quote.biayaAdmin,
        biayaPlatform: quote.biayaPlatform,
        biayaAdminCicilanTotal: quote.biayaAdminCicilanTotal,
        biayaLayananDiMuka,
        biayaLayananPerBulan: simulasiBulanan?.biayaLayananPerBulan ?? 0,
        totalDibayarKonsumen: quote.totalDibayarKonsumen,
        jadwalPembayaran,
        catatanJadwal:
          simulasiBulanan === null
            ? "Biaya layanan dibayar di muka dan tidak termasuk dalam jumlah cicilan bulanan."
            : "Biaya admin 2% dari pokok (biaya platform dihapus) dipotong di muka untuk seluruh tenor 1/3/6/9/12 bulan; setiap pembayaran bulanan dikenai tambahan biaya admin 2% dari nominal cicilan.",
        terkumpul,
        sisaKebutuhan: quote.pokokDibiayai - terkumpul,
      });
    }
    return hasil.sort((a, b) => b._creationTime - a._creationTime);
  },
});

/**
 * Alokasikan Dana ke pengajuan Kredit Barang — ANTI-OVERFUNDING atomik:
 * 1. Pengajuan harus berstatus Disetujui (belum penuh).
 * 2. Sisa kebutuhan dihitung ulang DI DALAM mutation ini.
 * 3. Saldo dompet dari ledger tidak boleh kurang.
 * 4. Bila terpenuhi penuh: jurnal pencairan ke merchant mitra, bagi hak
 *    Imbal Hasil proporsional, dan status pengajuan menjadi "didanai".
 * Convex mengeksekusi mutation secara transaksional & serial sehingga dua
 * penyedia dana yang berlomba tidak dapat melebihi sisa kebutuhan.
 */
export const alokasiKreditBarang = mutation({
  args: {
    kreditId: v.id("kreditBarang"),
    jumlah: v.number(),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireDana(ctx);
    rejectUnverifiedMoneyMovement();
    validateRupiahAmount(args.jumlah, "Jumlah alokasi");
    await requireWaOtpIfEnabled(ctx, userId);

    const kredit = await ctx.db.get(args.kreditId);
    if (kredit === null) throw new Error("Pengajuan kredit barang tidak ditemukan.");
    if (kredit.status !== "disetujui") {
      throw new Error(
        "Hanya pengajuan kredit barang berstatus Disetujui yang dapat didanai.",
      );
    }

    // Pengajuan lama bisa berada di luar rentang skema saat ini — tolak dengan
    // pesan yang jelas, bukan error engine mentah.
    let quote: ReturnType<typeof quoteKreditBarang>;
    try {
      quote = quoteKreditBarang({
        hargaBarang: kredit.hargaBarang,
        dpPersen: kredit.dpPersen,
        tenorBulan: kredit.tenorBulan,
        marginPersenPerBulan: kredit.marginPersenPerBulan,
        tarif: kredit.tarifBulanan ?? null,
      });
    } catch {
      throw new Error(
        "Rincian pengajuan ini di luar rentang skema kredit saat ini — hubungi tim PINDAI.",
      );
    }

    const fundings = await ctx.db
      .query("kreditFundings")
      .withIndex("by_kredit", (q) => q.eq("kreditId", args.kreditId))
      .collect();
    // Aturan yang sama dengan pinjaman tunai: satu pengajuan kredit hanya
    // didanai satu penyedia dana, sehingga hak marjin tidak terbagi ke dua
    // pemilik dan pemilik pinjaman bisa ditentukan tanpa menebak.
    const pendanaKreditLain = fundings
      .filter((f) => f.status === "dialokasikan")
      .find((f) => f.danaId !== userId);
    if (pendanaKreditLain !== undefined) {
      const pemilik = await ctx.db.get(pendanaKreditLain.danaId);
      throw new Error(
        `Pengajuan kredit ini sudah didanai oleh ${pemilik?.name?.trim() || "penyedia dana lain"}. Satu pengajuan hanya boleh didanai satu penyedia dana.`,
      );
    }
    const terkumpul = fundings
      .filter((f) => f.status === "dialokasikan")
      .reduce((acc, f) => acc + f.jumlahAlokasi, 0);
    const sisa = quote.pokokDibiayai - terkumpul;
    if (sisa <= 0) {
      throw new Error("Pengajuan ini sudah terpenuhi penuh oleh penyedia dana lain.");
    }
    if (args.jumlah > sisa) {
      throw new Error(
        `Melebihi sisa kebutuhan. Sisa: ${formatRupiah(sisa)}. Kurangi jumlah alokasi Anda.`,
      );
    }

    const { saldo, terkunci, tertahanPenarikan, bisaDitarik } =
      await rincianSaldoPendana(ctx, userId);
    // Dana yang sudah terikat siklus 30 hari atau sudah dipesan untuk penarikan
    // tidak boleh dipakai lagi di sini: satu rupiah satu penempatan.
    if (bisaDitarik < args.jumlah) {
      throw new Error(
        `Saldo tidak cukup. Saldo bisa ditempatkan: ${formatRupiah(
          bisaDitarik,
        )}, alokasi: ${formatRupiah(args.jumlah)}${
          terkunci > 0
            ? `. Saldo dompet ${formatRupiah(saldo)}, terkunci di siklus berjalan ${formatRupiah(terkunci)}`
            : ""
        }${
          tertahanPenarikan > 0
            ? `, tertahan untuk penarikan ${formatRupiah(tertahanPenarikan)}`
            : ""
        }.`,
      );
    }

    // Hak Imbal Hasil = 47/60 dari porsi marjin yang didanai. Porsi platform
    // 13/60 tidak pernah masuk ke dompet pendana.
    const imbalHasil = bagiMargin(
      Math.floor((quote.marginTotal * args.jumlah) / quote.pokokDibiayai),
    ).pendana;
    const ref = referenceNumber("KFD");
    await ctx.db.insert("kreditFundings", {
      kreditId: args.kreditId,
      danaId: userId,
      jumlahAlokasi: args.jumlah,
      imbalHasil,
      status: "dialokasikan",
      nomorReferensi: ref,
    });

    // Jurnal: dana pindah dari dompet penyedia dana ke akun kredit barang.
    await appendJournal(ctx, {
      jenis: "disbursement",
      skema: "kredit",
      keterangan: `Alokasi pendanaan ${ref} ke ${kredit.nomorReferensi} (Kredit Barang)`,
      aktor: userId,
      lines: [
        { akun: `kredit:${args.kreditId}`, arah: "debit", jumlah: args.jumlah },
        { akun: akunDompetDana(userId), arah: "kredit", jumlah: args.jumlah },
      ],
    });

    // Bila penuh: teruskan pokok ke merchant mitra & tandai didanai.
    const terkumpulSetelah = terkumpul + args.jumlah;
    if (terkumpulSetelah === quote.pokokDibiayai) {
      await appendJournal(ctx, {
        jenis: "disbursement",
        skema: "kredit",
        keterangan: `Pencairan pokok ke ${kredit.merchant} untuk ${kredit.nomorReferensi}`,
        aktor: "platform",
        lines: [
          {
            akun: akunMerchant(kredit.merchant),
            arah: "debit",
            jumlah: quote.pokokDibiayai,
          },
          {
            akun: `kredit:${args.kreditId}`,
            arah: "kredit",
            jumlah: quote.pokokDibiayai,
          },
        ],
      });

      // Biaya layanan platform — margin platform, dibayar DI MUKA pada semua
      // tenor: kontrak warisan 12/24 layanan 3% dari pokok dibiayai; tenor
      // resmi 1/3/6 memakai biaya admin 2% dari pokok (platform dihapus).
      // Tidak ada biaya yang diamortisasi ke cicilan.
      const bayarFeeDiMuka = true;
      if (bayarFeeDiMuka) {
        await appendJournal(ctx, {
          jenis: "platform_fee",
          skema: "kredit",
          keterangan: `Biaya layanan platform ${kredit.nomorReferensi} (Kredit Barang)`,
          aktor: "platform",
          lines: [
            { akun: "platform:FEE", arah: "debit", jumlah: quote.biayaLayanan },
            {
              akun: `peminjam:${kredit.userId}`,
              arah: "kredit",
              jumlah: quote.biayaLayanan,
            },
          ],
        });
      }

      // Selaraskan hak Imbal Hasil dengan engine: Σ hak = total Imbal Hasil
      // dan alokasi terbesar menyerap pembulatan — tepat seperti yang
      // diterima setiap bulan lewat bagiCicilanKeDana.
      // PENTING: baca ulang alokasi dari DB — snapshot `fundings` di atas
      // belum memuat baris yang baru di-insert mutation ini; memakai snapshot
      // membuat Σ hak < total Imbal Hasil dan alokasi terakhir selalu gagal.
      const fundingsTerbaru = await ctx.db
        .query("kreditFundings")
        .withIndex("by_kredit", (q) => q.eq("kreditId", args.kreditId))
        .collect();
      const aktif = fundingsTerbaru
        .filter((x) => x.status === "dialokasikan")
        .sort(
          (a, b) =>
            b.jumlahAlokasi - a.jumlahAlokasi ||
            a.nomorReferensi.localeCompare(b.nomorReferensi),
        );
      const hak = hakImbalHasilPerAlokasi(
        quote.marginTotal,
        quote.pokokDibiayai,
        aktif.map((f) => f.jumlahAlokasi),
      );
      for (let i = 0; i < aktif.length; i += 1) {
        await ctx.db.patch(aktif[i]._id, { imbalHasil: hak[i] });
      }

      await ctx.db.patch(kredit._id, {
        status: "didanai",
        didanaiPada: Date.now(),
      });
    }

    return {
      success: true,
      nomorReferensi: ref,
      terkumpulSetelah,
      sisaSetelah: quote.pokokDibiayai - terkumpulSetelah,
    };
  },
});

/** Portofolio Alokasi Dana Kredit Barang milik penyedia dana. */
export const myKreditFundings = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireDana(ctx);
    const rows = await ctx.db
      .query("kreditFundings")
      .withIndex("by_dana", (q) => q.eq("danaId", userId))
      .collect();
    const hasil = [];
    for (const f of rows.sort((a, b) => b._creationTime - a._creationTime)) {
      const kredit = await ctx.db.get(f.kreditId);
      if (kredit === null) continue;
      const peminjam = await ctx.db.get(kredit.userId);
      if (peminjam?.kodePeminjam === undefined) continue;
      // Progres cicilan bulanan: jumlah pembayaran tercatat (berurutan).
      const payments = await ctx.db
        .query("kreditPayments")
        .withIndex("by_kredit", (q) => q.eq("kreditId", f.kreditId))
        .collect();
      let quote = null;
      try {
        quote = quoteKreditBarang({
          hargaBarang: kredit.hargaBarang,
          dpPersen: kredit.dpPersen,
          tenorBulan: kredit.tenorBulan,
          marginPersenPerBulan: kredit.marginPersenPerBulan,
          tarif: kredit.tarifBulanan ?? null,
        });
      } catch {
        quote = null;
      }
      const simulasiBulanan =
        quote !== null &&
        (KREDIT_TENOR_PENGAJUAN_OPTIONS as readonly number[]).includes(kredit.tenorBulan)
          ? hitungSimulasiBulanan(quote.pokokDibiayai, kredit.tenorBulan, {
              tenorBiayaAdminPlatform: KREDIT_TENOR_BIAYA_ADMIN_PLATFORM,
              tarif: kredit.tarifBulanan ?? null,
            })
          : null;
      const jadwalPembayaran =
        quote?.jadwal.map((c) => ({
          bulan: c.bulan,
          pokok: c.pokok,
          imbalHasil: c.margin,
          biayaLayanan: c.biayaLayanan,
          biayaAdmin: c.biayaAdmin,
          biayaPlatform: c.biayaPlatform,
          total: c.total,
          sisaPokok: c.sisaPokok,
        })) ?? [];

      hasil.push({
        _id: f._id,
        _creationTime: f._creationTime,
        nomorReferensi: f.nomorReferensi,
        kreditRef: kredit.nomorReferensi,
        kodePeminjam: peminjam.kodePeminjam,
        statusPersetujuanTim: statusPersetujuanTim(kredit.status),
        namaBarang: kredit.namaBarang,
        kategori: kredit.kategori,
        merchant: kredit.merchant,
        statusKredit: kredit.status,
        statusAlokasi: f.status,
        jumlahAlokasi: f.jumlahAlokasi,
        imbalHasil: f.imbalHasil,
        totalDiterima: f.jumlahAlokasi + f.imbalHasil,
        dibayarBulan: payments.length,
        tenorBulan: kredit.tenorBulan,
        marginPersenPerBulan: kredit.marginPersenPerBulan,
        pokokDibiayai: quote?.pokokDibiayai ?? null,
        cicilanPerBulan: quote?.cicilanPerBulan ?? null,
        persenImbalHasil: quote?.persenImbalHasil ?? null,
        biayaLayanan: quote?.biayaLayanan ?? null,
        biayaAdmin: quote?.biayaAdmin ?? 0,
        biayaPlatform: quote?.biayaPlatform ?? 0,
        biayaAdminCicilanTotal: quote?.biayaAdminCicilanTotal ?? 0,
        biayaLayananDiMuka: simulasiBulanan === null ? quote?.biayaLayanan ?? null : 0,
        biayaLayananPerBulan: simulasiBulanan?.biayaLayananPerBulan ?? 0,
        totalDibayarKonsumen: quote?.totalDibayarKonsumen ?? null,
        jadwalPembayaran,
      });
    }
    return hasil;
  },
});
