import { duration } from "./format.js";

/* ────────────────────────── storage ────────────────────────── */

const DB_NAME = "sentra-media";
const DB_VERSION = 1;
const META = "meta";
const FILES = "files";
const MAX_FILE_BYTES = 48 * 1024 * 1024;
const MAX_TRACKS = 60;

let dbPromise = null;

function db() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(META)) d.createObjectStore(META, { keyPath: "id" });
      if (!d.objectStoreNames.contains(FILES)) d.createObjectStore(FILES, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function idb(mode, store, run) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    try {
      out = run(s);
    } catch (err) {
      reject(err);
      return;
    }
    t.oncomplete = () => resolve(out?.result ?? out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const allMeta = () => idb("readonly", META, (s) => s.getAll());
const getFile = (id) => idb("readonly", FILES, (s) => s.get(id));
const putMeta = (rec) => idb("readwrite", META, (s) => s.put(rec));
const putFile = (rec) => idb("readwrite", FILES, (s) => s.put(rec));
const delTrack = async (id) => {
  await idb("readwrite", META, (s) => s.delete(id));
  await idb("readwrite", FILES, (s) => s.delete(id));
};
export async function clearLibrary() {
  await idb("readwrite", META, (s) => s.clear());
  await idb("readwrite", FILES, (s) => s.clear());
}

/* ────────────────────────── tags ────────────────────────── */

function syncsafe(view, offset) {
  return (
    ((view.getUint8(offset) & 0x7f) << 21) |
    ((view.getUint8(offset + 1) & 0x7f) << 14) |
    ((view.getUint8(offset + 2) & 0x7f) << 7) |
    (view.getUint8(offset + 3) & 0x7f)
  );
}

function decodeText(bytes, enc) {
  const decoder =
    enc === 1 ? new TextDecoder("utf-16") :
    enc === 2 ? new TextDecoder("utf-16be") :
    enc === 3 ? new TextDecoder("utf-8") :
    new TextDecoder("windows-1252");
  return decoder.decode(bytes).replace(/\u0000+$/g, "").trim();
}

/** Reads ID3v2.3/2.4 text frames and cover art. Returns {} when absent. */
export async function readTags(file) {
  if (file.size < 10) return {};
  try {
    const headBuf = await file.slice(0, 10).arrayBuffer();
    const head = new DataView(headBuf);
    if (head.getUint8(0) !== 0x49 || head.getUint8(1) !== 0x44 || head.getUint8(2) !== 0x33) {
      return {};
    }
    const major = head.getUint8(3);
    if (major < 3 || major > 4) return {};

    const tagSize = syncsafe(head, 6);
    if (tagSize <= 0 || tagSize > 16 * 1024 * 1024) return {};

    const body = await file.slice(0, 10 + tagSize).arrayBuffer();
    const view = new DataView(body);
    const bytes = new Uint8Array(body);

    let offset = 10;
    if (head.getUint8(5) & 0x40) {
      // extended header
      const extSize = major === 4 ? syncsafe(view, offset) : view.getUint32(offset);
      offset += major === 4 ? extSize : extSize + 4;
    }

    const out = {};
    let guard = 0;

    while (offset + 10 <= bytes.length && guard++ < 200) {
      const id = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
      if (!/^[A-Z0-9]{4}$/.test(id)) break;

      const size = major === 4 ? syncsafe(view, offset + 4) : view.getUint32(offset + 4);
      if (size <= 0 || offset + 10 + size > bytes.length) break;

      const dataStart = offset + 10;
      const data = bytes.subarray(dataStart, dataStart + size);

      if (id === "TIT2") out.title = decodeText(data.subarray(1), data[0]);
      else if (id === "TPE1") out.artist = decodeText(data.subarray(1), data[0]);
      else if (id === "TALB") out.album = decodeText(data.subarray(1), data[0]);
      else if (id === "APIC" && !out.art) {
        const enc = data[0];
        let i = 1;
        while (i < data.length && data[i] !== 0) i++;
        const mime = decodeText(data.subarray(1, i), 0) || "image/jpeg";
        i++; // null
        i++; // picture type
        if (enc === 1 || enc === 2) {
          while (i + 1 < data.length && !(data[i] === 0 && data[i + 1] === 0)) i += 2;
          i += 2;
        } else {
          while (i < data.length && data[i] !== 0) i++;
          i += 1;
        }
        if (i < data.length - 16) {
          out.art = new Blob([data.subarray(i)], { type: mime.split("/")[0] === "image" ? mime : "image/jpeg" });
        }
      }

      offset = dataStart + size;
    }

    return out;
  } catch {
    return {};
  }
}

function cleanName(name) {
  return name
    .replace(/\.[a-z0-9]{2,4}$/i, "")
    .replace(/^\d{1,2}[\s._-]+/, "")
    .replace(/_/g, " ")
    .trim();
}

/* ────────────────────────── player ────────────────────────── */

const $ = (id) => document.getElementById(id);

export function createMedia({ toast }) {
  const audio = new Audio();
  audio.preload = "metadata";

  const els = {
    title: $("trackTitle"),
    sub: $("trackSub"),
    art: $("art"),
    artImg: $("artImg"),
    placeholder: $("artPlaceholder"),
    seek: $("seek"),
    tCur: $("tCur"),
    tDur: $("tDur"),
    play: $("btnPlay"),
    playIcon: $("playIcon"),
    prev: $("btnPrev"),
    next: $("btnNext"),
    queue: $("queuePos"),
    add: $("btnAddFiles"),
    input: $("fileInput"),
    list: $("trackList"),
  };

  let tracks = [];
  let index = -1;
  let objectUrl = null;
  let artUrls = new Map();
  let loading = false;

  /* iOS only allows audio to start inside a gesture, and loading a track from
     IndexedDB is async. Playing a silent buffer on the first touch unlocks the
     element so every later play() works. */
  const SILENCE =
    "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=";
  let unlocked = false;
  function unlock() {
    if (unlocked) return;
    unlocked = true;
    audio.src = SILENCE;
    const startedOn = audio.src;
    audio
      .play()
      .then(() => {
        // a real track may have loaded while this was starting
        if (audio.src === startedOn) {
          audio.pause();
          audio.removeAttribute("src");
        }
      })
      .catch(() => {
        unlocked = false;
      });
  }
  document.addEventListener("pointerdown", unlock, { once: true, capture: true });

  /* ── view ── */

  function icon(name) {
    els.playIcon.setAttribute("href", `#i-${name}`);
    els.play.setAttribute("aria-label", name === "pause" ? "Pause" : "Play");
  }

  function setArt(track) {
    if (!track?.id) {
      els.artImg.hidden = true;
      els.placeholder.hidden = false;
      els.art.classList.remove("is-live");
      return;
    }
    let url = artUrls.get(track.id);
    if (!url && track.hasArt) url = null;
    if (url) {
      els.artImg.src = url;
      els.artImg.hidden = false;
      els.placeholder.hidden = true;
      els.art.classList.add("is-live");
    } else {
      els.artImg.hidden = true;
      els.placeholder.hidden = false;
      els.art.classList.remove("is-live");
      if (track.hasArt) loadArt(track);
    }
  }

  async function loadArt(track) {
    try {
      const rec = await getFile(track.id);
      if (!rec?.art) return;
      const url = URL.createObjectURL(rec.art);
      artUrls.set(track.id, url);
      if (tracks[index]?.id === track.id) setArt(track);
    } catch {}
  }

  function renderNow() {
    const t = tracks[index];
    if (!t) {
      els.title.textContent = tracks.length ? "Ready" : "No music loaded";
      els.sub.textContent = tracks.length ? `${tracks.length} tracks saved` : "Pick audio files from this iPad";
      setArt(null);
      els.queue.textContent = "—";
      els.seek.disabled = true;
      return;
    }
    els.title.textContent = t.title || cleanName(t.name);
    els.sub.textContent = [t.artist, t.album].filter(Boolean).join(" · ") || cleanName(t.name);
    setArt(t);
    els.queue.textContent = `${index + 1} / ${tracks.length}`;
    els.seek.disabled = false;
  }

  function renderLibrary() {
    if (!els.list) return;
    els.list.replaceChildren();
    if (!tracks.length) {
      const p = document.createElement("p");
      p.className = "sheet__hint";
      p.textContent = "No tracks yet. Add audio files from the Files app or iCloud Drive.";
      els.list.append(p);
      return;
    }
    tracks.forEach((t, i) => {
      const row = document.createElement("div");
      row.className = "track" + (i === index ? " is-current" : "");

      const play = document.createElement("button");
      play.type = "button";
      play.className = "track__main";
      const title = document.createElement("span");
      title.className = "track__title";
      title.textContent = t.title || cleanName(t.name);
      const sub = document.createElement("span");
      sub.className = "track__sub";
      sub.textContent = t.artist || cleanName(t.name);
      play.append(title, sub);
      play.addEventListener("click", () => {
        playIndex(i, true);
        document.dispatchEvent(new CustomEvent("media:closelist"));
      });

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "track__del icon-btn";
      remove.setAttribute("aria-label", `Remove ${title.textContent}`);
      remove.innerHTML = '<svg class="i"><use href="#i-x"/></svg>';
      remove.addEventListener("click", async () => {
        await delTrack(t.id);
        const wasCurrent = i === index;
        tracks.splice(i, 1);
        if (wasCurrent) {
          index = -1;
          audio.pause();
          audio.removeAttribute("src");
          renderNow();
        } else if (i < index) {
          index -= 1;
        }
        renderLibrary();
        renderNow();
        syncSession();
      });

      row.append(play, remove);
      els.list.append(row);
    });
  }

  function setLoading(on) {
    loading = on;
    els.title.classList.toggle("is-loading", on);
  }

  /* ── playback ── */

  async function playIndex(i, autoplay = true) {
    if (i < 0 || i >= tracks.length) return;
    const t = tracks[i];
    index = i;
    setLoading(true);
    renderNow();

    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;

    try {
      const rec = await getFile(t.id);
      if (!rec?.blob) throw new Error("missing file");
      objectUrl = URL.createObjectURL(rec.blob);
      audio.src = objectUrl;
      audio.load();
      if (autoplay) {
        await audio.play().catch(() => {});
      }
    } catch {
      toast("That file is missing from storage. Add it again.");
    } finally {
      setLoading(false);
      renderNow();
      renderLibrary();
      syncSession();
    }
  }

  function toggle() {
    if (!tracks.length) {
      els.input.click();
      return;
    }
    if (index < 0) {
      playIndex(0, true);
      return;
    }
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  }

  function step(delta) {
    if (!tracks.length) return;
    const next = (index + delta + tracks.length) % tracks.length;
    playIndex(next, true);
  }

  function syncSession() {
    if (!("mediaSession" in navigator)) return;
    const t = tracks[index];
    if (!t) {
      navigator.mediaSession.metadata = null;
      return;
    }
    const art = artUrls.get(t.id);
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title || cleanName(t.name),
      artist: t.artist || "",
      album: t.album || "Sentra Dash",
      artwork: art ? [{ src: art, sizes: "512x512" }] : [],
    });
  }

  /* ── wiring ── */

  els.play.addEventListener("click", toggle);
  els.prev.addEventListener("click", () => {
    if (index >= 0 && audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }
    step(-1);
  });
  els.next.addEventListener("click", () => step(1));

  els.seek.addEventListener("input", () => {
    if (!Number.isFinite(audio.duration)) return;
    audio.currentTime = (Number(els.seek.value) / 1000) * audio.duration;
    paintSeek();
  });
  els.seek.addEventListener("change", () => paintSeek());

  audio.addEventListener("loadedmetadata", () => {
    els.tDur.textContent = duration(audio.duration * 1000);
    paintSeek();
  });
  audio.addEventListener("timeupdate", () => {
    if (document.activeElement !== els.seek) paintSeek();
    if ("mediaSession" in navigator && Number.isFinite(audio.duration) && audio.duration > 0) {
      try {
        navigator.mediaSession.setPositionState({
          duration: audio.duration,
          position: Math.min(audio.currentTime, audio.duration),
          playbackRate: audio.playbackRate || 1,
        });
      } catch {}
    }
  });
  audio.addEventListener("play", () => {
    icon("pause");
    if (navigator.mediaSession) navigator.mediaSession.playbackState = "playing";
  });
  audio.addEventListener("pause", () => {
    icon("play");
    if (navigator.mediaSession) navigator.mediaSession.playbackState = "paused";
  });
  audio.addEventListener("ended", () => step(1));
  audio.addEventListener("error", () => {
    els.tCur.textContent = "0:00";
  });

  function paintSeek() {
    const d = audio.duration;
    const cur = audio.currentTime || 0;
    if (Number.isFinite(d) && d > 0) {
      const pct = Math.min(100, (cur / d) * 100);
      els.seek.value = String(Math.round((cur / d) * 1000));
      els.seek.style.setProperty("--p", `${pct}%`);
      els.tCur.textContent = duration(cur * 1000);
    } else {
      els.seek.value = "0";
      els.seek.style.setProperty("--p", "0%");
      els.tCur.textContent = "0:00";
    }
  }

  /* media session: this is what makes the Sentra's steering-wheel and
     head-unit buttons drive the dash player over Bluetooth */
  if ("mediaSession" in navigator) {
    const ms = navigator.mediaSession;
    const set = (name, fn) => {
      try {
        ms.setActionHandler(name, fn);
      } catch {
        /* action not supported here */
      }
    };
    const guard = (fn) => (details) => {
      try {
        fn(details);
      } catch {}
    };
    set("play", guard(() => audio.play()));
    set("pause", guard(() => audio.pause()));
    set("previoustrack", guard(() => step(-1)));
    set("nexttrack", guard(() => step(1)));
    set(
      "seekbackward",
      guard(() => {
        audio.currentTime = Math.max(0, audio.currentTime - 10);
      }),
    );
    set(
      "seekforward",
      guard(() => {
        audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 10);
      }),
    );
    set(
      "seekto",
      guard((d) => {
        if (d.fastSeek && "fastSeek" in audio) audio.fastSeek(d.seekTime);
        else audio.currentTime = d.seekTime;
      }),
    );
  }

  /* ── adding files ── */

  els.add.addEventListener("click", () => els.input.click());

  els.input.addEventListener("change", async () => {
    const files = [...(els.input.files || [])];
    els.input.value = "";
    if (!files.length) return;

    let added = 0;
    for (const file of files) {
      if (tracks.length >= MAX_TRACKS) {
        toast(`The list holds ${MAX_TRACKS} tracks. Remove one first.`);
        break;
      }
      if (file.size > MAX_FILE_BYTES) {
        toast(`${file.name} is larger than 48 MB and was skipped.`);
        continue;
      }
      if (tracks.some((t) => t.name === file.name && t.size === file.size)) continue;

      const tags = await readTags(file);
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const rec = {
        id,
        name: file.name,
        size: file.size,
        title: tags.title || cleanName(file.name),
        artist: tags.artist || "",
        album: tags.album || "",
        hasArt: !!tags.art,
        order: Date.now() + added,
      };
      await putMeta(rec);
      await putFile({ id, blob: file, art: tags.art || null });
      tracks.push(rec);
      added += 1;
    }

    if (added) {
      renderNow();
      renderLibrary();
      if (index < 0) playIndex(0, false);
      toast(added === 1 ? "Added one track" : `Added ${added} tracks`);
    }
  });

  document.addEventListener("media:closelist", () => renderLibrary());

  /* ── restore ── */

  (async () => {
    try {
      const meta = (await allMeta()) || [];
      tracks = meta.sort((a, b) => (a.order || 0) - (b.order || 0));
      renderNow();
      renderLibrary();
      if (tracks.length) toast(`Loaded ${tracks.length} saved tracks`);
    } catch {
      renderNow();
    }
  })();

  renderNow();

  return {
    toggle,
    next: () => step(1),
    previous: () => step(-1),
    get playing() {
      return !audio.paused;
    },
    clearLibrary: async () => {
      await clearLibrary();
      audio.pause();
      audio.removeAttribute("src");
      tracks = [];
      index = -1;
      for (const url of artUrls.values()) URL.revokeObjectURL(url);
      artUrls.clear();
      renderNow();
      renderLibrary();
    },
  };
}
