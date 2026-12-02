# Pembayaran sebagian pinjaman harian

Sejak 1 Desember 2026 PINDAI bisa mencatat pembayaran yang **lebih kecil dari
sisa tagihan**. Sebelumnya hanya ada dua jalur, dan keduanya tidak cocok untuk
cicilan:

| Jalur | Nominal | Akibat kalau dipakai untuk cicilan |
| --- | --- | --- |
| `pelunasan_total` | harus sama persis | ditolak 409 |
| `bunga_saja` | bunga tenor | tenor diperpanjang, pokok tidak turun |

Kalau nasabah menyetor Rp 1.000.000 dari kewajiban Rp 2.000.000, dulu tidak ada
tempat mencatatnya. Uang sudah masuk, tetapi situs tetap menagih penuh dan denda
terus berjalan dari pokok penuh.

---

## Kontrak endpoint

```
POST /bot/pembayaran-sebagian
Authorization: Bearer <BOT_API_KEY>
Content-Type: application/json
```

```json
{
  "nomorReferensi": "PGD-20261111-A003",
  "referensi": "BOT-A003-CICILAN-30NOV",
  "jumlah": 1000000,
  "tanggal": 1796052780000,
  "catatan": "Cicilan 1 juta dikonfirmasi admin Arthur 30 Nov"
}
```

| Field | Wajib | Keterangan |
| --- | --- | --- |
| `nomorReferensi` | ya | nomor pinjaman, mis. `PGD-20261111-A003` |
| `referensi` | ya | kunci idempotensi, 4–128 karakter, **harus unik per pembayaran** |
| `jumlah` | ya | rupiah bulat positif, **lebih kecil** dari sisa tagihan |
| `tanggal` | tidak | epoch ms; dipakai menghitung denda pada saat itu |
| `catatan` | tidak | maksimal 500 karakter, masuk jurnal dan audit log |

Jawaban sukses:

```json
{
  "ok": true,
  "nomorReferensi": "PGD-20261111-A003",
  "jalur": "harian",
  "dibayar": 1000000,
  "sisaSetelah": 1000000
}
```

Kiriman ulang dengan `referensi` yang sama mengembalikan hasil yang sama dengan
`"ulangan": true` — **tidak** mencatat pembayaran kedua.

---

## Aturan yang ditegakkan server

1. Pinjaman harus berstatus `didanai` (sedang berjalan).
2. Hanya untuk pinjaman **harian** (`tenorBulan` kosong). Pinjaman bulanan dibayar
   per angsuran.
3. Pinjaman harus punya tepat **satu** tagihan terbuka.
4. `jumlah` harus lebih besar dari 0 dan **lebih kecil** dari sisa.
5. `jumlah` **tidak boleh sama** dengan sisa → gunakan `/bot/pembayaran` supaya
   pinjaman ditutup, hak pendana diselesaikan, dan status menjadi `lunas`.

---

## Dampak ke angka

Angsuran tetap satu baris dan tetap `belum_dibayar`; yang bertambah adalah
`angsuran.dibayarSebagian`.

```
sisaTagihan      = (total - dibayarSebagian) + denda
totalDibayar     = dibayarSebagian
denda berjalan   = tarif × porsi pokok tersisa × hari terlambat
```

Denda dihitung proporsional, bukan dari pokok penuh. Contoh A003:

```
pokok 1.538.462 · kewajiban 2.000.000 · dibayar 1.000.000
porsi pokok tersisa = 50%  →  769.231
denda 2 hari = 2% × 769.231 × 2 = 30.769     (bukan 61.538)
sisa tagihan = 1.000.000 + 30.769 = 1.030.769
```

Denda **tidak** ikut dilunasi lewat jalur ini. Ia tetap dihitung dinamis sampai
pelunasan penuh. Karena itu pelunasan penuh memakai `totalDue` saat itu, bukan
angka sisa yang lama.

---

## Jurnal

```
debit   platform:CASH          Rp 1.000.000
kredit  pinjaman:<loanId>      Rp 1.000.000
```

Tidak ada pembagian hak pendana pada pembayaran sebagian. Pembagian terjadi saat
pelunasan penuh (`catatPelunasanTotal`), karena di situlah posisi alokasi ditutup.

---

## Sisi bot (VPS)

- `pindai/api_bot.py` → `Klien.pembayaran_sebagian(...)`
- `plugins/pinjaman-ku/__init__.py` → `_situs_bayar(...)` memilih otomatis:
  - nominal < sisa → `/bot/pembayaran-sebagian`
  - nominal = sisa → `/bot/pembayaran`
- Referensi memakai id baris pembayaran lokal (`BOT-<loan>-<payment_id>`), bukan
  tanggal+nominal. Dulu dua transfer dengan nominal sama di hari yang sama
  dianggap duplikat oleh situs.

---

## Panel admin

Mutation `pembayaranSebagian.catatPembayaranSebagian` memakai fungsi inti yang
sama dengan jalur bot, sehingga angka panel dan bot tidak bisa berbeda.
