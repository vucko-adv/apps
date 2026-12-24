'use strict';
/**
 * carscan.js - Zeiger 0.101.0, Lab tools "Look over the car": what the car offers apps and what this app may read on the
 * head unit, for the owner's phone. While it is on, a small web server on the head unit gives one page to the phone on the
 * same Wi-Fi (carscan_page.js), reached by the QR code on the centre screen: everything in one zip, or the files alone.
 *
 * It only reads, with the app's own rights: nothing is sent to the car, written to it or subscribed to, and nothing leaves
 * but to the phone that scanned the code (a new key in the address every time). It closes with the switch, after IDLE_MS
 * with no request, MAX_MS in all, and a minute after the page is left (page.js).
 *
 * In the zip:
 *   signals.json      the SOME/IP catalog (every interface an app may ask for), as it is on the unit
 *   zeiger-log.txt    Zeiger's own log, whole;  drive.csv: the drive recorded, if any
 *   headunit.txt      system, memory, mounts, processes' names, network, and the names and sizes of the files (the walk)
 *   config/...        the small text files under CONFIG
 *   notes.txt         what the phone's user wrote down, each with the values at that moment
 * Left out: keys, certificates, accounts, contacts, media, other people's data (PRIVATE), and in the texts the VIN,
 * network addresses of devices, e-mail addresses and values named as secrets (clean).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const crypto = require('crypto');
const { Transform } = require('stream');

const PORT = 8643, IDLE_MS = 10 * 60 * 1000, MAX_MS = 40 * 60 * 1000;
const CATALOG = [process.env.ZEIGER_PROBE_CATALOG, '/etc/oap/someip/someip-interfaces.json'].filter(Boolean);
// the walk: at most so many names and so long, one folder at a time, never into what can hang or isn't files
const WALK = { names: 40000, ms: 25000, folder: 1500, depth: 14 };
const VIRTUAL = /^\/(proc|sys|dev)(\/|$)/, REMOTE_FS = /^(fuse|nfs|cifs|smb|autofs|9p|sshfs|virtiofs)/;
const PERSONAL = /(^|[\/._-])(contacts?|phone-?books?|calls?|sms|messages?|mails?|accounts?|users?|profiles?|persons?|personal|media|usb|music|photos?|bluetooth|history|destinations?|favou?rites|cookies?)([\/._-]|$)/i;
const PROGRAMS = /^\/(usr|opt|etc|lib|lib64|bin|sbin|boot)(\/|$)/;        // the unit's own software: such names there are not a person's
const KEYS = /(^|[\/._-])(keys?|keystore|certs?|certificates?|ssl|pki|ssh|private|secrets?|tokens?|credentials?|passwd|shadow|wallet|gnupg|vin)([\/._-]|$)|\.(pem|key|crt|cer|der|p12|pfx|jks|kdbx)$/i;
const PRIVATE = { test: (f) => KEYS.test(f) || (!PROGRAMS.test(f) && PERSONAL.test(f)) };
const CONFIG = ['/etc/oap', '/etc/os-release', '/etc/lsb-release', '/run/mgu-uplink/lease.json'], CONFIG_FILE = 512 * 1024, CONFIG_ALL = 6 * 1024 * 1024;
const SECRET = /((?:"|\b)[\w.-]*(?:password|passwd|secret|token|api_?key|private_?key|psk|credential)[\w.-]*"?\s*[:=]\s*)("(?:[^"\\]|\\.)*"|[^\s,;}]+)/gi;

/** a text without the car's and the owner's marks */
function clean(s) {
    return String(s).replace(/-----BEGIN[\s\S]*?-----END[^\n]*/g, '<key left out>')
        .replace(SECRET, '$1"<left out>"')
        .replace(/\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, '<device address>')
        .replace(/\b(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])[A-HJ-NPR-Z0-9]{11}\d{6}\b/g, '<VIN>')
        .replace(/\bWB[AS][A-HJ-NPR-Z0-9]{14}\b/g, '<VIN>')
        .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '<e-mail>')
        .replace(/^(\s*Serial\s*:\s*).*$/gmi, '$1<left out>');
}

const p = (fn) => new Promise((ok) => fn((e, v) => ok(e ? null : v)));
const lstat = (f) => p((cb) => fs.lstat(f, cb));
const readdir = (f) => p((cb) => fs.readdir(f, cb));
/** the first `max` bytes of a file as text, null if it can't be read (by a stream: /proc files say size 0) */
function readText(f, max) {
    return new Promise((ok) => {
        const parts = []; let n = 0;
        const s = fs.createReadStream(f, { end: max - 1 });
        const t = setTimeout(() => { s.destroy(); ok(null); }, 3000);
        s.on('data', (d) => { n += d.length; parts.push(d); });
        s.on('error', () => { clearTimeout(t); ok(null); });
        s.on('end', () => { clearTimeout(t); ok(Buffer.concat(parts, n).toString('utf8')); });
    });
}

/** The unit's own IPv4 addresses, the one a phone most likely reaches first (as apps/radio does) */
function addresses(ifs) {
    const out = [];
    ifs = ifs || os.networkInterfaces();
    Object.keys(ifs).forEach((name) => (ifs[name] || []).forEach((a) => {
        if ((a.family !== 'IPv4' && a.family !== 4) || a.internal) return;
        const x = a.address;
        const rank = /^(wlan|wl|uap|ap)/i.test(name) ? 0 : /^(172\.20\.10|192\.168)\./.test(x) ? 1 : /^10\./.test(x) ? 3 : /^(160\.48|169\.254)\./.test(x) ? 8 : 5;
        out.push({ name, address: x, rank });
    }));
    return out.sort((a, b) => a.rank - b.rank);
}

/* ---------------- a zip written as it goes: no file is held whole in memory ---------------- */

const CRC = new Int32Array(256);
for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; CRC[i] = c; }
function crcOf(b, c) { for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return c; }

/** entries: [{ name, text } or { name, file }] into the writable `out`; cb(error or null) at the end */
function zip(entries, out, cb) {
    const d = new Date(), time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, date = Math.max(0, d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate();
    const dir = [];
    let at = 0, over = false, cur = null;
    const end = (e) => { if (!over) { over = true; if (cur) cur.destroy(); cb(e); } };
    const put = (b) => { at += b.length; out.write(b); };
    out.on('close', () => end(new Error('the phone went away')));
    out.on('error', end);
    const next = (i) => {
        if (over) return;
        if (i >= entries.length) {
            const from = at;
            dir.forEach((e) => {
                const h = Buffer.alloc(46);
                h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(20, 6); h.writeUInt16LE(0x0808, 8); h.writeUInt16LE(8, 10);
                h.writeUInt16LE(time, 12); h.writeUInt16LE(date, 14); h.writeUInt32LE(e.crc, 16); h.writeUInt32LE(e.packed, 20); h.writeUInt32LE(e.size, 24);
                h.writeUInt16LE(e.name.length, 28); h.writeUInt32LE(e.at, 42);
                put(h); put(e.name);
            });
            const z = Buffer.alloc(22);
            z.writeUInt32LE(0x06054b50, 0); z.writeUInt16LE(dir.length, 8); z.writeUInt16LE(dir.length, 10); z.writeUInt32LE(at - from, 12); z.writeUInt32LE(from, 16);
            put(z); over = true;
            return cb(null);
        }
        const e = { name: Buffer.from(entries[i].name, 'utf8'), at, crc: -1, size: 0, packed: 0 }, h = Buffer.alloc(30);
        h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0808, 6); h.writeUInt16LE(8, 8);
        h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12); h.writeUInt16LE(e.name.length, 26);
        put(h); put(e.name);
        const count = new Transform({ transform(b, enc, ok) { e.crc = crcOf(b, e.crc); e.size += b.length; ok(null, b); } });
        const pack = zlib.createDeflateRaw({ level: 4 });
        pack.on('data', (b) => { e.packed += b.length; at += b.length; });
        pack.on('error', end);
        pack.on('end', () => {
            if (over) return;
            e.crc = (e.crc ^ -1) >>> 0;
            const t = Buffer.alloc(16);
            t.writeUInt32LE(0x08074b50, 0); t.writeUInt32LE(e.crc, 4); t.writeUInt32LE(e.packed, 8); t.writeUInt32LE(e.size, 12);
            put(t); dir.push(e); cur = null;
            setImmediate(next, i + 1);
        });
        count.pipe(pack).pipe(out, { end: false });
        if (entries[i].file) {
            cur = fs.createReadStream(entries[i].file);
            cur.on('error', () => count.end());          // unreadable half way: what was read stays
            cur.pipe(count);
        } else count.end(Buffer.from(entries[i].text, 'utf8'));
    };
    next(0);
}

/* ---------------- what is on the unit ---------------- */

/** The names and sizes of the files from `root`, a line each; stops at WALK's limits. onStep(names so far) */
async function walk(root, mounts, onStep, stopped) {
    const out = [], t0 = Date.now(), skipMount = new Set(mounts.filter((m) => REMOTE_FS.test(m.type)).map((m) => m.at));
    const queue = [[root, 0]];
    let names = 0, closed = 0, left = 0, cut = '';
    while (queue.length) {
        if (stopped()) break;
        if (names >= WALK.names || Date.now() - t0 > WALK.ms) { cut = 'stopped at ' + names + ' names after ' + Math.round((Date.now() - t0) / 1000) + ' s, ' + queue.length + ' folders not looked into'; break; }
        const [dir, depth] = queue.shift(), list = await readdir(dir);
        if (!list) { closed++; out.push(clean(dir) + '/  (no permission)'); continue; }
        out.push(clean(dir) + '/  ' + list.length);
        const take = list.sort().slice(0, WALK.folder);
        for (let i = 0; i < take.length; i += 8) {
            const part = take.slice(i, i + 8).map((n) => [n, path.posix.join(dir, n)]);
            const st = await Promise.all(part.map(([, f]) => (PRIVATE.test(f) || VIRTUAL.test(f) || skipMount.has(f) ? null : lstat(f))));
            part.forEach(([n, f], k) => {
                names++;
                if (PRIVATE.test(f)) { left++; return; }
                const s = st[k];
                if (!s) { out.push('  ' + clean(n) + '  -'); return; }
                if (s.isDirectory()) { if (depth < WALK.depth) queue.push([f, depth + 1]); } else out.push('  ' + clean(n) + '  ' + (s.isFile() ? s.size : s.isSymbolicLink() ? 'link' : s.isSocket() ? 'socket' : 'other'));
            });
        }
        if (take.length < list.length) out.push('  ... ' + (list.length - take.length) + ' more');
        onStep(names);
    }
    return { lines: out, sum: names + ' names, ' + closed + ' folders without permission, ' + left + ' left out as private' + (cut ? '; ' + cut : '') };
}

/** The config files: [{ name: 'config/...', text }] */
async function configs(stopped) {
    const out = [], queue = CONFIG.slice();
    let all = 0;
    while (queue.length && all < CONFIG_ALL && out.length < 400 && !stopped()) {
        const f = queue.shift();
        if (PRIVATE.test(f) || CATALOG.indexOf(f) >= 0) continue;
        const s = await lstat(f);
        if (!s) continue;
        if (s.isDirectory()) { ((await readdir(f)) || []).sort().forEach((n) => queue.push(path.posix.join(f, n))); continue; }
        if (!s.isFile() || s.size > CONFIG_FILE) continue;
        const t = await readText(f, CONFIG_FILE);
        if (t === null || t.indexOf('\0') >= 0) continue;
        all += t.length;
        out.push({ name: 'config' + f, text: clean(t) });
    }
    return out;
}

async function overview(spec, onStep, stopped) {
    const L = [], head = (t) => { L.push('', '== ' + t); }, add = (t) => clean(t || '(not readable)').trim().split('\n').forEach((l) => L.push(l));
    L.push('Zeiger ' + ((spec && spec.version) || '?') + ', ' + new Date().toISOString(), 'Read with the app\'s own rights; private files and marks are left out.');
    head('System');
    L.push('node ' + process.version + ' ' + process.platform + ' ' + process.arch + ', app ' + Math.round(process.memoryUsage().rss / 1048576) + ' MB, unit up ' + Math.round(os.uptime() / 60) + ' min');
    add(await readText('/proc/version', 4096));
    for (const f of ['cpuinfo', 'meminfo', 'loadavg']) { head('/proc/' + f); add(await readText('/proc/' + f, 16384)); }
    const mt = (await readText('/proc/mounts', 65536)) || '', mounts = mt.split('\n').map((l) => l.split(' ')).filter((a) => a.length > 3).map((a) => ({ at: a[1], type: a[2] }));
    head('Mounts'); mounts.forEach((m) => L.push(m.at + '  ' + m.type));
    head('Network'); const ifs = os.networkInterfaces();
    Object.keys(ifs).forEach((n) => ifs[n].forEach((a) => L.push(n + '  ' + a.family + '  ' + a.address)));
    head('Processes');
    const names = {};
    for (const n of ((await readdir('/proc')) || []).filter((x) => /^\d+$/.test(x)).slice(0, 1200)) { const c = await readText('/proc/' + n + '/comm', 64); if (c) names[c.trim()] = (names[c.trim()] || 0) + 1; }
    Object.keys(names).sort().forEach((n) => L.push(n + (names[n] > 1 ? '  x' + names[n] : '')));
    head('Local sockets');
    add(((await readText('/proc/net/unix', 262144)) || '').split('\n').map((l) => l.split(/\s+/)[7]).filter((x, i, a) => x && a.indexOf(x) === i).sort().join('\n'));
    const w = await walk(process.env.ZEIGER_SCAN_ROOT || '/', mounts, onStep, stopped);
    head('Files: ' + w.sum); w.lines.forEach((l) => L.push(l));
    return { text: L.join('\n') + '\n', sum: w.sum };
}

/* ---------------- the server ---------------- */

class CarScan {
    /** o: { dataDir, log, spec, values() -> { name: text }, flush() (the drive recorded so far to its file), port, onChange() } */
    constructor(o) { this.o = o; this.srv = null; this.key = ''; this.error = ''; this.phone = ''; this.sent = 0; this.reset(); }
    reset() { this.names = 0; this.over = null; this.conf = []; this.notes = []; this.ready = false; this.catalog = null; }
    isOpen() { return !!this.srv; }
    change() { if (this.o.onChange) this.o.onChange(); }

    open() {
        if (this.srv) return;
        this.reset();
        this.key = crypto.randomBytes(6).toString('hex').toUpperCase();
        this.error = ''; this.phone = ''; this.sent = 0; this.port = 0; this.socks = new Set();
        const srv = this.srv = http.createServer((q, r) => { try { this.handle(q, r); } catch (e) { this.o.log.warn('look over the car: ' + (e && e.message || e)); try { this.send(r, 500, 'error'); } catch (x) { /* gone */ } } });
        srv.on('connection', (s) => { this.socks.add(s); s.on('close', () => this.socks.delete(s)); });
        srv.on('error', (e) => { this.error = String(e.code || e.message || e); this.o.log.warn('look over the car: ' + this.error); if (this.srv === srv) this.close(); });
        srv.listen(this.o.port === undefined ? PORT : this.o.port, '0.0.0.0', () => { this.port = srv.address().port; this.o.log.info('look over the car: open on ' + this.port + ', addresses ' + (addresses().map((a) => a.name + ' ' + a.address).join(', ') || 'none')); this.change(); });
        this.maxT = setTimeout(() => this.close(), MAX_MS);
        this.touch();
        this.gather(srv).catch((e) => this.o.log.warn('look over the car: ' + (e && e.stack || e)));
    }
    async gather(srv) {
        const stopped = () => this.srv !== srv;
        for (const f of CATALOG) { const s = await lstat(f); if (s && s.isFile()) { this.catalog = { file: f, size: s.size }; break; } }
        const conf = await configs(stopped);
        if (stopped()) return;
        this.conf = conf;
        const over = await overview(this.o.spec, (n) => { this.names = n; }, stopped);
        if (stopped()) return;
        this.over = over; this.ready = true;
        this.o.log.info('look over the car: catalog ' + (this.catalog ? Math.round(this.catalog.size / 1024) + ' KiB' : 'not readable') + ', ' + this.conf.length + ' config files, ' + over.sum);
        this.change();
    }
    touch() { clearTimeout(this.idleT); this.idleT = setTimeout(() => this.close(), IDLE_MS); }
    close() {
        clearTimeout(this.idleT); clearTimeout(this.maxT);
        const s = this.srv;
        if (!s) return;
        this.srv = null;
        try { s.close(); } catch (e) { /* not listening */ }
        this.socks.forEach((x) => x.destroy());
        this.reset();
        this.o.log.info('look over the car: closed');
        this.change();
    }
    /** what the QR code says: capitals only, as its alphabet has no others */
    urls() { return this.srv && this.port ? addresses().map((a) => 'HTTP://' + a.address + ':' + this.port + '/' + this.key) : []; }

    send(res, code, body, type, name) {
        const b = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
        res.writeHead(code, this.head(type || (typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8'), name, b.length));
        res.end(b);
    }
    head(type, name, length) {
        const h = { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'" };
        if (name) h['Content-Disposition'] = 'attachment; filename="' + name + '"';
        if (length !== undefined) h['Content-Length'] = length;
        return h;
    }
    /** the files there are now: [{ name, about, size, text | file }] */
    files() {
        const d = this.o.dataDir, out = [], file = (name, about, f) => { try { const s = fs.statSync(f); if (s.size) out.push({ name, about, size: s.size, file: f }); } catch (e) { /* none */ } };
        if (this.catalog) out.push({ name: 'signals.json', about: 'every signal the car offers apps', size: this.catalog.size, file: this.catalog.file });
        file('zeiger-log-older.txt', 'Zeiger\'s log, the older part', path.join(d, 'zeiger.log.1'));
        file('zeiger-log.txt', 'Zeiger\'s log', path.join(d, 'zeiger.log'));
        if (this.over) out.push({ name: 'headunit.txt', about: 'the head unit: system, processes, files', size: Buffer.byteLength(this.over.text), text: this.over.text });
        file('drive-older.csv', 'the drive recorded, the older part', path.join(d, 'drive.csv.1'));
        file('drive.csv', 'the drive recorded', path.join(d, 'drive.csv'));
        if (this.notes.length) { const t = this.notes.join('\n') + '\n'; out.push({ name: 'notes.txt', about: 'your notes', size: Buffer.byteLength(t), text: t }); }
        return out;
    }
    values() { try { return this.o.values() || {}; } catch (e) { return {}; } }

    handle(req, res) {
        const parts = req.url.split('?')[0].split('/').filter(Boolean);
        // the key first: without it there is nothing here
        if ((parts[0] || '').toUpperCase() !== this.key) { req.resume(); return this.send(res, 404, 'Scan the code on the car\'s screen again.'); }
        this.touch();
        const phone = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
        if (phone !== this.phone) { this.phone = phone; this.o.log.info('look over the car: a phone is here'); this.change(); }
        const what = parts[1] || '';
        if (req.method === 'POST' && what === 'note') return this.note(req, res);
        if (req.method !== 'GET') { req.resume(); return this.send(res, 405, 'no'); }
        if (!what) return this.send(res, 200, require('./carscan_page').split('%KEY%').join(this.key), 'text/html; charset=utf-8');
        if (what === 'state') {
            return this.send(res, 200, { ready: this.ready, names: this.names, catalog: !!this.catalog, conf: this.conf.length, notes: this.notes.length,
                files: this.files().map((f) => ({ name: f.name, about: f.about, size: f.size })), values: this.values() });
        }
        if (this.o.flush) this.o.flush();
        const all = this.files();
        if (what === 'all.zip') {
            const d = new Date(), stamp = d.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
            res.writeHead(200, this.head('application/zip', 'zeiger-car-' + stamp + '.zip'));
            const v = this.values();
            return zip(all.concat([{ name: 'values.txt', text: Object.keys(v).map((k) => k + ' = ' + v[k]).join('\n') + '\n' }], this.conf), res, (e) => {
                if (e) { this.o.log.warn('look over the car: the zip stopped, ' + e.message); return; }
                res.end(); this.sent++; this.o.log.info('look over the car: the zip is sent'); this.change();
            });
        }
        const f = all.find((x) => x.name === what);
        if (!f) return this.send(res, 404, 'no such file');
        this.sent++; this.change();
        if (f.text !== undefined) return this.send(res, 200, f.text, 'text/plain; charset=utf-8', f.name);
        const s = fs.createReadStream(f.file);
        s.on('error', () => res.destroy());
        res.on('close', () => s.destroy());
        res.writeHead(200, this.head('application/octet-stream', f.name));
        s.pipe(res);
    }
    note(req, res) {
        let t = '';
        req.setEncoding('utf8');
        req.on('data', (d) => { t += d; if (t.length > 2000) req.destroy(); });
        req.on('end', () => {
            t = t.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 300);
            if (!t) return this.send(res, 400, 'empty');
            const v = this.values();
            this.notes.push(new Date().toISOString() + '  ' + t + '  | ' + Object.keys(v).map((k) => k + '=' + v[k]).join(' '));
            if (this.notes.length > 500) this.notes.shift();
            this.o.log.info('note: ' + t);
            this.send(res, 200, { notes: this.notes.length });
        });
    }
}

module.exports = { CarScan, zip, clean, addresses, walk, PRIVATE, PORT };
