import { FileCheck2, History, ShieldCheck } from "lucide-react";
import { Link } from "react-router";

/**
 * Penanda kepercayaan untuk peminjam: fakta yang bisa diverifikasi di produk
 * ini, bukan klaim lisensi/lembaga. Setiap butir harus benar-benar ada di
 * server: kuitansi bertanda tangan, audit trail, dan 2FA admin.
 *
 * Jangan menambah klaim "berizin OJK", "dijamin", atau "bunga terendah" di sini
 * tanpa dasar yang dapat dibuktikan.
 */
const PENANDA = [
  {
    Icon: FileCheck2,
    judul: "Kuitansi & kontrak",
    teks: "Kuitansi bertanda tangan digital dapat diperiksa lewat halaman verifikasi.",
  },
  {
    Icon: History,
    judul: "Jejak audit",
    teks: "Setiap perubahan status pinjaman tercatat dan dapat ditelusuri.",
  },
  {
    Icon: ShieldCheck,
    judul: "Panel admin terlindungi 2FA",
    teks: "Admin wajib verifikasi dua faktor; perangkat tepercaya dapat dicabut.",
  },
] as const;

export function KepercayaanPeminjam() {
  return (
    <section aria-labelledby="judul-penanda-kepercayaan" className="mt-4">
      <h2 id="judul-penanda-kepercayaan" className="sr-only">
        Yang melindungi transaksi Anda
      </h2>
      <ul className="grid gap-2 sm:grid-cols-3">
        {PENANDA.map(({ Icon, judul, teks }) => (
          <li
            key={judul}
            className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-white/70 p-3"
          >
            <Icon className="mt-0.5 size-4 shrink-0 text-success-foreground" aria-hidden />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-navy">{judul}</p>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{teks}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">
        Pelajari{" "}
        <Link
          to="/privasi"
          className="min-h-11 inline-flex items-center font-medium text-sky-800 underline underline-offset-4 hover:text-sky-950"
        >
          kebijakan privasi
        </Link>{" "}
        dan{" "}
        <Link
          to="/syarat-ketentuan"
          className="min-h-11 inline-flex items-center font-medium text-sky-800 underline underline-offset-4 hover:text-sky-950"
        >
          syarat &amp; ketentuan
        </Link>
        .
      </p>
    </section>
  );
}
