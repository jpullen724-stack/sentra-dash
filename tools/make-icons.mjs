// Generates the app icons. Run: node tools/make-icons.mjs
// A dark tile, an amber 270° gauge arc, a white needle. No external deps.
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

const VOID = [5, 7, 10];
const AMBER = [255, 174, 43];
const STEEL = [90, 107, 123];
const WHITE = [242, 246, 250];

const TAU = Math.PI * 2;
const rad = (deg) => ((deg - 90) * Math.PI) / 180; // 0deg = up, clockwise

function crcTable() {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
}
const CRC = crcTable();
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePNG(w, h, rgba) {
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // rgba
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// --- shapes (unit space 0..1, y down) ---
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
function roundedBox(px, py, r) {
  const qx = Math.abs(px - 0.5) - (0.5 - r);
  const qy = Math.abs(py - 0.5) - (0.5 - r);
  const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  return clamp(0.5 - d * 512, 0, 1); // soft 1px edge at 512
}
function polarAngle(px, py) {
  return (Math.atan2(px - 0.5, -(py - 0.5)) * 180) / Math.PI;
}
function arcMask(px, py, radius, width, fromDeg, toDeg) {
  const d = Math.hypot(px - 0.5, py - 0.5);
  const edge = Math.abs(d - radius) - width / 2;
  const a = polarAngle(px, py);
  const inSweep = ((a - fromDeg + 720) % 360) <= toDeg - fromDeg;
  const soft = clamp(0.5 - edge * 1024, 0, 1);
  return inSweep ? soft : 0;
}
function circleMask(px, py, radius) {
  return clamp(0.5 - (Math.hypot(px - 0.5, py - 0.5) - radius) * 1024, 0, 1);
}
function capsuleMask(px, py, ax, ay, bx, by, width) {
  const vx = bx - ax, vy = by - ay;
  const t = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1);
  const d = Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
  return clamp(0.5 - (d - width / 2) * 1024, 0, 1);
}

function compose(px, py, inset) {
  // working coords map the icon into the safe area
  const s = 1 / (1 - inset * 2);
  const x = (px - inset) * s;
  const y = (py - inset) * s;
  let out = [0, 0, 0];
  const put = (color, alpha) => {
    if (alpha <= 0) return;
    out = out.map((c, i) => mix(c, color[i], clamp(alpha, 0, 1)));
  };

  const tile = roundedBox(px, py, 0.22);
  put(VOID, tile);

  // graduation ticks, every 30deg
  for (let a = -135; a <= 135; a += 30) {
    const len = a % 90 === 0 ? 0.042 : 0.026;
    const r1 = 0.452, r2 = 0.452 + len;
    const t = capsuleMask(
      x, y,
      0.5 + Math.sin(rad(a)) * r1, 0.5 - Math.cos(rad(a)) * r1,
      0.5 + Math.sin(rad(a)) * r2, 0.5 - Math.cos(rad(a)) * r2,
      0.012,
    );
    put(STEEL, t * tile);
  }

  // main sweep
  put(AMBER, arcMask(x, y, 0.40, 0.062, -135, 135) * tile);

  // needle toward 48deg
  const na = rad(48);
  const needle = capsuleMask(x, y, 0.5, 0.5, 0.5 + Math.sin(na) * 0.25, 0.5 - Math.cos(na) * 0.25, 0.048);
  put(WHITE, needle * tile);
  put(AMBER, circleMask(x, y, 0.055) * tile);
  put(VOID, circleMask(x, y, 0.022) * tile);
  return out;
}

function render(size, inset) {
  const SS = 4;
  const big = size * SS;
  const acc = new Float64Array(size * size * 3);
  for (let y = 0; y < big; y++) {
    for (let x = 0; x < big; x++) {
      const c = compose((x + 0.5) / big, (y + 0.5) / big, inset);
      const i = ((y / SS) | 0) * size + ((x / SS) | 0);
      acc[i * 3] += c[0];
      acc[i * 3 + 1] += c[1];
      acc[i * 3 + 2] += c[2];
    }
  }
  const n = SS * SS;
  const out = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    out[i * 4] = Math.round(acc[i * 3] / n);
    out[i * 4 + 1] = Math.round(acc[i * 3 + 1] / n);
    out[i * 4 + 2] = Math.round(acc[i * 3 + 2] / n);
    out[i * 4 + 3] = 255;
  }
  return encodePNG(size, size, out);
}

mkdirSync("icons", { recursive: true });
writeFileSync("icons/icon-512.png", render(512, 0.0));
writeFileSync("icons/icon-192.png", render(192, 0.0));
writeFileSync("icons/apple-touch-icon.png", render(180, 0.03));
console.log("icons written");
