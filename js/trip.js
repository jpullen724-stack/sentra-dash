import { haversine } from "./geo.js";

const KEY = "sentra.trip.v1";
const SAVE_EVERY_MS = 5000;

const EMPTY = { dist: 0, movingMs: 0, maxMps: 0, odo: 0 };

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
    return {
      dist: Number(raw.dist) || 0,
      movingMs: Number(raw.movingMs) || 0,
      maxMps: Number(raw.maxMps) || 0,
      odo: Number(raw.odo) || 0,
    };
  } catch {
    return { ...EMPTY };
  }
}

export function createTrip({ onUpdate } = {}) {
  let state = load();
  let lastFix = null;
  let lastSave = 0;

  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {}
    lastSave = Date.now();
  }

  function snapshot() {
    const hours = state.movingMs / 3_600_000;
    return {
      dist: state.dist,
      movingMs: state.movingMs,
      maxMps: state.maxMps,
      odo: state.odo,
      avgMps: hours > 0 ? state.dist / (state.movingMs / 1000) : 0,
    };
  }

  function onFix(fix) {
    if (!lastFix) {
      lastFix = fix;
      return;
    }
    const dt = (fix.ts - lastFix.ts) / 1000;
    if (dt <= 0 || dt > 20) {
      lastFix = fix;
      return;
    }

    const d = haversine(lastFix, fix);
    const plausible = d < 400 && d / dt < 70;

    if (plausible) {
      state.dist += d;
      state.odo += d;
      if (fix.speed > 1.2) state.movingMs += dt * 1000;
      if (fix.speed > state.maxMps) state.maxMps = fix.speed;
    }

    lastFix = fix;

    if (Date.now() - lastSave > SAVE_EVERY_MS) {
      persist();
      onUpdate?.(snapshot());
    }
  }

  function resetTrip() {
    state.dist = 0;
    state.movingMs = 0;
    state.maxMps = 0;
    lastFix = null;
    persist();
    onUpdate?.(snapshot());
  }

  function resetOdo() {
    state.odo = 0;
    persist();
    onUpdate?.(snapshot());
  }

  window.addEventListener("pagehide", persist);

  return { onFix, snapshot, resetTrip, resetOdo, persist };
}
