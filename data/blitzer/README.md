# Blitzer: our own camera list

OpenStreetMap is the base. This folder holds what it lacks, country by country: `<cc>_extra.json` (`rs_extra.json` for Serbia). `tools/blitzer/build_packs.py` adds these to the country's pack. The weekly build on GitHub (from Blitzer 0.7.0) brings a change here to the cars within a week; run the workflow by hand to send it at once. It skips a camera that OSM already has within about 30 m.

```json
{
  "cams":     [[44.81234, 20.45678, 50, 90, "fixed", "Bulevar ..., MUP 2026-11-20"]],
  "sections": [[44.70000, 20.50000, 44.40000, 20.90000, 130, "A1 Beograd - ..., both ends measured on the map"]],
  "remove":   [[44.79501, 20.43644, "no camera there, seen by a driver 2026-12-06"]]
}
```

- **cams:** `[lat, lon, limit km/h or null, dir, kind, note]`.
  - `dir` is the heading in degrees (0 north, 90 east) of the traffic the camera checks, or null if not known.
  - `kind` is `fixed`, `red` (red light) or `mobile`.
- **sections:** average speed, `[lat, lon of the start, lat, lon of the end, limit, note]`. A section is one direction only. A road measured both ways needs two rows.
- **remove:** OSM cameras that are not there, `[lat, lon, note]`. The build drops any camera within about 30 m. Better still, fix OpenStreetMap too.
- **note:** where the entry came from (MUP's notice, an article and its date) and how the position was checked. The app does not show it.

**Only what is checked:** take a position from a map on the spot, not a guess from an article's street name. A camera that is not there warns for nothing.

**Licence:** the packs are under the ODbL (OpenStreetMap). What goes here is published with them. Enter facts you found yourself, not copies of other apps' or sites' databases. Better still, add a camera to OpenStreetMap itself: everyone gets it, and the next build picks it up.
