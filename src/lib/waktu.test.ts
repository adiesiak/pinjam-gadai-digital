/** Uji kalender WIB: kode tanggal tidak boleh bergeser ke hari sebelumnya. */
import {
  formatTanggalWIB,
  kodeTanggalWIB,
  msKeTanggalInput,
  tanggalKeMsWIB,
  tanggalWIB,
} from "./waktu";

let passed = 0;
let failed = 0;

function eq(actual: unknown, expected: unknown, label: string) {
  if (actual === expected) {
    passed += 1;
  } else {
    failed += 1;
    console.error(`FAIL ${label}: expected ${expected}, got ${actual}`);
  }
}

// 2026-10-16 18:30 UTC = 2026-10-17 01:30 WIB.
const diniHari = Date.UTC(2026, 9, 16, 18, 30, 0);
eq(kodeTanggalWIB(diniHari), "20261017", "pukul 01.30 WIB tetap tanggal 17");
eq(tanggalWIB(diniHari), "2026-10-17", "tanggal WIB dengan pemisah");
eq(
  kodeTanggalWIB(Date.UTC(2026, 9, 17, 16, 59, 0)),
  "20261017",
  "23.59 WIB masih tanggal 17",
);
eq(
  kodeTanggalWIB(Date.UTC(2026, 9, 17, 17, 0, 0)),
  "20261018",
  "00.00 WIB sudah tanggal 18",
);
eq(formatTanggalWIB(diniHari), "17 Oktober 2026", "tanggal panjang memakai WIB");

// Input <input type="date"> dibaca sebagai 00.00 WIB, bukan tengah malam perangkat.
eq(
  tanggalKeMsWIB("2026-12-27"),
  Date.UTC(2026, 11, 26, 17, 0, 0),
  "tanggal input dibaca 00.00 WIB",
);
eq(
  tanggalKeMsWIB("2026-12-27", true),
  Date.UTC(2026, 11, 27, 16, 59, 59, 999),
  "akhirHari = 23.59.59.999 WIB",
);
eq(tanggalKeMsWIB("2026-02-31"), null, "tanggal mustahil ditolak");
eq(tanggalKeMsWIB("27-12-2026"), null, "format tanggal salah ditolak");
eq(tanggalKeMsWIB(""), null, "tanggal kosong ditolak");
eq(
  msKeTanggalInput(Date.UTC(2026, 11, 26, 17, 0, 0)),
  "2026-12-27",
  "epoch ms WIB kembali ke tanggal input yang sama",
);
eq(
  msKeTanggalInput(Date.UTC(2026, 11, 26, 16, 59, 59)),
  "2026-12-26",
  "satu milidetik sebelum 00.00 WIB masih tanggal sebelumnya",
);

if (failed > 0) {
  console.error(`${failed} gagal, ${passed} lulus`);
  process.exit(1);
}
console.log(`${passed} uji kalender WIB lulus`);
