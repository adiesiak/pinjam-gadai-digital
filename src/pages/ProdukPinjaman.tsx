/**
 * Halaman produk publik: pembiayaan KONVENSIONAL dan SYARIAH.
 *
 * Satu berkas untuk dua rute karena keduanya berbagi kerangka (header, footer,
 * penafian, kalkulator) dan hanya berbeda isi serta aturan angkanya. Seluruh
 * angka dihitung mesin yang sama dengan formulir dan server: `lib/loan.ts`,
 * `lib/bulanan.ts`, dan `lib/syariah/*`. Tidak ada tarif yang ditulis ulang di
 * JSX, sehingga halaman ini tidak bisa menjanjikan angka yang berbeda dari
 * kontrak.
 *
 * Produk syariah sudah bisa diajukan dari dashboard untuk kedua akad. Halaman
 * ini menjelaskan skema dan angkanya lebih dulu; angka final tetap ditetapkan
 * petugas saat keputusan, bukan dijanjikan oleh kalkulator.
 */
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Calculator,
  Check,
  HandCoins,
  Info,
  Package,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { useQuery } from "convex/react";

import { PemilihTanggalJatuhTempo } from "@/components/PemilihTanggalJatuhTempo";
import { Button } from "@/components/ui/button";
import { VaultLogo } from "@/components/VaultLogo";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/hooks/use-auth";
import { KartuPromoBunga } from "@/components/promo/PromoBungaAktif";
import { FaqLayanan } from "@/components/informasi/FaqLayanan";
import { FORM_HREF, InfoFooter } from "@/components/informasi/InfoShell";
import { usePromoBungaAktif } from "@/hooks/use-promo-bunga";
import {
  hitungSimulasiBulanan,
  persenBungaPerBulan,
  TARIF_BULANAN_DEFAULT,
  type TarifBulanan,
} from "@/lib/bulanan";
import { bagiHasilPinjaman } from "@/lib/bagiHasil";
import {
  PERSEN_PORSI_PENDANA,
  PERSEN_PORSI_PLATFORM,
  PORSI_MARGIN,
} from "@/lib/kebijakanPinjaman";
import {
  LOAN_LIMITS,
  TENOR_OPTIONS,
  persenBungaHarian,
  quoteLoanBunga,
  tarifBiayaAman,
  tenorHarianEfektif,
  type TarifBiaya,
  TENOR_HARIAN_MAKS,
} from "@/lib/loan";
import { formatRupiahAman, kelompokkanDigit, percentOf } from "@/lib/money";
import { persenTeks, rincianPotonganDiMuka } from "@/lib/tarifBiayaTeks";
import {
  bungaSetelahPromo,
  pilihPromoBunga,
  type PromoBungaRingkas,
} from "@/lib/promoBunga";
import { bagiHasilMurabahah, hargaJualMurabahah } from "@/lib/syariah/murabahah";
import { MARGIN_MURABAHAH_BAWAAN } from "@/lib/syariah/pengajuan";
import { bagiHasilRahn } from "@/lib/syariah/rahn";
import {
  kalimatVoucherSyariah,
  rincianVoucherSyariah,
} from "@/lib/syariah/voucher";

type JenisProduk = "konvensional" | "syariah";

const TENOR_BULANAN = [1, 3, 6] as const;
const TENOR_RAHN = [30, 60, 90] as const;

/**
 * Waktu muat halaman dipakai untuk memilih promo yang berlaku. Dibaca sekali
 * di luar render supaya render tetap murni dan tabel/kalkulator memakai
 * patokan waktu yang sama.
 */
const WAKTU_MUAT_HALAMAN = Date.now();

/** Tier contoh untuk tabel tarif; dipakai juga oleh ringkasan di hero. */
const TIER_HARIAN = [
  { label: "Rp100.000 sampai Rp499.999", pokok: 300_000 },
  { label: "Rp500.000 sampai Rp999.999", pokok: 700_000 },
  { label: "Rp1.000.000 sampai Rp10.000.000", pokok: 1_000_000 },
] as const;

const BUNGA_HARIAN = TIER_HARIAN.flatMap(({ pokok }) =>
  TENOR_OPTIONS.map((tenor) => persenBungaHarian(pokok, tenor) ?? 0),
).filter((nilai) => nilai > 0);
const BUNGA_HARIAN_MIN = Math.min(...BUNGA_HARIAN);
const BUNGA_HARIAN_MAX = Math.max(...BUNGA_HARIAN);

/** Contoh kebijakan di halaman ini dihitung mesin yang sama dengan akad. */
const CONTOH_BUNGA = persenBungaHarian(1_000_000, 28) ?? 0;
const CONTOH_BAGI_HASIL = bagiHasilPinjaman(1_000_000, CONTOH_BUNGA);

function rupiah(nilai: number): string {
  return formatRupiahAman(nilai);
}

function persen(nilai: number): string {
  return `${nilai.toLocaleString("id-ID")}%`;
}

/** Baca nominal dari kolom berkelompok; nol bila belum ada angka. */
function bacaNominal(teks: string): number {
  const digit = teks.replace(/\D/g, "");
  if (digit === "") return 0;
  const angka = Number(digit);
  return Number.isSafeInteger(angka) ? angka : 0;
}

function BarisAngka({
  label,
  nilai,
  tebal = false,
}: {
  label: string;
  nilai: string;
  tebal?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-slate-200 py-2 text-sm last:border-b-0">
      {/* Label boleh turun baris; angka tidak, supaya nominal panjang tetap
          utuh di kolom sempit alih-alih terpotong atau bertumpuk. */}
      <dt className="min-w-0 text-slate-600">{label}</dt>
      <dd
        className={`shrink-0 whitespace-nowrap text-right tabular-nums ${tebal ? "font-semibold text-navy" : "text-slate-800"}`}
      >
        {nilai}
      </dd>
    </div>
  );
}

/** Tiga tier tarif harian, dari matriks mesin harga yang sama dengan server. */
function TabelTarifHarian({ promos }: { promos: readonly PromoBungaRingkas[] }) {
  // Promo bunga menggantikan tarif sel: tabel ini menampilkan angka yang
  // benar-benar akan dipakai, bukan tarif normal yang sudah tidak berlaku.
  const adaPromo = promos.length > 0;
  return (
    <div className="mt-4">
      <div
        className="overflow-x-auto rounded-xl border border-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        role="region"
        aria-label="Tabel tarif harian"
        tabIndex={0}
      >
        <table className="w-full min-w-[32rem] border-collapse text-sm">
          <caption className="sr-only">
            Tarif bunga harian menurut tier pokok dan tenor pinjaman
          </caption>
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80">
              <th
                scope="col"
                className="px-3 py-2.5 text-left text-xs font-semibold text-slate-500"
              >
                Pokok
              </th>
              {TENOR_OPTIONS.map((tenor) => (
                <th
                  key={tenor}
                  scope="col"
                  className="whitespace-nowrap px-3 py-2.5 text-right text-xs font-semibold tabular-nums text-slate-500"
                >
                  {tenor} hari
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {TIER_HARIAN.map((baris) => (
              <tr key={baris.label}>
                <th
                  scope="row"
                  className="px-3 py-3 text-left text-sm font-medium text-slate-800"
                >
                  {baris.label}
                </th>
                {TENOR_OPTIONS.map((tenor) => {
                  const normal = persenBungaHarian(baris.pokok, tenor) ?? 0;
                  const promo = pilihPromoBunga(promos, {
                    tenor,
                    sekarang: WAKTU_MUAT_HALAMAN,
                    persenNormal: normal,
                  });
                  return (
                    <td
                      key={tenor}
                      className="whitespace-nowrap px-3 py-3 text-right align-top tabular-nums text-slate-700"
                    >
                      <span
                        className={
                          promo === null || promo.jenis === "bebas_admin"
                            ? "font-semibold"
                            : "font-semibold text-emerald-700"
                        }
                      >
                        {persen(bungaSetelahPromo(normal, promo))}
                      </span>
                      {promo !== null && (
                        <span className="block text-xs font-medium text-emerald-700">
                          {promo.jenis === "bebas_admin"
                            ? "bebas admin"
                            : "promo"}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs leading-5 text-slate-500 sm:hidden">
        Geser tabel ke samping untuk melihat semua tenor.
      </p>
      <p className="mt-2 text-xs leading-5 text-slate-500">
        Kolom 7/14/21/28 hari adalah acuan tarif. Tanggal 7–50 hari memakai
        acuan terdekat; hari ke-29 ke atas memakai tarif perpanjangan.
      </p>
      {adaPromo && (
        <p className="mt-2 text-xs leading-5 text-slate-700">
          Nilai berlabel “promo” memakai bunga promo yang sedang berjalan;
          nilai tanpa label memakai tarif normal. Label “bebas admin” berarti
          biaya admin di muka Rp0, bukan bunga 0%.
        </p>
      )}
    </div>
  );
}

function TabelTarifBulanan({ tarif }: { tarif: TarifBulanan }) {
  return (
    <div className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
      {TENOR_BULANAN.map((tenor) => (
        <div
          key={tenor}
          className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-sm"
        >
          <p className="font-medium text-slate-800">{tenor} bulan</p>
          <p className="text-xs text-slate-600">
            Bunga flat{" "}
            <strong className="font-semibold tabular-nums text-navy">
              {persen(persenBungaPerBulan(tenor, tarif))}
            </strong>{" "}
            per bulan, biaya admin cicilan{" "}
            <strong className="font-semibold tabular-nums text-navy">
              {persen(tarif.persenBiayaAdminCicilanBulanan)}
            </strong>{" "}
            per bulan
          </p>
        </div>
      ))}
    </div>
  );
}

function KalkulatorKonvensional({
  tarifBiaya,
  tarifBulanan,
  promos,
}: {
  tarifBiaya: TarifBiaya;
  tarifBulanan: TarifBulanan;
  promos: readonly PromoBungaRingkas[];
}) {
  const [skema, setSkema] = useState<"harian" | "bulanan">("harian");
  const [nominalTeks, setNominalTeks] = useState("1.000.000");
  const [tenorHari, setTenorHari] = useState(28);
  const [tenorBulan, setTenorBulan] = useState<(typeof TENOR_BULANAN)[number]>(3);
  const [ekspres, setEkspres] = useState(false);

  const nominal = bacaNominal(nominalTeks);
  const dalamBatas =
    nominal >= LOAN_LIMITS.minPokok && nominal <= LOAN_LIMITS.maxPokokPlafon;
  // Tenor untuk pemilih tanggal dihitung di luar blok hasil agar tanggal yang
  // tampil tetap sama saat nominal berada tepat di batas.
  const tenorTampil = tenorHarianEfektif(nominal, tenorHari);

  let isi: React.ReactNode = null;
  if (dalamBatas) {
    if (skema === "harian") {
      const tenor = tenorHarianEfektif(nominal, tenorHari);
      const normal = persenBungaHarian(nominal, tenor) ?? 0;
      const promo = pilihPromoBunga(promos, {
        tenor,
        sekarang: WAKTU_MUAT_HALAMAN,
        persenNormal: normal,
      });
        const bunga = bungaSetelahPromo(normal, promo);
        const diskonAdminPromo =
          promo?.jenis === "bebas_admin"
            ? percentOf(nominal, tarifBiaya.adminPersen)
            : 0;
        const q = quoteLoanBunga(nominal, bunga, {
          ekspres,
          tarif: tarifBiaya,
          ...(diskonAdminPromo > 0 ? { diskonAdmin: diskonAdminPromo } : {}),
        });
        isi = (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5">
                <p className="text-xs font-medium text-emerald-800">
                  Dana diterima
                </p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-emerald-900">
                  {rupiah(q.danaBersihDitransfer)}
                </p>
                <p className="mt-0.5 text-xs leading-4 text-emerald-900/80">
                  Pokok {rupiah(q.pokok)} dipotong biaya di muka{" "}
                  {rupiah(q.totalPotonganDiMuka)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                <p className="text-xs font-medium text-slate-600">
                  Total kembali
                </p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-navy">
                  {rupiah(q.totalKewajibanPelunasan)}
                </p>
                <p className="mt-0.5 text-xs leading-4 text-slate-600">
                  {rupiah(q.pokok)} pokok + {rupiah(q.bunga)} bunga ({persen(bunga)}{" "}
                  untuk {tenor} hari
                  {promo === null ? "" : `; promo dari ${persen(normal)}`})
                </p>
              </div>
            </div>
            <dl className="mt-3">
              <BarisAngka label="Biaya admin" nilai={rupiah(q.biayaAdmin)} />
              {promo?.jenis === "bebas_admin" && q.diskonAdmin > 0 && (
                <BarisAngka
                  label="Potongan promo bebas admin"
                  nilai={`-${rupiah(q.diskonAdmin)}`}
                />
              )}
              <BarisAngka
                label="Biaya asuransi"
                nilai={rupiah(q.biayaAsuransi)}
              />
              <BarisAngka
                label="Biaya cair ekspres"
                nilai={rupiah(q.biayaExpress)}
              />
              <BarisAngka
                label="Bunga"
                nilai={rupiah(q.bunga)}
                tebal
              />
            </dl>
          </>
        );
      } else {
        const q = hitungSimulasiBulanan(nominal, tenorBulan, {
          tarif: tarifBulanan,
        });
        isi = (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5">
                <p className="text-xs font-medium text-emerald-800">
                  Dana diterima
                </p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-emerald-900">
                  {rupiah(q.danaDiterima)}
                </p>
                <p className="mt-0.5 text-xs leading-4 text-emerald-900/80">
                  Pokok {rupiah(nominal)} dipotong biaya layanan{" "}
                  {rupiah(q.potonganDiMuka)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                <p className="text-xs font-medium text-slate-600">
                  Cicilan per bulan
                </p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-navy">
                  {rupiah(q.cicilanPerBulan)}
                </p>
                <p className="mt-0.5 text-xs leading-4 text-slate-600">
                  {tenorBulan} kali bayar, termasuk biaya admin cicilan{" "}
                  {persen(tarifBulanan.persenBiayaAdminCicilanBulanan)}
                </p>
              </div>
            </div>
            <dl className="mt-3">
              <BarisAngka
                label={`Bunga ${tenorBulan} bulan`}
                nilai={rupiah(q.bungaTotal)}
              />
              <BarisAngka
                label="Biaya admin cicilan"
                nilai={rupiah(q.biayaAdminCicilanTotal)}
              />
              <BarisAngka
                label="Total dibayar"
                nilai={rupiah(
                  q.totalPengembalian + q.biayaAdminCicilanTotal,
                )}
                tebal
              />
            </dl>
          </>
        );
    }
  }

  return (
    <section
      aria-labelledby="judul-kalkulator"
      className="rounded-kartu border border-border bg-white p-4 shadow-kartu sm:p-6"
    >
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
        <Calculator className="size-3.5" aria-hidden /> Kalkulator
      </p>
      <h2
        id="judul-kalkulator"
        className="mt-2 text-xl font-semibold tracking-tight text-navy"
      >
        Hitung sebelum mengajukan
      </h2>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
        Angka di bawah memakai mesin yang sama dengan formulir pengajuan. Hasil
        akhir tetap ditentukan setelah petugas memeriksa pengajuan.
      </p>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Skema">
        {(
          [
            { id: "harian", label: "Harian (7–50 hari)" },
            { id: "bulanan", label: "Cicilan bulanan" },
          ] as const
        ).map((pilihan) => (
          <button
            key={pilihan.id}
            type="button"
            aria-pressed={skema === pilihan.id}
            onClick={() => setSkema(pilihan.id)}
            className={`min-h-11 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              skema === pilihan.id
                ? "border-emerald-700/50 bg-emerald-50 text-emerald-900"
                : "border-border bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {pilihan.label}
          </button>
        ))}
      </div>

      {/* Kalkulator ini hidup di kolom samping 26rem. Jangan memaksakan dua
          kolom internal di sini: kolom hasil akan menyusut sampai label dan
          nominal bertumpuk. Susun input lalu hasil secara vertikal. */}
      <div className="mt-4 grid gap-4">
        <div>
          <label
            htmlFor="produk-nominal"
            className="text-xs font-medium text-slate-700"
          >
            Jumlah pinjaman
          </label>
          <div className="mt-1 flex min-h-11 items-center rounded-xl border border-slate-300 bg-white focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20">
            <span className="pl-3 text-sm text-slate-500" aria-hidden>
              Rp
            </span>
            <input
              id="produk-nominal"
              inputMode="numeric"
              autoComplete="off"
              value={nominalTeks}
              onChange={(event) =>
                setNominalTeks(kelompokkanDigit(event.target.value))
              }
              className="min-w-0 flex-1 bg-transparent px-2 py-2.5 text-base font-semibold tabular-nums text-navy outline-none"
            />
          </div>
          <p className="mt-1.5 text-xs leading-4 text-slate-500">
            {rupiah(LOAN_LIMITS.minPokok)} sampai{" "}
            {rupiah(LOAN_LIMITS.maxPokokPlafon)}. Batas per akun mengikuti
            plafon yang tersedia.
          </p>

          {skema === "harian" ? (
            <>
              <label
                htmlFor="produk-tenor"
                className="mt-4 block text-xs font-medium text-slate-700"
              >
                Tanggal jatuh tempo
              </label>
              {dalamBatas ? (
                <div className="mt-1.5">
                  <PemilihTanggalJatuhTempo
                    id="produk-tenor"
                    pokok={nominal}
                    tenor={tenorTampil}
                    onPilih={setTenorHari}
                    promos={promos}
                  />
                </div>
              ) : (
                <p className="mt-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
                  Masukkan nominal dalam batas untuk memilih tanggal dan melihat
                  tenor yang tersedia.
                </p>
              )}
              <p className="mt-1.5 text-xs leading-5 text-slate-500">
                Bunga mengikuti tenor dan promo yang berlaku. Pilih tanggal 7–50
                hari dari hari ini; tenor mengikuti tanggal, bukan pilihan
                bawaan.
              </p>
              <label className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-700">
                <input
                  type="checkbox"
                  checked={ekspres}
                  onChange={(event) => setEkspres(event.target.checked)}
                  className="mt-0.5 size-4 rounded border-slate-300"
                />
                <span>
                  Cair ekspres. Biaya ekspres dipotong di muka dan nominalnya
                  mengikuti tier pinjaman.
                </span>
              </label>
            </>
          ) : (
            <>
              <p className="mt-4 text-xs font-medium text-slate-700">
                Tenor cicilan
              </p>
              <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-label="Tenor bulan">
                {TENOR_BULANAN.map((tenor) => (
                  <button
                    key={tenor}
                    type="button"
                    aria-pressed={tenorBulan === tenor}
                    onClick={() => setTenorBulan(tenor)}
                    className={`min-h-11 rounded-lg border px-3 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      tenorBulan === tenor
                        ? "border-emerald-700/50 bg-emerald-50 text-emerald-900"
                        : "border-border bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {tenor} bulan
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div
          className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4"
          aria-live="polite"
        >
          {dalamBatas ? (
            isi
          ) : (
            <p className="text-xs leading-5 text-slate-600">
              Masukkan nominal antara {rupiah(LOAN_LIMITS.minPokok)} dan{" "}
              {rupiah(LOAN_LIMITS.maxPokokPlafon)} untuk melihat rincian.
            </p>
          )}
          <p className="mt-3 text-xs leading-5 text-slate-500">
            Perhitungan memakai tarif yang berlaku saat halaman dibuka. Pinjaman
            yang sudah terbit memakai tarif yang dibekukan saat pengajuan.
          </p>
        </div>
      </div>
    </section>
  );
}

/**
 * Preset voucher untuk simulasi akad. Nilainya contoh, bukan ketentuan promo:
 * voucher sungguhan diterbitkan admin atau lahir dari pelunasan tepat waktu,
 * dan hanya berlaku untuk akun pemiliknya.
 */
const VOUCHER_SIMULASI = [
  { id: "tanpa", label: "Tanpa voucher", jenis: null, nilai: 0 },
  { id: "ujrah", label: "Ujrah −Rp10.000", jenis: "diskon_ujrah" as const, nilai: 10_000 },
  { id: "margin", label: "Margin −Rp25.000", jenis: "diskon_margin" as const, nilai: 25_000 },
] as const;

function KalkulatorSyariah() {
  const [akad, setAkad] = useState<"murabahah" | "rahn">("murabahah");
  const [nilaiTeks, setNilaiTeks] = useState("1.000.000");
  const [marginTeks, setMarginTeks] = useState(
    String(MARGIN_MURABAHAH_BAWAAN),
  );
  const [taksiranTeks, setTaksiranTeks] = useState("2.000.000");
  const [pokokGadaiTeks, setPokokGadaiTeks] = useState("1.600.000");
  const [tenorRahn, setTenorRahn] = useState<(typeof TENOR_RAHN)[number]>(30);
  const [voucherSimId, setVoucherSimId] =
    useState<(typeof VOUCHER_SIMULASI)[number]["id"]>("tanpa");

  const nilai = bacaNominal(nilaiTeks);
  const taksiran = bacaNominal(taksiranTeks);
  const pokokGadai = bacaNominal(pokokGadaiTeks);
  const margin = Number(marginTeks.replace(/[^0-9.]/g, "").replace(",", "."));

  let isi: React.ReactNode = null;
  let judul = "";
  if (akad === "murabahah") {
      judul = "Murabahah";
      if (nilai < LOAN_LIMITS.minPokok) {
        isi = (
          <p className="text-xs leading-5 text-slate-600">
            Masukkan harga pokok minimal {rupiah(LOAN_LIMITS.minPokok)}.
          </p>
        );
      } else {
        const hargaJual = hargaJualMurabahah(
          nilai,
          Number.isFinite(margin) && margin >= 0 ? margin : 0,
        );
        const hasil = bagiHasilMurabahah({ hargaPokok: nilai, hargaJual });
        isi = (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2.5">
                <p className="text-xs font-medium text-amber-900">
                  Harga jual akhir
                </p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-amber-950">
                  {rupiah(hasil.hargaJual)}
                </p>
                <p className="mt-0.5 text-xs leading-4 text-amber-900/80">
                  Harga pokok {rupiah(hasil.hargaPokok)} + margin{" "}
                  {rupiah(hasil.marginTotal)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                <p className="text-xs font-medium text-slate-600">
                  Nisbah pendana ({hasil.persenPendana}%)
                </p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-navy">
                  {rupiah(hasil.pendanaTerima)}
                </p>
                <p className="mt-0.5 text-xs leading-4 text-slate-600">
                  Pokok kembali + {rupiah(hasil.nisbahPendana)} dari margin
                </p>
              </div>
            </div>
            <dl className="mt-3">
              <BarisAngka
                label="Margin keuntungan total"
                nilai={rupiah(hasil.marginTotal)}
              />
              <BarisAngka
                label={`Nisbah pendana (${hasil.persenPendana}%)`}
                nilai={rupiah(hasil.nisbahPendana)}
              />
              <BarisAngka
                label={`Ujrah pengelola (${hasil.persenPlatform}%)`}
                nilai={rupiah(hasil.platformTerima)}
                tebal
              />
            </dl>
          </>
        );
      }
    } else if (akad === "rahn") {
      judul = "Rahn";
      if (taksiran < LOAN_LIMITS.minPokok) {
        isi = (
          <p className="text-xs leading-5 text-slate-600">
            Masukkan nilai taksiran minimal {rupiah(LOAN_LIMITS.minPokok)}.
          </p>
        );
      } else if (pokokGadai > taksiran) {
        isi = (
          <p role="alert" className="text-xs leading-5 text-destructive">
            Pokok gadai tidak boleh melebihi nilai taksiran.
          </p>
        );
      } else {
        const hasil = bagiHasilRahn({
          nilaiTaksiran: taksiran,
          pokokGadai: Math.max(pokokGadai, 1),
          tenorHari: tenorRahn,
        });
        isi = (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2.5">
                <p className="text-xs font-medium text-amber-900">
                  Ujrah pemeliharaan
                </p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-amber-950">
                  {rupiah(hasil.ujrahTotal)}
                </p>
                <p className="mt-0.5 text-xs leading-4 text-amber-900/80">
                  {persen(hasil.persenUjrahPer30Hari)} dari taksiran per 30 hari,{" "}
                  {hasil.jumlahSiklus} siklus
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                <p className="text-xs font-medium text-slate-600">
                  Nisbah pendana ({hasil.persenPendana}%)
                </p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-navy">
                  {rupiah(hasil.pendanaTerima)}
                </p>
                <p className="mt-0.5 text-xs leading-4 text-slate-600">
                  Pokok {rupiah(hasil.pokokGadai)} + ujrah{" "}
                  {rupiah(hasil.nisbahPendana)}
                </p>
              </div>
            </div>
            <dl className="mt-3">
              <BarisAngka
                label="Pokok gadai"
                nilai={rupiah(hasil.pokokGadai)}
              />
              <BarisAngka
                label={`Nisbah pendana (${hasil.persenPendana}%)`}
                nilai={rupiah(hasil.nisbahPendana)}
              />
              <BarisAngka
                label={`Ujrah pengelola (${hasil.persenPlatform}%)`}
                nilai={rupiah(hasil.platformTerima)}
              />
              <BarisAngka
                label="Total kewajiban peminjam"
                nilai={rupiah(hasil.totalKewajiban)}
                tebal
              />
            </dl>
          </>
        );
      }
    }

  // ===== Simulasi voucher =====
  // Dasar potongan mengikuti akad yang sedang dihitung: margin Murabahah atau
  // ujrah Rahn.
  const pilihanVoucher =
    VOUCHER_SIMULASI.find((pilihan) => pilihan.id === voucherSimId) ??
    VOUCHER_SIMULASI[0];
  const marginSimulasi =
    akad === "murabahah"
      ? Math.max(
          0,
          hargaJualMurabahah(
            nilai,
            Number.isFinite(margin) && margin >= 0 ? margin : 0,
          ) - nilai,
        )
      : 0;
  const ujrahSimulasi =
    akad === "rahn" && taksiran >= LOAN_LIMITS.minPokok && pokokGadai <= taksiran
      ? bagiHasilRahn({
          nilaiTaksiran: taksiran,
          pokokGadai: Math.max(pokokGadai, 1),
          tenorHari: tenorRahn,
        }).ujrahTotal
      : 0;
  const rincianVoucher = rincianVoucherSyariah({
    pokok: akad === "rahn" ? Math.max(pokokGadai, 0) : Math.max(nilai, 0),
    marginTotal: marginSimulasi,
    ujrahTotal: ujrahSimulasi,
    voucher:
      pilihanVoucher.jenis === null
        ? null
        : { jenis: pilihanVoucher.jenis, nilai: pilihanVoucher.nilai },
  });

  return (
    <section
      id="kalkulator-syariah"
      aria-labelledby="judul-kalkulator-syariah"
      className="scroll-mt-24 rounded-kartu border border-gold/40 bg-white p-4 shadow-kartu sm:p-6"
    >
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-amber-800">
        <Calculator className="size-3.5" aria-hidden /> Kalkulator akad
      </p>
      <h2
        id="judul-kalkulator-syariah"
        className="mt-2 text-xl font-semibold tracking-tight text-navy"
      >
        Rincian {judul}
      </h2>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
        Nisbah bagi hasil disepakati di akad: bagian pendana dihitung dari
        margin Murabahah atau ujrah Rahn.
      </p>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Akad">
        {(
          [
            { id: "murabahah", label: "Murabahah" },
            { id: "rahn", label: "Rahn" },
          ] as const
        ).map((pilihan) => (
          <button
            key={pilihan.id}
            type="button"
            aria-pressed={akad === pilihan.id}
            onClick={() => setAkad(pilihan.id)}
            className={`min-h-11 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              akad === pilihan.id
                ? "border-amber-700/50 bg-amber-50 text-amber-950"
                : "border-border bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {pilihan.label}
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:items-start">
        <div className="space-y-3">
          {akad === "rahn" ? (
            <div>
              <label
                htmlFor="syariah-taksiran"
                className="text-xs font-medium text-slate-700"
              >
                Nilai taksiran barang
              </label>
              <div className="mt-1 flex min-h-11 items-center rounded-xl border border-slate-300 bg-white focus-within:border-amber-600 focus-within:ring-2 focus-within:ring-amber-600/20">
                <span className="pl-3 text-sm text-slate-500" aria-hidden>
                  Rp
                </span>
                <input
                  id="syariah-taksiran"
                  inputMode="numeric"
                  autoComplete="off"
                  value={taksiranTeks}
                  onChange={(event) =>
                    setTaksiranTeks(kelompokkanDigit(event.target.value))
                  }
                  className="min-w-0 flex-1 bg-transparent px-2 py-2.5 text-base font-semibold tabular-nums text-navy outline-none"
                />
              </div>

              <label
                htmlFor="syariah-pokok-gadai"
                className="mt-3 block text-xs font-medium text-slate-700"
              >
                Pokok gadai
              </label>
              <div className="mt-1 flex min-h-11 items-center rounded-xl border border-slate-300 bg-white focus-within:border-amber-600 focus-within:ring-2 focus-within:ring-amber-600/20">
                <span className="pl-3 text-sm text-slate-500" aria-hidden>
                  Rp
                </span>
                <input
                  id="syariah-pokok-gadai"
                  inputMode="numeric"
                  autoComplete="off"
                  value={pokokGadaiTeks}
                  onChange={(event) =>
                    setPokokGadaiTeks(kelompokkanDigit(event.target.value))
                  }
                  className="min-w-0 flex-1 bg-transparent px-2 py-2.5 text-base font-semibold tabular-nums text-navy outline-none"
                />
              </div>
              <p className="mt-4 text-xs font-medium text-slate-700">Tenor</p>
              <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-label="Tenor Rahn">
                {TENOR_RAHN.map((tenor) => (
                  <button
                    key={tenor}
                    type="button"
                    aria-pressed={tenorRahn === tenor}
                    onClick={() => setTenorRahn(tenor)}
                    className={`min-h-11 rounded-lg border px-3 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      tenorRahn === tenor
                        ? "border-amber-700/50 bg-amber-50 text-amber-950"
                        : "border-border bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {tenor} hari
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div>
                <label
                  htmlFor="syariah-nilai"
                  className="text-xs font-medium text-slate-700"
                >
                  Harga pokok barang
                </label>
                <div className="mt-1 flex min-h-11 items-center rounded-xl border border-slate-300 bg-white focus-within:border-amber-600 focus-within:ring-2 focus-within:ring-amber-600/20">
                  <span className="pl-3 text-sm text-slate-500" aria-hidden>
                    Rp
                  </span>
                  <input
                    id="syariah-nilai"
                    inputMode="numeric"
                    autoComplete="off"
                    value={nilaiTeks}
                    onChange={(event) =>
                      setNilaiTeks(kelompokkanDigit(event.target.value))
                    }
                    className="min-w-0 flex-1 bg-transparent px-2 py-2.5 text-base font-semibold tabular-nums text-navy outline-none"
                  />
                </div>
              </div>

              {akad === "murabahah" && (
                <div>
                  <label
                    htmlFor="syariah-margin"
                    className="text-xs font-medium text-slate-700"
                  >
                    Margin keuntungan total (%)
                  </label>
                  <input
                    id="syariah-margin"
                    inputMode="numeric"
                    autoComplete="off"
                    value={marginTeks}
                    onChange={(event) =>
                      setMarginTeks(event.target.value.replace(/[^0-9.,]/g, ""))
                    }
                    className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold tabular-nums text-navy focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
                  />
                  <p className="mt-1.5 text-xs leading-4 text-slate-500">
                    Margin disepakati di akad dan tidak berubah selama tenor.
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        <div
          className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4"
          aria-live="polite"
        >
          {isi}

          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/40 p-3">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-amber-900">
              Simulasi voucher
            </p>
            <div
              className="mt-1.5 flex flex-wrap gap-2"
              role="group"
              aria-label="Voucher simulasi"
            >
              {VOUCHER_SIMULASI.map((pilihan) => (
                <button
                  key={pilihan.id}
                  type="button"
                  aria-pressed={voucherSimId === pilihan.id}
                  onClick={() => setVoucherSimId(pilihan.id)}
                  className={`min-h-11 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    voucherSimId === pilihan.id
                      ? "border-amber-700/50 bg-white text-amber-950"
                      : "border-amber-200 bg-white/70 text-slate-700 hover:bg-white"
                  }`}
                >
                  {pilihan.label}
                </button>
              ))}
            </div>
            <dl className="mt-2">
              <BarisAngka
                label="Diskon voucher"
                nilai={`−${rupiah(rincianVoucher.diskon)}`}
              />
              <BarisAngka
                label="Total kewajiban setelah voucher"
                nilai={rupiah(rincianVoucher.totalKewajiban)}
                tebal
              />
            </dl>
            <p className="mt-1.5 text-xs leading-5 text-amber-950/80">
              {kalimatVoucherSyariah(rincianVoucher)}
            </p>
          </div>

          <p className="mt-3 text-xs leading-5 text-slate-500">
            Angka ini ilustrasi skema. Margin Murabahah dan taksiran Rahn
            ditetapkan petugas sebelum akad; pengajuan dikirim dari dashboard.
          </p>
        </div>
      </div>
    </section>
  );
}

function KerangkaHalaman({
  produk,
  tarifBiaya,
  tarifBulanan,
  promos,
  akunHref,
  akunLabel,
  mulaiHref,
  memuatAkun,
}: {
  produk: JenisProduk;
  tarifBiaya: TarifBiaya;
  tarifBulanan: TarifBulanan;
  promos: readonly PromoBungaRingkas[];
  /** Tujuan tombol akun di kepala halaman. */
  akunHref: string;
  akunLabel: string;
  /** Tujuan CTA pengajuan; tamu diarahkan ke formulir lewat auth. */
  mulaiHref: string;
  memuatAkun: boolean;
}) {
  const syariah = produk === "syariah";
  const jalurSyariah = "/dashboard?tab=form&jalur=syariah";
  const syariahHref = mulaiHref.startsWith("/dashboard")
    ? jalurSyariah
    : `/auth?returnTo=${encodeURIComponent(jalurSyariah)}`;

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-background text-foreground">

      <header className="sticky top-0 z-40 border-b border-border bg-background">
        <div className="mx-auto flex min-h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            to="/"
            className="flex shrink-0 items-center gap-2.5"
            aria-label="PINDAI, beranda"
          >
            <VaultLogo size={34} />
            <span className="text-sm font-semibold tracking-[0.16em]">
              PINDAI
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              to="/"
              className="hidden min-h-11 items-center gap-1.5 px-2 text-sm font-medium text-slate-600 hover:text-primary sm:inline-flex"
            >
              <ArrowLeft className="size-4" aria-hidden /> Beranda
            </Link>
            <Button
              asChild
              className="min-h-11 bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <Link to={akunHref}>{memuatAkun ? "Memuat…" : akunLabel}</Link>
            </Button>
          </div>
        </div>
      </header>

      <main id="konten" tabIndex={-1}>
        <section
          className={`border-b border-border ${syariah ? "bg-[#fbf7ec]" : "bg-muted"}`}
        >
          <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-16">
            <p
              className={`text-xs font-semibold uppercase tracking-[0.16em] ${syariah ? "text-amber-800" : "text-primary"}`}
            >
              {syariah ? "Pembiayaan syariah" : "Pembiayaan konvensional (non-syariah)"}
            </p>
            <h1 className="mt-3 max-w-3xl text-3xl font-semibold leading-tight tracking-tight text-navy sm:text-4xl">
              {syariah
                ? "Akad yang jelas, dengan margin dan ujrah yang disepakati."
                : "Pinjaman Pribadi dan Pinjaman Konvensional, biayanya terbaca sebelum tanda tangan."}
            </h1>
            <p className="mt-4 max-w-2xl text-sm leading-7 text-slate-700 sm:text-base">
              {syariah
                ? "Pinjaman syariah PINDAI memakai dua akad: Murabahah untuk kredit barang dan Rahn untuk gadai. Margin dan ujrah dibagi antara pendana dan pengelola sesuai nisbah di akad."
                : `Pinjaman tunai harian 7 sampai 50 hari, dipilih lewat tanggal jatuh tempo, dan cicilan bulanan 1, 3, atau 6 bulan. Bunga flat. Potongan di muka: ${rincianPotonganDiMuka(tarifBiaya)}. Marjin pinjaman dibagi dengan porsi ${PORSI_MARGIN.pendanaPembilang} : ${PORSI_MARGIN.platformPembilang}, yaitu ${persenTeks(PERSEN_PORSI_PENDANA)} untuk pendana dan ${persenTeks(PERSEN_PORSI_PLATFORM)} untuk platform, terpisah dari biaya layanan.`}
            </p>

            {syariah ? (
              <>
                <div className="mt-5 flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs leading-6 text-amber-950">
                  <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <p>
                    Murabahah dan Rahn dapat diajukan dari dashboard. Angka di
                    halaman ini adalah ilustrasi; margin, taksiran, dan angka
                    final disepakati sebelum akad dicatat.
                  </p>
                </div>
                <div className="mt-4 flex flex-wrap gap-3">
                  <Button
                    asChild
                    className="min-h-11 bg-amber-800 text-white hover:bg-amber-900"
                  >
                    <Link to={syariahHref}>
                      Ajukan akad syariah <ArrowRight className="size-4" aria-hidden />
                    </Link>
                  </Button>
                  <a
                    href="#kalkulator-syariah"
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-amber-700/40 px-3 text-sm font-semibold text-amber-900 transition-colors hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Coba kalkulator akad
                    <ArrowRight className="size-4 rotate-90" aria-hidden />
                  </a>
                </div>
              </>
            ) : (
              <div className="mt-6 flex flex-wrap gap-3">
                <Button
                  asChild
                  className="min-h-11 bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  <Link to={mulaiHref}>
                    Ajukan pinjaman <ArrowRight className="size-4" aria-hidden />
                  </Link>
                </Button>
                <Button asChild variant="outline" className="min-h-11">
                  <Link to="/biaya">Lihat semua biaya</Link>
                </Button>
              </div>
            )}

            {/* Banner promo hanya untuk jalur konvensional: promo bunga tidak
                berlaku pada akad syariah yang memakai margin dan ujrah. */}
            {!syariah && promos.length > 0 && (
              <KartuPromoBunga daftar={promos} className="mt-8" />
            )}

            <dl
              className={`mt-8 grid gap-4 ${syariah ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}
            >
              {(syariah
                ? [
                    {
                      label: "Murabahah",
                      nilai: "Margin disepakati",
                      detail: "Harga pokok kembali, margin dibagi nisbah.",
                    },
                    {
                      label: "Rahn",
                      nilai: "Ujrah 2% / 30 hari",
                      detail: "Dihitung dari nilai taksiran barang.",
                    },
                  ]
                : [
                    {
                      label: "Tenor harian",
                      nilai: "7–50 hari (pilih tanggal)",
                      detail: `Bunga flat ${persen(BUNGA_HARIAN_MIN)} sampai ${persen(BUNGA_HARIAN_MAX)} sesuai nominal dan tanggal.`,
                    },
                    {
                      label: "Cicilan bulanan",
                      nilai: `${TENOR_BULANAN.join(" / ")} bulan`,
                      detail: `Bunga flat per bulan, admin cicilan ${persenTeks(tarifBulanan.persenBiayaAdminCicilanBulanan)}.`,
                    },
                    {
                      label: "Biaya di muka",
                      nilai: `Admin ${persenTeks(tarifBiaya.adminPersen)}`,
                      detail: "Rincian lengkap ada di halaman Biaya.",
                    },
                  ]
              ).map((item) => (
                <div
                  key={item.label}
                  className="rounded-kartu border border-border bg-white p-4"
                >
                  <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                    {item.label}
                  </dt>
                  <dd className="mt-1.5 font-display text-xl leading-tight text-navy">
                    {item.nilai}
                  </dd>
                  <p className="mt-1 text-xs leading-5 text-slate-600">
                    {item.detail}
                  </p>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-16">
          {/*
           * Syariah memakai kalkulator selebar konten, bukan kolom samping
           * 26rem: dua akad, dua kolom input, dan kartu hasil tidak muat di
           * kolom sempit. Konvensional memakai kolom samping di desktop, tetapi
           * di ponsel kalkulator tampil lebih dahulu supaya pengunjung bisa
           * menghitung sebelum membaca tabel yang panjang.
           */}
          <div className="max-w-2xl">
            <h2 className="text-2xl font-semibold tracking-tight text-navy">
              {syariah
                ? "Dua akad, satu aturan pembagian"
                : "Dua skema, satu mesin hitung"}
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {syariah
                ? "Yang ada margin yang disepakati, ujrah pemeliharaan, dan nisbah bagi hasil. Tidak ada tambahan di luar akad."
                : "Harian untuk kebutuhan jangka pendek; cicilan bulanan untuk tenor lebih panjang. Kalkulator di bawah memakai tarif dan biaya yang sama dengan formulir pengajuan."}
            </p>
          </div>

          {syariah ? (
            <>
              <div className="mt-5 grid gap-3 sm:grid-cols-2 md:gap-4">
                {[
                  {
                    ikon: Package,
                    judul: "Murabahah: kredit barang",
                    isi: "PINDAI membeli barang yang Anda pilih, lalu menjualnya dengan harga jual yang disepakati. Margin total adalah harga jual dikurangi harga pokok; bagian pendana dan ujrah pengelola mengikuti nisbah di akad.",
                  },
                  {
                    ikon: HandCoins,
                    judul: "Rahn: gadai syariah",
                    isi: "Barang jaminan ditaksir, lalu dana diserahkan dengan ujrah pemeliharaan. Ujrah 2% dari nilai taksiran per 30 hari. Pokok gadai kembali 100% ke pendana saat pelunasan.",
                  },
                ].map((item) => (
                  <article
                    key={item.judul}
                    className="rounded-kartu border border-border bg-white p-4"
                  >
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-navy">
                      <span className="flex size-8 items-center justify-center rounded-lg bg-amber-50 text-amber-900">
                        <item.ikon className="size-4" aria-hidden />
                      </span>
                      {item.judul}
                    </h3>
                    <p className="mt-2 text-sm leading-6 text-slate-600">
                      {item.isi}
                    </p>
                  </article>
                ))}
              </div>
              <div className="mt-8">
                <KalkulatorSyariah />
              </div>
            </>
          ) : (
            <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-start">
              <div className="order-2 lg:order-1">
                {/* Perbandingan kedua produk skema konvensional - satu pandangan
                    sebelum tabel tarif yang panjang. Angka & syarat datang dari
                    konstanta mesin, bukan ditulis ulang di JSX. */}
                <h3 className="text-sm font-semibold text-slate-900">
                  Pilih produk: Pribadi atau Konvensional
                </h3>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  Dua produk pinjaman tunai yang sama-sama dihitung mesin yang sama.
                </p>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[32rem] border-collapse text-sm">
                    <caption className="sr-only">
                      Perbandingan Pinjaman Pribadi (harian) dan Pinjaman
                      Konvensional (bulanan)
                    </caption>
                    <thead>
                      <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-slate-500">
                        <th scope="col" className="px-3 py-2 font-semibold">
                          Aspek
                        </th>
                        <th scope="col" className="px-3 py-2 font-semibold">
                          Pinjaman Pribadi
                        </th>
                        <th scope="col" className="px-3 py-2 font-semibold">
                          Pinjaman Konvensional
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-b border-border/60">
                        <th scope="row" className="px-3 py-2 text-left font-medium text-slate-700">
                          Skema
                        </th>
                        <td className="px-3 py-2 text-slate-700">Harian</td>
                        <td className="px-3 py-2 text-slate-700">Cicilan bulanan</td>
                      </tr>
                      <tr className="border-b border-border/60">
                        <th scope="row" className="px-3 py-2 text-left font-medium text-slate-700">
                          Tenor
                        </th>
                        <td className="px-3 py-2 text-slate-700">
                          {TENOR_OPTIONS[0]} sampai {TENOR_HARIAN_MAKS} hari
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          {TENOR_BULANAN.join(", ")} bulan
                        </td>
                      </tr>
                      <tr className="border-b border-border/60">
                        <th scope="row" className="px-3 py-2 text-left font-medium text-slate-700">
                          Bunga
                        </th>
                        <td className="px-3 py-2 text-slate-700">
                          Flat harian, mengikuti tier nominal & tenor
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          Flat per bulan, mengikuti tenor
                        </td>
                      </tr>
                      <tr className="border-b border-border/60">
                        <th scope="row" className="px-3 py-2 text-left font-medium text-slate-700">
                          Potongan di muka
                        </th>
                        <td className="px-3 py-2 text-slate-700">Biaya layanan & admin</td>
                        <td className="px-3 py-2 text-slate-700">
                          Biaya admin, lalu admin cicilan tiap bulan
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" className="px-3 py-2 text-left font-medium text-slate-700">
                          Syarat tambahan
                        </th>
                        <td className="px-3 py-2 text-slate-700">
                          KYC terverifikasi
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          Anggota PINDAI + grup WhatsApp + dokumen aktivasi di KYC
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <h3 className="mt-8 text-sm font-semibold text-slate-900">
                  Tarif harian per tier
                </h3>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  Persentase bunga flat dari pokok, bukan per bulan. Tenor
                  menentukan persentase yang berlaku.
                </p>
                <TabelTarifHarian promos={promos} />

                <h3 className="mt-8 text-sm font-semibold text-slate-900">
                  Tarif cicilan bulanan
                </h3>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  Bunga flat dari pokok penuh setiap bulan, ditambah biaya
                  admin cicilan yang dibayar bersama cicilan.
                </p>
                <TabelTarifBulanan tarif={tarifBulanan} />

                {/* Pinjaman Konvensional: nama produk untuk skema bulanan -
                    sama dengan yang tampil di aplikasi Android. Di aplikasi
                    Pinjaman Pribadi = harian, Pinjaman Konvensional = bulanan. */}
                <div className="mt-8 rounded-xl border border-border bg-white p-4">
                  <h4 className="text-sm font-semibold text-slate-900">
                    Pinjaman Konvensional
                  </h4>
                  <p className="mt-1 text-xs leading-5 text-slate-600">
                    Nama produk untuk cicilan bulanan (1, 3, 6, 9, atau 12
                    bulan) dengan bunga flat per bulan di atas. Di aplikasi
                    PINDAI, Pinjaman Pribadi adalah pinjaman harian, sedangkan
                    Pinjaman Konvensional adalah pinjaman tunai bulanan ini.
                  </p>
                  <ul className="mt-2 space-y-1 text-xs leading-5 text-slate-600">
                    <li>· Khusus Anggota PINDAI - diaktifkan petugas.</li>
                    <li>· Wajib masuk grup WhatsApp PINDAI.</li>
                    <li>
                      · Perlu kartu keluarga, bukti domisili, dan penitipan
                      kartu ATM fisik (nomor tanda terima; PIN tidak diminta).
                    </li>
                  </ul>
                </div>

                <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs leading-6 text-emerald-950">
                  <p className="flex items-start gap-2">
                    <BadgeCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                      Contoh: pokok {rupiah(1_000_000)} tenor 28 hari, bunga{" "}
                      {persen(CONTOH_BUNGA)}, menghasilkan uang kembali{" "}
                      {rupiah(CONTOH_BAGI_HASIL.totalLunas)}. Marjin dibagi{" "}
                      {persenTeks(PERSEN_PORSI_PENDANA)} untuk pendana: porsi
                      platform {rupiah(CONTOH_BAGI_HASIL.potonganAdmin)},
                      sehingga pendana menerima{" "}
                      {rupiah(CONTOH_BAGI_HASIL.pendanaTerima)}.
                    </span>
                  </p>
                </div>
              </div>

              <div className="order-1 lg:order-2">
                <KalkulatorKonvensional
                  tarifBiaya={tarifBiaya}
                  tarifBulanan={tarifBulanan}
                  promos={promos}
                />
              </div>
            </div>
          )}
        </section>

        <section className="border-t border-border bg-muted">
          <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex items-start gap-3">
              <Check className="mt-0.5 size-5 shrink-0 text-emerald-700" aria-hidden />
              <p className="max-w-2xl text-sm leading-6 text-slate-700">
                {syariah
                  ? "Skema syariah di halaman ini belum menjadi akad. Nisbah, ujrah, dan tata cara ta'zir dicantumkan di akad dan disetujui kedua pihak sebelum pencairan."
                  : "Semua angka adalah ilustrasi dari aturan yang berlaku. Persetujuan pinjaman dan pencairan dana tidak dilakukan otomatis oleh aplikasi."}
              </p>
            </div>
            <Link
              to="/syarat-ketentuan"
              className="min-h-11 shrink-0 self-start text-sm font-semibold text-primary underline underline-offset-4 focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:self-center"
            >
              Baca syarat dan ketentuan
            </Link>
          </div>
        </section>

        {!syariah && (
          <FaqLayanan
            id="faq-produk-konvensional"
            judul="Pertanyaan sebelum mengajukan"
            deskripsi="Hal yang paling dekat dengan keputusan pinjaman konvensional."
            daftar={[
            {
              q: "Apakah bunga harian dan bulanan sama?",
              a: "Tidak. Tarif harian adalah bunga flat untuk satu tenor 7 sampai 50 hari. Cicilan bulanan memakai bunga flat per bulan ditambah biaya admin cicilan, sehingga totalnya berbeda. Kalkulator di atas memakai mesin yang sama dengan formulir.",
            },
            {
              q: "Kapan biaya admin dipotong?",
              a: "Biaya admin dan biaya lain yang berlaku dipotong di muka dari pokok, sehingga dana yang diterima lebih kecil dari pokok. Rinciannya tampil di kalkulator dan halaman Biaya.",
            },
            {
              q: "Apakah pengajuan langsung disetujui?",
              a: "Tidak. Aplikasi menampilkan ilustrasi; persetujuan dan pencairan ditetapkan petugas setelah pemeriksaan. Angka final mengikuti kontrak yang disepakati.",
            },
            ]}
            pesanChat="Halo PINDAI, saya ingin bertanya tentang pinjaman konvensional, biaya, dan tenor."
          />
        )}
      </main>

      <InfoFooter />
    </div>
  );
}

/**
 * Tampilan murni dengan tarif eksplisit supaya bisa dirender di uji tanpa
 * klien Convex.
 */
export function ProdukPinjamanView({
  produk,
  tarifBiaya = tarifBiayaAman(undefined),
  tarifBulanan = TARIF_BULANAN_DEFAULT,
  promos = [],
  akunHref = "/auth",
  akunLabel = "Masuk",
  mulaiHref = "/dashboard",
  memuatAkun = false,
}: {
  produk: JenisProduk;
  tarifBiaya?: TarifBiaya;
  tarifBulanan?: TarifBulanan;
  /** Promo bunga yang berlaku; kosong = tarif normal (dipakai uji). */
  promos?: readonly PromoBungaRingkas[];
  akunHref?: string;
  akunLabel?: string;
  /** Tujuan CTA pengajuan; default dashboard untuk pratinjau/uji. */
  mulaiHref?: string;
  memuatAkun?: boolean;
}) {
  return (
    <KerangkaHalaman
      produk={produk}
      tarifBiaya={tarifBiaya}
      tarifBulanan={tarifBulanan}
      promos={promos}
      akunHref={akunHref}
      akunLabel={akunLabel}
      mulaiHref={mulaiHref}
      memuatAkun={memuatAkun}
    />
  );
}

/** Rute publik: tarif dibaca dari Pengaturan Sistem yang sama dengan server. */
export default function ProdukPinjaman({ produk }: { produk: JenisProduk }) {
  const ketentuan = useQuery(api.system.getKetentuanBiaya);
  const promos = usePromoBungaAktif();
  const { isAuthenticated, isLoading } = useAuth();
  return (
    <ProdukPinjamanView
      produk={produk}
      tarifBiaya={tarifBiayaAman(ketentuan?.tarifBiaya)}
      tarifBulanan={ketentuan?.tarifBulanan ?? TARIF_BULANAN_DEFAULT}
      promos={promos}
      akunHref={isAuthenticated ? "/dashboard" : FORM_HREF}
      akunLabel={isAuthenticated ? "Buka dashboard" : "Masuk"}
      mulaiHref={isAuthenticated ? "/dashboard?tab=form" : FORM_HREF}
      memuatAkun={isLoading}
    />
  );
}
