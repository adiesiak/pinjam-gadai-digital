import { useEffect, useState } from "react";
import { useMutation } from "convex/react";
import { Check, Copy, Smartphone } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/hooks/use-auth";
import AuthPage from "./Auth";

/**
 * Jembatan login Google situs → aplikasi Android.
 *
 * Halaman ini menunggu sesi situs aktif, lalu menerbitkan kode sekali pakai
 * (`aplikasiMasuk.buatKode`) yang bisa ditukar aplikasi lewat
 * `pindai://masuk?kode=...`.
 */
export default function AplikasiMasuk() {
  const { isAuthenticated, isLoading } = useAuth();
  const buatKode = useMutation(api.aplikasiMasuk.buatKode);

  const [kode, setKode] = useState<string | null>(null);
  const [kedaluwarsa, setKedaluwarsa] = useState<number | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [tersalin, setTersalin] = useState(false);

  useEffect(() => {
    if (!kode) return;
    const sisa = Math.max(0, (kedaluwarsa ?? Date.now()) - Date.now());
    const timer = window.setTimeout(() => setKode(null), sisa);
    return () => window.clearTimeout(timer);
  }, [kode, kedaluwarsa]);

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f7f5f0] px-6">
        <p className="text-sm text-slate-500">Memeriksa sesi…</p>
      </main>
    );
  }

  if (!isAuthenticated) {
    return <AuthPage redirectAfterAuth="/auth/aplikasi" />;
  }

  async function terbitkan() {
    setGalat(null);
    setSibuk(true);
    try {
      const refreshToken = window.localStorage.getItem("__convexAuthRefreshToken");
      if (!refreshToken) {
        setGalat(
          "Sesi peramban tidak ditemukan. Keluar lalu masuk lagi, kemudian buka halaman ini kembali.",
        );
        return;
      }
      const hasil = await buatKode({ refreshToken });
      setKode(hasil.kode);
      setKedaluwarsa(hasil.kedaluwarsa);
    } catch (e) {
      setGalat(e instanceof Error ? e.message : "Gagal membuat kode aplikasi.");
    } finally {
      setSibuk(false);
    }
  }

  async function salin() {
    if (!kode) return;
    try {
      await navigator.clipboard.writeText(kode);
      setTersalin(true);
      window.setTimeout(() => setTersalin(false), 1500);
    } catch {
      setGalat("Peramban tidak mengizinkan menyalin otomatis. Salin manual kodenya.");
    }
  }

  return (
    <main className="min-h-screen bg-[#f7f5f0] px-5 py-10">
      <div className="mx-auto w-full max-w-md space-y-5">
        <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-black/5">
          <div className="mb-3 flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-2xl bg-[#0f6b5c] text-white">
              <Smartphone className="size-5" />
            </span>
            <div>
              <h1 className="text-base font-bold text-slate-900">Lanjutkan di aplikasi PINDAI</h1>
              <p className="text-xs text-slate-500">
                Sesi Google Anda di situs dipindahkan ke aplikasi lewat kode sekali pakai.
              </p>
            </div>
          </div>

          {!kode ? (
            <button
              type="button"
              onClick={terbitkan}
              disabled={sibuk}
              className="w-full rounded-2xl bg-[#0f6b5c] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#0b564a] disabled:opacity-60"
            >
              {sibuk ? "Membuat kode…" : "Buat kode untuk aplikasi"}
            </button>
          ) : (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#f7f5f0] p-4 text-center">
                <p className="text-[11px] uppercase tracking-wide text-slate-500">
                  Kode aplikasi · berlaku 5 menit
                </p>
                <p className="mt-1 font-mono text-2xl font-bold tracking-[0.3em] text-slate-900">
                  {kode}
                </p>
                <button
                  type="button"
                  onClick={salin}
                  className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f6b5c]"
                >
                  {tersalin ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  {tersalin ? "Tersalin" : "Salin kode"}
                </button>
              </div>
              <a
                href={`pindai://masuk?kode=${kode}`}
                className="block w-full rounded-2xl bg-[#c8a86a] px-4 py-3 text-center text-sm font-semibold text-[#1c2b28] transition hover:bg-[#b8985a]"
              >
                Buka aplikasi PINDAI
              </a>
              <p className="text-[11px] leading-relaxed text-slate-500">
                Tombol di atas memanggil aplikasi lewat tautan <code>pindai://masuk</code>. Bila
                tidak terbuka otomatis, buka aplikasi lalu tempel kode di layar masuk, atau minta
                kode baru setelah 5 menit.
              </p>
            </div>
          )}

          {galat ? (
            <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{galat}</p>
          ) : null}
        </div>

        <p className="px-2 text-[11px] leading-relaxed text-slate-500">
          Kode hanya bisa dipakai sekali dan tidak memberi akses permanen ke peramban ini. Setelah
          ditukar, aplikasi membuat sesinya sendiri dan kode langsung mati.
        </p>
      </div>
    </main>
  );
}
