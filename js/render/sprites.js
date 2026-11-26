/* Dari Rakyat ke Istana — sprite Kenney (CC0): tile kota (16 px, tanpa celah) & karakter (16 px, celah 1 px).
 * Membangun kanvas peta statis sekali (2048×1536) dan menyusun karakter dari potongan (badan, celana, baju, rambut, topi).
 */
(function (root) {
  'use strict';
  const T = 16;
  // ---------- koordinat tile kota [kolom, baris] ----------
  const C = {
    rumput: [[0, 24], [1, 24]], aspal: [10, 24], trotoar: [1, 20], halaman: [7, 20], plaza: [4, 20], tanah: [4, 24], kerikil: [8, 24], air: [28, 5],
    pohon: [[31, 11], [33, 11], [34, 11], [31, 12]],
    atap: { merah: [5, 0], abu: [13, 1], terang: [21, 1], krem: [27, 1] },
    dinding: { bata: [1, 5], abu: [5, 5], krem: [9, 5], kaca: [13, 9], putih: [17, 9] },
    jendela: [[26, 15], [25, 16], [27, 15]], pintu: { kayu: [20, 26], hijau: [23, 26], kaca: [21, 21] },
    tenda: { hijau: [23, 12], oranye: [27, 12] }, gerobak: [[31, 14], [32, 14], [33, 14], [34, 14], [35, 14]],
    pembatas: [24, 5], patung: [35, 2], tong: [14, 13], kerucut: [14, 18], kotak: [13, 16], bangku: [13, 15],
  };
  // ---------- potongan karakter [kolom, baris] (sheet berjarak 1 px) ----------
  const K = {
    badan: [[0, 0], [0, 1], [0, 2]], celana: { gelap: [3, 0], coklat: [3, 1], putih: [3, 2], krem: [3, 3] }, sepatu: { gelap: [4, 0], coklat: [4, 1] },
    baju: { oranye: [6, 0], biru: [10, 0], hijau: [6, 5], ungu: [14, 0], krem: [12, 9], putih: [13, 9], jas: [15, 5], jasHitam: [16, 6], abu: [10, 5], merah: [6, 8] },
    rambut: { hitam: [23, 0], coklat: [20, 0], panjang: [21, 1], pendek: [19, 0] },
    topi: { caping: [28, 8], caping2: [29, 8], peci: [28, 4], helm: [31, 6], topiMerah: [30, 7] },
  };
  const img = { kota: null, kar: null };
  const siap = new Promise((res) => {
    let n = 0;
    const done = () => { if (++n === 2) res(); };
    img.kota = new Image(); img.kota.onload = done; img.kota.src = 'assets/kenney/city.png';
    img.kar = new Image(); img.kar.onload = done; img.kar.src = 'assets/kenney/chars.png';
  });
  const tile = (g, c, x, y) => g.drawImage(img.kota, c[0] * T, c[1] * T, T, T, x * T, y * T, T, T);
  const part = (g, c) => g.drawImage(img.kar, c[0] * 17, c[1] * 17, T, T, 0, 0, T, T);
  const hash = (x, y) => ((x * 73856093) ^ (y * 19349663)) >>> 0;

  /** kanvas karakter 16×16 dari daftar potongan */
  const kache = new Map();
  function karakter(spec) {
    const key = JSON.stringify(spec);
    if (kache.has(key)) return kache.get(key);
    const c = document.createElement('canvas'); c.width = T; c.height = T;
    const g = c.getContext('2d');
    part(g, K.badan[spec.kulit || 0]);
    part(g, K.celana[spec.celana || 'gelap']);
    part(g, K.sepatu[spec.sepatu || 'gelap']);
    part(g, K.baju[spec.baju || 'oranye']);
    if (spec.rambut) part(g, K.rambut[spec.rambut]);
    if (spec.topi) part(g, K.topi[spec.topi]);
    // versi menghadap kiri
    const f = document.createElement('canvas'); f.width = T; f.height = T;
    const gf = f.getContext('2d'); gf.translate(T, 0); gf.scale(-1, 1); gf.drawImage(c, 0, 0);
    const out = { kanan: c, kiri: f };
    kache.set(key, out);
    return out;
  }
  const WARNA_KURSI = ['#ef4444', '#3b82f6', '#22c55e', '#eab308'];
  const BAJU_KURSI = ['oranye', 'biru', 'hijau', 'ungu'];
  /** pakaian sesuai jalur: rakyat kaos + caping, pejabat seragam krem + peci, pengusaha jas */
  function pakaian(seat, jalur, kulit) {
    if (jalur === 'pejabat') return { kulit, baju: 'krem', celana: 'gelap', rambut: 'hitam', topi: 'peci' };
    if (jalur === 'pengusaha') return { kulit, baju: seat % 2 ? 'jasHitam' : 'jas', celana: 'gelap', rambut: seat % 2 ? 'pendek' : 'coklat' };
    return { kulit, baju: BAJU_KURSI[seat % 4], celana: 'coklat', sepatu: 'coklat', rambut: 'hitam', topi: seat % 2 ? 'caping' : null };
  }

  /** gambar peta statis (tanpa kepemilikan) ke satu kanvas besar */
  function petaStatis(M) {
    const c = document.createElement('canvas'); c.width = M.W * T; c.height = M.H * T;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    const tt = M.T;
    for (let y = 0; y < M.H; y++) for (let x = 0; x < M.W; x++) {
      const k = M.tiles[y * M.W + x], h = hash(x, y);
      if (k === tt.JALAN) tile(g, C.aspal, x, y);
      else if (k === tt.TROTOAR) tile(g, C.trotoar, x, y);
      else if (k === tt.HALAMAN) tile(g, C.halaman, x, y);
      else if (k === tt.PLAZA) tile(g, C.plaza, x, y);
      else if (k === tt.TANAH) tile(g, C.tanah, x, y);
      else if (k === tt.AIR) tile(g, C.air, x, y);
      else tile(g, C.rumput[h % 2], x, y);
      if (k === tt.POHON) tile(g, C.pohon[h % C.pohon.length], x, y);
    }
    // marka jalan: garis putus-putus di tengah jalan 2 lajur, zebra cross di persimpangan
    g.fillStyle = 'rgba(255,255,255,.75)';
    for (let y = 0; y < M.H; y++) for (let x = 0; x < M.W; x++) {
      if (M.tiles[y * M.W + x] !== tt.JALAN) continue;
      const atas = y > 0 && M.tiles[(y - 1) * M.W + x] === tt.JALAN, kiri = x > 0 && M.tiles[y * M.W + x - 1] === tt.JALAN;
      const bawah = y < M.H - 1 && M.tiles[(y + 1) * M.W + x] === tt.JALAN, kanan = x < M.W - 1 && M.tiles[y * M.W + x + 1] === tt.JALAN;
      const simpang = (atas || bawah) && (kiri || kanan) && x % 32 < 2 && y % 24 < 2;
      if (simpang) continue;
      if (!atas && bawah && x % 2 === 0 && x % 32 > 2) g.fillRect(x * T + 3, (y + 1) * T - 1, 9, 2);     // jalan horizontal
      if (!kiri && kanan && y % 2 === 0 && y % 24 > 2) g.fillRect((x + 1) * T - 1, y * T + 3, 2, 9);     // jalan vertikal
    }
    // sawah: baris tanaman
    for (const p of M.plots) {
      if (p.jenis === 'sawah') {
        g.fillStyle = '#5b8a3a';
        for (let y = p.slot.y + 1; y < p.slot.y + 5; y++) for (let x = p.slot.x + 4; x < p.slot.x + 12; x++) for (let i = 0; i < 4; i++) g.fillRect(x * T + 2 + i * 4, y * T + 3 + (i % 2) * 6, 2, 5);
      }
      if (p.jenis === 'tambang') {
        for (let y = p.slot.y + 1; y < p.slot.y + 5; y++) for (let x = p.slot.x + 5; x < p.slot.x + 12; x++) tile(g, C.kerikil, x, y);
        tile(g, C.kerucut, p.slot.x + 6, p.slot.y + 2); tile(g, C.kerucut, p.slot.x + 10, p.slot.y + 3);
      }
      gedung(g, p);
    }
    // layanan: papan kecil
    for (const l of M.layanan) {
      if (l.jenis === 'halte') { tile(g, C.bangku, l.x, l.y); }
    }
    return c;
  }
  const GAYA = (p) => {
    if (p.jenis === 'kantor') return [['krem', 'abu', 'hijau'], ['krem', 'merah', 'hijau'], ['putih', 'merah', 'kaca'], ['putih', 'abu', 'kaca'], ['kaca', 'abu', 'kaca'], ['putih', 'merah', 'kaca']][p.level];
    return { pabrik: ['abu', 'abu', 'kayu'], tambang: ['abu', 'abu', 'kayu'], pelabuhan: ['bata', 'abu', 'kayu'], bandara: ['kaca', 'terang', 'kaca'], pasar: ['krem', 'merah', 'kayu'], sawah: ['bata', 'merah', 'kayu'] }[p.jenis];
  };
  function gedung(g, p) {
    const b = p.gedung, [dinding, atap, pintu] = GAYA(p);
    const tinggiDinding = b.h >= 3 ? 2 : 1;
    for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
      const dind = y >= b.y + b.h - tinggiDinding;
      tile(g, dind ? C.dinding[dinding] : C.atap[atap], x, y);
      if (dind && y === b.y + b.h - tinggiDinding && tinggiDinding === 2 && (x - b.x) % 2 === 1 && x < b.x + b.w - 1) tile(g, C.jendela[(x + y) % 3], x, y);
    }
    // garis tepi atap
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1;
    g.strokeRect(b.x * T + 0.5, b.y * T + 0.5, b.w * T - 1, (b.h - tinggiDinding) * T - 1);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(b.x * T, b.y * T, b.w * T, 2);
    // pintu tengah bawah
    const px = b.x + Math.floor(b.w / 2), py = b.y + b.h - 1;
    tile(g, C.pintu[pintu], px, py);
    if (p.jenis === 'pasar') {
      for (let x = b.x; x < b.x + b.w; x++) tile(g, C.tenda[x % 2 ? 'hijau' : 'oranye'], x, b.y + b.h - 1);
      [[1, 4], [3, 6], [9, 4], [11, 6], [2, 7]].forEach(([dx, dy], i) => tile(g, C.gerobak[i % C.gerobak.length], p.slot.x + dx, p.slot.y + dy));
    }
    if (p.jenis === 'kantor' && p.level === 5) { tile(g, C.patung, p.slot.x + 1, p.slot.y + 6); tile(g, C.patung, p.slot.x + 11, p.slot.y + 6); }
    if (p.jenis === 'pelabuhan') for (let y = p.slot.y + 1; y < p.slot.y + 8; y += 2) tile(g, C.kotak, p.slot.x + 7, y);
  }

  const api = { T, siap, img, karakter, pakaian, petaStatis, WARNA_KURSI, C, tile: (g, c, x, y) => tile(g, c, x, y) };
  (root.DRKI = root.DRKI || {}).sprites = api;
})(window);
