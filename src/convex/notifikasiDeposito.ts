import { v } from "convex/values";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { formatRupiah } from "../lib/money";
import { namaHurufBesar } from "../lib/nama";
import { normalisasiNomorWa } from "../lib/otpWa";
import { formatTanggalWIB } from "../lib/waktu";
import {
  jatuhTempoDeposit,
  keuntunganPenuh,
  keuntunganSeharusnya,
  mulaiBerjalan,
  tarifTersimpan,
} from "./depositoMesin";
import { apiKeyGatewayWa, kirimViaGateway, type WaSettings } from "./whatsapp";

/**
 * KABAR WHATSAPP DEPOSITO PENDANA
 *
 * Tiga peristiwa yang dikabarkan ke pemilik akun pendana:
 *  - `dikreditkan`    : setoran ber-tenor sudah masuk dompet dan mulai berjalan;
 *  - `imbal_dibayar`  : satu pembayaran imbal hasil masuk ke dompet;
 *  - `jatuh_tempo`    : tenor selesai dan pokok sudah dilepas dari penguncian.
 *
 * Aturan yang dijaga:
 *  - penerima HANYA nomor milik akun `danaId` itu sendiri (KYC, Data Diri, lalu
 *    nomor akun). Nomor tidak pernah diambil dari peminjam atau argumen klien;
 *  - pesan tidak memuat rekening, NIK, atau data pribadi lain;
 *  - satu peristiwa satu kunci (`waLogs.kunci`): klaim ditulis SEBELUM gateway
 *    dipanggil, jadi hook yang terpanggil ganda tidak mengirim dua kali;
 *  - kanal mati (sakelar global atau preferensi pendana) berhenti lebih dulu
 *    tanpa meninggalkan log/klaim, sehingga tidak menghalangi pengiriman sah
 *    berikutnya;
 *  - kegagalan gateway dicatat apa adanya dan tidak pernah dilempar ke hook.
 */

export type PeristiwaNotifikasiDeposito =
  | "dikreditkan"
  | "imbal_dibayar"
  | "jatuh_tempo";

/** Ringkasan deposit yang sudah dihitung mesin deposito. */
export type DataDepositoNotifikasi = {
  nomorReferensi: string;
  jumlah: number;
  /**
   * `undefined` berarti setoran lama tanpa tenor (bukan deposito). `_dataNotifikasi`
   * tetap mengembalikannya agar handler dapat membedakan "tidak ada" dari
   * "bukan deposito"; pemanggil pesan tidak boleh menerima nilai ini.
   */
  tenorBulan: number | undefined;
  tarifPersenPerSiklus: number;
  caraCairKeuntungan: "bulanan" | "akhir";
  mulaiPada: number;
  jatuhTempo: number;
  keuntunganPenuh: number;
  keuntunganDibayarkan: number;
  keuntunganSeharusnya: number;
};

/** Data lengkap yang dibaca action sebelum menyusun pesan. */
export type DataNotifikasiDeposito = {
  deposit: DataDepositoNotifikasi;
  danaId: Id<"users">;
  nama: string;
  /**
   * Nomor mentah hasil urutan KYC -> Data Diri -> akun. Action yang
   * menormalkannya lewat `normalisasiNomorWa` supaya angka bisa dipakai ulang
   * oleh pemanggil lain tanpa normalisasi ganda.
   */
  nomorWhatsApp: string | null;
};

/** Bagian data yang dibutuhkan penyusun pesan murni. */
export type DataPesanNotifikasiDeposito = {
  nama: string;
  deposit: DataDepositoNotifikasi;
};

/**
 * Status hasil action. `duplikat` berarti kunci peristiwa sudah pernah
 * ditangani (klaim ditolak), sehingga tidak ada pesan/gateway baru.
 */
export type StatusNotifikasiDeposito =
  | "bukan_deposito"
  | "kanal_nonaktif"
  | "tanpa_nomor"
  | "duplikat"
  | "dinonaktifkan"
  | "gagal"
  | "terkirim";

const JENIS_LOG: Record<PeristiwaNotifikasiDeposito, string> = {
  dikreditkan: "deposito_dikreditkan",
  imbal_dibayar: "deposito_imbal_dibayar",
  jatuh_tempo: "deposito_jatuh_tempo",
};

/**
 * Kunci idempotensi satu peristiwa.
 *
 * `imbal_dibayar` memakai total kumulatif `keuntunganDibayarkan` SETELAH
 * pembayaran, sehingga tiap pembayaran punya kunci sendiri sementara percobaan
 * ulang untuk pembayaran yang sama tetap tertahan.
 */
function kunciNotifikasi(
  peristiwa: PeristiwaNotifikasiDeposito,
  deposit: DataDepositoNotifikasi,
): string {
  if (peristiwa === "imbal_dibayar") {
    return `imbal:${deposit.keuntunganDibayarkan}`;
  }
  // "dikreditkan" dan "jatuh_tempo" sudah menjadi kuncinya masing-masing.
  return peristiwa;
}

/** Persen gaya Indonesia: `24%`, `23,5%`, tanpa ketergantungan locale. */
function formatTarifPersen(nilai: number): string {
  const teks = Number.isInteger(nilai)
    ? String(nilai)
    : String(Math.round(nilai * 100) / 100).replace(".", ",");
  return `${teks}%`;
}

/**
 * Pesan WhatsApp untuk satu peristiwa deposito. Murni (tanpa Convex/DOM) agar
 * isi pesan bisa diuji tanpa memanggil gateway.
 *
 * Tidak pernah memuat rekening, NIK, atau nomor tujuan; identitas pengirim
 * selalu "PINDAI" dan nama pendana ditulis dengan bentuk kanonik (HURUF BESAR).
 */
export function susunPesanNotifikasiDeposito(
  peristiwa: PeristiwaNotifikasiDeposito,
  data: DataPesanNotifikasiDeposito,
  jumlah?: number,
): string {
  const d = data.deposit;
  const namaMentah = namaHurufBesar(data.nama);
  const nama = namaMentah === "" ? "PENDANA" : namaMentah;
  const tenor = d.tenorBulan ?? 1;

  if (peristiwa === "dikreditkan") {
    const caraCair =
      d.caraCairKeuntungan === "bulanan"
        ? "setiap siklus 30 hari"
        : "sekaligus saat jatuh tempo";
    return [
      "PINDAI - informasi deposito",
      "",
      `Halo ${nama}, setoran ${d.nomorReferensi} sebesar ${formatRupiah(d.jumlah)} sudah dikreditkan ke dompet Anda.`,
      `Tenor ${tenor} bulan, mulai ${formatTanggalWIB(d.mulaiPada)}, jatuh tempo ${formatTanggalWIB(d.jatuhTempo)}.`,
      `Imbal ${formatRupiah(d.keuntunganPenuh)} (${formatTarifPersen(d.tarifPersenPerSiklus)} per siklus).`,
      `Cara cair: ${caraCair}.`,
    ].join("\n");
  }

  if (peristiwa === "imbal_dibayar") {
    const dibayarkan = d.keuntunganDibayarkan;
    const sisa = Math.max(0, d.keuntunganPenuh - dibayarkan);
    // `jumlah` adalah nominal yang BARU dibayar. Bila hook tidak mengirimnya,
    // kalimat tetap jujur dengan menyebut total kumulatif saja.
    const nominalBaru =
      jumlah !== undefined && Number.isInteger(jumlah) && jumlah > 0
        ? ` ${formatRupiah(jumlah)}`
        : "";
    return [
      "PINDAI - informasi deposito",
      "",
      `Halo ${nama}, imbal${nominalBaru} untuk deposito ${d.nomorReferensi} sudah dibayarkan ke dompet Anda.`,
      `Total dibayar ${formatRupiah(dibayarkan)} dari ${formatRupiah(d.keuntunganPenuh)}; sisa ${formatRupiah(sisa)} (tenor ${tenor} bulan).`,
    ].join("\n");
  }

  return [
    "PINDAI - informasi deposito",
    "",
    `Halo ${nama}, deposito ${d.nomorReferensi} sebesar ${formatRupiah(d.jumlah)} sudah jatuh tempo.`,
    `Tenor ${tenor} bulan selesai; pokok dilepas dan dapat ditarik dari saldo dompet Anda.`,
    `Total imbal dibayar ${formatRupiah(d.keuntunganDibayarkan)}.`,
  ].join("\n");
}

/**
 * Data satu deposit ber-tenor + pemilik akun + nomor tujuannya.
 *
 * Mengembalikan `null` bila deposit tidak ada. Setoran tanpa tenor tetap
 * dikembalikan dengan `tenorBulan: undefined` supaya handler bisa membedakan
 * "deposit hilang" dari "bukan deposito"; keduanya berakhir `bukan_deposito`.
 */
export const _dataNotifikasi = internalQuery({
  args: { depositId: v.id("deposits") },
  handler: async (
    ctx,
    { depositId },
  ): Promise<DataNotifikasiDeposito | null> => {
    const deposit = await ctx.db.get(depositId);
    if (deposit === null) return null;

    const dana = await ctx.db.get(deposit.danaId);
    const kyc = await ctx.db
      .query("kycProfil")
      .withIndex("by_user", (q) => q.eq("userId", deposit.danaId))
      .first();
    const profil = await ctx.db
      .query("nasabahProfil")
      .withIndex("by_user", (q) => q.eq("userId", deposit.danaId))
      .first();
    const sekarang = Date.now();
    const namaMentah = dana?.name ?? "";

    return {
      deposit: {
        nomorReferensi: deposit.nomorReferensi,
        jumlah: deposit.jumlah,
        tenorBulan: deposit.tenorBulan,
        tarifPersenPerSiklus: tarifTersimpan(deposit),
        caraCairKeuntungan: deposit.caraCairKeuntungan ?? "akhir",
        mulaiPada: mulaiBerjalan(deposit),
        jatuhTempo: jatuhTempoDeposit(deposit),
        keuntunganPenuh: keuntunganPenuh(deposit),
        keuntunganDibayarkan: deposit.keuntunganDibayarkan ?? 0,
        keuntunganSeharusnya: keuntunganSeharusnya(deposit, sekarang),
      },
      danaId: deposit.danaId,
      nama: namaMentah.trim() === "" ? "Pendana" : namaMentah,
      // Pola `dataNasabah`: KYC lebih dulu, lalu Data Diri, lalu nomor akun.
      nomorWhatsApp:
        kyc?.nomorWhatsApp ?? profil?.nomorWhatsApp ?? dana?.nomorWhatsApp ?? null,
    };
  },
});

/**
 * Klaim atomik satu peristiwa deposit.
 *
 * Baris log `mengirim` ditulis SEBELUM gateway dipanggil. Pemeriksaan kunci
 * dan penulisan berada di satu mutation, jadi dua action yang berjalan
 * bersamaan tidak bisa sama-sama mendapat `klaim: true`.
 *
 * Mengembalikan `{ klaim: false }` bila kunci sudah ada; tidak ada log baru
 * yang ditulis pada kasus itu.
 */
export const _klaimNotifikasi = internalMutation({
  args: {
    depositId: v.id("deposits"),
    jenis: v.string(),
    kunci: v.string(),
    nomorTujuan: v.string(),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ klaim: false } | { klaim: true; logId: Id<"waLogs"> }> => {
    const logs = await ctx.db
      .query("waLogs")
      .withIndex("by_deposit", (q) => q.eq("depositId", args.depositId))
      .collect();
    if (logs.some((row) => row.kunci === args.kunci)) {
      return { klaim: false as const };
    }
    const logId = await ctx.db.insert("waLogs", {
      depositId: args.depositId,
      nomorTujuan: args.nomorTujuan,
      jenis: args.jenis,
      kunci: args.kunci,
      isiPesan: "(sedang dikirim)",
      status: "mengirim",
      waktu: Date.now(),
    });
    return { klaim: true as const, logId };
  },
});

/**
 * Kirim kabar satu peristiwa deposit ke WhatsApp pendana.
 *
 * Dipanggil hook setelah kredit setoran (`dikreditkan`), setelah bayar imbal
 * (`imbal_dibayar`, `jumlah` = nominal yang baru dibayar), dan setelah pokok
 * dilepas (`jatuh_tempo`). Tidak pernah melempar untuk kegagalan gateway.
 */
export const kirimNotifikasiDeposito = internalAction({
  args: {
    depositId: v.id("deposits"),
    peristiwa: v.union(
      v.literal("dikreditkan"),
      v.literal("imbal_dibayar"),
      v.literal("jatuh_tempo"),
    ),
    jumlah: v.optional(v.number()),
  },
  handler: async (
    ctx,
    { depositId, peristiwa, jumlah },
  ): Promise<{ status: StatusNotifikasiDeposito }> => {
    // 1. Data deposit + pemilik. Setoran tanpa tenor atau deposit yang sudah
    //    tidak ada bukan urusan modul ini.
    const data = await ctx.runQuery(internal.notifikasiDeposito._dataNotifikasi, {
      depositId,
    });
    if (data === null || data.deposit.tenorBulan === undefined) {
      return { status: "bukan_deposito" };
    }

    // 2. Kanal efektif = sakelar global admin DAN preferensi pendana. Kanal
    //    mati berhenti tanpa log/klaim agar tidak menghalangi pengiriman sah
    //    ketika kanal dinyalakan kembali.
    const kanalAktif = await ctx.runQuery(
      internal.notifikasiNasabah._kanalAktif,
      { userId: data.danaId, kanal: "whatsapp" },
    );
    if (!kanalAktif) return { status: "kanal_nonaktif" };

    // 3-4. Jenis log dan kunci idempotensi peristiwa.
    const jenis = JENIS_LOG[peristiwa];
    const kunci = kunciNotifikasi(peristiwa, data.deposit);

    // Nomor tujuan dinormalisasi sekali di sini; `_dataNotifikasi` sengaja
    // mengembalikan nomor mentah supaya normalisasi tidak terjadi dua kali.
    const nomor = normalisasiNomorWa(data.nomorWhatsApp);
    if (nomor === null) {
      // Tanpa nomor tidak ada gateway yang dipanggil, tetapi kejadiannya tetap
      // dicatat apa adanya. Klaim tetap dipakai agar percobaan ulang tidak
      // menumpuk baris log dengan kunci yang sama.
      const klaimTanpaNomor = await ctx.runMutation(
        internal.notifikasiDeposito._klaimNotifikasi,
        { depositId, jenis, kunci, nomorTujuan: "-" },
      );
      if (klaimTanpaNomor.klaim) {
        await ctx.runMutation(internal.whatsapp._selesaikanKlaimPengingat, {
          logId: klaimTanpaNomor.logId,
          isiPesan: "(tidak dikirim)",
          status: "tanpa_nomor",
          respon:
            "Pemilik akun belum punya nomor WhatsApp di data KYC, Data Diri, maupun akun.",
        });
      }
      // Tanpa nomor, tidak ada pengiriman yang mungkin terjadi. Percobaan
      // ulang tetap dilaporkan `tanpa_nomor` (log-nya tidak ditambah).
      return { status: "tanpa_nomor" };
    }

    // 5. Klaim SEBELUM gateway: satu kunci hanya boleh menghasilkan satu
    //    percobaan kirim, bahkan bila hook terpanggil dua kali.
    const klaim = await ctx.runMutation(
      internal.notifikasiDeposito._klaimNotifikasi,
      { depositId, jenis, kunci, nomorTujuan: nomor },
    );
    if (!klaim.klaim) return { status: "duplikat" };

    // 6. Pesan disusun setelah klaim supaya isi final yang tercatat di log
    //    adalah isi yang benar-benar dikirim (atau gagal dikirim).
    const isi = susunPesanNotifikasiDeposito(peristiwa, data, jumlah);

    // 7. Gateway. Kegagalan apa pun dicatat di baris klaim, bukan dilempar.
    const settings: WaSettings = await ctx.runQuery(
      internal.whatsapp._getSettings,
      {},
    );
    if (settings.aktif !== true || !settings.apiUrl) {
      await ctx.runMutation(internal.whatsapp._selesaikanKlaimPengingat, {
        logId: klaim.logId,
        isiPesan: isi,
        status: "dinonaktifkan",
        respon: "Integrasi WhatsApp belum aktif, pesan deposito tidak dikirim.",
      });
      return { status: "dinonaktifkan" };
    }

    const apiKey = apiKeyGatewayWa();
    if (apiKey === "") {
      await ctx.runMutation(internal.whatsapp._selesaikanKlaimPengingat, {
        logId: klaim.logId,
        isiPesan: isi,
        status: "gagal",
        respon: "WHATSAPP_API_KEY belum diisi di environment.",
      });
      return { status: "gagal" };
    }

    let hasil: { ok: boolean; respon: string };
    try {
      hasil = await kirimViaGateway(apiKey, settings, nomor, isi);
    } catch (galat) {
      // `kirimViaGateway` sudah menangkap kegagalan fetch; penjagaan ini hanya
      // memastikan kegagalan tak terduga tidak pernah merambat ke hook.
      hasil = {
        ok: false,
        respon:
          galat instanceof Error ? galat.message : "Koneksi ke gateway gagal.",
      };
    }
    const status = hasil.ok ? "terkirim" : "gagal";
    await ctx.runMutation(internal.whatsapp._selesaikanKlaimPengingat, {
      logId: klaim.logId,
      isiPesan: isi,
      status,
      respon: hasil.respon,
    });
    return { status };
  },
});
