import { useMutation, useQuery } from "convex/react";
import { CalendarClock, Edit3, Megaphone, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { KonfirmasiAksi } from "@/components/admin/KonfirmasiAksi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  AUDIENS_KAMPANYE,
  BATAS_ISI,
  BATAS_JUDUL,
  KETERANGAN_AUDIENS,
  LABEL_AUDIENS,
  LABEL_STATUS_KAMPANYE,
  PRIORITAS_MAKS,
  TAUTAN_KAMPANYE,
  statusKampanye,
  type AudiensKampanye,
  type StatusKampanye,
} from "@/lib/promosiNotifikasi";
import { formatTanggalWIB } from "@/lib/waktu";

function keInputWaktu(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function dariInputWaktu(v: string): number {
  const ms = new Date(v).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

const WARNA_STATUS: Record<StatusKampanye, string> = {
  berjalan: "border-success-border bg-success-soft text-success-foreground",
  terjadwal: "border-sky-200 bg-sky-50 text-sky-900",
  nonaktif: "border-slate-200 bg-slate-50 text-slate-600",
  selesai: "border-amber-200 bg-amber-50 text-amber-900",
};

/**
 * Waktu acuan label status kampanye; stabil selama panel terbuka (pola yang
 * sama dengan `WAKTU_MUAT_RINGKASAN` di summary-cards). Jangan memanggil
 * `Date.now()` di dalam render/useMemo.
 */
const SEKARANG_AWAL = Date.now();

type BarisKampanye = {
  _id: Id<"promosiNotifikasi">;
  judul: string;
  isi: string;
  tautan: string;
  audiens: string;
  prioritas: number;
  mulaiPada: number;
  berakhirPada: number;
  aktif: boolean;
  status: StatusKampanye;
  penerima: number;
  dibaca: number;
};

/**
 * Panel admin "Promosi lewat notifikasi": kelola kampanye yang muncul di pusat
 * notifikasi web + bilah notifikasi Android (lewat `notifikasi:daftar`), dengan
 * audiens, jadwal, prioritas, dan anti-spam 2 promo belum dibaca per pengguna.
 */
export function PromosiNotifikasiPanel() {
  const daftar = useQuery(api.promosiNotifikasi.daftarKampanye, {}) as
    | BarisKampanye[]
    | undefined;
  const buat = useMutation(api.promosiNotifikasi.buatKampanye);
  const ubah = useMutation(api.promosiNotifikasi.ubahKampanye);
  const aturAktif = useMutation(api.promosiNotifikasi.aturKampanyeAktif);
  const hapus = useMutation(api.promosiNotifikasi.hapusKampanye);

  const sekarang = SEKARANG_AWAL;
  const [formTerbuka, setFormTerbuka] = useState(false);
  const [editId, setEditId] = useState<Id<"promosiNotifikasi"> | null>(null);
  const [judul, setJudul] = useState("");
  const [isi, setIsi] = useState("");
  const [tautan, setTautan] = useState<string>(TAUTAN_KAMPANYE[0].nilai);
  const [audiens, setAudiens] = useState<AudiensKampanye>("semua");
  const [prioritas, setPrioritas] = useState(3);
  const [mulai, setMulai] = useState(() => keInputWaktu(sekarang));
  const [berakhir, setBerakhir] = useState(() =>
    keInputWaktu(sekarang + 7 * 24 * 60 * 60 * 1000),
  );
  const [sibuk, setSibuk] = useState(false);
  const [hapusTarget, setHapusTarget] = useState<BarisKampanye | null>(null);

  const resetForm = () => {
    setEditId(null);
    setJudul("");
    setIsi("");
    setTautan(TAUTAN_KAMPANYE[0].nilai);
    setAudiens("semua");
    setPrioritas(3);
    setMulai(keInputWaktu(Date.now()));
    setBerakhir(keInputWaktu(Date.now() + 7 * 24 * 60 * 60 * 1000));
  };

  const bukaBaru = () => {
    resetForm();
    setFormTerbuka(true);
  };

  const bukaEdit = (k: BarisKampanye) => {
    setEditId(k._id);
    setJudul(k.judul);
    setIsi(k.isi);
    setTautan(k.tautan);
    setAudiens((AUDIENS_KAMPANYE as readonly string[]).includes(k.audiens)
      ? (k.audiens as AudiensKampanye)
      : "semua");
    setPrioritas(k.prioritas);
    setMulai(keInputWaktu(k.mulaiPada));
    setBerakhir(keInputWaktu(k.berakhirPada));
    setFormTerbuka(true);
  };

  const simpan = async () => {
    if (sibuk) return;
    setSibuk(true);
    try {
      const args = {
        judul,
        isi,
        tautan,
        audiens,
        prioritas,
        mulaiPada: dariInputWaktu(mulai),
        berakhirPada: dariInputWaktu(berakhir),
      };
      if (editId === null) {
        const hasil = await buat({ ...args, aktif: true });
        toast.success("Kampanye dibuat dan diaktifkan. Notifikasi muncul sesuai jadwal.");
        void hasil;
      } else {
        await ubah({ id: editId, ...args });
        toast.success("Kampanye diperbarui.");
      }
      setFormTerbuka(false);
      resetForm();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan kampanye.");
    } finally {
      setSibuk(false);
    }
  };

  const ubahAktif = async (k: BarisKampanye) => {
    try {
      await aturAktif({ id: k._id, aktif: !k.aktif });
      toast.success(k.aktif ? "Kampanye dijeda." : "Kampanye diaktifkan.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengubah status kampanye.");
    }
  };

  const konfirmasiHapus = async () => {
    if (hapusTarget === null) return;
    try {
      await hapus({ id: hapusTarget._id });
      toast.success("Kampanye dihapus.");
      setHapusTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus kampanye.");
    }
  };

  return (
    <section
      aria-labelledby="judul-promosi-notifikasi"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3
            id="judul-promosi-notifikasi"
            className="flex items-center gap-2 text-sm font-semibold text-navy"
          >
            <Megaphone className="size-4 text-sky-600" aria-hidden />
            Promosi lewat notifikasi
          </h3>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
            Kampanye marketing yang tampil di lonceng &amp; pusat notifikasi web
            serta bilah notifikasi Android (diambil worker tiap ≤15 menit atau
            saat aplikasi dibuka). Maksimal 2 kampanye belum dibaca per pengguna
            agar tidak spam; kampanye yang sudah dibaca tidak memakan kuota.
          </p>
        </div>
        <Button size="sm" className="min-h-11" onClick={bukaBaru}>
          <Plus className="mr-1.5 size-4" aria-hidden />
          Kampanye baru
        </Button>
      </div>

      {formTerbuka && (
        <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50/40 p-4">
          <h4 className="text-sm font-semibold text-navy">
            {editId === null ? "Kampanye baru" : "Ubah kampanye"}
          </h4>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label htmlFor="promo-notif-judul" className="text-xs">
                Judul (maks {BATAS_JUDUL})
              </Label>
              <Input
                id="promo-notif-judul"
                value={judul}
                maxLength={BATAS_JUDUL}
                onChange={(e) => setJudul(e.target.value)}
                placeholder="Promo spesial akhir bulan"
                className="mt-1 min-h-11"
              />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="promo-notif-isi" className="text-xs">
                Isi notifikasi (maks {BATAS_ISI})
              </Label>
              <Textarea
                id="promo-notif-isi"
                value={isi}
                rows={2}
                maxLength={BATAS_ISI}
                onChange={(e) => setIsi(e.target.value)}
                placeholder="Bunga lebih ringan untuk pengajuan minggu ini. Cek detailnya di halaman Promo."
                className="mt-1"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {isi.length}/{BATAS_ISI} karakter. Tulis manfaat konkret; hindari janji yang tidak ada di produk.
              </p>
            </div>
            <div>
              <Label htmlFor="promo-notif-tautan" className="text-xs">
                Tujuan saat diketuk
              </Label>
              <select
                id="promo-notif-tautan"
                value={tautan}
                onChange={(e) => setTautan(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                {TAUTAN_KAMPANYE.map((t) => (
                  <option key={t.nilai} value={t.nilai}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="promo-notif-audiens" className="text-xs">
                Audiens
              </Label>
              <select
                id="promo-notif-audiens"
                value={audiens}
                onChange={(e) => setAudiens(e.target.value as AudiensKampanye)}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                {AUDIENS_KAMPANYE.map((a) => (
                  <option key={a} value={a}>
                    {LABEL_AUDIENS[a]}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                {KETERANGAN_AUDIENS[audiens]}
              </p>
            </div>
            <div>
              <Label htmlFor="promo-notif-prioritas" className="text-xs">
                Prioritas (1–{PRIORITAS_MAKS}, tertinggi tampil dulu)
              </Label>
              <select
                id="promo-notif-prioritas"
                value={prioritas}
                onChange={(e) => setPrioritas(Number(e.target.value))}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                {Array.from({ length: PRIORITAS_MAKS }, (_, i) => PRIORITAS_MAKS - i).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="promo-notif-mulai" className="text-xs">
                Mulai (waktu perangkat ini)
              </Label>
              <Input
                id="promo-notif-mulai"
                type="datetime-local"
                value={mulai}
                onChange={(e) => setMulai(e.target.value)}
                className="mt-1 min-h-11"
              />
            </div>
            <div>
              <Label htmlFor="promo-notif-berakhir" className="text-xs">
                Berakhir
              </Label>
              <Input
                id="promo-notif-berakhir"
                type="datetime-local"
                value={berakhir}
                onChange={(e) => setBerakhir(e.target.value)}
                className="mt-1 min-h-11"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Setelah lewat, kampanye otomatis berhenti dikirim.
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-xs font-semibold text-muted-foreground">
              Pratinjau di pusat notifikasi
            </p>
            <div className="mt-2 flex items-start gap-2.5">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sky-800">
                <Megaphone className="size-4" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-navy">
                  {judul.trim() || "Judul kampanye"}
                </p>
                <p className="mt-0.5 break-words text-xs leading-5 text-muted-foreground">
                  {isi.trim() || "Isi notifikasi tampil di sini."}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Kategori: Promo · Audiens: {LABEL_AUDIENS[audiens]}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button className="min-h-11" onClick={() => void simpan()} disabled={sibuk}>
              {sibuk ? "Menyimpan..." : editId === null ? "Simpan & aktifkan" : "Simpan perubahan"}
            </Button>
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() => {
                setFormTerbuka(false);
                resetForm();
              }}
              disabled={sibuk}
            >
              Batal
            </Button>
            {editId === null && (
              <span className="text-xs text-muted-foreground">
                Kampanye langsung aktif sesuai jadwal. Untuk menyimpan draf, simpan lalu klik Jeda.
              </span>
            )}
          </div>
        </div>
      )}

      {daftar === undefined ? (
        <p role="status" className="mt-4 text-xs text-muted-foreground">
          Memuat kampanye...
        </p>
      ) : daftar.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-6 text-center">
          <p className="text-sm font-medium text-navy">Belum ada kampanye promosi notifikasi.</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Klik &quot;Kampanye baru&quot; untuk membuat notifikasi promosi pertama. Kampanye
            akan tampil di lonceng pengguna dan bilah notifikasi Android sesuai audiens
            dan jadwalnya.
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-2">
          {daftar.map((k) => {
            const status = statusKampanye(k, sekarang);
            return (
              <li
                key={k._id}
                className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="break-words text-sm font-semibold text-navy">
                        {k.judul}
                      </p>
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${WARNA_STATUS[status]}`}
                      >
                        {LABEL_STATUS_KAMPANYE[status]}
                      </span>
                    </div>
                    <p className="mt-1 break-words text-xs leading-5 text-slate-600">
                      {k.isi}
                    </p>
                    <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span>{LABEL_AUDIENS[k.audiens as AudiensKampanye] ?? k.audiens}</span>
                      <span>Prioritas {k.prioritas}</span>
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="size-3.5" aria-hidden />
                        {formatTanggalWIB(k.mulaiPada)} – {formatTanggalWIB(k.berakhirPada)}
                      </span>
                      <span>Penerima sasaran: {k.penerima}</span>
                      <span>Dibaca: {k.dibaca}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-11 sm:min-h-0"
                      onClick={() => bukaEdit(k)}
                    >
                      <Edit3 className="mr-1 size-3.5" aria-hidden />
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-11 sm:min-h-0"
                      onClick={() => void ubahAktif(k)}
                    >
                      {k.aktif ? "Jeda" : "Aktifkan"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-11 text-destructive hover:text-destructive sm:min-h-0"
                      onClick={() => setHapusTarget(k)}
                    >
                      <Trash2 className="mr-1 size-3.5" aria-hidden />
                      Hapus
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <KonfirmasiAksi
        open={hapusTarget !== null}
        onOpenChange={(buka) => {
          if (!buka) setHapusTarget(null);
        }}
        judul="Hapus kampanye promosi?"
        deskripsi={
          <>
            Kampanye <strong className="text-navy">{hapusTarget?.judul}</strong> akan
            dihapus dan berhenti tampil di notifikasi pengguna. Riwayat baca yang sudah
            ada tetap tersimpan sampai dibersihkan retensi.
          </>
        }
        labelKonfirmasi="Hapus kampanye"
        busy={false}
        onConfirm={() => void konfirmasiHapus()}
      />
    </section>
  );
}
