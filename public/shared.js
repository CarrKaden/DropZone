// Shared between server (Node) and client (browser): constants, map generation, collision.
(function (root) {
  'use strict';
  const S = {};
  const PI = Math.PI, TAU = PI * 2;

  S.WORLD = 8000;
  S.TICK = 30;
  S.PLAYER_R = 18;
  S.SPEED = 240;
  S.PLANE_SPD = 470;
  S.FALL_TIME = 5.5;
  S.MAX_PLAYERS = 60;
  // water: the surface sits a little below the ground, bridges a little above it
  S.WATER_Y = -5;
  S.BRIDGE_Y = 6;
  S.SHORE = 34;          // width of the shallow band along a river bank
  S.SWIM_MUL = 0.55;     // speed while swimming (deep water: no shooting)
  S.WADE_MUL = 0.8;      // speed while wading (shallow water)

  S.WEAPONS = {
    pistol:  { name: 'Pistol',  short: 'PST', dmg: 20, rate: 0.30, spd: 1000, spread: 0.04,  mag: 12, reload: 1.1, ammo: 'light',  range: 750,  pellets: 1, len: 14, bloom: 0.025, bloomMax: 0.08, move: 0.03, kick: 2.5 },
    smg:     { name: 'SMG',     short: 'SMG', dmg: 13, rate: 0.085, spd: 1050, spread: 0.11, mag: 30, reload: 1.6, ammo: 'light',  range: 650,  pellets: 1, len: 22, bloom: 0.012, bloomMax: 0.10, move: 0.04, kick: 1.8 },
    shotgun: { name: 'Shotgun', short: 'SG',  dmg: 12, rate: 0.85, spd: 900,  spread: 0.26,  mag: 5,  reload: 2.2, ammo: 'shells', range: 420,  pellets: 8, len: 28, bloom: 0, bloomMax: 0, move: 0.04, kick: 7 },
    rifle:   { name: 'Rifle',   short: 'AR',  dmg: 23, rate: 0.13, spd: 1300, spread: 0.05,  mag: 30, reload: 2.0, ammo: 'heavy',  range: 1100, pellets: 1, len: 32, bloom: 0.012, bloomMax: 0.08, move: 0.05, kick: 2.5 },
    sniper:  { name: 'Sniper',  short: 'SR',  dmg: 90, rate: 1.4,  spd: 2200, spread: 0.004, mag: 5,  reload: 2.6, ammo: 'heavy',  range: 2000, pellets: 1, len: 42, bloom: 0, bloomMax: 0, move: 0.12, kick: 9 },
  };
  // Loot rarity: damage multiplier and colour.
  S.TIERS = [
    { name: 'Common', color: '#c9ccd1', dmg: 1.0 },
    { name: 'Uncommon', color: '#7ae582', dmg: 1.08 },
    { name: 'Rare', color: '#4cc9f0', dmg: 1.16 },
    { name: 'Epic', color: '#c77dff', dmg: 1.25 },
  ];
  S.ATTACH = {
    scope:  { name: 'Scope', desc: 'zoom out, tighter aim' },
    extmag: { name: 'Ext. Mag', desc: '+50% magazine' },
    grip:   { name: 'Grip', desc: 'less recoil & moving spread' },
  };
  S.VEST_HP = [0, 50, 75, 100];
  S.VEST_ABS = [0, 0.35, 0.45, 0.55];
  S.HELM_RED = [0, 0.1, 0.15, 0.2];
  S.BLOOM_RECOVER = 0.3;
  S.DIFFS = ['easy', 'normal', 'hard'];
  S.AMMO_NAMES = { light: 'Light', heavy: 'Heavy', shells: 'Shells' };
  S.AMMO_COLORS = { light: '#ffd166', heavy: '#7ae582', shells: '#ff6b6b' };
  S.AMMO_CAP = { light: 180, heavy: 120, shells: 40 };
  S.VEH = { r: 30, max: 520, accel: 430, turn: 2.8 };
  // destructibles
  S.BARREL_R = 15;
  S.BARREL_HP = 50;
  S.DOOR_HP = 140;
  S.WOOD_HP = 100;
  S.CHAT = ['Enemy here!', 'Need ammo', 'Need healing', 'Follow me', 'Wait for me', 'Nice shot! 🎯', "Let's go! 💪", 'Love you ❤️'];
  S.OUTFITS = ['#ff6b9a', '#4cc9f0', '#ffd166', '#7ae582', '#c77dff', '#ff9f1c', '#e9ecef', '#5c677d'];
  S.HATS = ['None', 'Cap', 'Beanie', 'Cowboy', 'Crown', 'Bandana'];
  S.BAGS = ['None', 'Small', 'Big'];

  S.magSize = (key, att) => Math.round(S.WEAPONS[key].mag * (att && att.extmag ? 1.5 : 1));
  // Movement speed multiplier: falling with a parachute, knocked down, healing.
  S.moveMul = (heal, downed, falling) => (falling ? 2.2 : downed ? 0.3 : heal ? 0.5 : 1);

  S.mulberry32 = function (a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  // Deterministic sine: only + - * / and floor, so Node (server) and Safari (phones) build exactly the same map.
  function dsin(x) {
    x -= TAU * Math.floor(x / TAU + 0.5);
    if (x > PI / 2) x = PI - x; else if (x < -PI / 2) x = -PI - x;
    const x2 = x * x;
    return x * (1 + x2 * (-1 / 6 + x2 * (1 / 120 + x2 * (-1 / 5040 + x2 * (1 / 362880 - x2 / 39916800)))));
  }
  const dcos = x => dsin(x + PI / 2);
  S.dsin = dsin; S.dcos = dcos;
  const sq = v => v * v;
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + dx * t - px, ey = ay + dy * t - py;
    return Math.sqrt(ex * ex + ey * ey);
  }
  S.segDist = segDist;
  // distance between a segment and an axis-aligned rectangle (0 when they touch)
  function segRectDist(ax, ay, bx, by, x0, y0, x1, y1) {
    let t0 = 0, t1 = 1, ok = true;
    const dx = bx - ax, dy = by - ay;
    const clip = (p, q) => {
      if (p === 0) { if (q < 0) ok = false; return; }
      const r = q / p;
      if (p < 0) { if (r > t1) ok = false; else if (r > t0) t0 = r; } else { if (r < t0) ok = false; else if (r < t1) t1 = r; }
    };
    clip(-dx, ax - x0); if (ok) clip(dx, x1 - ax); if (ok) clip(-dy, ay - y0); if (ok) clip(dy, y1 - ay);
    if (ok) return 0;
    const pr = (px, py) => Math.sqrt(sq(px - (px < x0 ? x0 : px > x1 ? x1 : px)) + sq(py - (py < y0 ? y0 : py > y1 ? y1 : py)));
    return Math.min(pr(ax, ay), pr(bx, by), segDist(x0, y0, ax, ay, bx, by), segDist(x1, y0, ax, ay, bx, by),
      segDist(x0, y1, ax, ay, bx, by), segDist(x1, y1, ax, ay, bx, by));
  }

  // Map themes. Counts are for the whole (big) map; the look lives in art.js and world3d.js.
  S.BIOMES = {
    forest: { name: 'Forest', icon: '🌲', trees: 760, rocks: 190, bushes: 460, corn: 0.5 },
    desert: { name: 'Desert', icon: '🏜️', trees: 230, rocks: 340, bushes: 300, corn: 0.35 },
    snow:   { name: 'Snow',   icon: '❄️', trees: 800, rocks: 170, bushes: 280, corn: 0.3 },
    autumn: { name: 'Autumn', icon: '🍂', trees: 700, rocks: 200, bushes: 480, corn: 0.6 },
  };
  S.BIOME_KEYS = Object.keys(S.BIOMES);

  const TOWN_NAMES = ['Pinecrest', 'Ironvale', 'Rustwater', 'Millbrook', 'Stonebridge', 'Redfield', 'Ashford', 'Copperton', 'Oakridge',
    'Foxhollow', 'Lakeview', 'Harrowgate', 'Brightwater', 'Kingsbury', 'Wolfden', 'Elmstead', 'Cedar Falls', 'Maple Hill', 'Riverbend',
    'Crowfield', 'Sunhaven', 'Blackrock', 'Goldcreek', 'Willowmere'];
  const BASE_NAMES = ['Fort Granite', 'Camp Viper', 'Outpost Echo', 'Fort Hammer', 'Camp Falcon'];
  const FARM_NAMES = ['Miller Farm', 'Haystack Ranch', 'Sunny Acres', 'Old Mill Farm', 'Cobb Farm', 'Willow Ranch', 'Pumpkin Patch', 'Clover Farm'];

  // reservation flags used while generating (and by the client's terrain: flat ground for anything built)
  const F_WATER = 1, F_ROAD = 2, F_BUILD = 4, F_FIELD = 8, F_TOWN = 16, F_BASE = 32, F_OBJ = 64, F_FLAT = 128;
  S.F = { WATER: F_WATER, ROAD: F_ROAD, BUILD: F_BUILD, FIELD: F_FIELD, TOWN: F_TOWN, BASE: F_BASE, OBJ: F_OBJ, FLAT: F_FLAT };

  // Deterministic map from a seed: rivers with bridges and fords, roads, towns of different sizes, a military base,
  // farms and fields, walled compounds, ruins, hills, rock formations, forests, fences and other cover.
  S.genMap = function (seed, biome) {
    if (!S.BIOMES[biome]) biome = S.BIOME_KEYS[(seed >>> 0) % S.BIOME_KEYS.length];
    const BI = S.BIOMES[biome];
    const W = S.WORLD, T = 16, DOOR = 78, WIN = 64;
    const R = S.mulberry32(seed), RV = S.mulberry32((seed ^ 0x51ed270b) | 0);
    const rr = (a, b) => a + R() * (b - a);
    const pick = arr => arr[(R() * arr.length) | 0];
    const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0; const t = arr[i]; arr[i] = arr[j]; arr[j] = t; } return arr; };
    const map = {
      seed, biome, W, buildings: [], walls: [], windows: [], doors: [], circles: [], bushes: [], barrels: [], fences: [],
      rivers: [], bridges: [], roads: [], fields: [], hills: [], forests: [], towns: [], labels: [], props: [], base: null,
    };
    const { buildings, walls, windows, doors, circles, bushes, barrels, fences, rivers, bridges, roads, fields, towns, labels } = map;

    // ---- coarse reservation grid (40 units a cell)
    const RC = 40, RN = W / RC, res = new Uint8Array(RN * RN);
    map.res = res; map.RC = RC; map.RN = RN;
    const cl = v => { v = Math.floor(v / RC); return v < 0 ? 0 : v >= RN ? RN - 1 : v; };
    const markRect = (x0, y0, x1, y1, f) => {
      const i0 = cl(x0), i1 = cl(x1), j1 = cl(y1);
      for (let j = cl(y0); j <= j1; j++) for (let i = i0; i <= i1; i++) res[j * RN + i] |= f;
    };
    const resHit = (x0, y0, x1, y1, m) => {
      const i0 = cl(x0), i1 = cl(x1), j1 = cl(y1);
      for (let j = cl(y0); j <= j1; j++) for (let i = i0; i <= i1; i++) if (res[j * RN + i] & m) return true;
      return false;
    };
    const markSeg = (ax, ay, bx, by, hw, f) => {
      const i0 = cl(Math.min(ax, bx) - hw), i1 = cl(Math.max(ax, bx) + hw), j0 = cl(Math.min(ay, by) - hw), j1 = cl(Math.max(ay, by) + hw);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        if (segDist((i + 0.5) * RC, (j + 0.5) * RC, ax, ay, bx, by) < hw + RC * 0.71) res[j * RN + i] |= f;
      }
    };
    const markCircle = (x, y, r, f) => {
      const i0 = cl(x - r), i1 = cl(x + r), j1 = cl(y + r);
      for (let j = cl(y - r); j <= j1; j++) for (let i = i0; i <= i1; i++) {
        if (sq((i + 0.5) * RC - x) + sq((j + 0.5) * RC - y) < sq(r + RC * 0.71)) res[j * RN + i] |= f;
      }
    };

    // ---- exact occupancy: rectangles (buildings, streets, fields, yards...) and road segments
    const occ = [], rsegs = [];
    const occHit = (x0, y0, x1, y1, tags) => {
      for (const o of occ) if ((!tags || tags.includes(o[4])) && x0 < o[2] && x1 > o[0] && y0 < o[3] && y1 > o[1]) return true;
      return false;
    };
    const nearRoad = (x0, y0, x1, y1, m) => {
      for (const s of rsegs) if (segRectDist(s[0], s[1], s[2], s[3], x0, y0, x1, y1) < s[4] + m) return true;
      return false;
    };
    // is this rectangle (plus a margin) clear of water, roads and everything already built?
    const free = (x0, y0, x1, y1, m, mask) => {
      if (x0 - m < 90 || y0 - m < 90 || x1 + m > W - 90 || y1 + m > W - 90) return false;
      if (resHit(x0 - m, y0 - m, x1 + m, y1 + m, F_WATER | (mask || 0))) return false;
      if (occHit(x0 - m, y0 - m, x1 + m, y1 + m)) return false;
      return !nearRoad(x0, y0, x1, y1, m);
    };

    // =============================================================== rivers
    const vertical = R() < 0.5;
    function riverPath(sx, sy, bdx, bdy, hwBase, stop) {
      const pts = [], ph1 = R() * TAU, ph2 = R() * TAU, ph3 = R() * TAU;
      const f1 = 1 / (1400 + R() * 900), f2 = f1 * (2.2 + R() * 0.9), amp = 0.5 + R() * 0.35;
      let x = sx, y = sy;
      for (let s = 0; s < W * 2; s += 120) {
        const hw = hwBase * (0.86 + 0.28 * (0.5 + 0.5 * dsin((s / 2000) * TAU + ph3)));
        pts.push([Math.round(x), Math.round(y), Math.round(hw), 0]);
        if (s > 600 && (x < -260 || y < -260 || x > W + 260 || y > W + 260)) break;
        if (stop && s > 600 && stop(x, y)) break;
        const a = amp * dsin(s * f1 * TAU + ph1) + 0.28 * dsin(s * f2 * TAU + ph2);
        const ca = dcos(a), sa = dsin(a);
        x += (bdx * ca - bdy * sa) * 120; y += (bdx * sa + bdy * ca) * 120;
      }
      return pts;
    }
    {
      const t0 = rr(-0.22, 0.22), hw = rr(92, 116), c = dcos(t0), s = dsin(t0);
      const pts = vertical ? riverPath(rr(0.32, 0.68) * W, -250, -s, c, hw) : riverPath(-250, rr(0.32, 0.68) * W, c, s, hw);
      rivers.push({ pts, main: 1 });
    }
    if (R() < 0.7) {
      const main = rivers[0].pts;
      const nearMain = (x, y) => {
        for (let k = 0; k < main.length - 1; k++) if (segDist(x, y, main[k][0], main[k][1], main[k + 1][0], main[k + 1][1]) < main[k][2] * 0.45) return true;
        return false;
      };
      const side = R() < 0.5 ? -1 : 1, t0 = rr(-0.25, 0.25), c = dcos(t0), s = dsin(t0), hw = rr(58, 72);
      const pts = vertical ? riverPath(side < 0 ? -250 : W + 250, rr(0.22, 0.78) * W, -side * c, -side * s, hw, nearMain)
        : riverPath(rr(0.22, 0.78) * W, side < 0 ? -250 : W + 250, side * s, -side * c, hw, nearMain);
      const last = pts[pts.length - 1];
      if (pts.length > 8 && nearMain(last[0], last[1])) rivers.push({ pts, main: 0 });
    }
    for (const rv of rivers) {
      const P = rv.pts;
      for (let k = 0; k < P.length - 1; k++) markSeg(P[k][0], P[k][1], P[k + 1][0], P[k + 1][1], Math.max(P[k][2], P[k + 1][2]) + 70, F_WATER);
    }
    // how far (x, y) is outside the water (negative = in it), and which segment is nearest
    const riverE = (x, y) => {
      let best = 1e9, br = -1, bk = -1;
      for (let r = 0; r < rivers.length; r++) {
        const P = rivers[r].pts;
        for (let k = 0; k < P.length - 1; k++) {
          const a = P[k], b = P[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
          let t = ((x - a[0]) * dx + (y - a[1]) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const e = Math.sqrt(sq(a[0] + dx * t - x) + sq(a[1] + dy * t - y)) - (a[2] + (b[2] - a[2]) * t);
          if (e < best) { best = e; br = r; bk = k; }
        }
      }
      return { e: best, r: br, k: bk };
    };

    // =============================================================== places: military base, city, towns, villages
    const pois = [];
    const poiOk = (x, y, r) => {
      if (x < r + 260 || y < r + 260 || x > W - r - 260 || y > W - r - 260) return false;
      if (resHit(x - r, y - r, x + r, y + r, F_WATER)) return false;
      for (const p of pois) if (sq(p.x - x) + sq(p.y - y) < sq(p.r + r + 420)) return false;
      return true;
    };
    const names = shuffle(TOWN_NAMES.slice());
    let base = null;
    {
      const tr = R() < 0.5, bw = tr ? 1200 : 1600, bh = tr ? 1600 : 1200;
      for (let k = 0; k < 300 && !base; k++) {
        const x = Math.round(rr(320, W - 320 - bw)), y = Math.round(rr(320, W - 320 - bh));
        if (resHit(x - 160, y - 160, x + bw + 160, y + bh + 160, F_WATER)) continue;
        base = { x, y, w: bw, h: bh, tr, name: pick(BASE_NAMES) };
        pois.push({ x: x + bw / 2, y: y + bh / 2, r: 960 });
      }
      map.base = base;
    }
    for (const [kind, r] of [['city', 1000], ['town', 700], ['town', 700], ['village', 440], ['village', 440], ['village', 440], ['village', 440]]) {
      for (let k = 0; k < 400; k++) {
        const x = Math.round(rr(0, W)), y = Math.round(rr(0, W));
        if (!poiOk(x, y, r)) continue;
        towns.push({ kind, x, y, r, name: names.pop() });
        pois.push({ x, y, r });
        break;
      }
    }

    // =============================================================== roads between places, with bridges where they cross a river
    const nodes = [];
    if (base) {
      const { x, y, w, h } = base;
      nodes.push({ x: x + w / 2, y: y + h / 2, used: {}, base: 1,
        ex: { N: [x + w / 2, y, 0, -1], S: [x + w / 2, y + h, 0, 1], W: [x, y + h / 2, -1, 0], E: [x + w, y + h / 2, 1, 0] } });
    }
    for (const t of towns) {
      nodes.push({ x: t.x, y: t.y, used: {}, town: t,
        ex: { N: [t.x, t.y - t.r, 0, -1], S: [t.x, t.y + t.r, 0, 1], W: [t.x - t.r, t.y, -1, 0], E: [t.x + t.r, t.y, 1, 0] } });
    }
    const edges = [];
    if (nodes.length > 1) {
      const inT = [0], rest = nodes.map((_, i) => i).slice(1);
      while (rest.length) {
        let bi = -1, bj = -1, bd = Infinity;
        for (const i of inT) for (const j of rest) { const d = sq(nodes[i].x - nodes[j].x) + sq(nodes[i].y - nodes[j].y); if (d < bd) { bd = d; bi = i; bj = j; } }
        edges.push([bi, bj]); inT.push(bj); rest.splice(rest.indexOf(bj), 1);
      }
      let extra = 0;
      for (let i = 0; i < nodes.length && extra < 3; i++) {
        let bj = -1, bd = sq(3300);
        for (let j = 0; j < nodes.length; j++) {
          if (j === i || edges.some(e => (e[0] === i && e[1] === j) || (e[0] === j && e[1] === i))) continue;
          const d = sq(nodes[i].x - nodes[j].x) + sq(nodes[i].y - nodes[j].y);
          if (d < bd) { bd = d; bj = j; }
        }
        if (bj >= 0 && R() < 0.5) { edges.push([i, bj]); extra++; }
      }
    }
    const exitFor = (n, tx, ty) => {
      const dx = tx - n.x, dy = ty - n.y;
      const s = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : (dy > 0 ? 'S' : 'N');
      const e = n.ex[s];
      return { x: e[0], y: e[1], dx: e[2], dy: e[3], s, n };
    };
    // a smooth road that leaves a straight out of a's exit and arrives straight into b's
    const curve = (a, b, jit) => {
      const p1x = a.x + a.dx * 170, p1y = a.y + a.dy * 170, p2x = b.x + b.dx * 170, p2y = b.y + b.dy * 170;
      const ddx = p2x - p1x, ddy = p2y - p1y, L = Math.sqrt(ddx * ddx + ddy * ddy) || 1, nx = -ddy / L, ny = ddx / L;
      const o1 = (R() - 0.5) * L * 0.3 * jit, o2 = (R() - 0.5) * L * 0.3 * jit;
      const c1x = p1x + a.dx * L * 0.33 + nx * o1, c1y = p1y + a.dy * L * 0.33 + ny * o1;
      const c2x = p2x + b.dx * L * 0.33 + nx * o2, c2y = p2y + b.dy * L * 0.33 + ny * o2;
      const pts = [[a.x, a.y]], n = Math.max(2, Math.ceil(L / 110));
      for (let i = 0; i <= n; i++) {
        const t = i / n, u = 1 - t;
        pts.push([u * u * u * p1x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * p2x, u * u * u * p1y + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * p2y]);
      }
      pts.push([b.x, b.y]);
      return pts.map(p => [Math.round(p[0]), Math.round(p[1])]);
    };
    const walk = (pts, step, fn) => {
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k], b = pts[k + 1], L = Math.sqrt(sq(b[0] - a[0]) + sq(b[1] - a[1])), n = Math.max(1, Math.ceil(L / step));
        for (let i = 0; i < n; i++) if (fn(a[0] + (b[0] - a[0]) * (i / n), a[1] + (b[1] - a[1]) * (i / n)) === false) return false;
      }
      return true;
    };
    const waterRuns = pts => {
      const runs = []; let cur = null;
      walk(pts, 30, (x, y) => { if (riverE(x, y).e < 18) { if (!cur) { cur = []; runs.push(cur); } cur.push([x, y]); } else cur = null; });
      return runs;
    };
    // does the road pass through a place it doesn't connect, or run off the map?
    const badRoute = (pts, ends) => !walk(pts, 50, (x, y) => {
      if (x < 120 || y < 120 || x > W - 120 || y > W - 120) return false;
      if (ends.some(e => sq(e.x - x) + sq(e.y - y) < sq(150))) return true;
      for (const t of towns) if (sq(t.x - x) + sq(t.y - y) < sq(t.r + 70)) return false;
      if (base && x > base.x - 70 && x < base.x + base.w + 70 && y > base.y - 70 && y < base.y + base.h + 70) return false;
      return true;
    });
    const BW = 104;
    const makeBridge = run => {
      const m = run[(run.length / 2) | 0], info = riverE(m[0], m[1]);
      const P = rivers[info.r].pts, a = P[info.k], b = P[info.k + 1];
      let dx = b[0] - a[0], dy = b[1] - a[1];
      const l = Math.sqrt(dx * dx + dy * dy); dx /= l; dy /= l;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 0.8) return null;          // too diagonal for a straight crossing
      const horiz = Math.abs(dy) > Math.abs(dx);                            // river runs north-south: the deck spans east-west
      const cx = Math.round(m[0]), cy = Math.round(m[1]);
      if (horiz) {
        const wet = x => riverE(x, cy).e < 30 || riverE(x, cy - BW / 2).e < 14 || riverE(x, cy + BW / 2).e < 14;
        let x0 = cx, x1 = cx;
        while (wet(x0) && cx - x0 < 700) x0 -= 10;
        while (wet(x1) && x1 - cx < 700) x1 += 10;
        if (x1 - x0 > 620 || x0 < 250 || x1 > W - 250) return null;
        return { river: info.r, x: x0, y: cy - BW / 2, w: x1 - x0, h: BW, horiz: true, ends: [{ x: x0, y: cy, dx: -1, dy: 0 }, { x: x1, y: cy, dx: 1, dy: 0 }] };
      }
      const wet = y => riverE(cx, y).e < 30 || riverE(cx - BW / 2, y).e < 14 || riverE(cx + BW / 2, y).e < 14;
      let y0 = cy, y1 = cy;
      while (wet(y0) && cy - y0 < 700) y0 -= 10;
      while (wet(y1) && y1 - cy < 700) y1 += 10;
      if (y1 - y0 > 620 || y0 < 250 || y1 > W - 250) return null;
      return { river: info.r, x: cx - BW / 2, y: y0, w: BW, h: y1 - y0, horiz: false, ends: [{ x: cx, y: y0, dx: 0, dy: -1 }, { x: cx, y: y1, dx: 0, dy: 1 }] };
    };
    const routeRoad = (a, b) => {
      for (let tr = 0; tr < 10; tr++) {
        const pts = curve(a, b, tr < 3 ? 1 : 1.7);
        if (badRoute(pts, [a, b])) continue;
        const runs = waterRuns(pts);
        if (!runs.length) return { parts: [pts], bridge: null };
        if (runs.length > 1) continue;
        const br = makeBridge(runs[0]);
        if (!br) continue;
        if (bridges.some(o => Math.abs(o.x + o.w / 2 - br.x - br.w / 2) + Math.abs(o.y + o.h / 2 - br.y - br.h / 2) < 800)) continue;
        const [e0, e1] = br.ends, first = sq(e0.x - a.x) + sq(e0.y - a.y) < sq(e1.x - a.x) + sq(e1.y - a.y);
        const ea = first ? e0 : e1, eb = first ? e1 : e0;
        const p1 = curve(a, ea, 0.6), p2 = curve(eb, b, 0.6);
        if (waterRuns(p1).length || waterRuns(p2).length || badRoute(p1, [a, ea]) || badRoute(p2, [eb, b])) continue;
        return { parts: [p1, p2], bridge: br };
      }
      return null;
    };
    const addRoadSegs = (pts, hw) => {
      for (let k = 0; k < pts.length - 1; k++) {
        rsegs.push([pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], hw]);
        markSeg(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], hw + 30, F_ROAD);
      }
    };
    const buildEdge = (i, j) => {
      const A = nodes[i], B = nodes[j], a = exitFor(A, B.x, B.y), b = exitFor(B, A.x, A.y);
      const rt = routeRoad(a, b);
      if (!rt) return false;
      A.used[a.s] = 1; B.used[b.s] = 1;
      for (const pts of rt.parts) { roads.push({ pts, w: 76, k: 'paved' }); addRoadSegs(pts, 38); }
      if (rt.bridge) {
        const br = rt.bridge;
        delete br.ends;
        bridges.push(br);
        occ.push([br.x, br.y, br.x + br.w, br.y + br.h, 'bridge']);
        markRect(br.x, br.y, br.x + br.w, br.y + br.h, F_ROAD);
        if (br.horiz) { fences.push({ x: br.x, y: br.y, w: br.w, h: 8, k: 'rail' }, { x: br.x, y: br.y + br.h - 8, w: br.w, h: 8, k: 'rail' }); }
        else { fences.push({ x: br.x, y: br.y, w: 8, h: br.h, k: 'rail' }, { x: br.x + br.w - 8, y: br.y, w: 8, h: br.h, k: 'rail' }); }
      }
      return true;
    };
    const built = new Set();
    for (const [i, j] of edges) if (buildEdge(i, j)) built.add(i * 100 + j).add(j * 100 + i);
    // every river should have at least two bridges: add roads between places on opposite banks
    for (let r = 0; r < rivers.length; r++) {
      const want = rivers[r].main ? 2 : 1;
      const pairs = [];
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        if (built.has(i * 100 + j)) continue;
        const d = sq(nodes[i].x - nodes[j].x) + sq(nodes[i].y - nodes[j].y);
        if (d < sq(4200)) pairs.push([d, i, j]);
      }
      pairs.sort((p, q) => p[0] - q[0]);
      for (const [, i, j] of pairs) {
        if (bridges.filter(b => b.river === r).length >= want) break;
        const runs = waterRuns([[nodes[i].x, nodes[i].y], [nodes[j].x, nodes[j].y]]);
        if (runs.length !== 1 || riverE(runs[0][0][0], runs[0][0][1]).r !== r) continue;
        const nb = bridges.length;
        if (buildEdge(i, j)) { built.add(i * 100 + j).add(j * 100 + i); if (bridges.length === nb) continue; }
      }
      // still short: a country road straight across the river, joined to the nearest place on each bank
      const P = rivers[r].pts;
      for (let tries = 0; tries < 30 && bridges.filter(b => b.river === r).length < want; tries++) {
        const k = 3 + ((R() * (P.length - 6)) | 0), p = P[k], q = P[k + 1];
        if (p[3] || q[3]) continue;
        let dx = q[0] - p[0], dy = q[1] - p[1];
        const l = Math.sqrt(dx * dx + dy * dy) || 1; dx /= l; dy /= l;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 0.85) continue;
        if (bridges.some(o => Math.abs(o.x + o.w / 2 - p[0]) + Math.abs(o.y + o.h / 2 - p[1]) < 1300)) continue;
        // cross square to the river's main axis so the deck is straight
        const ax = Math.abs(dx) > Math.abs(dy) ? 0 : 1, ay = 1 - ax;
        const e1 = { x: Math.round(p[0] - ax * 620), y: Math.round(p[1] - ay * 620), dx: ax, dy: ay }, e2 = { x: Math.round(p[0] + ax * 620), y: Math.round(p[1] + ay * 620), dx: -ax, dy: -ay };
        if (e1.x < 300 || e1.y < 300 || e2.x > W - 300 || e2.y > W - 300) continue;
        const rt = routeRoad(e1, e2);
        if (!rt || !rt.bridge || rt.bridge.river !== r) continue;
        if (rt.parts.some(pts => !walk(pts, 40, (x, y) => !resHit(x - 30, y - 30, x + 30, y + 30, F_BUILD | F_TOWN | F_BASE | F_FIELD)))) continue;
        for (const pts of rt.parts) { roads.push({ pts, w: 70, k: 'paved' }); addRoadSegs(pts, 35); }
        const br = rt.bridge;
        delete br.ends;
        bridges.push(br);
        occ.push([br.x, br.y, br.x + br.w, br.y + br.h, 'bridge']);
        markRect(br.x, br.y, br.x + br.w, br.y + br.h, F_ROAD);
        if (br.horiz) fences.push({ x: br.x, y: br.y, w: br.w, h: 8, k: 'rail' }, { x: br.x, y: br.y + br.h - 8, w: br.w, h: 8, k: 'rail' });
        else fences.push({ x: br.x, y: br.y, w: 8, h: br.h, k: 'rail' }, { x: br.x + br.w - 8, y: br.y, w: 8, h: br.h, k: 'rail' });
        // join each end to the nearest place on its side
        for (const e of [e1, e2]) {
          let best = null, bd = sq(2600);
          for (const n of nodes) {
            const d = sq(n.x - e.x) + sq(n.y - e.y);
            if (d < bd && !waterRuns([[n.x, n.y], [e.x, e.y]]).length) { bd = d; best = n; }
          }
          if (!best) continue;
          const ex = exitFor(best, e.x, e.y), back = { x: e.x, y: e.y, dx: -e.dx, dy: -e.dy };
          const pts = curve(ex, back, 0.5);
          if (waterRuns(pts).length || badRoute(pts, [ex, back])) continue;
          best.used[ex.s] = 1;
          roads.push({ pts, w: 70, k: 'paved' }); addRoadSegs(pts, 35);
        }
      }
    }
    // fords: stretches where the whole river is shallow enough to wade across
    for (const rv of rivers) {
      const P = rv.pts, n = P.length;
      if (n < 14) continue;
      for (let f = 0, tries = 0; f < (rv.main ? 2 : 1) && tries < 40; tries++) {
        const k = 5 + ((R() * (n - 11)) | 0), x = P[k][0], y = P[k][1];
        if (x < 300 || y < 300 || x > W - 300 || y > W - 300 || P[k][3] || P[k - 1][3] || P[k + 1][3]) continue;
        if (bridges.some(b => sq(b.x + b.w / 2 - x) + sq(b.y + b.h / 2 - y) < sq(850))) continue;
        if (rsegs.some(s => segDist(x, y, s[0], s[1], s[2], s[3]) < 450)) continue;
        if (rivers.length > 1 && !rv.main && k > n - 6) continue;
        P[k - 1][3] = P[k][3] = P[k + 1][3] = 1; f++;
      }
    }

    // =============================================================== buildings
    // kind: house hut big shop warehouse barn shed hangar barracks cmd ruin
    function addBuilding(x, y, w, h, o) {
      x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
      const bi = buildings.length;
      const b = { x, y, w, h, wood: !!o.wood, kind: o.kind || 'house', mil: o.mil ? 1 : 0, ruin: o.ruin ? 1 : 0, town: o.town == null ? -1 : o.town };
      buildings.push(b);
      occ.push([x, y, x + w, y + h, 'b']);
      markRect(x - 40, y - 40, x + w + 40, y + h + 40, F_BUILD);
      const w0 = walls.length;
      const horizLong = w >= h, L = horizLong ? w : h, D = horizLong ? h : w;
      const splits = [];
      if (o.split && L >= 300) {
        if (o.split === 2 && L >= 480) splits.push(Math.round(L * rr(0.3, 0.36)), Math.round(L * rr(0.64, 0.7)));
        else splits.push(Math.round(L * rr(0.38, 0.62)));
      }
      // openings for each side: 0 top, 1 bottom, 2 left, 3 right
      const ops = [[], [], [], []];
      const doorSides = [];
      if (o.front != null && o.front >= 0) doorSides.push(o.front);
      for (const s of shuffle([0, 1, 2, 3])) if (doorSides.length < (o.ndoors || 2) && !doorSides.includes(s)) doorSides.push(s);
      for (const s of doorSides) ops[s].push({ k: 'door', g: o.doorW || DOOR });
      for (let s = 0; s < 4; s++) {
        const len = s < 2 ? w : h, nWin = len >= 380 ? 2 : 1;
        for (let k = 0; k < nWin; k++) if (R() < (o.win == null ? 0.62 : o.win)) ops[s].push({ k: 'win', g: WIN });
      }
      const seg = (horiz, sx, sy, len) => {
        if (len > 2) walls.push(horiz ? { x: sx, y: sy, w: len, h: T, wood: b.wood, b: bi } : { x: sx, y: sy, w: T, h: len, wood: b.wood, b: bi });
      };
      const side = (s, horiz, sx, sy, len) => {
        const forb = [];
        if (horiz === horizLong) for (const sp of splits) forb.push([sp - 50, sp + T + 50]);
        const placed = [];
        for (const op of ops[s]) {
          for (let tries = 0; tries < 14; tries++) {
            const room = len - 2 * T - 48 - op.g;
            if (room <= 0) break;
            const a = Math.round(T + 24 + R() * room);
            if (forb.some(f => a < f[1] && a + op.g > f[0]) || placed.some(p => a < p.a + p.g + 36 && a + op.g > p.a - 36)) continue;
            placed.push({ a, g: op.g, k: op.k });
            break;
          }
        }
        placed.sort((p, q) => p.a - q.a);
        let cur = 0;
        for (const p of placed) {
          seg(horiz, horiz ? sx + cur : sx, horiz ? sy : sy + cur, p.a - cur);
          const r = horiz ? { x: sx + p.a, y: sy, w: p.g, h: T } : { x: sx, y: sy + p.a, w: T, h: p.g };
          if (!o.ruin) {
            if (p.k === 'door') doors.push({ x: r.x, y: r.y, w: r.w, h: r.h, horiz, open: false, b: bi });
            else windows.push({ x: r.x, y: r.y, w: r.w, h: r.h, b: bi });
          }
          cur = p.a + p.g;
        }
        seg(horiz, horiz ? sx + cur : sx, horiz ? sy : sy + cur, len - cur);
      };
      side(0, true, x, y, w);
      side(1, true, x, y + h - T, w);
      side(2, false, x, y, h);
      side(3, false, x + w - T, y, h);
      // interior walls across the short axis, each with a doorway
      for (const sp of splits) {
        const gap = 92, inner = D - 2 * T, ga = Math.round(24 + R() * Math.max(0, inner - gap - 48));
        if (horizLong) { seg(false, x + sp, y + T, ga); seg(false, x + sp, y + T + ga + gap, inner - ga - gap); }
        else { seg(true, x + T, y + sp, ga); seg(true, x + T + ga + gap, y + sp, inner - ga - gap); }
      }
      // ruins: break the walls into crumbling chunks of different heights
      if (o.ruin) {
        const mine = walls.splice(w0);
        for (const wl of mine) {
          const horiz = wl.w > wl.h, len = horiz ? wl.w : wl.h;
          let a = 0;
          while (a < len) {
            const c = Math.round(Math.min(len - a, 30 + R() * 90));
            if (R() > 0.32 || c < 24) {
              const hv = Math.round(22 + R() * 66);
              walls.push(horiz ? { x: wl.x + a, y: wl.y, w: c, h: wl.h, b: bi, k: 'ruin', hv } : { x: wl.x, y: wl.y + a, w: wl.w, h: c, b: bi, k: 'ruin', hv });
            }
            a += c;
          }
        }
      }
      return b;
    }
    const sideOfDoor = (b, d) => (d.y === b.y ? 0 : d.y === b.y + b.h - T ? 1 : d.x === b.x ? 2 : 3);

    // fences and low walls: picket / chain / rail are fences (block movement, not bullets); stone / cwall / conc are walls
    const fenceSeg = (horiz, x, y, len, k, th) => {
      if (len < 10) return;
      x = Math.round(x); y = Math.round(y); len = Math.round(len);
      const o = horiz ? { x, y, w: len, h: th } : { x, y, w: th, h: len };
      if (k === 'stone' || k === 'cwall' || k === 'conc') { o.k = k; o.b = -1; walls.push(o); } else { o.k = k; fences.push(o); }
    };
    // a rectangle of fence with gaps; gaps maps a side (0 top, 1 bottom, 2 left, 3 right) to the gap centre (world coordinate along it)
    const enclose = (x0, y0, x1, y1, k, gaps, G) => {
      const th = k === 'stone' || k === 'cwall' ? 22 : k === 'conc' ? 24 : 6;
      const run = (s, horiz, x, y, len) => {
        const g = gaps[s];
        if (g == null) { fenceSeg(horiz, x, y, len, k, th); return; }
        const a = Math.max(12, Math.min(len - G - 12, g - (horiz ? x : y) - G / 2));
        fenceSeg(horiz, x, y, a, k, th);
        if (horiz) fenceSeg(true, x + a + G, y, len - a - G, k, th); else fenceSeg(false, x, y + a + G, len - a - G, k, th);
      };
      run(0, true, x0, y0, x1 - x0);
      run(1, true, x0, y1 - th, x1 - x0);
      run(2, false, x0, y0 + th, y1 - y0 - 2 * th);
      run(3, false, x1 - th, y0 + th, y1 - y0 - 2 * th);
      markRect(x0 - 24, y0 - 24, x1 + 24, y1 + 24, F_OBJ | F_FLAT);
    };
    const randGaps = (x0, y0, x1, y1, n) => {
      const g = {};
      for (const s of shuffle([0, 1, 2, 3]).slice(0, n)) g[s] = s < 2 ? rr(x0 + 120, x1 - 120) : rr(y0 + 120, y1 - 120);
      return g;
    };

    // =============================================================== military base
    if (base) {
      const B = base, bx = B.x, by = B.y, bw = B.w, bh = B.h, node = nodes[0];
      occ.push([bx - 40, by - 40, bx + bw + 40, by + bh + 40, 'base']);
      markRect(bx - 60, by - 60, bx + bw + 60, by + bh + 60, F_BASE);
      labels.push({ name: B.name, x: bx + bw / 2, y: by + bh / 2, k: 'base' });
      fields.push({ x: bx, y: by, w: bw, h: bh, k: 'pad' });
      const used = Object.keys(node.used);
      if (used.length < 2) { const two = R() < 0.5 ? ['N', 'S'] : ['W', 'E']; for (const s of two) node.used[s] = 1; }
      const GATE = 220, gx = bx + bw / 2, gy = by + bh / 2;
      enclose(bx, by, bx + bw, by + bh, 'conc', { 0: node.used.N ? gx : null, 1: node.used.S ? gx : null, 2: node.used.W ? gy : null, 3: node.used.E ? gy : null }, GATE);
      // a chicane of concrete barriers on the road outside each gate
      const jer = (x, y, w, h) => { walls.push({ x: Math.round(x), y: Math.round(y), w, h, k: 'jersey', b: -1 }); markRect(x, y, x + w, y + h, F_OBJ); };
      if (node.used.N) { jer(gx - 112, by - 150, 100, 20); jer(gx + 12, by - 240, 100, 20); }
      if (node.used.S) { jer(gx - 112, by + bh + 130, 100, 20); jer(gx + 12, by + bh + 220, 100, 20); }
      if (node.used.W) { jer(bx - 150, gy - 112, 20, 100); jer(bx - 240, gy + 12, 20, 100); }
      if (node.used.E) { jer(bx + bw + 130, gy - 112, 20, 100); jer(bx + bw + 220, gy + 12, 20, 100); }
      // the inside is laid out in a 1600 x 1200 frame, turned a quarter if the base stands upright
      const tr = B.tr;
      const at = (u, v, w, h) => (tr ? [bx + v, by + u, h, w] : [bx + u, by + v, w, h]);
      const sideMap = tr ? [2, 3, 0, 1] : [0, 1, 2, 3];
      const bld = (u, v, w, h, o) => { const [x, y, ww, hh] = at(u, v, w, h); return addBuilding(x, y, ww, hh, Object.assign({}, o, { front: sideMap[o.front], mil: 1 })); };
      bld(110, 100, 600, 380, { kind: 'hangar', ndoors: 2, front: 1, doorW: 150, win: 0.5 });
      bld(860, 100, 600, 380, { kind: 'hangar', ndoors: 2, front: 1, doorW: 150, win: 0.5 });
      bld(640, 560, 340, 250, { kind: 'cmd', ndoors: 2, front: 0, split: 1, win: 0.95 });
      for (const u of [110, 600, 1090]) bld(u, 900, 380, 200, { kind: 'barracks', ndoors: 2, front: 0, split: 1, win: 0.95 });
      const put = (u, v, w, h, k, extra) => { const [x, y, ww, hh] = at(u, v, w, h); walls.push(Object.assign({ x, y, w: ww, h: hh, k, b: -1 }, extra || {})); };
      for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) if (R() > 0.2) put(130 + i * 200, 560 + j * 104, 140, 56, 'cont', { c: (R() * 4) | 0, st: R() < 0.4 ? 1 : 0 });
      // sandbag emplacements: a U open to the north
      for (const [u, v] of [[1110, 560], [1310, 590], [1170, 745]]) { put(u, v + 70, 110, 24, 'sand'); put(u, v, 24, 70, 'sand'); put(u + 86, v, 24, 70, 'sand'); }
      put(1330, 770, 150, 64, 'truck', { c: 0 });
      put(500, 820, 48, 48, 'crate'); put(560, 830, 48, 48, 'crate'); put(1010, 600, 48, 48, 'crate');
      // watchtowers in the corners: four legs you can walk between, a lookout on top
      for (const [u, v] of [[34, 34], [1496, 34], [34, 1096], [1496, 1096]]) {
        const [x, y, s] = at(u, v, 70, 70);
        for (const [ox, oy] of [[6, 6], [64, 6], [6, 64], [64, 64]]) circles.push({ x: x + ox, y: y + oy, r: 7, k: 'p' });
        map.props.push({ k: 'tower', x: x + s / 2, y: y + s / 2 });
      }
    }

    // =============================================================== towns: a street grid with houses, shops and warehouses along it
    const DIMS = {
      hut: [170, 220, 150, 190], house: [230, 320, 200, 260], big: [340, 460, 260, 330], shop: [300, 420, 220, 280],
      warehouse: [480, 600, 300, 370], barn: [380, 460, 270, 330], shed: [150, 190, 130, 160],
    };
    const pickType = (kind, d) => {
      const r = R();
      if (kind === 'city') return d < 0.5 ? (r < 0.34 ? 'shop' : r < 0.64 ? 'big' : r < 0.74 ? 'warehouse' : 'house') : (r < 0.45 ? 'house' : r < 0.7 ? 'big' : r < 0.85 ? 'warehouse' : 'shop');
      if (kind === 'town') return r < 0.5 ? 'house' : r < 0.74 ? 'big' : r < 0.88 ? 'shop' : 'warehouse';
      return r < 0.35 ? 'hut' : r < 0.85 ? 'house' : r < 0.95 ? 'big' : 'barn';
    };
    const yard = (b, front, sb) => {
      if (!(b.kind === 'house' || b.kind === 'hut' || b.kind === 'big') || R() > 0.45) return;
      const m = Math.round(rr(38, 64)), fm = Math.max(14, Math.min(m, sb - 8));
      let x0 = b.x - m, y0 = b.y - m, x1 = b.x + b.w + m, y1 = b.y + b.h + m;
      if (front === 0) y0 = b.y - fm; if (front === 1) y1 = b.y + b.h + fm; if (front === 2) x0 = b.x - fm; if (front === 3) x1 = b.x + b.w + fm;
      for (const o of occ) {
        if (o[0] === b.x && o[1] === b.y && o[4] === 'b') continue;
        if (x0 - 8 < o[2] && x1 + 8 > o[0] && y0 - 8 < o[3] && y1 + 8 > o[1]) return;
      }
      if (nearRoad(x0, y0, x1, y1, 8) || resHit(x0, y0, x1, y1, F_WATER)) return;
      const bi = buildings.indexOf(b), fd = doors.find(d => d.b === bi && sideOfDoor(b, d) === front);
      const gc = fd ? (front < 2 ? fd.x + fd.w / 2 : fd.y + fd.h / 2) : (front < 2 ? (x0 + x1) / 2 : (y0 + y1) / 2);
      const gaps = { [front]: gc };
      if (R() < 0.5) { const back = [1, 0, 3, 2][front]; gaps[back] = back < 2 ? rr(x0 + 60, x1 - 60) : rr(y0 + 60, y1 - 60); }
      enclose(x0, y0, x1, y1, 'picket', gaps, 96);
      occ.push([x0, y0, x1, y1, 'yard']);
    };
    towns.forEach((t, ti) => {
      const { x: cx, y: cy, r, kind } = t, node = nodes.find(n => n.town === t);
      labels.push({ name: t.name, x: cx, y: cy, k: kind });
      markCircle(cx, cy, r + 80, F_TOWN);
      const streets = [];
      const surf = kind === 'village' ? 'dirt' : 'paved';
      const street = (horiz, c, a0, a1, hw) => {
        a0 = Math.round(a0); a1 = Math.round(a1); c = Math.round(c);
        const rc = horiz ? [a0, c - hw, a1, c + hw] : [c - hw, a0, c + hw, a1];
        streets.push({ horiz, c, a0, a1, hw });
        roads.push({ pts: horiz ? [[a0, c], [a1, c]] : [[c, a0], [c, a1]], w: hw * 2, k: surf, street: 1 });
        occ.push([rc[0], rc[1], rc[2], rc[3], 'street']);
        markRect(rc[0], rc[1], rc[2], rc[3], F_ROAD);
      };
      const hwMain = kind === 'city' ? 42 : kind === 'town' ? 37 : 31;
      street(true, cy, cx - r, cx + r, hwMain);
      if (kind !== 'village' || node.used.N || node.used.S || R() < 0.7) street(false, cx, cy - (kind === 'village' && !node.used.N ? r * 0.6 : r), cy + (kind === 'village' && !node.used.S ? r * 0.6 : r), hwMain - 2);
      if (kind === 'city') {
        for (const o of [-500, 500]) street(true, cy + o, cx - r * 0.8, cx + r * 0.8, 32);
        for (const o of [-540, 540]) street(false, cx + o, cy - r * 0.8, cy + r * 0.8, 32);
      } else if (kind === 'town') {
        const o1 = R() < 0.5 ? -420 : 420, o2 = R() < 0.5 ? -440 : 440;
        street(true, cy + o1, cx - r * 0.74, cx + r * 0.74, 30);
        if (R() < 0.6) street(false, cx + o2, cy - r * 0.74, cy + r * 0.74, 30);
      }
      for (const st of streets) for (const sd of [-1, 1]) {
        let a = st.a0 + 30;
        while (a < st.a1 - 110) {
          const ax = st.horiz ? a : st.c, ay = st.horiz ? st.c : a;
          const first = pickType(kind, Math.sqrt(sq(ax - cx) + sq(ay - cy)) / r);
          let placed = 0;
          // try the planned building, then smaller ones, before moving along
          for (const ty of [first, first, kind === 'city' ? 'house' : 'hut', 'hut']) {
            const dim = DIMS[ty], shrink = placed === 0 && ty === first ? 1 : 0;
            const len = Math.round(shrink ? rr(dim[0], dim[1]) : dim[0]), dep = Math.round(shrink ? rr(dim[2], dim[3]) : dim[2]), sb = Math.round(rr(26, 50));
            let x, y, w, h, front;
            if (st.horiz) { x = a; w = len; h = dep; y = sd < 0 ? st.c - st.hw - sb - dep : st.c + st.hw + sb; front = sd < 0 ? 1 : 0; }
            else { y = a; h = len; w = dep; x = sd < 0 ? st.c - st.hw - sb - dep : st.c + st.hw + sb; front = sd < 0 ? 3 : 2; }
            const inTown = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].every(p => sq(p[0] - cx) + sq(p[1] - cy) < sq(r * 1.12));
            if (!inTown || !free(x, y, x + w, y + h, 22, F_BASE) || occHit(x - 46, y - 46, x + w + 46, y + h + 46, ['b', 'yard'])) continue;
            const wood = ty === 'barn' || (ty !== 'shop' && R() < 0.22);
            const nd = ty === 'hut' ? (R() < 0.5 ? 1 : 2) : ty === 'warehouse' ? 2 : 2 + (len > 380 && R() < 0.4 ? 1 : 0);
            const b = addBuilding(x, y, w, h, {
              kind: ty, wood, front, ndoors: nd, town: ti, split: ty === 'big' || (ty === 'shop' && len > 360) ? 1 : 0,
              win: ty === 'warehouse' ? 0.35 : ty === 'shop' ? 0.85 : 0.62, doorW: ty === 'warehouse' || ty === 'barn' ? 104 : DOOR,
            });
            yard(b, front, sb);
            a += len + Math.round(rr(40, 90));
            placed = 1;
            break;
          }
          if (!placed) a += 30;
        }
      }
      // cars parked along the streets
      for (const st of streets) {
        const n = (R() * (kind === 'village' ? 2 : 4)) | 0;
        for (let i = 0; i < n; i++) {
          const a = rr(st.a0 + 60, st.a1 - 160), sd = R() < 0.5 ? -1 : 1;
          let x, y, w, h;
          if (st.horiz) { w = 96; h = 46; x = a; y = sd < 0 ? st.c - st.hw + 4 : st.c + st.hw - 4 - h; }
          else { w = 46; h = 96; y = a; x = sd < 0 ? st.c - st.hw + 4 : st.c + st.hw - 4 - w; }
          let clash = 0;
          for (const o of occ) if (o[4] === 'street' && x < o[2] + 30 && x + w > o[0] - 30 && y < o[3] + 30 && y + h > o[1] - 30) clash++;
          if (clash > 1 || walls.some(o => o.k === 'car' && x < o.x + o.w + 30 && x + w > o.x - 30 && y < o.y + o.h + 30 && y + h > o.y - 30)) continue;
          walls.push({ x: Math.round(x), y: Math.round(y), w, h, k: 'car', b: -1, c: (R() * 6) | 0 });
        }
      }
    });

    // =============================================================== farms and fields
    const addField = (x, y, w, h, kind) => {
      x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
      fields.push({ x, y, w, h, k: kind });
      occ.push([x - 18, y - 18, x + w + 18, y + h + 18, 'field']);
      markRect(x, y, x + w, y + h, F_FIELD);
      const r = R(), k = r < 0.42 ? 'picket' : r < 0.74 ? 'stone' : null;
      if (k) enclose(x - 16, y - 16, x + w + 16, y + h + 16, k, randGaps(x, y, x + w, y + h, 2 + (R() < 0.4 ? 1 : 0)), 110);
      if (kind === 'wheat') {
        const n = 3 + ((R() * 6) | 0);
        for (let i = 0, tries = 0; i < n && tries < 40; tries++) {
          const bx = rr(x + 70, x + w - 70), by = rr(y + 70, y + h - 70);
          if (circles.some(c => c.k === 'h' && sq(c.x - bx) + sq(c.y - by) < sq(90))) continue;
          circles.push({ x: Math.round(bx), y: Math.round(by), r: 24, k: 'h' }); i++;
        }
      }
    };
    const cropKind = () => (R() < BI.corn ? 'corn' : 'wheat');
    const farmNames = shuffle(FARM_NAMES.slice());
    const nFarms = 3 + ((R() * 3) | 0);
    for (let f = 0, tries = 0; f < nFarms && tries < 400; tries++) {
      const x = Math.round(rr(600, W - 600)), y = Math.round(rr(600, W - 600));
      if (labels.some(l => sq(l.x - x) + sq(l.y - y) < sq(1350))) continue;
      const hw = Math.round(rr(230, 290)), hh = Math.round(rr(200, 240)), bw = Math.round(rr(380, 450)), bh = Math.round(rr(270, 320));
      const hx = x - 60 - hw, hy = y - hh / 2, bx = x + 60, by = y - bh / 2;
      const yx0 = hx - 70, yy0 = y - Math.max(hh, bh) / 2 - 80, yx1 = bx + bw + 70, yy1 = y + Math.max(hh, bh) / 2 + 80;
      if (!free(yx0, yy0, yx1, yy1, 40, F_TOWN | F_BASE)) continue;
      addBuilding(hx, hy, hw, hh, { kind: 'house', ndoors: 2, win: 0.7 });
      addBuilding(bx, by, bw, bh, { kind: 'barn', wood: true, ndoors: 2, doorW: 112, win: 0.3 });
      if (R() < 0.75) enclose(yx0, yy0, yx1, yy1, 'picket', randGaps(yx0, yy0, yx1, yy1, 2), 110);
      occ.push([yx0, yy0, yx1, yy1, 'yard']);
      labels.push({ name: farmNames[f % farmNames.length], x, y, k: 'farm' });
      // fields on the free sides of the farmyard
      for (const s of shuffle([0, 1, 2, 3])) {
        const fw = rr(520, 820), fh = rr(460, 760);
        let fx, fy;
        if (s === 0) { fx = x - fw / 2 + rr(-150, 150); fy = yy0 - 70 - fh; }
        else if (s === 1) { fx = x - fw / 2 + rr(-150, 150); fy = yy1 + 70; }
        else if (s === 2) { fx = yx0 - 70 - fw; fy = y - fh / 2 + rr(-150, 150); }
        else { fx = yx1 + 70; fy = y - fh / 2 + rr(-150, 150); }
        if (free(fx, fy, fx + fw, fy + fh, 40, F_TOWN | F_BASE)) addField(fx, fy, fw, fh, cropKind());
      }
      f++;
    }
    // fields out on their own
    for (let f = 0, tries = 0, n = 4 + ((R() * 4) | 0); f < n && tries < 300; tries++) {
      const fw = rr(520, 900), fh = rr(420, 760), x = rr(200, W - 200 - fw), y = rr(200, W - 200 - fh);
      if (!free(x, y, x + fw, y + fh, 50, F_TOWN | F_BASE)) continue;
      addField(x, y, fw, fh, cropKind()); f++;
    }

    // =============================================================== walled compounds, ruins, sheds
    for (let c = 0, tries = 0, n = 3 + ((R() * 3) | 0); c < n && tries < 300; tries++) {
      const s = Math.round(rr(470, 600)), x = Math.round(rr(200, W - 200 - s)), y = Math.round(rr(200, W - 200 - s));
      if (!free(x, y, x + s, y + s, 50, F_TOWN | F_BASE)) continue;
      const hw = Math.round(rr(230, Math.min(320, s - 210))), hh = Math.round(rr(200, Math.min(260, s - 220)));
      const hx = x + Math.round(rr(70, s - 70 - hw)), hy = y + Math.round(rr(70, s - 70 - hh));
      addBuilding(hx, hy, hw, hh, { kind: 'house', ndoors: 2, win: 0.7 });
      enclose(x, y, x + s, y + s, 'cwall', randGaps(x, y, x + s, y + s, 1 + (R() < 0.6 ? 1 : 0)), 104);
      occ.push([x, y, x + s, y + s, 'yard']);
      c++;
    }
    for (let c = 0, tries = 0, n = 3 + ((R() * 2) | 0); c < n && tries < 300; tries++) {
      const w = rr(260, 420), h = rr(220, 320), x = rr(200, W - 200 - w), y = rr(200, W - 200 - h);
      if (!free(x, y, x + w, y + h, 70, F_TOWN | F_BASE)) continue;
      addBuilding(x, y, w, h, { kind: 'ruin', ruin: 1, ndoors: 2, win: 0.8, split: R() < 0.5 ? 1 : 0 });
      c++;
    }
    for (let c = 0, tries = 0, n = 6 + ((R() * 5) | 0); c < n && tries < 400; tries++) {
      const w = rr(150, 190), h = rr(130, 160), x = rr(200, W - 200 - w), y = rr(200, W - 200 - h);
      if (!free(x, y, x + w, y + h, 70, F_TOWN | F_BASE)) continue;
      addBuilding(x, y, w, h, { kind: 'shed', wood: true, ndoors: 1, win: 0.5 });
      c++;
    }

    // =============================================================== hills and rock formations
    for (let i = 0, n = 16 + ((R() * 9) | 0); i < n; i++) map.hills.push({ x: Math.round(rr(0, W)), y: Math.round(rr(0, W)), r: Math.round(rr(450, 1100)), h: Math.round(rr(45, 125)) });
    let nForm = 0;
    const formation = (x, y) => {
      if (x < 300 || y < 300 || x > W - 300 || y > W - 300) return;
      if (resHit(x - 170, y - 170, x + 170, y + 170, F_WATER | F_ROAD | F_BUILD | F_FIELD | F_TOWN | F_BASE | F_OBJ)) return;
      nForm++;
      const n = 4 + ((R() * 5) | 0), mine = [];
      for (let k = 0, tries = 0; k < n && tries < 40; tries++) {
        const a = R() * TAU, d = 20 + R() * 120, r = Math.round(30 + R() * 42);
        const rx = Math.round(x + dcos(a) * d), ry = Math.round(y + dsin(a) * d);
        if (mine.some(c => sq(c.x - rx) + sq(c.y - ry) < sq((c.r + r) * 0.6))) continue;
        const c = { x: rx, y: ry, r, k: 'r', big: 1 };
        mine.push(c); circles.push(c); k++;
      }
      markCircle(x, y, 240, F_OBJ);
    };
    for (const hl of map.hills) if (R() < 0.62) formation(hl.x + rr(-0.25, 0.25) * hl.r, hl.y + rr(-0.25, 0.25) * hl.r);
    for (let i = 0; i < 80 && nForm < 14; i++) formation(rr(0, W), rr(0, W));

    // wrecked cars along the roads
    const interRoads = roads.filter(r => !r.street);
    for (let i = 0, tries = 0; interRoads.length && i < 20 && tries < 240; tries++) {
      const rd = pick(interRoads), k = (R() * (rd.pts.length - 1)) | 0, a = rd.pts[k], b = rd.pts[k + 1], t = R();
      let dx = b[0] - a[0], dy = b[1] - a[1];
      const l = Math.sqrt(dx * dx + dy * dy) || 1; dx /= l; dy /= l;
      const sd = R() < 0.5 ? -1 : 1, off = rd.w / 2 + 36;
      const cx = a[0] + (b[0] - a[0]) * t - dy * off * sd, cy = a[1] + (b[1] - a[1]) * t + dx * off * sd;
      const horiz = Math.abs(dx) > Math.abs(dy), w = horiz ? 96 : 46, h = horiz ? 46 : 96;
      const x0 = Math.round(cx - w / 2), y0 = Math.round(cy - h / 2);
      if (resHit(x0 - 20, y0 - 20, x0 + w + 20, y0 + h + 20, F_WATER | F_BUILD | F_FIELD | F_OBJ | F_BASE | F_TOWN)) continue;
      if (nearRoad(x0, y0, x0 + w, y0 + h, 2)) continue;
      walls.push({ x: x0, y: y0, w, h, k: 'car', b: -1, c: (R() * 6) | 0, wreck: 1 });
      markRect(x0, y0, x0 + w, y0 + h, F_OBJ);
      i++;
    }

    // =============================================================== vegetation (its own random stream)
    for (let i = 0, tries = 0, n = 7 + ((RV() * 5) | 0); i < n && tries < 200; tries++) {
      const x = RV() * W, y = RV() * W;
      if (resHit(x - 80, y - 80, x + 80, y + 80, F_TOWN | F_BASE | F_WATER)) continue;
      map.forests.push({ x: Math.round(x), y: Math.round(y), r: Math.round(380 + RV() * 480) }); i++;
    }
    const VMASK = F_WATER | F_ROAD | F_BUILD | F_FIELD | F_BASE | F_OBJ;
    const VH = 120, vgrid = new Map();
    const vkey = (x, y) => Math.floor(y / VH) * 1000 + Math.floor(x / VH);
    const addC = c => { circles.push(c); const k = vkey(c.x, c.y); let l = vgrid.get(k); if (!l) vgrid.set(k, (l = [])); l.push(c); };
    for (const c of circles) { const k = vkey(c.x, c.y); let l = vgrid.get(k); if (!l) vgrid.set(k, (l = [])); l.push(c); }
    const crowded = (x, y, r, gap) => {
      const i0 = Math.floor((x - 200) / VH), i1 = Math.floor((x + 200) / VH), j0 = Math.floor((y - 200) / VH), j1 = Math.floor((y + 200) / VH);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const l = vgrid.get(j * 1000 + i);
        if (l) for (const c of l) if (sq(c.x - x) + sq(c.y - y) < sq(c.r + r + gap)) return true;
      }
      return false;
    };
    const vegOk = (x, y, r, townP) => {
      if (x < 60 || y < 60 || x > W - 60 || y > W - 60) return false;
      if (resHit(x - r - 12, y - r - 12, x + r + 12, y + r + 12, VMASK)) return false;
      if (resHit(x, y, x, y, F_TOWN) && RV() > townP) return false;
      return true;
    };
    for (let i = 0, tries = 0; i < BI.trees && tries < BI.trees * 14; tries++) {
      let x, y, gap;
      if (map.forests.length && RV() < 0.62) {
        const f = map.forests[(RV() * map.forests.length) | 0], a = RV() * TAU, d = Math.sqrt(RV()) * f.r;
        x = f.x + dcos(a) * d; y = f.y + dsin(a) * d; gap = 24;
      } else { x = RV() * W; y = RV() * W; gap = 72; }
      const r = 24 + RV() * 10;
      if (!vegOk(x, y, r, 0.12) || crowded(x, y, r, gap)) continue;
      addC({ x: Math.round(x), y: Math.round(y), r: Math.round(r), k: 't' }); i++;
    }
    for (let i = 0, tries = 0; i < BI.rocks && tries < BI.rocks * 14; tries++) {
      const x = RV() * W, y = RV() * W, r = 22 + RV() * 22;
      if (!vegOk(x, y, r, 0) || crowded(x, y, r, 60)) continue;
      addC({ x: Math.round(x), y: Math.round(y), r: Math.round(r), k: 'r' }); i++;
    }
    const trees = circles.filter(c => c.k === 't');
    for (let i = 0, tries = 0; i < BI.bushes && tries < BI.bushes * 10; tries++) {
      let x, y;
      if (trees.length && RV() < 0.4) { const t = trees[(RV() * trees.length) | 0], a = RV() * TAU, d = 50 + RV() * 50; x = t.x + dcos(a) * d; y = t.y + dsin(a) * d; }
      else { x = RV() * W; y = RV() * W; }
      const r = 30 + RV() * 16;
      if (!vegOk(x, y, r * 0.6, 0.3) || crowded(x, y, r * 0.55, 4)) continue;
      bushes.push({ x: Math.round(x), y: Math.round(y), r: Math.round(r), k: 'b' }); i++;
    }
    // log piles in the woods
    for (let i = 0, tries = 0; map.forests.length && i < 9 && tries < 200; tries++) {
      const f = map.forests[(RV() * map.forests.length) | 0], a = RV() * TAU, d = Math.sqrt(RV()) * f.r * 0.8;
      const horiz = RV() < 0.5, w = horiz ? 104 : 40, h = horiz ? 40 : 104;
      const x = Math.round(f.x + dcos(a) * d - w / 2), y = Math.round(f.y + dsin(a) * d - h / 2);
      if (!vegOk(x + w / 2, y + h / 2, 60, 0) || crowded(x + w / 2, y + h / 2, 60, 10)) continue;
      walls.push({ x, y, w, h, k: 'log', b: -1 });
      addC({ x: x + w / 2, y: y + h / 2, r: 1, k: '-' }); circles.pop();  // reserve the spot for later trees only
      markRect(x, y, x + w, y + h, F_OBJ);
      i++;
    }

    // =============================================================== barrels and crates
    const BR = S.BARREL_R;
    const rectClear = (x0, y0, x1, y1) => {
      if (x0 < 60 || y0 < 60 || x1 > W - 60 || y1 > W - 60 || resHit(x0, y0, x1, y1, F_WATER)) return false;
      for (const b of buildings) if (x0 < b.x + b.w + 14 && x1 > b.x - 14 && y0 < b.y + b.h + 14 && y1 > b.y - 14) return false;
      for (const d of doors) if (sq(d.x + d.w / 2 - (x0 + x1) / 2) + sq(d.y + d.h / 2 - (y0 + y1) / 2) < sq(125)) return false;
      for (const c of circles) if (c.x + c.r + 30 > x0 && c.x - c.r - 30 < x1 && c.y + c.r + 30 > y0 && c.y - c.r - 30 < y1) return false;
      for (const w of walls) if (x0 < w.x + w.w + 20 && x1 > w.x - 20 && y0 < w.y + w.h + 20 && y1 > w.y - 20) return false;
      for (const f of fences) if (x0 < f.x + f.w + 20 && x1 > f.x - 20 && y0 < f.y + f.h + 20 && y1 > f.y - 20) return false;
      for (const b of barrels) if (x0 < b.x + BR + 2 && x1 > b.x - BR - 2 && y0 < b.y + BR + 2 && y1 > b.y - BR - 2) return false;
      return !nearRoad(x0, y0, x1, y1, 4);
    };
    for (const b of buildings) {
      if (b.ruin || R() > 0.45) continue;
      const side = (R() * 4) | 0, n = 1 + ((R() * 3) | 0), off = BR + 16, along = 0.15 + R() * 0.7;
      for (let k = 0; k < n; k++) {
        const s = k * (BR * 2 + 2);
        let x, y;
        if (side === 0) { x = b.x + b.w * along + s; y = b.y - off; }
        else if (side === 1) { x = b.x + b.w * along + s; y = b.y + b.h + off; }
        else if (side === 2) { x = b.x - off; y = b.y + b.h * along + s; }
        else { x = b.x + b.w + off; y = b.y + b.h * along + s; }
        x = Math.round(x); y = Math.round(y);
        const near = buildings.some(o => o !== b && x > o.x - BR - 14 && x < o.x + o.w + BR + 14 && y > o.y - BR - 14 && y < o.y + o.h + BR + 14);
        const bb = { x0: x - BR, y0: y - BR, x1: x + BR, y1: y + BR };
        if (near || !(bb.x0 > 60 && bb.y0 > 60 && bb.x1 < W - 60 && bb.y1 < W - 60)) continue;
        if (doors.some(d => sq(d.x + d.w / 2 - x) + sq(d.y + d.h / 2 - y) < sq(120))) continue;
        if (circles.some(c => sq(c.x - x) + sq(c.y - y) < sq(c.r + BR + 30))) continue;
        if (barrels.some(o => sq(o.x - x) + sq(o.y - y) < sq(BR * 2 + 1))) continue;
        if (walls.some(w => w.b === -1 && bb.x0 < w.x + w.w + 6 && bb.x1 > w.x - 6 && bb.y0 < w.y + w.h + 6 && bb.y1 > w.y - 6)) continue;
        if (fences.some(f => bb.x0 < f.x + f.w + 6 && bb.x1 > f.x - 6 && bb.y0 < f.y + f.h + 6 && bb.y1 > f.y - 6)) continue;
        if (resHit(x, y, x, y, F_WATER)) continue;
        barrels.push({ x, y, r: BR });
      }
    }
    for (let i = 0, tries = 0; i < 36 && tries < 900; tries++) {
      const x = Math.round(80 + R() * (W - 160)), y = Math.round(80 + R() * (W - 160));
      if (!resHit(x - 300, y - 300, x + 300, y + 300, F_ROAD | F_TOWN | F_BASE)) continue;  // near roads and places
      if (!rectClear(x - BR, y - BR, x + BR, y + BR) || bushes.some(b => sq(b.x - x) + sq(b.y - y) < sq(b.r + BR))) continue;
      barrels.push({ x, y, r: BR }); i++;
    }
    // supply crates beside warehouses, barns and hangars
    for (const b of buildings) {
      if (!(b.kind === 'warehouse' || b.kind === 'barn' || b.kind === 'hangar') || R() > 0.6) continue;
      const side = (R() * 4) | 0, n = 1 + ((R() * 3) | 0), along = 0.15 + R() * 0.6;
      for (let k = 0; k < n; k++) {
        const s = k * 54;
        let x, y;
        if (side === 0) { x = b.x + b.w * along + s; y = b.y - 70; }
        else if (side === 1) { x = b.x + b.w * along + s; y = b.y + b.h + 22; }
        else if (side === 2) { x = b.x - 70; y = b.y + b.h * along + s; }
        else { x = b.x + b.w + 22; y = b.y + b.h * along + s; }
        x = Math.round(x); y = Math.round(y);
        if (!rectClear(x, y, x + 48, y + 48)) continue;
        walls.push({ x, y, w: 48, h: 48, k: 'crate', b: -1 });
      }
    }

    map.labels = labels;
    map.res = res;
    S.indexMap(map);
    return map;
  };

  // ------------------------------------------------------------------ spatial index (200-unit cells)
  const GC = 200;
  S.GC = GC;
  S.indexMap = function (map) {
    const n = Math.ceil(map.W / GC), cells = [];
    for (let k = 0; k < n * n; k++) cells.push({ c: [], b: [], w: [], wi: [], d: [], f: [], bu: [], bd: [], rs: [] });
    const put = (key, i, x0, y0, x1, y1) => {
      const i0 = Math.max(0, Math.floor(x0 / GC)), i1 = Math.min(n - 1, Math.floor(x1 / GC));
      const j0 = Math.max(0, Math.floor(y0 / GC)), j1 = Math.min(n - 1, Math.floor(y1 / GC));
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) cells[j * n + ii][key].push(i);
    };
    map.circles.forEach((c, i) => put('c', i, c.x - c.r, c.y - c.r, c.x + c.r, c.y + c.r));
    map.barrels.forEach((c, i) => put('b', i, c.x - c.r, c.y - c.r, c.x + c.r, c.y + c.r));
    map.bushes.forEach((c, i) => put('bu', i, c.x - c.r, c.y - c.r, c.x + c.r, c.y + c.r));
    map.walls.forEach((w, i) => put('w', i, w.x, w.y, w.x + w.w, w.y + w.h));
    map.windows.forEach((w, i) => put('wi', i, w.x, w.y, w.x + w.w, w.y + w.h));
    map.doors.forEach((w, i) => put('d', i, w.x, w.y, w.x + w.w, w.y + w.h));
    map.fences.forEach((w, i) => put('f', i, w.x, w.y, w.x + w.w, w.y + w.h));
    map.buildings.forEach((w, i) => put('bd', i, w.x, w.y, w.x + w.w, w.y + w.h));
    map.rivers.forEach((rv, r) => {
      const P = rv.pts;
      for (let k = 0; k < P.length - 1; k++) {
        const a = P[k], b = P[k + 1], m = Math.max(a[2], b[2]) + 60;
        put('rs', r * 100000 + k, Math.min(a[0], b[0]) - m, Math.min(a[1], b[1]) - m, Math.max(a[0], b[0]) + m, Math.max(a[1], b[1]) + m);
      }
    });
    map.grid = { n, cells, stamp: 1, st: {} };
  };
  const ci = (v, n) => { v = Math.floor(v / GC); return v < 0 ? 0 : v >= n ? n - 1 : v; };
  // indices of `key` objects whose cells overlap the box, each once
  S.query = function (map, key, x0, y0, x1, y1) {
    const g = map.grid, n = g.n, list = map[{ c: 'circles', b: 'barrels', bu: 'bushes', w: 'walls', wi: 'windows', d: 'doors', f: 'fences', bd: 'buildings' }[key]];
    let st = g.st[key];
    if (!st || st.length < list.length) st = g.st[key] = new Int32Array(list.length + 1);
    const s = ++g.stamp, out = [];
    const i0 = ci(x0, n), i1 = ci(x1, n), j1 = ci(y1, n);
    for (let j = ci(y0, n); j <= j1; j++) for (let i = i0; i <= i1; i++) {
      for (const k of g.cells[j * n + i][key]) if (st[k] !== s) { st[k] = s; out.push(k); }
    }
    return out;
  };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  S.clamp = clamp;

  function pushOutRect(p, w, r) {
    const cx = clamp(p.x, w.x, w.x + w.w), cy = clamp(p.y, w.y, w.y + w.h);
    const dx = p.x - cx, dy = p.y - cy, d2 = dx * dx + dy * dy;
    if (d2 >= r * r) return;
    if (d2 > 1e-6) { const d = Math.sqrt(d2); p.x = cx + (dx / d) * r; p.y = cy + (dy / d) * r; }
    else {
      const l = p.x - w.x, rt = w.x + w.w - p.x, t = p.y - w.y, b = w.y + w.h - p.y, m = Math.min(l, rt, t, b);
      if (m === l) p.x = w.x - r; else if (m === rt) p.x = w.x + w.w + r; else if (m === t) p.y = w.y - r; else p.y = w.y + w.h + r;
    }
  }

  // Push a circle (p.x, p.y, radius r) out of obstacles (trees, rocks, walls, windows, closed doors, fences).
  S.resolve = function (map, p, r) {
    const g = map.grid, n = g.n, C = g.cells, cs = map.circles, bs = map.barrels, ws = map.walls, wis = map.windows, ds = map.doors, fs = map.fences;
    for (let it = 0; it < 3; it++) {
      const i0 = ci(p.x - r, n), i1 = ci(p.x + r, n), j1 = ci(p.y + r, n);
      for (let j = ci(p.y - r, n); j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const cell = C[j * n + i];
        for (const k of cell.c) {
          const c = cs[k], dx = p.x - c.x, dy = p.y - c.y, rr = c.r + r, d2 = dx * dx + dy * dy;
          if (d2 < rr * rr) { const d = Math.sqrt(d2) || 0.001; p.x = c.x + (dx / d) * rr; p.y = c.y + (dy / d) * rr; }
        }
        for (const k of cell.b) {
          const c = bs[k];
          if (c.gone) continue;
          const dx = p.x - c.x, dy = p.y - c.y, rr = c.r + r, d2 = dx * dx + dy * dy;
          if (d2 < rr * rr) { const d = Math.sqrt(d2) || 0.001; p.x = c.x + (dx / d) * rr; p.y = c.y + (dy / d) * rr; }
        }
        for (const k of cell.w) { const w = ws[k]; if (!w.gone) pushOutRect(p, w, r); }
        for (const k of cell.wi) { const w = wis[k]; if (!w.broken) pushOutRect(p, w, r); }
        for (const k of cell.d) { const d = ds[k]; if (!d.open) pushOutRect(p, d, r); }
        for (const k of cell.f) { const f = fs[k]; if (!f.gone) pushOutRect(p, f, r); }
      }
    }
    p.x = clamp(p.x, r, map.W - r);
    p.y = clamp(p.y, r, map.W - r);
  };

  S.move = function (map, p, mx, my, dt, mul, air) {
    const m = Math.hypot(mx, my);
    if (!(m > 0.01)) return;
    if (m > 1) { mx /= m; my /= m; }
    if (!air) { const wv = S.waterAt(map, p.x, p.y); if (wv) mul *= wv === 2 ? S.SWIM_MUL : S.WADE_MUL; }
    const sp = S.SPEED * mul;
    p.x += mx * sp * dt; p.y += my * sp * dt;
    if (air) { p.x = clamp(p.x, 40, map.W - 40); p.y = clamp(p.y, 40, map.W - 40); }
    else S.resolve(map, p, S.PLAYER_R);
  };

  // 0 dry ground (or a bridge), 1 shallow water (wading), 2 deep water (swimming)
  S.waterAt = function (map, x, y) {
    if (!map.rivers.length) return 0;
    for (const b of map.bridges) if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return 0;
    const g = map.grid, n = g.n, i = Math.floor(x / GC), j = Math.floor(y / GC);
    if (i < 0 || j < 0 || i >= n || j >= n) return 0;
    let lvl = 0;
    for (const code of g.cells[j * n + i].rs) {
      const P = map.rivers[(code / 100000) | 0].pts, k = code % 100000, a = P[k], b = P[k + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      let t = ((x - a[0]) * dx + (y - a[1]) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = a[0] + dx * t - x, ey = a[1] + dy * t - y, d2 = ex * ex + ey * ey, hw = a[2] + (b[2] - a[2]) * t;
      if (d2 >= hw * hw) continue;
      if (a[3] && b[3]) { lvl = 1; continue; }
      const sh = hw - S.SHORE;
      if (sh > 0 && d2 < sh * sh) return 2;
      lvl = 1;
    }
    return lvl;
  };
  S.onBridge = function (map, x, y) {
    for (const b of map.bridges) if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return true;
    return false;
  };

  // Ray tests return distance along (dx,dy) (unit) to first hit within len, else Infinity.
  S.rayCircle = function (x, y, dx, dy, len, cx, cy, r) {
    const fx = x - cx, fy = y - cy;
    const c = fx * fx + fy * fy - r * r;
    if (c < 0) return 0;
    const b = fx * dx + fy * dy;
    if (b > 0) return Infinity;
    const disc = b * b - c;
    if (disc < 0) return Infinity;
    const t = -b - Math.sqrt(disc);
    return t <= len ? t : Infinity;
  };

  S.rayRect = function (x, y, dx, dy, len, rx, ry, rw, rh) {
    let tmin = 0, tmax = len;
    if (Math.abs(dx) < 1e-9) { if (x < rx || x > rx + rw) return Infinity; }
    else {
      let t1 = (rx - x) / dx, t2 = (rx + rw - x) / dx;
      if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
      if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return Infinity;
    }
    if (Math.abs(dy) < 1e-9) { if (y < ry || y > ry + rh) return Infinity; }
    else {
      let t1 = (ry - y) / dy, t2 = (ry + rh - y) / dy;
      if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
      if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return Infinity;
    }
    return tmin;
  };

  // Bullets and sight lines: blocked by trees, rocks, barrels, walls and closed doors (windows and fences let them through).
  // S.rayHit names what was hit: { k: 'c' tree/rock | 'b' barrel | 'w' wall | 'd' door, i: index }, or null.
  S.rayHit = null;
  S.rayObstacles = function (map, x, y, dx, dy, len) {
    let best = Infinity, hk = null, hi = -1;
    const ex = x + dx * len, ey = y + dy * len, mx = (x + ex) * 0.5, my = (y + ey) * 0.5, half = len * 0.5;
    const g = map.grid, n = g.n, C = g.cells, cs = map.circles, bs = map.barrels, ws = map.walls, ds = map.doors;
    const i0 = ci(Math.min(x, ex), n), i1 = ci(Math.max(x, ex), n), j0 = ci(Math.min(y, ey), n), j1 = ci(Math.max(y, ey), n);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cell = C[j * n + i];
      for (const k of cell.c) {
        const c = cs[k], ox = c.x - mx, oy = c.y - my, lim = half + c.r;
        if (ox * ox + oy * oy > lim * lim) continue;
        const t = S.rayCircle(x, y, dx, dy, len, c.x, c.y, c.r);
        if (t < best) { best = t; hk = 'c'; hi = k; }
      }
      for (const k of cell.b) {
        const c = bs[k];
        if (c.gone) continue;
        const ox = c.x - mx, oy = c.y - my, lim = half + c.r;
        if (ox * ox + oy * oy > lim * lim) continue;
        const t = S.rayCircle(x, y, dx, dy, len, c.x, c.y, c.r);
        if (t < best) { best = t; hk = 'b'; hi = k; }
      }
      for (const k of cell.w) {
        const w = ws[k];
        if (w.gone) continue;
        const t = S.rayRect(x, y, dx, dy, len, w.x, w.y, w.w, w.h);
        if (t < best) { best = t; hk = 'w'; hi = k; }
      }
      for (const k of cell.d) {
        const d = ds[k];
        if (d.open) continue;
        const t = S.rayRect(x, y, dx, dy, len, d.x, d.y, d.w, d.h);
        if (t < best) { best = t; hk = 'd'; hi = k; }
      }
    }
    S.rayHit = hk ? { k: hk, i: hi } : null;
    return best;
  };

  // Mark something destroyed: 'd' door (stays open), 'w' window (can be climbed through),
  // 'l' wooden wall segment (gone), 'b' barrel (gone), 'f' fence (flattened). Returns false if it already was.
  S.applyBreak = function (map, type, i) {
    if (type === 'd') { const d = map.doors[i]; if (!d || d.broken) return false; d.broken = true; d.open = true; return true; }
    if (type === 'w') { const w = map.windows[i]; if (!w || w.broken) return false; w.broken = true; return true; }
    if (type === 'l') { const w = map.walls[i]; if (!w || w.gone) return false; w.gone = true; return true; }
    if (type === 'b') { const b = map.barrels[i]; if (!b || b.gone) return false; b.gone = true; return true; }
    if (type === 'f') { const f = map.fences[i]; if (!f || f.gone) return false; f.gone = true; return true; }
    return false;
  };
  S.breakState = function (map) {
    const idx = (list, f) => list.reduce((o, x, i) => (x[f] ? (o.push(i), o) : o), []);
    return { d: idx(map.doors, 'broken'), w: idx(map.windows, 'broken'), l: idx(map.walls, 'gone'), b: idx(map.barrels, 'gone'), f: idx(map.fences, 'gone') };
  };

  // bushes and tall corn hide you unless someone is close
  S.inBush = function (map, x, y) {
    const g = map.grid, n = g.n, i = Math.floor(x / GC), j = Math.floor(y / GC);
    if (i >= 0 && j >= 0 && i < n && j < n) {
      for (const k of g.cells[j * n + i].bu) { const b = map.bushes[k], dx = b.x - x, dy = b.y - y; if (dx * dx + dy * dy < b.r * b.r) return true; }
    }
    for (const f of map.fields) if (f.k === 'corn' && x > f.x + 10 && x < f.x + f.w - 10 && y > f.y + 10 && y < f.y + f.h - 10) return true;
    return false;
  };

  const rectHit = (w, x, y, r) => { const dx = x - clamp(x, w.x, w.x + w.w), dy = y - clamp(y, w.y, w.y + w.h); return dx * dx + dy * dy < r * r; };
  S.isFree = function (map, x, y, r, ignoreDoors) {
    if (x < r || y < r || x > map.W - r || y > map.W - r) return false;
    const g = map.grid, n = g.n, C = g.cells;
    const i0 = ci(x - r, n), i1 = ci(x + r, n), j1 = ci(y + r, n);
    for (let j = ci(y - r, n); j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cell = C[j * n + i];
      for (const k of cell.c) { const c = map.circles[k]; if ((c.x - x) * (c.x - x) + (c.y - y) * (c.y - y) < (c.r + r) * (c.r + r)) return false; }
      for (const k of cell.b) { const c = map.barrels[k]; if (!c.gone && (c.x - x) * (c.x - x) + (c.y - y) * (c.y - y) < (c.r + r) * (c.r + r)) return false; }
      for (const k of cell.w) { const w = map.walls[k]; if (!w.gone && rectHit(w, x, y, r)) return false; }
      for (const k of cell.wi) { const w = map.windows[k]; if (!w.broken && rectHit(w, x, y, r)) return false; }
      if (!ignoreDoors) for (const k of cell.d) { const d = map.doors[k]; if (!d.open && rectHit(d, x, y, r)) return false; }
      for (const k of cell.f) { const f = map.fences[k]; if (!f.gone && rectHit(f, x, y, r)) return false; }
    }
    return true;
  };

  S.buildingAt = function (map, x, y) {
    const g = map.grid, n = g.n, i = Math.floor(x / GC), j = Math.floor(y / GC);
    if (i < 0 || j < 0 || i >= n || j >= n) return -1;
    for (const k of g.cells[j * n + i].bd) {
      const b = map.buildings[k];
      if (x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) return k;
    }
    return -1;
  };

  S.nearestDoor = function (map, x, y, maxD) {
    let best = -1, bd = maxD;
    for (const i of S.query(map, 'd', x - maxD, y - maxD, x + maxD, y + maxD)) {
      const d = map.doors[i];
      if (d.broken) continue;
      const dd = Math.hypot(x - (d.x + d.w / 2), y - (d.y + d.h / 2));
      if (dd < bd) { bd = dd; best = i; }
    }
    return best;
  };

  // the named place at (x, y), if any (towns, the base, farms)
  S.placeAt = function (map, x, y) {
    for (const t of map.towns) if ((t.x - x) * (t.x - x) + (t.y - y) * (t.y - y) < t.r * t.r) return t.name;
    const b = map.base;
    if (b && x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) return b.name;
    for (const l of map.labels) if (l.k === 'farm' && (l.x - x) * (l.x - x) + (l.y - y) * (l.y - y) < 600 * 600) return l.name;
    return null;
  };

  // ------------------------------------------------------------------ terrain height (client only; purely visual)
  S.HG = 25;
  const sstep = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  // the river channel: banks dip to the water line, the bed drops below it (shallow at fords);
  // 1e9 away from any river
  S.riverBed = function (map, x, y) {
    const g = map.grid, n = g.n, i = Math.floor(x / GC), j = Math.floor(y / GC);
    if (i < 0 || j < 0 || i >= n || j >= n) return 1e9;
    let h = 1e9;
    for (const code of g.cells[j * n + i].rs) {
      const P = map.rivers[(code / 100000) | 0].pts, k = code % 100000, a = P[k], b = P[k + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      let t = ((x - a[0]) * dx + (y - a[1]) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.sqrt((a[0] + dx * t - x) * (a[0] + dx * t - x) + (a[1] + dy * t - y) * (a[1] + dy * t - y)), hw = a[2] + (b[2] - a[2]) * t;
      if (d >= hw + 40) continue;
      let v;
      if (d >= hw) v = S.WATER_Y * (1 - sstep((d - hw) / 40));
      else { const bed = a[3] && b[3] ? -11 : -27; v = S.WATER_Y + (bed - S.WATER_Y) * sstep((hw - d) / 34); }
      if (v < h) h = v;
    }
    return h;
  };
  S.buildHeights = function (map) {
    if (map.hgt) return map.hgt;
    const W = map.W, RN = map.RN, RC = map.RC, res = map.res;
    const FLAT = F_WATER | F_BUILD | F_FIELD | F_TOWN | F_BASE | F_FLAT;
    const D = new Float32Array(RN * RN);
    for (let k = 0; k < RN * RN; k++) D[k] = res[k] & FLAT ? 0 : 1e9;
    const a = RC, b = RC * 1.4142;
    for (let j = 0; j < RN; j++) for (let i = 0; i < RN; i++) {
      const k = j * RN + i; let v = D[k];
      if (i > 0) v = Math.min(v, D[k - 1] + a);
      if (j > 0) { v = Math.min(v, D[k - RN] + a); if (i > 0) v = Math.min(v, D[k - RN - 1] + b); if (i < RN - 1) v = Math.min(v, D[k - RN + 1] + b); }
      D[k] = v;
    }
    for (let j = RN - 1; j >= 0; j--) for (let i = RN - 1; i >= 0; i--) {
      const k = j * RN + i; let v = D[k];
      if (i < RN - 1) v = Math.min(v, D[k + 1] + a);
      if (j < RN - 1) { v = Math.min(v, D[k + RN] + a); if (i < RN - 1) v = Math.min(v, D[k + RN + 1] + b); if (i > 0) v = Math.min(v, D[k + RN - 1] + b); }
      D[k] = v;
    }
    const dist = (x, y) => {
      const fx = clamp(x / RC - 0.5, 0, RN - 1.001), fy = clamp(y / RC - 0.5, 0, RN - 1.001), i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * RN + i;
      return (D[k] * (1 - u) + D[k + 1] * u) * (1 - v) + (D[k + RN] * (1 - u) + D[k + RN + 1] * u) * v;
    };
    const n = W / S.HG + 1, H = new Float32Array(n * n), hills = map.hills;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = i * S.HG, y = j * S.HG;
      let h = 0;
      for (const hl of hills) {
        const dx = x - hl.x, dy = y - hl.y, q = (dx * dx + dy * dy) / (hl.r * hl.r);
        if (q < 1) { const u = 1 - q; h += hl.h * u * u; }
      }
      if (h > 100) h = 100 + (h - 100) * 0.4;     // overlapping hills: rounded tops, never mountains
      if (h > 0) h *= sstep(dist(x, y) / 230) * sstep(Math.min(x, y, W - x, W - y) / 420);   // level at the map edge
      const rb = S.riverBed(map, x, y);
      if (rb < h) h = rb;
      H[j * n + i] = h;
    }
    map.hgt = H; map.hgN = n;
    return H;
  };
  S.groundAt = function (map, x, y) {
    const H = map.hgt;
    if (!H) return 0;
    const n = map.hgN, fx = clamp(x / S.HG, 0, n - 1.001), fy = clamp(y / S.HG, 0, n - 1.001), i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * n + i;
    return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + n] * (1 - u) + H[k + n + 1] * u) * v;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = S;
  else root.S = S;
})(typeof window !== 'undefined' ? window : globalThis);
