'use strict';
/**
 * page.js - Zeiger's own page on the centre screen (written new for 0.24.0, Nov 15 2026; the design:
 * cluster-design/app_ui/mock.html ?v=c and ?v=c2 next to this repo).
 *
 * Two tabs in the header:
 *   Themes    a gallery: the theme being looked at big in the middle, its neighbours beside it, under it the groups
 *             (Vintage, Sport, Photo: THEME_GROUPS; a tap goes to the group, a dot per theme in each), and under that
 *             the drive modes (with "Change with the drive mode" on: which theme each one
 *             shows; a tap on one picks it, and "Use for ..." on the big card gives it the theme looked at).
 *             Looking through the gallery changes nothing on the cluster; only "Use" does.
 *   Settings  the groups on the left (each with what it is set to now), the open group's rows on the right: a
 *             switch, or - value + for numbers and choices (every step a tap or a press of the iDrive controller).
 *
 * Drawn on the kit's canvas screen (kit/runtime/display.js), 1600 x 520 logical px (more below when the kit's
 * full-screen layout has room: G.pageBottom), in the fonts baked for it (kit/runtime/fonts/zsb, zsm, zmi: Barlow
 * Semi Condensed and Michroma, cluster-design/app_ui/bake_fonts.html). Every tap target is also a stop for the
 * iDrive controller: the kit moves its focus between them. Plain Node 8 (the car's 8.16.2).
 *
 *   new Page(ctx, hud).start()
 */
const zlib = require('zlib');
const G = require('./kit/gauges');
const rec = require('./kit/record');
const pixels = require('./preview_pixels');
const data = require('./hud_data');
const tz = require('./tz');
const probe = require('./probe');
const qrlog = require('./qrlog');

const W = 1600, H = 520, L = 12, R = 1588;          // the part between L and R shows in the full-screen layout too
const B = 'zsb', M = 'zsm', MI = 'zmi';              // fonts: bold, medium, Michroma
const C = {
    bg: '#050608', text: '#ffffff', soft: '#c9ced8', dim: '#9aa3b2', faint: '#ffffff17', glass: '#ffffff0d',
    acc: '#ff6a1f', accSoft: '#ffb08a', ok: '#3ddc84', warn: '#ffb020', panel: '#0b0d11',
};
const A = G.withAlpha;
const MODES = [['inComfort', 'COMFORT', 'comfort'], ['inSport', 'SPORT', 'sport'], ['inEco', 'ECO PRO', 'eco']];
/* ---------- the settings, in groups ---------- */
// (0.99.7) for the QR codes' head line
const ZEIGER_VERSION = (() => { try { return require('../package.json').version || ''; } catch (e) { return ''; } })();
const LAB_TAPS = 10, LAB_TAP_GAP_MS = 1500;
const GROUPS = [
    { name: 'Cluster', about: 'How the themes show on the cluster.', rows: [
        ['startAnim', 'Start animation', 'when a theme first shows, never while moving'],
        ['weather', 'Today\'s weather', 'Dark Moon and its photos · needs the internet uplink'],
        ['shiftX', 'Theme position', 'to the right of BMW\'s own cluster'],
        ['stripClear', 'Leave BMW\'s bottom strip clear', 'the theme stays as it is, cut above the strip'],
    ] },
    // 0.82.1: 0.81.0's BC button had no row here (the page lists only these), so it could not be set
    // (0.83.0) the tint of BMW's own cluster gone (the user: it made no sense on the car)
    // (0.88.1) Apex's left block too (layout "bcCycle": "apexLeft", the user)
    { name: 'BC button', about: "The BC button on the stalk changes Corsa's right ring, VFD's right window, Vintage's BC window and Apex's left block.", rows: [
        ['bcButton', 'BC button', "Corsa's right ring, VFD's right window, Vintage's BC window, Apex's left block"],
    ] },
    { name: 'Warnings', about: 'Over its limit, the value flashes red on the cluster; a tyre under its pressure turns orange. Not during the start animation.', rows: [
        ['warnOil', 'Oil temperature', 'flashes from', 'OIL', '#ffb23e'],
        ['warnCoolant', 'Coolant temperature', 'flashes from', 'H₂O', '#59c7ff'],
        ['warnBoost', 'Boost', 'Apex, Vintage · flashes from', 'BAR', '#c58cff'],
        ['warnTyre', 'Tyre pressure', 'Apex, VFD · orange under', 'TPMS', '#7ee08a'],
        ['limitOverBy', 'Speed limit', 'VFD · the limit turns red when over it by', 'LIM', '#ff6b5e'],
    ] },
    { name: 'Rev range', about: 'The rev bars\' yellow and red zones, and the shift point.', rows: [
        ['engine', 'Engine', 'petrol: scale to 8000 · diesel: scale to 6000'],
        ['redFrom', 'Red zone from', 'Auto: BMW\'s, 6500 petrol, 5000 diesel'],
        ['yellowFrom', 'Yellow zone from', 'Auto: 500 under the red'],
        ['shiftBefore', 'Shift point', 'before the red zone'],
        ['shiftFlash', 'Shift flash', 'Apex: the rev band flashes toward the shift point · Horizon: rings light up'],
        ['coldGuard', 'Cold-engine rev guard', 'both zones lower while the oil is cold'],
    ] },
    { name: 'Units and time', about: 'US units: the themes show mph, mi and °F where they can; some dials still have km/h drawn on.', rows: [
        ['units', 'Units', 'speed, temperatures, pressure'],
        ['signs', 'Road signs', 'speed limit: red ring, or the white US / Canada sign'],
        ['clock', 'Clock', '12 or 24 hours'],
        ['timeZone', 'Time zone', 'the head unit\'s clock runs on UTC'],
        ['tankLitres', 'Fuel tank', 'for the fuel level, where the engine unit doesn\'t give it'],
    ] },
    // About (0.44.0): what Zeiger is, as app.json "description" says it at install (lines: the panel's width)
    { name: 'About', about: [
        'Zeiger is in beta: custom themes for the BMW instrument cluster, from 80s LCD dashes to photo themes.',
        'A hobby project by an enthusiast, made to make every drive a little nicer and to give back to the',
        'community that keeps custom iDrive apps going. Not made by or connected with BMW. Improved all the time.',
    ], rows: [] },
    // 0.50.5 (the design review): what the people testing Zeiger use, out of the drivers' way; hidden until About is
    // tapped LAB_TAPS times in a row (again to hide it), saved as the setting "labOn"
    // 0.51.0 (the user: eight rows were cramped): two groups, the tests on the cluster and the tools that list lines here
    { name: 'Lab', lab: true, about: 'Tests on the cluster for the people who help develop Zeiger.', rows: [
        ['demo', 'Demo data', 'made-up values while the car sends none'],
        ['gearLetter', 'Leave BMW\'s gear letter open', 'keeps BMW\'s black gear box away'],
        ['lampWindow', 'BMW\'s parking brake lamp', 'top right; covered while lit, BMW blacks it out'],
        ['calib', 'Calibration', 'a grid, the map frame or the car test theme on the cluster'],
        // (0.59.0) the needles' motion, to compare in the car (shared/hud.js _move)
        ['needleMotion', 'Needle motion', 'glide, raw, or classic as in 0.58'],
        ['rpmPoll', 'Read the revs every 40 ms', 'between the car\'s own updates'],
    ] },
    { name: 'Lab tools', lab: true, about: 'What the car and Zeiger say, listed here: a photo of the lines helps.', rows: [
        ['slotWatch', 'Watch BMW\'s slots', 'every slot now, and what changed when'],
        ['probe', 'Look for cruise control', 'what the car offers apps'],
        ['logView', 'Show Zeiger\'s log', 'its last lines; send it with one tap'],
        ['driveRec', 'Record the drive', 'the car\'s values, kept in the app'],
        ['carScan', 'Look over the car', 'what the car offers apps, as files for your phone'],
    ] },
];
// Customise (Zeiger 0.34.0): the themes whose places can show other things, the setting prefix and the rows (the
// setting key's ending, label, the line under it); the layouts show a widget for its pick ("toggle": "<key>=<value>")
// (0.94.0) The colour, photo or face first, then the smaller things. An ending that starts with "=" is a whole setting
// key (Vintage's BC pages are VFD's setting). Concours' small speed numbers went (the user): always shown.
const CUSTOM = {
    // 0.50.4: Apex and Apex Sport in one theme, the style a pick
    apex: { key: 'apex', rows: [['Colour', 'Colour'], ['Style', 'Style'], ['Big', 'Big number'], ['Left', 'Left block'], ['Mid', 'Bottom middle']] },
    // 0.45.0, a beta: the photo themes' Customise starts here (the readouts' font, the M badge under the car)
    ember: { key: 'ember', beta: true, rows: [['Photo', 'Photo'], ['Font', 'Font'], ['Mid', 'Bottom middle']] },
    // 0.51.0: Dark Moon, Mist and Underpass in one theme
    dark_moon: { key: 'darkMoon', rows: [['Photo', 'Photo'], ['Font', 'Font'], ['Mid', 'Bottom middle']] },
    // (0.99.0) Horizon, redesigned, has one look: nothing to customise
    corsa: { key: 'corsa', rows: [['Photo', 'Background'], ['Tach', 'Rev counter'], ['Ring1', 'Left ring 1'], ['Ring2', 'Left ring 2']] },
    concours: { key: 'concours', rows: [['Face', 'Middle dial'], ['Left', 'Left dial']] },
    // (0.100.0) E39's day and night faces: by the sun, or held (the layouts' "nightSetting")
    e39: { key: 'e39', rows: [['Light', 'Lighting']] },
    // 0.50.4: Vintage Green and Vintage Cyan in one theme; the trip computer's page (the BC button steps it)
    vintage: { key: 'vintage', rows: [['Color', 'Colour'], ['=vfdBc', 'BC page']] },
    vfd: { key: 'vfd', rows: [['Color', 'Colour'], ['Bc', 'BC page']] },
};
const rowKey = (c, end) => (end.charAt(0) === '=' ? end.slice(1) : c.key + end);
// (0.94.0) colours shown as round swatches (the themes' own lit colour, hud_themes.js)
const SWATCH = {
    apexColour: { ice: '#eceff3', mblue: '#3f8ef0', java: '#a4e63a', twilight: '#a47cff', titan: '#e2c384' },
    vintageColor: { green: '#e8f0bf', cyan: '#4ff7e6', ice: '#c4ecff', white: '#f1f3ea' },
    vfdColor: { mint: '#b4f5cb', ice: '#c3dcff', blue: '#5fd8f5', white: '#f1f3ea', green: '#5af07e' },
};
// ... where two of them look alike on the page, the panel's ground under it (Vintage's green and white)
const SWATCH_GROUND = { vintageColor: { green: '#1f7a52', cyan: '#12706c', ice: '#1f4f86', white: '#4a4f4c' } };
// a shorter name where the panel has no room for the setting's
const SHORT = { concoursLeft: { gauges: 'Gauges' } };
// a theme whose gallery picture follows a setting: previews/<theme>-<value>.json when there is one (Vintage's colour)
const PREVIEW_BY = { vintage: 'vintageColor', vfd: 'vfdColor', apex: 'apexColour', ember: 'emberPhoto', dark_moon: 'darkMoonPhoto' };
// ... and its big card goes through them by itself: each held this long, then faded into the next (ms)
const CYCLE_HOLD = 2200, CYCLE_FADE = 600;
// Zeiger is in beta (0.45.0): a BETA mark in the header, and on a Customise that is newer still ("beta" above)
const BETA = true;
// the slot watch (Lab tools group): while it is on, the group shows only its switch, the rest is the watch
const WATCH_ROW = 64, WATCH_LH = 22;
// the gallery's groups (0.44.0), in this order; a swipe goes on into the next group at a group's end. A theme in none
// goes to MORE at the end, so a new theme shows before it is given a group. Groups with no theme don't show.
const THEME_GROUPS = [
    ['CLASSIC', ['concours', 'horizon', 'e39']],   // (0.66: Horizon's three rings, the user)   // (0.100.0: the new E39)
    ['VINTAGE', ['vintage', 'vfd']],
    ['SPORT', ['apex', 'corsa']],   // (0.73: Corsa, the user)
    ['PHOTO', ['dark_moon', 'ember']],
    ['MAP', ['mapa']],   // (0.102.0) the phone's map over the whole cluster
];
// the calibration layouts (hudLayout values), for the row in Lab
// (0.58.0) Car test: a theme of every reading Zeiger has, the new ones lit when on (hud.js _cdField), to try in the car
const CALIB = [['', 'Off'], ['grid', 'Grid'], ['mapcal', 'Map frame'], ['cardata', 'Car test']];
const CREDITS = [
    'Zeiger by vucko-adv. Every theme is drawn by vucko-adv.',
    'MGU App Kit by cauliflowermossgrape (MIT).',
    'cluster-render client by Robert Nisipeanu (MPL 2.0).',
    'Fonts: Barlow, Michroma, Inter, Inter Tight, Jost, Saira, Krona One, Liberation Sans (SIL Open Font License).',
    'Corsa\'s photo: Luca Tettamanti on Unsplash (Unsplash License). Details: NOTICE.',
];

// the author's card in About (0.31.0): the photo (hud/pictures/author_photo.json, a 128 px circle, baked by
// cluster-design/author/bake.html) and the Instagram
const AUTHOR = { handle: '@vucko.adv', link: 'instagram.com/vucko.adv' };

/* ---------- theme pictures (hud/previews/<layout>.json: big, small, hero) ---------- */
const IMG = 0x5a500000;              // our image ids ('ZP' + n), clear of the kit's own
const pics = Object.create(null);
function decode(name, size) {
    try {
        // (0.93.0) read once, not kept in the pack's cache too; the piece's form: shared/preview_pixels.js
        const p = data.get('previews/' + name + '.json', size, true);
        if (!p || !p.z) return null;
        const px = pixels.rgbaOf(p);
        return px ? { w: p.w, h: p.h, px } : null;
    } catch (e) { return null; }
}
/**
 * (0.93.0) The page's pictures: pixels are made when a picture is drawn (its `id` read) and let go again, the one not
 * drawn for longest first, past LIVE_MAX pictures or LIVE_BYTES. They were all kept for good: looking through every
 * theme's Customise added 60 MB, and passed the 64 pictures the renderer takes from an app (it draws no more then).
 * The ids are used again for the same reason: what the renderer was told to let go still counts, as 1 x 1.
 * read(): the pixels again, or null.
 */
const LIVE_MAX = 48, LIVE_BYTES = 20 * 1048576, DRAWN_MS = 1000;
const live = [], freeIds = [];
let nextImg = 1;
let gpuDrop = null;                  // the renderer's own copy let go too (Page.start)
class Picture {
    constructor(w, h, read) { this.w = w; this.h = h; this.read = read; this.at = 0; this.used = 0; }
    get id() {
        const now = Date.now();
        if (!this.at) {
            const px = this.read() || Buffer.alloc(this.w * this.h * 4);
            let bytes = live.reduce((n, p) => n + p.w * p.h * 4, px.length);
            while (live.length >= LIVE_MAX || bytes > LIVE_BYTES) {
                const old = live.reduce((a, p) => (!a || p.used < a.used ? p : a), null);
                if (!old || now - old.used < DRAWN_MS) break;          // on the page now
                bytes -= old.w * old.h * 4; old.drop();
            }
            this.at = freeIds.pop() || IMG + nextImg++;
            rec.setImage(this.at, this.w, this.h, px);
            live.push(this);
        }
        this.used = now;
        return this.at;
    }
    drop() {
        if (!this.at) return;
        rec.dropImage(this.at); if (gpuDrop) gpuDrop(this.at);
        freeIds.push(this.at); this.at = 0;
        live.splice(live.indexOf(this), 1);
    }
}
/** A theme's picture of a size, or null; its pixels just read are the first it shows */
function picture(name, size) {
    let d = decode(name, size);
    if (!d) return null;
    return new Picture(d.w, d.h, () => { const q = d || decode(name, size); d = null; return q && q.px; });
}
/** { id, w, h } of a theme's 'big' or 'small' picture, or null */
function pic(name, size) {
    const k = name + ':' + size;
    if (pics[k] !== undefined) return pics[k];
    return (pics[k] = name === 'off' ? null : picture(name, size));
}
let authorPic;
/** the author's photo as an image { id, w, h }, or null */
function authorPhoto() {
    if (authorPic !== undefined) return authorPic;
    authorPic = null;
    try {
        const p = data.json('pictures/author_photo.json');
        const px = zlib.inflateSync(Buffer.from(p.z, 'base64'));
        if (px.length === p.w * p.h * 4) { authorPic = { id: IMG + 0xfff0, w: p.w, h: p.h }; rec.setImage(authorPic.id, p.w, p.h, px); }
    } catch (e) { authorPic = null; }
    return authorPic;
}
// the big card's picture: 'hero' (1152 x 432) where there is one, else 'big'; the neighbours are sent ahead (gallery()):
// a swipe shows a picture already there, without decoding and sending 2 MB first.
// a swipe (or a tap beside the card) turns the carousel one card that way (0.50.5; a slide and fade from 0.37.0), so the finger
// sees at once that it did something; its neighbours' pictures are sent ahead PRELOAD_MS after it lands, and the one
// after next in the swipe's direction too
const SLIDE_MS = 420, PRELOAD_MS = 300;
// Customise's preview (0.41.0): hud/previews/<theme>_custom.json (cluster-design/apex/build.html "Customise previews"):
// the theme with its defaults, and for each Customise setting its rect drawn once per pick; the page lays the picks being
// tried over the base, so the theme shows as it will on the cluster before Apply sends them. Each its own image.
// a part changing on the preview: the new pick fades in over the old one, sliding PART_SLIDE px from the side it came
// from, in PART_MS (no name over it: the preview shows what it is)
const PART_MS = 240, PART_SLIDE = 26;
// which way a part changes: up and down for the left block and the big number, sideways for the bottom middle
const partAxis = (key) => (/Mid$/.test(key) ? 'x' : 'y');
let customOf = null, customPic = null;       // one theme's at a time (its pieces packed; the pixels: Picture)
function customPreview(theme) {
    if (customOf === theme) return customPic;
    let out = null;
    try {
        const j = data.json('previews/' + theme + '_custom.json', true);
        if (j && j.base && j.keys) {
            const img = (o) => new Picture(o.w, o.h, () => { try { return pixels.rgbaOf(o); } catch (e) { return null; } });
            const parts = (src) => {
                const keys = {};
                Object.keys(src).forEach((k) => {
                    const r = src[k], opts = {};
                    Object.keys(r.opts).forEach((v) => { opts[v] = img(r.opts[v]); });
                    keys[k] = { x: r.x, y: r.y, w: r.w, h: r.h, opts, dep: r.dep };
                });
                return keys;
            };
            out = { scale: j.scale, base: img(j.base), keys: parts(j.keys) };
            // other sets of the whole preview, shown while the draft's alt.key has that value: Concours at night
            // ("night": its Lighting on Night), Vintage in cyan ("alt": { key, sets: { value: { base, keys } } })
            const alt = j.alt || (j.night ? { key: j.night.key, sets: { night: j.night } } : null);
            if (alt && alt.sets) {
                out.alt = { key: alt.key, sets: {}, get: (v) => out.alt.sets[v] || null };
                Object.keys(alt.sets).forEach((v) => { const s = alt.sets[v]; if (s && s.base) out.alt.sets[v] = { base: img(s.base), keys: parts(s.keys || {}) }; });
            }
        }
    } catch (e) { out = null; }
    customOf = theme; customPic = out;
    return out;
}
const heroes = Object.create(null);
/** Every picture let go: the page is closed (made again when it opens) */
function dropAll() {
    live.slice().forEach((p) => p.drop());
    customOf = customPic = null;
}
// how long after the page is closed its pictures stay (back at once: nothing to make again)
const HIDDEN_KEEP_MS = 20000;
function hero(name) {
    if (name === 'off') return null;
    if (heroes[name] === undefined) heroes[name] = picture(name, 'hero') || picture(name, 'big');
    return heroes[name];
}

class Page {
    constructor(ctx, hud) {
        this.ctx = ctx; this.hud = hud;
        this.tab = 0;                // 0 Themes, 1 Settings
        this.mode = null;            // the drive mode whose theme the gallery edits (a MODES key), null: the car's
        this.at = null;              // the theme looked at in the gallery
        this.atFor = null;           // ... for this key (looking starts over at its theme when the key changes)
        this.group = 0;              // the open settings group
        this.loop = null;
        this.prev = {};              // the theme each setting had before BMW's own was switched on (the corner shortcut)
        this.calPrev = null;         // byMode and hudLayout from before a calibration layout was put on
    }

    start() {
        const ctx = this.ctx;
        // the kit's header in Zeiger's orange
        Object.assign(ctx.theme(), { sel: C.acc, selText: '#ffffff', accent2: C.accSoft, bg: C.bg });
        if (ctx.onTab) ctx.onTab((i) => this.openTab(i));
        // a finger swiped sideways goes through the gallery (Themes tab only)
        if (ctx.onSwipe) ctx.onSwipe((d, at) => {
            if (this.tab !== 0) return;
            // in Customise a swipe changes the part it started on, in that part's direction; else it goes through the gallery
            if (this.custom && this.draft) {
                const r = at && (this.cParts || []).filter((q) => at.x >= q.x && at.x < q.x + q.w && at.y >= q.y && at.y < q.y + q.h).sort((p, q) => p.w * p.h - q.w * q.h)[0];   // (0.72: the smallest, a part inside another)
                if (r && at.axis === r.axis) this.stepDraft(r.key, d);
                return;
            }
            if (this.goBy) this.goBy(d);
        });
        this.loop = ctx.loop('MAIN', 10, () => this.render());
        gpuDrop = (id) => { const g = ctx.display && ctx.display.gpu; if (g && g.dropImage) g.dropImage(id); };
        if (ctx.ui.onVisible) ctx.ui.onVisible((name, on) => {
            if (name !== 'MAIN') return;
            clearTimeout(this.hideT);
            if (!on) this.qrClose();
            if (!on) this.hideT = setTimeout(dropAll, HIDDEN_KEEP_MS);
            // (0.101.0) the phone's page is there only while this one is: a minute after it is left, off
            clearTimeout(this.scanT);
            if (!on) this.scanT = setTimeout(() => { if (this.get('carScan') === true) this.set('carScan', false); }, 60000);
        });
        ctx.settings.onChange(() => { this.scanSync(); this.kick(); });
        if (this.hud.carScan) this.hud.carScan.o.onChange = () => {
            const s = this.hud.carScan;
            if (!s.isOpen() && !s.error && this.get('carScan') === true) this.set('carScan', false);      // it closed by itself
            this.kick();
        };
        ctx.onLayout(() => this.kick());
        this.hud.onStatus(() => this.kick());
        this.render();
    }
    kick() { if (this.loop && this.loop.kick) this.loop.kick(); }
    openTab(i) { if (i === 0 || i === 1) { this.qrClose(); this.tab = i; this.custom = null; this.kick(); } }
    /** Customise for theme v: the picks start as they are set (the draft), and change only the preview until Apply */
    openCustom(v) {
        const c = CUSTOM[v];
        if (!c) return;
        this.custom = v; this.draft = {}; this.applied = null;
        // (0.94.0) with "change with the drive mode" on, the picks are the mode's the gallery is on (kept while it is open)
        this.cMode = this.get('byMode') === true ? this.key() : null;
        c.rows.forEach(([end]) => { const k = rowKey(c, end); this.draft[k] = this.lookOf(k, this.cMode); });
        this.cAnim = {};
        this.kick();
    }
    /** the draft's keys whose pick differs from what is set */
    draftChanges() { return Object.keys(this.draft || {}).filter((k) => this.draft[k] !== this.lookOf(k, this.cMode)); }
    /** (0.94.0) a Customise setting as it is in a drive mode (a MODES key), null: for every mode */
    lookOf(k, mode) { return mode && this.hud.isLook(k) ? this.hud.lookSetting(k, mode) : this.get(k); }
    /** (0.94.0) every pick of the draft to the theme's own (shown on the preview; Apply sends them) */
    draftDefaults() {
        Object.keys(this.draft).forEach((k) => {
            const to = this.item(k).default;
            if (to === undefined || this.draft[k] === to) return;
            this.cAnim[k] = { from: this.draft[k], d: 1, t: Date.now() }; this.draft[k] = to;
        });
        this.kick();
    }
    stepDraft(k, d) {
        const list = this.steps(k);
        if (!list.length) return;
        const i = Math.max(0, list.indexOf(this.draft[k])), from = this.draft[k];
        this.draft[k] = list[(i + d + list.length) % list.length];
        if (!this.cAnim) this.cAnim = {};
        this.cAnim[k] = { from, d, t: Date.now() };
        this.kick();
    }
    /** every pick of the draft to the cluster at once (one rebuild: hud.js _rebuildSoon) */
    applyDraft() {
        const ch = this.draftChanges();
        if (!ch.length) return;
        const own = {};
        ch.forEach((k) => { if (this.cMode && this.hud.isLook(k)) own[k] = this.draft[k]; else this.set(k, this.draft[k]); });
        if (Object.keys(own).length) this.hud.setLooks(this.cMode, own);
        this.applied = Date.now();
        [150, 400, 800, 1300, 1700].forEach((ms) => setTimeout(() => this.kick(), ms));
    }

    /* ---------- settings ---------- */
    get(k) { return this.hud.setting(k); }
    set(k, v) { if (this.ctx.settings.get(k) !== v) this.ctx.settings.set(k, v); this.kick(); }
    item(k) { return this.ctx.settings.item(k) || {}; }
    optLabel(k, v) { const o = (this.item(k).options || []).find((x) => x[0] === v); return o ? o[1] : String(v); }
    /** the values a stepper goes through */
    steps(k) {
        if (k === 'calib') return CALIB.map((c) => c[0]);
        const it = this.item(k);
        if (it.steps) return it.steps;
        if (it.options) return it.options.map((o) => o[0]);
        return [];
    }
    step(k, d) {
        const list = this.steps(k), v = this.get(k);
        if (!list.length) return;
        let i = list.indexOf(v);
        if (i < 0) i = list.reduce((b, x, j) => (Math.abs(x - v) < Math.abs(list[b] - v) ? j : b), 0);
        // a list of choices goes round (past the last, the first again); a range of numbers stops at its ends
        const round = k === 'calib' || (!this.item(k).steps && !!this.item(k).options);
        const j = round ? (i + d + list.length) % list.length : Math.max(0, Math.min(list.length - 1, i + d));
        if (k === 'calib') this.calib(list[j]); else this.set(k, list[j]);
    }
    /** the calibration layout on the cluster now: '' (none), 'grid' or 'mapcal' */
    calibNow() { const v = this.get('hudLayout'); return this.get('byMode') !== true && CALIB.some((c) => c[0] && c[0] === v) ? v : ''; }
    calib(v) {
        if (v) {
            if (!this.calibNow()) this.calPrev = { byMode: this.get('byMode') === true, hudLayout: this.get('hudLayout') };
            this.set('byMode', false); this.set('hudLayout', v);
        } else if (this.calibNow()) {
            const p = this.calPrev || { byMode: false, hudLayout: this.looks()[0] };
            this.set('hudLayout', p.hudLayout && !CALIB.some((c) => c[0] === p.hudLayout) ? p.hudLayout : this.looks()[0]);
            this.set('byMode', p.byMode);
            this.calPrev = null;
        }
    }
    us() { return this.get('units') === 'us'; }
    valueText(k, pick) {
        if (k === 'calib') { const n = this.calibNow(); return CALIB.find((c) => c[0] === n)[1]; }
        const v = pick !== undefined ? pick : this.get(k), it = this.item(k);
        if (k === 'units') return v === 'us' ? 'mph · °F' : 'km/h · °C';
        if (k === 'warnOil' || k === 'warnCoolant') return v ? (this.us() ? Math.round(v * 9 / 5 + 32) + ' °F' : v + ' °C') : 'Off';
        if (k === 'warnBoost' || k === 'warnTyre') return v ? (this.us() ? Math.round(v * 14.5) + ' psi' : v.toFixed(1) + ' bar') : 'Off';
        if (k === 'shiftX') return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + ' px';
        if (k === 'engine') return v === 'diesel' ? 'Diesel' : 'Petrol';
        if (k === 'redFrom') return v > 0 ? num(v) + ' rpm' : 'Auto · ' + num(this.hud.setting('redline'));
        if (k === 'yellowFrom') return v > 0 ? num(v) + ' rpm' : 'Auto · ' + num(this.hud.setting('yellowLine'));
        if (k === 'shiftBefore') return v ? num(v) + ' rpm' : 'At the redline';
        if (k === 'tankLitres') return v + ' L';
        if (k === 'timeZone') return tz.name(v);
        if (it.type === 'bool') return v ? 'On' : 'Off';
        return this.optLabel(k, v);
    }
    summary(g) {
        const on = (k) => this.get(k) === true;
        if (g.name === 'Cluster') return 'start animation ' + (on('startAnim') ? 'on' : 'off') + ' · position ' + this.valueText('shiftX') + ' · strip ' + (on('stripClear') ? 'clear' : 'covered');
        if (g.name === 'BC button') return 'BC button ' + (this.get('bcButton') === false ? 'off' : 'on');
        if (g.name === 'Warnings') {
            const s = [['warnOil', 'oil'], ['warnCoolant', 'coolant'], ['warnBoost', 'boost'], ['warnTyre', 'tyres']].filter((x) => this.get(x[0])).map((x) => x[1] + ' ' + this.valueText(x[0]));
            if (this.get('limitOverBy') >= 0) s.push('limit +' + this.valueText('limitOverBy'));
            return s.length ? s.join(' · ') : 'all off';
        }
        if (g.name === 'Rev range') return this.valueText('engine') + ' · yellow ' + num(this.hud.setting('yellowLine')) + ' · red ' + num(this.hud.setting('redline'));
        if (g.name === 'Units and time') return (this.us() ? 'mph' : 'km/h') + ' · ' + this.valueText('clock') + ' · ' + this.valueText('timeZone');
        if (g.name === 'Lab') return 'demo data ' + this.valueText('demo').replace(/ \(.*\)$/, '').toLowerCase() + (this.calibNow() ? ' · calibrating' : '') + (on('gearLetter') ? '' : ' · gear letter covered');
        if (g.name === 'Lab tools') { const t = [['slotWatch', 'slot watch'], ['probe', 'probe'], ['logView', 'log'], ['carScan', 'look over the car']].filter((x) => on(x[0])).map((x) => x[1]); return t.length ? t.join(' · ') + ' on' : 'all off'; }
        return 'version ' + ((this.ctx.spec && this.ctx.spec.version) || '?') + ' · credits';
    }

    /* ---------- themes ---------- */
    /** the gallery's themes (BMW's own is the corner shortcut, not a card) */
    looks() { return this.groups().reduce((a, g) => a.concat(g.list), []); }
    /** the gallery's groups with their themes (THEME_GROUPS; MORE: themes in none), those with none left out */
    groups() {
        const all = (this.item('inSport').options || []).map((o) => o[0]).filter((v) => v !== 'off');
        const gs = THEME_GROUPS.map(([name, vs]) => ({ name, list: vs.filter((v) => all.indexOf(v) >= 0) }));
        gs.push({ name: 'MORE', list: all.filter((v) => !THEME_GROUPS.some((g) => g[1].indexOf(v) >= 0)) });
        return gs.filter((g) => g.list.length);
    }
    name(v) { return v === 'off' ? 'BMW\'s own' : this.optLabel('hudLayout', v); }
    shown() { return this.hud.activeName || this.hud._layoutName() || 'off'; }
    carMode() { const m = MODES.find((x) => x[2] === this.hud.driveMode); return m ? m[0] : null; }
    /** the setting the gallery's "Use" sets: a drive mode's own while the theme changes with it, else hudLayout */
    key() { return this.get('byMode') === true ? this.mode || this.carMode() || 'inComfort' : 'hudLayout'; }
    /** (0.94.0) the drive mode the gallery edits, null while one theme is for all */
    modeKey() { const k = this.key(); return k === 'hudLayout' ? null : k; }
    /** the corner shortcut: BMW's own cluster on (the theme remembered), or the theme from before it back */
    bmw() {
        const k = this.key(), cur = this.get(k);
        if (cur === 'off') this.use(this.prev[k] && this.prev[k] !== 'off' ? this.prev[k] : this.at || this.looks()[0]);
        else { this.prev[k] = cur; this.use('off'); }
    }
    /** a tap on the big card: that theme on the cluster, and the card lights up a moment (pickedAt) */
    pick() {
        const v = this.at;
        if (v !== this.get(this.key())) this.use(v);
        this.picked = { v, t: Date.now() };
        [120, 240, 360, 480, 600, 900, 1300, 1700].forEach((ms) => setTimeout(() => this.kick(), ms));
    }
    use(v) {
        this.set(this.key(), v);
    }

    /* ---------- drawing ---------- */
    render() {
        const cv = this.ctx.canvas(W, H), bottom = G.pageBottom(cv);
        cv.clear(C.bg);
        cv.gradientRect(0, 0, W, bottom + 8, [[0, '#0b0e13'], [0.6, C.bg], [1, C.bg]]);
        const on = this.hud.activeName && this.hud.activeName !== 'off', demo = this.hud.car && this.hud.car.data().demo;
        G.frame(cv, this.ctx.theme(), ['Themes', 'Settings'], this.tab, [
            BETA ? { text: 'BETA', color: C.accSoft } : null,
            demo ? { text: 'DEMO DATA', color: C.warn } : null,
            { text: on ? 'CLUSTER ON' : 'CLUSTER OFF', color: on ? C.ok : C.dim },
        ]);
        // (0.99.7) the log as QR codes takes the whole page below the header
        if (this.qr) { this.qrPage(cv, bottom); return this.ctx.ui.image('MAIN_GFX', cv); }
        // the header drawn on the page itself (not the kit's full-screen one): its tabs take taps here
        if (!cv.chrome && cv.tabRects) cv.tabRects.forEach((r) => cv.target(r.x, r.y, r.w, r.h, () => this.openTab(r.i), 'tab:' + r.i, 0));
        if (this.ctx.display) this.ctx.display.swipeV = !!(this.tab === 0 && this.custom && this.draft);
        if (this.tab === 0 && this.custom && CUSTOM[this.custom]) this.customise(cv, bottom);
        else if (this.tab === 0) this.gallery(cv, bottom); else this.settings(cv, bottom);
        return this.ctx.ui.image('MAIN_GFX', cv);
    }

    gallery(cv, bottom) {
        const looks = this.looks(), key = this.key(), cur = this.get(key), shown = this.shown();
        if (this.atFor !== key || looks.indexOf(this.at) < 0) {
            const back = this.prev[key];
            this.at = looks.indexOf(cur) >= 0 ? cur : looks.indexOf(back) >= 0 ? back : looks[0]; this.atFor = key;
        }
        const i = looks.indexOf(this.at), go = (d) => () => {
            this.at = looks[(i + d + looks.length) % looks.length];
            this.slide = { d, to: this.at, t: Date.now() };
            this.kick();
        };
        this.goBy = (d) => go(d)();
        // landed on a theme: its neighbours' big pictures sent ahead a moment later (drawn off the page, 1 px)
        if (this.atWas !== this.at) { this.atWas = this.at; this.atSince = Date.now(); setTimeout(() => this.kick(), PRELOAD_MS + 50); }
        // the big card and its neighbours
        const ch = Math.min(440, bottom - 48 - 128), cw = Math.round(ch * 8 / 3), cy = 48;   // (0.50.5: 104 before the taller chips)
        let cx = (W - cw) / 2;
        const sh = Math.round(ch * 0.8), sw = Math.round(sh * 8 / 3), sy = cy + (ch - sh) / 2;
        const side = (v, x, d) => {
            cv.clip(L, sy, R - L, sh);
            this.picture(cv, v, 'big', x, sy, sw, sh);
            cv.roundRect(x, sy, sw, sh, 18, A(C.bg, 0.62));
            cv.noclip();
        };
        // the slide (0.50.5, the user: a nicer swipe): a carousel. Every card moves from its slot to the next one, the
        // slots being the big card in the middle and the smaller, dimmed ones beside it (and one more out past each
        // edge): the new card grows and brightens into the middle, the old one shrinks and dims to the side, the card
        // after it comes in from the edge and the one before goes out; the big card's name and buttons fade in last
        const sp = this.slide && this.slide.to === this.at ? (Date.now() - this.slide.t) / SLIDE_MS : 1;
        const sliding = sp < 1, ek = sliding ? 1 - Math.pow(1 - Math.max(0, sp), 4) : 1;    // ease out (quart)
        const slot = (o) => (o === 0 ? { x: cx, y: cy, w: cw, h: ch, dim: 0, r: 22 }
            : { x: o < 0 ? cx - (24 + sw) * -o : cx + cw + 24 + (sw + 24) * (o - 1), y: sy, w: sw, h: sh, dim: 0.62, r: 18 });
        if (sliding) {
            const d = this.slide.d, lerp = (a, b) => a + (b - a) * ek;
            cv.clip(L, cy - 4, R - L, ch + 8);
            // far ones first, the middle one last (on top)
            [-2, 2, -1, 1, 0].forEach((o) => {
                const from = o + d;
                if (Math.abs(o) > 1 && Math.abs(from) > 1) return;
                const a = slot(Math.max(-2, Math.min(2, from))), b = slot(o);
                const x = lerp(a.x, b.x), y = lerp(a.y, b.y), w = lerp(a.w, b.w), h = lerp(a.h, b.h), dim = lerp(a.dim, b.dim);
                const v = looks[((i + o) % looks.length + looks.length) % looks.length];
                this.picture(cv, v, o === 0 || from === 0 ? 'hero' : 'big', Math.round(x), Math.round(y), Math.round(w), Math.round(h), Math.round(lerp(a.r, b.r)));
                if (dim > 0.01) cv.roundRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h), Math.round(lerp(a.r, b.r)), A(C.bg, dim));
            });
            cv.noclip();
            setTimeout(() => this.kick(), 16);
        } else {
            side(looks[(i - 1 + looks.length) % looks.length], cx - 24 - sw, -1);
            side(looks[(i + 1) % looks.length], cx + cw + 24, 1);
        }
        if (Date.now() - this.atSince >= PRELOAD_MS) {
            const ahead = this.slide && this.slide.to === this.at ? [looks[(i + 2 * this.slide.d + 2 * looks.length) % looks.length]] : [];
            [looks[(i - 1 + looks.length) % looks.length], looks[(i + 1) % looks.length]].concat(ahead).forEach((v) => { const h = hero(v); if (h) cv.image(h.id, -8, -8, 1, 1); });
        }
        // the big card's picture (drawn by the carousel while it slides); its name and buttons fade in over the slide's end
        const cx0 = cx, fade = sliding ? Math.max(0, Math.min(1, (sp - 0.55) / 0.45)) : 1;
        if (!sliding) {
            if (PREVIEW_BY[this.at]) this.cycle(cv, this.at, cx, cy, cw, ch);
            else this.picture(cv, this.at, 'hero', cx, cy, cw, ch);
        }
        if (fade < 1 && cv.alpha) cv.alpha(fade);
        // dark enough at the bottom that the picture's own bottom readouts don't show through the theme's name
        cv.gradientRect(cx, cy + ch - 180, cw, 180, [[0, A('#000000', 0)], [0.35, A('#000000', 0.82)], [0.6, A('#000000', 0.95)], [1, A('#000000', 0.97)]]);
        cv.strokeRoundRect(cx, cy, cw, ch, 22, 1, A('#ffffff', 0.12));
        // the name only (0.50.4: the line under it went, the user: the picture says it)
        // (0.50.4, the user: the name on the right, Customise on the left, nearer the driver)
        cv.text(this.name(this.at), cx + cw - 30, cy + ch - 32, 46, C.text, { font: B, align: 'right', literal: true });
        if (this.at === shown) pill(cv, cx + cw - 22, cy + 20, 'ON THE CLUSTER', C.ok);
        // just picked (a tap on the card): the card lights up in the accent, then a frame stays a little longer
        const pk = this.picked && this.picked.v === this.at ? Date.now() - this.picked.t : Infinity;
        if (pk < 1600) {
            if (pk < 500) cv.roundRect(cx, cy, cw, ch, 22, A(C.acc, 0.28 * (1 - pk / 500)));
            const fa = pk < 1100 ? 1 : (1600 - pk) / 500;
            cv.strokeRoundRect(cx - 3, cy - 3, cw + 6, ch + 6, 25, 4, A(C.acc, fa));
            const s = 'ON THE CLUSTER', sw = cv.textWidth(s, 26, { font: B, spacing: 2, literal: true }) + 64;
            cv.roundRect(cx + (cw - sw) / 2, cy + ch / 2 - 34, sw, 68, 34, A('#000000', 0.72 * fa));
            cv.text(s, cx + cw / 2, cy + ch / 2 + 10, 26, A(C.acc, fa), { font: B, spacing: 2, align: 'center', literal: true });
        }
        // 0.50.4 (the user): the card itself is the button that puts the theme on (a tap anywhere on it, pick()); next to
        // the name a quiet line says so, or that it is in use; bottom right, Customise for a theme that has it
        const mode = MODES.find((m) => m[0] === key), what = mode ? ' for ' + mode[1] : '';
        const nw = cv.textWidth(this.name(this.at), 46, { font: B, literal: true });
        const inUse = this.at === cur, hint = inUse ? 'In use' + what : 'Tap to use' + what;
        cv.text(hint, cx + cw - 30 - nw - 22, cy + ch - 35, 19, inUse ? A(C.ok, 0.85) : A('#ffffff', 0.5), { font: M, align: 'right', literal: true });
        if (CUSTOM[this.at]) {
            const s = CUSTOM[this.at].beta ? 'Customise · beta' : 'Customise', bw = cv.textWidth(s, 23, { font: B, literal: true }) + 60;
            const bx = cx + 24, by = cy + ch - 76;
            cv.roundRect(bx, by, bw, 52, 26, C.acc);
            cv.text(s, bx + bw / 2, by + 34, 23, '#ffffff', { font: B, align: 'center', literal: true });
            cv.target(bx, by, bw, 52, () => this.openCustom(this.at), 'customise', 26);
        }
        if (fade < 1 && cv.alpha) cv.alpha(1);
        cx = cx0;
        // plain arrows at the screen's edges; the taps are the whole left and right half (added last: the buttons win)
        arrow(cv, L + 26, cy + ch / 2, -1); arrow(cv, R - 26, cy + ch / 2, 1);
        // the groups: a chip each with its name and a dot per theme; the one looked at lit. A tap goes to the group (the
        // theme last looked at in it, else the one in use there, else its first)
        // (0.50.5: 46 px tall and 18 px under the card, a finger's room; they were 34 and 8)
        const gy = cy + ch + 18, gh = 46, gs = this.groups();
        if (!this.groupAt) this.groupAt = {};
        const chips = gs.map((g) => {
            const here = g.list.indexOf(this.at) >= 0;
            if (here) this.groupAt[g.name] = this.at;
            const tw = cv.textWidth(g.name, 18, { font: B, spacing: 2, literal: true });
            const dots = g.list.reduce((a, v) => a + (v === this.at ? 22 : 7) + 6, -6);
            return { g, here, tw, w: 26 + tw + 16 + dots + 24 };
        });
        let gx = (W - chips.reduce((a, c) => a + c.w + 12, -12)) / 2;
        chips.forEach((c) => {
            cv.roundRect(gx, gy, c.w, gh, gh / 2, c.here ? A('#ffffff', 0.10) : A('#ffffff', 0.04));
            if (c.here) cv.strokeRoundRect(gx, gy, c.w, gh, gh / 2, 1, A(C.acc, 0.55));
            cv.text(c.g.name, gx + 26, gy + 30, 18, c.here ? C.text : C.dim, { font: B, spacing: 2, literal: true });
            let dx = gx + 26 + c.tw + 16;
            c.g.list.forEach((v) => {
                const w = v === this.at ? 22 : 7;
                cv.roundRect(dx, gy + gh / 2 - 3.5, w, 7, 3.5, v === this.at ? C.acc : A('#ffffff', c.here ? 0.30 : 0.18));
                dx += w + 6;
            });
            const to = () => {
                if (c.here) return;
                const l = c.g.list, last = this.groupAt[c.g.name];
                const v = l.indexOf(last) >= 0 ? last : l.indexOf(cur) >= 0 ? cur : l[0];
                const d = looks.indexOf(v) > i ? 1 : -1;
                this.at = v; this.slide = { d, to: v, t: Date.now() }; this.kick();
            };
            cv.target(gx, gy - 4, c.w, gh + 8, to, 'group:' + c.g.name, gh / 2, true);
            gx += c.w + 12;
        });
        // the drive modes
        const y = bottom - 58, h = 54, byMode = this.get('byMode') === true;
        let x = 24;
        const tw = 236;
        glass(cv, x, y, tw, h, false);
        cv.text('Change with', x + 18, y + 23, 16, C.dim, { font: M, literal: true });
        cv.text('the drive mode', x + 18, y + 44, 20, C.text, { font: B, literal: true });
        toggle(cv, x + tw - 72, y + 13, byMode);
        cv.target(x, y, tw, h, () => { this.set('byMode', !byMode); this.mode = null; }, 'byMode', 14);
        x += tw + 14;
        const cell = (k, label, now, sel, w) => {
            glass(cv, x, y, w, h, sel);
            this.picture(cv, this.get(k), 'small', x + 8, y + 8, 100, 38, 6, undefined, k);
            cv.text(label + (now ? ' · NOW' : ''), x + 122, y + 22, 14, sel ? C.acc : C.dim, { font: B, spacing: 2, literal: true });
            cv.text(this.name(this.get(k)), x + 122, y + 45, 21, C.text, { font: B, literal: true });
            const at = x;
            cv.target(at, y, w, h, () => { this.mode = k === 'hudLayout' ? null : k; this.at = this.get(k); this.atFor = this.key(); this.kick(); }, 'mode:' + k, 14);
            x += w + 12;
        };
        if (byMode) MODES.forEach((m) => cell(m[0], m[1], m[0] === this.carMode(), m[0] === key, 300));
        else cell('hudLayout', 'EVERY DRIVE MODE', false, true, 360);
        // the corner shortcut: BMW's own cluster
        const bw = 264, bx = R - 12 - bw, own = cur === 'off';
        glass(cv, bx, y, bw, h, own);
        cv.text(byMode ? 'For ' + (mode ? mode[1] : '') : 'Quick switch', bx + 18, y + 23, 16, own ? C.accSoft : C.dim, { font: M, literal: true });
        cv.text("BMW's own cluster", bx + 18, y + 44, 20, C.text, { font: B, literal: true });
        toggle(cv, bx + bw - 72, y + 13, own);
        cv.target(bx, y, bw, h, () => this.bmw(), 'bmw', 14);
        // a tap on the big card puts it on the cluster; beside it, left goes back and right goes on (no press flash:
        // since 0.30.0, the orange half page read as a choice)
        cv.target(cx, cy, cw, ch, () => this.pick(), 'card', 22, true);
        cv.target(L, cy, cx - L, ch + 40, go(-1), 'prev', 0, true);
        cv.target(cx + cw, cy, R - cx - cw, ch + 40, go(1), 'next', 0, true);
    }

    /** the settings groups shown: Lab only once unlocked */
    groupsShown() { return GROUPS.filter((g) => !g.lab || this.ctx.settings.get('labOn') === true); }
    /** a tap on About's group: LAB_TAPS in a row (each within LAB_TAP_GAP_MS of the last) show or hide Lab */
    aboutTap() {
        const now = Date.now();
        this.labTaps = this.labTaps && now - this.labTapAt < LAB_TAP_GAP_MS ? this.labTaps + 1 : 1;
        this.labTapAt = now;
        if (this.labTaps >= LAB_TAPS) {
            this.labTaps = 0;
            const on = this.ctx.settings.get('labOn') !== true;
            this.ctx.settings.set('labOn', on);
            this.labMsg = { on, t: now };
            [1600, 2700].forEach((ms) => setTimeout(() => this.kick(), ms));
        }
    }

    settings(cv, bottom) {
        // the groups
        const GS = this.groupsShown();
        if (this.group >= GS.length) this.group = GS.length - 1;
        const gx = 24, gw = 476, gy = 48, gap = 8, gh = Math.min(72, Math.floor((bottom - 6 - gy - gap * (GS.length - 1)) / GS.length));
        GS.forEach((g, i) => {
            const y = gy + i * (gh + gap), sel = i === this.group;
            glass(cv, gx, y, gw, gh, sel);
            cv.text(g.name, gx + 22, y + gh / 2 - 2, 25, C.text, { font: B, literal: true });
            cv.text(fit(cv, this.summary(g), 17, gw - 44, M), gx + 22, y + gh / 2 + 22, 17, sel ? C.accSoft : C.dim, { font: M, literal: true });
            cv.target(gx, y, gw, gh, () => { this.group = i; if (g.name === 'About') this.aboutTap(); this.kick(); }, 'group:' + i, 14);
        });
        // the open group
        const g = GS[this.group], px = 524, pw = R - 12 - px, py = gy, ph = bottom - 6 - py;
        cv.roundRect(px, py, pw, ph, 20, A(C.panel, 0.92));
        cv.strokeRoundRect(px, py, pw, ph, 20, 1, C.faint);
        cv.text(g.name, px + 32, py + 52, 38, C.text, { font: B, literal: true });
        // the tenth tap on About: a moment's word that Lab is shown (or hidden again)
        if (this.labMsg && Date.now() - this.labMsg.t < 2500) pill(cv, px + pw - 32, py + 24, this.labMsg.on ? 'LAB ON' : 'LAB OFF', this.labMsg.on ? C.ok : C.dim);
        let y = py + 70;
        if (g.about) {
            const lines = [].concat(g.about);
            lines.forEach((l, j) => cv.text(l, px + 32, py + 86 + j * 24, 19, C.dim, { font: M, literal: true }));
            y = py + 104 + (lines.length - 1) * 24;
        }
        // (0.50.5: the slot watch and the probe are in Lab; About keeps the credits)
        const credits = g.name === 'About', lab = g.name === 'Lab tools', watch = lab && this.get('slotWatch') === true, probe = lab && !watch && this.get('probe') === true;
        const logv = lab && !watch && !probe && this.get('logView') === true;
        const scan = lab && !watch && !probe && !logv && this.get('carScan') === true;
        // (0.50.13) while the slot watch, the probe or the log is on, only its own row shows: its lines get the panel
        const only = watch ? 'slotWatch' : probe ? 'probe' : logv ? 'logView' : scan ? 'carScan' : null;
        const rows = only ? g.rows.filter((r) => r[0] === only) : g.rows;
        const room = py + ph - 10 - y - (credits ? Math.max(CREDITS.length * 26 + 24, 196) : 0);
        // the slot watch and the probe (0.46.0) give their lines the room: their rows as low as they go
        const rh = only ? WATCH_ROW : Math.min(84, Math.floor(room / Math.max(1, rows.length)));
        rows.forEach((row, j) => this.row(cv, px + 32, y + j * rh, pw - 64, rh, row));
        if (watch) {
            const wy = y + rh + 18;
            this.watchLines(cv, px + 32, wy, pw - 64, Math.max(3, Math.floor((py + ph - 14 - wy - 18) / WATCH_LH)));
        } else if (probe) this.probeLines(cv, px + 32, y + rows.length * rh + 18, pw - 64, py + ph - 14);
        else if (logv) this.logLines(cv, px + 32, y + rows.length * rh + 18, pw - 64, py + ph - 14);
        else if (scan) { this.wrapCv = cv; this.scanLines(cv, px + 32, y + rows.length * rh + 18, pw - 64, py + ph - 14); }
        if (lab && !probe) { this.probeR = undefined; this.probeStop(); }
        if (credits) {
            const cy = y + g.rows.length * rh + 18;
            cv.fillRect(px + 32, cy - 8, pw - 64, 1, C.faint);
            CREDITS.forEach((s, j) => cv.text(s, px + 32, cy + 22 + j * 26, 18, j ? C.dim : C.soft, { font: M, literal: true }));
            // the author's card on the right: the photo in a ring, the Instagram under it
            const cw = 280, cx = px + pw - 32 - cw / 2, ph0 = 104, ay = cy + 6, ap = authorPhoto();
            cv.circle(cx, ay + ph0 / 2, ph0 / 2 + 3, C.acc);
            if (ap) cv.image(ap.id, cx - ph0 / 2, ay, ph0, ph0);
            else cv.circle(cx, ay + ph0 / 2, ph0 / 2, C.glass);
            cv.text(AUTHOR.handle, cx, ay + ph0 + 32, 23, C.text, { font: B, align: 'center', literal: true });
            cv.text(AUTHOR.link, cx, ay + ph0 + 56, 17, C.accSoft, { font: M, align: 'center', literal: true });
        }
    }

    /**
     * The probe (0.46.0, a test, probe.js): the car's SOME/IP catalog searched for the cruise control and the speed
     * limit, its lines in place of the credits; a tap on them shows the next page. Read once each time it is switched on.
     * 0.48.0: then what was found is read live (probe.live) while it is on, its values first; switched off, it stops.
     */
    probeLines(cv, x, y, w, bottom) {
        const F = { font: M, literal: true }, LH = 22;
        if (this.probeR === undefined) {
            this.probeR = null; this.probePage = 0;
            probe.run(this.ctx.log, this.ctx.dataDir, (r) => {
                this.probeR = r;
                if (!r.error && this.get('probe') === true && !this.probeL) {
                    let last = 0;
                    const kick = () => { const now = Date.now(); if (now - last > 500) { last = now; this.kick(); } };
                    this.probeL = probe.live(this.ctx.signals, r.db, this.ctx.log, kick);
                    // the "s ago" and the connection state, while nothing new comes
                    this.probeTimer = setInterval(() => this.kick(), 2000);
                }
                this.kick();
            });
        }
        cv.fillRect(x, y - 8, w, 1, C.faint);
        // two columns side by side, the first line (how many) across both; the live values before the catalog's list
        const found = probe.lines(this.probeR);
        const all = [found[0]].concat(probe.liveLines(this.probeL, this.probeR && this.probeR.db), found.slice(1));
        const rows = Math.max(3, Math.floor((bottom - y - 12) / LH) - 1);
        cv.text(fit(cv, (this.probeR && this.probeR.hunt && (this.probePage || 0) === 0 ? this.probeR.hunt[0] : all[0]), 17, w, M), x, y + 18, 17, C.soft, F);
        const rest = all.slice(1), cw = Math.floor((w - 24) / 2), per = (rows - 1) * 2;
        // (0.88.3) the hunt's one page first, across the whole width (probe.hunt); the lists as before after it
        const hunt = this.probeR && this.probeR.hunt, h = hunt ? 1 : 0;
        const pages = Math.max(1, Math.ceil(rest.length / per)) + h, page = (this.probePage || 0) % pages;
        if (h && page === 0) {
            hunt.slice(1, rows + 1).forEach((l, i) => {
                const sub = /^ {2}/.test(l);
                cv.text(fit(cv, l.trim(), 16, w - (sub ? 20 : 0), M), x + (sub ? 20 : 0), y + 18 + (i + 1) * LH, 16, sub ? C.text : C.accSoft, F);
            });
        } else rest.slice((page - h) * per, (page - h) * per + per).forEach((l, i) => {
            const sub = /^ {4}/.test(l), cx = x + (i < rows - 1 ? 0 : cw + 24), cy = y + 18 + ((i % (rows - 1)) + 1) * LH;
            cv.text(fit(cv, l.trim(), sub ? 16 : 17, cw - (sub ? 20 : 0), M), cx + (sub ? 20 : 0), cy, sub ? 16 : 17, sub ? C.text : C.accSoft, F);
        });
        if (pages > 1) cv.text('page ' + (page + 1) + ' of ' + pages + ' · tap for the next', x + w, y + 18 + rows * LH, 15, C.dim, Object.assign({ align: 'right' }, F));
        cv.target(x, y - 8, w, bottom - y + 8, () => { this.probePage = (page + 1) % pages; this.kick(); }, 'probe', 0, true);
    }

    /**
     * The log on the page (0.50.13, Lab "Show Zeiger's log"): the last lines of data/zeiger.log, newest first, the
     * time shortened to hh:mm:ss, the warnings and errors in the accent colour; a tap shows the next (older) page. Read
     * again every 2 s while it shows, the last 96 KiB only.
     */
    logLines(cv, x, y, w, bottom) {
        const F = { font: M, literal: true }, LH = 22, now = Date.now();
        if (!this.logRead || now - this.logRead.at > 2000) {
            let lines = [];
            try {
                const f = require('path').join(this.ctx.dataDir, 'zeiger.log'), fs = require('fs'), st = fs.statSync(f), n = Math.min(st.size, 96 * 1024);
                const fd = fs.openSync(f, 'r'), buf = Buffer.alloc(n);
                try { fs.readSync(fd, buf, 0, n, st.size - n); } finally { fs.closeSync(fd); }
                lines = buf.toString('utf8').split('\n').filter((l) => l.trim()).slice(n < st.size ? 1 : 0);
                // (0.91.2) a log that just rotated: the older file's end too, so the lines before it stay
                if (n < 96 * 1024) {
                    try {
                        const f1 = f + '.1', s1 = fs.statSync(f1), k = Math.min(s1.size, 96 * 1024 - n), fd1 = fs.openSync(f1, 'r'), b1 = Buffer.alloc(k);
                        try { fs.readSync(fd1, b1, 0, k, s1.size - k); } finally { fs.closeSync(fd1); }
                        lines = b1.toString('utf8').split('\n').filter((l) => l.trim()).slice(k < s1.size ? 1 : 0).concat(lines);
                    } catch (e) { /* no older file */ }
                }
                lines.reverse();
            } catch (e) { lines = ['(no log yet: ' + (e && e.code || e) + ')']; }
            this.logRead = { at: now, lines };
            clearTimeout(this.logT); this.logT = setTimeout(() => this.kick(), 2100);
        }
        cv.fillRect(x, y - 8, w, 1, C.faint);
        // (0.99.7) the same lines, and the drive recorded, as QR codes; their taps go over the lines' own, added after it
        let hasDrive = false;
        try { hasDrive = require('fs').existsSync(require('path').join(this.ctx.dataDir, 'drive.csv')); } catch (e) { /* none */ }
        const top0 = y, qy = y + 2, sl = this.hud && this.hud.sendLog;
        // (0.103.5) over the car's internet (sendlog.js); the code says where it went
        if (sl) {
            const st = sl.state, t = st === 'sending' ? 'Sending ' + sl.part + ' / ' + (sl.parts || '...') : st === 'sent' ? 'Sent · send again' : 'Send the log';
            cv.roundRect(x, qy, 250, 44, 22, C.acc);
            cv.text(t, x + 125, qy + 29, 20, C.bg, { font: B, align: 'center', literal: true });
            cv.target(x, qy, 250, 44, () => { if (this.hud.driveRec) this.hud.driveRec.flush(true); sl.send(() => this.kick()); this.kick(); }, 'sendlog', 22);
            cv.text('Code  ' + sl.code, x + 270, qy + 22, 24, C.text, { font: B, literal: true });
            cv.text(fit(cv, st === 'failed' ? (sl.why === 'no internet' ? 'No internet: turn on the phone\'s hotspot' : 'Not sent: ' + sl.why) : st === 'sent' ? 'Tell this code to whoever reads it' : 'Encrypted, over the internet, kept 12 h', 15, 400, M), x + 270, qy + 42, 15, st === 'failed' ? C.warn : st === 'sent' ? C.ok : C.dim, F);
        }
        const qx = sl ? x + 690 : x, bw = sl ? 144 : 224, qb = [[sl ? 'Log as QR' : 'Log as QR codes', 'L']].concat(hasDrive ? [[sl ? 'Drive as QR' : 'Drive as QR codes', 'D']] : []);
        qb.forEach(([t, kind], i) => {
            const bx = qx + i * (bw + 10);
            cv.roundRect(bx, qy, bw, 44, 22, A('#ffffff', 0.1));
            cv.text(t, bx + bw / 2, qy + 29, 19, C.text, { font: B, align: 'center', literal: true });
            cv.target(bx, qy, bw, 44, () => this.qrOpen(kind), 'qr:' + kind, 22);
        });
        y = top0 + 56;
        // (0.90.10) the cluster's drops to BMW's own since Zeiger started: how many, the last one's time and theme
        const dr = this.hud && this.hud.drops;
        if (dr && dr.n) {
            const off = typeof this.hud.utcOffset === 'function' ? this.hud.utcOffset() : null, d = new Date(dr.at + (typeof off === 'number' ? off * 60000 : 0)), p2 = (n) => (n < 10 ? '0' : '') + n;
            const hms = (typeof off === 'number' ? [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()] : [d.getHours(), d.getMinutes(), d.getSeconds()]).map(p2).join(':');
            cv.text(fit(cv, 'Cluster dropped ' + dr.n + 'x since start, last at ' + hms + ' on ' + dr.layout + (dr.lastChange !== null ? ', ' + dr.lastChange + ' s after a theme change' : ''), 16, w, M), x, y + 16, 16, C.accSoft, F);
            y += LH;
        }
        // (0.91.2) how Zeiger's run before this one ended (a crash's reason, or no last word: stopped from outside)
        const lr = this.ctx.lastRun;
        if (lr) {
            const off = this.hud && typeof this.hud.utcOffset === 'function' ? this.hud.utcOffset() : null, d = new Date(Date.parse(lr.at) + (typeof off === 'number' ? off * 60000 : 0)), p2 = (n) => (n < 10 ? '0' : '') + n;
            const hms = isNaN(d.getTime()) ? lr.at : (typeof off === 'number' ? [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()] : [d.getHours(), d.getMinutes(), d.getSeconds()]).map(p2).join(':');
            cv.text(fit(cv, 'Last run ended at ' + hms + ': ' + lr.how, 16, w, M), x, y + 16, 16, C.accSoft, F);
            y += LH;
        }
        const rows = Math.max(3, Math.floor((bottom - y - 14) / LH)), all = this.logRead.lines;
        const pages = Math.max(1, Math.ceil(all.length / rows)), page = (this.logPage || 0) % pages;
        all.slice(page * rows, page * rows + rows).forEach((l, i) => {
            // (0.90.10, the user: an hour behind) the line's UTC time as the clock shows it (its time zone)
            const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z) (\S+) (.*)$/.exec(l), bad = m && /WARN|ERROR/.test(m[2]);
            let t = l;
            if (m) {
                const off = this.hud && typeof this.hud.utcOffset === 'function' ? this.hud.utcOffset() : null;
                const d = new Date(Date.parse(m[1]) + (typeof off === 'number' ? off * 60000 : 0)), p2 = (n) => (n < 10 ? '0' : '') + n;
                const hms = typeof off === 'number' ? [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()] : [d.getHours(), d.getMinutes(), d.getSeconds()];
                t = hms.map(p2).join(':') + ' ' + m[3];
            }
            cv.text(fit(cv, t, 16, w, M), x, y + 16 + i * LH, 16, bad ? C.accSoft : C.text, F);
        });
        cv.text('page ' + (page + 1) + ' of ' + pages + ' · newest first · tap for older', x + w, bottom - 2, 15, C.dim, Object.assign({ align: 'right' }, F));
        cv.target(x, y - 8, w, bottom - y + 8, () => { this.logPage = (page + 1) % pages; this.kick(); }, 'log', 0, true);
    }

    /**
     * (0.99.7) The log ('L') or the drive recording ('D') as QR codes (qrlog.js), three a page: a photo of each page brings
     * the lines home. The codes are made one after another, a moment apart, so the needles keep moving.
     */
    qrOpen(kind) {
        const path = require('path');
        this.qrClose();
        try {
            if (kind === 'D' && this.hud.driveRec) this.hud.driveRec.flush(true);
            const head = 'Zeiger ' + ZEIGER_VERSION + ' ' + new Date().toISOString() + ' theme ' + (this.hud.activeName || 'off');
            this.qr = { log: new qrlog.QrLog(kind, path.join(this.ctx.dataDir, kind === 'D' ? 'drive.csv' : 'zeiger.log'), head), kind, at: 0, pics: [] };
            this.qrMake();
        } catch (e) { this.ctx.log.warn('QR codes: ' + (e && e.message || e)); this.qrClose(); }
        this.kick();
    }
    qrClose() {
        if (!this.qr) return;
        clearTimeout(this.qrT);
        this.qr.pics.forEach((p) => p.drop());
        this.qr = null;
    }
    qrMake() {
        const q = this.qr;
        clearTimeout(this.qrT);
        q.pics.forEach((p) => p.drop());
        q.pics = []; q.page = q.log.page(q.at);
        const next = () => {
            if (this.qr !== q || q.pics.length >= q.page.codes.length) return;
            const o = qrlog.pixelsOf(q.page.codes[q.pics.length]);
            q.pics.push(new Picture(o.w, o.h, () => o.px));
            this.kick();
            this.qrT = setTimeout(next, 60);
        };
        this.qrT = setTimeout(next, 60);
    }
    qrStep(d) { this.qr.at += d; this.qrMake(); this.kick(); }
    qrPage(cv, bottom) {
        const q = this.qr, F = { font: M, literal: true }, top = 72, side = Math.min(bottom - top - 8, 430), gap = 16, x0 = L + 12;
        const tx = x0 + 3 * (side + gap) + 4, w = R - 12 - tx;
        for (let i = 0; i < q.page.codes.length; i++) {
            const x = x0 + i * (side + gap), p = q.pics[i];
            if (p) cv.image(p.id, x, top, side, side); else cv.roundRect(x, top, side, side, 12, C.glass);
        }
        cv.text(q.kind === 'D' ? 'Drive' : 'Log', tx, top + 32, 32, C.text, { font: B, literal: true });
        ['page ' + (q.at + 1), q.page.n + ' lines', 'photograph', 'each page'].forEach((t, i) => cv.text(t, tx, top + 64 + i * 26, 19, i ? C.dim : C.soft, F));
        const step = (d) => () => this.qrStep(d);
        [['Older', q.page.last ? null : step(1), 'qrOlder'], ['Newer', q.at ? step(-1) : null, 'qrNewer'], ['Close', () => { this.qrClose(); this.kick(); }, 'qrClose']].forEach(([t, fn, id], i) => {
            const y = top + side - 3 * 62 + i * 62 + 10;
            cv.roundRect(tx, y, w, 52, 26, A('#ffffff', fn ? 0.1 : 0.03));
            cv.text(t, tx + w / 2, y + 34, 22, fn ? C.text : C.dim, { font: B, align: 'center', literal: true });
            if (fn) cv.target(tx, y, w, 52, fn, id, 26);
        });
    }

    /**
     * (0.101.0) "Look over the car" (carscan.js): the switch opens and closes the phone's page; while it is on, the panel
     * shows the QR code of its address and what to do. A unit on two networks has two addresses: a tap goes to the next.
     */
    scanSync() {
        const s = this.hud.carScan, on = this.get('carScan') === true;
        if (!s) return;
        if (on && !this.scanOn) { this.scanOn = true; this.scanAt = 0; s.open(); }
        else if (!on && this.scanOn) { this.scanOn = false; s.error = ''; s.close(); if (this.scanPic) { this.scanPic.drop(); this.scanPic = null; this.scanUrl = null; } }
    }
    scanLines(cv, x, y, w, bottom) {
        const s = this.hud.carScan, F = { font: M, literal: true }, urls = s ? s.urls() : [], n = urls.length, side = Math.min(bottom - y - 4, 300), tx = x + side + 28, tw = w - side - 28;
        cv.fillRect(x, y - 8, w, 1, C.faint);
        if (!s || s.error || !n) {
            const t = s && s.error ? ['The phone\'s page could not open: ' + s.error, 'Switch it off and on again.'] : s && !s.port ? ['Opening...'] : ['The car has no Wi-Fi address.', 'Put the car and the phone on the same Wi-Fi: the car\'s own hotspot, or the phone\'s. Then switch this off and on.'];
            let ty = y + 34;
            t.forEach((l, i) => this.wrapped(l, i ? 19 : 24, w, i ? M : B).forEach((k) => { cv.text(k, x, ty, i ? 19 : 24, i ? C.soft : C.text, { font: i ? M : B, literal: true }); ty += i ? 26 : 34; }));
            return;
        }
        const at = (this.scanAt || 0) % n, url = urls[at];
        if (this.scanUrl !== url) {
            if (this.scanPic) this.scanPic.drop();
            const o = qrlog.pixelsOf(url, 9);
            this.scanPic = new Picture(o.w, o.h, () => o.px); this.scanUrl = url;
        }
        cv.image(this.scanPic.id, x, y, side, side);
        cv.text(s.phone ? 'Phone connected' : 'Scan it with your phone', tx, y + 28, 26, s.phone ? C.ok : C.text, { font: B, literal: true });
        let ty = y + 58;
        ['Phone and car on the same Wi-Fi. Park first.', s.ready ? (s.sent ? 'Downloads: ' + s.sent : 'Ready: tap Download everything on the phone.') : 'Reading the head unit, up to half a minute...',
            'It only reads. The page closes when you switch this off or leave Zeiger.'].forEach((t, i) => this.wrapped(t, 19, tw, M).forEach((l) => { cv.text(l, tx, ty, 19, i === 1 ? C.accSoft : C.soft, F); ty += 25; }));
        cv.text(fit(cv, url.toLowerCase(), 17, tw, M), tx, ty + 10, 17, C.dim, F);
        if (n > 1) {
            const by = Math.min(ty + 28, y + side - 48);
            cv.roundRect(tx, by, 300, 46, 23, A('#ffffff', 0.1));
            cv.text('Page won\'t open? Address ' + (at + 1) + ' / ' + n, tx + 150, by + 30, 18, C.text, { font: B, align: 'center', literal: true });
            cv.target(tx, by, 300, 46, () => { this.scanAt = at + 1; this.kick(); }, 'scanAddress', 23);
        }
    }
    /** a text cut into lines no wider than w */
    wrapped(t, size, w, font) {
        const cv = this.wrapCv, out = [];
        let l = '';
        t.split(' ').forEach((q) => { const k = l ? l + ' ' + q : q; if (l && cv.textWidth(k, size, { font, literal: true }) > w) { out.push(l); l = q; } else l = k; });
        return out.concat(l);
    }

    /** The live read off (the probe switched off) */
    probeStop() {
        if (this.probeL) { this.probeL.stop(); this.probeL = null; }
        if (this.probeTimer) { clearInterval(this.probeTimer); this.probeTimer = null; }
    }

    /**
     * The slot watch's lines (0.29.1): left, every one of the KOMBI's slots now (its status, and each content in it,
     * shown or parked); right, the changes before, newest first, each slot that changed with what it had and what it
     * had then. On the car: switch it on, start a theme in P (BMW's black gear box shows), shift to D (it goes), and
     * photograph the cluster and these lines; the same with the parking brake or Auto Hold.
     */
    watchLines(cv, x, y, w, lines) {
        const log = this.hud.slotLog || [], F = { font: M, literal: true }, LH = WATCH_LH, n = lines - 1;
        cv.fillRect(x, y - 8, w, 1, C.faint);
        const hm = (t) => { const d = new Date(t); return [d.getHours(), d.getMinutes(), d.getSeconds()].map((v) => String(v).padStart(2, '0')).join(':'); };
        // one slot line: [slot, "[status]  content shown, content parked"]
        const short = (l) => {
            const m = /^slot (0x[0-9a-f]+) status (\d+):?(.*)$/i.exec(l);
            if (!m) return [l, ''];
            const rows = m[3].split(',').map((r) => /(0x[0-9a-f]+) class (\d+) map (\d+)/i.exec(r)).filter(Boolean)
                .map((r) => r[1].replace(/^0x/, '') + ' ' + ({ 1: 'shown', 2: 'shown', 3: 'parked' }[r[3]] || 'off ' + r[3]));
            return [m[1], '[' + m[2] + '] ' + (rows.join(', ') || 'empty')];
        };
        const table = (e) => { const t = new Map(); e.lines.forEach((l) => { const [k, v] = short(l); t.set(k, v); }); return t; };
        if (!log.length) { cv.text('Waiting for cluster-render\'s slot table...', x, y + 18, 18, C.dim, F); return; }
        // left: every slot now
        const cw = Math.floor(w * 0.42), last = log[log.length - 1], now = [...table(last)];
        cv.text(hm(last.t) + '  now:', x, y + 18, 18, C.accSoft, F);
        const fits = now.length > n ? n - 1 : n;
        now.slice(0, fits).forEach(([k, v], i) => cv.text(fit(cv, k + ' ' + v, 17, cw - 16, M), x + 12, y + 18 + (i + 1) * LH, 17, C.text, F));
        if (now.length > n) cv.text('+' + (now.length - fits) + ' more', x + 12, y + 18 + n * LH, 15, C.dim, F);
        // right: the changes, newest first: the slot, what it had, what it has then
        const rx = x + cw + 12, rw = w - cw - 12, out = [];
        for (let k = log.length - 1; k > 0 && out.length < n; k--) {
            const a = table(log[k - 1]), b = table(log[k]), keys = [...new Set([...a.keys(), ...b.keys()])];
            keys.filter((s) => a.get(s) !== b.get(s)).forEach((s) => out.push(hm(log[k].t) + '  ' + s + ' ' + (a.get(s) || 'none') + '  >  ' + (b.get(s) || 'none')));
        }
        cv.text('changes (newest first):', rx, y + 18, 18, C.accSoft, F);
        if (!out.length) cv.text('none yet', rx + 12, y + 18 + LH, 17, C.dim, F);
        out.slice(0, n).forEach((l, i) => cv.text(fit(cv, l, 16, rw - 12, M), rx + 12, y + 18 + (i + 1) * LH, 16, C.text, F));
    }

    /**
     * Customise (0.41.0): the theme as big as the page takes, as it will look with the picks being tried (customPreview:
     * its pieces laid over the base). Every part that can change is live at once: small arrows on its edges (up and down
     * for the left block and the big number, left and right for the bottom middle), a swipe that starts on it in that
     * direction, or a tap on it (the next pick). The new pick fades in, sliding from the side it came from. Beside it: Apply (every pick to the cluster at once), Reset, Back.
     */
    customise(cv, bottom) {
        const v = this.custom, c = CUSTOM[v], prev = customPreview(v), now = Date.now();
        const colW = 330, gy = 48;
        let ph = bottom - gy - 10, pw = Math.round(ph * 8 / 3);
        if (pw > R - L - colW - 24) { pw = R - L - colW - 24; ph = Math.round(pw * 3 / 8); }
        // 0.50.4 (the user): the panel on the left, nearer the driver; the preview to its right
        const gx = R - pw - 6;
        this.cParts = [];
        let moving = false;
        cv.roundRect(gx - 2, gy - 2, pw + 4, ph + 4, 18, '#000000');
        if (prev) {
            const k = pw / prev.base.w;
            // (0.84.0) alt.key a list (Apex: style and colour): the set "<value>.<value>", else the first key's value's
            const ak = prev.alt ? [].concat(prev.alt.key) : [];
            const nt = prev.alt ? prev.alt.get(ak.map((k) => this.draft[k]).join('.')) || prev.alt.get(this.draft[ak[0]]) : null;
            cv.image((nt || prev).base.id, gx, gy, pw, ph);
            Object.keys(prev.keys).forEach((key) => {
                const r = (nt && nt.keys[key]) || prev.keys[key], x = gx + Math.round(r.x * k), y = gy + Math.round(r.y * k), w = Math.round(r.w * k), h = Math.round(r.h * k);
                // a part on another ("dep": Concours' clock on the middle dial) drawn once per pick of that one: "<pick>/<its pick>"
                const pick = (p) => (r.dep && r.opts[p + '/' + this.draft[r.dep]]) || r.opts[p] || r.opts.none;
                const an = this.cAnim && this.cAnim[key], age = an ? now - an.t : Infinity;
                const o = pick(this.draft[key]);
                if (an && age < PART_MS && pick(an.from)) {
                    // the old pick under, the new one fading in from the side it came from
                    moving = true;
                    const e = 1 - Math.pow(1 - age / PART_MS, 3), off = Math.round((1 - e) * PART_SLIDE) * an.d, ax = partAxis(key);
                    cv.image(pick(an.from).id, x, y, w, h);
                    cv.clip(x, y, w, h);
                    if (cv.alpha) cv.alpha(e);
                    if (o) cv.image(o.id, x + (ax === 'x' ? off : 0), y + (ax === 'y' ? off : 0), w, h);
                    if (cv.alpha) cv.alpha(1);
                    cv.noclip();
                } else if (o) cv.image(o.id, x, y, w, h);
            });
            // (0.72, the user: the arrows on the preview overlapped, Horizon's rev counter could not be picked) the
            // parts only take swipes (the smallest under the finger), no frames (the user); the picks are made in the
            // panel on the left
            Object.keys(prev.keys).forEach((key) => {
                if (!(key in this.draft)) return;
                const r = prev.keys[key], x = gx + Math.round(r.x * k), y = gy + Math.round(r.y * k), w = Math.round(r.w * k), h = Math.round(r.h * k);
                this.cParts.push({ key, x, y, w, h, axis: partAxis(key) });
            });
        } else this.picture(cv, v, 'hero', gx, gy, pw, ph, 18);
        if (moving) setTimeout(() => this.kick(), 16);
        cv.strokeRoundRect(gx - 2, gy - 2, pw + 4, ph + 4, 18, 1, A('#ffffff', 0.14));
        // left of it: the name, what to do, Apply, Reset, Back
        const ch = this.draftChanges(), cx = L, cw = gx - 20 - L, ap = this.applied ? now - this.applied : Infinity;
        cv.roundRect(cx, gy - 2, cw, ph + 4, 18, A(C.panel, 0.92));
        cv.strokeRoundRect(cx, gy - 2, cw, ph + 4, 18, 1, C.faint);
        const bw = cw - 44, bx = cx + 22;
        // (0.94.0) one shape for every theme: a part's name, under it its options over the panel's whole width (they were
        // cut off beside the name): colours as swatches with the pick's name on the right, up to three choices side by
        // side, more with the pick between back and next. The rows share the room, PH high.
        const md = this.cMode && MODES.find((m) => m[0] === this.cMode), mode = md ? md[1].charAt(0) + md[1].slice(1).toLowerCase().replace(' pro', ' Pro') : '';
        const by = gy + ph - 2 - 20 - 46, top = gy + 88;
        const each = Math.min(92, Math.floor((by - 8 - top) / c.rows.length)), PH = Math.min(46, each - 24 - 6);
        cv.text('Customise', bx, gy + 36, 28, C.text, { font: B, literal: true });
        cv.text(fit(cv, this.name(v) + (mode ? ' in ' + mode : ''), 18, bw, B), bx, gy + 62, 18, mode ? C.accSoft : C.dim, { font: B, literal: true });
        c.rows.forEach(([end, label], ri) => {
            const key = rowKey(c, end), opts = this.steps(key);
            if (!opts.length) return;
            const py = top + ri * each, sy = py + 22, qx = bx, qw = bw, n = opts.length, at = Math.max(0, opts.indexOf(this.draft[key]));
            const changed = this.draft[key] !== this.lookOf(key, this.cMode), sw = SWATCH[key], many = !sw && n > 3;
            const name = (o) => (SHORT[key] && SHORT[key][o]) || String(this.optLabel(key, o)).replace(/ \(.*\)$/, '');
            const pick = (i) => () => { const d = i > at ? 1 : -1; if (i !== at) { this.cAnim = this.cAnim || {}; this.cAnim[key] = { from: this.draft[key], d, t: Date.now() }; this.draft[key] = opts[i]; } this.kick(); };
            cv.text(label + (mode && !this.hud.isLook(key) ? ' (every mode)' : ''), qx, py + 14, 16, changed ? C.accSoft : C.dim, { font: M, literal: true });
            if (sw) {
                cv.text(name(opts[at]), qx + qw, py + 14, 16, changed ? C.acc : '#ffffff', { font: B, align: 'right', literal: true });
                const d = PH - 8, step = qw / n, gr = SWATCH_GROUND[key];
                opts.forEach((o, i) => {
                    const ox = qx + (i + 0.5) * step, oy = sy + PH / 2, on = i === at;
                    if (on) cv.strokeRoundRect(ox - PH / 2, sy, PH, PH, PH / 2, 3, changed ? C.acc : '#ffffff');
                    const q = on ? d - 4 : d - 2;
                    if (gr) { cv.roundRect(ox - q / 2, oy - q / 2, q, q, q / 2, gr[o]); const e = q * 0.56; cv.roundRect(ox - e / 2, oy - e / 2, e, e, e / 2, sw[o]); }
                    else cv.roundRect(ox - q / 2, oy - q / 2, q, q, q / 2, sw[o] || '#888888');
                    cv.target(ox - step / 2, sy - 4, step, PH + 8, pick(i), 'cpick:' + key + '=' + o, 20);
                });
                return;
            }
            cv.roundRect(qx, sy, qw, PH, PH / 2, A('#ffffff', 0.08));
            if (many) {
                [[-1, qx + 4], [1, qx + qw - PH + 4]].forEach(([d, ax]) => {
                    cv.roundRect(ax, sy + 4, PH - 8, PH - 8, (PH - 8) / 2, A('#ffffff', 0.10));
                    cv.text(d < 0 ? '‹' : '›', ax + (PH - 8) / 2, sy + PH / 2 + 9, 26, C.soft, { font: B, align: 'center', literal: true });
                    cv.target(ax - 4, sy - 4, PH + 16, PH + 8, pick((at + d + n) % n), 'cpick' + (d < 0 ? 'Prev:' : 'Next:') + key, 20);
                });
                cv.text(fit(cv, name(opts[at]), 19, qw - 2 * PH - 12, B), qx + qw / 2, sy + PH / 2 + 7, 19, changed ? C.acc : '#ffffff', { font: B, align: 'center', literal: true });
                cv.text((at + 1) + ' / ' + n, qx + qw, py + 14, 14, C.dim, { font: M, align: 'right', literal: true });
                cv.target(qx + PH + 12, sy - 4, qw - 2 * PH - 24, PH + 8, pick((at + 1) % n), 'cpickName:' + key, 20);
            } else {
                const w1 = qw / n;
                opts.forEach((o, i) => {
                    const on = i === at, ox = qx + i * w1;
                    if (on) cv.roundRect(ox + 3, sy + 3, w1 - 6, PH - 6, (PH - 6) / 2, changed ? C.acc : A('#ffffff', 0.22));
                    cv.text(fit(cv, name(o), 18, w1 - 10, B), ox + w1 / 2, sy + PH / 2 + 7, 18, on ? '#ffffff' : C.soft, { font: B, align: 'center', literal: true });
                    cv.target(ox, sy - 4, w1, PH + 8, pick(i), 'cpick:' + key + '=' + o, 20);
                });
            }
        });
        // Apply; Reset while something is changed (back to what is set), else Default (the theme's own picks); Back
        const rw = 78, aw = bw - 2 * (rw + 8), plain = Object.keys(this.draft).every((k) => this.draft[k] === this.item(k).default);
        if (ch.length) {
            cv.roundRect(bx, by, aw, 46, 23, C.acc);
            cv.text('Apply', bx + aw / 2, by + 31, 21, '#ffffff', { font: B, align: 'center', literal: true });
            cv.target(bx, by, aw, 46, () => this.applyDraft(), 'capply', 23);
        } else {
            cv.roundRect(bx, by, aw, 46, 23, ap < 1600 ? A(C.ok, 0.22) : A('#ffffff', 0.06));
            cv.text(ap < 1600 ? 'Applied' : 'Apply', bx + aw / 2, by + 31, 19, ap < 1600 ? C.ok : C.dim, { font: B, align: 'center', literal: true });
        }
        [ch.length ? ['Reset', () => this.openCustom(v), 'creset', C.soft] : ['Default', plain ? null : () => this.draftDefaults(), 'cdefault', plain ? C.dim : C.soft],
            ['Back', () => { this.custom = null; this.draft = null; this.kick(); }, 'customBack', C.soft]].forEach(([t, fn, id, col], i) => {
            const x = bx + aw + 8 + i * (rw + 8);
            cv.roundRect(x, by, rw, 46, 23, A('#ffffff', 0.10));
            cv.text(t, x + rw / 2, by + 30, 18, col, { font: B, align: 'center', literal: true });
            if (fn) cv.target(x, by, rw, 46, fn, id, 23);
        });
    }

    /** one setting: label and line under it on the left, a switch or - value + on the right */
    row(cv, x, y, w, h, row) {
        const [k, label, sub, badge, bc] = row, it = this.item(k), mid = y + h / 2;
        cv.fillRect(x, y, w, 1, C.faint);
        let tx = x;
        if (badge) {
            const s = Math.min(60, h - 18);
            cv.roundRect(x, mid - s / 2, s, s, 14, A(bc, 0.18));
            cv.text(badge, x + s / 2, mid + 7, 18, bc, { font: B, align: 'center', literal: true });
            tx = x + s + 22;
        }
        cv.text(label, tx, sub ? mid + 1 : mid + 9, 25, C.text, { font: B, literal: true });
        if (sub) cv.text(sub, tx, mid + 25, 17, C.dim, { font: M, literal: true });
        if (it.type === 'bool') {
            toggle(cv, x + w - 76, mid - 20, this.get(k) === true, 76, 40);
            cv.target(x, y + 4, w, h - 8, () => this.set(k, !(this.get(k) === true)), 'set:' + k, 12);
            return;
        }
        if (it.type === 'choice' && Array.isArray(it.options) && it.options.length <= 3) {
            const opts = it.options.map((o) => o[0]), sw = 380, sh = Math.min(58, h - 16), sx = x + w - sw, sy = mid - sh / 2, cw = sw / opts.length, cur = this.get(k);
            cv.roundRect(sx, sy, sw, sh, sh / 2, A('#ffffff', 0.07));
            cv.strokeRoundRect(sx, sy, sw, sh, sh / 2, 1, A('#ffffff', 0.12));
            opts.forEach((o, i) => {
                const ox = sx + i * cw, on = o === cur, t = String(this.valueText(k, o)).replace(/ \(.*\)$/, '');
                if (on) cv.roundRect(ox + 4, sy + 4, cw - 8, sh - 8, (sh - 8) / 2, C.acc);
                let fs = 22;
                while (fs > 16 && cv.textWidth(t, fs, { font: B, literal: true }) > cw - 20) fs -= 2;
                cv.text(fit(cv, t, fs, cw - 16, B), ox + cw / 2, mid + 8, fs, on ? '#ffffff' : C.soft, { font: B, align: 'center', literal: true });
                cv.target(ox, sy, cw, sh, () => this.set(k, o), 'seg:' + k + ':' + o, sh / 2);
            });
            return;
        }
        const sw = 320, sh = Math.min(58, h - 16), sx = x + w - sw, sy = mid - sh / 2, v = this.valueText(k);
        cv.roundRect(sx, sy, sw, sh, sh / 2, A('#ffffff', 0.07));
        cv.strokeRoundRect(sx, sy, sw, sh, sh / 2, 1, A('#ffffff', 0.12));
        cv.text('−', sx + 42, mid + 11, 34, C.text, { font: B, align: 'center', literal: true });
        cv.text('+', sx + sw - 42, mid + 11, 34, C.text, { font: B, align: 'center', literal: true });
        // a long value steps the font down (to 20) before it is cut short
        let fs = 26;
        while (fs > 20 && cv.textWidth(v, fs, { font: B, literal: true }) > sw - 170) fs -= 2;
        cv.text(fit(cv, v, fs, sw - 170, B), sx + sw / 2, mid + 9 - Math.round((26 - fs) / 3), fs, v === 'Off' ? C.dim : C.acc, { font: B, align: 'center', literal: true });
        cv.target(sx, sy, 84, sh, () => this.step(k, -1), 'dec:' + k, sh / 2);
        cv.target(sx + sw - 84, sy, 84, sh, () => this.step(k, 1), 'inc:' + k, sh / 2);
    }

    /**
     * The big card of a theme whose look is a setting (Vintage's colour, PREVIEW_BY): it goes through the picks by
     * itself, from the one set, each held CYCLE_HOLD and faded into the next over CYCLE_FADE, so the choice shows.
     */
    cycle(cv, v, x, y, w, h) {
        // 0.50.5 (the design review): still while the car moves (over 5 km/h, the car's own data): the pick as it is set
        const d = this.hud && this.hud.car ? this.hud.car.data() : null;
        if (d && !d.demo && typeof d.speed === 'number' && d.speed > 5) {
            this.picture(cv, v, 'hero', x, y, w, h, 18);
            clearTimeout(this.cycleT); this.cycleT = setTimeout(() => this.kick(), 1000);
            return;
        }
        // ("auto", Apex's style by the drive mode, has no picture of its own)
        const by = PREVIEW_BY[v], vals = this.steps(by).filter((q) => q !== 'auto'), n = vals.length || 1, i0 = Math.max(0, vals.indexOf(this.lookOf(by, this.modeKey())));
        const per = CYCLE_HOLD + CYCLE_FADE, t = Math.max(0, Date.now() - (this.atSince || 0)), k = Math.floor(t / per), ph = t - k * per;
        const a = vals[(i0 + k) % n], b = vals[(i0 + k + 1) % n];
        this.picture(cv, v, 'hero', x, y, w, h, 18, a);
        clearTimeout(this.cycleT);
        if (ph > CYCLE_HOLD && cv.alpha && b !== a) {
            const p = hero(v + '-' + b) || hero(v);
            if (p) { cv.alpha((ph - CYCLE_HOLD) / CYCLE_FADE); cv.image(p.id, x, y, w, h); cv.alpha(1); }
            this.cycleT = setTimeout(() => this.kick(), 33);
        } else this.cycleT = setTimeout(() => this.kick(), CYCLE_HOLD - ph + 10);
    }

    /** a theme's picture in a rounded box; BMW's own (or a missing picture): words on black */
    picture(cv, v, size, x, y, w, h, r, pick, mode) {
        r = r || 18;
        const by = PREVIEW_BY[v], alt = by ? v + '-' + (pick || this.lookOf(by, mode && mode !== 'hudLayout' ? mode : this.modeKey())) : null;
        const p = (alt && (size === 'hero' ? hero(alt) : pic(alt, size))) || (size === 'hero' ? hero(v) : pic(v, size));
        cv.roundRect(x, y, w, h, r, '#000000');
        if (p) cv.image(p.id, x, y, w, h);
        else if (h > 60 && x >= L && x + w <= R) cv.text(v === 'off' ? 'BMW\'s own cluster' : this.name(v), x + w / 2, y + h / 2 + 8, Math.min(30, h / 6), '#59606b', { font: M, align: 'center', literal: true });
    }
}

/* ---------- pieces ---------- */
function num(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function fit(cv, s, size, w, font) {
    if (cv.textWidth(s, size, { font, literal: true }) <= w) return s;
    while (s.length > 1 && cv.textWidth(s + '…', size, { font, literal: true }) > w) s = s.slice(0, -1);
    return s + '…';
}
function glass(cv, x, y, w, h, sel) {
    cv.roundRect(x, y, w, h, 14, sel ? A(C.acc, 0.12) : C.glass);
    cv.strokeRoundRect(x, y, w, h, 14, sel ? 2 : 1, sel ? C.acc : C.faint);
}
function toggle(cv, x, y, on, w, h) {
    w = w || 58; h = h || 30;
    cv.roundRect(x, y, w, h, h / 2, on ? C.acc : A('#ffffff', 0.18));
    cv.circle(on ? x + w - h / 2 : x + h / 2, y + h / 2, h / 2 - 4, '#ffffff');
}
function pill(cv, xr, y, s, c) {
    const w = cv.textWidth(s, 17, { font: B, spacing: 2, literal: true }) + 56;
    cv.roundRect(xr - w, y, w, 40, 20, A('#000000', 0.66));
    cv.circle(xr - w + 22, y + 20, 5, c);
    cv.text(s, xr - w + 36, y + 26, 17, c, { font: B, spacing: 2, literal: true });
}
/** a plain chevron at the screen's edge, pointing d (-1 left, 1 right) */
function arrow(cv, x, y, d) {
    cv.line(x - 9 * d, y - 22, x + 9 * d, y, 4, A('#ffffff', 0.85));
    cv.line(x + 9 * d, y, x - 9 * d, y + 22, 4, A('#ffffff', 0.85));
}
module.exports = Page;
