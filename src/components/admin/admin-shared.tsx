import { CheckCircle2 } from "lucide-react";
import type { ComponentType, ReactNode } from "react";

import { Id } from "@/convex/_generated/dataModel";
import { SkeletonBarisDaftar } from "@/components/ui/loading";
import type { AdminStatsData } from "@/pages/admin/admin-shell";
import type { TarifBulanan } from "@/lib/bulanan";
import { cn } from "@/lib/utils";

/**
 * Tipe & komponen bersama panel admin.
 *
 * Skala ikon panel admin — jaga agar tetap seragam:
 * - `size-3.5` → inline di dalam teks, badge, marquee keamanan, item navigasi tab
 * - `size-4`   → di dalam tombol/tautan aksi dan spinner baris "Memuat…"
 * - `size-5`   → header kartu, empty state, dan layar gerbang (gate)
 * Ketebalan mengikuti bawaan lucide (2) — jangan menambahkan `strokeWidth`.
 */

export type LoanRow = {
  _id: Id<"loans">;
  _creationTime: number;
  nomorReferensi: string;
  pokokPinjaman: number;
  /** Nominal asli pengajuan — berbeda dari pokokPinjaman bila disetujui sebagian. */
  pokokDiajukan?: number;
  /** Bunga khusus nasabah (persen); null = default Pengaturan Sistem. */
  persenBunga: number | null;
  /** Tarif matriks asal bila pinjaman memakai promo bunga. */
  promoBungaPersenNormal?: number | null;
  /** Nama kampanye promo yang dibekukan pada pinjaman. */
  promoBungaNama?: string | null;
  /** Pembebasan biaya admin dari promo bebas admin (rupiah). */
  promoDiskonAdmin?: number | null;
  /** Centang cair ekspres peminjam; null/kosong = data lama (ekspres dipakai). */
  cairEkspres?: boolean | null;
  /** Snapshot tarif potongan di muka; null/kosong = tarif bawaan. */
  tarifBiaya?: {
    adminPersen: number;
    asuransiPersen: number;
    ekspres: { tier1: number; tier2: number; tier3: number };
  } | null;
  tujuan: string;
  status:
    | "diajukan"
    | "sedang_direview"
    | "disetujui"
    | "ditolak"
    | "dibatalkan"
    | "didanai"
    | "lunas";
  /**
   * Tanggal pencairan yang tercatat (epoch ms, 00.00 WIB dari input tanggal
   * admin). Dipakai dialog review untuk mengisi awal tanggal pencairan dan
   * untuk koreksi tanggal pinjaman berstatus Disalurkan.
   *
   * Opsional karena fixture uji lama belum memilikinya; `null` = belum
   * tercatat (panel koreksi lalu menyatakan tanggal belum bisa dikoreksi).
   */
  didanaiPada?: number | null;
  /**
   * Snapshot tarif skema bulanan pinjaman, dipakai pratinjau dampak koreksi
   * tanggal pencairan (`jadwalAngsuranPinjaman`).
   *
   * Opsional dan boleh kosong: `adminOverview` belum tentu mengirimkannya
   * (data lama/default), dan pratinjau jatuh memakai tarif bawaan yang sama
   * dengan engine. Jumlah angsuran dan tanggal jatuh tempo tidak bergantung
   * pada tarif.
   */
  tarifBulanan?: Partial<TarifBulanan> | null;
  catatanReview?: string;
  namaLengkap: string;
  namaBank: string | null;
  nomorRekening: string;
  catatanPeminjam?: string;
  emailPeminjam: string | null;
  userIdPeminjam: Id<"users">;
  /** Pendana yang ditetapkan admin (model 1 pinjaman = 1 pendana). */
  pendanaId?: Id<"users"> | null;
  pendanaNama?: string | null;
  tenorHari: number | null;
  /** Diisi (1/3/6 bln) bila pinjaman memakai skema bulanan. */
  tenorBulan: number | null;
  cicilanPerBulan: number | null;
  biayaLayananTotal: number | null;
  imbalHasilTotal: number | null;
  totalKewajiban: number | null;
  nik: string | null;
  nomorWhatsApp: string | null;
  penghasilanBulanan: number | null;
  sumberPenghasilan: string | null;
  dokKtpId: Id<"_storage"> | null;
  dokSelfieKtpId: Id<"_storage"> | null;
  dokSlipGajiId: Id<"_storage"> | null;
  lokasiAjukan: { lat: number; lng: number; akurasi: number } | null;
  /** Status perjanjian: dibaca panel review dari `admin.adminOverview`. */
  tandaTanganAda?: boolean;
  tandaTanganPada?: number | null;
  persetujuanSyaratPada?: number | null;
  persetujuanSyaratVersi?: string | null;
  persetujuanMode?: "elektronik" | "manual" | null;
  persetujuanPengajuanPada?: number | null;
  persetujuanPengajuanVersi?: string | null;
  /** Bukti kontrak bertanda tangan manual yang sudah diterima admin. */
  ttdManualAda?: boolean;
  ttdManualPada?: number | null;
  ttdManualOleh?: string | null;
  jatuhTempoPada: number | null;
  sisaHari: number | null;
  hariTerlambat: number | null;
  dendaTerlambat: number | null;
  totalKewajibanDenganPenalti: number | null;
};

export type PawnRow = {
  _id: Id<"pawns">;
  _creationTime: number;
  nomorReferensi: string;
  deskripsiBarang: string;
  kategori: string;
  alamatPenilaian: string;
  status: "diajukan" | "sedang_dinilai" | "disetujui" | "ditolak" | "aktif" | "menunggu_pelepasan" | "lunas_dilepas";
  nilaiTaksiran?: number;
  hargaPasar: number | null;
  kondisiFisik: string | null;
  kodeRakVault: string | null;
  catatanReview?: string;
  namaLengkap: string;
  namaBank: string | null;
  nomorRekening: string;
  catatanPeminjam?: string;
  emailPeminjam: string | null;
  /** Akun pemohon — dipakai untuk membuka data diri tersimpan di panel review. */
  userIdPeminjam: Id<"users">;
  /** Skema B: pokok & sisa pokok berjalan. */
  pokokGadai?: number;
  persenSewaModal?: number;
  sisaPokok?: number;
  dicairkanPada?: number;
  /** Nomor WhatsApp pemohon dari akun/KYC — dipakai pengingat TTD. */
  nomorWhatsApp?: string | null;
  /** Status perjanjian gadai, dibaca dari `admin.adminOverview`. */
  tandaTanganAda?: boolean;
  tandaTanganPada?: number | null;
  persetujuanSyaratPada?: number | null;
  persetujuanSyaratVersi?: string | null;
  persetujuanMode?: "elektronik" | "manual" | null;
  ttdManualAda?: boolean;
  ttdManualPada?: number | null;
  ttdManualOleh?: string | null;
};

/** Ringkasan pengajuan Kredit Barang (Skema C) untuk penghitung tab admin. */
export type KreditRow = {
  _id: Id<"kreditBarang">;
  status: "diajukan" | "sedang_ditinjau" | "disetujui" | "ditolak" | "didanai" | "lunas";
};

/** Tiga antrean pengajuan dari `admin.adminOverview`, dipakai bersama tab dan panel "Hari Ini". */
/**
 * Agregat tren 30 hari dari `admin.adminAnalitik`. Ikut dikirim di
 * `AdminOverviewData` sejak layar "Hari ini" memakai satu bacaan untuk antrean,
 * kartu angka, dan grafik.
 */
export type AdminAnalitikData = {
  peristiwa: Array<{
    tipe: "pencairan" | "pelunasan";
    waktu: number;
    jumlah: number;
  }>;
  komposisi: { lancar: number; ditinjau: number; jatuhTempo: number };
  pendapatanDiBawahAmbang: number;
  dihitungPada: number;
};

export type AdminOverviewData = {
  /**
   * Waktu server saat antrean ini dibaca — acuan umur tunggu di panel.
   * Opsional karena fixture uji lama belum memilikinya; tanpa nilai ini umur
   * tunggu tidak ditampilkan, bukan dihitung dari jam perangkat.
   */
  dihitungPada?: number;
  loans: LoanRow[];
  pawns: PawnRow[];
  kredit: KreditRow[];
  /**
   * Kartu angka layar "Hari ini", dihitung server dari bacaan yang SAMA dengan
   * antrean di atas. Opsional: fixture uji lama tetap sah, dan panel yang hanya
   * butuh daftar tidak perlu menyediakannya.
   */
  stats?: AdminStatsData;
  /** Grafik tren & komposisi, dari bacaan yang sama pula. */
  analitik?: AdminAnalitikData;
};

/** Ringkasan ledger internal untuk lencana tab — mengikuti `admin.ledgerSummary`. */
export type LedgerSummary = {
  totalDebit: number;
  totalKredit: number;
  entryCount: number;
  seimbang: boolean;
  /** Total biaya platform yang sudah dijurnal (platform:FEE, sisi debit). */
  pendapatanPlatform: number;
};

/** Satu pilihan pada baris sub-tab: label, tooltip, dan predikat penyaring. */
export type OpsiSubTab<T> = {
  id: string;
  label: string;
  /** Penjelasan isi sub-tab — dipakai sebagai tooltip tombol. */
  hint: string;
  cocok: (baris: T) => boolean;
};

/**
 * Lencana angka seragam untuk menu admin: netral, "OK" hijau, "!" merah
 * berdenyut, lain kuning. Dipakai sidebar desktop, chip modul, dan bilah bawah
 * agar satu status tampil sama di semua tempat.
 */
export function LencanaTab({ badge }: { badge: string | null }) {
  if (badge === null || badge === undefined || badge === "0") return null;
  const warna =
    badge === "OK"
      ? "border border-success-border bg-success-soft text-success-foreground"
      : badge === "!"
        ? "animate-pulse bg-red-100 text-red-700"
        : "bg-amber-100 text-amber-700";
  return (
    <span
      className={`inline-flex min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${warna}`}
    >
      {badge}
    </span>
  );
}

/**
 * Baris sub-tab status: grup tombol `aria-pressed` dengan jumlah tiap sub-tab.
 *
 * Sengaja bukan `role="tab"`: ini penyaring satu daftar, bukan panel terpisah,
 * sehingga tidak butuh pasangan `tablist`/`tabpanel` yang bisa salah dipasang.
 */
export function SubTabFilter<T>({
  nama,
  opsi,
  aktif,
  onPilih,
  baris,
}: {
  /** Label grup untuk pembaca layar. */
  nama: string;
  opsi: readonly OpsiSubTab<T>[];
  /** Id sub-tab yang sedang dipilih. */
  aktif: string;
  onPilih: (id: string) => void;
  /** Sumber hitungan jumlah baris per sub-tab. */
  baris: readonly T[];
}) {
  return (
    <div role="group" aria-label={nama} className="flex flex-wrap gap-1.5">
      {opsi.map((o) => {
        const dipilih = o.id === aktif;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={dipilih}
            aria-label={`${o.label}, ${baris.filter(o.cocok).length} baris`}
            title={o.hint}
            onClick={() => onPilih(o.id)}
            className={cn(
              "flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors",
              dipilih
                ? "border-primary bg-primary text-primary-foreground"
                : "border-slate-200 bg-white text-slate-600 hover:border-primary hover:text-primary",
            )}
          >
            {o.label}
            <span
              className={cn(
                "rounded-full px-1.5 text-[10px] font-bold tabular-nums",
                dipilih ? "bg-white/25" : "bg-slate-100 text-slate-600",
              )}
            >
              {baris.filter(o.cocok).length}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Satu metrik label/nilai untuk kartu panel admin.
 *
 * Dipakai menggantikan kolom tabel yang terlalu banyak: di layar selebar
 * laptop, tabel 12 kolom hanya bisa dibaca dengan menggeser mendatar, jadi
 * barisnya ditampilkan sebagai kartu berisi metrik 2 kolom.
 */
export function MetrikKartu({
  label,
  nilai,
  className,
}: {
  label: string;
  nilai: ReactNode;
  /**
   * Kelas tambahan untuk kartu ini — dipakai pemanggil yang memerlukan permukaan
   * berbeda (mis. kaca di modal detail pinjaman). Bawaannya tetap kartu netral
   * abu-abu yang sudah dipakai panel-panel lain, jadi tidak ada panel yang
   * berubah tampilannya karena penambahan ini.
   */
  className?: string;
}) {
  return (
    <div
      className={cn("min-w-0 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2", className)}
    >
      <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
        {label}
      </dt>
      <dd className="mt-0.5 break-words text-sm font-medium tabular-nums text-slate-900">
        {nilai}
      </dd>
    </div>
  );
}

export function QueueRow({
  reference,
  date,
  title,
  subtitle,
  status,
  onOpen,
}: {
  reference: string;
  date: string;
  title: string;
  subtitle: string;
  status: ReactNode;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-start justify-between gap-3 px-3 py-4 text-left transition-colors hover:bg-muted/50 active:bg-muted/70 sm:items-center sm:gap-4 sm:px-5"
    >
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{title}</p>
        <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground sm:truncate sm:leading-normal">
          {reference} · {date} · {subtitle}
        </p>
      </div>
      <div className="shrink-0 pt-0.5 sm:flex sm:items-center sm:gap-3">{status}</div>
    </button>
  );
}

/**
 * Placeholder pemuatan berpola untuk panel admin: baris rangka yang
 * menyerupai daftar sungguhan, menggantikan spinner + teks "Memuat…".
 * Tujuannya supaya tidak ada lompatan tata letak saat data tiba, dan agar
 * keadaan memuat terlihat seperti bagian dari produk — bukan jeda kosong.
 * Teksnya tetap disediakan untuk pembaca layar.
 *
 * Bentuknya kini tinggal memanggil `SkeletonBarisDaftar` bersama supaya seluruh
 * aplikasi memakai satu rangka daftar yang sama — tinggi baris, jarak, dan
 * lencananya tidak bisa lagi menyimpang antar panel.
 */
export function PanelMemuat({ baris = 3 }: { baris?: number }) {
  return <SkeletonBarisDaftar baris={baris} />;
}

export function EmptyQueue({
  icon: Icon,
  title,
  deskripsi,
  poin,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  /** Kalimat penjelas; ada bawaan bila tidak diisi. */
  deskripsi?: string;
  /** Daftar singkat apa yang akan muncul di tab ini saat ada data. */
  poin?: string[];
}) {
  return (
    <div className="animate-masuk rounded-2xl border border-dashed border-slate-300 bg-gradient-to-b from-white to-slate-50/70 px-6 py-12 text-center sm:py-14">
      <span className="mx-auto flex size-12 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-500 shadow-sm">
        <Icon className="size-5" />
      </span>
      <p className="mt-4 text-sm font-semibold text-navy">{title}</p>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
        {deskripsi ?? "Antrean akan terisi otomatis saat nasabah mengirim pengajuan."}
      </p>
      {poin && poin.length > 0 && (
        <ul className="mx-auto mt-5 flex max-w-sm flex-col gap-2 text-left">
          {poin.map((item) => (
            <li
              key={item}
              className="flex items-start gap-2 rounded-xl border border-slate-100 bg-white px-3 py-2 text-xs leading-5 text-slate-600"
            >
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
