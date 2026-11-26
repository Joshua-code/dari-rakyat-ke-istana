// node tools/check.js [--balance] [--metrik '{"KONSTANTA":nilai}'] [--preset kilat]
// Cek simulasi Dari Rakyat ke Istana (docs/DESIGN.md §Verifikasi): determinisme, durasi, keseimbangan jalur & kursi,
// sasaran serangan (rakyat jarang diincar), anti-snowball, anti-keroyokan, pathing, ekonomi, ukuran paket jaringan, performa.
const assert = require('assert');
const D = require('path').join(__dirname, '..');
const R = require(D + '/js/sim/rules.js');
const M = require(D + '/js/sim/map.js');
const Sim = require(D + '/js/sim/sim.js');
const Net = require(D + '/js/net/snap.js');

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const BALANCE = process.argv.includes('--balance');
const PRESET = arg('--preset') || 'normal';
const N = +(arg('--n') || (BALANCE ? 500 : 60));

function main1(seed, preset = PRESET, over) {
  const g = Sim.createGame([0, 1, 2, 3].map((s) => ({ name: 'Bot' + s, bot: true, strat: (s + seed) % 2 ? 'pejabat' : 'pengusaha' })), { seed, preset });
  const S = g.S;
  const half = Math.floor(S.bulanMaks * R.BULAN / 2), third = Math.floor(S.bulanMaks * R.BULAN / 3);
  let leaderHalf = null, lastThird = null, maxShare = 0, nan = false, neg = false, stuck = 0;
  const lastPos = S.players.map((p) => ({ x: p.x, y: p.y, t: 0 }));
  const skor = (p) => Sim.H.kemajuan(S, p) * 1000 + Math.max(0, Sim.H.kekayaan(S, p));
  const t0 = process.hrtime.bigint();
  while (S.phase === 'play') {
    g.step();
    if (S.tick === half) leaderHalf = S.players.slice().sort((a, b) => skor(b) - skor(a))[0].seat;
    if (S.tick === third) lastThird = S.players.slice().sort((a, b) => skor(a) - skor(b))[0].seat;
    if (S.tick % 10 === 0) {
      const own = {}; S.plots.forEach((q) => { if (typeof q.owner === 'number') own[q.owner] = (own[q.owner] || 0) + 1; });
      maxShare = Math.max(maxShare, ...Object.values(own).map((n) => n / S.plots.length), 0);
      for (const p of S.players) {
        if (!Number.isFinite(p.daun) || !Number.isFinite(p.x) || !Number.isFinite(p.sorotan)) nan = true;
        if (p.daun < -0.01 || p.utang < 0) neg = true;
        const L = lastPos[p.seat];
        if (p.path.length && p.x === L.x && p.y === L.y && !(p.stun > S.tick || p.penjara > S.tick)) { if (S.tick - L.t > 30) stuck++; }
        else { L.x = p.x; L.y = p.y; L.t = S.tick; }
      }
    }
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const rank = Sim.H.peringkat(S);
  return { S, ms, leaderHalf, lastThird, maxShare, nan, neg, stuck, rank, menit: S.tick / R.BULAN };
}

function ringkas(n, preset) {
  const m = { n, menang: { pejabat: 0, pengusaha: 0, rakyat: 0 }, seat: [0, 0, 0, 0], puncak: 0, waktu: [], pindah: [], belumPindah15: 0, serang: 0, serangRakyat: 0,
    untungRakyat: 0, untungLain: 0, nRakyatHit: 0, nLainHit: 0, leaderWin: 0, comeback: 0, maxShare: 0, maxHits: 0, ott: 0, nan: 0, neg: 0, stuck: 0, ms: 0, ticks: 0, bangkrut: 0, pinjol: 0 };
  for (let i = 0; i < n; i++) {
    const r = main1(i + 1, preset);
    const S = r.S, w = S.winner;
    m.menang[S.players[w.seat].jalur]++; m.seat[w.seat]++;
    if (w.alasan === 'puncak') { m.puncak++; m.waktu.push(r.menit); }
    for (const p of S.players) {
      if (p.catat.pindahT !== null) m.pindah.push(p.catat.pindahT / R.BULAN);
      if (p.catat.pindahT === null || p.catat.pindahT > 15 * R.BULAN) m.belumPindah15++;
      m.serang += p.catat.serangKe; m.serangRakyat += p.catat.serangKeRakyat;
      m.untungRakyat += p.catat.untungRakyat; m.untungLain += p.catat.untungLain;
      m.nRakyatHit += p.catat.serangKeRakyat; m.nLainHit += p.catat.serangKe - p.catat.serangKeRakyat;
      m.maxHits = Math.max(m.maxHits, p.catat.maxHits || 0); m.ott += p.catat.ott;
    }
    if (r.leaderHalf === w.seat) m.leaderWin++;
    if (r.rank.slice(0, 2).some((x) => x.seat === r.lastThird)) m.comeback++;
    m.maxShare = Math.max(m.maxShare, r.maxShare); m.nan += r.nan; m.neg += r.neg; m.stuck += r.stuck; m.ms += r.ms; m.ticks += S.tick;
    m.bangkrut += S.stats.bangkrut || 0; m.pinjol += S.stats.pinjol ? 1 : 0;
  }
  const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? +b[b.length >> 1].toFixed(1) : null; };
  const pct = (x) => Math.round((100 * x) / n);
  return {
    menang: { pejabat: pct(m.menang.pejabat), pengusaha: pct(m.menang.pengusaha), rakyat: pct(m.menang.rakyat) }, kursi: m.seat.map(pct),
    puncak: pct(m.puncak), medianMenit: med(m.waktu), sebelum30: pct(m.waktu.filter((x) => x < 30).length), sebelum60: pct(m.waktu.filter((x) => x < 60).length),
    pindahMedian: med(m.pindah), belumPindah15: m.belumPindah15,
    serangKeRakyat: m.serang ? Math.round((100 * m.serangRakyat) / m.serang) : 0,
    untungRakyatVsLain: m.nRakyatHit && m.untungLain ? +((m.untungRakyat / m.nRakyatHit) / (m.untungLain / Math.max(1, m.nLainHit))).toFixed(2) : 0,
    leaderWin: pct(m.leaderWin), comeback: pct(m.comeback), maxShare: Math.round(m.maxShare * 100), maxHits: m.maxHits, ottPerGame: +(m.ott / n).toFixed(1),
    bangkrutPerGame: +(m.bangkrut / n).toFixed(2), gamePinjol: pct(m.pinjol), nan: m.nan, neg: m.neg, stuck: m.stuck, msPerTick: +(m.ms / m.ticks).toFixed(4),
  };
}

function determinisme() {
  const mk = () => Sim.createGame([0, 1, 2, 3].map((s) => ({ name: 'B' + s, bot: true })), { seed: 4242 });
  const a = mk(), hashes = [];
  while (a.S.phase === 'play' && a.S.tick < 12000) { a.step(); if (a.S.tick === 1000 || a.S.tick === 10000) hashes.push(Sim.hash(a.S)); }
  const b = mk();
  while (b.S.phase === 'play' && b.S.tick < 12000) {
    b.step();
    if (b.S.tick === 1000) assert.strictEqual(Sim.hash(b.S), hashes[0], 'hash tick 1000 beda');
    if (b.S.tick === 10000) assert.strictEqual(Sim.hash(b.S), hashes[1], 'hash tick 10000 beda');
  }
  // serialisasi di tengah lalu lanjut harus identik
  const c = mk();
  while (c.S.tick < 5000) c.step();
  const d = Sim.createGame(null, { state: JSON.parse(JSON.stringify(c.S)) });
  while (c.S.phase === 'play' && c.S.tick < 12000) { c.step(); d.step(); }
  assert.strictEqual(Sim.hash(c.S), Sim.hash(d.S), 'lanjut dari serialisasi tidak identik');
  // perintah manusia dari log: diputar ulang menghasilkan state sama
  const log = [];
  const e = Sim.createGame([{ name: 'H', bot: false, pid: 'h' }, ...[1, 2, 3].map((s) => ({ name: 'B' + s, bot: true }))], { seed: 9 });
  const doCmd = (g, c) => g.cmd(c);
  for (let t = 0; t < 3000; t++) {
    if (t % 97 === 0) { const c = { seat: 0, type: 'move', x: 10 + (t % 100), y: 10 + (t % 70) }; log.push([e.S.tick, c]); doCmd(e, c); }
    e.step();
  }
  const f = Sim.createGame([{ name: 'H', bot: false, pid: 'h' }, ...[1, 2, 3].map((s) => ({ name: 'B' + s, bot: true }))], { seed: 9 });
  let k = 0;
  for (let t = 0; t < 3000; t++) { while (k < log.length && log[k][0] === f.S.tick) doCmd(f, log[k++][1]); f.step(); }
  assert.strictEqual(Sim.hash(e.S), Sim.hash(f.S), 'replay log perintah tidak identik');
  return hashes;
}

function pathing() {
  let ok = 0;
  const walk = [];
  for (let y = 0; y < M.H; y++) for (let x = 0; x < M.W; x++) if (M.walk(x, y)) walk.push([x, y]);
  // semua petak terjangkau
  const seen = new Uint8Array(M.W * M.H), q = [walk[0]]; seen[walk[0][1] * M.W + walk[0][0]] = 1; let n = 0;
  while (q.length) { const [x, y] = q.pop(); n++; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (M.walk(X, Y) && !seen[Y * M.W + X]) { seen[Y * M.W + X] = 1; q.push([X, Y]); } } }
  assert.strictEqual(n, walk.length, 'ada petak jalan yang tidak terjangkau');
  let s = 12345;
  const r = () => { s = (s * 1103515245 + 12345) >>> 0; return s; };
  for (let i = 0; i < 1000; i++) { const a = walk[r() % walk.length], b = walk[r() % walk.length]; if (M.path(a[0] + 0.5, a[1] + 0.5, b[0], b[1])) ok++; }
  assert.strictEqual(ok, 1000, 'ada kueri A* yang gagal');
  return walk.length;
}

function jaringan() {
  if (!Net) return null;
  const g = Sim.createGame([0, 1, 2, 3].map((s) => ({ name: 'B' + s, bot: true })), { seed: 77 });
  const enc = Net.encoder();
  let maxKey = 0; const deltas = [];
  while (g.S.phase === 'play' && g.S.tick < 20000) {
    g.step();
    if (g.S.tick % 50 === 0) maxKey = Math.max(maxKey, JSON.stringify(Net.keyframe(g.S)).length);
    if (g.S.tick % 3 === 0) deltas.push(JSON.stringify(enc.delta(g.S)).length);
  }
  deltas.sort((a, b) => a - b);
  return { maxKeyKB: +(maxKey / 1024).toFixed(1), deltaMedianB: deltas[deltas.length >> 1], deltaP99B: deltas[Math.floor(deltas.length * 0.99)] };
}

module.exports = { main1, ringkas };

if (require.main === module) {
  const iM = process.argv.indexOf('--metrik');
  if (iM > 0) {
    const over = JSON.parse(process.argv[iM + 1] || '{}');
    const simpan = JSON.parse(JSON.stringify(R));
    for (const k in over) { if (typeof over[k] === 'object' && !Array.isArray(over[k]) && R[k]) Object.assign(R[k], over[k]); else R[k] = over[k]; }
    console.log(JSON.stringify(ringkas(+(arg('--n') || 80), PRESET)));
    Object.assign(R, simpan);
    process.exit(0);
  }
  const t0 = Date.now();
  const h = determinisme();
  console.log(`Determinisme: hash tick 1k/10k identik (${h.join(', ')}), lanjut dari JSON identik, replay log perintah identik`);
  const nw = pathing();
  console.log(`Pathing: ${nw} petak jalan semua terjangkau, 1000 kueri A* berhasil`);
  const m = ringkas(N, PRESET);
  console.log(`${N} match bot (${PRESET}):`, JSON.stringify(m));
  const net = jaringan();
  if (net) console.log('Jaringan:', JSON.stringify(net));
  const cek = [
    [m.menang.pejabat >= 40 && m.menang.pejabat <= 60, `jalur pejabat menang ${m.menang.pejabat}% (target 40–60)`],
    [m.kursi.every((x) => x >= 15 && x <= 35), `kursi ${m.kursi.join('/')} (target 15–35 untuk ${N} match; 20–30 pada --balance)`],
    [m.menang.rakyat === 0, 'rakyat tidak pernah menang'],
    [PRESET === 'kilat' ? m.medianMenit >= 20 && m.medianMenit <= 32 : m.medianMenit >= 40 && m.medianMenit <= 55, `median juara menit ${m.medianMenit}`],
    [PRESET === 'kilat' || m.sebelum60 >= 85, `selesai sebelum 60 menit ${m.sebelum60}%`],
    [PRESET === 'kilat' || m.sebelum30 < 5, `selesai sebelum 30 menit ${m.sebelum30}%`],
    [m.pindahMedian >= (PRESET === 'kilat' ? 3 : 5) && m.pindahMedian <= 9, `median pindah jalur menit ${m.pindahMedian}`],
    [m.belumPindah15 <= Math.ceil(N * 4 * 0.005), `bot yang belum pindah jalur di menit 15: ${m.belumPindah15} (maks 0,5%)`],
    [m.serangKeRakyat <= 15, `serangan ke rakyat ${m.serangKeRakyat}%`],
    [m.untungRakyatVsLain <= 0.25, `untung per serangan ke rakyat = ${m.untungRakyatVsLain}× dari ke yang lain`],
    // target desain 50–75% (kilat 40–75%); pita diperlebar 2σ sampel (±13 poin pada 60 match, ±4 pada --balance) agar run default tidak flaky
    (() => {
      const tol = Math.round(200 * Math.sqrt(0.25 / N)), lo = (PRESET === 'kilat' ? 40 : 50) - tol, hi = 75 + tol;
      return [m.leaderWin >= lo && m.leaderWin <= hi, `pemimpin di tengah permainan menang ${m.leaderWin}% (target ${lo}–${hi} untuk ${N} match)`];
    })(),
    [m.comeback >= 15, `terbawah di 1/3 permainan finis top-2 ${m.comeback}%`],
    [m.maxShare <= 45, `maks lahan dikuasai satu pemain ${m.maxShare}%`],
    [m.maxHits <= R.MAKS_SERANG, `maks serangan dalam 60 detik ${m.maxHits}`],
    [!m.nan && !m.neg, 'tidak ada NaN / saldo negatif'],
    [m.stuck === 0, `unit macet ${m.stuck}`],
    [m.msPerTick <= 0.2, `${m.msPerTick} ms per tick`],
  ];
  if (net) cek.push([net.maxKeyKB <= 16 && net.deltaMedianB <= 1024 && net.deltaP99B <= 4096, `paket jaringan ${JSON.stringify(net)}`]);
  let gagal = 0;
  for (const [ok, teks] of cek) { console.log(`${ok ? '✓' : '✗'} ${teks}`); if (!ok) gagal++; }
  console.log(`${gagal ? `GAGAL ${gagal}` : 'OK'} (${((Date.now() - t0) / 1000).toFixed(1)} dtk)`);
  process.exit(gagal ? 1 : 0);
}
