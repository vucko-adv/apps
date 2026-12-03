'use strict';
/**
 * Blitzer: speed camera warnings on the iDrive 7 instrument cluster (the 1920x720 "panel" target, through
 * cluster-render), from the camera packs (packs/, tools/blitzer/build_packs.py: OpenStreetMap and our own list).
 *
 *   position.js  where the car is (the car's own position once found; the demo drive)
 *   cams.js      the packs near the car, in a grid
 *   alerts.js    which camera to warn about, the average in a section
 *   badge.js     the warning's picture
 *
 * The centre screen is the kit's menu: four status lines, then the settings. The app keeps running after the page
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

// (the user, Dec 3 2026: at the bottom of the cluster, not the top) bottom centre by default, over BMW's bottom strip
const PLACES = { bottom: [680, 570], top: [680, 64], left: [100, 440], right: [1260, 440] };
const CAM_NEAR_M = 600, FIX_STALE_MS = 3000, AROUND_MS = 30000, STATUS_MS = 2000, CAR_SPEED_STALE_MS = 2000, SCAN_DELAY_MS = 4000;

class Blitzer {
    constructor(ctx) {
        this.ctx = ctx;
        this.log = ctx.log;
        this.st = ctx.settings;
        this.config = ctx.spec.config || {};
        this.db = new Cams(pack.open(path.join(__dirname, 'packs')), this.log);
        this.car = new Car(ctx, ['speed']);
        this.pos = new Position(ctx, this.config.position || []);
        this.alerts = new Alerts(() => ({ tol: this.st.get('tol'), red: this.st.get('red'), mobile: this.st.get('mobile'), useDir: this.st.get('useDir') }));
        this.canvas = new Canvas(badge.W, badge.H);
        this.view = null;
        this.shownKey = '';
        this.aroundAt = -Infinity;
        this.lastStatus = '';
        this.warned = 0;
    }

    start() {
        const cr = this.cr = new ClusterRender(this.ctx.spec.id, process.env.HUD_CLUSTER_SOCKET || this.config.socketPath || DEFAULT_PATH);
        const at = this._place();
        this.ref = cr.image({ target: this.config.target || 'panel', klass: 'alert', z: 10, x: at[0], y: at[1], w: badge.W, h: badge.H, visible: 0 });
        cr.on('ready', () => this.log.info('cluster-render ready (backend=' + cr.backend + ')'));
        cr.on('layer', (ref, state, reason) => this.log.info('layer ' + ref + ': ' + state + (reason ? ' (' + reason + ')' : '')));
        cr.on('refused', (op, ref, reason) => this.log.warn('refused ' + op + ' ' + ref + ': ' + reason));
        cr.connect();

        this.pos.on('fix', (f) => this._fix(f));
        this.pos.start();
        setTimeout(() => { this.pos.scan(this.ctx.dataDir); this._status(); }, SCAN_DELAY_MS);
        this.st.onChange((key) => {
            if (key === 'place') { const p = this._place(); cr.set(this.ref, { x: p[0], y: p[1] }); }
            if (key === 'posDemo') { this.alerts.reset(); this.pos.setDemo(this.st.get('posDemo'), this.db); }
            if (key === 'enabled' || key === 'lang' || key === 'posDemo') this._show(this.view, true);
        });
        if (this.st.get('posDemo')) this.pos.setDemo(true, this.db);
        // a fix that stops coming: the warning goes
        this.tick = setInterval(() => {
            const f = this.pos.fix;
            if (this.view && (!f || Date.now() - f.t > FIX_STALE_MS)) this._show(null);
            this._status();
        }, STATUS_MS);
        this.log.info('Blitzer ' + this.ctx.spec.version + ': ' + this.db.index.length + ' packs, ' + this.db.total() + ' cameras and sections');
        this._status();
    }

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
        const a = this.alerts.update(fx, this.db);
        // (the user, Dec 3 2026) on a motorway: the average from junction to junction, unless a camera or a marked section
        // is close (CAM_NEAR_M)
        const r = this.st.get('motorway') !== false ? this.db.roads.update(fx, this.st.get('tol')) : null;
        const v = a && (a.mode !== 'cam' || a.d < CAM_NEAR_M || !r) ? a : r || a;
        if (v && (!this.view || this.view.key !== v.key)) {
            this.warned++;
            this.log.info('warning: ' + v.mode + ' ' + (v.kind || '') + ' ' + v.key + (v.limit ? ' limit ' + v.limit : '') + (v.d ? ' at ' + Math.round(v.d) + ' m' : ''));
        }
        this._show(v);
    }

    _show(v, force) {
        this.view = v;
        const on = !!v && this.st.get('enabled') !== false;
        const lang = this.st.get('lang') || 'sr', k = on ? badge.key(v, lang) : '';
        if (k === this.shownKey && !force) return;
        this.shownKey = k;
        if (on) {
            badge.draw(this.canvas, v, lang);
            this.cr.pixels(this.ref, null, Buffer.from(this.canvas.d.buffer, this.canvas.d.byteOffset, this.canvas.d.length));
        }
        this.cr.set(this.ref, { visible: on ? 1 : 0 });
    }

    /** The four lines on the centre screen. */
    _status() {
        const f = this.pos.fix, fresh = f && Date.now() - f.t < FIX_STALE_MS, v = this.view, sc = this.pos.scanned;
        const now = !v ? (fresh ? 'No camera ahead' : 'Waiting for the position')
            : v.mode === 'road' ? v.ref + (v.to ? ' to ' + v.to : '') + ': average ' + Math.round(v.avg) + ' km/h, ' + badge.distText(v.remain) + ' to go'
            : v.mode === 'section' ? 'Average-speed section: ' + Math.round(v.avg) + ' km/h' + (v.limit ? ' (limit ' + v.limit + ')' : '')
            : 'Camera ahead: ' + badge.distText(v.d) + (v.limit ? ', limit ' + v.limit : '');
        const pos = fresh ? 'Position: ' + (f.src === 'demo' ? 'demo drive' : 'from the car (' + f.src + ')') + ', ' + Math.round(this._kmh(f)) + ' km/h'
            : this.config.position && this.config.position.length ? 'Position: waiting for the car' : 'Position: not known yet in this version (see below)';
        const names = this.db.names();
        const cams = this.db.total() + ' cameras and sections in ' + this.db.index.length + ' countries' + (names.length ? '; loaded: ' + names.join(', ') : '');
        const scan = !sc ? 'Looking for the car\'s GPS...'
            : sc.error ? 'GPS search: no catalog here (' + sc.error + ')'
            : 'GPS search: ' + sc.ifaces.length + ' of ' + sc.interfaces + ' interfaces name a position, listed in position.txt';
        const s = [now, pos, cams, scan, sc && sc.text].join('\n');
        if (s === this.lastStatus) return;
        this.lastStatus = s;
        const ui = this.ctx.ui;
        ui.text('ST_NOW', now); ui.text('ST_POS', pos); ui.text('ST_CAMS', cams); ui.text('ST_SCAN', scan);
        // the scan's list itself, to photograph in the car (also in data/position.txt)
        if (sc && sc.text !== undefined && sc.text !== this.listShown) { this.listShown = sc.text; ui.text('ST_LIST', sc.text || 'Nothing in the catalog names a position.'); }
    }

    stop() { clearInterval(this.tick); this.pos.setDemo(false); try { this.cr.close(); } catch (e) { /* exiting */ } }
}

mgu.run({
    start(ctx) {
        let app;
        try {
            app = new Blitzer(ctx);
            app.start();
        } catch (e) {
            // nothing drawn, but stay up: an exit here would count as a crash on the car
            ctx.log.error('Blitzer failed to start: ' + (e && e.stack || e));
            return;
        }
        process.on('exit', () => app.stop());
    },
});
