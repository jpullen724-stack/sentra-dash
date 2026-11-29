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
| **Turn-by-turn** | Start guidance in the dash: turn banner, next-turn preview, spoken prompts at ~0.25 mi and ~90 m out, off-route detection with auto-reroute, arrival call-out. |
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

## Why not Google Maps?

Google's own terms rule it out for this specific use: section 3.2.1(f) of the Google Maps
Platform Terms, **"No Use in Embedded Vehicle Systems"**, forbids using Google Maps core
services in "an in-dashboard automotive infotainment system" that lets people request driving
directions. It also needs an API key on a billing account (10,000 free map loads and routes a
month, card on file). The one legitimate Google route is the **Google Maps app itself**, which
is why the route card hands off to it — that version has live traffic, lane guidance and its
own voice, and it costs nothing.

Everything the dash does with maps is OpenStreetMap + OSRM instead: no key, no billing, no
restriction.

## Navigation and the voice

Pick a destination, then **Start guidance**. The banner at the top of the map shows the next
turn, the distance and the one after it. The dash speaks two prompts per turn — a long one
around 0.25 mi / 400 m out, a short one at about 90 m — and reroutes itself if you leave the
line. The voice comes from iPadOS, so any voice you have installed works; choose one in
**Systems → Setup → Navigation voice**.

### Custom voices

A web page can only reach the system speech synthesiser, so a voice of your own has to arrive
as audio. Three practical routes, cheapest first:

1. **Record yourself.** Read the clip list below into Voice Memos, export as mp3, drop them in
   `voice/`. Adds a personal, radio-operator feel and costs nothing.
2. **Clone yourself offline.** Run XTTS-v2 or a Piper model on this PC, feed it 30 seconds of
   your voice, and generate the same clip list. Free, local, no account.
3. **Cloud cloning (ElevenLabs, Fish Audio, Resemble).** Upload a sample, download the clips.
   ElevenLabs' instant cloning starts at $5/mo. Keep the API out of this repo — pre-generate
   the clips and commit the mp3s, or put a Cloudflare Worker in front of the API if you want
   it live.

The clip names the dash asks for are the atomic parts of a prompt, so the set stays small:

```
in, 100, 200, 300, 400, 500, 800, 0.2, 0.3, 0.5, 1.0
feet, miles, metres, kilometres
straight, turn-left, turn-right, u-turn, roundabout, arrive,
merge-left, merge-right, keep-left, keep-right
```

Register them in `voice/clips.json`:

```json
{
  "base": "voice/",
  "clips": {
    "in": "in.mp3",
    "400": "400.mp3",
    "feet": "feet.mp3",
    "turn-right": "turn-right.mp3",
    "arrive": "arrive.mp3"
  }
}
```

A prompt plays clip by clip when every piece exists; if one is missing it falls back to the
system voice for that whole sentence. Because clips can't invent a street name, the clip-pack
voice says "turn right" instead of "turn right onto Pike Street" — the trade for having your
own voice. Delete `voice/clips.json` to go back to the system voice.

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
js/guide.js           turn-by-turn matching, prompts, off-route detection
js/voice.js           speech synthesis and voice packs
js/trip.js            trip computer and odometer
js/media.js           IndexedDB library, ID3 tags, player, Media Session
js/telemetry.js       OBD bridge polling and sample data
js/ui.js              clock, sheets, speed ladder, compass ribbon, wake lock
js/format.js          units and time formatting
js/settings.js        localStorage settings
sw.js                 offline cache
manifest.webmanifest  home-screen install
vendor/               Leaflet 1.9.4, Saira variable font
voice/                optional custom voice pack (clips.json + mp3s)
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
