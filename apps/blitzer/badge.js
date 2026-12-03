'use strict';
/**
 * badge.js - the warning drawn on the cluster: a W x H RGBA picture (straight alpha) of the view alerts.js gives.
 *
 *   draw(canvas, view, lang) -> the canvas, drawn
 *   key(view, lang)          -> a string that changes only when the picture would (distance in 10 m / 0.1 km steps)
 *
 * Left: the speed limit as a road sign (red ring, white face), or a camera / traffic light when the limit is not
 * known. Right: what it is (RADAR, PROSEK, SEMAFOR, MOBILNI) and how far, or in a section the average so far, with a
 * bar for the distance. Red when the car is over the limit (plus the tolerance).
 */
const W = 440, H = 150;
const WORDS = {
    sr: { fixed: 'RADAR', mobile: 'MOBILNI RADAR', red: 'SEMAFOR', section: 'PROSEČNA BRZINA', avg: 'PROSEK', left: 'do kraja', over: 'USPORI', to: 'DO', still: 'jos' },
    en: { fixed: 'SPEED CAMERA', mobile: 'MOBILE CAMERA', red: 'RED LIGHT', section: 'AVERAGE SPEED', avg: 'AVERAGE', left: 'to the end', over: 'SLOW DOWN', to: 'TO', still: '' },
};
const C = { bg: [12, 15, 18, 228], bgOver: [96, 12, 10, 236], rim: [52, 60, 68, 255], rimOver: [255, 70, 58, 255],
    text: [236, 240, 244, 255], dim: [150, 160, 170, 255], red: [226, 32, 27, 255], white: [250, 250, 250, 255],
    black: [16, 16, 16, 255], bar: [255, 196, 0, 255], barOver: [255, 90, 70, 255], track: [255, 255, 255, 40] };

const words = (lang) => WORDS[lang] || WORDS.sr;
// Latin letters with marks: the kit's fonts have no Č, so they go plain on the cluster ("PROSECNA")
const plain = (s) => s.replace(/[ČĆ]/g, 'C').replace(/[čć]/g, 'c').replace(/Š/g, 'S').replace(/š/g, 's').replace(/Ž/g, 'Z').replace(/ž/g, 'z').replace(/Đ/g, 'Dj').replace(/đ/g, 'dj');

function distText(d) {
    return d < 1000 ? Math.max(0, Math.round(d / 10) * 10) + ' m' : (Math.round(d / 100) / 10).toFixed(1) + ' km';
}

function key(v, lang) {
    if (!v) return '';
    return [lang, v.mode, v.kind, v.limit, v.over ? 1 : 0, v.ref, v.to, v.mode === 'cam' ? distText(v.d) : Math.round(v.avg) + '|' + distText(v.remain)].join('|');
}

function sign(c, cx, cy, v) {
    if (v.limit) {
        c.circle(cx, cy, 58, C.red);
        c.circle(cx, cy, 45, C.white);
        const s = String(v.limit);
        c.text(s, cx, cy + 16, s.length > 2 ? 38 : 46, C.black, { font: 'bold', align: 'center', literal: true });
    } else if (v.kind === 'red') {
        c.roundRect(cx - 24, cy - 58, 48, 116, 14, [34, 38, 42, 255]);
        c.circle(cx, cy - 34, 15, C.red);
        c.circle(cx, cy, 15, [90, 70, 20, 255]);
        c.circle(cx, cy + 34, 15, [20, 70, 40, 255]);
    } else {
        // a camera: body, lens, the flash
        c.circle(cx, cy, 58, [34, 38, 42, 255]);
        c.roundRect(cx - 34, cy - 20, 68, 44, 9, C.text);
        c.roundRect(cx - 14, cy - 30, 28, 12, 4, C.text);
        c.circle(cx, cy + 2, 15, [34, 38, 42, 255]);
        c.circle(cx, cy + 2, 9, C.dim);
    }
}

function draw(c, v, lang) {
    const w = words(lang), over = !!v.over;
    c.clear([0, 0, 0, 0]);
    c.roundRect(0, 0, W, H, 24, over ? C.bgOver : C.bg);
    c.strokeRoundRect(1, 1, W - 2, H - 2, 23, 3, over ? C.rimOver : C.rim);
    sign(c, 78, 75, v);
    const x = 156;
    if (v.mode === 'road') {
        // a motorway section, junction to junction: the road's shield (green, as Serbia's), where to, the average, the bar
        // through the section
        c.roundRect(x, 18, 50, 28, 6, [10, 122, 61, 255]);
        c.strokeRoundRect(x, 18, 50, 28, 6, 2, C.white);
        c.text(v.ref, x + 25, 40, 20, C.white, { font: 'bold', align: 'center', literal: true });
        if (v.to) c.text(plain(w.to + ' ' + v.to).toUpperCase(), x + 60, 40, 22, over ? C.white : C.dim, { font: 'label', literal: true });
        const a = String(Math.round(v.avg));
        const aw = c.text(a, x, 104, 64, over ? C.barOver : C.text, { font: 'num', literal: true });
        c.text('km/h', x + aw + 10, 104, 22, C.dim, { font: 'label', literal: true });
        c.text(distText(v.remain), W - 26, 104, 22, C.dim, { font: 'label', align: 'right', literal: true });
        const bw = W - x - 26, f = v.len > 0 ? Math.max(0, Math.min(1, 1 - v.remain / v.len)) : 0;
        c.roundRect(x, 124, bw, 10, 5, C.track);
        if (f > 0.01) c.roundRect(x, 124, Math.max(10, bw * f), 10, 5, over ? C.barOver : [34, 199, 184, 255]);
    } else if (v.mode === 'section') {
        c.text(plain(w.section), x, 40, 22, C.dim, { font: 'label', literal: true });
        const a = String(Math.round(v.avg));
        const aw = c.text(a, x, 104, 64, over ? C.barOver : C.text, { font: 'num', literal: true });
        c.text('km/h ' + plain(w.avg).toLowerCase(), x + aw + 10, 104, 22, C.dim, { font: 'label', literal: true });
        c.text(distText(v.remain) + ' ' + plain(w.left), x, 136, 20, C.dim, { font: 'label', literal: true });
    } else {
        c.text(plain(over ? w.over : w[v.kind] || w.fixed), x, 40, 22, over ? C.white : C.dim, { font: 'label', literal: true });
        c.text(distText(v.d), x, 108, 64, C.text, { font: 'num', literal: true });
        // the bar: full at 1 km and more, empty at the camera
        const bw = W - x - 26, f = Math.max(0, Math.min(1, v.d / 1000));
        c.roundRect(x, 124, bw, 10, 5, C.track);
        if (f > 0.01) c.roundRect(x, 124, Math.max(10, bw * f), 10, 5, over ? C.barOver : C.bar);
    }
    return c;
}

module.exports = { draw, key, W, H, distText, plain };
