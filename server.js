'use strict';
// Drop Zone — authoritative game server + static file host.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');
const S = require('./public/shared.js');

const PORT = Number(process.env.PORT) || 3000;
const PUB = path.join(__dirname, 'public');
const STATS_FILE = process.env.STATS_FILE || path.join(__dirname, 'stats.json');
const DT = 1 / S.TICK;
const TAU = Math.PI * 2;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
};

const zlib = require('zlib');
const gzCache = new Map();
const server = http.createServer((req, res) => {
  let u;
  try { u = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (u === '/') u = '/index.html';
  const f = path.normalize(path.join(PUB, u));
  if (!f.startsWith(PUB + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(f), headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
    // compress text files (the 3D engine is ~2 MB raw)
    if (/gzip/.test(req.headers['accept-encoding'] || '') && ['.js', '.html', '.css', '.webmanifest'].includes(ext)) {
      let c = gzCache.get(f);
      if (!c || !c.src.equals(data)) { c = { src: data, gz: zlib.gzipSync(data) }; gzCache.set(f, c); }
      const gz = c.gz;
      headers['Content-Encoding'] = 'gzip';
      res.writeHead(200, headers);
      return res.end(gz);
    }
    res.writeHead(200, headers);
    res.end(data);
  });
});

// ---------------------------------------------------------------- constants
const BOT_COLORS = ['#b8b08d', '#a3b1a6', '#c2a68a', '#9fa8b8', '#b59fb0', '#a6b59a', '#bfa3a3', '#9fb5b5'];
const BOT_NAMES = ['Pickle', 'Waffles', 'Noodle', 'Biscuit', 'Turbo', 'Sprout', 'Gizmo', 'Mochi', 'Pebble', 'Zigzag',
  'Nacho', 'Doodle', 'Muffin', 'Rascal', 'Tofu', 'Bean', 'Pretzel', 'Ziggy', 'Bubbles', 'Taco', 'Sushi', 'Rocket', 'Pancake',
  'Jellybean', 'Nugget', 'Coco', 'Peanut', 'Wobble', 'Sparky', 'Dumpling', 'Cricket', 'Banjo', 'Pippin', 'Squeak', 'Toast',
  'Waldo', 'Yeti', 'Bonbon', 'Kiwi', 'Marbles', 'Fizz', 'Gumbo', 'Hiccup', 'Jinx', 'Kazoo', 'Lolly', 'Moose', 'Nibbles',
  'Oreo', 'Pudding', 'Quokka', 'Scooter', 'Tater', 'Udon', 'Vroom', 'Wasabi', 'Yoyo', 'Zippy', 'Bagel', 'Churro', 'Dingo',
  'Fudge', 'Goose', 'Waffle Jr'];
const AMMO_PACK = { light: 30, heavy: 30, shells: 12 };
const BOT_RANK = { pistol: 1, sniper: 2, shotgun: 3, smg: 3, rifle: 4 };
// sized for the 8000-unit map: the zone is fully closed after about 12–13 minutes
const ZONE_PHASES = [
  { wait: 120, shrink: 85, frac: 0, dps: 1 },     // phase 0 also covers the plane drop
  { wait: 90, shrink: 65, frac: 0.55, dps: 2 },
  { wait: 75, shrink: 55, frac: 0.5, dps: 3 },
  { wait: 60, shrink: 45, frac: 0.45, dps: 5 },
  { wait: 50, shrink: 40, frac: 0.45, dps: 8 },
  { wait: 40, shrink: 35, frac: 0, dps: 12 },
];
const FINAL_DPS = 16;
const BLEED_DPS = 4;          // knocked-down players bleed out in ~25 s
const REVIVE_TIME = 4;
const FALL_TIME = S.FALL_TIME;
const VEHICLES = 16;
const VIEW_R = 2300;          // players farther than this from you aren't sent to your phone
const DIFF = {
  easy:   { aim: 0.32, react: [0.8, 1.3],  view: 520, strafe: 0.45, burst: 0.7, pause: 0.9,  dmg: 0.7, lead: 0,   heal: 50, nade: 0 },
  normal: { aim: 0.17, react: [0.45, 0.8], view: 700, strafe: 0.8,  burst: 1.4, pause: 0.45, dmg: 0.9, lead: 0.5, heal: 65, nade: 0.0015 },
  hard:   { aim: 0.06, react: [0.18, 0.35], view: 880, strafe: 1.0, burst: 99,  pause: 0,    dmg: 1.0, lead: 1,   heal: 80, nade: 0.003 },
};

const r1 = v => Math.round(v * 10) / 10;
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const normAng = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };

// ---------------------------------------------------------------- persistent stats (wins etc.)
let stats = {};
try { stats = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8')); } catch { stats = {}; }
function saveStats() { fs.writeFile(STATS_FILE, JSON.stringify(stats, null, 1), () => {}); }

// ---------------------------------------------------------------- lobby / connections
const humans = new Map(); // token -> { token, pid, name, look, ws }
let nextId = 1;
const lobby = { hostToken: null, settings: { size: 50, teams: false, diff: 'normal', biome: 'random' } };
let G = null; // current match

function sendTo(h, obj) { if (h.ws && h.ws.readyState === 1) h.ws.send(JSON.stringify(obj)); }
function broadcast(obj) { const s = JSON.stringify(obj); for (const h of humans.values()) if (h.ws && h.ws.readyState === 1) h.ws.send(s); }
function connected() { return [...humans.values()].filter(h => h.ws); }

function lobbyMsg() {
  const host = humans.get(lobby.hostToken);
  return {
    t: 'lobby', phase: G ? 'playing' : 'lobby', host: host ? host.pid : null, settings: lobby.settings,
    players: connected().map(h => {
      const st = stats[h.token] || {};
      return { id: h.pid, name: h.name, look: h.look, wins: st.wins || 0, games: st.games || 0, kills: st.kills || 0 };
    }),
  };
}
function broadcastLobby() { broadcast(lobbyMsg()); }

function ensureHost() {
  const h = humans.get(lobby.hostToken);
  if (h && h.ws) return;
  const c = connected()[0];
  lobby.hostToken = c ? c.token : null;
}

function cleanName(n) {
  return String(n || '').replace(/[^\p{L}\p{N} _\-.!?']/gu, '').trim().slice(0, 12) || 'Player';
}
function cleanLook(l, fallback) {
  l = l || {};
  const c = S.OUTFITS.includes(l.c) ? l.c : fallback;
  const hat = S.clamp(l.hat | 0, 0, S.HATS.length - 1), bag = S.clamp(l.bag | 0, 0, S.BAGS.length - 1);
  return { c, hat, bag };
}

// Snapshots compress ~7x (55 -> 8 KB/s per player), which matters on weak Wi-Fi, mobile data and tunnels.
// Fast compression level; the context carries over between messages, which is where most of the win is.
const wss = new WebSocketServer({
  server, maxPayload: 4096,
  perMessageDeflate: { zlibDeflateOptions: { level: 1, memLevel: 8 }, threshold: 200, serverNoContextTakeover: false, clientNoContextTakeover: true, concurrencyLimit: 16 },
});
wss.on('connection', ws => {
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'hello') return onHello(ws, m);
    const h = ws.h;
    if (!h) return;
    const p = G && G.players.get(h.pid);
    switch (m.t) {
      case 'i':
        if (!p || !p.alive) return;
        p.inputs.push({
          seq: m.s | 0,
          mx: S.clamp(Number(m.x) || 0, -1, 1), my: S.clamp(Number(m.y) || 0, -1, 1),
          ang: Number.isFinite(m.a) ? m.a : 0, fire: !!m.f,
        });
        if (p.inputs.length > 20) p.inputs.splice(0, p.inputs.length - 20);
        break;
      case 'a':
        if (p) doAction(p, String(m.a), m.v);
        break;
      case 'ping':
        if (p && p.alive && Number.isFinite(m.x) && Number.isFinite(m.y)) G.pings.push([p.id, S.clamp(m.x | 0, 0, S.WORLD), S.clamp(m.y | 0, 0, S.WORLD)]);
        break;
      case 'chat':
        if (p && (m.i | 0) >= 0 && (m.i | 0) < S.CHAT.length) G.chats.push([p.id, m.i | 0]);
        break;
      case 'look':
        h.look = cleanLook(m.look, h.look.c);
        if (!G) broadcastLobby();
        break;
      case 'set':
        if (h.token !== lobby.hostToken || G) return;
        if (m.size !== undefined) lobby.settings.size = S.clamp(m.size | 0, 1, S.MAX_PLAYERS);
        if (m.teams !== undefined) lobby.settings.teams = !!m.teams;
        if (typeof m.diff === 'string' && DIFF[m.diff]) lobby.settings.diff = m.diff;
        if (typeof m.biome === 'string' && (m.biome === 'random' || S.BIOMES[m.biome])) lobby.settings.biome = m.biome;
        broadcastLobby();
        break;
      case 'spec':
        h.spec = m.id | 0;
        break;
      case 'start':
        if (h.token !== lobby.hostToken || G) return;
        startMatch();
        break;
    }
  });
  ws.on('close', () => {
    const h = ws.h;
    if (!h || h.ws !== ws) return;
    h.ws = null;
    const p = G && G.players.get(h.pid);
    if (p) { p.inputs.length = 0; p.input = { mx: 0, my: 0, ang: p.input.ang, fire: false }; }
    ensureHost();
    broadcastLobby();
  });
});

function onHello(ws, m) {
  const token = String(m.token || '').slice(0, 64);
  if (!token) return;
  let h = humans.get(token);
  if (!h) {
    const used = new Set(connected().map(x => x.look.c));
    h = { token, pid: nextId++, name: cleanName(m.name), look: null, ws: null };
    h.look = cleanLook(m.look, S.OUTFITS.find(c => !used.has(c)) || S.OUTFITS[0]);
    humans.set(token, h);
  } else if (h.ws && h.ws !== ws) {
    try { h.ws.close(); } catch { /* ignore */ }
  }
  h.ws = ws;
  ws.h = h;
  const inMatch = G && G.players.get(h.pid);
  if (!inMatch) { h.name = cleanName(m.name); if (m.look) h.look = cleanLook(m.look, h.look.c); }
  if (inMatch) { inMatch.inputs.length = 0; inMatch.ack = 0; }
  ensureHost();
  sendTo(h, { t: 'welcome', id: h.pid });
  if (G) sendTo(h, startMsg());
  broadcastLobby();
}

// ---------------------------------------------------------------- match setup
function makePlane() {
  const W = S.WORLD, a = Math.random() * TAU, dx = Math.cos(a), dy = Math.sin(a);
  const off = (Math.random() - 0.5) * W * 0.3, half = W * 0.78;
  const cx = W / 2 - dy * off, cy = W / 2 + dx * off;
  const pl = { sx: cx - dx * half, sy: cy - dy * half, dx, dy, ang: a, len: half * 2, d: 0, spd: S.PLANE_SPD, din: 0, dout: 0, wasIn: false };
  let first = -1, last = -1;
  for (let d = 0; d <= pl.len; d += 20) {
    const x = pl.sx + dx * d, y = pl.sy + dy * d;
    if (x > 250 && y > 250 && x < W - 250 && y < W - 250) { if (first < 0) first = d; last = d; }
  }
  pl.din = first; pl.dout = last;
  return pl;
}
const planePos = () => ({ x: G.plane.sx + G.plane.dx * G.plane.d, y: G.plane.sy + G.plane.dy * G.plane.d });

function startMatch() {
  const seed = (Math.random() * 2 ** 31) | 0;
  const pick = lobby.settings.biome;
  const biome = S.BIOMES[pick] ? pick : S.BIOME_KEYS[(Math.random() * S.BIOME_KEYS.length) | 0];
  const map = S.genMap(seed, biome);
  G = {
    seed, biome, map, teams: lobby.settings.teams, D: DIFF[lobby.settings.diff], diff: lobby.settings.diff,
    players: new Map(), bullets: [], items: new Map(), vehicles: new Map(), grenades: [], smokes: [], airdrops: [],
    dropTimes: [150, 300, 450], pace: 1, nextItem: 1, nextBullet: 1, nextObj: 1, time: 0, tickN: 0, pathBudget: 0,
    shots: [], hits: [], feed: [], itemAdds: [], itemRemoves: [], explosions: [], pings: [], chats: [], ann: [],
    doorsDirty: false, breaks: [], fuses: [], zone: null, over: false, endTimer: 0, startTeams: 0, plane: makePlane(),
    nav: buildNav(map),
  };
  G.zone = initZone();
  genLoot(map);
  spawnVehicles(map);

  const hs = connected();
  const pp = planePos();
  hs.forEach(h => { h.pend = null; addPlayer(h.pid, h.name, h.look, G.teams ? 1 : 1000 + h.pid, false, pp.x, pp.y, h.token); });
  const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
  const nBots = Math.max(0, lobby.settings.size - hs.length);
  for (let i = 0; i < nBots; i++) {
    const id = nextId++;
    const look = { c: BOT_COLORS[i % BOT_COLORS.length], hat: (Math.random() * S.HATS.length) | 0, bag: (Math.random() * 3) | 0 };
    const nm = names[i % names.length] + (i >= names.length ? ' ' + (1 + Math.floor(i / names.length)) : '');
    const p = addPlayer(id, nm, look, 2000 + id, true, pp.x, pp.y, null);
    p.ai.jumpAt = rand(G.plane.din + 150, Math.max(G.plane.din + 200, G.plane.dout - 250));
  }
  G.startTeams = new Set([...G.players.values()].map(p => p.team)).size;
  G.itemAdds.length = 0;
  broadcast(startMsg());
  broadcastLobby();
}

function startMsg() {
  return {
    t: 'start', seed: G.seed, biome: G.biome, teams: G.teams, diff: G.diff,
    roster: [...G.players.values()].map(p => ({ id: p.id, name: p.name, look: p.look, color: p.look.c, team: p.team, bot: p.bot ? 1 : 0 })),
    items: [...G.items.values()].map(itemWire),
    doors: openDoors(),
    br: S.breakState(G.map),
    // the client rebuilds the map from the seed: these counts let it check it got the same one
    mc: [G.map.walls.length, G.map.circles.length, G.map.doors.length, G.map.fences.length, G.map.buildings.length],
  };
}

function addPlayer(id, name, look, team, bot, x, y, token) {
  const p = {
    id, name, look, team, bot, token, x, y, ang: Math.random() * TAU,
    hp: 100, armor: 0, vestLv: 0, helmet: 0, alive: true,
    slots: ['pistol', null], mags: [12, 0], tiers: [0, 0], cur: 0,
    ammo: { light: 24, heavy: 0, shells: 0 }, band: 0, kit: 0, frags: 0, smokes: 0,
    att: { scope: 0, extmag: 0, grip: 0 },
    cd: 0, reload: 0, rlm: 1, heal: 0, hlm: 1, healKind: null,
    downed: false, downedBy: null, revT: 0, revTarget: null,
    air: 1, fallT: 0, veh: null, seat: null,
    kills: 0, place: 0, killedBy: null, bloom: 0, moving: false, vx: 0, vy: 0, lx: x, ly: y,
    inputs: [], input: { mx: 0, my: 0, ang: 0, fire: false }, ack: 0, toasts: [],
    stats: { dmg: 0, pellets: 0, hits: 0, dist: 0, revives: 0, knocks: 0 },
    ai: bot ? { aggr: 0.45 + Math.random() * 0.55, burstT: 0, pauseT: 0, think: 0, react: 0, target: null, aimErr: 0, strafe: 1, strafeT: 0, goal: null, goalT: 0, stuckT: 1, lx: x, ly: y, unstick: 0, ux: 0, uy: 0, jumpAt: 0, land: null } : null,
  };
  G.players.set(id, p);
  return p;
}

function freeSpot(r, outside) {
  for (let k = 0; k < 200; k++) {
    const x = rand(150, S.WORLD - 150), y = rand(150, S.WORLD - 150);
    if (S.isFree(G.map, x, y, r) && !S.waterAt(G.map, x, y) && (!outside || S.buildingAt(G.map, x, y) < 0)) return { x, y };
  }
  return { x: S.WORLD / 2, y: S.WORLD / 2 };
}

// ---------------------------------------------------------------- items
function itemWire(it) { return [it.id, it.kind, it.x | 0, it.y | 0, it.k, it.n, it.t || 0]; }
function addItem(kind, k, x, y, n, t) {
  const it = { id: G.nextItem++, kind, k, x, y, n, t: t || 0 };
  G.items.set(it.id, it);
  G.itemAdds.push(itemWire(it));
  return it;
}
function removeItem(id) { if (G.items.delete(id)) G.itemRemoves.push(id); }

function pickWeighted(table) {
  let sum = 0; for (const k in table) sum += table[k];
  let r = Math.random() * sum;
  for (const k in table) { r -= table[k]; if (r <= 0) return k; }
  return Object.keys(table)[0];
}

// a free, dry spot near (x, y); loot dropped in a river washes up on the nearest bank
function nearSpot(x, y, dist) {
  for (let k = 0; k < 8; k++) {
    const a = Math.random() * TAU, nx = x + Math.cos(a) * dist, ny = y + Math.sin(a) * dist;
    if (S.isFree(G.map, nx, ny, 12) && !S.waterAt(G.map, nx, ny)) return [nx, ny];
  }
  if (S.waterAt(G.map, x, y)) {
    for (let r = 40; r <= 480; r += 40) for (let k = 0; k < 16; k++) {
      const a = (k / 16) * TAU, nx = x + Math.cos(a) * r, ny = y + Math.sin(a) * r;
      if (S.isFree(G.map, nx, ny, 12) && !S.waterAt(G.map, nx, ny)) return [nx, ny];
    }
  }
  return [x, y];
}

function addGun(k, x, y, tier, ammoPacks) {
  addItem('g', k, x, y, S.WEAPONS[k].mag, tier);
  const am = S.WEAPONS[k].ammo;
  for (let i = 0; i < ammoPacks; i++) { const [ax, ay] = nearSpot(x, y, 30); addItem('a', am, ax, ay, AMMO_PACK[am]); }
}

// mil: the military base has better guns and armor
function rollItem(x, y, mil) {
  const kind = pickWeighted(mil ? { g: 38, a: 20, b: 8, m: 7, v: 9, h: 8, x: 6, f: 6, s: 3 } : { g: 32, a: 22, b: 12, m: 6, v: 7, h: 6, x: 6, f: 5, s: 4 });
  const gear = () => +pickWeighted(mil ? { 1: 25, 2: 45, 3: 30 } : { 1: 60, 2: 30, 3: 10 });
  switch (kind) {
    case 'g': addGun(pickWeighted(mil ? { pistol: 6, smg: 22, shotgun: 16, rifle: 36, sniper: 20 } : { pistol: 20, smg: 26, shotgun: 20, rifle: 24, sniper: 10 }), x, y,
      +pickWeighted(mil ? { 0: 15, 1: 35, 2: 32, 3: 18 } : { 0: 50, 1: 30, 2: 15, 3: 5 }), 1); break;
    case 'a': { const k = pickWeighted({ light: 45, heavy: 35, shells: 20 }); addItem('a', k, x, y, AMMO_PACK[k]); break; }
    case 'b': addItem('b', null, x, y, 2); break;
    case 'm': addItem('m', null, x, y, 1); break;
    case 'v': addItem('v', null, x, y, gear()); break;
    case 'h': addItem('h', null, x, y, gear()); break;
    case 'x': addItem('x', pickWeighted({ scope: 1, extmag: 1, grip: 1 }), x, y, 1); break;
    case 'f': addItem('f', null, x, y, 1); break;
    case 's': addItem('s', null, x, y, 1); break;
  }
}

function genLoot(map) {
  // bigger buildings hold more; the base's buildings hold extra
  for (const b of map.buildings) {
    const n = Math.min(9, 2 + Math.round(((b.w - 32) * (b.h - 32)) / 45000) + ((Math.random() * 2) | 0)) + (b.mil ? 2 : 0);
    for (let i = 0; i < n; i++) {
      for (let t = 0; t < 20; t++) {
        const x = rand(b.x + 40, b.x + b.w - 40), y = rand(b.y + 40, b.y + b.h - 40);
        if (S.isFree(map, x, y, 22)) { rollItem(x, y, b.mil); break; }
      }
    }
  }
  for (let i = 0; i < 170; i++) {
    for (let t = 0; t < 20; t++) {
      const x = rand(120, map.W - 120), y = rand(120, map.W - 120);
      if (S.isFree(map, x, y, 26) && !S.waterAt(map, x, y)) { rollItem(x, y); break; }
    }
  }
  const B = map.base;
  if (B) for (let i = 0; i < 22; i++) {
    for (let t = 0; t < 20; t++) {
      const x = rand(B.x + 60, B.x + B.w - 60), y = rand(B.y + 60, B.y + B.h - 60);
      if (S.isFree(map, x, y, 26) && S.buildingAt(map, x, y) < 0) { rollItem(x, y, true); break; }
    }
  }
}

function openCrate(it) {
  removeItem(it.id);
  const gun = pickWeighted({ rifle: 40, sniper: 30, smg: 15, shotgun: 15 });
  const spots = [];
  for (let i = 0; i < 8; i++) spots.push(nearSpot(it.x, it.y, 40 + (i % 2) * 18));
  addGun(gun, spots[0][0], spots[0][1], 3, 2);
  addItem('v', null, spots[1][0], spots[1][1], 3);
  addItem('h', null, spots[2][0], spots[2][1], 3);
  addItem('m', null, spots[3][0], spots[3][1], 1);
  addItem('m', null, spots[4][0], spots[4][1], 1);
  addItem('x', pickWeighted({ scope: 1, extmag: 1, grip: 1 }), spots[5][0], spots[5][1], 1);
  addItem('f', null, spots[6][0], spots[6][1], 2);
  addItem('s', null, spots[7][0], spots[7][1], 1);
}

function toast(p, msg) { if (!p.bot) p.toasts.push(msg); }

function autoPickup(p) {
  for (const it of G.items.values()) {
    const dx = it.x - p.x, dy = it.y - p.y;
    if (dx * dx + dy * dy > (it.kind === 'c' ? 50 : 36) ** 2) continue;
    switch (it.kind) {
      case 'a': {
        const room = S.AMMO_CAP[it.k] - p.ammo[it.k];
        if (room <= 0) continue;
        const n = Math.min(room, it.n);
        p.ammo[it.k] += n;
        toast(p, `+${n} ${S.AMMO_NAMES[it.k]} ammo`);
        removeItem(it.id);
        if (it.n - n > 0) addItem('a', it.k, it.x, it.y, it.n - n);
        break;
      }
      case 'b': {
        if (p.band >= 10) continue;
        const n = Math.min(10 - p.band, it.n);
        p.band += n;
        toast(p, `+${n} Bandage${n > 1 ? 's' : ''}`);
        removeItem(it.id);
        if (it.n - n > 0) addItem('b', null, it.x, it.y, it.n - n);
        break;
      }
      case 'm':
        if (p.kit >= 3) continue;
        p.kit++; toast(p, '+1 Medkit'); removeItem(it.id);
        break;
      case 'f': case 's': {
        const key = it.kind === 'f' ? 'frags' : 'smokes', cap = 3;
        if (p[key] >= cap) continue;
        const n = Math.min(cap - p[key], it.n);
        p[key] += n; toast(p, `+${n} ${it.kind === 'f' ? 'Grenade' : 'Smoke'}${n > 1 ? 's' : ''}`);
        removeItem(it.id);
        if (it.n - n > 0) addItem(it.kind, null, it.x, it.y, it.n - n);
        break;
      }
      case 'v':
        if (it.n < p.vestLv || (it.n === p.vestLv && p.armor >= S.VEST_HP[it.n] * 0.6)) continue;
        p.vestLv = it.n; p.armor = S.VEST_HP[it.n];
        toast(p, `Level ${it.n} vest`); removeItem(it.id);
        break;
      case 'h':
        if (it.n <= p.helmet) continue;
        p.helmet = it.n; toast(p, `Level ${it.n} helmet`); removeItem(it.id);
        break;
      case 'x':
        if (p.att[it.k]) continue;
        p.att[it.k] = 1; toast(p, `${S.ATTACH[it.k].name} attached`); removeItem(it.id);
        break;
      case 'c':
        openCrate(it); toast(p, 'Airdrop opened!');
        break;
      case 'g': {
        if (p.slots.includes(it.k)) {
          // same gun but better rarity: upgrade in place
          const i = p.slots.indexOf(it.k);
          if (it.t > p.tiers[i]) { removeItem(it.id); addItem('g', it.k, p.x, p.y, p.mags[i], p.tiers[i]); p.tiers[i] = it.t; toast(p, `${S.TIERS[it.t].name} ${S.WEAPONS[it.k].name}`); }
          continue;
        }
        const empty = p.slots.indexOf(null);
        if (empty >= 0) {
          p.slots[empty] = it.k; p.mags[empty] = it.n; p.tiers[empty] = it.t || 0;
          if (!p.slots[p.cur]) p.cur = empty;
          toast(p, `Picked up ${S.TIERS[it.t || 0].name} ${S.WEAPONS[it.k].name}`);
          removeItem(it.id);
        } else if (p.bot) {
          const score = (k, t) => BOT_RANK[k] + t * 0.6;
          const worst = score(p.slots[0], p.tiers[0]) <= score(p.slots[1], p.tiers[1]) ? 0 : 1;
          if (score(it.k, it.t) > score(p.slots[worst], p.tiers[worst])) {
            removeItem(it.id);
            addItem('g', p.slots[worst], p.x, p.y, p.mags[worst], p.tiers[worst]);
            p.slots[worst] = it.k; p.mags[worst] = it.n; p.tiers[worst] = it.t || 0; p.cur = worst; p.reload = 0;
          }
        }
        break;
      }
    }
  }
}

function manualPickup(p) {
  let best = null, bd = 70 * 70;
  for (const it of G.items.values()) {
    if (it.kind !== 'g') continue;
    const d = (it.x - p.x) ** 2 + (it.y - p.y) ** 2;
    if (d < bd) { bd = d; best = it; }
  }
  if (!best) return;
  const empty = p.slots.indexOf(null);
  const slot = empty >= 0 ? empty : p.cur;
  removeItem(best.id);
  if (p.slots[slot]) addItem('g', p.slots[slot], p.x - Math.cos(p.input.ang) * 22, p.y - Math.sin(p.input.ang) * 22, p.mags[slot], p.tiers[slot]);
  p.slots[slot] = best.k; p.mags[slot] = best.n; p.tiers[slot] = best.t || 0; p.cur = slot; p.reload = 0;
  toast(p, `Picked up ${S.TIERS[best.t || 0].name} ${S.WEAPONS[best.k].name}`);
}

// ---------------------------------------------------------------- doors
function openDoors() { const o = []; G.map.doors.forEach((d, i) => { if (d.open) o.push(i); }); return o; }
function toggleDoor(i) { const d = G.map.doors[i]; if (!d || d.broken) return; d.open = !d.open; G.doorsDirty = true; }

// ---------------------------------------------------------------- destructibles
function breakObj(type, i) {
  if (!S.applyBreak(G.map, type, i)) return false;
  G.breaks.push([type, i]);
  if (type === 'd') G.doorsDirty = true;
  if (type === 'l' || type === 'f') { const o = type === 'l' ? G.map.walls[i] : G.map.fences[i]; navRefresh(o.x, o.y, o.x + o.w, o.y + o.h); }
  if (type === 'l') {
    // doors and windows set into a blown-out wall come down with it
    const a = G.map.walls[i], touch = r => r.x <= a.x + a.w + 2 && r.x + r.w >= a.x - 2 && r.y <= a.y + a.h + 2 && r.y + r.h >= a.y - 2;
    G.map.doors.forEach((d, k) => { if (!d.broken && touch(d)) breakObj('d', k); });
    G.map.windows.forEach((w, k) => { if (!w.broken && touch(w)) breakObj('w', k); });
  }
  return true;
}
function damageDoor(i, amt) {
  const d = G.map.doors[i];
  if (!d || d.broken) return;
  d.hp = (d.hp == null ? S.DOOR_HP : d.hp) - amt;
  if (d.hp <= 0) breakObj('d', i);
}
function damageWall(i, amt) {
  const w = G.map.walls[i];
  if (!w || !w.wood || w.gone) return;
  w.hp = (w.hp == null ? S.WOOD_HP : w.hp) - amt;
  if (w.hp <= 0) breakObj('l', i);
}
// barrels burn for a moment after they're set off, so chain reactions ripple outward
function damageBarrel(i, amt, src) {
  const b = G.map.barrels[i];
  if (!b || b.gone) return;
  b.hp = (b.hp == null ? S.BARREL_HP : b.hp) - amt;
  if (src) b.by = src.id;
  if (b.hp <= 0 && b.fuse == null) { b.fuse = 0.15; G.fuses.push(i); }
}
function updateBarrels() {
  for (let k = G.fuses.length - 1; k >= 0; k--) {
    const i = G.fuses[k], b = G.map.barrels[i];
    b.fuse -= DT;
    if (b.fuse > 0) continue;
    G.fuses.splice(k, 1);
    if (!breakObj('b', i)) continue;
    G.explosions.push([r1(b.x), r1(b.y), 1]);
    blast(b.x, b.y, 160, 90, (b.by && G.players.get(b.by)) || null, 'barrel');
  }
}
const rectDist = (w, x, y) => Math.hypot(x - S.clamp(x, w.x, w.x + w.w), y - S.clamp(y, w.y, w.y + w.h));

// ---------------------------------------------------------------- vehicles
// buggies park along the roads (a few out in the wild), spread over the map
function spawnVehicles(map) {
  const roads = map.roads.filter(r => !r.street), spots = [];
  for (let i = 0; i < VEHICLES; i++) {
    for (let k = 0; k < 80; k++) {
      let x, y, ang;
      if (roads.length && k < 60 && i < VEHICLES - 3) {
        const rd = roads[(Math.random() * roads.length) | 0], j = (Math.random() * (rd.pts.length - 1)) | 0, a = rd.pts[j], b = rd.pts[j + 1], t = Math.random();
        ang = Math.atan2(b[1] - a[1], b[0] - a[0]) + (Math.random() < 0.5 ? Math.PI : 0);
        const off = (Math.random() < 0.5 ? -1 : 1) * rd.w * 0.22;
        x = a[0] + (b[0] - a[0]) * t - Math.sin(ang) * off; y = a[1] + (b[1] - a[1]) * t + Math.cos(ang) * off;
      } else { const s = freeSpot(S.VEH.r + 20, true); x = s.x; y = s.y; ang = Math.random() * TAU; }
      if (!S.isFree(map, x, y, S.VEH.r + 8) || S.waterAt(map, x, y) || S.onBridge(map, x, y) || spots.some(s => Math.hypot(s.x - x, s.y - y) < (k < 40 ? 1100 : 500))) continue;
      spots.push({ x, y });
      const v = { id: G.nextObj++, x, y, ang, spd: 0, hp: 300, driver: null, pass: null, hitCd: new Map() };
      G.vehicles.set(v.id, v);
      break;
    }
  }
}
function seatPos(v, seat) {
  const lx = -2, ly = seat === 'driver' ? -10 : 10, c = Math.cos(v.ang), s = Math.sin(v.ang);
  return { x: v.x + c * lx - s * ly, y: v.y + s * lx + c * ly };
}
function enterVehicle(p) {
  if (p.veh || p.downed || p.air) return;
  let best = null, bd = 85;
  for (const v of G.vehicles.values()) {
    const d = Math.hypot(v.x - p.x, v.y - p.y);
    if (d < bd && (!v.driver || !v.pass)) { bd = d; best = v; }
  }
  if (!best) return;
  p.seat = best.driver ? 'pass' : 'driver';
  best[p.seat === 'driver' ? 'driver' : 'pass'] = p.id;
  p.veh = best.id; p.heal = 0; p.revT = 0;
}
function exitVehicle(p) {
  const v = G.vehicles.get(p.veh);
  p.veh = null;
  const seat = p.seat; p.seat = null;
  if (!v) return;
  if (v.driver === p.id) v.driver = null;
  if (v.pass === p.id) v.pass = null;
  const side = seat === 'driver' ? -1 : 1;
  for (const k of [side, -side, 0]) {
    const a = v.ang + (k === 0 ? Math.PI : (k * Math.PI) / 2), d = k === 0 ? 55 : 50;
    const x = v.x + Math.cos(a) * d, y = v.y + Math.sin(a) * d;
    if (S.isFree(G.map, x, y, S.PLAYER_R)) { p.x = x; p.y = y; return; }
  }
  S.resolve(G.map, p, S.PLAYER_R);
}
function damageVehicle(v, amt, src) {
  if (G.over) return;
  v.hp -= amt;
  if (v.hp <= 0) explodeVehicle(v, src);
}
function explodeVehicle(v, src) {
  G.vehicles.delete(v.id);
  for (const id of [v.driver, v.pass]) {
    const p = id && G.players.get(id);
    if (p) { p.veh = null; p.seat = null; S.resolve(G.map, p, S.PLAYER_R); }
  }
  G.explosions.push([r1(v.x), r1(v.y), 1]);
  blast(v.x, v.y, 150, 75, src, 'vehicle');
}
function updateVehicles() {
  for (const v of G.vehicles.values()) {
    const d = v.driver && G.players.get(v.driver);
    if (d && (!d.alive || d.downed || d.veh !== v.id)) { v.driver = null; }
    const pa = v.pass && G.players.get(v.pass);
    if (pa && (!pa.alive || pa.downed || pa.veh !== v.id)) { v.pass = null; }
    const drv = v.driver && G.players.get(v.driver);
    let mx = 0, my = 0;
    if (drv) { mx = drv.input.mx; my = drv.input.my; }
    const m = Math.min(1, Math.hypot(mx, my));
    if (m > 0.15) {
      const da = normAng(Math.atan2(my, mx) - v.ang);
      v.ang += S.clamp(da, -S.VEH.turn * DT, S.VEH.turn * DT);
      v.spd += S.VEH.accel * m * Math.max(0.15, Math.cos(da)) * DT;
    } else v.spd *= Math.exp(-1.6 * DT);
    v.spd = S.clamp(v.spd * Math.exp(-0.25 * DT), 0, S.VEH.max);
    if (v.spd < 1) v.spd = 0;
    const ox = v.x, oy = v.y;
    v.x += Math.cos(v.ang) * v.spd * DT; v.y += Math.sin(v.ang) * v.spd * DT;
    // smash through wooden fences
    if (v.spd > 140) {
      for (const i of S.query(G.map, 'f', v.x - 40, v.y - 40, v.x + 40, v.y + 40)) {
        const f = G.map.fences[i];
        if (!f.gone && f.k === 'picket' && rectDist(f, v.x, v.y) < S.VEH.r + 4) { breakObj('f', i); v.spd *= 0.85; }
      }
    }
    S.resolve(G.map, v, S.VEH.r);
    // buggies can't swim: deep water stops them dead, fords slow them down
    const wv = S.waterAt(G.map, v.x, v.y);
    if (wv === 2) { v.x = ox; v.y = oy; if (v.spd > 320) damageVehicle(v, 12, null); v.spd = 0; }
    else if (wv === 1 && v.spd > 220) v.spd = 220;
    if (!G.vehicles.has(v.id)) continue;
    const moved = Math.hypot(v.x - ox, v.y - oy), expect = v.spd * DT;
    if (expect > 2 && moved < expect * 0.6) {
      if (v.spd > 330) damageVehicle(v, 18, null);
      v.spd *= 0.35;
    }
    if (!G.vehicles.has(v.id)) continue;
    // run people over
    for (const [id, t] of v.hitCd) { if (t - DT <= 0) v.hitCd.delete(id); else v.hitCd.set(id, t - DT); }
    if (v.spd > 170) {
      for (const q of G.players.values()) {
        if (!q.alive || q.air || q.veh || v.hitCd.has(q.id)) continue;
        const dx = q.x - v.x, dy = q.y - v.y, dd = Math.hypot(dx, dy) || 1;
        if (dd > S.VEH.r + S.PLAYER_R) continue;
        v.hitCd.set(q.id, 0.7);
        q.x = v.x + (dx / dd) * (S.VEH.r + S.PLAYER_R + 4); q.y = v.y + (dy / dd) * (S.VEH.r + S.PLAYER_R + 4);
        S.resolve(G.map, q, S.PLAYER_R);
        if (drv && q.team === drv.team) continue;
        damage(q, 20 + v.spd * 0.11, drv || null, 'vehicle');
        v.spd *= 0.75;
      }
    }
    for (const id of [v.driver, v.pass]) {
      const p = id && G.players.get(id);
      if (p) { const s = seatPos(v, p.seat); p.x = s.x; p.y = s.y; }
    }
  }
}

// ---------------------------------------------------------------- grenades
function throwNade(p, kind) {
  const key = kind === 'smoke' ? 'smokes' : 'frags';
  if (p[key] <= 0 || p.downed || p.air || p.seat === 'driver' || (!p.veh && S.waterAt(G.map, p.x, p.y) === 2)) return;
  p[key]--;
  const a = p.input.ang, c = Math.cos(a), s = Math.sin(a);
  G.grenades.push({ id: G.nextObj++, k: kind === 'smoke' ? 's' : 'f', x: p.x + c * 20, y: p.y + s * 20, vx: c * 760, vy: s * 760, fuse: kind === 'smoke' ? 1.6 : 2.2, owner: p.id });
  p.heal = 0;
}
function updateGrenades() {
  for (let i = G.grenades.length - 1; i >= 0; i--) {
    const g = G.grenades[i];
    g.fuse -= DT;
    const f = Math.exp(-2.2 * DT); g.vx *= f; g.vy *= f;
    const nx = g.x + g.vx * DT;
    if (!S.isFree(G.map, nx, g.y, 5)) g.vx *= -0.5; else g.x = nx;
    const ny = g.y + g.vy * DT;
    if (!S.isFree(G.map, g.x, ny, 5)) g.vy *= -0.5; else g.y = ny;
    if (g.fuse > 0) continue;
    G.grenades.splice(i, 1);
    if (g.k === 'f') {
      G.explosions.push([r1(g.x), r1(g.y), 0]);
      blast(g.x, g.y, 175, 100, G.players.get(g.owner) || null, 'frag');
    } else {
      G.smokes.push({ x: g.x, y: g.y, r: 0, life: 15 });
    }
  }
  for (let i = G.smokes.length - 1; i >= 0; i--) {
    const s = G.smokes[i];
    s.life -= DT;
    s.r = Math.min(150, s.r + 120 * DT);
    if (s.life < 2) s.r = 150 * (s.life / 2);
    if (s.life <= 0) G.smokes.splice(i, 1);
  }
}
function blast(x, y, R, max, owner, wkey) {
  for (const q of G.players.values()) {
    if (!q.alive || q.air) continue;
    const dx = q.x - x, dy = q.y - y, d = Math.hypot(dx, dy);
    if (d > R) continue;
    if (owner && q !== owner && q.team === owner.team) continue;
    if (d > 1 && S.rayObstacles(G.map, x, y, dx / d, dy / d, d) < d - 2) continue;
    damage(q, max * (1 - d / R), owner, wkey);
  }
  for (const v of [...G.vehicles.values()]) {
    const d = Math.hypot(v.x - x, v.y - y);
    if (d < R + S.VEH.r && G.vehicles.has(v.id)) damageVehicle(v, max * 1.5 * (1 - d / (R + S.VEH.r)), owner);
  }
  // the world: barrels catch, doors and wooden walls splinter, glass shatters
  const map = G.map, x0 = x - R, y0 = y - R, x1 = x + R, y1 = y + R;
  for (const i of S.query(map, 'b', x0, y0, x1, y1)) {
    const b = map.barrels[i];
    if (b.gone) continue;
    const d = Math.max(0, Math.hypot(b.x - x, b.y - y) - b.r);
    if (d < R) damageBarrel(i, max * 1.5 * (1 - d / R), owner);
  }
  for (const i of S.query(map, 'd', x0, y0, x1, y1)) {
    const dr = map.doors[i];
    if (dr.broken) continue;
    const d = rectDist(dr, x, y);
    if (d < R) damageDoor(i, max * 2 * (1 - d / R));
  }
  for (const i of S.query(map, 'wi', x0, y0, x1, y1)) { const w = map.windows[i]; if (!w.broken && rectDist(w, x, y) < R * 0.8) breakObj('w', i); }
  for (const i of S.query(map, 'w', x0, y0, x1, y1)) {
    const w = map.walls[i];
    if (!w.wood || w.gone) continue;
    const d = rectDist(w, x, y);
    if (d < R) damageWall(i, max * 2.2 * (1 - d / R));
  }
  for (const i of S.query(map, 'f', x0, y0, x1, y1)) { const f = map.fences[i]; if (!f.gone && f.k === 'picket' && rectDist(f, x, y) < R * 0.6) breakObj('f', i); }
}
function smokeBlocks(ax, ay, bx, by) {
  for (const s of G.smokes) {
    const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1;
    const t = S.clamp(((s.x - ax) * vx + (s.y - ay) * vy) / l2, 0, 1);
    if (Math.hypot(ax + vx * t - s.x, ay + vy * t - s.y) < s.r * 0.75) return true;
  }
  return false;
}

// ---------------------------------------------------------------- actions / combat
function doAction(p, a, v) {
  if (!p.alive) return;
  if (a === 'jump') { if (p.air === 1) jump(p); return; }
  if (p.air) return;
  const w = p.slots[p.cur] ? S.WEAPONS[p.slots[p.cur]] : null;
  if (p.downed) return;
  switch (a) {
    case 'reload':
      if (w && p.reload <= 0 && p.mags[p.cur] < S.magSize(p.slots[p.cur], p.att) && p.ammo[w.ammo] > 0) { p.reload = p.rlm = w.reload; p.heal = 0; }
      break;
    case 'swap': setSlot(p, 1 - p.cur); break;
    case 'slot': setSlot(p, v === 1 ? 1 : 0); break;
    case 'heal': {
      if (p.heal > 0) break;
      if (p.hp >= 100) { toast(p, 'Already at full health'); break; }
      let kind = null;
      if (p.kit > 0 && (p.hp <= 60 || p.band === 0)) kind = 'm';
      else if (p.band > 0) kind = 'b';
      if (!kind) { toast(p, 'No healing items'); break; }
      p.healKind = kind; p.heal = p.hlm = kind === 'm' ? 3.5 : 1.5; p.reload = 0; p.healFire = !!p.input.fire;
      break;
    }
    case 'pickup': if (!p.veh) manualPickup(p); break;
    case 'revive': startRevive(p); break;
    case 'enter': enterVehicle(p); break;
    case 'exit': if (p.veh) exitVehicle(p); break;
    case 'door': if (!p.veh) { const i = S.nearestDoor(G.map, p.x, p.y, 75); if (i >= 0) toggleDoor(i); } break;
    case 'throw': throwNade(p, v === 'smoke' ? 'smoke' : 'frag'); break;
  }
}

function jump(p) {
  p.air = 2; p.fallT = FALL_TIME;
  if (p.ai) { p.ai.calmUntil = G.time + FALL_TIME + rand(25, 45); p.ai.land = botLanding(p); }
  p.x = S.clamp(p.x, 120, S.WORLD - 120); p.y = S.clamp(p.y, 120, S.WORLD - 120);
}

function setSlot(p, i) {
  if (i === p.cur || !p.slots[i]) return;
  p.cur = i; p.reload = 0; p.cd = Math.max(p.cd, 0.25);
}

function startRevive(p) {
  if (p.veh || p.revT > 0) return;
  let best = null, bd = 75;
  for (const q of G.players.values()) {
    if (q === p || !q.alive || !q.downed || q.team !== p.team) continue;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { bd = d; best = q; }
  }
  if (!best) return;
  p.revT = REVIVE_TIME; p.revTarget = best.id; p.heal = 0; p.reload = 0;
}

function shoot(p, w, key) {
  const tier = p.tiers[p.cur] || 0;
  const spr = (w.spread + (p.moving ? w.move * (p.att.grip ? 0.6 : 1) : 0) + p.bloom) * (p.att.scope ? 0.85 : 1);
  p.bloom = Math.min(w.bloomMax, p.bloom + w.bloom * (p.att.grip ? 0.7 : 1));
  p.stats.pellets += w.pellets;
  for (let i = 0; i < w.pellets; i++) {
    const a = p.input.ang + (Math.random() - 0.5) * 2 * spr;
    const b = { id: G.nextBullet++, x: p.x, y: p.y, dx: Math.cos(a), dy: Math.sin(a), spd: w.spd, left: w.range, dmg: Math.round(w.dmg * S.TIERS[tier].dmg), owner: p.id, team: p.team, veh: p.veh, w: key };
    G.bullets.push(b);
    G.shots.push([b.id, r1(b.x), r1(b.y), Math.round(a * 1000) / 1000, w.spd, w.range, key, p.id, i === 0 ? 1 : 0]);
  }
}

function teamStanding(team, except) {
  for (const q of G.players.values()) if (q !== except && q.team === team && q.alive && !q.downed) return true;
  return false;
}

function damage(p, amt, src, wkey) {
  if (!p.alive || p.air || G.over) return 0;
  if (src && src.bot && src !== p) amt *= G.D.dmg;
  // bot-on-bot fights hit softer, so the bots don't wipe each other out in the first minutes
  // (pacing for a ~12 minute match); bots hit you just as hard as ever
  if (src && src.bot && p.bot && src !== p) amt *= (G.zone.phase >= 4 ? 0.6 : 0.36) * G.pace;
  if (!p.downed) {
    amt *= 1 - S.HELM_RED[p.helmet];
    if (p.armor > 0) { const ab = Math.min(p.armor, amt * S.VEST_ABS[p.vestLv || 1]); p.armor -= ab; amt -= ab; }
  }
  p.hp -= amt;
  if (src && src !== p && src.team !== p.team) src.stats.dmg += amt;
  if (p.bot && src && src.alive && src !== p) {
    const ai = p.ai, weak = !p.slots.some(k => k && k !== 'pistol') || G.time < (ai.calmUntil || 0);
    // caught off guard while still looting: cautious bots break away instead of trading shots
    const hurt = p.hp < 45 && (p.kit > 0 || p.band > 0) && ai.aggr < 0.9 && !(ai.flee && G.time < ai.flee.until + 6);
    if (!p.downed && G.zone.phase < 4 && ((weak && ai.aggr < 0.72 && p.hp > 35) || hurt)) {
      const a = Math.atan2(p.y - src.y, p.x - src.x) + rand(-0.6, 0.6);
      ai.flee = { x: S.clamp(p.x + Math.cos(a) * 650, 100, S.WORLD - 100), y: S.clamp(p.y + Math.sin(a) * 650, 100, S.WORLD - 100), until: G.time + 4 };
      ai.goal = ai.flee; ai.goalT = 4; ai.target = null;
    } else { ai.target = src; ai.react = Math.min(ai.react, 0.25); ai.flee = null; }
  }
  if (p.hp <= 0) {
    if (p.downed) kill(p, src || G.players.get(p.downedBy) || null, wkey);
    else if (G.teams && teamStanding(p.team, p)) knock(p, src, wkey);
    else kill(p, src, wkey);
  }
  return amt;
}

function knock(p, src, wkey) {
  p.downed = true; p.hp = 100;
  const real = src && src !== p ? src : null;
  p.downedBy = real ? real.id : null;
  if (real) real.stats.knocks++;
  p.heal = 0; p.reload = 0; p.revT = 0;
  if (p.veh) exitVehicle(p);
  G.feed.push([real ? real.name : null, p.name, 'down', real ? real.id : 0, p.id]);
}

function aliveCount() { let n = 0; for (const p of G.players.values()) if (p.alive) n++; return n; }

function kill(p, killer, wkey) {
  if (!p.alive || G.over) return;
  if (p.veh) exitVehicle(p);
  p.alive = false; p.hp = 0; p.heal = 0; p.reload = 0; p.revT = 0; p.downed = false;
  p.place = aliveCount() + 1;
  const real = killer && killer !== p ? killer : null;
  p.killedBy = real ? real.id : null;
  if (real) { real.kills++; if (real.ai) { real.ai.calmUntil = G.time + 8; real.ai.target = null; } }
  G.feed.push([real ? real.name : null, p.name, real ? wkey : wkey === 'bleed' ? 'bleed' : 'zone', real ? real.id : 0, p.id]);
  const drops = [];
  for (let i = 0; i < 2; i++) if (p.slots[i]) drops.push(['g', p.slots[i], p.mags[i], p.tiers[i]]);
  for (const k of ['light', 'heavy', 'shells']) if (p.ammo[k] > 0) drops.push(['a', k, p.ammo[k]]);
  if (p.band) drops.push(['b', null, p.band]);
  if (p.kit) drops.push(['m', null, p.kit]);
  if (p.frags) drops.push(['f', null, p.frags]);
  if (p.smokes) drops.push(['s', null, p.smokes]);
  if (p.vestLv && p.armor >= 10) drops.push(['v', null, p.vestLv]);
  if (p.helmet) drops.push(['h', null, p.helmet]);
  for (const k in p.att) if (p.att[k]) drops.push(['x', k, 1]);
  // dying in a river: the loot washes up on the nearest bank
  let cx = p.x, cy = p.y;
  if (S.waterAt(G.map, cx, cy)) [cx, cy] = nearSpot(cx, cy, 0);
  drops.forEach((d, i) => {
    const a = (i / drops.length) * TAU, rr = 30 + (i % 2) * 16;
    let x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    if (!S.isFree(G.map, x, y, 12) || S.waterAt(G.map, x, y)) { x = cx; y = cy; }
    addItem(d[0], d[1], x, y, d[2], d[3]);
  });
  // a team with nobody left standing is eliminated: finish off its knocked-down members
  if (G.teams && !teamStanding(p.team, null)) {
    for (const q of G.players.values()) if (q.alive && q.team === p.team && q.downed) kill(q, G.players.get(q.downedBy) || null, 'bleed');
  }
}

function updateBullets() {
  const map = G.map;
  for (let i = G.bullets.length - 1; i >= 0; i--) {
    const b = G.bullets[i];
    const step = Math.min(b.spd * DT, b.left);
    const tw = S.rayObstacles(map, b.x, b.y, b.dx, b.dy, step);
    const obj = S.rayHit;
    let hitP = null, hitV = null, tp = tw;
    for (const q of G.players.values()) {
      if (!q.alive || q.air || q.team === b.team || q.veh) continue;
      const t = S.rayCircle(b.x, b.y, b.dx, b.dy, step, q.x, q.y, S.PLAYER_R + 2);
      if (t < tp) { tp = t; hitP = q; }
    }
    for (const v of G.vehicles.values()) {
      if (v.id === b.veh) continue;
      const t = S.rayCircle(b.x, b.y, b.dx, b.dy, step, v.x, v.y, S.VEH.r);
      if (t < tp) { tp = t; hitV = v; hitP = null; }
    }
    const hx = r1(b.x + b.dx * tp), hy = r1(b.y + b.dy * tp);
    const shooter = G.players.get(b.owner);
    const reach = Math.min(tp, step);
    const ex = b.x + b.dx * reach, ey = b.y + b.dy * reach;
    for (const wi of S.query(map, 'wi', Math.min(b.x, ex), Math.min(b.y, ey), Math.max(b.x, ex), Math.max(b.y, ey))) {
      const w = map.windows[wi];
      if (!w.broken && S.rayRect(b.x, b.y, b.dx, b.dy, reach, w.x, w.y, w.w, w.h) <= reach) breakObj('w', wi);
    }
    if (hitP) {
      G.hits.push([b.id, hx, hy, 1, b.dmg, b.owner, hitP.id]);
      if (shooter) shooter.stats.hits++;
      damage(hitP, b.dmg, shooter, b.w);
      G.bullets.splice(i, 1);
      continue;
    }
    if (hitV) {
      G.hits.push([b.id, hx, hy, 2, b.dmg, b.owner, 0]);
      for (const id of [hitV.driver, hitV.pass]) {
        const o = id && G.players.get(id);
        if (o && o.team !== b.team) damage(o, b.dmg * 0.3, shooter, b.w);
      }
      damageVehicle(hitV, b.dmg, shooter);
      G.bullets.splice(i, 1);
      continue;
    }
    if (tw <= step) {
      if (obj && obj.k === 'd') {
        damageDoor(obj.i, b.dmg);
        const d = map.doors[obj.i];
        G.hits.push([b.id, hx, hy, 3, d.broken ? 0 : Math.max(1, Math.round((d.hp / S.DOOR_HP) * 100)), b.owner, obj.i]);
      } else if (obj && obj.k === 'b') {
        damageBarrel(obj.i, b.dmg, shooter);
        G.hits.push([b.id, hx, hy, 4, 0, b.owner, obj.i]);
      } else if (obj && obj.k === 'w' && map.walls[obj.i].wood) {
        G.hits.push([b.id, hx, hy, 3, -1, b.owner, -1]);
      } else {
        G.hits.push([b.id, hx, hy, 0, 0, b.owner, 0]);
      }
      G.bullets.splice(i, 1);
      continue;
    }
    b.x += b.dx * step; b.y += b.dy * step; b.left -= step;
    if (b.left <= 0) G.bullets.splice(i, 1);
  }
}

// ---------------------------------------------------------------- zone & airdrops
function initZone() {
  const W = S.WORLD;
  const z = { x: W / 2, y: W / 2, r: W * 0.72, phase: 0, shrinking: false, t: ZONE_PHASES[0].wait, tot: 1, done: false };
  planZone(z);
  return z;
}
function planZone(z) {
  const ph = ZONE_PHASES[z.phase];
  if (!ph) { z.tx = z.x; z.ty = z.y; z.tr = z.r; z.t = 0; z.done = true; return; }
  const tr = z.phase === 0 ? S.WORLD * 0.33 : z.r * ph.frac;
  // the next circle's centre: anywhere that keeps it inside the current one, but not in the middle of a river
  for (let k = 0; k < 16; k++) {
    const off = Math.max(0, z.r - tr) * (z.phase === 0 ? 0.35 : 0.85) * Math.sqrt(Math.random());
    const a = Math.random() * TAU;
    z.tx = S.clamp(z.x + Math.cos(a) * off, 300, S.WORLD - 300);
    z.ty = S.clamp(z.y + Math.sin(a) * off, 300, S.WORLD - 300);
    if (!S.waterAt(G.map, z.tx, z.ty)) break;
  }
  z.tr = tr;
}
function updateZone() {
  const z = G.zone;
  if (!z.done) {
    z.t -= DT;
    if (!z.shrinking) {
      if (z.t <= 0) { z.shrinking = true; z.sx = z.x; z.sy = z.y; z.sr = z.r; z.t = z.tot = ZONE_PHASES[z.phase].shrink; }
    } else {
      const k = 1 - Math.max(0, z.t) / z.tot;
      z.x = lerp(z.sx, z.tx, k); z.y = lerp(z.sy, z.ty, k); z.r = lerp(z.sr, z.tr, k);
      if (z.t <= 0) {
        z.shrinking = false; z.phase++;
        planZone(z);
        if (!z.done) z.t = ZONE_PHASES[z.phase].wait;
      }
    }
  }
  const dps = z.done ? FINAL_DPS : ZONE_PHASES[z.phase].dps;
  for (const p of G.players.values()) {
    if (!p.alive || p.air) continue;
    if (Math.hypot(p.x - z.x, p.y - z.y) > z.r) {
      p.hp -= dps * DT;
      if (p.hp <= 0) { if (p.downed || !(G.teams && teamStanding(p.team, p))) kill(p, null, 'zone'); else knock(p, null, 'zone'); }
    }
  }
}
function updateAirdrops() {
  if (G.dropTimes.length && G.time >= G.dropTimes[0]) {
    G.dropTimes.shift();
    const z = G.zone;
    for (let k = 0; k < 60; k++) {
      const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * z.tr * 0.7;
      const x = z.tx + Math.cos(a) * r, y = z.ty + Math.sin(a) * r;
      if (S.isFree(G.map, x, y, 40) && !S.waterAt(G.map, x, y) && S.buildingAt(G.map, x, y) < 0) { G.airdrops.push({ x, y, t: 12 }); G.ann.push('📦 Airdrop incoming! Check the map'); break; }
    }
  }
  for (let i = G.airdrops.length - 1; i >= 0; i--) {
    const d = G.airdrops[i];
    d.t -= DT;
    if (d.t <= 0) { G.airdrops.splice(i, 1); addItem('c', null, d.x, d.y, 1); G.ann.push('📦 Airdrop landed!'); }
  }
}

// ---------------------------------------------------------------- bot navigation: A* over a 40-unit grid
// Each cell costs 0 (blocked), 1 (open), 2 (shallow water) or 7 (deep water), so bots walk around
// houses and fences, use doors, and prefer bridges and fords to swimming.
const NAV = 40, DI = [1, -1, 0, 0, 1, 1, -1, -1], DJ = [0, 0, 1, -1, 1, -1, 1, -1];
function navCost(map, x, y) {
  if (!S.isFree(map, x, y, 14, true)) return 0;
  const w = S.waterAt(map, x, y);
  return w === 2 ? 7 : w === 1 ? 2 : 1;
}
function buildNav(map) {
  const n = Math.ceil(map.W / NAV), cost = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) cost[j * n + i] = navCost(map, (i + 0.5) * NAV, (j + 0.5) * NAV);
  return { n, cost, g: new Float32Array(n * n), from: new Int32Array(n * n), seen: new Uint32Array(n * n), stamp: 0,
    hk: new Int32Array(1 << 16), hf: new Float32Array(1 << 16) };
}
// something broke (a wooden wall, a fence): the cells around it may be open now
function navRefresh(x0, y0, x1, y1) {
  const N = G && G.nav;
  if (!N) return;
  const n = N.n;
  for (let j = Math.max(0, Math.floor(y0 / NAV) - 1); j <= Math.min(n - 1, Math.floor(y1 / NAV) + 1); j++) {
    for (let i = Math.max(0, Math.floor(x0 / NAV) - 1); i <= Math.min(n - 1, Math.floor(x1 / NAV) + 1); i++) N.cost[j * n + i] = navCost(G.map, (i + 0.5) * NAV, (j + 0.5) * NAV);
  }
}
function navCell(x, y) { const n = G.nav.n; return S.clamp(Math.floor(y / NAV), 0, n - 1) * n + S.clamp(Math.floor(x / NAV), 0, n - 1); }
function nearestOpen(k) {
  const N = G.nav, n = N.n, ci = k % n, cj = (k / n) | 0;
  for (let r = 1; r < 8; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
    const i = ci + di, j = cj + dj;
    if (i >= 0 && j >= 0 && i < n && j < n && N.cost[j * n + i]) return j * n + i;
  }
  return -1;
}
// can a bot walk straight from a to b over open, dry (or shallow) ground?
function navClear(ax, ay, bx, by) {
  const N = G.nav, steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 18);
  for (let s = 1; s <= steps; s++) {
    const t = s / steps, c = N.cost[navCell(ax + (bx - ax) * t, ay + (by - ay) * t)];
    if (!c || c > 2) return false;
  }
  return true;
}
function findPath(sx, sy, tx, ty) {
  const N = G.nav, n = N.n, cost = N.cost;
  let s = navCell(sx, sy), t = navCell(tx, ty);
  if (!cost[s]) s = nearestOpen(s);
  if (!cost[t]) t = nearestOpen(t);
  if (s < 0 || t < 0) return null;
  const stamp = ++N.stamp, g = N.g, from = N.from, seen = N.seen, hk = N.hk, hf = N.hf, cap = hk.length;
  const ti = t % n, tj = (t / n) | 0;
  const h = k => { const dx = Math.abs((k % n) - ti), dy = Math.abs(((k / n) | 0) - tj); return (dx + dy - 0.5858 * Math.min(dx, dy)) * 1.2; };
  let size = 0;
  const push = (k, f) => {
    if (size >= cap) return;
    let i = size++;
    while (i > 0) { const q = (i - 1) >> 1; if (hf[q] <= f) break; hk[i] = hk[q]; hf[i] = hf[q]; i = q; }
    hk[i] = k; hf[i] = f;
  };
  const pop = () => {
    const top = hk[0];
    size--;
    if (size > 0) {
      const k = hk[size], f = hf[size];
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= size) break; if (c + 1 < size && hf[c + 1] < hf[c]) c++; if (hf[c] >= f) break; hk[i] = hk[c]; hf[i] = hf[c]; i = c; }
      hk[i] = k; hf[i] = f;
    }
    return top;
  };
  seen[s] = stamp; g[s] = 0; from[s] = -1; push(s, h(s));
  let best = s, bestH = h(s), exp = 0, found = false;
  while (size > 0) {
    const ft = hf[0], k = pop();
    if (ft > g[k] + h(k) + 1e-3) continue;      // an outdated heap entry
    if (k === t) { found = true; break; }
    if (++exp > 7000) break;
    const hh = h(k);
    if (hh < bestH) { bestH = hh; best = k; }
    const ki = k % n, kj = (k / n) | 0;
    for (let d = 0; d < 8; d++) {
      const di = DI[d], dj = DJ[d], i = ki + di, j = kj + dj;
      if (i < 0 || j < 0 || i >= n || j >= n) continue;
      const nk = j * n + i, c = cost[nk];
      if (!c || (di && dj && (!cost[kj * n + i] || !cost[j * n + ki]))) continue;   // no cutting corners
      const ng = g[k] + (di && dj ? 1.4142 : 1) * c;
      if (seen[nk] === stamp && ng >= g[nk]) continue;
      seen[nk] = stamp; g[nk] = ng; from[nk] = k; push(nk, ng + h(nk));
    }
  }
  const cells = [];
  for (let k = found ? t : best; k >= 0 && cells.length < 3000; k = from[k]) cells.push(k);
  cells.reverse();
  const pts = cells.map(k => [((k % n) + 0.5) * NAV, (((k / n) | 0) + 0.5) * NAV]);
  if (found && navClear(pts[pts.length - 1][0], pts[pts.length - 1][1], tx, ty)) pts.push([tx, ty]);
  // skip the waypoints you can walk straight past
  const out = [];
  let i = 0;
  while (i < pts.length - 1) {
    let j = Math.min(pts.length - 1, i + 30);
    while (j > i + 1 && !navClear(pts[i][0], pts[i][1], pts[j][0], pts[j][1])) j--;
    out.push(pts[j]);
    i = j;
  }
  return out.length ? out : [[tx, ty]];
}
// where a bot leaving the plane heads: usually a building within gliding range
function botLanding(p) {
  const reach = FALL_TIME * S.SPEED * S.moveMul(false, false, true) * 0.8, W = S.WORLD;
  // candidates: buildings in gliding range plus a few open spots; crowded ones (near where
  // other bots are already heading) are much less likely, so the lobby spreads over the map
  const claims = G.landClaims || (G.landClaims = []);
  const cand = [];
  for (const b of G.map.buildings) {
    const bx = b.x + b.w / 2, by = b.y + b.h / 2;
    if (Math.hypot(bx - p.x, by - p.y) < reach) cand.push({ x: bx + rand(-b.w / 4, b.w / 4), y: by + rand(-b.h / 4, b.h / 4), w: b.mil ? 1.3 : 1 });
  }
  for (let k = 0; k < 8; k++) {
    const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * reach;
    const x = S.clamp(p.x + Math.cos(a) * r, 150, W - 150), y = S.clamp(p.y + Math.sin(a) * r, 150, W - 150);
    if (!S.waterAt(G.map, x, y)) cand.push({ x, y, w: 0.3 });
  }
  if (!cand.length) return { x: p.x, y: p.y };
  const wts = cand.map(c => c.w * Math.exp(-1.6 * claims.filter(q => Math.hypot(q.x - c.x, q.y - c.y) < 550).length));
  let r = Math.random() * wts.reduce((a, b) => a + b, 0), k = 0;
  while (k < cand.length - 1 && (r -= wts[k]) > 0) k++;
  const pt = { x: cand[k].x, y: cand[k].y };
  claims.push(pt);
  return pt;
}
// the next point to walk toward on the way to ai.goal (straight there if nothing's in the way)
function steer(p) {
  const ai = p.ai, gl = ai.goal;
  if (ai.pathFor !== gl) {
    ai.pathFor = gl; ai.path = null; ai.needPath = false;
    if (navClear(p.x, p.y, gl.x, gl.y)) { ai.path = [[gl.x, gl.y]]; ai.pi = 0; } else ai.needPath = true;
  }
  if (ai.needPath && G.pathBudget > 0) {
    G.pathBudget--; ai.needPath = false;
    let tx = gl.x, ty = gl.y;
    const d = Math.hypot(tx - p.x, ty - p.y);
    if (d > 2400) { tx = p.x + ((tx - p.x) * 2400) / d; ty = p.y + ((ty - p.y) * 2400) / d; }
    ai.path = findPath(p.x, p.y, tx, ty) || [[gl.x, gl.y]]; ai.pi = 0;
  }
  if (!ai.path) return gl;
  while (ai.pi < ai.path.length - 1 && Math.hypot(ai.path[ai.pi][0] - p.x, ai.path[ai.pi][1] - p.y) < 34) ai.pi++;
  const w = ai.path[ai.pi];
  // the end of one leg of a long trip: plan the next
  if (ai.pi === ai.path.length - 1 && Math.hypot(w[0] - p.x, w[1] - p.y) < 34 && Math.hypot(gl.x - p.x, gl.y - p.y) > 60) ai.pathFor = null;
  return { x: w[0], y: w[1] };
}

// Pacing: bots fighting bots ease off when the field is thinning faster than a ~12 minute match
// should, and press harder when it's thinning slower. Only bot-vs-bot fights are touched.
function updatePace() {
  const start = G.startCount || (G.startCount = G.players.size);
  const t = Math.max(0, G.time - 45), end = 790;
  const want = Math.max(2, start * Math.pow(Math.max(0, 1 - t / end), 1.15));
  G.pace = S.clamp(Math.pow(aliveCount() / want, 2), 0.3, 1.8);
}

// ---------------------------------------------------------------- bots
function canSee(p, q, maxD) {
  const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
  if (d > maxD || d < 1) return d < 1;
  if (S.inBush(G.map, q.x, q.y) && d > 160) return false;
  if (smokeBlocks(p.x, p.y, q.x, q.y)) return false;
  return S.rayObstacles(G.map, p.x, p.y, dx / d, dy / d, d) >= d;
}

// a gun with no ammo for it counts for little
function botGunValue(p, i) {
  const k = p.slots[i];
  if (!k) return -99;
  const dry = p.mags[i] <= 0 && p.ammo[S.WEAPONS[k].ammo] <= 0;
  return BOT_RANK[k] + p.tiers[i] * 0.6 - (dry ? 6 : 0);
}
function botWants(p, it) {
  switch (it.kind) {
    case 'g': return !p.slots.includes(it.k) && (p.slots.includes(null) || BOT_RANK[it.k] + it.t * 0.6 > Math.min(botGunValue(p, 0), botGunValue(p, 1)));
    case 'a': return p.slots.some(s => s && S.WEAPONS[s].ammo === it.k) && p.ammo[it.k] < S.AMMO_CAP[it.k] * 0.6;
    case 'b': return p.band < 4;
    case 'm': return p.kit < 2;
    case 'v': return it.n > p.vestLv;
    case 'h': return it.n > p.helmet;
    case 'x': return !p.att[it.k];
    case 'f': return p.frags < 2;
    case 'c': return true;
  }
  return false;
}

function pickGoal(p) {
  const z = G.zone, ai = p.ai;
  // stay clear of spots someone else is standing near, unless itching for a fight
  const others = [];
  if (ai.aggr < 0.85 || z.phase < 2) for (const q of G.players.values()) if (q !== p && q.alive && !q.air && q.team !== p.team && Math.abs(q.x - p.x) < 1800 && Math.abs(q.y - p.y) < 1800) others.push(q);
  const taken = (x, y) => others.some(q => Math.abs(q.x - x) < 320 && Math.abs(q.y - y) < 320 && Math.hypot(q.x - x, q.y - y) < Math.hypot(p.x - x, p.y - y) + 120);
  // plenty of time before the zone closes in: loot around here rather than everyone marching to the middle
  const edge = Math.max(0, Math.hypot(p.x - z.tx, p.y - z.ty) - z.tr);
  const relaxed = !z.shrinking && z.t > edge / S.SPEED + 35;
  const inZone = (x, y, f) => relaxed || Math.hypot(x - z.tx, y - z.ty) < z.tr * f;
  // out of ammo: look much farther, for ammo that fits or a gun to replace an empty one
  const dry = botGunValue(p, 0) < -3 && botGunValue(p, 1) < -3;
  let best = null, bd = dry ? 1500 : 650;
  for (const it of G.items.values()) {
    const d = Math.hypot(it.x - p.x, it.y - p.y) - (it.kind === 'c' ? 500 : 0) - (dry && (it.kind === 'a' || it.kind === 'g') ? 400 : 0);
    if (d >= bd || !inZone(it.x, it.y, 0.9) || !botWants(p, it) || (it.kind !== 'c' && taken(it.x, it.y))) continue;
    bd = d; best = it;
  }
  if (best) ai.goal = { x: best.x, y: best.y };
  else {
    // settle into a nearby building inside the next circle (cover), or wander somewhere dry in it
    ai.goal = null;
    if (Math.random() < 0.65) {
      const bs = G.map.buildings.filter(b => {
        const bx = b.x + b.w / 2, by = b.y + b.h / 2;
        return Math.hypot(bx - p.x, by - p.y) < 1100 && inZone(bx, by, 0.85) && !taken(bx, by);
      });
      if (bs.length) {
        const b = bs[(Math.random() * bs.length) | 0];
        ai.goal = { x: b.x + rand(50, b.w - 50), y: b.y + rand(50, b.h - 50) };
        ai.goalT = rand(14, 26);
        return;
      }
    }
    for (let k = 0; k < 8 && !ai.goal; k++) {
      const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * (relaxed ? 900 : z.tr * 0.7), ox = relaxed ? p.x : z.tx, oy = relaxed ? p.y : z.ty;
      const x = S.clamp(ox + Math.cos(a) * r, 80, S.WORLD - 80), y = S.clamp(oy + Math.sin(a) * r, 80, S.WORLD - 80);
      if (!S.waterAt(G.map, x, y) || k === 7) ai.goal = { x, y };
    }
  }
  ai.goalT = 10;
}

function botThink(p) {
  const ai = p.ai, z = G.zone, D = G.D;
  if (p.air === 1) { if (G.plane.d >= ai.jumpAt) jump(p); return; }
  if (p.air === 2) {
    if (!ai.land) ai.land = botLanding(p);
    const dx = ai.land.x - p.x, dy = ai.land.y - p.y, d = Math.hypot(dx, dy) || 1;
    p.input.mx = d > 20 ? dx / d : 0; p.input.my = d > 20 ? dy / d : 0; p.input.fire = false;
    return;
  }
  ai.think -= DT; ai.react -= DT; ai.strafeT -= DT; ai.goalT -= DT;

  const hasAmmo = i => p.slots[i] && (p.mags[i] > 0 || p.ammo[S.WEAPONS[p.slots[i]].ammo] > 0);
  if (!hasAmmo(p.cur) && hasAmmo(1 - p.cur)) setSlot(p, 1 - p.cur);
  // a bot with nothing to shoot scrounges a little ammo now and then, so the late game doesn't stall
  if (!hasAmmo(0) && !hasAmmo(1)) {
    ai.dryT = (ai.dryT || 0) + DT;
    const i = p.slots[p.cur] ? p.cur : p.slots[1 - p.cur] ? 1 - p.cur : -1;
    if (i >= 0 && ai.dryT > (G.zone.phase >= 3 ? 8 : 20)) { const k = S.WEAPONS[p.slots[i]].ammo; p.ammo[k] += AMMO_PACK[k]; ai.dryT = 0; setSlot(p, i); }
  } else ai.dryT = 0;
  const key = p.slots[p.cur], w = key ? S.WEAPONS[key] : null;

  if (ai.think <= 0) {
    ai.think = rand(0.25, 0.45);
    // Fresh off the plane or still holding only the starter pistol: loot first, only fight up close
    // (or whoever shoots at us, via ai.target below).
    const looting = G.time < (ai.calmUntil || 0) || !p.slots.some(k => k && k !== 'pistol');
    // calmer bots only pick fights up close; everyone fights back when shot (ai.target below)
    // early on, bots are busy looting and only notice nearby enemies; the hunting range grows as the zone closes
    const vr = D.view * Math.min(1, ai.aggr * [0.5, 0.65, 0.8, 1, 1, 1, 1][Math.min(6, G.zone.phase)] + (G.zone.phase >= 3 ? 0.4 : 0));
    let best = null, bd = looting ? (ai.aggr > 0.72 ? 170 : 0) : vr;
    for (const q of G.players.values()) {
      if (!q.alive || q.air || q.team === p.team) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y) + (q.downed ? 150 : 0);
      // not omniscient: someone far off is only spotted now and then
      if (d < bd && (q === ai.target || d < 130 || Math.random() < 0.35 * G.pace * (1 - d / (vr + 1))) && canSee(p, q, D.view)) { bd = d; best = q; }
    }
    if (ai.target && ai.target.alive && !ai.target.air && !best && Math.hypot(ai.target.x - p.x, ai.target.y - p.y) < 650) best = ai.target;
    if (ai.flee && G.time < ai.flee.until) best = null;
    if (best && best !== ai.target) ai.react = rand(D.react[0], D.react[1]);
    ai.target = best;
  }

  let mx = 0, my = 0, fire = false;
  const zdx = z.tx - p.x, zdy = z.ty - p.y, zd = Math.hypot(zdx, zdy) || 1;
  const outside = Math.hypot(z.x - p.x, z.y - p.y) > z.r - 40 || ((z.shrinking || z.t < 12) && zd > z.tr - 60);
  const tgt = ai.target && ai.target.alive && !ai.target.air ? ai.target : null;
  const swim = S.waterAt(G.map, p.x, p.y) === 2;

  if (tgt && !swim) {
    const dx = tgt.x - p.x, dy = tgt.y - p.y, d = Math.hypot(dx, dy) || 1;
    ai.aimErr = S.clamp(ai.aimErr * 0.9 + (Math.random() - 0.5) * D.aim * 0.7, -D.aim, D.aim);
    const tt = w ? (d / w.spd) * D.lead : 0;
    p.input.ang = Math.atan2(dy + tgt.vy * tt, dx + tgt.vx * tt) + ai.aimErr;
    const pref = key === 'shotgun' ? 140 : w ? Math.min(420, w.range * 0.5) : 200;
    const fwd = d > pref + 60 ? 1 : d < pref - 60 ? -0.7 : 0;
    if (ai.strafeT <= 0) { ai.strafeT = rand(0.5, 1.6); ai.strafe = Math.random() < 0.5 ? -1 : 1; }
    mx = (dx / d) * fwd - (dy / d) * ai.strafe * D.strafe;
    my = (dy / d) * fwd + (dx / d) * ai.strafe * D.strafe;
    if (outside) { mx = mx * 0.3 + zdx / zd; my = my * 0.3 + zdy / zd; }
    fire = ai.react <= 0 && !!w && d < w.range * 0.9;
    if (ai.pauseT > 0) { ai.pauseT -= DT; fire = false; }
    else if (fire) { ai.burstT += DT; if (ai.burstT > D.burst) { ai.burstT = 0; ai.pauseT = D.pause * rand(0.6, 1.4); } }
    if (p.frags > 0 && d > 190 && d < 420 && Math.random() < D.nade) { p.input.ang = Math.atan2(dy, dx); throwNade(p, 'frag'); }
  } else {
    if (p.hp < D.heal && (p.kit > 0 || p.band > 0) && p.heal <= 0 && !outside) doAction(p, 'heal');
    if (w && p.reload <= 0 && p.mags[p.cur] < S.magSize(key, p.att) * 0.5 && p.ammo[w.ammo] > 0) doAction(p, 'reload');
    if (p.heal <= 0 || swim) {
      if (outside && !(ai.goal && ai.goal.zone && ai.goal.x === z.tx && ai.goal.y === z.ty)) ai.goal = { x: z.tx, y: z.ty, zone: 1 };
      if (!ai.goal || ai.goalT <= 0 || Math.hypot(ai.goal.x - p.x, ai.goal.y - p.y) < 30) pickGoal(p);
      const wp = steer(p);
      const gx = wp.x - p.x, gy = wp.y - p.y, gd = Math.hypot(gx, gy) || 1;
      mx = gx / gd; my = gy / gd;
      if (!tgt) p.input.ang = Math.atan2(my, mx);
    }
  }

  // run from live frag grenades
  for (const g of G.grenades) {
    if (g.k !== 'f') continue;
    const dx = p.x - g.x, dy = p.y - g.y, d = Math.hypot(dx, dy);
    if (d < 210 && d > 0) { mx = dx / d; my = dy / d; break; }
  }

  ai.stuckT -= DT;
  if (ai.stuckT <= 0) {
    ai.stuckT = 1;
    const moved = Math.hypot(p.x - ai.lx, p.y - ai.ly);
    ai.lx = p.x; ai.ly = p.y;
    if (moved < 20 && (mx || my)) { ai.unstick = 0.6; const a = Math.random() * TAU; ai.ux = Math.cos(a); ai.uy = Math.sin(a); ai.goal = null; ai.pathFor = null; }
  }
  if (ai.unstick > 0) { ai.unstick -= DT; mx = ai.ux; my = ai.uy; }

  // bots open doors they bump into
  for (const i of S.query(G.map, 'd', p.x - 40, p.y - 40, p.x + 40, p.y + 40)) {
    const d = G.map.doors[i];
    if (d.open) continue;
    const cx = S.clamp(p.x, d.x, d.x + d.w), cy = S.clamp(p.y, d.y, d.y + d.h);
    if (Math.hypot(p.x - cx, p.y - cy) < S.PLAYER_R + 10) toggleDoor(i);
  }

  p.input.mx = mx; p.input.my = my; p.input.fire = fire;
}

// ---------------------------------------------------------------- main loop
function updatePlayer(p) {
  if (!p.alive) return;
  const px = p.x, py = p.y;

  if (p.air === 1) {
    while (p.inputs.length) { const inp = p.inputs.shift(); p.input = inp; p.ack = inp.seq; }
    const pp = planePos(); p.x = pp.x; p.y = pp.y;
    if (p.bot) botThink(p);
    p.lx = p.x; p.ly = p.y;
    return;
  }

  if (p.bot) botThink(p);
  const mul = () => S.moveMul(p.heal > 0, p.downed, p.air === 2);
  if (p.bot) {
    if (!p.veh) S.move(G.map, p, p.input.mx, p.input.my, DT, mul(), p.air === 2);
  } else {
    // normally one input a tick; catch up quickly if some arrived in a burst (after a hiccup)
    let budget = p.inputs.length > 6 ? 3 : p.inputs.length > 2 ? 2 : 1;
    while (budget-- > 0 && p.inputs.length) {
      const inp = p.inputs.shift();
      p.input = inp;
      if (!p.veh) S.move(G.map, p, inp.mx, inp.my, DT, mul(), p.air === 2);
      p.ack = inp.seq;
    }
  }
  p.ang = p.input.ang;
  if (!p.veh) p.stats.dist += Math.hypot(p.x - px, p.y - py);
  p.vx = (p.x - p.lx) / DT; p.vy = (p.y - p.ly) / DT; p.lx = p.x; p.ly = p.y;
  p.moving = Math.hypot(p.input.mx, p.input.my) > 0.2;

  if (p.air === 2) {
    p.fallT -= DT;
    if (p.fallT <= 0) { p.air = 0; S.resolve(G.map, p, S.PLAYER_R); }
    return;
  }

  if (p.downed) {
    if (G.over) return;
    p.hp -= BLEED_DPS * DT;
    if (p.hp <= 0) kill(p, G.players.get(p.downedBy) || null, 'bleed');
    return;
  }

  const curW = p.slots[p.cur] && S.WEAPONS[p.slots[p.cur]];
  if (!p.input.fire || !curW || p.cd < -0.05) p.bloom = Math.max(0, p.bloom - S.BLOOM_RECOVER * DT);
  p.cd -= DT;
  if (p.reload > 0) {
    p.reload -= DT;
    if (p.reload <= 0 && curW) {
      const take = Math.min(S.magSize(p.slots[p.cur], p.att) - p.mags[p.cur], p.ammo[curW.ammo]);
      p.mags[p.cur] += take; p.ammo[curW.ammo] -= take;
    }
  }
  if (p.heal > 0) {
    p.heal -= DT;
    if (p.heal <= 0) {
      if (p.healKind === 'm' && p.kit > 0) { p.kit--; p.hp = Math.min(100, p.hp + 65); }
      else if (p.healKind === 'b' && p.band > 0) { p.band--; p.hp = Math.min(100, p.hp + 20); }
    }
  }
  if (p.revT > 0) {
    const t = G.players.get(p.revTarget);
    if (!t || !t.alive || !t.downed || Math.hypot(t.x - p.x, t.y - p.y) > 95 || p.moving || p.input.fire || p.veh) { p.revT = 0; }
    else {
      p.revT -= DT;
      if (p.revT <= 0) { t.downed = false; t.hp = 30; t.downedBy = null; p.stats.revives++; toast(p, `You revived ${t.name}!`); toast(t, `${p.name} revived you!`); }
    }
  }

  const key = p.slots[p.cur], w = key ? S.WEAPONS[key] : null;
  const swim = !p.veh && S.waterAt(G.map, p.x, p.y) === 2;
  if (p.heal > 0) {
    // healing holds your fire; pressing the trigger again (after letting go) cancels the heal
    const canShoot = w && p.seat !== 'driver' && (p.mags[p.cur] > 0 || p.ammo[w.ammo] > 0);
    if (p.input.fire && !p.healFire && canShoot) { p.heal = 0; toast(p, 'Healing cancelled'); }
    p.healFire = !!p.input.fire;
  }
  if (p.input.fire && w && p.seat !== 'driver' && p.heal <= 0 && !swim) {
    if (p.reload <= 0 && p.cd <= 0) {
      if (p.mags[p.cur] > 0) {
        shoot(p, w, key);
        p.mags[p.cur]--;
        p.cd = w.rate;
        if (p.mags[p.cur] === 0) doAction(p, 'reload');
      } else if (p.ammo[w.ammo] > 0) doAction(p, 'reload');
    }
  }
  if (!p.veh) autoPickup(p);
}

function updatePlane() {
  const pl = G.plane;
  if (pl.d > pl.len) return;
  pl.d += pl.spd * DT;
  const pp = planePos();
  const inside = pp.x > 250 && pp.y > 250 && pp.x < S.WORLD - 250 && pp.y < S.WORLD - 250;
  if (inside) pl.wasIn = true;
  if ((pl.wasIn && !inside) || pl.d > pl.len) for (const p of G.players.values()) if (p.alive && p.air === 1) jump(p);
}

function checkEnd() {
  const all = [...G.players.values()];
  const alive = all.filter(p => p.alive);
  const teams = new Set(alive.map(p => p.team));
  const humansIn = all.some(p => !p.bot);
  const humansAlive = alive.some(p => !p.bot);
  if ((G.startTeams > 1 && teams.size <= 1) || alive.length === 0 || (humansIn && !humansAlive)) {
    G.over = true;
    G.endTimer = 14;
    const winTeam = teams.size === 1 ? alive[0].team : null;
    const win = winTeam !== null ? alive.map(p => p.id) : [];
    for (const p of alive) if (winTeam !== null) p.place = 1;
    const recap = all.filter(p => !p.bot).map(p => ({
      id: p.id, name: p.name, place: p.place || 1, kills: p.kills, dmg: Math.round(p.stats.dmg),
      acc: p.stats.pellets ? Math.round((100 * p.stats.hits) / p.stats.pellets) : 0,
      dist: Math.round(p.stats.dist / 32), revives: p.stats.revives, won: winTeam !== null && p.team === winTeam,
    }));
    for (const p of all) {
      if (p.bot || !p.token) continue;
      const st = stats[p.token] || (stats[p.token] = { wins: 0, games: 0, kills: 0 });
      st.name = p.name; st.games++; st.kills += p.kills;
      if (winTeam !== null && p.team === winTeam) st.wins++;
    }
    saveStats();
    broadcast({ t: 'end', win, names: win.map(id => G.players.get(id).name), recap });
  }
}

function meState(p) {
  const m = {
    ack: p.ack, sl: p.slots, mg: p.mags, ti: p.tiers, cur: p.cur, am: p.ammo, b: p.band, k: p.kit,
    fr: p.frags, sm: p.smokes, at: p.att, vl: p.vestLv, hm: p.helmet,
    ms: p.slots.map(s => (s ? S.magSize(s, p.att) : 0)),
    rl: r1(Math.max(0, p.reload)), rlm: p.rlm, hl: r1(Math.max(0, p.heal)), hlm: p.hlm,
    rv: r1(Math.max(0, p.revT)), seat: p.seat,
    pl: p.place, kb: p.killedBy, sp: curSpread(p),
  };
  if (p.toasts.length) { m.ts = p.toasts; p.toasts = []; }
  return m;
}
function curSpread(p) {
  const w = p.slots[p.cur] && S.WEAPONS[p.slots[p.cur]];
  if (!w) return 0;
  return Math.round((w.spread + (p.moving ? w.move * (p.att.grip ? 0.6 : 1) : 0) + p.bloom) * (p.att.scope ? 0.85 : 1) * 1000) / 1000;
}

// One-off events in a snapshot. If a client's connection is backed up we skip its snapshot, but these
// are kept and sent with the next one (the rest of a snapshot is state, which the next one replaces).
const EVENT_KEYS = ['ia', 'ir', 'f', 'ex', 'an', 'br', 'pg', 'ch', 'hi'];
const LATEST_KEYS = ['do', 'al'];
function holdEvents(h, msg) {
  const p = h.pend || (h.pend = {});
  for (const k of EVENT_KEYS) if (msg[k]) p[k] = (p[k] || []).concat(msg[k]).slice(-600);
  for (const k of LATEST_KEYS) if (msg[k]) p[k] = msg[k];
}
function releaseEvents(h, msg) {
  const p = h.pend;
  h.pend = null;
  for (const k of EVENT_KEYS) if (p[k]) msg[k] = msg[k] ? p[k].concat(msg[k]) : p[k];
  for (const k of LATEST_KEYS) if (p[k] && !msg[k]) msg[k] = p[k];
}
const BACKLOG = 40 * 1024;

function snapshot() {
  const z = G.zone;
  // revive progress per player (shown on both the reviver and the knocked-down teammate)
  const rev = new Map();
  for (const q of G.players.values()) if (q.revT > 0) { const pr = Math.round((1 - q.revT / REVIVE_TIME) * 100); rev.set(q.id, pr); rev.set(q.revTarget, pr); }
  const wire = [];
  for (const q of G.players.values()) {
    wire.push([q, [q.id, r1(q.x), r1(q.y), Math.round(q.ang * 1000) / 1000, Math.ceil(q.hp), Math.ceil(q.armor), q.alive ? 1 : 0,
      q.slots[q.cur] || '', q.heal > 0 ? 1 : 0, q.kills, q.downed ? 1 : 0, rev.get(q.id) || 0, q.air, q.veh || 0, q.tiers[q.cur] || 0, q.helmet, q.vestLv]]);
  }
  const base = {
    t: 's', st: Date.now(), tm: r1(G.time), n: aliveCount(),
    z: { x: r1(z.x), y: r1(z.y), r: r1(z.r), tx: r1(z.tx), ty: r1(z.ty), tr: r1(z.tr), t: r1(Math.max(0, z.t)), sh: z.shrinking ? 1 : 0, ph: z.phase, d: z.done ? 1 : 0 },
  };
  if (G.plane.d <= G.plane.len) { const pp = planePos(); base.pl = [r1(pp.x), r1(pp.y), Math.round(G.plane.ang * 1000) / 1000]; }
  if (G.grenades.length) base.gn = G.grenades.map(g => [g.id, r1(g.x), r1(g.y), g.k]);
  if (G.smokes.length) base.sm = G.smokes.map(s => [r1(s.x), r1(s.y), r1(s.r), r1(s.life)]);
  if (G.airdrops.length) base.ad = G.airdrops.map(d => [r1(d.x), r1(d.y), r1(d.t)]);
  if (G.itemAdds.length) base.ia = G.itemAdds;
  if (G.itemRemoves.length) base.ir = G.itemRemoves;
  if (G.feed.length) base.f = G.feed;
  if (G.explosions.length) base.ex = G.explosions;
  if (G.ann.length) base.an = G.ann;
  if (G.doorsDirty) base.do = openDoors();
  if (G.breaks.length) base.br = G.breaks;
  // once a second: everyone still alive (for spectating someone far away)
  if (G.tickN % 30 === 1) base.al = wire.filter(e => e[0].alive).map(e => e[0].id);
  const vehs = [...G.vehicles.values()];
  for (const h of humans.values()) {
    if (!h.ws || h.ws.readyState !== 1) continue;
    const me = G.players.get(h.pid), spec = h.spec ? G.players.get(h.spec) : null;
    const vp = me && me.alive ? me : spec && spec.alive ? spec : me || spec;
    const vx = vp ? vp.x : S.WORLD / 2, vy = vp ? vp.y : S.WORLD / 2;
    const near = (x, y, r) => (x - vx) * (x - vx) + (y - vy) * (y - vy) < r * r;
    const msg = Object.assign({}, base);
    // full detail only for players near you (plus your team and whoever you're watching)
    // (players still riding the plane aren't drawn, so they're left out too)
    msg.p = wire.filter(([q]) => q === me || q === spec || (G.teams && me && q.team === me.team) || (q.air !== 1 && near(q.x, q.y, VIEW_R))).map(e => e[1]);
    msg.vh = vehs.filter(v => near(v.x, v.y, 3200) || (me && me.veh === v.id)).map(v => [v.id, r1(v.x), r1(v.y), Math.round(v.ang * 1000) / 1000, Math.ceil(v.hp), Math.round(v.spd)]);
    if (G.shots.length) { const sh = G.shots.filter(x => x[7] === h.pid || near(x[1], x[2], 2600)); if (sh.length) msg.sh = sh; }
    if (G.hits.length) { const hi = G.hits.filter(x => x[5] === h.pid || x[6] === h.pid || near(x[1], x[2], 2600)); if (hi.length) msg.hi = hi; }
    if (me) msg.me = meState(me);
    // pings & quick chat go to your own team (everyone in free-for-all)
    const mine = q => !G.teams || !me || (G.players.get(q[0]) || {}).team === me.team;
    const pg = G.pings.filter(mine), ch = G.chats.filter(mine);
    if (pg.length) msg.pg = pg;
    if (ch.length) msg.ch = ch;
    // the connection hasn't caught up with what we already sent: sending more only adds to the lag
    if (h.ws.bufferedAmount > BACKLOG) { holdEvents(h, msg); h.skipped = (h.skipped || 0) + 1; continue; }
    if (h.pend) releaseEvents(h, msg);
    h.ws.send(JSON.stringify(msg));
  }
  G.shots = []; G.hits = []; G.itemAdds = []; G.itemRemoves = []; G.feed = []; G.explosions = []; G.pings = []; G.chats = []; G.ann = [];
  G.doorsDirty = false;
  G.breaks = [];
}

function tick() {
  if (!G) return;
  G.time += DT;
  G.tickN++;
  G.pathBudget = 4;
  if (G.tickN % 30 === 0) updatePace();
  if (!G.over) {
    updatePlane();
    for (const p of G.players.values()) updatePlayer(p);
    updateVehicles();
    updateBullets();
    updateGrenades();
    updateBarrels();
    updateZone();
    updateAirdrops();
    checkEnd();
  } else {
    // victory screen: players keep moving (damage is off), so nobody freezes after the final kill
    for (const p of G.players.values()) updatePlayer(p);
    updateVehicles();
    updateBullets();
    updateGrenades();
    G.endTimer -= DT;
    if (G.endTimer <= 0) { G = null; broadcastLobby(); return; }
  }
  snapshot();
}
// When required by a test script, expose internals instead of starting the server.
if (require.main !== module) {
  module.exports = { server, S, get G() { return G; }, humans, lobby, startMatch, tick, doAction, damage, addPlayer, throwNade, enterVehicle, exitVehicle, toggleDoor,
    findPath, navClear, buildNav, kill, snapshot, botThink, updateVehicles, blast };
  return;
}
// A steady 30 ticks a second. (setInterval drifts to ~29.3/s, so the 30 inputs/s each phone
// sends would pile up and everything you do would arrive a few ticks late.)
{
  const PERIOD = 1000 / S.TICK;
  let next = performance.now() + PERIOD;
  const loop = () => {
    const now = performance.now();
    let n = 0;
    while (now >= next && n < 4) { tick(); next += PERIOD; n++; }
    if (now - next > PERIOD * 4) next = now + PERIOD;      // fell far behind (machine slept): don't fast-forward
    setTimeout(loop, Math.max(0, next - performance.now() - 1));
  };
  setTimeout(loop, PERIOD);
}

server.listen(PORT, () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log('\n  Drop Zone server running!\n');
  console.log(`  On this computer:  http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  On your phones:    http://${ip}:${PORT}`);
  console.log('\n  (Phones must be on the same Wi-Fi as this computer.)\n');
});
