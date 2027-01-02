import type { ReactNode } from "react";

import { BagianLipat } from "@/components/penyediaDana/bagian-folio";
import { bagiKolom } from "@/components/penyediaDana/folio";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  MARJIN_KONVENSIONAL_PER_BULAN,
  MARJIN_SYARIAH_PER_BULAN,
  MIN_ALOKASI_PENEMPATAN,
  TARIF_PRIBADI_BERTINGKAT,
  TARIF_PRIBADI_CAIR_FULL,
  TENOR_PENEMPATAN,
} from "@/lib/aturanPenempatan";
import {
  TENOR_PENDANA_HARI,
  imbalPendana,
  totalPengembalianPendana,
} from "@/lib/imbalPendana";
import { formatRupiah } from "@/lib/money";

/**
 * Satu aturan: judul singkat + penjelasan yang boleh memuat beberapa paragraf.
 * Nomornya dipakai sebagai penanda urutan baca, bukan sebagai bagian judul.
 */
type Aturan = { nomor: number; judul: string; isi: ReactNode };

/**
 * Panel "Aturan perhitungan": satu tempat untuk semua cara angka di ruang ini
 * dihitung.
 *
 * Aturan tarif ada di `lib/aturanPenempatan.ts` (satu sumber kebenaran):
 * jenis penempatan (Pribadi/Konvensional/Syariah), tenor 1/3/6/9/12, tarif
 * Pinjaman Pribadi flat/bertingkat, dan marjin Konvensional/Syariah yang
 * dibagi 47:13.
 *
 * Murni presentasional, tanpa Convex, supaya bisa dirender langsung oleh uji
 * markup (`AturanPerhitungan.render.test.tsx`).
 */
export function AturanPerhitungan({
  bukaAwal = [],
  peran = "pengelola",
}: {
  bukaAwal?: readonly number[];
  peran?: "pendana" | "pengelola";
}) {
  // Contoh memakai jalur uang yang sama dengan perhitungan sebenarnya, supaya
  // angka yang dibaca pendana tidak berbeda dari angkanya di tabel.
  const contohPokok = 1_000_000;
  const contohImbal = imbalPendana(contohPokok);
  const contohPorsiPendana = Math.floor((contohImbal * 47) / 60);
  const contohTotal = totalPengembalianPendana(contohPokok);
  const daftarTenor = `${TENOR_PENEMPATAN.slice(0, -1).join(", ")}, dan ${
    TENOR_PENEMPATAN[TENOR_PENEMPATAN.length - 1]
  }`;
  const tarifKonvensional = TENOR_PENEMPATAN.map(
    (t) => `${t} bln ${MARJIN_KONVENSIONAL_PER_BULAN[t].toFixed(2).replace(".", ",")}%`,
  ).join("; ");
  const tarifPribadiBertingkat = TENOR_PENEMPATAN.map(
    (t) => `${t} bln ${TARIF_PRIBADI_BERTINGKAT[t].toFixed(1).replace(".", ",")}%`,
  ).join("; ");

  const aturan: readonly Aturan[] = [
    {
      nomor: 1,
      judul: "Porsi pendana 78,33% dari marjin",
      isi: (
        <>
          <p>
            Setiap pinjaman yang Anda danai punya marjin (Imbal Hasil yang
            dibayar peminjam). Marjin itu dibagi{" "}
            <strong>47 : 13 dari 60</strong>: <strong>78,33%</strong> untuk
            pendana dan <strong>21,67%</strong> untuk platform.
          </p>
          <p className="mt-2">
            Pada <strong>Pinjaman Pribadi</strong>, acuan marjinnya{" "}
            <strong>30% flat per siklus 30 hari</strong>. Pada{" "}
            <strong>Pinjaman Konvensional</strong>, marjin pinjaman mengikuti
            bank/Kredivo <strong>1,50-2,50% per bulan</strong> menurut tenor.
            Pada <strong>Pinjaman Syariah</strong>, marjin{" "}
            <strong>1,60% per bulan</strong>. Semua dibagi 47 : 13.
          </p>
          <p className="mt-2">
            Contoh: pendanaan {formatRupiah(contohPokok)} dengan marjin 30%
            menghasilkan marjin <strong>{formatRupiah(contohImbal)}</strong>,
            porsi Anda <strong>{formatRupiah(contohPorsiPendana)}</strong>, dan
            total uang kembali{" "}
            {formatRupiah(contohPokok + contohPorsiPendana)}. Hak bruto sebelum
            pembagian {formatRupiah(contohTotal)}.
          </p>
          <p className="mt-2">
            Angkanya <strong>tidak berubah</strong> saat nasabah memperpanjang
            tenor, mengubah bunga, atau mencicil pokok. Hak pendana dicatat dari
            pokok pendanaan dan disimpan di catatan internal PINDAI yang
            terpisah dari kontrak nasabah.
          </p>
          <p className="mt-2">
            Karena modelnya <strong>satu pinjaman = satu pendana</strong>,
            seluruh Imbal Hasil satu pinjaman hanya menjadi milik satu pendana.
            Konsentrasinya juga di situ: seluruh pokok pada satu pinjaman
            tertahan pada satu peminjam.
          </p>
        </>
      ),
    },
    {
      nomor: 2,
      judul: "Porsi platform (21,67%)",
      isi: (
        <>
          <p>
            Porsi platform adalah <strong>21,67%</strong> dari{" "}
            <strong>marjin pinjaman</strong>, bukan potongan atas pokok. Pada
            marjin 30%, porsi platform setara 6,5% dari pokok, sehingga pokok
            kembali utuh dan keuntungan bersih Anda adalah 78,33% dari marjin.
            Angka ini mengikuti porsi tetap 47 : 13 dan tidak dibaca dari
            pengaturan biaya mana pun. Biaya layanan dan biaya admin adalah pos
            terpisah di luar pembagian ini.
          </p>
          <p className="mt-2">Porsi platform itulah yang dipakai untuk:</p>
          <ul className="mt-1.5 space-y-1.5">
            <li className="flex gap-2">
              <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-primary" />
              <span>Server &amp; operasional PINDAI: biaya sistem, penyimpanan berkas, dan pemantauan lokasi.</span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-primary" />
              <span>
                Collect / penagihan lapangan untuk pinjaman yang lewat jatuh
                tempo, supaya Imbal Hasil tetap terkejar.
              </span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-primary" />
              <span>
                Penanganan pinjaman bermasalah: pendampingan dan penyelesaian
                pinjaman yang tidak lancar, termasuk biaya hukum bila
                diperlukan.
              </span>
            </li>
          </ul>
          <p className="mt-2">
            Porsi platform <strong>bukan jaminan</strong>. Dana pendanaan tidak
            dijamin oleh LPS maupun pihak lain, kecuali ada perjanjian tertulis
            yang menyatakannya, rinciannya ada di bagian “Risiko pendanaan”.
          </p>
        </>
      ),
    },
    {
      nomor: 3,
      judul: "Jenis penempatan dan tarif imbal",
      isi: (
        <>
          <p>
            Pendana memilih jenis penempatan. Tenor yang tersedia untuk semua
            jenis: <strong>{daftarTenor} bulan</strong>; tenor 8 bulan hanya
            berlaku untuk kontrak lama.
          </p>
          <p className="mt-2">
            <strong>Pinjaman Pribadi.</strong> Bila pokok dan seluruh imbal cair
            penuh di akhir tenor, tarifnya flat{" "}
            <strong>{TARIF_PRIBADI_CAIR_FULL.toFixed(1).replace(".", ",")}%</strong>{" "}
            per siklus 30 hari untuk semua tenor. Bila imbal diambil tiap 30
            hari, tarifnya bertingkat: {tarifPribadiBertingkat}.
          </p>
          <p className="mt-2">
            <strong>Pinjaman Konvensional</strong> (bulanan, gadai, kredit
            barang). Marjin pinjaman per bulan: {tarifKonvensional}. Marjin itu
            dibagi 47 : 13, sehingga imbal pendana sekitar 1,17% sampai 1,96%
            per bulan.
          </p>
          <p className="mt-2">
            <strong>Pinjaman Syariah</strong> (murabahah/rahn). Marjin{" "}
            {MARJIN_SYARIAH_PER_BULAN[1].toFixed(2).replace(".", ",")}% per
            bulan, dibagi 47 : 13, sehingga imbal pendana sekitar 1,25% per
            bulan. Qardh 0% tanpa imbal. Keterlambatan dikenai ta&apos;zir 1%
            per hari untuk 7 hari pertama dan 2% per hari untuk hari ke-8
            sampai ke-21, dibatasi 100% pokok, dan seluruhnya disumbangkan ke
            dana sosial. Ta&apos;zir bukan pendapatan pendana maupun platform.
          </p>
          <p className="mt-2">
            <strong>Yang berubah hanya imbal pendana.</strong> Tarif pinjaman
            peminjam tidak diubah oleh aturan penempatan ini.
          </p>
        </>
      ),
    },
    {
      nomor: 4,
      judul: "Dibukukan (lunas) vs Perkiraan (belum lunas)",
      isi: (
        <>
          <p>
            <strong>Dibukukan (lunas)</strong> berarti pinjamannya sudah lunas di
            catatan internal PINDAI, sehingga keuntungan pendana atas pinjaman
            itu sudah final dan menjadi haknya.
          </p>
          <p className="mt-2">
            <strong>Perkiraan (belum lunas)</strong> berarti hitungan atas
            pinjaman yang masih berjalan. Angka itu belum menjadi uang pendana:
            baru terwujud kalau pinjamannya lunas, dan bisa berkurang atau
            hilang kalau peminjam gagal bayar.
          </p>
          <p className="mt-2">
            <strong>Total keuntungan</strong> adalah jumlah keduanya. Kolom ini
            ditampilkan apa adanya, tetapi jangan dibaca sebagai uang yang sudah
            masuk sebelum bagian dibukukannya terpisah seperti di tabel.
          </p>
        </>
      ),
    },
    {
      nomor: 5,
      judul:
        peran === "pendana"
          ? "Uang masuk dari pendana dan proyeksi imbal"
          : "Dana tersalurkan dan masih berjalan",
      isi: peran === "pendana" ? (
        <>
          <p>
            <strong>Uang masuk dari pendana</strong> adalah semua setoran yang
            sudah terverifikasi admin dan masuk ke dompet Anda, termasuk setoran
            lama tanpa tenor. Angka ini mencatat uang yang sudah benar-benar
            masuk, bukan pokok yang sedang terkunci di deposito.
          </p>
          <p className="mt-2">
            <strong>Setoran boleh dipecah</strong> menjadi beberapa alokasi
            dengan jenis dan tenor berbeda, minimal{" "}
            {formatRupiah(MIN_ALOKASI_PENEMPATAN)} per alokasi. Setiap alokasi
            punya nomor kontrak sendiri yang muncul di riwayat setelah setoran
            dikirim. Admin mencocokkan satu mutasi bank dengan total setoran,
            lalu seluruh alokasi dikreditkan sekaligus.
          </p>
          <p className="mt-2">
            <strong>Hari alokasi</strong> adalah tanggal setoran mulai berjalan
            dan diatur admin. <strong>Jatuh tempo</strong> dihitung dari hari
            alokasi ditambah tenor × 30 hari, bukan dari tanggal transfer atau
            saat formulir dikirim.
          </p>
          <p className="mt-2">
            <strong>Deposito berjalan</strong> adalah pokok yang terkunci sampai
            jatuh tempo. Proyeksi imbal memakai tarif dan jenis yang tersimpan
            saat setoran dan dihitung dengan mesin yang sama dengan pembayaran
            imbal.
          </p>
          <p className="mt-2">
            <strong>Proyeksi imbal pinjaman</strong> adalah imbal atas pinjaman
            yang masih berjalan, terpisah dari nisbah syariah. Semua proyeksi
            imbal adalah perkiraan, bukan jaminan.
          </p>
        </>
      ) : (
        <>
          <p>
            <strong>Dana tersalurkan</strong> adalah pokok yang sudah cair ke
            peminjam: pinjaman berjalan ditambah pinjaman yang sudah lunas.
            Angka ini catatan penyaluran, bukan laba.
          </p>
          <p className="mt-2">
            <strong>Masih berjalan</strong> adalah bagian dari pokok itu yang
            belum kembali, yaitu pokok pada pinjaman yang masih berjalan. Dana
            ini bisa terlambat kembali atau tidak kembali sama sekali.
          </p>
          <p className="mt-2">
            <strong>Deposito berjangka</strong> (setoran ber-tenor) dihitung
            terpisah dan tidak masuk angka Dana tersalurkan: pokoknya terkunci
            sampai jatuh tempo. Proyeksi imbal deposito memakai tarif &amp; jenis
            yang tersimpan saat setoran, ditampilkan sebagai perkiraan, dan
            bukan jaminan.
          </p>
        </>
      ),
    },
    {
      nomor: 6,
      judul: "Tenor penempatan 1/3/6/9/12",
      isi: (
        <>
          <p>
            Tenor penempatan yang tersedia <strong>{daftarTenor} bulan</strong>{" "}
            untuk semua jenis. Jatuh tempo = hari alokasi + tenor × 30 hari.
            Tenor 8 bulan hanya dibaca untuk kontrak lama yang sudah berjalan.
          </p>
          <p className="mt-2">
            Penempatan disalurkan ke pinjaman dengan jenis yang sesuai. Untuk
            pinjaman harian, siklus pendana tetap 30 hari; untuk pinjaman
            bulanan, kredit barang, dan akad syariah, admin menyalurkan ke
              pinjaman dengan tenor yang sesuai pilihan Anda.
          </p>
          <p className="mt-2">
            Untuk Pinjaman Konvensional dan Syariah tersedia mode{" "}
            <strong>Ikuti tenor pinjaman</strong>: tenor dan tarif mengikuti
            pinjaman yang disalurkan admin ke jenis yang sama, dan jadwal imbal
            dimulai saat penyaluran dicatat. Sebelum disalurkan, pokok tetap
            terkunci dan belum ada imbal. Setiap alokasi memiliki nomor kontrak
            sendiri dan dapat diunduh sebagai PDF.
          </p>
          <p className="mt-2">
            Jatuh tempo pinjaman nasabah dipantau sistem untuk penagihan, tetapi
            tidak mengubah nominal, status, maupun tanggal siklus hak pendana di
            halaman ini.
          </p>
        </>
      ),
    },
    {
      nomor: 7,
      judul: "Waktu pencairan siklus",
      isi: (
        <>
          <p>
            Bila peminjam membayar <strong>tepat waktu</strong>, pokok dan Imbal
            Hasil cair saat <strong>jatuh tempo siklus 30 hari</strong>. Bila
            peminjam <strong>telat</strong>, pembayaran baru cair{" "}
            <strong>{14} hari setelah jatuh tempo</strong>. Kekurangan ditutup
            dari akun cadangan platform, lalu pemulihan berikutnya masuk kembali
            ke akun cadangan itu.
          </p>
          <p className="mt-2">
            Akun cadangan platform di sini{" "}
            <strong>
              bukan jaminan LPS, bukan jaminan pihak ketiga, dan bukan janji
              bahwa pokok selalu kembali
            </strong>
            . Bila pemulihan gagal, kerugian tetap dapat terjadi. Catatan
            transfer adalah catatan internal PINDAI, bukan bukti mutasi bank dan
            bukan tanda terima.
          </p>
        </>
      ),
    },
    {
      nomor: 8,
      judul: "Cara membaca kolom dan baris total",
      isi: (
        <>
          <p>
            Semua kolom rekap dihitung dari pinjaman yang tercatat pada alokasi
            yang barisnya ditampilkan, dan baris total menjumlahkan baris yang
            sedang tampil. Karena itu penjumlahannya bisa Anda periksa sendiri
            dari baris di atasnya.
          </p>
          <p className="mt-2">
            Akun pendana hanya melihat alokasi atas namanya sendiri, dan
            daftarnya dibatasi jumlah baris terbaru yang dimuat halaman ini. Jadi
            angka di sini adalah ringkasan atas catatan yang benar-benar tampil
            untuk Anda, bukan klaim total sepanjang masa.
          </p>
        </>
      ),
    },
  ];

  return (
    <BagianLipat
      id="aturan-perhitungan"
      nomor={5}
      judul="Aturan perhitungan"
      ringkas={`siklus ${TENOR_PENDANA_HARI} hari · porsi pendana 78,33% · porsi platform 21,67%`}
      bukaAwal={bukaAwal.length > 0}
      className="mt-3"
    >
      <p className="mt-1 max-w-3xl text-xs leading-5 text-muted-foreground">
        Cara semua angka di halaman ini dihitung: dari pokok pendanaan sampai
        baris total tabel pendana. Buka aturan yang ingin Anda periksa.
      </p>

      <div className="mt-1 grid items-start gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
        {bagiKolom(aturan, 3).map((bagian) => (
          <Accordion
            key={bagian[0]?.nomor ?? 0}
            type="multiple"
            /* Hanya aturan di kolom ini yang dibuka, supaya `bukaAwal` tetap
               membuka aturan yang benar. */
            defaultValue={bagian
              .filter((a) => bukaAwal.includes(a.nomor))
              .map((a) => `aturan-${a.nomor}`)}
          >
            {bagian.map((a) => (
              <AccordionItem
                key={a.nomor}
                value={`aturan-${a.nomor}`}
                className="border-slate-100"
              >
                {/* min-h-11 menjaga sasaran sentuh 44px walau py-2 dikecilkan. */}
                <AccordionTrigger className="min-h-11 items-center gap-3 py-2 text-sm font-medium text-navy hover:no-underline">
                  <span className="flex min-w-0 items-baseline gap-2 text-left">
                    <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                      {a.nomor}.
                    </span>
                    <span className="min-w-0">{a.judul}</span>
                  </span>
                </AccordionTrigger>
                <AccordionContent className="text-xs leading-6 text-slate-700">
                  {a.isi}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        ))}
      </div>
    </BagianLipat>
  );
}
