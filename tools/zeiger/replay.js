'use strict';
/**
 * replay.js - a drive recorded in the car (Lab tools "Record the drive": data/drive.csv, or out of the QR codes with
 * logqr.js) played again on the running bench, its values as the car's signals.
 *
 *   node tools/zeiger/replay.js drive.csv [port 8078] [speed 1] [from s]
 *
 * The cruise control is only recorded, not played: the bench has no signal for it. A gap of over 5 s is cut to 5 s.
 */
const fs = require('fs');
const http = require('http');

const [file, port, speed, from] = [process.argv[2], +process.argv[3] || 8078, +process.argv[4] || 1, +process.argv[5] || 0];
if (!file) { console.error('node replay.js drive.csv [port] [speed] [from s]'); process.exit(2); }
const lines = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()), cols = lines[0].split(',');
const rows = lines.slice(1).filter((l) => /^\d/.test(l)).map((l) => { const o = {}; l.split(',').forEach((v, i) => { o[cols[i]] = v; }); return o; });
if (!rows.length) { console.error('no lines'); process.exit(1); }
const num = (v) => (v === '' || v === undefined || isNaN(+v) ? undefined : +v);
const post = (body, done) => {
    const s = JSON.stringify(body), q = http.request({ host: '127.0.0.1', port, path: '/signals', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(s) } }, (r) => { r.resume(); r.on('end', done); });
    q.on('error', (e) => { console.error('bench: ' + e.message); process.exit(1); });
    q.end(s);
};
const t0 = +rows[0].t;
let i = rows.findIndex((x) => +x.t - t0 >= from);
if (i < 0) { console.error('it ends before ' + from + ' s'); process.exit(1); }
(function next() {
    const x = rows[i], v = {};
    ['rpm', 'speed', 'coolant', 'oil', 'torque', 'fuelL', 'range', 'ambient'].forEach((k) => { const n = num(x[k]); if (n !== undefined) v[k] = n; });
    v.gear = num(x.gear) || 0; v.limit = num(x.limit) || 0; v.lead = num(x.lead) || 0;
    post({ mode: 'manual', values: v }, () => {
        if (i % 20 === 0) console.log(Math.round(+x.t - t0) + ' s: ' + x.speed + ' km/h, ' + x.rpm + ' rpm, ' + x.theme);
        if (++i >= rows.length) { console.log('done, ' + rows.length + ' lines'); return; }
        setTimeout(next, Math.max(0, Math.min(5, +rows[i].t - +x.t)) * 1000 / speed);
    });
})();
