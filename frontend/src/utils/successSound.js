/**
 * Lightweight optional Web Audio chime for confirmed order placement.
 * Respects user mute preference, browser autoplay restrictions, and
 * environments without Web Audio (e.g. jsdom). Never throws.
 */

const SOUND_PREF_KEY = "twiggy-genie-success-sound";

export function isSuccessSoundEnabled() {
  try {
    return localStorage.getItem(SOUND_PREF_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSuccessSoundEnabled(enabled) {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? "on" : "off");
  } catch {
    /* storage may be unavailable */
  }
}

export function playOrderSuccessChime() {
  if (!isSuccessSoundEnabled()) return false;
  try {
    const AudioCtx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (typeof AudioCtx !== "function") return false;
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      // Respect browser autoplay policies: attempt resume quietly, never block.
      Promise.resolve(ctx.resume()).catch(() => {});
      if (ctx.state === "suspended") {
        ctx.close?.().catch?.(() => {});
        return false;
      }
    }

    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5 warm major triad
    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + index * 0.085;
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.06, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.36);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.38);
    });

    setTimeout(() => {
      try {
        ctx.close?.();
      } catch {
        /* ignore */
      }
    }, 900);
    return true;
  } catch {
    return false;
  }
}
