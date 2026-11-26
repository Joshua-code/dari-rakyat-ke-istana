/* Dari Rakyat ke Istana — renderer Canvas 2D: kamera, peta statis, kepemilikan, cincin tangkap, segel, antrean lowongan,
 * unit (interpolasi antar-tick), teks melayang, telegraf skill, minimap. Tidak mengubah state simulasi.
 */
(function (root) {
  'use strict';
  const { map: M, rules: R, sprites: SP } = root.DRKI;
  const T = SP.T;
  const WARNA = SP.WARNA_KURSI;

  function Renderer(canvas, mini) {
    const g = canvas.getContext('2d');
    const gm = mini ? mini.getContext('2d') : null;
    let peta = null, zoom = 3, cam = { x: 64, y: 48 }, dpr = 1, W = 0, H = 0;
    const teks = [];   // teks melayang {x,y,text,warna,t0}
    let lastEv = 0;
    const prev = new Map();   // posisi unit tick sebelumnya
    let curTick = -1;

    function resize() {
      dpr = Math.max(1, Math.min(3, root.devicePixelRatio || 1));
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }
    function init() { peta = SP.petaStatis(M); resize(); }
    const skala = () => zoom * T;
    /** titik layar (CSS px) → koordinat petak dunia */
    function keDunia(px, py) { const s = skala(); return { x: cam.x + (px - W / 2) / s, y: cam.y + (py - H / 2) / s }; }
    function keLayar(x, y) { const s = skala(); return { x: (x - cam.x) * s + W / 2, y: (y - cam.y) * s + H / 2 }; }

    function catatTick(S) {
      if (S.tick === curTick) return;
      // interpolasi hanya antar-tick berurutan; lompatan (host mengejar, muat simpanan) atau teleport (angkot) langsung digambar di posisi baru
      const urut = S.tick - curTick === 1;
      curTick = S.tick;
      const catat = (k, u) => {
        const q = prev.get(k), dekat = urut && q && Math.hypot(u.x - q.x, u.y - q.y) < 2;
        prev.set(k, { x: u.x, y: u.y, px: dekat ? q.x : u.x, py: dekat ? q.y : u.y });
      };
      for (const p of S.players) catat('p' + p.seat, p);
      for (const n of S.penagih) catat('g' + n.seat, n);
    }
    const lerp = (k, x, y, a) => { const q = prev.get(k); if (!q) return [x, y]; return [q.px + (x - q.px) * a, q.py + (y - q.py) * a]; };

    /** gambar satu frame. view: {S, mySeat, alpha (0..1 sejak tick terakhir), pilih: {plot|seat|layanan}, sasaran: bool} */
    function draw(view) {
      const S = view.S; if (!S || !peta) return;
      catatTick(S);
      const a = Math.max(0, Math.min(1, view.alpha || 0));
      const me = S.players[view.mySeat];
      if (me && view.ikut !== false) { const [mx, my] = lerp('p' + me.seat, me.x, me.y, a); cam.x = mx; cam.y = my; }
      const s = skala();
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.imageSmoothingEnabled = false;
      g.fillStyle = '#1c2b1c'; g.fillRect(0, 0, W, H);
      // peta statis (potong area terlihat)
      const vx = cam.x - W / 2 / s, vy = cam.y - H / 2 / s;
      g.drawImage(peta, vx * T, vy * T, (W / s) * T, (H / s) * T, 0, 0, W, H);
      g.save();
      g.translate(W / 2 - cam.x * s, H / 2 - cam.y * s); g.scale(s, s);
      const lw = 1 / s;
      const terlihat = (r) => r.x + r.w > vx - 1 && r.y + r.h > vy - 1 && r.x < vx + W / s + 1 && r.y < vy + H / s + 1;
      // lahan: kepemilikan, cincin, segel, lowongan
      for (const pm of M.plots) {
        if (!terlihat(pm.slot)) continue;
        const q = S.plots[pm.id], r = pm.ring;
        const own = typeof q.owner === 'number' ? WARNA[q.owner] : q.owner === 'negara' ? '#64748b' : null;
        g.lineWidth = 2 * lw;
        g.setLineDash([4 * lw, 3 * lw]);
        g.strokeStyle = own || 'rgba(255,255,255,.55)';
        g.strokeRect(r.x + 0.1, r.y + 0.1, r.w - 0.2, r.h - 0.2);
        g.setLineDash([]);
        if (own) { g.fillStyle = own + '33'; g.fillRect(r.x, r.y, r.w, r.h); }
        // bendera pemilik di atap
        const b = pm.gedung;
        if (own) {
          g.fillStyle = '#e5e7eb'; g.fillRect(b.x + b.w - 0.6, b.y - 0.9, 0.08, 1.1);
          g.fillStyle = own; g.fillRect(b.x + b.w - 0.52, b.y - 0.9, 0.55, 0.38);
        }
        if (q.owner === 'negara') label(g, '🏛️ SITAAN', b.x + b.w / 2, b.y - 0.2, s, '#cbd5e1');
        // segel
        if (q.segel > S.tick) {
          const px = pm.pintu.x;
          g.save(); g.scale(1 / T, 1 / T);
          for (let i = -1; i <= 1; i++) g.drawImage(SP.img.kota, SP.C.pembatas[0] * T, SP.C.pembatas[1] * T, T, T, (px + i) * T, (b.y + b.h) * T, T, T);
          g.restore();
          label(g, '⛔ DISEGEL', b.x + b.w / 2, b.y + b.h / 2, s, '#fecaca', '#991b1b');
        }
        // lowongan: papan + antrean pengangguran
        if (q.lowongan > 0) {
          label(g, `📢 LOKER ×${q.lowongan}`, r.x + r.w / 2, r.y + r.h + 0.55, s, '#fef08a', '#713f12');
          const n = Math.min(6, 2 + q.lowongan * 2);
          for (let i = 0; i < n; i++) orang(g, { kulit: (pm.id + i) % 3, baju: 'abu', celana: 'coklat', rambut: 'hitam' }, r.x + r.w + 0.2 + (i % 3) * 0.75, r.y + 0.3 + Math.floor(i / 3) * 0.8, 0.8, i % 2);
        }
        // nama lahan saat zoom besar
        if (zoom >= 3) label(g, pm.nama, b.x + b.w / 2, b.y + 0.35, s, 'rgba(255,255,255,.92)', 'rgba(0,0,0,.45)', 9);
      }
      // layanan
      for (const l of M.layanan) {
        if (!terlihat({ x: l.x, y: l.y, w: 1, h: 1 })) continue;
        const em = { ojek: '🛵', blk: '🎓', pinjol: '📱', halte: '🚌' }[l.jenis];
        label(g, em, l.x + 0.5, l.y + 0.55, s, '#fff', 'rgba(15,23,42,.75)', 13);
        if (zoom >= 3) label(g, l.nama, l.x + 0.5, l.y - 0.2, s, '#e2e8f0', 'rgba(15,23,42,.6)', 8);
      }
      // telegraf skill (wind-up)
      for (const x of S.pending) {
        const pm = M.plots[x.plot], r = pm.ring, sisa = Math.max(0, (x.at - S.tick) / R.HZ);
        const k = R.SKILL[x.skill];
        g.strokeStyle = x.skill === 'akuisisi' ? '#a855f7' : '#ef4444'; g.lineWidth = (3 + Math.sin(Date.now() / 120) * 1.5) * lw;
        g.strokeRect(pm.slot.x + 0.2, pm.slot.y + 0.2, pm.slot.w - 0.4, pm.slot.h - 0.4);
        label(g, `${k.em} ${k.nama} ${sisa.toFixed(1)}s`, pm.slot.x + pm.slot.w / 2, pm.slot.y - 0.3, s, '#fff', x.skill === 'akuisisi' ? '#6b21a8' : '#b91c1c', 11);
      }
      // progres tangkap/aksi
      for (const p of S.players) {
        if (!p.tahan) continue;
        const [x, y] = lerp('p' + p.seat, p.x, p.y, a);
        const f = Math.min(1, p.tahan.t / p.tahan.need);
        g.lineWidth = 3 * lw; g.strokeStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.arc(x, y - 0.1, 0.75, 0, Math.PI * 2); g.stroke();
        g.strokeStyle = p.tahan.sengketa ? '#f97316' : WARNA[p.seat]; g.beginPath(); g.arc(x, y - 0.1, 0.75, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); g.stroke();
        if (p.tahan.sengketa) label(g, '⚔️ SENGKETA', x, y - 1.4, s, '#fff', '#c2410c', 10);
      }
      // unit: diurutkan y
      const units = [];
      for (const p of S.players) { const [x, y] = lerp('p' + p.seat, p.x, p.y, a); units.push({ k: 'p', p, x, y }); }
      for (const n of S.penagih) { const [x, y] = lerp('g' + n.seat, n.x, n.y, a); units.push({ k: 'g', n, x, y }); }
      units.sort((u, v) => u.y - v.y);
      for (const u of units) {
        if (u.k === 'g') {
          orang(g, { kulit: 2, baju: 'jasHitam', celana: 'gelap', topi: 'topiMerah' }, u.x - 0.5, u.y - 0.85, 1, u.n.x > (S.players[u.n.seat].x) ? 0 : 1, Date.now());
          label(g, '📱 PENAGIH', u.x, u.y - 1.1, s, '#fff', '#b91c1c', 9);
          continue;
        }
        const p = u.p, gerak = p.path.length > 0;
        const spec = SP.pakaian(p.seat, p.jalur, p.seat === 3 ? 2 : p.seat === 1 ? 1 : 0);
        if (p.seat === view.mySeat) { g.fillStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.ellipse(u.x, u.y + 0.1, 0.45, 0.18, 0, 0, Math.PI * 2); g.fill(); }
        orang(g, spec, u.x - 0.5, u.y - 0.85 - (gerak ? Math.abs(Math.sin(Date.now() / 90)) * 0.08 : 0), 1, p.arah < 0 ? 1 : 0);
        const tag = `${p.name}${p.jalur === 'pejabat' && p.kantor !== null ? ' ' + R.JABATAN[M.plots[p.kantor].level] : ''}`;
        label(g, tag, u.x, u.y - 1.05, s, '#fff', WARNA[p.seat], 10);
        if (p.penjara > S.tick) label(g, '🔒', u.x, u.y - 0.45, s, '#fff', 'rgba(0,0,0,.6)', 14);
        else if (p.stun > S.tick) label(g, '💫', u.x, u.y - 1.6, s, '#fff', null, 14);
        if (view.pilih && view.pilih.seat === p.seat) { g.strokeStyle = '#facc15'; g.lineWidth = 2 * lw; g.beginPath(); g.arc(u.x, u.y - 0.35, 0.7, 0, Math.PI * 2); g.stroke(); }
        if (p.ojek && p.seat === view.mySeat) {
          const d = M.plots[p.ojek.ke];
          g.strokeStyle = '#22c55e'; g.setLineDash([0.3, 0.25]); g.lineWidth = 2 * lw; g.beginPath(); g.moveTo(u.x, u.y); g.lineTo(d.pintu.x + 0.5, d.pintu.y + 0.5); g.stroke(); g.setLineDash([]);
          label(g, '🛵 ANTAR KE SINI', d.pintu.x + 0.5, d.pintu.y - 0.4, s, '#fff', '#15803d', 10);
        }
      }
      // tujuan jalanku
      if (me && me.path.length) { const t = me.path[me.path.length - 1]; g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2 * lw; g.beginPath(); g.arc(t[0], t[1], 0.3, 0, Math.PI * 2); g.stroke(); }
      if (view.pilih && view.pilih.plot !== undefined) { const pm = M.plots[view.pilih.plot]; g.strokeStyle = '#facc15'; g.lineWidth = 2 * lw; g.strokeRect(pm.slot.x, pm.slot.y, pm.slot.w, pm.slot.h); }
      // teks melayang dari event
      for (const e of S.ev) {
        if (e.n <= lastEv) continue;
        lastEv = e.n;
        if (e.type === 'teks') teks.push({ x: e.x, y: e.y, text: e.text, warna: e.warna, t0: performance.now() });
      }
      const now = performance.now();
      for (let i = teks.length - 1; i >= 0; i--) {
        const t = teks[i], k = (now - t.t0) / 1400;
        if (k > 1) { teks.splice(i, 1); continue; }
        g.globalAlpha = 1 - k; label(g, t.text, t.x, t.y - k * 1.2, s, t.warna || '#fff', 'rgba(0,0,0,.55)', 11); g.globalAlpha = 1;
      }
      g.restore();
      if (gm) minimap(S, view.mySeat);
    }
    function orang(gg, spec, x, y, sc, kiri) {
      const k = SP.karakter(spec);
      gg.drawImage(kiri ? k.kiri : k.kanan, x, y, sc, sc);
    }
    /** label teks di koordinat dunia (ukuran font tetap dalam px layar) */
    function label(gg, text, x, y, s, warna, latar, px = 10) {
      gg.save();
      gg.scale(1 / s, 1 / s);
      gg.font = `700 ${px}px system-ui, sans-serif`; gg.textAlign = 'center'; gg.textBaseline = 'middle';
      const X = x * s, Y = y * s, w = gg.measureText(text).width;
      if (latar) { gg.fillStyle = latar; const h = px + 4; gg.beginPath(); gg.roundRect ? gg.roundRect(X - w / 2 - 3, Y - h / 2, w + 6, h, 4) : gg.rect(X - w / 2 - 3, Y - h / 2, w + 6, h); gg.fill(); }
      gg.fillStyle = warna; gg.fillText(text, X, Y + 0.5);
      gg.restore();
    }
    function minimap(S, mySeat) {
      const mw = mini.width, mh = mini.height, kx = mw / M.W, ky = mh / M.H;
      gm.fillStyle = '#243424'; gm.fillRect(0, 0, mw, mh);
      gm.fillStyle = '#4b5563';
      for (let x = 0; x <= 4; x++) gm.fillRect(Math.min(M.W - 2, x * 32) * kx, 0, 2 * kx, mh);
      for (let y = 0; y <= 4; y++) gm.fillRect(0, Math.min(M.H - 2, y * 24) * ky, mw, 2 * ky);
      for (const pm of M.plots) {
        const q = S.plots[pm.id];
        gm.fillStyle = typeof q.owner === 'number' ? WARNA[q.owner] : q.owner === 'negara' ? '#94a3b8' : pm.jenis === 'kantor' ? '#e7e5e4' : '#57534e';
        gm.fillRect(pm.gedung.x * kx, pm.gedung.y * ky, Math.max(2, pm.gedung.w * kx), Math.max(2, pm.gedung.h * ky));
        if (q.lowongan) { gm.fillStyle = '#fde047'; gm.fillRect(pm.ring.x * kx, pm.ring.y * ky, 3, 3); }
      }
      for (const n of S.penagih) { gm.fillStyle = '#000'; gm.fillRect(n.x * kx - 2, n.y * ky - 2, 4, 4); }
      for (const p of S.players) {
        gm.fillStyle = WARNA[p.seat]; gm.beginPath(); gm.arc(p.x * kx, p.y * ky, p.seat === mySeat ? 4 : 3, 0, Math.PI * 2); gm.fill();
        if (p.seat === mySeat) { gm.strokeStyle = '#fff'; gm.lineWidth = 1.5; gm.stroke(); }
      }
      // kotak pandangan
      const s = skala();
      gm.strokeStyle = 'rgba(255,255,255,.7)'; gm.lineWidth = 1;
      gm.strokeRect((cam.x - W / 2 / s) * kx, (cam.y - H / 2 / s) * ky, (W / s) * kx, (H / s) * ky);
    }
    return {
      init, resize, draw, keDunia, keLayar,
      get zoom() { return zoom; }, set zoom(z) { zoom = Math.max(1, Math.min(5, z)); },
      geser(dx, dy) { cam.x += dx; cam.y += dy; }, kamera: cam,
    };
  }
  (root.DRKI = root.DRKI || {}).Renderer = Renderer;
})(window);
