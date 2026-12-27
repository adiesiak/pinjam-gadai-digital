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
import {
  LABEL_STATUS_KYC,
  NADA_STATUS_KYC,
  type StatusKyc,
} from "@/lib/kycStatus";
import { formatRupiah } from "@/lib/money";
import { formatTanggalWIB } from "@/lib/waktu";

import { LencanaGrade } from "./PanelRisikoNasabah";
import type { GradeRisiko } from "@/lib/risikoNasabah";

/**
 * Tanggal `YYYY-MM-DD` dari `<input type="date">` dibaca sebagai tengah malam
 * lokal (sama dengan `CatatSetoranManual`). Bentuk inilah yang diterima
 * `tanggalCair` pada mutation server, dan konversi baliknya harus memakai
 * kalender lokal yang sama agar tanggal yang tidak diubah admin menghasilkan
 * nilai yang persis sama dengan `didanaiPada` tersimpan.
 */
export function tanggalCairKeMs(tanggal: string): number | null {
  const cocok = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tanggal.trim());
  if (cocok === null) return null;
  const tahun = Number(cocok[1]);
  const bulan = Number(cocok[2]);
  const hari = Number(cocok[3]);
  const ms = new Date(tahun, bulan - 1, hari).getTime();
  const cek = new Date(ms);
  // `Date` menggulirkan 31 Februari menjadi 3 Maret; tanggal semacam itu
  // harus ditolak, bukan disimpan sebagai hari lain.
  if (
    cek.getFullYear() !== tahun ||
    cek.getMonth() !== bulan - 1 ||
    cek.getDate() !== hari
  ) {
    return null;
  }
  return ms;
}

/** Epoch ms → nilai `YYYY-MM-DD` untuk `<input type="date">` menurut kalender lokal. */
export function msKeTanggalInputLokal(ms: number): string {
  const tanggal = new Date(ms);
  const bulan = String(tanggal.getMonth() + 1).padStart(2, "0");
  const hari = String(tanggal.getDate()).padStart(2, "0");
  return `${tanggal.getFullYear()}-${bulan}-${hari}`;
}

/** Nilai `YYYY-MM-DD` untuk hari ini menurut kalender lokal perangkat admin. */
export function tanggalHariIniInput(): string {
  return msKeTanggalInputLokal(Date.now());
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
  return msKeTanggalInputLokal(didanaiPadaSah(didanaiPada) ?? Date.now());
}

/**
 * `tanggalCair` yang dikirim ke server untuk aksi penyaluran.
 *
 * Bila baris sudah punya `didanaiPada` dan admin tidak mengubah tanggal di
 * isian (tanggal yang sama menurut kalender lokal), nilai tersimpan dikirim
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
    msKeTanggalInputLokal(tersimpan) === tanggal.trim()
  ) {
    return tersimpan;
  }
  return ms;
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
 * Panel koreksi "Tanggal pencairan" untuk pinjaman yang sudah berstatus
 * Disalurkan. Server menyusun ulang jadwal angsuran dari tanggal baru; panel
 * menampilkan tanggal yang tercatat dan menegaskan akibatnya. Galat server
 * (mis. sudah ada angsuran dibayar) diteruskan pemanggil ke kotak galat dialog.
 */
export function PanelTanggalPencairan({
  nilai,
  onUbah,
  onSimpan,
  sibuk,
  sedangMenyimpan,
  hariIni,
  tanggalTersimpan,
}: {
  nilai: string;
  onUbah: (nilai: string) => void;
  onSimpan: () => void;
  /** Ada aksi lain yang berjalan: kunci input dan tombol. */
  sibuk: boolean;
  /** Penyimpanan tanggal sedang berjalan: tombol menampilkan pemintal. */
  sedangMenyimpan: boolean;
  hariIni: string;
  tanggalTersimpan: number | null;
}) {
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
          {tanggalTersimpan !== null
            ? formatTanggalWIB(tanggalTersimpan)
            : "belum ada"}
        </span>
        . Mengubah tanggal ini menyusun ulang seluruh jadwal angsuran dan jatuh
        tempo mengikuti tanggal pencairan yang baru.
      </p>
      <div className="mt-3 max-w-sm">
        <BidangTanggalPencairan
          id="tanggal-pencairan-koreksi"
          label="Tanggal pencairan baru"
          nilai={nilai}
          onUbah={onUbah}
          maks={hariIni}
          disabled={sibuk}
          keterangan="Hanya bisa dikoreksi selama belum ada angsuran dibayar, alokasi dana pendana aktif, atau jadwal perpanjangan."
        />
      </div>
      <Button
        type="button"
        variant="outline"
        disabled={sibuk}
        loading={sedangMenyimpan}
        onClick={onSimpan}
        className="mt-2 min-h-11 w-full justify-center gap-2 rounded-lg border-primary/30 px-4 text-sm font-semibold text-primary hover:bg-primary/5 sm:w-auto"
      >
        Simpan tanggal pencairan
      </Button>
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
