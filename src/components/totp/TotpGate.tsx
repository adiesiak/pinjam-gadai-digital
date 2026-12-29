import { api } from "@/convex/_generated/api";
import { getClientIp, getUserAgent, deviceLabelFromUa } from "@/lib/session";
import { ambilTokenPerangkat, lupakanTokenPerangkat, simpanTokenPerangkat } from "@/lib/perangkatPercaya";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { useMutation } from "convex/react";
import { KeyRound, Loader2, Lock, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/**
 * Fullscreen gate - tampil tiap sesi browser baru sebelum panel admin.
 * Anti replay per kode 30 detik, diverifikasi di server.
 *
 * Bila perangkat ini sudah pernah mencentang "Ingat perangkat ini", token
 * tersimpan dipakai otomatis untuk melewati gate tanpa mengetik kode lagi.
 *
 * Bila authenticator hilang, admin dapat memakai salah satu kode pemulihan
 * (sekali pakai) yang disimpan saat aktivasi 2FA. Setelah masuk lewat kode
 * pemulihan, segera ganti authenticator lewat panel Keamanan.
 */
export function TotpGate() {
  const verify = useMutation(api.security.verifyTotp);
  const cobaPerangkat = useMutation(api.security.cobaPerangkatPercaya);
  const pakaiPemulihan = useMutation(api.security.pakaiKodePemulihan);
  const [kode, setKode] = useState("");
  const [ingat, setIngat] = useState(false);
  const [mode, setMode] = useState<"totp" | "pemulihan">("totp");
  const [kodePemulihan, setKodePemulihan] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sudahCoba = useRef(false);

  // Coba pakai token perangkat tersimpan di latar belakang - formulir kode
  // TIDAK ditahan menunggu hasilnya. Kalau token valid, status gate yang
  // reaktif berubah dan komponen ini unmount; kalau tidak, pengguna sudah
  // bisa langsung mengetik kode. Menahan formulir di sini pernah membuat
  // spinner "Memeriksa perangkat ini..." tidak pernah selesai saat StrictMode
  // membatalkan efek pertama (cleanup) lalu melewati efek kedua karena ref.
  useEffect(() => {
    if (sudahCoba.current) return;
    sudahCoba.current = true;
    const token = ambilTokenPerangkat();
    if (token === null) return;
    void (async () => {
      try {
        const ip = await getClientIp();
        const ua = getUserAgent();
        const hasil = await cobaPerangkat({
          token,
          perangkat: deviceLabelFromUa(ua),
          ip,
        });
        // Hanya hapus token yang benar-benar diperiksa. Pengguna bisa saja
        // sudah mengetik kode dan menyimpan token baru selagi pemeriksaan ini
        // berjalan; token baru itu tidak boleh ikut terhapus.
        if (!hasil.ok && ambilTokenPerangkat() === token) {
          // Token kedaluwarsa/dicabut - bersihkan agar tidak dicoba ulang.
          lupakanTokenPerangkat();
        }
      } catch {
        // Pemeriksaan latar belakang gagal; formulir kode tetap tersedia.
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Terima nilai eksplisit agar auto-submit memakai kode yang baru diketik
  // (bukan state lama yang belum ter-render).
  const handleSubmit = async (nilai: string = kode) => {
    if (busy || nilai.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      const ip = await getClientIp();
      const ua = getUserAgent();
      const hasil = await verify({
        kode: nilai,
        perangkat: deviceLabelFromUa(ua),
        ip,
        ingatPerangkat: ingat,
      });
      if (!hasil.ok) {
        setError(hasil.pesan ?? "Kode TOTP salah.");
        setKode("");
        return;
      }
      if (hasil.tokenPerangkat) simpanTokenPerangkat(hasil.tokenPerangkat);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kode salah.");
      setKode("");
    } finally {
      setBusy(false);
    }
  };

  const kirimPemulihan = async () => {
    if (busy) return;
    const bersih = kodePemulihan.replace(/[^A-Za-z0-9]/g, "");
    if (bersih.length < 8) {
      setError("Masukkan kode pemulihan lengkap (format XXXXX-XXXXX).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const ip = await getClientIp();
      const ua = getUserAgent();
      const hasil = await pakaiPemulihan({
        kode: kodePemulihan,
        perangkat: deviceLabelFromUa(ua),
        ip,
      });
      if (!hasil.ok) {
        setError(hasil.pesan ?? "Kode pemulihan tidak dikenal atau sudah terpakai.");
        return;
      }
      setKodePemulihan("");
      // Status gate reaktif berubah dan komponen ini unmount.
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Kode pemulihan tidak dapat diverifikasi.",
      );
    } finally {
      setBusy(false);
    }
  };

  // Begitu 6 digit terisi, verifikasi langsung tanpa menekan tombol/Enter.
  const ubahKode = (nilai: string) => {
    setKode(nilai);
    if (nilai.length === 6) void handleSubmit(nilai);
  };

  const gantiMode = () => {
    setMode((m) => (m === "totp" ? "pemulihan" : "totp"));
    setError(null);
    setKode("");
    setKodePemulihan("");
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-2xl bg-sky-100 text-sky-700">
            {mode === "totp" ? <Lock className="size-5" /> : <KeyRound className="size-5" />}
          </div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              {mode === "totp" ? "Verifikasi 2FA" : "Kode pemulihan"}
            </h1>
            <p className="text-xs text-slate-500">
              {mode === "totp"
                ? "Masukkan kode dari aplikasi authenticator Anda"
                : "Masukkan salah satu kode pemulihan yang Anda simpan saat aktivasi 2FA"}
            </p>
          </div>
        </div>

        {mode === "totp" ? (
          <>
            <div className="flex justify-center py-2">
              <InputOTP value={kode} onChange={ubahKode} maxLength={6}>
                <InputOTPGroup>
                  {Array.from({ length: 6 }).map((_, i) => (
                    <InputOTPSlot key={i} index={i} />
                  ))}
                </InputOTPGroup>
              </InputOTP>
            </div>
            <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 text-sm text-slate-600">
              <input
                type="checkbox"
                className="size-4 accent-sky-600"
                checked={ingat}
                onChange={(event) => setIngat(event.target.checked)}
                disabled={busy}
              />
              Ingat perangkat ini (30 hari)
            </label>
            {error && <p className="mt-2 text-center text-sm text-destructive">{error}</p>}
            <Button
              className="mt-4 min-h-11 w-full rounded-full"
              onClick={() => void handleSubmit()}
              disabled={busy || kode.length !== 6}
            >
              {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : <ShieldCheck className="mr-2 size-4" />}
              Verifikasi & Masuk Panel
            </Button>
            <p className="mt-3 text-center text-[11px] text-slate-400">
              Kode berlaku 30 detik. Ganti kode otomatis - jangan bagikan ke siapa pun.
            </p>
          </>
        ) : (
          <>
            <div className="space-y-2 py-1">
              <label htmlFor="kode-pemulihan" className="text-sm font-medium text-slate-700">
                Kode pemulihan
              </label>
              <Input
                id="kode-pemulihan"
                value={kodePemulihan}
                onChange={(event) => setKodePemulihan(event.target.value.toUpperCase())}
                placeholder="XXXXX-XXXXX"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                disabled={busy}
                className="min-h-11 font-mono tracking-wider"
              />
              <p className="text-xs leading-5 text-slate-500">
                Setiap kode hanya dapat dipakai satu kali. Setelah masuk, segera ganti
                authenticator di menu Keamanan agar panel tetap terlindungi.
              </p>
            </div>
            {error && <p className="mt-2 text-center text-sm text-destructive">{error}</p>}
            <Button
              className="mt-4 min-h-11 w-full rounded-full"
              onClick={() => void kirimPemulihan()}
              disabled={busy || kodePemulihan.replace(/[^A-Za-z0-9]/g, "").length < 8}
            >
              {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : <KeyRound className="mr-2 size-4" />}
              Pakai kode pemulihan
            </Button>
          </>
        )}

        <button
          type="button"
          onClick={gantiMode}
          disabled={busy}
          className="mt-4 min-h-11 w-full rounded-full text-center text-xs font-medium text-sky-700 underline underline-offset-4 hover:text-sky-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:opacity-50"
        >
          {mode === "totp"
            ? "Authenticator hilang? Pakai kode pemulihan"
            : "Kembali ke kode authenticator"}
        </button>
      </div>
    </div>
  );
}
