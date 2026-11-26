/* Dari Rakyat ke Istana — peta Negeri di Balik Daun: 128×96 petak, 16 kelurahan bertingkat
 * (2 provinsi → 4 kabupaten → 8 kecamatan → 16 kelurahan), 64 lahan, layanan (ojek, BLK, pinjol, halte), A*.
 * Peta statis (tidak ikut state); state dinamis lahan ada di S.plots (sim.js).
 */
(function (root) {
  'use strict';
  const W = 128, H = 96, KW = 32, KH = 24;
  // jenis petak
  const T = { RUMPUT: 0, JALAN: 1, TROTOAR: 2, GEDUNG: 3, AIR: 4, HALAMAN: 5, TANAH: 6, POHON: 7, PLAZA: 8 };
  const JALAN_BISA = new Uint8Array([1, 1, 1, 0, 0, 1, 1, 0, 1]);

  const NAMA_KEL = ['Sukadaun', 'Rantingjaya', 'Pucuksari', 'Teluk Getah', 'Akarmulya', 'Dahanraya', 'Batangsari', 'Kelopak Timur',
    'Lumutbaru', 'Daun Emas', 'Tangkaimas', 'Muara Sulur', 'Getahmanis', 'Kuncupjaya', 'Seratrejo', 'Pesisir Lontar'];
  const NAMA_KEC = ['Sukadaun', 'Pucuk', 'Rantau Getah', 'Teluk', 'Lumut', 'Daun Emas', 'Tangkai', 'Muara'];
  const NAMA_KAB = ['Kabupaten Akar', 'Kabupaten Kelopak', 'Kabupaten Getah', 'Kabupaten Pesisir'];
  const NAMA_PROV = ['Provinsi Daun Barat', 'Provinsi Daun Timur'];
  // isi 4 slot tiap kelurahan (baris ky, kolom kx) — lihat docs/DESIGN.md §World
  const K = (l) => ({ k: 'kantor', level: l });
  const ISI = [
    [K(0), K(1), 'sawah', 'sawah'], [K(0), K(1), 'sawah', 'pasar'], [K(0), K(1), 'pabrik', 'pasar'], [K(0), K(1), 'pelabuhan', 'pabrik'],
    [K(0), K(2), 'tambang', 'sawah'], [K(0), K(3), 'pasar', 'pabrik'], [K(0), K(4), 'pabrik', 'pasar'], [K(0), K(2), 'bandara', 'tambang'],
    [K(0), K(1), 'tambang', 'sawah'], [K(0), K(1), K(5), 'pasar'], [K(0), K(1), K(4), 'pabrik'], [K(0), K(1), 'pelabuhan', 'sawah'],
    [K(0), K(2), 'sawah', 'bandara'], [K(0), 'pasar', 'pabrik', 'sawah'], [K(0), K(3), 'tambang', 'pasar'], [K(0), K(2), 'pelabuhan', 'pabrik'],
  ];
  const NAMA_KEMENTERIAN = ['Kementerian Urusan Daun', 'Kementerian Proyek Strategis'];
  const NAMA_USAHA = {
    sawah: ['Sawah Pak Darto', 'Sawah Ladang Hijau', 'Sawah Tadah Hujan', 'Sawah Lumbung', 'Sawah Kali Bening', 'Sawah Sejahtera', 'Sawah Ujung', 'Sawah Pematang', 'Sawah Gotong Royong'],
    pasar: ['Pasar Pagi', 'Pasar Inpres', 'Pasar Kaget', 'Pasar Senggol', 'Pasar Rakyat', 'Pasar Kembang', 'Pasar Malam'],
    pabrik: ['Pabrik Tahu Daun', 'Pabrik Sepatu', 'Pabrik Garmen', 'Pabrik Semen', 'Pabrik Mi Instan', 'Pabrik Plastik', 'Pabrik Rokok Kretek'],
    tambang: ['Tambang Pasir', 'Tambang Timah', 'Tambang Batu Bara', 'Tambang Nikel'],
    pelabuhan: ['Pelabuhan Getah', 'Pelabuhan Lontar', 'Pelabuhan Muara'],
    bandara: ['Bandara Kelopak', 'Bandara Internasional Akar'],
  };

  function build() {
    const tiles = new Uint8Array(W * H);   // default rumput
    const set = (x, y, t) => { if (x >= 0 && y >= 0 && x < W && y < H) tiles[y * W + x] = t; };
    const fill = (x, y, w, h, t) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) set(i, j, t); };
    // jalan di batas kelurahan (lebar 2) + trotoar di dalam batas
    for (let ky = 0; ky <= 4; ky++) fill(0, Math.min(ky * KH, H - 2), W, 2, T.JALAN);
    for (let kx = 0; kx <= 4; kx++) fill(Math.min(kx * KW, W - 2), 0, 2, H, T.JALAN);
    const kel = [], plots = [], layanan = [];
    let nKantor = 0, nKem = 0;
    const pakai = {};
    for (let ky = 0; ky < 4; ky++) for (let kx = 0; kx < 4; kx++) {
      const i = ky * 4 + kx, x0 = kx * KW, y0 = ky * KH;
      const prov = kx < 2 ? 0 : 1, kab = prov * 2 + (ky < 2 ? 0 : 1), kec = kab * 2 + (kx % 2);
      kel.push({ i, kx, ky, x0, y0, nama: NAMA_KEL[i], kec, kab, prov });
      // trotoar keliling
      fill(x0 + 2, y0 + 2, KW - 2, 1, T.TROTOAR); fill(x0 + 2, y0 + KH - 1, KW - 2, 1, T.TROTOAR);
      fill(x0 + 2, y0 + 2, 1, KH - 2, T.TROTOAR); fill(x0 + KW - 1, y0 + 2, 1, KH - 2, T.TROTOAR);
      // jalan setapak tengah (plaza) memisahkan slot
      fill(x0 + 3, y0 + 12, KW - 4, 1, T.TROTOAR); fill(x0 + 16, y0 + 3, 1, KH - 4, T.TROTOAR);
      ISI[i].forEach((isi, s) => {
        const sx = x0 + 3 + (s % 2) * 14, sy = y0 + 3 + Math.floor(s / 2) * 10;   // slot 13×9
        const jenis = typeof isi === 'string' ? isi : 'kantor';
        const level = typeof isi === 'string' ? -1 : isi.level;
        const p = { id: plots.length, jenis, level, kel: i, slot: { x: sx, y: sy, w: 13, h: 9 } };
        // bangunan & halaman (cincin tangkap) — halaman selalu di sisi bawah bangunan
        if (jenis === 'sawah') {
          p.gedung = { x: sx + 1, y: sy + 1, w: 2, h: 2 };
          fill(sx + 4, sy + 1, 8, 4, T.TANAH);
          p.ring = { x: sx + 4, y: sy + 5, w: 5, h: 3 };
        } else if (jenis === 'tambang') {
          p.gedung = { x: sx + 1, y: sy + 1, w: 3, h: 3 };
          fill(sx + 5, sy + 1, 7, 4, T.TANAH);
          p.ring = { x: sx + 4, y: sy + 5, w: 5, h: 3 };
        } else if (jenis === 'pelabuhan') {
          fill(sx + 8, sy, 5, 9, T.AIR);
          p.gedung = { x: sx + 1, y: sy + 1, w: 6, h: 3 };
          p.ring = { x: sx + 2, y: sy + 5, w: 5, h: 3 };
        } else if (jenis === 'pasar') {
          p.gedung = { x: sx + 2, y: sy + 1, w: 9, h: 2 };
          fill(sx + 1, sy + 3, 11, 5, T.PLAZA);
          p.ring = { x: sx + 4, y: sy + 4, w: 5, h: 3 };
        } else if (jenis === 'kantor' && level === 5) {
          p.gedung = { x: sx + 1, y: sy + 1, w: 11, h: 4 };
          fill(sx, sy + 5, 13, 4, T.PLAZA);
          p.ring = { x: sx + 4, y: sy + 5, w: 5, h: 3 };
        } else {
          const w = jenis === 'pabrik' || jenis === 'bandara' ? 10 : level >= 2 ? 9 : 7;
          p.gedung = { x: sx + Math.floor((13 - w) / 2), y: sy + 1, w, h: 4 };
          p.ring = { x: sx + 4, y: sy + 5, w: 5, h: 3 };
        }
        fill(p.ring.x, p.ring.y, p.ring.w, p.ring.h, jenis === 'pasar' || level === 5 ? T.PLAZA : T.HALAMAN);
        fill(p.gedung.x, p.gedung.y, p.gedung.w, p.gedung.h, T.GEDUNG);
        p.pintu = { x: p.ring.x + Math.floor(p.ring.w / 2), y: p.ring.y + 1 };
        // nama
        if (jenis === 'kantor') {
          p.nama = level === 0 ? `Kantor Kel. ${NAMA_KEL[i]}` : level === 1 ? `Kantor Camat ${NAMA_KEC[kec]}` : level === 2 ? `Pemkab ${NAMA_KAB[kab].replace('Kabupaten ', '')}`
            : level === 3 ? `Kantor Gubernur ${NAMA_PROV[prov].replace('Provinsi ', '')}` : level === 4 ? NAMA_KEMENTERIAN[nKem++] : 'Istana Negara';
          nKantor++;
        } else { pakai[jenis] = (pakai[jenis] || 0) + 1; p.nama = NAMA_USAHA[jenis][pakai[jenis] - 1]; }
        // pohon dekorasi di pojok slot yang masih rumput
        for (const [dx, dy] of [[0, 8], [12, 8], [12, 0]]) if (tiles[(sy + dy) * W + sx + dx] === T.RUMPUT && (i + s + dx) % 3) set(sx + dx, sy + dy, T.POHON);
        plots.push(p);
      });
      // layanan di trotoar
      layanan.push({ jenis: 'ojek', kel: i, x: x0 + 2, y: y0 + 7, nama: `Pangkalan Ojek ${NAMA_KEL[i]}` });
    }
    // BLK, kantor pinjol, halte angkot
    const lay = (jenis, k, dx, dy, nama) => { const K0 = kel[k]; layanan.push({ jenis, kel: k, x: K0.x0 + dx, y: K0.y0 + dy, nama }); };
    lay('blk', 5, 16, 18, 'BLK Dahanraya'); lay('blk', 10, 16, 6, 'BLK Tangkaimas'); lay('blk', 0, 16, 18, 'BLK Sukadaun'); lay('blk', 15, 16, 6, 'BLK Pesisir');
    lay('pinjol', 6, 16, 18, 'Pinjol "Dana Kilat"'); lay('pinjol', 9, 16, 6, 'Pinjol "Cair Cepat"');
    const halte = [[33, 25], [97, 25], [33, 73], [97, 73], [65, 49]];
    halte.forEach(([x, y], k) => layanan.push({ jenis: 'halte', kel: kelAtRaw(x + 1, y + 1), x, y, nama: `Halte ${['Akar', 'Kelopak', 'Getah', 'Pesisir', 'Pusat'][k]}` }));
    layanan.forEach((l, k) => { l.id = k; });
    return { tiles, kel, plots, layanan };
  }
  function kelAtRaw(x, y) { return Math.min(3, Math.floor(y / KH)) * 4 + Math.min(3, Math.floor(x / KW)); }

  const M = build();
  const walk = (x, y) => x >= 0 && y >= 0 && x < W && y < H && JALAN_BISA[M.tiles[y * W + x]] === 1;
  const kelAt = (x, y) => kelAtRaw(Math.max(0, Math.min(W - 1, Math.floor(x))), Math.max(0, Math.min(H - 1, Math.floor(y))));
  const inRect = (r, x, y) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
  /** apakah kelurahan k termasuk wilayah tingkat `level` yang berpusat di kelurahan pusat */
  function dalamWilayah(level, kelPusat, k) {
    if (level >= 4) return true;
    const a = M.kel[kelPusat], b = M.kel[k];
    if (level === 3) return a.prov === b.prov;
    if (level === 2) return a.kab === b.kab;
    if (level === 1) return a.kec === b.kec;
    return a.i === b.i;
  }

  // ---------- A* 8 arah tanpa memotong sudut ----------
  const N = W * H;
  const g = new Float32Array(N), f = new Float32Array(N), from = new Int32Array(N), seen = new Uint32Array(N), closed = new Uint32Array(N);
  let stamp = 0;
  const heap = new Int32Array(N + 1);
  function path(sx, sy, tx, ty) {
    sx = Math.floor(sx); sy = Math.floor(sy); tx = Math.floor(tx); ty = Math.floor(ty);
    if (!walk(tx, ty)) { const t = nearestWalk(tx, ty); if (!t) return null; tx = t[0]; ty = t[1]; }
    if (!walk(sx, sy)) { const t = nearestWalk(sx, sy); if (!t) return null; sx = t[0]; sy = t[1]; }
    const s = sy * W + sx, t = ty * W + tx;
    if (s === t) return [[tx + 0.5, ty + 0.5]];
    stamp++;
    let hn = 0;
    const h = (i) => { const dx = Math.abs(i % W - tx), dy = Math.abs(((i / W) | 0) - ty); return Math.max(dx, dy) + 0.4142 * Math.min(dx, dy); };
    const push = (i) => { let k = ++hn; heap[k] = i; while (k > 1 && f[heap[k >> 1]] > f[heap[k]]) { const p = k >> 1; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => { const top = heap[1]; heap[1] = heap[hn--]; let k = 1; for (;;) { const l = k * 2, r = l + 1; let m = k; if (l <= hn && f[heap[l]] < f[heap[m]]) m = l; if (r <= hn && f[heap[r]] < f[heap[m]]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } return top; };
    g[s] = 0; f[s] = h(s); seen[s] = stamp; from[s] = -1; push(s);
    while (hn) {
      const c = pop();
      if (closed[c] === stamp) continue;
      closed[c] = stamp;
      if (c === t) break;
      const cx = c % W, cy = (c / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (!walk(nx, ny)) continue;
        if (dx && dy && (!walk(cx + dx, cy) || !walk(cx, cy + dy))) continue;
        const n = ny * W + nx;
        if (closed[n] === stamp) continue;
        const ng = g[c] + (dx && dy ? 1.4142 : 1);
        if (seen[n] !== stamp || ng < g[n]) { seen[n] = stamp; g[n] = ng; f[n] = ng + h(n); from[n] = c; push(n); }
      }
    }
    if (closed[t] !== stamp) return null;
    const out = [];
    for (let c = t; c !== s; c = from[c]) out.push([c % W + 0.5, ((c / W) | 0) + 0.5]);
    out.reverse();
    // rapikan: buang titik yang segaris
    const res = [];
    for (let i = 0; i < out.length; i++) {
      if (i > 0 && i < out.length - 1) {
        const a = out[i - 1], b = out[i], c = out[i + 1];
        if (b[0] - a[0] === c[0] - b[0] && b[1] - a[1] === c[1] - b[1]) continue;
      }
      res.push(out[i]);
    }
    return res;
  }
  function nearestWalk(x, y) {
    for (let r = 1; r < 8; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (walk(x + dx, y + dy)) return [x + dx, y + dy];
    return null;
  }

  const api = { W, H, T, KW, KH, tiles: M.tiles, kel: M.kel, plots: M.plots, layanan: M.layanan, NAMA_KAB, NAMA_PROV, NAMA_KEC,
    walk, kelAt, inRect, dalamWilayah, path, nearestWalk };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root.DRKI = root.DRKI || {}).map = api;
})(typeof window !== 'undefined' ? window : globalThis);
