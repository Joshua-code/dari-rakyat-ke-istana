/* Dari Rakyat ke Istana — simulasi deterministik 10 Hz (docs/DESIGN.md).
 * Semua state ada di S (JSON murni, termasuk RNG), jadi bisa diserialisasi, dikirim host, dan diputar ulang.
 * Masukan pemain & bot lewat satu antrean perintah: cmd({seat, type, ...}). Tidak menyentuh DOM.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const R = isNode ? require('./rules.js') : root.DRKI.rules;
  const M = isNode ? require('./map.js') : root.DRKI.map;
  const rng = R.rng;
  const PL = M.plots, LY = M.layanan;
  const EKONOMI = ['sawah', 'pasar', 'pabrik', 'tambang', 'pelabuhan', 'bandara'];
  const NAMA_JALUR = { rakyat: 'Rakyat', pejabat: 'Pejabat', pengusaha: 'Pengusaha' };

  // ---------- state awal ----------
  /**
   * players: [{name, bot, pid?, strat?}] (maks 4; sisanya bot). opts: seed, preset ('normal'|'kilat'), spawn? (seat→[x,y]).
   */
  function newState(players, opts = {}) {
    const preset = R.PRESET[opts.preset] ? opts.preset : 'normal';
    const S = {
      v: 1, tick: 0, rng: (opts.seed >>> 0) || 1, preset, skala: R.PRESET[preset].skala, bulanMaks: opts.bulan || R.PRESET[preset].bulan,
      pemiluTiap: Math.round(R.PEMILU_TIAP * R.PRESET[preset].pemilu), jedaSkala: R.PRESET[preset].jeda, hasilSkala: R.PRESET[preset].hasil || 1,
      phase: 'play', winner: null, players: [], plots: [], penagih: [], pending: [], tawar: [], pemilu: null, afk: !!opts.afk,
      log: [], logN: 0, ev: [], evN: 0, stats: {}, cmdq: [], nextAid: 1,
    };
    const startKel = [5, 6, 9, 10];
    players.forEach((pl, seat) => {
      const K = M.kel[startKel[seat % 4]];
      const sp = opts.spawn && opts.spawn[seat] ? opts.spawn[seat] : [K.x0 + 16.5, K.y0 + 12.5];
      S.players.push({
        seat, name: pl.name, bot: !!pl.bot, pid: pl.pid || null, strat: pl.strat || null, afk: false, lastCmd: 0,
        jalur: 'rakyat', pangkat: 0, kantor: null,
        daun: R.DAUN_AWAL, xp: 0, koneksi: 0, rekaman: 1, sorotan: 0, suara: 0, utang: 0,
        kerja: null, absen: false, bolos: 0,
        x: sp[0], y: sp[1], path: [], aksi: null, tahan: null, arah: 1,
        stun: 0, penjara: 0, kebal: 0, hits: [], cd: {}, kebalSuap: {}, lastHit: null, suapDari: {}, ojek: null, phk: 0,
        catat: { pindahT: null, maksLevel: -1, ott: 0, serangKe: 0, serangKeRakyat: 0, untungRakyat: 0, untungLain: 0, diserang: 0, utangT: 0, gig: 0 },
      });
    });
    PL.forEach((p) => {
      const kerjaTempat = p.jenis !== 'kantor' || p.level <= 2;
      const slot = p.jenis === 'kantor' ? (p.level <= 2 ? 3 : 0) : R.LAHAN[p.jenis].slot;
      S.plots.push({ id: p.id, owner: p.jenis === 'kantor' ? null : 'npc', segel: 0, slot, npcKerja: kerjaTempat ? Math.max(0, slot - (rngInt(S, 3) === 0 ? 1 : 0)) : 0,
        lowongan: 0, lowonganT: 0, pekerja: [] });
    });
    // lowongan awal: pengangguran sudah antre sejak hari pertama
    for (let k = 0; k < 10; k++) bukaLowongan(S);
    return S;
  }
  function rngInt(S, n) { return Math.floor(rng(S) * n); }

  // ---------- util ----------
  const P = (S, seat) => S.players[seat];
  const lvl = (S, p) => (p.kantor !== null ? PL[p.kantor].level : -1);
  const kekayaan = (S, p) => p.daun - p.utang + S.plots.reduce((s, q) => s + (q.owner === p.seat && PL[q.id].jenis !== 'kantor' ? R.LAHAN[PL[q.id].jenis].nilai : 0), 0);
  const milik = (S, p) => S.plots.filter((q) => q.owner === p.seat && PL[q.id].jenis !== 'kantor');
  const tile = (p) => [Math.floor(p.x), Math.floor(p.y)];
  const diRing = (p, plot) => { const [x, y] = tile(p); return M.inRect(PL[plot].ring, x, y); };
  const dekatLayanan = (p, l) => Math.abs(p.x - (l.x + 0.5)) <= 1.6 && Math.abs(p.y - (l.y + 0.5)) <= 1.6;
  const lumpuh = (S, p) => p.stun > S.tick || p.penjara > S.tick;
  const segel = (S, q) => q.segel > S.tick;
  const pemiluBuka = (S) => S.pemilu && S.tick >= S.pemilu.mulai && S.tick < S.pemilu.selesai;
  function log(S, msg, extra) { S.log.push(Object.assign({ n: ++S.logN, t: S.tick, msg }, extra || {})); if (S.log.length > 60) S.log.shift(); }
  function ev(S, type, data) { S.ev.push(Object.assign({ n: ++S.evN, type, t: S.tick }, data || {})); if (S.ev.length > 40) S.ev.shift(); }
  const st = (S, k, n = 1) => { S.stats[k] = (S.stats[k] || 0) + n; };
  function float(S, x, y, text, warna) { ev(S, 'teks', { x, y, text, warna }); }
  const rp = (n) => Math.round(n);

  /** wilayah (jurisdiksi) pejabat: true kalau kelurahan k di bawah kantornya */
  function wilayah(S, p, k) {
    if (p.jalur !== 'pejabat' || p.kantor === null) return false;
    const pk = PL[p.kantor];
    return M.dalamWilayah(pk.level, pk.kel, k);
  }
  /** target pemain ada di wilayah pejabat: posisinya, atau memiliki lahan di wilayah itu */
  function targetDiWilayah(S, pj, t) {
    if (wilayah(S, pj, M.kelAt(t.x, t.y))) return true;
    return S.plots.some((q) => q.owner === t.seat && wilayah(S, pj, PL[q.id].kel));
  }
  function bolehSerang(S, t) {
    if (t.kebal > S.tick) return false;
    const awal = S.tick - R.MAKS_SERANG_JENDELA;
    t.hits = t.hits.filter((h) => h > awal);
    return t.hits.length < R.MAKS_SERANG;
  }
  function kenaSerang(S, t, dari, nilai) {
    t.kebal = S.tick + R.KEBAL; t.hits.push(S.tick); t.lastHit = { seat: dari.seat, t: S.tick };
    t.catat.maxHits = Math.max(t.catat.maxHits || 0, t.hits.filter((h) => h > S.tick - R.MAKS_SERANG_JENDELA).length);
    t.catat.diserang++; dari.catat.serangKe++;
    if (t.jalur === 'rakyat') { dari.catat.serangKeRakyat++; dari.catat.untungRakyat += nilai; } else dari.catat.untungLain += nilai;
    st(S, 'serangan'); if (t.jalur === 'rakyat') st(S, 'serangan_rakyat');
  }
  const afirmasi = (S, p) => (S.tertinggal === p.seat ? R.AFIRMASI : 1);
  function sorot(S, p, n) {
    if (p.jalur === 'rakyat') return;
    if (n > 0 && S.pemimpin === p.seat) n *= R.PEMIMPIN_SOROT;
    p.sorotan = Math.max(0, Math.min(R.SOROTAN_MAKS, p.sorotan + n));
    if (p.sorotan >= R.SOROTAN_MAKS) cekOTT(S, p);
  }
  function bayar(S, dari, n, ke) {
    n = Math.max(0, rp(n));
    dari.daun -= n;
    if (ke) ke.daun += n;
    return n;
  }

  // ---------- lowongan kerja ----------
  function tempatKerja(q) { const p = PL[q.id]; return q.slot > 0 && (p.jenis !== 'kantor' || p.level <= 2); }
  function bukaLowongan(S) {
    const cand = S.plots.filter((q) => tempatKerja(q) && q.lowongan < 2 && q.npcKerja + q.pekerja.length + q.lowongan < q.slot + 1 && !segel(S, q));
    if (!cand.length) return;
    const q = cand[rngInt(S, cand.length)];
    if (q.npcKerja > 0 && q.npcKerja + q.pekerja.length >= q.slot) q.npcKerja--;   // ada yang pensiun/pindah
    q.lowongan++; q.lowonganT = S.tick;
  }
  function pecat(S, q, sebab) {
    for (const seat of q.pekerja.slice()) {
      const p = P(S, seat);
      p.kerja = null; p.absen = false; p.bolos = 0;
      log(S, `😔 ${p.name} kehilangan pekerjaan di ${PL[q.id].nama} (${sebab}).`, { seat });
      ev(S, 'dipecat', { seat, plot: q.id, sebab }); st(S, 'phk_pemain');
    }
    q.pekerja = [];
  }

  // ---------- perintah ----------
  /** Masukkan perintah ke antrean (diproses di awal tick berikutnya). */
  function cmd(S, c) {
    if (!c || c.seat === undefined || !S.players[c.seat]) return false;
    S.cmdq.push(Object.assign({}, c, { t: S.tick + 1 }));
    return true;
  }
  function jalankanPerintah(S, c) {
    const p = P(S, c.seat);
    if (!p || S.phase !== 'play') return;
    if (!c.bot) { p.lastCmd = S.tick; if (p.afk) { p.afk = false; p.bot = false; log(S, `${p.name} kembali memegang kendali.`); } }
    if (c.type === 'move') { if (!lumpuh(S, p)) jalan(S, p, c.x, c.y, null); return; }
    if (c.type === 'goto') { if (!lumpuh(S, p)) menuju(S, p, c); return; }
    if (c.type === 'skill') { skill(S, p, c.id, c.target); return; }
    if (c.type === 'naik') { naikPangkat(S, p); return; }
    if (c.type === 'damai') { terimaDamai(S, p, c.id); return; }
    if (c.type === 'suapBatal') { suapBatal(S, p, c.id); return; }
    if (c.type === 'stop') { p.path = []; p.aksi = null; p.tahan = null; return; }
  }
  function jalan(S, p, x, y, aksi) {
    const path = M.path(p.x, p.y, x, y);
    p.tahan = null; p.aksi = aksi;
    p.path = path || [];
    if (!path) p.aksi = null;
  }
  /** goto: {plot|layanan, act, ke?} — jalan ke titik interaksi lalu mulai aksi */
  function menuju(S, p, c) {
    let tx, ty;
    if (c.plot !== undefined && PL[c.plot]) { tx = PL[c.plot].pintu.x; ty = PL[c.plot].pintu.y; }
    else if (c.layanan !== undefined && LY[c.layanan]) { tx = LY[c.layanan].x; ty = LY[c.layanan].y; }
    else return;
    jalan(S, p, tx + 0.5, ty + 0.5, { act: c.act, plot: c.plot, layanan: c.layanan, ke: c.ke });
    if (!p.path.length) mulaiAksi(S, p);
  }

  // ---------- aksi di tempat ----------
  function syaratTangkap(S, p, plotId) {
    const pm = PL[plotId], q = S.plots[plotId];
    if (pm.jenis === 'kantor') {
      if (p.jalur !== 'pejabat') return { ok: false, why: 'Hanya pejabat yang bisa menduduki kantor.' };
      const cur = lvl(S, p), L = pm.level;
      if (q.owner === p.seat) return { ok: false, why: 'Kantor ini sudah milikmu.' };
      if (L !== cur + 1) return { ok: false, why: `Jabatanmu harus ${cur + 1 >= 0 ? R.JABATAN[L - 1] || 'staf' : 'staf'} dulu untuk menduduki ${R.KANTOR_NAMA[L]}.` };
      if (L >= R.PEMILU_MIN_LEVEL && !pemiluBuka(S)) return { ok: false, why: 'Kantor ini hanya bisa direbut saat Pemilu.' };
      const suara = Math.ceil(R.KANTOR_SUARA[L] * S.skala), mahar = Math.ceil(R.KANTOR_MAHAR[L] * S.skala * afirmasi(S, p));
      if (p.suara < suara) return { ok: false, why: `Butuh ${suara} Suara (punya ${Math.floor(p.suara)}).` };
      if (typeof q.owner === 'number' && P(S, q.owner).suara >= p.suara) return { ok: false, why: `${P(S, q.owner).name} punya Suara lebih banyak.` };
      if (p.daun < mahar) return { ok: false, why: `Butuh mahar ${mahar} Daun.` };
      return { ok: true, need: R.KANTOR_TAHAN[L] * R.HZ, biaya: mahar, mode: 'kantor' };
    }
    const L = R.LAHAN[pm.jenis];
    if (q.owner === p.seat) return { ok: false, why: 'Lahan ini sudah milikmu.' };
    if (p.jalur === 'pejabat') return { ok: false, why: 'Pejabat tidak berbisnis… secara resmi.' };
    if (milik(S, p).length >= R.MAKS_LAHAN) return { ok: false, why: `KPPU: batas monopoli ${R.MAKS_LAHAN} lahan per pengusaha.` };
    if (p.jalur === 'rakyat') {
      if (!['sawah', 'pasar'].includes(pm.jenis) || typeof q.owner === 'number') return { ok: false, why: 'Mulailah dari sawah atau pasar yang belum dimiliki pemain.' };
      if (p.xp < R.SYARAT_USAHA.xp || p.daun < R.SYARAT_USAHA.daun) return { ok: false, why: `Buka usaha butuh Pengalaman ${R.SYARAT_USAHA.xp} dan ${R.SYARAT_USAHA.daun} Daun.` };
    }
    if (typeof q.owner === 'number') {
      const biaya = L.nilai * R.REBUT_BAYAR;
      if (p.daun < biaya) return { ok: false, why: `Butuh ${rp(biaya)} Daun untuk membeli paksa.` };
      return { ok: true, need: L.tahan * R.HZ * R.REBUT_KALI, biaya: rp(biaya), mode: 'rebut' };
    }
    const izin = L.nilai * R.IZIN * afirmasi(S, p);
    if (p.daun < izin) return { ok: false, why: `Butuh ${rp(izin)} Daun untuk izin.` };
    return { ok: true, need: L.tahan * R.HZ, biaya: rp(izin), mode: 'izin' };
  }
  function mulaiAksi(S, p) {
    const a = p.aksi; if (!a) return;
    const tolak = (why) => { p.aksi = null; ev(S, 'tolak', { seat: p.seat, why }); };
    if (a.act === 'tangkap') {
      if (!diRing(p, a.plot)) return tolak('Masuk ke lingkaran halaman dulu.');
      const s = syaratTangkap(S, p, a.plot);
      if (!s.ok) return tolak(s.why);
      if (s.mode === 'kantor') bayar(S, p, s.biaya, null);   // mahar dibayar di muka
      p.tahan = { act: 'tangkap', plot: a.plot, t: 0, need: s.need, biaya: s.mode === 'kantor' ? 0 : s.biaya, mode: s.mode };
      ev(S, 'mulaiTangkap', { seat: p.seat, plot: a.plot });
      return;
    }
    if (a.act === 'lamar') {
      const q = S.plots[a.plot];
      if (p.jalur !== 'rakyat') return tolak('Hanya rakyat yang melamar kerja.');
      if (p.kerja !== null) return tolak('Kamu sudah bekerja.');
      if (!q.lowongan) return tolak('Tidak ada lowongan di sini.');
      p.tahan = { act: 'lamar', plot: a.plot, t: 0, need: R.LAMAR_TAHAN }; return;
    }
    if (a.act === 'absen') {
      if (p.kerja !== a.plot) return tolak('Ini bukan tempat kerjamu.');
      if (segel(S, S.plots[a.plot])) return tolak('Tempat kerjamu sedang disegel.');
      if (p.absen) return tolak('Kamu sudah absen bulan ini.');
      p.tahan = { act: 'absen', plot: a.plot, t: 0, need: R.ABSEN_TAHAN }; return;
    }
    if (a.act === 'nongkrong') {
      if (p.jalur !== 'rakyat') return tolak('Nongkrong untuk rakyat yang cari koneksi.');
      p.tahan = { act: 'nongkrong', plot: a.plot, t: 0, need: R.NONGKRONG_TIAP, ulang: true }; return;
    }
    if (a.act === 'cpns') {
      const pm = PL[a.plot];
      if (pm.jenis !== 'kantor' || pm.level !== 0) return tolak('Seleksi CPNS ada di kantor kelurahan.');
      if (p.jalur !== 'rakyat') return tolak('Kamu bukan rakyat biasa lagi.');
      const sy = R.SYARAT_CPNS;
      if (p.xp < sy.xp || p.koneksi < sy.koneksi || p.daun < sy.daun) return tolak(`CPNS butuh Pengalaman ${sy.xp}, Koneksi ${sy.koneksi}, dan ${sy.daun} Daun uang pelicin.`);
      p.tahan = { act: 'cpns', plot: a.plot, t: 0, need: R.CPNS_TAHAN }; return;
    }
    const l = a.layanan !== undefined ? LY[a.layanan] : null;
    if (a.act === 'kursus') {
      if (!l || l.jenis !== 'blk') return tolak('Kursus ada di BLK.');
      if (p.daun < R.KURSUS_BIAYA) return tolak(`Kursus butuh ${R.KURSUS_BIAYA} Daun.`);
      p.tahan = { act: 'kursus', layanan: l.id, t: 0, need: R.KURSUS_TAHAN }; return;
    }
    if (a.act === 'ojek') {
      if (!l || l.jenis !== 'ojek') return tolak('Order ojek diambil di pangkalan.');
      if (p.jalur !== 'rakyat') return tolak('Ngojek untuk rakyat.');
      if (p.ojek) return tolak('Selesaikan order yang sekarang dulu.');
      const tujuan = PL.filter((pm) => Math.abs(pm.pintu.x - l.x) + Math.abs(pm.pintu.y - l.y) > 14 && Math.abs(pm.pintu.x - l.x) + Math.abs(pm.pintu.y - l.y) < 55);
      const d = tujuan[rngInt(S, tujuan.length)];
      const jarak = Math.abs(d.pintu.x - l.x) + Math.abs(d.pintu.y - l.y);
      p.ojek = { ke: d.id, until: S.tick + R.OJEK_WAKTU, upah: jarak > 35 ? R.OJEK_UPAH[1] : R.OJEK_UPAH[0] + 1 };
      p.aksi = null;
      ev(S, 'ojek', { seat: p.seat, ke: d.id });
      log(S, `🛵 ${p.name} dapat order: antar ke ${d.nama}.`, { seat: p.seat, pv: true });
      return;
    }
    if (a.act === 'bayar') {
      if (!l || l.jenis !== 'pinjol') return tolak('Bayar utang di kantor pinjol.');
      if (!p.utang) return tolak('Kamu tidak punya utang.');
      const n = Math.min(p.daun, p.utang);
      if (n <= 0) return tolak('Tidak ada uang untuk mencicil.');
      p.daun -= n; p.utang -= n; p.aksi = null;
      log(S, `📱 ${p.name} mencicil pinjol ${n} Daun${p.utang ? ` (sisa ${p.utang})` : ' — LUNAS'}.`, { seat: p.seat });
      if (!p.utang) S.penagih = S.penagih.filter((g) => g.seat !== p.seat);
      return;
    }
    if (a.act === 'angkot') {
      if (!l || l.jenis !== 'halte') return tolak('Naik angkot dari halte.');
      const ke = LY[a.ke];
      if (!ke || ke.jenis !== 'halte' || ke.id === l.id) return tolak('Pilih halte tujuan.');
      if (p.daun < R.ANGKOT_BIAYA) return tolak(`Ongkos angkot ${R.ANGKOT_BIAYA} Daun.`);
      p.tahan = { act: 'angkot', layanan: l.id, ke: ke.id, t: 0, need: 2 * R.HZ }; return;
    }
    p.aksi = null;
  }
  function selesaiAksi(S, p) {
    const h = p.tahan; p.tahan = h.ulang ? Object.assign({}, h, { t: 0 }) : null;
    if (!h.ulang) p.aksi = null;
    if (h.act === 'tangkap') return selesaiTangkap(S, p, h);
    if (h.act === 'lamar') {
      const q = S.plots[h.plot];
      if (!q.lowongan) { ev(S, 'tolak', { seat: p.seat, why: 'Lowongan sudah diisi orang lain.' }); return; }
      q.lowongan--; q.pekerja.push(p.seat); p.kerja = h.plot; p.absen = true; p.bolos = 0;
      log(S, `👷 ${p.name} diterima bekerja di ${PL[h.plot].nama}.`, { seat: p.seat });
      ev(S, 'kerja', { seat: p.seat, plot: h.plot });
      return;
    }
    if (h.act === 'absen') { p.absen = true; p.xp += 1; float(S, p.x, p.y - 1, '✔ Absen', '#4ade80'); return; }
    if (h.act === 'nongkrong') { p.koneksi += 1; float(S, p.x, p.y - 1, '+1 Koneksi', '#93c5fd'); if (p.koneksi % 3 === 0 && p.rekaman < R.REKAMAN_MAKS && rng(S) < 0.3) p.rekaman++; return; }
    if (h.act === 'kursus') { p.daun -= R.KURSUS_BIAYA; p.xp += R.KURSUS_XP; float(S, p.x, p.y - 1, `+${R.KURSUS_XP} Pengalaman`, '#fde047'); return; }
    if (h.act === 'cpns') {
      bayar(S, p, R.UANG_PELICIN, null);
      ganti(S, p, 'pejabat');
      p.suara = 3;
      log(S, `🎖️ ${p.name} lolos seleksi CPNS (setelah "uang pelicin"). Kini staf yang mengincar kursi Lurah.`, { seat: p.seat });
      return;
    }
    if (h.act === 'angkot') {
      const ke = LY[h.ke];
      p.daun -= R.ANGKOT_BIAYA; p.x = ke.x + 0.5; p.y = ke.y + 1.5; p.path = [];
      ev(S, 'angkot', { seat: p.seat, ke: ke.id }); return;
    }
  }
  function ganti(S, p, jalur) {
    if (p.kerja !== null) { const q = S.plots[p.kerja]; q.pekerja = q.pekerja.filter((s) => s !== p.seat); q.npcKerja = Math.min(q.slot, q.npcKerja + 1); p.kerja = null; }
    p.jalur = jalur; p.pangkat = 0; p.ojek = null;
    if (p.catat.pindahT === null && jalur !== 'rakyat') p.catat.pindahT = S.tick;
    ev(S, 'jalur', { seat: p.seat, jalur });
  }
  function selesaiTangkap(S, p, h) {
    const q = S.plots[h.plot], pm = PL[h.plot];
    const s = h.mode === 'kantor' ? { ok: true } : syaratTangkap(S, p, h.plot);
    if (!s.ok) { ev(S, 'tolak', { seat: p.seat, why: s.why }); return; }
    if (h.mode !== 'kantor') h.biaya = s.biaya;   // harga terkini (bisa berubah selama menahan)
    if (pm.jenis === 'kantor') {
      const lama = q.owner;
      if (typeof lama === 'number') {
        const L = P(S, lama);
        L.kantor = null;
        log(S, `🗳️ ${L.name} kehilangan kursi ${pm.nama}.`, { seat: lama });
        ev(S, 'lengser', { seat: lama, plot: h.plot });
      }
      if (p.kantor !== null) S.plots[p.kantor].owner = null;
      q.owner = p.seat; p.kantor = h.plot;
      p.catat.maksLevel = Math.max(p.catat.maksLevel, pm.level);
      log(S, `🎖️ ${p.name} kini ${R.JABATAN[pm.level]} (${pm.nama}).`, { seat: p.seat });
      ev(S, 'tangkap', { seat: p.seat, plot: h.plot });
      if (pm.level === 5) menang(S, p, 'Presiden Negeri di Balik Daun');
      return;
    }
    if (p.jalur === 'rakyat') { ganti(S, p, 'pengusaha'); log(S, `🏪 ${p.name} membuka usaha pertamanya. Kini pengusaha UMKM.`, { seat: p.seat }); }
    const lama = q.owner;
    if (typeof lama === 'number') {
      bayar(S, p, h.biaya, P(S, lama));
      log(S, `🏗️ ${p.name} membeli paksa ${pm.nama} dari ${P(S, lama).name} (${h.biaya} Daun).`, { seat: p.seat });
      ev(S, 'rebut', { seat: p.seat, dari: lama, plot: h.plot });
    } else {
      bayar(S, p, h.biaya, null);
      log(S, `🏗️ ${p.name} menguasai ${pm.nama} (izin ${h.biaya} Daun).`, { seat: p.seat });
    }
    q.owner = p.seat;
    ev(S, 'tangkap', { seat: p.seat, plot: h.plot });
    st(S, 'lahan_ditangkap');
  }

  // ---------- skill ----------
  function siap(S, p, id) { return !(p.cd[id] > S.tick); }
  function skill(S, p, id, target) {
    const K = R.SKILL[id];
    const tolak = (why) => { ev(S, 'tolak', { seat: p.seat, why }); return false; };
    if (!K) return false;
    if (lumpuh(S, p)) return tolak('Kamu sedang tidak bisa bergerak.');
    if (!siap(S, p, id)) return tolak(`${K.nama} belum siap.`);
    const L = lvl(S, p);
    if (id === 'viral') {
      if (p.jalur !== 'rakyat') return tolak('Viral adalah senjata rakyat.');
      if (p.rekaman < 1) return tolak('Kamu tidak punya rekaman.');
      let t = null;
      if (p.lastHit && S.tick - p.lastHit.t < 30 * R.HZ) t = P(S, p.lastHit.seat);
      if (target !== undefined && target !== null && S.players[target] && S.players[target].jalur !== 'rakyat') t = P(S, target);
      if (!t) t = S.players.find((q) => q.jalur === 'pejabat' && wilayah(S, q, M.kelAt(p.x, p.y)));
      if (!t) return tolak('Tidak ada oknum yang bisa diviralkan di sini.');
      p.rekaman--; p.cd.viral = S.tick + K.cd;
      sorot(S, t, K.sorotan); t.suara = Math.max(0, t.suara + K.suara);
      log(S, `📹 ${p.name} memviralkan ${t.name}! Sorotan +${K.sorotan}.`, { seat: p.seat });
      ev(S, 'skill', { id, from: p.seat, to: t.seat });
      st(S, 'viral');
      if (rng(S) < K.karet) { p.penjara = S.tick + K.karetPenjara; p.path = []; p.tahan = null; log(S, `⚖️ ${p.name} dilaporkan balik dengan pasal karet. Ditahan sebentar.`, { seat: p.seat }); ev(S, 'penjara', { seat: p.seat, sebab: 'karet' }); st(S, 'karet'); }
      cekOTT(S, t);
      return true;
    }
    if (['pungli', 'sidak', 'pasal23', 'bansos'].includes(id)) {
      if (p.jalur !== 'pejabat') return tolak('Itu skill pejabat.');
      if (id !== 'bansos' && p.kantor === null) return tolak('Duduki kantor dulu untuk punya wilayah.');
      if (id === 'pasal23' && L < K.minLevel) return tolak('Pasal 2/3 butuh jabatan Camat ke atas.');
    }
    if (['suap', 'akuisisi', 'phk', 'lapor'].includes(id)) {
      if (p.jalur !== 'pengusaha') return tolak('Itu skill pengusaha.');
      if (id === 'akuisisi' && p.pangkat < K.minPangkat) return tolak('Akuisisi butuh pangkat Juragan.');
    }
    if (id === 'bansos') {
      const biaya = Math.ceil(K.biaya * Math.max(1, L + 1) * 0.6 + 8);
      if (p.daun < biaya) return tolak(`Bansos butuh ${biaya} Daun.`);
      bayar(S, p, biaya, null); p.suara += K.suara[Math.max(0, L)] || K.suara[0]; sorot(S, p, K.sorotan);
      p.cd.bansos = S.tick + K.cd;
      log(S, `🍚 ${p.name} membagikan bansos. Suara naik.`, { seat: p.seat });
      ev(S, 'skill', { id, from: p.seat }); return true;
    }
    if (id === 'pungli') {
      const t = S.players[target];
      if (!t || t === p) return tolak('Pilih orang.');
      if (!targetDiWilayah(S, p, t)) return tolak(`${t.name} di luar wilayahmu.`);
      if (t.kebalSuap[p.seat] > S.tick) return tolak(`${t.name} sudah "menyetor" padamu.`);
      if (!bolehSerang(S, t)) return tolak(`${t.name} baru saja diperas. Tunggu sebentar.`);
      const n = Math.max(0, Math.min(t.daun, K.maks[Math.max(0, L)], Math.floor(t.daun * K.ambil) + (t.jalur === 'rakyat' ? 0 : K.dasar)));
      bayar(S, t, n, p); sorot(S, p, K.sorotan); p.cd.pungli = S.tick + K.cd;
      kenaSerang(S, t, p, n);
      log(S, `💵 ${p.name} memungli ${t.name}: ${n} Daun.`, { seat: p.seat });
      ev(S, 'skill', { id, from: p.seat, to: t.seat, n }); float(S, t.x, t.y - 1, `−${n} pungli`, '#f87171');
      st(S, 'pungli', n); cekOTT(S, p);
      return true;
    }
    if (id === 'sidak' || id === 'pasal23') {
      const q = S.plots[target], pm = PL[target];
      if (!q || pm.jenis === 'kantor') return tolak('Pilih lahan usaha.');
      if (!wilayah(S, p, pm.kel)) return tolak(`${pm.nama} di luar wilayahmu.`);
      if (q.owner === 'negara') return tolak('Lahan ini sudah disita negara.');
      if (id === 'sidak' && segel(S, q)) return tolak('Lahan ini sudah disegel.');
      if (typeof q.owner === 'number') {
        const o = P(S, q.owner);
        if (o.kebalSuap[p.seat] > S.tick) return tolak(`${o.name} sudah "menyetor" padamu.`);
        if (!bolehSerang(S, o)) return tolak(`${o.name} baru saja diserang. Tunggu sebentar.`);
      }
      if (S.pending.some((x) => x.plot === target)) return tolak('Lahan ini sedang diproses.');
      p.cd[id] = S.tick + K.cd;
      S.pending.push({ id: S.nextAid++, skill: id, from: p.seat, plot: target, at: S.tick + K.tahan, owner: q.owner });
      sorot(S, p, Math.round(K.sorotan / 2));
      ev(S, 'windup', { id, from: p.seat, plot: target, at: S.tick + K.tahan });
      log(S, `${K.em} ${p.name} memulai ${K.nama} terhadap ${pm.nama}${typeof q.owner === 'number' ? ` (${P(S, q.owner).name})` : ''}…`, { seat: p.seat });
      return true;
    }
    if (id === 'suap') {
      const t = S.players[target];
      if (!t || t.jalur !== 'pejabat') return tolak('Suap ditujukan ke pejabat.');
      const biaya = K.biaya[Math.max(0, lvl(S, t))];
      if (p.daun < biaya) return tolak(`Butuh ${biaya} Daun.`);
      bayar(S, p, biaya, t); p.kebalSuap[t.seat] = S.tick + K.kebal; t.suapDari[p.seat] = S.tick;
      sorot(S, p, K.sorotan); sorot(S, t, K.sorotan); p.cd.suap = S.tick + K.cd;
      log(S, `🤝 ${p.name} "menitipkan" ${biaya} Daun pada ${t.name}. Aman 60 detik.`, { seat: p.seat, pv: true });
      ev(S, 'skill', { id, from: p.seat, to: t.seat, n: biaya }); st(S, 'suap', biaya);
      cekOTT(S, p); cekOTT(S, t); return true;
    }
    if (id === 'akuisisi') {
      const q = S.plots[target], pm = PL[target];
      if (!q || pm.jenis === 'kantor') return tolak('Pilih lahan usaha.');
      if (q.owner === p.seat) return tolak('Sudah milikmu.');
      if (milik(S, p).length >= R.MAKS_LAHAN) return tolak(`KPPU: batas monopoli ${R.MAKS_LAHAN} lahan.`);
      const biaya = typeof q.owner === 'number' ? R.LAHAN[pm.jenis].nilai * K.kali : R.LAHAN[pm.jenis].nilai * 0.6;
      if (p.daun < biaya) return tolak(`Butuh ${rp(biaya)} Daun.`);
      if (typeof q.owner === 'number' && !bolehSerang(S, P(S, q.owner))) return tolak(`${P(S, q.owner).name} baru saja diserang.`);
      if (S.pending.some((x) => x.plot === target)) return tolak('Lahan ini sedang diproses.');
      p.cd.akuisisi = S.tick + K.cd;
      S.pending.push({ id: S.nextAid++, skill: id, from: p.seat, plot: target, at: S.tick + K.tahan, owner: q.owner, biaya: rp(biaya) });
      ev(S, 'windup', { id, from: p.seat, plot: target, at: S.tick + K.tahan });
      log(S, `📈 ${p.name} mengajukan akuisisi ${pm.nama}…`, { seat: p.seat });
      return true;
    }
    if (id === 'phk') {
      const ml = milik(S, p);
      if (!ml.length) return tolak('Kamu belum punya usaha.');
      p.phk = S.tick + K.lama; p.cd.phk = S.tick + K.cd; sorot(S, p, K.sorotan);
      let n = 0;
      for (const q of ml) { n += q.npcKerja + q.pekerja.length; q.npcKerja = 0; q.lowongan = 0; pecat(S, q, 'PHK massal'); }
      st(S, 'phk_npc', n);
      log(S, `✂️ ${p.name} melakukan PHK massal: ${n} pekerja dirumahkan.`, { seat: p.seat });
      ev(S, 'skill', { id, from: p.seat, n });
      cekOTT(S, p); return true;
    }
    if (id === 'lapor') {
      const t = S.players[target];
      if (!t || t.jalur !== 'pejabat') return tolak('Lapor KPK ditujukan ke pejabat.');
      if (p.daun < K.biaya) return tolak(`Butuh ${K.biaya} Daun.`);
      bayar(S, p, K.biaya, null);
      const bukti = Object.values(t.suapDari).some((tt) => S.tick - tt < 60 * R.HZ) ? K.bukti : 0;
      sorot(S, t, K.sorotan + bukti); t.suara = Math.max(0, t.suara - 5); p.cd.lapor = S.tick + K.cd;
      log(S, `📨 ${p.name} melaporkan ${t.name} ke KPK${bukti ? ' (lengkap dengan bukti suap)' : ''}.`, { seat: p.seat });
      ev(S, 'skill', { id, from: p.seat, to: t.seat }); st(S, 'lapor');
      cekOTT(S, t); return true;
    }
    return false;
  }
  function selesaiPending(S, x) {
    const q = S.plots[x.plot], pm = PL[x.plot], dari = P(S, x.from), K = R.SKILL[x.skill];
    const ownerP = typeof q.owner === 'number' ? P(S, q.owner) : null;
    if (q.owner !== x.owner) { log(S, `${K.em} ${K.nama} atas ${pm.nama} batal: pemiliknya sudah berganti.`); return; }
    if (ownerP && !bolehSerang(S, ownerP)) { log(S, `${K.em} ${K.nama} atas ${pm.nama} batal: ${ownerP.name} sedang dilindungi publik.`); ev(S, 'batal', { plot: x.plot }); return; }
    if (x.skill === 'akuisisi') {
      if (ownerP && diRing(ownerP, x.plot)) { log(S, `⚔️ Akuisisi ${pm.nama} gagal: ${ownerP.name} menjaga lahannya (sengketa).`); ev(S, 'batal', { plot: x.plot }); return; }
      if (dari.daun < x.biaya || milik(S, dari).length >= R.MAKS_LAHAN) { log(S, `📈 Akuisisi ${dari.name} gagal: dana kurang atau melewati batas monopoli.`); return; }
      bayar(S, dari, x.biaya, ownerP);
      q.owner = dari.seat;
      if (ownerP) kenaSerang(S, ownerP, dari, x.biaya);
      log(S, `📈 ${dari.name} mengakuisisi ${pm.nama}${ownerP ? ` dari ${ownerP.name}` : ''} (${x.biaya} Daun).`, { seat: dari.seat });
      ev(S, 'tangkap', { seat: dari.seat, plot: x.plot, akuisisi: true }); st(S, 'akuisisi');
      return;
    }
    if (x.skill === 'sidak') {
      q.segel = S.tick + K.segel;
      sorot(S, dari, K.sorotan - Math.round(K.sorotan / 2));
      const biaya = Math.max(3, rp(R.LAHAN[pm.jenis].nilai * K.damai));
      if (ownerP) {
        kenaSerang(S, ownerP, dari, biaya);
        S.tawar.push({ id: x.id, dari: dari.seat, ke: ownerP.seat, plot: x.plot, biaya, until: S.tick + K.damaiWaktu });
        ev(S, 'tawarDamai', { id: x.id, dari: dari.seat, ke: ownerP.seat, plot: x.plot, biaya });
      } else if (q.owner === 'npc') {
        const n = Math.max(2, Math.floor(biaya / 3));
        dari.daun += n; q.segel = S.tick + 10 * R.HZ; dari.catat.untungLain += n; st(S, 'sidak_npc');
      }
      log(S, `📋 ${pm.nama} DISEGEL oleh ${dari.name}.`, { seat: dari.seat });
      ev(S, 'segel', { plot: x.plot, from: dari.seat });
      st(S, 'sidak'); cekOTT(S, dari);
      return;
    }
    if (x.skill === 'pasal23') {
      const nilai = R.LAHAN[pm.jenis].nilai;
      if (x.dibatalkan) return;
      q.owner = 'negara'; q.segel = 0;
      const potong = rp(nilai * K.potong);
      dari.daun += potong;
      sorot(S, dari, K.sorotan - Math.round(K.sorotan / 2));
      pecat(S, q, 'lahan disita negara'); q.npcKerja = Math.floor(q.slot / 2);
      if (ownerP) { kenaSerang(S, ownerP, dari, nilai); rekamanSimpati(S, ownerP); }
      else dari.catat.untungLain += potong;
      log(S, `🧮 ${dari.name} menjerat ${pm.nama} dengan Pasal 2/3: "kerugian negara"! Lahan disita negara.`, { seat: dari.seat });
      ev(S, 'sita', { plot: x.plot, from: dari.seat, dari: ownerP ? ownerP.seat : null }); st(S, 'pasal23');
      cekOTT(S, dari);
    }
  }
  function rekamanSimpati(S, p) { if (p.rekaman < 1 && p.jalur === 'rakyat') p.rekaman = 1; }
  /** pemilik membayar uang damai atas sidak */
  function terimaDamai(S, p, id) {
    const t = S.tawar.find((x) => x.id === id && x.ke === p.seat);
    if (!t || t.until < S.tick) return;
    if (p.daun < t.biaya) { ev(S, 'tolak', { seat: p.seat, why: 'Uangmu tidak cukup untuk "damai".' }); return; }
    bayar(S, p, t.biaya, P(S, t.dari));
    S.plots[t.plot].segel = 0;
    S.tawar = S.tawar.filter((x) => x !== t);
    log(S, `🤝 ${p.name} membayar "uang damai" ${t.biaya} Daun. Segel ${PL[t.plot].nama} dibuka.`, { seat: p.seat });
    P(S, t.dari).catat.untungLain += t.biaya;
    st(S, 'damai', t.biaya);
  }
  /** pemilik menyuap untuk membatalkan Pasal 2/3 yang sedang berjalan */
  function suapBatal(S, p, id) {
    const x = S.pending.find((y) => y.id === id && y.skill === 'pasal23' && y.owner === p.seat);
    if (!x) return;
    const biaya = rp(R.LAHAN[PL[x.plot].jenis].nilai * R.SKILL.pasal23.suap);
    if (p.daun < biaya) { ev(S, 'tolak', { seat: p.seat, why: `Butuh ${biaya} Daun untuk "mengamankan" perkara.` }); return; }
    const pj = P(S, x.from);
    bayar(S, p, biaya, pj); sorot(S, p, 5); sorot(S, pj, 5); pj.suapDari[p.seat] = S.tick;
    S.pending = S.pending.filter((y) => y !== x);
    pj.catat.untungLain += biaya;
    log(S, `🤫 ${p.name} "mengamankan perkara" ${PL[x.plot].nama} dengan ${biaya} Daun.`, { seat: p.seat });
    ev(S, 'batal', { plot: x.plot, suap: true }); st(S, 'suap_batal', biaya);
    cekOTT(S, p); cekOTT(S, pj);
  }

  // ---------- pangkat pengusaha ----------
  function syaratNaik(S, p) {
    if (p.jalur !== 'pengusaha' || p.pangkat >= 4) return { ok: false };
    const sy = R.SYARAT_PANGKAT[p.pangkat + 1];
    const kaya = kekayaan(S, p), ml = milik(S, p);
    const butuh = Math.ceil(sy.kekayaan * S.skala);
    const kurang = [];
    if (kaya < butuh) kurang.push(`kekayaan ${rp(kaya)}/${butuh}`);
    if (sy.wilayah) {
      const set = new Set(ml.map((q) => M.kel[PL[q.id].kel][sy.wilayah === 'kecamatan' ? 'kec' : sy.wilayah === 'kabupaten' ? 'kab' : 'prov']));
      if (set.size < sy.n) kurang.push(`lahan di ${sy.n} ${sy.wilayah} berbeda (${set.size}/${sy.n})`);
    }
    if (sy.luarNegeri && !ml.some((q) => ['pelabuhan', 'bandara'].includes(PL[q.id].jenis))) kurang.push('punya pelabuhan atau bandara (pintu ke luar negeri)');
    const jeda = (p.naikT || p.catat.pindahT || 0) + Math.round(R.NAIK_JEDA * S.jedaSkala) - S.tick;
    if (jeda > 0) kurang.push(`konsolidasi usaha ${Math.ceil(jeda / R.HZ)} detik lagi`);
    const ekspansi = sy.ekspansi ? Math.ceil(sy.ekspansi * S.skala) : 0;
    if (ekspansi && p.daun < ekspansi) kurang.push(`dana ekspansi luar negeri ${ekspansi} Daun`);
    return { ok: !kurang.length, kurang, ekspansi };
  }
  function naikPangkat(S, p) {
    const s = syaratNaik(S, p);
    if (!s.ok) { if (s.kurang) ev(S, 'tolak', { seat: p.seat, why: 'Belum bisa naik: ' + s.kurang.join(', ') }); return; }
    if (s.ekspansi) bayar(S, p, s.ekspansi, null);
    p.pangkat++; p.naikT = S.tick;
    log(S, `📈 ${p.name} naik pangkat: ${R.PANGKAT_USAHA[p.pangkat]}.`, { seat: p.seat });
    ev(S, 'naik', { seat: p.seat, pangkat: p.pangkat });
    if (p.pangkat === 4) menang(S, p, 'Presiden Direktur multinasional');
  }

  // ---------- OTT ----------
  function cekOTT(S, p) {
    if (p.jalur === 'rakyat' || p.sorotan < R.SOROTAN_MAKS) return;
    const sita = rp(Math.max(0, p.daun) * (p.jalur === 'pejabat' ? R.OTT_SITA[0] : R.OTT_SITA[1]));
    p.daun -= sita; p.sorotan = R.OTT_SISA; p.penjara = S.tick + R.OTT_PENJARA; p.path = []; p.tahan = null; p.aksi = null;
    p.catat.ott++;
    if (p.jalur === 'pejabat') {
      const k = p.kantor;
      if (k !== null) { S.plots[k].owner = null; p.kantor = null; }
      p.suara = Math.floor(p.suara * 0.7);
      log(S, `🚨 OTT! ${p.name} ditangkap KPK: ${sita} Daun disita${k !== null ? `, lengser dari ${PL[k].nama}` : ''}.`, { seat: p.seat });
    } else {
      p.pangkat = Math.max(0, p.pangkat - 1);
      log(S, `🚨 OTT! ${p.name} ditangkap KPK: ${sita} Daun disita, pangkat turun jadi ${R.PANGKAT_USAHA[p.pangkat]}.`, { seat: p.seat });
    }
    ev(S, 'ott', { seat: p.seat, sita }); st(S, 'ott');
  }

  function menang(S, p, gelar) {
    if (S.phase !== 'play') return;
    S.phase = 'end';
    S.winner = { seat: p.seat, gelar, tick: S.tick, alasan: 'puncak' };
    log(S, `🏆 ${p.name} menjadi ${gelar}!`, { seat: p.seat });
    ev(S, 'menang', { seat: p.seat, gelar });
  }
  /** skor kemajuan untuk peringkat saat waktu habis */
  function kemajuan(S, p) {
    if (p.jalur === 'pejabat') return (lvl(S, p) + 2) / 7;
    if (p.jalur === 'pengusaha') return (p.pangkat + 1.5) / 6;
    return 0;
  }
  function peringkat(S) {
    return S.players.map((p) => ({ seat: p.seat, name: p.name, jalur: p.jalur, gelar: gelar(S, p), skor: Math.round(kemajuan(S, p) * 1000 + Math.max(0, kekayaan(S, p))), kekayaan: rp(kekayaan(S, p)) }))
      .sort((a, b) => (S.winner && b.seat === S.winner.seat) - (S.winner && a.seat === S.winner.seat) || b.skor - a.skor);
  }
  function gelar(S, p) {
    if (p.jalur === 'pejabat') return p.kantor !== null ? R.JABATAN[lvl(S, p)] : 'Staf Kelurahan';
    if (p.jalur === 'pengusaha') return R.PANGKAT_USAHA[p.pangkat];
    return p.kerja !== null ? `Pekerja ${PL[p.kerja].jenis === 'kantor' ? 'Honorer' : R.LAHAN[PL[p.kerja].jenis].nama}` : 'Pengangguran';
  }

  // ---------- tick ----------
  function step(S, hooks) {
    if (S.phase !== 'play') return;
    S.tick++;
    const t = S.tick;
    // perintah
    if (S.cmdq.length) {
      const now = S.cmdq.filter((c) => c.t <= t);
      S.cmdq = S.cmdq.filter((c) => c.t > t);
      for (const c of now) jalankanPerintah(S, c);
    }
    // AFK → autopilot bot
    if (S.afk) for (const p of S.players) if (!p.bot && p.pid !== null && t - p.lastCmd > R.AFK && !p.afk) { p.afk = true; p.bot = true; log(S, `💤 ${p.name} diam terlalu lama: autopilot menyala.`); }
    // bot
    if (hooks && hooks.bot) for (const p of S.players) if (p.bot && (t + p.seat * 3) % 10 === 0) hooks.bot(S, p.seat);
    // gerak & aksi
    for (const p of S.players) gerak(S, p);
    // penagih utang
    for (const g of S.penagih) gerakPenagih(S, g);
    // skill tertunda
    if (S.pending.length) {
      const jadi = S.pending.filter((x) => x.at <= t);
      S.pending = S.pending.filter((x) => x.at > t);
      for (const x of jadi) selesaiPending(S, x);
    }
    if (S.tawar.length) S.tawar = S.tawar.filter((x) => x.until >= t);
    // produksi
    if (t % R.HASIL_TIAP === 0) produksi(S);
    // sorotan turun
    if (t % R.SOROTAN_TURUN_TIAP === 0) for (const p of S.players) if (p.sorotan > 0) p.sorotan = Math.max(0, p.sorotan - R.SOROTAN_TURUN);
    // lowongan
    if (t % R.LOWONGAN_TIAP === 0) bukaLowongan(S);
    for (const q of S.plots) if (q.lowongan && t - q.lowonganT > 40 * R.HZ && q.npcKerja + q.pekerja.length < q.slot && t % 50 === 0) { q.lowongan--; q.npcKerja++; }
    // pemimpin & yang tertinggal (untuk sorotan media & afirmasi)
    if (t % 100 === 0) {
      const sk = S.players.filter((p) => p.jalur !== 'rakyat' || t > 15 * R.BULAN).map((p) => [p.seat, kemajuan(S, p) * 1000 + Math.max(0, kekayaan(S, p))]).sort((a, b) => b[1] - a[1]);
      S.pemimpin = sk.length >= 2 && sk[0][1] > sk[1][1] * 1.15 ? sk[0][0] : null;
      S.tertinggal = sk.length >= 3 ? sk[sk.length - 1][0] : null;
    }
    // pemilu
    pemilu(S);
    // akhir bulan
    if (t % R.BULAN === 0) akhirBulan(S);
  }
  function gerak(S, p) {
    if (lumpuh(S, p)) return;
    if (p.path.length) {
      let sisa = R.SPEED / R.HZ;
      while (sisa > 0 && p.path.length) {
        const [tx, ty] = p.path[0];
        const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
        if (dx) p.arah = dx > 0 ? 1 : -1;
        if (d <= sisa + 0.002) { p.x = tx; p.y = ty; sisa = Math.max(0, sisa - d); p.path.shift(); }
        else { p.x += (dx / d) * sisa; p.y += (dy / d) * sisa; sisa = 0; }
      }
      p.x = Math.round(p.x * 1000) / 1000; p.y = Math.round(p.y * 1000) / 1000;   // stabil antar-mesin
      if (!p.path.length && p.aksi && !p.tahan) mulaiAksi(S, p);
    }
    // antar ojek: tiba di halaman tujuan
    if (p.ojek) {
      if (S.tick > p.ojek.until) { log(S, `🛵 Order ${p.name} dibatalkan pelanggan (terlambat).`, { seat: p.seat, pv: true }); p.ojek = null; }
      else if (diRing(p, p.ojek.ke)) {
        p.daun += p.ojek.upah; p.xp += 1; p.catat.gig++; st(S, 'ojek');
        if (p.rekaman < R.REKAMAN_MAKS && rng(S) < R.OJEK_REKAMAN) { p.rekaman++; float(S, p.x, p.y - 1.6, '+1 Rekaman', '#c4b5fd'); }
        float(S, p.x, p.y - 1, `+${p.ojek.upah} ojek`, '#4ade80');
        ev(S, 'ojekSelesai', { seat: p.seat, upah: p.ojek.upah });
        p.ojek = null;
      }
    }
    // tahan
    const h = p.tahan;
    if (!h) return;
    const tempatOk = h.plot !== undefined ? diRing(p, h.plot) : dekatLayanan(p, LY[h.layanan]);
    if (!tempatOk || p.path.length) { p.tahan = null; p.aksi = null; return; }
    if (h.act === 'tangkap') {
      const q = S.plots[h.plot];
      const pemilik = typeof q.owner === 'number' && q.owner !== p.seat ? P(S, q.owner) : null;
      const kuat = (o) => (PL[h.plot].jenis === 'kantor' ? o.suara : o.daun);
      const rival = S.players.some((o) => o !== p && o.tahan && o.tahan.act === 'tangkap' && o.tahan.plot === h.plot && kuat(o) >= kuat(p));
      h.sengketa = !!((pemilik && diRing(pemilik, h.plot) && !lumpuh(S, pemilik)) || rival);
      if (h.sengketa) return;
      if (PL[h.plot].level >= R.PEMILU_MIN_LEVEL && PL[h.plot].jenis === 'kantor' && !pemiluBuka(S)) { p.tahan = null; ev(S, 'tolak', { seat: p.seat, why: 'Pemilu ditutup sebelum kamu selesai.' }); return; }
    }
    h.t++;
    if (h.t >= h.need) selesaiAksi(S, p);
  }
  function gerakPenagih(S, g) {
    const p = P(S, g.seat);
    if (g.jeda > S.tick) return;
    if (!g.path.length || S.tick % 10 === 0) g.path = M.path(g.x, g.y, p.x, p.y) || [];
    let sisa = R.SPEED_PENAGIH / R.HZ;
    while (sisa > 0 && g.path.length) {
      const [tx, ty] = g.path[0];
      const dx = tx - g.x, dy = ty - g.y, d = Math.hypot(dx, dy);
      if (d <= sisa + 0.002) { g.x = tx; g.y = ty; sisa = Math.max(0, sisa - d); g.path.shift(); } else { g.x += (dx / d) * sisa; g.y += (dy / d) * sisa; sisa = 0; }
    }
    g.x = Math.round(g.x * 1000) / 1000; g.y = Math.round(g.y * 1000) / 1000;
    if (Math.hypot(g.x - p.x, g.y - p.y) < 0.8 && p.penjara <= S.tick) {
      const n = Math.min(Math.max(0, p.daun), R.PENAGIH_AMBIL);
      p.daun -= n; p.utang = Math.max(0, p.utang - n);
      p.stun = S.tick + R.PENAGIH_STUN; p.tahan = null; p.path = [];
      g.jeda = S.tick + R.PENAGIH_JEDA;
      log(S, `📱 Debt collector menangkap ${p.name}${n ? ` dan merampas ${n} Daun` : ''}.`, { seat: p.seat });
      ev(S, 'ditagih', { seat: p.seat, n }); float(S, p.x, p.y - 1, n ? `−${n} ditagih!` : 'Ditagih!', '#f87171');
      st(S, 'ditagih');
      if (!p.utang) S.penagih = S.penagih.filter((x) => x !== g);
    }
  }
  function produksi(S) {
    for (const q of S.plots) {
      if (typeof q.owner !== 'number' || segel(S, q)) continue;
      const pm = PL[q.id];
      if (pm.jenis === 'kantor') continue;
      const L = R.LAHAN[pm.jenis], o = P(S, q.owner);
      const isi = q.slot ? (q.npcKerja + q.pekerja.length) / q.slot : 1;
      const n = (L.hasil / 12) * (0.6 + 0.4 * isi) * (o.phk > S.tick ? 0.85 : 1) * (S.hasilSkala || 1);
      o.daun = Math.round((o.daun + n) * 100) / 100;
      if (L.sorotan && S.tick % (R.HASIL_TIAP * 4) === 0) sorot(S, o, 1);
    }
  }
  function pemilu(S) {
    const t = S.tick;
    if (!S.pemilu) S.pemilu = { mulai: S.pemiluTiap, selesai: S.pemiluTiap + R.PEMILU_LAMA, ke: 1, umum: false };
    const pm = S.pemilu;
    if (!pm.umum && t >= pm.mulai - R.PEMILU_UMUMKAN) { pm.umum = true; log(S, `🗳️ Pemilu ke-${pm.ke} dibuka dalam 30 detik! Kantor Bupati ke atas bisa direbut.`); ev(S, 'pemilu', { fase: 'umum', ke: pm.ke }); }
    if (t === pm.mulai) { log(S, `🗳️ PEMILU ke-${pm.ke} DIBUKA (80 detik).`); ev(S, 'pemilu', { fase: 'buka', ke: pm.ke }); }
    if (t === pm.selesai) {
      log(S, `🗳️ Pemilu ke-${pm.ke} ditutup.`); ev(S, 'pemilu', { fase: 'tutup', ke: pm.ke });
      S.pemilu = { mulai: pm.mulai + S.pemiluTiap, selesai: pm.mulai + S.pemiluTiap + R.PEMILU_LAMA, ke: pm.ke + 1, umum: false };
    }
  }
  function akhirBulan(S) {
    const bulan = S.tick / R.BULAN;
    for (const p of S.players) {
      // gaji & kerja
      if (p.jalur === 'rakyat' && p.kerja !== null) {
        const q = S.plots[p.kerja], pm = PL[p.kerja];
        if (segel(S, q)) { /* tempat kerja disegel: tidak digaji, tapi tidak dihitung bolos */ }
        else if (p.absen) {
          const gaji = pm.jenis === 'kantor' ? R.GAJI.kantor : R.GAJI[pm.jenis];
          const bos = typeof q.owner === 'number' ? P(S, q.owner) : null;
          if (bos) bayar(S, bos, gaji, p); else p.daun += gaji;
          p.bolos = 0;
          float(S, p.x, p.y - 1, `+${gaji} gaji`, '#4ade80'); ev(S, 'gaji', { seat: p.seat, n: gaji });
        } else {
          p.bolos++;
          if (p.bolos >= R.BOLOS_MAKS) {
            q.pekerja = q.pekerja.filter((s) => s !== p.seat); q.lowongan++; q.lowonganT = S.tick;
            p.kerja = null; p.bolos = 0;
            log(S, `😔 ${p.name} dipecat karena ${R.BOLOS_MAKS} bulan tidak masuk kerja.`, { seat: p.seat });
            ev(S, 'dipecat', { seat: p.seat, plot: q.id, sebab: 'bolos' });
          } else ev(S, 'tolak', { seat: p.seat, why: 'Kamu bolos bulan ini: tidak digaji. Sekali lagi = dipecat.' });
        }
        p.absen = false;
      }
      if (p.jalur === 'pejabat') {
        const L = lvl(S, p);
        p.daun += (L >= 0 ? R.GAJI_PEJABAT[L] : R.GAJI_STAF) + (S.tertinggal === p.seat ? R.AFIRMASI_GAJI : 0);
        if (L >= 0) {
          p.suara += R.SUARA_BULAN[L];
          const setor = R.SETORAN_ATAS[L];
          if (p.daun >= setor) { p.daun -= setor; st(S, 'setoran_atas', setor); } else sorot(S, p, 10);
        }
      }
      if (p.jalur === 'pengusaha') {
        const ml = milik(S, p), n = ml.length;
        if (S.tertinggal === p.seat) p.daun += R.AFIRMASI_GAJI * 2;
        p.tanpaUsaha = n ? 0 : (p.tanpaUsaha || 0) + 1;
        if (p.tanpaUsaha >= R.BANGKRUT_BULAN) {
          ganti(S, p, 'rakyat'); p.tanpaUsaha = 0; st(S, 'bangkrut');
          log(S, `📉 ${p.name} bangkrut: semua usahanya lepas. Kembali jadi rakyat mencari kerja.`, { seat: p.seat });
          ev(S, 'bangkrut', { seat: p.seat });
        }
        let upkeep = R.UPKEEP_K * Math.pow(n, R.UPKEEP_P) + ml.reduce((s, q) => s + q.npcKerja * 0.5, 0);
        if (p.phk > S.tick) upkeep *= 1 - R.SKILL.phk.hemat;
        p.daun -= rp(upkeep);
        if (n > R.SOROTAN_LAHAN_LEBIH) sorot(S, p, 3 * (n - R.SOROTAN_LAHAN_LEBIH));
        cekOTT(S, p);
      }
      p.daun = Math.round((p.daun - R.BIAYA_HIDUP) * 100) / 100;
      if (p.utang) p.utang += Math.min(R.PINJOL_BUNGA_MAKS, Math.ceil(p.utang * R.PINJOL_BUNGA));
    }
    for (const p of S.players) {
      if (p.daun < 0) {
        const u = Math.ceil(-p.daun);
        p.utang += u; p.daun = 0;
        if (!p.catat.utangT) p.catat.utangT = S.tick;
        st(S, 'pinjol', u);
        if (!S.penagih.some((g) => g.seat === p.seat)) {
          const kantor = LY.filter((l) => l.jenis === 'pinjol').sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
          S.penagih.push({ seat: p.seat, x: kantor.x + 0.5, y: kantor.y + 1.5, path: [], jeda: S.tick + 5 * R.HZ });
          log(S, `📱 ${p.name} terjerat pinjol ${p.utang} Daun. Debt collector mulai memburu!`, { seat: p.seat });
          ev(S, 'penagih', { seat: p.seat });
        }
      }
    }
    ev(S, 'bulan', { bulan });
    if (bulan >= S.bulanMaks && S.phase === 'play') {
      const r = peringkat(S);
      S.phase = 'end';
      S.winner = { seat: r[0].seat, gelar: r[0].gelar, tick: S.tick, alasan: 'waktu' };
      log(S, `⏰ Waktu habis. ${r[0].name} (${r[0].gelar}) paling dekat ke puncak.`);
      ev(S, 'menang', { seat: r[0].seat, gelar: r[0].gelar, waktu: true });
    }
  }

  /** kejadian berskenario untuk mode Petualangan */
  function skenario(S, jenis, d) {
    const p = S.players[d.seat];
    if (jenis === 'phk' && p.kerja !== null) {
      const q = S.plots[p.kerja];
      q.pekerja = q.pekerja.filter((x) => x !== p.seat); q.npcKerja = 0; q.lowongan = 0;
      log(S, `✂️ ${PL[q.id].nama} merumahkan semua pekerjanya, termasuk ${p.name}.`, { seat: p.seat });
      ev(S, 'dipecat', { seat: p.seat, plot: q.id, sebab: d.sebab || 'PHK massal' });
      p.kerja = null; p.absen = false; p.bolos = 0; st(S, 'phk_pemain');
    }
    if (jenis === 'sorot') { p.sorotan = Math.min(95, p.sorotan + d.n); log(S, d.msg || `📰 Sorotan publik terhadap ${p.name} naik.`, { seat: p.seat }); ev(S, 'sorot', { seat: p.seat, n: d.n }); }
    if (jenis === 'uang') { p.daun += d.n; if (d.msg) log(S, d.msg, { seat: p.seat }); }
  }

  /** helper untuk bot, UI, dan cek */
  const H = { P, lvl, kekayaan, milik, wilayah, targetDiWilayah, bolehSerang, syaratTangkap, syaratNaik, siap, diRing, segel, pemiluBuka, gelar, peringkat, kemajuan, tempatKerja, EKONOMI };

  /** createGame: pembungkus offline/host — S + cmd + step, bot otomatis */
  function createGame(players, opts = {}) {
    const S = opts.state || newState(players, opts);
    const B = isNode ? require('./bots.js') : root.DRKI.bots;
    const hooks = { bot: (S2, seat) => B.think(S2, seat, H, (c) => cmd(S2, Object.assign(c, { seat, bot: true }))) };
    return { S, cmd: (c) => cmd(S, c), step: () => step(S, hooks), H };
  }
  function hash(S) {
    const s = JSON.stringify([S.tick, S.rng, S.players.map((p) => [p.x, p.y, p.daun, p.jalur, p.pangkat, p.kantor, p.sorotan, p.suara, p.utang]), S.plots.map((q) => [q.owner, q.segel, q.lowongan])]);
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16);
  }

  const api = { newState, createGame, step, cmd, hash, H, NAMA_JALUR, skenario };
  if (isNode) module.exports = api;
  else (root.DRKI = root.DRKI || {}).sim = api;
})(typeof window !== 'undefined' ? window : globalThis);
