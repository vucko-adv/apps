'use strict';
/**
 * sendlog.js - Zeiger 0.103.5: "Send the log" on the log page (Lab): the log's last lines and the drive's go out over the
 * car's internet (mgu-uplink, as weather.js), so nothing has to be scanned or photographed. Only ever on a tap.
 *
 * They go through ntfy.sh, a free public message service that keeps a message 12 hours. What it gets is encrypted
 * (AES-256-GCM); the key and the place there both come from a code of 8 letters, made once in this car, kept in
 * <data>/sendcode and shown on the page. Without the code the lines can be neither found nor read.
 * tools/zeiger/getlog.js <code> fetches them and puts them together.
 *
 * A message: ZS1 / when (ms, base36) / part / parts / base64, with "." between; the parts joined: iv 12, tag 16, then the
 * encrypted deflated JSON { head, log, drive }.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const https = require('https');
const { tail } = require('./qrlog');

const HOST = 'ntfy.sh', LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', CODE_LEN = 8;
const PART = 3600, MAX_PARTS = 24, TIMEOUT_MS = 20000, ROUNDS = 60000;     // a message there: 4096 bytes at most

function newCode() { let s = ''; crypto.randomBytes(CODE_LEN).forEach((b) => { s += LETTERS[b % 32]; }); return s; }
/** cb(err, { topic, key }) of a code */
function derive(code, cb) {
    crypto.pbkdf2(code, 'zeiger-log-1', ROUNDS, 48, 'sha256', (e, k) => (e ? cb(e) : cb(null, { topic: 'zgr' + k.slice(32).toString('hex'), key: k.slice(0, 32) })));
}
function seal(key, text) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv), a = c.update(zlib.deflateRawSync(Buffer.from(text, 'utf8'), { level: 9 })), b = c.final();
    return Buffer.concat([iv, c.getAuthTag(), a, b]);
}
function unseal(key, buf) {
    const d = crypto.createDecipheriv('aes-256-gcm', key, buf.slice(0, 12));
    d.setAuthTag(buf.slice(12, 28));
    return zlib.inflateRawSync(Buffer.concat([d.update(buf.slice(28)), d.final()])).toString('utf8');
}

class SendLog {
    /** o: { dataDir, log, wx (weather.js: the uplink's lease and names), head() } */
    constructor(o) {
        this.o = o; this.state = 'idle'; this.why = ''; this.at = 0;          // idle | sending | sent | failed
        this.part = 0; this.parts = 0;
        const f = path.join(o.dataDir, 'sendcode');
        try { this.code = fs.readFileSync(f, 'utf8').trim(); } catch (e) { this.code = ''; }
        if (!new RegExp('^[' + LETTERS + ']{' + CODE_LEN + '}$').test(this.code)) {
            this.code = newCode();
            try { fs.writeFileSync(f, this.code); } catch (e) { /* a new one at the next start */ }
        }
    }
    send(changed) {
        if (this.state === 'sending') return;
        const say = (state, why) => { this.state = state; this.why = why || ''; this.at = Date.now(); if (changed) changed(); };
        const fail = (e) => { const t = String(e && (e.code || e.message) || e).slice(0, 100); this.o.log.warn('send the log: ' + t); say('failed', t); };
        const wx = this.o.wx, lease = wx._lease();
        if (!lease && wx.onUnit) return say('failed', 'no internet');
        const lookup = lease ? wx._resolver(lease.dns) : undefined;
        this.part = 0; this.parts = 0; say('sending');
        this.o.log.info('send the log: started');
        derive(this.code, (err, k) => {
            if (err) return fail(err);
            let texts;
            try {
                const at = Date.now().toString(36), d = this.o.dataDir;
                let logs = tail(path.join(d, 'zeiger.log')), drive = tail(path.join(d, 'drive.csv')), t;
                // the newest first, so a cut takes the oldest
                for (;;) {
                    t = seal(k.key, JSON.stringify({ head: this.o.head(), log: logs, drive })).toString('base64');
                    if (t.length <= PART * MAX_PARTS || logs.length + drive.length < 20) break;
                    logs = logs.slice(0, Math.ceil(logs.length * 0.8)); drive = drive.slice(0, Math.ceil(drive.length * 0.6));
                }
                const n = Math.ceil(t.length / PART);
                texts = []; for (let i = 0; i < n; i++) texts.push(['ZS1', at, i + 1, n, t.slice(i * PART, (i + 1) * PART)].join('.'));
            } catch (e) { return fail(e); }
            this.parts = texts.length;
            const next = (i, tries) => {
                if (i >= texts.length) { this.o.log.info('send the log: sent in ' + texts.length + ' parts'); return say('sent'); }
                this.part = i + 1; if (changed) changed();
                this._post(k.topic, texts[i], lookup, (e) => {
                    if (!e) return next(i + 1, 0);
                    if (tries < 2) return void setTimeout(() => next(i, tries + 1), 3000);
                    fail(e);
                });
            };
            next(0, 0);
        });
    }
    _post(topic, text, lookup, cb) {
        let done = false;
        const end = (e) => { if (!done) { done = true; clearTimeout(t); cb(e); } };
        const o = { hostname: HOST, path: '/' + topic, method: 'POST', headers: { 'Content-Type': 'text/plain', 'Content-Length': Buffer.byteLength(text), 'User-Agent': 'log-sender' } };
        if (lookup) o.lookup = lookup;
        const req = https.request(o, (res) => { res.resume(); res.on('end', () => end(res.statusCode === 200 ? null : new Error(HOST + ' answered ' + res.statusCode))); res.on('error', end); });
        const t = setTimeout(() => { end(new Error('no answer from ' + HOST)); req.abort(); }, TIMEOUT_MS);
        req.on('error', end);
        req.end(text);
    }
}
module.exports = { SendLog, derive, unseal, HOST };
