import { Coins, Wallet } from "lucide-react";

import { BilahDana } from "@/components/penyediaDana/bagian-folio";
import { FOLIO } from "@/components/penyediaDana/folio";
import { KOLOM_ANGKA, labelKolom } from "@/components/penyediaDana/kolom-pendana";
import type { RekapPendana } from "@/convex/penyediaDana";
import {
  PERSEN_PORSI_PENDANA,
  PERSEN_PORSI_PLATFORM,
} from "@/lib/kebijakanPinjaman";
import { formatRupiahAman } from "@/lib/money";
import { nilaiAngka, type KunciAngka } from "@/lib/tabelPendana";

function rupiah(nilai: number): string {
  return formatRupiahAman(nilai);
}

/** Satu baris label-angka di kaki panel. */
function Baris({ kunci, r }: { kunci: KunciAngka; r: RekapPendana }) {
  const kolom = KOLOM_ANGKA.find((k) => k.kunci === kunci);
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-slate-200 py-1.5 text-xs last:border-b-0">
      <dt className="text-slate-600">{labelKolom(kunci)}</dt>
      <dd className={`tabular-nums ${kolom?.kelas ?? ""}`}>{rupiah(nilaiAngka(r, kunci))}</dd>
    </div>
  );
}

/**
 * Portofolio pribadi satu pendana: satu-satunya bentuk rekap dana yang dibuka
 * untuk peran `dana`.
 *
 * Akun pendana tidak menerima baris pendana lain dari server, jadi tabel
 * perbandingan tidak punya apa-apa untuk dibandingkan di sini. Yang ditampilkan
 * adalah posisinya sendiri, dipisah menurut pertanyaan yang dibawanya: berapa
 * dana yang sedang bekerja, berapa hasilnya, dan berapa biaya layanan yang
 * dipotong serta transfer yang masih tertunda.
 *
 * Murni presentasional: angkanya datang dari baris rekap yang sudah dihitung
 * server (`daftarPengajuan`), bukan dari hitungan ulang di klien.
 */
export function PortofolioPendana({
  r,
  namaTampil,
}: {
  /** Baris rekap milik akun ini. Server hanya mengirim baris ini untuk peran `dana`. */
  r: RekapPendana;
  /** Penyamaran nama pemilik alokasi, sama seperti tabel lain di ruang ini. */
  namaTampil: (nama: string) => string;
  /** Tarif biaya lama; porsi platform kini tetap 13/60 dari marjin. */
  persenLayanan?: number;
}) {
  return (
    <div className={FOLIO.kertas}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600">
          Alokasi atas nama <span className="text-navy">{namaTampil(r.nama)}</span>
        </p>
        <p className="text-xs tabular-nums text-muted-foreground">
          {r.jumlahPinjaman} pinjaman · {r.jumlahAktif} berjalan ·{" "}
          {r.jumlahLunas} lunas
        </p>
      </div>

      {/*
       * Dua angka yang menentukan: pokok pinjaman yang bekerja dan hasilnya.
       * Istilah "Dana tersalurkan" tidak dipakai di permukaan pendana karena
       * setoran ber-tenor belum menjadi pinjaman peminjam; angka di sini
       * khusus pinjaman tunai yang sudah dialokasikan (berjalan + lunas).
       */}
      <div className="grid gap-3 px-4 py-3 sm:grid-cols-2">
        <div className={`${FOLIO.jalur} p-3`}>
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.1em] text-slate-600">
            <Wallet className="size-3.5 shrink-0 text-emerald-700" aria-hidden />
            Pokok pinjaman berjalan dan lunas
          </p>
          <p className="mt-1.5 text-lg font-bold tabular-nums leading-tight text-navy">
            {rupiah(r.totalDisalurkan)}
          </p>
          {/* Susunan angkanya, bukan angka kedua di sebelahnya: yang masih
              berjalan adalah bagian dari pokok pinjaman. */}
          <BilahDana
            tersalurkan={r.totalDisalurkan}
            berjalan={r.saldoBerjalan}
            nama="pinjaman"
          />
        </div>

        <div className={`${FOLIO.jalur} p-3`}>
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.1em] text-slate-600">
            <Coins className="size-3.5 shrink-0 text-emerald-700" aria-hidden />
            {labelKolom("total")}
          </p>
          <p className="mt-1.5 text-lg font-bold tabular-nums leading-tight text-emerald-800">
            {rupiah(r.keuntunganPendana)}
          </p>
          <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
            {labelKolom("dibukukan")} {rupiah(r.keuntunganPendanaLunas)} ·{" "}
            {labelKolom("perkiraan")} {rupiah(r.keuntunganPendanaBelumLunas)}
          </p>
        </div>
      </div>

      <dl className="border-t border-slate-200 px-4 py-2">
        <Baris kunci="dibukukan" r={r} />
        <Baris kunci="perkiraan" r={r} />
        <Baris kunci="admin" r={r} />
        <div className="flex items-baseline justify-between gap-3 pt-2 text-xs">
          <dt className="text-slate-600">Transfer keuntungan</dt>
          <dd className="text-right">
            {r.jumlahLunas === 0 ? (
              <span className="text-muted-foreground">belum ada pinjaman lunas</span>
            ) : r.transferBelumDicatat === 0 ? (
              <span className="font-medium text-emerald-800">
                semua tercatat ({r.transferTercatat} pinjaman lunas)
              </span>
            ) : (
              <span className="font-medium text-amber-900">
                {r.transferBelumDicatat} belum dicatat ({rupiah(r.keuntunganBelumDicatat)})
              </span>
            )}
          </dd>
        </div>
      </dl>

      {r.kredit !== undefined && r.kredit.jumlahAlokasi > 0 && (
        <div className="border-t border-slate-200 px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-xs font-semibold text-navy">
              Kredit barang · {r.kredit.jumlahAlokasi} alokasi
            </p>
            <p className="text-xs tabular-nums text-muted-foreground">
              {r.kredit.cicilanDibayar} dari {r.kredit.cicilanTotal} cicilan
            </p>
          </div>
          <dl className="mt-2 grid gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
            {[
              { label: "Pokok dialokasikan", nilai: rupiah(r.kredit.pokok) },
              {
                label: "Hak pendana (100% marjin)",
                nilai: rupiah(r.kredit.imbalPendana),
              },
              { label: "Marjin kontrak", nilai: rupiah(r.kredit.marginKontrak) },
              {
                label: "Porsi platform",
                nilai: rupiah(r.kredit.biayaPlatform),
              },
            ].map((angka) => (
              <div
                key={angka.label}
                className="flex items-baseline justify-between gap-3 border-b border-slate-200 pb-1 last:border-b-0"
              >
                <dt className="text-slate-600">{angka.label}</dt>
                <dd className="shrink-0 tabular-nums font-medium text-slate-900">
                  {angka.nilai}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            Marjin kredit seluruhnya menjadi hak pendana; platform memperoleh
            biaya admin 2% di muka + 2% tiap cicilan. Angka ini tidak
            dijumlahkan ke kolom pinjaman tunai 30 hari di atas.
          </p>
        </div>
      )}

      {r.gadai !== undefined && r.gadai.jumlah > 0 && (
        <div className="border-t border-slate-200 px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-xs font-semibold text-navy">
              Gadai · {r.gadai.jumlah} posisi
            </p>
            <p className="text-xs tabular-nums text-muted-foreground">
              sisa pokok {rupiah(r.gadai.sisaPokok)}
            </p>
          </div>
          <dl className="mt-2 grid gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
            {[
              { label: "Pokok ditanggung", nilai: rupiah(r.gadai.pokok) },
              { label: "Sisa pokok berjalan", nilai: rupiah(r.gadai.sisaPokok) },
              {
                label: "Sewa modal periode berikutnya",
                nilai: rupiah(r.gadai.sewaBerikut),
              },
              {
                label: `Hak pendana (${PERSEN_PORSI_PENDANA.toLocaleString("id-ID", { maximumFractionDigits: 2 })}%)`,
                nilai: rupiah(r.gadai.porsiPendanaBerikut),
              },
              {
                label: `Porsi platform (${PERSEN_PORSI_PLATFORM.toLocaleString("id-ID", { maximumFractionDigits: 2 })}%)`,
                nilai: rupiah(r.gadai.porsiPlatformBerikut),
              },
              {
                label: "Hak pendana tercatat",
                nilai: rupiah(r.gadai.porsiPendanaTercatat),
              },
              {
                label: "Porsi platform tercatat",
                nilai: rupiah(r.gadai.porsiPlatformTercatat),
              },
              {
                label: "Sudah ditandai transfer",
                nilai: rupiah(r.gadai.porsiPendanaTransfer),
              },
              {
                label: `Belum ditandai transfer (${r.gadai.jumlahTransferBelumDicatat})`,
                nilai: rupiah(r.gadai.porsiPendanaBelumTransfer),
              },
            ].map((angka) => (
              <div
                key={angka.label}
                className="flex items-baseline justify-between gap-3 border-b border-slate-200 pb-1 last:border-b-0"
              >
                <dt className="text-slate-600">{angka.label}</dt>
                <dd className="shrink-0 tabular-nums font-medium text-slate-900">
                  {angka.nilai}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            Sewa modal gadai dibagi 47 : 13 dari 60, sama seperti marjin pinjaman
            tunai. Angka "berikutnya" dihitung dari sisa pokok; pembayaran yang
            sudah dicatat memakai pembagian saat pembayaran itu masuk. Tanda
            transfer adalah catatan admin, bukan bukti mutasi bank. Transfer ke
            rekening pendana tetap dilakukan di luar aplikasi. Biaya layanan dan
            biaya admin berada di luar pembagian ini.
          </p>
        </div>
      )}

      <p className="border-t border-slate-200 px-4 py-3 text-xs leading-5 text-muted-foreground">
        Semua angka di ruang ini dihitung dari pinjaman dan gadai yang tercatat atas nama Anda;
        angka pendana lain tidak ditampilkan. {labelKolom("admin")} adalah porsi platform{" "}
        {PERSEN_PORSI_PLATFORM.toLocaleString("id-ID", { maximumFractionDigits: 2 })}% dari
        marjin pinjaman, bukan potongan atas pokok, dan cara hitungnya diuraikan di
        bagian aturan perhitungan. Hari alokasi dan proyeksi imbal deposito dibaca
        di panel Deposito &amp; proyeksi imbal, terpisah dari pinjaman di sini.
      </p>
    </div>
  );
}
