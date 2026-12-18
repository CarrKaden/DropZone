// Generates the home-screen icons (PNG) with no dependencies.
const zlib = require('zlib'), fs = require('fs'), path = require('path');
const table = [];
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
function pixel(u, v) {
  const d = Math.hypot(u - 0.5, v - 0.5);
  let c = [0x3e, 0x7a, 0x30];                       // grass
  if ((Math.floor(u * 12) + Math.floor(v * 12)) % 2) c = [0x45, 0x83, 0x36];
  if (d > 0.40) c = c.map((x, i) => x * 0.55 + [70, 90, 255][i] * 0.45); // zone outside
  if (Math.abs(d - 0.40) < 0.018) c = [150, 165, 255]; // zone edge
  const pd = Math.hypot(u - 0.5, v - 0.5);
  if (pd < 0.15) c = [0xff, 0x6b, 0x9a];             // player
  if (Math.abs(pd - 0.15) < 0.02) c = [26, 26, 26];
  if (u > 0.58 && u < 0.82 && Math.abs(v - 0.5) < 0.03) c = [29, 29, 31]; // gun
  return c;
}
function png(size) {
  const ss = 3, raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const c = pixel((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size); r += c[0]; g += c[1]; b += c[2];
      }
      const o = y * (size * 4 + 1) + 1 + x * 4, n = ss * ss;
      raw[o] = r / n; raw[o + 1] = g / n; raw[o + 2] = b / n; raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
for (const s of [180, 512]) fs.writeFileSync(path.join(__dirname, '..', 'public', `icon-${s}.png`), png(s));
console.log('icons written');
