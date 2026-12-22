'use strict';
/**
 * shrink_previews.js <previews folder> <cache folder> - the preview pictures made smaller for the package (shared/
 * preview_pixels.js has the format and reads them). kit/tools/build.py runs it before it packs hud/ (app.json "shrink");
 * the files in the repo stay as they are, so the theme tools and the watermark never see this form.
 *
 * The gallery's pictures (big, small, hero) keep every pixel: they carry the watermark in their low bits. Customise's
 * pieces (<theme>_custom.json), which don't, keep 6 bits a channel.
 *
 * Prints one JSON line, { "<file>.json": "<path of its smaller form>" }. A form is kept in the cache under the hash of
 * the file and of this code, so only changed files are made again. Every piece is decoded again and compared.
 */
const fs = require('fs'), path = require('path'), zlib = require('zlib'), os = require('os'), crypto = require('crypto');
const wt = require('worker_threads');
const reader = path.join(__dirname, '..', 'shared', 'preview_pixels.js');
const { rgbaOf } = require(reader);

/** PNG's filters, the one with the smallest sum of differences a row */
function filtered(a, w, h, c) {
    const n = w * c, out = Buffer.alloc(h * (n + 1)), t = [0, 1, 2, 3, 4].map(() => Buffer.alloc(n));
    for (let y = 0; y < h; y++) {
        const o = y * n, sum = [0, 0, 0, 0, 0], p = [0, 0, 0, 0, 0];
        for (let i = 0; i < n; i++) {
            const v = a[o + i], L = i >= c ? a[o + i - c] : 0, U = y ? a[o + i - n] : 0, C = i >= c && y ? a[o + i - n - c] : 0;
            const pa = Math.abs(U - C), pb = Math.abs(L - C), pc = Math.abs(L + U - 2 * C);
            p[1] = L; p[2] = U; p[3] = (L + U) >> 1; p[4] = pa <= pb && pa <= pc ? L : pb <= pc ? U : C;
            for (let f = 0; f < 5; f++) { const r = (v - p[f]) & 255; t[f][i] = r; sum[f] += r < 128 ? r : 256 - r; }
        }
        const f = sum.indexOf(Math.min.apply(null, sum));
        out[y * (n + 1)] = f; t[f].copy(out, y * (n + 1) + 1);
    }
    return out;
}
function plain(a, w, h, c) {
    const n = w * c, out = Buffer.alloc(h * (n + 1));
    for (let y = 0; y < h; y++) a.copy(out, y * (n + 1) + 1, y * n, (y + 1) * n);
    return out;
}
const deflate = (b) => zlib.deflateRawSync(b, { level: 9, memLevel: 9 });

function shrink(p, bits, what) {
    const px = rgbaOf(p), w = p.w, h = p.h;
    if (!px) throw new Error(what + ': damaged');
    let c = 3;
    for (let i = 3; i < px.length; i += 4) if (px[i] !== 255) { c = 4; break; }
    const m = (1 << bits) - 1, a = Buffer.alloc(w * h * c);
    for (let i = 0, j = 0; i < px.length; i += 4) for (let k = 0; k < c; k++) a[j++] = bits === 8 ? px[i + k] : Math.round(px[i + k] * m / 255);
    const A = deflate(filtered(a, w, h, c)), B = deflate(plain(a, w, h, c));
    const q = Object.assign({}, p, { f: 1, c, b: bits });
    q.z = (A.length <= B.length ? A : B).toString('base64');
    const back = rgbaOf(q), most = bits === 8 ? 0 : 2;
    if (!back) throw new Error(what + ': does not decode');
    for (let i = 0; i < px.length; i++) if (Math.abs(back[i] - px[i]) > most) throw new Error(what + ': a pixel is off by ' + Math.abs(back[i] - px[i]));
    return q.z.length < p.z.length ? q : p;
}
function shrinkFile(from, to) {
    const custom = /_custom\.json$/.test(from);
    const walk = (o, at) => {
        if (!o || typeof o !== 'object') return o;
        if (typeof o.z === 'string' && o.w > 0 && o.h > 0) return shrink(o, custom ? 6 : 8, path.basename(from) + at);
        if (Array.isArray(o)) return o.map((v, i) => walk(v, at + '/' + i));
        const r = {};
        Object.keys(o).forEach((k) => { r[k] = walk(o[k], at + '/' + k); });
        return r;
    };
    const tmp = to + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(walk(JSON.parse(fs.readFileSync(from, 'utf8')), '')));
    fs.renameSync(tmp, to);          // two builds at once each write their own and one wins, whole
}

if (!wt.isMainThread) {
    wt.parentPort.on('message', (j) => { shrinkFile(j.from, j.to); wt.parentPort.postMessage(1); });
} else {
    const [dir, cache] = process.argv.slice(2).map((p) => path.resolve(p));
    if (!cache) { console.error('usage: shrink_previews.js <previews folder> <cache folder>'); process.exit(2); }
    fs.mkdirSync(cache, { recursive: true });
    const code = fs.readFileSync(__filename, 'utf8') + fs.readFileSync(reader, 'utf8'), map = {}, jobs = [], used = new Set();
    fs.readdirSync(dir).filter((f) => f.endsWith('.json')).forEach((f) => {
        const from = path.join(dir, f), h = crypto.createHash('sha1').update(code).update(f).update(fs.readFileSync(from)).digest('hex');
        const name = path.basename(f, '.json') + '.' + h.slice(0, 16) + '.json', to = path.join(cache, name);
        map[f] = to; used.add(name);
        if (!fs.existsSync(to)) jobs.push({ from, to, size: fs.statSync(from).size });
    });
    jobs.sort((a, b) => b.size - a.size);
    const done = () => {
        // forms no file has had for a week go
        fs.readdirSync(cache).forEach((f) => { const p = path.join(cache, f); try { if (!used.has(f) && Date.now() - fs.statSync(p).mtimeMs > 7 * 864e5) fs.unlinkSync(p); } catch (e) { /* another build's */ } });
        console.log(JSON.stringify(map));
    };
    let left = jobs.length;
    if (!left) done();
    for (let i = Math.min(jobs.length, Math.max(1, Math.min(8, os.cpus().length - 1))); i > 0; i--) {
        const w = new wt.Worker(__filename), next = () => { const j = jobs.shift(); if (j) w.postMessage(j); else w.terminate(); };
        w.on('error', (e) => { console.error(e.stack || e); process.exit(1); });
        w.on('message', () => { if (--left === 0) done(); next(); });
        next();
    }
}
