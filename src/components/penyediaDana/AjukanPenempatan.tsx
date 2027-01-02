/**
 * Setor dana (penempatan) dari ruang pendana.
 *
 * Server sudah punya jalurnya (`alokasiDana.requestDeposit`, `myDeposits`,
 * antrean pencocokan admin). Komponen ini menutup jalur pengiriman bukti dari
 * sisi pendana; admin tetap mencocokkan mutasi sebelum saldo dikreditkan.
 *
 * Uang TIDAK masuk saldo saat formulir dikirim. Setoran berstatus
 * `menunggu_verifikasi` sampai admin mencocokkan mutasi bank. Karena itu kartu
 * dan layar sukses menulis urutannya apa adanya, bukan menjanjikan saldo
 * langsung bertambah.
 *
 * Metode yang ditampilkan hanya transfer bank. Nomor referensi transfer tidak
 * diminta; server menyimpannya opsional. Bukti transfer wajib diunggah.
 */
import { useMutation, useQuery } from "convex/react";
import {
  CheckCircle2,
  Coins,
  Copy,
  FileText,
  Image as ImageIcon,
  Loader2,
  Plus,
  Receipt,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RiwayatSetoranPendana } from "@/components/penyediaDana/RiwayatSetoranPendana";
import { api } from "@/convex/_generated/api";
import {
  BATAS_BAWAH_HARI_ALOKASI,
  tanggalJatuhTempoDeposit,
} from "@/lib/depositoPendana";
import {
  CARA_CAIR,
  JENIS_PENEMPATAN,
  KETERANGAN_JENIS_PENEMPATAN,
  LABEL_CARA_CAIR,
  LABEL_JENIS_PENEMPATAN,
  LABEL_MODE_TENOR,
  LABEL_TENOR_PENEMPATAN,
  MAKS_ALOKASI_PER_SETORAN,
  MAKS_ALOKASI_PENEMPATAN,
  MIN_ALOKASI_PENEMPATAN,
  MODE_TENOR,
  TENOR_PENEMPATAN,
  hitungProyeksiPenempatan,
  pesanAlokasiPenempatanTidakValid,
  type CaraCairKeuntungan,
  type JenisPenempatan,
  type ModeTenor,
  type TenorPenempatan,
} from "@/lib/aturanPenempatan";
import { formatRupiah, kelompokkanDigit } from "@/lib/money";
import {
  formatTanggalWIB,
  msKeTanggalInput,
  tanggalKeMsWIB,
} from "@/lib/waktu";
import { unggahDokumen } from "@/lib/unggahDokumen";
import { cn } from "@/lib/utils";
import { tanggalRingkas } from "@/pages/penyedia-dana/format";

/** Batas setoran menurut server (`alokasiDana.MIN_SETORAN` / `MAX_ALOKASI`). */
const MIN_SETORAN = MIN_ALOKASI_PENEMPATAN;
const MAKS_SETORAN = MAKS_ALOKASI_PENEMPATAN;

/** Batas ukuran bukti mengikuti yang diterima server. */
const MAKS_BUKTI_BYTE = 5_000_000;
const TIPE_BUKTI = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

function galatNominal(jumlah: number): string | null {
  if (!Number.isSafeInteger(jumlah) || jumlah <= 0) {
    return "Nominal setoran harus rupiah bulat.";
  }
  if (jumlah < MIN_SETORAN) {
    return `Minimal setoran ${formatRupiah(MIN_SETORAN)}.`;
  }
  if (jumlah > MAKS_SETORAN) {
    return `Setoran maksimal ${formatRupiah(MAKS_SETORAN)} per transaksi.`;
  }
  return null;
}

function galatTanggal(nilai: number, sekarang: number): string | null {
  if (!Number.isSafeInteger(nilai) || nilai <= 0) {
    return "Tanggal transfer tidak valid.";
  }
  if (nilai > sekarang + 5 * 60_000) {
    return "Tanggal transfer tidak boleh melewati hari ini.";
  }
  if (nilai < BATAS_BAWAH_HARI_ALOKASI) {
    return "Tanggal transfer tidak valid.";
  }
  return null;
}

function galatBerkas(bukti: File | null): string | null {
  if (bukti === null) return "Bukti transfer wajib diunggah.";
  if (bukti.type !== "" && !TIPE_BUKTI.includes(bukti.type)) {
    return "Bukti harus berupa JPG, PNG, WebP, atau PDF.";
  }
  if (bukti.size > MAKS_BUKTI_BYTE) {
    return "Bukti transfer maksimal 5 MB.";
  }
  return null;
}

/**
 * Periksa isian sebelum dikirim. Mengembalikan pesan pertama yang gagal, atau
 * `null` bila formulir siap dikirim. Diekspor supaya bisa diuji tanpa DOM.
 */
export function validasiSetoran(isian: {
  jumlah: number;
  tanggal: number;
  ukuranBukti: number;
  adaBukti: boolean;
  sekarang: number;
}): string | null {
  const nominal = galatNominal(isian.jumlah);
  if (nominal !== null) return nominal;
  const tanggal = galatTanggal(isian.tanggal, isian.sekarang);
  if (tanggal !== null) return tanggal;
  if (!isian.adaBukti) return "Bukti transfer wajib diunggah.";
  if (isian.ukuranBukti > MAKS_BUKTI_BYTE) {
    return "Bukti transfer maksimal 5 MB.";
  }
  return null;
}

/** Tanggal input dibaca sebagai 00.00 WIB, bukan tengah malam perangkat. */
function tanggalKeMs(nilai: string): number {
  return tanggalKeMsWIB(nilai) ?? Number.NaN;
}

function formatUkuran(byte: number): string {
  if (byte < 1024) return `${byte} B`;
  if (byte < 1_048_576) return `${Math.max(1, Math.round(byte / 1024))} KB`;
  return `${(byte / 1_048_576).toFixed(1)} MB`;
}

type GalatSetoran = {
  jumlah?: string;
  tanggal?: string;
  bukti?: string;
  umum?: string;
};

type BarisAlokasi = {
  kunci: number;
  jenisPenempatan: JenisPenempatan;
  jumlah: string;
  tenorBulan: TenorPenempatan;
  caraCair: CaraCairKeuntungan;
  /** "ikuti_pinjaman" = tenor & tarif mengikuti pinjaman saat disalurkan. */
  modeTenor: ModeTenor;
};

function barisAlokasiBaru(kunci: number): BarisAlokasi {
  return {
    kunci,
    jenisPenempatan: "pribadi",
    jumlah: "",
    tenorBulan: 1,
    caraCair: "akhir",
    modeTenor: "tetap",
  };
}

function nominalBaris(b: BarisAlokasi): number {
  return Number(b.jumlah.replace(/\D/g, "")) || 0;
}

type AlokasiBerhasil = {
  nomorReferensi: string;
  nomorKontrak: string;
  jenisPenempatan: JenisPenempatan;
  jumlah: number;
  tenorBulan: TenorPenempatan | null;
  tarifPersenPerSiklus: number | null;
  caraCairKeuntungan: CaraCairKeuntungan;
  jatuhTempo: number | null;
  modeTenor: ModeTenor;
};

type BerhasilSetor = {
  nomorReferensi: string;
  jumlah: number;
  tanggalTransfer: number;
  alokasi: AlokasiBerhasil[];
};

export function AjukanPenempatan({
  className,
  buka,
  onBukaChange,
  tampilkanKartu = true,
}: {
  className?: string;
  /** Bila diisi, dialog dikendalikan pemanggil (mis. tombol CTA di hero). */
  buka?: boolean;
  onBukaChange?: (buka: boolean) => void;
  tampilkanKartu?: boolean;
}) {
  const instruksi = useQuery(api.system.getPaymentInstructions, {});
  const setoran = useQuery(api.alokasiDana.myDeposits, {});
  const persetujuan = useQuery(
    api.persetujuanRisiko.statusPersetujuanRisiko,
    {},
  );
  const mintaUrl = useMutation(api.alokasiDana.generateDepositUploadUrl);
  const kirimSetoran = useMutation(api.alokasiDana.requestDeposit);

  const [bukaInternal, setBukaInternal] = useState(false);
  const bukaEfektif = buka ?? bukaInternal;
  const aturBuka = (nilai: boolean) => {
    if (onBukaChange !== undefined) onBukaChange(nilai);
    else setBukaInternal(nilai);
  };

  const [langkah, setLangkah] = useState<1 | 2>(1);
  // Satu baris = satu alokasi = satu kontrak. Satu transfer bisa dipecah ke
  // beberapa jenis/tenor; total setoran = jumlah semua alokasi.
  const kunciBaris = useRef(1);
  const [alokasi, setAlokasi] = useState<BarisAlokasi[]>(() => [
    barisAlokasiBaru(0),
  ]);
  // Waktu acuan proyeksi dikunci saat form dipasang agar render murni.
  const [sekarang] = useState(() => Date.now());
  // "Hari ini" dikunci saat form dipasang: nilai awal, reset, dan batas atas
  // input memakai acuan yang sama dan render tidak memanggil jam sistem.
  const [hariIni] = useState(() => msKeTanggalInput(Date.now()));
  const [tanggal, setTanggal] = useState(hariIni);
  const [bukti, setBukti] = useState<File | null>(null);
  const [pratinjau, setPratinjau] = useState<string | null>(null);
  const [menyeret, setMenyeret] = useState(false);
  const [galat, setGalat] = useState<GalatSetoran>({});
  const [mengirim, setMengirim] = useState(false);
  const [berhasil, setBerhasil] = useState<BerhasilSetor | null>(null);

  const aktif = instruksi?.setoranManualAktif === true;
  const bolehSetor = persetujuan !== undefined && !persetujuan.perluSetuju;
  const barisNominal = alokasi.map(nominalBaris);
  const nominal = barisNominal.reduce((n, x) => n + x, 0);
  const daftar = setoran ?? [];
  const menunggu = daftar.filter(
    (d) =>
      d.status === "menunggu_verifikasi" &&
      d.statusPencocokan !== "ditolak" &&
      d.statusPencocokan !== "dicocokkan",
  ).length;

  // Setiap dialog dibuka mulai dari langkah 1 dengan formulir bersih.
  useEffect(() => {
    if (!bukaEfektif) return;
    setLangkah(1);
    kunciBaris.current = 1;
    setAlokasi([barisAlokasiBaru(0)]);
    setTanggal(hariIni);
    setBukti(null);
    setGalat({});
    setMengirim(false);
    setBerhasil(null);
    setMenyeret(false);
  }, [bukaEfektif, hariIni]);

  // Pratinjau gambar memakai object URL dan dibersihkan saat file berganti.
  useEffect(() => {
    if (bukti === null || !bukti.type.startsWith("image/")) {
      setPratinjau(null);
      return;
    }
    const url = URL.createObjectURL(bukti);
    setPratinjau(url);
    return () => URL.revokeObjectURL(url);
  }, [bukti]);

  function fokus(id: string) {
    if (typeof document === "undefined") return;
    window.requestAnimationFrame(() => document.getElementById(id)?.focus());
  }

  function aturBerkas(file: File | null) {
    setBukti(file);
    const galatBerkasIni = file === null ? undefined : (galatBerkas(file) ?? undefined);
    setGalat((lama) => ({ ...lama, bukti: galatBerkasIni }));
  }

  function ubahAlokasi(
    indeks: number,
    perubahan: Partial<Omit<BarisAlokasi, "kunci">>,
  ) {
    setAlokasi((lama) =>
      lama.map((b, i) => {
        if (i !== indeks) return b;
        const baru = { ...b, ...perubahan };
        // Pinjaman Pribadi (harian) selalu memakai tenor tetap.
        if (baru.jenisPenempatan === "pribadi") baru.modeTenor = "tetap";
        return baru;
      }),
    );
    setGalat((lama) => ({ ...lama, jumlah: undefined }));
  }

  function tambahAlokasi() {
    if (alokasi.length >= MAKS_ALOKASI_PER_SETORAN) return;
    setAlokasi((lama) => [...lama, barisAlokasiBaru(kunciBaris.current++)]);
  }

  function hapusAlokasi(indeks: number) {
    setAlokasi((lama) => lama.filter((_, i) => i !== indeks));
    setGalat((lama) => ({ ...lama, jumlah: undefined }));
  }

  /** Pesan galat pertama dari daftar alokasi, atau null bila semua sah. */
  function galatAlokasi(): string | null {
    if (alokasi.length === 0) {
      return "Tambahkan minimal satu alokasi penempatan.";
    }
    for (let i = 0; i < alokasi.length; i++) {
      const b = alokasi[i]!;
      const pesan = pesanAlokasiPenempatanTidakValid({
        jenisPenempatan: b.jenisPenempatan,
        jumlah: barisNominal[i] ?? 0,
        tenorBulan: b.tenorBulan,
        caraCairKeuntungan: b.caraCair,
        modeTenor: b.modeTenor,
      });
      if (pesan !== null) return `Alokasi ${i + 1}: ${pesan}`;
    }
    if (nominal > MAKS_SETORAN) {
      return `Total setoran maksimal ${formatRupiah(MAKS_SETORAN)} per transaksi.`;
    }
    return null;
  }

  function lanjutKeTransfer() {
    const galatAlokasiIni = galatAlokasi();
    if (galatAlokasiIni !== null) {
      setGalat({ jumlah: galatAlokasiIni });
      fokus("setoran-jumlah");
      return;
    }
    setGalat({});
    setLangkah(2);
    if (typeof document !== "undefined") {
      window.requestAnimationFrame(() => {
        document.getElementById("judul-langkah-2")?.focus();
      });
    }
  }

  async function kirim(acara: FormEvent<HTMLFormElement>) {
    acara.preventDefault();
    if (!bolehSetor) {
      setGalat({
        umum: "Setujui pernyataan risiko pendanaan dulu sebelum mengirim setoran.",
      });
      return;
    }
    if (!aktif) {
      setGalat({ umum: "Penerimaan setoran manual belum dibuka admin." });
      return;
    }
    const tanggalMs = tanggalKeMs(tanggal);
    const berikut: GalatSetoran = {};
    const galatJumlahIni = galatAlokasi();
    const galatTanggalIni = galatTanggal(tanggalMs, Date.now());
    const galatBuktiIni = galatBerkas(bukti);
    if (galatJumlahIni !== null) berikut.jumlah = galatJumlahIni;
    if (galatTanggalIni !== null) berikut.tanggal = galatTanggalIni;
    if (galatBuktiIni !== null) berikut.bukti = galatBuktiIni;
    if (Object.keys(berikut).length > 0) {
      setGalat(berikut);
      if (berikut.jumlah !== undefined) fokus("setoran-jumlah");
      else if (berikut.tanggal !== undefined) fokus("setoran-tanggal");
      else fokus("setoran-bukti");
      return;
    }
    if (bukti === null) return;
    setMengirim(true);
    setGalat({});
    try {
      const buktiPembayaranId = await unggahDokumen(
        bukti,
        () => mintaUrl({}),
        "Bukti transfer",
      );
      const hasil = await kirimSetoran({
        jumlah: nominal,
        metodePembayaran: "transfer",
        tanggalTransfer: tanggalMs,
        alokasi: alokasi.map((b, i) => ({
          jenisPenempatan: b.jenisPenempatan,
          jumlah: barisNominal[i] ?? 0,
          tenorBulan: b.tenorBulan,
          caraCairKeuntungan: b.caraCair,
          modeTenor: b.modeTenor,
        })),
        buktiPembayaranId,
      });
      toast.success(
        `Setoran dikirim dengan nomor referensi ${hasil.nomorReferensi} dan menunggu verifikasi admin. Simpan nomor referensi ini untuk menanyakan statusnya.`,
      );
      setBerhasil({
        nomorReferensi: hasil.nomorReferensi,
        jumlah: nominal,
        tanggalTransfer: tanggalMs,
        alokasi: hasil.alokasi.map((a) => ({
          nomorReferensi: a.nomorReferensi,
          nomorKontrak: a.nomorKontrak,
          jenisPenempatan: a.jenisPenempatan,
          jumlah: a.jumlah,
          tenorBulan: a.tenorBulan,
          tarifPersenPerSiklus: a.tarifPersenPerSiklus,
          caraCairKeuntungan: a.caraCairKeuntungan,
          jatuhTempo: a.jatuhTempo,
          modeTenor: a.modeTenor,
        })),
      });
    } catch (error) {
      setGalat({
        umum:
          error instanceof Error
            ? error.message
            : "Setoran gagal dikirim. Coba lagi.",
      });
    } finally {
      setMengirim(false);
    }
  }

  async function salinNomor() {
    if (berhasil === null) return;
    try {
      await navigator.clipboard.writeText(berhasil.nomorReferensi);
      toast.success("Nomor referensi disalin.");
    } catch {
      toast.error(`Salin manual: ${berhasil.nomorReferensi}`);
    }
  }

  const tanggalMs = tanggalKeMs(tanggal);
  // Proyeksi memakai tanggal transfer yang dipilih (bukan jam render) supaya
  // jatuh tempo di layar sama dengan perhitungan server.
  const dasarWaktu =
    Number.isFinite(tanggalMs) && tanggalMs > 0 ? tanggalMs : sekarang;
  const proyeksiBaris = alokasi.map((b, i) => {
    const n = barisNominal[i] ?? 0;
    // Ikuti tenor pinjaman: tenor & tarif baru diketahui setelah penyaluran.
    if (b.modeTenor === "ikuti_pinjaman") return null;
    return n > 0
      ? hitungProyeksiPenempatan(
          n,
          b.jenisPenempatan,
          b.tenorBulan,
          b.caraCair,
          dasarWaktu,
        )
      : null;
  });
  const totalProyeksi = proyeksiBaris.reduce(
    (n, p) => n + (p?.totalKeuntungan ?? 0),
    0,
  );

  return (
    <>
      {tampilkanKartu && (
        <section
          aria-labelledby="judul-ajukan-penempatan"
          className={cn(
            "animate-masuk mt-5 rounded-lg border border-slate-200 bg-white p-4 sm:p-5",
            className,
          )}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 max-w-2xl">
              <h2
                id="judul-ajukan-penempatan"
                className="flex items-center gap-2 text-sm font-semibold text-navy"
              >
                <Coins className="size-4 text-emerald-700" aria-hidden="true" />
                Setor dana
              </h2>
              <p className="mt-1 text-xs leading-6 text-slate-600">
                Setor dana ke rekening PINDAI, unggah bukti transfer, lalu admin
                mencocokkan mutasinya. Setelah mutasi cocok, saldo pendana
                dikreditkan dan penempatan berjalan sesuai tenor yang dipilih.
                Alokasi ke pinjaman mengikuti alur terpisah.
              </p>
              <p className="mt-1 text-xs leading-5 text-slate-600">
                Baru pertama kali?{" "}
                <Link
                  to="/pendana/panduan"
                  className="font-semibold text-emerald-800 underline decoration-gold/50 underline-offset-2 hover:text-emerald-900 focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                >
                  Baca panduan pendana baru
                </Link>
                .
              </p>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-5 text-slate-500">
                <span
                  className={
                    aktif
                      ? "font-medium text-success-foreground"
                      : "font-medium text-amber-800"
                  }
                >
                  {aktif ? "Jalur manual aktif" : "Jalur manual belum dibuka admin"}
                </span>
                <span aria-hidden="true">·</span>
                <span>Transfer bank</span>
              </p>
              {menunggu > 0 && (
                <p className="mt-1.5 text-xs font-medium text-amber-800">
                  {menunggu} setoran sedang menunggu pencocokan admin.
                </p>
              )}
              {persetujuan !== undefined && persetujuan.perluSetuju && (
                <p className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs leading-5 text-amber-900">
                  <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Setujui pernyataan risiko dulu sebelum mengirim setoran.{" "}
                    <a
                      href="#persetujuan"
                      className="inline-flex min-h-11 items-center font-semibold underline decoration-amber-400 underline-offset-2"
                    >
                      Buka persetujuan risiko
                    </a>
                    .
                  </span>
                </p>
              )}
            </div>
            <Button
              type="button"
              onClick={() => aturBuka(true)}
              disabled={instruksi === undefined || !aktif || !bolehSetor}
              className="min-h-11 shrink-0 gap-1.5 text-xs font-semibold"
            >
              <Upload className="size-3.5" aria-hidden="true" />
              Setor dana
            </Button>
          </div>

          {instruksi !== undefined && !aktif && (
            <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
              Penerimaan setoran manual belum dibuka admin. Sementara ini,
              penempatan dicatat lewat tim operasional.
            </p>
          )}

          {instruksi !== undefined && aktif && instruksi.tersedia && (
            <dl className="mt-3 grid gap-x-6 gap-y-1 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                  Atas nama
                </dt>
                <dd className="font-medium text-navy">{instruksi.namaRekening}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                  Bank
                </dt>
                <dd className="font-medium text-navy">{instruksi.namaBank}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                  Nomor rekening
                </dt>
                <dd className="font-mono font-semibold tabular-nums text-navy">
                  {instruksi.nomorRekening}
                </dd>
              </div>
            </dl>
          )}

          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs leading-5 text-amber-950">
            Deposito pendana PINDAI adalah penempatan dana berjangka, bukan
            deposito perbankan dan tidak dijamin LPS. Keuntungan tidak
            dijanjikan; pokok dapat berkurang atau tidak kembali.
          </p>

          <RiwayatSetoranPendana
            setoran={setoran}
            onKirimUlang={
              bolehSetor && aktif ? () => aturBuka(true) : undefined
            }
          />
        </section>
      )}

      <Dialog open={bukaEfektif} onOpenChange={aturBuka}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-lg flex-col gap-0 overflow-hidden p-0 max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:max-h-[95dvh] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-2xl sm:max-h-[calc(100dvh-2rem)]">
          <div className="shrink-0 border-b border-slate-200 bg-slate-50/70 px-4 py-4 pr-12 sm:px-5">
            <DialogHeader className="gap-1.5 text-left">
              <DialogTitle className="flex items-center gap-2 text-base text-navy">
                {berhasil === null ? (
                  <>
                    <Coins className="size-4 text-emerald-700" aria-hidden="true" />
                    Setor dana
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />
                    Setoran terkirim
                  </>
                )}
              </DialogTitle>
              <DialogDescription className="text-xs leading-5">
                {berhasil === null
                  ? `Langkah ${langkah} dari 2. Transfer bank ke rekening PINDAI, lalu unggah bukti.`
                  : "Simpan nomor referensi ini. Uang belum masuk saldo sampai admin mencocokkan bukti dengan mutasi bank."}
              </DialogDescription>
            </DialogHeader>
          </div>

          {berhasil !== null ? (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-center">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800">
                  Menunggu verifikasi admin
                </p>
                <p className="mt-2 break-all font-mono text-lg font-semibold text-navy">
                  {berhasil.nomorReferensi}
                </p>
                <button
                  type="button"
                  onClick={salinNomor}
                  className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
                >
                  <Copy className="size-3.5" aria-hidden="true" />
                  Salin nomor referensi
                </button>
              </div>

              <dl className="mt-3 grid gap-x-4 gap-y-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">Nominal transfer</dt>
                  <dd className="font-semibold tabular-nums text-navy">
                    {formatRupiah(berhasil.jumlah)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Tanggal transfer</dt>
                  <dd className="font-semibold text-navy">
                    {tanggalRingkas(berhasil.tanggalTransfer)}
                  </dd>
                </div>
              </dl>

              <p className="mt-3 text-xs font-semibold text-navy">
                {berhasil.alokasi.length} alokasi & kontrak
              </p>
              <ul className="mt-1.5 space-y-2">
                {berhasil.alokasi.map((a) => (
                  <li
                    key={a.nomorKontrak}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-navy">
                        {LABEL_JENIS_PENEMPATAN[a.jenisPenempatan]}
                      </span>
                      <span className="font-semibold tabular-nums text-navy">
                        {formatRupiah(a.jumlah)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-slate-600">
                      {a.tenorBulan === null
                        ? `Ikuti tenor pinjaman · ${a.caraCairKeuntungan === "bulanan" ? "imbal tiap 30 hari" : "cair penuh di akhir"} · menunggu penyaluran admin`
                        : `${a.tenorBulan} bulan · tarif ${a.tarifPersenPerSiklus ?? 0}% per siklus 30 hari · ${
                            a.caraCairKeuntungan === "bulanan"
                              ? "imbal tiap 30 hari"
                              : "cair penuh di akhir"
                          }`}
                    </p>
                    <p className="mt-0.5 text-slate-600">
                      {a.jatuhTempo === null
                        ? "Jatuh tempo mengikuti pinjaman"
                        : `Jatuh tempo ${tanggalRingkas(a.jatuhTempo)}`}
                    </p>
                    <p className="mt-1 font-mono text-[11px] font-semibold text-emerald-800">
                      Kontrak {a.nomorKontrak}
                    </p>
                  </li>
                ))}
              </ul>

              <ol className="mt-3 space-y-1.5 text-xs leading-5 text-slate-600">
                <li>
                  <strong className="font-semibold text-navy">1.</strong> Simpan
                  bukti transfer dan nomor referensi di atas.
                </li>
                <li>
                  <strong className="font-semibold text-navy">2.</strong> Admin
                  mencocokkan bukti dengan mutasi bank. Anda bisa memantau
                  statusnya di riwayat setoran.
                </li>
                <li>
                  <strong className="font-semibold text-navy">3.</strong> Setelah
                  cocok, saldo dikreditkan dan penempatan berjalan sesuai tenor.
                </li>
              </ol>

              <p className="mt-3 text-xs leading-5 text-slate-500">
                <Link
                  to="/pendana/panduan"
                  className="font-semibold text-emerald-800 underline decoration-gold/50 underline-offset-2"
                >
                  Baca panduan pendana baru
                </Link>{" "}
                sebelum mengirim setoran berikutnya.
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  onClick={() => aturBuka(false)}
                  className="min-h-11 font-semibold"
                >
                  Selesai
                </Button>
                <button
                  type="button"
                  onClick={() => {
                    aturBuka(false);
                    window.setTimeout(() => {
                      document
                        .getElementById("riwayat-setoran")
                        ?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }, 60);
                  }}
                  className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-navy hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
                >
                  Lihat riwayat setoran
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={kirim} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
                {galat.umum !== undefined && (
                  <p
                    id="galat-setoran"
                    role="alert"
                    aria-live="assertive"
                    className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-900"
                  >
                    {galat.umum}
                  </p>
                )}

                {langkah === 1 ? (
                  <div className="space-y-3">
                    <div>
                      <p id="bantuan-jumlah" className="text-xs leading-5 text-muted-foreground">
                        Minimal {formatRupiah(MIN_SETORAN)} per alokasi, total
                        maksimal {formatRupiah(MAKS_SETORAN)} per setoran. Boleh
                        dipecah hingga {MAKS_ALOKASI_PER_SETORAN} alokasi; tiap
                        alokasi punya kontrak sendiri setelah setoran dicocokkan
                        admin.
                      </p>
                      {galat.jumlah !== undefined && (
                        <p id="galat-jumlah" role="alert" className="mt-1 text-xs font-medium text-rose-700">
                          {galat.jumlah}
                        </p>
                      )}
                    </div>

                    {alokasi.map((b, i) => {
                      const proyeksi = proyeksiBaris[i];
                      const idNominal = i === 0 ? "setoran-jumlah" : `setoran-jumlah-${i}`;
                      const nominalIni = barisNominal[i] ?? 0;
                      return (
                        <div
                          key={b.kunci}
                          className="rounded-lg border border-slate-200 bg-slate-50/50 p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-navy">
                              Alokasi {i + 1}
                            </p>
                            {alokasi.length > 1 && (
                              <button
                                type="button"
                                onClick={() => hapusAlokasi(i)}
                                className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700"
                                aria-label={`Hapus alokasi ${i + 1}`}
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                                Hapus
                              </button>
                            )}
                          </div>

                          <div className="mt-2">
                            <Label htmlFor={`setoran-jenis-${i}`}>Jenis penempatan</Label>
                            <Select
                              value={b.jenisPenempatan}
                              onValueChange={(nilai) =>
                                ubahAlokasi(i, {
                                  jenisPenempatan: nilai as JenisPenempatan,
                                })
                              }
                            >
                              <SelectTrigger id={`setoran-jenis-${i}`} className="mt-1 min-h-11">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {JENIS_PENEMPATAN.map((j) => (
                                  <SelectItem key={j} value={j}>
                                    {LABEL_JENIS_PENEMPATAN[j]}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <p className="mt-1 text-xs leading-5 text-muted-foreground">
                              {KETERANGAN_JENIS_PENEMPATAN[b.jenisPenempatan]}
                            </p>
                          </div>

                          {b.jenisPenempatan !== "pribadi" && (
                            <div className="mt-2">
                              <Label htmlFor={`setoran-mode-${i}`}>
                                Mode tenor
                              </Label>
                              <Select
                                value={b.modeTenor}
                                onValueChange={(nilai) =>
                                  ubahAlokasi(i, {
                                    modeTenor: nilai as ModeTenor,
                                  })
                                }
                              >
                                <SelectTrigger
                                  id={`setoran-mode-${i}`}
                                  className="mt-1 min-h-11"
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {MODE_TENOR.map((m) => (
                                    <SelectItem key={m} value={m}>
                                      {LABEL_MODE_TENOR[m]}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              {b.modeTenor === "ikuti_pinjaman" && (
                                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                                  Tenor &amp; tarif mengikuti pinjaman yang
                                  disalurkan admin ke jenis yang sama. Jadwal
                                  imbal dimulai saat penyaluran dicatat.
                                </p>
                              )}
                            </div>
                          )}

                          <div className="mt-2">
                            <Label htmlFor={idNominal}>Nominal alokasi</Label>
                            <Input
                              id={idNominal}
                              inputMode="numeric"
                              className="mt-1 tabular-nums"
                              placeholder="1.000.000"
                              value={b.jumlah}
                              onChange={(e) =>
                                ubahAlokasi(i, {
                                  jumlah: kelompokkanDigit(e.target.value),
                                })
                              }
                              aria-invalid={galat.jumlah !== undefined}
                              aria-describedby={galat.jumlah !== undefined ? "galat-jumlah" : "bantuan-jumlah"}
                            />
                          </div>

                          <div className="mt-2 grid gap-3 sm:grid-cols-2">
                            {b.modeTenor === "tetap" ? (
                              <div>
                                <Label htmlFor={`setoran-tenor-${i}`}>Tenor</Label>
                                <Select
                                  value={String(b.tenorBulan)}
                                  onValueChange={(nilai) =>
                                    ubahAlokasi(i, {
                                      tenorBulan: Number(nilai) as TenorPenempatan,
                                    })
                                  }
                                >
                                  <SelectTrigger id={`setoran-tenor-${i}`} className="mt-1 min-h-11">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {TENOR_PENEMPATAN.map((t) => (
                                      <SelectItem key={t} value={String(t)}>
                                        {LABEL_TENOR_PENEMPATAN[t]} ({t} siklus)
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            ) : (
                              <p className="self-end text-xs leading-5 text-muted-foreground">
                                Tenor mengikuti pinjaman; tidak dipilih di sini.
                              </p>
                            )}
                            <div>
                              <Label htmlFor={`setoran-cara-cair-${i}`}>Cara cair imbal</Label>
                              <Select
                                value={b.caraCair}
                                onValueChange={(nilai) =>
                                  ubahAlokasi(i, {
                                    caraCair: nilai as CaraCairKeuntungan,
                                  })
                                }
                              >
                                <SelectTrigger id={`setoran-cara-cair-${i}`} className="mt-1 min-h-11">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {CARA_CAIR.map((c) => (
                                    <SelectItem key={c} value={c}>
                                      {LABEL_CARA_CAIR[c]}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          </div>

                          {proyeksi !== null && (
                            <dl className="mt-2 grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:grid-cols-4">
                              <div>
                                <dt className="text-muted-foreground">Tarif / siklus</dt>
                                <dd className="font-semibold tabular-nums text-navy">
                                  {proyeksi.tarifPersenPerSiklus}%
                                </dd>
                              </div>
                              <div>
                                <dt className="text-muted-foreground">Imbal / siklus</dt>
                                <dd className="font-semibold tabular-nums text-navy">
                                  {formatRupiah(proyeksi.keuntunganPerBulan)}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-muted-foreground">Total imbal {b.tenorBulan} bln</dt>
                                <dd className="font-semibold tabular-nums text-navy">
                                  {formatRupiah(proyeksi.totalKeuntungan)}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-muted-foreground">Jatuh tempo</dt>
                                <dd className="font-semibold text-navy">
                                  {formatTanggalWIB(proyeksi.jatuhTempo, {
                                    day: "numeric",
                                    month: "short",
                                    year: "numeric",
                                  })}
                                </dd>
                              </div>
                              <p className="col-span-2 text-xs leading-5 text-muted-foreground sm:col-span-4">
                                {b.caraCair === "bulanan"
                                  ? `Imbal ${formatRupiah(proyeksi.keuntunganPerBulan)} dibayar tiap siklus 30 hari; pokok ${formatRupiah(nominalIni)} kembali di akhir tenor.`
                                  : `Pokok ${formatRupiah(nominalIni)} + seluruh imbal ${formatRupiah(proyeksi.totalKeuntungan)} dibayar sekaligus saat jatuh tempo.`}{" "}
                                Angka ini proyeksi, bukan jaminan.
                              </p>
                            </dl>
                          )}
                        </div>
                      );
                    })}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={tambahAlokasi}
                        disabled={alokasi.length >= MAKS_ALOKASI_PER_SETORAN}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-navy hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        Tambah alokasi
                      </button>
                      <p className="text-xs text-muted-foreground">
                        {alokasi.length} alokasi · maksimal {MAKS_ALOKASI_PER_SETORAN}
                      </p>
                    </div>

                    <dl className="grid gap-2 rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-xs sm:grid-cols-3">
                      <div>
                        <dt className="text-muted-foreground">Total setoran</dt>
                        <dd className="font-semibold tabular-nums text-navy">
                          {formatRupiah(nominal)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Total proyeksi imbal</dt>
                        <dd className="font-semibold tabular-nums text-navy">
                          {formatRupiah(totalProyeksi)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Jatuh tempo terdekat</dt>
                        <dd className="font-semibold text-navy">
                          {(() => {
                            const daftarJatuhTempo = proyeksiBaris
                              .map((p) => p?.jatuhTempo)
                              .filter((x): x is number => x !== undefined);
                            return daftarJatuhTempo.length === 0
                              ? "-"
                              : tanggalRingkas(Math.min(...daftarJatuhTempo));
                          })()}
                        </dd>
                      </div>
                      <p className="text-xs leading-5 text-muted-foreground sm:col-span-3">
                        Satu transfer bank untuk total {formatRupiah(nominal)}.
                        Setiap alokasi dibuatkan kontrak sendiri setelah setoran
                        dicocokkan admin. Angka imbal adalah proyeksi, bukan
                        jaminan.
                      </p>
                    </dl>

                    <p className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs leading-5 text-amber-950">
                      Deposito pendana PINDAI adalah penempatan dana berjangka,
                      bukan deposito perbankan dan tidak dijamin LPS. Keuntungan
                      tidak dijanjikan.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <h3
                      id="judul-langkah-2"
                      tabIndex={-1}
                      className="sr-only"
                    >
                      Transfer dan unggah bukti
                    </h3>

                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-xs leading-5">
                      <p className="font-semibold text-navy">Ringkasan setoran</p>
                      <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                        <div>
                          <dt className="text-muted-foreground">Nominal transfer</dt>
                          <dd className="font-semibold tabular-nums text-navy">
                            {formatRupiah(nominal)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Jumlah alokasi</dt>
                          <dd className="font-semibold text-navy">
                            {alokasi.length} alokasi
                          </dd>
                        </div>
                        <div className="sm:col-span-2">
                          <dt className="text-muted-foreground">Proyeksi imbal</dt>
                          <dd className="font-semibold tabular-nums text-navy">
                            {formatRupiah(totalProyeksi)}{" "}
                            <span className="font-normal text-slate-600">
                              (perkiraan, bukan jaminan)
                            </span>
                          </dd>
                        </div>
                      </dl>
                      <ul className="mt-2 space-y-1.5">
                        {alokasi.map((b, i) => {
                          const p = proyeksiBaris[i];
                          return (
                            <li
                              key={b.kunci}
                              className="rounded-lg border border-slate-200 bg-white px-3 py-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-navy">
                                  {LABEL_JENIS_PENEMPATAN[b.jenisPenempatan]} ·{" "}
                                  {b.tenorBulan} bulan
                                </span>
                                <span className="font-semibold tabular-nums text-navy">
                                  {formatRupiah(barisNominal[i] ?? 0)}
                                </span>
                              </div>
                              <p className="mt-0.5 text-slate-600">
                                {b.caraCair === "bulanan"
                                  ? "Imbal tiap 30 hari, pokok di akhir"
                                  : "Cair penuh di akhir tenor"}
                                {b.modeTenor === "ikuti_pinjaman"
                                  ? " · ikuti tenor pinjaman (menunggu penyaluran)"
                                  : p !== null
                                  ? ` · imbal ${formatRupiah(p.totalKeuntungan)} · jatuh tempo ${tanggalRingkas(p.jatuhTempo)}`
                                  : ""}
                              </p>
                            </li>
                          );
                        })}
                      </ul>
                      <p className="mt-2 text-slate-600">
                        Kirim tepat sebesar {formatRupiah(nominal)} agar mutasi
                        mudah dicocokkan admin.
                      </p>
                    </div>

                    {instruksi !== undefined && instruksi.tersedia ? (
                      <dl className="grid gap-x-4 gap-y-1 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs sm:grid-cols-3">
                        <div>
                          <dt className="text-muted-foreground">Bank</dt>
                          <dd className="font-semibold text-navy">{instruksi.namaBank}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Nomor rekening</dt>
                          <dd className="font-mono font-semibold tabular-nums text-navy">
                            {instruksi.nomorRekening}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Atas nama</dt>
                          <dd className="font-semibold text-navy">{instruksi.namaRekening}</dd>
                        </div>
                      </dl>
                    ) : (
                      <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-950">
                        Rekening tujuan belum diatur admin. Hubungi admin sebelum
                        mentransfer.
                      </p>
                    )}

                    <div>
                      <Label htmlFor="setoran-tanggal">Tanggal transfer</Label>
                      <Input
                        id="setoran-tanggal"
                        type="date"
                        className="mt-1"
                        value={tanggal}
                        max={hariIni}
                        onChange={(e) => {
                          setTanggal(e.target.value);
                          setGalat((lama) => ({ ...lama, tanggal: undefined }));
                        }}
                        aria-invalid={galat.tanggal !== undefined}
                        aria-describedby={galat.tanggal !== undefined ? "galat-tanggal" : undefined}
                      />
                      {galat.tanggal !== undefined && (
                        <p id="galat-tanggal" role="alert" className="mt-1 text-xs font-medium text-rose-700">
                          {galat.tanggal}
                        </p>
                      )}
                    </div>

                    <div>
                      <Label htmlFor="setoran-bukti">Bukti transfer</Label>
                      <div
                        onDragOver={(e: DragEvent<HTMLDivElement>) => {
                          e.preventDefault();
                          setMenyeret(true);
                        }}
                        onDragLeave={() => setMenyeret(false)}
                        onDrop={(e: DragEvent<HTMLDivElement>) => {
                          e.preventDefault();
                          setMenyeret(false);
                          const file = e.dataTransfer.files?.[0] ?? null;
                          if (file !== null) aturBerkas(file);
                        }}
                        className={cn(
                          "mt-1 rounded-lg border border-dashed px-3 py-3 text-xs transition-colors",
                          menyeret
                            ? "border-emerald-600 bg-emerald-50"
                            : "border-slate-300 bg-slate-50/70",
                          galat.bukti !== undefined && "border-rose-400 bg-rose-50/40",
                        )}
                      >
                        <Input
                          id="setoran-bukti"
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0] ?? null;
                            aturBerkas(file);
                          }}
                          aria-invalid={galat.bukti !== undefined}
                          aria-describedby={galat.bukti !== undefined ? "galat-bukti" : "bantuan-bukti"}
                        />
                        {bukti === null ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <Upload className="size-4 text-emerald-700" aria-hidden="true" />
                            <span className="text-slate-600">Seret file ke sini atau</span>
                            <label
                              htmlFor="setoran-bukti"
                              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-navy hover:bg-slate-50 focus-within:ring-2 focus-within:ring-emerald-700"
                            >
                              Pilih file
                            </label>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-3">
                            {pratinjau !== null ? (
                              <img
                                src={pratinjau}
                                alt="Pratinjau bukti transfer"
                                className="h-20 w-20 rounded-lg border border-slate-200 object-cover"
                              />
                            ) : (
                              <span className="flex size-12 items-center justify-center rounded-lg border border-slate-200 bg-white">
                                {bukti.type === "application/pdf" ? (
                                  <FileText className="size-5 text-emerald-700" aria-hidden="true" />
                                ) : (
                                  <ImageIcon className="size-5 text-emerald-700" aria-hidden="true" />
                                )}
                              </span>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="break-all text-xs font-medium text-navy">
                                {bukti.name}
                              </p>
                              <p className="text-xs text-slate-600">
                                {formatUkuran(bukti.size)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => aturBerkas(null)}
                              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-rose-800 hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-2"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                              Hapus
                            </button>
                          </div>
                        )}
                        <p id="bantuan-bukti" className="mt-2 text-xs text-muted-foreground">
                          JPG, PNG, WebP, atau PDF maksimal 5 MB. Bukti dipakai admin
                          untuk mencocokkan mutasi bank.
                        </p>
                        {galat.bukti !== undefined && (
                          <p id="galat-bukti" role="alert" className="mt-1 text-xs font-medium text-rose-700">
                            {galat.bukti}
                          </p>
                        )}
                      </div>
                    </div>

                    <p className="text-xs leading-5 text-slate-500">
                      Baru pertama kali?{" "}
                      <Link
                        to="/pendana/panduan"
                        className="font-semibold text-emerald-800 underline decoration-gold/50 underline-offset-2"
                      >
                        Baca panduan pendana baru
                      </Link>{" "}
                      sebelum mentransfer. Deposito pendana PINDAI bukan deposito
                      perbankan dan tidak dijamin LPS.
                    </p>
                  </div>
                )}
              </div>

              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-white px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-5 sm:pb-3">
                {langkah === 1 ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      onClick={() => aturBuka(false)}
                    >
                      Batal
                    </Button>
                    <Button
                      type="button"
                      className="min-h-11 gap-1.5 font-semibold"
                      onClick={lanjutKeTransfer}
                    >
                      Lanjut ke transfer
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      onClick={() => {
                        setGalat({});
                        setLangkah(1);
                      }}
                      disabled={mengirim}
                    >
                      Kembali
                    </Button>
                    <Button
                      type="submit"
                      className="min-h-11 gap-1.5 font-semibold"
                      disabled={mengirim}
                    >
                      {mengirim ? (
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Receipt className="size-3.5" aria-hidden="true" />
                      )}
                      {mengirim ? "Mengirim" : "Kirim setoran"}
                    </Button>
                  </>
                )}
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
