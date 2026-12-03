'use strict';
/**
 * alerts.js - which camera to warn about now, from the car's fix and the camera grid. No I/O: main.js feeds it,
 * the tests drive it.
 *
 *   const a = new Alerts(opts)        opts() -> { tol, red, mobile, useDir }, read on every update
 *   a.update(fix, db) -> view | null  fix = { lat, lon, heading (deg or null), kmh, t (ms) }
 *
 * view = { mode: 'cam', kind, d, limit, kmh, over, key }                     a camera ahead
 *      | { mode: 'section', limit, kmh, avg, remain, over, key }             inside an average-speed section
 *
 * A camera is "ahead" when the heading to it is within AHEAD_DEG of the car's heading (wider when close). A camera
 * with a direction checks traffic going that way: one whose direction is more than DIR_DEG from the car's heading is
 * for the other side of the road. Once passed (it falls behind or the distance grows), a camera is not warned about
 * again for PASSED_MS. An average-speed section starts when the car passes its start going towards its end, and
 * ends at the end (END_M), when the car leaves it (farther from the end than the section is long, plus LEAVE_M), or
 * after SECTION_MAX_MS. The average is the distance driven (the fixes added up) over the time.
 */
const geo = require('./geo');

const AHEAD_DEG = 22, AHEAD_NEAR_DEG = 60, NEAR_M = 80, DIR_DEG = 75;
const LOOK_S = 30, LOOK_MIN = 400, LOOK_MAX = 1500;     // warn this many seconds ahead, within these metres
const PASSED_MS = 180000, PASS_GROW_M = 25, PASS_NEAR_M = 150;
const START_M = 60, END_M = 80, LEAVE_M = 2000, SECTION_MAX_MS = 3 * 3600000, CAM_OVER_SECTION_M = 500;
const MIN_KMH = 8;

class Alerts {
    constructor(opts) {
        this.opts = opts || (() => ({}));
        this.passed = new Map();     // key -> t passed
        this.cur = null;             // { key, minD, lastD }
        this.sec = null;             // the section the car is in
        this.last = null;            // the previous fix
    }

    reset() { this.passed.clear(); this.cur = null; this.sec = null; this.last = null; }

    update(fix, db) {
        const o = this.opts() || {}, tol = o.tol || 0, t = fix.t;
        this.passed.forEach((at, k) => { if (t - at > PASSED_MS) this.passed.delete(k); });
        const step = this.last ? geo.dist(this.last.lat, this.last.lon, fix.lat, fix.lon) : 0;
        this.last = fix;

        let secView = null;
        if (this.sec) {
            const s = this.sec, toEnd = geo.dist(fix.lat, fix.lon, s.end[0], s.end[1]);
            s.dist += step;
            const ms = t - s.t0;
            if (toEnd < END_M || toEnd > s.len + LEAVE_M || ms > SECTION_MAX_MS) this.sec = null;
            else {
                const avg = ms > 3000 ? s.dist / (ms / 1000) * 3.6 : fix.kmh;
                secView = { mode: 'section', key: s.key, limit: s.limit, kmh: fix.kmh, avg: avg, remain: toEnd, len: s.len,
                    over: !!s.limit && avg > s.limit + tol };
            }
        }

        let cam = null;
        if (fix.heading !== null && fix.heading !== undefined && fix.kmh >= MIN_KMH) {
            const look = Math.max(LOOK_MIN, Math.min(LOOK_MAX, fix.kmh / 3.6 * LOOK_S));
            const list = db.near(fix.lat, fix.lon, look);
            for (const c of list) {
                if (this.passed.has(c.key) || (this.sec && this.sec.key === c.key)) continue;
                if (c.kind === 'red' && o.red === false) continue;
                if (c.kind === 'mobile' && !o.mobile) continue;
                const off = geo.angle(geo.bearing(fix.lat, fix.lon, c.lat, c.lon), fix.heading);
                if (!(off <= AHEAD_DEG || (c.d < NEAR_M && off <= AHEAD_NEAR_DEG))) continue;
                if (c.dir !== null && c.dir !== undefined && o.useDir !== false && geo.angle(fix.heading, c.dir) > DIR_DEG) continue;
                cam = c;
                break;
            }
        }

        // passing: the camera warned about falls behind, its distance grows, or it is gone from the list close by
        if (this.cur && (!cam || cam.key !== this.cur.key)) {
            if (this.cur.lastD < PASS_NEAR_M) this.passed.set(this.cur.key, t);
            this.cur = null;
        }
        if (cam) {
            if (!this.cur) this.cur = { key: cam.key, minD: cam.d, lastD: cam.d };
            this.cur.lastD = cam.d;
            if (cam.d > this.cur.minD + PASS_GROW_M) { this.passed.set(cam.key, t); this.cur = null; cam = null; }
            else this.cur.minD = Math.min(this.cur.minD, cam.d);
        }
        // a section's start, reached: the section begins
        if (cam && cam.kind === 'section' && cam.d < START_M) {
            this.sec = { key: cam.key, end: cam.end, limit: cam.limit, len: cam.len, dist: 0, t0: t };
            this.passed.set(cam.key, t);
            this.cur = null;
            return { mode: 'section', key: cam.key, limit: cam.limit, kmh: fix.kmh, avg: fix.kmh, remain: cam.len, len: cam.len,
                over: !!cam.limit && fix.kmh > cam.limit + tol };
        }
        if (cam && (!secView || cam.d < CAM_OVER_SECTION_M)) {
            return { mode: 'cam', key: cam.key, kind: cam.kind, d: cam.d, limit: cam.limit, kmh: fix.kmh,
                over: !!cam.limit && fix.kmh > cam.limit + tol };
        }
        return secView;
    }
}

module.exports = Alerts;
