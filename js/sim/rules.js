/* Dari Rakyat ke Istana — konstanta & tabel aturan (docs/DESIGN.md). Sumber kebenaran angka.
 * Satuan waktu: tick 10 Hz (TICK = 0,1 detik). 1 bulan = 60 detik = 600 tick.
 * Dipakai di browser (window.DRKI.rules) dan Node (require).
 */
(function (root) {
  'use strict';
  const HZ = 10;
  const R = {
    HZ, BULAN: 60 * HZ, SPEED: 4, SPEED_PENAGIH: 3.3, SPEED_NPC: 2.2,
    // durasi sesi (bulan) & preset
    PRESET: {
      normal: { bulan: 55, skala: 1, pemilu: 1, jeda: 1, hasil: 1 },
      kilat: { bulan: 30, skala: 0.55, pemilu: 0.67, jeda: 0.55, hasil: 1.28 },
    },
    // ---------- Rakyat ----------
    GAJI: { kantor: 6, pasar: 5, sawah: 4, pabrik: 8, tambang: 9, pelabuhan: 8, bandara: 8 },
    BIAYA_HIDUP: 5, DAUN_AWAL: 8,
    ABSEN_TAHAN: 2 * HZ, LAMAR_TAHAN: 4 * HZ, LOWONGAN_TIAP: 25 * HZ, BOLOS_MAKS: 2,
    OJEK_UPAH: [2, 4], OJEK_WAKTU: 45 * HZ, OJEK_REKAMAN: 0.25,
    KURSUS_BIAYA: 5, KURSUS_XP: 3, KURSUS_TAHAN: 4 * HZ,
    NONGKRONG_TIAP: 6 * HZ,
    PINJOL_BUNGA: 0.1, PINJOL_BUNGA_MAKS: 5, BANGKRUT_BULAN: 2, PENAGIH_AMBIL: 5, PENAGIH_STUN: 3 * HZ, PENAGIH_JEDA: 10 * HZ,
    SYARAT_USAHA: { xp: 14, daun: 45 },
    SYARAT_CPNS: { xp: 14, koneksi: 14, daun: 36 }, CPNS_TAHAN: 6 * HZ, UANG_PELICIN: 30,
    REKAMAN_MAKS: 3,
    // ---------- Lahan ----------
    // nilai, hasil per bulan, waktu tahan dasar (detik), slot karyawan
    LAHAN: {
      sawah: { nilai: 40, hasil: 7, tahan: 8, slot: 2, nama: 'Sawah' },
      pasar: { nilai: 60, hasil: 10, tahan: 10, slot: 3, nama: 'Pasar' },
      pabrik: { nilai: 100, hasil: 16, tahan: 14, slot: 4, nama: 'Pabrik' },
      tambang: { nilai: 120, hasil: 20, tahan: 16, slot: 3, sorotan: 2, nama: 'Tambang' },
      pelabuhan: { nilai: 160, hasil: 18, tahan: 18, slot: 3, nama: 'Pelabuhan' },
      bandara: { nilai: 180, hasil: 18, tahan: 20, slot: 3, nama: 'Bandara' },
    },
    HASIL_TIAP: 5 * HZ, IZIN: 0.5, REBUT_KALI: 2, REBUT_BAYAR: 0.8, KARYAWAN_BONUS: 0.15,
    UPKEEP_K: 1.0, UPKEEP_P: 1.4, SOROTAN_LAHAN_LEBIH: 8,
    // ---------- Pejabat ----------
    // level kantor: 0 kelurahan, 1 kecamatan, 2 kabupaten, 3 provinsi, 4 kementerian, 5 istana
    JABATAN: ['Lurah', 'Camat', 'Bupati', 'Gubernur', 'Menteri', 'Presiden'],
    KANTOR_NAMA: ['Kantor Kelurahan', 'Kantor Kecamatan', 'Kantor Bupati', 'Kantor Gubernur', 'Kementerian', 'Istana'],
    KANTOR_TAHAN: [12, 16, 20, 24, 26, 30],
    KANTOR_SUARA: [0, 15, 35, 60, 90, 130],
    KANTOR_MAHAR: [5, 10, 20, 32, 45, 60], GAJI_STAF: 8,
    GAJI_PEJABAT: [6, 9, 13, 18, 24, 30],
    SETORAN_ATAS: [2, 4, 7, 11, 16, 0],
    SUARA_BULAN: [1, 2, 3, 4, 5, 0],
    PEMILU_TIAP: 6 * 60 * HZ, PEMILU_LAMA: 80 * HZ, PEMILU_UMUMKAN: 30 * HZ, PEMILU_MIN_LEVEL: 2,
    // ---------- Pengusaha ----------
    PANGKAT_USAHA: ['UMKM', 'Juragan', 'Direktur', 'Konglomerat', 'Presiden Direktur'],
    NAIK_JEDA: 6.5 * 60 * HZ, MAKS_LAHAN: 12,   // konsolidasi: jarak minimal antar-kenaikan pangkat pengusaha (dikali skala preset)
    SYARAT_PANGKAT: [
      null,
      { kekayaan: 130, wilayah: 'kecamatan', n: 2 },
      { kekayaan: 280, wilayah: 'kabupaten', n: 2 },
      { kekayaan: 500, wilayah: 'provinsi', n: 2 },
      { kekayaan: 750, luarNegeri: 1, ekspansi: 120 },
    ],
    // ---------- Skill ----------
    // cd & tahan dalam tick; cost: Daun
    SKILL: {
      // rakyat
      viral: { cd: 20 * HZ, sorotan: 15, suara: -6, karet: 0.25, karetPenjara: 8 * HZ, nama: 'Viralkan', em: '📹' },
      // pejabat
      pungli: { cd: 20 * HZ, ambil: 0.1, dasar: 2, maks: [4, 6, 9, 12, 16, 20], sorotan: 6, nama: 'Pungli', em: '💵' },
      sidak: { cd: 30 * HZ, tahan: 2 * HZ, segel: 30 * HZ, damai: 0.1, damaiWaktu: 8 * HZ, sorotan: 5, nama: 'Sidak', em: '📋' },
      pasal23: { cd: 60 * HZ, tahan: 4 * HZ, potong: 0.3, suap: 0.4, sorotan: 15, minLevel: 1, nama: 'Pasal 2/3', em: '🧮' },
      bansos: { cd: 30 * HZ, biaya: 20, suara: [6, 8, 11, 15, 20, 0], sorotan: -10, nama: 'Bansos', em: '🍚' },
      // pengusaha
      suap: { cd: 15 * HZ, kebal: 60 * HZ, biaya: [8, 14, 22, 32, 45, 60], sorotan: 5, nama: 'Suap', em: '🤝' },
      akuisisi: { cd: 40 * HZ, tahan: 5 * HZ, kali: 1.3, minPangkat: 1, nama: 'Akuisisi', em: '📈' },
      phk: { cd: 60 * HZ, lama: 60 * HZ, hemat: 0.4, sorotan: 8, nama: 'PHK Massal', em: '✂️' },
      lapor: { cd: 45 * HZ, biaya: 28, sorotan: 20, bukti: 10, nama: 'Lapor KPK', em: '📨' },
    },
    // ---------- Sorotan & perlindungan ----------
    SOROTAN_MAKS: 100, SOROTAN_TURUN: 1, SOROTAN_TURUN_TIAP: 5 * HZ, OTT_SITA: [0.5, 0.4], OTT_PENJARA: 12 * HZ, OTT_SISA: 30,
    KEBAL: 20 * HZ, MAKS_SERANG: 4, MAKS_SERANG_JENDELA: 60 * HZ, PENJARA_MAKS: 12 * HZ,
    AFK: 90 * HZ,
    // pengejar: pemimpin lebih disorot media, yang paling tertinggal dapat keringanan ("afirmasi")
    PEMIMPIN_SOROT: 1.2, AFIRMASI: 0.7, AFIRMASI_GAJI: 3,
    // fast travel
    ANGKOT_BIAYA: 2,
  };
  R.skala = (preset) => (R.PRESET[preset] || R.PRESET.normal).skala;

  // RNG deterministik yang bisa diserialisasi (state di S.rng)
  function rng(S) {
    let t = (S.rng = (S.rng + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  R.rng = rng;

  if (typeof module !== 'undefined' && module.exports) module.exports = R;
  else (root.DRKI = root.DRKI || {}).rules = R;
})(typeof window !== 'undefined' ? window : globalThis);
