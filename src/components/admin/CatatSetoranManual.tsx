/**
 * Catat setoran pendana yang SUDAH diterima tim operasional (transfer/tunai).
 *
 * Kenapa panel ini ada: antrean "Rekonsiliasi Setoran" hanya bisa memproses
 * setoran yang diajukan pendana dari aplikasi/website (dengan bukti unggahan).
 * Uang yang diterima langsung di loket atau ditransfer ke rekening PINDAI tanpa
 * pengajuan tidak punya baris untuk dicocokkan; dulu saldo pendana baru berubah
 * bila admin membuat baris manual di database. Formulir ini menutup celah itu
 * dengan jalur yang tercatat: server memeriksa sesi admin TOTP, menulis jurnal
 * debit dompet pendana / kredit kliring, membekukan tenor serta tarif, dan
 * mencatat Audit Trail.
 *
 * Satu aturan penting yang ditampilkan apa adanya: kredit langsung terjadi
 * saat formulir dikirim, karena dana dianggap sudah masuk. Karena itu admin
 * wajib mencentang konfirmasi bahwa uang sudah diterima; tanpa centang, tombol
 * simpan terkunci.
 *
 * Hari alokasi (mulai berjalan) dipisah dari tanggal transfer: uang bisa masuk
 * Jumat sore tetapi baru dihitung mulai Senin. Jatuh tempo selalu dihitung
 * dari hari alokasi + tenor x 30 hari, bukan dari tanggal transfer maupun
 * waktu formulir dikirim. Hari alokasi adalah tanggal yang DITETAPKAN admin,
 * bukan tanggal pencatatan, jadi boleh lebih awal daripada tanggal transfer.
 * Server menyimpan pilihan ini dan memvalidasi ulang batasnya: angka valid,
 * tidak melewati hari ini, dan tidak sebelum 1 Januari 2020.
 */
import { useMutation, useQuery } from "convex/react";
import {
  CheckCircle2,
  Coins,
  Info,
  Loader2,
  Save,
  TriangleAlert,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { EmptyQueue } from "@/components/admin/admin-shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  CARA_CAIR,
  TENOR_DEPOSITO,
  hitungProyeksi,
  type CaraCairKeuntungan,
  type TenorDeposito,
} from "@/lib/depositoPendana";
import { formatRupiah, kelompokkanDigit } from "@/lib/money";

/** Batas setoran mengikuti server (`alokasiDana.MIN_SETORAN` / `MAX_ALOKASI`). */
export const MIN_SETORAN_MANUAL = 1_000_000;
export const MAKS_SETORAN_MANUAL = 500_000_000;

/**
 * Batas bawah hari alokasi, sama dengan `depositoMesin.BATAS_BAWAH_HARI_ALOKASI`
 * (1 Januari 2020 WIB). Ditegakkan juga di sini supaya admin mendapat pesan
 * cepat sebelum permintaan menyentuh server.
 */
const BATAS_BAWAH_HARI_ALOKASI = Date.UTC(2019, 11, 31, 17, 0, 0);

type MetodeSetoranManual = "transfer" | "tunai";

export type IsianSetoranManual = {
  danaId: string;
  jumlah: number;
  metode: MetodeSetoranManual;
  tanggal: number;
  /** Tanggal deposito mulai berjalan; jatuh tempo dihitung dari sini. */
  tanggalAlokasi: number;
  referensiMutasi: string;
  tenorBulan: TenorDeposito;
  caraCair: CaraCairKeuntungan;
  catatan: string;
  setuju: boolean;
  sekarang: number;
};

/**
 * Periksa isian sebelum dikirim. Mengembalikan pesan pertama yang gagal atau
 * `null` bila siap. Diekspor supaya diuji tanpa DOM; server tetap memvalidasi
 * ulang seluruh aturan yang sama.
 */
export function validasiSetoranManual(isian: IsianSetoranManual): string | null {
  if (isian.danaId.trim() === "") {
    return "Pilih akun penyedia dana tujuan.";
  }
  if (!Number.isSafeInteger(isian.jumlah) || isian.jumlah <= 0) {
    return "Nominal setoran harus rupiah bulat.";
  }
  if (isian.jumlah < MIN_SETORAN_MANUAL) {
    return `Minimal setoran ${formatRupiah(MIN_SETORAN_MANUAL)}.`;
  }
  if (isian.jumlah > MAKS_SETORAN_MANUAL) {
    return `Setoran maksimal ${formatRupiah(MAKS_SETORAN_MANUAL)} per transaksi.`;
  }
  if (
    !Number.isSafeInteger(isian.tanggal) ||
    isian.tanggal <= 0 ||
    isian.tanggal > isian.sekarang + 5 * 60_000
  ) {
    return "Tanggal transfer tidak valid atau melewati hari ini.";
  }
  // Hari alokasi adalah tanggal yang DITETAPKAN pemilik, bukan tanggal
  // pencatatan. Karena itu sengaja TIDAK dibandingkan dengan tanggal transfer:
  // uang bisa mulai bekerja lebih awal dari hari admin mencatatnya. Batasnya
  // hanya angka valid, tidak melewati hari ini (toleransi 5 menit untuk selisih
  // jam perangkat), dan tidak sebelum 1 Januari 2020, sama seperti server.
  if (
    !Number.isSafeInteger(isian.tanggalAlokasi) ||
    isian.tanggalAlokasi <= 0
  ) {
    return "Hari alokasi harus tanggal yang valid.";
  }
  if (isian.tanggalAlokasi > isian.sekarang + 5 * 60_000) {
    return "Hari alokasi tidak boleh melewati hari ini.";
  }
  if (isian.tanggalAlokasi < BATAS_BAWAH_HARI_ALOKASI) {
    return "Hari alokasi terlalu jauh di masa lalu.";
  }
  const referensi = isian.referensiMutasi.trim();
  if (referensi.length < 4 || referensi.length > 120) {
    return "Nomor referensi mutasi wajib diisi (4 sampai 120 karakter).";
  }
  if (isian.catatan.trim().length > 500) {
    return "Catatan admin maksimal 500 karakter.";
  }
  if (!isian.setuju) {
    return "Centang konfirmasi bahwa dana sudah benar-benar diterima PINDAI.";
  }
  return null;
}

/** Tanggal `YYYY-MM-DD` dari input tanggal, dibaca sebagai tengah malam lokal. */
function tanggalKeMs(nilai: string): number {
  const [tahun, bulan, hari] = nilai.split("-").map(Number);
  if (!tahun || !bulan || !hari) return Number.NaN;
  return new Date(tahun, bulan - 1, hari).getTime();
}

function hariIni(): string {
  const kini = new Date();
  const bulan = String(kini.getMonth() + 1).padStart(2, "0");
  const hari = String(kini.getDate()).padStart(2, "0");
  return `${kini.getFullYear()}-${bulan}-${hari}`;
}

const LABEL_CARA_CAIR: Record<CaraCairKeuntungan, string> = {
  bulanan: "Bulanan (tiap siklus 30 hari)",
  akhir: "Di akhir tenor (pokok + imbal sekaligus)",
};

export function CatatSetoranManual() {
  const daftar = useQuery(api.alokasiDana.pilihanPendanaSetoran, {});
  const catat = useMutation(api.alokasiDana.catatSetoranManual);

  const [danaId, setDanaId] = useState<string>("");
  const [jumlah, setJumlah] = useState("");
  const [metode, setMetode] = useState<MetodeSetoranManual>("transfer");
  const [tanggal, setTanggal] = useState(hariIni);
  const [tanggalAlokasi, setTanggalAlokasi] = useState(hariIni);
  const [referensiMutasi, setReferensiMutasi] = useState("");
  const [tenorBulan, setTenorBulan] = useState<TenorDeposito>(1);
  const [caraCair, setCaraCair] = useState<CaraCairKeuntungan>("akhir");
  const [catatan, setCatatan] = useState("");
  const [setuju, setSetuju] = useState(false);
  const [mengirim, setMengirim] = useState(false);

  const nominal = Number(jumlah.replace(/\D/g, "")) || 0;
  // Pratinjau jatuh tempo mengikuti hari alokasi, bukan jam saat formulir
  // dibuka. Bila hari alokasi belum diisi, pratinjau disembunyikan dan
  // validasi yang menahan kiriman.
  const alokasiMs = tanggalKeMs(tanggalAlokasi);
  const proyeksi = useMemo(
    () =>
      nominal > 0 && Number.isFinite(alokasiMs)
        ? hitungProyeksi(nominal, tenorBulan, alokasiMs)
        : null,
    [nominal, tenorBulan, alokasiMs],
  );

  const reset = () => {
    setDanaId("");
    setJumlah("");
    setMetode("transfer");
    setTanggal(hariIni());
    setTanggalAlokasi(hariIni());
    setReferensiMutasi("");
    setTenorBulan(1);
    setCaraCair("akhir");
    setCatatan("");
    setSetuju(false);
  };

  async function kirim(acara: FormEvent<HTMLFormElement>) {
    acara.preventDefault();
    const galat = validasiSetoranManual({
      danaId,
      jumlah: nominal,
      metode,
      tanggal: tanggalKeMs(tanggal),
      tanggalAlokasi: alokasiMs,
      referensiMutasi,
      tenorBulan,
      caraCair,
      catatan,
      setuju,
      sekarang: Date.now(),
    });
    if (galat !== null) {
      toast.error(galat);
      return;
    }
    setMengirim(true);
    try {
      const hasil = await catat({
        danaId: danaId as Id<"users">,
        jumlah: nominal,
        metodePembayaran: metode,
        tanggalTransfer: tanggalKeMs(tanggal),
        tanggalAlokasi: alokasiMs,
        referensiMutasi: referensiMutasi.trim(),
        tenorBulan,
        caraCairKeuntungan: caraCair,
        catatan: catatan.trim() === "" ? undefined : catatan.trim(),
      });
      toast.success(
        `Setoran ${hasil.nomorReferensi} dicatat. Saldo pendana dikreditkan dan jurnal tercatat.`,
      );
      reset();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Setoran manual gagal dicatat.");
    } finally {
      setMengirim(false);
    }
  }

  if (daftar === undefined) {
    return (
      <p className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 py-10 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Memuat daftar penyedia dana…
      </p>
    );
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/5 text-primary">
            <Coins className="size-4" aria-hidden />
          </span>
          <div>
            <h3 className="flex items-center gap-1.5 font-bold text-slate-900">
              Catat Setoran Manual
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="Penjelasan catat setoran manual"
                    className="text-muted-foreground transition-colors hover:text-slate-700"
                  >
                    <Info className="size-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  Untuk uang yang sudah diterima PINDAI tanpa pengajuan dari akun
                  pendana (tunai di loket atau transfer langsung). Setoran dari
                  pendana lewat aplikasi/website tetap diproses di antrean
                  Rekonsiliasi Setoran di bawah.
                </TooltipContent>
              </Tooltip>
            </h3>
            <p className="mt-0.5 max-w-2xl text-xs leading-5 text-muted-foreground">
              Mencatat setoran yang sudah diterima <strong>dan langsung mengkreditkan
              saldo pendana</strong> dalam satu langkah. Jurnal debit dompet pendana /
              kredit kliring serta Audit Trail ditulis oleh server.
            </p>
          </div>
        </div>
        <Badge className="border-0 bg-amber-100 text-amber-900 hover:bg-amber-100">
          <TriangleAlert className="mr-1 size-3" aria-hidden /> kredit langsung
        </Badge>
      </header>

      {daftar.length === 0 ? (
        <div className="mt-4">
          <EmptyQueue
            icon={Coins}
            title="Belum ada akun penyedia dana"
            deskripsi="Akun dengan peran dana atau penanda pendanaAktif akan muncul di sini sebagai pilihan tujuan setoran."
            poin={[
              "Tambahkan akun lewat tab Manajemen Akun & Hak Akses.",
              "Setelah akun aktif, setoran manual bisa dicatat dari sini.",
            ]}
          />
        </div>
      ) : (
        <form onSubmit={kirim} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="manual-dana">Penyedia dana</Label>
              <Select value={danaId} onValueChange={setDanaId}>
                <SelectTrigger id="manual-dana" className="mt-1">
                  <SelectValue placeholder="Pilih akun penyedia dana" />
                </SelectTrigger>
                <SelectContent>
                  {daftar.map((p) => (
                    <SelectItem key={p.userId} value={p.userId}>
                      {p.nama}
                      {p.email ? ` · ${p.email}` : ""}
                      {p.nomorWhatsApp ? ` · ${p.nomorWhatsApp}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                Hanya akun berperan dana atau ber-pendanaAktif yang bisa dipilih.
              </p>
            </div>
            <div>
              <Label htmlFor="manual-jumlah">Nominal setoran</Label>
              <Input
                id="manual-jumlah"
                inputMode="numeric"
                className="mt-1 tabular-nums"
                placeholder="2.000.000"
                value={jumlah}
                onChange={(e) => setJumlah(kelompokkanDigit(e.target.value))}
              />
              <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                Minimal {formatRupiah(MIN_SETORAN_MANUAL)}, maksimal{" "}
                {formatRupiah(MAKS_SETORAN_MANUAL)} per setoran.
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="manual-metode">Metode penerimaan</Label>
              <Select
                value={metode}
                onValueChange={(nilai) => setMetode(nilai as MetodeSetoranManual)}
              >
                <SelectTrigger id="manual-metode" className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="transfer">Transfer bank</SelectItem>
                  <SelectItem value="tunai">Tunai</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="manual-tanggal">Tanggal dana diterima</Label>
              <Input
                id="manual-tanggal"
                type="date"
                className="mt-1"
                value={tanggal}
                max={hariIni()}
                onChange={(e) => setTanggal(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="manual-referensi">Referensi mutasi / bukti terima</Label>
              <Input
                id="manual-referensi"
                className="mt-1"
                placeholder="mis. MUTASI-BNI-20261226"
                value={referensiMutasi}
                onChange={(e) => setReferensiMutasi(e.target.value)}
              />
            </div>
          </div>
          <p className="-mt-2 text-[11px] leading-5 text-muted-foreground">
            Referensi mutasi wajib 4 sampai 120 karakter dan tidak boleh sama dengan
            setoran lain. Nilai ini yang mencegah setoran tercatat dua kali.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="manual-hari-alokasi">
                Hari alokasi (mulai berjalan)
              </Label>
              <Input
                id="manual-hari-alokasi"
                type="date"
                className="mt-1 h-11 tabular-nums"
                value={tanggalAlokasi}
                min="2020-01-01"
                max={hariIni()}
                onChange={(e) => setTanggalAlokasi(e.target.value)}
              />
            </div>
            <p className="self-end text-xs leading-5 text-muted-foreground">
              Hari alokasi adalah tanggal yang ditetapkan admin untuk mulai
              berjalan, bukan tanggal dana diterima. Boleh lebih awal dari
              tanggal dana diterima, tetapi tidak melewati hari ini. Jatuh
              tempo = hari alokasi + tenor x 30 hari.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="manual-tenor">Tenor deposito</Label>
              <Select
                value={String(tenorBulan)}
                onValueChange={(nilai) => setTenorBulan(Number(nilai) as TenorDeposito)}
              >
                <SelectTrigger id="manual-tenor" className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TENOR_DEPOSITO.map((t) => (
                    <SelectItem key={t} value={String(t)}>
                      {t} bulan (siklus 30 hari)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="manual-cara">Cara cair imbal hasil</Label>
              <Select
                value={caraCair}
                onValueChange={(nilai) => setCaraCair(nilai as CaraCairKeuntungan)}
              >
                <SelectTrigger id="manual-cara" className="mt-1">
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
            <dl className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs sm:grid-cols-5">
              <div>
                <dt className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                  Tarif / siklus
                </dt>
                <dd className="font-semibold tabular-nums text-navy">
                  {proyeksi.tarifPersenPerSiklus}%
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                  Imbal / siklus
                </dt>
                <dd className="font-semibold tabular-nums text-navy">
                  {formatRupiah(proyeksi.keuntunganPerBulan)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                  Total imbal {tenorBulan} bln
                </dt>
                <dd className="font-semibold tabular-nums text-navy">
                  {formatRupiah(proyeksi.totalKeuntungan)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                  Hari alokasi
                </dt>
                <dd className="font-semibold tabular-nums text-navy">
                  {new Date(alokasiMs).toLocaleDateString("id-ID", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                  Jatuh tempo
                </dt>
                <dd className="font-semibold tabular-nums text-navy">
                  {new Date(proyeksi.jatuhTempo).toLocaleDateString("id-ID", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </dd>
              </div>
            </dl>
          )}

          {proyeksi !== null && (
            <p className="-mt-2 text-xs leading-5 text-muted-foreground">
              Jatuh tempo = hari alokasi + tenor x 30 hari, mengikuti hari alokasi
              yang dipilih di atas (bukan tanggal transfer).
            </p>
          )}

          <div>
            <Label htmlFor="manual-catatan">Catatan admin (opsional)</Label>
            <Textarea
              id="manual-catatan"
              className="mt-1 min-h-16"
              maxLength={500}
              placeholder="mis. setoran tunai diterima di loket, disaksikan …"
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
            />
          </div>

          <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2.5 text-xs leading-5 text-amber-950">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-amber-700"
              checked={setuju}
              onChange={(e) => setSetuju(e.target.checked)}
            />
            <span>
              Saya sudah memastikan dana <strong>benar-benar diterima</strong> PINDAI
              melalui {metode === "tunai" ? "tunai" : "transfer bank"} dengan jumlah
              sesuai. Setoran ini akan langsung mengkreditkan saldo dompet pendana dan
              menulis jurnal yang tidak bisa dibatalkan dari layar ini.
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-9"
              onClick={reset}
              disabled={mengirim}
            >
              Kosongkan
            </Button>
            <Button type="submit" className="h-9 gap-1.5" disabled={mengirim}>
              {mengirim ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <Save className="size-3.5" aria-hidden />
              )}
              {mengirim ? "Menyimpan" : "Catat & kreditkan saldo"}
            </Button>
          </div>
        </form>
      )}

      <p className="mt-4 flex items-start gap-1.5 border-t border-slate-200 pt-3 text-[11px] leading-5 text-muted-foreground">
        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-700" aria-hidden />
        <span>
          Berbeda dari antrean Rekonsiliasi Setoran: formulir ini dipakai bila pendana
          tidak mengajukan setoran sendiri lewat aplikasi atau website. Persetujuan
          risiko di aplikasi tetap milik pendana dan tidak diisi di sini.
        </span>
      </p>
    </section>
  );
}
