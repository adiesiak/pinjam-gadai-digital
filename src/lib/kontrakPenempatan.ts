/**
 * Dokumen kontrak penempatan per alokasi (PDF).
 *
 * Setiap alokasi setoran pendana memiliki nomor kontrak sendiri. Dokumen ini
 * merangkum ketentuan yang mengikat: jenis penempatan, nominal, tenor, tarif,
 * cara cair, jadwal, dan klausul penting. Dibangun dari snapshot yang sama
 * dengan mesin pembayaran supaya angka kontrak tidak berbeda dari angka yang
 * dibayarkan.
 *
 * Kontrak ini dicatat server PINDAI sebagai kontrak digital; tanda tangan
 * elektronik tersertifikasi (PSrE) menyusul.
 */
import {
  LABEL_CARA_CAIR,
  LABEL_JENIS_PENEMPATAN,
  type CaraCairKeuntungan,
  type JenisPenempatan,
} from "./aturanPenempatan";
import { formatRupiah } from "./money";
import type { BlokResmiPdf, DokumenResmiPdf } from "./pdfSederhana";
import { formatTanggalWIB } from "./waktu";

export type KontrakPenempatan = {
  nomorKontrak: string;
  nomorReferensi: string;
  namaPendana?: string | null;
  jenisPenempatan: JenisPenempatan;
  jumlah: number;
  /** null = mode "ikuti pinjaman" yang belum disalurkan. */
  tenorBulan: number | null;
  tarifPersenPerSiklus: number | null;
  marginPersenPerSiklus?: number | null;
  caraCairKeuntungan: CaraCairKeuntungan;
  tanggalTransfer: number | null;
  jatuhTempo: number | null;
  proyeksiImbal: number;
  dibuatPada: number;
  /** Imbal yang sudah dibayarkan (0 bila belum ada). */
  dibayarkan?: number;
};

function persen(nilai: number): string {
  return `${String(nilai).replace(".", ",")}%`;
}

function tanggal(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "-";
  return formatTanggalWIB(ms, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** Susun dokumen PDF kontrak penempatan untuk satu alokasi. */
export function susunKontrakPenempatan(data: KontrakPenempatan): DokumenResmiPdf {
  const jenis = LABEL_JENIS_PENEMPATAN[data.jenisPenempatan];
  const klausul: string[] = [
    "Setoran ini sah setelah admin PINDAI mencocokkan mutasi bank. Setelah dicocokkan, saldo dompet Anda dikreditkan dan penempatan berjalan sesuai tenor.",
    "Pokok terkunci sampai jatuh tempo. Penarikan saldo dompet diproses manual oleh admin.",
    "Imbal dibayar manual oleh admin 30 hari setelah dana dialokasikan. Angka proyeksi bukan janji; keuntungan dapat berkurang atau tidak kembali.",
    "Dana penempatan tidak dijamin oleh LPS atau pihak lain. Bila peminjam telat atau gagal membayar, kekurangan ditutup dari akun cadangan platform.",
  ];
  if (data.jenisPenempatan === "pribadi") {
    klausul.push(
      "Pinjaman Pribadi: tarif 23,5% per siklus 30 hari bila pokok dan seluruh imbal cair penuh di akhir tenor; bila imbal diambil tiap 30 hari, tarif bertingkat mengikuti tenor (23,5% / 23,5% / 24% / 24,5% / 25% untuk tenor 1/3/6/9/12 bulan).",
    );
  } else if (data.jenisPenempatan === "konvensional") {
    klausul.push(
      "Pinjaman Konvensional (bulanan, gadai, kredit barang): marjin pinjaman mengikuti bank/Kredivo 1,50-2,50% per bulan menurut tenor dan dibagi 47 : 13 (78,33% pendana, 21,67% platform).",
    );
  } else {
    klausul.push(
      "Pinjaman Syariah: marjin 1,60% per bulan dibagi 47 : 13; tanpa bunga. Keterlambatan dikenai ta'zir 1% per hari (7 hari pertama) lalu 2% per hari (hari ke-8 sampai ke-21), dibatasi 100% pokok, dan seluruhnya disumbangkan ke dana sosial.",
    );
  }
  if (data.tenorBulan === null) {
    klausul.push(
      "Tenor dan tarif penempatan ini mengikuti pinjaman yang disalurkan admin PINDAI ke jenis yang sama. Jadwal imbal dimulai saat penyaluran dicatat; sebelum itu pokok terkunci tanpa imbal.",
    );
  }
  klausul.push(
    "Kontrak ini adalah kontrak digital yang dicatat server PINDAI; tanda tangan elektronik tersertifikasi (PSrE) menyusul.",
  );

  const barisTabel: { sel: string[] }[] = [
    { sel: ["Jenis penempatan", jenis] },
    { sel: ["Nominal penempatan", formatRupiah(data.jumlah)] },
    {
      sel: [
        "Tenor",
        data.tenorBulan === null
          ? "Mengikuti tenor pinjaman (menunggu penyaluran admin)"
          : `${data.tenorBulan} bulan (${data.tenorBulan} siklus 30 hari)`,
      ],
    },
    {
      sel: [
        "Tarif imbal",
        data.tarifPersenPerSiklus === null
          ? "Menunggu penyaluran (mengikuti tenor pinjaman)"
          : `${persen(data.tarifPersenPerSiklus)} per siklus 30 hari`,
      ],
    },
    { sel: ["Cara cair imbal", LABEL_CARA_CAIR[data.caraCairKeuntungan]] },
    { sel: ["Tanggal transfer", tanggal(data.tanggalTransfer)] },
    {
      sel: [
        "Jatuh tempo",
        data.jatuhTempo === null
          ? "Menunggu penyaluran"
          : tanggal(data.jatuhTempo),
      ],
    },
    {
      sel: [
        "Proyeksi imbal",
        `${formatRupiah(data.proyeksiImbal)} (perkiraan, bukan jaminan)`,
      ],
    },
  ];
  if (
    data.marginPersenPerSiklus !== null &&
    data.marginPersenPerSiklus !== undefined
  ) {
    barisTabel.splice(3, 0, {
      sel: [
        "Marjin pinjaman acuan",
        `${persen(data.marginPersenPerSiklus)} per bulan`,
      ],
    });
  }
  if ((data.dibayarkan ?? 0) > 0) {
    barisTabel.push({
      sel: ["Imbal sudah dibayarkan", formatRupiah(data.dibayarkan ?? 0)],
    });
  }

  const blok: BlokResmiPdf[] = [
    {
      jenis: "banner",
      merek: "PINDAI",
      subjudul: "Kontrak Penempatan Pendana",
      nomor: data.nomorKontrak,
      tanggal: tanggal(data.dibuatPada),
    },
    {
      jenis: "kartu",
      kiri: {
        judul: "Pendana",
        baris: [
          {
            label: "Nama",
            nilai: data.namaPendana?.trim() || "Pendana terverifikasi",
          },
          { label: "Nomor referensi setoran", nilai: data.nomorReferensi },
        ],
      },
      kanan: {
        judul: "Penempatan",
        baris: [
          { label: "Jenis", nilai: jenis },
          { label: "Status", nilai: "Kontrak digital tercatat" },
        ],
      },
    },
    { jenis: "judul", teks: "Ketentuan penempatan" },
    {
      jenis: "tabel",
      kepala: ["Ketentuan", "Isi"],
      baris: barisTabel,
      bobot: [1, 2],
    },
    { jenis: "judul", teks: "Ketentuan penting" },
    { jenis: "poin", teks: klausul },
    {
      jenis: "peringatan",
      judul: "Bukan jaminan",
      teks: "Proyeksi imbal bukan jaminan. Pokok dan keuntungan dapat berkurang atau tidak kembali bila peminjam gagal membayar dan akun cadangan platform tidak mencukupi.",
    },
    {
      jenis: "paragraf",
      kecil: true,
      teks: "Dokumen ini diterbitkan otomatis oleh sistem PINDAI dari snapshot penempatan Anda. Perubahan kebijakan tarif tidak mengubah kontrak yang sudah berjalan.",
    },
  ];

  return {
    nomor: data.nomorKontrak,
    judul: `Kontrak Penempatan ${jenis}`,
    kaki: `PINDAI · ${data.nomorKontrak}`,
    bahasa: "id",
    blok,
  };
}
