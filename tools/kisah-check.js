// node tools/kisah-check.js — Petualangan dimainkan otomatis (kursi 0 = bot): semua bab tuntas, durasi tiap bab, rival tidak menang sebelum bab 4.
const assert = require('assert');
const D = require('path').join(__dirname, '..');
const Sim = require(D + '/js/sim/sim.js'), K = require(D + '/js/campaign.js'), R = require(D + '/js/sim/rules.js');
const B = require(D + '/js/sim/bots.js');
function main(seed, strat) {
  const S = K.baru('Kamu', seed);
  S.players[0].bot = true; S.players[0].strat = strat;
  const g = Sim.createGame(null, { state: S });
  const bab = {}; let last = 1;
  while (S.phase === 'play' && S.tick < 160 * R.BULAN) {
    g.step();
    if (S.tick % 10 === 0) { K.periksa(S); S.kisah.dialog.length = 0; if (S.kisah.bab !== last) { bab[last] = S.tick / R.BULAN; last = S.kisah.bab; } }
  }
  return { S, bab, menang: S.winner && S.winner.seat === 0, menit: S.tick / R.BULAN, babAkhir: S.kisah.bab };
}
if (require.main === module) {
  let gagal = 0;
  for (const strat of ['pejabat', 'pengusaha']) {
    const res = [];
    for (let s = 1; s <= 30; s++) res.push(main(s, strat));
    const med = (a) => { a = a.filter((x) => x != null).sort((x, y) => x - y); return a.length ? a[a.length >> 1].toFixed(1) : '-'; };
    const sampai4 = res.filter((r) => r.babAkhir === 4).length, menang = res.filter((r) => r.menang).length, rivalDini = res.filter((r) => r.S.winner && r.babAkhir < 4).length;
    console.log(`${strat}: bab1 ${med(res.map((r) => r.bab[1]))} · bab2 ${med(res.map((r) => r.bab[2]))} · bab3 ${med(res.map((r) => r.bab[3]))} · selesai ${med(res.map((r) => r.menit))} menit · sampai bab 4: ${sampai4}/30 · menang: ${menang}/30 · rival menang sebelum bab 4: ${rivalDini}`);
    if (sampai4 < 27 || rivalDini > 0) gagal++;
  }
  console.log(gagal ? 'GAGAL' : 'OK');
  process.exit(gagal ? 1 : 0);
}
module.exports = { main };
