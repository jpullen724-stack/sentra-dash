# Sentra Dash

A drive dashboard for a 2016 Nissan Sentra, built to run full screen on an iPad Air
on the dash. Night-dark map, GPS speed, trip computer, a local music player, and
hand-off to Waze, Google Maps or Apple Maps for turn-by-turn.

It is a static web app. No account, no server, no subscription, no build step.
Free to host on GitHub Pages.

![layout](#) <!-- open index.html to see it -->

## What it does

| | |
|---|---|
| **Map** | Live position, heading puck, breadcrumb trail, dark CARTO tiles. Follow mode turns off when you pan, tap "Following" to snap back. |
| **Search + route** | Address and place search via OpenStreetMap (Photon), driving route via OSRM. Shows distance, drive time and arrival time. |
| **Hand-off** | One tap sends the destination to Waze, Google Maps or Apple Maps for voice guidance. The dash keeps the route drawn. |
| **Speed** | Smoothed GPS speed with a 0–120 mph gauge ladder, session top speed, and a compass ribbon. |
| **Trip computer** | Distance, moving time, average, top speed, plus a persistent odometer. Survives reloads. |
| **Music** | Plays audio files you add from the Files app, reads ID3 tags and cover art, and registers with Media Session so the Sentra's steering-wheel and head-unit buttons work over Bluetooth. |
| **Engine data** | Optional. Live RPM / coolant / fuel / volts from an OBD-II bridge you run yourself (see below). |
| **Offline** | A service worker caches the app shell, and map tiles you have already seen, so it still opens without signal. |

## What it can't do, honestly

**Apple Music can't be remote-controlled by a web page.** The Music chip opens the
Music app (`music://`). For a Tesla-style layout, put the dash and Apple Music side by
side with Split View — the audio still goes to the Sentra over Bluetooth, and the car's
own buttons control whatever is playing. The player built into this dash is for files
you keep locally.

**A 2016 Sentra has no remote control of any kind.** No lock, window, climate or
start API, factory or aftermarket. Its Bluetooth link is audio (A2DP) and hands-free
calls (HFP) only. Anything that claims to unlock a 2016 Sentra from an iPad is talking
about a phone-based aftermarket module, not this car.

**A Wi-Fi-only iPad has no GPS chip.** Network location is fine for a city block, not
for speed and heading at 40 mph. Options: a cellular iPad, a Bluetooth GPS receiver
(Garmin GLO, Dual XGPS), or use the dash as a display and let Waze run on your phone.
The dash detects a bad fix and tells you.

## Put it on the iPad

You need it behind HTTPS for location and the service worker. Any of these work:

**GitHub Pages (free, permanent)**

```bash
cd sentra-dash
git init && git add -A && git commit -m "Sentra Dash"
git branch -M main
git remote add origin https://github.com/<you>/sentra-dash.git
git push -u origin main
```

Then **Settings → Pages → Source: Deploy from a branch → main / (root)**.
The URL is `https://<you>.github.io/sentra-dash/` after a minute.

**Netlify / Cloudflare Pages**: drag the `sentra-dash` folder onto their dashboard.
Both have free tiers and give you HTTPS.

**Just testing on this computer**:

```bash
cd sentra-dash
python -m http.server 8123
# open http://localhost:8123
```

Service workers are skipped on localhost, so edits show up on reload.

### On the iPad

1. Open the URL in Safari.
2. Share → **Add to Home Screen**.
3. Launch it from the Home Screen icon (it runs without Safari's bars).
4. Allow location when asked. In **Settings → Safari → Location**, keep it on "Ask" or "Allow".
5. Turn off Auto-Lock or let the dash hold the screen: **Systems → Setup → Keep the screen awake**.

Mount it landscape. The layout is built for a 1180×820 window and reflows in portrait.

## Using it

- **Navigate** — search a place, pick it. The route draws on the map and the card in the
  corner shows time and arrival. Tap Waze/Google/Apple to start voice navigation.
  The route is saved as a recent destination.
- **Music** — tap `+` and pick files from iCloud Drive or On My iPad. Up to 60 tracks,
  48 MB each, stored on the iPad. Tap the track counter to open the playlist.
- **Systems** — trip computer, engine data, units, wake lock, bridge URL.

Volume, climate, lights and locks are the car's own controls. This app is a display.

## Live engine data (optional, advanced)

An ELM327 OBD-II reader can stream real engine data. Two ways to get it into the dash:

1. **Simplest, no bridge:** use a native OBD app (Car Scanner, OBD Fusion) with a BLE or
   Wi-Fi reader. The dash can't read the reader itself — iOS Safari has no Web Bluetooth
   or raw TCP.
2. **The bridge:** run `tools/obd-bridge.py` on a Raspberry Pi that can reach a Wi-Fi
   ELM327, then paste its URL into **Systems → Setup → Engine data bridge URL**.

The catch with Wi-Fi readers: the dongle is its own access point, so a device joined to it
loses internet (and map tiles). The Pi solves this by sitting on the dongle's network and
serving the iPad over Ethernet or its own hotspot. Already-cached tiles still draw offline.

Without any of that, hit **Systems → Engine → Preview with sample data** to see the gauges.

Expected JSON from any bridge you write yourself:

```json
{ "rpm": 812, "coolantC": 88, "fuelPct": 64, "volts": 14.2, "loadPct": 21 }
```

## Files

```
index.html            markup and inline icon sprite
css/styles.css        all styling; design tokens are at the top
js/main.js            wiring
js/geo.js             GPS watch, speed smoothing, compass permission
js/map.js             Leaflet map, puck, trail, routes
js/nav.js             place search, OSRM routing, route card
js/trip.js            trip computer and odometer
js/media.js           IndexedDB library, ID3 tags, player, Media Session
js/telemetry.js       OBD bridge polling and sample data
js/ui.js              clock, sheets, speed ladder, compass ribbon, wake lock
js/format.js          units and time formatting
js/settings.js        localStorage settings
sw.js                 offline cache
manifest.webmanifest  home-screen install
vendor/               Leaflet 1.9.4, Saira variable font
tools/                icon generator, optional OBD bridge
```

## Updating a deployed copy

Bump `VERSION` in `sw.js` (`sentra-v1` → `sentra-v2`) whenever you change files, or the
iPad will keep serving the cached version. Reinstall from the Home Screen only if the icon
itself changes.

## Credits

Map data © OpenStreetMap contributors, tiles by CARTO. Geocoding by Photon (komoot).
Routing by the OSRM demo server — fine for one car, not for a fleet. Typeface: Saira
(SIL Open Font License). Leaflet (BSD-2-Clause).

Personal use. Check local rules about screens in view of the driver before you mount one.
