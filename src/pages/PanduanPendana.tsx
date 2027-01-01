/**
 * Panduan pendana baru: dari formulir minat sampai setoran terverifikasi.
 *
 * Halaman ini publik dan tidak memanggil Convex. Uang tidak berpindah dari
 * halaman panduan: semua tindakan tetap terjadi di halaman pendaftaran atau
 * ruang pendana setelah akun aktif. Karena itu langkah di sini memakai label
 * yang sama dengan layar sebenarnya, termasuk "Setor dana", "Menunggu
 * pencocokan", dan "Terverifikasi".
 *
 * Batas yang dijaga:
 *  - istilah "deposito pendana" tidak boleh dibaca sebagai deposito perbankan
 *    atau simpanan yang dijamin LPS;
 *  - setoran tidak langsung aktif setelah dikirim; admin harus mencocokkan
 *    mutasi lebih dulu;
 *  - tidak ada nominal imbal, janji hasil, atau rekening tujuan yang ditulis
 *    tetap di sini. Rekening tujuan hanya boleh dibaca dari ruang pendana.
 */
import {
  ArrowRight,
  BookOpen,
  Check,
  CircleAlert,
  MessageCircle,
  Receipt,
  ShieldCheck,
  TriangleAlert,
  UserPlus,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { InfoFooter, InfoHeader } from "@/components/informasi/InfoShell";
import { Button } from "@/components/ui/button";
import { TENOR_DEPOSITO } from "@/lib/depositoPendana";
import { urlChatCs } from "@/lib/kontak";
import { formatRupiah } from "@/lib/money";

/** Batas setoran yang sama dengan formulir dan server. */
const MIN_SETORAN = 1_000_000;
const MAKS_SETORAN = 500_000_000;

const LANGKAH = [
  { id: "langkah-1", nomor: "01", judul: "Ajukan minat" },
  { id: "langkah-2", nomor: "02", judul: "Terima akun" },
  { id: "langkah-3", nomor: "03", judul: "Setujui risiko" },
  { id: "langkah-4", nomor: "04", judul: "Siapkan dana" },
  { id: "langkah-5", nomor: "05", judul: "Setor dana" },
  { id: "langkah-6", nomor: "06", judul: "Tunggu verifikasi" },
] as const;

const TANYA_JAWAB = [
  {
    tanya: "Apakah formulir minat sudah membuat akun?",
    jawab:
      "Belum. Formulir hanya mencatat minat. Admin PINDAI memverifikasi data lalu membuat akun dengan email dan nomor WhatsApp yang Anda daftarkan.",
  },
  {
    tanya: "Apakah setoran langsung aktif setelah dikirim?",
    jawab:
      "Belum. Status awalnya Menunggu verifikasi. Admin mencocokkan bukti dengan mutasi bank. Setelah cocok dan saldo dikreditkan, status berubah menjadi Terverifikasi.",
  },
  {
    tanya: "Berapa batas setoran?",
    jawab: `Minimal ${formatRupiah(MIN_SETORAN)} dan maksimal ${formatRupiah(
      MAKS_SETORAN,
    )} per setoran. Rencana nominal di formulir minat boleh berbeda dan bisa diubah.`,
  },
  {
    tanya: "Apakah deposito pendana dijamin LPS?",
    jawab:
      "Tidak. Deposito pendana di PINDAI bukan deposito perbankan dan tidak dijamin LPS. Keuntungan tidak dijanjikan; pokok dapat berkurang atau tidak kembali.",
  },
  {
    tanya: "Ke rekening mana saya harus transfer?",
    jawab:
      "Hanya ke rekening yang tampil di bagian Setor dana setelah tertulis Jalur manual aktif. Jangan mengirim ke rekening pribadi yang tidak tampil di ruang pendana.",
  },
  {
    tanya: "Mengapa tombol Setor dana belum bisa dipakai?",
    jawab:
      "Periksa apakah pernyataan risiko sudah disetujui dan apakah jalur manual sudah dibuka. Jika belum, jangan transfer dulu; hubungi tim lewat Chat layanan.",
  },
  {
    tanya: "Apakah imbal dibayar otomatis?",
    jawab:
      "Tidak. Pembayaran imbal dilakukan manual oleh admin. Jadwal dan angka proyeksi di ruang pendana adalah perkiraan, bukan jaminan.",
  },
  {
    tanya: "Bagaimana jika setoran ditolak?",
    jawab:
      "Baca Catatan admin pada riwayat setoran, lalu hubungi tim dengan nomor referensi. Jangan mengirim ulang sebelum penyebabnya jelas.",
  },
] as const;

/** "1, 3, 6, 8, atau 12" untuk pilihan tenor di formulir. */
function daftarAtau(nilai: readonly number[]): string {
  if (nilai.length <= 1) return nilai.join("");
  return `${nilai.slice(0, -1).join(", ")}, atau ${nilai[nilai.length - 1]}`;
}

function Butir({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <Check
        className="mt-1 size-4 shrink-0 text-primary"
        aria-hidden="true"
      />
      <span className="min-w-0">{children}</span>
    </li>
  );
}

function Langkah({
  id,
  nomor,
  judul,
  ringkas,
  children,
}: {
  id: string;
  nomor: string;
  judul: string;
  ringkas: string;
  children: ReactNode;
}) {
  return (
    <li
      id={id}
      className="scroll-mt-24 border-b border-border p-5 last:border-b-0 sm:p-6"
    >
      <div className="flex items-start gap-4">
        <span
          aria-hidden="true"
          className="mt-0.5 shrink-0 font-mono text-sm font-semibold tabular-nums text-gold-foreground"
        >
          {nomor}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-judul text-2xl leading-tight tracking-tight text-foreground">
            {judul}
          </h2>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
            {ringkas}
          </p>
          <div className="mt-4 space-y-3 text-sm leading-7 text-muted-foreground">
            {children}
          </div>
        </div>
      </div>
    </li>
  );
}

function Medan({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-muted/30 p-3.5">
      <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-gold-foreground">
        {label}
      </dt>
      <dd className="mt-1.5 text-sm leading-6 text-foreground">{children}</dd>
    </div>
  );
}

export default function PanduanPendana() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <InfoHeader />
      <main id="konten" tabIndex={-1}>
        <section className="border-b border-border bg-muted/35">
          <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
            <p className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-gold-foreground">
              <BookOpen className="size-3.5" aria-hidden="true" />
              Panduan pendana baru
            </p>
            <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-12">
              <div className="min-w-0">
                <h1 className="max-w-2xl text-balance font-judul text-[2.3rem] leading-[1.08] tracking-[-0.03em] text-foreground min-[480px]:text-[2.7rem] sm:text-5xl">
                  Dari minat sampai{" "}
                  <span className="font-display text-primary">
                    setoran terverifikasi.
                  </span>
                </h1>
                <p className="mt-5 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
                  Enam langkah untuk membuka akses ruang pendana dan mengirim
                  setoran pertama. Belum ada uang yang berpindah sampai Anda
                  mengirim setoran dari akun yang sudah aktif.
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Button asChild className="min-h-11">
                    <Link to="/pendana/daftar">
                      Isi formulir minat
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                  <Button
                    asChild
                    variant="outline"
                    className="min-h-11 border-border bg-card"
                  >
                    <Link to="/auth?returnTo=%2Fpenyedia-dana">
                      Masuk ke ruang pendana
                    </Link>
                  </Button>
                </div>
                <p className="mt-4 max-w-xl text-xs leading-5 text-muted-foreground">
                  Sudah punya akun? Masuk dengan Google memakai email terdaftar
                  atau kode OTP WhatsApp ke nomor terdaftar.
                </p>
              </div>

              <aside
                aria-labelledby="alur-singkat-judul"
                className="min-w-0 rounded-2xl border border-gold/55 bg-card p-5 shadow-[0_20px_45px_-32px_rgba(28,26,21,0.45)] ring-1 ring-gold/25 sm:p-6"
              >
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gold-foreground">
                  Alur singkat
                </p>
                <h2
                  id="alur-singkat-judul"
                  className="mt-1.5 font-judul text-2xl leading-tight text-foreground"
                >
                  Enam langkah, satu arah.
                </h2>
                <ol className="mt-4 divide-y divide-border border-y border-border">
                  {LANGKAH.map((langkah) => (
                    <li key={langkah.id}>
                      <a
                        href={`#${langkah.id}`}
                        className="group flex min-h-11 items-center gap-3 rounded-sm py-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="font-mono text-xs font-semibold tabular-nums text-gold-foreground">
                          {langkah.nomor}
                        </span>
                        <span className="min-w-0 flex-1 group-hover:underline group-hover:decoration-gold/60 group-hover:underline-offset-4">
                          {langkah.judul}
                        </span>
                        <ArrowRight
                          className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </a>
                    </li>
                  ))}
                </ol>
                <p className="mt-3 text-xs leading-5 text-muted-foreground">
                  Setoran baru aktif setelah admin mencocokkan mutasi bank.
                </p>
              </aside>
            </div>
          </div>
        </section>

        <section aria-labelledby="batas-penting-judul" className="border-b border-border">
          <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
            <div className="rounded-2xl border border-amber-300/70 bg-amber-50 px-4 py-4 sm:px-5">
              <div className="flex gap-3">
                <TriangleAlert
                  className="mt-0.5 size-4 shrink-0 text-amber-700"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <h2
                    id="batas-penting-judul"
                    className="text-sm font-semibold text-amber-950"
                  >
                    Baca dulu: ini bukan deposito perbankan
                  </h2>
                  <p className="mt-1.5 text-sm leading-6 text-amber-950">
                    Istilah deposito pendana di PINDAI adalah penempatan dana
                    berjangka, bukan simpanan yang dijamin LPS. Keuntungan tidak
                    dijanjikan, pokok dapat berkurang atau tidak kembali, dan
                    pokok terkunci sampai jatuh tempo. Baca pernyataan risiko
                    sebelum menyetujui.
                  </p>
                  <p className="mt-1.5 text-sm leading-6 text-amber-950">
                    <Link
                      to="/syarat-ketentuan"
                      className="font-semibold underline underline-offset-4 hover:text-amber-800 focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700"
                    >
                      Baca Syarat &amp; Ketentuan
                    </Link>{" "}
                    sebelum menempatkan dana.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="langkah-panduan-judul" className="border-b border-border">
          <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
            <div className="max-w-3xl">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gold-foreground">
                Langkah demi langkah
              </p>
              <h2
                id="langkah-panduan-judul"
                className="mt-2 font-judul text-3xl leading-tight text-foreground sm:text-4xl"
              >
                Ikuti urutannya, jangan langsung transfer.
              </h2>
              <p className="mt-3 text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                Setiap langkah memakai label yang tampil di layar. Jika ada yang
                belum bisa dipakai, selesaikan langkah sebelumnya atau hubungi
                tim sebelum mengirim dana.
              </p>
            </div>

            <ol className="mt-8 overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              <Langkah
                id="langkah-1"
                nomor="01"
                judul="Ajukan minat lewat formulir"
                ringkas="Tahap ini hanya membuka percakapan. Belum membuat akun dan belum memindahkan uang."
              >
                <ul className="space-y-2.5">
                  <Butir>
                    Buka halaman pendana, lalu isi nama lengkap, nomor WhatsApp,
                    rencana nominal, dan kota domisili. Rencana nominal di
                    formulir mulai dari {formatRupiah(100_000)} dan bisa diubah
                    setelah percakapan.
                  </Butir>
                  <Butir>
                    Sumber informasi dan catatan bersifat opsional. Centang
                    persetujuan agar tim boleh menghubungi Anda lewat WhatsApp,
                    lalu pilih <strong>Kirim minat</strong>.
                  </Butir>
                  <Butir>
                    Setelah berhasil, tim PINDAI menghubungi nomor yang Anda isi
                    pada jam kerja. Formulir ini tidak meminta KTP, rekening,
                    atau transfer.
                  </Butir>
                </ul>
                <div className="pt-1">
                  <Button asChild className="min-h-11">
                    <Link to="/pendana/daftar">
                      Buka formulir minat
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              </Langkah>

              <Langkah
                id="langkah-2"
                nomor="02"
                judul="Terima akun, lalu masuk ke ruang pendana"
                ringkas="Akun dibuat admin setelah data diverifikasi, bukan dibuat sendiri dari formulir minat."
              >
                <ul className="space-y-2.5">
                  <Butir>
                    Admin PINDAI memverifikasi data dan membuatkan akun dengan
                    email serta nomor WhatsApp Anda.
                  </Butir>
                  <Butir>
                    Setelah akun aktif, buka halaman masuk. Gunakan Google dengan
                    email yang terdaftar atau kode OTP WhatsApp ke nomor yang
                    terdaftar.
                  </Butir>
                  <Butir>
                    Setelah berhasil masuk, Anda diarahkan ke ruang pendana. Jika
                    akses belum aktif, hubungi tim lewat Chat layanan dan gunakan
                    data yang sudah didaftarkan.
                  </Butir>
                </ul>
                <div className="pt-1">
                  <Button asChild className="min-h-11">
                    <Link to="/auth?returnTo=%2Fpenyedia-dana">
                      Masuk ke ruang pendana
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              </Langkah>

              <Langkah
                id="langkah-3"
                nomor="03"
                judul="Baca dan setujui pernyataan risiko"
                ringkas="Persetujuan risiko dicatat atas nama akun Anda dan menjadi syarat sebelum tombol setoran dapat dipakai."
              >
                <ul className="space-y-2.5">
                  <Butir>
                    Di ruang pendana, baca peringatan di bagian atas dan buka
                    panel <strong>Risiko pendanaan</strong>. Panel ini memuat dua
                    belas poin, termasuk gagal bayar, keterlambatan, likuiditas,
                    dan status penjaminan.
                  </Butir>
                  <Butir>
                    Temukan bagian{" "}
                    <strong>Persetujuan risiko pendanaan</strong>, centang{" "}
                    <strong>
                      Saya sudah membaca dan menyetujui pernyataan risiko di atas.
                    </strong>
                    , lalu pilih <strong>Saya menyetujui</strong>.
                  </Butir>
                  <Butir>
                    Persetujuan disimpan di server atas nama akun, bukan di
                    peramban. Persetujuan ini bukan bukti transfer dan bukan
                    jaminan. Jika teks risiko diperbarui, Anda dapat diminta
                    menyetujui versi terbaru.
                  </Butir>
                </ul>
                <div className="pt-1">
                  <Button asChild className="min-h-11">
                    <Link to="/auth?returnTo=%2Fpenyedia-dana">
                      Masuk untuk menyetujui risiko
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              </Langkah>

              <Langkah
                id="langkah-4"
                nomor="04"
                judul="Pastikan jalur setoran dan rekening tujuan"
                ringkas="Hanya kirim dana setelah rekening tujuan resmi tampil di ruang pendana."
              >
                <ul className="space-y-2.5">
                  <Butir>
                    Buka tab Setoran, lalu bagian <strong>Setor dana</strong>. Pastikan di
                    situ tertulis <strong>Jalur manual aktif</strong> dan tampil
                    rekening tujuan: Atas nama, Bank, dan Nomor rekening.
                  </Butir>
                  <Butir>
                    Hanya transfer bank ke rekening yang tampil di bagian
                    tersebut. Jangan pernah mengirim dana ke rekening pribadi yang
                    tidak tampil di ruang pendana.
                  </Butir>
                  <Butir>
                    Jika tertulis{" "}
                    <strong>Jalur manual belum dibuka admin</strong> atau tombol
                    belum bisa dipakai, jangan transfer dulu. Hubungi tim lewat
                    Chat layanan untuk arahan.
                  </Butir>
                </ul>
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm leading-6 text-amber-950">
                  <span className="flex items-start gap-2">
                    <CircleAlert
                      className="mt-1 size-4 shrink-0 text-amber-700"
                      aria-hidden="true"
                    />
                    <span>
                      Jangan transfer sebelum akun aktif, pernyataan risiko
                      disetujui, dan jalur setoran manual terbuka.
                    </span>
                  </span>
                </div>
              </Langkah>

              <Langkah
                id="langkah-5"
                nomor="05"
                judul="Isi formulir Setor dana"
                ringkas="Di tab Setoran, klik Setor dana. Formulir terdiri dari dua langkah: nominal dan tenor, lalu transfer dan bukti."
              >
                <dl className="grid gap-3 sm:grid-cols-2">
                  <Medan label="Nominal setoran">
                    Minimal {formatRupiah(MIN_SETORAN)} dan maksimal{" "}
                    {formatRupiah(MAKS_SETORAN)} per setoran. Kirim tepat sebesar
                    nominal yang Anda isi.
                  </Medan>
                  <Medan label="Tenor deposito">
                    Pilih salah satu tenor yang tersedia di formulir:{" "}
                    {daftarAtau(TENOR_DEPOSITO)} bulan. Satu bulan dihitung 30
                    hari.
                  </Medan>
                  <Medan label="Cara cair imbal hasil">
                    <strong>Bulanan</strong>: imbal tiap siklus 30 hari, pokok
                    kembali di akhir tenor. <strong>Di akhir</strong>: pokok dan
                    seluruh imbal dibayar sekaligus saat jatuh tempo.
                  </Medan>
                  <Medan label="Metode">
                    Transfer bank ke rekening tujuan yang tampil di formulir.
                  </Medan>
                  <Medan label="Tanggal transfer">
                    Tanggal Anda mengirim dana. Tanggal tidak boleh melewati hari
                    ini.
                  </Medan>
                  <Medan label="Bukti transfer">
                    Unggah JPG, PNG, WebP, atau PDF maksimal 5 MB.
                  </Medan>
                </dl>
                <p>
                  Periksa ringkasan proyeksi yang tampil: tarif per siklus, imbal
                  per siklus, total imbal, dan jatuh tempo. Angka ini proyeksi,
                  bukan jaminan.
                </p>
                <p>
                  Nomor referensi transfer tidak perlu diisi. Setelah semua
                  terisi, pilih <strong>Kirim setoran</strong> dan simpan nomor
                  referensi berawalan DEP yang muncul di layar sukses.
                </p>
              </Langkah>

              <Langkah
                id="langkah-6"
                nomor="06"
                judul="Tunggu verifikasi, lalu cek posisinya"
                ringkas="Setoran belum masuk saldo sampai admin mencocokkan bukti dengan mutasi bank."
              >
                <p>
                  Setelah dikirim, setoran tampil dengan status{" "}
                  <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900">
                    Menunggu verifikasi
                  </span>
                  . Pada tahap ini uang belum masuk saldo dan deposito belum
                  berjalan.
                </p>
                <ul className="space-y-2.5">
                  <Butir>
                    Admin mencocokkan bukti dengan mutasi bank. Jika cocok, saldo
                    pendana dikreditkan dan status berubah menjadi{" "}
                    <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-900">
                      Terverifikasi
                    </span>
                    .
                  </Butir>
                  <Butir>
                    Setelah terverifikasi, buka panel{" "}
                    <strong>Deposito &amp; proyeksi imbal</strong> untuk melihat
                    pokok berjalan, hari alokasi, jatuh tempo, jadwal imbal, dan
                    angka yang sudah dibayar.
                  </Butir>
                  <Butir>
                    Jika status <strong>Ditolak</strong>, baca{" "}
                    <strong>Catatan admin</strong> pada riwayat setoran untuk
                    alasannya, lalu hubungi tim dengan nomor referensi. Jangan
                    mengirim ulang sebelum penyebabnya jelas.
                  </Butir>
                  <Butir>
                    Jika status belum berubah, hubungi tim dan sebutkan nomor
                    referensi DEP Anda.
                  </Butir>
                </ul>
              </Langkah>
            </ol>
          </div>
        </section>

        <section aria-labelledby="setelah-terverifikasi-judul" className="border-b border-border">
          <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-12">
            <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
              <div className="flex items-start gap-3">
                <ShieldCheck
                  className="mt-0.5 size-5 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <h2
                    id="setelah-terverifikasi-judul"
                    className="font-judul text-2xl leading-tight text-foreground sm:text-3xl"
                  >
                    Setelah setoran terverifikasi
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    Pokok terkunci sampai jatuh tempo. Hari alokasi ditetapkan
                    admin, dan jatuh tempo dihitung dari hari alokasi ditambah
                    tenor dikali 30 hari, bukan dari tanggal formulir dikirim.
                  </p>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    Imbal dibayar manual oleh admin. Angka proyeksi bukan
                    jaminan; keuntungan dan pokok dapat berkurang atau tidak
                    kembali. Setoran tambahan dihitung terpisah dengan tenor dan
                    tarif masing-masing. Penarikan saldo dompet diproses manual
                    oleh admin dan saldo terkunci selama masa deposito.
                  </p>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    Baca ulang panel <strong>Risiko pendanaan</strong> dan{" "}
                    <Link
                      to="/syarat-ketentuan"
                      className="font-medium text-primary underline underline-offset-4 focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Syarat &amp; Ketentuan
                    </Link>{" "}
                    sebelum menambah setoran.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="tanya-jawab-judul" className="border-b border-border bg-muted/25">
          <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
            <div className="max-w-3xl">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gold-foreground">
                Pertanyaan umum
              </p>
              <h2
                id="tanya-jawab-judul"
                className="mt-2 font-judul text-3xl leading-tight text-foreground sm:text-4xl"
              >
                Hal yang sering ditanyakan pendana baru.
              </h2>
            </div>
            <dl className="mt-7 grid gap-4 sm:grid-cols-2">
              {TANYA_JAWAB.map((item) => (
                <div
                  key={item.tanya}
                  className="rounded-xl border border-border bg-card p-4 shadow-sm"
                >
                  <dt className="text-sm font-semibold leading-6 text-foreground">
                    {item.tanya}
                  </dt>
                  <dd className="mt-1.5 text-sm leading-6 text-muted-foreground">
                    {item.jawab}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="mulai-panduan-judul" className="border-b border-border">
          <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-12">
            <div className="rounded-2xl border border-gold/55 bg-card p-5 shadow-[0_20px_45px_-32px_rgba(28,26,21,0.45)] ring-1 ring-gold/25 sm:p-6">
              <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gold-foreground">
                    Siap memulai?
                  </p>
                  <h2
                    id="mulai-panduan-judul"
                    className="mt-1.5 font-judul text-2xl leading-tight text-foreground sm:text-3xl"
                  >
                    Mulai dari formulir minat, bukan dari transfer.
                  </h2>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
                    Tim PINDAI akan memeriksa data, membuatkan akun, dan
                    menjelaskan langkah berikutnya. Jika ada yang belum jelas,
                    tanyakan sebelum mengirim dana.
                  </p>
                </div>
                <div className="flex flex-col gap-2 sm:min-w-56">
                  <Button asChild className="min-h-11">
                    <Link to="/pendana/daftar">
                      <UserPlus className="size-4" aria-hidden="true" />
                      Isi formulir minat
                    </Link>
                  </Button>
                  <Button
                    asChild
                    variant="outline"
                    className="min-h-11 border-border bg-card"
                  >
                    <Link to="/auth?returnTo=%2Fpenyedia-dana">
                      <Receipt className="size-4" aria-hidden="true" />
                      Masuk ke ruang pendana
                    </Link>
                  </Button>
                </div>
              </div>
              <div className="mt-5 border-t border-border pt-4">
                <a
                  href={urlChatCs(
                    "Saya membaca panduan pendana baru dan ingin bertanya sebelum mengirim setoran.",
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <MessageCircle className="size-4" aria-hidden="true" />
                  Chat layanan lewat WhatsApp
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>
      <InfoFooter />
    </div>
  );
}
