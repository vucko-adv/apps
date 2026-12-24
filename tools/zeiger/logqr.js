'use strict';
/**
 * logqr.js - the text of Zeiger's QR codes (Settings, Lab tools, "Log as QR codes") put together again.
 *
 *   node tools/zeiger/logqr.js codes.txt [out.txt]     codes.txt: a scanned code's text ("ZL1:...") a line, any order
 *
 * The log comes out oldest first, a drive recording as drive.csv has it (for replay.js). A page with a code missing is named.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const qr = require('../../shared/qr');
const COLS = 't,rpm,speed,gear,coolant,oil,torque,fuelL,range,ambient,limit,cruise,set,dist,lead,rate,drops,theme';

function join(texts) {
    const pages = {};
    texts.forEach((t) => {
        // (base45 has spaces: only the line's end is cut)
        const m = /^ZL1:([LD]):(\d+):(\d+):(\d+):(.*)$/.exec(t.replace(/[\r\n]+$/, ''));
        if (!m) return;
        const p = pages[m[1] + m[2]] = pages[m[1] + m[2]] || { kind: m[1], page: +m[2], of: +m[4], parts: [] };
        p.parts[+m[3] - 1] = m[5];
    });
    const out = { L: [], D: [], missing: [], head: '' };
    Object.keys(pages).map((k) => pages[k]).sort((a, b) => a.page - b.page).forEach((p) => {
        for (let i = 0; i < p.of; i++) if (p.parts[i] === undefined) { out.missing.push('page ' + p.page + ' code ' + (i + 1)); return; }
        const lines = zlib.inflateRawSync(qr.unbase45(p.parts.join(''))).toString('utf8').split('\n');
        out.head = out.head || lines[0];
        out[p.kind].push(...lines.slice(1));
    });
    // newest first, a day's line before its lines -> oldest first, the day with each line
    let day = '';
    out.L = out.L.map((l) => { if (/^= /.test(l)) { day = l.slice(2); return null; } return (day ? day + ' ' : '') + l; }).filter(Boolean).reverse();
    out.D.reverse();
    return out;
}

if (require.main === module) {
    const [src, dst] = process.argv.slice(2);
    if (!src) { console.error('node ' + path.basename(__filename) + ' codes.txt [out.txt]'); process.exit(2); }
    const r = join(fs.readFileSync(src, 'utf8').split('\n'));
    const text = (r.D.length ? [COLS].concat(r.D) : ['# ' + r.head].concat(r.L)).join('\n') + '\n';
    if (dst) fs.writeFileSync(dst, text); else process.stdout.write(text);
    console.error(r.head + ': ' + r.L.length + ' log lines, ' + r.D.length + ' drive lines' + (r.missing.length ? '; missing: ' + r.missing.join(', ') : ''));
}
module.exports = { join };
