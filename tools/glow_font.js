'use strict';
/**
 * glow_font.js - a theme's glowing readouts as cluster-render text layers (Zeiger 0.85.0).
 *
 *   node tools/glow_font.js <app> <layout> [<layout> ...] --glow <0..1> [--fonts <regex>]
 *
 * A "text" widget with "glow": true is drawn by the app as pixels (shared/hud_text.js tint: each glyph over its own
 * soft halo, a + (1 - a) * blur(a) * glow, in the text's colour) and its whole box sent at every change: Vintage's
 * speed 340x179 px, 100-200 KB a change. Text layers take only the string, but a font's atlas is one alpha, tinted.
 * So the halo goes into the atlas: each glyph of the font gets 2r see-through columns on both sides (r as hud_text.js:
 * the font's size / 24, at least 2; its blur's two passes reach 2r), its alpha a + (1 - a) * blur(a) * glow, its ox 2r
 * less. Written as hud/fonts/<font>_g<glow x 100>.json; the widgets (fonts matching --fonts) take it and lose "glow",
 * so shared/hud.js _textable makes them text layers. The halo is clipped at the glyph's cell top and bottom, as the
 * pixels' was at the widget's box (a cell is the font's line, the boxes are as tall). Run after the theme's install /
 * merge; running it again changes nothing.
 */
const fs = require('fs'), path = require('path');

const argv = process.argv.slice(2), opt = {}, pos = [];
for (let i = 0; i < argv.length; i++) {
    if (/^--(glow|fonts)$/.test(argv[i])) opt[argv[i].slice(2)] = argv[++i];
    else pos.push(argv[i]);
}
const [app, ...layouts] = pos, glow = Number(opt.glow);
if (!app || !layouts.length || !(glow > 0 && glow <= 1)) {
    console.error('usage: node tools/glow_font.js <app> <layout> [...] --glow <0..1> [--fonts <regex>]');
    process.exit(2);
}
const hud = path.join(__dirname, '..', 'apps', app, 'hud');
const only = opt.fonts ? new RegExp(opt.fonts) : null;
const suffix = '_g' + Math.round(glow * 100);

/* hud_text.js blur: a separable box blur, radius r, clamped at the edges, `passes` times. */
function blur(src, w, h, r, passes) {
    let a = Buffer.from(src);
    const b = Buffer.alloc(a.length), n = 2 * r + 1;
    for (let p = 0; p < passes; p++) {
        for (let y = 0; y < h; y++) {
            const row = y * w;
            let sum = 0;
            for (let x = -r; x <= r; x++) sum += a[row + Math.min(w - 1, Math.max(0, x))];
            for (let x = 0; x < w; x++) { b[row + x] = (sum / n) | 0; sum += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)]; }
        }
        for (let x = 0; x < w; x++) {
            let sum = 0;
            for (let y = -r; y <= r; y++) sum += b[Math.min(h - 1, Math.max(0, y)) * w + x];
            for (let y = 0; y < h; y++) { a[y * w + x] = (sum / n) | 0; sum += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]; }
        }
    }
    return a;
}

const made = {};
function glowFont(name) {
    const out = name + suffix;
    if (made[name]) return out;
    made[name] = true;
    const f = JSON.parse(fs.readFileSync(path.join(hud, 'fonts', name + '.json'), 'utf8'));
    const alpha = Buffer.from(f.alpha, 'base64');
    const r = Math.max(2, Math.round(f.size / 24)), P = 2 * r;
    const chars = Object.keys(f.glyphs);
    const H = Math.max(1, ...chars.map((ch) => f.glyphs[ch].h));
    let W = 0;
    chars.forEach((ch) => { W += f.glyphs[ch].w + 2 * P; });
    const atlas = Buffer.alloc(W * H, 0), glyphs = {};
    let x0 = 0;
    chars.forEach((ch) => {
        const g = f.glyphs[ch], gw = g.w + 2 * P, gh = g.h;
        if (gh > 0) {
            const m = Buffer.alloc(gw * gh, 0);
            for (let y = 0; y < gh; y++) alpha.copy(m, y * gw + P, (g.y + y) * f.width + g.x, (g.y + y) * f.width + g.x + g.w);
            const halo = blur(m, gw, gh, r, 2);
            for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
                const a = m[y * gw + x] / 255, v = a + (1 - a) * (halo[y * gw + x] / 255) * glow;
                atlas[y * W + x0 + x] = Math.round(Math.min(1, v) * 255);
            }
        }
        glyphs[ch] = Object.assign({}, g, { x: x0, y: 0, w: gw, h: gh, ox: (g.ox || 0) - P });
        x0 += gw;
    });
    const o = Object.assign({}, f, { source: f.source + ' + glow ' + glow + ' (tools/glow_font.js)', glyphs, width: W, height: H, alpha: atlas.toString('base64') });
    fs.writeFileSync(path.join(hud, 'fonts', out + '.json'), JSON.stringify(o));
    console.log(out + ': ' + chars.length + ' glyphs, halo ' + P + ' px a side, atlas ' + W + 'x' + H);
    return out;
}

layouts.forEach((lay) => {
    const file = path.join(hud, 'layouts', lay + '.json');
    const L = JSON.parse(fs.readFileSync(file, 'utf8'));
    let n = 0;
    (L.widgets || []).forEach((w) => {
        if (w.type !== 'text' || !w.glow || !w.font || !/\{\{/.test(String(w.text || '')) || w.color2 || w.fit) return;
        if (only && !only.test(w.font)) return;
        w.font = glowFont(w.font);
        delete w.glow;
        n++;
    });
    fs.writeFileSync(file, JSON.stringify(L, null, 1));
    console.log(lay + ': ' + n + ' glowing readout(s) to text layers');
});
