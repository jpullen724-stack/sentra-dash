import { haversine } from "./geo.js";
import {
  distShort,
  durationShort,
  spokenDistance,
  spokenDistanceValue,
  spokenDistanceUnit,
} from "./format.js";

const FAR_M = 420;
const NEAR_M = 90;
const ARRIVE_M = 28;
const OFF_M = 55;
const OFF_FIXES = 3;
const PASSED_M = 6;

/** Turn an OSRM step into an icon, a label and a spoken phrase. */
export function describeStep(step) {
  const type = step.type || "turn";
  const mod = step.modifier || "";
  const street = step.name ? ` onto ${step.name}` : "";
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  const side = mod.includes("left") ? "left" : "right";

  let icon = "straight";
  let text = "Continue";
  let spoken = `continue${street}`;
  let atom = "straight";

  switch (type) {
    case "depart":
      icon = "straight";
      text = "Start";
      spoken = "start";
      atom = "straight";
      break;

    case "arrive":
      icon = "arrive";
      text = "Arrive";
      spoken = "you have arrived";
      atom = "arrive";
      break;

    case "roundabout":
    case "rotary": {
      icon = "roundabout";
      const exit = step.exit ? ` and take exit ${step.exit}` : "";
      text = `Roundabout${step.exit ? ` · exit ${step.exit}` : ""}`;
      spoken = `at the roundabout${exit}${street}`;
      atom = "roundabout";
      break;
    }

    case "merge":
      icon = mod.includes("left") ? "turn-left" : "turn-right";
      text = `Merge ${side}`;
      spoken = `merge ${side}${street}`;
      atom = `merge-${side}`;
      break;

    case "fork":
      icon = "straight";
      text = `Keep ${mod || "straight"}`;
      spoken = `keep ${mod || "straight"}${street}`;
      atom = mod.includes("left") ? "keep-left" : mod.includes("right") ? "keep-right" : "straight";
      break;

    case "end of road":
      icon = `turn-${side}`;
      text = `Turn ${side}`;
      spoken = `turn ${side}${street}`;
      atom = `turn-${side}`;
      break;

    case "on ramp":
      icon = `turn-${side}`;
      text = "Take the ramp";
      spoken = `take the ramp${street}`;
      atom = `turn-${side}`;
      break;

    case "off ramp":
      icon = `turn-${side}`;
      text = "Take the exit";
      spoken = `take the exit${street}`;
      atom = `turn-${side}`;
      break;

    case "new name":
    case "continue":
      icon = "straight";
      text = step.name ? `Continue on ${step.name}` : "Continue";
      spoken = `continue${street}`;
      atom = "straight";
      break;

    default: {
      if (mod === "uturn") {
        icon = "uturn";
        text = "Make a U-turn";
        spoken = `make a u turn${street}`;
        atom = "u-turn";
      } else if (mod === "straight" || !mod) {
        icon = "straight";
        text = step.name ? `Continue on ${step.name}` : "Continue straight";
        spoken = `continue straight${street}`;
        atom = "straight";
      } else {
        icon = `turn-${side}`;
        const simple = mod === "left" || mod === "right";
        text = simple ? `Turn ${mod}` : cap(mod);
        spoken = `turn ${mod}${street}`;
        atom = `turn-${side}`;
      }
    }
  }

  return { icon, text, spoken, atom };
}

export function createGuide({ getFix, voice, getUnits, onUpdate, onEnd, onOffRoute, toast }) {
  let route = null;
  let pts = [];
  let marks = [];
  let total = 0;
  let nextIdx = 0;
  let cursor = 0;
  let offCount = 0;
  let active = false;
  let done = false;

  function build(r) {
    route = r;
    pts = [];
    let cum = 0;
    r.latlngs.forEach(([lat, lon], i) => {
      if (i > 0) {
        cum += haversine(pts[i - 1], { lat, lon });
      }
      pts.push({ lat, lon, cum });
    });
    total = cum;

    const steps = r.steps || [];
    marks = steps
      .filter((s) => s.type !== "depart")
      .map((step) => {
        let best = 0;
        let bestD = Infinity;
        for (let i = 0; i < pts.length; i++) {
          const d = haversine({ lat: step.lat, lon: step.lon }, pts[i]);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
        return { cum: pts[best]?.cum ?? 0, step, desc: describeStep(step), far: false, near: false };
      })
      .sort((a, b) => a.cum - b.cum);

    nextIdx = 0;
    cursor = 0;
    offCount = 0;

    // the first step usually sits on top of the car ("continue on this road")
    if (marks.length > 1 && marks[0].cum < 40) marks.shift();
  }

  function nearest(fix) {
    if (!pts.length) return { cum: 0, dist: Infinity };
    let best = cursor;
    let bestD = Infinity;
    const from = Math.max(0, cursor - 80);
    const to = Math.min(pts.length - 1, cursor + 240);
    for (let i = from; i <= to; i++) {
      const d = haversine(fix, pts[i]);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    // a GPS jump can land outside the window; fall back to a full sweep
    if ((best === from && from > 0) || (best === to && to < pts.length - 1)) {
      for (let i = 0; i < pts.length; i++) {
        const d = haversine(fix, pts[i]);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    cursor = best;
    return { cum: pts[best].cum, dist: bestD };
  }

  function announce(mark, metres, mode) {
    const units = getUnits();
    const d = mark.desc;
    if (mode === "far") {
      const text = `${spokenDistance(metres, units)}, ${d.spoken}.`;
      const atoms = [
        "in",
        spokenDistanceValue(metres, units),
        spokenDistanceUnit(metres, units),
        d.atom,
      ];
      voice?.say(text, atoms);
    } else {
      voice?.say(`${d.text}${mark.step.name ? ` onto ${mark.step.name}` : ""}.`, [d.atom]);
    }
  }

  function emit(along, off) {
    const mark = marks[nextIdx];
    const units = getUnits();
    if (!mark || !active) {
      onUpdate?.(null);
      return;
    }
    const d = Math.max(0, mark.cum - along);
    const next = marks[nextIdx + 1];
    onUpdate?.({
      dist: d,
      distText: d < 40 ? "Now" : distShort(d, units),
      icon: mark.desc.icon,
      text: mark.desc.text,
      next: next ? { text: next.desc.text, dist: Math.max(0, next.cum - along), distText: distShort(Math.max(0, next.cum - along), units) } : null,
      remaining: Math.max(0, total - along),
      remainingText: distShort(Math.max(0, total - along), units),
      etaText: durationShort(route ? route.seconds * (Math.max(0, total - along) / Math.max(1, total)) : 0),
      remainingTime: durationShort(route ? route.seconds * (Math.max(0, total - along) / Math.max(1, total)) : 0),
    });
  }

  function update(fix) {
    if (!active || !route || !pts.length) return;
    const near = nearest(fix);

    if (near.dist > OFF_M) {
      offCount += 1;
      if (offCount >= OFF_FIXES) {
        offCount = 0;
        onOffRoute?.(fix);
        return;
      }
    } else {
      offCount = 0;
    }

    while (nextIdx < marks.length && marks[nextIdx].cum < near.cum - PASSED_M) nextIdx += 1;

    const mark = marks[nextIdx];
    if (!mark) {
      finish(true);
      return;
    }

    const d = Math.max(0, mark.cum - near.cum);

    if (mark.step.type === "arrive" && d < ARRIVE_M) {
      voice?.say("You have arrived at your destination.", ["arrive"]);
      finish(true);
      return;
    }

    if (!mark.far && d < FAR_M && d > NEAR_M && mark.step.type !== "arrive") {
      mark.far = true;
      announce(mark, d, "far");
    }
    if (!mark.near && d < NEAR_M && mark.step.type !== "arrive") {
      mark.near = true;
      mark.far = true;
      announce(mark, d, "near");
    }

    emit(near.cum, near.dist);
  }

  function finish(arrived = false) {
    active = false;
    done = true;
    onUpdate?.(null);
    onEnd?.(arrived);
  }

  return {
    get active() {
      return active;
    },

    start(r) {
      if (!r || !r.steps || r.steps.length < 2) {
        toast?.("This route has no turn list. Try again when you have a signal.");
        return false;
      }
      build(r);
      active = true;
      done = false;
      nextIdx = 0;
      voice?.prime();
      const first = marks[0];
      if (first) {
        const d = Math.max(0, first.cum);
        voice?.say(
          `Starting navigation. ${spokenDistance(d || 200, getUnits())}, ${first.desc.spoken}.`,
          null,
        );
      }
      const fix = getFix();
      if (fix) update(fix);
      return true;
    },

    /** A fresh route arrived (first route or a reroute). */
    setRoute(r) {
      if (!active) return;
      const wasReroute = !!route;
      build(r);
      nextIdx = 0;
      if (wasReroute) {
        voice?.say("Rerouting.", null);
      }
      const fix = getFix();
      if (fix) update(fix);
    },

    stop() {
      active = false;
      done = false;
      onUpdate?.(null);
    },

    update,
  };
}
