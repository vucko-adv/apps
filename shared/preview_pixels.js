'use strict';
/**
 * preview_pixels.js (shared/) - a preview piece's pixels (hud/previews: the gallery's and Customise's pictures; page.js).
 * In the repo a piece is { w, h, z }, z = base64 of the zlib-deflated RGBA rows. The build (tools/shrink_previews.js) stores
 * it smaller, { w, h, f: 1, c, b, z }: c channels a pixel (3: every pixel opaque), b bits a channel (8 exact, 6), the rows
 * filtered as PNG does (one filter byte a row: none, left, up, average, Paeth) before the raw deflate.
 *
 *   rgbaOf(piece) -> Buffer of w * h * 4, or null when damaged
 */
const zlib = require('zlib');

// b bits spread over 0..255
const WIDE = {};
[6].forEach((b) => { const m = (1 << b) - 1, t = WIDE[b] = Buffer.alloc(256); for (let i = 0; i <= m; i++) t[i] = Math.round(i * 255 / m); });

function rgbaOf(p) {
    const raw = Buffer.from(p.z, 'base64'), w = p.w, h = p.h;
    if (!p.f) { const px = zlib.inflateSync(raw); return px.length === w * h * 4 ? px : null; }
    const c = p.c, wide = WIDE[p.b];
    if (p.f !== 1 || (c !== 3 && c !== 4) || (p.b !== 8 && !wide)) return null;
    const d = zlib.inflateRawSync(raw), n = w * c;
    if (d.length !== h * (n + 1)) return null;
    // the filters undone in place; u: the row above (the first row has none: 0)
    for (let y = 0; y < h; y++) {
        const o = y * (n + 1) + 1, f = d[o - 1], u = o - n - 1;
        if (f === 0) continue;
        if (f === 1) for (let i = c; i < n; i++) d[o + i] += d[o + i - c];
        else if (f === 2) { if (y) for (let i = 0; i < n; i++) d[o + i] += d[u + i]; }
        else if (f === 3) for (let i = 0; i < n; i++) d[o + i] += ((i >= c ? d[o + i - c] : 0) + (y ? d[u + i] : 0)) >> 1;
        else if (f === 4) for (let i = 0; i < n; i++) {
            const a = i >= c ? d[o + i - c] : 0, b = y ? d[u + i] : 0, e = i >= c && y ? d[u + i - c] : 0;
            let pa = b - e, pb = a - e, pc = pa + pb;
            if (pa < 0) pa = -pa;
            if (pb < 0) pb = -pb;
            if (pc < 0) pc = -pc;
            d[o + i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : e;
        } else return null;
    }
    const out = Buffer.allocUnsafe(w * h * 4);
    let j = 0;
    for (let y = 0; y < h; y++) {
        let i = y * (n + 1) + 1;
        for (let x = 0; x < w; x++, i += c, j += 4) {
            if (wide) { out[j] = wide[d[i]]; out[j + 1] = wide[d[i + 1]]; out[j + 2] = wide[d[i + 2]]; out[j + 3] = c === 4 ? wide[d[i + 3]] : 255; }
            else { out[j] = d[i]; out[j + 1] = d[i + 1]; out[j + 2] = d[i + 2]; out[j + 3] = c === 4 ? d[i + 3] : 255; }
        }
    }
    return out;
}

module.exports = { rgbaOf };
