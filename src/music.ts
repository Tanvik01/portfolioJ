// A small endless piece for the pond: soft felt-piano notes over a slow, warm pad, with water murmuring underneath.
// Everything is made in the browser, so there is no file to load and it never loops.
const BEAT = 60 / 50;
const BAR = 8 * BEAT;
const CHORDS = [[50, 57, 61, 64, 66], [47, 54, 57, 62, 66], [43, 54, 59, 62, 66], [45, 52, 57, 59, 64]]; // Dmaj9, Bm7, Gmaj7, Aadd9
const TUNE = [57, 59, 62, 64, 66, 69, 71, 74, 76]; // D pentatonic
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
const some = (a: number, b: number) => a + Math.random() * (b - a);

// Returns a function that writes bar number n, starting at time t.
export function pondMusic(ctx: BaseAudioContext, out: AudioNode) {
  const rate = ctx.sampleRate;
  const gain = (value: number, to: AudioNode) => { const g = ctx.createGain(); g.gain.value = value; g.connect(to); return g; };
  const filter = (type: BiquadFilterType, freq: number, to: AudioNode) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = 0.4; f.connect(to); return f; };
  const buffer = (seconds: number, channels: number, fill: (d: Float32Array) => void) => { const b = ctx.createBuffer(channels, rate * seconds, rate); for (let c = 0; c < channels; c++) fill(b.getChannelData(c)); return b; };

  const room = ctx.createConvolver();
  room.buffer = buffer(4.5, 2, (d) => { let low = 0; for (let i = 0; i < d.length; i++) { low += (some(-1, 1) - low) * 0.12; d[i] = low * Math.min(1, i / 900) * (1 - i / d.length) ** 2.6; } });
  room.connect(gain(0.8, out));
  const keys = filter('lowpass', 1100, out); keys.connect(gain(0.9, room));
  const pad = filter('lowpass', 480, out); pad.connect(gain(0.5, room));
  const far = gain(0.9, room);

  // Water: noise shaped into a low murmur and a lighter trickle, each slowly rising and falling.
  const noise = buffer(7, 2, (d) => { for (let i = 0; i < d.length; i++) d[i] = some(-1, 1); });
  for (const [low, high, level, speed] of [[140, 420, 0.05, 0.06], [500, 1000, 0.008, 0.13]]) {
    const src = ctx.createBufferSource(), swell = ctx.createOscillator(), g = gain(level, out);
    src.buffer = noise; src.loop = true; src.connect(filter('highpass', low, filter('lowpass', high, g))); src.start();
    swell.frequency.value = speed; swell.connect(gain(level * 0.4, g.gain as unknown as AudioNode)); swell.start();
  }

  // A felt-damped piano key: rounded start, long fade, hardly any overtones.
  function key(note: number, t: number, level: number) {
    const pan = ctx.createStereoPanner(); pan.pan.value = some(-0.3, 0.3); pan.connect(keys);
    for (const [times, share, fade] of [[1, 1, 1.1], [2, 0.16, 0.6], [3, 0.03, 0.35]]) {
      const o = ctx.createOscillator(), g = gain(0, pan);
      o.frequency.value = hz(note) * times; o.connect(g);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level * share, t + 0.05); g.gain.setTargetAtTime(0, t + 0.05, fade);
      o.start(t); o.stop(t + fade * 7);
    }
  }
  function tone(type: OscillatorType, from: number, to: number, t: number, rise: number, length: number, level: number, dest: AudioNode, detune = 0) {
    const o = ctx.createOscillator(), g = gain(0, dest);
    o.type = type; o.detune.value = detune; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + rise); g.gain.setTargetAtTime(0, t + rise + (length - rise) * 0.5, (length - rise) * 0.2);
    o.connect(g); o.start(t); o.stop(t + length * 1.6);
  }

  let phrase: [number, number][] = []; // [half-beat, step in the tune], kept for four bars so the ear has something to follow
  return (n: number, t: number) => {
    const [bass, ...chord] = CHORDS[n % 4];
    tone('sine', hz(bass), hz(bass), t, 1.2, BAR + 1, 0.06, out);
    for (const note of chord) for (const detune of [-5, 5]) tone('triangle', hz(note), hz(note), t, 2.6, BAR + 4, 0.03, pad, detune);

    if (n % 4 === 0) {
      let step = 3 + Math.floor(some(0, 3));
      phrase = Array.from({ length: 14 }, (_, i) => i).filter((i) => i === 0 || Math.random() < (i % 2 ? 0.08 : 0.46)).map((i) => [i, (step = Math.max(0, Math.min(8, step + Math.floor(some(-2, 3)))))]);
    }
    phrase.forEach(([i, step], k) => {
      if (n % 4 === 3 && k > 2) return; // the last bar of four trails off
      const last = k === phrase.length - 1, near = chord.concat(chord.map((c) => c + 12)).filter((c) => TUNE.includes(c));
      const note = last ? near.reduce((a, b) => (Math.abs(b - TUNE[step]) < Math.abs(a - TUNE[step]) ? b : a)) : TUNE[step];
      key(note, t + (i * BEAT) / 2 + some(0, 0.04), some(0.13, 0.18));
    });
    chord.slice(0, 3).forEach((c, i) => key(c, t + i * 0.16, 0.07)); // the chord rolled gently to open the bar

    { const f = some(280, 460); tone('sine', f, f * 1.4, t + some(0, BAR), 0.03, 0.24, 0.03, far); } // a drip
  };
}

const button = document.querySelector<HTMLButtonElement>('#music');
if (button) {
  const ctx = new AudioContext(), volume = ctx.createGain();
  volume.gain.value = 0; volume.connect(ctx.destination);
  let on = true, write: ReturnType<typeof pondMusic> | undefined;
  try { on = localStorage.getItem('sound') !== 'off'; } catch {}
  const playing = () => on && ctx.state === 'running';
  const update = () => {
    if (playing() && !write) {
      write = pondMusic(ctx, volume);
      let bar = 0, next = ctx.currentTime + 0.15;
      const ahead = () => { while (next < ctx.currentTime + 3) { write!(bar++, next); next += BAR; } };
      ahead(); setInterval(ahead, 1000);
    }
    volume.gain.setTargetAtTime(playing() ? 0.42 : 0, ctx.currentTime, playing() ? 1.2 : 0.25);
    button.setAttribute('aria-pressed', String(playing())); button.lastElementChild!.textContent = playing() ? 'music on' : 'play music';
  };
  ctx.addEventListener('statechange', update);
  button.addEventListener('click', () => {
    on = !playing();
    try { localStorage.setItem('sound', on ? 'on' : 'off'); } catch {}
    if (on) ctx.resume(); else setTimeout(() => { if (!on) ctx.suspend(); }, 1200);
    update();
  });
  // It starts by itself where the browser allows sound, and otherwise on the first tap, click or key outside the film.
  if (on) ctx.resume(); else ctx.suspend();
  for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, (e) => { if (on && !document.hidden && ctx.state === 'suspended' && !(e.target as Element).closest('#music, video')) ctx.resume(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) ctx.suspend(); else if (on) ctx.resume(); });
}
