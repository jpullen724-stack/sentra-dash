const R = 6371008.8; // mean earth radius, metres
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

export function haversine(a, b) {
  if (!a || !b) return 0;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const la1 = rad(a.lat);
  const la2 = rad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b, degrees clockwise from north. */
export function bearing(a, b) {
  if (!a || !b) return 0;
  const la1 = rad(a.lat);
  const la2 = rad(b.lat);
  const dLon = rad(b.lon - a.lon);
  const y = Math.sin(dLon) * Math.cos(la2);
  const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dLon);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Watches the GPS and hands back a stable fix:
 * { lat, lon, accuracy, speed, heading, altitude, ts }
 * `speed` is m/s and smoothed; `heading` is null until there is one.
 */
export function startGeo({ onFix, onError, onStatus }) {
  if (!("geolocation" in navigator)) {
    onError?.({ code: -1, message: "This device has no location service." });
    return { stop() {} };
  }

  let watchId = null;
  let prev = null;
  let smooth = 0;
  let lastHeading = null;
  let hasFix = false;

  function emit(fix) {
    onFix?.(fix);
  }

  function handle(pos) {
    const c = pos.coords;
    const now = pos.timestamp || Date.now();
    const cur = { lat: c.latitude, lon: c.longitude };

    let rawSpeed = Number.isFinite(c.speed) && c.speed >= 0 ? c.speed : null;
    let course = Number.isFinite(c.heading) && c.heading >= 0 ? c.heading : null;

    if (prev) {
      const dt = (now - prev.ts) / 1000;
      const d = haversine(prev, cur);
      if (rawSpeed == null && dt > 0.35 && dt < 12) {
        // reject jumps bigger than plausible driving speed
        const guess = d / dt;
        if (guess < 75) rawSpeed = guess;
      }
      if (course == null && d > 4 && dt > 0.35) course = bearing(prev, cur);
    }

    let speed = rawSpeed ?? 0;
    smooth = hasFix ? smooth + (speed - smooth) * 0.45 : speed;
    if (smooth < 0.55) smooth = 0;
    if (!hasFix) smooth = speed;

    if (course != null) lastHeading = course;

    prev = { ...cur, ts: now };
    hasFix = true;

    emit({
      lat: cur.lat,
      lon: cur.lon,
      accuracy: c.accuracy ?? null,
      speed: smooth,
      heading: lastHeading,
      altitude: c.altitude ?? null,
      ts: now,
    });

    const acc = c.accuracy ?? 999;
    onStatus?.(acc > 120 ? "weak" : "live", acc);
  }

  function handleError(err) {
    onStatus?.("off");
    onError?.(err);
  }

  watchId = navigator.geolocation.watchPosition(handle, handleError, {
    enableHighAccuracy: true,
    maximumAge: 1000,
    timeout: 25000,
  });

  return {
    stop() {
      if (watchId != null) navigator.geolocation.clearWatch(watchId);
      watchId = null;
    },
  };
}

/**
 * iOS only reveals the compass after a tap. Returns true when it starts
 * streaming headings, false when the device or the user declines.
 */
export async function startCompass(onHeading) {
  if (typeof window.DeviceOrientationEvent === "undefined") return false;

  const DOE = window.DeviceOrientationEvent;
  if (typeof DOE.requestPermission === "function") {
    let answer;
    try {
      answer = await DOE.requestPermission();
    } catch {
      return false;
    }
    if (answer !== "granted") return false;
  }

  const screenAngle = () => {
    const a = window.screen?.orientation?.angle;
    if (Number.isFinite(a)) return a;
    return Number.isFinite(window.orientation) ? window.orientation : 0;
  };

  let smooth = null;
  let last = 0;

  function onEvent(e) {
    let h = null;
    if (Number.isFinite(e.webkitCompassHeading) && e.webkitCompassHeading >= 0) {
      h = e.webkitCompassHeading;
    } else if (Number.isFinite(e.alpha)) {
      h = 360 - e.alpha;
    }
    if (h == null) return;

    h = (h + screenAngle() + 360) % 360;

    if (smooth == null) smooth = h;
    let delta = ((h - smooth + 540) % 360) - 180;
    smooth = (smooth + delta * 0.25 + 360) % 360;

    // the compass is noisy; only publish meaningful movement
    const now = performance.now();
    if (Math.abs(delta) > 0.4 || now - last > 500) {
      last = now;
      onHeading(smooth);
    }
  }

  window.addEventListener("deviceorientation", onEvent, true);
  return true;
}
