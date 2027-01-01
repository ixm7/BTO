/**
 * The two sounds the table makes: a chime when it is your turn, and the brush
 * of a card going down. Both are synthesised rather than loaded, so there is
 * no second file to fetch and nothing to go missing.
 *
 * A browser will not let a page make a noise before the person has touched it,
 * so the audio is set up on their first click and the clip asked for before
 * that is simply dropped. Everything here fails quietly: a browser without
 * Web Audio, or with it refused, should cost the table nothing.
 */
import { nameSaid } from './spoken';
import { wakeIn } from './ticker';

type Ctor = typeof AudioContext;

let ctx: AudioContext | null = null;
let enabled = true;
/** Keeps a burst of play from turning into a pile-up of overlapping clips. */
let lastAt = 0;

function audio(): AudioContext | null {
  if (ctx) return ctx;
  const Ctx: Ctor | undefined = window.AudioContext
    ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext;
  if (!Ctx) return null;
  try { ctx = new Ctx(); } catch { return null; }
  return ctx;
}

/** Whether the table makes any sound at all. */
export function setSound(on: boolean): void {
  enabled = on;
}

/**
 * Wake the audio up on the first touch of the page, which is the only moment
 * a browser will allow it. Safe to call more than once.
 */
export function armSound(): void {
  const wake = (): void => {
    const c = audio();
    if (c && c.state === 'suspended') void c.resume().catch(() => { /* not allowed yet */ });
  };
  /* An iPhone lets a page speak only once it has spoken in answer to a tap:
     something silent, on the first one, is enough. */
  window.addEventListener('click', () => {
    try {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      window.speechSynthesis?.speak(u);
    } catch { /* no voice here */ }
  }, { once: true, passive: true });
  for (const ev of ['pointerdown', 'keydown'] as const) {
    window.addEventListener(ev, wake, { passive: true });
  }
}

function ready(): AudioContext | null {
  if (!enabled) return null;
  const c = audio();
  if (!c || c.state !== 'running') return null;
  const now = c.currentTime;
  if (now - lastAt < 0.05) return null;
  lastAt = now;
  return c;
}

/** Your turn: two soft notes, the second a fifth above the first. */
export function turnChime(): void {
  const c = ready();
  if (!c) return;
  const t0 = c.currentTime;
  for (const [i, hz] of [880, 1320].entries()) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = hz;
    const at = t0 + i * 0.1;
    /* Shaped rather than switched on: an abrupt start clicks. */
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.13, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
    osc.connect(gain).connect(c.destination);
    osc.start(at);
    osc.stop(at + 0.24);
  }
}

/** A card going down: a short rush of noise, falling as it lands. */
export function cardSwoosh(): void {
  const c = ready();
  if (!c) return;
  const t0 = c.currentTime;
  const len = 0.16;
  const buf = c.createBuffer(1, Math.ceil(c.sampleRate * len), c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  const src = c.createBufferSource();
  src.buffer = buf;
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 0.9;
  /* The sweep downwards is what makes it a brush rather than a hiss. */
  band.frequency.setValueAtTime(1800, t0);
  band.frequency.exponentialRampToValueAtTime(420, t0 + len);
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(0.09, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + len);

  src.connect(band).connect(gain).connect(c.destination);
  src.start(t0);
  src.stop(t0 + len);
}

/**
 * The tournament is starting: a short rising fanfare, then a voice saying so,
 * which reaches a player who has wandered off to another tab or another room.
 * Speech is the browser's own; where it is missing or refused, the notes do.
 */
/**
 * Say something out loud, for the few things worth hearing when you are not
 * looking at the page: your table being ready, and your clock running out.
 * Goes quiet with the rest of the table's sounds.
 */
export function say(text: string, afterMs = 0): void {
  if (!enabled) return;
  try {
    const voice = window.speechSynthesis;
    if (!voice) return;
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1;
    if (afterMs > 0) wakeIn(() => voice.speak(u), afterMs);
    else voice.speak(u);
  } catch { /* no voice here */ }
}

/* ---- announcements: one at a time, and whoever is waiting is told ---- */

let queue: string[] = [];
let speaking: SpeechSynthesisUtterance | null = null;
let onVoice: (ms: number) => void = () => {};
/** The most a sentence should take, for a voice that never says it has finished. */
const lasts = (text: string): number => 3000 + 150 * text.length;
const voiceLeft = (): void => onVoice((speaking ? lasts(speaking.text) : 0) + queue.reduce((n, t) => n + lasts(t), 0));

/** Told how much longer the voice may go on, whenever that changes; 0 when it is quiet. */
export function watchVoice(cb: (ms: number) => void): void { onVoice = cb; }

/** Say these one after another, none cut short by the next. */
export function announce(text: string): void {
  if (!enabled || typeof window.speechSynthesis === 'undefined') return;
  queue.push(text);
  if (speaking) voiceLeft(); else nextAnnouncement();
}

/** Forget what is still waiting to be said; a sentence already begun is finished. */
export function dropAnnouncements(): void {
  if (queue.length === 0) return;
  queue = [];
  voiceLeft();
}

function nextAnnouncement(): void {
  const text = enabled ? queue.shift() : undefined;
  if (text === undefined) { queue = []; speaking = null; voiceLeft(); return; }
  const u = new SpeechSynthesisUtterance(text);
  speaking = u;
  let begun = false;
  const done = (): void => { if (speaking === u) { off(); nextAnnouncement(); } };
  const off = wakeIn(() => { if (speaking === u) { try { window.speechSynthesis.cancel(); } catch { /* gone */ } done(); } }, lasts(text));
  /* A voice that never starts is no voice: nobody should wait for it. */
  wakeIn(() => { if (!begun && speaking === u && !window.speechSynthesis.speaking) done(); }, 3000);
  u.onstart = () => { begun = true; };
  u.onend = done;
  u.onerror = done;
  voiceLeft();
  try { window.speechSynthesis.speak(u); } catch { done(); }
}

export function startFanfare(name: string): void {
  if (!enabled) return;
  const c = audio();
  if (c && c.state === 'running') {
    const t = c.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      const at = t + i * 0.16;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.22, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, at + (i === 3 ? 0.9 : 0.3));
      o.connect(g).connect(c.destination);
      o.start(at);
      o.stop(at + 1);
    });
  }
  /* After the fanfare has had its moment. */
  say(`${nameSaid(name)} is starting. Your table is ready.`, 900);
}
