# Product Sheet — Serum Cerah (FIKTIF)

**Status:** FILE DATA (bukan kode). Dibuat sebelum kickoff 28 Nov 01:00 WIB.
**Dipakai saat kickoff sebagai:** `examples/product-sheet.md` di repo AdPilot.
**Produk FIKTIF — dibuat khusus untuk demo hackathon Agentware.** Tidak ada brand,
produk, toko, nomor registrasi, atau data nyata di dokumen ini. Semua angka
"data internal" di bawah adalah angka karangan untuk demo.

---

## 1. Identitas produk

| | |
|---|---|
| Brand (fiktif) | Cerah Skincare |
| Produk | Serum Cerah — Vitamin C Serum 15% |
| Isi | 30 ml, botol kaca amber + pipet |
| Harga | Rp129.000 / botol |
| Toko (fiktif) | https://serumcerah.example/shop |
| No. registrasi | FIKTIF — produk ini tidak ada dan tidak dijual |

## 2. Kandungan & cara pakai

- **Kandungan utama:** vitamin C 15% (ethyl ascorbic acid), niacinamide 2%,
  hyaluronic acid, vitamin E.
- **Cara pakai:** 2–3 tetes, pagi dan/atau malam, setelah cuci muka sebelum
  pelembap. Pagi hari lanjutkan dengan sunscreen.
- **Cocok untuk:** semua jenis kulit; kulit sensitif disarankan patch test dulu.
- **Tidak mengandung:** pewangi tambahan, alkohol kering, paraben.

## 3. Manfaat yang BOLEH diklaim

(Hanya klaim di bawah ini yang boleh muncul di copy iklan. Semua bersumber dari
lembar ini.)

- Mencerahkan tampilan kulit.
- Membantu meratakan warna kulit.
- Melembapkan kulit.

## 4. Klaim yang DILARANG (policy blocklist)

Copy iklan TIDAK BOLEH mengandung:

- "dijamin" / "guaranteed" / "100% berhasil" — termasuk "hasil dijamin dalam 7 hari".
- "menyembuhkan" / "cure" / klaim medis apa pun.
- Klaim before/after tanpa bukti.
- Klaim yang menyiratkan produk adalah obat atau pengganti perawatan medis.

## 5. Data audiens (fiktif — "data internal brand", survei Okt 2026, n=120 pembeli)

Agen riset HANYA boleh mengutip data di bawah ini + lembar produk ini. Setiap klaim
audiens di rencana kampanye wajib mencatat sumbernya.

### Segmen A — "Skincare enthusiast muda"

- **Profil:** perempuan 20–29 tahun, kota besar, aktif cari serum di marketplace
  dan TikTok/Instagram.
- **Kebutuhan:** kulit kusam karena polusi + begadang; cari serum vitamin C
  pertama yang harganya terjangkau.
- **Perilaku:** bandingkan 2–3 produk sebelum beli; baca review; sensitif harga
  di bawah Rp150.000.
- **Sumber:** survei internal brand Okt 2026 (n=120): 58% pembeli berusia 20–29;
  71% menyebut "harga di bawah Rp150rb" sebagai alasan coba pertama kali.

### Segmen B — "Profesional 30-an, cari perawatan praktis"

- **Profil:** perempuan 30–39 tahun, bekerja, rutinitas skincare singkat
  (3 langkah atau kurang).
- **Kebutuhan:** warna kulit tidak merata + kulit tampak lelah; mau satu serum
  yang "kerjanya jelas" tanpa 5 lapis produk.
- **Perilaku:** beli ulang bila cocok; lebih percaya deskripsi kandungan
  daripada klaim bombastis.
- **Sumber:** survei internal brand Okt 2026 (n=120): 34% pembeli berusia 30–39;
  64% dari mereka menyebut "kandungan jelas" sebagai alasan beli ulang.

## 6. Harga & penawaran (fiktif)

- 1 botol: Rp129.000.
- Gratis ongkir untuk belanja di atas Rp200.000.
- Bundle 2 botol: Rp239.000 (hemat Rp19.000).
- Garansi: tukar baru bila botol rusak saat pengiriman (bukan garansi hasil).

## 7. Aset kreatif yang tersedia (deskripsi — file aset dibuat saat build)

- Foto botol (studio, latar krem) — untuk gambar statis 1080×1080.
- Foto tekstur serum (tetes di punggung tangan).
- Flat lay: botol + sunscreen + pelembap (rutinitas pagi 3 langkah).
- **Tidak ada foto before/after** — sengaja tidak disediakan (klaim visual
  before/after dilarang tanpa bukti).

## 8. Kompetitor generik (konteks pasar, tanpa nama brand nyata)

- Serum vitamin C lokal sejenis: kisaran Rp100.000–Rp200.000 per 30 ml.
- Posisi Serum Cerah: harga bawah-tengah, kandungan 15% + niacinamide 2%
  sebagai pembeda.

## 9. Sumber data

Semua data di lembar ini adalah data fiktif yang dibuat untuk demo: survei
internal (n=120, Okt 2026), harga, dan penawaran adalah karangan. Tidak ada
sumber eksternal yang dikutip — agen tidak boleh mengarang sumber tambahan.

---

## Catatan tim (BUKAN input agen)

- Lembar ini adalah SATU-SATUNYA sumber fakta produk untuk agen. Kalau agen
  mengutip angka/fakta yang tidak ada di sini, guardrail harus menolaknya
  (angka tanpa sumber).
- Harga Rp129.000 (IDR) vs budget iklan $10/hari (USD): budget iklan dalam USD
  karena Meta Ads; harga produk dalam IDR karena brand Indonesia. Keduanya
  benar — jangan "menyeragamkan" mata uangnya.
- File ini + `brief-serum.md` dipindah ke `examples/` repo saat kickoff.
