'use strict';
/**
 * drive_rec.js - Zeiger 0.99.7, Lab tools "Record the drive": the car's values twice a second while it is on, to see
 * afterwards what the car sent (before a drop of the cluster, say) and to play a drive again on the bench
 * (tools/zeiger/replay.js). Off by default. Only what Zeiger already has is written down: nothing more is read from the
 * car, nothing leaves it but as the QR codes on the page (qrlog.js), and no place, only the values in COLS.
 *
 * data/drive.csv: a line per STEP_MS, written every WRITE_MS (one short append, for the flash), at most FILE_MAX, then
 * kept as drive.csv.1 and begun again. Standing still with nothing changed writes nothing.
 */
const fs = require('fs');
const path = require('path');

const STEP_MS = 500, WRITE_MS = 30000, FILE_MAX = 512 * 1024;
const COLS = ['t', 'rpm', 'speed', 'gear', 'coolant', 'oil', 'torque', 'fuelL', 'range', 'ambient', 'limit', 'cruise', 'set', 'dist', 'lead', 'rate', 'drops', 'theme'];
const isNum = (v) => typeof v === 'number' && isFinite(v);
const r = (v, k) => (isNum(v) ? String(Math.round(v * k) / k) : '');

class DriveRec {
    constructor(ctx, hud) {
        this.ctx = ctx; this.hud = hud; this.file = path.join(ctx.dataDir, 'drive.csv');
        this.buf = []; this.last = ''; this.timer = null; this.wrote = 0;
        ctx.settings.onChange(() => this.check());
        this.check();
    }
    check() {
        const on = this.ctx.settings.get('driveRec') === true;
        if (on && !this.timer) { this.wrote = Date.now(); this.timer = setInterval(() => this.step(), STEP_MS); this.ctx.log.info('drive recording on'); }
        else if (!on && this.timer) { clearInterval(this.timer); this.timer = null; this.flush(true); this.ctx.log.info('drive recording off'); }
    }
    line() {
        const h = this.hud, d = h.car.data(), now = Date.now(), c = h._cruiseNow();
        const lead = h.lead && now - h.lead.at < 2500 ? h.lead.gap : null, rate = now - h.rateAt < 5000 ? h.rateLph : null;
        return [r(d.rpm, 0.1), r(d.speed, 10), /^[PRN]$/.test(d.stage) ? d.stage : r(d.gear, 1), r(d.coolant, 1), r(d.oil, 1), r(d.torque, 1), r(h.fuelL, 10),
            r(h.rangeKm, 1), r(h.ambient, 1), r(h.speedLimit, 1), c ? (c.active ? 2 : 1) : 0, c ? r(c.set, 1) : '', c ? r(c.dist, 1) : '', r(lead, 1),
            r(rate, 10), h.drops ? h.drops.n : 0, h.activeName || 'off'].join(',');
    }
    step() {
        const now = Date.now();
        try {
            if (!this.hud.car.data().demo) {
                const l = this.line();
                if (l !== this.last) { this.last = l; this.buf.push((now / 1000).toFixed(1) + ',' + l); }
            }
        } catch (e) { if (!this.bad) { this.bad = true; this.ctx.log.warn('drive recording: ' + (e && e.message || e)); } }
        if (now - this.wrote >= WRITE_MS) this.flush(false);
    }
    /** what is waiting, to the file; sync: before the QR codes are made, and when the app ends */
    flush(sync) {
        this.wrote = Date.now();
        if (!this.buf.length) return;
        const text = this.buf.join('\n') + '\n';
        this.buf = [];
        try {
            let size = 0;
            try { size = fs.statSync(this.file).size; } catch (e) { /* the first */ }
            if (size > FILE_MAX) { fs.renameSync(this.file, this.file + '.1'); size = 0; }
            const out = (size ? '' : COLS.join(',') + '\n') + text;
            if (sync) fs.appendFileSync(this.file, out); else fs.appendFile(this.file, out, () => {});
        } catch (e) { /* read-only or full: the drive goes on */ }
    }
    stop() { if (this.timer) { clearInterval(this.timer); this.timer = null; } this.flush(true); }
}
DriveRec.COLS = COLS;
module.exports = DriveRec;
