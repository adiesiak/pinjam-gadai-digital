/**
 * TIGA KOTAK RINGKAS (executive summary) untuk dialog review pengajuan admin.
 *
 * Kenapa dipisah dari `LoanReviewDialog`: peninjau perlu memutuskan dari satu
 * layar — nominal & tagihan, siapa nasabahnya, lalu tombolnya — tanpa menggulir
 * matriks, unggahan dokumen, dan riwayat. Tiga kotak inilah layar itu:
 *
 *   1. METRIK PENGAJUAN  — nominal, tenor, potongan di muka, bunga, total
 *      pelunasan, bank & nomor rekening tujuan. Angkanya datang dari
 *      `lib/rincianAliranDana` (mesin uang yang sama dengan ledger), bukan
 *      rumus yang ditulis ulang di JSX.
 *   2. PROFIL NASABAH    — nama, nomor WhatsApp, status KYC, skor integritas,
 *      plus tombol kecil menuju LAMPIRAN foto (KTP/selfie) berupa modal, supaya
 *      gambar dokumen tidak memenuhi layar review.
 *   3. AKSI ADMIN        — setujui, tolak, kirim notifikasi WhatsApp.
 *
 * Komponen di berkas ini sengaja PRESENTASIONAL (tanpa Convex/DOM): semua angka,
 * status, dan handler datang dari pemanggil. Itu membuat urutan keputusannya
 * bisa diuji sebagai markup (`RingkasanEksekutifPengajuan.render.test.tsx`)
 * tanpa perlu server — dan membuat `LoanReviewDialog` tetap fokus pada alur,
 * bukan pada tata letak.
 */
import { useState } from "react";
import {
  BadgeCheck,
  CalendarDays,
  Coins,
  Loader2,
  MessageCircle,
  ShieldCheck,
  UserRound,
} from "lucide-react";

import { ChipSkorRisiko } from "@/components/penyediaDana/ChipSkorRisiko";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  jadwalAngsuranPinjaman,
  type PinjamanUntukJadwal,
} from "@/lib/angsuran";
import {
  LABEL_STATUS_KYC,
  NADA_STATUS_KYC,
  type StatusKyc,
} from "@/lib/kycStatus";
import { formatRupiah } from "@/lib/money";
import {
  formatTanggalWIB,
  msKeTanggalInput,
  tanggalKeMsWIB,
} from "@/lib/waktu";

import { LencanaGrade } from "./PanelRisikoNasabah";
import type { GradeRisiko } from "@/lib/risikoNasabah";

/**
 * Tanggal `YYYY-MM-DD` dari `<input type="date">` dibaca sebagai 00.00 WIB.
 *
 * Bentuk inilah yang diterima `tanggalCair` pada mutation server: seluruh
 * server, audit, dan tampilan memakai kalender WIB, bukan zona perangkat
 * admin. Konversi baliknya memakai kalender WIB yang sama agar tanggal yang
 * tidak diubah admin menghasilkan nilai yang persis sama dengan `didanaiPada`
 * tersimpan.
 */
export function tanggalCairKeMs(tanggal: string): number | null {
  return tanggalKeMsWIB(tanggal);
}

/** Epoch ms → nilai `YYYY-MM-DD` untuk `<input type="date">` menurut kalender WIB. */
export function msKeTanggalInputWIB(ms: number): string {
  return msKeTanggalInput(ms);
}

/** Nilai `YYYY-MM-DD` untuk hari ini menurut kalender WIB. */
export function tanggalHariIniInput(): string {
  return msKeTanggalInputWIB(Date.now());
}

/** `didanaiPada` yang layak dipakai (bilangan bulat positif). */
export function didanaiPadaSah(nilai: number | null | undefined): number | null {
  return typeof nilai === "number" && Number.isSafeInteger(nilai) && nilai > 0
    ? nilai
    : null;
}

/**
 * Nilai awal bidang tanggal pencairan: tanggal yang sudah tercatat pada baris
 * bila ada, selain itu hari ini (WIB). Baris warisan bisa sudah punya
 * `didanaiPada` meski statusnya belum Disalurkan; memakai tanggal itu membuat
 * penandaan tersalurkan tidak ditolak server karena tanggalnya berbeda.
 */
export function tanggalCairAwal(didanaiPada: number | null | undefined): string {
  return msKeTanggalInputWIB(didanaiPadaSah(didanaiPada) ?? Date.now());
}

/**
 * `tanggalCair` yang dikirim ke server untuk aksi penyaluran.
 *
 * Bila baris sudah punya `didanaiPada` dan admin tidak mengubah tanggal di
 * isian (tanggal yang sama menurut kalender WIB), nilai tersimpan dikirim
 * apa adanya. Baris warisan bisa menyimpan waktu selain tengah malam,
 * sedangkan server menolak `tanggalCair` yang berbeda dari `didanaiPada` saat
 * transisi ke Disalurkan. Isian kosong/tidak sah menghasilkan `null` agar
 * pemanggil menampilkan pesan di kotak galat.
 */
export function tanggalCairUntukServer(
  tanggal: string,
  didanaiPada: number | null | undefined,
): number | null {
  const ms = tanggalCairKeMs(tanggal);
  if (ms === null) return null;
  const tersimpan = didanaiPadaSah(didanaiPada);
  if (
    tersimpan !== null &&
    msKeTanggalInputWIB(tersimpan) === tanggal.trim()
  ) {
    return tersimpan;
  }
  return ms;
}

/** Batas panjang alasan koreksi tanggal — sama dengan validasi server. */
export const ALASAN_KOREKSI_MIN = 5;
export const ALASAN_KOREKSI_MAKS = 300;

/**
 * Alasan koreksi tanggal dianggap cukup bila panjangnya 5..300 karakter
 * setelah spasi tepi dipangkas — aturan yang sama dengan server. Validasi di
 * klien hanya mencegah bolak-balik ke server; server tetap penjaga akhir.
 */
export function alasanKoreksiSah(alasan: string): boolean {
  const panjang = alasan.trim().length;
  return panjang >= ALASAN_KOREKSI_MIN && panjang <= ALASAN_KOREKSI_MAKS;
}

export type DampakKoreksiTanggalCair = {
  jumlahAngsuran: number;
  jatuhTempoPertama: number;
  jatuhTempoTerakhir: number;
};

const MS_HARI = 86_400_000;
const MS_BULAN = 30 * MS_HARI;

/**
 * Cadangan dampak dari tenor saja.
 *
 * Dipakai bila mesin jadwal menolak data pinjaman warisan (mis. pokok di luar
 * batas skema bulanan). Tanggal jatuh tempo dan jumlah angsuran tidak
 * bergantung pada tarif, jadi rumus tenornya sama dengan `lib/angsuran`:
 * bulanan = tiap 30 hari, harian = satu angsuran di akhir tenor.
 */
function dampakDariTenor(
  pinjaman: Omit<PinjamanUntukJadwal, "didanaiPada">,
  didanaiPada: number,
): DampakKoreksiTanggalCair | null {
  if (pinjaman.tenorBulan !== undefined) {
    const jumlah = pinjaman.tenorBulan;
    if (!Number.isSafeInteger(jumlah) || jumlah <= 0) return null;
    return {
      jumlahAngsuran: jumlah,
      jatuhTempoPertama: didanaiPada + MS_BULAN,
      jatuhTempoTerakhir: didanaiPada + jumlah * MS_BULAN,
    };
  }
  const hari = pinjaman.tenorHari ?? 30;
  if (!Number.isSafeInteger(hari) || hari <= 0) return null;
  const jatuhTempo = didanaiPada + hari * MS_HARI;
  return {
    jumlahAngsuran: 1,
    jatuhTempoPertama: jatuhTempo,
    jatuhTempoTerakhir: jatuhTempo,
  };
}

/**
 * Pratinjau dampak koreksi tanggal pencairan sebelum disimpan.
 *
 * Dihitung dengan `jadwalAngsuranPinjaman` — mesin yang sama dengan yang
 * dipakai server saat menyusun ulang angsuran — supaya jumlah angsuran dan
 * jatuh tempo pertama/terakhir yang dibaca admin cocok dengan hasil simpan.
 * `null` bila data belum cukup atau tanggal belum sah; panel lalu menampilkan
 * pesan, bukan angka karangan.
 */
export function pratinjauDampakKoreksiTanggal(
  pinjaman: Omit<PinjamanUntukJadwal, "didanaiPada"> | null | undefined,
  tanggalCairMs: number | null,
): DampakKoreksiTanggalCair | null {
  if (
    pinjaman === null ||
    pinjaman === undefined ||
    tanggalCairMs === null ||
    !Number.isSafeInteger(tanggalCairMs) ||
    tanggalCairMs <= 0
  ) {
    return null;
  }
  try {
    const jadwal = jadwalAngsuranPinjaman({
      ...pinjaman,
      didanaiPada: tanggalCairMs,
    });
    if (jadwal.length > 0) {
      return {
        jumlahAngsuran: jadwal.length,
        jatuhTempoPertama: jadwal[0]!.jatuhTempoPada,
        jatuhTempoTerakhir: jadwal[jadwal.length - 1]!.jatuhTempoPada,
      };
    }
  } catch {
    // Data warisan di luar batas mesin jadwal: tanggal & jumlah angsuran tetap
    // bisa dihitung dari tenor, dan itulah yang dibaca admin di pratinjau.
  }
  return dampakDariTenor(pinjaman, tanggalCairMs);
}

/**
 * Bidang "Tanggal pencairan" yang dipakai kotak Aksi admin (tab Detail) dan
 * kartu Pendana & pencairan (tab Aliran). Keduanya mengikat state tanggal yang
 * SAMA di dialog, sehingga tombol penyaluran mana pun memakai tanggal yang
 * terlihat admin.
 */
export function BidangTanggalPencairan({
  id,
  nilai,
  onUbah,
  maks,
  disabled = false,
  label = "Tanggal pencairan",
  keterangan = "Tanggal uang diserahkan ke peminjam. Jadwal angsuran dan jatuh tempo mengikuti tanggal ini.",
}: {
  id: string;
  /** Nilai `YYYY-MM-DD` untuk `<input type="date">`. */
  nilai: string;
  onUbah: (nilai: string) => void;
  /** Batas atas `YYYY-MM-DD` (bawaan: tanpa batas; server tetap menolak tanggal masa depan). */
  maks?: string;
  disabled?: boolean;
  label?: string;
  keterangan?: string;
}) {
  const idKeterangan = `${id}-keterangan`;
  return (
    <div className="min-w-0">
      <Label htmlFor={id} className="text-xs font-medium text-slate-700">
        {label}
      </Label>
      <Input
        id={id}
        type="date"
        value={nilai}
        max={maks}
        onChange={(event) => onUbah(event.target.value)}
        disabled={disabled}
        aria-describedby={idKeterangan}
        className="mt-1.5 h-11 tabular-nums sm:h-11"
      />
      <p
        id={idKeterangan}
        className="mt-1.5 text-xs leading-5 text-muted-foreground"
      >
        {keterangan}
      </p>
    </div>
  );
}

/**
 * Blok konfirmasi langkah kedua koreksi tanggal pencairan.
 *
 * Dipisah sebagai komponen presentasional supaya markupnya bisa diuji tanpa
 * browser: panel sendiri yang menyimpan state "sedang konfirmasi", lalu
 * merender blok ini; tombol "Ya, susun ulang jadwal" di sinilah satu-satunya
 * yang memanggil `onSimpan`.
 */
export function KonfirmasiKoreksiTanggal({
  tanggalLama,
  tanggalBaru,
  jumlahAngsuran,
  sibuk,
  sedangMenyimpan,
  onSimpan,
  onBatal,
}: {
  tanggalLama: number;
  tanggalBaru: number;
  jumlahAngsuran: number | null;
  sibuk: boolean;
  sedangMenyimpan: boolean;
  onSimpan: () => void;
  onBatal: () => void;
}) {
  const terkunci = sibuk || sedangMenyimpan;
  return (
    <div
      id="tanggal-pencairan-koreksi-konfirmasi"
      role="group"
      aria-label="Konfirmasi koreksi tanggal pencairan"
      className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3"
    >
      <p className="text-xs font-semibold leading-5 text-amber-900">
        Jadwal angsuran akan disusun ulang dan rincian baru dikirim ke peminjam.
      </p>
      <p className="mt-1 text-xs leading-5 text-amber-900">
        Tanggal berubah dari{" "}
        <span className="font-semibold tabular-nums">
          {formatTanggalWIB(tanggalLama)}
        </span>{" "}
        menjadi{" "}
        <span className="font-semibold tabular-nums">
          {formatTanggalWIB(tanggalBaru)}
        </span>
        {jumlahAngsuran !== null ? `; ${jumlahAngsuran} angsuran disusun ulang` : ""}.
        Pengingat lama dihapus dan rincian resmi baru dikirim lewat WhatsApp.
        Keputusan ini tercatat di Audit Trail beserta alasan koreksi.
      </p>
      <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          disabled={terkunci}
          loading={sedangMenyimpan}
          onClick={onSimpan}
          className="min-h-11 w-full justify-center rounded-lg px-4 text-sm font-semibold sm:w-auto"
        >
          Ya, susun ulang jadwal
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={terkunci}
          onClick={onBatal}
          className="min-h-11 w-full justify-center rounded-lg px-4 text-sm font-medium sm:w-auto"
        >
          Batal
        </Button>
      </div>
    </div>
  );
}

/**
 * Panel koreksi "Tanggal pencairan" untuk pinjaman yang sudah berstatus
 * Disalurkan.
 *
 * Menggeser tanggal pencairan menyusun ulang SELURUH jadwal angsuran dan
 * mengirim rincian baru ke peminjam — perubahan yang tidak bisa dibatalkan
 * diam-diam. Karena itu panel ini tiga langkah:
 *
 *   1. admin memilih tanggal baru dan menulis alasan (wajib 5..300 karakter,
 *      ikut jejak audit);
 *   2. panel menampilkan dampak sebelum-sesudah: tanggal lama → baru, jumlah
 *      angsuran, serta jatuh tempo pertama & terakhir;
 *   3. tombol "Simpan tanggal pencairan" hanya MEMBUKA langkah konfirmasi;
 *      penyimpanan baru terjadi setelah admin menekan "Ya, susun ulang jadwal".
 *
 * Galat server (mis. sudah ada angsuran dibayar) diteruskan pemanggil ke kotak
 * galat dialog; panel tidak menutup sendiri.
 */
export function PanelTanggalPencairan({
  nilai,
  onUbah,
  onSimpan,
  alasan,
  onUbahAlasan,
  pinjaman,
  sibuk,
  sedangMenyimpan,
  hariIni,
  tanggalTersimpan,
}: {
  /** Nilai `YYYY-MM-DD` tanggal pencairan baru. */
  nilai: string;
  onUbah: (nilai: string) => void;
  onSimpan: () => void;
  /** Isian "Alasan koreksi"; wajib 5..300 karakter setelah dipangkas. */
  alasan: string;
  onUbahAlasan: (nilai: string) => void;
  /**
   * Data pinjaman untuk pratinjau dampak (pokok, tenor, bunga, tarif). Bila
   * kosong, pratinjau tidak ditampilkan dan admin tetap melihat tanggal serta
   * jumlah angsuran tidak tersedia — panel tidak mengarang angka.
   */
  pinjaman?: Omit<PinjamanUntukJadwal, "didanaiPada"> | null;
  /** Ada aksi lain yang berjalan: kunci input dan tombol. */
  sibuk: boolean;
  /** Penyimpanan tanggal sedang berjalan: tombol menampilkan pemintal. */
  sedangMenyimpan: boolean;
  /** Hari ini WIB (`YYYY-MM-DD`), batas atas isian tanggal. */
  hariIni: string;
  /** `didanaiPada` tersimpan; `null` = belum tercatat, koreksi tidak tersedia. */
  tanggalTersimpan: number | null;
}) {
  const [konfirmasi, setKonfirmasi] = useState(false);

  const idAlasan = "tanggal-pencairan-koreksi-alasan";
  const idAlasanPetunjuk = `${idAlasan}-petunjuk`;
  const idAlasanGalat = `${idAlasan}-galat`;
  const idRingkasan = "tanggal-pencairan-koreksi-ringkasan";
  const idKonfirmasi = "tanggal-pencairan-koreksi-konfirmasi";

  // Bila baris berganti atau tanggal tersimpan muncul, konfirmasi lama tidak
  // boleh tertinggal di layar untuk data yang berbeda.
  const kunciBaris = `${tanggalTersimpan ?? "kosong"}:${hariIni}`;
  const [kunciSebelumnya, setKunciSebelumnya] = useState(kunciBaris);
  if (kunciSebelumnya !== kunciBaris) {
    setKunciSebelumnya(kunciBaris);
    setKonfirmasi(false);
  }

  // Tanggal baru yang belum tercatat: belum ada acuan untuk membangun jadwal.
  if (tanggalTersimpan === null) {
    return (
      <section
        aria-label="Tanggal pencairan"
        className="rounded-2xl border border-slate-200/80 bg-white p-3"
      >
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <CalendarDays className="size-4 text-primary" aria-hidden="true" />
          Tanggal pencairan
        </p>
        <p
          role="note"
          className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900"
        >
          Tanggal pencairan belum tercatat pada pinjaman ini, jadi belum bisa
          dikoreksi. Catat tanggal pencairan lebih dulu; setelah itu koreksi
          dapat dilakukan selama belum ada angsuran dibayar.
        </p>
      </section>
    );
  }

  const tanggalBaruMs = tanggalCairKeMs(nilai);
  const tanggalBerubah =
    tanggalBaruMs !== null &&
    msKeTanggalInputWIB(tanggalTersimpan) !== nilai.trim();
  const alasanCukup = alasanKoreksiSah(alasan);
  const dampak = tanggalBerubah
    ? pratinjauDampakKoreksiTanggal(pinjaman, tanggalBaruMs)
    : null;
  const siapSimpan =
    tanggalBerubah && alasanCukup && tanggalBaruMs !== null;
  const bolehLanjut = siapSimpan && !sibuk && !sedangMenyimpan;
  const alasanTerlaluPendek = alasan.trim().length < ALASAN_KOREKSI_MIN;
  const alasanTerlaluPanjang = alasan.trim().length > ALASAN_KOREKSI_MAKS;

  return (
    <section
      aria-label="Tanggal pencairan"
      className="rounded-2xl border border-slate-200/80 bg-white p-3"
    >
      <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
        <CalendarDays className="size-4 text-primary" aria-hidden="true" />
        Tanggal pencairan
      </p>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        Tercatat:{" "}
        <span className="font-medium tabular-nums text-slate-700">
          {formatTanggalWIB(tanggalTersimpan)}
        </span>
        . Mengubah tanggal ini menyusun ulang seluruh jadwal angsuran dan jatuh
        tempo mengikuti tanggal pencairan yang baru.
      </p>
      <div className="mt-3 max-w-sm">
        <BidangTanggalPencairan
          id="tanggal-pencairan-koreksi"
          label="Tanggal pencairan baru"
          nilai={nilai}
          onUbah={(baru) => {
            setKonfirmasi(false);
            onUbah(baru);
          }}
          maks={hariIni}
          disabled={sibuk || sedangMenyimpan}
          keterangan="Hanya bisa dikoreksi selama belum ada angsuran dibayar, alokasi dana pendana aktif, atau jadwal perpanjangan."
        />
      </div>

      {/* Dampak sebelum → sesudah. Dirender hanya setelah tanggal berubah dan
          tanggalnya sah; tanggal yang belum diubah belum punya dampak untuk
          dibandingkan. */}
      {tanggalBerubah && tanggalBaruMs !== null && (
        <div
          id={idRingkasan}
          className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5"
        >
          <p className="text-xs font-semibold text-slate-800">
            Dampak koreksi
          </p>
          <dl className="mt-1.5 flex flex-col gap-1 text-xs leading-5">
            <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
              <dt className="text-muted-foreground">Tanggal pencairan</dt>
              <dd className="text-right font-medium tabular-nums text-slate-800">
                {formatTanggalWIB(tanggalTersimpan)} →{" "}
                {formatTanggalWIB(tanggalBaruMs)}
              </dd>
            </div>
            {dampak !== null && (
              <>
                <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
                  <dt className="text-muted-foreground">Jumlah angsuran</dt>
                  <dd className="text-right font-medium tabular-nums text-slate-800">
                    {dampak.jumlahAngsuran} angsuran
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
                  <dt className="text-muted-foreground">Jatuh tempo pertama</dt>
                  <dd className="text-right font-medium tabular-nums text-slate-800">
                    {formatTanggalWIB(dampak.jatuhTempoPertama)}
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
                  <dt className="text-muted-foreground">
                    {dampak.jumlahAngsuran > 1
                      ? "Jatuh tempo terakhir"
                      : "Jatuh tempo"}
                  </dt>
                  <dd className="text-right font-medium tabular-nums text-slate-800">
                    {formatTanggalWIB(dampak.jatuhTempoTerakhir)}
                  </dd>
                </div>
                {pinjaman?.tenorBulan === undefined && (
                  <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                    Skema harian: satu angsuran jatuh tempo di akhir tenor.
                  </p>
                )}
              </>
            )}
            {dampak === null && (
              <p className="text-[11px] leading-4 text-muted-foreground">
                Jumlah angsuran dan jatuh tempo belum dapat dihitung dari data
                pinjaman ini; server tetap menyusun ulang jadwal saat disimpan.
              </p>
            )}
          </dl>
        </div>
      )}

      <div className="mt-3 max-w-sm">
        <Label
          htmlFor={idAlasan}
          className="text-xs font-medium text-slate-700"
        >
          Alasan koreksi
        </Label>
        <Textarea
          id={idAlasan}
          value={alasan}
          onChange={(event) => {
            setKonfirmasi(false);
            onUbahAlasan(event.target.value);
          }}
          placeholder="Contoh: tanggal transfer dana benar-benar 26 Desember; dikoreksi sesuai mutasi bank."
          rows={3}
          disabled={sibuk || sedangMenyimpan}
          aria-required="true"
          aria-invalid={alasanTerlaluPanjang ? true : undefined}
          aria-describedby={
            alasanTerlaluPanjang
              ? `${idAlasanPetunjuk} ${idAlasanGalat}`
              : idAlasanPetunjuk
          }
          className="mt-1.5 min-h-24 bg-white text-sm"
        />
        <p
          id={idAlasanPetunjuk}
          className="mt-1.5 text-xs leading-5 text-muted-foreground"
        >
          Wajib {ALASAN_KOREKSI_MIN} sampai {ALASAN_KOREKSI_MAKS} karakter.
          Alasan ikut tercatat di Audit Trail sebagai dasar perubahan tanggal.
        </p>
        {alasanTerlaluPanjang && (
          <p
            id={idAlasanGalat}
            role="alert"
            className="mt-1 text-xs leading-5 text-rose-700"
          >
            Alasan terlalu panjang: {alasan.trim().length} karakter, maksimal{" "}
            {ALASAN_KOREKSI_MAKS}.
          </p>
        )}
      </div>

      <Button
        type="button"
        variant="outline"
        disabled={!bolehLanjut || konfirmasi}
        onClick={() => setKonfirmasi(true)}
        aria-expanded={konfirmasi}
        aria-controls={konfirmasi ? idKonfirmasi : undefined}
        className="mt-2 min-h-11 w-full justify-center gap-2 rounded-lg border-primary/30 px-4 text-sm font-semibold text-primary hover:bg-primary/5 focus-visible:ring-[3px] sm:w-auto"
      >
        Simpan tanggal pencairan
      </Button>
      {!tanggalBerubah && (
        <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
          Pilih tanggal yang berbeda dari tanggal tercatat untuk melanjutkan.
        </p>
      )}
      {tanggalBerubah && !alasanCukup && !alasanTerlaluPanjang && (
        <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
          {alasanTerlaluPendek
            ? `Isi alasan koreksi minimal ${ALASAN_KOREKSI_MIN} karakter sebelum menyimpan.`
            : "Lengkapi alasan koreksi sebelum menyimpan."}
        </p>
      )}

      {konfirmasi && siapSimpan && (
        <KonfirmasiKoreksiTanggal
          tanggalLama={tanggalTersimpan}
          tanggalBaru={tanggalBaruMs ?? tanggalTersimpan}
          jumlahAngsuran={dampak?.jumlahAngsuran ?? null}
          sibuk={sibuk}
          sedangMenyimpan={sedangMenyimpan}
          onSimpan={onSimpan}
          onBatal={() => setKonfirmasi(false)}
        />
      )}
    </section>
  );
}

/** Bingkai kotak ringkas — satu permukaan kaca untuk ketiganya. */
const KOTAK =
  "flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-xs";

/** Judul kotak: ikon + label huruf besar, sama di ketiga kotak. */
function JudulKotak({
  ikon: Ikon,
  judul,
  keterangan,
}: {
  ikon: typeof Coins;
  judul: string;
  /** Satu kalimat pendek saja; rinciannya ada di panel di bawah. */
  keterangan?: string;
}) {
  return (
    <div className="flex items-start gap-2">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-primary/15 bg-primary/5 text-primary">
        <Ikon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          {judul}
        </p>
        {keterangan !== undefined && (
          <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{keterangan}</p>
        )}
      </div>
    </div>
  );
}

/** Satu baris `label: nilai` di dalam kotak ringkas. */
export function BarisRingkas({
  label,
  nilai,
  nada = "biasa",
}: {
  label: string;
  nilai: string;
  /** `biasa` abu, `penting` navy tebal, `potongan` amber, `berhasil` petrol. */
  nada?: "biasa" | "penting" | "potongan" | "berhasil";
}) {
  const kelasNilai =
    nada === "potongan"
      ? "text-amber-700"
      : nada === "berhasil"
        ? "text-success-foreground"
        : "text-navy";
  // Angka uang adalah isi utama kotak ini: 16px tebal, sedangkan keterangan
  // pendukung (tenor, bank, rekening) tetap kecil supaya tidak bersaing.
  const kelasUkuran = nada === "biasa" ? "text-xs" : "text-base font-bold";
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <dt className="min-w-0 text-[11px] leading-4 text-muted-foreground">{label}</dt>
      {/* Nilai boleh turun ke baris sendiri dan dibungkus — nama panjang tidak
          lagi terpotong, sedangkan angka tetap utuh karena hanya pecah di spasi. */}
      <dd
        className={`ml-auto max-w-[70%] break-words text-right tabular-nums ${kelasUkuran} ${kelasNilai}`}
      >
        {nilai}
      </dd>
    </div>
  );
}

/** 1. METRIK PENGAJUAN — angka uang yang menentukan keputusan. */
export function KotakMetrikPengajuan({
  pokok,
  tenorTeks,
  potonganDiMuka,
  bunga,
  totalPelunasan,
  namaBank,
  nomorRekening,
}: {
  pokok: number;
  /** Tenor siap tampil (mis. "30 hari" / "3 bulan"). */
  tenorTeks: string;
  potonganDiMuka: number;
  bunga: number;
  totalPelunasan: number;
  namaBank: string | null;
  nomorRekening: string;
}) {
  return (
    <section className={KOTAK} aria-label="Metrik pengajuan">
      <JudulKotak ikon={Coins} judul="Metrik pengajuan" />
      <dl className="flex flex-col gap-1.5">
        <BarisRingkas label="Nominal pokok" nilai={formatRupiah(pokok)} nada="penting" />
        <BarisRingkas label="Tenor" nilai={tenorTeks} />
        <BarisRingkas
          label="Potongan di muka"
          nilai={formatRupiah(potonganDiMuka)}
          nada="potongan"
        />
        <BarisRingkas label="Bunga (Imbal Hasil)" nilai={formatRupiah(bunga)} />
        <BarisRingkas
          label="Total pelunasan"
          nilai={formatRupiah(totalPelunasan)}
          nada="berhasil"
        />
        <BarisRingkas label="Bank / e-wallet tujuan" nilai={namaBank ?? "Tidak dicatat"} />
        <BarisRingkas label="No. rekening tujuan" nilai={nomorRekening} />
      </dl>
    </section>
  );
}

/** 2. PROFIL NASABAH — identitas ringkas + pintu ke lampiran foto. */
export function KotakProfilNasabah({
  nama,
  nomorWhatsApp,
  statusKyc,
  skor,
  skorDinilai = true,
  grade,
  gradeSistem,
  gradeDitimpa = false,
  onLihatLampiran,
  lampiranSiap,
  jumlahLampiran = 0,
}: {
  nama: string;
  nomorWhatsApp: string | null;
  /** `null` = belum ada baris KYC untuk nasabah ini; `undefined` = masih dimuat. */
  statusKyc: StatusKyc | null | undefined;
  /** Skor integritas 0–100; `null` saat masih dimuat. */
  skor: number | null;
  /** false bila belum ada riwayat pinjaman (skor netral, bukan penilaian). */
  skorDinilai?: boolean;
  grade: GradeRisiko | null;
  gradeSistem?: GradeRisiko;
  gradeDitimpa?: boolean;
  onLihatLampiran: () => void;
  /** Lampiran hanya bisa dibuka setelah URL dokumen siap. */
  lampiranSiap: boolean;
  jumlahLampiran?: number;
}) {
  return (
    <section className={KOTAK} aria-label="Profil nasabah">
      <JudulKotak ikon={UserRound} judul="Profil nasabah" />
      <dl className="flex flex-col gap-1.5">
        <BarisRingkas label="Nama lengkap" nilai={nama} nada="penting" />
        <BarisRingkas label="No. WhatsApp" nilai={nomorWhatsApp ?? "Belum dicatat"} />
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-[11px] leading-4 text-muted-foreground">Status KYC</dt>
          <dd className="shrink-0">
            {statusKyc === undefined ? (
              <span className="text-xs text-muted-foreground">Memuat…</span>
            ) : statusKyc === null ? (
              <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                Belum ada KYC
              </span>
            ) : (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${NADA_STATUS_KYC[statusKyc]}`}
              >
                {statusKyc === "VERIFIED" && <BadgeCheck className="size-3" aria-hidden="true" />}
                {LABEL_STATUS_KYC[statusKyc]}
              </span>
            )}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-[11px] leading-4 text-muted-foreground">Skor integritas</dt>
          <dd className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
            {skor === null ? (
              <span className="text-xs text-muted-foreground">Memuat…</span>
            ) : (
              <>
                <ChipSkorRisiko skor={skor} />
                {grade !== null && (
                  <LencanaGrade
                    grade={grade}
                    gradeSistem={gradeSistem}
                    ditimpa={gradeDitimpa}
                  />
                )}
                {!skorDinilai && (
                  <span className="text-[10px] leading-4 text-muted-foreground">
                    belum ada riwayat, skor netral
                  </span>
                )}
              </>
            )}
          </dd>
        </div>
      </dl>

      {/* Lampiran dibuka di MODAL, bukan ditempel di layar review: gambar
          dokumen besar mengambil ruang yang dibutuhkan angka & keputusan. */}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!lampiranSiap}
        onClick={onLihatLampiran}
        className="h-auto min-h-8 w-fit max-w-full gap-1.5 whitespace-normal rounded-lg px-2.5 py-1.5 text-left text-[11px]"
      >
        <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
        Lihat Lampiran Foto KTP/Selfie
        {lampiranSiap && jumlahLampiran > 0 ? ` (${jumlahLampiran})` : ""}
      </Button>
      {!lampiranSiap && (
        <p className="text-[10px] leading-4 text-muted-foreground">
          Lampiran dapat dibuka setelah data KYC selesai dimuat.
        </p>
      )}
    </section>
  );
}

/** 3. AKSI ADMIN — tiga keputusan utama, tanpa perlu menggulir. */
export function KotakAksiAdmin({
  onSetujui,
  onTolak,
  onKirimWa,
  busy,
  bolehSetujui,
  bolehTolak,
  bolehKirimWa,
  sudahLunas,
  setujuTerkunci,
  waTerkunci,
  labelSetujui = "Setujui Pengajuan",
  tanggalCair,
  onUbahTanggalCair,
  tanggalCairMaks,
  tanggalCairNonaktif,
}: {
  onSetujui: () => void;
  onTolak: () => void;
  onKirimWa: () => void;
  /** Label proses yang sedang berjalan (`null` = tidak ada). */
  busy: string | null;
  bolehSetujui: boolean;
  bolehTolak: boolean;
  bolehKirimWa: boolean;
  sudahLunas: boolean;
  /** Alasan singkat kenapa tombol setujui tidak tersedia. */
  setujuTerkunci?: string;
  /** Alasan singkat kenapa notifikasi WA tidak tersedia. */
  waTerkunci?: string;
  /**
   * Label tombol utama. Bawaannya "Setujui Pengajuan"; baris warisan yang
   * keputusannya sudah tercatat (`disetujui`) memakai "Tandai dana tersalurkan",
   * karena langkah yang tersisa bagi admin adalah pencairan, bukan persetujuan.
   */
  labelSetujui?: string;
  /**
   * Tanggal pencairan (`YYYY-MM-DD`) yang dipakai tombol persetujuan. Bidang
   * tanggal hanya dirender bila `tanggalCair` DAN `onUbahTanggalCair` diisi;
   * pemanggil lama yang tidak mengirimnya tetap mendapat kotak aksi yang sama.
   */
  tanggalCair?: string;
  /** Pengubah tanggal pencairan; wajib berpasangan dengan `tanggalCair`. */
  onUbahTanggalCair?: (nilai: string) => void;
  /** Batas atas tanggal pencairan (`YYYY-MM-DD`), biasanya hari ini WIB. */
  tanggalCairMaks?: string;
  /** Nonaktifkan isian tanggal saat aksi lain sedang berjalan. */
  tanggalCairNonaktif?: boolean;
}) {
  const adaTanggalCair =
    tanggalCair !== undefined && onUbahTanggalCair !== undefined;
  return (
    <section className={KOTAK} aria-label="Aksi admin">
      <JudulKotak
        ikon={MessageCircle}
        judul="Aksi admin"
        keterangan="Tercatat di Audit Trail."
      />
      {adaTanggalCair && (
        <BidangTanggalPencairan
          id="tanggal-pencairan-aksi"
          nilai={tanggalCair}
          onUbah={onUbahTanggalCair}
          maks={tanggalCairMaks}
          disabled={tanggalCairNonaktif ?? busy !== null}
          keterangan="Dipakai untuk semua tombol penyaluran. Jadwal angsuran dan jatuh tempo mengikuti tanggal ini."
        />
      )}
      <div className="flex flex-col gap-2">
        <Button
          type="button"
          disabled={busy !== null || !bolehSetujui}
          onClick={onSetujui}
          className="w-full justify-center gap-2 rounded-xl bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90"
        >
          {busy === "setuju" ? <Loader2 className="size-4 animate-spin" /> : null}
          {labelSetujui}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy !== null || !bolehTolak}
          onClick={onTolak}
          className="w-full justify-center gap-2 rounded-xl border-rose-200 text-sm font-medium text-rose-700 hover:bg-rose-50"
        >
          {busy === "tolak" ? <Loader2 className="size-4 animate-spin" /> : null}
          Tolak
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy !== null || !bolehKirimWa}
          onClick={onKirimWa}
          className="w-full justify-center gap-2 rounded-xl border-primary/20 text-sm font-medium text-primary hover:bg-primary/5"
        >
          {busy === "wa" ? <Loader2 className="size-4 animate-spin" /> : null}
          <MessageCircle className="size-4" aria-hidden="true" />
          Kirim Notifikasi WA
        </Button>
      </div>
      {sudahLunas && (
        <p className="text-[11px] leading-4 text-muted-foreground">
          Pinjaman sudah lunas — tidak ada tindakan yang tersedia.
        </p>
      )}
      {!sudahLunas && setujuTerkunci !== undefined && (
        <p className="text-[11px] leading-4 text-muted-foreground">{setujuTerkunci}</p>
      )}
      {!sudahLunas && bolehSetujui && waTerkunci !== undefined && (
        <p className="text-[11px] leading-4 text-muted-foreground">{waTerkunci}</p>
      )}
    </section>
  );
}
