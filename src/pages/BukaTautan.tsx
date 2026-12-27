import { useEffect, useMemo } from "react";
import { Link, useParams } from "react-router";

/**
 * Halaman tujuan DEEP LINK: https://pindai.biz.id/buka/<tujuan>
 *
 * Tugasnya dua:
 *  1. di HP, langsung mencoba membuka aplikasi lewat pindai://buka/<tujuan>;
 *  2. di web/desktop (atau bila aplikasi tidak terpasang), menampilkan
 *     tautan ke halaman yang sama tanpa memaksa.
 *
 * Daftar tujuan HARUS sama dengan `DeepLink.Tujuan` di Android.
 */
const TUJUAN: Record<string, { judul: string; keterangan: string; href: string }> = {
  tagihan: {
    judul: "Tagihan",
    keterangan: "Lihat tagihan dan lakukan pembayaran.",
    href: "/dashboard",
  },
  akun: {
    judul: "Akun",
    keterangan: "Kelola profil, KYC, dan keamanan akun.",
    href: "/dashboard",
  },
  ajukan: {
    judul: "Ajukan pinjaman",
    keterangan: "Mulai pengajuan pinjaman baru.",
    href: "/pinjaman/konvensional",
  },
  riwayat: {
    judul: "Riwayat transaksi",
    keterangan: "Pinjaman, pulsa/tagihan, dan cicilan lunas.",
    href: "/dashboard",
  },
  kyc: {
    judul: "Verifikasi KYC",
    keterangan: "Lengkapi data dan dokumen KYC.",
    href: "/dashboard",
  },
  notifikasi: {
    judul: "Notifikasi",
    keterangan: "Lihat pemberitahuan terbaru PINDAI.",
    href: "/dashboard",
  },
  beranda: {
    judul: "Beranda",
    keterangan: "Buka beranda PINDAI.",
    href: "/dashboard",
  },
};

export default function BukaTautan() {
  const { tujuan } = useParams<{ tujuan: string }>();
  const data = useMemo(() => (tujuan ? TUJUAN[tujuan.toLowerCase()] : undefined), [tujuan]);
  const id = tujuan?.toLowerCase() ?? "";

  useEffect(() => {
    if (!data) return;
    // Coba buka aplikasi bila dijalankan di HP. Di desktop tidak ada yang
    // terjadi — pengguna tetap melihat tautan cadangan di bawah.
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    const diHp = /Android|iPhone|iPad|Mobile/i.test(ua);
    if (!diHp) return;
    const timer = window.setTimeout(() => {
      window.location.href = `pindai://buka/${id}`;
    }, 250);
    return () => window.clearTimeout(timer);
  }, [data, id]);

  if (!data) {
    return (
      <main className="mx-auto max-w-xl px-5 py-10 text-center sm:py-16">
        <h1 className="text-2xl font-semibold text-slate-900">Tautan tidak dikenal</h1>
        <p className="mt-2 text-sm text-slate-600">
          Tujuan <code className="rounded bg-slate-100 px-1">{tujuan}</code> tidak
          tersedia. Buka aplikasi PINDAI atau kembali ke beranda.
        </p>
        <Link
          to="/"
          className="mt-6 inline-block rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white"
        >
          Ke beranda
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-xl px-5 py-10 text-center sm:py-16">
      <h1 className="text-2xl font-semibold text-slate-900">{data.judul}</h1>
      <p className="mt-2 text-sm text-slate-600">{data.keterangan}</p>
      <p className="mt-6 text-sm text-slate-600">
        Bila aplikasi PINDAI sudah terpasang, halaman ini akan membukanya otomatis.
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
        <a
          href={`pindai://buka/${id}`}
          className="inline-block rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white"
        >
          Buka di aplikasi
        </a>
        <Link
          to={data.href}
          className="inline-block rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700"
        >
          Buka di web
        </Link>
      </div>
    </main>
  );
}
