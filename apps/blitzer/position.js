'use strict';
/**
 * position.js - where the car is: { lat, lon, heading, kmh, t, src } fixes, from the car or from the demo drive.
 *
 * The car: which SOME/IP interface carries the car's own position on iDrive 7 is not known yet. So:
 *   - scan(): looks through the head unit's SOME/IP catalog (/etc/oap/someip/someip-interfaces.json) for every
 *     interface, field and event whose names speak of a position (latitude, longitude, WGS84, GNSS, GPS ...) and
 *     writes them to data/position.txt (and the log), for the next version to subscribe to the right one;
 *   - SOURCES (app.json config.position) lists the ones to try: { iface, inst, name, event, lat, lon, heading,
 *     scale }, lat / lon / heading being paths into the value ("pos.latitude"). An app may only subscribe to an
 *     interface listed in app.json "signals", so a new source needs a new version. Empty in 0.1.
 * Raw numbers: degrees as they are, or the first scaling that gives a place on earth (1e-7, 1e-6, 2^31 = 180
 * degrees, milliseconds of arc), kept once found. The heading comes from the source or from the way the car moved.
 *
 * The demo drive (setting "posDemo"): the car drives at real cameras and sections of the loaded packs, over the
 * limit, then down to it, so the bench shows every kind of warning.
 */
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const geo = require('./geo');
const Roads = require('./roads');

const CATALOG = [process.env.BLITZER_CATALOG, '/etc/oap/someip/someip-interfaces.json'].filter(Boolean);
const POS_WORDS = /latitude|longitude|wgs84|gnss|gps|geoposition|geo_position|coordinate/i;
const HEADING_MOVE_M = 8, SCREEN_LINES = 120;     // lines of the list on the centre screen
const SCALES = [1, 1e-7, 1e-6, 180 / 2147483648, 1 / 3600000];

function pick(o, p) {
    if (!p) return undefined;
    let v = o;
    for (const k of String(p).split('.')) { if (v === null || v === undefined) return undefined; v = v[k]; }
    return v;
}

/** Every catalog interface whose field, event or argument names speak of a position: [{ iface, at }]. */
function scanCatalog(db) {
    const ifs = (db && db.interfaces) || {}, ids = Array.isArray(ifs) ? ifs.map((x, i) => (x && (x.id || x.name)) || String(i)) : Object.keys(ifs);
    const hits = [], seen = new Set();
    ids.forEach((id, i) => {
        const root = Array.isArray(ifs) ? ifs[i] : ifs[id];
        let n = 0;
        const walk = (o, at, depth) => {
            if (o === null || typeof o !== 'object' || depth > 14 || ++n > 200000) return;
            Object.keys(o).forEach((k) => {
                const v = o[k], here = Array.isArray(o) ? at : (at ? at + '.' + k : k);
                const name = Array.isArray(o) ? '' : k;
                if ((POS_WORDS.test(name) || (typeof v === 'string' && k === 'name' && POS_WORDS.test(v))) && !seen.has(id + ' ' + here)) {
                    seen.add(id + ' ' + here);
                    hits.push({ iface: id, at: typeof v === 'string' && k === 'name' ? here + ' = ' + v : here });
                }
                walk(v, here, depth + 1);
            });
        };
        walk(root, '', 0);
    });
    return { interfaces: ids.length, hits };
}

class Position extends EventEmitter {
    constructor(ctx, sources) {
        super();
        this.ctx = ctx;
        this.log = ctx.log;
        this.sources = sources || [];
        this.fix = null;             // the latest fix
        this.anchor = null;          // where the heading from movement is measured from
        this.scale = {};             // source name -> the scaling found
        this.scanned = null;         // { interfaces, hits, ifaces: [names] } or { error }
        this.demo = null;
    }

    /** Reads the catalog and writes data/position.txt. Never throws. */
    scan(dataDir) {
        let db = null, err = '';
        for (const f of CATALOG) {
            try { db = JSON.parse(fs.readFileSync(f, 'utf8')); break; } catch (e) { err = f + ': ' + (e.code || e.message); }
        }
        if (!db) { this.scanned = { error: err || 'no catalog' }; this.log.info('position scan: ' + this.scanned.error); return this.scanned; }
        const r = scanCatalog(db), by = new Map();
        r.hits.forEach((h) => { if (!by.has(h.iface)) by.set(h.iface, []); by.get(h.iface).push(h.at); });
        const lines = ['Blitzer: position scan, ' + new Date().toISOString(), r.interfaces + ' interfaces in the catalog, ' + by.size + ' name a position:', ''];
        by.forEach((ats, iface) => { lines.push(iface); ats.slice(0, 60).forEach((a) => lines.push('    ' + a)); if (ats.length > 60) lines.push('    ... ' + (ats.length - 60) + ' more'); });
        try { fs.writeFileSync(path.join(dataDir, 'position.txt'), lines.join('\n') + '\n'); } catch (e) { this.log.warn('position.txt: ' + e); }
        this.log.info('position scan: ' + r.interfaces + ' interfaces, ' + by.size + ' name a position: ' + Array.from(by.keys()).slice(0, 12).join(', '));
        this.scanned = { interfaces: r.interfaces, hits: r.hits.length, ifaces: Array.from(by.keys()), text: lines.slice(3, 3 + SCREEN_LINES).join('\n') };
        return this.scanned;
    }

    /** Subscribes to the configured sources. */
    start() {
        const sig = this.ctx.signals;
        if (!sig || !sig.watch) return;
        this.sources.forEach((s) => {
            const on = (v) => this._raw(s, v);
            const p = s.event
                ? sig.proxy(s.iface, s.inst || '1').then((px) => sig.on(px, s.name, on, this.log)).then(() => 'subscribed')
                : sig.watch(s.iface, s.inst || '1', { [s.name]: on }, this.log).then((r) => r.error || 'subscribed');
            Promise.resolve(p).then((m) => this.log.info('position source ' + s.iface + '.' + s.name + ': ' + m),
                (e) => this.log.warn('position source ' + s.iface + '.' + s.name + ': ' + e));
        });
    }

    _deg(s, which, raw) {
        if (typeof raw !== 'number' || !isFinite(raw)) return null;
        const max = which === 'lat' ? 90 : 180, k = s.iface + '.' + s.name + '.' + which;
        if (s.scale) return raw * s.scale;
        if (this.scale[k]) return raw * this.scale[k];
        for (const f of SCALES) {
            const v = raw * f;
            if (Math.abs(v) <= max && (f === 1 ? Math.abs(raw) > 0.0001 : true)) { this.scale[k] = f; this.log.info('position: ' + k + ' scaled by ' + f); return v; }
        }
        return null;
    }

    _raw(s, v) {
        const lat = this._deg(s, 'lat', pick(v, s.lat)), lon = this._deg(s, 'lon', pick(v, s.lon));
        if (lat === null || lon === null || (lat === 0 && lon === 0)) return;
        const h = pick(v, s.heading);
        this.push({ lat, lon, heading: typeof h === 'number' ? h : null, kmh: null, src: s.iface.split('.').pop() });
    }

    /** A fix from anywhere: fills in the heading from movement, emits 'fix'. */
    push(f) {
        f.t = f.t || Date.now();
        if (f.heading === null || f.heading === undefined) {
            if (!this.anchor) this.anchor = f;
            const d = geo.dist(this.anchor.lat, this.anchor.lon, f.lat, f.lon);
            if (d >= HEADING_MOVE_M) { f.heading = geo.bearing(this.anchor.lat, this.anchor.lon, f.lat, f.lon); this.anchor = f; }
            else f.heading = this.fix ? this.fix.heading : null;
            if (f.kmh === null && this.fix && f.t > this.fix.t) f.kmh = geo.dist(this.fix.lat, this.fix.lon, f.lat, f.lon) / ((f.t - this.fix.t) / 1000) * 3.6;
        }
        this.fix = f;
        this.emit('fix', f);
    }

    /** The demo drive on or off; db: the camera grid, around(): its packs loaded. */
    setDemo(on, db) {
        if (!!this.demo === !!on) return;
        if (this.demo) { clearInterval(this.demo.timer); this.demo = null; this.log.info('demo drive off'); return; }
        const plan = demoPlan(db);
        if (!plan.length) { this.log.warn('demo drive: no cameras to drive to'); return; }
        const d = this.demo = { plan, leg: 0, s: 0, t: Date.now() };
        this.log.info('demo drive on: ' + plan.length + ' legs');
        d.timer = setInterval(() => {
            const now = Date.now(), dt = (now - d.t) / 1000;
            d.t = now;
            let L = d.plan[d.leg];
            const kmh = L.speed(d.s);
            d.s += kmh / 3.6 * dt;
            if (d.s > L.len) { d.leg = (d.leg + 1) % d.plan.length; d.s = 0; L = d.plan[d.leg]; this.anchor = null; }
            const p = L.at ? L.at(d.s) : geo.move(L.a[0], L.a[1], L.h, d.s);
            this.push({ lat: p[0], lon: p[1], heading: L.at ? p[2] : L.h, kmh, src: 'demo', t: now });
        }, 100);
    }
}

/**
 * The demo's legs: to a camera with a limit (fast, then down to the limit), to a red-light camera, through a
 * section (a bit fast), each a straight line from 1.6 km before to 300 m past, along its direction.
 */
function demoPlan(db) {
    db.around(44.8, 20.46);                     // Belgrade: the Serbian pack
    const all = [];
    db.grid.forEach((cell) => cell.forEach((c) => all.push(c)));
    const legs = [];
    const toCam = (c, fast) => {
        const h = c.dir !== null && c.dir !== undefined ? c.dir : 90, a = geo.move(c.lat, c.lon, h + 180, 1600);
        const lim = c.limit || 60;
        legs.push({ a, h, len: 1900, speed: (s) => (s < 900 ? lim + fast : lim - 2) });
    };
    const cam = all.find((c) => c.kind === 'fixed' && c.limit && c.limit >= 80) || all.find((c) => c.kind === 'fixed');
    if (cam) toCam(cam, 22);
    const red = all.find((c) => c.kind === 'red');
    if (red) toCam(red, 5);
    const sec = all.find((c) => c.kind === 'section');
    if (sec) {
        const a = geo.move(sec.lat, sec.lon, sec.dir + 180, 1000), lim = sec.limit || 100;
        legs.push({ a, h: sec.dir, len: 1000 + Math.min(sec.len, 8000) + 300, speed: (s) => (s < 1000 + sec.len / 2 ? lim + 12 : lim - 4) });
    }
    // the A2 from before Obrenovac past Ub: a motorway section junction to junction, the first half too fast
    const A2 = (db.roads.roads || []).find((r) => r.ref === 'A2' && r.j.some((x) => x[1] === 'Obrenovac') && r.j.findIndex((x) => x[1] === 'Ub') > r.j.findIndex((x) => x[1] === 'Obrenovac'));
    if (A2) {
        const kmOf = (n) => A2.km[A2.j.find((x) => x[1] === n)[0]], s0 = kmOf('Obrenovac') - 1500, s1 = kmOf('Ub') + 1500, mid = (s0 + s1) / 2;
        legs.push({ at: (s) => Roads.pointAt(A2, s0 + s), len: s1 - s0, speed: (s) => (s0 + s < mid ? 142 : 118) });
    }
    const city = all.find((c) => c.kind === 'fixed' && c.limit && c.limit <= 60 && c !== cam);
    if (city) toCam(city, 0);
    return legs;
}

module.exports = { Position, scanCatalog, pick };
