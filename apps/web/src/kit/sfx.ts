/**
 * Sound for every game, synthesised with Web Audio: no files to load, works offline. `sfx.play("whoosh")`
 * plays a sound (±10% pitch so repeats don't drone); at most 12 at once and each name at most every
 * 80 ms, so eight players piling on stays a sound, not a roar. `sfx.rain(level)` holds a rain bed.
 * Everything asked for lands in `sfx.log` (also when muted or before the page may play audio), so tests
 * can check a sound happened. Muting is per device (`lcg-mute`).
 */
export type Sound =
  | "whoosh" | "thud" | "splash" | "squelch" | "pop" | "cluck" | "squawk" | "ding" | "thwack" | "crash"
  | "horn" | "fall" | "bonk" | "rumble" | "thunder" | "tick" | "whistle" | "fanfare" | "scrape" | "snap";

const MAX_VOICES = 12;
const GAP = 80; // ms between two of the same sound

let ctx: AudioContext | undefined;
let out: GainNode | undefined;
let noiseBuf: AudioBuffer | undefined;
let rainBed: { gain: GainNode; src: AudioBufferSourceNode } | undefined;
let voices = 0;
const listeners = new Set<() => void>(); // told when sound is muted, starts or is blocked
let asked = 0; // last time we asked a stopped context to start
const last = new Map<Sound, number>();
let muted = (() => {
  try {
    return localStorage.getItem("lcg-mute") === "1";
  } catch {
    return false;
  }
})();

/** The context, made on first use; undefined when the browser has no Web Audio or may not play yet. */
function audio(): AudioContext | undefined {
  if (!ctx) {
    const AC = globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    ctx.onstatechange = () => listeners.forEach((f) => f());
    const comp = ctx.createDynamicsCompressor(); // eight players at once: squash the peaks, not the speakers
    out = ctx.createGain();
    out.gain.value = muted ? 0 : 0.6;
    out.connect(comp).connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // the page may only start audio after a tap or a key: try again on the next one
    const wake = () => ctx?.resume().catch(() => {});
    addEventListener("pointerdown", wake, { once: true });
    addEventListener("keydown", wake, { once: true });
  }
  if (ctx.state !== "running") {
    if (performance.now() - asked > 1000) (asked = performance.now()), ctx.resume().catch(() => {});
    return; // never queue sounds on a stopped clock: they would all play at once later
  }
  return ctx;
}

/** A volume envelope: quick (or `attack`) rise to `vol`, exponential fall to silence at `dur`. */
function env(c: AudioContext, t: number, vol: number, dur: number, attack = 0.005) {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), t + attack); // an exponential ramp can't reach 0
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(out!);
  return g;
}
/** An oscillator gliding f0 → f1. */
function tone(c: AudioContext, t: number, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, attack?: number) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  o.connect(env(c, t, vol, dur, attack));
  o.start(t);
  o.stop(t + dur + 0.05);
  return o;
}
/** Filtered noise: the filter glides f0 → f1. */
function hiss(c: AudioContext, t: number, filter: BiquadFilterType, f0: number, f1: number, dur: number, vol: number, attack?: number, q = 1) {
  const s = c.createBufferSource();
  s.buffer = noiseBuf!;
  s.playbackRate.value = 0.8 + Math.random() * 0.4;
  s.loop = true; // the buffer is 1 s of noise; a long rumble loops it (the seam can't be heard), stop() ends it
  const f = c.createBiquadFilter();
  f.type = filter;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  s.connect(f).connect(env(c, t, vol, dur, attack));
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur + 0.05);
}

/** Each sound: schedule it at `t` with pitch factor `p`, volume factor `v`; returns its length in seconds. */
const RECIPES: Record<Sound, (c: AudioContext, t: number, p: number, v: number) => number> = {
  whoosh: (c, t, p, v) => (hiss(c, t, "bandpass", 500 * p, 2000 * p, 0.28, 0.35 * v, 0.1, 1.5), 0.3),
  thud: (c, t, p, v) => (tone(c, t, "sine", 150 * p, 45 * p, 0.25, 0.8 * v), hiss(c, t, "lowpass", 400, 150, 0.1, 0.3 * v), 0.25),
  splash: (c, t, p, v) => (hiss(c, t, "bandpass", 1600 * p, 500 * p, 0.4, 0.5 * v, 0.01, 0.8), hiss(c, t + 0.05, "highpass", 3000, 2000, 0.25, 0.15 * v), 0.45),
  squelch: (c, t, p, v) => (tone(c, t, "sawtooth", 240 * p, 70 * p, 0.2, 0.18 * v), hiss(c, t, "lowpass", 700 * p, 200, 0.22, 0.4 * v), 0.25),
  pop: (c, t, p, v) => (tone(c, t, "sine", 480 * p, 1200 * p, 0.09, 0.45 * v), 0.1),
  cluck: (c, t, p, v) => (tone(c, t, "square", 720 * p, 480 * p, 0.06, 0.12 * v), tone(c, t + 0.09, "square", 820 * p, 520 * p, 0.07, 0.12 * v), 0.18),
  squawk: (c, t, p, v) => {
    const o = tone(c, t, "sawtooth", 950 * p, 650 * p, 0.32, 0.16 * v, 0.02);
    const lfo = c.createOscillator(); // the rattle in a chicken's shout
    const depth = c.createGain();
    lfo.frequency.value = 32;
    depth.gain.value = 120 * p;
    lfo.connect(depth).connect(o.frequency);
    lfo.start(t);
    lfo.stop(t + 0.35);
    return 0.35;
  },
  ding: (c, t, p, v) => (tone(c, t, "triangle", 880 * p, 880 * p, 0.7, 0.35 * v), tone(c, t, "sine", 1760 * p, 1760 * p, 0.4, 0.12 * v), 0.7),
  thwack: (c, t, p, v) => (hiss(c, t, "highpass", 900, 600, 0.07, 0.7 * v), tone(c, t, "square", 200 * p, 60 * p, 0.12, 0.25 * v), 0.15),
  crash: (c, t, p, v) => (hiss(c, t, "lowpass", 2500, 180, 0.5, 0.8 * v), tone(c, t, "sine", 120 * p, 40 * p, 0.35, 0.8 * v), 0.5),
  horn: (c, t, p, v) => {
    for (const k of [0, 0.15]) for (const f of [392, 494]) tone(c, t + k, "square", f * p, f * p, 0.11, 0.07 * v, 0.01); // beep-beep
    return 0.3;
  },
  fall: (c, t, p, v) => (tone(c, t, "sine", 1900 * p, 700 * p, 0.7, 0.12 * v, 0.05), 0.7), // something dropping from up high
  bonk: (c, t, p, v) => (tone(c, t, "sine", 620 * p, 300 * p, 0.14, 0.6 * v), tone(c, t, "triangle", 1250 * p, 1100 * p, 0.05, 0.25 * v), 0.15),
  rumble: (c, t, p, v) => (hiss(c, t, "lowpass", 140 * p, 60 * p, 2.6, 0.9 * v, 0.7), 2.6),
  thunder: (c, t, p, v) => (hiss(c, t, "lowpass", 1200 * p, 70 * p, 1.8, 1 * v, 0.01), hiss(c, t + 0.1, "lowpass", 300, 50, 1.6, 0.6 * v, 0.2), 1.8),
  tick: (c, t, p, v) => (tone(c, t, "square", 1500 * p, 1500 * p, 0.03, 0.1 * v), 0.04),
  whistle: (c, t, p, v) => {
    const o = tone(c, t, "sine", 2600 * p, 2500 * p, 0.55, 0.14 * v, 0.02);
    const lfo = c.createOscillator(); // the pea in a referee's whistle
    const depth = c.createGain();
    lfo.frequency.value = 28;
    depth.gain.value = 180;
    lfo.connect(depth).connect(o.frequency);
    lfo.start(t);
    lfo.stop(t + 0.6);
    return 0.6;
  },
  scrape: (c, t, p, v) => (hiss(c, t, "bandpass", 3200 * p, 4200 * p, 0.16, 0.22 * v, 0.03, 5), 0.18), // string sawing on string
  snap: (c, t, p, v) => (hiss(c, t, "highpass", 2500, 900, 0.06, 0.8 * v), tone(c, t, "sawtooth", 900 * p, 140 * p, 0.22, 0.25 * v), 0.25), // ...and giving way
  fanfare: (c, t, p, v) => {
    [523, 659, 784, 1047].forEach((f, i) => tone(c, t + i * 0.13, "triangle", f * p, f * p, i === 3 ? 0.7 : 0.16, 0.3 * v));
    return 1.1;
  },
};

export const sfx = {
  /** Names of the sounds played, newest last (the last 1000). A game may empty it when it starts. */
  log: [] as Sound[],
  get muted() {
    return muted;
  },
  set muted(m: boolean) {
    muted = m;
    try {
      localStorage.setItem("lcg-mute", m ? "1" : "0");
    } catch {
      /* private mode: just not remembered */
    }
    if (ctx && out) out.gain.setTargetAtTime(m ? 0 : 0.6, ctx.currentTime, 0.05);
    listeners.forEach((f) => f());
  },
  /** The browser holds sound back until someone clicks or presses a key on this page (after a reload, say). */
  get blocked() {
    return !!ctx && ctx.state !== "running";
  },
  /** Play a sound. `pitch` and `vol` are factors (1 = as designed). */
  play(name: Sound, o: { pitch?: number; vol?: number } = {}) {
    const now = performance.now();
    if (now - (last.get(name) ?? -1e9) < GAP) return;
    last.set(name, now);
    sfx.log.push(name);
    if (sfx.log.length > 1000) sfx.log.shift();
    const c = muted ? undefined : audio();
    if (!c || voices >= MAX_VOICES) return;
    const dur = RECIPES[name](c, c.currentTime + 0.005, (o.pitch ?? 1) * (0.9 + Math.random() * 0.2), o.vol ?? 1);
    voices++;
    setTimeout(() => voices--, dur * 1000 + 60);
  },
  /** A rain bed: 0 silent .. 1 pouring. Call it every frame while it may rain; `rain(0)` when the game goes away. */
  rain(level: number) {
    if (!rainBed && level <= 0.01) return;
    const c = audio();
    if (!c) return;
    if (!rainBed) {
      const src = c.createBufferSource();
      src.buffer = noiseBuf!;
      src.loop = true;
      const f = c.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 1800;
      f.Q.value = 0.4;
      const gain = c.createGain();
      gain.gain.value = 0;
      src.connect(f).connect(gain).connect(out!);
      src.start();
      rainBed = { gain, src };
    }
    rainBed.gain.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * 0.35, c.currentTime, 0.3);
    if (level <= 0.01) {
      const bed = rainBed;
      rainBed = undefined;
      bed.src.stop(c.currentTime + 1.5);
    }
  },
};

/** The speaker button in the shared header (shown on the big screen only). While the browser holds sound back, a click starts it. */
export function muteButton(): HTMLButtonElement {
  const b = document.createElement("button");
  b.className = "theme mute";
  const sync = () => {
    const held = !sfx.muted && sfx.blocked;
    b.textContent = sfx.muted ? "🔇" : held ? "🔈" : "🔊";
    b.setAttribute("aria-label", sfx.muted ? "Sound off: turn it on" : held ? "Sound is waiting: click to start it" : "Sound on: turn it off");
    b.setAttribute("aria-pressed", String(sfx.muted));
  };
  b.addEventListener("click", () => {
    if (!sfx.muted && sfx.blocked) ctx?.resume().catch(() => {}); // this click is the permission: start, don't mute
    else sfx.muted = !sfx.muted;
    sync();
  });
  listeners.add(sync);
  sync();
  return b;
}
