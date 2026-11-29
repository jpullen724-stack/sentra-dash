import { settings, save, clearAll } from "./settings.js";
import { speedValue, speedUnit, distLong, distanceValue, duration, clamp } from "./format.js";
import { startGeo, startCompass } from "./geo.js";
import * as mapApi from "./map.js";
import { createTrip } from "./trip.js";
import { createNav } from "./nav.js";
import { createMedia } from "./media.js";
import { createTelemetry } from "./telemetry.js";
import { createVoice } from "./voice.js";
import { createGuide } from "./guide.js";
import * as ui from "./ui.js";

const $ = (id) => document.getElementById(id);

const CARDINALS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const cardinal = (d) =>
  Number.isFinite(d) ? CARDINALS[Math.round((((d % 360) + 360) % 360) / 45) % 8] : "";

let lastFix = null;
let compassHeading = null;
let compassOn = false;
let geoFixTimer = null;

/* ─────────────────────────── boot ─────────────────────────── */

const boot = settings();

ui.initSheets();
ui.initTabs();
ui.initClock();
ui.initFullscreen();
ui.buildLadder(boot.units);
ui.buildCompass();
ui.watchVisibilityForWakeLock();

$("speedUnit").textContent = speedUnit(boot.units);

mapApi.initMap({
  onUserPan: setFollowUI,
  onTileError: () => ui.toast("Map tiles aren't loading. Check the connection.", 3600),
});

/* ─────────────────────────── trip ─────────────────────────── */

const trip = createTrip({ onUpdate: renderTrip });

function renderTrip() {
  const s = trip.snapshot();
  const units = settings().units;
  const u = units === "km" ? "km" : "mi";

  $("tripDist").textContent = distLong(s.dist, units);
  $("tripMoving").textContent = duration(s.movingMs);
  $("tripAvg").textContent = `${speedValue(s.avgMps, units)} ${speedUnit(units)}`;
  $("tripMax").textContent = `${speedValue(s.maxMps, units)} ${speedUnit(units)}`;
  $("odoTotal").textContent = distLong(s.odo, units);
  $("statusOdo").textContent = distLong(s.dist, units);
  $("statusTime").textContent = duration(s.movingMs);

  renderOil(s.odo, u);
}

function renderOil(odoMeters, u) {
  const target = Number(settings().oilAt) || 0;
  const due = $("oilDue");
  if (!target) {
    due.textContent = u;
    return;
  }
  const remaining = target - distanceValue(odoMeters, settings().units);
  due.textContent =
    remaining >= 0
      ? `in ${Math.round(remaining).toLocaleString()} ${u}`
      : `overdue ${Math.round(-remaining).toLocaleString()} ${u}`;
  due.classList.toggle("is-due", remaining < 0);
}

/* ─────────────────────────── media ─────────────────────────── */

const media = createMedia({ toast: ui.toast });

document.addEventListener("media:closelist", () => ui.closeSheets());

$("queuePos").addEventListener("click", () => {
  ui.openSheet("sheetTracks");
});

/* ─────────────────────────── engine data ─────────────────────────── */

const telemetry = createTelemetry({
  getUrl: () => settings().telemetryUrl,
  getSpeed: () => lastFix?.speed ?? 0,
  onSample: renderEngine,
  onStatus: renderEngineStatus,
});

function bar(id, pct) {
  const el = $(id);
  if (el) el.style.width = `${clamp(pct, 0, 100)}%`;
}

function renderEngine(sample) {
  if (!sample) {
    for (const [v, b] of [
      ["gRpm", "gRpmBar"],
      ["gCool", "gCoolBar"],
      ["gFuel", "gFuelBar"],
      ["gVolt", "gVoltBar"],
    ]) {
      $(v).textContent = "—";
      bar(b, 0);
    }
    return;
  }

  const rpm = sample.rpm;
  $("gRpm").textContent = rpm == null ? "—" : Math.round(rpm).toLocaleString();
  bar("gRpmBar", rpm == null ? 0 : (rpm / 6500) * 100);

  const cool = sample.coolantC;
  $("gCool").textContent = cool == null ? "—" : `${Math.round(cool)}°C`;
  bar("gCoolBar", cool == null ? 0 : (cool / 120) * 100);
  $("gCool").closest(".gauge").classList.toggle("is-alert", cool != null && cool > 108);

  const fuel = sample.fuelPct;
  $("gFuel").textContent = fuel == null ? "—" : `${Math.round(fuel)}%`;
  bar("gFuelBar", fuel ?? 0);

  const volts = sample.volts;
  $("gVolt").textContent = volts == null ? "—" : `${volts.toFixed(1)} V`;
  bar("gVoltBar", volts == null ? 0 : ((volts - 10) / 6) * 100);
  $("gVolt").closest(".gauge").classList.toggle("is-alert", volts != null && volts < 11.8);
}

function renderEngineStatus(status, message) {
  const box = $("engineStatus");
  box.dataset.state = status;
  $("engineStatusText").textContent = message;
  $("btnDemo").textContent = settings().demo ? "Stop sample data" : "Preview with sample data";
}

telemetry.configure({ url: boot.telemetryUrl, demo: boot.demo });

/* ─────────────────────────── navigation ─────────────────────────── */

const voice = createVoice({ getSettings: settings, save });

const guide = createGuide({
  getFix: () => lastFix,
  voice,
  getUnits: () => settings().units,
  toast: ui.toast,
  onUpdate: renderGuide,
  onEnd: endGuidance,
  onOffRoute: (fix) => {
    ui.toast("Off route — recalculating");
    nav.reroute(fix);
  },
});

const nav = createNav({
  getFix: () => lastFix,
  mapApi,
  getUnits: () => settings().units,
  onRoute: (route) => {
    if (guide.active) guide.setRoute(route);
  },
});

function renderGuide(g) {
  const banner = $("guide");
  if (!g) {
    banner.hidden = true;
    $("stage").classList.remove("is-guiding");
    return;
  }
  $("stage").classList.add("is-guiding");
  banner.hidden = false;
  $("guideDist").textContent = g.distText;
  $("guideText").textContent = g.text;
  $("guideNext").textContent = g.next
    ? `then ${g.next.distText} · ${g.next.text}`
    : `${g.remainingText} · ${g.etaText} left`;
  $("guideIconUse").setAttribute("href", `#i-${g.icon}`);
}

function startGuidance() {
  const route = nav.route;
  if (!route) return;
  if (!guide.start(route)) return;
  mapApi.setFollow(true);
  setFollowUI(true);
  ui.closeSheets();
}

function endGuidance(arrived) {
  $("guide").hidden = true;
  $("stage").classList.remove("is-guiding");
  if (arrived) {
    ui.toast("You have arrived");
    nav.clearRoute();
  }
}

function paintMute() {
  $("btnMute").setAttribute("aria-pressed", String(voice.muted));
  $("muteIcon").setAttribute("href", voice.muted ? "#i-mute" : "#i-volume");
}

function renderVoiceList() {
  const sel = $("voiceSelect");
  if (!sel) return;
  const current = settings().voiceURI || "";
  const list = voice.voices.filter((v) => v.lang.toLowerCase().startsWith("en")).slice(0, 24);
  const pool = list.length ? list : voice.voices.slice(0, 24);
  sel.replaceChildren();
  const none = document.createElement("option");
  none.value = "";
  none.textContent = "System default";
  sel.append(none);
  for (const v of pool) {
    const opt = document.createElement("option");
    opt.value = v.voiceURI;
    opt.textContent = `${v.name} — ${v.lang}`;
    sel.append(opt);
  }
  sel.value = current;
  $("voiceNote").textContent = voice.voices.length
    ? `${voice.voices.length} voices on this iPad. Add more in Settings › Accessibility › Spoken Content.`
    : "No voices yet — iPadOS may still be loading them.";
}

document.addEventListener("voice:voices", renderVoiceList);

/* ─────────────────────────── gps ─────────────────────────── */

function setFollowUI(following) {
  const btn = $("btnFollow");
  btn.setAttribute("aria-pressed", String(following));
  $("followText").textContent = following ? "Following" : "Free look";
}

function handleFix(fix) {
  lastFix = fix;
  mapApi.updateFix(fix);
  trip.onFix(fix);
  renderTrip();

  const units = settings().units;
  const v = speedValue(fix.speed, units);
  $("speedValue").textContent = v;
  $("speedUnit").textContent = speedUnit(units);

  const dir = cardinal(fix.heading);
  const acc = Number.isFinite(fix.accuracy) ? Math.round(fix.accuracy) : null;
  if (fix.speed < 0.7) {
    $("speedSub").textContent = dir ? `Standing · ${dir}` : "Standing";
  } else {
    $("speedSub").textContent = [dir, acc != null ? `±${acc} m` : null].filter(Boolean).join(" · ");
  }

  ui.setLadder(v, speedValue(trip.snapshot().maxMps, units));
  ui.setCompass(compassOn ? compassHeading ?? fix.heading : fix.heading);

  nav.maybeRoute(fix);
  guide.update(fix);

  if (geoFixTimer) {
    clearTimeout(geoFixTimer);
    geoFixTimer = null;
  }
  ui.hideNotice();
}

startGeo({
  onFix: handleFix,
  onStatus: (state, accuracy) => {
    if (state === "live") {
      ui.setGpsState("live", accuracy != null ? `GPS ±${Math.round(accuracy)} m` : "GPS locked");
    } else if (state === "weak") {
      ui.setGpsState("weak", accuracy != null ? `GPS ±${Math.round(accuracy)} m` : "Weak GPS");
    } else {
      ui.setGpsState("off", "No GPS");
    }
  },
  onError: (err) => {
    ui.setGpsState("off", "No GPS");
    if (err?.code === 1) {
      ui.showNotice(
        "Location is off",
        "Settings › Privacy & Security › Location Services, then allow location for Safari.",
      );
    } else {
      ui.showNotice("No location yet", "Waiting for a fix. Open sky helps.");
    }
  },
});

geoFixTimer = setTimeout(() => {
  if (lastFix) return;
  ui.showNotice(
    "No GPS fix",
    "A Wi-Fi-only iPad has no GPS chip. It can still place you by network, but speed and heading need a GPS receiver — or use your iPhone's hotspot and tag along.",
  );
}, 14000);

/* ─────────────────────────── controls ─────────────────────────── */

$("btnNav").addEventListener("click", () => nav.open());
$("btnSystems").addEventListener("click", () => ui.openSheet("sheetSystems"));

$("btnFollow").addEventListener("click", () => {
  const next = !mapApi.isFollowing();
  mapApi.setFollow(next);
  setFollowUI(next);
  if (next && lastFix) mapApi.recenter(lastFix);
});

$("btnZoomIn").addEventListener("click", () => mapApi.zoomBy(1));
$("btnZoomOut").addEventListener("click", () => mapApi.zoomBy(-1));

$("btnResetTrip").addEventListener("click", () => {
  trip.resetTrip();
  renderTrip();
  ui.toast("Trip reset");
});

$("btnResetOdo").addEventListener("click", () => {
  trip.resetOdo();
  renderTrip();
  ui.toast("Odometer reset");
});

$("oilAt").addEventListener("change", (e) => {
  const raw = Number(e.target.value);
  save({ oilAt: Number.isFinite(raw) && raw > 0 ? raw : 0 });
  renderTrip();
});

$("btnCompass").addEventListener("click", async () => {
  if (compassOn) {
    ui.toast("Compass is already on");
    return;
  }
  const ok = await startCompass((heading) => {
    compassHeading = heading;
    ui.setCompass(heading);
  });
  if (ok) {
    compassOn = true;
    $("btnCompass").textContent = "On";
    ui.toast("Compass on");
  } else {
    ui.toast("Compass needs permission in Settings › Safari.");
  }
});

$("btnStart").addEventListener("click", startGuidance);

$("btnEndGuide").addEventListener("click", () => {
  voice.stop();
  guide.stop();
  endGuidance(false);
});

$("btnMute").addEventListener("click", () => {
  voice.toggleMuted();
  paintMute();
  if (!voice.muted) voice.say("Voice on.", null);
});

$("voiceSelect").addEventListener("change", (e) => {
  save({ voiceURI: e.target.value });
  voice.say("In 400 feet, turn right onto Main Street.");
});

$("btnVoiceTest").addEventListener("click", () => {
  voice.say("In 400 feet, turn right onto Main Street, then you have arrived.");
});

$("btnDemo").addEventListener("click", () => {
  const next = !settings().demo;
  save({ demo: next });
  telemetry.configure({ url: settings().telemetryUrl, demo: next });
  ui.toast(next ? "Showing sample engine data" : "Sample data off");
});

/* ─────────────────────────── settings ─────────────────────────── */

ui.initSeg("segUnits", "units", (value) => {
  save({ units: value });
  ui.buildLadder(value);
  $("speedUnit").textContent = speedUnit(value);
  if (lastFix) {
    const v = speedValue(lastFix.speed, value);
    $("speedValue").textContent = v;
    ui.setLadder(v, speedValue(trip.snapshot().maxMps, value));
  }
  renderTrip();
});

ui.initSeg("segAwake", "awake", async (value) => {
  const on = value === "1";
  save({ awake: on });
  const ok = await ui.setWakeLock(on);
  if (on && !ok) ui.toast("This iPad won't hold the screen awake. Check Settings › Display.");
});

$("telemetryUrl").addEventListener("change", (e) => {
  const url = e.target.value.trim();
  save({ telemetryUrl: url });
  telemetry.configure({ url, demo: settings().demo });
});

$("btnClearData").addEventListener("click", async () => {
  const sure = window.confirm(
    "Erase the saved playlist, trip, odometer and settings from this iPad?",
  );
  if (!sure) return;
  clearAll();
  await media.clearLibrary();
  try {
    localStorage.removeItem("sentra.trip.v1");
    localStorage.removeItem("sentra.recents.v1");
  } catch {}
  ui.toast("Saved data cleared");
  setTimeout(() => location.reload(), 700);
});

/* reflect stored settings in the panel */
(function paintSettings() {
  const s = settings();
  document
    .querySelectorAll("#segUnits [data-units]")
    .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.units === s.units)));
  document
    .querySelectorAll("#segAwake [data-awake]")
    .forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.awake === "1") === s.awake)));
  $("telemetryUrl").value = s.telemetryUrl || "";
  if (s.oilAt) $("oilAt").value = String(s.oilAt);
  $("btnDemo").textContent = s.demo ? "Stop sample data" : "Preview with sample data";
})();

renderTrip();
if (boot.awake) ui.setWakeLock(true);

renderVoiceList();
paintMute();
voice.loadPack();
document.addEventListener("voice:pack", (e) => {
  if (e.detail?.count) ui.toast(`Voice pack loaded · ${e.detail.count} clips`);
});

/* ─────────────────────────── housekeeping ─────────────────────────── */

window.addEventListener("resize", () => mapApi.invalidate());
window.addEventListener("orientationchange", () => setTimeout(() => mapApi.invalidate(), 320));

window.addEventListener("online", () => ($("statusNet").textContent = "Online"));
window.addEventListener("offline", () => ($("statusNet").textContent = "Offline"));

/* the worker makes updates sticky while developing, so leave it out locally */
const isLocal = ["localhost", "127.0.0.1", ""].includes(location.hostname);
if ("serviceWorker" in navigator && !isLocal) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

setFollowUI(true);

// the shell is built by now; the splash only covers the first paint
$("boot").classList.add("boot--done");
