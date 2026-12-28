#!/usr/bin/env node
/**
 * Generates minimal, crisp monochrome geometric Investigate app icons for Tauri
 * using pure Node.js built-ins (zlib + fs) — zero external dependencies.
 * Outputs: 32x32.png, 128x128.png, 128x128@2x.png, icon.png, icon.ico
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

const outDir = join(process.cwd(), 'src-tauri', 'icons');
mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function renderIconRgba(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const radius = size * 0.22;
  const pad = size * 0.06;

  // Rounded-rect signed distance function (centered at 0,0)
  function roundedRectSdf(px, py, hw, hh, r) {
    const dx = Math.abs(px) - hw + r;
    const dy = Math.abs(py) - hh + r;
    const ox = Math.max(dx, 0);
    const oy = Math.max(dy, 0);
    return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
  }

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = x - cx;
      const py = y - cy;
      const hw = size / 2 - pad;
      const d = roundedRectSdf(px, py, hw, hw, radius);
      const idx = (y * size + x) * 4;

      if (d > 1) {
        // Transparent outside rounded square
        pixels[idx] = 0;
        pixels[idx + 1] = 0;
        pixels[idx + 2] = 0;
        pixels[idx + 3] = 0;
        continue;
      }

      const edgeAlpha = d < 0 ? 1 : Math.max(0, 1 - d);

      // Monochrome #111111 field with #FFFFFF geometric lens/reticle emblem
      let r = 17;
      let g = 17;
      let b = 17;

      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;

      // Subtle inner hairline frame
      const frame = roundedRectSdf(px, py, hw * 0.86, hw * 0.86, radius * 0.72);
      if (Math.abs(frame) < Math.max(0.7, size * 0.014)) {
        r = 56;
        g = 56;
        b = 56;
      }

      // Lens ring centered slightly up-left
      const lx = u - 0.45;
      const ly = v - 0.45;
      const ldist = Math.hypot(lx, ly);
      const ringOuter = 0.21;
      const ringInner = 0.145;
      if (ldist <= ringOuter && ldist >= ringInner) {
        r = 255;
        g = 255;
        b = 255;
      }

      // Signal dot inside lens (#0070F3 Paper accent)
      if (ldist < 0.055) {
        r = 0;
        g = 112;
        b = 243;
      }

      // Diagonal handle from bottom-right of ring
      const hx = u - 0.58;
      const hy = v - 0.58;
      const t = Math.max(0, Math.min(1, (hx + hy) / 0.34));
      const pdist = Math.hypot(hx - t * 0.17, hy - t * 0.17);
      if (pdist < 0.04 && u >= 0.56 && v >= 0.56 && u <= 0.79 && v <= 0.79) {
        r = 255;
        g = 255;
        b = 255;
      }

      pixels[idx] = r;
      pixels[idx + 1] = g;
      pixels[idx + 2] = b;
      pixels[idx + 3] = Math.round(edgeAlpha * 255);
    }
  }
  return pixels;
}

function encodePng(size, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const scanlines = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    const lineStart = y * (size * 4 + 1);
    scanlines[lineStart] = 0; // filter None
    rgba.copy(scanlines, lineStart + 1, y * size * 4, (y + 1) * size * 4);
  }
  const idat = deflateSync(scanlines, { level: 9 });
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIco(entries) {
  // Modern Windows ICO supports PNG-compressed entries directly.
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  const dataBlocks = [];
  let offset = 6 + entries.length * 16;

  for (const { size, png } of entries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    dataBlocks.push(png);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...dataBlocks]);
}

const p32 = encodePng(32, renderIconRgba(32));
const p64 = encodePng(64, renderIconRgba(64));
const p128 = encodePng(128, renderIconRgba(128));
const p256 = encodePng(256, renderIconRgba(256));

writeFileSync(join(outDir, '32x32.png'), p32);
writeFileSync(join(outDir, '128x128.png'), p128);
writeFileSync(join(outDir, '128x128@2x.png'), p256);
writeFileSync(join(outDir, 'icon.png'), p256);
writeFileSync(
  join(outDir, 'icon.ico'),
  encodeIco([
    { size: 32, png: p32 },
    { size: 64, png: p64 },
    { size: 128, png: p128 },
    { size: 256, png: p256 },
  ]),
);

console.info('Generated Tauri icons in src-tauri/icons/');
