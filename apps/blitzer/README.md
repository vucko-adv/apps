# Blitzer

Speed camera warnings on the BMW iDrive 7 instrument cluster: fixed cameras, red-light cameras and average-speed sections, for Serbia and its neighbours. The warning is drawn through cluster-render over BMW's own gauges, or over a Zeiger theme.

**Status: 0.1.0, not yet usable in a car.** The camera data, the warning logic and the cluster picture work on the bench. What is missing is the car's own GPS position. Which SOME/IP interface carries it on iDrive 7 is not known yet, so this version looks for it (see "The position" below).

## What it shows

A capsule, 560 x 132 px, in the look the user picked on Dec 3 2026 (`cluster-design/blitzer/warnings`: make.js and its SVGs, drawn the same in badge.js), at the bottom centre of the cluster (or at the top, on the left or on the right: a setting):

- **A camera ahead:** the limit as a road sign, the distance, and a bar that empties toward the camera. A red-light camera shows a traffic light, a camera with no known limit shows a camera. The badge turns red, "USPORI", when the car is over the limit plus the tolerance (setting, 3 km/h by default).
- **An average-speed section:** the average so far, from the distance driven over the time, and the distance to the end. Red when the average is over the limit.

- **A motorway section** (roads.js, setting "Motorways", on by default): on every Serbian motorway the average is shown from junction to junction, as section control measures it. Example: on at Obrenovac, the average to Ub; at Ub it starts again for Ub to Lajkovac, then Lajkovac to Ljig, and so on. The badge shows the road's shield (A2), where to ("DO UB"), the average and the distance left, with a bar through the section. Joined from a slip road in the middle of a section, the average counts from there. A camera or a marked section within 600 m comes first.
  - Data: `build_packs.py` takes every motorway with an A ref in Serbia from OSM, Latin or Cyrillic ("А2"). It joins each carriageway way to way, with the road's real length, and the named junctions (Latin names: name:sr-Latn, or the Cyrillic written over). Junctions without a name, mostly rest areas, are not section ends. Dec 3 2026: 17 carriageways of A1, A2, A3, A4, A5, A7 and A8; the A2 runs whole from Surčin to Prilipac.

**When it warns:**
- About 30 seconds ahead (400 m at the least, 1.5 km at the most).
- Only for a camera ahead of the car, within 22° of its heading, wider when close.
- Only for a camera on your side of the road, when its direction is known (a setting).
- Not again for a camera already passed, for 3 minutes.
- **Settings for the camera kinds:** red-light cameras can be turned off. Places with mobile cameras are off by default.

**The centre screen** is the kit's menu: four status lines (now, position, cameras, GPS search), then the settings. **Demo drive** (a setting) drives the car at real Serbian cameras and a section, too fast and then at the limit, with no car needed.

## The data

`packs/<cc>.json`, built by `tools/blitzer/build_packs.py` (Python 3, no packages):

- **OpenStreetMap through Overpass:**
  - nodes `highway=speed_camera`;
  - relations `type=enforcement` (maxspeed, average_speed, traffic_signals), with their device, from and to nodes.
- **Our own list** in `data/blitzer/<cc>_extra.json` (see its README): what OSM lacks. For Serbia that is mainly the motorways' average-speed sections and the newest Belgrade cameras.
- `packs/index.json` holds each pack's box. The app loads only the packs near the car, into a 0.05° grid.

Counts on Dec 3 2026: Serbia has 479 cameras (441 with a limit, 144 with a direction) and 5 average-speed sections. Packs are built for RS, BA, ME, MK, HR, SI, HU and BG. Romania, Greece, Albania and Austria timed out on a busy Overpass: `python tools/blitzer/build_packs.py ro gr al at` when it is quieter. Run the build again for fresh data and ship it as a new version.

**Licence:** the packs are OpenStreetMap data, under the ODbL. NOTICE says so, and so does the app's description. No other app's data or code is used. Paid databases (SCDB, Lufop) and Waze or Google are not used: their terms do not allow it in a published app.

## The position

`position.js`.

**0.1.0:** a few seconds after it starts, the app reads the head unit's SOME/IP catalog (`/etc/oap/someip/someip-interfaces.json`). It lists every interface whose fields, events or arguments name a position (latitude, longitude, WGS84, GNSS, GPS, coordinate). The list goes to `data/position.txt` and the log, and the status line counts them.

**Next:** pick the right one from that list. Add it to `app.json` `signals` and `config.position`:

```json
{ "iface": "...", "inst": "...", "name": "...", "event": false, "lat": "path.to.latitude", "lon": "path.to.longitude", "heading": "path.to.heading" }
```

- Raw numbers are taken as degrees. Otherwise the first scaling that lands on the earth is used: 1e-7, 1e-6, 2^31 = 180°, or milliseconds of arc.
- Without a heading, the heading comes from the way the car moved (8 m or more).
- The speed is the car's own (`Vehicle2.statusCarSpeed2`) while it is fresh.

## Files

| File | What |
|---|---|
| `main.js` | starts everything: the cluster layer, the status lines, the settings |
| `position.js` | the position: catalog scan, sources, the demo drive |
| `cams.js` | the packs near the car, the grid |
| `alerts.js` | which camera to warn about; the section average |
| `badge.js` | the picture |
| `geo.js` | distance, heading, a point along a heading |
| `../../tools/blitzer/test_alerts.js` | made-up drives through every case: `node tools/blitzer/test_alerts.js` |

**Bench:** `BENCH_PORT=8079 node bench/server-win.js blitzer`, then turn on Demo drive.
