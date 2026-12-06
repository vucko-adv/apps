'use strict';
/**
 * page_preview.js - Blitzer's centre-screen page (apps/blitzer/page.js) drawn to PNGs, as the kit plays it back
 * without the GPU renderer: each tab, in the states that matter. Runs the built app (dist/blitzer: build it first, or
 * let the bench build it).
 *
 *   node tools/blitzer/page_preview.js [out folder]     -> drive_clear.png, drive_cam.png, drive_road.png,
 *                                                          drive_nogps.png, cameras.png, settings_*.png
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const JS = path.join(ROOT, 'dist', 'blitzer', 'source', 'javascript');
const OUT = process.argv[2] || path.join(ROOT, 'dist', 'blitzer-page');
const { Recorder, play } = require(path.join(JS, 'kit', 'record'));
const { Canvas } = require(path.join(JS, 'kit', 'canvas'));
const { theme } = require(path.join(JS, 'kit', 'themes'));
const Page = require(path.join(JS, 'page'));
const Cams = require(path.join(JS, 'cams'));
const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', 'blitzer', 'app.json'), 'utf8'));

const values = {};
spec.settings.forEach((s) => { values[s.key] = s.default; });
let shot = null;
const ctx = {
    spec,
    log: { info() {}, warn: console.log, error: console.log },
    theme: (() => { const t = Object.assign({}, theme()); return () => t; })(),
    settings: { get: (k) => values[k], set: (k, v) => { values[k] = v; }, item: (k) => spec.settings.find((s) => s.key === k), onChange() {} },
    canvas: (w, h) => new Recorder(w, h),
    loop: () => ({ kick() {} }),
    ui: { image: (name, r) => { shot = r; return Promise.resolve(); } },
};
const db = new Cams(require(path.join(JS, 'kit', 'pack')).open(path.join(JS, 'packs')), ctx.log);
db.around(44.66, 20.2);
const pos = { fix: null, sources: [], scanned: { interfaces: 2140, hits: 9, ifaces: ['x'], text: 'de.bmw.infotainment.navigation.Positioning\n    fields.currentPosition.wgs84.latitude' },
    sourceLines: () => pos.sources.map((s, i) => (i ? '  ' : '> ') + s + (i ? ': nothing yet' : ': sending, moving')) };
const app = { view: null, pos, db, warned: 0, kmh: (f) => f.kmh, sound: { lines: () => ['Audio: ready', 'Last sound:', '  playFile: {}'] } };
const page = new Page(ctx, app);
page.start();

fs.mkdirSync(OUT, { recursive: true });
function save(name) {
    page.render();
    const c = new Canvas(shot.w, shot.h);
    play(shot.words(), c);
    fs.writeFileSync(path.join(OUT, name + '.png'), c.png());
    console.log(name + '.png');
}
const live = (src) => { pos.fix = { lat: 44.66, lon: 20.2, t: Date.now(), kmh: 112, src }; };

pos.sources = ['Positioning.currentPosition', 'Gnss.gnssData'];
pos.fix = null;
save('drive_nogps');
live('Positioning.currentPosition');
save('drive_clear');
app.cr = { quarantined: 'its layers restarted the cluster 3 times' };
save('drive_blocked');
app.cr = null;
app.view = { mode: 'cam', kind: 'fixed', limit: 100, d: 640, kmh: 112, over: true, key: 'c1' };
app.warned = 3;
save('drive_cam');
app.view = { mode: 'road', ref: 'A2', to: 'Lajkovac', from: 'Ub', limit: 130, avg: 124, remain: 3800, len: 12700, kmh: 128, over: false, key: 'r1' };
save('drive_road');
app.view = null;
page.openTab(1); save('cameras');
page.openTab(2);
[0, 1, 2, 3, 4, 5].forEach((g) => { page.group = g; save('settings_' + g); });
