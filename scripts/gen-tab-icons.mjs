import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../WAPP/assets");
const SIZE = 81;

function crcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

const CRC = crcTable();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) {
    c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(pixels) {
  const stride = SIZE * 4 + 1;
  const raw = Buffer.alloc(stride * SIZE);
  for (let y = 0; y < SIZE; y += 1) {
    const row = y * stride;
    raw[row] = 0;
    pixels.copy(raw, row + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 0 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function canvas() {
  return Buffer.alloc(SIZE * SIZE * 4);
}

function setPixel(px, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const i = (y * SIZE + x) * 4;
  px[i] = r;
  px[i + 1] = g;
  px[i + 2] = b;
  px[i + 3] = a;
}

function fillRect(px, x0, y0, x1, y1, r, g, b) {
  const xa = Math.min(x0, x1);
  const xb = Math.max(x0, x1);
  const ya = Math.min(y0, y1);
  const yb = Math.max(y0, y1);
  for (let y = ya; y <= yb; y += 1) {
    for (let x = xa; x <= xb; x += 1) {
      setPixel(px, x, y, r, g, b);
    }
  }
}

function strokeRect(px, x0, y0, x1, y1, w, r, g, b) {
  fillRect(px, x0, y0, x1, y0 + w - 1, r, g, b);
  fillRect(px, x0, y1 - w + 1, x1, y1, r, g, b);
  fillRect(px, x0, y0, x0 + w - 1, y1, r, g, b);
  fillRect(px, x1 - w + 1, y0, x1, y1, r, g, b);
}

function fillCircle(px, cx, cy, radius, r, g, b, ring = 0) {
  const rr = radius * radius;
  const inner = ring > 0 ? (radius - ring) * (radius - ring) : -1;
  for (let y = cy - radius; y <= cy + radius; y += 1) {
    for (let x = cx - radius; x <= cx + radius; x += 1) {
      const d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d <= rr && d >= inner) setPixel(px, x, y, r, g, b);
    }
  }
}

function drawHome(px, r, g, b) {
  fillRect(px, 22, 38, 58, 62, r, g, b);
  fillRect(px, 36, 46, 46, 62, 246, 242, 232);
  for (let i = 0; i < 22; i += 1) {
    fillRect(px, 18 + i, 36 - i, 62 - i, 37 - i, r, g, b);
  }
}

function drawWanted(px, r, g, b) {
  fillCircle(px, 36, 34, 16, r, g, b, 5);
  for (let i = 0; i < 14; i += 1) {
    fillRect(px, 46 + i, 46 + i, 50 + i, 50 + i, r, g, b);
  }
}

function drawPublish(px, r, g, b) {
  fillCircle(px, 40, 40, 22, r, g, b, 5);
  fillRect(px, 37, 26, 43, 54, r, g, b);
  fillRect(px, 26, 37, 54, 43, r, g, b);
}

function drawMessages(px, r, g, b) {
  strokeRect(px, 18, 22, 62, 50, 5, r, g, b);
  fillRect(px, 22, 50, 34, 62, r, g, b);
  fillRect(px, 18, 46, 30, 54, r, g, b);
}

function drawMe(px, r, g, b) {
  fillCircle(px, 40, 28, 10, r, g, b);
  for (let y = 42; y <= 62; y += 1) {
    const t = (y - 42) / 20;
    const half = Math.round(18 - t * 6);
    fillRect(px, 40 - half, y, 40 + half, y, r, g, b);
  }
}

const glyphs = {
  home: drawHome,
  wanted: drawWanted,
  publish: drawPublish,
  messages: drawMessages,
  me: drawMe,
};

const inactive = [107, 101, 96];
const active = [47, 107, 79];

await mkdir(dir, { recursive: true });
for (const [name, draw] of Object.entries(glyphs)) {
  for (const [suffix, color] of [
    ["", inactive],
    ["-active", active],
  ]) {
    const px = canvas();
    draw(px, ...color);
    await writeFile(path.join(dir, `tab-${name}${suffix}.png`), encodePng(px));
  }
}
console.log("wrote tab icons");
