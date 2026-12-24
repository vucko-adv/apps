'use strict';
/**
 * qr.js - QR codes for the log on the page (Zeiger 0.99.7, Lab tools "Log as QR codes"): alphanumeric mode, error
 * correction L, versions 1-20 (up to 1249 characters). Written from the QR standard (ISO/IEC 18004), like apps/radio's.
 * One fixed mask: trying all eight costs the head unit's CPU, and base45 text is even enough for every reader.
 *
 *   const q = encode('ZL1:...');   q.size, q.get(x, y) -> true for dark
 *   base45(buffer) -> text of the alphanumeric set (RFC 9285)
 */
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
const TOTAL = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346, 404, 466, 532, 581, 655, 733, 815, 901, 991, 1085];
const ECC = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28];
const BLOCKS = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
    [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78], [6, 30, 56, 82],
    [6, 30, 58, 86], [6, 34, 62, 90]];
const ECL_BITS = 1, MASK = 3;   // level L; (x + y) % 3
const MAX = 20, MAX_CHARS = 1249;

// GF(256) with 0x11d
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
(function () { let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; })();
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function generator(n) {
    let g = [1];
    for (let i = 0; i < n; i++) {
        const next = new Array(g.length + 1).fill(0);
        for (let j = 0; j < g.length; j++) { next[j] ^= g[j]; next[j + 1] ^= mul(g[j], EXP[i]); }
        g = next;
    }
    return g;
}
function rs(data, g) {
    const n = g.length - 1, r = new Uint8Array(n);
    for (let k = 0; k < data.length; k++) {
        const f = data[k] ^ r[0];
        r.copyWithin(0, 1); r[n - 1] = 0;
        if (f) for (let i = 0; i < n; i++) r[i] ^= mul(g[i + 1], f);
    }
    return r;
}

const capacity = (v) => TOTAL[v] - ECC[v] * BLOCKS[v];
const lenBits = (v) => (v < 10 ? 9 : 11);
const bitsFor = (n, v) => 4 + lenBits(v) + (n >> 1) * 11 + (n & 1) * 6;

function encode(text) {
    const n = text.length;
    let v = 1;
    while (v <= MAX && bitsFor(n, v) > capacity(v) * 8) v++;
    if (v > MAX) throw new Error('text too long for a QR code');
    const data = new Uint8Array(capacity(v));
    let at = 0;
    const put = (val, k) => { for (let i = k - 1; i >= 0; i--, at++) if ((val >> i) & 1) data[at >> 3] |= 128 >> (at & 7); };
    const code = (i) => { const c = CHARS.indexOf(text[i]); if (c < 0) throw new Error('not in the alphanumeric set: ' + text[i]); return c; };
    put(2, 4); put(n, lenBits(v));
    for (let i = 0; i + 1 < n; i += 2) put(code(i) * 45 + code(i + 1), 11);
    if (n & 1) put(code(n - 1), 6);
    at = Math.min(data.length * 8, at + 4);
    for (let i = Math.ceil(at / 8), pad = 0xec; i < data.length; i++, pad ^= 0xec ^ 0x11) data[i] = pad;

    // blocks and error correction, interleaved
    const nb = BLOCKS[v], ecc = ECC[v], short = Math.floor(TOTAL[v] / nb) - ecc, nShort = nb - TOTAL[v] % nb, g = generator(ecc), blocks = [];
    for (let i = 0, k = 0; i < nb; i++) { const len = short + (i < nShort ? 0 : 1), d = data.subarray(k, k + len); k += len; blocks.push({ d, e: rs(d, g) }); }
    const words = [];
    for (let i = 0; i <= short; i++) blocks.forEach((b) => { if (i < b.d.length) words.push(b.d[i]); });
    for (let i = 0; i < ecc; i++) blocks.forEach((b) => words.push(b.e[i]));

    const size = v * 4 + 17, m = new Uint8Array(size * size), fixed = new Uint8Array(size * size);
    const set = (x, y, dark) => { m[y * size + x] = dark ? 1 : 0; fixed[y * size + x] = 1; };
    [[3, 3], [size - 4, 3], [3, size - 4]].forEach(([cx, cy]) => {
        for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
            const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
            if (x >= 0 && y >= 0 && x < size && y < size) set(x, y, d !== 2 && d !== 4);
        }
    });
    for (let i = 8; i < size - 8; i++) { set(i, 6, i % 2 === 0); set(6, i, i % 2 === 0); }
    const al = ALIGN[v], last = al.length - 1;
    al.forEach((ax, i) => al.forEach((ay, j) => {
        if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
    {   // the format: level and mask
        const d = (ECL_BITS << 3) | MASK;
        let r = d;
        for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >> 9) * 0x537);
        const b = ((d << 10) | r) ^ 0x5412, bit = (i) => ((b >> i) & 1) === 1;
        for (let i = 0; i <= 5; i++) set(8, i, bit(i));
        set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
        for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
        for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
        for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
        set(8, size - 8, true);
    }
    if (v >= 7) {
        let r = v;
        for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >> 11) * 0x1f25);
        const b = (v << 12) | r;
        for (let i = 0; i < 18; i++) { const dark = ((b >> i) & 1) === 1, a = size - 11 + i % 3, c = Math.floor(i / 3); set(a, c, dark); set(c, a, dark); }
    }
    // the data in the zigzag, the mask with it
    let bi = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        const up = ((right + 1) & 2) === 0;
        for (let k = 0; k < size; k++) for (let j = 0; j < 2; j++) {
            const x = right - j, y = up ? size - 1 - k : k;
            if (fixed[y * size + x]) continue;
            const dark = bi < words.length * 8 ? (words[bi >> 3] >> (7 - (bi & 7))) & 1 : 0;
            bi++;
            m[y * size + x] = dark ^ ((x + y) % 3 === 0 ? 1 : 0);
        }
    }
    return { size, version: v, get: (x, y) => x >= 0 && y >= 0 && x < size && y < size && m[y * size + x] === 1 };
}

function base45(buf) {
    let s = '';
    for (let i = 0; i < buf.length; i += 2) {
        if (i + 1 < buf.length) { const n = buf[i] * 256 + buf[i + 1]; s += CHARS[n % 45] + CHARS[Math.floor(n / 45) % 45] + CHARS[Math.floor(n / 2025)]; }
        else s += CHARS[buf[i] % 45] + CHARS[Math.floor(buf[i] / 45)];
    }
    return s;
}
/** ... and back (tools/zeiger/logqr.js) */
function unbase45(s) {
    const out = [];
    for (let i = 0; i < s.length; i += 3) {
        const c = [0, 1, 2].map((k) => (i + k < s.length ? CHARS.indexOf(s[i + k]) : 0)), n = c[0] + c[1] * 45 + c[2] * 2025;
        if (i + 2 < s.length) out.push(n >> 8, n & 255); else out.push(n & 255);
    }
    return Buffer.from(out);
}

module.exports = { encode, base45, unbase45, MAX_CHARS, CHARS };
