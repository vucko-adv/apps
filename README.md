<h1 align="center">Zeiger</h1>

<p align="center"><b>Custom instrument cluster themes for BMW iDrive 7 (MGU) with the 12.3" Live Cockpit Professional digital cluster.</b><br>
Hand-drawn gauges, speedometer and rev counter skins that replace the stock cluster graphics, installed from the community MGU Store. No coding, no cables, nothing flashed: an app on the head unit.</p>

<p align="center"><img src="docs/images/zeiger-horizon.png" width="900" alt="Zeiger's Horizon theme on a BMW digital instrument cluster, bordeaux background: a big white rev counter in the middle, a black speedometer left, fuel and coolant right, carbon middles"></p>

<p align="center">
<a href="#install">Install</a> · <a href="#themes">Themes</a> · <a href="#which-cars">Which cars</a> · <a href="apps/zeiger/README.md">Settings and details</a> · <a href="CHANGELOG.md">Changelog</a>
</p>

Eight themes, each also in a diesel version (the rev scale to 6000, set by **Engine** in the settings), in metric or imperial units. Every theme has its own Customise picks: colours, photos and what the side readouts show.

## Themes

**Horizon**: a big rev counter in the middle with long ticks and the M at its bottom, the speed big inside it; a black speedometer to 300 on the left with the gear, the drive mode and the camera's speed limit; on the right a ring with fuel and coolant pointers, the range, the clock and the outside temperature. The yellow and red zones start lower while the oil is cold and move up as it warms, and the rev counter's band turns yellow, orange and red toward the redline like shift lights, flashing past it. The rings' middles are a dark carbon weave, shaded like a shallow bowl. It loads in well under a second: its pictures go to the cluster compressed and the bordeaux background is drawn by the cluster itself. Customise picks the rev counter (white, black, or red with white numbers) and the background (black, mountains at night or a soft bordeaux glow from the sides).

<p align="center"><img src="docs/images/zeiger-horizon-red.png" width="900" alt="Horizon with the red rev counter: white numbers and a white pointer"></p>

**Corsa**: Horizon's sporty sibling. The M rev counter in the middle with a polished hub, the speedometer to 300 on the right with the speed and the camera's speed limit in it, and on the left oil and water bars over two small rings. Customise picks what the rings show (power, torque, average speed, fuel use, g-force, tyre pressures, boost or a clock), the rev counter's colour (white, black or red) and the background.

<p align="center"><img src="docs/images/zeiger-corsa.png" width="900" alt="Corsa: oil and water bars and two small rings left, a red M rev counter in the middle, the speedometer right"></p>

**Vintage**: an LCD from 1985, with a dot-matrix rpm band, TURBO and ECON bars beside the big segment speed, oil, water and fuel bars, and the range, average speed, clock and gear in windows along the bottom. Four colours, a Customise pick: green, cyan, ice or white.

<p align="center"><img src="docs/images/zeiger-vintage-cyan.png" width="900" alt="Vintage in cyan"></p>

**VFD**: a late-80s fluorescent display: the speed in big segments, fuel and coolant bars, a long rev scale, and teal windows along the bottom with the gear, oil and outside temperature, the clock and a BC trip computer (range, fuel use, average speed, power, tyre pressures). ACC and cruise control show the set speed and the gap; the camera's speed limit sits above SPEED. Five colours: mint, ice, blue, white or green.

<p align="center"><img src="docs/images/zeiger-vfd.png" width="900" alt="The VFD theme"></p>

**Apex**: a racing cluster with a glass rev band, the speed big in the middle with the drive mode under it, the gear and ACC set speed beside it, and segmented water and fuel bars along the bottom. The band fills on a spring with a bright head at its front and flashes toward the shift point. The left panel is a Customise pick (boost and braking, oil and water, intake and boost, g-force, torque and power, tyre pressures or fuel use), and so is the middle (clock or M badge). The speed limit and the outside temperature sit under the tray; at 3 °C and below the temperature turns ice blue with a snowflake. Five colours and two styles: Clean, Sport (a red glow) or Auto, Sport in the car's SPORT mode and Clean otherwise.

<p align="center"><img src="docs/images/zeiger-apex.png" width="900" alt="Apex, Clean"></p>

<p align="center"><img src="docs/images/zeiger-apex-sport.png" width="900" alt="Apex, Sport"></p>

**Dark Moon**: a sunrise seen from orbit, with today's weather on the left.

<p align="center"><img src="docs/images/zeiger-dark-moon.png" width="900" alt="The Dark Moon theme"></p>

**Underpass** and **Mist**: Dark Moon's readouts and weather over a photo.

<p align="center"><img src="docs/images/zeiger-underpass.png" width="900" alt="The Underpass theme"></p>

<p align="center"><img src="docs/images/zeiger-mist.png" width="900" alt="The Mist theme"></p>

**Ember**: an old BMW at night in a field, its cabin glowing red; the speed with a hairline rev line that turns amber and red, the gear and drive mode, range, clock and outside temperature, in a warm white above the car. Since 0.50.0 the speed limit the car's camera reads sits beside the speed in a small black and white sign. Three photos, a Customise pick: Ember's car, Sunrise's hills or Peaks' sunlit ridges (by day and by night).

<p align="center"><img src="docs/images/zeiger-ember.png" width="900" alt="The Ember theme"></p>

<p align="center"><img src="docs/images/zeiger-peaks.png" width="900" alt="Ember on Peaks' photo"></p>

**Concours**: three classic round gauges set in a leather dash. In the middle a pearl rev counter in a deep gold bezel with raised green numbers; on the left boost, oil and fuel seen through windows in the face; on the right the speedometer to 300 km/h with gold marks and the gear in a small digital screen. By day polished metal; at night the light comes from behind the bezels and falls in over the dials. BMW's M badge pressed into the middle dial; the needles move on a spring, as a real gauge's. Customise: a dark green middle dial, the speedometer's small numbers, and day, night or by the sun.

<p align="center"><img src="docs/images/zeiger-concours.png" width="900" alt="The Concours theme"></p>

## Which cars

BMW models with the **iDrive 7 head unit (MGU)** and the **12.3" Live Cockpit Professional** digital instrument cluster (1920x720), for example the G20 / G21 3 Series, G22 / G26 4 Series, G30 / G31 5 Series, G01 X3, G02 X4, G05 X5, G07 X7 and the cars of that generation. Built and tested on a **G20 3 Series**; reports from other models are welcome in the [issues](https://github.com/vucko-adv/apps/issues).

## Install

1. Install **cluster-render** first: Zeiger draws through it. It comes from the `robertnisipeanu/idrive-apps` Store source.
2. In the Store, go to **Settings, Add source**, enter **`vucko-adv/apps`**, pick **Branch main**, and install **Zeiger**.
3. Open Zeiger on the center screen and pick a theme. **Units** switches between metric and imperial: the themes show mph, miles and °F where they can, though some analogue dials still have km/h drawn on their scale.

The weather needs the Store's **Internet uplink** online. Remove any other cluster app first, so the two don't take turns on the cluster.

Installing apps that don't come from BMW on your head unit is done at your own risk and may affect your warranty.

Settings, the start animation and black boxes on the cluster: [apps/zeiger/README.md](apps/zeiger/README.md).

## Author

<img src="docs/images/vucko-adv.jpg" width="96" align="left" alt="vucko-adv">

Zeiger and every theme in it are drawn by **vucko-adv**.<br>
Instagram: [@vucko.adv](https://instagram.com/vucko.adv)
<br clear="left">

## Credits

Zeiger uses cauliflowermossgrape's MGU App Kit and Robert Nisipeanu's cluster-render. Third-party code, fonts and licences: [apps/zeiger/NOTICE](apps/zeiger/NOTICE) and [LICENSE](LICENSE).
