// The tray icon is drawn here rather than scaled down from the app icon: at 16 px the document glyph turns to mush.
// A round badge with a "C" stays readable in the notification area. Run `node scripts/tray-icon.mjs` after changing it.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SIZE = 32;
const SAMPLES = 8;
const BLUE = [8, 113, 253];

/** Signed distance to a rounded rectangle, in pixels; negative inside. */
function roundedRect(x, y, left, top, right, bottom, radius) {
  const dx = Math.max(left + radius - x, 0, x - (right - radius));
  const dy = Math.max(top + radius - y, 0, y - (bottom - radius));
  const outside = Math.hypot(dx, dy);
  const inside = Math.min(Math.max(x - left, y - top, right - x, bottom - y), radius);
  return outside > 0 ? outside - radius : -inside;
}

/** A "C": an annulus with a wedge cut out on the right, centred on the badge. */
function letterC(x, y, cx, cy, inner, outer, gapDegrees) {
  const dx = x - cx, dy = y - cy;
  const radius = Math.hypot(dx, dy);
  if (radius < inner || radius > outer) return false;
  const degrees = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI);
  return degrees > gapDegrees;
}

function render({ badge }) {
  const pixels = Buffer.alloc(SIZE * SIZE * 4);
  const step = 1 / SAMPLES;
  const total = SAMPLES * SAMPLES;
  const [inner, outer, gap] = badge ? [4.4, 7.9, 46] : [5.8, 10.2, 48];
  for (let py = 0; py < SIZE; py++) {
    for (let px = 0; px < SIZE; px++) {
      let fill = 0, glyph = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = px + (sx + 0.5) * step, y = py + (sy + 0.5) * step;
          if (badge && roundedRect(x, y, 0.5, 0.5, SIZE - 0.5, SIZE - 0.5, 8) > 0) continue;
          fill++;
          if (letterC(x, y, SIZE / 2, SIZE / 2 + 0.4, inner, outer, gap)) glyph++;
        }
      }
      const offset = (py * SIZE + px) * 4;
      if (badge) {
        // A white letter on the brand's blue badge, which is how the app is recognised in the taskbar.
        const white = fill ? glyph / fill : 0;
        for (let channel = 0; channel < 3; channel++) pixels[offset + channel] = Math.round(BLUE[channel] + (255 - BLUE[channel]) * white);
        pixels[offset + 3] = Math.round((fill / total) * 255);
      } else {
        // A template image is drawn from its alpha alone; the colour never reaches the screen.
        pixels[offset + 3] = Math.round((glyph / total) * 255);
      }
    }
  }
  return pixels;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
function png(pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header[8] = 8;  // bit depth
  header[9] = 6;  // RGBA
  const rows = [];
  for (let y = 0; y < SIZE; y++) rows.push(Buffer.concat([Buffer.from([0]), pixels.subarray(y * SIZE * 4, (y + 1) * SIZE * 4)]));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

const directory = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "resources");
for (const [file, badge] of [["tray.png", true], ["tray-template.png", false]]) {
  writeFileSync(path.join(directory, file), png(render({ badge })));
  console.log(`[tray] ${file}`);
}
