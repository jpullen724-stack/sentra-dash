import { haversine } from "./geo.js";

const PUCK_SVG = `
<svg viewBox="0 0 32 32" aria-hidden="true">
  <path d="M16 3.5 27 27.5 16 22.6 5 27.5 16 3.5Z"
        fill="#eef3f7" stroke="#ffae2b" stroke-width="1.5" stroke-linejoin="round"/>
</svg>`;

const TILE_URL = "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png";
const ATTRIB =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> ' +
  '&copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>';

let map = null;
let puck = null;
let puckArrow = null;
let accuracyCircle = null;
let trailLine = null;
let trailPts = [];
let casingLine = null;
let routeLine = null;
let follow = true;
let centeredOnce = false;
let lastHeading = 0;
let tileErrors = 0;

const el = (id) => document.getElementById(id);

export function initMap({ onUserPan, onTileError } = {}) {
  map = L.map("map", {
    zoomControl: false,
    attributionControl: true,
    preferCanvas: true,
    worldCopyJump: false,
    zoomAnimation: true,
    fadeAnimation: true,
    inertia: true,
  }).setView([39.5, -98.35], 4);

  L.tileLayer(TILE_URL, {
    subdomains: "abcd",
    maxZoom: 20,
    maxNativeZoom: 20,
    attribution: ATTRIB,
    detectRetina: false,
  })
    .on("tileerror", () => {
      tileErrors += 1;
      if (tileErrors === 6) onTileError?.();
    })
    .addTo(map);

  trailLine = L.polyline([], {
    color: "#ffae2b",
    weight: 2,
    opacity: 0.5,
    lineCap: "round",
    lineJoin: "round",
    interactive: false,
  }).addTo(map);

  accuracyCircle = L.circle([0, 0], {
    radius: 0,
    color: "#ffae2b",
    weight: 1,
    opacity: 0.45,
    fillColor: "#ffae2b",
    fillOpacity: 0.07,
    interactive: false,
  });

  puck = L.marker([0, 0], {
    icon: L.divIcon({
      className: "puck-wrap",
      html: `<div class="puck"><div class="puck__ring"></div><div class="puck__arrow">${PUCK_SVG}</div></div>`,
      iconSize: [52, 52],
      iconAnchor: [26, 26],
    }),
    zIndexOffset: 800,
    interactive: false,
    keyboard: false,
  });

  const arrowEl = puck.getElement();
  puckArrow = arrowEl?.querySelector(".puck__arrow") ?? null;

  map.on("dragstart", () => {
    if (follow) {
      follow = false;
      onUserPan?.(false);
    }
  });

  map.on("click", () => {
    // a tap on the map is a wish to look around
    if (follow) {
      follow = false;
      onUserPan?.(false);
    }
  });

  return map;
}

export function updateFix(fix, { animate = true } = {}) {
  if (!map) return;
  const ll = [fix.lat, fix.lon];

  if (!centeredOnce) {
    centeredOnce = true;
    map.setView(ll, 16, { animate: false });
    puck.setLatLng(ll).addTo(map);
    accuracyCircle.setLatLng(ll).setRadius(fix.accuracy ?? 0).addTo(map);
  } else {
    puck.setLatLng(ll);
    accuracyCircle.setLatLng(ll).setRadius(Math.min(fix.accuracy ?? 0, 500));
  }

  if (fix.heading != null && (fix.speed ?? 0) > 0.7) lastHeading = fix.heading;
  if (!puckArrow) puckArrow = puck.getElement()?.querySelector(".puck__arrow") ?? null;
  if (puckArrow) puckArrow.style.transform = `rotate(${lastHeading}deg)`;

  // breadcrumb trail
  const last = trailPts[trailPts.length - 1];
  if (!last || haversine({ lat: last[0], lon: last[1] }, { lat: ll[0], lon: ll[1] }) > 9) {
    trailPts.push(ll);
    if (trailPts.length > 4000) trailPts.splice(0, 1000);
    trailLine.setLatLngs(trailPts);
  }

  if (follow) {
    map.panTo(ll, { animate, duration: 0.8, easeLinearity: 0.35 });
  }
}

export function setFollow(value) {
  follow = !!value;
  return follow;
}

export function isFollowing() {
  return follow;
}

export function zoomBy(delta) {
  map?.setZoom(map.getZoom() + delta, { animate: true });
}

export function showRoute(latlngs) {
  clearRoute();
  casingLine = L.polyline(latlngs, {
    color: "#05070a",
    weight: 9,
    opacity: 0.85,
    lineCap: "round",
    lineJoin: "round",
    interactive: false,
  }).addTo(map);
  routeLine = L.polyline(latlngs, {
    color: "#ffae2b",
    weight: 5,
    opacity: 0.95,
    lineCap: "round",
    lineJoin: "round",
    interactive: false,
  }).addTo(map);
}

export function clearRoute() {
  if (casingLine) map.removeLayer(casingLine);
  if (routeLine) map.removeLayer(routeLine);
  casingLine = routeLine = null;
}

export function fitRoute(latlngs) {
  if (!map || !latlngs?.length) return;
  map.fitBounds(L.latLngBounds(latlngs), {
    paddingTopLeft: [44, 96],
    paddingBottomRight: [44, 152],
    animate: true,
  });
}

export function recenter(fix) {
  if (!map || !fix) return;
  centeredOnce = true;
  puck.setLatLng([fix.lat, fix.lon]).addTo(map);
  map.setView([fix.lat, fix.lon], Math.max(map.getZoom(), 16), { animate: true });
}

export function invalidate() {
  map?.invalidateSize({ animate: false });
}
