/* Dari Rakyat ke Istana — paket jaringan host → klien.
 * Klien tidak menjalankan simulasi; ia memegang "view S" berbentuk sama dengan state sim (cukup untuk renderer, UI, dan helper H),
 * lalu menggerakkan unit di sepanjang path sampai paket berikutnya (dead reckoning).
 * keyframe(S): view lengkap (tiap 5 detik & saat klien baru masuk). encoder().delta(S): hanya yang berubah sejak delta sebelumnya.
 */
(function (root) {
  'use strict';
  const r1 = (n) => Math.round(n * 10) / 10;
  const r0 = (n) => Math.round(n);
  const KOLOM_P = ['seat', 'name', 'bot', 'pid', 'afk', 'jalur', 'pangkat', 'kantor', 'daun', 'xp', 'koneksi', 'rekaman', 'sorotan', 'suara', 'utang', 'kerja', 'absen',
    'bolos', 'arah', 'stun', 'penjara', 'kebal', 'hits', 'cd', 'kebalSuap', 'lastHit', 'ojek', 'phk', 'naikT', 'tahan', 'aksi'];
  function pemain(p) {
    const o = {};
    for (const k of KOLOM_P) o[k] = p[k];
    o.x = r1(p.x * 10) / 10; o.y = r1(p.y * 10) / 10;
    o.daun = r1(p.daun); o.suara = r1(p.suara);
    o.path = p.path.slice(0, 5).map(([x, y]) => [x, y]);
    o.catat = { pindahT: p.catat.pindahT };
    if (o.tahan) o.tahan = { act: o.tahan.act, plot: o.tahan.plot, layanan: o.tahan.layanan, t: o.tahan.t, need: o.tahan.need, sengketa: !!o.tahan.sengketa };
    return o;
  }
  const plot = (q) => [q.id, q.owner, q.segel, q.lowongan, q.npcKerja, q.pekerja];
  const UMUM = (S) => ({ tick: S.tick, phase: S.phase, winner: S.winner, pemilu: S.pemilu, pemimpin: S.pemimpin, tertinggal: S.tertinggal, pending: S.pending, tawar: S.tawar,
    penagih: S.penagih.map((g) => ({ seat: g.seat, x: r1(g.x * 10) / 10, y: r1(g.y * 10) / 10, path: g.path.slice(0, 4), jeda: g.jeda })) });

  function keyframe(S) {
    return Object.assign(UMUM(S), {
      k: 1, preset: S.preset, skala: S.skala, bulanMaks: S.bulanMaks, pemiluTiap: S.pemiluTiap, jedaSkala: S.jedaSkala, hasilSkala: S.hasilSkala,
      players: S.players.map(pemain), plots: S.plots.map(plot),
      log: S.log.filter((l) => !l.pv).slice(-20), logN: S.logN, ev: S.ev.slice(-20), evN: S.evN, stats: S.phase === 'end' ? S.stats : {},
    });
  }
  function encoder() {
    let plotSig = [], logN = 0, evN = 0, pSig = [], uSig = {};
    return {
      delta(S) {
        const u = UMUM(S), d = { tick: S.tick };
        for (const k in u) { if (k === 'tick') continue; const s = JSON.stringify(u[k]); if (uSig[k] !== s) { uSig[k] = s; d[k] = u[k]; } }
        // pemain: hanya kolom yang berubah
        const ps = [];
        S.players.forEach((p, i) => {
          const o = pemain(p), sig = pSig[i] || (pSig[i] = {}), ch = { i };
          let ada = false;
          for (const k in o) { const s = JSON.stringify(o[k]); if (sig[k] !== s) { sig[k] = s; ch[k] = o[k]; ada = true; } }
          if (ada) ps.push(ch);
        });
        if (ps.length) d.players = ps;
        const ch = [];
        S.plots.forEach((q, i) => { const s = JSON.stringify(plot(q)); if (plotSig[i] !== s) { plotSig[i] = s; ch.push(plot(q)); } });
        if (ch.length) d.plots = ch;
        const lg = S.log.filter((l) => l.n > logN && !l.pv); if (lg.length) d.log = lg; logN = S.logN;
        const e = S.ev.filter((x) => x.n > evN); if (e.length) d.ev = e; evN = S.evN;
        if (S.phase === 'end') d.stats = S.stats;
        return d;
      },
      reset() { plotSig = []; logN = 0; evN = 0; pSig = []; uSig = {}; },
    };
  }
  /** klien: terapkan paket ke view S (dibuat dari keyframe pertama) */
  function terapkan(V, pkt, mySeat) {
    if (pkt.k) {
      const plots = pkt.plots.map(([id, owner, segel, lowongan, npcKerja, pekerja]) => ({ id, owner, segel, lowongan, npcKerja, pekerja, slot: 0 }));
      V = Object.assign({}, pkt, { plots, cmdq: [], log: pkt.log || [], ev: pkt.ev || [] });
      return V;
    }
    if (!V) return null;
    for (const k of ['tick', 'phase', 'winner', 'pemilu', 'pemimpin', 'tertinggal', 'pending', 'tawar', 'penagih']) if (k in pkt) V[k] = pkt[k];
    // pemain: posisi otoritatif, kecuali avatar sendiri yang sedang diprediksi dan masih dekat
    for (const ch of pkt.players || []) {
      const op = V.players[ch.i];
      const prediksi = ch.i === mySeat && op.prediksi > V.tick && ('x' in ch) && Math.hypot(op.x - ch.x, op.y - (ch.y ?? op.y)) < 1.2;
      for (const k in ch) { if (k === 'i') continue; if (prediksi && (k === 'x' || k === 'y' || k === 'path')) continue; op[k] = ch[k]; }
    }
    if (pkt.plots) for (const [id, owner, segel, lowongan, npcKerja, pekerja] of pkt.plots) Object.assign(V.plots[id], { owner, segel, lowongan, npcKerja, pekerja });
    if (pkt.log) { V.log = V.log.concat(pkt.log).slice(-60); V.logN = pkt.log[pkt.log.length - 1].n; }
    if (pkt.ev) { V.ev = V.ev.concat(pkt.ev).slice(-40); V.evN = pkt.ev[pkt.ev.length - 1].n; }
    if (pkt.stats) V.stats = pkt.stats;
    return V;
  }
  /** gerakkan unit di sepanjang path (dead reckoning) — kecepatan sama dengan simulasi */
  function majukan(V, R, detik) {
    const maju = (u, v) => {
      let sisa = v * detik;
      while (sisa > 0 && u.path && u.path.length) {
        const [tx, ty] = u.path[0], dx = tx - u.x, dy = ty - u.y, d = Math.hypot(dx, dy);
        if (dx) u.arah = dx > 0 ? 1 : -1;
        if (d <= sisa + 0.002) { u.x = tx; u.y = ty; sisa -= d; u.path.shift(); } else { u.x += (dx / d) * sisa; u.y += (dy / d) * sisa; sisa = 0; }
      }
    };
    for (const p of V.players) if (!(p.stun > V.tick || p.penjara > V.tick)) maju(p, R.SPEED);
    for (const g of V.penagih) maju(g, R.SPEED_PENAGIH);
  }

  const api = { keyframe, encoder, terapkan, majukan };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root.DRKI = root.DRKI || {}).snap = api;
})(typeof window !== 'undefined' ? window : globalThis);
