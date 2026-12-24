'use strict';
/**
 * qrlog.js - Zeiger 0.99.7: the log (or the drive recording) as QR codes on the page, to photograph in the car instead of
 * a cable or SSH; tools/zeiger/logqr.js puts the text together again. Three codes a page, newest lines first, and every
 * page stands on its own: one photo of the first page has the last lines whole.
 *
 * A code's text: ZL1 / kind L or D / page / code 1-3 / codes / base45, with ":" between; a page's base45 parts joined are
 * a deflated text: a head line (Zeiger's version, when, the theme), then the lines, newest first. The log's lines are
 * shortened: the day once ("= 2026-12-24"), then hh:mm:ss.mmm (UTC) and the level's letter.
 */
const zlib = require('zlib');
const fs = require('fs');
const qr = require('./qr');

const CODES = 3, READ_MAX = 96 * 1024, MOD_PX = 5, QUIET = 4;
const HEAD = 24;                                                     // the most a code's own head takes
const PER = Math.floor((qr.MAX_CHARS - HEAD) / 3) * 3;               // base45 characters a code
const PAGE_BYTES = CODES * PER / 3 * 2;

/** The last READ_MAX bytes of a file (and of the one before it), its lines newest first */
function tail(file) {
    let text = '', room = READ_MAX;
    [file, file + '.1'].forEach((f) => {
        if (room < 1024) return;
        try {
            const st = fs.statSync(f), n = Math.min(st.size, room), fd = fs.openSync(f, 'r'), b = Buffer.alloc(n);
            try { fs.readSync(fd, b, 0, n, st.size - n); } finally { fs.closeSync(fd); }
            let s = b.toString('utf8');
            if (n < st.size) s = s.slice(s.indexOf('\n') + 1);
            text = s + text; room -= n;
        } catch (e) { /* none */ }
    });
    return text.split('\n').filter((l) => l.trim()).reverse();
}
/** The log's lines shortened (newest first); a day's name stands before its lines */
function short(lines) {
    const out = [];
    let day = '';
    lines.forEach((l) => {
        const m = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d\.\d+)\S* (\S+) (.*)$/.exec(l);
        if (!m) { out.push('  ' + l.slice(0, 300)); return; }
        if (m[1] !== day) { day = m[1]; out.push('= ' + day); }
        out.push(m[2] + ' ' + (m[3] === 'INFO' ? 'I' : m[3] === 'WARN' ? 'W' : m[3]) + ' ' + m[4].slice(0, 300));
    });
    return out;
}

class QrLog {
    /** kind 'L' (log) or 'D' (drive); head: the head line; the lines are taken once, so the pages stay put while photographed */
    constructor(kind, file, head) {
        this.kind = kind; this.head = head;
        this.lines = kind === 'L' ? short(tail(file)) : tail(file).filter((l) => /^\d/.test(l));
        this.starts = [0]; this.made = {};
    }
    /** how many lines from `from` fit a page, and their deflated text */
    _fit(from) {
        // each page starts with its day, so it reads without the page before it
        let day = '';
        if (this.kind === 'L') for (let i = from - 1; i >= 0 && !day; i--) if (/^= /.test(this.lines[i])) day = this.lines[i];
        const pack = (n) => zlib.deflateRawSync(Buffer.from([this.head].concat(day ? [day] : [], this.lines.slice(from, from + n)).join('\n'), 'utf8'), { level: 9 });
        let lo = 0, hi = Math.min(400, this.lines.length - from), best = pack(0);
        while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2), p = pack(mid);
            if (p.length <= PAGE_BYTES) { lo = mid; best = p; } else hi = mid - 1;
        }
        return { n: lo, bytes: best };
    }
    /** Page i: { codes: [text], n lines, last } */
    page(i) {
        if (this.made[i]) return this.made[i];
        const from = this.starts[i], f = this._fit(from), t = qr.base45(f.bytes), k = Math.max(1, Math.ceil(t.length / PER)), codes = [];
        for (let c = 0; c < k; c++) codes.push(['ZL1', this.kind, i + 1, c + 1, k, t.slice(c * PER, (c + 1) * PER)].join(':'));
        this.starts[i + 1] = from + f.n;
        return (this.made[i] = { codes, n: f.n, last: !f.n || from + f.n >= this.lines.length });
    }
}

/** A code as RGBA pixels, `mod` a module (MOD_PX), its white edge with it: { w, h, px } */
function pixelsOf(text, mod) {
    const MOD = mod || MOD_PX, q = qr.encode(text), n = q.size + 2 * QUIET, w = n * MOD, px = Buffer.alloc(w * w * 4, 255), row = Buffer.alloc(w * 4);
    for (let y = 0; y < q.size; y++) {
        row.fill(255);
        for (let x = 0; x < q.size; x++) if (q.get(x, y)) for (let k = 0; k < MOD; k++) { const o = ((x + QUIET) * MOD + k) * 4; row[o] = row[o + 1] = row[o + 2] = 0; }
        for (let k = 0; k < MOD; k++) row.copy(px, ((y + QUIET) * MOD + k) * w * 4);
    }
    return { w, h: w, px };
}

module.exports = { QrLog, pixelsOf, tail, short, PAGE_BYTES };
