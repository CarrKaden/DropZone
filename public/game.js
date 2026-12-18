(() => {
'use strict';
const S = window.S, ART = window.ART, W3D = window.W3D;
const DT = 1 / S.TICK, INTERP = 110, TAU = Math.PI * 2;
const STICK_R = 60, FIRE_AT = 0.55;
const $ = id => document.getElementById(id);
const canvas = $('c'), ctx = canvas.getContext('2d');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = S.clamp;
const normAng = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };

// ------------------------------------------------------------------ screen
let W = 0, H = 0, DPR = 1, safe = { l: 0, r: 0, t: 0, b: 0 };
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  const cs = getComputedStyle($('safe'));
  safe = { l: parseFloat(cs.paddingLeft) || 0, r: parseFloat(cs.paddingRight) || 0, t: parseFloat(cs.paddingTop) || 0, b: parseFloat(cs.paddingBottom) || 0 };
  W3D.resize(W, H, DPR);
}
W3D.init($('gl'));
resize();
addEventListener('resize', resize);
addEventListener('orientationchange', () => setTimeout(resize, 250));
resize();

// ------------------------------------------------------------------ audio (synthesized, stereo-panned)
let actx = null, noiseBuf = null, engine = null, drone = null;
function unlockAudio() {
  try {
    if (!actx) {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      const len = (actx.sampleRate * 1.2) | 0;
      noiseBuf = actx.createBuffer(1, len, actx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (actx.state === 'suspended') actx.resume();
  } catch (e) { /* no audio */ }
}
function outFor(x) {
  if (!actx) return null;
  if (x == null || !actx.createStereoPanner) return actx.destination;
  const p = actx.createStereoPanner();
  p.pan.value = clamp((x - cam.x) / 700, -0.9, 0.9);
  p.connect(actx.destination);
  return p;
}
function noise(dur, f0, f1, vol, x, q) {
  if (!actx) return;
  const t = actx.currentTime;
  const src = actx.createBufferSource(); src.buffer = noiseBuf;
  const flt = actx.createBiquadFilter(); flt.type = 'lowpass'; if (q) flt.Q.value = q;
  flt.frequency.setValueAtTime(f0, t); flt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const g = actx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(flt); flt.connect(g); g.connect(outFor(x)); src.start(t); src.stop(t + dur + 0.02);
}
function tone(f0, f1, dur, vol, type, x) {
  if (!actx) return;
  const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(outFor(x)); o.start(t); o.stop(t + dur + 0.02);
}
const beep = (freq, dur, vol, type) => tone(freq, freq, dur, vol, type || 'square');
const SND = { pistol: [2600, 0.11, 0.45], smg: [3200, 0.07, 0.3], shotgun: [1300, 0.26, 0.75], rifle: [2200, 0.12, 0.45], sniper: [900, 0.45, 0.9] };
let soundsThisFrame = 0;
function playShot(w, vol, x) {
  if (!actx || vol < 0.03 || soundsThisFrame > 5) return;
  soundsThisFrame++;
  const [f, d, v] = SND[w] || SND.pistol;
  noise(d, f, 200, v * vol, x);
  tone(150, 40, d, 0.5 * v * vol, 'sine', x);
}
function playExplosion(vol, x) {
  noise(1.1, 900, 60, 0.9 * vol, x);
  tone(70, 25, 0.9, 0.8 * vol, 'sine', x);
}
function footstep(vol, x) { if (vol > 0.02) noise(0.05, 500, 150, vol, x, 2); }
function updateLoops(inVeh, spd, inPlane) {
  if (!actx) return;
  const t = actx.currentTime;
  if (inVeh && !engine) {
    const o = actx.createOscillator(), g = actx.createGain(), f = actx.createBiquadFilter();
    o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 500; g.gain.value = 0;
    o.connect(f); f.connect(g); g.connect(actx.destination); o.start();
    engine = { o, g };
  }
  if (engine) {
    engine.o.frequency.setTargetAtTime(45 + spd * 0.16, t, 0.1);
    engine.g.gain.setTargetAtTime(inVeh ? 0.05 : 0, t, 0.15);
    if (!inVeh && engine.g.gain.value < 0.002) { engine.o.stop(); engine = null; }
  }
  if (inPlane && !drone) {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = 'triangle'; o.frequency.value = 72; g.gain.value = 0;
    o.connect(g); g.connect(actx.destination); o.start();
    drone = { o, g };
  }
  if (drone) {
    drone.g.gain.setTargetAtTime(inPlane ? 0.05 : 0, t, 0.3);
    if (!inPlane && drone.g.gain.value < 0.002) { drone.o.stop(); drone = null; }
  }
}

// Haptics: vibrate() on Android; on iPhone (iOS 18+) toggling a hidden "switch" checkbox gives a tap.
const hapticLabel = (() => {
  const l = document.createElement('label');
  l.style.cssText = 'position:fixed;left:-100px;top:-100px;opacity:0;pointer-events:none';
  const i = document.createElement('input'); i.type = 'checkbox'; i.setAttribute('switch', '');
  l.appendChild(i); document.body.appendChild(l);
  return l;
})();
let lastHaptic = 0;
function haptic(ms) {
  const now = performance.now();
  if (now - lastHaptic < 70) return;
  lastHaptic = now;
  if (navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) { /* ignore */ } return; }
  try { hapticLabel.click(); } catch (e) { /* ignore */ }
}

// ------------------------------------------------------------------ helpers
function rr(x, y, w, h, r) { ART.rr(ctx, x, y, w, h, r); }
function circle(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); }
function shadowText(s, x, y, color) {
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(s, x + 1, y + 1.5);
  ctx.fillStyle = color || '#fff'; ctx.fillText(s, x, y);
}
const PAT = {};
function pat(name, img) { return PAT[name] || (PAT[name] = ctx.createPattern(img, 'repeat')); }

// ------------------------------------------------------------------ networking
let ws = null, myId = null, joined = false, lobby = null, match = null;
const token = localStorage.getItem('dz_token') || (() => {
  const t = Math.random().toString(36).slice(2) + Date.now().toString(36);
  localStorage.setItem('dz_token', t); return t;
})();
let myName = localStorage.getItem('dz_name') || '';
let myLook = (() => { try { return JSON.parse(localStorage.getItem('dz_look')) || null; } catch (e) { return null; } })()
  || { c: S.OUTFITS[(Math.random() * S.OUTFITS.length) | 0], hat: 1, bag: 1 };

function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }
function setStatus(s) { $('status').textContent = s; }

function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => { setStatus(''); send({ t: 'hello', token, name: myName, look: myLook }); };
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (err) { return; } handle(m); };
  ws.onclose = () => { setStatus('Connection lost — reconnecting…'); setTimeout(connect, 1000); };
}

function handle(m) {
  switch (m.t) {
    case 'welcome': myId = m.id; break;
    case 'lobby':
      lobby = m;
      if (m.phase === 'lobby' && match) endMatchView();
      renderLobby();
      break;
    case 'start': beginMatch(m); break;
    case 's': onSnap(m); break;
    case 'end': onEnd(m); break;
  }
}

// ------------------------------------------------------------------ menu / lobby
$('name').value = myName;
function doJoin() {
  unlockAudio();
  myName = $('name').value.trim().slice(0, 12) || 'Player';
  localStorage.setItem('dz_name', myName);
  joined = true;
  if (!ws) connect(); else send({ t: 'hello', token, name: myName, look: myLook });
  renderLobby();
}
$('play').addEventListener('click', doJoin);
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') { $('name').blur(); doJoin(); } });
// match size: steps of 1 up to 10 players, then 5
const sizeStep = (n, d) => (d > 0 ? (n < 10 ? n + 1 : Math.min(S.MAX_PLAYERS, Math.floor(n / 5) * 5 + 5)) : (n <= 10 ? Math.max(1, n - 1) : Math.ceil(n / 5) * 5 - 5));
$('botsMinus').addEventListener('click', () => lobby && send({ t: 'set', size: sizeStep(lobby.settings.size, -1) }));
$('botsPlus').addEventListener('click', () => lobby && send({ t: 'set', size: sizeStep(lobby.settings.size, 1) }));
$('modeTeam').addEventListener('click', () => send({ t: 'set', teams: true }));
$('modeFfa').addEventListener('click', () => send({ t: 'set', teams: false }));
for (const b of ['random', ...S.BIOME_KEYS]) $('biome_' + b).addEventListener('click', () => send({ t: 'set', biome: b }));
for (const d of S.DIFFS) $('diff_' + d).addEventListener('click', () => send({ t: 'set', diff: d }));
$('start').addEventListener('click', () => { unlockAudio(); send({ t: 'start' }); });

// look editor
function saveLook() {
  localStorage.setItem('dz_look', JSON.stringify(myLook));
  send({ t: 'look', look: myLook });
  renderLook();
}
$('swatches').innerHTML = S.OUTFITS.map(c => `<button class="sw" data-c="${c}" style="background:${c}"></button>`).join('');
$('swatches').addEventListener('click', e => { const c = e.target.dataset && e.target.dataset.c; if (c) { myLook.c = c; saveLook(); } });
$('hatPrev').addEventListener('click', () => { myLook.hat = (myLook.hat + S.HATS.length - 1) % S.HATS.length; saveLook(); });
$('hatNext').addEventListener('click', () => { myLook.hat = (myLook.hat + 1) % S.HATS.length; saveLook(); });
$('bagPrev').addEventListener('click', () => { myLook.bag = (myLook.bag + S.BAGS.length - 1) % S.BAGS.length; saveLook(); });
$('bagNext').addEventListener('click', () => { myLook.bag = (myLook.bag + 1) % S.BAGS.length; saveLook(); });
function renderLook() {
  $('hatName').textContent = S.HATS[myLook.hat];
  $('bagName').textContent = S.BAGS[myLook.bag];
  for (const b of $('swatches').children) b.classList.toggle('on', b.dataset.c === myLook.c);
  const pc = $('lookPrev'), g = pc.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, pc.width, pc.height);
  g.setTransform(2.2, 0, 0, 2.2, pc.width / 2 - 12, pc.height / 2);
  ART.drawSoldier(g, { x: 0, y: 0, a: 0, color: myLook.c, id: myId || 1, walk: 0, move: 0, gun: 'rifle', recoil: 0, armor: 0, hat: myLook.hat, bag: myLook.bag, hit: 0 });
}
renderLook();

function renderLobby() {
  $('joinBox').hidden = joined;
  $('lobbyBox').hidden = !joined;
  if (!lobby || !joined) return;
  $('plist').innerHTML = lobby.players.map(p =>
    `<div class="pl"><i style="background:${esc(p.look ? p.look.c : '#ccc')}"></i>${esc(p.name)}` +
    `${p.wins ? ` <span class="wins">🏆${p.wins}</span>` : ''}${p.id === lobby.host ? ' <em>host</em>' : ''}${p.id === myId ? ' <em>you</em>' : ''}</div>`).join('');
  const isHost = lobby.host === myId;
  $('hostOpts').hidden = !isHost || lobby.phase !== 'lobby';
  $('waitMsg').hidden = isHost && lobby.phase === 'lobby';
  $('waitMsg').textContent = lobby.phase === 'playing' ? 'Match in progress — you’ll join next round.' : 'Waiting for the host to start…';
  const humans = lobby.players.length, size = lobby.settings.size || 50, nb = Math.max(0, size - humans);
  $('botsVal').textContent = size;
  $('botsNote').textContent = nb ? `${humans} ${humans === 1 ? 'player' : 'players'} + ${nb} ${nb === 1 ? 'bot' : 'bots'}` : 'no bots';
  $('modeTeam').classList.toggle('on', lobby.settings.teams);
  $('modeFfa').classList.toggle('on', !lobby.settings.teams);
  for (const d of S.DIFFS) $('diff_' + d).classList.toggle('on', lobby.settings.diff === d);
  for (const b of ['random', ...S.BIOME_KEYS]) $('biome_' + b).classList.toggle('on', (lobby.settings.biome || 'random') === b);
  renderLook();
}

// ------------------------------------------------------------------ match state
let pred = null, predPrev = null, pending = [], seq = 0;
// read-only handle for debugging from the browser console / tests
window.DZ = { get match() { return match; }, get pred() { return pred; }, get myId() { return myId; } };
const smooth = { x: 0, y: 0 };
let aimAng = 0;

function beginMatch(m) {
  const map = S.genMap(m.seed, m.biome);
  S.buildHeights(map);
  if (m.mc && (m.mc[0] !== map.walls.length || m.mc[1] !== map.circles.length || m.mc[2] !== map.doors.length || m.mc[3] !== map.fences.length || m.mc[4] !== map.buildings.length))
    console.warn('map mismatch with server', m.mc, [map.walls.length, map.circles.length, map.doors.length, map.fences.length, map.buildings.length]);
  for (const i of m.doors || []) if (map.doors[i]) map.doors[i].open = true;
  if (m.br) for (const t of ['d', 'w', 'l', 'b', 'f']) for (const i of m.br[t] || []) S.applyBreak(map, t, i);
  match = {
    map, teams: m.teams,
    roster: new Map(m.roster.map(r => [r.id, r])),
    items: new Map(), snaps: [], events: [], tracers: [], parts: [], feed: [], toasts: [], chatLog: [],
    offset: null, me: null, mine: null, zone: null, alive: m.roster.length, amAlive: false,
    spectator: !m.roster.some(r => r.id === myId), specId: null,
    ended: null, roof: null, scale: 0, hurt: 0, started: performance.now(), lastHp: 100, zoneShrinkSeen: -1,
    others: new Map(), vehs: new Map(), anim: new Map(), deco: ART.decorate(map), shake: 0,
    decals: [], casings: [], flashes: [], marks: [], booms: [], pings: [], bubbles: new Map(), sounds: [],
    grenades: [], smokes: [], airdrops: [], plane: null, mm: null, lastRl: 0, lastMe: null,
    mmImg: ART.minimapImage(map, 1024), place: undefined, placeT: 0, alList: null, sentSpec: null, specSetAt: 0, lastFocus: null, swimWarned: 0,
  };
  for (const it of m.items) addItem(it);
  const bi = S.BIOMES[map.biome];
  if (bi) match.toasts.push({ text: `${bi.icon} ${bi.name} map`, t: performance.now(), big: true, color: '#fff' });
  pred = predPrev = null; pending = []; seq = 0; smooth.x = smooth.y = 0;
  $('menu').hidden = true;
  $('hud').hidden = false;
  $('chatMenu').hidden = true;
  setBanner('');
  if (match.spectator) setBanner('<div class="b2">Match in progress — spectating. You’ll join next round.</div>');
}

function endMatchView() {
  match = null;
  bigMap = false; document.body.classList.remove('bigmap'); $('help').hidden = true;
  W3D.clearMap(); W3D.mapRef = null;
  $('gl').hidden = true;
  $('menu').hidden = false;
  $('hud').hidden = true;
  setBanner('');
  for (const k in sticks) sticks[k] = null;
  releaseFire();
  updateLoops(false, 0, false);
}

let bannerHtml = '';
function setBanner(html) {
  if (html === bannerHtml) return;
  bannerHtml = html;
  $('banner').innerHTML = html;
  $('banner').hidden = !html;
}

function addItem(a) { match.items.set(a[0], { id: a[0], kind: a[1], x: a[2], y: a[3], k: a[4], n: a[5], t: a[6] || 0 }); }

function parsePlayer(a) {
  return { x: a[1], y: a[2], a: a[3], hp: a[4], ar: a[5], alive: a[6], w: a[7], heal: a[8], k: a[9], downed: a[10], rev: a[11], air: a[12], veh: a[13], tier: a[14], helmet: a[15], vest: a[16] };
}

function onSnap(m) {
  const M = match;
  if (!M) return;
  const now = Date.now(), off = now - m.st;
  if (M.offset === null || off < M.offset) M.offset = off; else M.offset += (off - M.offset) * 0.002;

  const players = new Map();
  for (const a of m.p) players.set(a[0], parsePlayer(a));
  const vehs = new Map();
  for (const v of m.vh || []) vehs.set(v[0], { x: v[1], y: v[2], a: v[3], hp: v[4], spd: v[5] });
  M.snaps.push({ st: m.st, players, vehs, plane: m.pl || null });
  if (m.al) M.alList = m.al;
  if (M.snaps.length > 40) M.snaps.shift();
  M.zone = m.z; M.alive = m.n;
  M.grenades = m.gn || []; M.smokes = m.sm || []; M.airdrops = m.ad || [];

  if (m.ia) for (const it of m.ia) addItem(it);
  if (m.ir) for (const id of m.ir) M.items.delete(id);
  if (m.do) {
    const open = new Set(m.do);
    M.map.doors.forEach((d, i) => {
      const o = open.has(i);
      if (o !== d.open) { d.open = o; const dd = Math.hypot(d.x - cam.x, d.y - cam.y); if (dd < 700) tone(o ? 300 : 220, o ? 180 : 140, 0.15, 0.08 * (1 - dd / 700), 'triangle', d.x); }
    });
  }

  const mine = players.get(myId);
  if (m.me && mine) {
    const wasAlive = M.amAlive, wasDowned = M.mine && M.mine.downed;
    M.me = m.me; M.mine = mine;
    M.amAlive = !!mine.alive;
    if (mine.hp < M.lastHp && mine.alive && !mine.downed && !wasDowned) { M.hurt = Math.min(1, M.hurt + (M.lastHp - mine.hp) / 30); tone(90, 70, 0.15, 0.25, 'sawtooth'); haptic(30); }
    M.lastHp = mine.downed ? 100 : mine.hp;
    if (mine.downed && !wasDowned) { tone(300, 80, 0.6, 0.2, 'sawtooth'); haptic(80); }
    if (m.me.ts) for (const t of m.me.ts) { M.toasts.push({ text: t, t: performance.now() }); beep(880, 0.06, 0.08, 'triangle'); }
    if (m.me.rl > 0 && M.lastRl <= 0) { beep(1800, 0.03, 0.06); setTimeout(() => beep(1300, 0.04, 0.06), 120); }
    M.lastRl = m.me.rl;
    if (M.amAlive) reconcile(mine, m.me.ack);
    else { pred = null; if (wasAlive) onDeath(); }
  }

  if (m.sh) for (const s of m.sh) {
    if (s[7] === myId) fireShot(s); else M.events.push({ st: m.st, k: 0, d: s });
  }
  if (m.hi) for (const h of m.hi) {
    if (h[5] === myId) applyHit(h); else M.events.push({ st: m.st, k: 1, d: h });
  }
  if (m.ex) for (const e of m.ex) M.events.push({ st: m.st, k: 2, d: e });
  if (m.br) for (const b of m.br) M.events.push({ st: m.st, k: 3, d: b });
  if (m.f) for (const f of m.f) {
    M.feed.push({ f, t: performance.now() });
    if (f[3] === myId && f[2] !== 'down') {
      const vp = players.get(f[4]); if (vp) M.marks.push({ x: vp.x, y: vp.y, life: 0.6, max: 0.6, kill: true });
      M.toasts.push({ text: `You eliminated ${f[1]}`, t: performance.now(), big: true });
      beep(660, 0.12, 0.15); setTimeout(() => beep(990, 0.15, 0.15), 110); haptic(60);
    } else if (f[3] === myId) {
      M.toasts.push({ text: `You knocked down ${f[1]}`, t: performance.now(), big: true, color: '#ffb703' });
    }
  }
  if (m.an) for (const a of m.an) { M.toasts.push({ text: a, t: performance.now(), big: true, color: '#ff8fa3' }); beep(520, 0.25, 0.1, 'triangle'); }
  if (m.pg) for (const p of m.pg) {
    M.pings.push({ id: p[0], x: p[1], y: p[2], t: performance.now() });
    if (M.pings.length > 6) M.pings.shift();
    tone(1200, 900, 0.12, 0.08, 'sine');
  }
  if (m.ch) for (const c of m.ch) {
    const r = M.roster.get(c[0]);
    M.chatLog.push({ name: r ? r.name : '?', color: r ? r.color : '#fff', text: S.CHAT[c[1]], t: performance.now() });
    M.bubbles.set(c[0], { text: S.CHAT[c[1]], t: performance.now() });
    if (c[0] !== myId) beep(700, 0.08, 0.08, 'triangle');
  }
}

function predicting(mine) { return mine && mine.alive && !mine.veh && mine.air !== 1; }

function reconcile(sp, ack) {
  const M = match;
  while (pending.length && pending[0].s <= ack) pending.shift();
  if (!predicting(sp)) { pred = { x: sp.x, y: sp.y }; predPrev = { x: sp.x, y: sp.y }; smooth.x = smooth.y = 0; return; }
  const before = pred ? { x: pred.x, y: pred.y } : null;
  pred = { x: sp.x, y: sp.y };
  const mul = S.moveMul(sp.heal, sp.downed, sp.air === 2);
  for (const inp of pending) S.move(M.map, pred, inp.x, inp.y, DT, mul, sp.air === 2);
  if (before) {
    const dx = before.x - pred.x, dy = before.y - pred.y;
    if (dx * dx + dy * dy < 150 * 150) { smooth.x += dx; smooth.y += dy; } else { smooth.x = smooth.y = 0; }
    predPrev.x += pred.x - before.x; predPrev.y += pred.y - before.y;
  } else {
    predPrev = { x: pred.x, y: pred.y };
    smooth.x = smooth.y = 0;
  }
}

function onDeath() {
  match.specId = null;
  tone(160, 60, 0.6, 0.2, 'sawtooth');
  haptic(120);
}

function onEnd(m) {
  const M = match;
  if (!M) return;
  M.ended = m;
  const myTeam = M.roster.get(myId) ? M.roster.get(myId).team : null;
  const won = m.win.includes(myId) || (M.teams && myTeam !== null && m.win.some(id => (M.roster.get(id) || {}).team === myTeam));
  let html;
  if (won) {
    html = `<div class="b1">🏆 WINNER!</div><div class="b2">${M.teams ? 'You two are the last ones standing' : 'Last one standing'}</div>`;
    beep(523, 0.2, 0.2, 'triangle'); setTimeout(() => beep(659, 0.2, 0.2, 'triangle'), 180); setTimeout(() => beep(784, 0.4, 0.2, 'triangle'), 360);
    haptic(200);
  } else if (m.names.length) {
    html = `<div class="b1">GAME OVER</div><div class="b2">Winner: ${m.names.map(esc).join(' & ')}</div>`;
  } else {
    html = `<div class="b1">GAME OVER</div><div class="b2">The bots win this round</div>`;
  }
  if (m.recap && m.recap.length) {
    html += '<table class="recap"><tr><th></th><th>Place</th><th>Kills</th><th>Damage</th><th>Accuracy</th><th>Distance</th><th>Revives</th></tr>' +
      m.recap.map(r => `<tr${r.id === myId ? ' class="me"' : ''}><td>${esc(r.name)}</td><td>#${r.place}</td><td>${r.kills}</td><td>${r.dmg}</td><td>${r.acc}%</td><td>${r.dist} m</td><td>${r.revives}</td></tr>`).join('') +
      '</table>';
  }
  html += '<div class="b2" style="opacity:.6;font-size:13px">Back to lobby in a few seconds…</div>';
  setBanner(html);
}

function myKills() {
  const M = match, last = M.snaps[M.snaps.length - 1];
  const p = last && last.players.get(myId);
  return p ? p.k : 0;
}
function myTeamId() { const r = match.roster.get(myId); return r ? r.team : null; }
function isFriend(id) { const M = match, r = M.roster.get(id); return !!(M.teams && r && r.team === myTeamId()); }
function inSmoke(x, y) { for (const s of match.smokes) if (Math.hypot(x - s[0], y - s[1]) < s[2] * 0.8) return true; return false; }

// ------------------------------------------------------------------ events: shots, hits, explosions
function addSoundCue(x, y, kind) {
  const M = match;
  const d = Math.hypot(x - cam.x, y - cam.y);
  const halfW = W / 2 / (M.scale || 1), halfH = H / 2 / (M.scale || 1);
  if (Math.abs(x - cam.x) < halfW && Math.abs(y - cam.y) < halfH) return;
  if (d > (kind === 'step' ? 650 : 1500)) return;
  M.sounds.push({ a: Math.atan2(y - cam.y, x - cam.x), life: kind === 'step' ? 0.5 : 1.2, max: kind === 'step' ? 0.5 : 1.2, kind });
  if (M.sounds.length > 12) M.sounds.shift();
}

function fireShot(s) {
  const M = match;
  const [id, x, y, a, spd, range, w, owner, snd] = s;
  M.tracers.push({ id, x, y, dx: Math.cos(a), dy: Math.sin(a), spd, left: range, w, owner, trav: 0 });
  if (!snd) return;
  const wd = S.WEAPONS[w] || S.WEAPONS.pistol;
  const d = Math.hypot(x - cam.x, y - cam.y);
  playShot(w, owner === myId ? 1 : clamp(1 - d / 1500, 0, 0.8), owner === myId ? null : x);
  const ca = Math.cos(a), sa = Math.sin(a), tip = 14 + wd.len;
  M.flashes.push({ x: x + ca * tip - sa * 4, y: y + sa * tip + ca * 4, a, life: 0.07, max: 0.07, size: w === 'shotgun' || w === 'sniper' ? 11 : 8 });
  anim(owner).recoil = 1;
  if (owner === myId) { M.shake = Math.min(12, M.shake + wd.kick); if (wd.kick >= 7) haptic(25); }
  else if (!isFriend(owner)) addSoundCue(x, y, 'shot');
  const ea = a + Math.PI / 2 + (Math.random() - 0.5) * 0.6, es = 110 + Math.random() * 80;
  M.casings.push({ x: x + ca * 14 - sa * 6, y: y + sa * 14 + ca * 6, vx: Math.cos(ea) * es, vy: Math.sin(ea) * es, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 30, life: 4, c: w === 'shotgun' ? '#c0392b' : '#d9a93a' });
  if (M.casings.length > 120) M.casings.shift();
}

function applyHit(h) {
  const M = match;
  const [bid, x, y, kind, dmg, shooter] = h;
  const i = M.tracers.findIndex(t => t.id === bid);
  if (i >= 0) M.tracers.splice(i, 1);
  if (kind === 3 || kind === 4) { hitObject(h); return; }
  const n = kind === 1 ? 8 : 6;
  for (let k = 0; k < n; k++) {
    const a = Math.random() * TAU, sp = 40 + Math.random() * 140;
    M.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.35, max: 0.35, color: kind === 1 ? '#d62839' : kind === 2 ? '#ffe08a' : (k % 2 ? '#ffd36b' : '#d8d2bc'), size: kind === 1 ? 4 : 2.5 });
  }
  if (kind === 1) {
    anim(h[6]).hit = 1;
    for (let k = 0; k < 3; k++) M.decals.push({ x: x + (Math.random() - 0.5) * 18, y: y + (Math.random() - 0.5) * 18, r: 2 + Math.random() * 4, life: 25, c: '#7a1018' });
    if (M.decals.length > 160) M.decals.splice(0, M.decals.length - 160);
  } else if (kind === 0) {
    M.parts.push({ x, y, vx: 0, vy: 0, life: 0.45, max: 0.45, color: '#cfc8b0', size: 9, puff: 1 });
  } else if (shooter === myId) beep(2200, 0.03, 0.05, 'square');
  if (kind === 1 && shooter === myId) {
    M.parts.push({ x, y: y - 20, vx: (Math.random() - 0.5) * 30, vy: -60, life: 0.8, max: 0.8, color: dmg >= 50 ? '#ffd166' : '#fff', text: String(dmg), big: dmg >= 50 });
    M.marks.push({ x, y, life: 0.25, max: 0.25 });
    beep(1400, 0.04, 0.06, 'square');
  }
}

// a bullet hit a door / wooden wall (3) or a barrel (4)
function hitObject(h) {
  const M = match, [, x, y, kind, pct, shooter, idx] = h;
  const d = Math.hypot(x - cam.x, y - cam.y), vol = clamp(1 - d / 900, 0, 1);
  if (kind === 3) {
    for (let k = 0; k < 7; k++) {
      const a = Math.random() * TAU, sp = 60 + Math.random() * 160;
      M.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.5, max: 0.5, color: k % 2 ? '#9b6a40' : '#c89060', size: 3 });
    }
    if (vol > 0) noise(0.07, 900, 200, 0.25 * vol, x, 3);
    if (pct > 0 && idx >= 0) W3D.doorDamage(idx, pct / 100);
  } else {
    for (let k = 0; k < 6; k++) {
      const a = Math.random() * TAU, sp = 90 + Math.random() * 200;
      M.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.3, max: 0.3, color: k % 2 ? '#ffe08a' : '#ffffff', size: 2.5 });
    }
    if (vol > 0) tone(1900, 1500, 0.08, 0.12 * vol, 'square', x);
    W3D.barrelHit(idx);
  }
  if (shooter === myId) beep(2200, 0.03, 0.05, 'square');
}

// something was destroyed: update the shared map (movement and bullets) and the 3D world
function applyBreak(b) {
  const M = match, [type, i] = b;
  const o = type === 'd' ? M.map.doors[i] : type === 'w' ? M.map.windows[i] : type === 'l' ? M.map.walls[i] : M.map.barrels[i];
  if (!o || !S.applyBreak(M.map, type, i)) return;
  const x = o.w ? o.x + o.w / 2 : o.x, y = o.h ? o.y + o.h / 2 : o.y;
  const d = Math.hypot(x - cam.x, y - cam.y), vol = clamp(1 - d / 1000, 0, 1);
  W3D.onBreak(type, i);
  if (type === 'w') {
    W3D.debris(x, y, 50, [0xbfe6ff, 0xe8f6ff], 14, 3);
    if (vol > 0) { noise(0.35, 7000, 2500, 0.35 * vol, x, 1); tone(3200, 2400, 0.12, 0.05 * vol, 'triangle', x); }
  } else if (type === 'd' || type === 'l') {
    W3D.debris(x, y, type === 'd' ? 40 : 46, [0x9b6a40, 0x7a5030, 0xc89060], type === 'd' ? 16 : 22, 6);
    if (vol > 0) { noise(0.4, 1400, 120, 0.6 * vol, x, 2); tone(140, 60, 0.3, 0.2 * vol, 'sawtooth', x); }
    if (d < 500) haptic(40);
  } else if (type === 'b') {
    W3D.debris(x, y, 20, [0xc0392b, 0x3a3a3a, 0xffb347], 18, 5);
  }
}

function applyExplosion(e) {
  const M = match;
  const [x, y] = e;
  const d = Math.hypot(x - cam.x, y - cam.y);
  playExplosion(clamp(1 - d / 1600, 0.05, 1), x);
  if (d < 900) { M.shake = Math.min(18, M.shake + 14 * (1 - d / 900)); if (d < 400) haptic(90); }
  M.booms.push({ x, y, life: 0.6, max: 0.6 });
  M.decals.push({ x, y, r: 46, life: 30, c: '#2a2520' });
  for (let k = 0; k < 26; k++) {
    const a = Math.random() * TAU, sp = 80 + Math.random() * 320;
    M.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.7, max: 0.7, color: k % 3 ? '#ffb347' : '#5a5a5a', size: 3 + Math.random() * 4 });
  }
  for (let k = 0; k < 6; k++) M.parts.push({ x: x + (Math.random() - 0.5) * 40, y: y + (Math.random() - 0.5) * 40, vx: 0, vy: -10, life: 1.4, max: 1.4, color: '#555', size: 26, puff: 1 });
  addSoundCue(x, y, 'boom');
}

// ------------------------------------------------------------------ PC vs touch
// PC mode (mouse + keyboard) hides the touch controls; any touch switches back.
let pcMode = false;
function setPcMode(on) {
  if (pcMode === on) return;
  pcMode = on;
  document.body.classList.toggle('pc', on);
}
setPcMode(matchMedia('(hover: hover) and (pointer: fine)').matches);
addEventListener('pointerdown', e => setPcMode(e.pointerType === 'mouse'), true);
addEventListener('pointermove', e => { if (e.pointerType === 'mouse') setPcMode(true); }, true);
addEventListener('touchstart', () => setPcMode(false), { capture: true, passive: true });

// ------------------------------------------------------------------ input
const sticks = { move: null, aim: null };
const keys = {};
const mouse = { x: 0, y: 0, down: false, active: false, peek: false };

function stickVec(s) {
  if (!s) return { x: 0, y: 0, m: 0 };
  const dx = s.x - s.ox, dy = s.y - s.oy, d = Math.hypot(dx, dy);
  const m = Math.min(1, d / STICK_R);
  return d > 0 ? { x: (dx / d) * m, y: (dy / d) * m, m } : { x: 0, y: 0, m: 0 };
}
function minimapHit(x, y) {
  const mm = match && match.mm;
  if (!mm || x < mm.x || y < mm.y || x > mm.x + mm.s || y > mm.y + mm.s) return null;
  return { x: mm.ox + ((x - mm.x) / mm.s) * mm.span, y: mm.oy + ((y - mm.y) / mm.s) * mm.span };
}
function sendPing(p) { send({ t: 'ping', x: Math.round(p.x), y: Math.round(p.y) }); }

canvas.addEventListener('touchstart', e => {
  e.preventDefault();
  unlockAudio();
  mouse.active = false;
  if (bigMap) {
    for (const t of e.changedTouches) { const mp = minimapHit(t.clientX, t.clientY); if (mp) sendPing(mp); }
    bigMap = false;
    return;
  }
  for (const t of e.changedTouches) {
    const mp = minimapHit(t.clientX, t.clientY);
    if (mp) { sendPing(mp); continue; }
    const key = t.clientX < W / 2 ? 'move' : 'aim';
    if (!sticks[key]) sticks[key] = { id: t.identifier, ox: t.clientX, oy: t.clientY, x: t.clientX, y: t.clientY };
  }
}, { passive: false });
canvas.addEventListener('touchmove', e => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    for (const k in sticks) {
      const s = sticks[k];
      if (!s || s.id !== t.identifier) continue;
      s.x = t.clientX; s.y = t.clientY;
      const dx = s.x - s.ox, dy = s.y - s.oy, d = Math.hypot(dx, dy);
      if (d > STICK_R * 1.15) { s.ox = s.x - (dx / d) * STICK_R * 1.15; s.oy = s.y - (dy / d) * STICK_R * 1.15; }
    }
  }
}, { passive: false });
function endTouch(e) {
  for (const t of e.changedTouches) for (const k in sticks) if (sticks[k] && sticks[k].id === t.identifier) sticks[k] = null;
}
canvas.addEventListener('touchend', endTouch);
canvas.addEventListener('touchcancel', endTouch);
document.addEventListener('gesturestart', e => e.preventDefault());

canvas.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true; });
canvas.addEventListener('mousedown', e => {
  unlockAudio();
  mouse.active = true; mouse.x = e.clientX; mouse.y = e.clientY;
  if (e.button === 2) { mouse.peek = true; return; }   // right button: look further ahead
  if (e.button !== 0) return;
  const mp = minimapHit(e.clientX, e.clientY);
  if (mp) { sendPing(mp); if (bigMap) bigMap = false; return; }
  mouse.down = true;
});
addEventListener('mouseup', e => { if (e.button === 2) mouse.peek = false; else if (e.button === 0) mouse.down = false; });
addEventListener('contextmenu', e => { if (match) e.preventDefault(); });
// mouse wheel switches weapon
let lastWheel = 0;
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const M = match, now = performance.now();
  if (!M || !M.me || now - lastWheel < 180 || Math.abs(e.deltaY) < 4) return;
  lastWheel = now;
  const other = M.me.cur ? 0 : 1;
  if (M.me.sl[other]) act('slot', other);
}, { passive: false });
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (['Tab', 'F1', 'Space'].includes(e.code) && (match || e.code === 'F1')) e.preventDefault();
  if (keys[e.code]) return;
  keys[e.code] = true;
  unlockAudio();
  setPcMode(true);
  if (e.code === 'F1' || e.key === '?') { toggleHelp(); return; }
  if (e.code === 'Escape') { $('chatMenu').hidden = true; $('help').hidden = true; bigMap = false; return; }
  if (!match) {
    // host: Enter starts the match from the lobby
    if (e.code === 'Enter' && joined && lobby && lobby.host === myId && lobby.phase === 'lobby') { send({ t: 'start' }); }
    return;
  }
  // quick chat: number keys pick a message while the chat menu is open
  if (!$('chatMenu').hidden && /^Digit[1-8]$/.test(e.code)) { sendChat(+e.code.slice(5) - 1); return; }
  const map = {
    KeyR: () => act('reload'), KeyE: () => act('pickup'), KeyQ: () => act('swap'), KeyH: () => act('heal'),
    Digit1: () => act('slot', 0), Digit2: () => act('slot', 1), KeyG: () => act('throw', 'frag'), KeyT: () => act('throw', 'smoke'),
    KeyF: () => act('door'), KeyX: () => act('revive'), Space: () => act('jump'), KeyC: () => toggleChat(),
    KeyV: () => act(match.mine && match.mine.veh ? 'exit' : 'enter'),
    KeyM: () => { bigMap = !bigMap; },
    Tab: () => cycleSpectate(),
    KeyZ: () => { const p = mouse.active && W3D.pick(mouse.x, mouse.y, 0); if (p) sendPing(p); },
  };
  if (map[e.code]) { e.preventDefault(); map[e.code](); }
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.down = false; });

function act(a, v) { send({ t: 'a', a, v }); }

function bindBtn(el, fn) {
  el.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); unlockAudio(); fn(e); }, { passive: false });
  el.addEventListener('mousedown', e => { e.stopPropagation(); fn(e); });
}
bindBtn($('slot0'), () => act('slot', 0));
bindBtn($('slot1'), () => act('slot', 1));
bindBtn($('btnHeal'), () => act('heal'));
bindBtn($('btnReload'), () => act('reload'));
bindBtn($('btnFrag'), () => act('throw', 'frag'));
bindBtn($('btnSmoke'), () => act('throw', 'smoke'));
bindBtn($('btnChat'), () => toggleChat());
bindBtn($('btnMap'), () => { bigMap = !bigMap; });
bindBtn($('btnSpec'), () => cycleSpectate());
bindBtn($('btnJump'), () => act('jump'));
bindBtn($('btnExit'), () => act('exit'));
bindBtn($('btnEnter'), () => act('enter'));
bindBtn($('btnRevive'), () => act('revive'));
bindBtn($('btnPick'), () => act('pickup'));
bindBtn($('btnDoor'), () => act('door'));

$('chatMenu').innerHTML = S.CHAT.map((c, i) => `<button data-i="${i}"><kbd>${i + 1}</kbd>${esc(c)}</button>`).join('');
function sendChat(i) {
  if (i < 0 || i >= S.CHAT.length) return;
  send({ t: 'chat', i });
  // "Enemy here!" also drops a ping where you're aiming
  if (i === 0 && pred) sendPing({ x: pred.x + Math.cos(aimAng) * 320, y: pred.y + Math.sin(aimAng) * 320 });
  $('chatMenu').hidden = true;
}
bindBtn($('chatMenu'), e => {
  const t = e.target.closest ? e.target.closest('button') : null;
  if (!t || t.dataset.i == null) return;
  sendChat(+t.dataset.i);
});
// controls overlay (F1 or ?)
function toggleHelp() { $('help').hidden = !$('help').hidden; }
$('help').addEventListener('mousedown', () => { $('help').hidden = true; });
$('helpBtn').addEventListener('click', toggleHelp);
let bigMap = false;
function toggleChat() { $('chatMenu').hidden = !$('chatMenu').hidden; }

// FIRE buttons: hold to shoot. Uses the aim stick direction if you're aiming,
// otherwise auto-targets the nearest visible enemy in range.
let fireHeld = false;
const fireTouches = new Set();
const syncFire = () => { fireHeld = fireTouches.size > 0; for (const b of ['btnFire', 'btnFireL']) $(b).classList.toggle('held', fireHeld); };
for (const id of ['btnFire', 'btnFireL']) {
  const fb = $(id);
  fb.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); unlockAudio(); for (const t of e.changedTouches) fireTouches.add(t.identifier); syncFire(); }, { passive: false });
  const up = e => { e.preventDefault(); for (const t of e.changedTouches) fireTouches.delete(t.identifier); syncFire(); };
  fb.addEventListener('touchend', up);
  fb.addEventListener('touchcancel', up);
  fb.addEventListener('mousedown', e => { e.stopPropagation(); unlockAudio(); fireTouches.add('mouse'); syncFire(); });
}
addEventListener('mouseup', () => { fireTouches.delete('mouse'); syncFire(); });
function releaseFire() { fireTouches.clear(); syncFire(); }

function targets(maxD) {
  const M = match, out = [];
  if (!M || !pred) return out;
  for (const [id, p] of M.others) {
    if (id === myId || !p.alive || p.air || isFriend(id)) continue;
    const dx = p.x - pred.x, dy = p.y - pred.y, d = Math.hypot(dx, dy);
    if (d > maxD || d < 1 || (S.inBush(M.map, p.x, p.y) && d > 160) || inSmoke(p.x, p.y)) continue;
    if (S.rayObstacles(M.map, pred.x, pred.y, dx / d, dy / d, d) < d) continue;
    out.push({ a: Math.atan2(dy, dx), d });
  }
  return out;
}
function autoTarget(a) {
  const wk = match.me && match.me.sl[match.me.cur];
  const ts = targets(wk ? Math.min(S.WEAPONS[wk].range, 750) : 600);
  if (!ts.length) return a;
  ts.sort((p, q) => p.d - q.d);
  return ts[0].a;
}
function aimAssist(a) {
  let best = null, bd = 0.16;
  for (const t of targets(650)) { const da = normAng(t.a - a); if (Math.abs(da) < bd) { bd = Math.abs(da); best = da; } }
  return best == null ? a : a + best * 0.6;
}

function computeInput() {
  let mx = 0, my = 0, fire = false;
  if (sticks.move) { const v = stickVec(sticks.move); mx = v.x; my = v.y; }
  if (keys.KeyW || keys.ArrowUp) my -= 1;
  if (keys.KeyS || keys.ArrowDown) my += 1;
  if (keys.KeyA || keys.ArrowLeft) mx -= 1;
  if (keys.KeyD || keys.ArrowRight) mx += 1;
  const m = Math.hypot(mx, my);
  if (m > 1) { mx /= m; my /= m; }
  if (sticks.aim) {
    const v = stickVec(sticks.aim);
    // the camera is tilted, so screen-up covers more ground than screen-sideways
    if (v.m > 0.15) aimAng = aimAssist(Math.atan2(v.y / W3D.SQUASH, v.x));
    fire = v.m > FIRE_AT;
  } else if (mouse.active) {
    const hit = W3D.pick(mouse.x, mouse.y, W3D.GUN_Y), from = match && match.lastMe;
    aimAng = hit && from ? Math.atan2(hit.y - from.y, hit.x - from.x) : Math.atan2(mouse.y - H / 2, mouse.x - W / 2);
    fire = mouse.down;
  } else if (m > 0.1) {
    aimAng = Math.atan2(my, mx);
  }
  if (fireHeld) {
    fire = true;
    if (!sticks.aim && !mouse.active) aimAng = autoTarget(aimAng);
  }
  return { mx, my, fire };
}

function stepInput() {
  const M = match;
  if (!M.me || !M.amAlive || !pred) return;
  const inp = computeInput();
  const msg = { t: 'i', s: ++seq, x: Math.round(inp.mx * 100) / 100, y: Math.round(inp.my * 100) / 100, a: Math.round(aimAng * 1000) / 1000, f: inp.fire ? 1 : 0 };
  send(msg);
  predPrev.x = pred.x; predPrev.y = pred.y;
  const mine = M.mine;
  if (predicting(mine)) S.move(M.map, pred, msg.x, msg.y, DT, S.moveMul(mine.heal, mine.downed, mine.air === 2), mine.air === 2);
  pending.push(msg);
  if (pending.length > 90) pending.shift();
}

// ------------------------------------------------------------------ interpolation
function bracket(rt) {
  const sn = match.snaps;
  const last = sn[sn.length - 1];
  if (rt >= last.st || sn.length === 1) return [last, last, 1];
  for (let i = sn.length - 1; i > 0; i--) if (sn[i - 1].st <= rt) { const a = sn[i - 1], b = sn[i]; return [a, b, clamp((rt - a.st) / (b.st - a.st), 0, 1)]; }
  return [sn[0], sn[0], 1];
}
function lerpMap(a, b, t) {
  const out = new Map();
  for (const [id, pb] of b) {
    const pa = a.get(id) || pb;
    out.set(id, { ...pb, x: pa.x + (pb.x - pa.x) * t, y: pa.y + (pb.y - pa.y) * t, a: pa.a + normAng(pb.a - pa.a) * t });
  }
  return out;
}
function interp(rt) {
  if (!match.snaps.length) return { players: new Map(), vehs: new Map(), plane: null };
  const [a, b, t] = bracket(rt);
  let plane = null;
  if (b.plane) { const pa = a.plane || b.plane; plane = { x: pa[0] + (b.plane[0] - pa[0]) * t, y: pa[1] + (b.plane[1] - pa[1]) * t, a: b.plane[2] }; }
  return { players: lerpMap(a.players, b.players, t), vehs: lerpMap(a.vehs, b.vehs, t), plane };
}
// For the vehicle/plane you're in: newest data, extrapolated forward so it feels responsive.
function latestExtrap() {
  const M = match, last = M.snaps[M.snaps.length - 1];
  const dt = clamp((Date.now() - (M.offset || 0)) - last.st, 0, 120) / 1000;
  return { last, dt };
}

function specTarget(others) {
  const M = match;
  const cur = M.specId != null ? others.get(M.specId) : null;
  if (cur && cur.alive) return M.specId;
  if (M.specId != null && !cur && M.alList && M.alList.includes(M.specId) && performance.now() - M.specSetAt < 2500) return M.specId;
  let pick = null;
  for (const [id, p] of others) if (p.alive && isFriend(id)) { pick = id; break; }
  if (pick == null && M.me && M.me.kb != null && others.get(M.me.kb) && others.get(M.me.kb).alive) pick = M.me.kb;
  if (pick == null) for (const [id, p] of others) if (p.alive) { pick = id; break; }
  M.specId = pick;
  return pick;
}
function cycleSpectate() {
  const M = match;
  if (!M) return;
  // everyone still alive, from the server's list (players far away aren't in the snapshots)
  const ids = (M.alList || [...M.others].filter(([, p]) => p.alive).map(([id]) => id)).filter(id => id !== myId);
  if (!ids.length) return;
  const i = ids.indexOf(M.specId);
  M.specId = ids[(i + 1) % ids.length];
  M.specSetAt = performance.now();
}

// ------------------------------------------------------------------ main loop
const cam = { x: S.WORLD / 2, y: S.WORLD / 2 };
let lastT = performance.now(), acc = 0, menuT = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  soundsThisFrame = 0;
  if (match) {
    acc = Math.min(acc + dt, 0.25);
    while (acc >= DT) { acc -= DT; stepInput(); }
    update(dt);
    draw(dt, now);
    updateDom();
  } else {
    drawMenuBg(dt);
  }
}
requestAnimationFrame(frame);

function update(dt) {
  const M = match;
  M.rt = Date.now() - (M.offset || 0) - INTERP;
  while (M.events.length && M.events[0].st <= M.rt) {
    const e = M.events.shift();
    if (e.k === 0) fireShot(e.d); else if (e.k === 1) applyHit(e.d); else if (e.k === 2) applyExplosion(e.d); else applyBreak(e.d);
  }
  if (M.events.length > 400) M.events.splice(0, M.events.length - 400);
  for (let i = M.tracers.length - 1; i >= 0; i--) {
    const b = M.tracers[i];
    const step = Math.min(b.spd * dt, b.left);
    const t = S.rayObstacles(M.map, b.x, b.y, b.dx, b.dy, step);
    if (t < step) { M.tracers.splice(i, 1); continue; }
    b.x += b.dx * step; b.y += b.dy * step; b.left -= step; b.trav += step;
    if (b.left <= 0) M.tracers.splice(i, 1);
  }
  for (let i = M.parts.length - 1; i >= 0; i--) {
    const p = M.parts[i];
    p.life -= dt;
    if (p.life <= 0) { M.parts.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (!p.text) { p.vx *= 0.9; p.vy *= 0.9; }
  }
  for (let i = M.casings.length - 1; i >= 0; i--) {
    const c = M.casings[i];
    c.life -= dt; if (c.life <= 0) { M.casings.splice(i, 1); continue; }
    c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt;
    const f = Math.exp(-dt * 7); c.vx *= f; c.vy *= f; c.vr *= f;
  }
  for (const arr of [M.flashes, M.marks, M.booms, M.sounds, M.decals]) for (let i = arr.length - 1; i >= 0; i--) { arr[i].life -= dt; if (arr[i].life <= 0) arr.splice(i, 1); }
  const k = Math.exp(-dt * 10);
  smooth.x *= k; smooth.y *= k;
  M.hurt = Math.max(0, M.hurt - dt * 1.5);
  const nowp = performance.now();
  M.feed = M.feed.filter(f => nowp - f.t < 6000).slice(-5);
  M.toasts = M.toasts.filter(t => nowp - t.t < 2600).slice(-4);
  M.chatLog = M.chatLog.filter(c => nowp - c.t < 7000).slice(-4);
  M.pings = M.pings.filter(p => nowp - p.t < 9000);
  for (const [id, b] of M.bubbles) if (nowp - b.t > 3500) M.bubbles.delete(id);

  const z = M.zone;
  if (z && z.sh && M.zoneShrinkSeen !== z.ph) {
    M.zoneShrinkSeen = z.ph;
    M.toasts.push({ text: 'The zone is closing in!', t: nowp, big: true, color: '#9fb4ff' });
    beep(330, 0.3, 0.12, 'triangle');
  }
}

// ------------------------------------------------------------------ drawing
function updateAnims(others, me, dt) {
  const M = match;
  for (const [id, p] of others) {
    const pos = id === myId && me ? me : p;
    let a = M.anim.get(id);
    if (!a) { a = { lx: pos.x, ly: pos.y, walk: 0, move: 0, recoil: 0, hit: 0 }; M.anim.set(id, a); }
    const d = Math.hypot(pos.x - a.lx, pos.y - a.ly);
    a.lx = pos.x; a.ly = pos.y;
    const sp = dt > 0 && d < 60 ? d / dt : 0;
    a.move += (clamp(sp / S.SPEED, 0, 1) - a.move) * Math.min(1, dt * 10);
    if (d < 60 && !p.veh && !p.air) {
      const before = Math.floor(a.walk / Math.PI);
      a.walk += d * 0.11;
      if (Math.floor(a.walk / Math.PI) !== before && p.alive) {
        const dist = Math.hypot(pos.x - cam.x, pos.y - cam.y);
        if (id === myId) footstep(0.05);
        else if (dist < 650) { footstep(0.22 * (1 - dist / 650), pos.x); if (!isFriend(id)) addSoundCue(pos.x, pos.y, 'step'); }
      }
    }
    a.recoil = Math.max(0, a.recoil - dt * 9);
    a.hit = Math.max(0, a.hit - dt * 4);
  }
}
function anim(id) {
  const M = match;
  let a = M.anim.get(id);
  if (!a) { a = { lx: 0, ly: 0, walk: 0, move: 0, recoil: 0, hit: 0 }; M.anim.set(id, a); }
  return a;
}
function seatPos(v, seat) {
  const lx = -2, ly = seat === 'driver' ? -10 : 10, c = Math.cos(v.a), s = Math.sin(v.a);
  return { x: v.x + c * lx - s * ly, y: v.y + s * lx + c * ly };
}

function draw(dt, now) {
  const M = match, map = M.map, deco = M.deco;
  const I = interp(M.rt);
  const others = I.players, vehs = I.vehs;
  M.others = others; M.vehs = vehs;
  const myEntry = others.get(myId);
  const mine = M.mine;

  // where am I? (predicted on foot, extrapolated in a vehicle or the plane)
  let me = null;
  if (M.amAlive && mine) {
    if (mine.veh) {
      const { last, dt: ex } = latestExtrap();
      const v = last.vehs.get(mine.veh);
      if (v) {
        const vx = { x: v.x + Math.cos(v.a) * v.spd * ex, y: v.y + Math.sin(v.a) * v.spd * ex, a: v.a, hp: v.hp, spd: v.spd };
        vehs.set(mine.veh, vx);
        me = seatPos(vx, M.me.seat);
      }
    } else if (mine.air === 1) {
      const { last, dt: ex } = latestExtrap();
      if (last.plane) { me = { x: last.plane[0] + Math.cos(last.plane[2]) * S.PLANE_SPD * ex, y: last.plane[1] + Math.sin(last.plane[2]) * S.PLANE_SPD * ex }; I.plane = { x: me.x, y: me.y, a: last.plane[2] }; }
    } else if (pred && predPrev) {
      const a = acc / DT;
      me = { x: predPrev.x + (pred.x - predPrev.x) * a + smooth.x, y: predPrev.y + (pred.y - predPrev.y) * a + smooth.y };
    }
  }
  // occupants of every vehicle follow its (interpolated or extrapolated) pose
  for (const [id, p] of others) {
    if (!p.veh || !vehs.has(p.veh)) continue;
    const v = vehs.get(p.veh), sp = seatPos(v, Math.hypot(p.x - seatPos(v, 'driver').x, p.y - seatPos(v, 'driver').y) < 8 ? 'driver' : 'pass');
    p.x = sp.x; p.y = sp.y;
  }
  // a name pops up as you enter a town, the base or a farm
  if (me && mine && !mine.air) {
    const pl = S.placeAt(map, me.x, me.y);
    if (pl !== M.place) {
      if (pl && pl !== M.placeShown) { M.toasts.push({ text: '📍 ' + pl, t: now, color: '#fff' }); M.placeShown = pl; }
      M.place = pl;
    }
  }
  let focus = me;
  if (!focus) {
    const sid = specTarget(others);
    if (sid != null) focus = others.get(sid);
    if (sid !== M.sentSpec) { M.sentSpec = sid; send({ t: 'spec', id: sid || 0 }); }
  }
  if (!focus) focus = M.lastFocus || { x: map.W / 2, y: map.W / 2 };
  M.lastFocus = { x: focus.x, y: focus.y };
  updateAnims(others, me, dt);

  const wkey = M.me ? M.me.sl[M.me.cur] : null;
  const fview = focus === me ? mine : others.get(M.specId);
  const high = fview && fview.air ? (fview.air === 1 ? 0.45 : 0.6) : 1;
  const scopeK = me && M.me && M.me.at && M.me.at.scope ? 0.85 : 1;
  const targetScale = Math.max(Math.min(W, H) / 600, Math.max(W, H) / 1300) * (me && wkey === 'sniper' ? 0.75 : 1) * scopeK * high * (mine && mine.veh ? 0.8 : 1);
  M.scale = M.scale ? M.scale + (targetScale - M.scale) * Math.min(1, dt * 3) : targetScale;
  const sc = M.scale;
  M.shake = Math.max(0, M.shake - dt * 30);
  // PC: the camera leans toward the mouse so you see further where you aim (hold right-click for more)
  const lookT = { x: 0, y: 0 };
  if (pcMode && mouse.active && me && mine && !mine.air && W3D.active()) {
    const p = W3D.pick(mouse.x, mouse.y, 0);
    if (p) {
      const k = mouse.peek ? 0.5 : 0.25, cap = mouse.peek ? 480 : 190;
      let dx = (p.x - me.x) * k, dy = (p.y - me.y) * k;
      const d = Math.hypot(dx, dy);
      if (d > cap) { dx *= cap / d; dy *= cap / d; }
      lookT.x = dx; lookT.y = dy;
    }
  }
  if (!M.look) M.look = { x: 0, y: 0 };
  const lf = Math.min(1, dt * 5);
  M.look.x += (lookT.x - M.look.x) * lf; M.look.y += (lookT.y - M.look.y) * lf;
  const camFocus = { x: focus.x + M.look.x, y: focus.y + M.look.y };
  cam.x = camFocus.x + (Math.random() - 0.5) * M.shake;
  cam.y = camFocus.y + (Math.random() - 0.5) * M.shake;
  const vw = W / sc, vh = H / sc, vl = cam.x - vw / 2, vt = cam.y - vh / 2, vr = vl + vw, vb = vt + vh;
  const inView = (x, y, r) => x + r > vl && x - r < vr && y + r > vt && y - r < vb;
  updateLoops(!!(mine && mine.veh && M.amAlive), mine && mine.veh && vehs.get(mine.veh) ? vehs.get(mine.veh).spd : 0, !!(mine && mine.air === 1 && M.amAlive));

  // ---- 3D world
  if (W3D.mapRef !== map) { W3D.setMap(map, deco); W3D.mapRef = map; }
  $('gl').hidden = false;
  const viewer = me || focus;
  const inB = S.buildingAt(map, viewer.x, viewer.y);
  const plist = [];
  const lookKey = info => { const l = info.look || {}; return `${info.color}|${l.hat}|${l.bag}`; };
  const addP = (id, p, pos, isMe) => {
    const info = M.roster.get(id) || { color: '#cccccc', look: {} };
    const an = anim(id);
    const chute = p.air === 2;
    plist.push({
      id, x: pos.x, y: pos.y, h: chute ? 190 + Math.sin(now / 700 + id) * 4 : p.veh ? 6 : 0,
      a: chute ? -Math.PI / 2 : (isMe ? aimAng : p.a || 0), walk: an.walk, move: chute ? 0 : an.move, gun: chute ? null : p.w || null,
      recoil: an.recoil, armor: p.ar || 0, vest: p.vest, helmet: p.helmet, hit: an.hit, downed: !!p.downed, sitting: !!p.veh, chute,
      color: info.color, look: { ...(info.look || {}), c: info.color }, lookKey: lookKey(info),
    });
  };
  for (const [id, p] of others) {
    if ((id === myId && me) || !p.alive || p.air === 1) continue;
    addP(id, p, p, false);
  }
  if (me && mine && mine.air !== 1) addP(myId, { ...(myEntry || {}), w: wkey, air: mine.air, downed: mine.downed, veh: mine.veh }, me, true);
  const vlist = [];
  for (const [id, v] of vehs) vlist.push({ id, x: v.x, y: v.y, a: v.a, hp: v.hp, color: id === (mine && mine.veh) ? '#e9c46a' : '#d97b3a' });
  const fH = fview && fview.air === 2 ? 120 : 0;
  W3D.frame({
    dt, now, focus: camFocus, focusH: fH, viewH: H / sc, shakeX: cam.x - camFocus.x, shakeY: cam.y - camFocus.y,
    viewer, inB, players: plist, vehs: vlist, items: M.items.values(), smokes: M.smokes, airdrops: M.airdrops,
    plane: I.plane, zone: M.zone,
  });
  M.lastMe = me;

  // ---- 2D overlay, placed with the 3D camera
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  let os = 1;
  // map world (x, y) at height h to its screen spot; flat = lying on the ground
  const at = (x, y, h, flat) => {
    const p = W3D.project(x, y, h);
    if (!p || p.x < -150 || p.x > W + 150 || p.y < -150 || p.y > H + 150) return false;
    os = p.s;
    const sy = flat ? p.s * W3D.SQUASH : p.s;
    ctx.setTransform(DPR * p.s, 0, 0, DPR * sy, DPR * (p.x - x * p.s), DPR * (p.y - y * sy));
    return true;
  };
  const scr = (x, y, h) => W3D.project(x, y, h);
  const screenLine = (ax, ay, bx, by, h) => { const a = scr(ax, ay, h), b = scr(bx, by, h); return a && b ? [a, b] : null; };

  for (const d of M.decals) {
    if (!at(d.x, d.y, 0.5, true)) continue;
    ctx.globalAlpha = Math.min(1, d.life / 5) * (d.r > 20 ? 0.45 : 0.75);
    circle(d.x, d.y, d.r); ctx.fillStyle = d.c; ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (const [, p] of others) {
    if (p.alive || !at(p.x, p.y, 10, false)) continue;
    ctx.save(); ctx.translate(p.x, p.y); ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#5b5148'; rr(-10, -14, 20, 26, 3); ctx.fill();
    ctx.fillStyle = '#3c342d'; ctx.fillRect(-2, -10, 4, 16); ctx.fillRect(-7, -5, 14, 4);
    ctx.restore();
  }

  for (const cs of M.casings) {
    if (!at(cs.x, cs.y, 1, true)) continue;
    ctx.save(); ctx.translate(cs.x, cs.y); ctx.rotate(cs.rot);
    ctx.globalAlpha = Math.min(1, cs.life);
    ctx.fillStyle = cs.c; ctx.fillRect(-2.6, -1.2, 5.2, 2.4);
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  for (const g of M.grenades) if (at(g[1], g[2], 8, false)) ART.drawGrenade(ctx, g[1], g[2], g[3]);

  // pings
  for (const pg of M.pings) {
    const r = M.roster.get(pg.id), col = r ? r.color : '#fff', t = (now - pg.t) / 1000;
    ctx.globalAlpha = clamp((9 - t) / 2, 0, 1);
    if (at(pg.x, pg.y, 1, true)) { ctx.strokeStyle = col; ctx.lineWidth = 4 / os; circle(pg.x, pg.y, 14 + ((t * 30) % 30)); ctx.stroke(); }
    if (at(pg.x, pg.y, 0, false)) {
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(pg.x, pg.y); ctx.lineTo(pg.x - 10, pg.y - 26); ctx.lineTo(pg.x + 10, pg.y - 26); ctx.closePath(); ctx.fill();
      circle(pg.x, pg.y - 30, 10); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // name tags, health, heal/revive rings, chat bubbles
  const tags = (id, p, isMe) => {
    const info = M.roster.get(id) || { name: '?', color: '#cccccc', look: {} };
    const friend = isFriend(id);
    const pb = p.air ? -1 : S.buildingAt(map, p.x, p.y);
    const hidden = !isMe && !friend && (S.inBush(map, p.x, p.y) || inSmoke(p.x, p.y) || (pb >= 0 && pb !== inB));
    const base = p.air === 2 ? 190 : p.veh ? 6 : 0;
    if ((p.heal || p.rev) && at(p.x, p.y, base + 1, true)) {
      if (p.heal) { const t = performance.now() / 250; ctx.beginPath(); ctx.arc(p.x, p.y, 26, t, t + Math.PI * 1.2); ctx.strokeStyle = '#7ae582'; ctx.lineWidth = 3; ctx.stroke(); }
      if (p.rev) { ctx.beginPath(); ctx.arc(p.x, p.y, 28, -Math.PI / 2, -Math.PI / 2 + (TAU * p.rev) / 100); ctx.strokeStyle = '#4cc9f0'; ctx.lineWidth = 4; ctx.stroke(); }
    }
    if (hidden || !at(p.x, p.y, base + (p.downed ? 20 : 64), false)) return;
    const k = 1 / os;
    const bub = M.bubbles.get(id);
    if (bub) {
      ctx.font = `700 ${(12 * k).toFixed(1)}px system-ui`; ctx.textAlign = 'center';
      const tw = ctx.measureText(bub.text).width + 12 * k, top = p.y - (isMe ? 12 : 30) * k - 22 * k;
      ctx.fillStyle = 'rgba(255,255,255,0.92)'; rr(p.x - tw / 2, top, tw, 20 * k, 6 * k); ctx.fill();
      ctx.fillStyle = '#111'; ctx.fillText(bub.text, p.x, top + 14.5 * k);
    }
    if (isMe) return;
    ctx.textAlign = 'center';
    ctx.font = `700 ${(12 * k).toFixed(1)}px system-ui`;
    shadowText(info.name, p.x, p.y - 12 * k, friend ? '#7ae582' : '#fff');
    const bw = 40 * k, bh = 5 * k, by = p.y - 8 * k;
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(p.x - bw / 2, by, bw, bh);
    ctx.fillStyle = p.downed ? '#ff4d6d' : p.hp > 30 ? (friend ? '#7ae582' : '#e9ecef') : '#ff4d6d';
    ctx.fillRect(p.x - bw / 2, by, (bw * clamp(p.hp, 0, 100)) / 100, bh);
    if (p.downed) { ctx.font = `800 ${(11 * k).toFixed(1)}px system-ui`; shadowText(friend ? 'DOWN — REVIVE!' : 'DOWN', p.x, p.y - 26 * k, '#ff4d6d'); }
  };
  for (const [id, p] of others) {
    if ((id === myId && me) || !p.alive || p.air === 1) continue;
    tags(id, p, false);
  }
  if (me && mine && !mine.air) tags(myId, { ...(myEntry || {}), x: me.x, y: me.y }, true);

  // aim guide
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (me && M.me && wkey && mine && !mine.air && !mine.downed && M.me.seat !== 'driver' && (sticks.aim || mouse.active || fireHeld)) {
    const w = S.WEAPONS[wkey], sp = M.me.sp || w.spread, len = Math.min(w.range, 560);
    const ca = Math.cos(aimAng), sa = Math.sin(aimAng);
    const mx0 = me.x + ca * (14 + w.len), my0 = me.y + sa * (14 + w.len);
    const firing = fireHeld || (sticks.aim ? stickVec(sticks.aim).m > FIRE_AT : mouse.down);
    const L = Math.min(len, S.rayObstacles(map, mx0, my0, ca, sa, len));
    const gh = W3D.GUN_Y, p0 = scr(mx0, my0, gh), pl = scr(mx0 + Math.cos(aimAng - sp) * L, my0 + Math.sin(aimAng - sp) * L, gh);
    const pr = scr(mx0 + Math.cos(aimAng + sp) * L, my0 + Math.sin(aimAng + sp) * L, gh), pe = scr(mx0 + ca * L, my0 + sa * L, gh);
    if (p0 && pl && pr && pe) {
      ctx.fillStyle = firing ? 'rgba(255,90,90,0.14)' : 'rgba(255,255,255,0.1)';
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(pl.x, pl.y); ctx.lineTo(pr.x, pr.y); ctx.closePath(); ctx.fill();
      ctx.setLineDash([10, 8]);
      ctx.strokeStyle = firing ? 'rgba(255,90,90,0.8)' : 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(pe.x, pe.y); ctx.stroke();
      ctx.setLineDash([]);
      circle(pe.x, pe.y, 4.5); ctx.fillStyle = firing ? '#ff5a5a' : '#fff'; ctx.fill();
    }
  }

  // tracers, muzzle flashes, explosions (additive glow)
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const b of M.tracers) {
    const muzzle = (S.WEAPONS[b.w] ? S.WEAPONS[b.w].len : 14) + 14;
    if (b.trav <= muzzle) continue;
    const tail = Math.min(b.trav - muzzle, b.w === 'sniper' ? 220 : 90);
    const seg = screenLine(b.x - b.dx * tail, b.y - b.dy * tail, b.x, b.y, W3D.GUN_Y);
    if (!seg) continue;
    const [a, c] = seg, mid = { x: a.x + (c.x - a.x) * 0.4, y: a.y + (c.y - a.y) * 0.4 };
    ctx.strokeStyle = b.w === 'sniper' ? 'rgba(170,140,255,0.35)' : 'rgba(255,170,60,0.3)'; ctx.lineWidth = 6 * c.s;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke();
    ctx.strokeStyle = b.w === 'sniper' ? 'rgba(235,225,255,0.95)' : 'rgba(255,240,190,0.95)'; ctx.lineWidth = 2 * c.s;
    ctx.beginPath(); ctx.moveTo(mid.x, mid.y); ctx.lineTo(c.x, c.y); ctx.stroke();
  }
  for (const f of M.flashes) {
    const p0 = scr(f.x, f.y, W3D.GUN_Y), p1 = scr(f.x + Math.cos(f.a) * 10, f.y + Math.sin(f.a) * 10, W3D.GUN_Y);
    if (!p0 || !p1) continue;
    const k = f.life / f.max, s = f.size * p0.s;
    ctx.save(); ctx.translate(p0.x, p0.y); ctx.rotate(Math.atan2(p1.y - p0.y, p1.x - p0.x));
    ctx.globalAlpha = k * 0.35; circle(0, 0, s * 3); ctx.fillStyle = '#ff9a3c'; ctx.fill();
    ctx.globalAlpha = k;
    ctx.fillStyle = '#ffd36b'; ctx.beginPath(); ctx.ellipse(s * 0.9, 0, s * 1.4, s * 0.55, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fffbe6'; ctx.beginPath(); ctx.ellipse(s * 0.5, 0, s * 0.7, s * 0.3, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }
  for (const b of M.booms) {
    const k = b.life / b.max;
    if (at(b.x, b.y, 2, true)) {
      ctx.globalAlpha = k * 0.6; ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; circle(b.x, b.y, 60 + (1 - k) * 160); ctx.stroke();
    }
    if (at(b.x, b.y, 30, false)) {
      ctx.globalAlpha = k; circle(b.x, b.y, 40 + (1 - k) * 90); ctx.fillStyle = '#ff8c2a'; ctx.fill();
      ctx.globalAlpha = k * 0.9; circle(b.x, b.y, 25 + (1 - k) * 40); ctx.fillStyle = '#fff3c4'; ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // particles and floating damage numbers
  for (const p of M.parts) {
    const a = p.life / p.max;
    if (!at(p.x, p.y, p.text ? 60 : 30, false)) continue;
    if (p.text) {
      ctx.globalAlpha = Math.min(1, a * 2);
      ctx.font = `800 ${((p.big ? 20 : 15) / os).toFixed(1)}px system-ui`; ctx.textAlign = 'center';
      shadowText(p.text, p.x, p.y, p.color);
    } else if (p.puff) {
      ctx.globalAlpha = a * 0.5; circle(p.x, p.y, p.size * (1.8 - a)); ctx.fillStyle = p.color; ctx.fill();
    } else {
      ctx.globalAlpha = a; ctx.fillStyle = p.color; ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
  }
  ctx.globalAlpha = 1;

  // hit markers
  for (const m of M.marks) {
    if (!at(m.x, m.y, W3D.GUN_Y, false)) continue;
    const k = m.life / m.max, s = (m.kill ? 14 : 9) / os, g = 4 / os;
    ctx.globalAlpha = k;
    ctx.strokeStyle = m.kill ? '#ff3b3b' : '#ffffff'; ctx.lineWidth = (m.kill ? 3.5 : 2.5) / os; ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { ctx.moveTo(m.x + dx * g, m.y + dy * g); ctx.lineTo(m.x + dx * (g + s), m.y + dy * (g + s)); }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  drawHUD(others, me, focus, now);
}

function drawRoof(b, look) {
  const B = match.deco.B, k = look.roof % B.roofs.length;
  ctx.fillStyle = pat('roof_' + match.deco.biome + k, B.roofs[k]);
  ctx.fillRect(b.x - 6, b.y - 6, b.w + 12, b.h + 12);
  const wide = b.w >= b.h;
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  if (wide) ctx.fillRect(b.x - 6, b.y + b.h / 2, b.w + 12, b.h / 2 + 6); else ctx.fillRect(b.x + b.w / 2, b.y - 6, b.w / 2 + 6, b.h + 12);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  if (wide) ctx.fillRect(b.x - 6, b.y - 6, b.w + 12, b.h / 2 + 6); else ctx.fillRect(b.x - 6, b.y - 6, b.w / 2 + 6, b.h + 12);
  ctx.lineCap = 'butt';
  ctx.strokeStyle = 'rgba(30,20,15,0.65)'; ctx.lineWidth = 10; ctx.beginPath();
  if (wide) { ctx.moveTo(b.x - 6, b.y + b.h / 2); ctx.lineTo(b.x + b.w + 6, b.y + b.h / 2); }
  else { ctx.moveTo(b.x + b.w / 2, b.y - 6); ctx.lineTo(b.x + b.w / 2, b.y + b.h + 6); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 3; ctx.beginPath();
  if (wide) { ctx.moveTo(b.x - 6, b.y + b.h / 2 - 3); ctx.lineTo(b.x + b.w + 6, b.y + b.h / 2 - 3); }
  else { ctx.moveTo(b.x + b.w / 2 - 3, b.y - 6); ctx.lineTo(b.x + b.w / 2 - 3, b.y + b.h + 6); }
  ctx.stroke();
  if (look.chim) {
    const cx = b.x + 24 + look.chim[0] * (b.w - 74), cy = b.y + 24 + look.chim[1] * (b.h - 74);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(cx + 6, cy + 8, 26, 26);
    ctx.fillStyle = '#7a716b'; ctx.fillRect(cx, cy, 26, 26);
    ctx.fillStyle = '#2b2725'; ctx.fillRect(cx + 5, cy + 5, 16, 16);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 4; ctx.strokeRect(b.x - 6, b.y - 6, b.w + 12, b.h + 12);
}

// ------------------------------------------------------------------ HUD
function fmtTime(s) { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

function edgeArrow(x, y, color, label, L, R, T, B) {
  const p = W3D.project(x, y, 0);
  const sx = p ? p.x : W / 2 + (x - cam.x) * match.scale, sy = p ? p.y : H / 2 + (y - cam.y) * match.scale;
  if (sx > 0 && sx < W && sy > 0 && sy < H) return;
  const a = Math.atan2(sy - H / 2, sx - W / 2);
  const ex = clamp(sx, L + 20, R - 20), ey = clamp(sy, T + 20, B - 20);
  ctx.save(); ctx.translate(ex, ey); ctx.rotate(a);
  ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-8, -9); ctx.lineTo(-8, 9); ctx.closePath();
  ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
  if (label) { ctx.font = '700 11px system-ui'; ctx.textAlign = 'center'; shadowText(label, ex - Math.cos(a) * 22, ey - Math.sin(a) * 22 + 4, color); }
}

// small: a zoomed-in square around you (the map is big); big: the whole map with place names
const MM_SPAN = 2600;
function drawMinimap(X, Y, ms, others, focus, now, big) {
  const M = match, map = M.map, Wd = map.W;
  const span = big ? Wd : Math.min(Wd, MM_SPAN);
  const fx = focus ? focus.x : Wd / 2, fy = focus ? focus.y : Wd / 2;
  const ox = big ? 0 : clamp(fx - span / 2, 0, Wd - span), oy = big ? 0 : clamp(fy - span / 2, 0, Wd - span);
  const k = ms / span, u = big ? 1.8 : 1;
  const px = x => (x - ox) * k, py = y => (y - oy) * k;
  M.mm = { x: X, y: Y, s: ms, ox, oy, span };
  ctx.save();
  ctx.translate(X, Y);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, ms, ms); ctx.clip();
  const img = M.mmImg, ik = img.width / Wd;
  ctx.globalAlpha = big ? 1 : 0.92;
  ctx.drawImage(img, ox * ik, oy * ik, span * ik, span * ik, 0, 0, ms, ms);
  ctx.globalAlpha = 1;
  if (big) {
    // place names
    ctx.textAlign = 'center';
    for (const l of map.labels) {
      const sz = l.k === 'city' ? 15 : l.k === 'town' || l.k === 'base' ? 13 : l.k === 'village' ? 12 : 10;
      ctx.font = `${l.k === 'farm' ? 600 : 800} ${sz}px system-ui`;
      shadowText(l.name, px(l.x), py(l.y) + 4, l.k === 'base' ? '#ffd166' : l.k === 'farm' ? '#e8e0c8' : '#fff');
    }
    // grid
    ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 1;
    for (let g = 1000; g < Wd; g += 1000) { ctx.beginPath(); ctx.moveTo(px(g), 0); ctx.lineTo(px(g), ms); ctx.moveTo(0, py(g)); ctx.lineTo(ms, py(g)); ctx.stroke(); }
  }
  const z = M.zone;
  if (z) {
    ctx.beginPath(); ctx.rect(0, 0, ms, ms); ctx.arc(px(z.x), py(z.y), Math.max(0.5, z.r * k), 0, TAU);
    ctx.fillStyle = 'rgba(70,90,255,0.35)'; ctx.fill('evenodd');
    circle(px(z.x), py(z.y), Math.max(0.5, z.r * k)); ctx.strokeStyle = '#8ea0ff'; ctx.lineWidth = 1.5; ctx.stroke();
    if (!z.d) { circle(px(z.tx), py(z.ty), Math.max(0.5, z.tr * k)); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.stroke(); }
    // outside the next circle: a line showing the way in
    if (focus && !z.d && Math.hypot(fx - z.tx, fy - z.ty) > z.tr) {
      const d = Math.hypot(z.tx - fx, z.ty - fy), ex = z.tx + ((fx - z.tx) / d) * z.tr, ey = z.ty + ((fy - z.ty) / d) * z.tr;
      ctx.setLineDash([4, 3]); ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(px(fx), py(fy)); ctx.lineTo(px(ex), py(ey)); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  const last = M.snaps[M.snaps.length - 1];
  if (last && last.plane) {
    const a = last.plane[2], L = Wd * 1.6;
    ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(px(last.plane[0] - Math.cos(a) * L), py(last.plane[1] - Math.sin(a) * L));
    ctx.lineTo(px(last.plane[0] + Math.cos(a) * L), py(last.plane[1] + Math.sin(a) * L)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#fff'; circle(px(last.plane[0]), py(last.plane[1]), 3 * u); ctx.fill();
  }
  for (const [, v] of M.vehs) { ctx.fillStyle = '#d97b3a'; ctx.fillRect(px(v.x) - 2 * u, py(v.y) - 1.5 * u, 4 * u, 3 * u); }
  for (const it of M.items.values()) if (it.kind === 'c') { ctx.fillStyle = '#ff3b3b'; ctx.fillRect(px(it.x) - 3 * u, py(it.y) - 3 * u, 6 * u, 6 * u); }
  for (const d of M.airdrops) { ctx.fillStyle = (now / 250) % 2 < 1 ? '#ff3b3b' : '#fff'; ctx.fillRect(px(d[0]) - 3 * u, py(d[1]) - 3 * u, 6 * u, 6 * u); }
  for (const pg of M.pings) { const r = M.roster.get(pg.id); ctx.strokeStyle = r ? r.color : '#fff'; ctx.lineWidth = 2; circle(px(pg.x), py(pg.y), (4 + ((now / 150) % 4)) * u); ctx.stroke(); }
  for (const [id, p] of others) {
    if (!p.alive || id === myId) continue;
    if (!isFriend(id) && id !== M.specId) continue;
    const r = M.roster.get(id);
    circle(px(p.x), py(p.y), 3 * u); ctx.fillStyle = r ? r.color : '#fff'; ctx.fill();
  }
  if (focus) {
    const a = focus === M.lastMe ? aimAng : null;
    if (a != null) { ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.moveTo(px(fx), py(fy)); ctx.arc(px(fx), py(fy), 16 * u, a - 0.45, a + 0.45); ctx.closePath(); ctx.fill(); }
    circle(px(fx), py(fy), 3.5 * u); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1.5; ctx.strokeRect(0, 0, ms, ms);
  ctx.restore();
}

function drawHUD(others, me, focus, now) {
  const M = match, map = M.map, mine = M.mine;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const L = safe.l + 12, R = W - safe.r - 12, T = safe.t + 10, B = H - safe.b - 8;

  if (M.hurt > 0.01 || (mine && mine.downed && M.amAlive)) {
    const k = mine && mine.downed && M.amAlive ? 0.6 + 0.15 * Math.sin(now / 200) : M.hurt;
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
    g.addColorStop(0, 'rgba(255,0,0,0)'); g.addColorStop(1, `rgba(200,0,0,${0.5 * k})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }

  // directional sound cues around the screen centre
  const ringR = Math.min(W, H) * 0.36;
  for (const s of M.sounds) {
    const k = s.life / s.max;
    ctx.globalAlpha = k * (s.kind === 'step' ? 0.5 : 0.85);
    ctx.strokeStyle = s.kind === 'boom' ? '#ffb347' : s.kind === 'step' ? '#ffffff' : '#ff5a5a';
    ctx.lineWidth = s.kind === 'step' ? 3 : 5;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, ringR, s.a - 0.18, s.a + 0.18); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // minimap (top-left; tap it to ping)
  const ms = Math.min(118, H * 0.3);
  if (!bigMap) drawMinimap(L, T, ms, others, focus, now, false);
  const z = M.zone;

  // info next to the minimap
  ctx.textAlign = 'left';
  ctx.font = '800 15px system-ui';
  const ix = L + ms + 10;
  shadowText(`${M.alive} ALIVE`, ix, T + 15);
  ctx.font = '700 13px system-ui';
  shadowText(`${myKills()} kills`, ix, T + 33, '#ffd166');
  if (z) {
    const zt = z.d ? 'Final zone' : z.sh ? `Zone closing ${fmtTime(z.t)}` : `Zone shrinks in ${fmtTime(z.t)}`;
    shadowText(zt, ix, T + 51, '#9fb4ff');
    if (me && mine && !mine.air && Math.hypot(me.x - z.x, me.y - z.y) > z.r) {
      ctx.font = '800 14px system-ui';
      shadowText('OUTSIDE ZONE — RUN!', ix, T + 70, (now / 250) % 2 < 1 ? '#ff4d6d' : '#fff');
    }
  }
  // swimming: slow, and no shooting or throwing until you're out
  if (me && mine && !mine.air && !mine.veh && S.waterAt(map, me.x, me.y) === 2) {
    ctx.textAlign = 'center'; ctx.font = '800 15px system-ui';
    shadowText('🌊 SWIMMING — can’t shoot', W / 2, H * 0.3, '#8fd3ff');
    ctx.textAlign = 'left';
  }

  // kill feed (top centre) + quick chat below it
  ctx.textAlign = 'center'; ctx.font = '700 13px system-ui';
  M.feed.forEach((f, i) => {
    const [kn, vn, w] = f.f;
    let txt;
    if (w === 'down') txt = kn ? `${kn} knocked down ${vn}` : `${vn} is down`;
    else if (!kn) txt = w === 'bleed' ? `${vn} bled out` : `${vn} was caught by the zone`;
    else txt = `${kn}  [${S.WEAPONS[w] ? S.WEAPONS[w].short : w === 'frag' ? '💣' : w === 'vehicle' ? '🚙' : w === 'barrel' ? '🛢️' : w}]  ${vn}`;
    ctx.globalAlpha = Math.min(1, (6000 - (now - f.t)) / 800);
    shadowText(txt, W / 2, T + 14 + i * 18, f.f[3] === myId || f.f[4] === myId ? '#ffd166' : w === 'down' ? '#ffb703' : '#fff');
  });
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left'; ctx.font = '700 13px system-ui';
  M.chatLog.forEach((c, i) => {
    ctx.globalAlpha = Math.min(1, (7000 - (now - c.t)) / 800);
    shadowText(`${c.name}: ${c.text}`, L, T + ms + 22 + i * 18, c.color);
  });
  ctx.globalAlpha = 1;

  // toasts
  ctx.textAlign = 'center';
  M.toasts.forEach((t, i) => {
    ctx.font = t.big ? '800 20px system-ui' : '700 14px system-ui';
    ctx.globalAlpha = Math.min(1, (2600 - (now - t.t)) / 500);
    shadowText(t.text, W / 2, H * 0.62 - (M.toasts.length - 1 - i) * 22, t.color || (t.big ? '#ffd166' : '#fff'));
  });
  ctx.globalAlpha = 1;

  // edge arrows: teammates, pings, airdrops
  if (me) {
    for (const [id, p] of others) {
      const r = M.roster.get(id);
      if (id === myId || !p.alive || !isFriend(id)) continue;
      edgeArrow(p.x, p.y, p.downed ? '#ff4d6d' : r.color, p.downed ? 'DOWN' : '', L, R, T, B);
    }
    for (const pg of M.pings) { const r = M.roster.get(pg.id); edgeArrow(pg.x, pg.y, r ? r.color : '#fff', `${Math.round(Math.hypot(pg.x - me.x, pg.y - me.y) / 32)}m`, L, R, T, B); }
    for (const it of M.items.values()) if (it.kind === 'c') edgeArrow(it.x, it.y, '#ff5a5a', '📦', L, R, T, B);
  }

  // health, armor, gear (bottom centre)
  if (me && mine && M.me) {
    const bw = Math.min(280, W * 0.38), bx = W / 2 - bw / 2, by = B - 14;
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; rr(bx - 2, by - 2, bw + 4, 16, 5); ctx.fill();
    const hp = clamp(mine.hp, 0, 100);
    ctx.fillStyle = mine.downed ? '#ff4d6d' : hp > 60 ? '#e9ecef' : hp > 30 ? '#ffd166' : '#ff4d6d';
    rr(bx, by, (bw * hp) / 100, 12, 4); ctx.fill();
    if (mine.ar > 0 && !mine.downed) { ctx.fillStyle = '#5aa9ff'; ctx.fillRect(bx, by - 6, (bw * clamp(mine.ar / S.VEST_HP[Math.max(1, M.me.vl)], 0, 1)), 4); }
    ctx.font = '800 11px system-ui'; ctx.fillStyle = '#111'; ctx.textAlign = 'center';
    ctx.fillText(mine.downed ? `BLEEDING ${hp}` : String(hp), W / 2, by + 10);
    const gear = [];
    if (M.me.vl) gear.push(`🦺${M.me.vl}`);
    if (M.me.hm) gear.push(`⛑️${M.me.hm}`);
    const ATT_ICON = { scope: '🔭', extmag: '🧲', grip: '✊' };
    for (const a in M.me.at) if (M.me.at[a]) gear.push(ATT_ICON[a] || S.ATTACH[a].name);
    if (gear.length) { ctx.font = '700 12px system-ui'; ctx.textAlign = 'left'; shadowText(gear.join(' '), bx + bw + 10, by + 11, '#cfe3ff'); }
    const prog = M.me.rl > 0 ? ['Reloading', 1 - M.me.rl / M.me.rlm, '#ffd166'] : M.me.hl > 0 ? ['Healing', 1 - M.me.hl / M.me.hlm, '#7ae582'] : M.me.rv > 0 ? ['Reviving', 1 - M.me.rv / 4, '#4cc9f0'] : mine.rev && mine.downed ? ['Being revived', mine.rev / 100, '#4cc9f0'] : null;
    if (prog) {
      const pw = 140, px = W / 2 - pw / 2, py = H * 0.5 + 44;
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(px, py, pw, 6);
      ctx.fillStyle = prog[2]; ctx.fillRect(px, py, pw * clamp(prog[1], 0, 1), 6);
      ctx.font = '700 12px system-ui'; ctx.textAlign = 'center'; shadowText(prog[0] + '…', W / 2, py - 4);
    }
  }

  drawStick(sticks.move, false);
  drawStick(sticks.aim, true);
  if (!pcMode && me && mine && !mine.air && now - M.started < 35000) {
    ctx.globalAlpha = 0.5 * clamp((35000 - (now - M.started)) / 3000, 0, 1);
    if (!sticks.move) ghostStick(L + 80, B - 80, 'MOVE');
    if (!sticks.aim) ghostStick(R - 210, B - 75, 'AIM · PUSH FAR TO SHOOT');
    ctx.globalAlpha = 1;
  }

  document.body.classList.toggle('bigmap', bigMap);
  if (bigMap) {
    const bs = Math.min(W - 40, H - 44);
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, H);
    drawMinimap((W - bs) / 2, (H - bs) / 2, bs, others, focus, now, true);
    ctx.font = '700 13px system-ui'; ctx.textAlign = 'center';
    shadowText(pcMode ? 'Click to ping · M or Esc to close' : 'Tap the map to ping · tap outside to close', W / 2, Math.min(H - 6, (H + bs) / 2 + 18), '#ddd');
  }

  // PC crosshair: the gap shows your current spread
  const aiming = pcMode && mouse.active && me && mine && !mine.air && !mine.downed && M.me && M.me.seat !== 'driver' && !bigMap && !minimapHit(mouse.x, mouse.y);
  const cur = aiming ? 'none' : '';
  if (canvas.style.cursor !== cur) canvas.style.cursor = cur;
  if (aiming) {
    const wk = M.me.sl[M.me.cur], sp = M.me.sp || (wk ? S.WEAPONS[wk].spread : 0.05);
    const ps = W3D.project(me.x, me.y, W3D.GUN_Y);
    const dist = ps ? Math.hypot(mouse.x - ps.x, mouse.y - ps.y) : 200;
    const gap = clamp(4 + Math.tan(sp) * dist, 4, 60), len = 8;
    const firing = mouse.down || fireHeld;
    const col = firing ? '#ff5a5a' : '#ffffff';
    ctx.save(); ctx.translate(mouse.x, mouse.y);
    ctx.lineCap = 'round';
    for (const [w, c] of [[4, 'rgba(0,0,0,0.55)'], [2, col]]) {
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath();
      ctx.moveTo(gap, 0); ctx.lineTo(gap + len, 0); ctx.moveTo(-gap, 0); ctx.lineTo(-gap - len, 0);
      ctx.moveTo(0, gap); ctx.lineTo(0, gap + len); ctx.moveTo(0, -gap); ctx.lineTo(0, -gap - len);
      ctx.stroke();
    }
    ctx.fillStyle = col; circle(0, 0, 1.6); ctx.fill();
    ctx.restore();
  }
}

function drawStick(s, isAim) {
  if (!s) return;
  const v = stickVec(s);
  circle(s.ox, s.oy, STICK_R); ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.stroke();
  if (isAim) { circle(s.ox, s.oy, STICK_R * FIRE_AT); ctx.strokeStyle = 'rgba(255,90,90,0.35)'; ctx.stroke(); }
  circle(s.ox + v.x * STICK_R, s.oy + v.y * STICK_R, 26);
  ctx.fillStyle = isAim && v.m > FIRE_AT ? 'rgba(255,80,80,0.7)' : 'rgba(255,255,255,0.45)'; ctx.fill();
}
function ghostStick(x, y, label) {
  circle(x, y, STICK_R); ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  circle(x, y, 22); ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.fill();
  ctx.font = '800 11px system-ui'; ctx.textAlign = 'center'; shadowText(label, x, y - STICK_R - 8);
}

// ------------------------------------------------------------------ DOM HUD
const domCache = {};
function setHtml(id, html) { if (domCache[id] !== html) { domCache[id] = html; $(id).innerHTML = html; } }
function setHidden(id, h) { const key = id + ':h'; if (domCache[key] !== h) { domCache[key] = h; $(id).hidden = h; } }
function setClass(id, cls, on) { const key = id + ':' + cls; if (domCache[key] !== on) { domCache[key] = on; $(id).classList.toggle(cls, on); } }

function contextActions() {
  const M = match, mine = M.mine, me = M.me, out = {};
  if (!mine || !pred) return out;
  if (mine.air === 1) { out.btnJump = 'JUMP'; return out; }
  if (mine.air === 2) return out;
  if (mine.veh) { out.btnExit = me.seat === 'driver' ? 'GET OUT<small>driving</small>' : 'GET OUT<small>passenger</small>'; return out; }
  if (mine.downed) return out;
  const p = pred;
  for (const [id, q] of M.others) {
    if (id !== myId && q.alive && q.downed && isFriend(id) && Math.hypot(q.x - p.x, q.y - p.y) < 75) {
      out.btnRevive = me.rv > 0 ? 'REVIVING…' : `REVIVE<small>${esc((M.roster.get(id) || {}).name || '')}</small>`;
      break;
    }
  }
  let near = null, nd = 85;
  for (const [id, v] of M.vehs) { const d = Math.hypot(v.x - p.x, v.y - p.y); if (d < nd) { nd = d; near = id; } }
  if (near) {
    const occ = [...M.others.values()].filter(q => q.veh === near && q.alive).length;
    if (occ < 2) out.btnEnter = occ === 0 ? 'DRIVE' : 'RIDE';
  }
  let best = null, bd = 70 * 70;
  for (const it of M.items.values()) {
    if (it.kind !== 'g') continue;
    const d = (it.x - p.x) ** 2 + (it.y - p.y) ** 2;
    if (d < bd) { bd = d; best = it; }
  }
  if (best) out.btnPick = `TAKE<small style="color:${S.TIERS[best.t].color}">${S.WEAPONS[best.k].name}</small>`;
  const di = S.nearestDoor(M.map, p.x, p.y, 75);
  if (di >= 0) out.btnDoor = M.map.doors[di].open ? 'CLOSE<small>door</small>' : 'OPEN<small>door</small>';
  return out;
}

function updateDom() {
  const M = match, me = M.me, mine = M.mine;
  const alive = !!(me && M.amAlive && !M.ended);
  const ground = alive && mine && !mine.air && !mine.downed;
  const canShoot = ground && me.seat !== 'driver';
  setHidden('slots', !ground);
  setHidden('actions', !alive || !!(mine && mine.air));
  setHidden('btnFire', !canShoot);
  setHidden('btnFireL', !canShoot);
  if (!canShoot && fireHeld) releaseFire();
  setHidden('btnSpec', alive || M.ended != null || M.others.size === 0);
  const ctxs = alive ? contextActions() : {};
  for (const id of ['btnJump', 'btnExit', 'btnEnter', 'btnRevive', 'btnPick', 'btnDoor']) {
    setHidden(id, !ctxs[id]);
    if (ctxs[id]) setHtml(id, ctxs[id]);
  }
  if (!alive) {
    if (me && !M.amAlive && !M.ended) {
      const kb = me.kb != null ? M.roster.get(me.kb) : null;
      const spec = M.specId != null ? M.roster.get(M.specId) : null;
      setBanner(`<div class="b1">#${me.pl || '?'}</div><div class="b2">${kb ? 'Eliminated by ' + esc(kb.name) : 'You were eliminated'} · ${myKills()} kills</div>` +
        (spec ? `<div class="b2" style="font-size:14px;opacity:.7">Spectating ${esc(spec.name)}</div>` : ''));
    }
    return;
  }
  if (mine && mine.air === 1) setBanner(pcMode ? '<div class="b2">✈️ Press <b>Space</b> to jump when you’re over a good spot</div>' : '<div class="b2">✈️ Tap <b>JUMP</b> when you’re over a good spot</div>');
  else if (mine && mine.air === 2) setBanner(pcMode ? '<div class="b2">🪂 Steer your parachute with <b>WASD</b></div>' : '<div class="b2">🪂 Steer your parachute with the left stick</div>');
  else if (mine && mine.downed) setBanner(`<div class="b1" style="color:#ff4d6d">YOU'RE DOWN</div><div class="b2">Crawl to cover — your partner can revive you</div>`);
  else if (!M.ended) setBanner('');
  for (let i = 0; i < 2; i++) {
    const k = me.sl[i];
    setHtml('slot' + i, k ? `<span style="color:${S.TIERS[me.ti[i]].color}">${S.WEAPONS[k].short}</span><small>${me.mg[i]} / ${me.am[S.WEAPONS[k].ammo]}</small>` : '<small>empty</small>');
    setClass('slot' + i, 'on', i === me.cur && !!k);
    setClass('slot' + i, 'empty', !k);
  }
  setHtml('btnHeal', `HEAL<small>🩹${me.b} 💊${me.k}</small>`);
  setClass('btnHeal', 'off', me.b + me.k === 0);
  setHtml('btnFrag', `💣<small>${me.fr}</small>`);
  setClass('btnFrag', 'off', !me.fr);
  setHtml('btnSmoke', `💨<small>${me.sm}</small>`);
  setClass('btnSmoke', 'off', !me.sm);
}

// ------------------------------------------------------------------ menu background
function drawMenuBg(dt) {
  menuT += dt;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.save();
  ctx.translate(-(menuT * 20) % 256, -(menuT * 12) % 256);
  ctx.fillStyle = pat('grass', ART.grassTile); ctx.fillRect(0, 0, W + 256, H + 256);
  ctx.restore();
  ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(W / 2, H / 2, Math.max(W, H) * (0.45 + 0.05 * Math.sin(menuT)), 0, TAU);
  ctx.fillStyle = 'rgba(70,90,255,0.25)'; ctx.fill('evenodd');
}

renderLobby();
})();
