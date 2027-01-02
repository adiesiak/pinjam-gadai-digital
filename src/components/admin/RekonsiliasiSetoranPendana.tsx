import { useMutation, useQuery } from "convex/react";
import {
  Check,
  ExternalLink,
  FileSearch,
  Loader2,
  Receipt,
  TriangleAlert,
  X,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { EmptyQueue, MetrikKartu, PanelMemuat } from "@/components/admin/admin-shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { LABEL_JENIS_PENEMPATAN } from "@/lib/aturanPenempatan";
import {
  BATAS_BAWAH_HARI_ALOKASI,
  pesanHariAlokasiTidakValid,
} from "@/lib/depositoPendana";
import { formatRupiah } from "@/lib/money";
import {
  formatTanggalWIB,
  msKeTanggalInput,
  tanggalKeMsWIB,
} from "@/lib/waktu";

/** Satu siklus deposito pendana: 30 hari, sama dengan `depositoMesin`. */
const HARI_PER_SIKLUS = 30;
const SEHARI_MS = 86_400_000;

type BarisSetoran = {
  _id: Id<"deposits">;
  nomorReferensi: string;
  jumlah: number;
  referensiTransfer: string;
  metodePembayaran: "qris" | "transfer" | "tunai" | null;
  tanggalTransfer: number | null;
  emailDana: string | null;
  buktiUrl: string | null;
  fileContentType: string | null;
  tenorBulan: number | null;
  adalahDeposito: boolean;
  jenisPenempatan?: "pribadi" | "konvensional" | "syariah";
  nomorKontrak?: string | null;
  grupSetoran?: string | null;
  /** Total satu grup setoran pecahan (satu mutasi bank). */
  totalGrup?: number;
  jumlahAlokasiGrup?: number;
};

type BarisKredit = {
  _id: Id<"deposits">;
  _creationTime: number;
  nomorReferensi: string;
  jumlah: number;
  referensiTransfer: string;
  referensiMutasi: string | null;
  buktiUrl: string | null;
  fileContentType: string | null;
  emailDana: string | null;
  tanggalTransfer: number | null;
  tenorBulan: number | null;
  adalahDeposito: boolean;
};

/**
 * Tanggal `YYYY-MM-DD` untuk isian hari alokasi.
 *
 * Default mengikuti tanggal transfer (kalender WIB) bila ada dan masih sah
 * menurut batas hari alokasi; bila tidak, hari ini WIB. `sekarang` dikirim
 * sebagai argumen supaya pemanggil dan tes memakai acuan waktu yang sama.
 */
export function tanggalAlokasiAwal(
  tanggalTransfer: number | null,
  sekarang: number,
): string {
  if (tanggalTransfer !== null) {
    const calon = tanggalKeMsWIB(msKeTanggalInput(tanggalTransfer));
    if (
      calon !== null &&
      calon >= BATAS_BAWAH_HARI_ALOKASI &&
      calon <= sekarang
    ) {
      return msKeTanggalInput(tanggalTransfer);
    }
  }
  return msKeTanggalInput(sekarang);
}

export type HasilBacaHariAlokasi =
  | { ok: true; ms: number | null }
  | { ok: false; pesan: string };

/**
 * Baca dan validasi hari alokasi dari draf form sebelum mutation dipanggil.
 *
 * Aturannya sama dengan server lewat `pesanHariAlokasiTidakValid`: angka
 * valid, tidak melewati hari ini, dan tidak sebelum 1 Januari 2020. Setoran
 * non-tenor tidak punya hari alokasi; hasilnya `ms: null` supaya argumen
 * `tanggalAlokasi` tidak ikut dikirim (server menolaknya).
 */
export function bacaHariAlokasi(
  adalahDeposito: boolean,
  tanggal: string,
  sekarang: number,
): HasilBacaHariAlokasi {
  if (!adalahDeposito) return { ok: true, ms: null };
  const ms = tanggalKeMsWIB(tanggal);
  const pesan = pesanHariAlokasiTidakValid(ms ?? Number.NaN, sekarang);
  if (pesan !== null || ms === null) {
    return {
      ok: false,
      pesan: pesan ?? "Hari alokasi harus tanggal yang valid.",
    };
  }
  return { ok: true, ms };
}

/**
 * Jatuh tempo menurut rumus server (`jatuhTempoDeposit`): hari alokasi +
 * tenor x 30 hari. Mengembalikan `null` bila tanggal belum terbaca.
 */
export function pratinjauJatuhTempo(
  tenorBulan: number,
  alokasiMs: number | null,
): number | null {
  if (alokasiMs === null) return null;
  return alokasiMs + tenorBulan * HARI_PER_SIKLUS * SEHARI_MS;
}

/** Tambahkan jatuh tempo baru ke pesan sukses hanya bila server mengirim angka. */
export function denganJatuhTempo(
  pesan: string,
  jatuhTempo: number | null,
): string {
  return typeof jatuhTempo === "number" && Number.isFinite(jatuhTempo)
    ? `${pesan} Jatuh tempo baru: ${formatTanggalWIB(jatuhTempo)}.`
    : pesan;
}

function metodeLabel(metode: BarisSetoran["metodePembayaran"]): string {
  if (metode === "qris") return "QRIS";
  if (metode === "transfer") return "Transfer bank";
  if (metode === "tunai") return "Tunai";
  return "Metode tidak dicatat";
}

/**
 * Isian hari alokasi untuk setoran ber-tenor.
 *
 * Hanya dirender bila setoran adalah deposito ber-tenor; setoran non-tenor
 * tidak punya hari alokasi dan server menolak argumennya. Pratinjau jatuh
 * tempo memakai rumus yang sama dengan server: hari alokasi + tenor x 30 hari.
 */
function IsianHariAlokasi({
  id,
  petunjukId,
  tenorBulan,
  nilai,
  onUbah,
  disabled,
}: {
  id: string;
  petunjukId: string;
  tenorBulan: number;
  nilai: string;
  onUbah: (nilai: string) => void;
  disabled: boolean;
}) {
  // Batas atas input adalah hari ini WIB. Dihitung sekali saat isian dipasang
  // supaya render tetap murni dan tidak memanggil jam sistem berulang kali.
  const [maksHariIni] = useState(() => msKeTanggalInput(Date.now()));
  const alokasiMs = tanggalKeMsWIB(nilai);
  const jatuhTempoMs = pratinjauJatuhTempo(tenorBulan, alokasiMs);
  const pratinjau =
    jatuhTempoMs === null
      ? "Jatuh tempo = hari alokasi + tenor x 30 hari."
      : `Jatuh tempo = hari alokasi + tenor x 30 hari, yaitu ${formatTanggalWIB(
          jatuhTempoMs,
        )}.`;

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Hari alokasi (mulai berjalan)</Label>
      <Input
        id={id}
        type="date"
        className="h-11 min-h-11 tabular-nums sm:h-11"
        value={nilai}
        min="2020-01-01"
        max={maksHariIni}
        aria-describedby={petunjukId}
        disabled={disabled}
        onChange={(event) => onUbah(event.target.value)}
      />
      <p id={petunjukId} className="text-xs leading-5 text-muted-foreground">
        Tenor {tenorBulan} bulan. {pratinjau} Hari alokasi boleh lebih awal dari
        tanggal transfer, tetapi tidak melewati hari ini.
      </p>
    </div>
  );
}

/**
 * Satu setoran yang menunggu keputusan admin.
 *
 * Pencocokan menyimpan referensi dan nominal mutasi lalu mengkreditkan saldo
 * pendana dalam satu mutation. Tombolnya sengaja butuh konfirmasi eksplisit:
 * tindakan ini menulis jurnal dan tidak bisa dibatalkan dari layar ini.
 */
function KartuSetoran({
  row,
  punyaBukti,
}: {
  row: BarisSetoran;
  punyaBukti: boolean;
}) {
  const cocokkan = useMutation(api.admin.matchDepositEvidence);
  const kreditLama = useMutation(api.admin.creditLegacyDeposit);
  const tolak = useMutation(api.admin.rejectDeposit);
  const totalDisetor = row.totalGrup ?? row.jumlah;
  const jumlahAlokasi = row.jumlahAlokasiGrup ?? 1;
  const [referensi, setReferensi] = useState("");
  const [referensiLama, setReferensiLama] = useState("");
  const [jumlah, setJumlah] = useState(String(totalDisetor));
  const [setuju, setSetuju] = useState(false);
  const [alasan, setAlasan] = useState("");
  const [konfirmasiTolak, setKonfirmasiTolak] = useState(false);
  const [busy, setBusy] = useState<"cocok" | "lama" | "tolak" | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [tanggalAlokasi, setTanggalAlokasi] = useState(() =>
    tanggalAlokasiAwal(row.tanggalTransfer, Date.now()),
  );

  const simpanCocok = async (event: FormEvent) => {
    event.preventDefault();
    setGalat(null);
    const ref = referensi.trim();
    if (ref.length < 4 || ref.length > 120) {
      setGalat("Referensi mutasi wajib diisi 4 sampai 120 karakter.");
      return;
    }
    const nominal = Number(jumlah);
    if (!Number.isSafeInteger(nominal) || nominal !== totalDisetor) {
      setGalat(
        jumlahAlokasi > 1
          ? `Nominal mutasi harus sama persis dengan total grup ${formatRupiah(totalDisetor)}.`
          : "Nominal mutasi harus sama persis dengan nominal setoran.",
      );
      return;
    }
    if (!setuju) {
      setGalat("Centang konfirmasi bahwa mutasi bank sudah diperiksa.");
      return;
    }
    const alokasi = bacaHariAlokasi(
      row.adalahDeposito,
      tanggalAlokasi,
      Date.now(),
    );
    if (!alokasi.ok) {
      setGalat(alokasi.pesan);
      return;
    }
    setBusy("cocok");
    try {
      const hasil = await cocokkan({
        depositId: row._id,
        referensiMutasi: ref,
        jumlahMutasi: nominal,
        ...(alokasi.ms !== null ? { tanggalAlokasi: alokasi.ms } : {}),
      });
      toast.success(
        denganJatuhTempo(
          "Setoran dicocokkan dan saldo pendana dikreditkan. Jurnal tercatat di Audit Trail.",
          hasil.jatuhTempo,
        ),
      );
    } catch (err) {
      setGalat(err instanceof Error ? err.message : "Bukti gagal dicocokkan.");
    } finally {
      setBusy(null);
    }
  };

  const simpanKreditLama = async (event: FormEvent) => {
    event.preventDefault();
    setGalat(null);
    const ref = referensiLama.trim();
    if (ref.length < 4 || ref.length > 120) {
      setGalat("Referensi mutasi wajib diisi 4 sampai 120 karakter.");
      return;
    }
    if (!setuju) {
      setGalat("Centang konfirmasi bahwa mutasi bank sudah diperiksa.");
      return;
    }
    const alokasi = bacaHariAlokasi(
      row.adalahDeposito,
      tanggalAlokasi,
      Date.now(),
    );
    if (!alokasi.ok) {
      setGalat(alokasi.pesan);
      return;
    }
    setBusy("lama");
    try {
      const hasil = await kreditLama({
        depositId: row._id,
        referensiMutasi: ref,
        ...(alokasi.ms !== null ? { tanggalAlokasi: alokasi.ms } : {}),
      });
      toast.success(
        denganJatuhTempo(
          "Setoran lama dikreditkan. Saldo pendana dan jurnal sudah diperbarui.",
          hasil.jatuhTempo,
        ),
      );
    } catch (err) {
      setGalat(err instanceof Error ? err.message : "Setoran gagal dikreditkan.");
    } finally {
      setBusy(null);
    }
  };

  const simpanTolak = async (event: FormEvent) => {
    event.preventDefault();
    setGalat(null);
    if (alasan.trim().length < 3) {
      setGalat("Isi alasan penolakan minimal 3 karakter.");
      return;
    }
    setBusy("tolak");
    try {
      await tolak({ depositId: row._id, reason: alasan.trim() });
      toast.success("Setoran ditolak. Alasan tercatat di Audit Trail.");
    } catch (err) {
      setGalat(err instanceof Error ? err.message : "Setoran gagal ditolak.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-500">
            {row.nomorReferensi}
          </p>
          <p className="mt-1 break-words text-sm font-semibold text-navy">
            {row.emailDana ?? "Akun pendana"}
          </p>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
            {metodeLabel(row.metodePembayaran)} · transfer{" "}
            {row.tanggalTransfer === null
              ? "tanpa tanggal"
              : formatTanggalWIB(row.tanggalTransfer)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {row.jenisPenempatan !== undefined
              ? `${LABEL_JENIS_PENEMPATAN[row.jenisPenempatan]} · `
              : ""}
            {jumlahAlokasi > 1
              ? `${jumlahAlokasi} alokasi dalam satu transfer`
              : `Tenor ${row.tenorBulan ?? 1} bulan`}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-muted-foreground">
            {jumlahAlokasi > 1 ? "Total grup" : "Diklaim"}
          </p>
          <p className="text-lg font-bold tabular-nums text-navy">
            {formatRupiah(totalDisetor)}
          </p>
          {jumlahAlokasi > 1 && (
            <p className="text-[11px] text-muted-foreground">
              {jumlahAlokasi} alokasi · satu mutasi
            </p>
          )}
        </div>
      </div>

      <p className="mt-2 break-words rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs leading-5 text-slate-600">
        Referensi transfer: <span className="font-medium text-slate-900">{row.referensiTransfer}</span>
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
        {row.buktiUrl !== null ? (
          <a
            href={row.buktiUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 font-medium text-success-foreground underline-offset-4 hover:underline"
          >
            <FileSearch className="size-3.5" aria-hidden />
            {row.fileContentType === "application/pdf"
              ? "Buka bukti PDF"
              : "Buka bukti transfer"}
            <ExternalLink className="size-3" aria-hidden />
          </a>
        ) : punyaBukti ? (
          <span className="text-amber-700">Bukti tidak dapat dibuka.</span>
        ) : null}
        {!punyaBukti && (
          <span className="text-xs text-muted-foreground">
            Setoran lama tanpa bukti unggahan.
          </span>
        )}
      </div>

      {punyaBukti && (
        <form onSubmit={simpanCocok} className="mt-3 grid gap-3 sm:grid-cols-[1fr_160px]">
          <div className="space-y-1.5">
            <Label htmlFor={`ref-setoran-${row._id}`}>Referensi mutasi bank</Label>
            <Input
              id={`ref-setoran-${row._id}`}
              value={referensi}
              onChange={(e) => setReferensi(e.target.value)}
              placeholder="Nomor transaksi pada mutasi rekening"
              maxLength={120}
              disabled={busy !== null}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`jumlah-setoran-${row._id}`}>
              {jumlahAlokasi > 1
                ? "Nominal mutasi (total grup)"
                : "Nominal diterima"}
            </Label>
            <Input
              id={`jumlah-setoran-${row._id}`}
              type="number"
              min="1"
              step="1"
              value={jumlah}
              onChange={(e) => setJumlah(e.target.value)}
              disabled={busy !== null}
              className="tabular-nums"
            />
          </div>
          {row.adalahDeposito && (
            <div className="sm:col-span-2">
              <IsianHariAlokasi
                id={`alokasi-setoran-${row._id}`}
                petunjukId={`alokasi-setoran-petunjuk-${row._id}`}
                tenorBulan={row.tenorBulan ?? 1}
                nilai={tanggalAlokasi}
                onUbah={setTanggalAlokasi}
                disabled={busy !== null}
              />
            </div>
          )}
          <label className="flex min-h-11 items-start gap-2 py-1 text-xs leading-5 text-slate-700 sm:col-span-2">
            <input
              type="checkbox"
              checked={setuju}
              onChange={(event) => setSetuju(event.target.checked)}
              disabled={busy !== null}
              className="mt-0.5 size-4 rounded border-slate-300 text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
            />
            <span>
              Saya sudah mencocokkan referensi dan nominal mutasi bank. Tindakan
              ini mengkreditkan saldo pendana
              {jumlahAlokasi > 1
                ? ` untuk ${jumlahAlokasi} alokasi sekaligus`
                : ""}{" "}
              dan menulis jurnal.
            </span>
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button
              type="submit"
              size="sm"
              className="h-11 gap-1.5"
              disabled={busy !== null || row.buktiUrl === null || !setuju}
            >
              {busy === "cocok" ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <Check className="size-3.5" aria-hidden />
              )}
              Cocokkan &amp; kredit saldo
            </Button>
            {!konfirmasiTolak && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="gap-1.5 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                disabled={busy !== null}
                onClick={() => setKonfirmasiTolak(true)}
              >
                <X className="size-3.5" aria-hidden />
                Tolak
              </Button>
            )}
          </div>
        </form>
      )}

      {!punyaBukti && (
        <form
          onSubmit={simpanKreditLama}
          className="mt-3 grid gap-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 sm:grid-cols-[1fr_auto]"
        >
          <div className="space-y-1.5">
            <Label htmlFor={`ref-lama-${row._id}`} className="text-xs text-emerald-950">
              Referensi mutasi bank
            </Label>
            <Input
              id={`ref-lama-${row._id}`}
              value={referensiLama}
              onChange={(event) => setReferensiLama(event.target.value)}
              placeholder="Nomor transaksi pada mutasi rekening"
              maxLength={120}
              disabled={busy !== null}
              className="bg-white"
            />
            {row.adalahDeposito && (
              <IsianHariAlokasi
                id={`alokasi-lama-${row._id}`}
                petunjukId={`alokasi-lama-petunjuk-${row._id}`}
                tenorBulan={row.tenorBulan ?? 1}
                nilai={tanggalAlokasi}
                onUbah={setTanggalAlokasi}
                disabled={busy !== null}
              />
            )}
            <label className="flex min-h-11 items-start gap-2 py-1 text-xs leading-5 text-emerald-950">
              <input
                type="checkbox"
                checked={setuju}
                onChange={(event) => setSetuju(event.target.checked)}
                disabled={busy !== null}
                className="mt-0.5 size-4 rounded border-slate-300 text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
              />
              <span>
                Mutasi sudah diperiksa. Kreditkan nominal setoran lama ini ke saldo
                pendana.
              </span>
            </label>
          </div>
          <div className="flex items-end">
            <Button
              type="submit"
              size="sm"
              className="h-11 gap-1.5"
              disabled={busy !== null || !setuju}
            >
              {busy === "lama" ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <Check className="size-3.5" aria-hidden />
              )}
              Kredit setoran lama
            </Button>
          </div>
        </form>
      )}

      {(!punyaBukti || konfirmasiTolak) && (
        <form
          onSubmit={simpanTolak}
          className="mt-3 rounded-xl border border-rose-200 bg-rose-50/50 p-3"
        >
          <Label htmlFor={`alasan-setoran-${row._id}`} className="text-xs text-rose-900">
            Alasan penolakan
          </Label>
          <Textarea
            id={`alasan-setoran-${row._id}`}
            value={alasan}
            onChange={(e) => setAlasan(e.target.value)}
            placeholder="mis. mutasi tidak ditemukan atau nominal tidak sesuai"
            maxLength={500}
            disabled={busy !== null}
            className="mt-1 bg-white"
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              type="submit"
              size="sm"
              variant="destructive"
              className="gap-1.5"
              disabled={busy !== null}
            >
              {busy === "tolak" ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <X className="size-3.5" aria-hidden />
              )}
              Kirim penolakan
            </Button>
            {punyaBukti && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy !== null}
                onClick={() => setKonfirmasiTolak(false)}
              >
                Batal
              </Button>
            )}
          </div>
        </form>
      )}

      {galat !== null && (
        <p
          role="alert"
          className="mt-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
        >
          {galat}
        </p>
      )}
    </article>
  );
}

function KartuKreditSetoran({ row }: { row: BarisKredit }) {
  const kredit = useMutation(api.admin.creditMatchedDeposit);
  const [setuju, setSetuju] = useState(false);
  const [busy, setBusy] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [tanggalAlokasi, setTanggalAlokasi] = useState(() =>
    tanggalAlokasiAwal(row.tanggalTransfer, Date.now()),
  );

  async function kirim(event: FormEvent) {
    event.preventDefault();
    setGalat(null);
    if (!setuju) {
      setGalat("Centang konfirmasi bahwa mutasi bank sudah diperiksa.");
      return;
    }
    const alokasi = bacaHariAlokasi(
      row.adalahDeposito,
      tanggalAlokasi,
      Date.now(),
    );
    if (!alokasi.ok) {
      setGalat(alokasi.pesan);
      return;
    }
    setBusy(true);
    try {
      const hasil = await kredit({
        depositId: row._id,
        ...(alokasi.ms !== null ? { tanggalAlokasi: alokasi.ms } : {}),
      });
      toast.success(
        denganJatuhTempo(
          `Setoran ${row.nomorReferensi} dikreditkan. Saldo pendana dan jurnal sudah diperbarui.`,
          hasil.jatuhTempo,
        ),
      );
    } catch (err) {
      setGalat(err instanceof Error ? err.message : "Setoran gagal dikreditkan.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="rounded-xl border border-emerald-200 bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-500">
            {row.nomorReferensi}
          </p>
          <p className="mt-0.5 break-words text-sm font-semibold text-navy">
            {row.emailDana ?? "Akun pendana"}
          </p>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
            Referensi transfer: {row.referensiTransfer} · mutasi{" "}
            {row.referensiMutasi ?? "tidak tercatat"}
          </p>
        </div>
        <p className="text-base font-bold tabular-nums text-navy">
          {formatRupiah(row.jumlah)}
        </p>
      </div>

      {row.buktiUrl !== null && (
        <a
          href={row.buktiUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-success-foreground underline-offset-4 hover:underline"
        >
          <FileSearch className="size-3.5" aria-hidden />
          {row.fileContentType === "application/pdf"
            ? "Buka bukti PDF"
            : "Buka bukti transfer"}
          <ExternalLink className="size-3" aria-hidden />
        </a>
      )}

      <form onSubmit={kirim} className="mt-2 space-y-2">
        {row.adalahDeposito && (
          <IsianHariAlokasi
            id={`alokasi-kredit-${row._id}`}
            petunjukId={`alokasi-kredit-petunjuk-${row._id}`}
            tenorBulan={row.tenorBulan ?? 1}
            nilai={tanggalAlokasi}
            onUbah={setTanggalAlokasi}
            disabled={busy}
          />
        )}
        <label className="flex min-h-11 items-start gap-2 py-1 text-xs leading-5 text-slate-700">
          <input
            type="checkbox"
            checked={setuju}
            onChange={(event) => setSetuju(event.target.checked)}
            disabled={busy}
            className="mt-0.5 size-4 rounded border-slate-300 text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
          />
          <span>
            Mutasi bank sudah diperiksa. Kreditkan nominal ini ke saldo pendana;
            tindakan ini menulis jurnal dan tidak bisa diulang.
          </span>
        </label>
        {galat !== null && (
          <p
            role="alert"
            className="rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
          >
            {galat}
          </p>
        )}
        <Button
          type="submit"
          size="sm"
          className="h-11 gap-1.5"
          disabled={busy || !setuju}
        >
          {busy ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
          ) : (
            <Check className="size-3.5" aria-hidden />
          )}
          Kreditkan saldo
        </Button>
      </form>
    </article>
  );
}

/**
 * Antrean rekonsiliasi setoran pendana.
 *
 * Dua sumber dipertahankan karena baris lama tidak punya bukti unggahan:
 * `pendingDepositEvidence` untuk bukti baru, `pendingDeposits` untuk warisan.
 * Keduanya bisa dikreditkan manual; kartu bukti memakai referensi dan nominal
 * mutasi, sedangkan baris lama memakai referensi mutasi tanpa file.
 */
export function RekonsiliasiSetoranPendana() {
  const bukti = useQuery(api.admin.pendingDepositEvidence, {});
  const lama = useQuery(api.admin.pendingDeposits, {});
  const siapKredit = useQuery(api.admin.pendingDepositCredits, {});

  if (bukti === undefined || lama === undefined || siapKredit === undefined) {
    return <PanelMemuat baris={3} />;
  }

  const denganBukti: BarisSetoran[] = bukti.map((row) => ({
    _id: row._id,
    nomorReferensi: row.nomorReferensi,
    jumlah: row.jumlah,
    referensiTransfer: row.referensiTransfer,
    metodePembayaran: row.metodePembayaran,
    tanggalTransfer: row.tanggalTransfer,
    emailDana: row.emailDana,
    buktiUrl: row.buktiUrl,
    fileContentType: row.fileContentType,
    tenorBulan: row.tenorBulan,
    adalahDeposito: row.adalahDeposito,
    jenisPenempatan: row.jenisPenempatan,
    nomorKontrak: row.nomorKontrak,
    grupSetoran: row.grupSetoran,
    totalGrup: row.totalGrup,
    jumlahAlokasiGrup: row.jumlahAlokasiGrup,
  }));
  const tanpaBukti: BarisSetoran[] = lama.map((row) => ({
    _id: row._id,
    nomorReferensi: row.nomorReferensi,
    jumlah: row.jumlah,
    referensiTransfer: row.referensiTransfer,
    metodePembayaran: row.metodePembayaran,
    tanggalTransfer: row.tanggalTransfer,
    emailDana: row.emailDana,
    buktiUrl: row.buktiUrl,
    fileContentType: null,
    tenorBulan: row.tenorBulan,
    adalahDeposito: row.adalahDeposito,
  }));
  // Satu setoran pecahan = SATU kartu: mencocokkan satu baris memverifikasi
  // seluruh grup dan mengkreditkan totalnya.
  const tampilBukti = denganBukti.filter(
    (row, i) =>
      row.grupSetoran == null ||
      denganBukti.findIndex((r) => r.grupSetoran === row.grupSetoran) === i,
  );
  const semua = [...tampilBukti, ...tanpaBukti];
  const totalMenunggu = semua.length + siapKredit.length;
  const nilai =
    semua.reduce((total, row) => total + (row.totalGrup ?? row.jumlah), 0) +
    siapKredit.reduce((total, row) => total + row.jumlah, 0);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/5 text-primary">
            <Receipt className="size-4" aria-hidden />
          </span>
          <div>
            <h3 className="font-bold text-slate-900">Rekonsiliasi Setoran Pendana</h3>
            <p className="mt-0.5 max-w-2xl text-xs leading-5 text-muted-foreground">
              Cocokkan bukti transfer dengan mutasi bank lalu kreditkan saldo
              pendana. Setiap kredit menulis jurnal dan Audit Trail.
            </p>
          </div>
        </div>
        <Badge className="border-0 bg-amber-100 text-amber-900 hover:bg-amber-100">
          {totalMenunggu} menunggu
        </Badge>
      </header>

      <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <p>
          Pencocokan mengkreditkan saldo dan menulis jurnal. Pastikan mutasi bank
          benar sebelum mencentang konfirmasi. Penolakan tidak mengembalikan dana.
        </p>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <MetrikKartu label="Menunggu" nilai={totalMenunggu} />
        <MetrikKartu label="Nilai setoran" nilai={formatRupiah(nilai)} />
        <MetrikKartu label="Dengan bukti" nilai={tampilBukti.length} />
      </dl>

      {siapKredit.length > 0 && (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/30 p-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-900">
              Sudah dicocokkan, belum dikreditkan
            </h4>
            <span className="text-xs text-emerald-900">{siapKredit.length} baris</span>
          </div>
          <p className="mt-1 text-xs leading-5 text-emerald-950">
            Baris ini berasal dari pencocokan lama yang hanya menyimpan metadata.
            Kreditkan sekali setelah mutasi bank diperiksa; jangan mencocokkan ulang.
          </p>
          <div className="mt-2 space-y-2">
            {siapKredit.map((row) => (
              <KartuKreditSetoran key={row._id} row={row} />
            ))}
          </div>
        </div>
      )}

      <div className="mt-4">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
            Bukti transfer
          </h4>
          <span className="text-xs text-muted-foreground">{tampilBukti.length} baris</span>
        </div>
        {tampilBukti.length === 0 ? (
          <p className="mt-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-4 text-xs text-muted-foreground">
            Tidak ada setoran dengan bukti yang menunggu pencocokan.
          </p>
        ) : (
          <div className="mt-2 space-y-2.5">
            {tampilBukti.map((row) => (
              <KartuSetoran key={row._id} row={row} punyaBukti />
            ))}
          </div>
        )}
      </div>

      {tanpaBukti.length > 0 && (
        <div className="mt-4 border-t border-slate-200 pt-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
              Setoran lama tanpa bukti
            </h4>
            <span className="text-xs text-muted-foreground">{tanpaBukti.length} baris</span>
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Baris warisan ini tidak punya file bukti. Kredit hanya boleh dilakukan
            setelah admin memeriksa mutasi bank dan mengisi referensinya.
          </p>
          <div className="mt-2 space-y-2.5">
            {tanpaBukti.map((row) => (
              <KartuSetoran key={row._id} row={row} punyaBukti={false} />
            ))}
          </div>
        </div>
      )}

      {totalMenunggu === 0 && (
        <div className="mt-4">
          <EmptyQueue
            icon={Receipt}
            title="Tidak ada setoran menunggu"
            deskripsi="Setoran pendana dengan bukti transfer akan muncul di sini untuk dicocokkan dengan mutasi bank."
            poin={[
              "Periksa bukti, referensi, dan nominal sebelum mengkreditkan.",
              "Setiap kredit menulis jurnal dan tidak bisa dibatalkan dari layar ini.",
            ]}
          />
        </div>
      )}
    </section>
  );
}
