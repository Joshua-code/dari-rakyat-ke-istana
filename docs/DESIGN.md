# Dari Rakyat ke Istana: dokumen desain

RPG 2D real-time bergaya rebut lahan, dalam satir *Negeri di Balik Daun*. Semua pemain mulai sebagai **rakyat**: bekerja di bawah pemerintah atau perusahaan dengan gaji tetap, dan **pengangguran** adalah musuh pertama mereka. Setelah memenuhi syarat, pemain memilih jalur:

- **Pejabat**, dengan tangga Lurah → Camat → Bupati → Gubernur → Menteri → **Presiden**. Tugasnya memeras aset pengusaha (dan rakyat) di wilayah kekuasaannya.
- **Pengusaha**, dengan tangga UMKM → Juragan → Direktur → Konglomerat → **Presiden Direktur multinasional**. Tugasnya mengumpulkan harta untuk mengumpulkan lebih banyak harta, lalu memakainya untuk menyerang pejabat dan rakyat.

Rakyat jarang jadi sasaran karena tidak banyak yang bisa diambil: hasil serangan selalu berbanding lurus dengan kekayaan korban.

Semua angka di bawah berasal dari `js/sim/rules.js`, yang menjadi sumber kebenarannya. Satuan waktu: 1 tick = 0,1 detik, dan **1 bulan permainan = 60 detik**.

## Mode

| Mode | Isi |
|---|---|
| **Petualangan** | Kampanye offline 4 bab (sekitar 40 menit dengan bot; lebih lama untuk pemain baru). Simpanan otomatis tiap 30 detik dan di setiap pergantian bab (`drki_kisah`, `drki_kisah_cp`). |
| **Tanding vs Bot** | Aturan sama dengan multipemain: 1 manusia + 3 bot, offline. Simpanan otomatis (`drki_simpan`). |
| **Main Bareng** | Balapan sesi untuk 2–4 manusia, kursi kosong diisi bot, lewat kode room. Host-authoritative di Supabase Realtime. |

Ada dua preset durasi:

| Preset | Bulan maks | Skala syarat | Jeda pemilu | Jeda konsolidasi | Hasil lahan | Median juara (bot) |
|---|---|---|---|---|---|---|
| `normal` | 55 | 1 | 6 mnt | 6,5 mnt | ×1 | 42,5 menit |
| `kilat` | 30 | 0,55 | ×0,67 | ×0,55 | ×1,28 | sekitar 24 menit |

**Menang:** pemain pertama yang mencapai Presiden atau Presiden Direktur. Jika waktu habis, peringkat ditentukan oleh skor kemajuan (`kemajuan × 1000 + kekayaan`).

## Dunia

- Satu peta berukuran 128×96 petak (16 px). Wilayahnya bersarang: **2 provinsi → 4 kabupaten → 8 kecamatan → 16 kelurahan**.
- Ada **64 lahan**: 31 lahan ekonomi (8 sawah, 7 pasar, 7 pabrik, 4 tambang, 3 pelabuhan, 2 bandara) dan 33 kantor pemerintahan (kelurahan sampai provinsi, ditambah Kementerian dan Istana).
- Layanan di peta: papan 📢 LOKER di lahan yang membuka lowongan, 16 pangkalan ojek, 4 BLK (kursus), 2 kantor pinjol, dan 5 halte angkot (2 Daun, perjalanan cepat).
- Gerak diatur dengan **klik atau ketuk**. Pathfinding memakai A* 8 arah tanpa memotong sudut. Kecepatan jalan 4 petak/detik.

## Rebut lahan (walk in & hold)

- Berdiri di cincin lahan sampai bar tangkap penuh. Waktu dasarnya: sawah 8 dtk, pasar 10, pabrik 14, tambang 16, pelabuhan 18, bandara 20, kantor 12–30 dtk.
- Cara merebut lahan:
  - **Lahan kosong atau milik NPC** dibuka dengan membayar izin (50% nilai lahan).
  - **Lahan milik pemain lain** direbut dengan **Beli Paksa**, yaitu membayar 2× nilai (80% dibayarkan ke pemilik lama).
- Jika dua pemain berada di cincin yang sama, terjadi **Sengketa**: hanya penantang terkuat yang maju.
- Lahan tetap milikmu walau kamu pergi. Setiap 5 detik lahan berproduksi, dan tiap karyawan menambah +15%.
- **Anti-bola salju:**
  - Biaya pengamanan dihitung `k·n^1.4`.
  - Lebih dari 8 lahan menambah Sorotan.
  - Batas KPPU: maksimal 12 lahan per pemain.
  - Pengusaha harus menunggu jeda konsolidasi antar-kenaikan pangkat.

## Rakyat

- Lamar di papan LOKER (tahan 4 dtk). Lowongan langka dan diantre NPC penganggur.
- Gaji tetap per bulan (4–9 Daun, tergantung tempat kerja), dibayar kalau kamu **absen** di tempat kerja saat jendela gajian. Bolos 2 kali berarti dipecat.
- Biaya hidup 5 Daun sebulan.
- Pekerjaan bisa hilang karena **PHK Massal**, karena lahan majikan disegel atau direbut, atau karena pengusaha bangkrut.
- Sambil menunggu gajian:
  - **Ojek** mengantar barang A→B (2–4 Daun) dan memberi peluang mendapat Rekaman.
  - **Kursus** di BLK (5 Daun) menambah Pengalaman.
  - **Nongkrong** di kantor atau pasar menambah Koneksi.
- **Saldo negatif berubah menjadi pinjol** dengan bunga 10% per bulan. **Debt collector** NPC mengejarmu; kalau tertangkap, ia mengambil 5 Daun dan membuatmu stun 3 dtk. Bayar di kantor pinjol.
- Pindah jalur:
  - **Pengusaha:** Pengalaman 14 + 45 Daun.
  - **Pejabat (CPNS):** Pengalaman 14 + Koneksi 14 + 36 Daun (termasuk uang pelicin 30), ujian tahan 6 dtk.
- Senjata rakyat adalah **Viralkan** (memerlukan Rekaman): +15 Sorotan dan −6 Suara bagi pelaku. Ada risiko 25% kena pasal karet (dipenjara 8 dtk).

## Pejabat

- Merebut **kantor** memberi yurisdiksi atas wilayah kantor itu.
- Kantor kelurahan dan kecamatan bisa direbut kapan saja. Kantor tingkat **kabupaten ke atas** hanya bisa direbut saat **Pemilu**: setiap 6 menit, buka 80 dtk, dengan pengumuman 30 dtk sebelumnya.
- Syarat Suara per tingkat: 0/15/35/60/90/130. Mahar: 5/10/20/32/45/60.
- Gaji jabatan 6–30 per bulan, dikurangi setoran ke atasan.
- Skill hanya mengenai lahan atau pemain **di dalam yurisdiksi**:

| Skill | CD | Efek |
|---|---|---|
| 💵 Pungli | 20 dtk | Mengambil 10% + 2 dari pemilik (batas per tingkat 4–20). Sorotan +6. |
| 📋 Sidak | 30 dtk | Wind-up 2 dtk. Lahan disegel 30 dtk kecuali pemilik membayar "uang damai" 10%. Sorotan +5. |
| 🧮 Pasal 2/3 | 60 dtk | Minimal Camat. Wind-up **4 dtk** yang terlihat di peta. Menyita lahan, atau korban membayar 40% untuk "mengamankan". Sorotan +15. |
| 🍚 Bansos | 30 dtk | Biaya 20. Suara +6…+20, Sorotan −10. |

## Pengusaha

- Syarat naik pangkat:

| Pangkat | Kekayaan | Syarat lahan |
|---|---|---|
| Juragan | 130 | 2 kecamatan |
| Direktur | 280 | 2 kabupaten |
| Konglomerat | 500 | 2 provinsi |
| Presiden Direktur | 750 | pelabuhan atau bandara + dana ekspansi 120 |

- Skill berjangkauan global dan dibayar dengan Daun:

| Skill | CD | Efek |
|---|---|---|
| 🤝 Suap | 15 dtk | Biaya 8–60 sesuai tingkat sasaran. Membatalkan wind-up pejabat, atau memberi kebal 60 dtk. Sorotan +5. |
| 📈 Akuisisi | 40 dtk | Minimal Juragan. Wind-up 5 dtk. Mengambil lahan lawan dengan harga 1,3× nilai. |
| ✂️ PHK Massal | 60 dtk | Upah karyawan dihemat 40% selama 60 dtk. Karyawan menjadi penganggur. Sorotan +8. |
| 📨 Lapor KPK | 45 dtk | Biaya 28. Sorotan pejabat +20, dan bisa memicu OTT. |

- Pengusaha yang **bangkrut** (2 bulan berturut-turut tanpa satu pun lahan) kembali menjadi rakyat dan harus mencari kerja lagi.

## Sorotan, OTT, perlindungan

- Sorotan mencapai 100 berarti **OTT**: turun satu tingkat, kas disita 50% (pejabat) atau 40% (pengusaha), dan dipenjara 12 dtk. Lahan tidak disita. Sorotan turun 1 setiap 5 dtk.
- Pemimpin klasemen menerima Sorotan ×1,2 karena lebih disorot media. Pemain terbawah mendapat **afirmasi**: Sorotan ×0,7 dan +3 gaji.
- **Perlindungan korban:**
  - kebal 20 dtk setelah diserang;
  - maksimal 4 serangan per 60 dtk;
  - stun atau penjara paling lama 12 dtk.
- Kursi manusia yang diam 90 dtk (hanya online) diambil alih autopilot bot.

## Petualangan

| Bab | Judul | Inti |
|---|---|---|
| 1 | Kampung | Cari kerja, gajian, PHK yang ditulis dalam skenario, debt collector, pilih jalur. |
| 2 | Kota | Satu rival bernama per jalur. |
| 3 | Provinsi | Krisis Sorotan (+35) dan ancaman OTT. |
| 4 | Ibu Kota | Balapan akhir melawan dua rival: Bambang (pejabat) dan Koh Hendra (pengusaha). |

- Rival dibatasi `cap` per bab (tingkat atau pangkat maksimal, `tunda`, `ulangNaik`), sehingga mereka tidak pernah menang sebelum bab 4.
- Sari adalah tokoh kawan (`teman = 0`): ia tidak merebut lahan milik pemain.
- Bot autoplay (`tools/kisah-check.js`) memenangi 20/30 kampanye di jalur pejabat dan 23/30 di jalur pengusaha.

## Arsitektur

```
index.html            layar judul, game, lobi, akhir; tanpa build step
js/sim/rules.js       konstanta + RNG mulberry32 yang bisa diserialisasi (S.rng)
js/sim/map.js         peta, wilayah, 64 lahan, layanan, A*
js/sim/sim.js         createGame/step/cmd/hash: simulasi deterministik 10 Hz, state JSON penuh
js/sim/bots.js        bot per jalur (heuristik, sadar pemilu & Sorotan)
js/campaign.js        4 bab, tokoh, dialog, tujuan, cap rival
js/net/snap.js        keyframe / delta per-field / terapkan / dead reckoning
js/net/room.js        Room Supabase Broadcast + RoomLokal (BroadcastChannel, ?lokal=1)
js/render/sprites.js  sprite Kenney, komposisi karakter, peta statis 2048×1536
js/render/renderer.js kamera, interpolasi, cincin tangkap, telegraf wind-up, minimap
js/ui.js              HUD, skill bar, sheet lahan, dialog, simpan/lanjut, lobi
tools/check.js        uji headless (determinisme, pathing, durasi, balance, jaringan)
tools/kisah-check.js  autoplay kampanye
```

Semua masukan, baik offline maupun online, lewat satu antrean perintah `{seat, type, ...}`, sehingga replay log menghasilkan hash yang identik.

## Jaringan dan kuota Supabase

- **Host menjalankan simulasi.** Klien hanya mengirim perintah, dengan nomor urut per pemain (seq tertinggi menang, kiriman ulang diabaikan).
- **Paket yang dikirim host:**
  - **keyframe** setiap 5 dtk dan saat klien baru masuk (sekitar 6,9 KB);
  - **delta per-field** setiap 3 tick (median 14 B, p99 sekitar 460 B), dan delta kosong tidak dikirim.
- **Di sisi klien:** dead reckoning di sepanjang path, dan avatar sendiri diprediksi.
- **Kuota:** paket Supabase gratis mengizinkan 100 pesan/dtk dan 2 juta pesan/bulan per proyek, dengan payload maksimal 256 KB. Satu broadcast = 1 kirim + 1 per penerima.
  - Room 4 pemain mengirim sekitar 14 pesan/dtk, kira-kira 42 ribu pesan per sesi 50 menit.
  - Artinya sekitar **45 sesi per bulan**, atau sekitar 7 room bersamaan.
  - Kuota ini dibagi dengan proyek konoha-law (Dari Gerobak).
- Channel memakai prefix `drki-<kode>`. Proyek Supabase yang dipakai adalah `axlmcglultvdxuwbspci` dengan kunci publishable.
- Tanpa Supabase, `?lokal=1` menguji dua tab lewat BroadcastChannel.
- Host sebaiknya memakai desktop dengan tab tetap terlihat. Jika tab host di latar belakang, loop mengejar hingga 200 tick per frame. v1 belum mendukung migrasi host.

## Hasil balance (tools/check.js)

300 match bot, preset normal:

| Metrik | Hasil | Target |
|---|---|---|
| Menang jalur pejabat / pengusaha | 48% / 52% | 40–60% |
| Menang per kursi | 22/21/27/30 | 15–35 |
| Rakyat menang | 0% | 0% |
| Median juara | 42,5 menit | 40–55 |
| Selesai sebelum 60 / 30 menit | 89% / 0% | ≥85% / <5% |
| Median pindah jalur | menit 5,1 | 5–9 |
| Serangan ke rakyat | 3% | ≤15% |
| Untung serang rakyat vs lainnya | 0,18× | ≤0,25× |
| Pemimpin di tengah permainan menang | 51% | 50–75% |
| Pemain terbawah di 1/3 permainan finis top-2 | 35% | ≥15% |
| Porsi lahan maksimal satu pemain | 19% | ≤45% |
| Serangan maksimal ke satu pemain dalam 60 dtk | 3 | ≤4 |
| NaN / saldo negatif / unit macet | 0 / 0 / 0 | 0 |
| Waktu per tick | 0,0013 ms | ≤0,2 ms |

Run default memakai 60 match. Pita target "pemimpin menang" diperlebar 2σ sampel di sana (37–88%), supaya hasilnya tidak flaky. Gunakan `--balance` (500 match) untuk target ketat.

```bash
node tools/check.js                 # 60 match, preset normal
node tools/check.js --preset kilat
node tools/check.js --balance       # 500 match
node tools/check.js --metrik '{"UPKEEP_K":1.2}' --n 200   # sapuan konstanta
node tools/kisah-check.js           # autoplay kampanye
```

## Ditunda (bukan v1)

- Gusur, Rekayasa Kasus, Buzzer, Demo/Serikat
- chat
- migrasi host
- peta luar negeri terpisah

## Aset

Sprite dari Kenney (CC0): *Roguelike Modern City* dan *Roguelike Characters*. Lisensinya ada di `assets/kenney/License-*.txt`.
