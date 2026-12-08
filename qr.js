// A small QR code encoder for the setup page's "Show on phone" codes: byte mode, error correction
// level M (as tools/make_qr.swift), versions 1 to 10 (up to 213 bytes, far more than a link needs).
// Written for this page, after the structure of the QR standard (ISO/IEC 18004); checked by decoding
// its codes with Apple's own reader: node tools/check_qr.mjs.
//
//     qrModules("https://example.com") -> an array of rows, true for a dark module
//     qrSvg("https://example.com")     -> an SVG string, black on white with the standard border
"use strict";

// Per version at level M: total codewords, error correction codewords per block, and data blocks
// as [count, data codewords] groups.
const QR_VERSIONS = [
  null,
  [26, 10, [[1, 16]]],
  [44, 16, [[1, 28]]],
  [70, 26, [[1, 44]]],
  [100, 18, [[2, 32]]],
  [134, 24, [[2, 43]]],
  [172, 16, [[4, 27]]],
  [196, 18, [[4, 31]]],
  [242, 22, [[2, 38], [2, 39]]],
  [292, 22, [[3, 36], [2, 37]]],
  [346, 26, [[4, 43], [1, 44]]],
];
const QR_ALIGNMENT = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

// Arithmetic in GF(256) with the QR polynomial x^8 + x^4 + x^3 + x^2 + 1.
const GF_EXP = new Array(512);
const GF_LOG = new Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}
const gfMultiply = (a, b) => (a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]]);

function reedSolomon(data, degree) {
  // The generator polynomial (x - 2^0)(x - 2^1)...(x - 2^(degree-1)), leading term left out.
  let generator = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(generator.length + 1).fill(0);
    for (let j = 0; j < generator.length; j++) {
      next[j] ^= generator[j];
      next[j + 1] ^= gfMultiply(generator[j], GF_EXP[i]);
    }
    generator = next;
  }
  const remainder = new Array(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder.shift();
    remainder.push(0);
    for (let j = 0; j < degree; j++) remainder[j] ^= gfMultiply(generator[j + 1], factor);
  }
  return remainder;
}

function qrModules(text) {
  const bytes = [...new TextEncoder().encode(text)];
  let version = 1;
  const capacity = (v) => QR_VERSIONS[v][2].reduce((sum, [count, size]) => sum + count * size, 0);
  const countBits = (v) => (v < 10 ? 8 : 16);
  while (version <= 10 && 4 + countBits(version) + bytes.length * 8 > capacity(version) * 8) version++;
  if (version > 10) throw new Error("Too long for a QR code here");

  // The data: byte mode, its length, the bytes, a terminator, then padding to fill the version.
  const bits = [];
  const put = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, countBits(version));
  for (const byte of bytes) put(byte, 8);
  const dataCapacity = capacity(version) * 8;
  put(0, Math.min(4, dataCapacity - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < dataCapacity; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));

  // Split into blocks, add each block's error correction, then interleave.
  const [, ecPerBlock, groups] = QR_VERSIONS[version];
  const blocks = [];
  let offset = 0;
  for (const [count, size] of groups) {
    for (let i = 0; i < count; i++) {
      const block = data.slice(offset, offset + size);
      offset += size;
      blocks.push({ data: block, ec: reedSolomon(block, ecPerBlock) });
    }
  }
  const codewords = [];
  const longest = Math.max(...blocks.map((block) => block.data.length));
  for (let i = 0; i < longest; i++) for (const block of blocks) if (i < block.data.length) codewords.push(block.data[i]);
  for (let i = 0; i < ecPerBlock; i++) for (const block of blocks) codewords.push(block.ec[i]);

  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = (x, y, dark) => { modules[y][x] = dark; reserved[y][x] = true; };

  // Finder patterns with their separators, timing patterns, and alignment patterns.
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        fixed(x, y, ring !== 2 && ring !== 4);
      }
    }
  }
  for (let i = 0; i < size; i++) {
    if (!reserved[6][i]) fixed(i, 6, i % 2 === 0);
    if (!reserved[i][6]) fixed(6, i, i % 2 === 0);
  }
  const centers = QR_ALIGNMENT[version];
  for (const cy of centers) {
    for (const cx of centers) {
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) fixed(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }

  // Format and version areas, reserved now and filled once the mask is chosen.
  const drawFormat = (mask) => {
    const value = (0b00 << 3) | mask; // level M
    let remainder = value;
    for (let i = 0; i < 10; i++) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
    const format = ((value << 10) | remainder) ^ 0x5412;
    const bit = (i) => ((format >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) fixed(8, i, bit(i));
    fixed(8, 7, bit(6));
    fixed(8, 8, bit(7));
    fixed(7, 8, bit(8));
    for (let i = 9; i < 15; i++) fixed(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) fixed(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) fixed(8, size - 15 + i, bit(i));
    fixed(8, size - 8, true);
  };
  drawFormat(0);
  if (version >= 7) {
    let remainder = version;
    for (let i = 0; i < 12; i++) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
    const value = (version << 12) | remainder;
    for (let i = 0; i < 18; i++) {
      const dark = ((value >>> i) & 1) === 1;
      const a = size - 11 + (i % 3), b = Math.floor(i / 3);
      fixed(a, b, dark);
      fixed(b, a, dark);
    }
  }

  // The codewords, two columns at a time in a zigzag from the bottom right, skipping column 6.
  const allBits = [];
  for (const codeword of codewords) for (let i = 7; i >= 0; i--) allBits.push((codeword >>> i) & 1);
  let index = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vertical : vertical;
        if (!reserved[y][x]) {
          modules[y][x] = index < allBits.length && allBits[index] === 1;
          index++;
        }
      }
    }
  }

  // Try each mask, keep the one with the lowest penalty (the standard's four rules).
  const masks = [
    (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];
  const applyMask = (mask) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!reserved[y][x] && masks[mask](x, y)) modules[y][x] = !modules[y][x];
  };
  const penalty = () => {
    let score = 0;
    const line = (get) => {
      let run = 1;
      for (let i = 1; i <= size; i++) {
        if (i < size && get(i) === get(i - 1)) run++;
        else { if (run >= 5) score += run - 2; run = 1; }
      }
      const pattern = [true, false, true, true, true, false, true];
      for (let i = 0; i + 7 <= size; i++) {
        if (!pattern.every((dark, k) => get(i + k) === dark)) continue;
        const lightBefore = i >= 4 && [1, 2, 3, 4].every((k) => !get(i - k));
        const lightAfter = i + 11 <= size && [7, 8, 9, 10].every((k) => !get(i + k));
        if (lightBefore || lightAfter) score += 40;
      }
    };
    for (let y = 0; y < size; y++) line((x) => modules[y][x]);
    for (let x = 0; x < size; x++) line((y) => modules[y][x]);
    for (let y = 0; y + 1 < size; y++) for (let x = 0; x + 1 < size; x++) {
      const c = modules[y][x];
      if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) score += 3;
    }
    const dark = modules.flat().filter(Boolean).length;
    score += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
    return score;
  };
  let best = 0, bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    applyMask(mask);
    drawFormat(mask);
    const score = penalty();
    if (score < bestScore) { best = mask; bestScore = score; }
    applyMask(mask);
  }
  applyMask(best);
  drawFormat(best);
  return modules;
}

function qrSvg(text) {
  const modules = qrModules(text);
  const border = 4, size = modules.length + border * 2;
  let path = "";
  modules.forEach((row, y) => row.forEach((dark, x) => { if (dark) path += `M${x + border},${y + border}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
    `<rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

if (typeof module !== "undefined") module.exports = { qrModules, qrSvg };
