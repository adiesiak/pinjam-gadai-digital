/**
 * Setoran penempatan dana dari ruang pendana.
 *
 * Server sudah punya jalurnya sejak lama (`alokasiDana.requestDeposit`,
 * `myDeposits`, antrean pencocokan di panel admin). Kartu ini menutup jalur
 * pengiriman bukti dari sisi pendana; admin tetap mencocokkan mutasi sebelum
 * saldo dikreditkan, tanpa membuat tabel baru.
 *
 * Uang TIDAK masuk saldo pendana saat formulir dikirim. Setoran berstatus
 * `menunggu_verifikasi` sampai admin mencocokkan mutasi bank; siklus 30 hari
 * baru lahir dari alokasi, bukan dari pengajuan ini. Karena itu kartu menulis
 * urutannya apa adanya, bukan menjanjikan saldo langsung bertambah.
 *
 * Nominal, referensi, dan bukti divalidasi lagi di server; validasi di sini
 * hanya untuk menahan kiriman yang jelas belum lengkap.
 */
import { useMutation, useQuery } from "convex/react";
import {
  CheckCircle2,
  Clock,
  Coins,
  Loader2,
  Receipt,
  ShieldCheck,
  Upload,
  XCircle,
} from "lucide-react";
import { useState, type FormEvent } from "react";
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
import { api } from "@/convex/_generated/api";
import {
  CARA_CAIR,
  TENOR_DEPOSITO,
  type CaraCairKeuntungan,
  type TenorDeposito,
} from "@/lib/depositoPendana";
import { formatRupiah, kelompokkanDigit } from "@/lib/money";
import {
  formatTanggalWIB,
  msKeTanggalInput,
  tanggalKeMsWIB,
} from "@/lib/waktu";
import { unggahDokumen } from "@/lib/unggahDokumen";
import { cn } from "@/lib/utils";
import { tanggalRingkas } from "@/pages/penyedia-dana/format";

type MetodeSetoran = "transfer" | "qris";
type StatusSetoran = "menunggu_verifikasi" | "terverifikasi" | "ditolak";
type StatusTampil = StatusSetoran | "dicocokkan";

/** Batas setoran menurut server (`alokasiDana.MIN_SETORAN` / `MAX_ALOKASI`). */
const MIN_SETORAN = 1_000_000;
const MAKS_SETORAN = 500_000_000;

const LABEL_TENOR: Record<TenorDeposito, string> = {
  1: "1 bulan (satu siklus 30 hari)",
  3: "3 bulan (3 siklus)",
  6: "6 bulan (6 siklus)",
  8: "8 bulan (8 siklus)",
  12: "12 bulan (12 siklus)",
};

const LABEL_CARA_CAIR: Record<CaraCairKeuntungan, string> = {
  bulanan: "Bulanan - imbal tiap siklus 30 hari",
  akhir: "Di akhir - pokok + imbal sekaligus",
};

/** Batas ukuran bukti mengikuti yang diterima server. */
const MAKS_BUKTI_BYTE = 5_000_000;

const LABEL_STATUS: Record<StatusTampil, string> = {
  menunggu_verifikasi: "Menunggu pencocokan",
  terverifikasi: "Terverifikasi",
  ditolak: "Ditolak",
  dicocokkan: "Bukti dicocokkan",
};

const KELAS_STATUS: Record<StatusTampil, string> = {
  menunggu_verifikasi: "border-amber-200 bg-amber-50 text-amber-900",
  terverifikasi: "border-emerald-200 bg-emerald-50 text-emerald-900",
  ditolak: "border-rose-200 bg-rose-50 text-rose-900",
  dicocokkan: "border-sky-200 bg-sky-50 text-sky-900",
};

function ikonStatus(status: StatusTampil) {
  if (status === "terverifikasi" || status === "dicocokkan") {
    return <CheckCircle2 className="size-3.5" aria-hidden />;
  }
  if (status === "ditolak") return <XCircle className="size-3.5" aria-hidden />;
  return <Clock className="size-3.5" aria-hidden />;
}

/**
 * Periksa isian sebelum dikirim. Mengembalikan pesan pertama yang gagal, atau
 * `null` bila formulir siap dikirim. Diekspor supaya bisa diuji tanpa DOM.
 */
export function validasiSetoran(isian: {
  jumlah: number;
  referensi: string;
  tanggal: number;
  ukuranBukti: number;
  adaBukti: boolean;
  sekarang: number;
}): string | null {
  if (!Number.isSafeInteger(isian.jumlah) || isian.jumlah <= 0) {
    return "Nominal setoran harus rupiah bulat.";
  }
  if (isian.jumlah < MIN_SETORAN) {
    return `Minimal setoran ${formatRupiah(MIN_SETORAN)}.`;
  }
  if (isian.jumlah > MAKS_SETORAN) {
    return `Setoran maksimal ${formatRupiah(MAKS_SETORAN)} per transaksi.`;
  }
  const referensi = isian.referensi.trim();
  if (referensi.length < 4 || referensi.length > 120) {
    return "Nomor referensi atau berita transfer wajib diisi (4 sampai 120 karakter).";
  }
  if (!Number.isSafeInteger(isian.tanggal) || isian.tanggal > isian.sekarang + 5 * 60_000) {
    return "Tanggal transfer tidak boleh melewati hari ini.";
  }
  if (!isian.adaBukti) return "Bukti transfer wajib diunggah.";
  if (isian.ukuranBukti > MAKS_BUKTI_BYTE) {
    return "Bukti transfer maksimal 5 MB.";
  }
  return null;
}

/**
 * Tanggal input dibaca sebagai 00.00 WIB, bukan tengah malam perangkat.
 *
 * Server mencatat `tanggalTransfer` apa adanya sedangkan siklus dan audit
 * memakai kalender WIB; pendana yang membuka aplikasi dari zona lain tidak
 * boleh menggeser tanggal setorannya satu hari.
 */
function tanggalKeMs(nilai: string): number {
  return tanggalKeMsWIB(nilai) ?? Number.NaN;
}

export function AjukanPenempatan({ className }: { className?: string }) {
  const instruksi = useQuery(api.system.getPaymentInstructions, {});
  const setoran = useQuery(api.alokasiDana.myDeposits, {});
  const persetujuan = useQuery(
    api.persetujuanRisiko.statusPersetujuanRisiko,
    {},
  );
  const mintaUrl = useMutation(api.alokasiDana.generateDepositUploadUrl);
  const kirimSetoran = useMutation(api.alokasiDana.requestDeposit);

  const [buka, setBuka] = useState(false);
  const [jumlah, setJumlah] = useState("");
  const [metode, setMetode] = useState<MetodeSetoran>("transfer");
  const [tenor, setTenor] = useState<TenorDeposito>(1);
  const [caraCair, setCaraCair] = useState<CaraCairKeuntungan>("akhir");
  // "Hari ini" dikunci saat form dipasang: nilai awal, reset, dan batas atas
  // input memakai acuan yang sama dan render tidak memanggil jam sistem.
  const [hariIni] = useState(() => msKeTanggalInput(Date.now()));
  const [tanggal, setTanggal] = useState(hariIni);
  const [referensi, setReferensi] = useState("");
  const [bukti, setBukti] = useState<File | null>(null);
  const [mengirim, setMengirim] = useState(false);

  const aktif = instruksi?.setoranManualAktif === true;
  const bolehSetor = persetujuan !== undefined && !persetujuan.perluSetuju;
  const nominal = Number(jumlah.replace(/\D/g, "")) || 0;
  const proyeksi = useQuery(
    api.alokasiDana.proyeksiDeposito,
    nominal >= MIN_SETORAN ? { jumlah: nominal } : "skip",
  );
  const proyeksiTerpilih = proyeksi?.pilihan.find(
    (p) => p.tenorBulan === tenor,
  );
  const rincianCaraCair = proyeksiTerpilih?.caraCair.find(
    (c) => c.cara === caraCair,
  );
  const daftar = setoran ?? [];
  const menunggu = daftar.filter(
    (d) =>
      d.status === "menunggu_verifikasi" &&
      d.statusPencocokan !== "ditolak" &&
      d.statusPencocokan !== "dicocokkan",
  ).length;

  const reset = () => {
    setJumlah("");
    setMetode("transfer");
    setTenor(1);
    setCaraCair("akhir");
    setTanggal(hariIni);
    setReferensi("");
    setBukti(null);
  };

  async function kirim(acara: FormEvent<HTMLFormElement>) {
    acara.preventDefault();
    if (!bolehSetor) {
      toast.error("Setujui pernyataan risiko pendanaan dulu sebelum mengirim setoran.");
      return;
    }
    const galat = validasiSetoran({
      jumlah: nominal,
      referensi,
      tanggal: tanggalKeMs(tanggal),
      ukuranBukti: bukti?.size ?? 0,
      adaBukti: bukti !== null,
      sekarang: Date.now(),
    });
    if (galat !== null) {
      toast.error(galat);
      return;
    }
    if (bukti === null) return;
    setMengirim(true);
    try {
      const buktiPembayaranId = await unggahDokumen(
        bukti,
        () => mintaUrl({}),
        "Bukti transfer",
      );
      const hasil = await kirimSetoran({
        jumlah: nominal,
        referensiTransfer: referensi.trim(),
        metodePembayaran: metode,
        tanggalTransfer: tanggalKeMs(tanggal),
        tenorBulan: tenor,
        caraCairKeuntungan: caraCair,
        buktiPembayaranId,
      });
      toast.success(
        `Setoran dikirim dengan nomor referensi ${hasil.nomorReferensi} dan menunggu verifikasi admin. Simpan nomor referensi ini; admin mencocokkan mutasi lalu mengkreditkan saldo pendana.`,
      );
      setBuka(false);
      reset();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Setoran gagal dikirim.");
    } finally {
      setMengirim(false);
    }
  }

  return (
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
            Tambah penempatan
          </h2>
          <p className="mt-1 text-xs leading-6 text-slate-600">
            Setor dana, unggah bukti transfer, lalu admin mencocokkan mutasinya.
            Setelah mutasi cocok, saldo pendana dikreditkan dan deposito berjalan
            sesuai tenor yang dipilih. Alokasi ke pinjaman mengikuti alur terpisah.
          </p>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-5 text-slate-500">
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
            <span>Jalur otomatis dimatikan sementara</span>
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
                  className="font-semibold underline decoration-amber-400 underline-offset-2"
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
          onClick={() => setBuka(true)}
          disabled={instruksi === undefined || !aktif || !bolehSetor}
          className="h-9 shrink-0 gap-1.5 text-xs font-semibold"
        >
          <Upload className="size-3.5" aria-hidden="true" />
          Ajukan setoran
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
            <dt className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              Atas nama
            </dt>
            <dd className="font-medium text-navy">{instruksi.namaRekening}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              Bank
            </dt>
            <dd className="font-medium text-navy">{instruksi.namaBank}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              Nomor rekening
            </dt>
            <dd className="font-medium tabular-nums text-navy">
              {instruksi.nomorRekening}
            </dd>
          </div>
        </dl>
      )}

      {daftar.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-200 border-t border-slate-200">
          {daftar.slice(0, 5).map((d) => {
            const status: StatusTampil =
              d.status === "terverifikasi"
                ? "terverifikasi"
                : d.statusPencocokan === "ditolak"
                  ? "ditolak"
                  : d.statusPencocokan === "dicocokkan"
                    ? "dicocokkan"
                    : (d.status as StatusSetoran);
            // Hari alokasi diutamakan dari tanggal yang ditetapkan admin; bila
            // belum diatur, server mengisi `mulaiPada` dari waktu kredit.
            const hariAlokasi = d.tanggalAlokasi ?? d.mulaiPada;
            return (
              <li
                key={d._id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-xs"
              >
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] text-slate-500">
                    {d.nomorReferensi}
                  </span>
                <span className="font-semibold tabular-nums text-navy">
                  {formatRupiah(d.jumlah)}
                </span>
                <span className="text-muted-foreground">
                  Tenor {d.tenorBulan} bln ·{" "}
                  {d.caraCairKeuntungan === "bulanan"
                    ? "imbal bulanan"
                    : "imbal di akhir"}
                </span>
                {d.metodePembayaran !== null && (
                  <span className="text-muted-foreground">
                    {d.metodePembayaran === "qris"
                      ? "QRIS"
                      : d.metodePembayaran === "tunai"
                        ? "Tunai"
                        : "Transfer"}
                  </span>
                )}
                </span>
                <span className="flex items-center gap-2">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                      KELAS_STATUS[status],
                    )}
                  >
                    {ikonStatus(status)}
                    {LABEL_STATUS[status]}
                  </span>
                </span>
                {d.dikreditkanPada !== null ? (
                  <p className="basis-full text-[11px] leading-5 text-slate-600">
                    Saldo sudah dikreditkan setelah mutasi cocok.
                  </p>
                ) : d.statusPencocokan === "dicocokkan" ? (
                  <p className="basis-full text-[11px] leading-5 text-slate-600">
                    Bukti sudah dicocokkan dan menunggu kredit saldo.
                  </p>
                ) : null}
                {d.adalahDeposito &&
                  d.status !== "ditolak" &&
                  d.proyeksiImbal > 0 && (
                  <p className="basis-full flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-5 text-slate-600">
                    <span>
                      Proyeksi imbal{" "}
                      <strong className="font-semibold tabular-nums text-navy">
                        {formatRupiah(d.proyeksiImbal)}
                      </strong>
                    </span>
                    {hariAlokasi !== null && (
                      <span>
                        · hari alokasi {tanggalRingkas(hariAlokasi)}
                      </span>
                    )}
                    {d.jatuhTempo !== null && (
                      <span>
                        · jatuh tempo {tanggalRingkas(d.jatuhTempo)}
                        {d.berjalan && d.sisaHari > 0
                          ? ` (${d.sisaHari} hari lagi)`
                          : ""}
                      </span>
                    )}
                    {d.berjalan && (
                      <span className="font-medium text-emerald-800">
                        · berjalan
                      </span>
                    )}
                  </p>
                )}
                {d.catatanAdmin !== null && d.catatanAdmin.trim() !== "" && (
                  <p className="basis-full text-[11px] leading-5 text-slate-600">
                    Catatan admin: {d.catatanAdmin}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {daftar.length > 5 && (
        <p className="mt-2 text-[11px] text-muted-foreground">
          Menampilkan 5 setoran terbaru dari {daftar.length}.
        </p>
      )}

      <Dialog open={buka} onOpenChange={setBuka}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Ajukan setoran penempatan</DialogTitle>
            <DialogDescription>
              Kirim bukti transfer. Admin mencocokkan mutasi bank dan mengkreditkan
              saldo pendana setelah nominal serta referensinya cocok. Jalur
              otomatis dimatikan sementara. Simpan bukti transfer Anda.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={kirim} className="space-y-3">
            <div>
              <Label htmlFor="setoran-jumlah">Nominal setoran</Label>
              <Input
                id="setoran-jumlah"
                inputMode="numeric"
                className="mt-1 tabular-nums"
                placeholder="1.000.000"
                value={jumlah}
                onChange={(e) => setJumlah(kelompokkanDigit(e.target.value))}
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Minimal {formatRupiah(MIN_SETORAN)}, maksimal{" "}
                {formatRupiah(MAKS_SETORAN)} per setoran.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="setoran-tenor">Tenor deposito</Label>
                <Select
                  value={String(tenor)}
                  onValueChange={(nilai) =>
                    setTenor(Number(nilai) as TenorDeposito)
                  }
                >
                  <SelectTrigger id="setoran-tenor" className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TENOR_DEPOSITO.map((t) => (
                      <SelectItem key={t} value={String(t)}>
                        {LABEL_TENOR[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="setoran-cara-cair">Cara cair imbal hasil</Label>
                <Select
                  value={caraCair}
                  onValueChange={(nilai) =>
                    setCaraCair(nilai as CaraCairKeuntungan)
                  }
                >
                  <SelectTrigger id="setoran-cara-cair" className="mt-1">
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

            {proyeksiTerpilih !== undefined &&
              rincianCaraCair !== undefined && (
                <dl className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs sm:grid-cols-4">
                  <div>
                    <dt className="text-[11px] text-muted-foreground">
                      Tarif / siklus
                    </dt>
                    <dd className="font-semibold tabular-nums text-navy">
                      {proyeksiTerpilih.tarifPersenPerSiklus}%
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">
                      Imbal / siklus
                    </dt>
                    <dd className="font-semibold tabular-nums text-navy">
                      {formatRupiah(proyeksiTerpilih.keuntunganPerBulan)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">
                      Total imbal {tenor} bln
                    </dt>
                    <dd className="font-semibold tabular-nums text-navy">
                      {formatRupiah(rincianCaraCair.totalKeuntungan)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">
                      Jatuh tempo
                    </dt>
                    <dd className="font-semibold tabular-nums text-navy">
                      {formatTanggalWIB(proyeksiTerpilih.jatuhTempo, {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </dd>
                  </div>
                  <p className="col-span-2 text-[11px] leading-5 text-muted-foreground sm:col-span-4">
                    {caraCair === "bulanan"
                      ? `Imbal ${formatRupiah(rincianCaraCair.dibayarTiapBulan)} dibayar tiap siklus 30 hari; pokok ${formatRupiah(nominal)} kembali di akhir tenor.`
                      : `Pokok ${formatRupiah(nominal)} + seluruh imbal ${formatRupiah(rincianCaraCair.totalKeuntungan)} dibayar sekaligus saat jatuh tempo.`}{" "}
                    Angka ini proyeksi, bukan jaminan.
                  </p>
                </dl>
              )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="setoran-metode">Metode</Label>
                <Select
                  value={metode}
                  onValueChange={(nilai) => setMetode(nilai as MetodeSetoran)}
                >
                  <SelectTrigger id="setoran-metode" className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="transfer">Transfer bank</SelectItem>
                    <SelectItem
                      value="qris"
                      disabled={instruksi?.qrisUrl == null}
                    >
                      QRIS
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="setoran-tanggal">Tanggal transfer</Label>
                <Input
                  id="setoran-tanggal"
                  type="date"
                  className="mt-1"
                  value={tanggal}
                  max={hariIni}
                  onChange={(e) => setTanggal(e.target.value)}
                />
              </div>
            </div>

            <div>
              <Label htmlFor="setoran-referensi">Nomor referensi / berita transfer</Label>
              <Input
                id="setoran-referensi"
                className="mt-1"
                placeholder="mis. TRF-882301"
                value={referensi}
                onChange={(e) => setReferensi(e.target.value)}
              />
            </div>

            <div>
              <Label htmlFor="setoran-bukti">Bukti transfer</Label>
              <Input
                id="setoran-bukti"
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="mt-1"
                onChange={(e) => setBukti(e.target.files?.[0] ?? null)}
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                JPG, PNG, WebP, atau PDF maksimal 5 MB.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                className="h-9"
                onClick={() => setBuka(false)}
                disabled={mengirim}
              >
                Batal
              </Button>
              <Button type="submit" className="h-9 gap-1.5" disabled={mengirim}>
                {mengirim ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Receipt className="size-3.5" aria-hidden="true" />
                )}
                {mengirim ? "Mengirim" : "Kirim setoran"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
