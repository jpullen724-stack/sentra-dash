const POLL_MS = 2000;
const TIMEOUT_MS = 3500;

function pick(obj, keys) {
  for (const k of keys) {
    const v = obj?.[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

export function normalise(raw) {
  if (!raw || typeof raw !== "object") return null;
  const sample = {
    rpm: pick(raw, ["rpm", "RPM", "engineRpm", "engine_rpm"]),
    coolantC: pick(raw, ["coolantC", "coolant", "coolantTemp", "coolant_c"]),
    fuelPct: pick(raw, ["fuelPct", "fuel", "fuelLevel", "fuel_level"]),
    volts: pick(raw, ["volts", "batteryV", "voltage", "battery"]),
    loadPct: pick(raw, ["loadPct", "load", "engineLoad", "engine_load"]),
    speedKph: pick(raw, ["speedKph", "speed", "kph"]),
  };
  const any = Object.values(sample).some((v) => v != null);
  return any ? sample : null;
}

export function createTelemetry({ getUrl, getSpeed, onSample, onStatus }) {
  let url = "";
  let demo = false;
  let timer = null;
  let demoPhase = 0;
  let inFlight = null;
  let failures = 0;

  function emit(sample, status, message) {
    onStatus?.(status, message);
    onSample?.(sample);
  }

  function makeDemo() {    demoPhase += POLL_MS / 1000;
    const mps = Math.max(0, getSpeed?.() || 0);
    const mph = mps * 2.2369363;

    let rpm;
    if (mph < 1) rpm = 800 + Math.sin(demoPhase * 2.1) * 35;
    else {
      const gear = mph < 18 ? 1 : mph < 32 ? 2 : mph < 50 ? 3 : 4;
      const band = [0, 18, 32, 50, 75][gear];
      rpm = 1200 + (mph - band) * 145 + Math.sin(demoPhase * 1.7) * 60;
    }
    rpm = Math.max(680, Math.min(6200, rpm));

    return {
      rpm,
      coolantC: 88 - Math.max(0, 70 - demoPhase) * 0.78 + Math.sin(demoPhase * 0.09) * 2.2,
      fuelPct: Math.max(8, 64 - demoPhase * 0.004),
      volts: 14.15 + Math.sin(demoPhase * 0.6) * 0.12,
      loadPct: Math.min(96, Math.max(6, (rpm / 6200) * 100 + 8)),
      speedKph: mps * 3.6,
    };
  }

  async function poll() {
    inFlight?.abort();
    const ctl = new AbortController();
    inFlight = ctl;
    const kill = setTimeout(() => ctl.abort(), TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        signal: ctl.signal,
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error(String(res.status));
      const sample = normalise(await res.json());
      if (!sample) throw new Error("no readings");
      failures = 0;
      emit(sample, "live", "Live from the bridge");
    } catch {
      failures += 1;
      if (failures >= 2) emit(null, "error", "Bridge not responding");
    } finally {
      clearTimeout(kill);
      inFlight = null;
    }
  }

  function start() {
    stop();
    if (demo) {
      emit(makeDemo(), "demo", "Sample data — not your engine");
      timer = setInterval(() => emit(makeDemo(), "demo", "Sample data — not your engine"), POLL_MS);
      return;
    }
    if (!url) {
      emit(null, "none", "No data source");
      return;
    }
    poll();
    timer = setInterval(poll, POLL_MS);
  }

  function stop() {
    clearInterval(timer);
    timer = null;
    inFlight?.abort();
    inFlight = null;
  }

  return {
    configure({ url: nextUrl, demo: on }) {
      url = (nextUrl || "").trim();
      demo = !!on;
      failures = 0;
      start();
    },
    refresh: start,
    stop,
  };
}
