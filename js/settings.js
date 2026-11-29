const KEY = "sentra.settings.v1";

const DEFAULTS = {
  units: "mi",
  awake: true,
  telemetryUrl: "",
  demo: false,
  oilAt: 0,
  voiceURI: "",
  voiceRate: 0.98,
};

let cache = null;

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
    return { ...DEFAULTS, ...raw };
  } catch {
    return { ...DEFAULTS };
  }
}

export function settings() {
  if (!cache) cache = load();
  return cache;
}

export function save(patch) {
  Object.assign(settings(), patch);
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* private mode: keep in memory */
  }
  return cache;
}

export function clearAll() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
  cache = { ...DEFAULTS };
  return cache;
}
