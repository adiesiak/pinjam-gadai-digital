/**
 * Panel admin: PENYALURAN DANA per jenis.
 *
 * Admin memilih satu alokasi pendana yang sudah terverifikasi dan masih punya
 * sisa, lalu menautkannya ke pinjaman/gadai/kredit/akad SYARIAH yang sejenis.
 * Catatan ini tidak memindahkan uang; ia menandai ke pinjaman mana dana
 * pendana disalurkan dan (untuk setoran mode ikuti pinjaman) menetapkan tenor,
 * tarif, serta jadwal mulai.
 */
import { useMutation, useQuery } from "convex/react";
import { ArrowRightLeft, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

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
import { api } from "@/convex/_generated/api";
import {
  JENIS_PENEMPATAN,
  LABEL_JENIS_PENEMPATAN,
} from "@/lib/aturanPenempatan";
import { formatRupiah, kelompokkanDigit } from "@/lib/money";
import {
  formatTanggalWIB,
  msKeTanggalInput,
  tanggalKeMsWIB,
} from "@/lib/waktu";

type Jenis = "pribadi" | "konvensional" | "syariah";
type TargetJenis = "pinjaman" | "gadai" | "kredit" | "syariah";

const LABEL_TARGET: Record<TargetJenis, string> = {
  pinjaman: "Pinjaman",
  gadai: "Gadai",
  kredit: "Kredit barang",
  syariah: "Akad syariah",
};

const LABEL_STATUS: Record<string, string> = {
  disetujui: "Disetujui",
  didanai: "Didanai",
  aktif: "Aktif",
};

function kunciTarget(t: { targetJenis: string; targetId: string }) {
  return `${t.targetJenis}|${t.targetId}`;
}

export function PenyaluranDanaPanel() {
  const [jenis, setJenis] = useState<Jenis>("pribadi");
  const [depositId, setDepositId] = useState<string>("");
  const [targetKey, setTargetKey] = useState<string>("");
  const [jumlah, setJumlah] = useState("");
  const [tanggalMulai, setTanggalMulai] = useState(() =>
    msKeTanggalInput(Date.now()),
  );
  const [busy, setBusy] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  const kandidat = useQuery(api.penyaluranDana.kandidatPenyaluran, {
    jenisPenempatan: jenis,
  });
  const riwayat = useQuery(api.penyaluranDana.daftarPenyaluran, {});
  const catat = useMutation(api.penyaluranDana.catatPenyaluran);

  const depositTerpilih = kandidat?.deposit.find((d) => d._id === depositId);
  const ikutiBelum =
    depositTerpilih?.modeTenor === "ikuti_pinjaman" &&
    depositTerpilih.tenorBulan === null;
  const daftarTarget = (kandidat?.target ?? []).filter((t) =>
    ikutiBelum ? t.bisaIkuti : true,
  );
  const targetTerpilih = daftarTarget.find(
    (t) => kunciTarget(t) === targetKey,
  );

  function pilihJenis(nilai: Jenis) {
    setJenis(nilai);
    setDepositId("");
    setTargetKey("");
    setJumlah("");
    setGalat(null);
  }

  function pilihDeposit(nilai: string) {
    setDepositId(nilai);
    setTargetKey("");
    setGalat(null);
    const d = kandidat?.deposit.find((x) => x._id === nilai);
    if (d !== undefined) setJumlah(kelompokkanDigit(String(d.sisa)));
  }

  async function kirim() {
    setGalat(null);
    if (depositTerpilih === undefined) {
      setGalat("Pilih alokasi setoran yang akan disalurkan.");
      return;
    }
    if (targetTerpilih === undefined) {
      setGalat("Pilih pinjaman/gadai/kredit/akad tujuan yang sejenis.");
      return;
    }
    const nominal = Number(jumlah.replace(/\D/g, "")) || 0;
    const mulaiMs = tanggalKeMsWIB(tanggalMulai);
    if (ikutiBelum && mulaiMs === null) {
      setGalat("Pilih tanggal mulai berjalan untuk penempatan ikuti pinjaman.");
      return;
    }
    setBusy(true);
    try {
      const hasil = await catat({
        depositId: depositTerpilih._id,
        targetJenis: targetTerpilih.targetJenis as TargetJenis,
        targetId: targetTerpilih.targetId,
        jumlah: nominal,
        ...(ikutiBelum && mulaiMs !== null ? { tanggalMulai: mulaiMs } : {}),
      });
      toast.success(
        `Penyaluran ${formatRupiah(nominal)} dicatat ke ${LABEL_TARGET[targetTerpilih.targetJenis as TargetJenis]} ${targetTerpilih.referensi}.` +
          (ikutiBelum && hasil.tenorBulan !== null
            ? ` Tenor mengikuti pinjaman: ${hasil.tenorBulan} bulan.`
            : ""),
      );
      setDepositId("");
      setTargetKey("");
      setJumlah("");
      setGalat(null);
    } catch (err) {
      setGalat(
        err instanceof Error ? err.message : "Penyaluran gagal dicatat.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/5 text-primary">
            <ArrowRightLeft className="size-4" aria-hidden />
          </span>
          <div>
            <h3 className="font-bold text-slate-900">
              Penyaluran Dana per Jenis
            </h3>
            <p className="mt-0.5 max-w-2xl text-xs leading-5 text-muted-foreground">
              Tautkan alokasi pendana ke pinjaman, gadai, kredit barang, atau
              akad syariah yang sejenis. Untuk setoran &ldquo;ikuti tenor
              pinjaman&rdquo;, tenor, tarif, dan jadwal mulai ditetapkan di sini
              mengikuti tenor pinjaman.
            </p>
          </div>
        </div>
        <Badge variant="outline" className="text-xs">
          Catatan penyaluran (bukan transfer dana)
        </Badge>
      </header>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Label htmlFor="penyaluran-jenis">Jenis penempatan</Label>
          <Select
            value={jenis}
            onValueChange={(nilai) => pilihJenis(nilai as Jenis)}
          >
            <SelectTrigger id="penyaluran-jenis" className="mt-1 min-h-11">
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
        </div>
        <div className="lg:col-span-2">
          <Label htmlFor="penyaluran-deposit">Alokasi pendana</Label>
          <Select value={depositId} onValueChange={pilihDeposit}>
            <SelectTrigger id="penyaluran-deposit" className="mt-1 min-h-11">
              <SelectValue placeholder="Pilih alokasi…" />
            </SelectTrigger>
            <SelectContent>
              {(kandidat?.deposit ?? []).map((d) => (
                <SelectItem key={d._id} value={d._id}>
                  {d.pendanaNama} · {formatRupiah(d.sisa)}
                  {d.nomorKontrak !== null ? ` · ${d.nomorKontrak}` : ""} ·{" "}
                  {d.tenorBulan === null
                    ? "ikuti pinjaman"
                    : `${d.tenorBulan} bln`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="penyaluran-jumlah">Jumlah disalurkan</Label>
          <Input
            id="penyaluran-jumlah"
            inputMode="numeric"
            className="mt-1 tabular-nums"
            value={jumlah}
            disabled={ikutiBelum}
            onChange={(e) => setJumlah(kelompokkanDigit(e.target.value))}
          />
        </div>
      </div>

      {depositTerpilih !== undefined && (
        <p className="mt-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs leading-5 text-slate-600">
          Alokasi <strong>{depositTerpilih.pendanaNama}</strong> · setoran{" "}
          {depositTerpilih.nomorReferensi} · terkumpul{" "}
          {formatRupiah(depositTerpilih.jumlah)}, sudah disalurkan{" "}
          {formatRupiah(depositTerpilih.terpakai)}, sisa{" "}
          {formatRupiah(depositTerpilih.sisa)}.
          {ikutiBelum &&
            " Mode ikuti pinjaman: seluruh alokasi disalurkan ke satu pinjaman; tenor & tarif mengikuti pinjaman target."}
        </p>
      )}

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-2">
          <Label htmlFor="penyaluran-target">Target sejenis</Label>
          <Select value={targetKey} onValueChange={setTargetKey}>
            <SelectTrigger id="penyaluran-target" className="mt-1 min-h-11">
              <SelectValue placeholder="Pilih pinjaman/gadai/kredit/akad…" />
            </SelectTrigger>
            <SelectContent>
              {daftarTarget.map((t) => (
                <SelectItem key={kunciTarget(t)} value={kunciTarget(t)}>
                  {LABEL_TARGET[t.targetJenis as TargetJenis]} ·{" "}
                  {t.referensi} · {t.nama} ·{" "}
                  {t.tenorBulan === null ? "harian" : `${t.tenorBulan} bln`} ·{" "}
                  {formatRupiah(t.sisa)} tersisa
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {kandidat !== undefined && daftarTarget.length === 0 && (
            <p className="mt-1 text-xs text-amber-800">
              Belum ada target terbuka untuk jenis ini.
            </p>
          )}
        </div>
        {ikutiBelum && (
          <div>
            <Label htmlFor="penyaluran-mulai">Tanggal mulai berjalan</Label>
            <Input
              id="penyaluran-mulai"
              type="date"
              className="mt-1 min-h-11"
              value={tanggalMulai}
              max={msKeTanggalInput(Date.now())}
              onChange={(e) => setTanggalMulai(e.target.value)}
            />
          </div>
        )}
        <div className="flex items-end">
          <Button
            type="button"
            onClick={() => void kirim()}
            disabled={busy || depositTerpilih === undefined || targetTerpilih === undefined}
            className="min-h-11 gap-2 font-semibold"
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <ArrowRightLeft className="size-4" aria-hidden />
            )}
            {busy ? "Menyimpan" : "Catat penyaluran"}
          </Button>
        </div>
      </div>

      {targetTerpilih !== undefined && (
        <p className="mt-2 text-xs leading-5 text-slate-600">
          Target: <strong>{targetTerpilih.nama}</strong> ·{" "}
          {LABEL_TARGET[targetTerpilih.targetJenis as TargetJenis]}{" "}
          {targetTerpilih.referensi} · status{" "}
          {LABEL_STATUS[targetTerpilih.status] ?? targetTerpilih.status} · tenor{" "}
          {targetTerpilih.tenorBulan === null
            ? "harian"
            : `${targetTerpilih.tenorBulan} bulan`}{" "}
          · sisa {formatRupiah(targetTerpilih.sisa)}
          {ikutiBelum && !targetTerpilih.bisaIkuti
            ? " · target ini tidak bisa diikuti (tenor tidak didukung)"
            : ""}
        </p>
      )}

      {galat !== null && (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-900"
        >
          {galat}
        </p>
      )}

      <div className="mt-5">
        <h4 className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
          Riwayat penyaluran terbaru
        </h4>
        {riwayat === undefined ? (
          <p className="mt-2 text-xs text-muted-foreground">Memuat…</p>
        ) : riwayat.length === 0 ? (
          <p className="mt-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-4 text-xs text-muted-foreground">
            Belum ada penyaluran yang dicatat.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100">
            {riwayat.slice(0, 30).map((p) => (
              <li
                key={p._id}
                className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-navy">
                    {p.pendanaNama} → {LABEL_TARGET[p.targetJenis as TargetJenis]}{" "}
                    {p.targetReferensi}
                  </p>
                  <p className="mt-0.5 text-slate-600">
                    {LABEL_JENIS_PENEMPATAN[p.jenisPenempatan]} ·{" "}
                    {p.targetNama} ·{" "}
                    {p.targetTenorBulan === null
                      ? "harian"
                      : `${p.targetTenorBulan} bulan`}{" "}
                    · setoran {p.depositNomorReferensi ?? "-"}
                    {p.depositNomorKontrak !== null
                      ? ` · kontrak ${p.depositNomorKontrak}`
                      : ""}
                  </p>
                  <p className="mt-0.5 text-slate-500">
                    {formatTanggalWIB(p.dicatatPada)} · status target{" "}
                    {LABEL_STATUS[p.targetStatus] ?? p.targetStatus}
                  </p>
                </div>
                <span className="font-semibold tabular-nums text-navy">
                  {formatRupiah(p.jumlah)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
