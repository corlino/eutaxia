/**
 * All sound is made here from noise and a few tones, so there is nothing to download. It is quiet
 * on purpose: the library should be heard mostly through the player's own footsteps.
 */
interface Kit {
  context: AudioContext;
  master: GainNode;
  /** Everything sent here also echoes, as it would in a very large stone space. */
  echo: GainNode;
  noise: AudioBuffer;
  wind: GainNode;
  room: GainNode;
  scratch: GainNode;
  scratchTone: BiquadFilterNode;
}
let kit: Kit | null = null;
let wanted = false;
const VOLUME = 0.8;

function noiseBuffer(context: AudioContext, seconds: number, shape: (white: number, t: number) => number, channels = 1) {
  const buffer = context.createBuffer(channels, Math.ceil(context.sampleRate * seconds), context.sampleRate);
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) data[i] = shape(Math.random() * 2 - 1, i / data.length);
  }
  return buffer;
}

function make(): Kit {
  const context = new AudioContext();
  const master = new GainNode(context, { gain: 0 });
  master.connect(new DynamicsCompressorNode(context, { threshold: -14, ratio: 4 })).connect(context.destination);

  let last = 0;
  const hall = new ConvolverNode(context, {
    buffer: noiseBuffer(context, 4.2, (white, t) => {
      last += (white - last) * (0.5 - 0.42 * t); // stone soaks up the high notes first
      return last * Math.pow(1 - t, 3.2);
    }, 2),
  });
  const echo = new GainNode(context, { gain: 0.5 });
  echo.connect(hall).connect(master);

  const noise = noiseBuffer(context, 5, (white) => white);
  const loop = (type: BiquadFilterType, frequency: number, q: number) => {
    const source = new AudioBufferSourceNode(context, { buffer: noise, loop: true });
    const tone = new BiquadFilterNode(context, { type, frequency, Q: q });
    const gain = new GainNode(context, { gain: 0 });
    source.connect(tone).connect(gain).connect(master);
    source.start(0, Math.random() * 4);
    return { tone, gain };
  };
  const wind = loop('lowpass', 170, 0.3).gain;
  // The air outside swells and fades very slowly.
  const air = loop('bandpass', 420, 0.7);
  air.gain.disconnect();
  const swell = new GainNode(context, { gain: 0.09 });
  air.gain.gain.value = 0.5;
  air.gain.connect(swell).connect(wind);
  const slow = new OscillatorNode(context, { frequency: 0.045 });
  slow.connect(new GainNode(context, { gain: 0.05 })).connect(swell.gain);
  slow.start();

  // Inside, the lantern hums.
  const room = new GainNode(context, { gain: 0 });
  room.connect(master);
  for (const [frequency, level] of [[98, 0.5], [98.4, 0.4], [196.3, 0.16], [294.8, 0.05]] as const) {
    const tone = new OscillatorNode(context, { frequency });
    tone.connect(new GainNode(context, { gain: level })).connect(room);
    tone.start();
  }
  const scratch = loop('bandpass', 2600, 1.1);
  return { context, master, echo, noise, wind, room, scratch: scratch.gain, scratchTone: scratch.tone };
}

const toward = (value: AudioParam, target: number, seconds: number) => value.setTargetAtTime(target, kit!.context.currentTime, seconds);

/**
 * Phones stop the sound for a call, a locked screen or another app, and may not start it again themselves. So it rests
 * while the game is hidden, and comes back with the game or, where the browser insists on a touch, with the next one.
 */
function keepAwake(context: AudioContext) {
  const revive = () => {
    if (wanted && !document.hidden && context.state !== 'running') void context.resume().catch(() => {});
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void context.suspend().catch(() => {});
    else revive();
  });
  for (const event of ['touchend', 'click', 'keydown']) window.addEventListener(event, revive, { capture: true, passive: true });
}

/** An iPhone's silent switch mutes web pages unless they say they are playing media. Given up again when muted, so other apps' music can play. */
function claimSpeaker(on: boolean) {
  const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
  if (audioSession) audioSession.type = on ? 'playback' : 'auto';
}

/** Browsers allow sound only after a click or a key, so this is called from one. Does nothing until sound is wanted. */
export function wake() {
  if (!kit && !wanted) return;
  try {
    if (!kit) keepAwake((kit = make()).context);
    void kit.context.resume().catch(() => {});
    toward(kit.master.gain, wanted ? VOLUME : 0, 0.4);
  } catch (error) {
    console.warn('Sound is not available.', error); // the game plays on without it
  }
}

export function setSound(on: boolean) {
  wanted = on;
  claimSpeaker(on);
  if (kit) toward(kit.master.gain, on ? VOLUME : 0, 0.1);
}
export const soundState = () => (kit ? `${kit.context.state}, ${wanted ? 'on' : 'off'}` : 'not started');

/** A short breath of filtered noise. */
function puff({ level, seconds, from, to = from, type = 'bandpass', q = 0.8, echo = 0.3, delay = 0, attack = Math.min(0.012, seconds / 4), out }: {
  level: number; seconds: number; from: number; to?: number; type?: BiquadFilterType; q?: number; echo?: number; delay?: number; attack?: number;
  /** Where it goes, if not straight to the speakers. */
  out?: AudioNode;
}) {
  if (!kit || !wanted || kit.context.state !== 'running') return;
  const { context, noise, master, echo: hall } = kit;
  const start = context.currentTime + delay;
  const source = new AudioBufferSourceNode(context, { buffer: noise });
  const tone = new BiquadFilterNode(context, { type, frequency: from, Q: q });
  tone.frequency.setValueAtTime(from, start);
  tone.frequency.exponentialRampToValueAtTime(to, start + seconds);
  const gain = new GainNode(context, { gain: 0 });
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(level, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  source.connect(tone).connect(gain);
  gain.connect(out ?? master);
  if (echo) gain.connect(new GainNode(context, { gain: echo })).connect(hall);
  source.start(start, Math.random() * 4, seconds + 0.05);
}

function note(frequency: number, to: number, level: number, seconds: number, echo: number, type: OscillatorType = 'sine', delay = 0) {
  if (!kit || !wanted || kit.context.state !== 'running') return;
  const { context, master, echo: hall } = kit;
  const start = context.currentTime + delay;
  const tone = new OscillatorNode(context, { type, frequency });
  tone.frequency.setValueAtTime(frequency, start);
  tone.frequency.exponentialRampToValueAtTime(to, start + seconds);
  const gain = new GainNode(context, { gain: 0 });
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(level, start + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  tone.connect(gain);
  gain.connect(master);
  gain.connect(new GainNode(context, { gain: echo })).connect(hall);
  tone.start(start);
  tone.stop(start + seconds + 0.05);
}

const vary = (value: number, by: number) => value * (1 + (Math.random() * 2 - 1) * by);

let left = false;
/**
 * A hard shoe on cold, bare concrete: the heel cracks down, the toe follows, and grit turns under the sole.
 * Hardly any warmth or bounce, and a quick slap back off the walls. Outside it rings on across the void.
 */
export function footstep(inside: boolean, weight = 1, quick = false) {
  left = !left; // no two shoes land quite alike
  const echo = inside ? 0.3 : 0.7;
  const foot = left ? 1 : 0.92;
  const sharp = 0.0015;
  const toe = vary(quick ? 0.045 : 0.075, 0.15);
  // Heel: a crack, the knock of the slab, and a short dull thud below.
  puff({ level: vary(0.34, 0.15) * weight, seconds: 0.03, from: vary(3100, 0.12) * foot, to: 1700, q: 0.6, echo, attack: sharp });
  puff({ level: vary(0.62, 0.12) * weight, seconds: 0.06, from: vary(620, 0.1) * foot, to: 380, q: 1.6, echo, attack: sharp });
  note(vary(150, 0.06) * foot, 85, 0.045 * weight, 0.045, echo * 0.6);
  // Toe: the same, softer.
  puff({ level: vary(0.15, 0.25) * weight, seconds: 0.025, from: vary(2500, 0.15) * foot, to: 1500, q: 0.6, echo, attack: sharp, delay: toe });
  puff({ level: vary(0.24, 0.2) * weight, seconds: 0.045, from: vary(480, 0.12) * foot, to: 320, q: 1.4, echo, attack: sharp, delay: toe });
  // Grit, a few grains at a time.
  for (let i = 0; i < 3; i++) puff({ level: vary(0.05, 0.5) * weight, seconds: 0.012, from: vary(5200, 0.25), q: 0.9, echo: echo * 0.5, attack: sharp, delay: toe * (0.4 + Math.random() * 0.9) });
  // The nearest wall answers first.
  puff({ level: 0.09 * weight, seconds: 0.03, from: 1900, to: 900, q: 0.7, echo, attack: sharp, delay: vary(inside ? 0.021 : 0.034, 0.1) });
}
export const slideBook = () => puff({ level: 0.03, seconds: 0.22, from: 500, to: 1100, echo: 0.2 });
export function openBook() {
  puff({ level: 0.05, seconds: 0.3, from: 420, to: 900, echo: 0.3 });
  note(120, 70, 0.05, 0.12, 0.3, 'sine', 0.18);
}
export const turnPage = () => puff({ level: 0.06, seconds: vary(0.24, 0.15), from: 1500, to: vary(4200, 0.2), q: 0.6, echo: 0.2 });
export function closeBook() {
  puff({ level: 0.08, seconds: 0.12, from: 500, to: 160, type: 'lowpass', echo: 0.6 });
  note(95, 50, 0.12, 0.14, 0.6);
}
/**
 * An old desktop computer starting up, about two seconds long: the switch, the fan and disk spinning up, one beep when
 * its checks pass, the floppy drive looking for a disk, and the hard disk chattering. Returns how to cut it short.
 */
export function startComputer(): () => void {
  if (!kit || !wanted || kit.context.state !== 'running') return () => {};
  const { context, noise, master, echo: hall } = kit;
  const start = context.currentTime;
  const out = new GainNode(context);
  out.connect(master);
  out.connect(new GainNode(context, { gain: 0.15 })).connect(hall);
  /** Rises, holds, then dies away. Times are in seconds from the switch. */
  const swell = (level: number, from: number, up: number, until: number, away: number) => {
    const gain = new GainNode(context, { gain: 0 });
    gain.gain.setValueAtTime(0, start + from);
    gain.gain.linearRampToValueAtTime(level, start + from + up);
    gain.gain.setValueAtTime(level, start + until);
    gain.gain.linearRampToValueAtTime(0, start + until + away);
    gain.connect(out);
    return gain;
  };
  const tone = (type: OscillatorType, frequency: number, to: number, seconds: number, gain: GainNode, from: number, until: number) => {
    const source = new OscillatorNode(context, { type, frequency });
    source.frequency.setValueAtTime(frequency, start + from);
    source.frequency.exponentialRampToValueAtTime(to, start + from + seconds);
    source.connect(gain);
    source.start(start + from);
    source.stop(start + until);
  };
  // The big switch, and the case answering it.
  puff({ level: 0.7, seconds: 0.03, from: 2600, to: 1400, echo: 0, attack: 0.001, out });
  puff({ level: 1, seconds: 0.09, from: 340, to: 180, q: 1.2, echo: 0, attack: 0.002, delay: 0.012, out });
  // Fan.
  const fan = new AudioBufferSourceNode(context, { buffer: noise });
  const blades = new BiquadFilterNode(context, { type: 'bandpass', frequency: 220, Q: 0.7 });
  blades.frequency.setValueAtTime(220, start);
  blades.frequency.exponentialRampToValueAtTime(750, start + 1.3);
  fan.connect(blades).connect(swell(0.08, 0.05, 1.1, 1.9, 0.9));
  fan.start(start, 0, 2.9);
  // Disk, whining up to speed.
  tone('sawtooth', 45, 118, 1.2, swell(0.022, 0.08, 0.9, 1.9, 0.8), 0.08, 2.8);
  tone('sine', 300, 1870, 1.4, swell(0.014, 0.15, 1.1, 1.9, 0.7), 0.15, 2.7);
  // All is well.
  tone('square', 1000, 1000, 0.1, swell(0.06, 0.72, 0.003, 0.88, 0.006), 0.72, 0.9);
  // Floppy drive: a run of steps out, and back.
  for (let i = 0; i < 9; i++) {
    const delay = 1.02 + i * 0.026 + (i > 4 ? 0.09 : 0);
    puff({ level: 1.1, seconds: 0.026, from: i > 4 ? 620 : 500, q: 2.5, echo: 0, attack: 0.002, delay, out });
  }
  // Hard disk.
  for (let at = 1.38; at < 1.98; at += 0.018 + Math.random() ** 2 * 0.09) puff({ level: vary(0.42, 0.5), seconds: 0.016, from: vary(1500, 0.3), q: 2, echo: 0, attack: 0.001, delay: at, out });
  return () => {
    out.gain.setTargetAtTime(0, context.currentTime, 0.04);
    setTimeout(() => out.disconnect(), 400);
  };
}
/** The desktop appears. */
export function computerReady() {
  note(523, 523, 0.08, 0.22, 0.2, 'triangle');
  note(784, 784, 0.08, 0.4, 0.2, 'triangle', 0.11);
}
export const pressKey = () => puff({ level: vary(0.03, 0.3), seconds: 0.03, from: vary(1900, 0.15), q: 1.4, echo: 0.12 });

/** Follows the player, once a frame. */
export function surroundings(inside: boolean) {
  if (!kit) return;
  toward(kit.wind.gain, inside ? 0.07 : 0.2, 0.5);
  toward(kit.room.gain, inside ? 0.018 : 0.002, 0.5);
}
/** While a line is being drawn. `speed` is in pixels moved since the last call; soot is softer than chalk. */
export function scratch(speed: number, soot: boolean) {
  if (!kit) return;
  kit.scratchTone.frequency.value = soot ? 1500 : 2900;
  const { gain } = kit.scratch;
  const now = kit.context.currentTime;
  gain.cancelScheduledValues(now);
  gain.setTargetAtTime(Math.min(1, speed / 25) * 0.05, now, 0.02);
  gain.setTargetAtTime(0, now + 0.06, 0.05);
}
