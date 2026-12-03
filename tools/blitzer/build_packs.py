#!/usr/bin/env python3
"""Blitzer: builds the camera packs the app ships, apps/blitzer/packs/<cc>.json, from OpenStreetMap and our own list.

    python tools/blitzer/build_packs.py               # every country in COUNTRIES
    python tools/blitzer/build_packs.py rs hr         # some

Sources
    OpenStreetMap (Overpass): nodes highway=speed_camera, and the relations type=enforcement with
        enforcement=maxspeed / average_speed / traffic_signals (their device, from and to nodes).
        (c) OpenStreetMap contributors, ODbL 1.0: the packs are under the ODbL too, and the app says so.
    data/blitzer/<cc>_extra.json: what we add by hand (cameras and average-speed sections OSM lacks), see its README.

A pack:
    { "cc": "rs", "name": "Srbija", "built": "2026-12-03", "source": "...",
      "cams": [[lat, lon, limit|null, dir|null, kind], ...],      kind: "fixed", "red" (red light), "mobile"
      "sections": [[lat1, lon1, lat2, lon2, limit|null], ...] }   average speed: from (lat1, lon1) to (lat2, lon2)
    dir: the heading in degrees (0 north, clockwise) of the traffic the camera checks, null when not known.
A failed query keeps the pack that is there. Python 3, no packages.
"""
import datetime, json, os, re, sys, time, urllib.parse, urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'apps', 'blitzer', 'packs')
EXTRA = os.path.join(ROOT, 'data', 'blitzer')
SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter',
           'https://overpass.private.coffee/api/interpreter']
AGENT = 'blitzer-packs/0.1 (BMW iDrive app; OpenStreetMap camera packs)'
# Serbia, its neighbours and the roads to the coast and to the west
COUNTRIES = {
    'rs': 'Srbija', 'ba': 'Bosna i Hercegovina', 'me': 'Crna Gora', 'mk': 'Severna Makedonija', 'xk': 'Kosovo',
    'hr': 'Hrvatska', 'si': 'Slovenija', 'hu': 'Mađarska', 'ro': 'Rumunija', 'bg': 'Bugarska', 'gr': 'Grčka',
    'al': 'Albanija', 'at': 'Austrija',
}
ROUND = 5          # 5 decimals: about 1 m


def query(cc):
    area = 'area["ISO3166-1"="%s"][admin_level=2]->.a;' % cc.upper()
    if cc == 'xk':
        area = 'area["ISO3166-1"="XK"]->.a;'
    return ('[out:json][timeout:300];' + area +
            '(node["highway"="speed_camera"](area.a);'
            'relation["type"="enforcement"]["enforcement"~"^(maxspeed|average_speed|traffic_signals)$"](area.a););'
            'out body;>;out body qt;')


def fetch(cc):
    body = urllib.parse.urlencode({'data': query(cc)}).encode()
    last = None
    for attempt in range(6):
        url = SERVERS[attempt % len(SERVERS)]
        try:
            req = urllib.request.Request(url, data=body, headers={'User-Agent': AGENT})
            with urllib.request.urlopen(req, timeout=330) as r:
                raw = r.read()
            if not raw.startswith(b'{'):
                raise ValueError('not JSON (%s)' % raw[:60])
            return json.loads(raw)
        except Exception as e:      # busy, rate limited, timed out: the next server, a little later
            last = e
            print('  %s: %s, trying again' % (url.split('/')[2], e), flush=True)
            time.sleep(10 + 10 * attempt)
    raise RuntimeError('every Overpass server failed: %s' % last)


def num_kmh(v):
    """maxspeed tag -> km/h (an int), or None: '50', '50 km/h', '30 mph'; 'signals', 'none' and the like -> None."""
    if not v:
        return None
    m = re.match(r'^\s*(\d+(?:\.\d+)?)\s*(km/h|kmh|mph)?\s*$', v.split(';')[0])
    if not m:
        return None
    x = float(m.group(1)) * (1.609344 if m.group(2) == 'mph' else 1)
    return int(round(x)) if 5 <= x <= 200 else None


def heading(tags):
    """The direction tag as degrees: '90', 'E', 'forward'/'backward' (needs the way: unknown here) -> None."""
    v = (tags.get('direction') or tags.get('camera:direction') or '').strip()
    names = {'N': 0, 'NNE': 22, 'NE': 45, 'ENE': 67, 'E': 90, 'ESE': 112, 'SE': 135, 'SSE': 157, 'S': 180,
             'SSW': 202, 'SW': 225, 'WSW': 247, 'W': 270, 'WNW': 292, 'NW': 315, 'NNW': 337}
    if v.upper() in names:
        return names[v.upper()]
    try:
        return int(round(float(v))) % 360
    except ValueError:
        return None


def build(cc, data):
    nodes = {e['id']: e for e in data['elements'] if e['type'] == 'node'}
    rels = [e for e in data['elements'] if e['type'] == 'relation']
    cams, seen, sections = [], set(), []

    def cam(n, limit, kind):
        if n['id'] in seen or 'lat' not in n:
            return
        seen.add(n['id'])
        t = n.get('tags', {})
        lim = limit if limit is not None else num_kmh(t.get('maxspeed'))
        cams.append([round(n['lat'], ROUND), round(n['lon'], ROUND), lim, heading(t), kind])

    for r in rels:
        t = r.get('tags', {})
        kind = {'traffic_signals': 'red'}.get(t.get('enforcement'), 'fixed')
        limit = num_kmh(t.get('maxspeed'))
        role = {}
        for m in r.get('members', []):
            if m['type'] == 'node' and m['ref'] in nodes:
                role.setdefault(m['role'], []).append(nodes[m['ref']])
        if t.get('enforcement') == 'average_speed' and role.get('from') and role.get('to'):
            a, b = role['from'][0], role['to'][0]
            if 'lat' in a and 'lat' in b:
                sections.append([round(a['lat'], ROUND), round(a['lon'], ROUND), round(b['lat'], ROUND), round(b['lon'], ROUND), limit])
            continue
        for n in role.get('device', []):
            cam(n, limit, kind)
    for n in nodes.values():
        if n.get('tags', {}).get('highway') == 'speed_camera':
            cam(n, None, 'mobile' if n['tags'].get('speed_camera') == 'mobile' else 'fixed')
    return cams, sections


def add_extra(cc, cams, sections):
    """data/blitzer/<cc>_extra.json: { cams: [[lat, lon, limit, dir, kind, note]], sections: [[lat1, lon1, lat2, lon2, limit, note]] }"""
    f = os.path.join(EXTRA, cc + '_extra.json')
    if not os.path.exists(f):
        return 0, 0
    x = json.load(open(f, encoding='utf-8'))
    near = lambda a, b: abs(a[0] - b[0]) < 0.0003 and abs(a[1] - b[1]) < 0.0004      # about 30 m
    nc = ns = 0
    for c in x.get('cams', []):
        if not any(near(c, o) for o in cams):
            cams.append([c[0], c[1], c[2], c[3], c[4] if len(c) > 4 else 'fixed']); nc += 1
    for s in x.get('sections', []):
        sections.append(s[:5]); ns += 1
    return nc, ns


def main():
    os.makedirs(OUT, exist_ok=True)
    want = [a.lower() for a in sys.argv[1:]] or list(COUNTRIES)
    today = datetime.date.today().isoformat()
    for cc in want:
        print('%s %s ...' % (cc, COUNTRIES.get(cc, '')), flush=True)
        try:
            cams, sections = build(cc, fetch(cc))
        except Exception as e:
            print('  FAILED, the pack there stays: %s' % e, flush=True)
            continue
        nc, ns = add_extra(cc, cams, sections)
        cams.sort(key=lambda c: (c[0], c[1])); sections.sort(key=lambda s: (s[0], s[1], s[2], s[3]))
        pack = {'cc': cc, 'name': COUNTRIES.get(cc, cc), 'built': today,
                'source': 'OpenStreetMap contributors, ODbL 1.0' + (' + Blitzer list' if nc or ns else ''),
                'cams': cams, 'sections': sections}
        with open(os.path.join(OUT, cc + '.json'), 'w', encoding='utf-8', newline='\n') as f:
            json.dump(pack, f, ensure_ascii=False, separators=(',', ':'))
        print('  %d cameras (%d with a limit, %d with a direction), %d average-speed sections; ours: +%d, +%d'
              % (len(cams), sum(1 for c in cams if c[2]), sum(1 for c in cams if c[3] is not None), len(sections), nc, ns), flush=True)
        time.sleep(5)
    # the index the app reads first: each pack's box, so only the packs around the car are loaded
    idx = []
    for f in sorted(os.listdir(OUT)):
        if f.endswith('.json') and f != 'index.json':
            p = json.load(open(os.path.join(OUT, f), encoding='utf-8'))
            pts = [(c[0], c[1]) for c in p['cams']] + [(s[0], s[1]) for s in p['sections']] + [(s[2], s[3]) for s in p['sections']]
            if not pts:
                continue
            idx.append({'cc': p['cc'], 'name': p['name'], 'built': p['built'], 'cams': len(p['cams']), 'sections': len(p['sections']),
                        'box': [min(a for a, b in pts), min(b for a, b in pts), max(a for a, b in pts), max(b for a, b in pts)]})
    with open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(idx, f, ensure_ascii=False, indent=1)
    print('index: %d packs' % len(idx))


if __name__ == '__main__':
    main()
