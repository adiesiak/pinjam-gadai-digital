/**
 * ===========================================================================
 * PENYALURAN DANA — tautan alokasi pendana ke pinjaman/gadai/kredit/akad
 * ===========================================================================
 *
 * Catatan penyaluran, bukan perpindahan uang. Uang pendana sudah masuk dompet
 * dan terkunci di setoran; pinjaman punya alur pencairannya sendiri. Modul ini:
 *
 *  1. Membantu admin memilih alokasi (setoran terverifikasi yang belum habis
 *     disalurkan) dan target SEJENIS (Pribadi → pinjaman harian; Konvensional →
 *     pinjaman bulanan / gadai / kredit barang; Syariah → akad syariah).
 *  2. Mencatat penyaluran beserta snapshot target (nomor, nama, tenor, status)
 *     supaya pendana dapat melihat data pinjaman yang didanainya.
 *  3. Untuk setoran bermode `ikuti_pinjaman`, momen penyaluran inilah yang
 *     menetapkan tenor, tarif, dan jatuh tempo mengikuti tenor pinjaman target.
 *     Setoran itu wajib disalurkan penuh ke satu target (bukan dipecah) agar
 *     tenor tunggal tidak ambigu.
 *
 * Uang tidak berpindah di sini; tidak ada jurnal ledger. Semua aksi tercatat
 * di Audit Trail.
 */
import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";

import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireAdminSession, requireBukanPratinjau } from "./adminAuthz";
import { audit } from "./system";
import { formatRupiah } from "../lib/money";
import {
  HARI_PER_SIKLUS_DEPOSITO,
  LABEL_JENIS_PENEMPATAN,
  SEHARI_MS,
  TENOR_PENEMPATAN,
  marginPenempatanPersen,
  tarifPendanaPersen,
  tenorPenempatanSah,
  type TenorPenempatan,
} from "../lib/aturanPenempatan";

/** Tanggal jatuh tempo = mulai + tenor x 30 hari (rumus sama dengan mesin deposito). */
function tanggalJatuhTempoDeposit(mulai: number, tenorBulan: number): number {
  return mulai + tenorBulan * HARI_PER_SIKLUS_DEPOSITO * SEHARI_MS;
}

/** Validasi tanggal mulai (tidak di masa depan, tidak sebelum 2020). */
function pesanHariAlokasiTidakValid(
  nilai: number,
  sekarang: number,
): string | null {
  if (!Number.isSafeInteger(nilai) || nilai <= 0) {
    return "Tanggal mulai berjalan tidak valid.";
  }
  if (nilai > sekarang + 5 * 60_000) {
    return "Tanggal mulai berjalan tidak boleh melewati hari ini.";
  }
  if (nilai < Date.UTC(2019, 11, 31, 17, 0, 0)) {
    return "Tanggal mulai berjalan terlalu jauh di masa lalu.";
  }
  return null;
}

/** Minimal satu catatan penyaluran. */
export const MIN_PENYALURAN = 100_000;

const targetJenisValidator = v.union(
  v.literal("pinjaman"),
  v.literal("gadai"),
  v.literal("kredit"),
  v.literal("syariah"),
);
type TargetJenis = "pinjaman" | "gadai" | "kredit" | "syariah";

const jenisValidator = v.union(
  v.literal("pribadi"),
  v.literal("konvensional"),
  v.literal("syariah"),
);
type Jenis = "pribadi" | "konvensional" | "syariah";

type TargetInfo = {
  targetJenis: TargetJenis;
  targetId: string;
  jenisPenempatan: Jenis;
  referensi: string;
  nama: string;
  /** Tenor target dalam bulan; null bila tidak dapat diikuti (mis. harian). */
  tenorBulan: number | null;
  status: string;
  pokok: number;
  bisaIkuti: boolean;
};

function statusTargetBoleh(targetJenis: TargetJenis, status: string): boolean {
  if (targetJenis === "pinjaman") return status === "disetujui" || status === "didanai";
  if (targetJenis === "gadai") return status === "disetujui" || status === "aktif";
  if (targetJenis === "kredit") return status === "disetujui" || status === "didanai";
  return status === "aktif";
}

/** Ambil detail satu target penyaluran (pinjaman/gadai/kredit/akad syariah). */
async function ambilTarget(
  ctx: QueryCtx | MutationCtx,
  targetJenis: TargetJenis,
  targetId: string,
): Promise<TargetInfo | null> {
  if (targetJenis === "pinjaman") {
    const loan = await ctx.db.get(targetId as Id<"loans">);
    if (loan === null) return null;
    // `loans.tenorBulan` hanya terisi pada skema bulanan; kosong = skema harian.
    const bulanan = loan.tenorBulan !== undefined;
    const tenorBulan = bulanan ? (loan.tenorBulan ?? null) : null;
    return {
      targetJenis,
      targetId,
      jenisPenempatan: bulanan ? "konvensional" : "pribadi",
      referensi: loan.nomorReferensi,
      nama: loan.tujuan?.trim() || `Pinjaman ${loan.nomorReferensi}`,
      tenorBulan,
      status: loan.status,
      pokok: loan.pokokPinjaman,
      bisaIkuti: tenorBulan !== null && tenorPenempatanSah(tenorBulan),
    };
  }
  if (targetJenis === "gadai") {
    const pawn = await ctx.db.get(targetId as Id<"pawns">);
    if (pawn === null) return null;
    return {
      targetJenis,
      targetId,
      jenisPenempatan: "konvensional",
      referensi: pawn.nomorReferensi,
      nama: pawn.deskripsiBarang?.trim() || `Gadai ${pawn.nomorReferensi}`,
      tenorBulan: 1,
      status: pawn.status,
      pokok: pawn.pokokGadai ?? pawn.sisaPokok ?? 0,
      bisaIkuti: true,
    };
  }
  if (targetJenis === "kredit") {
    const kredit = await ctx.db.get(targetId as Id<"kreditBarang">);
    if (kredit === null) return null;
    const dp = Math.floor((kredit.hargaBarang * kredit.dpPersen) / 100);
    const tenorBulan = kredit.tenorBulan;
    return {
      targetJenis,
      targetId,
      jenisPenempatan: "konvensional",
      referensi: kredit.nomorReferensi,
      nama: kredit.namaBarang?.trim() || `Kredit ${kredit.nomorReferensi}`,
      tenorBulan,
      status: kredit.status,
      pokok: Math.max(0, kredit.hargaBarang - dp),
      bisaIkuti: tenorPenempatanSah(tenorBulan),
    };
  }
  const akad = await ctx.db.get(targetId as Id<"akadSyariah">);
  if (akad === null) return null;
  const tenorBulan =
    akad.tenorHari % 30 === 0 ? Math.round(akad.tenorHari / 30) : null;
  return {
    targetJenis,
    targetId,
    jenisPenempatan: "syariah",
    referensi: akad.nomorReferensi,
    nama: `${akad.jenis === "murabahah" ? "Murabahah" : akad.jenis === "rahn" ? "Rahn" : "Qardh"} · ${akad.peminjamNama}`,
    tenorBulan,
    status: akad.status,
    pokok: akad.pokok,
    bisaIkuti: tenorBulan !== null && tenorPenempatanSah(tenorBulan),
  };
}

function kolomIdTarget(
  targetJenis: TargetJenis,
  targetId: string,
):
  | { loanId: Id<"loans"> }
  | { pawnId: Id<"pawns"> }
  | { kreditId: Id<"kreditBarang"> }
  | { akadId: Id<"akadSyariah"> } {
  if (targetJenis === "pinjaman") return { loanId: targetId as Id<"loans"> };
  if (targetJenis === "gadai") return { pawnId: targetId as Id<"pawns"> };
  if (targetJenis === "kredit") return { kreditId: targetId as Id<"kreditBarang"> };
  return { akadId: targetId as Id<"akadSyariah"> };
}

type KandidatDeposit = {
  _id: Id<"deposits">;
  nomorReferensi: string;
  nomorKontrak: string | null;
  pendanaNama: string;
  pendanaEmail: string | null;
  jenisPenempatan: Jenis;
  jumlah: number;
  terpakai: number;
  sisa: number;
  tenorBulan: number | null;
  modeTenor: "tetap" | "ikuti_pinjaman";
  menungguPenyaluran: boolean;
  caraCairKeuntungan: "bulanan" | "akhir";
  tanggalAlokasi: number | null;
};

/**
 * Kandidat penyaluran untuk satu jenis penempatan: daftar alokasi yang masih
 * punya sisa dan daftar target sejenis yang masih terbuka.
 */
export const kandidatPenyaluran = query({
  args: { jenisPenempatan: jenisValidator },
  handler: async (ctx, args) => {
    await requireAdminSession(ctx);
    const jenis = args.jenisPenempatan as Jenis;

    const semuaPenyaluran = await ctx.db.query("penyaluranDana").collect();
    const terpakaiDeposit = new Map<string, number>();
    const terpakaiTarget = new Map<string, number>();
    for (const p of semuaPenyaluran) {
      terpakaiDeposit.set(
        p.depositId,
        (terpakaiDeposit.get(p.depositId) ?? 0) + p.jumlah,
      );
      const kunci = `${p.targetJenis}|${p.targetId}`;
      terpakaiTarget.set(kunci, (terpakaiTarget.get(kunci) ?? 0) + p.jumlah);
    }

    const semuaDeposit = await ctx.db
      .query("deposits")
      .withIndex("by_status", (q) => q.eq("status", "terverifikasi"))
      .collect();
    const deposit: KandidatDeposit[] = [];
    for (const d of semuaDeposit) {
      if (d.dikreditkanPada === undefined) continue;
      if ((d.jenisPenempatan ?? "pribadi") !== jenis) continue;
      const terpakai = terpakaiDeposit.get(d._id) ?? 0;
      const sisa = Math.max(0, d.jumlah - terpakai);
      if (sisa <= 0) continue;
      const menungguPenyaluran =
        d.modeTenor === "ikuti_pinjaman" && d.tenorBulan === undefined;
      // Setoran ikuti pinjaman wajib disalurkan penuh ke satu target.
      if (menungguPenyaluran && terpakai > 0) continue;
      const pendana = await ctx.db.get(d.danaId);
      deposit.push({
        _id: d._id,
        nomorReferensi: d.nomorReferensi,
        nomorKontrak: d.nomorKontrak ?? null,
        pendanaNama: (pendana?.name ?? pendana?.email ?? "Pendana").trim(),
        pendanaEmail: pendana?.email ?? null,
        jenisPenempatan: jenis,
        jumlah: d.jumlah,
        terpakai,
        sisa,
        tenorBulan: d.tenorBulan ?? null,
        modeTenor: d.modeTenor ?? "tetap",
        menungguPenyaluran,
        caraCairKeuntungan: d.caraCairKeuntungan ?? "akhir",
        tanggalAlokasi: d.tanggalAlokasi ?? null,
      });
      if (deposit.length >= 100) break;
    }

    const target: TargetInfo[] = [];
    const tambahTarget = (t: TargetInfo | null) => {
      if (t === null) return;
      if (t.jenisPenempatan !== jenis) return;
      if (!statusTargetBoleh(t.targetJenis, t.status)) return;
      const terpakai = terpakaiTarget.get(`${t.targetJenis}|${t.targetId}`) ?? 0;
      if (t.pokok - terpakai <= 0) return;
      target.push(t);
    };
    if (jenis === "pribadi" || jenis === "konvensional") {
      for (const status of ["disetujui", "didanai"] as const) {
        const loans = await ctx.db
          .query("loans")
          .withIndex("by_status", (q) => q.eq("status", status))
          .collect();
        for (const loan of loans) {
          tambahTarget(await ambilTarget(ctx, "pinjaman", loan._id));
        }
      }
    }
    if (jenis === "konvensional") {
      for (const status of ["disetujui", "aktif"] as const) {
        const pawns = await ctx.db
          .query("pawns")
          .withIndex("by_status", (q) => q.eq("status", status))
          .collect();
        for (const pawn of pawns) {
          tambahTarget(await ambilTarget(ctx, "gadai", pawn._id));
        }
      }
      for (const status of ["disetujui", "didanai"] as const) {
        const kredit = await ctx.db
          .query("kreditBarang")
          .withIndex("by_status", (q) => q.eq("status", status))
          .collect();
        for (const k of kredit) {
          tambahTarget(await ambilTarget(ctx, "kredit", k._id));
        }
      }
    }
    if (jenis === "syariah") {
      const akad = await ctx.db
        .query("akadSyariah")
        .withIndex("by_status", (q) => q.eq("status", "aktif"))
        .collect();
      for (const a of akad) {
        tambahTarget(await ambilTarget(ctx, "syariah", a._id));
      }
    }

    return {
      jenisPenempatan: jenis,
      deposit: deposit.slice(0, 100),
      target: target.slice(0, 150).map((t) => {
        const kunci = `${t.targetJenis}|${t.targetId}`;
        const terpakai = terpakaiTarget.get(kunci) ?? 0;
        return {
          ...t,
          terpakai,
          sisa: Math.max(0, t.pokok - terpakai),
        };
      }),
    };
  },
});

/** Catat penyaluran satu alokasi ke satu target sejenis. */
export const catatPenyaluran = mutation({
  args: {
    depositId: v.id("deposits"),
    targetJenis: targetJenisValidator,
    targetId: v.string(),
    jumlah: v.number(),
    /** Mulai berjalan untuk mode ikuti pinjaman (hari ini / tanggal lampau wajar). */
    tanggalMulai: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { userId: adminId, user: admin } = await requireAdminSession(ctx);
    await requireBukanPratinjau(ctx);
    const deposit = await ctx.db.get(args.depositId);
    if (deposit === null) throw new Error("Alokasi setoran tidak ditemukan.");
    if (deposit.status !== "terverifikasi" || deposit.dikreditkanPada === undefined) {
      throw new Error("Hanya setoran terverifikasi yang dapat disalurkan.");
    }
    if (
      !Number.isSafeInteger(args.jumlah) ||
      args.jumlah < MIN_PENYALURAN
    ) {
      throw new Error(
        `Minimal penyaluran ${formatRupiah(MIN_PENYALURAN)} dan harus rupiah bulat.`,
      );
    }
    const jenis = (deposit.jenisPenempatan ?? "pribadi") as Jenis;
    const target = await ambilTarget(ctx, args.targetJenis, args.targetId);
    if (target === null) throw new Error("Target penyaluran tidak ditemukan.");
    if (target.jenisPenempatan !== jenis) {
      throw new Error(
        `Penyaluran tidak sejenis: penempatan ${LABEL_JENIS_PENEMPATAN[jenis]} tidak dapat disalurkan ke ${LABEL_JENIS_PENEMPATAN[target.jenisPenempatan]}.`,
      );
    }
    if (!statusTargetBoleh(target.targetJenis, target.status)) {
      throw new Error(
        `Target berstatus "${target.status}" tidak dapat disalurkan.`,
      );
    }

    const semua = await ctx.db.query("penyaluranDana").collect();
    const terpakaiDeposit = semua
      .filter((p) => p.depositId === deposit._id)
      .reduce((n, p) => n + p.jumlah, 0);
    const sisaDeposit = Math.max(0, deposit.jumlah - terpakaiDeposit);
    if (args.jumlah > sisaDeposit) {
      throw new Error(
        `Melebihi sisa alokasi. Sisa yang belum disalurkan ${formatRupiah(sisaDeposit)}.`,
      );
    }
    const terpakaiTarget = semua
      .filter(
        (p) => p.targetJenis === args.targetJenis && p.targetId === args.targetId,
      )
      .reduce((n, p) => n + p.jumlah, 0);
    const sisaTarget = Math.max(0, target.pokok - terpakaiTarget);
    if (args.jumlah > sisaTarget) {
      throw new Error(
        `Melebihi sisa pokok target. Sisa yang dapat disalurkan ${formatRupiah(sisaTarget)}.`,
      );
    }

    const sekarang = Date.now();
    const ikutiBelum =
      deposit.modeTenor === "ikuti_pinjaman" && deposit.tenorBulan === undefined;
    if (ikutiBelum) {
      if (terpakaiDeposit > 0) {
        throw new Error("Alokasi mode ikuti pinjaman sudah pernah disalurkan.");
      }
      if (args.jumlah !== deposit.jumlah) {
        throw new Error(
          `Mode ikuti pinjaman mensyaratkan seluruh alokasi (${formatRupiah(deposit.jumlah)}) disalurkan ke satu pinjaman.`,
        );
      }
      if (
        target.tenorBulan === null ||
        !tenorPenempatanSah(target.tenorBulan)
      ) {
        throw new Error(
          "Tenor pinjaman target tidak dapat diikuti. Pilih target dengan tenor 1/3/6/9/12 bulan, atau gunakan setoran dengan tenor tetap.",
        );
      }
      const tenor = target.tenorBulan as TenorPenempatan;
      const mulai = args.tanggalMulai ?? sekarang;
      const pesan = pesanHariAlokasiTidakValid(mulai, sekarang);
      if (pesan !== null) throw new Error(pesan);
      const tarif = tarifPendanaPersen(
        jenis,
        tenor,
        deposit.caraCairKeuntungan ?? "akhir",
      );
      const marjin = marginPenempatanPersen(jenis, tenor);
      await ctx.db.patch(deposit._id, {
        tenorBulan: tenor,
        tarifPersenPerSiklus: tarif,
        ...(marjin !== null ? { marginPersenPerSiklus: marjin } : {}),
        tanggalAlokasi: mulai,
        jatuhTempo: tanggalJatuhTempoDeposit(mulai, tenor),
      });
    } else if (
      target.tenorBulan !== null &&
      deposit.tenorBulan !== undefined &&
      target.tenorBulan !== deposit.tenorBulan
    ) {
      throw new Error(
        `Tenor penempatan ${deposit.tenorBulan} bulan tidak sama dengan tenor pinjaman ${target.tenorBulan} bulan. Pilih pinjaman dengan tenor yang sama (atau gunakan mode ikuti tenor pinjaman).`,
      );
    }

    const penyaluranId = await ctx.db.insert("penyaluranDana", {
      depositId: deposit._id,
      pendanaId: deposit.danaId,
      jenisPenempatan: jenis,
      jumlah: args.jumlah,
      targetJenis: args.targetJenis,
      targetId: args.targetId,
      ...kolomIdTarget(args.targetJenis, args.targetId),
      targetReferensi: target.referensi,
      targetNama: target.nama,
      ...(target.tenorBulan !== null
        ? { targetTenorBulan: target.tenorBulan }
        : {}),
      targetStatus: target.status,
      dicatatPada: sekarang,
      dicatatOleh: adminId,
    });

    await audit(
      ctx,
      adminId,
      admin.email ?? admin.name ?? "admin",
      "penyaluran_dana_dicatat",
      deposit.nomorReferensi,
      `${formatRupiah(args.jumlah)} disalurkan ke ${target.targetJenis} ${target.referensi}` +
        (ikutiBelum
          ? `; tenor mengikuti pinjaman ${target.tenorBulan} bulan, tarif & jadwal dimulai ${new Date(sekarang).toISOString().slice(0, 10)}.`
          : "."),
    );

    return {
      ok: true as const,
      penyaluranId,
      tenorBulan: ikutiBelum
        ? (target.tenorBulan as TenorPenempatan)
        : (deposit.tenorBulan ?? null),
    };
  },
});

/** Daftar penyaluran terbaru untuk panel admin. */
export const daftarPenyaluran = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminSession(ctx);
    const rows = await ctx.db.query("penyaluranDana").collect();
    const urut = rows
      .sort((a, b) => b._creationTime - a._creationTime)
      .slice(0, 200);
    const hasil = [];
    for (const p of urut) {
      const pendana = await ctx.db.get(p.pendanaId);
      const deposit = await ctx.db.get(p.depositId);
      hasil.push({
        _id: p._id,
        pendanaNama: (pendana?.name ?? pendana?.email ?? "Pendana").trim(),
        pendanaEmail: pendana?.email ?? null,
        depositNomorReferensi: deposit?.nomorReferensi ?? null,
        depositNomorKontrak: deposit?.nomorKontrak ?? null,
        jenisPenempatan: p.jenisPenempatan,
        jumlah: p.jumlah,
        targetJenis: p.targetJenis,
        targetReferensi: p.targetReferensi,
        targetNama: p.targetNama,
        targetTenorBulan: p.targetTenorBulan ?? null,
        targetStatus: p.targetStatus,
        dicatatPada: p.dicatatPada,
      });
    }
    return hasil;
  },
});

/** Penyaluran milik pendana yang sedang masuk (untuk tampilan pinjaman didanai). */
export const penyaluranSaya = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return [];
    const rows = await ctx.db
      .query("penyaluranDana")
      .withIndex("by_pendana", (q) => q.eq("pendanaId", userId))
      .collect();
    const urut = rows.sort((a, b) => b._creationTime - a._creationTime).slice(0, 100);
    const hasil = [];
    for (const p of urut) {
      const deposit = await ctx.db.get(p.depositId);
      hasil.push({
        _id: p._id,
        depositId: p.depositId,
        depositNomorReferensi: deposit?.nomorReferensi ?? null,
        depositNomorKontrak: deposit?.nomorKontrak ?? null,
        jenisPenempatan: p.jenisPenempatan,
        jumlah: p.jumlah,
        targetJenis: p.targetJenis,
        targetReferensi: p.targetReferensi,
        targetNama: p.targetNama,
        targetTenorBulan: p.targetTenorBulan ?? null,
        targetStatus: p.targetStatus,
        dicatatPada: p.dicatatPada,
      });
    }
    return hasil;
  },
});

/** Ekspor daftar tenor yang dapat diikuti agar UI & tes memakai sumber sama. */
export const TENOR_IKUTI = TENOR_PENEMPATAN;
