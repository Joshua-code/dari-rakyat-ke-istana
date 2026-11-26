/* Dari Rakyat ke Istana — antarmuka: layar judul, loop permainan, input ketuk-untuk-jalan, HUD, skill, lembar aksi, akhir. */
(function () {
  'use strict';
  const D = window.DRKI, R = D.rules, M = D.map, Sim = D.sim, H = Sim.H;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };
  const rp = (n) => Math.floor(n);
  const WARNA = D.sprites.WARNA_KURSI;

  // ---------- state UI ----------
  const UI = { mode: null, game: null, S: null, mySeat: 0, speed: 1, pilih: null, ikut: true, acc: 0, last: 0, lastEv: 0, lastLog: 0, sheet: null, net: null };
  window.UI = UI;   // untuk debug di konsol
  const canvas = $('#peta'), mini = $('#mini');
  const ren = D.Renderer(canvas, mini);
  UI.ren = ren;   // debug: UI.ren.kamera, UI.ren.zoom
  let preset = store.get('drki_preset', 'kilat');

  function show(id) { for (const s of document.querySelectorAll('.layar')) s.hidden = s.id !== id; }
  function toast(t, ms = 2200) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, ms); }
  const me = () => (UI.S ? UI.S.players[UI.mySeat] : null);
  /** kirim perintah: lokal langsung ke antrean sim, klien lewat jaringan */
  function cmd(c) {
    c = Object.assign({ seat: UI.mySeat }, c);
    if (UI.mode === 'klien') {
      UI.net && UI.net.kirim(c);
      // prediksi: avatar sendiri langsung jalan, posisi host diabaikan sebentar
      const p = me(), tuju = c.type === 'move' ? [c.x, c.y] : c.type === 'goto' ? (c.plot !== undefined ? [M.plots[c.plot].pintu.x + 0.5, M.plots[c.plot].pintu.y + 0.5] : [M.layanan[c.layanan].x + 0.5, M.layanan[c.layanan].y + 0.5]) : null;
      if (p && tuju && !(p.stun > UI.S.tick || p.penjara > UI.S.tick)) { p.path = M.path(p.x, p.y, tuju[0], tuju[1]) || []; p.prediksi = UI.S.tick + 15; p.tahan = null; }
      return;
    }
    UI.game.cmd(c);
  }

  // ---------- loop ----------
  function mulaiLokal(S0, opts) {
    UI.paused = false; $('#dialog').hidden = true; $('#kartu-bab').hidden = true; $('#akhir').hidden = true;
    UI.mode = opts.mode || 'lokal'; UI.mySeat = 0; UI.pilih = null; UI.lastEv = S0 ? S0.evN : 0; UI.lastLog = S0 ? S0.logN : 0;
    UI.game = Sim.createGame(opts.players, { seed: opts.seed, preset: opts.preset, state: S0 || undefined, afk: !!opts.afk });
    UI.S = UI.game.S;
    show('game'); ren.resize(); renderSkill(); renderHud();
    UI.last = performance.now(); UI.acc = 0;
    clearInterval(UI.iv);
    UI.iv = setInterval(tick, 25);
    if (!S0 && UI.mode !== 'kisah') toast('Kamu rakyat biasa. Cari kerja dulu: datangi papan 📢 LOKER.', 4000);
  }
  function tick() {
    if (UI.mode === 'klien') {
      const now = performance.now(), dt = Math.min(0.5, (now - UI.last) / 1000); UI.last = now;
      if (UI.S) D.snap.majukan(UI.S, R, dt);
      return;
    }
    if (!UI.game || UI.paused || (UI.mode === 'kisah' && dialogBuka())) { UI.last = performance.now(); return; }
    const now = performance.now();
    UI.acc += Math.min(UI.mode === 'host' ? 15000 : 1000, now - UI.last) * UI.speed; UI.last = now;   // host di tab latar: kejar ketinggalan
    const dt = 1000 / R.HZ;
    let n = 0;
    while (UI.acc >= dt && n < (UI.mode === 'host' ? 200 : 40)) {
      UI.game.step(); UI.acc -= dt; n++;
      if (UI.mode === 'host') siarkan();
      if (UI.mode === 'kisah' && UI.S.tick % 10 === 0) { D.kisah.periksa(UI.S); if (UI.S.kisah.dialog.length) { tampilDialog(); break; } }
    }
    if (UI.S.phase === 'end' && !UI.selesai) { UI.selesai = true; setTimeout(tampilAkhir, 1200); }
    if ((UI.mode === 'lokal' || UI.mode === 'kisah') && UI.S.tick % 300 === 0 && n) simpan();
  }
  function frame() {
    if (UI.S && !$('#game').hidden) {
      ren.draw({ S: UI.S, mySeat: UI.mySeat, alpha: UI.mode === 'klien' ? 1 : UI.acc / (1000 / R.HZ), pilih: UI.pilih, ikut: UI.ikut });
      prosesEvent();
    }
    requestAnimationFrame(frame);
  }
  setInterval(() => { if (UI.S && !$('#game').hidden) { renderHud(); renderSkill(); renderTawar(); if (UI.sheet && UI.sheet.hidup) UI.sheet.hidup(); } }, 250);

  // ---------- simpan / lanjutkan ----------
  function simpan() {
    if (!UI.S || UI.S.phase !== 'play') return;
    if (UI.mode === 'kisah') store.set('drki_kisah', { S: UI.S, waktu: Date.now() });
    else if (UI.mode === 'lokal') store.set('drki_simpan', { S: UI.S, waktu: Date.now() });
  }
  function cekLanjut() {
    const kv = store.get('drki_kisah', null);
    $('#btn-kisah-lanjut').hidden = !kv;
    if (kv) $('#btn-kisah-lanjut span').textContent = `Bab ${kv.S.kisah.bab}: ${D.kisah.BAB[kv.S.kisah.bab - 1].judul} · ${esc(kv.S.players[0].name)} · ${new Date(kv.waktu).toLocaleString('id-ID')}`;
    const sv = store.get('drki_simpan', null);
    $('#btn-lanjut').hidden = !sv;
    if (sv) $('#btn-lanjut span').textContent = `Tanding ${sv.S.preset === 'kilat' ? 'Kilat' : 'Normal'} · bulan ${Math.floor(sv.S.tick / R.BULAN) + 1}/${sv.S.bulanMaks} · ${new Date(sv.waktu).toLocaleString('id-ID')}`;
  }

  // ---------- event → feed, toast ----------
  function prosesEvent() {
    const S = UI.S;
    for (const e of S.ev) {
      if (e.n <= UI.lastEv) continue;
      UI.lastEv = e.n;
      if (e.type === 'tolak' && e.seat === UI.mySeat) toast(e.why, 2600);
      if (e.type === 'kerja' && e.seat === UI.mySeat) toast('👷 Diterima kerja! Absen di sini sekali tiap bulan supaya digaji.', 3500);
      if (e.type === 'dipecat' && e.seat === UI.mySeat) toast(e.sebab === 'bolos' ? '😔 Kamu dipecat karena bolos. Cari lowongan lagi.' : `😔 Kamu kena ${e.sebab}. Pengangguran mengintai.`, 3800);
      if (e.type === 'penagih' && e.seat === UI.mySeat) toast('📱 Kamu terjerat pinjol! Debt collector datang. Lari, atau bayar di kantor pinjol.', 4200);
      if (e.type === 'jalur' && e.seat === UI.mySeat) { toast(e.jalur === 'pejabat' ? '🎖️ Kamu kini pejabat (staf). Duduki Kantor Kelurahan untuk jadi Lurah.' : e.jalur === 'pengusaha' ? '🏪 Kamu kini pengusaha UMKM. Kuasai lebih banyak lahan.' : '📉 Usahamu bangkrut. Kembali jadi rakyat.', 4500); renderSkill(); }
      if (e.type === 'pemilu' && e.fase === 'buka') toast('🗳️ PEMILU DIBUKA! Kantor Bupati ke atas bisa direbut selama 80 detik.', 3500);
      if (e.type === 'ott' && e.seat === UI.mySeat) toast('🚨 Kamu kena OTT! Uang disita, jabatan/pangkat turun.', 4000);
    }
    if (S.logN > UI.lastLog) {
      const baru = S.log.filter((l) => l.n > UI.lastLog && (!l.pv || l.seat === UI.mySeat));
      UI.lastLog = S.logN;
      const f = $('#feed');
      for (const l of baru.slice(-3)) { const d = document.createElement('div'); d.textContent = l.msg; f.appendChild(d); }
      while (f.children.length > 4) f.firstChild.remove();
      clearTimeout(prosesEvent.t); prosesEvent.t = setTimeout(() => { while (f.children.length > 1) f.firstChild.remove(); }, 7000);
    }
  }

  // ---------- HUD ----------
  function gelar(p) { return H.gelar(UI.S, p); }
  function tujuan(p) {
    const S = UI.S;
    if (p.penjara > S.tick) return `🔒 Ditahan ${Math.ceil((p.penjara - S.tick) / R.HZ)} detik…`;
    if (p.utang) return `📱 Utang pinjol ${p.utang}. Bayar di kantor pinjol 📱 sebelum debt collector menangkapmu.`;
    if (p.jalur === 'rakyat') {
      if (p.kerja === null) return '🔎 Kamu menganggur. Datangi papan 📢 LOKER di peta (titik kuning di minimap) dan Lamar.';
      if (!p.absen && !H.segel(S, S.plots[p.kerja])) return `🕘 Absen bulan ini di ${M.plots[p.kerja].nama} supaya digaji.`;
      const u = R.SYARAT_USAHA, c = R.SYARAT_CPNS;
      return `🎯 Naik kelas: Pengusaha butuh Pengalaman ${Math.min(p.xp, u.xp)}/${u.xp} & ${rp(p.daun)}/${u.daun} Daun (lalu kuasai sawah/pasar) · Pejabat butuh Pengalaman ${Math.min(p.xp, c.xp)}/${c.xp}, Koneksi ${Math.min(p.koneksi, c.koneksi)}/${c.koneksi}, ${rp(p.daun)}/${c.daun} Daun (CPNS di kantor kelurahan). Ngojek 🛵, kursus 🎓, nongkrong.`;
    }
    if (p.jalur === 'pejabat') {
      const L = H.lvl(S, p);
      if (L < 0) return '🎖️ Duduki Kantor Kelurahan yang belum ada lurahnya untuk jadi Lurah.';
      if (L >= 5) return '🏆 Kamu Presiden.';
      const nx = L + 1, suara = Math.ceil(R.KANTOR_SUARA[nx] * S.skala), mahar = Math.ceil(R.KANTOR_MAHAR[nx] * S.skala);
      return `🗳️ Jadi ${R.JABATAN[nx]}: Suara ${rp(p.suara)}/${suara}, mahar ${rp(p.daun)}/${mahar} Daun, lalu duduki ${R.KANTOR_NAMA[nx]}${nx >= R.PEMILU_MIN_LEVEL ? ' saat PEMILU' : ''}. Peras wilayahmu, bagi bansos, jaga Sorotan < 100.`;
    }
    const s = H.syaratNaik(S, p);
    if (p.pangkat >= 4) return '🏆 Kamu Presiden Direktur.';
    return s.ok ? `📈 Kamu bisa naik jadi ${R.PANGKAT_USAHA[p.pangkat + 1]}! Tekan tombol NAIK.` : `📈 Jadi ${R.PANGKAT_USAHA[p.pangkat + 1]}: ${s.kurang.join(' · ')}`;
  }
  function renderHud() {
    const S = UI.S, p = me(); if (!p) return;
    const L = H.lvl(S, p);
    const ket = p.jalur === 'rakyat' ? `🎓 ${p.xp} · 🤝 ${p.koneksi} · 📹 ${p.rekaman}` : p.jalur === 'pejabat' ? `🗳️ ${rp(p.suara)} suara · 📍 ${L >= 0 ? wilayahNama(p) : 'belum punya wilayah'}` : `🏭 ${H.milik(S, p).length} lahan · 💼 kekayaan ${rp(H.kekayaan(S, p))}`;
    $('#stat').innerHTML = `<div class="nama" style="color:${WARNA[p.seat]}">${esc(p.name)} · ${esc(gelar(p))}</div>
      <div class="angka"><span>🍃 <b>${rp(p.daun)}</b> Daun</span>${p.utang ? `<span style="color:#f87171">📱 utang ${p.utang}</span>` : ''}<span>${ket}</span></div>
      ${p.jalur !== 'rakyat' ? `<div class="bar" title="Sorotan ${p.sorotan}/100: 100 = OTT"><i style="width:${p.sorotan}%"></i></div>` : ''}
      <div id="tujuan">${UI.mode === 'kisah' && UI.S.kisah ? `<b>📖 Bab ${UI.S.kisah.bab}: ${esc(D.kisah.BAB[UI.S.kisah.bab - 1].judul)}</b><ul>${D.kisah.daftarTujuan(UI.S).map((t) => `<li class="${t.ok ? 'ok' : ''}">${esc(t.teks)}</li>`).join('')}</ul><div class="kecil">${esc(tujuan(p))}</div>` : esc(tujuan(p))}</div>`;
    const bulan = Math.floor(S.tick / R.BULAN) + 1, dtk = Math.floor((R.BULAN - (S.tick % R.BULAN)) / R.HZ);
    let pem = '';
    if (S.pemilu) {
      const buka = S.tick >= S.pemilu.mulai && S.tick < S.pemilu.selesai;
      pem = buka ? `<br><b style="color:#facc15">🗳️ PEMILU ${Math.ceil((S.pemilu.selesai - S.tick) / R.HZ)} dtk</b>` : `<br>🗳️ pemilu ${Math.ceil((S.pemilu.mulai - S.tick) / R.HZ / 60 * 10) / 10} mnt lagi`;
    }
    $('#waktu').innerHTML = `Bulan ${bulan}${UI.mode === 'kisah' ? '' : '/' + S.bulanMaks} · gajian ${dtk} dtk${pem}`;
  }
  function wilayahNama(p) {
    const pm = M.plots[p.kantor], K = M.kel[pm.kel];
    return ['Kel. ' + K.nama, 'Kec. ' + M.NAMA_KEC[K.kec], M.NAMA_KAB[K.kab], M.NAMA_PROV[K.prov], 'seluruh negeri', 'seluruh negeri'][pm.level];
  }

  // ---------- skill bar ----------
  const SKILL_JALUR = { rakyat: ['viral'], pejabat: ['pungli', 'sidak', 'pasal23', 'bansos'], pengusaha: ['suap', 'akuisisi', 'phk', 'lapor'] };
  function renderSkill() {
    const S = UI.S, p = me(); if (!p) return;
    const ids = SKILL_JALUR[p.jalur];
    let html = ids.map((id) => {
      const K = R.SKILL[id], cd = Math.max(0, (p.cd[id] || 0) - S.tick);
      return `<button data-skill="${id}" class="${cd ? '' : 'siap'}"><span class="em">${K.em}</span>${K.nama}${cd ? `<span class="cd">${Math.ceil(cd / R.HZ)}s</span>` : ''}</button>`;
    }).join('');
    if (p.jalur === 'pengusaha' && H.syaratNaik(S, p).ok) html += '<button data-naik class="naik"><span class="em">📈</span>NAIK</button>';
    if ($('#skill').innerHTML !== html) $('#skill').innerHTML = html;
  }
  $('#skill').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.naik !== undefined) { cmd({ type: 'naik' }); return; }
    bukaSkill(b.dataset.skill);
  });

  // ---------- lembar (sheet) ----------
  function bukaSheet(render, hidup) {
    UI.sheet = { render, hidup: hidup ? () => { const el = $('#sheet'); if (!el.hidden) isiSheet(render()); } : null };
    isiSheet(render());
    $('#sheet').hidden = false;
  }
  function isiSheet(o) {
    const el = $('#sheet');
    el.innerHTML = `<button class="tutup">✕</button><h3>${o.judul}</h3>${o.ket ? `<div class="ket">${o.ket}</div>` : ''}` +
      o.aksi.map((a, i) => `<button class="aksi" data-i="${i}" ${a.disabled ? 'disabled' : ''}><b>${a.label}</b>${a.sub ? `<span>${a.sub}</span>` : ''}</button>`).join('') +
      (!o.aksi.length ? '<div class="ket">Tidak ada yang bisa kamu lakukan di sini sekarang.</div>' : '');
    el._aksi = o.aksi;
  }
  function tutupSheet() { $('#sheet').hidden = true; UI.sheet = null; UI.pilih = null; }
  $('#sheet').addEventListener('click', (e) => {
    if (e.target.closest('.tutup')) return tutupSheet();
    const b = e.target.closest('.aksi'); if (!b || b.disabled) return;
    const a = $('#sheet')._aksi[+b.dataset.i];
    if (a.cmd) cmd(a.cmd);
    if (a.fn) a.fn();
    if (!a.tetap) tutupSheet();
  });

  function aksiPlot(id) {
    const S = UI.S, p = me(), pm = M.plots[id], q = S.plots[id];
    const aksi = [];
    const pemilik = typeof q.owner === 'number' ? S.players[q.owner].name : q.owner === 'negara' ? 'disita negara' : pm.jenis === 'kantor' ? 'pejabat NPC' : 'perusahaan NPC';
    const L = pm.jenis === 'kantor' ? null : R.LAHAN[pm.jenis];
    let ket = pm.jenis === 'kantor' ? `${R.KANTOR_NAMA[pm.level]} · pemegang: ${esc(pemilik)}` : `${L.nama} · nilai ${L.nilai} · hasil ${L.hasil}/bulan · pemilik: ${esc(pemilik)}`;
    ket += ` · ${M.kel[pm.kel].nama}`;
    if (q.segel > S.tick) ket += ' · ⛔ disegel';
    if (q.lowongan) ket += ` · 📢 ${q.lowongan} lowongan`;
    // tangkap / duduki
    const s = H.syaratTangkap(S, p, id);
    if (pm.jenis === 'kantor' ? p.jalur === 'pejabat' : p.jalur !== 'pejabat') {
      const lab = pm.jenis === 'kantor' ? `🎖️ Duduki kantor` : p.jalur === 'rakyat' ? '🏪 Buka usaha di sini' : typeof q.owner === 'number' ? '🏗️ Beli paksa (rebut)' : '🏗️ Kuasai lahan';
      aksi.push({ label: lab, sub: s.ok ? `Berdiri di lingkaran halaman ${Math.round(s.need / R.HZ)} detik · ${pm.jenis === 'kantor' ? `mahar ${s.biaya}` : `biaya ${s.biaya}`} Daun · jangan diganggu rival` : s.why, disabled: !s.ok, cmd: { type: 'goto', act: 'tangkap', plot: id } });
    }
    if (p.jalur === 'rakyat') {
      if (p.kerja === null && q.lowongan) aksi.push({ label: '📝 Lamar kerja', sub: `Gaji ${pm.jenis === 'kantor' ? R.GAJI.kantor : R.GAJI[pm.jenis]}/bulan · tahan ${R.LAMAR_TAHAN / R.HZ} detik di halaman`, cmd: { type: 'goto', act: 'lamar', plot: id } });
      if (p.kerja === id) aksi.push({ label: p.absen ? '✔ Sudah absen bulan ini' : '🕘 Absen', sub: 'Sekali tiap bulan supaya digaji. 2 bulan bolos = dipecat', disabled: p.absen, cmd: { type: 'goto', act: 'absen', plot: id } });
      if (pm.jenis === 'kantor' && pm.level === 0) { const c = R.SYARAT_CPNS; aksi.push({ label: '🎖️ Ikut seleksi CPNS', sub: `Butuh Pengalaman ${c.xp}, Koneksi ${c.koneksi}, ${c.daun} Daun (uang pelicin ${R.UANG_PELICIN})`, disabled: !(p.xp >= c.xp && p.koneksi >= c.koneksi && p.daun >= c.daun), cmd: { type: 'goto', act: 'cpns', plot: id } }); }
      if (pm.jenis === 'kantor' || pm.jenis === 'pasar') aksi.push({ label: '☕ Nongkrong (cari koneksi)', sub: '+1 Koneksi tiap 6 detik selama berdiri di halaman', cmd: { type: 'goto', act: 'nongkrong', plot: id } });
    }
    if (p.jalur === 'pejabat' && p.kantor !== null && pm.jenis !== 'kantor') {
      for (const sk of ['sidak', 'pasal23']) aksi.push(skillAksi(sk, id));
    }
    if (p.jalur === 'pengusaha' && pm.jenis !== 'kantor' && q.owner !== p.seat) aksi.push(skillAksi('akuisisi', id));
    aksi.push({ label: '🚶 Jalan ke sini saja', cmd: { type: 'goto', act: 'lihat', plot: id } });
    return { judul: `${pm.jenis === 'kantor' ? '🏛️' : '🏭'} ${esc(pm.nama)}`, ket, aksi };
  }
  function skillAksi(id, target) {
    const S = UI.S, p = me(), K = R.SKILL[id], cd = Math.max(0, (p.cd[id] || 0) - S.tick);
    return { label: `${K.em} ${K.nama}`, sub: cd ? `Siap dalam ${Math.ceil(cd / R.HZ)} detik` : penjelasan(id), disabled: !!cd, cmd: { type: 'skill', id, target } };
  }
  function penjelasan(id) {
    const K = R.SKILL[id];
    return {
      viral: `Sorotan oknum +${K.sorotan}, suaranya turun. Risiko ${K.karet * 100}% dilaporkan balik (pasal karet).`,
      pungli: `Ambil ±10% uang target (maks ${K.maks.join('/')}) · Sorotan +${K.sorotan}`,
      sidak: `Segel ${K.segel / R.HZ} detik (tak berproduksi) · pemilik bisa bayar "uang damai" padamu · Sorotan +${K.sorotan}`,
      pasal23: `Persiapan ${K.tahan / R.HZ} detik: lahan disita negara, kamu dapat ${K.potong * 100}% nilainya. Pemilik bisa "mengamankan perkara" · Sorotan +${K.sorotan}`,
      bansos: `Bayar untuk Suara · Sorotan ${K.sorotan}`,
      suap: `Pejabat itu tidak bisa memerasmu ${K.kebal / R.HZ} detik · Sorotan kalian berdua +${K.sorotan}`,
      akuisisi: `Dari jauh, persiapan ${K.tahan / R.HZ} detik. Bayar ${K.kali}× nilai ke pemilik (lahan NPC: 0,6×). Batal kalau pemiliknya menjaga lahan`,
      phk: `Rumahkan semua pekerja: biaya turun ${K.hemat * 100}% selama ${K.lama / R.HZ} detik, produksi turun. Sorotan +${K.sorotan}`,
      lapor: `Bayar ${K.biaya}: Sorotan pejabat +${K.sorotan} (lebih besar kalau ia baru menerima suap)`,
    }[id];
  }
  /** skill tanpa target langsung jalan; skill bertarget membuka daftar sasaran */
  function bukaSkill(id) {
    const S = UI.S, p = me();
    if (['bansos', 'phk'].includes(id)) { cmd({ type: 'skill', id }); return; }
    if (id === 'viral') { cmd({ type: 'skill', id, target: p.lastHit ? p.lastHit.seat : null }); return; }
    bukaSheet(() => {
      const K = R.SKILL[id];
      let aksi = [];
      if (['pungli', 'suap', 'lapor'].includes(id)) {
        const cands = UI.S.players.filter((t) => t.seat !== UI.mySeat && (id === 'pungli' ? true : t.jalur === 'pejabat'));
        aksi = cands.map((t) => {
          let sub = `${gelar(t)} · ${rp(t.daun)} Daun`;
          let dis = false;
          if (id === 'pungli') {
            const ok = H.targetDiWilayah(UI.S, p, t);
            const n = Math.max(0, Math.min(t.daun, K.maks[Math.max(0, H.lvl(UI.S, p))], Math.floor(t.daun * K.ambil) + (t.jalur === 'rakyat' ? 0 : K.dasar)));
            sub += ok ? ` · dapat ±${rp(n)}` : ' · di luar wilayahmu'; dis = !ok || !H.bolehSerang(UI.S, t);
            if (ok && !H.bolehSerang(UI.S, t)) sub += ' · baru saja diperas (dilindungi)';
          } else sub += ` · Sorotan ${t.sorotan}`;
          return { label: `${t.name}`, sub, disabled: dis, cmd: { type: 'skill', id, target: t.seat } };
        });
      } else {
        const list = M.plots.filter((pm) => pm.jenis !== 'kantor' && (id === 'akuisisi' ? UI.S.plots[pm.id].owner !== UI.mySeat : H.wilayah(UI.S, p, pm.kel) && UI.S.plots[pm.id].owner !== 'negara'));
        list.sort((a, b) => R.LAHAN[b.jenis].nilai - R.LAHAN[a.jenis].nilai);
        aksi = list.slice(0, 14).map((pm) => {
          const q = UI.S.plots[pm.id], o = typeof q.owner === 'number' ? UI.S.players[q.owner].name : q.owner === 'negara' ? 'negara' : 'NPC';
          return { label: `${pm.nama}`, sub: `${R.LAHAN[pm.jenis].nama} nilai ${R.LAHAN[pm.jenis].nilai} · ${o}${q.segel > UI.S.tick ? ' · disegel' : ''}`, cmd: { type: 'skill', id, target: pm.id } };
        });
      }
      return { judul: `${K.em} ${K.nama}: pilih sasaran`, ket: penjelasan(id), aksi };
    });
  }
  function aksiLayanan(l) {
    const p = me(), S = UI.S, aksi = [];
    if (l.jenis === 'ojek') aksi.push({ label: '🛵 Ambil order ojek', sub: p.jalur !== 'rakyat' ? 'Hanya untuk rakyat' : p.ojek ? 'Selesaikan order yang sekarang dulu' : `Antar ke tujuan dalam ${R.OJEK_WAKTU / R.HZ} detik: +${R.OJEK_UPAH[0]}–${R.OJEK_UPAH[1]} Daun, +1 Pengalaman, kadang dapat rekaman`, disabled: p.jalur !== 'rakyat' || !!p.ojek, cmd: { type: 'goto', act: 'ojek', layanan: l.id } });
    if (l.jenis === 'blk') aksi.push({ label: `🎓 Kursus (${R.KURSUS_BIAYA} Daun)`, sub: `+${R.KURSUS_XP} Pengalaman · ${R.KURSUS_TAHAN / R.HZ} detik`, disabled: p.daun < R.KURSUS_BIAYA, cmd: { type: 'goto', act: 'kursus', layanan: l.id } });
    if (l.jenis === 'pinjol') aksi.push({ label: `📱 Bayar utang (${p.utang})`, sub: 'Cicil sebanyak uang yang ada', disabled: !p.utang, cmd: { type: 'goto', act: 'bayar', layanan: l.id } });
    if (l.jenis === 'halte') for (const h of M.layanan.filter((x) => x.jenis === 'halte' && x.id !== l.id)) aksi.push({ label: `🚌 Naik angkot ke ${h.nama}`, sub: `${R.ANGKOT_BIAYA} Daun`, disabled: p.daun < R.ANGKOT_BIAYA, cmd: { type: 'goto', act: 'angkot', layanan: l.id, ke: h.id } });
    aksi.push({ label: '🚶 Jalan ke sini saja', cmd: { type: 'goto', act: 'lihat', layanan: l.id } });
    return { judul: esc(l.nama), ket: { ojek: 'Pangkalan ojek: kerja sampingan saat menganggur.', blk: 'Balai Latihan Kerja.', pinjol: 'Pinjaman online. Bunganya mencekik.', halte: 'Angkot antar-kabupaten.' }[l.jenis], aksi };
  }
  function aksiPemain(t) {
    const S = UI.S, p = me(), aksi = [];
    if (p.jalur === 'pejabat') aksi.push(skillAksi('pungli', t.seat));
    if (p.jalur === 'pengusaha' && t.jalur === 'pejabat') { aksi.push(skillAksi('suap', t.seat)); aksi.push(skillAksi('lapor', t.seat)); }
    if (p.jalur === 'rakyat' && t.jalur !== 'rakyat') aksi.push(skillAksi('viral', t.seat));
    return { judul: `<span style="color:${WARNA[t.seat]}">${esc(t.name)}</span> · ${esc(gelar(t))}`, ket: `🍃 ${rp(t.daun)} Daun${t.jalur !== 'rakyat' ? ` · Sorotan ${t.sorotan}` : ''}${t.jalur === 'pejabat' ? ` · Suara ${rp(t.suara)}` : ''}${t.jalur === 'pengusaha' ? ` · ${H.milik(S, t).length} lahan` : ''}`, aksi };
  }

  // ---------- tawaran damai & perkara ----------
  function renderTawar() {
    const S = UI.S, p = me(); if (!p) return;
    let html = '';
    for (const t of S.tawar) if (t.ke === UI.mySeat) html += `<div><span>📋 ${esc(M.plots[t.plot].nama)} disegel ${esc(S.players[t.dari].name)}. "Uang damai" ${t.biaya} Daun? (${Math.ceil((t.until - S.tick) / R.HZ)} dtk)</span><button data-damai="${t.id}">Bayar</button></div>`;
    for (const x of S.pending) if (x.skill === 'pasal23' && x.owner === UI.mySeat) {
      const b = Math.round(R.LAHAN[M.plots[x.plot].jenis].nilai * R.SKILL.pasal23.suap);
      html += `<div><span>🧮 ${esc(S.players[x.from].name)} menjerat ${esc(M.plots[x.plot].nama)} dengan Pasal 2/3! (${Math.ceil((x.at - S.tick) / R.HZ)} dtk)</span><button data-suap="${x.id}">Amankan ${b}</button></div>`;
    }
    for (const x of S.pending) if (x.skill === 'akuisisi' && x.owner === UI.mySeat) html += `<div><span>📈 ${esc(S.players[x.from].name)} mengakuisisi ${esc(M.plots[x.plot].nama)}! Berdiri di halamannya untuk menggagalkan. (${Math.ceil((x.at - S.tick) / R.HZ)} dtk)</span><button data-jaga="${x.plot}">Jaga</button></div>`;
    if ($('#tawar').innerHTML !== html) $('#tawar').innerHTML = html;
  }
  $('#tawar').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.damai) cmd({ type: 'damai', id: +b.dataset.damai });
    if (b.dataset.suap) cmd({ type: 'suapBatal', id: +b.dataset.suap });
    if (b.dataset.jaga) cmd({ type: 'goto', act: 'lihat', plot: +b.dataset.jaga });
  });

  // ---------- input peta ----------
  let tekan = null;
  canvas.addEventListener('pointerdown', (e) => { tekan = { x: e.clientX, y: e.clientY, t: performance.now(), geser: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!tekan) return;
    const dx = e.clientX - tekan.x, dy = e.clientY - tekan.y;
    if (!tekan.geser && Math.hypot(dx, dy) > 10) { tekan.geser = true; UI.ikut = false; }
    if (tekan.geser) { const s = ren.zoom * 16; ren.geser(-dx / s, -dy / s); tekan.x = e.clientX; tekan.y = e.clientY; }
  });
  canvas.addEventListener('pointerup', (e) => {
    const t = tekan; tekan = null;
    if (!t || t.geser || !UI.S) return;
    ketuk(e.clientX, e.clientY);
  });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); ren.zoom = ren.zoom + (e.deltaY < 0 ? 1 : -1); }, { passive: false });
  function ketuk(cx, cy) {
    const r = canvas.getBoundingClientRect();
    const w = ren.keDunia(cx - r.left, cy - r.top), S = UI.S;
    // pemain lain
    const t = S.players.find((p) => p.seat !== UI.mySeat && Math.abs(p.x - w.x) < 0.7 && Math.abs(p.y - 0.35 - w.y) < 0.8);
    if (t) { UI.pilih = { seat: t.seat }; bukaSheet(() => aksiPemain(t), true); return; }
    const l = M.layanan.find((x) => Math.abs(x.x + 0.5 - w.x) < 0.9 && Math.abs(x.y + 0.5 - w.y) < 0.9);
    if (l) { bukaSheet(() => aksiLayanan(l), true); return; }
    const pm = M.plots.find((p) => M.inRect(p.gedung, Math.floor(w.x), Math.floor(w.y)) || M.inRect(p.ring, Math.floor(w.x), Math.floor(w.y)));
    if (pm) { UI.pilih = { plot: pm.id }; bukaSheet(() => aksiPlot(pm.id), true); return; }
    tutupSheet();
    UI.ikut = true;
    cmd({ type: 'move', x: w.x, y: w.y });
  }
  mini.addEventListener('click', (e) => {
    const r = mini.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * M.W, y = ((e.clientY - r.top) / r.height) * M.H;
    UI.ikut = true; cmd({ type: 'move', x, y });
  });
  $('#btn-zoomin').onclick = () => { ren.zoom = ren.zoom + 1; };
  $('#btn-zoomout').onclick = () => { ren.zoom = ren.zoom - 1; };
  $('#btn-speed').onclick = () => { UI.speed = UI.speed === 1 ? 2 : UI.speed === 2 ? 4 : 1; $('#btn-speed').textContent = `▶ ${UI.speed}×`; };
  $('#btn-menu').onclick = () => {
    UI.paused = UI.mode === 'lokal' || UI.mode === 'kisah';
    if (UI.mode === 'klien') $('#btn-speed').hidden = true;
    bukaSheet(() => ({ judul: '☰ Menu', ket: UI.paused ? 'Permainan dijeda.' : '', aksi: [
      { label: '▶ Lanjut main', fn: () => { UI.paused = false; } },
      { label: '🎯 Pusatkan kamera padaku', fn: () => { UI.ikut = true; UI.paused = false; } },
      { label: '❓ Cara main', fn: () => { bantuan(); }, tetap: true },
      { label: UI.mode === 'lokal' || UI.mode === 'kisah' ? '🏠 Keluar ke menu (tersimpan)' : '🏠 Keluar dari room', fn: () => keluar() },
    ] }));
  };
  function bantuan() {
    isiSheet({ judul: '❓ Cara main', ket: `<p><b>Ketuk</b> peta untuk berjalan. Ketuk gedung atau papan untuk melihat aksi. Seret untuk melihat-lihat, ☰ → pusatkan kamera.</p>
      <p><b>Rakyat:</b> lamar kerja di papan 📢 LOKER, absen tiap bulan supaya digaji. Tiap bulan biaya hidup ${R.BIAYA_HIDUP} Daun. Uang habis = pinjol & debt collector. Ngojek 🛵, kursus 🎓, dan nongkrong menambah Pengalaman & Koneksi untuk naik kelas.</p>
      <p><b>Pejabat:</b> duduki kantor (berdiri di lingkaran halaman). Wilayahmu = kelurahan/kecamatan/… kantor itu. Peras dengan Pungli, Sidak, Pasal 2/3. Bansos membeli Suara. Kantor Bupati ke atas hanya bisa direbut saat PEMILU. Puncak: Istana.</p>
      <p><b>Pengusaha:</b> kuasai lahan (berdiri di lingkaran halaman, bayar izin). Lahan menghasilkan Daun. Suap pejabat, laporkan ke KPK, akuisisi dari jauh. Puncak: Presiden Direktur (butuh pelabuhan/bandara).</p>
      <p><b>Sorotan</b> 100 = OTT: uang disita, turun pangkat. Pemimpin lebih disorot media.</p>`, aksi: [] });
  }
  function keluar() { if (UI.mode === 'lokal' || UI.mode === 'kisah') simpan(); clearInterval(UI.iv); if (UI.net) UI.net.leave(); UI.game = null; UI.S = null; UI.mode = null; UI.paused = false; tutupSheet(); $('#banner').hidden = true; $('#dialog').hidden = true; $('#kartu-bab').hidden = true; show('judul'); cekLanjut(); }
  addEventListener('resize', () => ren.resize());

  // ---------- akhir ----------
  function tampilAkhir() {
    const S = UI.S, w = S.winner, p = me();
    if (UI.mode === 'kisah') return akhirKisah();
    if (UI.mode === 'lokal') store.del('drki_simpan');
    const rank = H.peringkat(S);
    const menang = w.seat === UI.mySeat;
    const st = S.stats, g = (k) => st[k] || 0;
    $('#akhir-isi').innerHTML = `<div style="font-size:44px">${menang ? '🏆' : '🏛️'}</div>
      <h2>${menang ? 'Kamu sampai di puncak!' : `${esc(S.players[w.seat].name)} sampai di puncak`}</h2>
      <p class="kecil">${esc(S.players[w.seat].name)} menjadi <b>${esc(w.gelar)}</b> di bulan ${Math.ceil(S.tick / R.BULAN)}${w.alasan === 'waktu' ? ' (waktu habis, paling dekat ke puncak)' : ''}.</p>
      <div class="rank">${rank.map((r, i) => `<div><span>${['🥇', '🥈', '🥉', '4.'][i]} <b style="color:${WARNA[r.seat]}">${esc(r.name)}</b> · ${esc(r.gelar)}</span><span>💼 ${r.kekayaan}</span></div>`).join('')}</div>
      <h3>📋 Laporan Korban</h3>
      <ul class="kecil" style="font-size:13px;color:var(--ink)">
        <li>💵 Pungli terkumpul: <b>${g('pungli')}</b> Daun · "uang damai" sidak: <b>${g('damai')}</b> · suap: <b>${g('suap') + g('suap_batal')}</b></li>
        <li>📋 Usaha disegel: <b>${g('sidak')}</b> kali (${g('sidak_npc')} milik warga) · 🧮 disita Pasal 2/3: <b>${g('pasal23')}</b></li>
        <li>✂️ Pekerja kena PHK massal: <b>${g('phk_npc') + g('phk_pemain')}</b> · 📉 bangkrut: <b>${g('bangkrut')}</b></li>
        <li>📱 Pinjol: <b>${g('pinjol')}</b> Daun utang · ditagih debt collector <b>${g('ditagih')}</b> kali</li>
        <li>📹 Viral: <b>${g('viral')}</b> · dilaporkan balik pasal karet: <b>${g('karet')}</b> · 🚨 OTT: <b>${g('ott')}</b></li>
        <li>🗳️ Setoran ke atasan: <b>${g('setoran_atas')}</b> Daun</li>
      </ul>
      <button class="btn utama" id="btn-lagi"><b>Main lagi</b></button><button class="btn" id="btn-judul"><b>Ke menu</b></button>`;
    show('akhir');
    $('#btn-lagi').hidden = UI.mode !== 'lokal';
    $('#btn-lagi').onclick = () => mulaiSkirmish();
    $('#btn-judul').onclick = () => keluar();
  }

  // ---------- Petualangan ----------
  const dialogBuka = () => !$('#dialog').hidden || !$('#kartu-bab').hidden;
  function tampilDialog() {
    const K = UI.S.kisah;
    if (!K || !K.dialog.length) { $('#dialog').hidden = true; $('#kartu-bab').hidden = true; return; }
    const d = K.dialog[0];
    if (d.siapa === 'bab') {
      $('#dialog').hidden = true;
      $('#kb-no').textContent = 'Petualangan'; $('#kb-judul').textContent = d.teks; $('#kb-sub').textContent = d.sub || '';
      $('#kartu-bab').hidden = false;
      if (K.checkpoint) { K.checkpoint = false; store.set('drki_kisah_cp', { S: JSON.parse(JSON.stringify(UI.S)), waktu: Date.now() }); simpan(); }
      return;
    }
    $('#kartu-bab').hidden = true;
    const [em, nama] = D.kisah.TOKOH[d.siapa] || ['💬', d.siapa];
    $('#d-potret').textContent = em; $('#d-siapa').textContent = nama || ''; $('#d-siapa').hidden = !nama;
    $('#d-teks').textContent = d.teks;
    $('#dialog').hidden = false;
  }
  function majuDialog() { if (UI.S && UI.S.kisah) UI.S.kisah.dialog.shift(); tampilDialog(); if (!dialogBuka()) UI.last = performance.now(); }
  $('#d-lanjut').onclick = majuDialog;
  $('#kb-lanjut').onclick = majuDialog;
  function mulaiKisah(S0) {
    UI.selesai = false;
    mulaiLokal(S0, { mode: 'kisah' });
    tampilDialog();
  }
  $('#btn-petualangan').onclick = () => {
    if (store.get('drki_kisah', null) && !confirm('Mulai Petualangan baru? Simpanan lama akan ditimpa.')) return;
    store.set('drki_nama', nama());
    const S = D.kisah.baru(nama(), (Date.now() % 1e9) | 0);
    S.kisah.dialog.unshift({ siapa: 'bab', teks: 'Bab 1: Kampung', sub: D.kisah.BAB[0].sub });
    store.set('drki_kisah_cp', { S: JSON.parse(JSON.stringify(S)), waktu: Date.now() });
    mulaiKisah(S);
  };
  $('#btn-kisah-lanjut').onclick = () => { const kv = store.get('drki_kisah', null); if (kv) mulaiKisah(kv.S); };
  function akhirKisah() {
    const S = UI.S, menang = S.winner.seat === 0, st = S.stats, g = (k) => st[k] || 0;
    if (menang) store.del('drki_kisah');
    const p = S.players[0];
    $('#akhir-isi').innerHTML = menang ? `<div style="font-size:44px">🏆</div><h2>Tamat: ${esc(S.winner.gelar)}</h2>
      <p>Dari pengangguran di kampung Dahanraya, ${esc(p.name)} kini ${esc(S.winner.gelar)}. Ibu menonton pelantikanmu di televisi tetangga, karena televisinya sendiri disita debt collector bertahun-tahun lalu.</p>
      <p class="kecil">Perjalananmu ke puncak dibayar oleh orang lain:</p>
      <ul style="font-size:13px">
        <li>💵 Pungli: <b>${g('pungli')}</b> Daun · uang damai: <b>${g('damai')}</b> · suap: <b>${g('suap') + g('suap_batal')}</b></li>
        <li>📋 Usaha disegel <b>${g('sidak')}</b> kali · 🧮 disita Pasal 2/3: <b>${g('pasal23')}</b></li>
        <li>✂️ Pekerja kena PHK: <b>${g('phk_npc') + g('phk_pemain')}</b> · 📉 bangkrut: <b>${g('bangkrut')}</b></li>
        <li>📱 Ditagih debt collector <b>${g('ditagih')}</b> kali · 🚨 OTT: <b>${g('ott')}</b></li>
      </ul>
      <button class="btn utama" id="btn-judul2" style="text-align:center"><b>Ke menu</b></button>`
      : `<div style="font-size:44px">🏛️</div><h2>${esc(S.players[S.winner.seat].name)} sampai lebih dulu</h2>
      <p>${esc(S.players[S.winner.seat].name)} menjadi ${esc(S.winner.gelar)}. Kursimu hari ini kosong, tapi di negeri ini selalu ada kesempatan kedua.</p>
      <button class="btn utama" id="btn-ulang" style="text-align:center"><b>↺ Ulangi bab ${S.kisah.bab} dari awal</b></button>
      <button class="btn" id="btn-judul2" style="text-align:center"><b>Ke menu</b></button>`;
    show('akhir');
    $('#btn-judul2').onclick = () => keluar();
    const u = $('#btn-ulang');
    if (u) u.onclick = () => { const cp = store.get('drki_kisah_cp', null); if (cp) { store.set('drki_kisah', cp); mulaiKisah(cp.S); } };
  }

  // ---------- online ----------
  const SB_URL = 'https://axlmcglultvdxuwbspci.supabase.co', SB_KEY = 'sb_publishable_lUOhxk6WVX8jskieKVFtfg_ZPx7Dk0z';
  const myId = (store.get('drki_id', null) || (() => { const id = Math.random().toString(36).slice(2, 10); store.set('drki_id', id); return id; })()) + (new URLSearchParams(location.search).get('as') || '');
  let enc = null, lastKirim = 0;
  function siarkan() {
    const S = UI.S;
    if (S.tick % 50 === 0) { UI.net.paket(D.snap.keyframe(S)); enc.reset(); enc.delta(S); lastKirim = S.tick; return; }
    if (S.tick % 3 !== 0 && S.phase === 'play') return;
    const d = enc.delta(S);
    if (Object.keys(d).length === 1 && S.tick - lastKirim < 10) return;   // tidak ada perubahan: hemat kuota
    UI.net.paket(d); lastKirim = S.tick;
  }
  UI.net = D.Room({
    url: SB_URL, key: SB_KEY, prefix: 'drki', myId, myName: () => nama(), preset: () => preset, lokal: new URLSearchParams(location.search).has('lokal'),
    onHello() { if (UI.mode === 'host' && UI.S) { UI.net.paket(D.snap.keyframe(UI.S)); enc.reset(); enc.delta(UI.S); } },
    onAction(pid, c) {
      if (UI.mode !== 'host' || !UI.S) return;
      const p = UI.S.players.find((x) => x.pid === pid);
      if (p) UI.game.cmd(Object.assign({}, c, { seat: p.seat, bot: false }));
    },
    onLobby(L) { if (UI.mode === 'klien') { if (L.started && !UI.S) $('#l-tunggu').textContent = 'Memulai…'; renderLobi(); } },
    onPacket(pkt) {
      if (UI.mode !== 'klien') return;
      if (!UI.S && !pkt.k) return;   // tunggu keyframe
      const awal = !UI.S;
      UI.S = D.snap.terapkan(UI.S, pkt, UI.mySeat);
      if (awal) {
        UI.mySeat = UI.S.players.findIndex((p) => p.pid === myId);
        if (UI.mySeat < 0) { toast('Kamu menonton: room sudah penuh.'); UI.mySeat = 0; }
        UI.lastEv = UI.S.evN; UI.lastLog = UI.S.logN; UI.selesai = false;
        show('game'); ren.resize(); renderSkill(); renderHud(); $('#btn-speed').hidden = true;
        toast('Kamu rakyat biasa. Cari kerja dulu: datangi papan 📢 LOKER.', 4000);
      }
      if (UI.S.phase === 'end' && !UI.selesai) { UI.selesai = true; setTimeout(tampilAkhir, 1200); }
    },
    onPresence(ps, hostAda) {
      if (UI.mode === 'host') renderLobi();
      if (UI.mode === 'klien') { $('#banner').hidden = hostAda || !UI.S; $('#banner').textContent = '📴 Host terputus. Tunggu host kembali, atau keluar.'; renderLobi(); }
    },
  });
  function renderLobi() {
    const L = UI.net.lobby; if (!L) return;
    $('#l-kode').textContent = L.code;
    $('#l-pemain').innerHTML = (L.players || []).map((p, i) => `<div><span style="color:${WARNA[i]}">● ${esc(p.name)}${p.id === myId ? ' (kamu)' : ''}${p.id === L.hostId ? ' · host' : ''}</span></div>`).join('')
      + Array.from({ length: Math.max(0, 4 - (L.players || []).length) }, () => '<div><span class="kecil">🤖 bot</span></div>').join('');
    $('#l-preset').textContent = `Durasi: ${L.preset === 'normal' ? 'Normal ±45 menit' : 'Kilat ±30 menit'}`;
    $('#btn-mulai').hidden = UI.mode !== 'host'; $('#l-tunggu').hidden = UI.mode === 'host';
  }
  const kodeBaru = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ'[Math.floor(Math.random() * 23)]).join('');
  $('#btn-host').onclick = async () => {
    if (!UI.net.siap()) return toast('Mode online belum siap (koneksi Supabase).');
    store.set('drki_nama', nama()); UI.mode = 'host'; UI.S = null;
    try { await UI.net.open(kodeBaru(), true); } catch (e) { UI.mode = null; return toast('Gagal terhubung: ' + e.message); }
    renderLobi(); show('lobi');
  };
  async function gabung(kode) {
    if (!UI.net.siap()) return toast('Mode online belum siap (koneksi Supabase).');
    kode = (kode || '').trim().toUpperCase(); if (kode.length !== 4) return toast('Kode room 4 huruf.');
    store.set('drki_nama', nama()); UI.mode = 'klien'; UI.S = null; UI.last = performance.now();
    try { await UI.net.open(kode, false); } catch (e) { UI.mode = null; return toast('Gagal terhubung: ' + e.message); }
    UI.net.lobby = { code: kode, players: [] }; renderLobi(); show('lobi');
    clearInterval(UI.iv); UI.iv = setInterval(tick, 25);
  }
  $('#btn-gabung').onclick = () => gabung($('#in-kode').value);
  $('#btn-l-keluar').onclick = () => keluar();
  $('#btn-bagikan').onclick = async () => {
    const url = location.origin + location.pathname + '?room=' + UI.net.lobby.code;
    try { if (navigator.share) await navigator.share({ title: 'Dari Rakyat ke Istana', text: `Main bareng! Kode room ${UI.net.lobby.code}`, url }); else { await navigator.clipboard.writeText(url); toast('Link disalin!'); } } catch (e) {}
  };
  $('#btn-mulai').onclick = () => {
    const L = UI.net.lobby;
    const bots = ['Bu Ratna', 'Pak Karyo', 'Mas Doni', 'Mbak Lia'];
    const players = L.players.slice(0, 4).map((p) => ({ name: p.name, bot: false, pid: p.id }));
    while (players.length < 4) players.push({ name: bots[players.length], bot: true, strat: players.length % 2 ? 'pejabat' : 'pengusaha' });
    L.started = true; UI.net.pushLobby();
    enc = D.snap.encoder();
    UI.selesai = false;
    mulaiLokal(null, { players, seed: (Date.now() % 1e9) | 0, preset: L.preset, afk: true });
    UI.mode = 'host';
    UI.mySeat = players.findIndex((p) => p.pid === myId);
    UI.net.paket(D.snap.keyframe(UI.S)); enc.delta(UI.S);
    $('#banner').hidden = false; $('#banner').textContent = '🏠 Kamu host: biarkan tab ini terbuka & terlihat supaya permainan teman tidak berhenti.';
    setTimeout(() => { $('#banner').hidden = true; }, 8000);
    $('#btn-speed').hidden = true;
  };

  // ---------- judul ----------
  const nama = () => ($('#in-nama').value.trim() || 'Kamu').slice(0, 12);
  function mulaiSkirmish() {
    store.set('drki_nama', nama());
    UI.selesai = false;
    const players = [{ name: nama(), bot: false, pid: 'lokal' }, { name: 'Bu Ratna', bot: true, strat: 'pejabat' }, { name: 'Pak Karyo', bot: true, strat: 'pengusaha' }, { name: 'Mas Doni', bot: true, strat: 'pejabat' }];
    mulaiLokal(null, { players, seed: (Date.now() % 1e9) | 0, preset });
  }
  $('#btn-skirmish').onclick = mulaiSkirmish;
  $('#btn-lanjut').onclick = () => { const sv = store.get('drki_simpan', null); if (!sv) return; UI.selesai = false; preset = sv.S.preset; mulaiLokal(sv.S, { players: null }); };
  $('#preset').onclick = (e) => { const b = e.target.closest('[data-p]'); if (!b) return; preset = b.dataset.p; store.set('drki_preset', preset); for (const x of $('#preset').children) x.classList.toggle('on', x === b); };
  for (const x of $('#preset').children) x.classList.toggle('on', x.dataset.p === preset);
  $('#in-nama').value = store.get('drki_nama', '');
  addEventListener('pagehide', () => { if (UI.mode === 'lokal' || UI.mode === 'kisah') simpan(); });
  const qRoom = new URLSearchParams(location.search).get('room');
  if (qRoom) { $('#in-kode').value = qRoom.toUpperCase(); toast(`Isi namamu lalu tekan Gabung untuk masuk room ${qRoom.toUpperCase()}.`, 4000); }
  D.sprites.siap.then(() => { ren.init(); cekLanjut(); requestAnimationFrame(frame); });
})();
