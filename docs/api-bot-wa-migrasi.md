# Kiriman migrasi dari dashboard bot

Endpoint penerima untuk tombol **Kirim ke situs** di dashboard bot.

**Konteks:** migrasi 13 pinjaman sudah dijalankan dari sisi situs pada
29 November 2026. Endpoint ini bukan jalur migrasi utama -- ia memungkinkan
dashboard memverifikasi bahwa kedua sisi cocok, dan membuat pengiriman ulang
tidak pernah menghasilkan baris ganda.

## Dasar

```
POST https://academic-rooster-210.convex.site/migrasi-bot
Authorization: Bearer <MIGRASI_TOKEN>
Content-Type: application/json
```

Token terpisah dari `BOT_API_KEY`. Kiriman migrasi bisa membuat pinjaman dan
pengguna; bot WhatsApp sehari-hari tidak boleh punya kemampuan itu.

> **Bukan** `/convex/http/migrasi-bot`. Convex tidak memakai prefiks itu; path
> yang didaftarkan langsung menjadi path URL.

## Kiriman

```json
{
  "mode": "kering",
  "pinjaman": [
    {
      "ref": "PGD-20261111-F002",
      "nomor": "6283893026209",
      "nama": "Fauzan Winata",
      "pokok": 1000000,
      "kewajiban": 1300000,
      "cair": "2026-11-11",
      "jatuhTempo": "2026-11-30",
      "status": "aktif"
    }
  ]
}
```

| Field | Wajib | Keterangan |
| --- | --- | --- |
| `mode` | tidak | `kering` (bawaan) atau `tulis` |
| `ref` | ya | nomor referensi, kunci idempotensi |
| `nomor` | ya | nomor WhatsApp, dipakai memetakan pemilik |
| `nama` | tidak | bawaan: nomor |
| `pokok`, `kewajiban` | ya | angka |
| `cair` | ya | `YYYY-MM-DD` WIB -- **tanggal asli**, bukan hari kirim |
| `jatuhTempo` | tidak | `YYYY-MM-DD` WIB; bawaan sama dengan `cair` |
| `status` | tidak | `aktif` (bawaan) atau `lunas` |

Maksimal 500 baris per kiriman. Satu baris cacat menolak **seluruh** kiriman --
lebih baik gagal utuh daripada setengah masuk.

## Balasan mode kering

```json
{
  "ok": true,
  "mode": "kering",
  "penggunaBaru": 0,
  "pinjamanBaru": 0,
  "pinjamanSudahAda": 13,
  "beda": [],
  "rincian": [{ "ref": "...", "userBaru": false, "pinjamanBaru": false, "beda": [] }]
}
```

`beda` berisi pinjaman yang **sudah ada tapi angkanya tidak sama** (pokok atau
status). Kalau tidak kosong, jangan kirim mode tulis -- laporkan dulu.

## Balasan mode tulis

```json
{
  "ok": true,
  "mode": "tulis",
  "penggunaBaru": 0,
  "pinjamanBaru": 0,
  "pinjamanDilewati": 13,
  "angsuranDibuat": 0,
  "userDibuat": [],
  "pinjamanDibuat": [],
  "dilewati": ["PGD-...: sudah ada"]
}
```

## Galat

| Kode | Arti |
| --- | --- |
| 401 | Token tidak sah |
| 400 | Bentuk kiriman salah; pesannya menyebut baris ke berapa |
| 503 | `MIGRASI_TOKEN` belum diset di sisi situs |

## Yang tidak dilakukan endpoint ini

- **Tidak menghitung ulang nominal.** Pokok, kewajiban, tanggal cair, dan jatuh
  tempo dipakai apa adanya dari pengirim. Menghitung ulang dengan tarif acuan
  situs akan menghasilkan nilai mirip tapi tidak sama -- dan yang harus tercatat
  adalah angka yang benar-benar ditagih.
- **Tidak membuat `nasabahProfil`.** NIK tidak dikarang; menyusul saat KYC
  lewat `/bot/kyc`.
- **Tidak menyentuh pinjaman yang sudah ada.** Idempoten per `nomorReferensi`.

## Hasil uji di produksi (29 Nov 2026)

| Uji | Hasil |
| --- | --- |
| Tanpa token | 401 |
| Token salah | 401 |
| Mode kering, 13 baris | `penggunaBaru 0`, `pinjamanBaru 0`, `sudahAda 13`, `beda 0` |
| Mode tulis, 13 baris | 0 dibuat, 13 dilewati, 0 angsuran |
| Jumlah situs setelah tulis | tetap 53 pinjaman, 124 user |