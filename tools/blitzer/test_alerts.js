'use strict';
// Blitzer's warning logic on made-up drives: node tools/blitzer/test_alerts.js
const assert = require('assert');
const path = require('path');
const A = path.join(__dirname, '..', '..', 'apps', 'blitzer');
const geo = require(path.join(A, 'geo'));
const Cams = require(path.join(A, 'cams'));
const Alerts = require(path.join(A, 'alerts'));
const badge = require(path.join(A, 'badge'));

// a pack: a camera on a road heading east, one for the other side, a red-light camera, a section 5 km east
const C0 = [44.80, 20.40];
const east = (m) => geo.move(C0[0], C0[1], 90, m);
const pk = {
    'index.json': [{ cc: 'xx', name: 'Test', built: 'x', cams: 4, sections: 1, box: [44.7, 20.3, 44.9, 20.6] }],
    'xx.json': { cc: 'xx', name: 'Test', built: 'x', cams: [
        [east(2000)[0], east(2000)[1], 80, 90, 'fixed'],
        [east(2600)[0], east(2600)[1], 80, 270, 'fixed'],       // the other side of the road
        [east(3200)[0], east(3200)[1], null, null, 'red'],
        [geo.move(C0[0], C0[1], 0, 3000)[0], geo.move(C0[0], C0[1], 0, 3000)[1], 50, null, 'fixed'],   // off to the north
    ], sections: [[east(5000)[0], east(5000)[1], east(9000)[0], east(9000)[1], 100]] },
};
const db = new Cams({ json: (n) => pk[n] || {} }, null);
assert(db.around(44.8, 20.45), 'the pack is near');

function drive(opts, kmhAt, to) {
    const a = new Alerts(() => opts), seen = [];
    let t = 0;
    for (let s = 0; s <= to; s += 10) {
        const p = east(s), kmh = kmhAt(s);
        t += 10 / (kmh / 3.6) * 1000;
        const v = a.update({ lat: p[0], lon: p[1], heading: 90, kmh, t }, db);
        seen.push({ s, v });
    }
    return seen;
}

// 1. east at 100: the 80 camera from about 830 m (30 s ahead), over the limit; never the other side's, never the north one
let r = drive({ tol: 3, red: true, mobile: false, useDir: true }, () => 100, 3500);
const first = r.find((x) => x.v && x.v.mode === 'cam');
assert.strictEqual(first.v.limit, 80);
assert(first.s >= 1150 && first.s <= 1190, 'the warning starts about 833 m before: ' + first.s);
assert(first.v.over, 'over the limit at 100');
assert(!r.some((x) => x.v && x.v.key === 'xxc1'), 'not the other side');
assert(!r.some((x) => x.v && x.v.key === 'xxc3'), 'not the one off the road');
assert(!r.some((x) => x.s > 2040 && x.s < 2400 && x.v && x.v.key === 'xxc0'), 'passed: gone');
assert(r.some((x) => x.v && x.v.key === 'xxc2' && x.v.kind === 'red'), 'the red-light camera');
// 2. direction ignored: the other side's camera too; red lights off: not that one
r = drive({ tol: 3, red: false, useDir: false }, () => 100, 3500);
assert(r.some((x) => x.v && x.v.key === 'xxc1'));
assert(!r.some((x) => x.v && x.v.kind === 'red'));
// 3. at 80 + 3 tolerance: not over
r = drive({ tol: 3 }, () => 82, 2100);
assert(r.some((x) => x.v && x.v.key === 'xxc0' && !x.v.over));
// 4. the section: 4 km at 120 then 90: the average, over 100, the remain going down, and over at the end
r = drive({ tol: 3 }, (s) => (s < 7000 ? 120 : 90), 9200);
const sec = r.filter((x) => x.v && x.v.mode === 'section');
assert(sec.length > 300, 'in the section: ' + sec.length);
const mid = sec.find((x) => x.s >= 7000).v;
assert(Math.abs(mid.avg - 120) < 2, 'average 120: ' + mid.avg);
assert(mid.over && Math.abs(mid.remain - 2000) < 20);
assert(!r.some((x) => x.s > 9000 && x.v && x.v.mode === 'section'), 'the section ends at its end');
// 5. the badge draws every view
const { Canvas } = require(path.join(__dirname, '..', '..', 'kit', 'runtime', 'canvas'));
const c = new Canvas(badge.W, badge.H);
[first.v, mid, { mode: 'cam', kind: 'red', d: 120, limit: null, over: false }, { mode: 'cam', kind: 'fixed', d: 1500, limit: 130, over: false }]
    .forEach((v) => { badge.draw(c, v, 'sr'); badge.draw(c, v, 'en'); });
assert.strictEqual(badge.distText(1240), '1.2 km');
assert.strictEqual(badge.plain('PROSEČNA ĐŽ'), 'PROSECNA DjZ');
console.log('alerts: all good');

// 6. the catalog scan finds position names in fields, events and arguments, nothing else
const { scanCatalog, pick } = require(path.join(A, 'position'));
const cat = { interfaces: {
    'de.bmw.x.Positioning': { fields: { statusPosition: { type: { members: [{ name: 'latitudeWGS84' }, { name: 'longitudeWGS84' }] } } } },
    'de.bmw.x.Radio': { fields: { statusVolume: {} } },
    'de.bmw.x.Nav': { events: { carPos: { outputs: [{ name: 'geoPosition' }] } } },
} };
const sc = scanCatalog(cat);
assert.strictEqual(sc.interfaces, 3);
assert.deepStrictEqual(Array.from(new Set(sc.hits.map((h) => h.iface))).sort(), ['de.bmw.x.Nav', 'de.bmw.x.Positioning']);
assert.strictEqual(pick({ a: { b: 5 } }, 'a.b'), 5);
console.log('position scan: all good');

// 7. motorway sections on the real A2 (the Serbian pack): Obrenovac -> Ub -> Lajkovac, reset at Ub, the average along the road
const Roads = require(path.join(A, 'roads'));
const rs = JSON.parse(require('fs').readFileSync(path.join(A, 'packs', 'rs.json'), 'utf8'));
const rd = new Roads();
(rs.roads || []).forEach((r) => rd.add(r));
const A2 = rd.roads.find((r) => r.ref === 'A2' && r.j.findIndex((x) => x[1] === 'Ub') > r.j.findIndex((x) => x[1] === 'Obrenovac') && r.j.some((x) => x[1] === 'Obrenovac'));
assert(A2, 'the A2 towards Ub is in the pack');
const km = (n) => A2.km[A2.j.find((x) => x[1] === n)[0]];
let tt = 0, lastV = null, sawUb = null, sawLaj = null;
for (let s = km('Obrenovac') - 2000; s < km('Lajkovac') - 500; s += 25) {
    const kmh = s < km('Ub') ? 140 : 110;
    tt += 25 / (kmh / 3.6) * 1000;
    const p = Roads.pointAt(A2, s);
    const v = rd.update({ lat: p[0], lon: p[1], heading: p[2], kmh, t: tt }, 3);
    assert(v && v.mode === 'road' && v.ref === 'A2', 'on the A2 at ' + Math.round(s));
    if (v.to === 'Ub' && s > km('Obrenovac') + 3000) sawUb = v;
    if (v.to === 'Lajkovac' && s > km('Ub') + 3000) sawLaj = v;
    lastV = v;
}
assert(sawUb && Math.abs(sawUb.avg - 140) < 3 && sawUb.over && sawUb.limit, 'Obrenovac-Ub at 140: ' + (sawUb && sawUb.avg));
assert(sawLaj && Math.abs(sawLaj.avg - 110) < 3 && !sawLaj.over && !sawLaj.joined, 'Ub-Lajkovac reset, 110: ' + (sawLaj && sawLaj.avg));
// the other carriageway (heading the other way) is not matched as this one
const p0 = Roads.pointAt(A2, km('Ub') + 4000), back = rd.match(p0[0], p0[1], (p0[2] + 180) % 360);
assert(!back || rd.roads[back.r] !== A2, 'the other way is another carriageway');
console.log('motorway sections: all good (' + rd.roads.length + ' carriageways; Obrenovac-Ub ' + Math.round(sawUb.len / 100) / 10 + ' km, limit ' + sawUb.limit + ')');
