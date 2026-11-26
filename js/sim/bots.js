/* Dari Rakyat ke Istana — perilaku bot per jalur. Dipanggil sim.step tiap 1 detik per kursi bot.
 * Deterministik: hanya memakai RNG di S. Memori bot disimpan di p.mem (ikut diserialisasi).
 * emit(cmd) memasukkan perintah ke antrean yang sama dengan pemain manusia.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const R = isNode ? require('./rules.js') : root.DRKI.rules;
  const M = isNode ? require('./map.js') : root.DRKI.map;
  const PL = M.plots, LY = M.layanan;
  const jarak = (p, x, y) => Math.abs(p.x - x) + Math.abs(p.y - y);
  const terdekat = (p, list, xy) => list.slice().sort((a, b) => jarak(p, ...xy(a)) - jarak(p, ...xy(b)))[0];

  function think(S, seat, H, emit) {
    const p = S.players[seat];
    if (S.phase !== 'play' || p.stun > S.tick || p.penjara > S.tick) return;
    p.mem = p.mem || { target: p.strat || (seat % 2 ? 'pejabat' : 'pengusaha'), plan: null };
    // tanggapi tawaran damai & perkara yang menimpa lahanku
    for (const t of S.tawar) if (t.ke === seat && p.daun >= t.biaya + 5) emit({ type: 'damai', id: t.id });
    for (const x of S.pending) if (x.skill === 'pasal23' && x.owner === seat) {
      const biaya = R.LAHAN[PL[x.plot].jenis].nilai * R.SKILL.pasal23.suap;
      if (p.daun >= biaya + 10 && p.sorotan < 75) emit({ type: 'suapBatal', id: x.id });
    }
    if (p.jalur === 'rakyat') { if (p.mem.bangkrut === undefined && p.catat.pindahT !== null) p.mem.bangkrut = true; return rakyat(S, p, H, emit); }
    if (p.jalur === 'pejabat') return pejabat(S, p, H, emit);
    return pengusaha(S, p, H, emit);
  }
  /** kirim goto hanya kalau belum sedang menuju/menahan aksi yang sama */
  function pergi(p, emit, c) {
    const a = p.tahan || p.aksi;
    if (a && a.act === c.act && a.plot === c.plot && a.layanan === c.layanan) return;
    emit(Object.assign({ type: 'goto' }, c));
  }
  const sibuk = (p) => !!p.tahan || p.path.length > 0;
  const capAktif = (S, p) => !!(p.mem && p.mem.cap && !(p.mem.cap.sampai && S.tick >= p.mem.cap.sampai));

  // ---------- rakyat ----------
  function rakyat(S, p, H, emit) {
    // balas dendam lewat viral
    if (p.lastHit && S.tick - p.lastHit.t < 25 * R.HZ && p.rekaman && H.siap(S, p, 'viral') && R.rng(S) < 0.35) { emit({ type: 'skill', id: 'viral', target: p.lastHit.seat }); return; }
    if (p.tahan && p.tahan.act !== 'nongkrong') return;
    // bayar pinjol kalau bisa
    if (p.utang && p.daun >= Math.min(p.utang, 6)) { const l = terdekat(p, LY.filter((x) => x.jenis === 'pinjol'), (x) => [x.x, x.y]); return pergi(p, emit, { act: 'bayar', layanan: l.id }); }
    const tg = p.mem.target;
    // pindah jalur
    if (tg === 'pengusaha' && p.xp >= R.SYARAT_USAHA.xp && p.daun >= R.SYARAT_USAHA.daun) {
      const c = S.plots.filter((q) => ['sawah', 'pasar'].includes(PL[q.id].jenis) && typeof q.owner !== 'number' && !S.pending.some((x) => x.plot === q.id)
        && R.LAHAN[PL[q.id].jenis].nilai * R.IZIN <= p.daun && !S.players.some((o) => o.tahan && o.tahan.plot === q.id));
      if (c.length) { const q = terdekat(p, c, (q) => [PL[q.id].pintu.x, PL[q.id].pintu.y]); return pergi(p, emit, { act: 'tangkap', plot: q.id }); }
    }
    if (tg === 'pejabat' && p.xp >= R.SYARAT_CPNS.xp && p.koneksi >= R.SYARAT_CPNS.koneksi && p.daun >= R.SYARAT_CPNS.daun) {
      const k = terdekat(p, PL.filter((x) => x.jenis === 'kantor' && x.level === 0), (x) => [x.pintu.x, x.pintu.y]);
      return pergi(p, emit, { act: 'cpns', plot: k.id });
    }
    // cari kerja
    if (p.kerja === null) {
      const c = S.plots.filter((q) => q.lowongan > 0 && !H.segel(S, q));
      if (c.length) { const q = terdekat(p, c, (q) => [PL[q.id].pintu.x, PL[q.id].pintu.y]); if (jarak(p, PL[q.id].pintu.x, PL[q.id].pintu.y) < 70) return pergi(p, emit, { act: 'lamar', plot: q.id }); }
    } else if (!p.absen && !H.segel(S, S.plots[p.kerja])) return pergi(p, emit, { act: 'absen', plot: p.kerja });
    // tambah pengalaman/koneksi
    if (p.xp < R.SYARAT_USAHA.xp - 2 && p.daun >= R.KURSUS_BIAYA + 8 && !p.ojek) {
      const l = terdekat(p, LY.filter((x) => x.jenis === 'blk'), (x) => [x.x, x.y]);
      if (jarak(p, l.x, l.y) < 45) return pergi(p, emit, { act: 'kursus', layanan: l.id });
    }
    if (tg === 'pejabat' && p.koneksi < R.SYARAT_CPNS.koneksi && p.xp >= 3 && !p.ojek) {
      const k = terdekat(p, PL.filter((x) => x.jenis === 'kantor' && x.level <= 1), (x) => [x.pintu.x, x.pintu.y]);
      return pergi(p, emit, { act: 'nongkrong', plot: k.id });
    }
    if (p.tahan) return;
    // ngojek
    if (p.ojek) { if (!p.path.length) { const d = PL[p.ojek.ke]; emit({ type: 'move', x: d.pintu.x + 0.5, y: d.pintu.y + 0.5 }); } return; }
    const l = terdekat(p, LY.filter((x) => x.jenis === 'ojek'), (x) => [x.x, x.y]);
    pergi(p, emit, { act: 'ojek', layanan: l.id });
  }

  // ---------- pejabat ----------
  function pejabat(S, p, H, emit) {
    const L = H.lvl(S, p);
    const skala = S.skala;
    if (p.tahan && p.tahan.act === 'tangkap') { if (!p.tahan.sengketa || R.rng(S) < 0.9) return; }
    // naik jabatan (rival Petualangan dibatasi p.mem.cap)
    const nx = L + 1;
    if (nx <= 5 && !(capAktif(S, p) && nx > p.mem.cap.level)) {
      const butuhSuara = Math.ceil(R.KANTOR_SUARA[nx] * skala), mahar = Math.ceil(R.KANTOR_MAHAR[nx] * skala);
      const pemiluDekat = nx < R.PEMILU_MIN_LEVEL || H.pemiluBuka(S) || (S.pemilu && S.pemilu.umum && S.tick < S.pemilu.selesai);
      if (p.suara >= butuhSuara && p.daun >= mahar && pemiluDekat) {
        const c = PL.filter((x) => x.jenis === 'kantor' && x.level === nx && S.plots[x.id].owner !== p.seat
          && !(typeof S.plots[x.id].owner === 'number' && S.players[S.plots[x.id].owner].suara >= p.suara));
        if (c.length) { const k = terdekat(p, c, (x) => [x.pintu.x, x.pintu.y]); pergi(p, emit, { act: 'tangkap', plot: k.id }); return; }
      }
      // bansos untuk mengejar suara (sisakan mahar)
      const biayaBansos = Math.ceil(R.SKILL.bansos.biaya * Math.max(1, L + 1) * 0.6 + 8);
      if (p.suara < butuhSuara && H.siap(S, p, 'bansos') && p.daun >= mahar + biayaBansos && p.kantor !== null) { emit({ type: 'skill', id: 'bansos' }); return; }
    }
    if (p.sorotan >= 80 && H.siap(S, p, 'bansos') && p.daun >= 25) { emit({ type: 'skill', id: 'bansos' }); return; }
    if (p.kantor === null) {
      // staf: rebut kursi lurah yang kosong
      const c = PL.filter((x) => x.jenis === 'kantor' && x.level === 0 && S.plots[x.id].owner === null);
      if (c.length && p.daun >= Math.ceil(R.KANTOR_MAHAR[0] * skala)) { const k = terdekat(p, c, (x) => [x.pintu.x, x.pintu.y]); pergi(p, emit, { act: 'tangkap', plot: k.id }); }
      return;
    }
    // memeras (hindari OTT)
    if (p.sorotan < 60) {
      if (L >= 1 && H.siap(S, p, 'pasal23') && p.sorotan < 45) {
        const c = S.plots.filter((q) => typeof q.owner === 'number' && q.owner !== p.seat && PL[q.id].jenis !== 'kantor' && H.wilayah(S, p, PL[q.id].kel)
          && !S.pending.some((x) => x.plot === q.id) && !(S.players[q.owner].kebalSuap[p.seat] > S.tick) && H.bolehSerang(S, S.players[q.owner]));
        if (c.length) { const q = c.sort((a, b) => R.LAHAN[PL[b.id].jenis].nilai - R.LAHAN[PL[a.id].jenis].nilai)[0]; emit({ type: 'skill', id: 'pasal23', target: q.id }); return; }
      }
      if (H.siap(S, p, 'sidak')) {
        const c = S.plots.filter((q) => q.owner !== p.seat && q.owner !== 'negara' && PL[q.id].jenis !== 'kantor' && H.wilayah(S, p, PL[q.id].kel) && !H.segel(S, q)
          && !S.pending.some((x) => x.plot === q.id) && (typeof q.owner !== 'number' || (!(S.players[q.owner].kebalSuap[p.seat] > S.tick) && H.bolehSerang(S, S.players[q.owner]))));
        if (c.length) {
          const skor = (q) => (typeof q.owner === 'number' ? 3 : 1) * R.LAHAN[PL[q.id].jenis].nilai;
          const q = c.sort((a, b) => skor(b) - skor(a))[0];
          emit({ type: 'skill', id: 'sidak', target: q.id }); return;
        }
      }
      if (H.siap(S, p, 'pungli')) {
        const c = S.players.filter((t) => t !== p && H.targetDiWilayah(S, p, t) && H.bolehSerang(S, t) && !(t.kebalSuap[p.seat] > S.tick) && t.daun > 4);
        if (c.length) {
          const est = (t) => Math.min(t.daun, R.SKILL.pungli.maks[Math.max(0, L)], Math.floor(t.daun * R.SKILL.pungli.ambil) + R.SKILL.pungli.dasar);
          const t = c.sort((a, b) => est(b) - est(a))[0];
          if (est(t) >= 4) { emit({ type: 'skill', id: 'pungli', target: t.seat }); return; }
        }
      }
    }
    // diam di kantor
    if (!sibuk(p) && !H.diRing(p, p.kantor) && R.rng(S) < 0.2) { const k = PL[p.kantor]; emit({ type: 'move', x: k.pintu.x + 0.5, y: k.pintu.y + 0.5 }); }
  }

  // ---------- pengusaha ----------
  function pengusaha(S, p, H, emit) {
    const ml = H.milik(S, p);
    // naik pangkat
    if (H.syaratNaik(S, p).ok && !(capAktif(S, p) && p.pangkat + 1 > p.mem.cap.pangkat)) { emit({ type: 'naik' }); return; }
    // hemat saat bangkrut
    if (p.daun < 0 && H.siap(S, p, 'phk')) { emit({ type: 'skill', id: 'phk' }); return; }
    // balas pejabat yang memeras
    if (p.lastHit && S.tick - p.lastHit.t < 60 * R.HZ && p.mem.teman !== p.lastHit.seat) {
      const pj = S.players[p.lastHit.seat];
      if (pj.jalur === 'pejabat' && H.siap(S, p, 'lapor') && p.daun >= R.SKILL.lapor.biaya + 25 && pj.sorotan >= 55) { emit({ type: 'skill', id: 'lapor', target: pj.seat }); return; }
      const sasaran = ml.filter((q) => H.wilayah(S, pj, PL[q.id].kel)).length;
      const biaya = R.SKILL.suap.biaya[Math.max(0, H.lvl(S, pj))];
      if (pj.jalur === 'pejabat' && sasaran >= 2 && H.siap(S, p, 'suap') && !(p.kebalSuap[pj.seat] > S.tick) && p.daun >= biaya * 2.5) { emit({ type: 'skill', id: 'suap', target: pj.seat }); return; }
    }
    // jaga lahan yang sedang direbut
    for (const o of S.players) if (o !== p && o.tahan && o.tahan.act === 'tangkap' && S.plots[o.tahan.plot] && S.plots[o.tahan.plot].owner === p.seat) {
      const pm = PL[o.tahan.plot];
      if (jarak(p, pm.pintu.x, pm.pintu.y) < 30 && !H.diRing(p, pm.id)) { emit({ type: 'move', x: pm.pintu.x + 0.5, y: pm.pintu.y + 0.5 }); return; }
    }
    if (p.tahan) return;
    if (ml.length >= R.MAKS_LAHAN) return;
    // tetap pada rencana (hindari bolak-balik antara dua sasaran)
    const plan = p.mem.plan;
    if (plan && S.tick - plan.sejak < 60 * R.HZ) {
      const q = S.plots[plan.plot], pm = PL[plan.plot];
      const biaya = typeof q.owner === 'number' ? R.LAHAN[pm.jenis].nilai * R.REBUT_BAYAR : R.LAHAN[pm.jenis].nilai * R.IZIN;
      const sah = q.owner !== p.seat && !S.pending.some((x) => x.plot === q.id) && p.daun >= biaya && !S.players.some((o) => o !== p && o.tahan && o.tahan.plot === q.id);
      if (sah) return pergi(p, emit, { act: 'tangkap', plot: plan.plot });
    }
    p.mem.plan = null;
    // pilih lahan berikutnya
    const sy = R.SYARAT_PANGKAT[Math.min(4, p.pangkat + 1)];
    const wil = sy && sy.wilayah ? (sy.wilayah === 'kecamatan' ? 'kec' : sy.wilayah === 'kabupaten' ? 'kab' : 'prov') : null;
    const punyaWil = new Set(ml.map((q) => M.kel[PL[q.id].kel][wil]));
    const punya = (j) => ml.some((q) => PL[q.id].jenis === j);
    let best = null;
    for (const q of S.plots) {
      const pm = PL[q.id];
      if (pm.jenis === 'kantor' || q.owner === p.seat || S.pending.some((x) => x.plot === q.id)) continue;
      if (S.players.some((o) => o !== p && o.tahan && o.tahan.plot === q.id)) continue;
      const L = R.LAHAN[pm.jenis];
      const rival = typeof q.owner === 'number';
      const biaya = rival ? L.nilai * R.REBUT_BAYAR : L.nilai * R.IZIN;
      if (p.daun < biaya + 6) continue;
      if (rival && (p.pangkat < 2 || R.rng(S) < 0.5 || q.owner === p.mem.teman)) continue;
      const d = jarak(p, pm.pintu.x, pm.pintu.y);
      let skor = L.hasil / (biaya + 10) / (d / R.SPEED + L.tahan * (rival ? 2 : 1) + 8);
      if (wil && !punyaWil.has(M.kel[pm.kel][wil])) skor *= 2.5;
      if (p.pangkat >= 2 && ['pelabuhan', 'bandara'].includes(pm.jenis) && !punya('pelabuhan') && !punya('bandara')) skor *= 12;
      if (ml.length >= 8) skor *= 0.4;
      if (!best || skor > best.skor) best = { q, skor, d, rival };
    }
    if (best) {
      // lahan jauh: akuisisi dari jauh (pangkat ≥ Juragan) kalau dana berlebih
      if (best.d > 60 && p.pangkat >= 1 && H.siap(S, p, 'akuisisi')) {
        const pm = PL[best.q.id];
        const biaya = best.rival ? R.LAHAN[pm.jenis].nilai * R.SKILL.akuisisi.kali : R.LAHAN[pm.jenis].nilai * 0.6;
        if (p.daun >= biaya + 30) { emit({ type: 'skill', id: 'akuisisi', target: best.q.id }); return; }
      }
      p.mem.plan = { plot: best.q.id, sejak: S.tick };
      pergi(p, emit, { act: 'tangkap', plot: best.q.id });
    }
  }

  const api = { think };
  if (isNode) module.exports = api;
  else (root.DRKI = root.DRKI || {}).bots = api;
})(typeof window !== 'undefined' ? window : globalThis);
