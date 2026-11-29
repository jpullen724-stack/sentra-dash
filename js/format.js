const M_PER_MILE = 1609.344;
const M_PER_FOOT = 0.3048;

export const MPS_TO_MPH = 2.2369363;
export const MPS_TO_KPH = 3.6;

export function speedValue(mps, units) {
  if (mps == null || !Number.isFinite(mps)) return 0;
  return Math.max(0, Math.round(units === "km" ? mps * MPS_TO_KPH : mps * MPS_TO_MPH));
}

export function speedUnit(units) {
  return units === "km" ? "km/h" : "mph";
}

export function distanceValue(meters, units) {
  if (!Number.isFinite(meters)) return 0;
  return units === "km" ? meters / 1000 : meters / M_PER_MILE;
}

/** Short distance, switching to feet/metres when the number would read as 0.0. */
export function distShort(meters, units) {
  if (!Number.isFinite(meters) || meters < 0) return "—";
  if (units === "km") {
    if (meters < 180) return `${Math.round(meters / 10) * 10} m`;
    return `${(meters / 1000).toFixed(meters < 9500 ? 1 : 0)} km`;
  }
  if (meters < 200) return `${Math.round(meters / M_PER_FOOT / 10) * 10} ft`;
  return `${(meters / M_PER_MILE).toFixed(meters < 15289 ? 1 : 0)} mi`;
}

/** Always in whole units, for odometers and trip totals. */
export function distLong(meters, units) {
  const v = distanceValue(meters, units);
  return `${v.toFixed(v < 100 ? 1 : 0)} ${units === "km" ? "km" : "mi"}`;
}

/** Distance phrased for speech: "in 400 metres", "in 0.3 miles". */
export function spokenDistance(meters, units) {
  if (!Number.isFinite(meters) || meters <= 0) return "now";
  if (units === "km") {
    if (meters < 1000) return `in ${Math.max(50, Math.round(meters / 50) * 50)} metres`;
    return `in ${(meters / 1000).toFixed(1)} kilometres`;
  }
  const feet = meters / 0.3048;
  if (feet < 1000) return `in ${Math.max(100, Math.round(feet / 100) * 100)} feet`;
  return `in ${(meters / 1609.344).toFixed(1)} miles`;
}

/** The number alone, for building clip packs: "400" / "0.3". */
export function spokenDistanceValue(meters, units) {
  if (units === "km") {
    if (meters < 1000) return String(Math.max(50, Math.round(meters / 50) * 50));
    return (meters / 1000).toFixed(1);
  }
  const feet = meters / 0.3048;
  if (feet < 1000) return String(Math.max(100, Math.round(feet / 100) * 100));
  return (meters / 1609.344).toFixed(1);
}

export function spokenDistanceUnit(meters, units) {
  if (units === "km") return meters < 1000 ? "metres" : "kilometres";
  return meters / 0.3048 < 1000 ? "feet" : "miles";
}

export function duration(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Duration in the "11 min" / "1 hr 12 min" form used on route cards. */export function durationShort(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const mins = Math.round(seconds / 60);
  if (mins < 1) return "<1 min";
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

export function clockTime(date = new Date()) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}
