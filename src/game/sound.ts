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
  rush: GainNode;
  rushTone: BiquadFilterNode;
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
  const rush = loop('bandpass', 300, 0.5);
  const scratch = loop('bandpass', 2600, 1.1);
  return { context, master, echo, noise, wind, room, rush: rush.gain, rushTone: rush.tone, scratch: scratch.gain, scratchTone: scratch.tone };
}

const toward = (value: AudioParam, target: number, seconds: number) => value.setTargetAtTime(target, kit!.context.currentTime, seconds);

/** Browsers allow sound only after a click or a key, so this is called from one. Does nothing until sound is wanted. */
export function wake() {
  if (!kit && !wanted) return;
  try {
    kit ??= make();
    void kit.context.resume().catch(() => {});
    toward(kit.master.gain, wanted ? VOLUME : 0, 0.4);
  } catch (error) {
    console.warn('Sound is not available.', error); // the game plays on without it
  }
}

export function setSound(on: boolean) {
  wanted = on;
  if (kit) toward(kit.master.gain, on ? VOLUME : 0, 0.1);
}
export const soundState = () => (kit ? `${kit.context.state}, ${wanted ? 'on' : 'off'}` : 'not started');

/** A short breath of filtered noise. */
function puff({ level, seconds, from, to = from, type = 'bandpass', q = 0.8, echo = 0.3, delay = 0 }: {
  level: number; seconds: number; from: number; to?: number; type?: BiquadFilterType; q?: number; echo?: number; delay?: number;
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
  gain.gain.linearRampToValueAtTime(level, start + Math.min(0.012, seconds / 4));
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  source.connect(tone).connect(gain);
  gain.connect(master);
  gain.connect(new GainNode(context, { gain: echo })).connect(hall);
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

/** A shoe on stone. Outside it rings across the void; inside the room keeps it close. */
export function footstep(inside: boolean, weight = 1) {
  const echo = inside ? 0.35 : 0.9;
  puff({ level: vary(0.1, 0.25) * weight, seconds: 0.09, from: vary(900, 0.2), to: 320, type: 'lowpass', q: 0.5, echo });
  puff({ level: vary(0.028, 0.3) * weight, seconds: 0.035, from: vary(2600, 0.2), echo });
  note(vary(88, 0.08), 48, 0.11 * weight, 0.1, echo);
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
export function startComputer() {
  puff({ level: 0.07, seconds: 0.03, from: 1800, echo: 0.3 });
  note(58, 116, 0.035, 1.9, 0.1, 'triangle', 0.05);
  for (let i = 0; i < 7; i++) puff({ level: vary(0.012, 0.4), seconds: 0.03, from: 700, echo: 0.1, delay: 0.35 + i * 0.2 + Math.random() * 0.08 });
}
export const computerReady = () => note(660, 660, 0.02, 0.16, 0.2, 'triangle');
export const pressKey = () => puff({ level: vary(0.03, 0.3), seconds: 0.03, from: vary(1900, 0.15), q: 1.4, echo: 0.12 });

/** Follows the player, once a frame. `rush` is the speed of fast travel. */
export function surroundings(inside: boolean, rush: number) {
  if (!kit) return;
  toward(kit.wind.gain, inside ? 0.07 : 0.2, 0.5);
  toward(kit.room.gain, inside ? 0.018 : 0.002, 0.5);
  const share = Math.min(1, rush / 30);
  toward(kit.rush.gain, share * 0.16, 0.12);
  toward(kit.rushTone.frequency, 250 + share * 500, 0.2);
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
