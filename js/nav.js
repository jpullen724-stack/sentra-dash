import { openSheet, closeSheets, toast } from "./ui.js";
import { distShort, durationShort, clockTime } from "./format.js";
import { haversine } from "./geo.js";

const PHOTON = "https://photon.komoot.io/api/";
const OSRM = "https://router.project-osrm.org/route/v1/driving/";
const RECENTS_KEY = "sentra.recents.v1";

const $ = (id) => document.getElementById(id);

export function createNav({ getFix, mapApi, getUnits, onRoute }) {
  const sheet = $("sheetNav");
  const input = $("searchInput");
  const list = $("results");
  const card = $("routeCard");

  let controller = null;
  let timer = null;
  let items = [];
  let active = null;
  let routed = false;
  let lastRoute = null;

  // ── results ────────────────────────────────────────────────────────────
  function clearList() {
    while (list.firstChild) list.removeChild(list.firstChild);
  }

  function row(name, meta, onClick, extraClass) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "result" + (extraClass ? ` ${extraClass}` : "");
    const n = document.createElement("span");
    n.className = "result__name";
    n.textContent = name;
    b.append(n);
    if (meta) {
      const m = document.createElement("span");
      m.className = "result__meta";
      m.textContent = meta;
      b.append(m);
    }
    if (onClick) b.addEventListener("click", onClick);
    return b;
  }

  function renderRecents() {
    clearList();
    const recents = loadRecents();
    if (!recents.length) {
      const hint = document.createElement("p");
      hint.className = "sheet__hint";
      hint.style.marginTop = "4px";
      hint.textContent =
        "Type a place or address. Results come from OpenStreetMap, so they work for most addresses worldwide.";
      list.append(hint);
      return;
    }
    list.append(row("Recent", "", null, "result--head"));
    for (const r of recents) {
      list.append(
        row(r.name, r.meta, () => {
          input.value = r.name;
          choose({ ...r, recent: true });
        }),
      );
    }
  }

  function renderResults() {
    clearList();
    if (!items.length) {
      list.append(row("No matches", "Try a street name, a town, or a business.", null, "result--head"));
      return;
    }
    for (const r of items) list.append(row(r.name, r.meta, () => choose(r)));
  }

  function message(text) {
    clearList();
    const p = document.createElement("p");
    p.className = "sheet__hint";
    p.style.marginTop = "8px";
    p.textContent = text;
    list.append(p);
  }

  // ── geocoding ──────────────────────────────────────────────────────────
  function labelOf(p) {
    const street = [p.housenumber, p.street].filter(Boolean).join(" ");
    const name = p.name || street || p.city || p.county || "Unnamed place";
    const metaParts = [
      p.name && p.street ? p.street : null,
      p.city && p.city !== name ? p.city : null,
      p.state,
      p.country,
    ].filter(Boolean);
    return { name, meta: [...new Set(metaParts)].join(", ") };
  }

  async function search(q) {
    controller?.abort();
    controller = new AbortController();
    const fix = getFix();
    const url = new URL(PHOTON);
    url.searchParams.set("q", q);
    url.searchParams.set("limit", "7");
    url.searchParams.set("lang", "en");
    if (fix) {
      url.searchParams.set("lat", fix.lat.toFixed(3));
      url.searchParams.set("lon", fix.lon.toFixed(3));
    }

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error(`Search returned ${res.status}`);
      const data = await res.json();

      const seen = new Set();
      items = (data.features || [])
        .filter((f) => f.geometry?.type === "Point")
        .map((f) => {
          const [lon, lat] = f.geometry.coordinates;
          const { name, meta } = labelOf(f.properties || {});
          return { name, meta, lat, lon };
        })
        .filter((r) => {
          const key = `${r.lat.toFixed(3)},${r.lon.toFixed(3)}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });

      renderResults();
    } catch (err) {
      if (err.name === "AbortError") return;
      message("Search is unavailable right now. Check the connection and try again.");
    }
  }

  input.addEventListener("input", () => {
    const q = input.value.trim();
    clearTimeout(timer);
    if (q.length < 2) {
      items = [];
      renderRecents();
      return;
    }
    timer = setTimeout(() => search(q), 320);
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      input.blur();
      closeSheets();
    }
    if (e.key === "Enter" && items.length) {
      e.preventDefault();
      choose(items[0]);
    }
  });

  // ── routing ────────────────────────────────────────────────────────────
  function straightFallback(origin, dest) {
    const d = haversine(origin, dest) * 1.28;
    const seconds = d / 13.4; // ~30 mph average, honestly rough
    return {
      latlngs: [
        [origin.lat, origin.lon],
        [dest.lat, dest.lon],
      ],
      distance: d,
      seconds,
      approximate: true,
    };
  }

  async function routeTo(origin, dest) {
    const url =
      `${OSRM}${origin.lon},${origin.lat};${dest.lon},${dest.lat}` +
      "?overview=full&geometries=geojson&alternatives=false&steps=true";
    const ctl = new AbortController();
    const timerId = setTimeout(() => ctl.abort(), 9000);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      const r = data.routes?.[0];
      if (!r?.geometry?.coordinates?.length) throw new Error("no route");

      const steps = (r.legs?.[0]?.steps || [])
        .map((s) => ({
          type: s.maneuver?.type || "turn",
          modifier: s.maneuver?.modifier || "",
          name: s.name || "",
          exit: s.maneuver?.exit || null,
          lat: s.maneuver?.location?.[1],
          lon: s.maneuver?.location?.[0],
          distance: s.distance || 0,
        }))
        .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon));

      return {
        latlngs: r.geometry.coordinates.map(([lon, lat]) => [lat, lon]),
        distance: r.distance,
        seconds: r.duration,
        steps,
        approximate: false,
      };
    } catch {
      return straightFallback(origin, dest);
    } finally {
      clearTimeout(timerId);
    }
  }

  function setLinks(dest) {
    const lat = dest.lat.toFixed(6);
    const lon = dest.lon.toFixed(6);
    $("goWaze").href = `https://waze.com/ul?ll=${lat}%2C${lon}&navigate=yes&zoom=17`;
    $("goGoogle").href = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=driving`;
    $("goApple").href = `https://maps.apple.com/?daddr=${lat},${lon}&dirflg=d`;
  }

  async function choose(dest) {
    closeSheets();
    active = dest;
    routed = false;
    saveRecent(dest);
    setLinks(dest);

    card.hidden = false;
    $("routeDest").textContent = dest.name;
    $("routeDist").textContent = "…";
    $("routeEta").textContent = "Routing";

    const fix = getFix();
    if (!fix) {
      $("routeDist").textContent = "—";
      $("routeEta").textContent = "Waiting for GPS";
      mapApi.clearRoute();
      toast("Destination saved. The route appears as soon as GPS locks.");
      return;
    }

    await draw(fix, dest);
  }

  async function draw(fix, dest, { fit = true } = {}) {
    routed = true;
    const route = await routeTo(fix, dest);
    if (active !== dest) return null;
    lastRoute = route;
    mapApi.showRoute(route.latlngs);
    if (fit) mapApi.fitRoute(route.latlngs);

    const units = getUnits();
    $("routeDist").textContent = distShort(route.distance, units);
    const arrive = clockTime(new Date(Date.now() + route.seconds * 1000));
    $("routeEta").textContent = route.approximate
      ? `~${durationShort(route.seconds)} · arrive ${arrive}`
      : `${durationShort(route.seconds)} · arrive ${arrive}`;
    card.dataset.approx = route.approximate ? "1" : "0";

    const startBtn = $("btnStart");
    if (startBtn) {
      startBtn.disabled = !route.steps?.length;
      startBtn.textContent = route.steps?.length ? "Guidance in the dash" : "No turn list here";
    }

    onRoute?.(route);
    return route;
  }

  // ── recents ────────────────────────────────────────────────────────────
  function loadRecents() {
    try {
      const raw = JSON.parse(localStorage.getItem(RECENTS_KEY) || "[]");
      return Array.isArray(raw) ? raw.slice(0, 5) : [];
    } catch {
      return [];
    }
  }

  function saveRecent(dest) {
    if (dest.recent) return;
    const recents = loadRecents().filter(
      (r) => !(Math.abs(r.lat - dest.lat) < 0.0005 && Math.abs(r.lon - dest.lon) < 0.0005),
    );
    recents.unshift({ name: dest.name, meta: dest.meta, lat: dest.lat, lon: dest.lon });
    try {
      localStorage.setItem(RECENTS_KEY, JSON.stringify(recents.slice(0, 5)));
    } catch {}
  }

  function clearRoute() {
    active = null;
    routed = false;
    lastRoute = null;
    card.hidden = true;
    mapApi.clearRoute();
  }

  $("btnClearRoute").addEventListener("click", clearRoute);

  return {
    open() {
      openSheet("sheetNav");
      const q = input.value.trim();
      if (q.length >= 2) search(q);
      else renderRecents();
      setTimeout(() => input.focus(), 120);
    },
    /** Called on every GPS fix so a route picked before lock still lands. */
    maybeRoute(fix) {
      if (active && !routed && fix) draw(fix, active);
    },
    /** Recompute from where the car actually is, without moving the camera. */
    reroute(fix) {
      if (active && fix) draw(fix, active, { fit: false });
    },
    /** Mark the route as finished so a reroute does not restart it. */
    finish() {
      routed = true;
    },
    clearRoute,
    get active() {
      return active;
    },
    get route() {
      return lastRoute;
    },
  };
}
