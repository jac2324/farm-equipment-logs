// Minimal hand-rolled PNG encoder (no deps) to generate the app icons.
// Draws a simple "hour meter gauge" mark on a green rounded-square background.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = [];
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      t[n] = c >>> 0;
    }
    return t;
  })());
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    crc = table[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // color type RGBA
  ihdrData[10] = 0;
  ihdrData[11] = 0;
  ihdrData[12] = 0;
  const ihdr = chunk('IHDR', ihdrData);

  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // no filter
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idatData = zlib.deflateSync(raw, { level: 9 });
  const idat = chunk('IDAT', idatData);
  const iend = chunk('IEND', Buffer.alloc(0));
  return Buffer.concat([sig, ihdr, idat, iend]);
}

function makeIcon(size, { maskableSafe }) {
  const buf = Buffer.alloc(size * size * 4);
  const set = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = a;
  };

  // Colors
  const bg = [45, 106, 79];      // dark farm green
  const bg2 = [58, 135, 99];     // slightly lighter green (gradient feel)
  const face = [246, 244, 235];  // cream gauge face
  const rim = [30, 74, 54];      // dark rim
  const needle = [196, 90, 32];  // rust/orange needle
  const tick = [92, 88, 78];

  const cx = size / 2, cy = size / 2;
  const cornerR = size * 0.22; // rounded square corner radius

  const inRoundedSquare = (x, y) => {
    const half = size / 2;
    const dx = Math.abs(x - cx) - (half - cornerR);
    const dy = Math.abs(y - cy) - (half - cornerR);
    if (dx <= 0 || dy <= 0) return true;
    return (dx * dx + dy * dy) <= cornerR * cornerR;
  };

  // background fill (rounded square, or full bleed if maskable safe area needed)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (maskableSafe) {
        // full-bleed background (Android will mask it)
        const t = y / size;
        const r = Math.round(bg[0] + (bg2[0] - bg[0]) * t);
        const g = Math.round(bg[1] + (bg2[1] - bg[1]) * t);
        const b = Math.round(bg[2] + (bg2[2] - bg[2]) * t);
        set(x, y, r, g, b, 255);
      } else if (inRoundedSquare(x, y)) {
        const t = y / size;
        const r = Math.round(bg[0] + (bg2[0] - bg[0]) * t);
        const g = Math.round(bg[1] + (bg2[1] - bg[1]) * t);
        const b = Math.round(bg[2] + (bg2[2] - bg[2]) * t);
        set(x, y, r, g, b, 255);
      }
    }
  }

  // Gauge circle (hour meter). Keep within maskable safe zone (~center 66%).
  const gaugeR = size * (maskableSafe ? 0.30 : 0.34);
  const rimR = gaugeR;
  const faceR = gaugeR * 0.86;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx, dy = y - cy;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d <= rimR) {
        if (d > faceR) {
          set(x, y, rim[0], rim[1], rim[2], 255);
        } else {
          set(x, y, face[0], face[1], face[2], 255);
        }
      }
    }
  }

  // Tick marks around the face (12 ticks)
  for (let t = 0; t < 12; t++) {
    const angle = (t / 12) * Math.PI * 2 - Math.PI / 2;
    const rOuter = faceR * 0.92;
    const rInner = faceR * (t % 3 === 0 ? 0.72 : 0.80);
    const steps = 20;
    for (let s = 0; s <= steps; s++) {
      const r = rInner + (rOuter - rInner) * (s / steps);
      const x = Math.round(cx + Math.cos(angle) * r);
      const y = Math.round(cy + Math.sin(angle) * r);
      set(x, y, tick[0], tick[1], tick[2], 255);
      set(x + 1, y, tick[0], tick[1], tick[2], 255);
    }
  }

  // Needle pointing to ~upper-right (like an hour meter reading)
  const needleAngle = -Math.PI / 2 + Math.PI * 0.62;
  const needleLen = faceR * 0.78;
  const steps = Math.ceil(needleLen);
  for (let s = 0; s <= steps; s++) {
    const r = (s / steps) * needleLen;
    const x = cx + Math.cos(needleAngle) * r;
    const y = cy + Math.sin(needleAngle) * r;
    const thickness = 2.6 * (1 - s / steps) + 0.8;
    for (let ox = -thickness; ox <= thickness; ox++) {
      for (let oy = -thickness; oy <= thickness; oy++) {
        if (ox * ox + oy * oy <= thickness * thickness) {
          set(Math.round(x + ox), Math.round(y + oy), needle[0], needle[1], needle[2], 255);
        }
      }
    }
  }
  // center hub
  const hubR = faceR * 0.10;
  for (let y = -hubR; y <= hubR; y++) {
    for (let x = -hubR; x <= hubR; x++) {
      if (x * x + y * y <= hubR * hubR) {
        set(Math.round(cx + x), Math.round(cy + y), rim[0], rim[1], rim[2], 255);
      }
    }
  }

  return buf;
}

const outDir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(outDir, { recursive: true });

const jobs = [
  { size: 192, file: 'icon-192.png', maskableSafe: false },
  { size: 512, file: 'icon-512.png', maskableSafe: false },
  { size: 192, file: 'icon-maskable-192.png', maskableSafe: true },
  { size: 512, file: 'icon-maskable-512.png', maskableSafe: true },
];

for (const job of jobs) {
  const rgba = makeIcon(job.size, { maskableSafe: job.maskableSafe });
  const png = encodePNG(job.size, job.size, rgba);
  fs.writeFileSync(path.join(outDir, job.file), png);
  console.log('wrote', job.file, png.length, 'bytes');
}
