/* Dari Rakyat ke Istana — room online lewat Supabase Realtime Broadcast (tanpa tabel), host-authoritative.
 * Diadaptasi dari konoha-law/prototype/ndbd-net.js. Bedanya: aksi klien memakai nomor urut per pemain (seq tertinggi),
 * bukan Set aid yang terus membesar; host mengirim paket (keyframe/delta) dengan irama tetap dari loop permainan.
 * Kuota gratis Supabase: 100 pesan/detik & 2 juta pesan/bulan per proyek; 1 broadcast = 1 kirim + 1 per penerima.
 */
(function (root) {
  'use strict';
  /** Transport uji lokal (?lokal=1): BroadcastChannel antar-tab di browser yang sama, presence ditiru dengan detak tiap 1 detik. */
  function RoomLokal(o) {
    let bc = null, iv = 0;
    const hadir = new Map();
    const R = {
      code: null, isHost: false, lobby: null, online: new Set(), seq: 0, seqDari: {},
      siap() { return typeof BroadcastChannel !== 'undefined'; },
      async open(code, isHost) {
        R.leave();
        R.code = code; R.isHost = isHost; R.seqDari = {}; R.seq = 0;
        bc = new BroadcastChannel(o.prefix + '-' + code);
        if (isHost) R.lobby = { code, hostId: o.myId, started: false, players: [], preset: o.preset ? o.preset() : 'kilat' };
        const saya = () => ({ id: o.myId, name: o.myName(), host: isHost, ts: R.ts || (R.ts = Date.now()) });
        bc.onmessage = ({ data: m }) => {
          if (m.ev === 'here') { const baru = !hadir.has(m.p.id); hadir.set(m.p.id, Object.assign({}, m.p, { seen: Date.now() })); if (baru) R.onPresence(); return; }
          if (m.ev === 'hello' && R.isHost) { R.pushLobby(); o.onHello && o.onHello(m.p && m.p.id); }
          if (m.ev === 'act' && R.isHost) { const a = m.p; if ((R.seqDari[a.pid] || 0) >= a.seq) return; R.seqDari[a.pid] = a.seq; o.onAction && o.onAction(a.pid, a.c); }
          if (m.ev === 'lobby' && !R.isHost) { R.lobby = m.p; o.onLobby && o.onLobby(m.p); }
          if (m.ev === 'pkt' && !R.isHost) o.onPacket && o.onPacket(m.p);
        };
        hadir.set(o.myId, Object.assign(saya(), { seen: Date.now() }));
        iv = setInterval(() => {
          bc.postMessage({ ev: 'here', p: saya() });
          hadir.set(o.myId, Object.assign(saya(), { seen: Date.now() }));
          let ubah = false;
          for (const [id, p] of hadir) if (Date.now() - p.seen > 3500) { hadir.delete(id); ubah = true; }
          if (ubah) R.onPresence();
        }, 1000);
        bc.postMessage({ ev: 'here', p: saya() });
        if (!isHost) setTimeout(() => R.send('hello', { id: o.myId }), 300);
        R.onPresence();
      },
      onPresence() {
        const ps = [...hadir.values()].sort((a, b) => a.ts - b.ts);
        R.online = new Set(ps.map((p) => p.id));
        if (R.isHost && R.lobby && !R.lobby.started) { R.lobby.players = ps.slice(0, 4).map((p) => ({ id: p.id, name: p.name })); R.pushLobby(); }
        o.onPresence && o.onPresence(ps, ps.some((p) => p.host));
      },
      send(ev, p) { if (bc) bc.postMessage({ ev, p }); },
      kirim(c) { R.send('act', { pid: o.myId, seq: ++R.seq, c }); },
      pushLobby() { if (R.isHost && R.lobby) R.send('lobby', R.lobby); },
      paket(p) { if (R.isHost) R.send('pkt', p); },
      leave() { clearInterval(iv); if (bc) bc.close(); bc = null; hadir.clear(); R.lobby = null; R.online = new Set(); R.ts = 0; },
    };
    return R;
  }

  function Room(o) {
    if (o.lokal) return RoomLokal(o);
    const R = {
      sb: null, ch: null, code: null, isHost: false, lobby: null, online: new Set(), seq: 0, seqDari: {},
      siap() { return !!(o.url && root.supabase); },
      async open(code, isHost) {
        R.leave();
        R.code = code; R.isHost = isHost; R.seqDari = {}; R.seq = 0;
        if (!R.sb) R.sb = root.supabase.createClient(o.url, o.key, { realtime: { params: { eventsPerSecond: 20 } } });
        const ch = R.sb.channel(o.prefix + '-' + code, { config: { broadcast: { self: false }, presence: { key: o.myId } } });
        R.ch = ch;
        if (isHost) R.lobby = { code, hostId: o.myId, started: false, players: [], preset: o.preset ? o.preset() : 'kilat' };
        ch.on('presence', { event: 'sync' }, () => R.onPresence());
        ch.on('broadcast', { event: 'hello' }, ({ payload }) => { if (R.isHost) { R.pushLobby(); o.onHello && o.onHello(payload && payload.id); } });
        ch.on('broadcast', { event: 'act' }, ({ payload: a }) => {
          if (!R.isHost || !a || !a.pid) return;
          if ((R.seqDari[a.pid] || 0) >= a.seq) return;   // kiriman ulang / basi
          R.seqDari[a.pid] = a.seq;
          o.onAction && o.onAction(a.pid, a.c);
        });
        ch.on('broadcast', { event: 'lobby' }, ({ payload }) => { if (!R.isHost) { R.lobby = payload; o.onLobby && o.onLobby(payload); } });
        ch.on('broadcast', { event: 'pkt' }, ({ payload }) => { if (!R.isHost) o.onPacket && o.onPacket(payload); });
        await new Promise((res, rej) => {
          const to = setTimeout(() => rej(new Error('timeout')), 10000);
          ch.subscribe(async (status) => {
            if (status === 'SUBSCRIBED') {
              clearTimeout(to);
              await ch.track({ id: o.myId, name: o.myName(), host: isHost, ts: Date.now() });
              if (!isHost) R.send('hello', { id: o.myId });
              res();
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(to); rej(new Error(status)); }
          });
        });
      },
      onPresence() {
        const ps = Object.values(R.ch.presenceState()).map((a) => a[0]).filter(Boolean).sort((a, b) => a.ts - b.ts);
        R.online = new Set(ps.map((p) => p.id));
        if (R.isHost && R.lobby && !R.lobby.started) { R.lobby.players = ps.slice(0, 4).map((p) => ({ id: p.id, name: p.name })); R.pushLobby(); }
        o.onPresence && o.onPresence(ps, ps.some((p) => p.host));
      },
      send(event, payload) { if (R.ch) R.ch.send({ type: 'broadcast', event, payload }); },
      /** klien → host */
      kirim(c) { R.send('act', { pid: o.myId, seq: ++R.seq, c }); },
      pushLobby() { if (R.isHost && R.lobby) R.send('lobby', R.lobby); },
      paket(p) { if (R.isHost) R.send('pkt', p); },
      leave() { if (R.ch) { R.sb.removeChannel(R.ch); R.ch = null; } R.lobby = null; R.online = new Set(); },
    };
    return R;
  }
  (root.DRKI = root.DRKI || {}).Room = Room;
})(window);
