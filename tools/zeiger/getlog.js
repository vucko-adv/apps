'use strict';
/**
 * getlog.js - the log a car sent with "Send the log" (apps/zeiger/sendlog.js), by the code on its page:
 *   node tools/zeiger/getlog.js <code> [folder]     every send of the last 12 hours: <folder>/<time>.log (and .csv)
 */
const fs = require('fs'), path = require('path'), https = require('https'), Module = require('module');
const shared = path.join(__dirname, '../../shared'), real = Module._resolveFilename;
Module._resolveFilename = function (r, ...a) { return r === './qr' ? path.join(shared, 'qr.js') : real.call(this, r, ...a); };
const { derive, unseal, HOST } = require('../../apps/zeiger/sendlog');

const code = String(process.argv[2] || '').toUpperCase().trim(), out = process.argv[3] || '.';
if (!code) { console.log('usage: node getlog.js <code> [folder]'); process.exit(1); }
derive(code, (err, k) => {
    if (err) throw err;
    https.get({ hostname: HOST, path: '/' + k.topic + '/json?poll=1&since=all' }, (res) => {
        let s = '';
        res.on('data', (d) => { s += d; });
        res.on('end', () => {
            const sends = {};
            s.split('\n').filter(Boolean).forEach((l) => {
                const m = /^ZS1\.(\w+)\.(\d+)\.(\d+)\.(.*)$/.exec(JSON.parse(l).message || '');
                if (m) { const q = sends[m[1]] = sends[m[1]] || { n: +m[3], p: [] }; q.p[m[2] - 1] = m[4]; }
            });
            if (!Object.keys(sends).length) console.log('nothing there (HTTP ' + res.statusCode + ')');
            fs.mkdirSync(out, { recursive: true });
            Object.keys(sends).sort().forEach((at) => {
                const q = sends[at], when = new Date(parseInt(at, 36)).toISOString(), have = q.p.filter(Boolean).length;
                if (have < q.n) { console.log(when + ': only ' + have + ' of ' + q.n + ' parts'); return; }
                const o = JSON.parse(unseal(k.key, Buffer.from(q.p.join(''), 'base64'))), f = path.join(out, when.replace(/[:.]/g, '-'));
                fs.writeFileSync(f + '.log', o.head + '\n' + o.log.slice().reverse().join('\n') + '\n');
                if (o.drive.length) fs.writeFileSync(f + '.csv', o.drive.slice().reverse().join('\n') + '\n');
                console.log(f + '.log: ' + o.head + ', ' + o.log.length + ' lines, drive ' + o.drive.length);
            });
        });
    }).on('error', (e) => { console.log('failed: ' + e.message); process.exit(1); });
});
