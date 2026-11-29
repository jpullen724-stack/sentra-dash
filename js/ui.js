const $ = (id) => document.getElementById(id);

/* ─────────────────────────── toast ─────────────────────────── */

let toastTimer = null;
export function toast(message, ms = 2600) {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("is-on"), ms);
}

/* ─────────────────────────── sheets ─────────────────────────── */

const SHEETS = ["sheetNav", "sheetSystems", "sheetTracks"];
let sheetStack = [];

export function openSheet(id) {
  const target = $(id);
  if (!target) return;
  for (const other of SHEETS) {
    if (other !== id) $(other)?.setAttribute("hidden", "");
  }
  target.removeAttribute("hidden");
  $("scrim").removeAttribute("hidden");
  if (!sheetStack.includes(id)) sheetStack.push(id);

  const input = target.querySelector("input, .result, button");
  if (input && !target.querySelector("input:focus")) {
    // avoid stealing focus from the search field on iOS
    if (!target.querySelector(".search")) input.focus({ preventScroll: true });
  }
}

export function closeSheets() {
  for (const id of SHEETS) $(id)?.setAttribute("hidden", "");
  $("scrim")?.setAttribute("hidden", "");
  sheetStack = [];
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  document.dispatchEvent(new CustomEvent("sheets:closed"));
}

export function initSheets() {
  $("scrim").addEventListener("click", closeSheets);
  document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", closeSheets));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sheetStack.length) closeSheets();
  });
  initKeyboardOffset();
}

/* keep sheets above the on-screen keyboard: the layout viewport does not
   shrink when iOS shows it, but the visual viewport does */
function initKeyboardOffset() {
  const vv = window.visualViewport;
  if (!vv) return;
  const apply = () => {
    const hidden = Math.max(0, window.innerHeight - (vv.height + vv.offsetTop));
    document.documentElement.style.setProperty("--kb", `${Math.round(hidden)}px`);
  };
  vv.addEventListener("resize", apply);
  vv.addEventListener("scroll", apply);
  apply();
}

/* ─────────────────────────── tabs ─────────────────────────── */

export function initTabs() {
  const tabs = document.querySelectorAll(".tab");
  const panes = document.querySelectorAll(".pane");
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const name = tab.dataset.tab;
      tabs.forEach((t) => t.setAttribute("aria-selected", String(t === tab)));
      panes.forEach((p) => {
        if (p.dataset.pane === name) p.removeAttribute("hidden");
        else p.setAttribute("hidden", "");
      });
    });
  });
}

export function selectTab(name) {
  document.querySelector(`.tab[data-tab="${name}"]`)?.click();
}

/* ─────────────────────────── segmented ─────────────────────────── */

export function initSeg(containerId, attribute, onPick) {
  const box = $(containerId);
  if (!box) return;
  box.addEventListener("click", (e) => {
    const btn = e.target.closest(`[data-${attribute}]`);
    if (!btn) return;
    box.querySelectorAll(`[data-${attribute}]`).forEach((b) =>
      b.setAttribute("aria-pressed", String(b === btn)),
    );
    onPick(btn.getAttribute(`data-${attribute}`));
  });
}

/* ─────────────────────────── clock ─────────────────────────── */

export function initClock() {
  const clock = $("clock");
  const date = $("date");
  let lastMinute = null;

  const paintDate = () => {
    try {
      date.textContent = new Intl.DateTimeFormat(undefined, {
        weekday: "short",
        day: "numeric",
        month: "short",
      }).format(new Date());
    } catch {}
  };

  function tick() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    if (mm !== lastMinute || clock.textContent === "--:--") {
      lastMinute = mm;
      clock.textContent = `${hh}:${mm}`;
      paintDate();
    }
  }

  tick();
  setInterval(tick, 1000);
}

/* ─────────────────────────── speed ladder ─────────────────────────── */

let ladderScale = { max: 120, step: 10, label: 40, unit: "mph" };

export function buildLadder(units) {
  const host = $("ladder");
  if (!host) return;
  host.replaceChildren();

  ladderScale =
    units === "km"
      ? { max: 190, step: 10, label: 60, unit: "km/h" }
      : { max: 120, step: 10, label: 40, unit: "mph" };

  for (let v = 0; v <= ladderScale.max; v += ladderScale.step) {
    const pct = (v / ladderScale.max) * 100;
    const tick = document.createElement("div");
    tick.className = "ladder__tick" + (v % ladderScale.label === 0 ? " ladder__tick--major" : "");
    tick.style.bottom = `${pct}%`;
    host.append(tick);

    if (v % ladderScale.label === 0 && v > 0) {
      const label = document.createElement("span");
      label.className = "ladder__label";
      label.style.bottom = `${pct}%`;
      label.textContent = String(v);
      host.append(label);
    }
  }

  const fill = document.createElement("div");
  fill.className = "ladder__fill";
  host.append(fill);

  const maxLine = document.createElement("div");
  maxLine.className = "ladder__max";
  host.append(maxLine);

  const marker = document.createElement("div");
  marker.className = "ladder__marker";
  host.append(marker);
}

export function setLadder(value, maxValue) {
  const host = $("ladder");
  if (!host) return;
  const max = ladderScale.max;
  const pos = Math.max(0, Math.min(100, (value / max) * 100));
  host.style.setProperty("--pos", `${pos}%`);

  const maxLine = host.querySelector(".ladder__max");
  if (maxLine) {
    if (Number.isFinite(maxValue) && maxValue > 1) {
      maxLine.style.setProperty("--max-pos", `${Math.min(100, (maxValue / max) * 100)}%`);
      maxLine.classList.add("is-set");
    } else {
      maxLine.classList.remove("is-set");
    }
  }
}

export function ladderUnit() {
  return ladderScale.unit;
}

/* ─────────────────────────── compass ribbon ─────────────────────────── */

const PX_PER_DEG = 4;
const CARDINALS = { 0: "N", 45: "NE", 90: "E", 135: "SE", 180: "S", 225: "SW", 270: "W", 315: "NW" };
let ribbon = null;
let unwrapped = 0;
let lastRaw = null;

export function buildCompass() {
  ribbon = $("compassRibbon");
  if (!ribbon) return;
  ribbon.replaceChildren();

  for (let deg = -360; deg <= 720; deg += 5) {
    const major = deg % 45 === 0;
    const tick = document.createElement("div");
    tick.className = "compass__tick" + (major ? " compass__tick--major" : "");
    tick.style.left = `${deg * PX_PER_DEG}px`;
    ribbon.append(tick);

    if (major) {
      const label = document.createElement("span");
      label.className = "compass__cardinal";
      label.style.left = `${deg * PX_PER_DEG}px`;
      label.textContent = CARDINALS[((deg % 360) + 360) % 360] ?? "";
      ribbon.append(label);
    }
  }
}

export function setCompass(heading) {
  if (!ribbon || !Number.isFinite(heading)) return;
  if (lastRaw == null) {
    unwrapped = heading;
  } else {
    const delta = ((heading - lastRaw + 540) % 360) - 180;
    unwrapped += delta;
  }
  lastRaw = heading;
  ribbon.style.transform = `translateX(${-unwrapped * PX_PER_DEG}px)`;
}

/* ─────────────────────────── gps state ─────────────────────────── */

export function setGpsState(state, text) {
  const led = $("gpsLed");
  if (!led) return;
  led.dataset.state = state;
  $("gpsText").textContent = text;
}

export function showNotice(title, body) {
  const el = $("notice");
  $("noticeTitle").textContent = title;
  $("noticeBody").textContent = body;
  el.hidden = false;
}

export function hideNotice() {
  $("notice").hidden = true;
}

/* ─────────────────────────── wake lock ─────────────────────────── */

let wakeSentinel = null;

async function acquireWakeLock() {
  if (!("wakeLock" in navigator)) return false;
  try {
    wakeSentinel = await navigator.wakeLock.request("screen");
    wakeSentinel.addEventListener("release", () => {
      wakeSentinel = null;
    });
    return true;
  } catch {
    return false;
  }
}

export async function setWakeLock(on) {
  if (!on) {
    try {
      await wakeSentinel?.release();
    } catch {}
    wakeSentinel = null;
    return false;
  }
  return acquireWakeLock();
}

export function watchVisibilityForWakeLock() {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && $("segAwake")?.querySelector('[data-awake="1"]')?.getAttribute("aria-pressed") === "true") {
      acquireWakeLock();
    }
  });
}

export function wakeLockSupported() {
  return "wakeLock" in navigator;
}

/* ─────────────────────────── fullscreen ─────────────────────────── */

export function initFullscreen() {
  const btn = $("btnFullscreen");
  if (!btn) return;
  const standalone =
    window.navigator.standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches;

  btn.addEventListener("click", async () => {
    const root = document.documentElement;
    if (!root.requestFullscreen) {
      toast(
        standalone
          ? "You're already full screen."
          : "Add this dash to your Home Screen (Share › Add to Home Screen) to hide Safari's bars.",
        4200,
      );
      return;
    }
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await root.requestFullscreen();
    } catch {
      toast("Full screen isn't available here.");
    }
  });
}
