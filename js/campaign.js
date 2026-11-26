/* Dari Rakyat ke Istana — Petualangan: 4 bab di peta yang sama (docs/DESIGN.md §Petualangan).
 * Satu permainan panjang tanpa batas waktu; tiap bab punya dialog, tujuan, dan batas pangkat untuk rival.
 * Dipakai di browser (window.DRKI.kisah) dan Node (require) untuk uji otomatis.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const R = isNode ? require('./sim/rules.js') : root.DRKI.rules;
  const M = isNode ? require('./sim/map.js') : root.DRKI.map;
  const Sim = isNode ? require('./sim/sim.js') : root.DRKI.sim;
  const H = Sim.H;

  // kursi: 0 kamu, 1 Bambang (rival pejabat), 2 Hendra (rival pengusaha), 3 Sari (teman kampung)
  const TOKOH = {
    ibu: ['👵', 'Ibu'], bambang: ['🎖️', 'Bambang'], hendra: ['💼', 'Koh Hendra'], sari: ['🧕', 'Sari'], narator: ['📜', ''], wartawan: ['📰', 'Wartawan "Daun Pos"'], kpk: ['🕵️', 'Penyidik'],
  };
  const lvl = (S, p) => H.lvl(S, p);
  const naik = (S, p) => (p.jalur === 'pejabat' ? lvl(S, p) : p.jalur === 'pengusaha' ? p.pangkat : -1);
  const jalur = (S) => S.players[0].jalur;
  const J = (S, pejabat, pengusaha, rakyat) => (jalur(S) === 'pejabat' ? pejabat : jalur(S) === 'pengusaha' ? pengusaha : rakyat !== undefined ? rakyat : pejabat);

  const BAB = [
    {
      id: 1, judul: 'Kampung', sub: 'Pengangguran adalah musuh pertamamu.',
      cap: { 1: { level: 0, pangkat: 0 }, 2: { level: 0, pangkat: 0 }, 3: { level: -1, pangkat: 0 } },
      intro: [['narator', 'Negeri di Balik Daun. Di kampung Dahanraya, sebuah keluarga menghitung recehan di meja makan.'],
        ['ibu', 'Nak, kontrakan bulan ini belum dibayar. Biaya hidup kita 5 Daun sebulan. Cari kerja, ya.'],
        ['sari', 'Di depan pasar ada papan 📢 LOKER. Antreannya panjang, tapi coba saja. Cepat, sebelum diisi orang lain!']],
      tujuan: [
        { id: 'kerja', teks: 'Dapatkan pekerjaan: datangi papan 📢 LOKER lalu Lamar', ok: (S, p) => p.kerja !== null || p.jalur !== 'rakyat' },
        { id: 'gaji', teks: 'Absen di tempat kerja dan terima gaji pertama', ok: (S, p, f) => !!f.gaji || p.jalur !== 'rakyat' },
        { id: 'bertahan', teks: 'Dirumahkan! Bertahan: ngojek 🛵, kursus 🎓, atau cari kerja lagi', ok: (S, p, f) => (!!f.phk && (p.kerja !== null || p.xp >= 9)) || p.jalur !== 'rakyat', tampil: (S, p, f) => !!f.phk },
        { id: 'jalur', teks: 'Pilih jalanmu: lolos CPNS (jadi pejabat) atau buka usaha (jadi pengusaha)', ok: (S, p) => p.jalur !== 'rakyat' },
      ],
      skenario(S, f, say) {
        const p = S.players[0];
        if (!f.gaji && S.ev.some((e) => e.type === 'gaji' && e.seat === 0)) f.gaji = true;
        if (f.gaji && !f.phk && p.kerja !== null && S.tick > (f.gajiT || (f.gajiT = S.tick)) + 25 * R.HZ) {
          f.phk = true;
          Sim.skenario(S, 'phk', { seat: 0, sebab: 'efisiensi' });
          say([['narator', `Pagi itu, gerbang ${M.plots[S.ev.filter((e) => e.type === 'dipecat').pop()?.plot ?? 0].nama} dirantai. Pengumuman di papan: "efisiensi".`],
            ['sari', 'Kamu juga kena? Jangan diam. Ngojek dulu di pangkalan 🛵, atau ikut kursus di BLK 🎓. Uang habis = pinjol, dan debt collector-nya galak.']]);
        }
        if (p.utang && !f.pinjol) { f.pinjol = true; say([['ibu', 'Nak… ada orang berjaket hitam mencarimu. Katanya dari "Dana Kilat". Lari kalau dia datang, dan cicil utangnya di kantor pinjol 📱.']]); }
        if (!f.saran && p.xp >= 9) { f.saran = true; say([['sari', `Pengalamanmu sudah lumayan. Dua jalan keluar dari kemiskinan di negeri ini: masuk birokrasi lewat CPNS (butuh koneksi & "uang pelicin" ${R.UANG_PELICIN}), atau buka usaha sendiri (sawah/pasar, butuh modal ${R.SYARAT_USAHA.daun}).`]]); }
      },
      outro: (S) => J(S, [['bambang', 'Oh, staf baru? Saya Bambang, sudah lama di kelurahan. Kursi lurah itu… siapa cepat dia dapat. Hehe.']],
        [['hendra', 'Usaha baru, ya? Saya Hendra. Di kota ini semua lahan bagus akhirnya jadi milik saya. Selamat mencoba.']]),
    },
    {
      id: 2, judul: 'Kota', sub: 'Naik satu anak tangga, dan belajar caranya bertahan di atasnya.',
      cap: { 1: { level: 1, pangkat: 0 }, 2: { level: 0, pangkat: 1 }, 3: { level: 0, pangkat: 1 } },
      intro: (S) => J(S, [['narator', 'Kursi-kursi kelurahan diperebutkan. Siapa menduduki kantor, dia menguasai wilayahnya.'], ['bambang', 'Mau jadi Camat? Butuh Suara dan mahar. Rakyat suka bansos, lho.']],
        [['narator', 'Lahan-lahan kota menghasilkan uang, tapi setiap lahan punya "biaya pengamanan". Dan pejabat tahu kamu punya uang.'], ['hendra', 'Kalau disidak, bayar saja damainya. Lebih murah daripada tutup.']]),
      tujuan: (S) => J(S, [
        { id: 'lurah', teks: 'Duduki Kantor Kelurahan: jadi Lurah', ok: (S, p) => lvl(S, p) >= 0 },
        { id: 'peras', teks: 'Gunakan wewenangmu: Pungli atau Sidak sekali', ok: (S, p) => p.catat.serangKe >= 1 },
        { id: 'camat', teks: `Kumpulkan ${R.KANTOR_SUARA[1]} Suara (bansos 🍚) lalu duduki Kantor Kecamatan: jadi Camat`, ok: (S, p) => lvl(S, p) >= 1 },
      ], [
        { id: 'lahan2', teks: 'Kuasai 2 lahan (berdiri di lingkaran halaman)', ok: (S, p) => H.milik(S, p).length >= 2 },
        { id: 'kerja', teks: 'Biarkan lahanmu berproduksi: kumpulkan kekayaan 100', ok: (S, p) => H.kekayaan(S, p) >= 100 },
        { id: 'juragan', teks: 'Naik pangkat jadi Juragan (lahan di 2 kecamatan)', ok: (S, p) => p.pangkat >= 1 },
      ]),
      skenario(S, f, say) {
        const p = S.players[0];
        if (p.jalur === 'pengusaha' && !f.sidak && S.ev.some((e) => e.type === 'tawarDamai' && e.ke === 0)) { f.sidak = true; say([['narator', 'Seorang pejabat menyegel usahamu. Di pojok layar muncul tawaran "uang damai". Bayar, atau biarkan usahamu berhenti 30 detik.']]); }
        if (p.jalur === 'pejabat' && !f.wilayah && lvl(S, p) >= 0) { f.wilayah = true; say([['bambang', 'Selamat, Pak/Bu Lurah. Semua usaha di kelurahanmu kini "wilayahmu". Ketuk usahanya, atau pakai tombol Pungli & Sidak di bawah.']]); }
      },
      outro: (S) => [['narator', 'Kabar keberhasilanmu sampai ke ibu kota provinsi. Begitu juga kabar tentang caramu.']],
    },
    {
      id: 3, judul: 'Provinsi', sub: 'Semakin tinggi kursimu, semakin terang lampu sorotnya.',
      cap: { 1: { level: 3, pangkat: 0 }, 2: { level: 0, pangkat: 3 }, 3: { level: 2, pangkat: 2 } },
      intro: (S) => J(S, [['narator', 'Kantor Bupati dan Gubernur hanya bisa direbut saat PEMILU. Lihat hitung mundurnya di pojok kanan atas.'], ['bambang', 'Provinsi itu panggung besar. Wartawan di mana-mana.']],
        [['narator', 'Untuk jadi Direktur dan Konglomerat, usahamu harus tersebar ke kabupaten dan provinsi lain. Naik angkot 🚌 dari halte.'], ['hendra', 'Ingat: tiap kenaikan pangkat butuh masa konsolidasi.']]),
      tujuan: (S) => J(S, [
        { id: 'bupati', teks: 'Jadi Bupati (rebut Pemkab saat Pemilu)', ok: (S, p) => lvl(S, p) >= 2 },
        { id: 'krisis', teks: 'Krisis! Turunkan Sorotan di bawah 40 tanpa kena OTT', ok: (S, p, f) => !!f.krisis && p.sorotan < 40, tampil: (S, p, f) => !!f.krisis },
        { id: 'gubernur', teks: 'Jadi Gubernur (rebut Kantor Gubernur saat Pemilu)', ok: (S, p) => lvl(S, p) >= 3 },
      ], [
        { id: 'direktur', teks: 'Jadi Direktur (lahan di 2 kabupaten)', ok: (S, p) => p.pangkat >= 2 },
        { id: 'krisis', teks: 'Krisis! Turunkan Sorotan di bawah 40 tanpa kena OTT', ok: (S, p, f) => !!f.krisis && p.sorotan < 40, tampil: (S, p, f) => !!f.krisis },
        { id: 'konglo', teks: 'Jadi Konglomerat (lahan di 2 provinsi)', ok: (S, p) => p.pangkat >= 3 },
      ]),
      skenario(S, f, say) {
        const p = S.players[0];
        if (!f.krisis && naik(S, p) >= (p.jalur === 'pejabat' ? 2 : 2)) {
          f.krisis = true; f.ottAwal = p.catat.ott;
          Sim.skenario(S, 'sorot', { seat: 0, n: 35, msg: `📰 "Daun Pos" memuat laporan investigasi tentang ${p.name}. Sorotan publik melonjak.` });
          say([['wartawan', `Kami punya dokumen. ${p.jalur === 'pejabat' ? 'Setoran dari pengusaha, uang damai sidak…' : 'Izin yang dibeli, pejabat yang disuap…'} Ada komentar?`],
            ['narator', p.jalur === 'pejabat' ? 'Sorotanmu melonjak. Berhenti memeras sebentar, bagikan bansos 🍚, dan tunggu beritanya mereda. Sorotan 100 = OTT.' : 'Sorotanmu melonjak. Kurangi suap, jangan PHK dulu, dan tunggu beritanya mereda. Sorotan 100 = OTT.']]);
        }
        if (f.krisis && p.catat.ott > (f.ottAwal || 0) && !f.ottKata) { f.ottKata = true; say([['kpk', 'Anda ditangkap tangan. Barang bukti disita.'], ['narator', 'OTT. Uangmu disita dan pangkatmu turun. Tapi di negeri ini, karier tidak pernah benar-benar tamat.']]); }
      },
      outro: (S) => [['narator', 'Tinggal satu anak tangga lagi. Dan kedua rivalmu sudah menunggu di ibu kota.']],
    },
    {
      id: 4, judul: 'Ibu Kota', sub: 'Perlombaan terakhir ke puncak.',
      // rival sejalur menyusul setelah beberapa menit, rival jalur lain jauh lebih lambat (sibuk "urusan lain")
      cap: (S) => J(S, { 1: { level: 3, pangkat: 0, tunda: 4 }, 2: { level: 0, pangkat: 3, tunda: 24, ulangNaik: true }, 3: { level: 2, pangkat: 2 } },
        { 1: { level: 3, pangkat: 0, tunda: 14 }, 2: { level: 0, pangkat: 3, tunda: 6, ulangNaik: true }, 3: { level: 2, pangkat: 2 } }),
      intro: (S) => J(S, [['bambang', 'Istana cuma satu kursinya. Saya sudah siapkan Suara. Kamu?'], ['hendra', 'Kalian para pejabat ribut soal Istana. Saya cukup jadi Presiden Direktur. Toh Istana juga bisa dibeli.']],
        [['hendra', 'Presiden Direktur multinasional. Pelabuhan atau bandara, dana ekspansi, dan kekayaan. Siapa duluan?'], ['bambang', 'Pengusaha boleh kaya. Tapi yang menandatangani izinmu tetap saya.']]),
      tujuan: (S) => J(S, [
        { id: 'menteri', teks: 'Jadi Menteri (rebut Kementerian saat Pemilu)', ok: (S, p) => lvl(S, p) >= 4 },
        { id: 'presiden', teks: 'Rebut Istana Negara saat Pemilu: jadi Presiden. Sebelum rivalmu sampai di puncak!', ok: (S, p) => S.winner && S.winner.seat === 0 },
      ], [
        { id: 'laut', teks: 'Kuasai pelabuhan atau bandara: pintu ke luar negeri', ok: (S, p) => H.milik(S, p).some((q) => ['pelabuhan', 'bandara'].includes(M.plots[q.id].jenis)) },
        { id: 'presdir', teks: 'Jadi Presiden Direktur multinasional (dana ekspansi luar negeri). Sebelum rivalmu sampai di puncak!', ok: (S, p) => S.winner && S.winner.seat === 0 },
      ]),
      skenario() {},
      outro: () => [],
    },
  ];

  /** state Petualangan baru */
  function baru(nama, seed) {
    const players = [{ name: nama, bot: false, pid: 'lokal' }, { name: 'Bambang', bot: true, strat: 'pejabat' }, { name: 'Hendra', bot: true, strat: 'pengusaha' }, { name: 'Sari', bot: true, strat: 'pengusaha' }];
    const S = Sim.newState(players, { seed, preset: 'normal', bulan: 999 });
    S.kisah = { bab: 1, f: {}, dialog: [], selesai: false };
    pasangCap(S);
    S.kisah.dialog.push(...isi(BAB[0].intro, S));
    return S;
  }
  const isi = (x, S) => (typeof x === 'function' ? x(S) : x).map(([siapa, teks]) => ({ siapa, teks }));
  function pasangCap(S) {
    const b = BAB[S.kisah.bab - 1], cap = typeof b.cap === 'function' ? b.cap(S) : b.cap;
    for (const seat of [1, 2, 3]) {
      const p = S.players[seat];
      p.mem = p.mem || { target: p.strat, plan: null };
      if (seat === 3) p.mem.teman = 0;   // Sari tidak menyerang kamu
      const c = cap[seat];
      if (c && c.ulangNaik && p.jalur === 'pengusaha') p.naikT = S.tick;   // konsolidasi dimulai lagi
      p.mem.cap = c ? Object.assign({}, c, c.tunda ? { sampai: S.tick + c.tunda * 60 * R.HZ } : {}) : null;
    }
  }
  const tujuan = (S) => { const b = BAB[S.kisah.bab - 1]; return typeof b.tujuan === 'function' ? b.tujuan(S) : b.tujuan; };
  /** dipanggil tiap detik permainan: skenario, cek tujuan, pindah bab. Mengembalikan status untuk UI. */
  function periksa(S) {
    const K = S.kisah; if (!K || K.selesai) return;
    const b = BAB[K.bab - 1], p = S.players[0];
    b.skenario(S, K.f, (lines) => K.dialog.push(...lines.map(([siapa, teks]) => ({ siapa, teks }))));
    const list = tujuan(S);
    for (const t of list) if (!K.f['ok_' + t.id] && t.ok(S, p, K.f) && (!t.tampil || t.tampil(S, p, K.f))) K.f['ok_' + t.id] = S.tick;
    const wajib = list.filter((t) => t.id !== 'bertahan' && t.id !== 'krisis');
    if (wajib.every((t) => K.f['ok_' + t.id]) && b.id < 4) {
      K.dialog.push(...isi(b.outro, S));
      K.bab++; K.f = {}; K.babMulai = S.tick;
      pasangCap(S);
      const nb = BAB[K.bab - 1];
      K.dialog.push({ siapa: 'bab', teks: `Bab ${nb.id}: ${nb.judul}`, sub: nb.sub });
      K.dialog.push(...isi(nb.intro, S));
      K.checkpoint = true;
    }
    if (S.phase === 'end') K.selesai = true;
  }
  function daftarTujuan(S) {
    const K = S.kisah, p = S.players[0];
    return tujuan(S).filter((t) => !t.tampil || t.tampil(S, p, K.f) || K.f['ok_' + t.id]).map((t) => ({ teks: t.teks, ok: !!K.f['ok_' + t.id] }));
  }

  const api = { BAB, TOKOH, baru, periksa, daftarTujuan, pasangCap };
  if (isNode) module.exports = api;
  else (root.DRKI = root.DRKI || {}).kisah = api;
})(typeof window !== 'undefined' ? window : globalThis);
