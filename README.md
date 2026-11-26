# Dari Rakyat ke Istana

RPG 2D real-time bergaya rebut lahan, dibungkus satir *Negeri di Balik Daun*. Kamu mulai sebagai rakyat biasa yang bekerja dengan gaji tetap, dan pengangguran adalah musuh pertamamu. Dari sana, pilih jalanmu ke puncak:

- **Pejabat**: Lurah → … → **Presiden**. Peras aset di wilayah kekuasaanmu.
- **Pengusaha**: UMKM → … → **Presiden Direktur multinasional**. Pakai harta untuk mengumpulkan harta.

Mode yang tersedia:

- **Petualangan:** kampanye offline 4 bab dengan simpanan otomatis.
- **Tanding vs Bot**
- **Main Bareng:** 2–4 pemain lewat kode room. Kursi kosong diisi bot.

![Kota](docs/screenshots/1-kota.jpg)
![Pasal 2/3](docs/screenshots/2-pasal23.jpg)

## Menjalankan

Tanpa build step. Sajikan folder ini sebagai situs statis:

```bash
python3 -m http.server 8770
```

Lalu buka `http://localhost:8770`. Untuk menguji Main Bareng tanpa Supabase, buka dua tab dengan `?lokal=1`.

## Uji

```bash
node tools/check.js
```

```bash
node tools/kisah-check.js
```

Aturan, konstanta, arsitektur, kuota jaringan, dan hasil balance ada di [docs/DESIGN.md](docs/DESIGN.md).

## Lisensi aset

Sprite dari [Kenney](https://kenney.nl) (CC0): *Roguelike Modern City* dan *Roguelike Characters*.
