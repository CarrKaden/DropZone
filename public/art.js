// Drop Zone art: procedurally generated textures, sprites and character drawing.
(() => {
'use strict';
const TAU = Math.PI * 2;
const S = window.S;

function mk(w, h, fn) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  fn(c.getContext('2d'), w, h);
  return c;
}
const rng = seed => S.mulberry32(seed);

function shade(hex, amt) {
  const c = parseInt(hex.slice(1), 16);
  let r = c >> 16, g = (c >> 8) & 255, b = c & 255;
  const t = amt < 0 ? 0 : 255, p = Math.abs(amt);
  r = Math.round((t - r) * p + r); g = Math.round((t - g) * p + g); b = Math.round((t - b) * p + b);
  return `rgb(${r},${g},${b})`;
}
function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
}
function circ(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, TAU); }
function ell(g, x, y, rx, ry) { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); }

// ------------------------------------------------------------------ tiling textures
const wrap9 = (w, h, fn) => { for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) fn(ox, oy); };

function grassLike(seed, base, blobCols, bladeCols) {
  return mk(256, 256, (g, w, h) => {
    const R = rng(seed);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 46; i++) {
      const x = R() * w, y = R() * h, r = 18 + R() * 46;
      const col = R() < 0.55 ? blobCols[0] : blobCols[1];
      wrap9(w, h, (ox, oy) => { g.fillStyle = col; circ(g, x + ox, y + oy, r); g.fill(); });
    }
    g.lineCap = 'round';
    for (let i = 0; i < 2600; i++) {
      const x = R() * w, y = R() * h, l = 3 + R() * 6, a = -Math.PI / 2 + (R() - 0.5) * 0.9, t = R();
      g.strokeStyle = t < 0.4 ? bladeCols[0] : t < 0.82 ? bladeCols[1] : bladeCols[2];
      g.lineWidth = 1.1;
      wrap9(w, h, (ox, oy) => {
        if (x + ox < -10 || x + ox > w + 10 || y + oy < -10 || y + oy > h + 10) return;
        g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke();
      });
    }
  });
}
const grassTile = grassLike(7, '#4a8636', ['rgba(38,88,30,0.16)', 'rgba(120,175,75,0.13)'],
  ['rgba(32,78,26,0.55)', 'rgba(96,160,66,0.5)', 'rgba(160,205,105,0.45)']);
const autumnTile = grassLike(9, '#7c8038', ['rgba(110,70,25,0.18)', 'rgba(190,160,70,0.14)'],
  ['rgba(90,80,30,0.55)', 'rgba(170,140,60,0.5)', 'rgba(215,150,70,0.45)']);

const sandTile = mk(256, 256, (g, w, h) => {
  const R = rng(8);
  g.fillStyle = '#d6b77a'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) {
    const x = R() * w, y = R() * h, r = 20 + R() * 50;
    const col = R() < 0.5 ? 'rgba(175,135,75,0.13)' : 'rgba(250,228,175,0.16)';
    wrap9(w, h, (ox, oy) => { g.fillStyle = col; circ(g, x + ox, y + oy, r); g.fill(); });
  }
  // wind ripples (the wave period divides the tile width so it tiles)
  g.lineCap = 'round';
  for (let i = 0; i < 22; i++) {
    const y0 = R() * h, amp = 3 + R() * 4, per = w / (1 + ((R() * 3) | 0)), ph = R() * TAU;
    for (const oy of [-h, 0, h]) {
      g.beginPath();
      for (let x = -4; x <= w + 4; x += 4) {
        const y = y0 + oy + Math.sin((x / per) * TAU + ph) * amp;
        x < 0 ? g.moveTo(x, y) : g.lineTo(x, y);
      }
      g.strokeStyle = 'rgba(160,118,62,0.22)'; g.lineWidth = 2; g.stroke();
      g.translate(0, 2); g.strokeStyle = 'rgba(255,240,205,0.22)'; g.lineWidth = 1.5; g.stroke(); g.translate(0, -2);
    }
  }
  for (let i = 0; i < 1800; i++) {
    const t = R();
    g.fillStyle = t < 0.5 ? 'rgba(140,100,55,0.35)' : t < 0.85 ? 'rgba(255,240,200,0.4)' : 'rgba(110,80,50,0.4)';
    g.fillRect(R() * w, R() * h, 1.4, 1.4);
  }
});

const snowTile = mk(256, 256, (g, w, h) => {
  const R = rng(10);
  g.fillStyle = '#e6edf4'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 44; i++) {
    const x = R() * w, y = R() * h, r = 20 + R() * 55;
    const col = R() < 0.55 ? 'rgba(160,182,210,0.16)' : 'rgba(255,255,255,0.45)';
    wrap9(w, h, (ox, oy) => { g.fillStyle = col; circ(g, x + ox, y + oy, r); g.fill(); });
  }
  g.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const x = R() * w, y = R() * h, l = 14 + R() * 30;
    wrap9(w, h, (ox, oy) => {
      g.strokeStyle = 'rgba(150,172,200,0.18)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x + ox, y + oy); g.quadraticCurveTo(x + ox + l / 2, y + oy - 4, x + ox + l, y + oy); g.stroke();
    });
  }
  for (let i = 0; i < 1400; i++) {
    const t = R();
    g.fillStyle = t < 0.55 ? 'rgba(255,255,255,0.9)' : t < 0.9 ? 'rgba(170,190,215,0.35)' : 'rgba(200,230,255,0.9)';
    g.fillRect(R() * w, R() * h, 1.3, 1.3);
  }
});

const woodTile = mk(128, 128, (g, w) => {
  const R = rng(11);
  for (let row = 0; row < 8; row++) {
    const y = row * 16;
    let x = -((R() * 64) | 0);
    while (x < w) {
      const len = 48 + R() * 64, v = 150 + R() * 32;
      g.fillStyle = `rgb(${v | 0},${(v * 0.74) | 0},${(v * 0.5) | 0})`;
      g.fillRect(x, y, len, 16);
      g.strokeStyle = 'rgba(80,48,22,0.2)'; g.lineWidth = 1;
      for (let k = 0; k < 3; k++) {
        const yy = y + 3 + R() * 10;
        g.beginPath(); g.moveTo(x, yy);
        g.bezierCurveTo(x + len * 0.3, yy + R() * 2 - 1, x + len * 0.6, yy + R() * 2 - 1, x + len, yy); g.stroke();
      }
      g.fillStyle = 'rgba(50,30,14,0.55)'; g.fillRect(x, y, 1.5, 16);
      x += len;
    }
    g.fillStyle = 'rgba(40,24,10,0.5)'; g.fillRect(0, y + 15, w, 1.5);
    g.fillStyle = 'rgba(255,230,190,0.12)'; g.fillRect(0, y, w, 1);
  }
});

const tileFloor = mk(64, 64, g => {
  const R = rng(13);
  g.fillStyle = '#7d786f'; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const v = 188 + R() * 22;
    g.fillStyle = `rgb(${v | 0},${(v - 5) | 0},${(v - 16) | 0})`;
    g.fillRect(i * 32 + 1, j * 32 + 1, 30, 30);
    for (let k = 0; k < 30; k++) {
      g.fillStyle = R() < 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)';
      g.fillRect(i * 32 + 1 + R() * 29, j * 32 + 1 + R() * 29, 2, 2);
    }
    g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(i * 32 + 1, j * 32 + 1, 30, 1.5);
  }
});

const brickTile = mk(32, 16, g => {
  const R = rng(17);
  g.fillStyle = '#4f4741'; g.fillRect(0, 0, 32, 16);
  for (let row = 0; row < 2; row++) {
    const off = row * 8;
    for (let x = -16; x < 32; x += 16) {
      const v = R();
      g.fillStyle = v < 0.33 ? '#8a5a45' : v < 0.66 ? '#7d4f3c' : '#94634b';
      g.fillRect(x + off + 1, row * 8 + 1, 14, 6);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + off + 1, row * 8 + 1, 14, 1);
    }
  }
});

function roofTile(base, seed) {
  return mk(64, 64, g => {
    const R = rng(seed);
    g.fillStyle = shade(base, -0.35); g.fillRect(0, 0, 64, 64);
    for (let row = 0; row < 8; row++) {
      const y = row * 8, off = (row % 2) * 8;
      for (let x = -16; x < 64; x += 16) {
        g.fillStyle = shade(base, (R() - 0.5) * 0.18);
        rr(g, x + off + 0.5, y, 15, 9, 2.5); g.fill();
        g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x + off, y + 7, 16, 1.5);
      }
    }
  });
}
const ROOFS = [roofTile('#9a4a36', 21), roofTile('#4f5d6e', 22), roofTile('#4f6b46', 23), roofTile('#8a6a3c', 24)];
const ROOFS_DESERT = [roofTile('#c48a52', 25), roofTile('#b8764a', 26), roofTile('#d8b07a', 27)];
const ROOFS_SNOW = [roofTile('#e4ebf2', 28), roofTile('#d3dde8', 29), roofTile('#c8d3df', 30)];

// ------------------------------------------------------------------ prop sprites
const PAL_FOREST = { layers: ['#1c4a1a', '#285f24', '#347a2e', '#469138', '#5fa84a'],
  lit: ['rgba(130,195,90,0.5)', 'rgba(70,140,55,0.5)'], dark: ['rgba(20,55,20,0.45)', 'rgba(45,100,40,0.45)'] };
const PAL_RED = { layers: ['#5e2210', '#82321a', '#a8481e', '#cc6a26', '#ec9a3c'],
  lit: ['rgba(250,180,80,0.5)', 'rgba(220,110,40,0.5)'], dark: ['rgba(80,25,10,0.45)', 'rgba(130,50,20,0.45)'] };
const PAL_GOLD = { layers: ['#5e4a12', '#806614', '#a8861a', '#cfa826', '#ecca50'],
  lit: ['rgba(250,225,110,0.5)', 'rgba(215,170,45,0.5)'], dark: ['rgba(80,60,10,0.45)', 'rgba(130,100,20,0.45)'] };
function treeSprite(seed, pal = PAL_FOREST) {
  return mk(256, 256, g => {
    const R = rng(seed), cx = 128, cy = 128, rad = 108;
    const blobs = [];
    for (let i = 0; i < 15; i++) {
      const a = R() * TAU, d = R() * rad * 0.5;
      blobs.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad * (0.36 + R() * 0.16)]);
    }
    blobs.push([cx, cy, rad * 0.55]);
    const layer = (col, k, off) => { g.fillStyle = col; for (const b of blobs) { circ(g, b[0] + off, b[1] + off, b[2] * k); g.fill(); } };
    const L = pal.layers;
    layer(L[0], 1.0, 0);
    layer(L[1], 0.86, -4);
    layer(L[2], 0.68, -9);
    layer(L[3], 0.45, -15);
    layer(L[4], 0.2, -20);
    // leaf speckles
    for (let i = 0; i < 900; i++) {
      const b = blobs[(R() * blobs.length) | 0], a = R() * TAU, d = Math.sqrt(R()) * b[2] * 0.95;
      const x = b[0] + Math.cos(a) * d, y = b[1] + Math.sin(a) * d;
      const lit = (cx - x) + (cy - y) > 0;
      g.fillStyle = lit ? pal.lit[R() < 0.5 ? 0 : 1] : pal.dark[R() < 0.5 ? 0 : 1];
      g.beginPath(); g.ellipse(x, y, 3.5, 2, R() * Math.PI, 0, TAU); g.fill();
    }
  });
}
// snowy pine, seen from above: stacked spiky stars, dusted with snow
function pineSprite(seed) {
  return mk(256, 256, g => {
    const R = rng(seed), cx = 128, cy = 128;
    const cols = ['#173326', '#1f4232', '#2a5540', '#356a4e', '#44805c'];
    const tiers = [];
    for (let k = 0; k < 5; k++) {
      const rad = 112 * (1 - k * 0.18), n = 10 + ((R() * 3) | 0), rot = R() * TAU, pts = [];
      for (let i = 0; i < n * 2; i++) {
        const a = rot + (i / (n * 2)) * TAU, r = i % 2 ? rad * (0.55 + R() * 0.1) : rad * (0.9 + R() * 0.1);
        pts.push([cx - k * 3 + Math.cos(a) * r, cy - k * 3 + Math.sin(a) * r]);
      }
      tiers.push(pts);
      g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath();
      g.fillStyle = cols[k]; g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 2; g.stroke();
    }
    // snow on the upper-left of every tier's points
    for (const pts of tiers) for (let i = 0; i < pts.length; i += 2) {
      const p = pts[i];
      if ((cx - p[0]) + (cy - p[1]) < -40 && R() < 0.7) continue;
      g.fillStyle = 'rgba(245,250,255,0.85)';
      g.beginPath(); g.ellipse(p[0] * 0.8 + cx * 0.2, p[1] * 0.8 + cy * 0.2, 9 + R() * 8, 5 + R() * 4, Math.atan2(p[1] - cy, p[0] - cx), 0, TAU); g.fill();
    }
    for (let i = 0; i < 300; i++) {
      const a = R() * TAU, d = Math.sqrt(R()) * 100;
      g.fillStyle = R() < 0.6 ? 'rgba(255,255,255,0.75)' : 'rgba(30,70,50,0.5)';
      circ(g, cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1 + R() * 2); g.fill();
    }
    g.fillStyle = '#eef4fa'; circ(g, cx - 12, cy - 12, 10); g.fill();
  });
}
// desert palm, seen from above: fronds radiating from the crown
function palmSprite(seed) {
  return mk(256, 256, g => {
    const R = rng(seed), cx = 128, cy = 128, n = 9 + ((R() * 3) | 0), rot = R() * TAU;
    const frond = (a, len, col, wid) => {
      const ex = cx + Math.cos(a) * len, ey = cy + Math.sin(a) * len;
      const bend = (R() - 0.5) * 0.5, mx = cx + Math.cos(a + bend) * len * 0.55, my = cy + Math.sin(a + bend) * len * 0.55;
      const nx = -Math.sin(a) * wid, ny = Math.cos(a) * wid;
      g.beginPath(); g.moveTo(cx, cy);
      g.quadraticCurveTo(mx + nx, my + ny, ex, ey);
      g.quadraticCurveTo(mx - nx, my - ny, cx, cy);
      g.fillStyle = col; g.fill();
      g.strokeStyle = 'rgba(30,50,15,0.5)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(cx, cy); g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
      // leaflets
      g.strokeStyle = 'rgba(140,190,80,0.45)'; g.lineWidth = 1.2;
      for (let t = 0.2; t < 0.95; t += 0.08) {
        const px = (1 - t) * (1 - t) * cx + 2 * (1 - t) * t * mx + t * t * ex, py = (1 - t) * (1 - t) * cy + 2 * (1 - t) * t * my + t * t * ey;
        const s = wid * 0.9 * (1 - t * 0.6);
        g.beginPath(); g.moveTo(px + nx / wid * s, py + ny / wid * s); g.lineTo(px - nx / wid * s, py - ny / wid * s); g.stroke();
      }
    };
    for (let i = 0; i < n; i++) frond(rot + (i / n) * TAU + (R() - 0.5) * 0.3, 100 + R() * 14, '#3d6427', 18);
    for (let i = 0; i < n; i++) frond(rot + ((i + 0.5) / n) * TAU + (R() - 0.5) * 0.3, 80 + R() * 14, '#5a8a34', 15);
    for (let i = 0; i < 5; i++) frond(R() * TAU, 50 + R() * 12, '#78a845', 11);
    for (let i = 0; i < 4; i++) { g.fillStyle = '#6b4a2a'; circ(g, cx + (R() - 0.5) * 16, cy + (R() - 0.5) * 16, 6); g.fill(); }
    g.fillStyle = '#8a6a3a'; circ(g, cx, cy, 7); g.fill();
  });
}
function rockSprite(seed, look = {}) {
  return mk(128, 128, g => {
    const R = rng(seed), n = 9, pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + (R() - 0.5) * 0.4, r = 50 + R() * 11;
      pts.push([64 + Math.cos(a) * r, 64 + Math.sin(a) * r]);
    }
    const c = [60 + R() * 6, 60 + R() * 6];
    for (let i = 0; i < n; i++) {
      const p1 = pts[i], p2 = pts[(i + 1) % n];
      const ma = Math.atan2((p1[1] + p2[1]) / 2 - c[1], (p1[0] + p2[0]) / 2 - c[0]);
      const light = (Math.cos(ma + (3 * Math.PI) / 4) + 1) / 2;
      const v = 95 + light * 75, t = look.tint || [1, 1.03, 1.08];
      g.fillStyle = `rgb(${Math.min(255, v * t[0]) | 0},${Math.min(255, v * t[1]) | 0},${Math.min(255, v * t[2]) | 0})`;
      g.beginPath(); g.moveTo(c[0], c[1]); g.lineTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 1.5; g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.beginPath(); g.moveTo(c[0], c[1]);
    for (let i = 4; i <= 7; i++) g.lineTo(pts[i % n][0] * 0.4 + c[0] * 0.6, pts[i % n][1] * 0.4 + c[1] * 0.6);
    g.closePath(); g.fill();
    if (look.snow) {
      g.fillStyle = 'rgba(245,250,255,0.95)';
      g.beginPath(); g.moveTo(c[0], c[1]);
      for (let i = 3; i <= 8; i++) g.lineTo(pts[i % n][0] * 0.75 + c[0] * 0.25, pts[i % n][1] * 0.75 + c[1] * 0.25);
      g.closePath(); g.fill();
    }
    for (let i = 0; i < 30; i++) {
      const p = pts[(R() * n) | 0], k = R() * 0.5;
      g.fillStyle = look.moss || 'rgba(90,130,60,0.45)';
      circ(g, p[0] * (1 - k) + c[0] * k, p[1] * (1 - k) + c[1] * k, 1.5 + R() * 2.5); g.fill();
    }
    g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath();
    g.strokeStyle = look.edge || '#3d4045'; g.lineWidth = 3.5; g.stroke();
  });
}
function bushSprite(seed, pal = {}) {
  return mk(128, 128, g => {
    const R = rng(seed), blobs = [];
    for (let i = 0; i < 9; i++) {
      const a = R() * TAU, d = R() * 26;
      blobs.push([64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 22 + R() * 12]);
    }
    const layer = (col, k, off) => { g.fillStyle = col; for (const b of blobs) { circ(g, b[0] + off, b[1] + off, b[2] * k); g.fill(); } };
    const L = pal.layers || ['#2b6e28', '#3a8a33', '#4fa444'], SP = pal.specks || ['rgba(110,190,80,0.6)', 'rgba(30,80,28,0.5)'];
    layer(L[0], 1, 0); layer(L[1], 0.8, -2); layer(L[2], 0.5, -5);
    for (let i = 0; i < 260; i++) {
      const b = blobs[(R() * blobs.length) | 0], a = R() * TAU, d = Math.sqrt(R()) * b[2];
      g.fillStyle = R() < 0.5 ? SP[0] : SP[1];
      g.beginPath(); g.ellipse(b[0] + Math.cos(a) * d, b[1] + Math.sin(a) * d, 3, 1.7, R() * Math.PI, 0, TAU); g.fill();
    }
    if (pal.berries !== false && R() < 0.5) for (let i = 0; i < 7; i++) {
      const b = blobs[(R() * blobs.length) | 0];
      g.fillStyle = R() < 0.5 ? '#e04f5f' : '#f2f2f2';
      circ(g, b[0] + (R() - 0.5) * b[2], b[1] + (R() - 0.5) * b[2], 2.2); g.fill();
    }
  });
}
function dirtSprite(seed, base = [120, 95, 60], specks = ['rgba(80,65,45,0.5)', 'rgba(190,170,130,0.5)']) {
  return mk(128, 128, g => {
    const R = rng(seed);
    for (let i = 0; i < 26; i++) {
      const a = R() * TAU, d = R() * 34;
      g.fillStyle = `rgba(${base[0] + R() * 30 | 0},${base[1] + R() * 20 | 0},${base[2] + R() * 15 | 0},0.22)`;
      circ(g, 64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 14 + R() * 18); g.fill();
    }
    for (let i = 0; i < 40; i++) {
      g.fillStyle = R() < 0.5 ? specks[0] : specks[1];
      circ(g, 64 + (R() - 0.5) * 70, 64 + (R() - 0.5) * 70, 1 + R() * 2); g.fill();
    }
  });
}
const TREES = [treeSprite(31), treeSprite(32), treeSprite(33)];
const ROCKS = [rockSprite(41), rockSprite(42), rockSprite(43)];
const BUSHES = [bushSprite(51), bushSprite(52), bushSprite(53)];
const DIRT = [dirtSprite(61), dirtSprite(62), dirtSprite(63)];

// Everything that changes with the map theme.
const BIOME = {
  forest: {
    ground: grassTile, edge: '#1f3519', roofs: ROOFS, trees: TREES, rocks: ROCKS, bushes: BUSHES, dirt: DIRT,
    path: ['rgba(105,85,50,0.5)', 'rgba(165,140,95,0.55)'], trunk: ['#5a3d26', '#3a2616'],
    flowers: ['#f7e463', '#ffffff', '#c89bff', '#ff8fa3', '#8fd3ff'], nFlowers: 220, flowerDot: '#f5c542',
    mm: 'rgba(40,80,35,0.85)', mmB: 'rgba(169,139,99,0.9)',
  },
  autumn: {
    ground: autumnTile, edge: '#33290f', roofs: ROOFS,
    trees: [treeSprite(34, PAL_RED), treeSprite(35, PAL_GOLD), treeSprite(36, PAL_RED), treeSprite(37, PAL_FOREST)],
    rocks: ROCKS, dirt: DIRT,
    bushes: [bushSprite(54, { layers: ['#7a3a18', '#a4521f', '#c9752e'], specks: ['rgba(240,170,80,0.6)', 'rgba(90,35,15,0.5)'], berries: false }),
      bushSprite(55, { layers: ['#6e5a18', '#957a20', '#bfa035'], specks: ['rgba(240,210,100,0.6)', 'rgba(80,60,15,0.5)'], berries: false }),
      bushSprite(56, { layers: ['#7a3a18', '#a4521f', '#c9752e'], specks: ['rgba(240,170,80,0.6)', 'rgba(90,35,15,0.5)'] })],
    path: ['rgba(105,75,40,0.5)', 'rgba(160,125,80,0.55)'], trunk: ['#4e3420', '#2e1e12'],
    flowers: ['#d9782a', '#b8401c', '#e8b040', '#8f3a16', '#c25a1c'], nFlowers: 320, flowerDot: '#6b3a12',
    mm: 'rgba(110,95,40,0.85)', mmB: 'rgba(80,50,30,0.9)',
  },
  desert: {
    ground: sandTile, edge: '#6e5631', roofs: ROOFS_DESERT, trees: [palmSprite(71), palmSprite(72), palmSprite(73)],
    rocks: [rockSprite(44, { tint: [1.22, 0.98, 0.78], moss: 'rgba(150,100,60,0.4)', edge: '#6a4a30' }),
      rockSprite(45, { tint: [1.15, 0.92, 0.72], moss: 'rgba(150,100,60,0.4)', edge: '#6a4a30' }),
      rockSprite(46, { tint: [1.25, 1.02, 0.82], moss: 'rgba(150,100,60,0.4)', edge: '#6a4a30' })],
    bushes: [bushSprite(57, { layers: ['#6e6434', '#8a7d44', '#a8995a'], specks: ['rgba(200,185,120,0.6)', 'rgba(80,70,35,0.5)'], berries: false }),
      bushSprite(58, { layers: ['#5d6a38', '#76854a', '#93a160'], specks: ['rgba(180,195,120,0.6)', 'rgba(60,70,35,0.5)'], berries: false }),
      bushSprite(59, { layers: ['#6e6434', '#8a7d44', '#a8995a'], specks: ['rgba(200,185,120,0.6)', 'rgba(80,70,35,0.5)'], berries: false })],
    dirt: [dirtSprite(64, [165, 120, 70], ['rgba(130,90,50,0.5)', 'rgba(240,215,165,0.5)']), dirtSprite(65, [175, 130, 80]), dirtSprite(66, [160, 115, 65])],
    path: ['rgba(150,108,60,0.32)', 'rgba(190,148,95,0.32)'], trunk: ['#7a5a36', '#4e3820'],
    flowers: ['#b89a58', '#a08048', '#c8ad6a'], nFlowers: 120, flowerDot: '#8a6a3a',
    mm: 'rgba(185,150,95,0.88)', mmB: 'rgba(110,70,40,0.9)',
  },
  snow: {
    ground: snowTile, edge: '#7d8b9b', roofs: ROOFS_SNOW, trees: [pineSprite(81), pineSprite(82), pineSprite(83)],
    rocks: [rockSprite(47, { snow: true, moss: 'rgba(255,255,255,0.7)' }), rockSprite(48, { snow: true, moss: 'rgba(255,255,255,0.7)' }), rockSprite(49, { snow: true, moss: 'rgba(255,255,255,0.7)' })],
    bushes: [bushSprite(84, { layers: ['#2a4a38', '#3e6450', '#e4ecf3'], specks: ['rgba(255,255,255,0.8)', 'rgba(30,60,45,0.5)'], berries: false }),
      bushSprite(85, { layers: ['#2a4a38', '#3e6450', '#eef3f8'], specks: ['rgba(255,255,255,0.8)', 'rgba(30,60,45,0.5)'] }),
      bushSprite(86, { layers: ['#4a4038', '#625448', '#e4ecf3'], specks: ['rgba(255,255,255,0.8)', 'rgba(50,40,30,0.5)'], berries: false })],
    dirt: [dirtSprite(67, [140, 170, 205], ['rgba(120,150,190,0.5)', 'rgba(255,255,255,0.7)']), dirtSprite(68, [150, 178, 210], ['rgba(120,150,190,0.5)', 'rgba(255,255,255,0.7)']), dirtSprite(69, [110, 100, 88], ['rgba(80,70,60,0.5)', 'rgba(255,255,255,0.6)'])],
    path: ['rgba(140,158,182,0.45)', 'rgba(200,212,228,0.65)'], trunk: ['#4a3626', '#2e2016'],
    flowers: [], nFlowers: 0, flowerDot: '#fff',
    mm: 'rgba(185,198,212,0.9)', mmB: 'rgba(100,80,65,0.9)',
  },
};

// ------------------------------------------------------------------ big-map textures: roads, fields, materials
function noiseFill(g, w, h, R, base, amp, n, size) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = (R() - 0.5) * amp;
    g.fillStyle = v < 0 ? `rgba(0,0,0,${-v})` : `rgba(255,255,255,${v})`;
    const s = size * (0.5 + R());
    g.fillRect(R() * w, R() * h, s, s);
  }
}
// roads: u runs across the road (0..1), v along it (repeats every 256 units)
const roadTile = mk(128, 256, (g, w, h) => {
  const R = rng(101);
  noiseFill(g, w, h, R, '#4a4c50', 0.16, 2600, 2);
  for (let i = 0; i < 14; i++) { g.fillStyle = 'rgba(20,20,22,0.25)'; ell(g, R() * w, R() * h, 6 + R() * 14, 4 + R() * 9); g.fill(); }
  g.fillStyle = 'rgba(235,235,225,0.85)'; g.fillRect(5, 0, 3, h); g.fillRect(w - 8, 0, 3, h);
  g.fillStyle = 'rgba(245,200,60,0.92)'; g.fillRect(w / 2 - 2, 20, 4, 90); g.fillRect(w / 2 - 2, 148, 4, 90);
  g.fillStyle = 'rgba(80,80,72,0.9)'; g.fillRect(0, 0, 3, h); g.fillRect(w - 3, 0, 3, h);
});
const streetTile = mk(128, 256, (g, w, h) => {
  const R = rng(102);
  noiseFill(g, w, h, R, '#55575b', 0.14, 2400, 2);
  for (let i = 0; i < 10; i++) { g.strokeStyle = 'rgba(25,25,28,0.35)'; g.lineWidth = 1; g.beginPath(); let x = R() * w, y = R() * h; g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (R() - 0.5) * 30; y += R() * 20; g.lineTo(x, y); } g.stroke(); }
  g.fillStyle = '#9a978e'; g.fillRect(0, 0, 9, h); g.fillRect(w - 9, 0, 9, h);
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(9, 0, 2, h); g.fillRect(w - 11, 0, 2, h);
  for (let y = 0; y < h; y += 32) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, y, 9, 1.5); g.fillRect(w - 9, y, 9, 1.5); }
});
function dirtRoadTile(base, seed) {
  return mk(128, 256, (g, w, h) => {
    const R = rng(seed);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) { g.fillStyle = R() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,240,210,0.12)'; g.fillRect(R() * w, R() * h, 1 + R() * 2, 1 + R() * 2); }
    // tyre ruts
    for (const x of [w * 0.3, w * 0.7]) { g.fillStyle = 'rgba(40,25,10,0.18)'; g.fillRect(x - 7, 0, 14, h); g.fillStyle = 'rgba(40,25,10,0.12)'; g.fillRect(x - 3, 0, 6, h); }
    // soft edges blend into the grass
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.14, 'rgba(0,0,0,0)'); gr.addColorStop(0.86, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 2; i++) { const e = g.createLinearGradient(i ? w : 0, 0, i ? w - 16 : 16, 0); e.addColorStop(0, 'rgba(0,0,0,1)'); e.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = e; g.fillRect(i ? w - 16 : 0, 0, 16, h); }
    g.globalCompositeOperation = 'source-over';
  });
}
// crops: rows run along v
function cropTile(cols, seed, rows) {
  return mk(128, 128, (g, w, h) => {
    const R = rng(seed);
    g.fillStyle = cols[0]; g.fillRect(0, 0, w, h);
    const rw = w / rows;
    for (let r = 0; r < rows; r++) {
      g.fillStyle = cols[1]; g.fillRect(r * rw + rw * 0.18, 0, rw * 0.64, h);
      for (let k = 0; k < 90; k++) { g.fillStyle = R() < 0.5 ? cols[2] : cols[3]; g.fillRect(r * rw + rw * 0.15 + R() * rw * 0.7, R() * h, 1.5, 3 + R() * 4); }
    }
  });
}
const concreteTile = mk(128, 128, (g, w, h) => {
  const R = rng(111);
  noiseFill(g, w, h, R, '#a4a29c', 0.12, 2200, 2);
  g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, 0, w, 2); g.fillRect(0, 0, 2, h); g.fillRect(0, h / 2, w, 1); g.fillRect(w / 2, 0, 1, h);
  for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(60,55,45,0.12)'; ell(g, R() * w, R() * h, 8 + R() * 16, 6 + R() * 10); g.fill(); }
});
const metalTile = mk(64, 64, (g, w, h) => {
  g.fillStyle = '#8c9298'; g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 8) { g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(x, 0, 2, h); g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x + 5, 0, 2, h); }
  g.fillStyle = 'rgba(120,70,40,0.12)'; g.fillRect(0, h - 10, w, 10);
});
const plasterTile = mk(64, 64, (g, w, h) => { const R = rng(113); noiseFill(g, w, h, R, '#e2d6c0', 0.08, 900, 2); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, h - 4, w, 4); });
const redPlankTile = mk(64, 64, (g, w, h) => {
  const R = rng(114);
  for (let x = 0; x < w; x += 8) { const v = 0.85 + R() * 0.2; g.fillStyle = `rgb(${(150 * v) | 0},${(48 * v) | 0},${(36 * v) | 0})`; g.fillRect(x, 0, 8, h); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, 0, 1, h); }
  for (let i = 0; i < 200; i++) { g.fillStyle = 'rgba(0,0,0,0.1)'; g.fillRect(R() * w, R() * h, 1, 4); }
});
const stoneTile = mk(64, 64, (g, w, h) => {
  const R = rng(115);
  g.fillStyle = '#5b5852'; g.fillRect(0, 0, w, h);
  for (let row = 0; row < 4; row++) {
    let x = -R() * 16;
    while (x < w) {
      const l = 12 + R() * 14, v = 130 + R() * 50;
      g.fillStyle = `rgb(${v | 0},${(v - 4) | 0},${(v - 12) | 0})`;
      rr(g, x + 1, row * 16 + 1, l - 2, 14, 4); g.fill();
      if (x + l > w) { rr(g, x - w + 1, row * 16 + 1, l - 2, 14, 4); g.fill(); }
      x += l;
    }
  }
});
const containerTile = mk(64, 64, (g, w, h) => {
  g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 6) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, 0, 2, h); g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x + 3, 0, 1, h); }
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, w, 3); g.fillRect(0, h - 3, w, 3);
});
const sandbagTile = mk(64, 32, (g, w, h) => {
  g.fillStyle = '#6d6248'; g.fillRect(0, 0, w, h);
  for (let row = 0; row < 3; row++) for (let x = -((row % 2) * 10); x < w; x += 20) { g.fillStyle = row % 2 ? '#b5a57a' : '#a8996f'; rr(g, x + 1, row * 10 + 1, 18, 9, 4); g.fill(); g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(x + 4, row * 10 + 2, 12, 1.5); }
});
const hayTile = mk(64, 64, (g, w, h) => {
  const R = rng(117);
  g.fillStyle = '#d8b75e'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 400; i++) { g.strokeStyle = R() < 0.5 ? 'rgba(150,110,30,0.5)' : 'rgba(255,240,170,0.6)'; g.lineWidth = 1; const x = R() * w, y = R() * h, a = R() * 0.6 - 0.3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 8, y + Math.sin(a) * 8); g.stroke(); }
});
// fences (alpha-cut): u along the fence (one tile = 64 units), v up
const picketTile = mk(64, 64, g => {
  g.fillStyle = '#efe9dc';
  for (let x = 2; x < 64; x += 16) { g.beginPath(); g.moveTo(x, 64); g.lineTo(x, 10); g.lineTo(x + 5, 3); g.lineTo(x + 10, 10); g.lineTo(x + 10, 64); g.fill(); }
  g.fillRect(0, 20, 64, 6); g.fillRect(0, 46, 64, 6);
  g.fillStyle = 'rgba(0,0,0,0.12)'; for (let x = 2; x < 64; x += 16) g.fillRect(x + 8, 10, 2, 54);
});
const chainTile = mk(64, 64, g => {
  g.strokeStyle = 'rgba(190,198,205,0.9)'; g.lineWidth = 1.2;
  for (let k = -64; k < 128; k += 7) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 64, 64); g.stroke(); g.beginPath(); g.moveTo(k + 64, 0); g.lineTo(k, 64); g.stroke(); }
  g.fillStyle = '#7b8288'; g.fillRect(0, 0, 64, 3); g.fillRect(0, 0, 4, 64);
});
const railTile = mk(64, 32, g => {
  g.fillStyle = '#b9bec4'; g.fillRect(0, 2, 64, 6); g.fillRect(0, 16, 64, 4);
  g.fillStyle = '#80868c'; g.fillRect(0, 8, 64, 1.5); g.fillRect(2, 0, 6, 32); g.fillRect(34, 0, 6, 32);
});

// per-biome colours for the new terrain features (water, fields, minimap)
const BIG = {
  forest: { water: ['#2c6aa0', '#5aa0d0'], wheat: cropTile(['#a88c3e', '#d9bd5c', '#f0d878', '#b8963a'], 121, 6), corn: '#6f9a3a', cornTop: '#d8c45a',
    mm: { ground: '#4f7a3c', forest: '#3a6630', hill: 'rgba(255,255,220,', water: '#3a78b8', road: '#c9c2b0', dirt: '#a3865a', field: '#c8b05a', corn: '#7fa043', pad: '#8e8d86', bld: '#c9b8a3', town: 'rgba(190,175,150,0.35)' },
    dirtRoad: dirtRoadTile('#8a6e48', 122) },
  autumn: { water: ['#2f6890', '#5e9ab8'], wheat: cropTile(['#9a7a34', '#cfa448', '#e8c060', '#a8822c'], 123, 6), corn: '#a08a3a', cornTop: '#e0b850',
    mm: { ground: '#7a6a35', forest: '#8a4a22', hill: 'rgba(255,240,200,', water: '#3a6e98', road: '#c9bfa8', dirt: '#8f6a40', field: '#c9a24a', corn: '#a99046', pad: '#8e8a80', bld: '#c4ad94', town: 'rgba(200,175,140,0.35)' },
    dirtRoad: dirtRoadTile('#7e5e3a', 124) },
  desert: { water: ['#2a7aa0', '#64b4c8'], wheat: cropTile(['#a8904a', '#cdb468', '#e6d088', '#b09a50'], 125, 6), corn: '#7d8f3e', cornTop: '#cdbb60',
    mm: { ground: '#c9a46a', forest: '#8a8a4a', hill: 'rgba(255,240,210,', water: '#3a8ab0', road: '#7a7670', dirt: '#a07a4a', field: '#b8a05a', corn: '#8d9a48', pad: '#9a958a', bld: '#e0cba8', town: 'rgba(120,90,60,0.25)' },
    dirtRoad: dirtRoadTile('#b08a58', 126) },
  snow: { water: ['#3a6a8a', '#7aa8c4'], wheat: cropTile(['#c8cfd6', '#e8edf2', '#ffffff', '#b8a888'], 127, 6), corn: '#8a8a62', cornTop: '#e8ecef',
    mm: { ground: '#d6dee6', forest: '#5a7a6a', hill: 'rgba(255,255,255,', water: '#5a88aa', road: '#6e7276', dirt: '#9a8a76', field: '#e4e6e0', corn: '#a8a68a', pad: '#9aa0a6', bld: '#b9a796', town: 'rgba(90,100,110,0.2)' },
    dirtRoad: dirtRoadTile('#9a9080', 128) },
};

// the whole map drawn top-down (rivers, roads, fields, buildings) for the minimap and the big map
function minimapImage(map, N = 1024) {
  const B = BIG[map.biome] || BIG.forest, C = B.mm, k = N / map.W;
  return mk(N, N, g => {
    g.fillStyle = C.ground; g.fillRect(0, 0, N, N);
    g.scale(k, k);
    if (map.hgt) {
      const n = map.hgN, st = 4, cs = S.HG * st;
      for (let j = 0; j < n; j += st) for (let i = 0; i < n; i += st) {
        const h = map.hgt[j * n + i];
        if (h > 12) { g.fillStyle = C.hill + Math.min(0.32, h / 400) + ')'; g.fillRect(i * S.HG - cs / 2, j * S.HG - cs / 2, cs, cs); }
      }
    }
    for (const f of map.forests) { g.fillStyle = C.forest; g.globalAlpha = 0.5; circ(g, f.x, f.y, f.r); g.fill(); }
    g.globalAlpha = 1;
    for (const t of map.towns) { g.fillStyle = C.town; circ(g, t.x, t.y, t.r * 0.9); g.fill(); }
    for (const f of map.fields) { g.fillStyle = f.k === 'corn' ? C.corn : f.k === 'pad' ? C.pad : C.field; g.fillRect(f.x, f.y, f.w, f.h); }
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const r of map.rivers) {
      g.strokeStyle = C.water;
      for (let i = 0; i < r.pts.length - 1; i++) { const a = r.pts[i], b = r.pts[i + 1]; g.lineWidth = a[2] * 2 + 6; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
    }
    for (const r of map.roads) {
      g.strokeStyle = r.k === 'dirt' ? C.dirt : C.road; g.lineWidth = r.w * (r.k === 'dirt' ? 0.8 : 1.1);
      g.beginPath(); r.pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke();
    }
    for (const b of map.bridges) { g.fillStyle = C.road; g.fillRect(b.x, b.y, b.w, b.h); g.fillStyle = 'rgba(0,0,0,0.5)'; if (b.horiz) { g.fillRect(b.x, b.y, b.w, 10); g.fillRect(b.x, b.y + b.h - 10, b.w, 10); } else { g.fillRect(b.x, b.y, 10, b.h); g.fillRect(b.x + b.w - 10, b.y, 10, b.h); } }
    for (const c of map.circles) if (c.big || c.k === 'r') { g.fillStyle = 'rgba(120,120,120,0.8)'; circ(g, c.x, c.y, c.r); g.fill(); }
    for (const w of map.walls) if (w.b < 0 && w.k !== 'car') { g.fillStyle = w.k === 'cont' ? '#5a7aa0' : 'rgba(60,60,60,0.8)'; g.fillRect(w.x, w.y, Math.max(w.w, 10), Math.max(w.h, 10)); }
    for (const b of map.buildings) {
      g.fillStyle = b.mil ? '#7b8466' : b.ruin ? '#8f8478' : C.bld; g.fillRect(b.x, b.y, b.w, b.h);
      g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 10; g.strokeRect(b.x, b.y, b.w, b.h);
    }
  });
}

const glowCache = new Map();
function glow(color) {
  if (!glowCache.has(color)) {
    glowCache.set(color, mk(64, 64, g => {
      const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
      gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = 0.55; g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    }));
  }
  return glowCache.get(color);
}

// ------------------------------------------------------------------ world decoration (from map seed)
function decorate(map) {
  const R = rng(map.seed ^ 0x5bd1e995), B = BIOME[map.biome] || BIOME.forest;
  const blocked = (x, y) => S.buildingAt(map, x, y) >= 0 || S.waterAt(map, x, y) > 0;
  // dirt patches, painted into the terrain's detail layer
  const dirt = [];
  for (let i = 0; i < 260; i++) {
    const x = R() * map.W, y = R() * map.W;
    if (!blocked(x, y)) dirt.push({ x, y, s: 110 + R() * 200, v: (R() * 3) | 0, a: R() * TAU });
  }
  const looks = map.buildings.map((b, i) => ({ floor: b.mil || b.kind === 'warehouse' || b.kind === 'hangar' ? 'conc' : i % 3 === 0 ? 'tile' : 'wood', roof: (i * 7 + map.seed) % B.roofs.length, chim: b.kind === 'house' || b.kind === 'big' ? (R() < 0.6 ? [R(), R()] : null) : null }));
  return { dirt, looks, B, X: BIG[map.biome] || BIG.forest, biome: BIOME[map.biome] ? map.biome : 'forest' };
}

// ------------------------------------------------------------------ guns (top-down, pointing +x, origin at the grip)
function drawGun(g, key) {
  const dark = '#24262a', mid = '#3a3d43', wood = '#7a4b2a', hl = 'rgba(255,255,255,0.18)';
  g.lineJoin = 'round';
  switch (key) {
    case 'pistol':
      g.fillStyle = dark; rr(g, -2, -3, 16, 6, 1.5); g.fill();
      g.fillStyle = hl; g.fillRect(0, -2.5, 13, 1.2);
      break;
    case 'smg':
      g.fillStyle = mid; g.fillRect(-11, -1.8, 9, 3.6);
      g.fillStyle = dark; rr(g, -3, -3.5, 18, 7, 2); g.fill();
      g.fillRect(14, -1.5, 8, 3);
      g.fillStyle = hl; g.fillRect(-1, -3, 14, 1.2);
      break;
    case 'shotgun':
      g.fillStyle = wood; rr(g, -15, -3, 13, 6, 2); g.fill();
      g.fillStyle = dark; g.fillRect(-3, -3.5, 14, 7);
      g.fillStyle = mid; g.fillRect(10, -2, 20, 4);
      g.fillStyle = wood; rr(g, 13, -3.2, 9, 6.4, 1.5); g.fill();
      g.fillStyle = hl; g.fillRect(10, -1.8, 20, 1);
      break;
    case 'rifle':
      g.fillStyle = dark; rr(g, -15, -3, 11, 6, 2); g.fill();
      g.fillStyle = mid; rr(g, -5, -4, 21, 8, 2); g.fill();
      g.fillStyle = dark; rr(g, 15, -3, 11, 6, 1.5); g.fill();
      g.fillRect(25, -1.2, 9, 2.4);
      g.fillStyle = '#1a1b1e'; g.fillRect(2, -1.5, 8, 3);
      g.fillStyle = hl; g.fillRect(-4, -3.5, 19, 1.2);
      break;
    case 'sniper':
      g.fillStyle = '#4e5a3a'; rr(g, -17, -3.5, 15, 7, 2.5); g.fill();
      g.fillStyle = '#5c6a45'; rr(g, -3, -3.5, 20, 7, 2); g.fill();
      g.fillStyle = dark; g.fillRect(16, -1.5, 26, 3);
      g.fillStyle = '#111'; rr(g, 0, -2.6, 16, 5.2, 2.5); g.fill();
      g.fillStyle = '#5bc0ff'; g.fillRect(15, -1.8, 1.5, 3.6);
      g.fillStyle = hl; g.fillRect(1, -2.2, 14, 1);
      break;
  }
}

// ------------------------------------------------------------------ characters
const SKINS = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#d9a066'];
const HAIR = ['#2b1d14', '#4a3020', '#1a1a1a', '#8a5a2b', '#c9a15a', '#5a2d1a'];

function drawHat(g, hat, cloth) {
  switch (hat) {
    case 1: // cap with a forward brim
      g.fillStyle = shade(cloth, -0.25); g.beginPath(); g.arc(0, 0, 8.8, Math.PI * 0.5, Math.PI * 1.5); g.closePath(); g.fill();
      circ(g, 0, 0, 8.2); g.fill();
      g.fillStyle = shade(cloth, -0.45); g.beginPath(); g.ellipse(8, 0, 5, 7, 0, -Math.PI / 2, Math.PI / 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.25)'; circ(g, -1, 0, 1.6); g.fill();
      break;
    case 2: // beanie
      g.fillStyle = shade(cloth, -0.15); circ(g, -0.5, 0, 9); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1;
      for (let i = -6; i <= 6; i += 3) { g.beginPath(); g.moveTo(-8, i); g.lineTo(6, i); g.stroke(); }
      g.fillStyle = '#f4f4f4'; circ(g, -2, 0, 3); g.fill();
      break;
    case 3: // cowboy hat
      g.fillStyle = '#7a5230'; ell(g, 0, 0, 15, 14); g.fill();
      g.strokeStyle = '#4d331d'; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = '#8f6339'; ell(g, -1, 0, 8, 7); g.fill();
      g.fillStyle = '#3b2716'; g.fillRect(-5, -7.5, 2, 15);
      break;
    case 4: // crown
      g.fillStyle = '#f5c542';
      g.beginPath();
      for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, r = i % 2 ? 6 : 10; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      g.closePath(); g.fill(); g.strokeStyle = '#a77d14'; g.lineWidth = 1.2; g.stroke();
      g.fillStyle = '#e63946'; circ(g, 0, 0, 2.4); g.fill();
      break;
    case 5: // bandana
      g.fillStyle = '#d62839'; g.beginPath(); g.arc(0, 0, 8.8, Math.PI * 0.45, Math.PI * 1.55); g.closePath(); g.fill();
      g.fillStyle = '#fff'; for (const [x, y] of [[-4, -3], [-3, 3], [-6, 0]]) { circ(g, x, y, 1); g.fill(); }
      g.fillStyle = '#b01f2e'; g.beginPath(); g.moveTo(-8, -1); g.lineTo(-14, -4); g.lineTo(-13, 2); g.closePath(); g.fill();
      break;
  }
}

// o: { x, y, a, color, id, walk, move, gun, recoil, armor, vest, helmet, hat, bag, hit, downed, sitting }
function drawSoldier(g, o) {
  const skin = SKINS[o.id % SKINS.length], hair = HAIR[(o.id * 7) % HAIR.length];
  const cloth = o.color, clothDark = shade(cloth, -0.35), outline = 'rgba(20,20,22,0.9)';
  g.save();
  g.translate(o.x, o.y);
  if (!o.sitting) { g.fillStyle = 'rgba(0,0,0,0.28)'; ell(g, 4, 6, o.downed ? 22 : 19, 16); g.fill(); }
  g.rotate(o.a);
  if (o.downed) g.rotate(0.5 + Math.sin(o.walk * 0.6) * 0.15);
  const sw = o.downed ? Math.sin(o.walk) * 5 : Math.sin(o.walk) * 7 * o.move;

  // legs/boots (stretched out behind when crawling)
  g.fillStyle = '#2b2622';
  if (o.downed) {
    g.strokeStyle = shade(cloth, -0.5); g.lineWidth = 6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-6, 6); g.lineTo(-22 + sw, 9); g.moveTo(-6, -6); g.lineTo(-22 - sw, -9); g.stroke();
    ell(g, -24 + sw, 9, 4.5, 3.5); g.fill(); ell(g, -24 - sw, -9, 4.5, 3.5); g.fill();
  } else if (!o.sitting) {
    ell(g, 2 + sw, 8, 6.5, 4.2); g.fill();
    ell(g, 2 - sw, -8, 6.5, 4.2); g.fill();
  }

  // backpack
  const bag = o.bag == null ? 1 : o.bag;
  if (bag > 0 && !o.downed) {
    const bw = bag === 2 ? 14 : 10, bh = bag === 2 ? 24 : 18;
    g.fillStyle = shade(cloth, -0.55); rr(g, -9 - bw, -bh / 2, bw, bh, 4); g.fill();
    g.fillStyle = shade(cloth, -0.4); rr(g, -8 - bw, -bh / 2 + 2, bw * 0.55, bh - 4, 3); g.fill();
    if (bag === 2) { g.fillStyle = '#6b5a3a'; g.fillRect(-9 - bw - 3, -bh / 2 + 3, 4, bh - 6); }
  }

  // torso
  g.fillStyle = cloth; ell(g, -1, 0, 11, 17); g.fill();
  g.lineWidth = 2; g.strokeStyle = outline; g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.18)'; ell(g, 1, -4, 6, 9); g.fill();
  const vest = o.vest || (o.armor > 0 ? 1 : 0);
  if (o.armor > 0 && vest) {
    const vc = ['#3c4c5e', '#3c4c5e', '#2f4a3a', '#2b2b33'][vest];
    g.fillStyle = vc; rr(g, -8, -11, 14, 22, 5); g.fill();
    g.strokeStyle = shade('#3c4c5e', -0.4); g.lineWidth = 1.5; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(-5, -8, 8, 4); g.fillRect(-5, 4, 8, 4);
    if (vest >= 3) { g.fillStyle = '#c9a227'; g.fillRect(-3, -2, 4, 4); }
  }

  const kick = o.recoil * 5;
  const showGun = o.gun && !o.downed;
  const gunLen = showGun ? S.WEAPONS[o.gun].len : 0;
  const gx = 10 - kick, gy = 4;
  let rh, lh;
  if (showGun) {
    rh = [gx + 2, gy + 2];
    lh = [gx + (o.gun === 'pistol' ? 4 : gunLen * 0.55), gy - (o.gun === 'pistol' ? 3 : 0)];
  } else if (o.downed) {
    rh = [14 + sw, 12]; lh = [14 - sw, -12];
  } else {
    rh = [12, 11]; lh = [12, -11];
  }
  const arm = (sx, sy, hx, hy) => {
    g.lineCap = 'round';
    g.strokeStyle = outline; g.lineWidth = 8.5; g.beginPath(); g.moveTo(sx, sy); g.lineTo(hx, hy); g.stroke();
    g.strokeStyle = clothDark; g.lineWidth = 6; g.beginPath(); g.moveTo(sx, sy); g.lineTo(hx, hy); g.stroke();
  };
  arm(0, 13, rh[0], rh[1]);
  arm(0, -13, lh[0], lh[1]);
  if (showGun) { g.save(); g.translate(gx, gy); drawGun(g, o.gun); g.restore(); }
  g.fillStyle = skin; g.strokeStyle = outline; g.lineWidth = 1.5;
  circ(g, rh[0], rh[1], 3.6); g.fill(); g.stroke();
  circ(g, lh[0], lh[1], 3.6); g.fill(); g.stroke();

  // head
  circ(g, 1, 0, 8.5); g.fillStyle = skin; g.fill(); g.strokeStyle = outline; g.lineWidth = 2; g.stroke();
  const helmet = o.helmet || 0;
  if (helmet > 0) {
    g.fillStyle = ['#4d5a3a', '#4d5a3a', '#3f4a52', '#22252b'][helmet];
    g.beginPath(); g.arc(0, 0, 9.5, Math.PI * 0.35, Math.PI * 1.65); g.closePath(); g.fill();
    g.strokeStyle = '#1d2218'; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.15)'; ell(g, -2, -3, 4, 2.5); g.fill();
    if (helmet >= 3) { g.fillStyle = '#7fd1ff'; g.fillRect(5, -5, 2.5, 10); }
  } else if (o.hat) {
    drawHat(g, o.hat, cloth);
  } else {
    g.fillStyle = hair; g.beginPath(); g.arc(0, 0, 8.6, Math.PI * 0.45, Math.PI * 1.55); g.closePath(); g.fill();
  }
  if (!helmet && o.hat !== 3 && o.hat !== 4) { g.fillStyle = shade(skin, -0.2); circ(g, 9, 0, 1.8); g.fill(); }

  if (o.hit > 0) { g.globalAlpha = o.hit; g.strokeStyle = '#ff3b3b'; g.lineWidth = 3; circ(g, 0, 0, 21); g.stroke(); g.globalAlpha = 1; }
  g.restore();
}

function drawParachute(g, x, y, color, t) {
  g.save(); g.translate(x, y - 6);
  const sway = Math.sin(t / 400) * 0.08;
  g.rotate(sway);
  g.strokeStyle = 'rgba(40,40,40,0.7)'; g.lineWidth = 1;
  g.beginPath();
  for (const sx of [-30, -15, 15, 30]) { g.moveTo(0, 18); g.lineTo(sx, -12); }
  g.stroke();
  for (let i = 0; i < 6; i++) {
    g.fillStyle = i % 2 ? '#f4f4f4' : color;
    g.beginPath(); g.moveTo(0, -14); g.arc(0, -14, 40, Math.PI + (i * Math.PI) / 6, Math.PI + ((i + 1) * Math.PI) / 6); g.closePath(); g.fill();
  }
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2; g.beginPath(); g.arc(0, -14, 40, Math.PI, TAU); g.stroke();
  g.restore();
}

function drawPlane(g, x, y, a) {
  g.save(); g.translate(x + 60, y + 80); g.rotate(a);
  g.fillStyle = 'rgba(0,0,0,0.2)';
  g.beginPath(); g.ellipse(0, 0, 120, 16, 0, 0, TAU); g.fill(); g.fillRect(-20, -110, 40, 220);
  g.restore();
  g.save(); g.translate(x, y); g.rotate(a);
  g.fillStyle = '#aeb6bf';
  g.beginPath(); g.moveTo(-20, -8); g.lineTo(-10, -115); g.lineTo(22, -115); g.lineTo(26, -8); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(-20, 8); g.lineTo(-10, 115); g.lineTo(22, 115); g.lineTo(26, 8); g.closePath(); g.fill();
  g.fillStyle = '#9aa3ad';
  g.beginPath(); g.moveTo(-95, -4); g.lineTo(-108, -40); g.lineTo(-90, -40); g.lineTo(-75, -4); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(-95, 4); g.lineTo(-108, 40); g.lineTo(-90, 40); g.lineTo(-75, 4); g.closePath(); g.fill();
  g.fillStyle = '#d5dbe1'; g.beginPath(); g.ellipse(0, 0, 118, 17, 0, 0, TAU); g.fill();
  g.strokeStyle = '#7d8790'; g.lineWidth = 2; g.stroke();
  g.fillStyle = '#4cc9f0'; g.beginPath(); g.ellipse(100, 0, 12, 9, 0, -Math.PI / 2, Math.PI / 2); g.fill();
  g.fillStyle = '#5d6670'; for (const sy of [-60, 60]) { rr(g, 4, sy - 6, 30, 12, 5); g.fill(); }
  g.fillStyle = '#e63946'; g.fillRect(-60, -3, 120, 6);
  g.restore();
}

function drawBuggy(g, v, color, t) {
  g.save(); g.translate(v.x, v.y);
  g.scale(1.35, 1.35);
  g.fillStyle = 'rgba(0,0,0,0.3)'; ell(g, 5, 7, 38, 26); g.fill();
  g.rotate(v.a);
  const wheel = (x, y) => { g.fillStyle = '#1d1d1f'; rr(g, x - 9, y - 5, 18, 10, 3); g.fill(); g.fillStyle = '#444'; g.fillRect(x - 6, y - 1, 12, 2); };
  wheel(17, -21); wheel(17, 21); wheel(-19, -21); wheel(-19, 21);
  g.fillStyle = color; rr(g, -30, -17, 62, 34, 9); g.fill();
  g.strokeStyle = shade(color, -0.5); g.lineWidth = 2.5; g.stroke();
  g.fillStyle = shade(color, 0.25); rr(g, 14, -13, 16, 26, 6); g.fill();
  g.fillStyle = '#2a2a2e'; rr(g, -16, -15, 26, 30, 5); g.fill();
  g.fillStyle = '#5a4636'; rr(g, -13, -14, 12, 11, 3); g.fill(); rr(g, -13, 3, 12, 11, 3); g.fill();
  g.strokeStyle = '#1a1a1c'; g.lineWidth = 3;
  g.strokeRect(-18, -16, 30, 32);
  g.fillStyle = '#ffd166'; g.fillRect(29, -12, 3, 6); g.fillRect(29, 6, 3, 6);
  if (v.hp < 120) { g.fillStyle = 'rgba(40,40,40,0.6)'; circ(g, 20, 0, 6 + Math.sin(t / 90) * 2); g.fill(); }
  g.restore();
}

function drawCrate(g, x, y, falling, t) {
  g.save(); g.translate(x, y);
  if (!falling) { g.fillStyle = 'rgba(0,0,0,0.3)'; rr(g, -18, -14, 40, 34, 4); g.fill(); }
  const s = falling ? 1.25 : 1;
  g.scale(s, s);
  g.fillStyle = '#c0392b'; rr(g, -20, -18, 40, 36, 4); g.fill();
  g.strokeStyle = '#7b2218'; g.lineWidth = 2.5; g.stroke();
  g.fillStyle = '#e8e8e8'; g.fillRect(-20, -3, 40, 6); g.fillRect(-3, -18, 6, 36);
  g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(-17, -15, 34, 4);
  g.restore();
  if (falling) drawParachute(g, x, y - 18, '#e63946', t);
  else {
    g.save(); g.globalAlpha = 0.5 + 0.3 * Math.sin(t / 200);
    g.strokeStyle = '#ff5a5a'; g.lineWidth = 3; circ(g, x, y, 30 + Math.sin(t / 200) * 4); g.stroke();
    g.restore();
  }
}

function drawGrenade(g, x, y, kind) {
  g.fillStyle = 'rgba(0,0,0,0.3)'; ell(g, x + 2, y + 3, 6, 4); g.fill();
  g.fillStyle = kind === 's' ? '#8d99ae' : '#4d5a3a'; circ(g, x, y, 6); g.fill();
  g.strokeStyle = '#1a1a1a'; g.lineWidth = 1.5; g.stroke();
  g.fillStyle = '#c9ccd1'; g.fillRect(x - 1.5, y - 9, 3, 4);
}

const SMOKE = mk(128, 128, g => {
  const gr = g.createRadialGradient(64, 64, 10, 64, 64, 64);
  gr.addColorStop(0, 'rgba(225,228,232,0.95)'); gr.addColorStop(0.6, 'rgba(205,210,216,0.8)'); gr.addColorStop(1, 'rgba(200,205,210,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
});

// ------------------------------------------------------------------ items
const ITEM_COLORS = { b: '#f2e6c9', m: '#ff4d6d', v: '#5aa9ff', h: '#8fb36b', x: '#ffd166', f: '#9bbf6a', s: '#adb5bd', c: '#ff5a5a' };
function itemColor(it) {
  if (it.kind === 'g') return S.TIERS[it.t || 0].color;
  if (it.kind === 'a') return S.AMMO_COLORS[it.k];
  if (it.kind === 'v' || it.kind === 'h') return S.TIERS[Math.min(3, it.n)].color;
  return ITEM_COLORS[it.kind] || '#fff';
}
function drawItem(g, it, t) {
  if (it.kind === 'c') { drawCrate(g, it.x, it.y, false, t); return; }
  const bob = Math.sin(t / 320 + it.id) * 1.8;
  const col = itemColor(it);
  g.save();
  g.translate(it.x, it.y);
  g.drawImage(glow(col), -30, -30, 60, 60);
  g.fillStyle = 'rgba(0,0,0,0.25)'; ell(g, 0, 10, 16, 5); g.fill();
  g.translate(0, bob);
  switch (it.kind) {
    case 'g':
      g.save(); g.rotate(-0.35); g.scale(1.15, 1.15);
      g.translate(-S.WEAPONS[it.k].len / 2 + 2, 0); drawGun(g, it.k);
      g.restore();
      break;
    case 'a':
      g.fillStyle = '#3b3f2e'; rr(g, -12, -8, 24, 16, 2.5); g.fill();
      g.strokeStyle = col; g.lineWidth = 2; g.stroke();
      g.fillStyle = col;
      for (let i = 0; i < 4; i++) { rr(g, -9 + i * 5, -5, 3.2, 10, 1.5); g.fill(); }
      break;
    case 'b':
      g.fillStyle = '#efe4c8'; rr(g, -11, -6, 22, 12, 6); g.fill();
      g.strokeStyle = '#b9a984'; g.lineWidth = 1.5; g.stroke();
      g.beginPath(); g.moveTo(-3, -6); g.lineTo(-3, 6); g.moveTo(3, -6); g.lineTo(3, 6); g.stroke();
      break;
    case 'm':
      g.fillStyle = '#f4f4f4'; rr(g, -12, -10, 24, 20, 3); g.fill();
      g.strokeStyle = '#999'; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = '#e63946'; g.fillRect(-2.5, -7, 5, 14); g.fillRect(-7, -2.5, 14, 5);
      break;
    case 'v':
      g.fillStyle = ['#4d7fb8', '#4d7fb8', '#2f6a55', '#2b2b33'][it.n] || '#4d7fb8';
      g.beginPath(); g.moveTo(-11, -10); g.lineTo(-5, -12); g.lineTo(0, -7); g.lineTo(5, -12); g.lineTo(11, -10);
      g.lineTo(12, 10); g.lineTo(-12, 10); g.closePath(); g.fill();
      g.strokeStyle = col; g.lineWidth = 2; g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(-7, -2, 14, 3); g.fillRect(-7, 4, 14, 3);
      break;
    case 'h':
      g.fillStyle = ['#4d5a3a', '#4d5a3a', '#3f4a52', '#22252b'][it.n] || '#4d5a3a';
      g.beginPath(); g.arc(0, 2, 12, Math.PI, TAU); g.lineTo(13, 4); g.lineTo(-13, 4); g.closePath(); g.fill();
      g.strokeStyle = col; g.lineWidth = 2; g.stroke();
      break;
    case 'x':
      g.fillStyle = '#2b2d31'; rr(g, -12, -7, 24, 14, 3); g.fill(); g.strokeStyle = col; g.lineWidth = 2; g.stroke();
      g.fillStyle = col;
      if (it.k === 'scope') { circ(g, -6, 0, 4); g.fill(); g.fillRect(-2, -2, 12, 4); }
      else if (it.k === 'extmag') { g.fillRect(-4, -5, 8, 10); g.fillRect(-4, 5, 6, 3); }
      else { g.fillRect(-8, -2, 16, 4); g.fillRect(-2, -5, 4, 10); }
      break;
    case 'f': case 's':
      drawGrenade(g, 0, 0, it.kind);
      if (it.n > 1) { g.fillStyle = '#fff'; g.font = '800 10px system-ui'; g.textAlign = 'center'; g.fillText('x' + it.n, 10, -8); }
      break;
  }
  g.restore();
}

window.ART = {
  shade, rr, grassTile, BIOME, woodTile, tileFloor, brickTile, ROOFS, TREES, ROCKS, BUSHES, DIRT,
  roadTile, streetTile, concreteTile, metalTile, plasterTile, redPlankTile, stoneTile, containerTile, sandbagTile, hayTile, picketTile, chainTile, railTile,
  BIG, minimapImage,
  decorate, drawGun, drawSoldier, drawItem, drawParachute, drawPlane, drawBuggy, drawCrate, drawGrenade, SMOKE, itemColor,
};
})();
