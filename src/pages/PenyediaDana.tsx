import { useMutation, useQuery } from "convex/react";
import {
  BadgeCheck,
  ChevronDown,
  ChevronUp,
  Coins,
  Eye,
  ExternalLink,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  HandCoins,
  MapPin,
  MoreHorizontal,
  Package,
  Pencil,
  Receipt,
  ShoppingBag,
  RotateCcw,
  Tag,
  UserRound,
  Timer,
  TriangleAlert,
  Upload,
  Wallet,
  XCircle,
} from "lucide-react";
import { Component, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { NotificationBell } from "@/components/notifications/NotificationBell";
import { SkipLink } from "@/components/SkipLink";
import { HAK_CIPTA_PINDAI, PENAFIAN_PINDAI } from "@/lib/branding";
import { RoleDashboardMenu } from "@/components/RoleDashboardMenu";
import { kunciNama, namaHurufBesar, namaRuangan } from "@/lib/nama";
import { VaultLogo } from "@/components/VaultLogo";
import {
  BadgeKepercayaan,
  TampilanJatuhTempo,
  TampilanJatuhTempoRingkas,
} from "@/components/penyediaDana/BadgeKepercayaan";
import {
  PengingatJatuhTempoPendana,
  type BarisPengingatPendana,
} from "@/components/PaymentDueAlert";
import { AturanPerhitungan } from "@/components/penyediaDana/AturanPerhitungan";
import { ChipSkorRisiko } from "@/components/penyediaDana/ChipSkorRisiko";
import { IstilahBantuan } from "@/components/penyediaDana/IstilahBantuan";
import {
  KesehatanPortofolio,
  type AngkaKesehatanPortofolio,
} from "@/components/penyediaDana/KesehatanPortofolio";
import {
  BannerRisikoPendanaan,
  PanelRisikoPendanaan,
} from "@/components/penyediaDana/RisikoPendanaan";
import {
  ANCHOR_RISIKO_PENDANAAN,
  CATATAN_INTERNAL_SINGKAT,
} from "@/lib/teksRisikoPendanaan";
import { AjukanPenempatan } from "@/components/penyediaDana/AjukanPenempatan";
import { PinjamanDidanaiSaya } from "@/components/penyediaDana/PinjamanDidanaiSaya";
import { BannerStatusSetoran } from "@/components/penyediaDana/BannerStatusSetoran";
import { DepositoPendana } from "@/components/penyediaDana/DepositoPendana";
import { PenarikanSaldoPendana } from "@/components/penyediaDana/PenarikanSaldoPendana";
import { PenyediaDanaZeroState } from "@/components/penyediaDana/PenyediaDanaZeroState";
import { BagianLaporan } from "@/pages/penyedia-dana/bagian-laporan";
import { TabLokasi } from "@/pages/penyedia-dana/tab-lokasi";
import { RekapPendanaUnduhan } from "@/components/penyediaDana/RekapPendanaUnduhan";
import { TombolWaPembayaran } from "@/components/penyediaDana/TombolWaPembayaran";
import { TombolKirimRekening } from "@/components/penyediaDana/TombolKirimRekening";
import { KartuSiklusPendana } from "@/components/penyediaDana/KartuSiklusPendana";
import { RingkasanKeuntungan } from "@/components/penyediaDana/RingkasanKeuntungan";
import { RincianPembayaranBulanan } from "@/components/penyediaDana/RincianPembayaranBulanan";
import { DoorprizeWidget } from "@/components/DoorprizeWidget";
import {
  KalkulatorImbalPendana,
  PortofolioPendanaanSection,
} from "@/components/penyediaDana/KalkulatorImbalPendana";
import { SaringanPengajuan } from "@/components/penyediaDana/SaringanPengajuan";
import { PortofolioPendana } from "@/components/penyediaDana/PortofolioPendana";
import { TabelPendana } from "@/components/penyediaDana/TabelPendana";
import {
  DialogBatalkanKeuntungan,
  DialogCatatKeuntungan,
  type TargetKeuntungan,
} from "@/components/penyediaDana/DialogKeuntunganPendana";
import { DialogCatatPelunasan } from "@/components/admin/CatatPelunasanDialog";
import { KepalaFolio } from "@/components/penyediaDana/bagian-folio";
import { FOLIO, nomorFolio } from "@/components/penyediaDana/folio";
import { BatasBagian } from "@/components/penyediaDana/BatasBagian";
import { BagianPersetujuan } from "@/pages/penyedia-dana/bagian-persetujuan";
import {
  BarisNisbahSyariah,
  CatatanSiklus,
} from "@/pages/penyedia-dana/bagian-ringkas";
import { StatusBadge } from "@/components/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { KerangkaRuangPendana, MemuatBaris } from "@/components/ui/loading";
import { TableCell, TableRow } from "@/components/ui/table";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  keStatusTersimpan,
  labelStatusPinjaman,
  LABEL_STATUS_PINJAMAN,
  STATUS_PINJAMAN,
  type StatusPinjaman,
} from "@/lib/statusPinjaman";
import type { RincianPerkiraan } from "@/lib/tabelPendana";
import { aksiKeuntunganPinjaman } from "@/lib/transferPendana";
import type {
  BarisGadai,
  BarisKredit,
  BarisPinjaman,
  LokasiTitik,
} from "@/convex/penyediaDana";
import { useAuth } from "@/hooks/use-auth";
import { quoteKreditBarang } from "@/lib/kredit";
import {
  BULAN_MS,
  PINDAI_PRICING,
  quotePinjaman,
  simulasiBulananPinjaman,
} from "@/lib/loan";
import { ringkasJatuhTempoPendana } from "@/lib/jatuhTempo";
import {
  adaFilter,
  bagiAntreanPinjaman,
  daftarPendana,
  FILTER_PENGAJUAN_KOSONG,
  saringNama,
  saringPengajuan,
  type FilterPengajuan,
} from "@/lib/saringanPengajuan";
import {
  BadgeKredit,
  BadgePseudonim,
  BadgeTransferPendana,
  BarisAngka,
  CatatanTab,
  CatatanTerpotong,
  InfoKartu,
  KartuRingkasan,
  KeadaanKosongDaftar,
  SelLokasi,
  SelPeminjam,
  SelPendana,
  Tabel,
} from "@/pages/penyedia-dana/bagian-umum";
import {
  LABEL_SUMBER,
  coba,
  labelUmur,
  rupiah,
  tanggalRingkas,
  tautanPeta,
  useJamBerjalan,
} from "@/pages/penyedia-dana/format";

/**
 * Ruang Pendana — HANYA BACA.
 *
 * Menampilkan catatan pengajuan Peminjam (pinjaman tunai, gadai, kredit barang)
 * sebagai tabel per kategori kepada akun yang diberi akses lihat saja oleh
 * admin, termasuk pemantau yang masuk dengan kode akses bersama. Peran `dana`
 * dan `pengamat` tetap lihat saja; Super Admin punya dua aksi di sini —
 * mengoreksi data pinjaman, serta mencatat atau membatalkan keuntungan pendana
 * pada pinjaman lunas.
 *
 * Ruang ini juga menampilkan (1) foto BARANG jaminan pada gadai — foto benda,
 * bukan identitas orang — yang diambil hanya saat dialog Detail dibuka, dan
 * (2) titik lokasi terakhir peminjam beserta peta live. NIK, nomor rekening,
 * nomor WhatsApp, dan alamat tetap tidak dikirim sebagai kolom terpisah.
 *
 * Dokumen identitas (KTP, selfie dengan KTP, bukti penghasilan, tanda tangan)
 * TIDAK PERNAH dikirim ke ruang ini: aksesnya hanya untuk tim PINDAI yang
 * berwenang lewat panel admin.
 *
 * Batas yang harus jujur disampaikan: titik lokasi hanya diperbarui selama
 * dashboard peminjam terbuka (±60 detik). Pelacakan saat aplikasi ditutup butuh
 * aplikasi native, jadi yang tampil di sini selalu "terakhir dikirim kapan".
 */

/**
 * Aksi satu baris pinjaman dalam SATU pemicu.
 *
 * Sebelumnya kolom Aksi menumpuk dua sampai empat tombol (Detail, Ubah, Catat
 * untung, Batalkan catatan), sehingga kolom lain terdesak. Isinya dipindahkan
 * ke satu menu "Kelola" dengan pola yang sama seperti Plafon Nasabah. Baris
 * yang hanya punya satu pekerjaan (pendana tanpa hak koreksi, gadai, kredit)
 * tetap memakai tombol Detail tunggal: menu berisi satu item hanya menambah
 * satu klik tanpa menghemat ruang.
 */
function AksiPinjaman({
  nama,
  onDetail,
  onUbah,
  onCatatPelunasan,
  onCatatUntung,
  onBatalkanCatatan,
  penuh = false,
}: {
  nama: string;
  onDetail: () => void;
  onUbah?: () => void;
  /** Tutup pinjaman lewat jalur uang: nominal dihitung server. */
  onCatatPelunasan?: () => void;
  onCatatUntung?: () => void;
  onBatalkanCatatan?: () => void;
  /** Kartu layar sempit: pemicu memenuhi lebar kartu. */
  penuh?: boolean;
}) {
  const jumlahAksi =
    1 +
    (onUbah === undefined ? 0 : 1) +
    (onCatatPelunasan === undefined ? 0 : 1) +
    (onCatatUntung === undefined ? 0 : 1) +
    (onBatalkanCatatan === undefined ? 0 : 1);

  if (jumlahAksi === 1) {
    return (
      <Button
        variant="outline"
        size="sm"
        className={penuh ? "h-11 w-full justify-center" : undefined}
        onClick={onDetail}
      >
        <Eye className="mr-1.5 size-3.5" aria-hidden /> Detail
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="sm"
          className={`gap-1.5 rounded-lg bg-emerald-700 px-2.5 text-xs text-white hover:bg-emerald-800 ${
            penuh ? "h-11 w-full justify-center" : "h-9"
          }`}
          aria-label={`Kelola ${nama}`}
        >
          <MoreHorizontal className="size-4" aria-hidden="true" />
          Kelola
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={onDetail} className="gap-2 py-2">
          <Eye className="size-4 text-muted-foreground" aria-hidden="true" />
          Detail
        </DropdownMenuItem>
        {onUbah !== undefined && (
          <DropdownMenuItem onSelect={onUbah} className="gap-2 py-2">
            <Pencil
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
            Ubah data pinjaman
          </DropdownMenuItem>
        )}
        {onCatatPelunasan !== undefined && (
          <DropdownMenuItem onSelect={onCatatPelunasan} className="gap-2 py-2">
            <HandCoins
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
            Catat pelunasan
          </DropdownMenuItem>
        )}
        {(onCatatUntung !== undefined || onBatalkanCatatan !== undefined) && (
          <DropdownMenuSeparator />
        )}
        {onCatatUntung !== undefined && (
          <DropdownMenuItem onSelect={onCatatUntung} className="gap-2 py-2">
            <Coins
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
            Catat untung
          </DropdownMenuItem>
        )}
        {onBatalkanCatatan !== undefined && (
          <DropdownMenuItem
            onSelect={onBatalkanCatatan}
            className="gap-2 py-2 text-red-700 focus:bg-red-50 focus:text-red-800"
          >
            <XCircle className="size-4" aria-hidden="true" />
            Batalkan catatan
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Kartu pengajuan untuk layar sempit.
 *
 * Di HP tabel 13 kolom tidak mungkin muat tanpa geser mendatar, jadi setiap
 * baris ditampilkan sebagai kartu berisi semua kolom penting, plus satu tombol
 * aksi untuk rincian lengkap. Di layar lebar tabel aslinya tetap dipakai.
 */
function KartuPengajuan({
  nama,
  kode,
  nomorReferensi,
  hanyaReferensi = false,
  status,
  onDetail,
  onUbah,
  onCatatPelunasan,
  onCatatKeuntungan,
  onBatalkanKeuntungan,
  tombolRekening,
  children,
}: {
  nama: string;
  kode: string | null;
  nomorReferensi: string;
  /** Non-admin hanya melihat nomor referensi, tanpa nama atau kode peminjam. */
  hanyaReferensi?: boolean;
  status: React.ReactNode;
  onDetail: () => void;
  /** Hanya diberikan untuk Super Admin — mengoreksi data pinjaman. */
  onUbah?: () => void;
  /** Hanya diberikan untuk Super Admin — menutup pinjaman lewat jalur uang. */
  onCatatPelunasan?: () => void;
  /** Hanya diberikan untuk Super Admin saat keuntungan belum dicatat. */
  onCatatKeuntungan?: () => void;
  /** Hanya diberikan untuk Super Admin saat catatan keuntungan masih berlaku. */
  onBatalkanKeuntungan?: () => void;
  /** Tombol "Kirim rekening" — hanya diisi untuk Super Admin. */
  tombolRekening?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <article className="rounded-lg border border-slate-200 bg-white p-4 transition-colors hover:border-gold/50">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p
            className={
              hanyaReferensi
                ? "break-all font-mono text-sm font-semibold text-slate-900"
                : "truncate font-semibold uppercase text-slate-900"
            }
          >
            {hanyaReferensi ? nomorReferensi : nama}
          </p>
          {!hanyaReferensi && (
            <p className="mt-0.5 font-mono text-xs text-slate-600">
              {nomorReferensi}
            </p>
          )}
        </div>
        <div className="shrink-0">{status}</div>
      </div>
      {!hanyaReferensi && (
        <div className="mt-2">
          <BadgePseudonim kode={kode} />
        </div>
      )}
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3">{children}</dl>
      <div className="mt-4">
        <AksiPinjaman
          nama={hanyaReferensi ? nomorReferensi : nama}
          onDetail={onDetail}
          onUbah={onUbah}
          onCatatPelunasan={onCatatPelunasan}
          onCatatUntung={onCatatKeuntungan}
          onBatalkanCatatan={onBatalkanKeuntungan}
          penuh
        />
        {tombolRekening !== undefined && (
          <div className="mt-2">{tombolRekening}</div>
        )}
      </div>
    </article>
  );
}

function BarisDetail({
  label,
  nilai,
  tebal = false,
}: {
  label: React.ReactNode;
  nilai: React.ReactNode;
  /**
   * Baris finansial: angka dicetak tebal pekat (navy) di atas garis hijau
   * tipis, supaya nominal di boks kanan langsung terbaca sebagai angka uang —
   * bukan tercampur dengan baris identitas di sebelahnya.
   */
  tebal?: boolean;
}) {
  return (
    <div
      className={`flex items-start justify-between gap-4 border-b py-2.5 last:border-0 ${
        tebal ? "border-emerald-100" : "border-slate-100"
      }`}
    >
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={
          tebal
            ? "text-right text-sm font-bold tabular-nums text-navy"
            : "text-right text-sm font-medium text-slate-900"
        }
      >
        {nilai}
      </dd>
    </div>
  );
}

/**
 * Satu kartu metrik pada baris "arus kas" di modal Detail.
 *
 * Dipakai untuk angka yang menyentuh peminjam secara langsung (dana bersih yang
 * ia terima, total pelunasannya), dipisah dari boks finansial supaya alur uang
 * terbaca sebagai langkah, bukan satu daftar. Istilah teknisnya bisa diberi ikon
 * bantuan (`IstilahBantuan`).
 */
function MetricKartu({
  label,
  nilai,
  ikon,
  bantuan,
  nada,
}: {
  label: string;
  nilai: string;
  ikon: React.ReactNode;
  bantuan?: { istilah: string; penjelasan: string };
  nada: "emerald" | "amber" | "slate";
}) {
  const gaya = {
    emerald: "border-emerald-300/70 bg-emerald-50/50 text-emerald-800",
    amber: "border-amber-300/70 bg-amber-50/50 text-amber-900",
    slate: "border-slate-200 bg-white text-navy",
  }[nada];
  return (
    <div className={`rounded-lg border p-3 ${gaya}`}>
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.1em]">
        {ikon}
        {label}
        {bantuan !== undefined && (
          <IstilahBantuan
            istilah={bantuan.istilah}
            penjelasan={bantuan.penjelasan}
          />
        )}
      </p>
      <p className="mt-1.5 text-lg font-bold tabular-nums leading-tight">
        {nilai}
      </p>
    </div>
  );
}

function labelPokok(status: string): string {
  return ["disetujui", "didanai", "lunas"].includes(status)
    ? "Pokok disetujui"
    : "Pokok tercatat";
}

/**
 * Simulasi bulanan satu baris pinjaman memakai snapshot kontraknya.
 * Dipakai daftar (ringkasan tenor) dan detail (rincian penuh) supaya keduanya
 * membaca mesin dan tarif yang sama.
 */
function simulasiBulananBaris(
  row: BarisPinjaman,
  persenBungaDefault: number,
) {
  if (row.tenorBulan === null) return null;
  return coba(() =>
    simulasiBulananPinjaman({
      pokokPinjaman: row.pokokPinjaman,
      tenorBulan: row.tenorBulan as number,
      persenBunga: row.persenBunga ?? persenBungaDefault,
      tarifBulanan: row.tarifBulanan,
    }),
  );
}

function DetailPinjaman({
  row,
  namaTampil,
  hanyaReferensi,
  sekarang,
  persenBungaDefault,
}: {
  row: BarisPinjaman;
  /** Penyamaran nama untuk nama pendana di ruang bersama. */
  namaTampil: (nama: string) => string;
  /** Non-admin hanya melihat nomor referensi, tanpa nama/kode peminjam. */
  hanyaReferensi: boolean;
  /** Jam berjalan halaman — dipakai untuk hitung hari jatuh tempo. */
  sekarang: number;
  /** Tarif cadangan untuk pinjaman lama yang belum menyimpan snapshot bunga. */
  persenBungaDefault: number;
}) {
  const tenorBulan = row.tenorBulan;
  const persenBungaPinjaman = row.persenBunga ?? persenBungaDefault;
  const harian =
    tenorBulan === null
      ? coba(() =>
          quotePinjaman({
            pokokPinjaman: row.pokokPinjaman,
            persenBunga: persenBungaPinjaman,
            cairEkspres: row.cairEkspres ?? undefined,
            tarifBiaya: row.tarifBiaya ?? undefined,
          }),
        )
      : null;
  const bulanan = simulasiBulananBaris(row, persenBungaDefault);
  const danaBersih =
    harian?.danaBersihDitransfer ?? bulanan?.danaDiterima ?? null;
  /**
   * Jatuh tempo memakai `lib/jatuhTempo` — modul yang sama dengan tabel dan
   * kartu, jadi tanggal serta hitung harinya tidak pernah berbeda antar tempat.
   * Jam "sekarang" datang dari halaman (jam berjalan), bukan dibaca di sini,
   * supaya render tetap bisa diuji.
   */
  const tampilanJatuhTempo = ringkasJatuhTempoPendana(row, sekarang);

  return (
    <>
      {/* Dua kolom: identitas peminjam di kiri (netral), angka finansial di
          kanan (hijau muda) — supaya mata tahu di mana membaca "siapa" dan di
          mana membaca "berapa" tanpa menelusuri satu daftar panjang. */}
      <div className="grid gap-3 sm:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-600">
            <UserRound className="size-3.5" aria-hidden />{" "}
            {hanyaReferensi ? "Referensi" : "Identitas"}
          </p>
          <dl className="mt-1.5">
            {!hanyaReferensi && (
              <>
                <BarisDetail
                  label="Nama lengkap"
                  nilai={
                    <span className="uppercase">{namaTampil(row.namaLengkap)}</span>
                  }
                />
                <BarisDetail
                  label="Kode peminjam"
                  nilai={row.kodePeminjam ?? "belum terbit"}
                />
              </>
            )}
            <BarisDetail label="No. referensi" nilai={row.nomorReferensi} />
            <BarisDetail
              label="Skema"
              nilai={
                row.tenorBulan === null
                  ? "Harian"
                  : `Bulanan ${row.tenorBulan} bulan`
              }
            />
            <BarisDetail
              label="Tanggal pengajuan"
              nilai={tanggalRingkas(row.diajukanPada)}
            />
            <BarisDetail
              label="Status"
              nilai={<StatusBadge status={row.status} kind="loan" />}
            />
          </dl>
        </section>

        <section className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800">
            <Coins className="size-3.5" aria-hidden /> Finansial
          </p>
          <dl className="mt-1.5">
            <BarisDetail
              tebal
              label="Nominal diajukan"
              nilai={rupiah(row.pokokDiajukan ?? row.pokokPinjaman)}
            />
            <BarisDetail
              tebal
              label={labelPokok(row.status)}
              nilai={rupiah(row.pokokPinjaman)}
            />
            <BarisDetail
              tebal
              label="Skema"
              nilai={
                row.tenorBulan === null
                  ? `${row.tenorPendanaHari} hari · ${row.persenImbalPendana}% p.p.`
                  : `Bulanan ${row.tenorBulan} bulan · ${
                      bulanan?.persenBungaPerBulan ??
                      persenBungaPinjaman
                    }% bunga/bulan`
              }
            />
            <BarisDetail
              tebal
              label={
                row.tenorBulan === null
                  ? `Marjin pinjaman (bunga ${row.persenImbalPendana}%)`
                  : "Marjin pinjaman dari kontrak"
              }
              nilai={rupiah(row.bunga)}
            />
            <BarisDetail
              tebal
              label="Total uang kembali dari peminjam (pokok + marjin)"
              nilai={rupiah(row.totalLunas)}
            />
            <BarisDetail
              tebal
              label="Porsi platform (13/60 marjin)"
              nilai={rupiah(row.potonganAdmin)}
            />
            <BarisDetail
              tebal
              label="Keuntungan pendana (bersih)"
              nilai={row.pendana === null ? "—" : rupiah(row.keuntunganPendana)}
            />
          </dl>
          {row.pokokDiajukan > row.pokokPinjaman && (
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              Pokok tercatat lebih kecil dari pengajuan awal. Perhitungan
              menggunakan pokok tercatat; status persetujuan tidak berarti dana
              sudah ditransfer.
            </p>
          )}
        </section>
      </div>

      {/* Rincian kontrak bulanan: angsuran, bunga, biaya cicilan, dan jadwal.
          Pendana menilai alokasi dari arus pembayaran ini, bukan dari satu
          angka "tenor pendana 30 hari" yang hanya berlaku untuk skema harian. */}
      {bulanan !== null && tenorBulan !== null && (
        <RincianPembayaranBulanan
          tenorBulan={tenorBulan}
          persenBungaPerBulan={bulanan.persenBungaPerBulan}
          potonganDiMuka={bulanan.potonganDiMuka}
          jadwal={bulanan.jadwal.map((baris) => ({
            bulan: baris.bulan,
            pokok: baris.pokok,
            bunga: baris.bunga,
            biayaAdmin: baris.biayaAdminCicilan,
            total: baris.total,
          }))}
        />
      )}

      {/*
       * Arus kas ringkas: dana bersih yang diterima peminjam dan total
       * pengembalian pendana. Rincian biaya di muka sudah terbaca di blok
       * "Rincian pembayaran" di atas, jadi kartu ini tidak mengulanginya.
       */}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <MetricKartu
          label="Dana Bersih Diterima"
          nilai={danaBersih === null ? "—" : rupiah(danaBersih)}
          ikon={<HandCoins className="size-3.5" aria-hidden />}
          nada="emerald"
        />
        <MetricKartu
          label="Total Uang Kembali dari Peminjam"
          nilai={rupiah(row.totalLunas)}
          ikon={<Wallet className="size-3.5" aria-hidden />}
          nada="slate"
          bantuan={{
            istilah: "total pengembalian pendana",
            penjelasan:
              "Pokok pinjaman ditambah marjin (Imbal Hasil) yang dibayar peminjam. Porsi platform 13/60 dipotong dari marjin; sisanya menjadi keuntungan pendana.",
          }}
        />
      </div>

      <dl className="mt-3 rounded-xl border border-slate-200 bg-white p-4">
        {/* `row.keuntunganAdmin` sengaja tidak ditampilkan lagi: pada model bagi
          hasil PINDAI ia selalu sama dengan `row.potonganAdmin` di atas
          (pendapatan platform = porsi platform 13/60 atas marjin pinjaman),
          jadi menampilkan keduanya berarti
          satu angka muncul dua kali dengan label sama. */}
        <BarisDetail
          label="Tenor pendana"
          nilai={`${row.tenorPendanaHari} hari`}
        />
        <BarisDetail
          label="Jatuh tempo siklus pendana"
          nilai={
            <TampilanJatuhTempo tampilan={tampilanJatuhTempo} align="right" />
          }
        />
        <BarisDetail
          label="Jatuh tempo pinjaman"
          nilai={
            row.jatuhTempoPada === null
              ? "—"
              : tanggalRingkas(row.jatuhTempoPada)
          }
        />
        <BarisDetail
          label="Indeks kepercayaan"
          nilai={
            <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
              <BadgeKepercayaan kepercayaan={row.kepercayaan} tanpaSkor />
              <ChipSkorRisiko skor={row.kepercayaan.skor} />
            </span>
          }
        />
        <p className="border-b border-slate-100 pb-3 text-xs leading-6 text-muted-foreground">
          Dasar penilaian: {row.kepercayaan.alasan.join(" · ")}. Indeks ini
          dihitung PINDAI dari riwayat pinjaman dan kelengkapan data pada
          catatan internal — bukan skor kredit lembaga penilai dan bukan jaminan
          persetujuan.
        </p>
        <BarisDetail label="Keperluan" nilai={row.tujuan} />
        <BarisDetail
          label="Pendana"
          nilai={
            row.pendana === null ? (
              "belum tercatat"
            ) : (
              <span className="uppercase">{namaTampil(row.pendana)}</span>
            )
          }
        />
      </dl>
    </>
  );
}

function DetailGadai({
  row,
  namaTampil,
  hanyaReferensi,
}: {
  row: BarisGadai;
  namaTampil: (nama: string) => string;
  /** Non-admin hanya melihat nomor referensi, tanpa nama/kode peminjam. */
  hanyaReferensi: boolean;
}) {
  return (
    <>
      {!hanyaReferensi && (
        <>
          <BarisDetail
            label="Nama lengkap"
            nilai={<span className="uppercase">{namaTampil(row.namaLengkap)}</span>}
          />
          <BarisDetail
            label="Kode peminjam"
            nilai={row.kodePeminjam ?? "belum terbit"}
          />
        </>
      )}
      <BarisDetail label="No. referensi" nilai={row.nomorReferensi} />
      <BarisDetail label="Kategori" nilai={row.kategori} />
      <BarisDetail label="Barang" nilai={row.deskripsiBarang} />
      <BarisDetail
        label="Nilai taksiran"
        nilai={
          row.nilaiTaksiran === null
            ? "belum ditaksir"
            : rupiah(row.nilaiTaksiran)
        }
      />
      <BarisDetail
        label="Pokok gadai disetujui"
        nilai={row.pokokGadai === null ? "—" : rupiah(row.pokokGadai)}
      />
      <BarisDetail
        label="Sewa modal"
        nilai={
          row.persenSewaModal === null
            ? "—"
            : `${row.persenSewaModal}% / 30 hari`
        }
      />
      <BarisDetail
        label="Sisa pokok berjalan"
        nilai={row.sisaPokok === null ? "—" : rupiah(row.sisaPokok)}
      />
      <BarisDetail
        label="Pendana"
        nilai={row.pendanaNama ?? "Modal platform"}
      />
      <BarisDetail
        label="Sewa modal periode berikutnya"
        nilai={rupiah(row.sewaBerikut)}
      />
      <BarisDetail
        label="Hak pendana atas sewa berikutnya"
        nilai={rupiah(row.porsiPendanaBerikut)}
      />
      <BarisDetail
        label="Porsi platform atas sewa berikutnya"
        nilai={rupiah(row.porsiPlatformBerikut)}
      />
      <BarisDetail
        label="Sudah tercatat untuk pendana"
        nilai={rupiah(row.porsiPendanaTercatat)}
      />
      <BarisDetail
        label="Tanggal pengajuan"
        nilai={tanggalRingkas(row.diajukanPada)}
      />
      <BarisDetail
        label="Status"
        nilai={<StatusBadge status={row.status} kind="pawn" />}
      />
    </>
  );
}

/** Rincian harga kontrak kredit memakai snapshot tarif yang tersimpan. */
function quoteKreditBaris(row: BarisKredit) {
  return coba(() =>
    quoteKreditBarang({
      hargaBarang: row.hargaBarang,
      dpPersen: row.dpPersen,
      tenorBulan: row.tenorBulan,
      marginPersenPerBulan: row.marginPersenPerBulan,
      tarif: row.tarifBulanan,
    }),
  );
}

function DetailKredit({
  row,
  namaTampil,
  hanyaReferensi,
}: {
  row: BarisKredit;
  namaTampil: (nama: string) => string;
  /** Non-admin hanya melihat nomor referensi, tanpa nama/kode peminjam. */
  hanyaReferensi: boolean;
}) {
  const quote = quoteKreditBaris(row);
  const jatuhTempo =
    row.didanaiPada === null
      ? null
      : row.didanaiPada + row.tenorBulan * BULAN_MS;

  return (
    <>
      {!hanyaReferensi && (
        <>
          <BarisDetail
            label="Nama lengkap"
            nilai={<span className="uppercase">{namaTampil(row.namaLengkap)}</span>}
          />
          <BarisDetail
            label="Kode peminjam"
            nilai={row.kodePeminjam ?? "belum terbit"}
          />
        </>
      )}
      <BarisDetail label="No. referensi" nilai={row.nomorReferensi} />
      <BarisDetail
        label="Barang"
        nilai={`${row.namaBarang} · ${row.kategori}`}
      />
      <BarisDetail label="Merchant" nilai={row.merchant} />
      <BarisDetail label="Harga barang" nilai={rupiah(row.hargaBarang)} />
      <BarisDetail
        label="Uang muka"
        nilai={
          quote === null
            ? `${row.dpPersen}%`
            : `${row.dpPersen}% · ${rupiah(quote.dp)}`
        }
      />
      <BarisDetail
        label="Pokok dibiayai"
        nilai={quote === null ? "—" : rupiah(quote.pokokDibiayai)}
      />
      <BarisDetail
        label="Hak pendana (porsi marjin)"
        nilai={quote === null ? "—" : rupiah(quote.imbalHasil)}
      />

      {quote !== null && (
        <RincianPembayaranBulanan
          tenorBulan={quote.jadwal.length}
          persenBungaPerBulan={
            quote.jadwal.length > 0
              ? Math.round(
                  (quote.jadwal[0].margin / quote.pokokDibiayai) * 10000,
                ) / 100
              : row.marginPersenPerBulan
          }
          potonganDiMuka={quote.biayaLayanan}
          uangMuka={quote.dp}
          jadwal={quote.jadwal.map((baris) => ({
            bulan: baris.bulan,
            pokok: baris.pokok,
            bunga: baris.margin,
            biayaAdmin: baris.biayaAdmin,
            total: baris.total,
          }))}
        />
      )}

      <BarisDetail label="Tenor" nilai={`${row.tenorBulan} bulan`} />
      <BarisDetail
        label="Cicilan dibayar"
        nilai={
          row.didanaiPada === null
            ? "belum berjalan"
            : `${row.cicilanDibayar} dari ${row.tenorBulan} bulan`
        }
      />
      <BarisDetail
        label="Jatuh tempo"
        nilai={
          jatuhTempo === null ? "belum didanai" : tanggalRingkas(jatuhTempo)
        }
      />
      <BarisDetail
        label="Pendana"
        nilai={
          row.pendana === null ? (
            "belum tercatat"
          ) : (
            <span className="uppercase">{namaTampil(row.pendana)}</span>
          )
        }
      />
      <BarisDetail
        label="Tanggal pengajuan"
        nilai={tanggalRingkas(row.diajukanPada)}
      />
      <BarisDetail label="Status" nilai={<BadgeKredit status={row.status} />} />
    </>
  );
}

/**
 * Titik lokasi terakhir peminjam pada dialog Detail: koordinat apa adanya,
 * umur titik, peta OpenStreetMap, dan penanda pola koordinat otomatis.
 */
function BagianLokasi({
  lokasi,
  judul,
}: {
  lokasi: LokasiTitik | null;
  /** Nama atau nomor referensi yang dipakai sebagai judul peta. */
  judul: string;
}) {
  const sekarang = useJamBerjalan();

  if (lokasi === null) {
    return (
      <section className="mt-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-4">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-slate-600">
          <MapPin className="size-3.5" aria-hidden /> Lokasi terakhir
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          Belum ada titik lokasi yang pernah dikirim perangkat peminjam ini.
        </p>
      </section>
    );
  }

  const peta = tautanPeta(lokasi.lat, lokasi.lng);
  return (
    <section className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-slate-600">
          <MapPin className="size-3.5" aria-hidden /> Lokasi terakhir
        </p>
        <Badge className="border-0 bg-primary/10 text-accent-foreground">
          {labelUmur(lokasi.waktu, sekarang)}
        </Badge>
      </div>
      <div className="mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
        <iframe
          title={`Peta lokasi terakhir ${judul}`}
          src={peta.embed}
          loading="lazy"
          className="h-52 w-full border-0"
        />
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
          <dt className="text-muted-foreground">Koordinat</dt>
          <dd className="mt-0.5 font-mono tabular-nums">
            {lokasi.lat.toFixed(5)}, {lokasi.lng.toFixed(5)}
          </dd>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
          <dt className="text-muted-foreground">Akurasi dilaporkan</dt>
          <dd className="mt-0.5 tabular-nums">
            ± {Math.round(lokasi.akurasi)} m
          </dd>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
          <dt className="text-muted-foreground">Sumber</dt>
          <dd className="mt-0.5">
            {LABEL_SUMBER[lokasi.sumber] ?? lokasi.sumber}
          </dd>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
          <dt className="text-muted-foreground">Diterima server</dt>
          <dd className="mt-0.5">
            {new Date(lokasi.waktu).toLocaleString("id-ID", {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </dd>
        </div>
      </dl>
      {lokasi.tanda.length > 0 && (
        <p className="mt-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Sistem menandai pola koordinat ini secara otomatis — indikator, bukan
          bukti manipulasi. Buka peta untuk menilai sendiri.
        </p>
      )}
      <a
        href={peta.penuh}
        target="_blank"
        rel="noreferrer"
        className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
      >
        Buka peta lebih besar <ExternalLink className="size-3" aria-hidden />
      </a>
    </section>
  );
}

/**
 * Berkas NON-IDENTITAS pada dialog Detail: foto barang jaminan gadai. Diminta
 * hanya saat dialog dibuka.
 *
 * Dokumen identitas peminjam sengaja tidak dirender di sini meski server kelak
 * mengirimkannya: ruang pendana bukan pihak yang berwenang atas KTP,
 * selfie, NIK, atau tanda tangan.
 */
function BagianBerkas({
  jenis,
  id,
  boleh,
}: {
  jenis: IsiDetail["jenis"];
  id: string;
  /** Hanya akun pendana beremail/admin — sesi kode bersama tidak. */
  boleh: boolean;
}) {
  // Query di-skip (bukan hanya disembunyikan) untuk sesi kode akses bersama:
  // server juga menolaknya, jadi tidak ada berkas yang pernah terkirim ke sana.
  const data = useQuery(
    api.penyediaDana.berkasPengajuan,
    boleh ? { jenis, id } : ("skip" as const),
  );

  return (
    <section className="mt-5 border-t border-slate-200 pt-4">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-slate-600">
        <FileText className="size-3.5" aria-hidden /> Berkas pengajuan
      </p>
      {!boleh ? (
        <p className="mt-2 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs leading-5 text-slate-600">
          <Lock
            className="mt-0.5 size-3.5 shrink-0 text-slate-600"
            aria-hidden
          />
          Berkas non-identitas (mis. foto barang jaminan) hanya dibuka untuk
          akun pendana beremail yang ditunjuk admin. Sesi kode akses bersama
          dapat melihat angka pengajuan dan lokasi, tetapi tidak berkas apa pun.
        </p>
      ) : data === undefined ? (
        <MemuatBaris teks="Memuat berkas…" className="mt-2" />
      ) : data === null ? (
        <p className="mt-2 text-sm text-muted-foreground">
          Berkas pengajuan ini tidak ditemukan.
        </p>
      ) : (
        <>
          {data.catatan !== null && (
            <p className="mt-2 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-5 text-muted-foreground">
              {data.catatan}
            </p>
          )}
          {data.berkas.length > 0 && (
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              {data.berkas.map((b) => (
                <a
                  key={b.label}
                  href={b.url}
                  target="_blank"
                  rel="noreferrer"
                  className="group overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:border-primary/40"
                >
                  <img
                    src={b.url}
                    alt={`Berkas ${b.label}`}
                    loading="lazy"
                    decoding="async"
                    className="h-32 w-full bg-slate-50 object-contain"
                  />
                  <span className="flex items-center justify-between gap-2 border-t border-slate-100 px-3 py-2 text-xs font-medium">
                    {b.label}
                    <ExternalLink
                      className="size-3 text-muted-foreground group-hover:text-primary"
                      aria-hidden
                    />
                  </span>
                </a>
              ))}
            </div>
          )}
          <p className="mt-3 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs leading-5 text-slate-600">
            <Lock
              className="mt-0.5 size-3.5 shrink-0 text-slate-600"
              aria-hidden
            />
            Dokumen identitas peminjam (KTP, selfie dengan KTP, bukti
            penghasilan, tanda tangan) tidak dibagikan ke ruang pendana.
            Peninjauannya dilakukan tim PINDAI yang berwenang, dengan penanda
            air, di panel admin.
          </p>
        </>
      )}
    </section>
  );
}

/** Nama kategori produk untuk badge kepala modal Detail. */
const LABEL_KATEGORI: Record<IsiDetail["jenis"], string> = {
  pinjaman: "Pinjaman tunai",
  gadai: "Gadai barang",
  kredit: "Kredit barang",
};

type IsiDetail =
  | { jenis: "pinjaman"; row: BarisPinjaman }
  | { jenis: "gadai"; row: BarisGadai }
  | { jenis: "kredit"; row: BarisKredit };

/**
 * Isi dialog Detail: angka pengajuan, titik lokasi terakhir, lalu berkas.
 * Dipisah sebagai komponen sendiri supaya query berkas hanya dibuat saat
 * dialog benar-benar terbuka (aturan hooks melarang pemanggilan bersyarat).
 */
function IsiDialog({
  detail,
  bolehBerkas,
  namaTampil,
  hanyaReferensi,
  sekarang,
  persenBungaDefault,
}: {
  detail: IsiDetail;
  bolehBerkas: boolean;
  namaTampil: (nama: string) => string;
  /** Non-admin hanya melihat nomor referensi, tanpa nama/kode peminjam. */
  hanyaReferensi: boolean;
  /** Jam berjalan halaman — diteruskan ke tampilan jatuh tempo. */
  sekarang: number;
  persenBungaDefault: number;
}) {
  return (
    <>
      <div>
        {detail.jenis === "pinjaman" && (
          <DetailPinjaman
            row={detail.row}
            namaTampil={namaTampil}
            hanyaReferensi={hanyaReferensi}
            sekarang={sekarang}
            persenBungaDefault={persenBungaDefault}
          />
        )}
        {detail.jenis === "gadai" && (
          <DetailGadai
            row={detail.row}
            namaTampil={namaTampil}
            hanyaReferensi={hanyaReferensi}
          />
        )}
        {detail.jenis === "kredit" && (
          <DetailKredit
            row={detail.row}
            namaTampil={namaTampil}
            hanyaReferensi={hanyaReferensi}
          />
        )}
      </div>
      <BagianLokasi
        lokasi={detail.row.lokasi}
        judul={
          hanyaReferensi
            ? detail.row.nomorReferensi
            : namaTampil(detail.row.namaLengkap)
        }
      />
      <BagianBerkas
        jenis={detail.jenis}
        id={detail.row._id}
        boleh={bolehBerkas}
      />
    </>
  );
}

/** Layar untuk akun yang belum diberi akses lihat saja. */
function AksesTerbatas() {
  return (
    <section className="animate-masuk mx-auto max-w-2xl rounded-lg border border-slate-200 bg-white p-6 text-center sm:p-10">
      <span className="mx-auto flex size-12 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
        <Lock className="size-5" />
      </span>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">
        Ruang pendana bersifat terbatas
      </h1>
      <p className="mt-3 text-sm leading-7 text-muted-foreground">
        Akses lihat saja hanya diberikan admin PINDAI kepada akun tertentu. Akun
        Anda belum terdaftar; hubungi tim operasional bila Anda membutuhkan
        akses ini.
      </p>
      <p className="mx-auto mt-4 max-w-md rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-600">
        <KeyRound className="mr-1.5 inline size-3.5 align-[-2px] text-primary" />
        Tim pemantau memakai <strong>kode akses bersama</strong> dari admin —
        masuk lewat halaman kode akses, bukan lewat akun email.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button asChild>
          <Link to="/akses-bersama">Masuk dengan kode akses bersama</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/dashboard">Buka dashboard Peminjam</Link>
        </Button>
        <Button asChild variant="ghost">
          <Link to="/">Kembali ke beranda</Link>
        </Button>
      </div>
    </section>
  );
}

/**
 * Batas error khusus ruang ini: bila salah satu query gagal (mis. sesi akses
 * lihat-saja sudah diputus admin sementara halaman masih terbuka), pengunjung
 * menerima pesan yang jelas beserta jalan keluarnya — bukan halaman kendala
 * sistem aplikasi.
 */
class BatasRuang extends Component<
  { children: ReactNode },
  { pesan: string | null }
> {
  state: { pesan: string | null } = { pesan: null };

  static getDerivedStateFromError(error: Error) {
    return { pesan: error.message };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(
      "[PINDAI] Ruang pendana gagal dibuka:",
      error,
      info.componentStack,
    );
  }

  render() {
    if (this.state.pesan === null) return this.props.children;
    return <RuangGagal pesan={this.state.pesan} />;
  }
}

function RuangGagal({ pesan }: { pesan: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 text-slate-900 sm:px-6">
      <section className="animate-masuk w-full max-w-lg rounded-lg border border-slate-200 bg-white p-6 text-center sm:p-8">
        <span className="mx-auto flex size-12 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
          <Lock className="size-5" />
        </span>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">
          Ruang pendana belum bisa dibuka
        </h1>
        <p className="mt-3 text-sm leading-7 text-muted-foreground">
          Sesi akses lihat-saja Anda mungkin sudah diputus admin atau kode akses
          bersama sudah diganti. Tidak ada data yang berubah — ruang ini hanya
          membaca. Minta kode terbaru dari admin lalu masuk lagi.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button onClick={() => window.location.reload()}>
            <RotateCcw className="mr-1.5 size-4" aria-hidden /> Muat ulang
            halaman
          </Button>
          <Button asChild variant="outline">
            <Link to="/akses-bersama">Masuk dengan kode akses bersama</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link to="/">Kembali ke beranda</Link>
          </Button>
        </div>
        {import.meta.env.DEV && (
          <p className="mt-5 break-words rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-2 text-left font-mono text-xs text-slate-600">
            Detail teknis (mode pengembangan): {pesan}
          </p>
        )}
      </section>
    </main>
  );
}

/**
 * Isi tab pinjaman: kartu per peminjam di layar sempit, tabel penuh di layar
 * lebar. Dipakai bersama oleh tab "Pinjaman" (belum lunas) dan tab "Lunas"
 * supaya keduanya tampil identik tanpa menggandakan markup.
 */
function DaftarPinjaman({
  rows,
  sekarang,
  onDetail,
  onUbah,
  onCatatPelunasan,
  onCatatKeuntungan,
  onBatalkanKeuntungan,
  namaTampil,
  hanyaReferensi = false,
  persenBungaDefault,
  kirimRekening = false,
}: {
  rows: BarisPinjaman[];
  sekarang: number;
  /** Tarif cadangan untuk baris lama tanpa snapshot bunga. */
  persenBungaDefault: number;
  onDetail: (row: BarisPinjaman) => void;
  /** Hanya diisi untuk Super Admin (koreksi data pinjaman). */
  onUbah?: (row: BarisPinjaman) => void;
  /**
   * Hanya diisi untuk Super Admin: menutup pinjaman berjalan lewat jalur yang
   * menulis uang. Server tetap hanya membukanya untuk pinjaman berstatus
   * Didanai, jadi tombolnya muncul pada baris yang memang bisa dilunasi.
   */
  onCatatPelunasan?: (row: BarisPinjaman) => void;
  /** Hanya diisi untuk Super Admin: catat keuntungan yang belum tercatat. */
  onCatatKeuntungan?: (row: BarisPinjaman) => void;
  /** Hanya diisi untuk Super Admin: batalkan catatan yang masih berlaku. */
  onBatalkanKeuntungan?: (row: BarisPinjaman) => void;
  /** Penyamaran nama pendana untuk ruang bersama. */
  namaTampil: (nama: string) => string;
  /** Non-admin hanya melihat nomor referensi, tanpa nama/kode peminjam. */
  hanyaReferensi?: boolean;
  /**
   * Tampilkan tombol "Kirim rekening" per baris. Hanya untuk Super Admin dan
   * hanya pada pinjaman berjalan: nomor peminjam tidak pernah dikirim ke
   * pembaca lain (lihat `RuangPendana` di convex/penyediaDana).
   */
  kirimRekening?: boolean;
}) {
  /**
   * Jatuh tempo satu baris — dihitung sekali per baris dan dihitung ulang
   * ketika jam halaman berjalan (60 detik), sehingga lencana "Terlambat n hari"
   * ikut menua tanpa perlu muat ulang.
   */
  const jatuhTempo = (row: BarisPinjaman) =>
    ringkasJatuhTempoPendana(row, sekarang);
  const bulanan = (row: BarisPinjaman) =>
    simulasiBulananBaris(row, persenBungaDefault);

  /**
   * Aksi keuntungan mengikuti aturan murni `aksiKeuntunganPinjaman`: hanya
   * pinjaman lunas berpendana, dan catatan yang masih berlaku ditawari
   * pembatalan. Handler-nya sendiri hanya diberikan kepada Super Admin.
   */
  /** Tombol rekening per baris — satu definisi, dipakai kartu & tabel. */
  const tombolRekening = (row: BarisPinjaman): React.ReactNode =>
    kirimRekening ? (
      <TombolKirimRekening
        nama={namaTampil(row.namaLengkap)}
        loanId={row._id}
        referensi={row.nomorReferensi}
        jatuhTempoPada={row.jatuhTempoPada}
      />
    ) : undefined;

  /**
   * Pemicu "Catat pelunasan" per baris — hanya untuk pinjaman yang masih
   * berjalan, karena server menolak status lain.
   */
  const aksiPelunasan = (row: BarisPinjaman) =>
    onCatatPelunasan !== undefined && row.status === "didanai"
      ? () => onCatatPelunasan(row)
      : undefined;

  const aksiKeuntungan = (row: BarisPinjaman) => {
    const aksi = aksiKeuntunganPinjaman({
      status: row.status,
      adaPendana: row.pendana !== null,
      transfer: row.transfer,
    });
    return {
      catat:
        aksi === "catat" && onCatatKeuntungan !== undefined
          ? () => onCatatKeuntungan(row)
          : undefined,
      batal:
        aksi === "batalkan" && onBatalkanKeuntungan !== undefined
          ? () => onBatalkanKeuntungan(row)
          : undefined,
    };
  };

  return (
    <>
      {/* Layar sempit: kartu per peminjam — semua rincian tanpa geser mendatar. */}
      <div className="space-y-3 lg:hidden">
        {rows.map((row) => (
          <KartuPengajuan
            key={row._id}
            nama={namaTampil(row.namaLengkap)}
            kode={row.kodePeminjam}
            nomorReferensi={row.nomorReferensi}
            hanyaReferensi={hanyaReferensi}
            status={<StatusBadge status={row.status} kind="loan" />}
            onDetail={() => onDetail(row)}
            onUbah={onUbah === undefined ? undefined : () => onUbah(row)}
            onCatatPelunasan={aksiPelunasan(row)}
            onCatatKeuntungan={aksiKeuntungan(row).catat}
            onBatalkanKeuntungan={aksiKeuntungan(row).batal}
            tombolRekening={tombolRekening(row)}
          >
            <InfoKartu label="Nominal diajukan">
              {rupiah(row.pokokDiajukan ?? row.pokokPinjaman)}
            </InfoKartu>
            <InfoKartu label={labelPokok(row.status)}>
              {rupiah(row.pokokPinjaman)}
            </InfoKartu>
            <InfoKartu label={`Imbal Hasil ${row.persenImbalPendana}%`}>
              {rupiah(row.bunga)}
            </InfoKartu>
            <InfoKartu label="Total pengembalian">
              {rupiah(row.totalLunas)}
            </InfoKartu>
            <InfoKartu label="Tenor">
              {row.tenorBulan === null ? (
                `${row.tenorPendanaHari} hari`
              ) : (
                <>
                  Bulanan {row.tenorBulan} bulan
                  {bulanan(row) !== null && (
                    <span className="mt-0.5 block text-xs font-normal text-slate-600">
                      Angsuran {rupiah(bulanan(row)!.cicilanPerBulan)} / bulan
                    </span>
                  )}
                </>
              )}
            </InfoKartu>
            <InfoKartu label="Jatuh tempo siklus">
              <TampilanJatuhTempoRingkas tampilan={jatuhTempo(row)} />
            </InfoKartu>
            <InfoKartu label="Kepercayaan peminjam">
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <BadgeKepercayaan
                  kepercayaan={row.kepercayaan}
                  tampilkanRingkas
                  tanpaSkor
                />
                <ChipSkorRisiko skor={row.kepercayaan.skor} />
              </span>
            </InfoKartu>
            <InfoKartu label="Tanggal">
              {tanggalRingkas(row.diajukanPada)}
            </InfoKartu>
            <InfoKartu label="Pendana">
              {row.pendana === null ? "—" : namaTampil(row.pendana)}
              {row.pendana !== null && row.pendanaanLuarAplikasi && (
                <span className="mt-1 block text-xs font-normal text-slate-600">
                  Dana di luar aplikasi · keuntungan lewat transfer
                </span>
              )}
            </InfoKartu>
            <InfoKartu label="Keuntungan pendana">
              {row.pendana === null ? "—" : rupiah(row.keuntunganPendana)}
            </InfoKartu>
            <InfoKartu label="Porsi platform (13/60 marjin)">
              {row.pendana === null ? "—" : rupiah(row.potonganAdmin)}
            </InfoKartu>
            <InfoKartu label="Transfer keuntungan">
              {row.pendana === null ? (
                "—"
              ) : row.status !== "lunas" ? (
                <span className="text-muted-foreground">menunggu lunas</span>
              ) : (
                <BadgeTransferPendana ringkas={row.transfer} />
              )}
            </InfoKartu>
            <InfoKartu label="Lokasi">
              {row.lokasi === null
                ? "belum ada titik"
                : labelUmur(row.lokasi.waktu, sekarang)}
            </InfoKartu>
          </KartuPengajuan>
        ))}
      </div>
      <div className="hidden lg:block">
        <Tabel
          head={[
            hanyaReferensi ? "No. referensi" : "Peminjam",
            "Pengajuan & tenor",
            "Kewajiban & biaya",
            "Jatuh tempo siklus",
            "Tanggal",
            "Status",
            "Pendana",
            "Lokasi",
            "Aksi",
          ]}
        >
          {rows.map((row) => (
            <TableRow key={row._id}>
              <SelPeminjam
                nama={namaTampil(row.namaLengkap)}
                kode={row.kodePeminjam}
                referensi={row.nomorReferensi}
                kepercayaan={row.kepercayaan}
                hanyaReferensi={hanyaReferensi}
              />
              <TableCell className="align-top tabular-nums">
                <p className="font-semibold text-slate-900">
                  {rupiah(row.pokokPinjaman)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Diajukan {rupiah(row.pokokDiajukan ?? row.pokokPinjaman)} ·{" "}
                  {labelPokok(row.status)}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  {row.tenorBulan === null
                    ? `Tenor pendana ${row.tenorPendanaHari} hari`
                    : `Bulanan ${row.tenorBulan} bulan`}
                </p>
                {bulanan(row) !== null && (
                  <p className="mt-1 text-xs font-medium text-emerald-700">
                    Angsuran {rupiah(bulanan(row)!.cicilanPerBulan)} / bulan
                  </p>
                )}
                {row.pokokDiajukan > row.pokokPinjaman && (
                  <Badge variant="outline" className="mt-2 text-xs">
                    Nominal dikurangi
                  </Badge>
                )}
              </TableCell>
              <TableCell className="align-top tabular-nums">
                <p className="font-medium text-slate-800">
                  {rupiah(row.totalLunas)}
                </p>
                <p className="mt-1 text-xs text-emerald-700">
                  Yield {row.persenImbalPendana}% p.p. {rupiah(row.bunga)}
                </p>
                <p className="mt-1 text-xs text-amber-700">
                  Porsi platform 13/60 dari marjin{" "}
                  {row.pendana === null ? "—" : rupiah(row.potonganAdmin)}
                </p>
              </TableCell>
              <TableCell className="align-top">
                <TampilanJatuhTempo tampilan={jatuhTempo(row)} />
                {row.jatuhTempoPada !== null && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Pinjaman {tanggalRingkas(row.jatuhTempoPada)}
                  </p>
                )}
              </TableCell>
              <TableCell className="align-top text-slate-600">
                {tanggalRingkas(row.diajukanPada)}
              </TableCell>
              <TableCell className="align-top">
                <StatusBadge status={row.status} kind="loan" />
              </TableCell>
              <TableCell className="align-top">
                {row.pendana === null ? (
                  <span className="text-slate-600">—</span>
                ) : (
                  <>
                    <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-medium uppercase text-slate-800">
                      <Wallet className="size-3 shrink-0" aria-hidden />
                      <span className="truncate">
                        {namaTampil(row.pendana)}
                      </span>
                    </span>
                    <p className="mt-1 text-xs font-semibold text-emerald-700">
                      Untung {rupiah(row.keuntunganPendana)}
                    </p>
                    {row.pendanaanLuarAplikasi && (
                      <p className="mt-1 text-xs text-slate-600">
                        Dana di luar aplikasi
                      </p>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {row.status !== "lunas" ? (
                        "transfer menunggu lunas"
                      ) : (
                        <BadgeTransferPendana ringkas={row.transfer} />
                      )}
                    </p>
                  </>
                )}
              </TableCell>
              <SelLokasi lokasi={row.lokasi} sekarang={sekarang} />
              <TableCell className="align-top">
                <div className="flex flex-wrap items-start gap-2">
                  <AksiPinjaman
                    nama={namaTampil(row.namaLengkap)}
                    onDetail={() => onDetail(row)}
                    onUbah={onUbah === undefined ? undefined : () => onUbah(row)}
                    onCatatPelunasan={aksiPelunasan(row)}
                    onCatatUntung={aksiKeuntungan(row).catat}
                    onBatalkanCatatan={aksiKeuntungan(row).batal}
                  />
                  {/* Tombol ikon saja: kolom Aksi harus tetap muat satu baris
                      walau ada dua pemicu. Label lengkapnya ada di aria-label
                      dan tooltip bawaan peramban. */}
                  {kirimRekening && (
                    <TombolKirimRekening
                      nama={namaTampil(row.namaLengkap)}
                      loanId={row._id}
                      referensi={row.nomorReferensi}
                      jatuhTempoPada={row.jatuhTempoPada}
                      ikonSaja
                    />
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </Tabel>
      </div>
    </>
  );
}

/**
 * Koreksi data pinjaman — khusus Super Admin.
 *
 * Ruang pendana tetap "lihat saja" untuk peran `dana` dan `pengamat`:
 * tombol Ubah tidak pernah muncul untuk mereka. Server tetap penjaga utama —
 * `ubahDataPinjaman` mewajibkan Super Admin dengan sesi TOTP terverifikasi,
 * mencatat setiap perubahan ke Audit Trail (catatan koreksi opsional), dan
 * menolak pinjaman yang sudah lunas.
 */
function DialogUbahPinjaman({
  row,
  onClose,
}: {
  row: BarisPinjaman | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={row !== null}
      onOpenChange={(open) => (open ? undefined : onClose())}
    >
      <DialogContent className="w-full gap-0 overflow-hidden rounded-lg border border-gold/40 bg-white p-0 sm:max-w-2xl">
        {/* Kepala modal hijau tipis + badge kategori produk di pojok kiri atas. */}
        <div className="border-b border-gold/40 bg-slate-50/70 px-5 py-4 sm:px-6">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-white px-2 py-0.5 text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800">
            <Tag className="size-3" aria-hidden /> {LABEL_KATEGORI.pinjaman}
          </span>
          <DialogHeader className="mt-2 gap-1.5">
            <DialogTitle className="text-lg text-navy">
              Ubah data pinjaman
            </DialogTitle>
            <DialogDescription className="text-xs leading-5">
              Koreksi catatan internal PINDAI — termasuk menetapkan siapa
              pendananya. Tidak ada uang yang berpindah dan pencairan tetap di
              luar aplikasi; setiap perubahan masuk audit trail (catatan koreksi
              boleh dikosongkan).
            </DialogDescription>
          </DialogHeader>
        </div>
        {row !== null && (
          <FormUbahPinjaman key={row._id} row={row} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function FormUbahPinjaman({
  row,
  onClose,
}: {
  row: BarisPinjaman;
  onClose: () => void;
}) {
  // Kandidat pendana = SEMUA akun yang pernah menjadi pendana (termasuk
  // pendana lama tanpa peran aktif), bukan hanya akun berperan `dana`.
  const kandidatQ = useQuery(api.penyediaDana.kandidatPendana, {});
  const simpan = useMutation(api.penyediaDana.ubahDataPinjaman);
  // Status dipindahkan lewat mutation yang SAMA dengan panel admin
  // (`loans.ubahStatusPinjaman`) supaya kedua tempat selalu menampilkan status
  // yang sama, satu audit, dan satu pesan WhatsApp.
  const ubahStatus = useMutation(api.loans.ubahStatusPinjaman);
  // Sentinel NON-kosong: Radix Select menolak `<SelectItem value="">`
  // (melempar saat dropdown dibuka), jadi "tidak diubah" memakai penanda sendiri.
  const TETAP = "__tetap";
  const LEPAS = "__lepas";
  const TETAP_STATUS = "__tetap_status";
  const [pendana, setPendana] = useState(TETAP);
  const [statusBaru, setStatusBaru] = useState<string>(TETAP_STATUS);
  const [namaPeminjam, setNamaPeminjam] = useState(
    namaHurufBesar(row.namaLengkap),
  );
  const [tujuan, setTujuan] = useState(row.tujuan);
  const [tenorHari, setTenorHari] = useState(String(row.tenorHari));
  const [tenorBulan, setTenorBulan] = useState(
    row.tenorBulan === null ? "harian" : String(row.tenorBulan),
  );
  const [pokok, setPokok] = useState(String(row.pokokPinjaman));
  const [busy, setBusy] = useState(false);

  /** Gaya seragam medan form: sudut lembut, tepi slate, cincin fokus hijau. */
  const KELAS_MEDAN =
    "rounded-xl border-slate-300 focus-visible:border-emerald-500 focus-visible:ring-2 focus-visible:ring-emerald-500/30";

  const kandidat = kandidatQ?.rows ?? [];
  const nominalTerkunci = row.status === "didanai" || row.status === "lunas";
  const bolehLepas = !nominalTerkunci && row.didanaiPada === null;

  const kirim = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const tenorAwal =
      row.tenorBulan === null ? "harian" : String(row.tenorBulan);
    // Angka yang tidak valid tidak pernah dikirim: biarkan server menolak hanya
    // bila admin memang mengisi nilai, bukan saat kolomnya kosong.
    const hariBaru = Number(tenorHari);
    const pokokBaru = Number(pokok);
    const nominalBaru =
      !nominalTerkunci &&
      Number.isFinite(pokokBaru) &&
      pokokBaru !== row.pokokPinjaman
        ? pokokBaru
        : null;
    const gantiStatus = statusBaru !== TETAP_STATUS;
    setBusy(true);
    const perubahan: string[] = [];
    try {
      // 1) Status pinjaman lebih dulu (bila dipilih) — inilah pintu yang sama
      //    dengan panel admin. Nominal ikut dikirim di sini karena server
      //    menolaknya setelah dana ditandai tersalurkan.
      if (gantiStatus) {
        const kanonik = statusBaru as StatusPinjaman;
        await ubahStatus({
          loanId: row._id,
          status: kanonik,
          ...(nominalBaru === null ? {} : { pokokDisetujui: nominalBaru }),
        });
        perubahan.push(`status → ${LABEL_STATUS_PINJAMAN[kanonik]}`);
      }
      // 2) Koreksi catatan lain: pendana, tujuan, tenor — dan nominal bila
      //    statusnya tidak ikut berpindah (agar tidak dikirim dua kali).
      const hasil = await simpan({
        loanId: row._id,
        ...(pendana === TETAP
          ? {}
          : pendana === LEPAS
            ? { pendanaEmail: null }
            : { pendanaUserId: pendana as Id<"users"> }),
        // Nama peminjam hanya dikirim bila benar-benar diubah (perbaikan typo).
        ...(namaPeminjam.trim() !== namaHurufBesar(row.namaLengkap).trim()
          ? { namaPeminjam: namaPeminjam.trim() }
          : {}),
        ...(tujuan.trim() !== row.tujuan ? { tujuan: tujuan.trim() } : {}),
        ...(tenorBulan === "harian" &&
        Number.isFinite(hariBaru) &&
        hariBaru !== row.tenorHari
          ? { tenorHari: hariBaru }
          : {}),
        ...(tenorBulan !== tenorAwal
          ? { tenorBulan: tenorBulan === "harian" ? null : Number(tenorBulan) }
          : {}),
        ...(nominalBaru !== null && !gantiStatus
          ? { pokokDisetujui: nominalBaru }
          : {}),
      });
      perubahan.push(...hasil.perubahan);
      toast.success(
        perubahan.length === 0
          ? "Tidak ada perubahan yang disimpan."
          : `Tersimpan: ${perubahan.join(", ")}`,
      );
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal menyimpan perubahan.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="flex max-h-[75dvh] flex-col" onSubmit={kirim}>
      <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs leading-6 text-slate-700">
          <span className="font-medium uppercase text-slate-700">
            {namaHurufBesar(row.namaLengkap)}
          </span>{" "}
          · <span className="font-mono">{row.nomorReferensi}</span>
          <br />
          Pokok tercatat {rupiah(row.pokokPinjaman)} · diajukan{" "}
          {rupiah(row.pokokDiajukan ?? row.pokokPinjaman)} · pendana sekarang{" "}
          {row.pendana ?? "belum ada"}
        </div>

        <div className="space-y-2">
          <Label htmlFor="ubah-status">Status pinjaman</Label>
          <Select
            value={statusBaru}
            onValueChange={setStatusBaru}
            disabled={row.status === "lunas"}
          >
            <SelectTrigger id="ubah-status" className={`w-full ${KELAS_MEDAN}`}>
              <SelectValue placeholder="Tidak diubah" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TETAP_STATUS}>Tidak diubah</SelectItem>
              {STATUS_PINJAMAN.filter(
                (s) => s !== "lunas" && keStatusTersimpan(s) !== row.status,
              ).map((s) => (
                <SelectItem key={s} value={s}>
                  {LABEL_STATUS_PINJAMAN[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs leading-5 text-muted-foreground">
            {row.status === "lunas"
              ? "Pinjaman sudah lunas — posisinya ditutup dan statusnya tidak dapat diubah lagi."
              : `Status sekarang: ${labelStatusPinjaman(row.status)}. Perubahan status memakai pintu yang sama dengan panel admin: peminjam menerima kabar WhatsApp berisi status dan catatan di atas (boleh dikosongkan). Pelunasan dicatat dari detail pinjaman lewat tombol Catat pelunasan.`}
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="ubah-pendana">Pendana</Label>
          <Select value={pendana} onValueChange={setPendana}>
            <SelectTrigger
              id="ubah-pendana"
              className={`w-full ${KELAS_MEDAN}`}
            >
              <SelectValue placeholder="Tidak diubah" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TETAP}>Tidak diubah</SelectItem>
              {kandidat.map((r) => (
                <SelectItem key={r.userId} value={r.userId}>
                  {r.nama}
                  {r.email ? ` — ${r.email}` : ""}
                  {r.aksesAktif ? "" : " (pendana lama)"}
                </SelectItem>
              ))}
              <SelectItem value={LEPAS} disabled={!bolehLepas}>
                Lepas pendana (tanpa pemilik dana)
              </SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs leading-5 text-muted-foreground">
            {kandidatQ === undefined
              ? "Memuat daftar pendana… "
              : kandidat.length === 0
                ? "Belum ada akun yang pernah menjadi pendana. "
                : "Daftar ini berisi semua akun yang pernah menjadi pendana, termasuk pendana lama. "}
            {bolehLepas
              ? "Pinjaman ini belum ditandai tersalurkan, jadi pendananya boleh dilepas."
              : "Pendana tidak dapat dilepas setelah dana ditandai tersalurkan — pilih penggantinya."}
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="ubah-nama-peminjam">Nama peminjam</Label>
          <Input
            id="ubah-nama-peminjam"
            value={namaPeminjam}
            onChange={(e) => setNamaPeminjam(e.target.value)}
            maxLength={120}
            className={`uppercase ${KELAS_MEDAN}`}
          />
          <p className="text-xs leading-5 text-muted-foreground">
            Nama pada catatan pinjaman ini. Perbaiki bila ada salah tulis —
            disimpan HURUF BESAR dan langsung dipakai di seluruh layar.
            Identitas lain (NIK, WhatsApp, foto KTP) disunting lewat menu Data
            Diri nasabah.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="ubah-tujuan">Tujuan pinjaman</Label>
          <Input
            id="ubah-tujuan"
            value={tujuan}
            onChange={(e) => setTujuan(e.target.value)}
            maxLength={500}
            className={KELAS_MEDAN}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="ubah-tenor-bulan">Skema tenor</Label>
            <Select value={tenorBulan} onValueChange={setTenorBulan}>
              <SelectTrigger
                id="ubah-tenor-bulan"
                className={`w-full ${KELAS_MEDAN}`}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="harian">Harian</SelectItem>
                {[1, 3, 6, 12, 24].map((bulan) => (
                  <SelectItem key={bulan} value={String(bulan)}>
                    {bulan} bulan
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ubah-tenor-hari">Tenor harian (hari)</Label>
            <Input
              id="ubah-tenor-hari"
              type="number"
              min={1}
              max={365}
              value={tenorHari}
              disabled={tenorBulan !== "harian"}
              onChange={(e) => setTenorHari(e.target.value)}
              className={KELAS_MEDAN}
            />
            <p className="text-xs leading-5 text-muted-foreground">
              Mengubah tenor menggeser jatuh tempo pinjaman. Siklus pendana
              tetap 30 hari sejak pendanaan.
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="ubah-pokok">Pokok disetujui (Rp)</Label>
          <Input
            id="ubah-pokok"
            type="number"
            min={1}
            value={pokok}
            disabled={nominalTerkunci}
            onChange={(e) => setPokok(e.target.value)}
            className={KELAS_MEDAN}
          />
          <p className="text-xs leading-5 text-muted-foreground">
            {nominalTerkunci
              ? "Nominal tidak dapat diubah: dana pinjaman ini sudah ditandai tersalurkan."
              : `Tidak boleh melebihi pengajuan ${rupiah(row.pokokDiajukan ?? row.pokokPinjaman)}.`}
          </p>
        </div>
      </div>

      {/* Kaki tetap: selalu terlihat di dasar modal, apa pun panjang formnya. */}
      <div className="glass-dock sticky bottom-0 z-20 flex shrink-0 justify-end gap-2 px-6 py-4">
        <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
          Batal
        </Button>
        <Button
          type="submit"
          disabled={busy}
          className="rounded-xl bg-emerald-700 text-white hover:bg-emerald-800"
        >
          {busy ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
          Simpan Perubahan
        </Button>
      </div>
    </form>
  );
}

type TabUtama = "ringkasan" | "setoran" | "portofolio" | "laporan";

function IsiRuang() {
  const { user } = useAuth();
  /**
   * Tab disimpan sebagai PILIHAN, bukan nilai awal yang dipatok: peran baru
   * diketahui setelah sesi selesai dimuat, dan pendana tidak punya tab
   * "Belum didanai". Selama belum memilih, tab pertama mengikuti peran.
   */
  const [tabPilihan, setTabPilihan] = useState<string | null>(null);
  const [detail, setDetail] = useState<IsiDetail | null>(null);
  const [ubah, setUbah] = useState<BarisPinjaman | null>(null);
  // Pelunasan penuh dari ruang ini: baris disimpan apa adanya supaya dialog
  // selalu menunjuk pinjaman yang benar walau tab berpindah.
  const [pelunasan, setPelunasan] = useState<BarisPinjaman | null>(null);
  // Pencatatan keuntungan pendana: target disimpan sebagai data ringkas supaya
  // dialog tetap memegang nominal yang dibaca saat tombolnya ditekan.
  const [catatKeuntungan, setCatatKeuntungan] =
    useState<TargetKeuntungan | null>(null);
  const [batalKeuntungan, setBatalKeuntungan] =
    useState<TargetKeuntungan | null>(null);
  // Saringan di atas tabel: nomor referensi (non-admin) atau nama (admin), plus pendana.
  const [filter, setFilter] = useState<FilterPengajuan>(
    FILTER_PENGAJUAN_KOSONG,
  );
  const [tabUtama, setTabUtama] = useState<TabUtama>("ringkasan");
  const [dialogSetoranTerbuka, setDialogSetoranTerbuka] = useState(false);
  const sekarang = useJamBerjalan();
  // Mode ringkas (bawaan): ruang penyedia dana dibuka dengan bagian inti saja
  // - posisi dana, risiko, persetujuan, dan daftar pinjaman. Analisis dan
  // aturan panjang dibuka lewat tombol di bawah navigasi jangkar.
  // Pilihan disimpan di localStorage supaya tidak kembali ke bawaan setiap
  // kali halaman dibuka. Hanya berlaku untuk admin/pemantau; pendana memakai
  // tab utama dan selalu melihat isi tab yang dipilih.
  const [modeRingkas, setModeRingkas] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      const simpan = window.localStorage.getItem("pindai-pendana-mode-ringkas");
      return simpan === null ? true : simpan === "1";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        "pindai-pendana-mode-ringkas",
        modeRingkas ? "1" : "0",
      );
    } catch {
      // localStorage bisa diblokir (mode privat); pilihan tetap berlaku di tab ini.
    }
  }, [modeRingkas]);

  const role = user?.role;
  // Server sudah menerima `pendanaAktif` sebagai penanda kemampuan pendana
  // (akun nasabah yang juga mendanai). Gerbang UI harus memakai aturan yang
  // sama supaya akun dual-role tidak melihat layar "akses terbatas".
  const isPendana =
    role === "dana" ||
    (role !== "admin" && role !== "pengamat" && user?.pendanaAktif === true);
  // `pengamat` = sesi tamu yang diaktifkan kode akses bersama (lihat saja).
  const bolehLihat = isPendana || role === "admin" || role === "pengamat";
  // Berkas identitas pemohon lebih ketat: hanya akun beremail yang ditunjuk
  // admin (peran `dana`) atau admin sendiri. Sesi kode akses bersama tidak.
  const bolehBerkas =
    role === "dana" || role === "admin" || (isPendana && Boolean(user?.email));
  /**
   * Ruang ini dibaca banyak pihak (pendana dan tim pemantau berkode akses
   * bersama). Untuk pembaca non-admin, identitas peminjam tidak ditampilkan
   * sama sekali — hanya nomor referensi pengajuan. Nama pendana tetap disamarkan
   * karena kolom "Pendana" masih perlu dibaca. Super Admin melihat nama lengkap
   * agar dapat mengoreksi catatan lewat tombol Ubah.
   */
  const samar = role !== "admin";
  /**
   * Ruang ini portofolio pribadi pendana: server hanya mengirim alokasi atas
   * namanya, jadi tabel perbandingan antarpendana tidak punya apa-apa untuk
   * dibandingkan dan tidak pernah dibuka untuknya.
   */
  const tampilLengkap = isPendana ? true : !modeRingkas;
  /**
   * Tab yang BERLAKU untuk tiap pembaca. Pendana menerima gadai yang pokoknya
   * ia tanggung, tetapi tidak membuka antrean "Belum didanai" milik orang lain;
   * tab itu hanya menambah kolom tanpa isi di ruangnya. Urutan tampilnya tetap
   * urutan di bawah, bukan urutan daftar ini.
   */
  const tabPengelola = [
    "belum",
    "didanai",
    "lunas",
    "ditolak",
    "gadai",
    "kredit",
    "lokasi",
  ];
  const tabPendana = ["didanai", "lunas", "gadai", "kredit", "lokasi"];
  const tabTampil = isPendana ? tabPendana : tabPengelola;
  const tab = tabPilihan ?? (isPendana ? "didanai" : "belum");
  const setTab = setTabPilihan;
  const kunciSendiri = kunciNama(user?.name);
  const tampilNama = (nama: string): string =>
    namaRuangan(
      nama,
      samar && (kunciSendiri === "" || kunciNama(nama) !== kunciSendiri),
    );

  /** Data ringkas yang dibutuhkan dialog pencatatan keuntungan pendana. */
  const targetKeuntungan = (row: BarisPinjaman): TargetKeuntungan | null => {
    if (row.pendana === null) return null;
    // Marjin nol berarti tidak ada yang bisa dicatat: server menolak nominal
    // nol, jadi tombol yang membuka dialog hanya menghasilkan kegagalan.
    // Sebabnya dijelaskan di sini, bukan dibiarkan jadi galat tanpa arah.
    if (row.keuntunganPendana <= 0) {
      toast.error(
        `Tidak ada keuntungan untuk dicatat di ${row.nomorReferensi}: marjin pinjaman ini ${rupiah(row.keuntunganPendana)}.`,
      );
      return null;
    }
    return {
      loanId: row._id,
      pendanaNama: tampilNama(row.pendana),
      nomorReferensi: row.nomorReferensi,
      jumlah: row.keuntunganPendana,
    };
  };
  // Query tidak dipanggil sebelum peran diketahui atau tanpa akses; server tetap
  // penjaga utama karena gerbangnya juga dijalankan di sisi Convex.
  const data = useQuery(
    api.penyediaDana.daftarPengajuan,
    user === undefined || !bolehLihat ? ("skip" as const) : {},
  );
  // Posisi deposito berjalan + proyeksi imbalnya. Mesin deposito terpisah dari
  // rekap pinjaman/gadai, jadi dibaca lewat query sendiri dan tidak dicampur ke
  // "Dana tersalurkan". Hanya peran `dana` yang boleh membaca posisi pribadinya.
  const depositoSaya = useQuery(
    api.alokasiDana.depositoSaya,
    user !== undefined && isPendana ? {} : ("skip" as const),
  );
  // Saldo dompet pendana: uang yang sudah masuk, berapa yang bisa ditarik, dan
  // berapa yang sedang terkunci. Dibaca dari ledger lewat query sendiri karena
  // bukan bagian mesin deposito. Hanya peran `dana` yang punya dompet pribadi;
  // admin dan pemantau memantau seluruh pendana, bukan dompetnya sendiri.
  const dompet = useQuery(
    api.alokasiDana.myWallet,
    user !== undefined && isPendana ? {} : ("skip" as const),
  );
  // Setoran terbaru untuk banner status di puncak halaman dan riwayat lengkap.
  const setoranSaya = useQuery(
    api.alokasiDana.myDeposits,
    user !== undefined && isPendana ? {} : ("skip" as const),
  );
  // Status persetujuan risiko dipakai tombol CTA utama: belum setuju berarti
  // klik diarahkan ke bagian persetujuan, sudah setuju langsung membuka form.
  const persetujuanSaya = useQuery(
    api.persetujuanRisiko.statusPersetujuanRisiko,
    user !== undefined && isPendana ? {} : ("skip" as const),
  );
  // Instruksi rekening + sakelar setoran manual untuk CTA dan zero-state.
  const instruksiSetoran = useQuery(
    api.system.getPaymentInstructions,
    user !== undefined && isPendana ? {} : ("skip" as const),
  );
  // Pinjaman dipisah supaya ruang kerja pendana jelas: pengajuan baru yang
  // BELUM didanai, posisi yang SUDAH didanai (berjalan), riwayat lunas, dan
  // pengajuan yang DITOLAK (tidak dilanjutkan) ke tab sendiri agar tidak
  // tercampur dengan antrean yang masih berjalan.
  //
  // Pemisahan utama memakai `status` (otoritatif) dan `didanaiPada` hanya
  // sebagai pelengkap data warisan. Ini penting karena sebagian baris lama
  // berstatus "didanai" (berlabel Disalurkan) tapi `didanaiPada`-nya kosong —
  // kalau hanya mengandalkan `didanaiPada`, baris itu salah nyelip ke "Ditinjau".
  // Pembagian empat tab memakai aturan murni di `lib/saringanPengajuan` supaya
  // bisa diuji tanpa merender halaman (butuh Convex + Leaflet).
  const {
    ditolak: pinjamanDitolak,
    baru: pinjamanBaru,
    didanai: pinjamanDidanai,
    lunas: pinjamanLunas,
  } = bagiAntreanPinjaman(data?.pinjaman ?? []);

  // Saringan dihitung SEKALI di sini lalu dipakai daftar kartu (layar sempit)
  // maupun tabel (desktop), supaya kedua tata letak selalu menampilkan baris
  // yang sama. Pilihan pendana diambil dari data yang sudah ada — bukan
  // daftar akun terpisah — supaya isinya pasti punya pinjaman.
  const gadai = data?.gadai ?? [];
  const kredit = data?.kredit ?? [];
  const pendanaTerdaftar = daftarPendana([
    ...pinjamanDitolak,
    ...pinjamanDidanai,
    ...pinjamanLunas,
    ...pinjamanBaru,
    ...kredit,
  ]);
  const opsiSaring = { hanyaReferensi: samar };
  const tampilBaru = saringPengajuan(pinjamanBaru, filter, opsiSaring);
  const tampilDidanai = saringPengajuan(pinjamanDidanai, filter, opsiSaring);
  const tampilLunas = saringPengajuan(pinjamanLunas, filter, opsiSaring);
  const tampilDitolak = saringPengajuan(pinjamanDitolak, filter, opsiSaring);
  const tampilGadai = saringNama(gadai, filter.cari, opsiSaring);
  const tampilKredit = saringPengajuan(kredit, filter, opsiSaring);
  const saringanAktif = adaFilter(filter);

  /**
   * Klik kartu profil pendana → saring tabel ke pendana itu lalu gulir lembut ke
   * daftar. Tab gadai/peta tidak punya kolom pendana, jadi dipindahkan dulu ke
   * tab Disalurkan supaya hasil klik benar-benar terlihat (bukan filter yang
   * aktif tapi tak tampak di layar).
   */
  const pilihPendana = (nama: string) => {
    setFilter((lama) => ({ ...lama, pendana: nama }));
    if (tab === "gadai" || tab === "lokasi") setTab("didanai");
    document
      .getElementById("daftar-pengajuan")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  // Jumlah per tab dibuat dari tab yang sedang dibuka, bukan dari seluruh data,
  // agar "Menampilkan X dari Y" selalu cocok dengan tabel di bawahnya.
  const jumlahPerTab: Record<string, { tampil: number; total: number }> = {
    belum: { tampil: tampilBaru.length, total: pinjamanBaru.length },
    didanai: { tampil: tampilDidanai.length, total: pinjamanDidanai.length },
    lunas: { tampil: tampilLunas.length, total: pinjamanLunas.length },
    ditolak: { tampil: tampilDitolak.length, total: pinjamanDitolak.length },
    gadai: { tampil: tampilGadai.length, total: gadai.length },
    kredit: { tampil: tampilKredit.length, total: kredit.length },
  };
  const jumlahTab = jumlahPerTab[tab] ?? { tampil: 0, total: 0 };

  /**
   * Pinjaman berjalan milik satu pendana — pembentuk baris "Belum lunas
   * (perkiraan)" pada kartunya.
   *
   * Sengaja memakai saringan yang SAMA dengan perhitungan rekap di server
   * (`pendana` terisi dan statusnya `didanai`), bukan daftar `pinjamanDidanai`
   * di atas yang juga memuat baris warisan ber-`didanaiPada` — supaya jumlah
   * baris rincian selalu sama dengan angka perkiraan di kartu, bukan sekadar
   * mirip.
   */
  function rincianPerkiraan(nama: string): RincianPerkiraan[] {
    return (data?.pinjaman ?? [])
      .filter((b) => b.pendana === nama && b.status === "didanai")
      .map((b) => ({
        id: b._id,
        nomorReferensi: b.nomorReferensi,
        namaLengkap: tampilNama(b.namaLengkap),
        keuntunganPendana: b.keuntunganPendana,
      }));
  }

  /**
   * Pinjaman BERJALAN milik pendana yang sedang membuka ruang ini — dasar
   * indikator jatuh tempo pribadi.
   *
   * Hanya peran `dana` yang punya "pinjaman sendiri": sesi kode akses bersama
   * (`pengamat`) memang bukan pemilik alokasi, dan Super Admin memantau semua
   * pinjaman lewat tabel — bukan lewat pengingat pribadi. Saringan statusnya
   * SAMA dengan kartu pendana (`status === "didanai"`), jadi jumlahnya tidak
   * pernah berbeda dari bagian "Belum lunas (perkiraan)" di kartu.
   *
   * Angka jatuh tempo memakai `ringkasJatuhTempoPendana` — modul yang sama
   * dengan tabel ruang ini, sehingga lencana di sini tidak mungkin berbeda dari
   * kolom "Jatuh tempo siklus" di bawahnya.
   */
  const jatuhTempoSaya: BarisPengingatPendana[] =
    isPendana && kunciSendiri !== ""
      ? (data?.pinjaman ?? [])
          .filter(
            (b) =>
              b.status === "didanai" && kunciNama(b.pendana) === kunciSendiri,
          )
          .map((b) => {
            const tampilan = ringkasJatuhTempoPendana(b, sekarang);
            return {
              id: b._id,
              nomorReferensi: b.nomorReferensi,
              pokokPinjaman: b.pokokPinjaman,
              status: b.status,
              jatuhTempoPada: tampilan.tanggal,
              hitung: tampilan.hitung,
              nada: tampilan.nada,
            };
          })
      : [];

  /**
   * Angka kesehatan portofolio datang dari server (`data.kesehatan`): dihitung
   * dari SELURUH pinjaman berjalan dalam cakupan pembaca, bukan dari jendela
   * 200 baris yang dikirim untuk daftar. Sebelumnya angka ini dihitung di sini
   * dari jendela itu, sehingga rasio keterlambatan bisa turun hanya karena
   * pengajuan baru masuk.
   */
  const kesehatan: AngkaKesehatanPortofolio = data?.kesehatan ?? {
    jatuhTempoSegera: { jumlah: 0, nominal: 0 },
    terlambat: { jumlah: 0, nominal: 0 },
    persenTerlambat: 0,
    belumTerhubung: { jumlah: 0, nominal: 0 },
  };

  /** Total posisi dana dari rekap pendana — angka yang sudah dihitung server. */
  const rekapPendana = data?.rekapPendana ?? [];
  const angkaPortofolio = {
    danaTersalurkan: rekapPendana.reduce(
      (total, r) => total + r.totalDisalurkan + (r.gadai?.pokok ?? 0),
      0,
    ),
    saldoBerjalan: rekapPendana.reduce(
      (total, r) => total + r.saldoBerjalan + (r.gadai?.sisaPokok ?? 0),
      0,
    ),
  };
  /**
   * Ringkasan deposito untuk pendana: uang masuk (setoran terverifikasi),
   * pokok yang terkunci, proyeksi imbal, dan setoran yang menunggu verifikasi.
   * Query-nya terpisah dari rekap pinjaman; selama belum tiba, angka turunannya
   * ditampilkan sebagai "Memuat..." alih-alih Rp0 yang menyesatkan.
   */
  const ringkasanDeposito = depositoSaya?.ringkasan;
  /**
   * Hari alokasi milik deposito yang jatuh temponya paling dekat, supaya
   * ringkasan atas bisa menyebut hari alokasi dan jatuh tempo sekaligus.
   * `mulaiPada` server sudah memakai `tanggalAlokasi` bila admin mengaturnya.
   */
  const jatuhTempoTerdekatDeposito = ringkasanDeposito?.jatuhTempoTerdekat ?? null;
  const barisDepositoTerdekat =
    jatuhTempoTerdekatDeposito === null
      ? undefined
      : (depositoSaya?.baris ?? []).find(
          (b) => b.berjalan && b.jatuhTempo === jatuhTempoTerdekatDeposito,
        );
  const hariAlokasiTerdekat =
    barisDepositoTerdekat === undefined
      ? null
      : (barisDepositoTerdekat.tanggalAlokasi ?? barisDepositoTerdekat.mulaiPada);

  /**
   * Pendana deposito-saja: uangnya sudah masuk sebagai deposito ber-tenor,
   * tetapi ia tidak punya satu pun pinjaman, gadai, kredit, atau alokasi
   * berjalan. Blok pinjaman di hero dan daftar pinjaman tidak menjawab apa pun
   * bagi akun seperti ini, jadi disembunyikan. Data yang belum termuat tidak
   * pernah dianggap "tidak ada pinjaman": `dompet` harus sudah tiba dan
   * `depositoSaya` harus sudah berisi setoran.
   */
  const punyaDeposito =
    (depositoSaya?.baris.length ?? 0) > 0 ||
    (depositoSaya?.ringkasan.totalUangMasukDeposito ?? 0) > 0;
  const tidakAdaPinjaman =
    dompet !== undefined &&
    rekapPendana.length === 0 &&
    (data?.pinjaman.length ?? 0) === 0 &&
    (data?.gadai.length ?? 0) === 0 &&
    (data?.kredit.length ?? 0) === 0 &&
    (dompet?.posisiAlokasi ?? 0) === 0;
  const pendanaDepositoSaja = isPendana && punyaDeposito && tidakAdaPinjaman;

  /**
   * Akun pendana yang benar-benar baru: belum punya setoran, pinjaman, saldo,
   * maupun setoran yang sedang menunggu verifikasi. Halaman menggantinya
   * dengan tiga langkah bernomor, bukan dinding angka nol.
   */
  const belumAdaSetoran =
    isPendana &&
    depositoSaya !== undefined &&
    dompet !== undefined &&
    setoranSaya !== undefined &&
    depositoSaya.baris.length === 0 &&
    depositoSaya.ringkasan.totalUangMasuk === 0 &&
    depositoSaya.ringkasan.setoranMenunggu === 0 &&
    (data?.pinjaman.length ?? 0) === 0 &&
    (data?.gadai.length ?? 0) === 0 &&
    (data?.kredit.length ?? 0) === 0 &&
    (dompet.saldo ?? 0) === 0 &&
    (dompet.posisiAlokasi ?? 0) === 0;

  /** Pendana sudah punya penempatan aktif (deposito berjalan atau pinjaman). */
  const punyaPenempatanAktif =
    !isPendana ||
    pinjamanDidanai.length > 0 ||
    (ringkasanDeposito !== undefined &&
      (ringkasanDeposito.jumlahAktif > 0 || ringkasanDeposito.pokokBerjalan > 0));

  const bolehSetor =
    persetujuanSaya !== undefined && !persetujuanSaya.perluSetuju;
  const jalurSetoranAktif = instruksiSetoran?.setoranManualAktif === true;

  /** Panel mana yang tampil untuk pembaca ini. Pengelola melihat semuanya. */
  const tampilDi = (bagian: TabUtama) => !isPendana || tabUtama === bagian;

  /** Tidak ada satu pun pinjaman/gadai/kredit atas nama pembaca ini. */
  const tidakAdaPortofolio =
    (data?.pinjaman.length ?? 0) === 0 &&
    (data?.gadai.length ?? 0) === 0 &&
    (data?.kredit.length ?? 0) === 0;

  // Imbal berikutnya yang belum dibayar, dari jadwal mesin deposito.
  const jadwalImbalBerikutnya = (depositoSaya?.baris ?? [])
    .filter((b) => b.berjalan)
    .flatMap((b) =>
      (b.jadwalImbal ?? [])
        .filter((j) => j.kumulatif > b.imbalDibayarkan)
        .map((j) => ({ ...j, nomorReferensi: b.nomorReferensi })),
    )
    .sort((a, b) => a.tanggal - b.tanggal)[0];
  const teksImbalBerikutnya =
    jadwalImbalBerikutnya === undefined
      ? null
      : jadwalImbalBerikutnya.tanggal <= sekarang
        ? `Imbal ${rupiah(jadwalImbalBerikutnya.jumlah)} untuk ${jadwalImbalBerikutnya.nomorReferensi} sudah jatuh tempo dan menunggu pembayaran admin.`
        : `Imbal berikutnya cair ${tanggalRingkas(jadwalImbalBerikutnya.tanggal)} sebesar ${rupiah(jadwalImbalBerikutnya.jumlah)} untuk ${jadwalImbalBerikutnya.nomorReferensi}.`;

  /**
   * Indeks jangkar disusun dari bagian yang PASTI dirender. Sebelumnya
   * "Pendana" selalu dicantumkan, padahal bagiannya hanya ada bila rekap punya
   * baris; di akun tanpa pendana, tautan itu melompat ke tempat kosong.
   */
  const daftarBagian = [
    { id: "ringkasan", nomor: 1, teks: "Ringkasan" },
    // Pendana deposito-saja tidak punya pinjaman: kesehatan portofolio,
    // aturan hitung pinjaman, dan ringkasan keuntungan pinjaman tidak
    // dirender, jadi tautan jangkarnya juga tidak dicantumkan. Nomor bagian
    // memakai nomor folio tetap, bukan urutan tampilan.
    ...(pendanaDepositoSaja || !tampilLengkap
      ? []
      : [{ id: "kesehatan", nomor: 2, teks: "Kesehatan" }]),
    { id: ANCHOR_RISIKO_PENDANAAN, nomor: 3, teks: "Risiko" },
    { id: "persetujuan", nomor: 4, teks: "Persetujuan" },
    ...(pendanaDepositoSaja || !tampilLengkap
      ? []
      : [{ id: "aturan-perhitungan", nomor: 5, teks: "Aturan hitung" }]),
    ...(pendanaDepositoSaja || !tampilLengkap
      ? []
      : [{ id: "keuntungan", nomor: 6, teks: "Keuntungan" }]),
    ...(rekapPendana.length > 0
      ? [{ id: "pendana", nomor: 7, teks: "Pendana" }]
      : []),
    ...(pendanaDepositoSaja
      ? []
      : [{ id: "daftar-pengajuan", nomor: 8, teks: "Daftar pinjaman" }]),
  ];

  function gulirKe(id: string) {
    if (typeof document === "undefined") return;
    window.setTimeout(() => {
      document
        .getElementById(id)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
  }

  /** Aksi utama pendana: minta persetujuan dulu, lalu buka formulir setoran. */
  function bukaSetoran() {
    if (!bolehSetor) {
      gulirKe("persetujuan");
      return;
    }
    setTabUtama("setoran");
    setDialogSetoranTerbuka(true);
  }

  function bukaTarikSaldo() {
    setTabUtama("setoran");
    gulirKe("tarik-saldo");
  }

  function bukaRiwayatSetoran() {
    setTabUtama("setoran");
    gulirKe("riwayat-setoran");
  }

  return (
    <div className="bg-ambient-glass flex min-h-screen flex-col overflow-x-clip text-slate-900">
      <SkipLink />
      {/*
       * Bilah atas: tetap menempel saat menggulir karena ruang ini panjang, dan
       * diberi garis kuningan tipis di puncaknya sebagai penanda identitas
       * PINDAI — bahasa warna "tinta & kuningan" yang sudah dipakai aplikasi.
       */}
      <header className="animate-masuk glass-nav sticky top-0 z-40 border-t-2 border-gold pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/dashboard" aria-label="PINDAI, dashboard" className="flex min-h-11 shrink-0 items-center gap-2.5">
            <VaultLogo size={32} className="size-8 shrink-0" />
            <span className="hidden text-sm font-semibold tracking-[0.18em] text-navy sm:block">
              PINDAI
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 text-xs font-medium uppercase tracking-[0.16em] text-emerald-800 sm:inline-flex">
              <Eye className="size-3" aria-hidden />
              {role === "pengamat"
                ? "Pemantau akun bersama · lihat saja"
                : role === "admin"
                  ? "Super Admin · dapat mengoreksi data"
                  : "Ruang Pendana"}
            </span>
            {/* Satu-satunya pintu ke proposal pendanaan: halaman itu bukan rute
                publik, jadi pembaca yang sudah membuka ruang ini melanjutkan ke
                sana dari sini. Akun tanpa akses tidak diberi tautan yang akan
                memantul kembali ke halaman ini. */}
            {bolehLihat && (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-11 gap-1.5 border-slate-300 px-2.5 text-xs font-semibold text-navy sm:h-9"
              >
                <Link to="/jadi-pendana">
                  <FileText className="size-3.5" aria-hidden />
                  <span className="hidden sm:inline">Proposal pendanaan</span>
                  <span className="sm:hidden">Proposal</span>
                </Link>
              </Button>
            )}
            <NotificationBell />
            <RoleDashboardMenu />
          </div>
        </div>
      </header>

      <main
        id="konten"
        tabIndex={-1}
        className={`mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-9 ${
          isPendana ? "pb-28 sm:pb-9" : ""
        }`}
      >
        {user !== undefined && !bolehLihat ? (
          <AksesTerbatas />
        ) : data === undefined ? (
          /* Rangka ruang pendana: panel judul, baris angka, dan tabel
             pengajuan sekaligus — bukan spinner di tengah halaman kosong, supaya
             tabel tidak melompat dari bawah lipatan saat data tiba. */
          <KerangkaRuangPendana />
        ) : (
          <>
            {/*
             * Panel judul "tinta": satu bidang navy berisi identitas ruang,
             * empat angka pokok, dan keterangan cara membacanya. Sebelumnya
             * semua itu berupa kartu putih terpisah di atas latar putih, sehingga
             * tidak ada tempat pertama yang benar-benar menangkap mata dan
             * keterangan panjang mendorong tabel jauh ke bawah layar.
             */}
            <section
              id="ringkasan"
              className="animate-masuk scroll-mt-20 border-t-2 border-gold pt-5 sm:pt-6"
            >
              {/* Garis kuningan di puncak lembar: penanda identitas PINDAI
                  sekaligus kepala lembar folio, bukan gradasi pelangi. */}
              <p className="flex items-baseline gap-2 text-xs font-semibold uppercase tracking-[0.24em] text-emerald-700">
                <span aria-hidden className={`tracking-normal ${FOLIO.kode}`}>
                  {nomorFolio(1)}
                </span>
                Ruang Pendana
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {/* Badge peran hanya sekali, di bilah atas: mengulanginya di sini
                    membuat dua label yang sama bersaing di layar sempit. */}
                <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium uppercase tracking-[0.14em] text-slate-600">
                  {pendanaDepositoSaja
                    ? "Deposito berjangka · pokok terkunci sampai jatuh tempo"
                    : bolehBerkas
                      ? "Berkas & lokasi terakhir ditampilkan"
                      : "Angka pengajuan & lokasi · berkas khusus akun email"}
                </span>
                {samar && (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium uppercase tracking-[0.14em] text-emerald-800">
                    <Lock className="size-3" aria-hidden /> Nama ditampilkan
                    tersamar
                  </span>
                )}
              </div>
              <h1 className="mt-4 text-3xl font-semibold tracking-tight text-navy sm:text-4xl">
                {isPendana ? "Penempatan Anda" : "Ringkasan Pendanaan"}
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-600">
                {isPendana
                  ? pendanaDepositoSaja
                    ? "Halaman ini merangkum uang yang sudah masuk dari Anda, proyeksi imbal deposito, saldo dompet, serta hari alokasi dan jatuh tempo tiap setoran. Imbal yang sudah dibayar dipisahkan dari angka perkiraan yang bukan jaminan."
                    : "Halaman ini merangkum uang yang sudah masuk dari Anda, proyeksi imbal deposito dan pinjaman, serta hari alokasi dan jatuh tempo tiap setoran. Imbal yang sudah dibayar atau dibukukan dipisahkan dari angka perkiraan yang bukan jaminan."
                  : role === "admin"
                    ? "Halaman ini memantau posisi dana seluruh pendana: berapa yang sudah tersalurkan, berapa yang masih berjalan, dan berapa keuntungan yang sudah dibukukan maupun yang masih perkiraan."
                    : "Halaman ini menampilkan posisi dana yang dapat Anda pantau: berapa yang sudah tersalurkan, berapa yang masih berjalan, dan berapa keuntungan yang sudah dibukukan maupun yang masih perkiraan."}
              </p>

              {/* Peringatan risiko duduk tepat di bawah judul: pembaca harus tahu
                  risikonya sebelum membaca angka keuntungan di bawahnya. */}
              <BannerRisikoPendanaan />

              {isPendana && (
                <>
                  <PanelRisikoPendanaan />
                  <BatasBagian nama="persetujuan risiko">
                    <BagianPersetujuan aktif={bolehLihat} />
                  </BatasBagian>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      onClick={bukaSetoran}
                      disabled={
                        instruksiSetoran === undefined || !jalurSetoranAktif
                      }
                      className="min-h-11 gap-1.5 font-semibold"
                    >
                      <Upload className="size-4" aria-hidden="true" />
                      Setor dana
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={bukaTarikSaldo}
                      className="min-h-11 gap-1.5"
                    >
                      <Wallet className="size-4" aria-hidden="true" />
                      Tarik saldo
                    </Button>
                    <Link
                      to="/pendana/panduan"
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-emerald-800 underline decoration-gold/50 underline-offset-2 hover:text-emerald-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
                    >
                      <FileText className="size-4" aria-hidden="true" />
                      Panduan pendana
                    </Link>
                  </div>
                  {!bolehSetor && (
                    <p className="mt-1 text-xs leading-5 text-amber-900">
                      Tombol Setor dana akan membuka formulir setelah Anda
                      menyetujui pernyataan risiko di atas.
                    </p>
                  )}
                  {instruksiSetoran !== undefined && !jalurSetoranAktif && (
                    <p className="mt-1 text-xs leading-5 text-amber-800">
                      Penerimaan setoran manual belum dibuka admin. Hubungi
                      admin bila Anda ingin mulai menempatkan dana.
                    </p>
                  )}

                  {setoranSaya !== undefined && (
                    <BannerStatusSetoran
                      setoran={setoranSaya}
                      bolehSetor={bolehSetor}
                      jalurAktif={jalurSetoranAktif}
                      onLihatRiwayat={bukaRiwayatSetoran}
                      onKirimUlang={bukaSetoran}
                    />
                  )}
                </>
              )}

              {/* Navigasi jangkar: halaman ini panjang, dan empat bagian besarnya
                  sekarang punya nama yang bisa dituju langsung. */}
              {!isPendana && (
              <nav
                aria-label="Bagian halaman"
                className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5"
              >
                {daftarBagian.map((bagian) => (
                  /*
                   * Indeks mengikuti nomor bagiannya, jadi lompatan jangkar dan
                   * nomor yang tercetak di kepala bagian selalu sama.
                   */
                  <a
                    key={bagian.id}
                    href={`#${bagian.id}`}
                    className="group inline-flex min-h-11 items-center gap-1.5 rounded-sm text-xs font-medium text-slate-600 transition-colors hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
                  >
                    <span
                      aria-hidden
                      className={`text-xs text-emerald-700 ${FOLIO.kode}`}
                    >
                      {nomorFolio(bagian.nomor)}
                    </span>
                    <span className="underline decoration-gold/50 underline-offset-4 group-hover:decoration-emerald-700">
                      {bagian.teks}
                    </span>
                  </a>
                ))}
              </nav>
              )}

              {/* Satu tombol untuk menyederhanakan halaman: analisis panjang
                  (kesehatan portofolio, aturan hitung, rincian keuntungan,
                  kalkulator, laporan) disembunyikan saat mode ringkas, tetapi
                  risiko dan persetujuan tetap tampil. Pilihan hanya berlaku
                  selama halaman terbuka — bukan preferensi yang disimpan. */}
              {!isPendana && !pendanaDepositoSaja && (
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11 gap-1.5 border-slate-300 bg-white/70 text-xs font-semibold text-navy hover:bg-white"
                    onClick={() => setModeRingkas((sebelumnya) => !sebelumnya)}
                  >
                    {tampilLengkap ? (
                      <ChevronUp className="size-4" aria-hidden />
                    ) : (
                      <ChevronDown className="size-4" aria-hidden />
                    )}
                    {tampilLengkap
                      ? "Kembali ke mode ringkas"
                      : "Tampilkan analisis & aturan lengkap"}
                  </Button>
                  <p className="text-xs leading-5 text-slate-600">
                    {tampilLengkap
                      ? "Mode lengkap: kesehatan portofolio, aturan hitung, rincian keuntungan, kalkulator, dan laporan ditampilkan."
                      : "Mode ringkas: kesehatan portofolio, aturan hitung, rincian keuntungan, kalkulator, dan laporan disembunyikan. Risiko dan persetujuan tetap tampil."}
                  </p>
                </div>
              )}

              {/* Keterangan panjang dipindah ke lipatan: tetap bisa dibaca siapa
                  pun yang membutuhkannya, tetapi tidak lagi menjadi dinding teks
                  yang harus dilewati setiap kali membuka halaman. Isinya soal
                  catatan pinjaman, jadi tidak ditampilkan untuk pendana
                  deposito-saja. */}
              {!isPendana && !pendanaDepositoSaja && (
                <details
                  className={`${FOLIO.jalur} mt-4 max-w-3xl px-4 py-3 text-xs leading-6 text-slate-700`}
                >
                  <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-sm text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2">
                    Cara membaca ruang ini
                  </summary>
                  <p className="mt-2">
                    Catatan internal PINDAI untuk pinjaman tunai, gadai, dan
                    kredit barang. Tidak ada tindakan alokasi maupun pencairan
                    dari ruang ini
                    {role === "admin"
                      ? "; sebagai Super Admin Anda dapat mengoreksi data pinjaman (termasuk menetapkan pendananya) lewat tombol Ubah — setiap perubahan tercatat di audit trail, dan catatan koreksinya boleh dikosongkan."
                      : ": Anda hanya dapat membaca catatan ini."}{" "}
                    Tombol <strong>Detail</strong> membuka titik lokasi terakhir
                    peminjam
                    {bolehBerkas
                      ? ", dan foto barang jaminan bila ada."
                      : " — foto barang jaminan hanya dibuka untuk akun pendana beremail, bukan untuk sesi kode akses bersama."}{" "}
                    NIK, nomor rekening, nomor WhatsApp, dan alamat tidak dikirim
                    sebagai kolom terpisah. Dokumen identitas (KTP, selfie, slip,
                    tanda tangan) tidak dibagikan ke ruang pendana; peninjauannya
                    dilakukan tim PINDAI yang berwenang.{" "}
                    {samar && (
                      <>
                        Nama orang (peminjam maupun pendana) ditampilkan tersamar
                        di layar ini; kode pseudonim peminjam dan nomor referensi
                        tetap utuh sebagai penanda. Nama Anda sendiri tetap
                        terbaca. Penyamaran berlaku pada tampilan: data asli tetap
                        dipakai server untuk pencocokan dan audit.
                      </>
                    )}
                  </p>
                </details>
              )}

              {/* Angka pokok ruang ini diletakkan di dalam panel judul supaya
                  tidak perlu digulir, dan dipisah garis rambut tipis agar tetap
                  terbaca sebagai empat angka yang setara. */}
              {/*
               * Dua pembaca, dua bentuk ringkasan.
               *
               * Pendana membaca uang yang sudah masuk dari dirinya sebagai
               * angka utama: setoran terverifikasi yang sudah masuk, bukan
               * pokok pinjaman yang tersalurkan. Setoran ber-tenor belum
               * menjadi pinjaman peminjam, jadi "Dana tersalurkan" tidak
               * menjawab pertanyaan pendana. Baris pendukungnya adalah
               * deposito berjalan (pokok terkunci), proyeksi imbal deposito
               * dan pinjaman (perkiraan, bukan jaminan), imbal yang sudah
               * dibayar atau dibukukan, setoran yang menunggu verifikasi, dan
               * nisbah syariah.
               *
               * Admin dan pemantau tetap melihat blok lama apa adanya: mereka
               * memantau seluruh pinjaman dan gadai, jadi angka penyaluran dan
               * pokok berjalan masih relevan.
               */}
              {isPendana ? (
                belumAdaSetoran ? (
                  <PenyediaDanaZeroState
                    bolehSetor={bolehSetor}
                    jalurAktif={jalurSetoranAktif}
                    instruksi={
                      instruksiSetoran !== undefined && instruksiSetoran.tersedia
                        ? {
                            namaBank: instruksiSetoran.namaBank,
                            nomorRekening: instruksiSetoran.nomorRekening,
                            namaRekening: instruksiSetoran.namaRekening,
                          }
                        : null
                    }
                    onMulaiSetoran={bukaSetoran}
                  />
                ) : (
                <>
                  <div className="mt-5 grid items-start gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
                    <KartuRingkasan
                      label="Uang masuk dari pendana"
                      nilai={
                        ringkasanDeposito === undefined
                          ? "Memuat..."
                          : rupiah(ringkasanDeposito.totalUangMasuk)
                      }
                      detail={
                        ringkasanDeposito === undefined
                          ? "total setoran terverifikasi yang sudah masuk"
                          : ringkasanDeposito.jumlahUangMasuk === 0
                            ? "belum ada setoran terverifikasi yang sudah masuk"
                            : `total setoran terverifikasi yang sudah masuk: ${ringkasanDeposito.jumlahUangMasuk} setoran${
                                ringkasanDeposito.totalUangMasukDeposito > 0
                                  ? `, ${rupiah(ringkasanDeposito.totalUangMasukDeposito)} di antaranya deposito ber-tenor`
                                  : ""
                              }${
                                ringkasanDeposito.totalUangMasukNonDeposito > 0
                                  ? `; ${rupiah(ringkasanDeposito.totalUangMasukNonDeposito)} setoran lama tanpa tenor`
                                  : ""
                              }`
                      }
                      icon={<Wallet className="size-4" />}
                      aksen="dibukukan"
                    />
                    <div className="grid gap-3">
                      <section
                        aria-label="Uang yang sudah aktif"
                        className="rounded-lg border border-emerald-200 bg-emerald-50/40 px-4 py-2"
                      >
                        <h2 className="flex items-center gap-2 pt-2 text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800">
                          <span
                            aria-hidden
                            className="size-2 shrink-0 rounded-[2px] bg-emerald-700"
                          />
                          Sudah aktif
                        </h2>
                        <p className="mt-1 text-xs leading-5 text-emerald-950/80">
                          Uang yang sudah tercatat masuk dan sudah dibayarkan.
                        </p>
                        <dl className="mt-1">
                          <BarisAngka
                            label="Deposito berjalan (pokok terkunci)"
                            nilai={
                              ringkasanDeposito === undefined
                                ? "Memuat..."
                                : rupiah(ringkasanDeposito.pokokBerjalan)
                            }
                            detail={
                              ringkasanDeposito === undefined
                                ? "pokok deposito yang terkunci sampai jatuh tempo"
                                : ringkasanDeposito.jumlahAktif === 0
                                  ? "belum ada deposito berjalan; pokok terkunci sampai jatuh tempo"
                                  : `${ringkasanDeposito.jumlahAktif} deposito berjalan; pokok terkunci sampai jatuh tempo; hari alokasi dan jatuh tempo tiap setoran tampil di rincian deposito`
                            }
                            tanda="berjalan"
                            catatanRisiko="Pokok terkunci sampai jatuh tempo. Belum dialokasikan ke pinjaman peminjam."
                          />
                          {!pendanaDepositoSaja && (
                            <BarisAngka
                              label="Keuntungan dibukukan (pinjaman tunai)"
                              nilai={rupiah(
                                data.ringkasan.totalKeuntunganPendanaLunas,
                              )}
                              detail="dari pinjaman lunas, sudah final"
                              tanda="dibukukan"
                            />
                          )}
                          {ringkasanDeposito !== undefined &&
                            ringkasanDeposito.imbalDibayarkan > 0 && (
                              <BarisAngka
                                label="Imbal deposito sudah dibayar"
                                nilai={rupiah(ringkasanDeposito.imbalDibayarkan)}
                                detail="imbal yang sudah dibayarkan mesin deposito"
                                tanda="dibukukan"
                              />
                            )}
                          {isPendana && (
                            <BatasBagian nama="nisbah syariah">
                              {!pendanaDepositoSaja && <BarisNisbahSyariah />}
                            </BatasBagian>
                          )}
                          {!pendanaDepositoSaja &&
                            data.ringkasan.jumlahAlokasiKredit > 0 && (
                              <BarisAngka
                                label="Kredit barang (pokok dialokasikan)"
                                nilai={rupiah(data.ringkasan.kreditTersalurkan)}
                                detail={`${data.ringkasan.jumlahAlokasiKredit} alokasi · imbal diperkirakan ${rupiah(data.ringkasan.kreditImbal)}`}
                                tanda="tersalurkan"
                              />
                            )}
                        </dl>
                      </section>

                      <section
                        aria-label="Uang yang sedang diproses"
                        className="rounded-lg border border-amber-200 bg-amber-50/40 px-4 py-2"
                      >
                        <h2 className="flex items-center gap-2 pt-2 text-xs font-semibold uppercase tracking-[0.14em] text-amber-900">
                          <span
                            aria-hidden
                            className="size-2 shrink-0 rounded-[2px] bg-amber-600"
                          />
                          Sedang diproses
                        </h2>
                        <p className="mt-1 text-xs leading-5 text-amber-950/80">
                          Setoran yang sudah dikirim dan belum dicocokkan admin.
                          Uang belum masuk saldo.
                        </p>
                        {ringkasanDeposito === undefined && (
                          <p className="py-3 text-xs text-slate-600">Memuat...</p>
                        )}
                        {ringkasanDeposito !== undefined &&
                          ringkasanDeposito.setoranMenunggu > 0 && (
                            <dl className="mt-1">
                              <BarisAngka
                                label="Setoran menunggu verifikasi"
                                nilai={rupiah(ringkasanDeposito.nominalMenunggu)}
                                detail={`${ringkasanDeposito.setoranMenunggu} setoran sudah dikirim dan belum dicocokkan admin; belum dihitung sebagai uang masuk`}
                                tanda="berjalan"
                              />
                            </dl>
                          )}
                        {ringkasanDeposito !== undefined &&
                          ringkasanDeposito.setoranMenunggu === 0 && (
                            <p className="py-3 text-xs leading-5 text-slate-600">
                              Tidak ada setoran yang menunggu verifikasi.
                            </p>
                          )}
                      </section>

                      <section
                        aria-label="Proyeksi, bukan jaminan"
                        className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-2"
                      >
                        <h2 className="flex flex-wrap items-center gap-2 pt-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-600">
                          <span
                            aria-hidden
                            className="size-2 shrink-0 rounded-[2px] bg-[repeating-linear-gradient(135deg,var(--color-slate-400)_0_3px,transparent_3px_6px)]"
                          />
                          Proyeksi
                          <span className="font-normal normal-case tracking-normal text-slate-500">
                            bukan jaminan
                          </span>
                        </h2>
                        <dl className="mt-1">
                          <BarisAngka
                            label="Proyeksi imbal deposito (perkiraan)"
                            nilai={
                              ringkasanDeposito === undefined
                                ? "Memuat..."
                                : rupiah(ringkasanDeposito.proyeksiImbal)
                            }
                            detail={
                              ringkasanDeposito === undefined
                                ? "sisa hak imbal yang belum dibayar; perkiraan, bukan jaminan"
                                : ringkasanDeposito.jatuhTempoTerdekat !== null
                                  ? `sisa hak imbal yang belum dibayar; jatuh tempo terdekat ${tanggalRingkas(ringkasanDeposito.jatuhTempoTerdekat)}${
                                      hariAlokasiTerdekat !== null
                                        ? ` (hari alokasi ${tanggalRingkas(hariAlokasiTerdekat)})`
                                        : ""
                                    }`
                                  : "sisa hak imbal yang belum dibayar; belum ada deposito berjalan"
                            }
                            tanda="perkiraan"
                            catatanRisiko="Proyeksi, bukan jaminan. Mengikuti tarif tenor yang tersimpan saat setoran."
                          />
                          {!pendanaDepositoSaja && (
                            <BarisAngka
                              label="Proyeksi imbal pinjaman (perkiraan)"
                              nilai={rupiah(
                                data.ringkasan.totalKeuntunganPendanaBelumLunas,
                              )}
                              detail="imbal konvensional atas pinjaman yang masih berjalan"
                              tanda="perkiraan"
                              catatanRisiko="Estimasi, bukan jaminan. Hanya terwujud jika pinjaman lunas."
                            />
                          )}
                        </dl>
                      </section>
                    </div>
                </div>
                  {/*
                   * Saldo dompet: uang yang sudah masuk dan belum dikunci.
                   * Angka dibaca dari ledger lewat `myWallet`; selama belum tiba
                   * ditulis "Memuat..." supaya tidak tampil Rp0 palsu. Bisa
                   * ditarik adalah saldo setelah dikurangi yang terkunci di
                   * siklus berjalan, terkunci deposito, dan tertahan penarikan.
                   */}
                  <section
                    aria-labelledby="judul-saldo-dompet"
                    className={`${FOLIO.jalur} mt-4 px-4 py-3`}
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <h2
                        id="judul-saldo-dompet"
                        className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                      >
                        <span
                          aria-hidden
                          className="size-2 shrink-0 rounded-[2px] bg-emerald-700"
                        />
                        Saldo dompet
                      </h2>
                      <p className="text-lg font-semibold leading-tight tabular-nums text-navy">
                        {dompet === undefined
                          ? "Memuat..."
                          : rupiah(dompet.saldo)}
                      </p>
                    </div>
                    <dl className="mt-2 grid gap-x-5 gap-y-1.5 border-t border-slate-200 pt-2 text-xs sm:grid-cols-3">
                      <div>
                        <dt className="uppercase tracking-[0.12em] text-muted-foreground">
                          Bisa ditarik
                        </dt>
                        <dd className="mt-0.5 font-semibold tabular-nums text-emerald-800">
                          {dompet === undefined
                            ? "Memuat..."
                            : rupiah(dompet.bisaDitarik)}
                        </dd>
                      </div>
                      <div>
                        <dt className="uppercase tracking-[0.12em] text-muted-foreground">
                          Terkunci deposito
                        </dt>
                        <dd className="mt-0.5 font-semibold tabular-nums text-navy">
                          {dompet === undefined
                            ? "Memuat..."
                            : rupiah(dompet.terkunciDeposito)}
                        </dd>
                      </div>
                      {dompet !== undefined && dompet.tertahanPenarikan > 0 && (
                        <div>
                          <dt className="uppercase tracking-[0.12em] text-muted-foreground">
                            Tertahan penarikan
                          </dt>
                          <dd className="mt-0.5 font-semibold tabular-nums text-amber-800">
                            {rupiah(dompet.tertahanPenarikan)}
                          </dd>
                        </div>
                      )}
                    </dl>
                    <p className="mt-2 max-w-3xl text-xs leading-5 text-muted-foreground">
                      Saldo dompet adalah uang yang sudah masuk dan belum
                      ditempatkan. Yang bisa ditarik adalah saldo setelah
                      dikurangi pokok yang terkunci di siklus berjalan, terkunci
                      deposito, dan tertahan penarikan.
                    </p>
                  </section>
                  {teksImbalBerikutnya !== null && (
                    <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-xs leading-5 text-emerald-950">
                      {teksImbalBerikutnya} Angka ini proyeksi, bukan jaminan.
                    </p>
                  )}
                </>
                )
              ) : (
                <div className="mt-5 grid items-start gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
                  <KartuRingkasan
                    label="Dana tersalurkan (pinjaman + gadai)"
                    nilai={rupiah(angkaPortofolio.danaTersalurkan)}
                    detail="pokok pinjaman dan gadai semua pendana"
                    icon={<HandCoins className="size-4" />}
                    aksen="tersalurkan"
                  />
                  <dl className={`${FOLIO.jalur} px-4 py-1.5`}>
                    <BarisAngka
                      label="Masih berjalan (pinjaman + gadai)"
                      nilai={rupiah(angkaPortofolio.saldoBerjalan)}
                      detail="pokok pinjaman dan sisa pokok gadai yang belum kembali"
                      tanda="berjalan"
                      catatanRisiko="Dana ini belum kembali dan dapat terlambat atau tidak kembali."
                    />
                    <BarisAngka
                      label="Keuntungan dibukukan (pinjaman tunai)"
                      nilai={rupiah(data.ringkasan.totalKeuntunganPendanaLunas)}
                      detail="dari pinjaman lunas, sudah final"
                      tanda="dibukukan"
                    />
                    <BarisAngka
                      label="Estimasi keuntungan (perkiraan)"
                      nilai={rupiah(
                        data.ringkasan.totalKeuntunganPendanaBelumLunas,
                      )}
                      detail="imbal konvensional atas pinjaman yang masih berjalan"
                      tanda="perkiraan"
                      catatanRisiko="Estimasi, bukan jaminan. Hanya terwujud jika pinjaman lunas."
                    />
                    {data.ringkasan.jumlahAlokasiKredit > 0 && (
                      <BarisAngka
                        label="Kredit barang (pokok dialokasikan)"
                        nilai={rupiah(data.ringkasan.kreditTersalurkan)}
                        detail={`${data.ringkasan.jumlahAlokasiKredit} alokasi · imbal diperkirakan ${rupiah(data.ringkasan.kreditImbal)}`}
                        tanda="tersalurkan"
                      />
                    )}
                  </dl>
                </div>
              )}

              {/* Baris kecil: angka semua status dan dua produk tanpa pengajuan.
                  Nominalnya digabung dari semua status (ditinjau, ditolak, lunas),
                  jadi labelnya menyebut itu apa adanya, bukan "pinjaman tunai". */}
              {!pendanaDepositoSaja && !belumAdaSetoran && (
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs leading-5 text-muted-foreground">
                  <span>
                    Total nominal semua pengajuan:{" "}
                    <strong className="font-semibold tabular-nums text-navy">
                      {rupiah(data.ringkasan.nilaiPinjaman)}
                    </strong>{" "}
                    ({data.ringkasan.jumlahPinjaman} pengajuan, semua status
                    termasuk ditolak)
                  </span>
                  <span>
                    {isPendana
                      ? `Produk lain di portofolio Anda: kredit barang ${data.ringkasan.jumlahKredit}`
                      : data.ringkasan.jumlahGadai === 0 &&
                          data.ringkasan.jumlahKredit === 0
                        ? "Produk lain: belum ada pengajuan"
                        : `Produk lain: gadai ${data.ringkasan.jumlahGadai} · kredit barang ${data.ringkasan.jumlahKredit}`}
                  </span>
                  <span>
                    {data.ringkasan.menungguReview} pengajuan menunggu review
                  </span>
                </div>
              )}

              {/*
               * Penanda batas angka duduk tepat di bawah angka puncak, bukan
               * hanya di dalam tab daftar: pembaca harus tahu cakupan angka
               * sebelum menyimpulkan portofolionya kecil. Hanya muncul bila
               * batas keras agregat benar-benar tersentuh.
               */}
              {data.ringkasan.pinjamanTerpotong && (
                <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-950">
                  <TriangleAlert
                    className="size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  Angka portofolio di atas dihitung dari{" "}
                  {data.batasAgregat.toLocaleString("id-ID")} pinjaman terbaru.
                  Pinjaman yang lebih lama belum ikut dijumlahkan.
                </p>
              )}

              {/* Catatan mikro dekat angka: dipindahkan dari kaki halaman supaya
                  terbaca bersama angkanya, bukan setelah menggulir jauh. */}
              <p className="mt-2 max-w-3xl text-xs leading-5 text-muted-foreground">
                {CATATAN_INTERNAL_SINGKAT}
              </p>

              {isPendana && !pendanaDepositoSaja && (
                <BatasBagian nama="siklus pencairan">
                  <CatatanSiklus />
                </BatasBagian>
              )}
            </section>

            {isPendana && (
              <Tabs
                value={tabUtama}
                onValueChange={(nilai) => setTabUtama(nilai as TabUtama)}
                className="mt-5"
              >
                <TabsList
                  aria-label="Bagian ruang pendana"
                  className="h-auto w-full flex-nowrap justify-start gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-white p-1 [scrollbar-width:none] [&_button]:whitespace-nowrap [&::-webkit-scrollbar]:hidden"
                >
                  <TabsTrigger
                    value="ringkasan"
                    className="min-h-11 flex-none items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-slate-600 data-[state=active]:bg-emerald-700 data-[state=active]:text-white"
                  >
                    <Wallet className="size-3.5" aria-hidden="true" />
                    Ringkasan
                  </TabsTrigger>
                  <TabsTrigger
                    value="setoran"
                    className="min-h-11 flex-none items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-slate-600 data-[state=active]:bg-emerald-700 data-[state=active]:text-white"
                  >
                    <Upload className="size-3.5" aria-hidden="true" />
                    Setoran
                  </TabsTrigger>
                  <TabsTrigger
                    value="portofolio"
                    className="min-h-11 flex-none items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-slate-600 data-[state=active]:bg-emerald-700 data-[state=active]:text-white"
                  >
                    <HandCoins className="size-3.5" aria-hidden="true" />
                    Portofolio
                  </TabsTrigger>
                  <TabsTrigger
                    value="laporan"
                    className="min-h-11 flex-none items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-slate-600 data-[state=active]:bg-emerald-700 data-[state=active]:text-white"
                  >
                    <FileText className="size-3.5" aria-hidden="true" />
                    Laporan
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            )}

            {isPendana && tabUtama === "portofolio" && tidakAdaPortofolio && (
              <section className="mt-5 rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center">
                <h2 className="text-sm font-semibold text-navy">
                  Belum ada portofolio pinjaman
                </h2>
                <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-slate-600">
                  Belum ada pinjaman, gadai, atau kredit barang yang tercatat
                  atas nama Anda. Jika sudah menyetor, posisi dan jadwal
                  imbalnya ada di tab Ringkasan dan Setoran.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setTabUtama("ringkasan")}
                  className="mt-3 min-h-11"
                >
                  Buka ringkasan
                </Button>
              </section>
            )}

            {isPendana &&
              tabUtama === "laporan" &&
              (!punyaPenempatanAktif || pendanaDepositoSaja) && (
                <section className="mt-5 rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center">
                  <h2 className="text-sm font-semibold text-navy">
                    {pendanaDepositoSaja
                      ? "Laporan pinjaman tidak tersedia untuk deposito saja"
                      : "Laporan dan analitik muncul setelah ada penempatan aktif"}
                  </h2>
                  <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-slate-600">
                    {pendanaDepositoSaja
                      ? "Akun ini hanya memiliki penempatan berjangka. Ringkasan dan jadwal imbalnya tersedia di tab Ringkasan dan Setoran."
                      : "Setelah satu setoran terverifikasi atau pinjaman berjalan, analitik, kalkulator, dan laporan akan tampil di sini."}
                  </p>
                  <Button
                    type="button"
                    onClick={() => setTabUtama("setoran")}
                    className="mt-3 min-h-11"
                  >
                    Buka setoran
                  </Button>
                </section>
              )}

            {/* Jalur cepat admin: pendana yang bertanya lewat WhatsApp biasanya
                ingin rekening tujuan setoran. Rekeningnya sudah dibaca halaman
                ini dari Pengaturan Sistem, jadi kartunya cukup mengirim draf —
                hanya untuk admin, bukan pendana atau pemantau. */}
            {role === "admin" && <TombolWaPembayaran />}

            {/* Pinjaman berjalan diletakkan tepat di bawah angka pokok:
                pertanyaan "pinjaman saya bagaimana" dijawab sebelum bagian
                penjelasan, bukan setelah menggulir melewati semuanya. Untuk
                pendana deposito-saja blok pinjaman tidak relevan dan
                disembunyikan. */}
            {tampilDi("ringkasan") &&
              !pendanaDepositoSaja &&
              tampilDidanai.length > 0 && (
              <section
                aria-labelledby="judul-sedang-berjalan"
                className="animate-masuk mt-5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-2">
                  <h2 id="judul-sedang-berjalan" className="text-sm font-semibold text-navy">
                    Sedang berjalan
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {tampilDidanai.length} pinjaman ·{" "}
                      {rupiah(
                        tampilDidanai.reduce(
                          (total, b) => total + b.pokokPinjaman,
                          0,
                        ),
                      )}{" "}
                      pokok
                    </span>
                  </h2>
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11 gap-1 text-xs"
                    onClick={() => {
                      setTab("didanai");
                      setTabUtama("portofolio");
                      window.setTimeout(() => {
                        document
                          .getElementById("daftar-pengajuan")
                          ?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }, 60);
                    }}
                  >
                    Lihat semua
                  </Button>
                </div>
                <ul className="divide-y divide-slate-200">
                  {tampilDidanai.slice(0, 3).map((b) => {
                    const tampilan = ringkasJatuhTempoPendana(b, sekarang);
                    return (
                      <li
                        key={b._id}
                        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-xs"
                      >
                        <span className="flex min-w-0 flex-wrap items-center gap-2">
                          <span
                            className={
                              samar
                                ? "break-all font-mono text-xs font-semibold text-slate-900"
                                : "truncate font-medium uppercase text-slate-900"
                            }
                          >
                            {samar
                              ? b.nomorReferensi
                              : tampilNama(b.namaLengkap)}
                          </span>
                          {!samar && (
                            <span className="font-mono text-xs text-slate-500">
                              {b.nomorReferensi}
                            </span>
                          )}
                        </span>
                        <span className="flex items-center gap-3">
                          <span className="font-semibold tabular-nums text-navy">
                            {rupiah(b.pokokPinjaman)}
                          </span>
                          <span
                            className={
                              tampilan.mencolok
                                ? "text-xs font-medium text-rose-700"
                                : "text-xs font-medium text-slate-600"
                            }
                          >
                            {tampilan.ada
                              ? `${tampilan.teks} · ${tampilan.hitung}`
                              : tampilan.hitung}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {/* Posisi deposito berjalan: pokok yang dikunci + proyeksi imbal
                dari mesin deposito. Diletakkan sebelum kartu tambah penempatan
                supaya pendana yang baru menyetor melihat posisinya lebih dulu,
                bukan hanya riwayat setoran. */}
            {isPendana && tampilDi("ringkasan") && (
              <BatasBagian nama="deposito pendana">
                <DepositoPendana data={depositoSaya} />
              </BatasBagian>
            )}

            {/* Satu-satunya jalan pendana menambah penempatan dari ruangnya
                sendiri. Pengajuan dan bukti dikirim dari sini; admin tetap
                mencocokkan mutasi sebelum saldo dikreditkan. */}
            {isPendana && (
              <BatasBagian nama="pengajuan penempatan">
                <AjukanPenempatan
                  tampilkanKartu={tabUtama === "setoran"}
                  buka={dialogSetoranTerbuka}
                  onBukaChange={setDialogSetoranTerbuka}
                />
              </BatasBagian>
            )}

            {isPendana && tampilDi("setoran") && (
              <div id="tarik-saldo" className="scroll-mt-20">
              <BatasBagian nama="penarikan saldo">
                <PenarikanSaldoPendana />
              </BatasBagian>
              </div>
            )}

            {/* Kesehatan portofolio dulu, lalu penjelasan risikonya: keadaan dana
                sebelum aturan mainnya. Untuk pendana deposito-saja seluruh
                angkanya nol karena tidak ada pinjaman, jadi bagian ini
                disembunyikan. */}
            {!pendanaDepositoSaja &&
              tampilLengkap &&
              tampilDi("laporan") &&
              punyaPenempatanAktif && (
              <div id="kesehatan" className="scroll-mt-20">
                <KesehatanPortofolio angka={kesehatan} />
              </div>
            )}

            {!isPendana && (
              <>
            <PanelRisikoPendanaan />

            {/*
             * Persetujuan risiko tepat sesudah panel risikonya, dan sebelum
             * angka keuntungan mana pun: pertanyaan "sudahkah saya menyetujui
             * ini?" dijawab setelah risikonya terbaca, bukan setelah angkanya
             * ditafsirkan. Selama statusnya belum tiba, yang tampil baris memuat
             * setinggi kartunya — supaya tidak ada lompatan tata letak saat
             * kartunya masuk.
             */}
            <BatasBagian nama="persetujuan risiko">
              <BagianPersetujuan aktif={bolehLihat} />
            </BatasBagian>
              </>
            )}

            {/* Pengingat jatuh tempo pribadi pendana — sesudah keadaan dana dan
                risikonya, tetapi sebelum aturan hitung dan angka keuntungan,
                karena waktu yang mendesak harus terbaca lebih dahulu. Tidak
                tampil saat tidak ada pinjaman berjalan atas nama pembaca
                (termasuk pendana deposito-saja). */}
            {tampilDi("ringkasan") && !pendanaDepositoSaja && (
              <PengingatJatuhTempoPendana
                rows={jatuhTempoSaya}
                sekarang={sekarang}
              />
            )}

            {/*
             * Aturan perhitungan menggantikan kotak "untuk apa porsi platform
             * dipakai" yang dulu berdiri sendiri, sekaligus menggantikan ikon
             * `?` yang dulu ditempel berulang di kartu angka: satu tempat untuk
             * semua cara angka di halaman ini dihitung, terbuka sesuai kebutuhan.
             */}
            {!pendanaDepositoSaja &&
              tampilLengkap &&
              tampilDi("laporan") &&
              punyaPenempatanAktif && (
              <AturanPerhitungan peran={isPendana ? "pendana" : "pengelola"} />
            )}

            {/* Ringkasan keuntungan selalu tampil untuk pengelola dan pendana
                campuran: pertanyaan pendana ("berapa yang sudah jadi uang,
                berapa yang masih perkiraan") dijawab di puncak halaman, bukan
                di tengah daftar angka. Untuk pendana deposito-saja angkanya
                nol (imbal deposito sudah tampil di hero dan panel deposito),
                jadi bagian ini disembunyikan. */}
            {!pendanaDepositoSaja &&
              tampilLengkap &&
              tampilDi("laporan") &&
              punyaPenempatanAktif && (
              <div id="keuntungan" className="scroll-mt-20">
                <RingkasanKeuntungan
                  ringkasan={data.ringkasan}
                  pribadi={isPendana}
                />
              </div>
            )}

            {/* Siklus 30 hari: menjawab kapan pokok + imbal benar-benar cair,
                dan bahwa pelunasan awal peminjam tidak mempercepatnya. */}
            {isPendana &&
              !pendanaDepositoSaja &&
              tampilDi("laporan") &&
              punyaPenempatanAktif && (
              <BatasBagian nama="kartu siklus">
                <KartuSiklusPendana />
              </BatasBagian>
            )}

            {/* Tiket doorprize pendana: satu per kelipatan Rp1 juta penempatan dana,
                diakumulasi selama kuartal berjalan. */}
            {isPendana && tampilDi("ringkasan") && (
              <BatasBagian nama="doorprize pendana">
                <DoorprizeWidget peran="pendana" />
              </BatasBagian>
            )}

            {/* Skema pendana TETAP: kalkulator dan portofolio per alokasi.
                Hanya untuk akun pendana; admin memakai tabel rekap di bawah. */}
            {isPendana &&
              !pendanaDepositoSaja &&
              tampilLengkap &&
              tampilDi("laporan") &&
              punyaPenempatanAktif && (
              <>
                {/*
                 * Kalkulator dilipat: ia alat bantu, bukan keadaan dana.
                 * Pendana yang hanya ingin melihat posisinya tidak perlu
                 * melewati formulir simulasi setiap kali membuka halaman.
                 */}
                <details className={`${FOLIO.jalur} mt-4 px-4 py-3`}>
                  <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-sm text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2">
                    Simulasi penempatan
                  </summary>
                  <div className="mt-3">
                    <BatasBagian nama="simulasi penempatan">
                      <KalkulatorImbalPendana />
                    </BatasBagian>
                  </div>
                </details>
                <BatasBagian nama="portofolio per alokasi">
                  <PortofolioPendanaanSection />
                </BatasBagian>
              </>
            )}

            {isPendana && tampilDi("portofolio") && (
              <BatasBagian nama="pinjaman yang Anda danai">
                <PinjamanDidanaiSaya />
              </BatasBagian>
            )}

            {tampilDi("portofolio") && rekapPendana.length > 0 && (
              <section className="animate-masuk mt-6">
                <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-slate-200 pb-2">
                  <h2
                    id="pendana"
                    className="flex scroll-mt-24 items-baseline gap-2.5 text-base font-semibold tracking-tight text-navy"
                  >
                    <span
                      aria-hidden
                      className={`text-xs text-emerald-700 ${FOLIO.kode}`}
                    >
                      {nomorFolio(7)}
                    </span>
                    <Coins className="size-4 text-emerald-700" aria-hidden />{" "}
                    {isPendana ? "Portofolio Anda" : "Rekap Dana Pendana"}
                  </h2>
                  <p className="max-w-md text-xs leading-5 text-muted-foreground">
                    {isPendana ? (
                      <>
                        Seluruh angka di halaman ini hanya dihitung dari
                        pinjaman yang alokasinya atas nama Anda.
                      </>
                    ) : (
                      <>
                        Model <strong>1 pinjaman = 1 pendana</strong>. Setiap
                        angka dihitung dari pinjaman yang tercatat atas nama
                        pendana itu.
                      </>
                    )}
                  </p>
                </div>
                {/*
                 * Dua pembaca, dua bentuk. Admin dan pemantau membandingkan
                 * semua pendana, jadi mereka menerima satu tabel dengan kepala
                 * kolom yang melekat saat digulir dan baris total di dasarnya.
                 * Akun pendana menerima portofolionya sendiri: server tidak
                 * pernah mengirimkan baris pendana lain kepadanya, jadi yang
                 * ditampilkan hanya posisinya sendiri, tanpa tabel kosong satu
                 * baris.
                 */}
                {/* Rekap seluruh pendana sebagai berkas: hanya Super Admin,
                    karena isinya posisi keuangan semua pendana. Pendana dan
                    sesi akses bersama tidak punya akses ke angka ini. */}
                {role === "admin" && <RekapPendanaUnduhan className="mt-3" />}
                <div className="mt-3">
                  {isPendana && rekapPendana[0] !== undefined ? (
                    <PortofolioPendana
                      r={rekapPendana[0]}
                      namaTampil={tampilNama}
                      persenLayanan={data.ringkasan.persenPotonganAdmin}
                    />
                  ) : (
                    <TabelPendana
                      rekap={rekapPendana}
                      rincianPerkiraan={rincianPerkiraan}
                      namaTampil={tampilNama}
                      aktif={filter.pendana === "" ? null : filter.pendana}
                      onPilih={pilihPendana}
                    />
                  )}
                </div>
              </section>
            )}

            {/* Pengaturan kontak laporan + tombol minta laporan, hanya untuk akun
                pemilik portofolio: laporan ini salinan angka pinjaman di atasnya,
                dan admin/pemantau tidak punya laporan untuk dikirim ke dirinya
                sendiri. Pendana deposito-saja tidak punya portofolio pinjaman,
                jadi laporan ini tidak relevan baginya. Diletakkan persis sesudah
                angka portofolionya supaya yang diminta jelas: berkas berisi
                angka yang baru dibaca. */}
            {isPendana &&
              !pendanaDepositoSaja &&
              tampilLengkap &&
              tampilDi("laporan") &&
              punyaPenempatanAktif && (
              <BatasBagian nama="laporan portofolio">
                <BagianLaporan />
              </BatasBagian>
            )}

            {/*
             * Daftar pinjaman: nomor indeksnya sama dengan nomor yang dipakai
             * di indeks jangkar di puncak halaman. Untuk pendana deposito-saja
             * seluruh tab pinjaman/gadai/kredit/lokasi tidak relevan, jadi
             * bagian ini tidak dirender sama sekali.
             */}
            {tampilDi("portofolio") &&
              !pendanaDepositoSaja &&
              !(isPendana && tidakAdaPortofolio) && (
              <>
                <KepalaFolio
                  nomor={8}
                  judul="Daftar pengajuan"
                  catatan="Satu pengajuan satu baris, terbagi menurut status"
                  className="mt-6 scroll-mt-24"
                />

                <Tabs
              value={tab}
              onValueChange={setTab}
              id="daftar-pengajuan"
              className="animate-masuk scroll-mt-20"
            >
              <TabsList
                aria-label="Kategori pengajuan"
                className="sticky top-14 z-30 h-auto w-full flex-nowrap justify-start gap-x-1 overflow-x-auto rounded-none border-b border-gold/40 bg-white p-0 [scrollbar-width:none] [&_button]:whitespace-nowrap lg:flex-wrap [&::-webkit-scrollbar]:hidden"
              >
                {tabTampil.includes("belum") && (
                  <TabsTrigger
                    value="belum"
                    className="group h-11 flex-none items-center gap-2 rounded-none border-b-2 border-transparent px-3.5 text-xs font-medium text-slate-600 transition-colors hover:text-navy data-[state=active]:border-emerald-700 data-[state=active]:text-navy"
                  >
                    <Timer className="size-3.5" /> Belum didanai
                    <span className="ml-0.5 text-xs font-semibold tabular-nums text-slate-600 group-data-[state=active]:text-emerald-800">
                      {pinjamanBaru.length}
                    </span>
                  </TabsTrigger>
                )}
                <TabsTrigger
                  value="didanai"
                  className="group h-11 flex-none items-center gap-2 rounded-none border-b-2 border-transparent px-3.5 text-xs font-medium text-slate-600 transition-colors hover:text-navy data-[state=active]:border-emerald-700 data-[state=active]:text-navy"
                >
                  <HandCoins className="size-3.5" /> Disalurkan
                  <span className="ml-0.5 text-xs font-semibold tabular-nums text-slate-600 group-data-[state=active]:text-emerald-800">
                    {pinjamanDidanai.length}
                  </span>
                </TabsTrigger>
                <TabsTrigger
                  value="lunas"
                  className="group h-11 flex-none items-center gap-2 rounded-none border-b-2 border-transparent px-3.5 text-xs font-medium text-slate-600 transition-colors hover:text-navy data-[state=active]:border-emerald-700 data-[state=active]:text-navy"
                >
                  <BadgeCheck className="size-3.5" /> Lunas
                  <span className="ml-0.5 text-xs font-semibold tabular-nums text-slate-600 group-data-[state=active]:text-emerald-800">
                    {pinjamanLunas.length}
                  </span>
                </TabsTrigger>
                {tabTampil.includes("ditolak") && (
                  <TabsTrigger
                    value="ditolak"
                    className="group h-11 flex-none items-center gap-2 rounded-none border-b-2 border-transparent px-3.5 text-xs font-medium text-slate-600 transition-colors hover:text-navy data-[state=active]:border-emerald-700 data-[state=active]:text-navy"
                  >
                    <XCircle className="size-3.5" /> Ditolak
                    <span className="ml-0.5 text-xs font-semibold tabular-nums text-slate-600 group-data-[state=active]:text-emerald-800">
                      {pinjamanDitolak.length}
                    </span>
                  </TabsTrigger>
                )}
                {tabTampil.includes("gadai") && (
                  <TabsTrigger
                    value="gadai"
                    className="group h-11 flex-none items-center gap-2 rounded-none border-b-2 border-transparent px-3.5 text-xs font-medium text-slate-600 transition-colors hover:text-navy data-[state=active]:border-emerald-700 data-[state=active]:text-navy"
                  >
                    <Package className="size-3.5" /> Gadai
                    <span className="ml-0.5 text-xs font-semibold tabular-nums text-slate-600 group-data-[state=active]:text-emerald-800">
                      {data.ringkasan.jumlahGadai}
                    </span>
                  </TabsTrigger>
                )}
                <TabsTrigger
                  value="kredit"
                  className="group h-11 flex-none items-center gap-2 rounded-none border-b-2 border-transparent px-3.5 text-xs font-medium text-slate-600 transition-colors hover:text-navy data-[state=active]:border-emerald-700 data-[state=active]:text-navy"
                >
                  <ShoppingBag className="size-3.5" /> Kredit Barang
                  <span className="ml-0.5 text-xs font-semibold tabular-nums text-slate-600 group-data-[state=active]:text-emerald-800">
                    {data.ringkasan.jumlahKredit}
                  </span>
                </TabsTrigger>
                <TabsTrigger
                  value="lokasi"
                  className="group h-11 flex-none items-center gap-2 rounded-none border-b-2 border-transparent px-3.5 text-xs font-medium text-slate-600 transition-colors hover:text-navy data-[state=active]:border-emerald-700 data-[state=active]:text-navy"
                >
                  <MapPin className="size-3.5" /> Titik terakhir
                </TabsTrigger>
              </TabsList>

              {/* Saringan di atas tabel data pinjaman — nomor referensi (non-admin)
                  atau nama (admin), plus pendana. Disembunyikan di tab peta:
                  daftarnya bukan pengajuan, dan tab gadai tidak punya kolom
                  pendana. */}
              {tab !== "lokasi" && (
                <SaringanPengajuan
                  cari={filter.cari}
                  onCari={(nilai) =>
                    setFilter((lama) => ({ ...lama, cari: nilai }))
                  }
                  pendana={filter.pendana}
                  onPendana={(nama) =>
                    setFilter((lama) => ({ ...lama, pendana: nama }))
                  }
                  pilihanPendana={pendanaTerdaftar}
                  tampilkanPendana={tab !== "gadai"}
                  tampil={jumlahTab.tampil}
                  total={jumlahTab.total}
                  onReset={() => setFilter(FILTER_PENGAJUAN_KOSONG)}
                  namaTampil={tampilNama}
                  hanyaReferensi={samar}
                />
              )}

              {/* ===== Pinjaman baru: belum didanai ===== */}
              <TabsContent value="belum" className="mt-4">
                {tampilBaru.length === 0 ? (
                  <KeadaanKosongDaftar
                    aktif={saringanAktif}
                    pesan="Belum ada pengajuan pinjaman baru yang menunggu didanai."
                  />
                ) : (
                  <>
                    <CatatanTab nada="amber" label="Belum didanai">
                      Pinjaman pada tab ini <strong>belum didanai</strong> —
                      dana belum dialokasikan. Alokasi pendanaan dilakukan dari
                      panel admin.
                    </CatatanTab>
                    <DaftarPinjaman
                      namaTampil={tampilNama}
                      hanyaReferensi={samar}
                      rows={tampilBaru}
                      sekarang={sekarang}
                      persenBungaDefault={data.ringkasan.persenBunga}
                      onDetail={(row) => setDetail({ jenis: "pinjaman", row })}
                      onUbah={
                        role === "admin" ? (row) => setUbah(row) : undefined
                      }
                    />
                    <CatatanTerpotong
                      terpotong={data.terpotong.pinjaman}
                      batas={data.batas}
                    />
                  </>
                )}
              </TabsContent>

              {/* ===== Pinjaman sudah didanai (berjalan, belum lunas) ===== */}
              <TabsContent value="didanai" className="mt-4">
                {tampilDidanai.length === 0 ? (
                  <KeadaanKosongDaftar
                    aktif={saringanAktif}
                    pesan="Belum ada pinjaman yang sudah didanai dan masih berjalan."
                  />
                ) : (
                  <>
                    <CatatanTab nada="emerald" label="Sudah didanai">
                      Pinjaman pada tab ini <strong>sudah didanai</strong> dan
                      masih berjalan. Angka keuntungan di bawah adalah
                      perhitungan atas kewajiban berjalan, bukan bukti mutasi.
                    </CatatanTab>
                    <DaftarPinjaman
                      namaTampil={tampilNama}
                      hanyaReferensi={samar}
                      rows={tampilDidanai}
                      sekarang={sekarang}
                      persenBungaDefault={data.ringkasan.persenBunga}
                      onDetail={(row) => setDetail({ jenis: "pinjaman", row })}
                      onUbah={
                        role === "admin" ? (row) => setUbah(row) : undefined
                      }
                      onCatatPelunasan={
                        role === "admin" ? (row) => setPelunasan(row) : undefined
                      }
                      // Pinjaman yang sudah cair: admin bisa langsung
                      // mengirim rekening cicilan ke peminjamnya tanpa
                      // mengetik nomor WhatsApp.
                      kirimRekening={role === "admin"}
                    />
                    <CatatanTerpotong
                      terpotong={data.terpotong.pinjaman}
                      batas={data.batas}
                    />
                  </>
                )}
              </TabsContent>

              {/* ===== Pinjaman lunas (dipisah ke tab sendiri) ===== */}
              <TabsContent value="lunas" className="mt-4">
                {tampilLunas.length === 0 ? (
                  <KeadaanKosongDaftar
                    aktif={saringanAktif}
                    pesan="Belum ada pinjaman tunai yang berstatus lunas."
                  />
                ) : (
                  <>
                    <CatatanTab nada="emerald" label="Lunas">
                      Pinjaman pada tab ini sudah berstatus{" "}
                      <strong>lunas</strong> pada catatan internal PINDAI. Angka
                      keuntungan pendana dan porsi platform di bawah adalah
                      hasil perhitungan atas kewajiban yang sudah terbayar
                      penuh: porsi platform dihitung dari marjin pinjaman,
                      bukan dari pokok, dan bukan bukti mutasi.
                    </CatatanTab>
                    <DaftarPinjaman
                      namaTampil={tampilNama}
                      hanyaReferensi={samar}
                      rows={tampilLunas}
                      sekarang={sekarang}
                      persenBungaDefault={data.ringkasan.persenBunga}
                      onDetail={(row) => setDetail({ jenis: "pinjaman", row })}
                      onUbah={
                        role === "admin" ? (row) => setUbah(row) : undefined
                      }
                      onCatatKeuntungan={
                        role === "admin"
                          ? (row) => setCatatKeuntungan(targetKeuntungan(row))
                          : undefined
                      }
                      onBatalkanKeuntungan={
                        role === "admin"
                          ? (row) => setBatalKeuntungan(targetKeuntungan(row))
                          : undefined
                      }
                    />
                    <CatatanTerpotong
                      terpotong={data.terpotong.pinjaman}
                      batas={data.batas}
                    />
                  </>
                )}
              </TabsContent>

              {/* ===== Pinjaman ditolak (dipisah dari antrean berjalan) ===== */}
              <TabsContent value="ditolak" className="mt-4">
                {tampilDitolak.length === 0 ? (
                  <KeadaanKosongDaftar
                    aktif={saringanAktif}
                    pesan="Tidak ada pengajuan pinjaman yang ditolak."
                  />
                ) : (
                  <>
                    <CatatanTab nada="red" label="Ditolak internal">
                      Pinjaman pada tab ini berstatus{" "}
                      <strong>ditolak internal</strong> — tidak dilanjutkan
                      dalam alur aplikasi dan tidak memerlukan alokasi dana.
                      Tetap ditampilkan sebagai catatan riwayat.
                    </CatatanTab>
                    <DaftarPinjaman
                      namaTampil={tampilNama}
                      hanyaReferensi={samar}
                      rows={tampilDitolak}
                      sekarang={sekarang}
                      persenBungaDefault={data.ringkasan.persenBunga}
                      onDetail={(row) => setDetail({ jenis: "pinjaman", row })}
                      onUbah={
                        role === "admin" ? (row) => setUbah(row) : undefined
                      }
                    />
                    <CatatanTerpotong
                      terpotong={data.terpotong.pinjaman}
                      batas={data.batas}
                    />
                  </>
                )}
              </TabsContent>

              {/* ===== Gadai ===== */}
              <TabsContent value="gadai" className="mt-4">
                {tampilGadai.length === 0 ? (
                  <KeadaanKosongDaftar
                    aktif={saringanAktif}
                    pesan={
                      isPendana
                        ? "Belum ada gadai yang pokoknya tercatat atas nama Anda."
                        : "Belum ada pengajuan gadai yang tercatat."
                    }
                  />
                ) : (
                  <>
                    <div className="space-y-3 lg:hidden">
                      {tampilGadai.map((row) => (
                        <KartuPengajuan
                          key={row._id}
                          nama={tampilNama(row.namaLengkap)}
                          kode={row.kodePeminjam}
                          nomorReferensi={row.nomorReferensi}
                          hanyaReferensi={samar}
                          status={
                            <StatusBadge status={row.status} kind="pawn" />
                          }
                          onDetail={() => setDetail({ jenis: "gadai", row })}
                        >
                          <InfoKartu label="Barang">
                            <span className="block">{row.deskripsiBarang}</span>
                            <span className="mt-0.5 block text-xs font-normal text-slate-600">
                              {row.kategori}
                            </span>
                          </InfoKartu>
                          <InfoKartu label="Taksiran">
                            {row.nilaiTaksiran === null
                              ? "belum ditaksir"
                              : rupiah(row.nilaiTaksiran)}
                          </InfoKartu>
                          <InfoKartu label="Tanggal">
                            {tanggalRingkas(row.diajukanPada)}
                          </InfoKartu>
                          <InfoKartu label="Lokasi">
                            {row.lokasi === null
                              ? "belum ada titik"
                              : labelUmur(row.lokasi.waktu, sekarang)}
                          </InfoKartu>
                        </KartuPengajuan>
                      ))}
                    </div>
                    <div className="hidden lg:block">
                      <Tabel
                        head={[
                          samar ? "No. referensi" : "Peminjam",
                          "Barang",
                          "Taksiran",
                          "Tanggal",
                          "Status",
                          "Lokasi",
                          "Aksi",
                        ]}
                      >
                        {tampilGadai.map((row) => (
                          <TableRow key={row._id}>
                            <SelPeminjam
                              nama={tampilNama(row.namaLengkap)}
                              kode={row.kodePeminjam}
                              referensi={row.nomorReferensi}
                              hanyaReferensi={samar}
                            />
                            <TableCell className="align-top">
                              <p className="text-slate-900">
                                {row.deskripsiBarang}
                              </p>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {row.kategori}
                              </p>
                            </TableCell>
                            <TableCell className="align-top font-semibold tabular-nums">
                              {row.nilaiTaksiran === null
                                ? "belum ditaksir"
                                : rupiah(row.nilaiTaksiran)}
                            </TableCell>
                            <TableCell className="align-top text-slate-600">
                              {tanggalRingkas(row.diajukanPada)}
                            </TableCell>
                            <TableCell className="align-top">
                              <StatusBadge status={row.status} kind="pawn" />
                            </TableCell>
                            <SelLokasi
                              lokasi={row.lokasi}
                              sekarang={sekarang}
                            />
                            <TableCell className="align-top">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  setDetail({ jenis: "gadai", row })
                                }
                              >
                                <Eye className="mr-1.5 size-3.5" aria-hidden />{" "}
                                Detail
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </Tabel>
                    </div>
                    <CatatanTerpotong
                      terpotong={data.terpotong.gadai}
                      batas={data.batas}
                    />
                  </>
                )}
              </TabsContent>

              {/* ===== Kredit barang ===== */}
              <TabsContent value="kredit" className="mt-4">
                {tampilKredit.length === 0 ? (
                  <KeadaanKosongDaftar
                    aktif={saringanAktif}
                    pesan="Belum ada pengajuan kredit barang yang tercatat."
                  />
                ) : (
                  <>
                    <div className="space-y-3 lg:hidden">
                      {tampilKredit.map((row) => (
                        <KartuPengajuan
                          key={row._id}
                          nama={tampilNama(row.namaLengkap)}
                          kode={row.kodePeminjam}
                          nomorReferensi={row.nomorReferensi}
                          hanyaReferensi={samar}
                          status={<BadgeKredit status={row.status} />}
                          onDetail={() => setDetail({ jenis: "kredit", row })}
                        >
                          <InfoKartu label="Barang">
                            <span className="block">{row.namaBarang}</span>
                            <span className="mt-0.5 block text-xs font-normal text-slate-600">
                              {row.kategori} · {row.merchant}
                            </span>
                          </InfoKartu>
                          <InfoKartu label="Harga">
                            {rupiah(row.hargaBarang)}
                          </InfoKartu>
                          <InfoKartu label="Tenor">
                            {row.tenorBulan} bulan
                            {row.didanaiPada === null
                              ? null
                              : ` · ${row.cicilanDibayar}/${row.tenorBulan} cicilan`}
                            {quoteKreditBaris(row) !== null && (
                              <span className="mt-0.5 block text-xs font-normal text-slate-600">
                                Angsuran{" "}
                                {rupiah(quoteKreditBaris(row)!.cicilanPerBulan)} / bulan
                              </span>
                            )}
                          </InfoKartu>
                          <InfoKartu label="Tanggal">
                            {tanggalRingkas(row.diajukanPada)}
                          </InfoKartu>
                          <InfoKartu label="Pendana">
                            {row.pendana === null
                              ? "—"
                              : tampilNama(row.pendana)}
                          </InfoKartu>
                          <InfoKartu label="Lokasi">
                            {row.lokasi === null
                              ? "belum ada titik"
                              : labelUmur(row.lokasi.waktu, sekarang)}
                          </InfoKartu>
                        </KartuPengajuan>
                      ))}
                    </div>
                    <div className="hidden lg:block">
                      <Tabel
                        head={[
                          samar ? "No. referensi" : "Peminjam",
                          "Barang",
                          "Harga & tenor",
                          "Tanggal",
                          "Status",
                          "Pendana",
                          "Lokasi",
                          "Aksi",
                        ]}
                      >
                        {tampilKredit.map((row) => (
                          <TableRow key={row._id}>
                            <SelPeminjam
                              nama={tampilNama(row.namaLengkap)}
                              kode={row.kodePeminjam}
                              referensi={row.nomorReferensi}
                              hanyaReferensi={samar}
                            />
                            <TableCell className="align-top">
                              <p className="text-slate-900">{row.namaBarang}</p>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {row.kategori} · {row.merchant}
                              </p>
                            </TableCell>
                            <TableCell className="align-top tabular-nums">
                              <p className="font-semibold text-slate-900">
                                {rupiah(row.hargaBarang)}
                              </p>
                              <p className="mt-1 text-xs text-slate-600">
                                {row.tenorBulan} bulan · DP {row.dpPersen}%
                              </p>
                              {quoteKreditBaris(row) !== null && (
                                <p className="mt-1 text-xs font-medium text-emerald-700">
                                  Angsuran{" "}
                                  {rupiah(quoteKreditBaris(row)!.cicilanPerBulan)} / bulan
                                </p>
                              )}
                            </TableCell>
                            <TableCell className="align-top text-slate-600">
                              {tanggalRingkas(row.diajukanPada)}
                            </TableCell>
                            <TableCell className="align-top">
                              <BadgeKredit status={row.status} />
                              {row.didanaiPada === null ? null : (
                                <p className="mt-1 text-xs tabular-nums text-slate-600">
                                  {row.cicilanDibayar}/{row.tenorBulan} cicilan
                                </p>
                              )}
                            </TableCell>
                            <SelPendana
                              pendana={
                                row.pendana === null
                                  ? null
                                  : tampilNama(row.pendana)
                              }
                            />
                            <SelLokasi
                              lokasi={row.lokasi}
                              sekarang={sekarang}
                            />
                            <TableCell className="align-top">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  setDetail({ jenis: "kredit", row })
                                }
                              >
                                <Eye className="mr-1.5 size-3.5" aria-hidden />{" "}
                                Detail
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </Tabel>
                    </div>
                    <CatatanTerpotong
                      terpotong={data.terpotong.kredit}
                      batas={data.batas}
                    />
                  </>
                )}
              </TabsContent>

              {/* ===== Titik terakhir yang terkirim ===== */}
              <TabsContent value="lokasi" className="mt-4 space-y-4">
                <BatasBagian nama="peta lokasi">
                  <TabLokasi
                    namaTampil={tampilNama}
                    hanyaReferensi={samar}
                    sekarang={sekarang}
                  />
                </BatasBagian>
              </TabsContent>
                </Tabs>
              </>
            )}
          </>
        )}
      </main>

      {isPendana && bolehLihat && (
        <nav
          aria-label="Aksi cepat pendana"
          className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-2 border-t border-slate-200 bg-white px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-10px_30px_-18px_rgba(15,23,42,0.35)] sm:hidden"
        >
          <Button
            type="button"
            onClick={bukaSetoran}
            disabled={instruksiSetoran === undefined || !jalurSetoranAktif}
            className="min-h-11 flex-1 gap-1.5 font-semibold"
          >
            <Upload className="size-4" aria-hidden="true" />
            Setor dana
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={bukaTarikSaldo}
            className="min-h-11 flex-1 gap-1.5"
          >
            Tarik saldo
          </Button>
        </nav>
      )}

      <Dialog
        open={detail !== null}
        onOpenChange={(open) => (open ? undefined : setDetail(null))}
      >
        <DialogContent className="w-full gap-0 overflow-hidden rounded-lg border border-gold/40 bg-white p-0 sm:max-w-2xl">
          {/* Kepala modal: hijau tipis sejuk + badge kategori produk di pojok
              kiri atas, supaya jenis pengajuan terbaca sebelum isinya. */}
          <div className="border-b border-gold/40 bg-slate-50/70 px-5 py-4 sm:px-6">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-white px-2 py-0.5 text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800">
              <Tag className="size-3" aria-hidden />
              {LABEL_KATEGORI[detail?.jenis ?? "pinjaman"]}
            </span>
            <DialogHeader className="mt-2 gap-1.5">
              <DialogTitle className="text-lg text-navy">
                {detail?.jenis === "pinjaman"
                  ? "Detail pinjaman tunai"
                  : detail?.jenis === "gadai"
                    ? "Detail gadai"
                    : "Detail kredit barang"}
              </DialogTitle>
              <DialogDescription className="text-xs leading-5">
                Catatan internal PINDAI — ruang lihat saja. Titik lokasi
                terakhir peminjam selalu ditampilkan
                {bolehBerkas
                  ? "; foto barang jaminan ditampilkan untuk akun pendana beremail."
                  : "; foto barang jaminan hanya dibuka untuk akun pendana beremail, bukan sesi kode akses bersama."}{" "}
                NIK, nomor rekening, nomor WhatsApp, dan alamat tidak dikirim
                sebagai kolom terpisah. Dokumen identitas tidak dibagikan ke
                ruang pendana.
              </DialogDescription>
            </DialogHeader>
          </div>
          <div className="max-h-[65dvh] overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
            {detail !== null && (
              <IsiDialog
                detail={detail}
                bolehBerkas={bolehBerkas}
                namaTampil={tampilNama}
                hanyaReferensi={samar}
                sekarang={sekarang}
                persenBungaDefault={
                  data?.ringkasan.persenBunga ?? PINDAI_PRICING.bungaPercent
                }
              />
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Koreksi data pinjaman — hanya Super Admin yang dapat membukanya. */}
      {role === "admin" && (
        <DialogUbahPinjaman row={ubah} onClose={() => setUbah(null)} />
      )}

      {/*
       * Catat pelunasan langsung dari ruang pendana — jalur uang yang sama
       * dengan Peninjauan Pengajuan: nominal dihitung server, jurnal dan hak
       * penyedia dana ikut ditutup, dan nomor mutasi boleh dikosongkan.
       */}
      <DialogCatatPelunasan
        open={role === "admin" && pelunasan !== null}
        onClose={() => setPelunasan(null)}
        loanId={pelunasan?._id ?? null}
        nama={pelunasan === null ? undefined : tampilNama(pelunasan.namaLengkap)}
        nomorReferensi={pelunasan?.nomorReferensi}
      />

      {/*
       * Pencatatan keuntungan pendana — dibuka dari tab Lunas. Server tetap
       * penjaga utama: hanya pinjaman lunas yang bisa dicatat, nominal dihitung
       * ulang di sana, dan setiap catatan masuk Audit Trail.
       */}
      {role === "admin" && (
        <>
          <DialogCatatKeuntungan
            target={catatKeuntungan}
            onClose={() => setCatatKeuntungan(null)}
          />
          <DialogBatalkanKeuntungan
            target={batalKeuntungan}
            onClose={() => setBatalKeuntungan(null)}
          />
        </>
      )}

      {/*
       * Kaki bergaya "tinta": peringatan bahwa angka di ruang ini adalah catatan
       * internal ikut di sini, bukan lagi sebagai kotak putih yang menyela daftar.
       * Dengan begitu bagian paling bawah halaman menjadi penutup yang jelas:
       * apa ruang ini, dan apa batasnya.
       */}
      <footer className="mt-8 bg-navy text-white/70">
        <div className="mx-auto w-full max-w-6xl px-4 py-7 sm:px-6">
          <p className="max-w-3xl text-xs leading-6">
            Angka di ruang ini adalah catatan internal PINDAI dan bukan bukti
            transaksi, jaminan pencairan, maupun penawaran. Status mengikuti
            catatan internal PINDAI. Pokok dana maupun Imbal Hasil pendana
            tidak dijamin oleh LPS atau pihak lain, kecuali ada perjanjian
            tertulis yang menyatakannya.
          </p>
          <p className="mt-3 max-w-3xl text-xs leading-5 text-white/60">
            {PENAFIAN_PINDAI}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
            {/*
             * Warna label di atas latar navy: `gold` (#9c7b3a) hanya 3,03:1 di
             * atas tinta, sedangkan ini teks 12px — jadi dipakai tingkat
             * amber-200 yang terukur 9,6:1. Nilai kuningan gelap tetap dipakai
             * di tempat berlatar terang.
             */}
            <span className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-200">
              PINDAI · Ruang Pendana
            </span>
            <Link
              to="/dashboard"
              className="text-xs font-medium text-white/80 transition-colors hover:text-white"
            >
              Dashboard Peminjam
            </Link>
            <span className="text-xs text-white/55">
              {HAK_CIPTA_PINDAI}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function PenyediaDana() {
  return (
    <BatasRuang>
      <IsiRuang />
    </BatasRuang>
  );
}
