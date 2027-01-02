/** Run: bun src/lib/aturanPenempatan.test.ts */
import {
  JENIS_PENEMPATAN,
  MARJIN_KONVENSIONAL_PER_BULAN,
  MARJIN_SYARIAH_PER_BULAN,
  MIN_ALOKASI_PENEMPATAN,
  TARIF_PRIBADI_BERTINGKAT,
  TARIF_PRIBADI_CAIR_FULL,
  TENOR_PENEMPATAN,
  caraCairSah,
  hitungProyeksiPenempatan,
  jenisPenempatanSah,
  keuntunganPerSiklusSetoran,
  keuntunganSatuSiklus,
  marginPenempatanPersen,
  modeTenorSah,
  pesanAlokasiPenempatanTidakValid,
  proyeksiSemuaTenorPenempatan,
  rincianSiklusPenempatan,
  tarifPendanaPersen,
  tenorDepositoLamaSah,
  tenorPenempatanSah,
} from "./aturanPenempatan";

let passed = 0;
let failed = 0;
function eq(actual: unknown, expected: unknown, label: string): void {
  if (actual === expected) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${label}: dapat ${String(actual)}, harus ${String(expected)}`);
  }
}

// ===== 1. Pinjaman Pribadi: cair full flat, cair imbal tiap 30 hari bertingkat
eq(TENOR_PENEMPATAN.join(","), "1,3,6,9,12", "tenor baru 1/3/6/9/12");
eq(TARIF_PRIBADI_CAIR_FULL, 23.5, "cair full 23,5%");
for (const t of TENOR_PENEMPATAN) {
  eq(tarifPendanaPersen("pribadi", t, "akhir"), 23.5, `pribadi cair full ${t} bln flat 23,5%`);
  eq(keuntunganSatuSiklus(1_000_000, "pribadi", t, "akhir"), 235_000, `pribadi cair full ${t} bln = 235rb`);
  const tier = TARIF_PRIBADI_BERTINGKAT[t];
  eq(tarifPendanaPersen("pribadi", t, "bulanan"), tier, `pribadi bulanan ${t} bln = ${tier}%`);
  const harapan = tier === 23.5 ? 235_000 : Math.floor((1_000_000 * tier) / 100);
  eq(keuntunganSatuSiklus(1_000_000, "pribadi", t, "bulanan"), harapan, `pribadi bulanan ${t} bln rupiah`);
}
eq(TARIF_PRIBADI_BERTINGKAT[6], 24, "tenor 6 bln 24%");
eq(TARIF_PRIBADI_BERTINGKAT[9], 24.5, "tenor 9 bln 24,5%");
eq(TARIF_PRIBADI_BERTINGKAT[12], 25, "tenor 12 bln 25%");

// ===== 2. Konvensional: marjin bank/Kredivo per bulan, dibagi 47:13
eq(MARJIN_KONVENSIONAL_PER_BULAN[1], 1.5, "marjin konvensional 1 bln 1,5%");
eq(MARJIN_KONVENSIONAL_PER_BULAN[3], 1.75, "marjin konvensional 3 bln 1,75%");
eq(MARJIN_KONVENSIONAL_PER_BULAN[6], 2, "marjin konvensional 6 bln 2%");
eq(MARJIN_KONVENSIONAL_PER_BULAN[9], 2.25, "marjin konvensional 9 bln 2,25%");
eq(MARJIN_KONVENSIONAL_PER_BULAN[12], 2.5, "marjin konvensional 12 bln 2,5%");
eq(marginPenempatanPersen("konvensional", 6), 2, "marginPersen konvensional 6 bln");
// Marjin 1,5% x Rp1 jt = Rp15.000 -> pendana 47/60 = Rp11.750.
eq(keuntunganSatuSiklus(1_000_000, "konvensional", 1, "akhir"), 11_750, "konvensional 1 bln 11.750");
eq(keuntunganSatuSiklus(1_000_000, "konvensional", 1, "bulanan"), 11_750, "cara cair tidak mengubah tarif konvensional");
// Marjin 1,75% x Rp1 jt = Rp17.500 -> platform 3.791, pendana 13.709.
eq(keuntunganSatuSiklus(1_000_000, "konvensional", 3, "akhir"), 13_709, "konvensional 3 bln 13.709");
// Marjin 2% x Rp1 jt = Rp20.000 -> pendana 15.667.
eq(keuntunganSatuSiklus(1_000_000, "konvensional", 6, "akhir"), 15_667, "konvensional 6 bln 15.667");
// Marjin 2,25% x Rp1 jt = Rp22.500 -> pendana 17.625.
eq(keuntunganSatuSiklus(1_000_000, "konvensional", 9, "akhir"), 17_625, "konvensional 9 bln 17.625");
// Marjin 2,5% x Rp1 jt = Rp25.000 -> pendana 19.584.
eq(keuntunganSatuSiklus(1_000_000, "konvensional", 12, "akhir"), 19_584, "konvensional 12 bln 19.584");
eq(tarifPendanaPersen("konvensional", 1, "akhir"), 1.175, "tampilan tarif konvensional 1 bln 1,175%");
eq(tarifPendanaPersen("konvensional", 12, "akhir"), 1.9583, "tampilan tarif konvensional 12 bln 1,9583%");
const r = rincianSiklusPenempatan(1_000_000, "konvensional", 3, "akhir");
eq(r.marjin, 17_500, "rincian konvensional marjin 17.500");
eq(r.porsiPendana + r.porsiPlatform, r.marjin, "rincian konvensional tidak menciptakan rupiah");
eq(r.porsiPendana, 13_709, "rincian konvensional pendana 13.709");

// ===== 3. Syariah: marjin 1,6%/bulan, dibagi 47:13
for (const t of TENOR_PENEMPATAN) {
  eq(MARJIN_SYARIAH_PER_BULAN[t], 1.6, `marjin syariah ${t} bln 1,6%`);
  eq(keuntunganSatuSiklus(1_000_000, "syariah", t, "akhir"), 12_534, `syariah ${t} bln 12.534`);
  eq(tarifPendanaPersen("syariah", t, "akhir"), 1.2533, `tampilan tarif syariah ${t} bln 1,2533%`);
}
eq(keuntunganSatuSiklus(1_000_000, "syariah", 12, "akhir"), 12_534, "syariah 12 bln per siklus");
const rs = rincianSiklusPenempatan(1_000_000, "syariah", 12, "akhir");
eq(rs.marjin, 16_000, "rincian syariah marjin 16.000");
eq(rs.porsiPendana + rs.porsiPlatform, rs.marjin, "rincian syariah tidak menciptakan rupiah");

// ===== 4. Proyeksi: total = per siklus x tenor; 9 bulan ikut dihitung
{
  const t0 = 1_800_000_000_000;
  const p = hitungProyeksiPenempatan(1_000_000, "konvensional", 9, "akhir", t0);
  eq(p.tarifPersenPerSiklus, 1.7625, "proyeksi konvensional 9 bln tarif 1,7625%");
  eq(p.keuntunganPerBulan, 17_625, "proyeksi konvensional 9 bln per siklus");
  eq(p.totalKeuntungan, 17_625 * 9, "proyeksi konvensional 9 bln total");
  eq(p.totalDiterima, 1_000_000 + 17_625 * 9, "proyeksi konvensional 9 bln total diterima");
  eq(p.jatuhTempo, t0 + 9 * 30 * 24 * 60 * 60 * 1000, "jatuh tempo 9 x 30 hari");
  const semua = proyeksiSemuaTenorPenempatan(1_000_000, "pribadi", "akhir", t0);
  eq(semua.length, 5, "proyeksi semua tenor 5 baris");
  eq(semua.map((x) => x.tenorBulan).join(","), "1,3,6,9,12", "proyeksi semua tenor lengkap");
  for (const x of semua) {
    eq(x.totalKeuntungan, 235_000 * x.tenorBulan, `pribadi cair full ${x.tenorBulan} bln total 23,5%`);
  }
}

// ===== 5. Mesin baris setoran: snapshot jenis/marjin dan baris lama tenor 8
eq(
  keuntunganPerSiklusSetoran({
    jumlah: 1_000_000,
    jenisPenempatan: "konvensional",
    marginPersenPerSiklus: 1.75,
    tarifPersenPerSiklus: 1.3708,
    tenorBulan: 3,
  }),
  13_709,
  "mesin setoran konvensional memakai marjin 47:13 (bukan tarif tampilan)",
);
eq(
  keuntunganPerSiklusSetoran({
    jumlah: 1_000_000,
    jenisPenempatan: "pribadi",
    tarifPersenPerSiklus: 23.5,
    tenorBulan: 9,
  }),
  235_000,
  "mesin setoran pribadi cair full 9 bln 235rb",
);
eq(
  keuntunganPerSiklusSetoran({
    jumlah: 1_000_000,
    jenisPenempatan: "pribadi",
    tarifPersenPerSiklus: 24.5,
    tenorBulan: 9,
  }),
  245_000,
  "mesin setoran pribadi bertingkat 9 bln 245rb",
);
eq(
  keuntunganPerSiklusSetoran({ jumlah: 1_000_000, tenorBulan: 8, tarifPersenPerSiklus: 24.5 }),
  245_000,
  "baris lama 8 bulan tetap 24,5%",
);
eq(
  keuntunganPerSiklusSetoran({ jumlah: 1_000_000, tenorBulan: 6 }),
  240_000,
  "baris lama tanpa tarif memakai tabel lama (6 bln 24%)",
);
eq(keuntunganPerSiklusSetoran({ jumlah: 1_000_000, tenorBulan: 9 }), 245_000, "baris lama 9 bln fallback 24,5%");

// ===== 6. Validasi & daftar
eq(jenisPenempatanSah("pribadi") && jenisPenempatanSah("konvensional") && jenisPenempatanSah("syariah"), true, "jenis dikenal");
eq(jenisPenempatanSah("lain"), false, "jenis asing ditolak");
eq(tenorPenempatanSah(9), true, "tenor 9 sah");
eq(tenorPenempatanSah(8), false, "tenor 8 bukan tenor baru");
eq(tenorDepositoLamaSah(8), true, "tenor 8 dikenali sebagai tenor lama");
eq(caraCairSah("akhir") && caraCairSah("bulanan"), true, "cara cair dikenal");
eq(modeTenorSah("tetap") && modeTenorSah("ikuti_pinjaman"), true, "mode tenor dikenal");
eq(modeTenorSah("lain"), false, "mode tenor asing ditolak");
eq(JENIS_PENEMPATAN.length, 3, "tiga jenis penempatan");
eq(MIN_ALOKASI_PENEMPATAN, 1_000_000, "minimal alokasi Rp1.000.000");
eq(
  pesanAlokasiPenempatanTidakValid({
    jenisPenempatan: "pribadi",
    jumlah: 1_000_000,
    tenorBulan: 9,
    caraCairKeuntungan: "akhir",
  }),
  null,
  "alokasi sah diterima",
);
eq(
  pesanAlokasiPenempatanTidakValid({
    jenisPenempatan: "pribadi",
    jumlah: 999_999,
    tenorBulan: 1,
    caraCairKeuntungan: "akhir",
  }),
  "Minimal satu alokasi Rp1.000.000.",
  "alokasi di bawah minimal ditolak",
);
eq(
  pesanAlokasiPenempatanTidakValid({
    jenisPenempatan: "pribadi",
    jumlah: 1_000_000,
    tenorBulan: 8,
    caraCairKeuntungan: "akhir",
  }) !== null,
  true,
  "tenor 8 ditolak untuk setoran baru",
);
eq(
  pesanAlokasiPenempatanTidakValid({
    jenisPenempatan: "lain",
    jumlah: 1_000_000,
    tenorBulan: 1,
    caraCairKeuntungan: "akhir",
  }) !== null,
  true,
  "jenis asing ditolak",
);
eq(
  pesanAlokasiPenempatanTidakValid({
    jenisPenempatan: "pribadi",
    jumlah: 1_450_000.5,
    tenorBulan: 1,
    caraCairKeuntungan: "akhir",
  }) !== null,
  true,
  "nominal berdesimal ditolak",
);
eq(
  pesanAlokasiPenempatanTidakValid({
    jenisPenempatan: "konvensional",
    jumlah: 1_000_000,
    caraCairKeuntungan: "akhir",
    modeTenor: "ikuti_pinjaman",
  }),
  null,
  "mode ikuti pinjaman sah tanpa tenor untuk Konvensional",
);
eq(
  pesanAlokasiPenempatanTidakValid({
    jenisPenempatan: "syariah",
    jumlah: 2_000_000,
    caraCairKeuntungan: "bulanan",
    modeTenor: "ikuti_pinjaman",
  }),
  null,
  "mode ikuti pinjaman sah tanpa tenor untuk Syariah",
);
eq(
  pesanAlokasiPenempatanTidakValid({
    jenisPenempatan: "pribadi",
    jumlah: 1_000_000,
    caraCairKeuntungan: "akhir",
    modeTenor: "ikuti_pinjaman",
  }),
  "Mode ikuti tenor pinjaman hanya untuk Pinjaman Konvensional atau Syariah.",
  "Pribadi tidak boleh ikuti tenor pinjaman",
);
eq(
  pesanAlokasiPenempatanTidakValid({
    jenisPenempatan: "konvensional",
    jumlah: 1_000_000,
    caraCairKeuntungan: "akhir",
    modeTenor: "lain",
  }),
  "Mode tenor tidak dikenal.",
  "mode tenor asing ditolak validasi",
);

if (failed > 0) {
  console.error(`\n${failed} gagal, ${passed} lulus`);
  throw new Error(`${failed} tes aturan penempatan gagal`);
}
console.log(`aturanPenempatan: ${passed} lulus`);
