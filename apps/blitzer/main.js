'use strict';
/**
 * Blitzer: speed camera warnings on the iDrive 7 instrument cluster (the 1920x720 "panel" target, through
 * cluster-render), from the camera packs (packs/, tools/blitzer/build_packs.py: OpenStreetMap and our own list).
 *
 *   position.js  where the car is (the car's own position once found; the demo drive)
 *   cams.js      the packs near the car, in a grid
 *   alerts.js    which camera to warn about, the average in a section
 *   badge.js     the warning's picture
 *   page.js      the page on the centre screen
 *
 * The centre screen is the app's own page (page.js, a canvas screen, Zeiger's look): the warning now, the cameras,
 * the settings. The app keeps running after the page
 * is closed (OAP apps stay up in the background).
 */
const path = require('path');
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const { Canvas } = require('./kit/canvas');
const pack = require('./kit/pack');
const { ClusterRender, DEFAULT_PATH } = require('./cluster_render_client.js');
const Cams = require('./cams');
const Alerts = require('./alerts');
const badge = require('./badge');
const { Position } = require('./position');
const Page = require('./page');
const { Sound } = require('./sound');

// (the user, Dec 3 2026: at the bottom of the cluster, not the top) bottom centre by default, over BMW's bottom strip
const PLACES = { bottom: [680, 570], top: [680, 64], left: [100, 440], right: [1260, 440] };
// (0.5.0, the car: the cluster's warning stuck, went and came back, showed an old one, while the page was right) the
// cluster gets few pictures: a new warning at once, its numbers at most every DRAW_MS and only their part (badge.LIVE);
// it goes only after HIDE_STALE_MS without a fix; and a warning shown again waits SHOW_AFTER_MS for its picture
const DRAW_MS = 1000, HIDE_STALE_MS = 6000, SHOW_AFTER_MS = 300;
// (0.6.1, the car again: still stuck, gone and back on the cluster, right on the page) hiding the layer let the renderer
// release the whole panel 3 s later (its linger), and the next warning had to ask the KOMBI for it again, which takes
// seconds and can stall. Now a warning goes by opacity 0: the layer stays visible, so the panel stays mapped (empty and
// transparent) for KEEP_MS after the last warning; and a warning that drops out for a moment waits HIDE_GRACE_MS first.
const HIDE_GRACE_MS = 1500, KEEP_MS = 120000;
// (0.5.0, the car: a 50 on the motorway with no camera there) on a motorway, a camera counts only this close to it
const ON_ROAD_M = 30;
// (0.5.1) the motorway is remembered this long when a fix does not match it (a GPS offset, a junction)
const ROAD_HOLD_MS = 6000;
// (0.6.0) chimes at least this far apart: in a section its own cameras and the section take turns on the cluster
const CHIME_GAP_MS = 20000;
const CAM_NEAR_M = 600, FIX_STALE_MS = 3000, AROUND_MS = 30000, STATUS_MS = 1000, CAR_SPEED_STALE_MS = 2000, SCAN_DELAY_MS = 4000;

class Blitzer {
    constructor(ctx) {
        this.ctx = ctx;
        this.log = ctx.log;
        this.st = ctx.settings;
        this.config = ctx.spec.config || {};
        this.db = new Cams(pack.open(path.join(__dirname, 'packs')), this.log);
        this.car = new Car(ctx, ['speed']);
        this.pos = new Position(ctx, this.config.position || []);
        this.alerts = new Alerts(() => ({ tol: this.st.get('tol'), red: this.st.get('red'), mobile: this.st.get('mobile'), useDir: this.st.get('useDir'), banned: this.st.get('banned') === true }));
        this.canvas = new Canvas(badge.W, badge.H);
        this.view = null;
        this.shownKey = '';
        this.aroundAt = -Infinity;
        this.lastStatus = '';
        this.warned = 0;
        this.sound = new Sound(ctx);
        this.alarmed = '';
    }

    start() {
        const cr = this.cr = new ClusterRender(this.ctx.spec.id, process.env.HUD_CLUSTER_SOCKET || this.config.socketPath || DEFAULT_PATH);
        const at = this._place();
        this.ref = cr.image({ target: this.config.target || 'panel', klass: 'alert', z: 10, x: at[0], y: at[1], w: badge.W, h: badge.H, visible: 0, opacity: 0 });
        cr.on('ready', () => this.log.info('cluster-render ready (backend=' + cr.backend + ')'));
        cr.on('layer', (ref, state, reason) => this.log.info('layer ' + ref + ': ' + state + (reason ? ' (' + reason + ')' : '')));
        cr.on('target', (t, state, holder, reason) => this.log.info('target ' + t + ': ' + state + (holder ? ' holder ' + holder : '') + (reason ? ' (' + reason + ')' : '')));
        cr.on('refused', (op, ref, reason) => this.log.warn('refused ' + op + ' ' + ref + ': ' + reason));
        cr.connect();

        this.sound.start();
        this.pos.on('fix', (f) => this._fix(f));
        // (0.5.1) the demo drive jumped to its next road: nothing of the last one carries over (a passed camera, a section)
        this.pos.on('jump', () => { this.alerts.reset(); this.db.roads.state = null; this.onRoadAt = -Infinity; this.aroundAt = -Infinity; this._show(null, true); });
        this.pos.start();
        setTimeout(() => { this.pos.scan(this.ctx.dataDir); this.kick(); }, SCAN_DELAY_MS);
        this.st.onChange((key) => {
            if (key === 'place') { const p = this._place(); cr.set(this.ref, { x: p[0], y: p[1] }); }
            if (key === 'posDemo') { this.alerts.reset(); this.pos.setDemo(this.st.get('posDemo'), this.db); }
            if (key === 'enabled' || key === 'lang' || key === 'posDemo') this._show(this.view, true);
        });
        if (this.st.get('posDemo')) this.pos.setDemo(true, this.db);
        // a fix that stops coming: the warning goes
        this.tick = setInterval(() => {
            if (this.testTimer) return;
            const f = this.pos.fix, age = f ? Date.now() - f.t : Infinity;
            if (this.view && age > HIDE_STALE_MS) this._show(null, true);
            else if (this.view && this.view.mode === 'cam' && age > FIX_STALE_MS) {
                // (0.5.1) no fix for a while (a tunnel, a bridge): the distance counted down at the last speed, gone at 0
                const d = this.view.d0 - (this.view.kmh || 0) / 3.6 * age / 1000;
                if (d <= 0) this._show(null, true); else this._show(Object.assign({}, this.view, { d }));
            }
            this.kick();
        }, STATUS_MS);
        this.log.info('Blitzer ' + this.ctx.spec.version + ': ' + this.db.index.length + ' packs, ' + this.db.total() + ' cameras and sections');
    }

    /** the page redraws (it reads view, pos and db itself) */
    kick() { if (this.page) this.page.kick(); }

    _place() { return PLACES[this.st.get('place')] || PLACES.bottom; }

    /** km/h: the car's own speed while it is fresh (the demo drive has its own) */
    _kmh(f) {
        if (f.src === 'demo') return f.kmh;
        const d = this.car.data(), age = this.car.ageOf('speed');
        if (!d.demo && typeof d.speed === 'number' && age !== null && age < CAR_SPEED_STALE_MS) return d.speed;
        return typeof f.kmh === 'number' ? f.kmh : 0;
    }

    _fix(f) {
        if (Date.now() - this.aroundAt > AROUND_MS) { this.aroundAt = Date.now(); this.db.around(f.lat, f.lon); }
        const fx = { lat: f.lat, lon: f.lon, heading: f.heading, kmh: this._kmh(f), t: f.t };
        // on a motorway carriageway: only the cameras on it (a town's camera beside it is in the look-ahead cone too)
        // (0.5.1) any carriageway going the car's way counts (a motorway is several pieces in the data), and the motorway
        // is remembered ROAD_HOLD_MS when a fix misses it
        const roads = this.db.roads, m = roads.match(fx.lat, fx.lon, fx.heading);
        if (m) this.onRoadAt = fx.t;
        const head = fx.heading;
        const keep = fx.t - (this.onRoadAt || -Infinity) <= ROAD_HOLD_MS && head !== null && head !== undefined
            ? (c) => { const cm = roads.match(c.lat, c.lon, head); return !!cm && cm.d <= ON_ROAD_M; } : null;
        const a = this.alerts.update(fx, this.db, keep);
        // (the user, Dec 3 2026) on a motorway: the average from junction to junction, unless a camera or a marked section
        // is close (CAM_NEAR_M)
        const r = this.st.get('motorway') !== false ? this.db.roads.update(fx, this.st.get('tol')) : null;
        const v = a && (a.mode !== 'cam' || a.d < CAM_NEAR_M || !r) ? a : r || a;
        if (v && (!this.view || this.view.key !== v.key)) {
            this.warned++;
            this.log.info('warning: ' + v.mode + ' ' + (v.kind || '') + ' ' + v.key + (v.limit ? ' limit ' + v.limit : '') + (v.d ? ' at ' + Math.round(v.d) + ' m' : ''));
        }
        const was = this.view && this.view.key;
        if (v && v.mode === 'cam') v.d0 = v.d;
        this.real = v;
        if (this.testTimer) return;          // the test warning has the cluster
        this._sound(v, was);
        this._show(v);
        if ((v && v.key) !== was) this.kick();
    }

    _show(v, force) {
        this.view = v;
        const on = !!v && this.st.get('enabled') !== false;
        const lang = this.st.get('lang') || 'sr', k = on ? badge.key(v, lang) : '', id = on ? badge.ident(v, lang) : '';
        if (!on) {
            // (0.6.1) gone after HIDE_GRACE_MS (a fix or two without it, it comes back unseen); at once when forced
            if (force) this._dim();
            else if (!this.offTimer && (this.lit || this.showTimer)) this.offTimer = setTimeout(() => this._dim(), HIDE_GRACE_MS);
            return;
        }
        clearTimeout(this.offTimer); this.offTimer = null;
        if (k === this.shownKey && !force) return;
        const now = Date.now();
        const same = id === this.shownId && !force;
        if (same && now - (this.drawnAt || 0) < DRAW_MS) {
            // the same warning, its numbers changed: drawn when DRAW_MS has passed, with what is newest then
            if (!this.drawTimer) this.drawTimer = setTimeout(() => { this.drawTimer = null; if (this.view) this._show(this.view); }, DRAW_MS - (now - this.drawnAt));
            return;
        }
        clearTimeout(this.drawTimer); this.drawTimer = null;
        this.shownKey = k; this.shownId = id; this.drawnAt = now;
        badge.draw(this.canvas, v, lang);
        const d = this.canvas.d;
        if (same && this.lit) {
            const L = badge.LIVE, rows = [];
            for (let y = L.y; y < L.y + L.h; y++) { const o = (y * badge.W + L.x) * 4; rows.push(Buffer.from(d.buffer, d.byteOffset + o, L.w * 4)); }
            this.cr.pixels(this.ref, [L], Buffer.concat(rows));
        } else {
            this.cr.pixels(this.ref, null, Buffer.from(d.buffer, d.byteOffset, d.length));
        }
        clearTimeout(this.releaseTimer); this.releaseTimer = null;
        if (!this.lit && !this.showTimer) {
            // the picture first, then the layer shown: never the last warning's picture for a moment
            this.showTimer = setTimeout(() => {
                this.showTimer = null;
                if (!this.shownKey) return;
                this.lit = true;
                if (this.visible) this.cr.set(this.ref, { opacity: 1 });
                else { this.visible = true; this.cr.set(this.ref, { visible: 1, opacity: 1 }); }
            }, SHOW_AFTER_MS);
        }
    }

    /**
     * (0.6.1) The warning off the cluster: opacity 0, the layer still visible, so the renderer keeps the panel mapped
     * and the next warning shows at once. Only after KEEP_MS with none is the layer hidden and the panel let go.
     */
    _dim() {
        clearTimeout(this.offTimer); this.offTimer = null;
        clearTimeout(this.drawTimer); this.drawTimer = null;
        clearTimeout(this.showTimer); this.showTimer = null;
        this.shownKey = ''; this.shownId = '';
        if (this.lit) { this.lit = false; this.cr.set(this.ref, { opacity: 0 }); }
        if (this.visible && !this.releaseTimer) {
            this.releaseTimer = setTimeout(() => {
                this.releaseTimer = null;
                if (!this.lit && this.visible) { this.visible = false; this.cr.set(this.ref, { visible: 0 }); }
            }, KEEP_MS);
        }
    }

    /**
     * (0.6.0) The sound: a chime when a camera or a marked section comes (not a motorway's junction to junction: that is
     * on all the time), the alarm once a warning turns over the limit.
     */
    _sound(v, was) {
        const route = this.st.get('sound');
        if (!v || route === 'off' || this.st.get('enabled') === false) return;
        const o = { route, volume: (this.st.get('volume') || 70) / 100 };
        if (v.key !== was && v.mode !== 'road' && Date.now() - (this.chimedAt || 0) > CHIME_GAP_MS) { this.chimedAt = Date.now(); this.sound.play('chime', o); }
        if (v.over && v.mode !== 'road' && this.alarmed !== v.key && this.st.get('alarm') !== false) { this.alarmed = v.key; this.sound.play('alarm', o); }
    }

    /**
     * (0.6.0) A 14 s test warning on the cluster, parked too: a 50 camera from 800 m to 0, the first half at 72 (over,
     * with the alarm), then at 48. The real warnings come back after it.
     */
    test() {
        if (this.testTimer) return;
        const t0 = Date.now(), DUR = 14000;
        this.alarmed = '';
        this.chimedAt = 0;
        const step = () => {
            const e = Date.now() - t0;
            if (e >= DUR) { clearInterval(this.testTimer); this.testTimer = null; this._show(this.real || null, true); this.kick(); return; }
            const kmh = e < DUR / 2 ? 72 : 48, v = { mode: 'cam', key: 'test', kind: 'fixed', limit: 50, d: 800 * (1 - e / DUR), kmh, over: kmh > 50 + (this.st.get('tol') || 0) };
            v.d0 = v.d;
            if (e === 0 || !this.view || this.view.key !== 'test') this._sound(v, null); else this._sound(v, 'test');
            this._show(v);
            this.kick();
        };
        step();
        this.testTimer = setInterval(step, 250);
    }

    /** (0.6.0) The chime now, whatever the settings (Settings › Sound › Sound test). */
    soundTest() {
        const route = this.st.get('sound') === 'interrupt' ? 'interrupt' : 'overlay';
        this.sound.play('chime', { route, volume: (this.st.get('volume') || 70) / 100 });
        setTimeout(() => this.kick(), 3000);
    }

    /** km/h of a fix, for the page */
    kmh(f) { return this._kmh(f); }

    stop() { clearInterval(this.tick); clearInterval(this.testTimer); clearTimeout(this.drawTimer); clearTimeout(this.showTimer); clearTimeout(this.offTimer); clearTimeout(this.releaseTimer); this.pos.setDemo(false); try { this.cr.close(); } catch (e) { /* exiting */ } }
}

mgu.run({
    start(ctx) {
        let app;
        try {
            app = new Blitzer(ctx);
            app.start();
            // the page on the centre screen (page.js): the warning now, the cameras, the settings
            app.page = new Page(ctx, app);
            app.page.start();
        } catch (e) {
            // nothing drawn, but stay up: an exit here would count as a crash on the car
            ctx.log.error('Blitzer failed to start: ' + (e && e.stack || e));
            return;
        }
        process.on('exit', () => app.stop());
    },
});
