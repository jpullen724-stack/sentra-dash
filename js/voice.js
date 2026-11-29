/**
 * Speech for navigation prompts.
 *
 * Two modes, decided per line:
 *  1. A "voice pack" in /voice/clips.json. If every atom of a prompt has a clip,
 *     the clips play in order. This is how you get a custom or cloned voice:
 *     generate the ~40 short words once, drop the mp3s in, done.
 *  2. Otherwise the system speech synthesiser reads the sentence, street names
 *     included.
 */

const MANIFEST_URL = "voice/clips.json";

export function createVoice({ getSettings, save }) {
  const synth = window.speechSynthesis || null;
  let voices = [];
  let manifest = null;
  let muted = false;
  let current = null;

  function refreshVoices() {
    if (!synth) return voices;
    const all = synth.getVoices() || [];
    voices = [...all].sort((a, b) => {
      const aEn = a.lang.toLowerCase().startsWith("en") ? 0 : 1;
      const bEn = b.lang.toLowerCase().startsWith("en") ? 0 : 1;
      if (aEn !== bEn) return aEn - bEn;
      return a.name.localeCompare(b.name);
    });
    document.dispatchEvent(new CustomEvent("voice:voices"));
    return voices;
  }

  if (synth) {
    refreshVoices();
    synth.addEventListener?.("voiceschanged", refreshVoices);
    // Safari populates the list lazily; poll a couple of times early on
    let tries = 0;
    const poll = setInterval(() => {
      if (voices.length || ++tries > 10) clearInterval(poll);
      else refreshVoices();
    }, 400);
  }

  function chosenVoice() {
    if (!synth) return null;
    const uri = getSettings().voiceURI;
    if (uri) {
      const hit = voices.find((v) => v.voiceURI === uri);
      if (hit) return hit;
    }
    return voices.find((v) => v.default) || voices.find((v) => v.lang.startsWith("en")) || voices[0] || null;
  }

  function tts(text) {
    if (!synth || !text) return;
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const v = chosenVoice();
      if (v) {
        u.voice = v;
        u.lang = v.lang;
      }
      u.rate = Number(getSettings().voiceRate) || 0.98;
      u.pitch = 1;
      u.volume = 1;
      current = u;
      u.onend = () => {
        if (current === u) current = null;
      };
      synth.speak(u);
    } catch {}
  }

  /** Play a sequence of clip atoms, e.g. ["in","400","metres","turn-right"]. */
  function playClips(keys) {
    const clips = manifest?.clips || {};
    const base = manifest?.base || "voice/";
    const list = keys.map((k) => clips[k]).filter(Boolean);
    if (!list.length) return false;

    let i = 0;
    const next = () => {
      if (i >= list.length) return;
      const audio = new Audio(base + list[i++]);
      audio.onended = next;
      audio.onerror = next;
      audio.play().catch(next);
    };
    next();
    return true;
  }

  function hasClips(keys) {
    const clips = manifest?.clips || {};
    return keys.every((k) => clips[k]);
  }

  return {
    get muted() {
      return muted;
    },
    setMuted(value) {
      muted = !!value;
      if (muted) {
        try {
          synth?.cancel();
        } catch {}
      }
      return muted;
    },
    toggleMuted() {
      return this.setMuted(!muted);
    },

    /** Speak a sentence, using clips when a complete atom set exists. */
    say(text, atoms) {
      if (muted) return;
      if (atoms && manifest && hasClips(atoms)) {
        playClips(atoms);
        return;
      }
      tts(text);
    },

    /** Must be called inside a tap the first time, or iOS stays silent. */
    prime() {
      if (!synth || muted) return;
      if (synth.speaking || synth.pending) return;
      tts(" ");
    },

    stop() {
      try {
        synth?.cancel();
      } catch {}
    },

    get voices() {
      return voices;
    },

    hasClips,

    /** Load /voice/clips.json if the user has dropped a pack in. */
    async loadPack() {
      try {
        const res = await fetch(MANIFEST_URL, { cache: "no-cache" });
        if (!res.ok) return null;
        const json = await res.json();
        if (json && typeof json === "object" && json.clips) {
          manifest = json;
          document.dispatchEvent(new CustomEvent("voice:pack", { detail: { count: Object.keys(json.clips).length } }));
        }
      } catch {
        /* no pack, system voice */
      }
      return manifest;
    },
  };
}
