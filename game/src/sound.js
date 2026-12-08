// Synthesised sounds, WebAudio only, no files: a kick thump, the referee's
// whistle, a crowd cheer, a click, a pass whoosh, a save thud, and a quiet
// background music loop (a bright chord groove that starts on kickoff).
// Everything is guarded, so a browser that refuses audio simply plays silent.

export function createSound() {
  let context = null;
  let muted = false;
  let cheerNodes = null;
  let musicNodes = null;
  let musicTimer = null;

  function ensure() {
    if (context) return context;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return null;
      context = new AudioContext();
    } catch {
      context = null;
    }
    return context;
  }

  /** Call from a user gesture: browsers only allow audio after one. */
  function unlock() {
    const ctx = ensure();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  function tone(freq, dur, type, gain, slideTo, when) {
    const ctx = ensure();
    if (!ctx || muted) return;
    try {
      const t0 = ctx.currentTime + (when || 0);
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      amp.gain.setValueAtTime(gain, t0);
      amp.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      osc.connect(amp);
      amp.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur);
    } catch {
      // Audio is best-effort.
    }
  }

  function noise(dur, gain, filterFreq, when, type) {
    const ctx = ensure();
    if (!ctx || muted) return;
    try {
      const t0 = ctx.currentTime + (when || 0);
      const length = Math.floor(ctx.sampleRate * dur);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = type || 'bandpass';
      filter.frequency.value = filterFreq;
      const amp = ctx.createGain();
      amp.gain.setValueAtTime(gain, t0);
      amp.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      source.connect(filter);
      filter.connect(amp);
      amp.connect(ctx.destination);
      source.start(t0);
    } catch {
      // Audio is best-effort.
    }
  }

  // A bright four-chord loop (C – G – Am – F), bass + plucked lead, quiet
  // enough to sit under the match sounds. One bar per chord, 132 bpm.
  const CHORDS = [
    [130.81, 164.81, 196.0], // C3 E3 G3
    [98.0, 123.47, 146.83], // G2 B2 D3
    [110.0, 130.81, 164.81], // A2 C3 E3
    [87.31, 130.81, 174.61], // F2 C3 F3
  ];
  const LEAD = [523.25, 659.25, 783.99, 659.25, 587.33, 523.25, 440.0, 523.25];
  const BAR = 60 / 132 * 4;

  function playBar(index) {
    const ctx = ensure();
    if (!ctx || muted) return;
    const chord = CHORDS[index % CHORDS.length];
    for (const f of chord) tone(f, BAR * 0.95, 'triangle', 0.05);
    tone(chord[0] / 2, BAR * 0.95, 'sine', 0.09);
    const lead = LEAD[index % LEAD.length];
    tone(lead, 0.22, 'square', 0.025);
    tone(lead * 1.5, 0.22, 'square', 0.018, undefined, 0.24);
  }

  function startMusic() {
    const ctx = ensure();
    if (!ctx || musicTimer) return;
    let bar = 0;
    const tick = () => {
      if (muted) return;
      playBar(bar);
      bar += 1;
    };
    tick();
    musicTimer = setInterval(tick, BAR * 1000);
  }

  function stopMusic() {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
    if (musicNodes) {
      try {
        musicNodes.stop();
      } catch {
        // Already stopped.
      }
      musicNodes = null;
    }
  }

  return {
    unlock,
    get muted() {
      return muted;
    },
    toggleMute() {
      muted = !muted;
      if (muted) stopMusic();
      if (cheerNodes) {
        try {
          cheerNodes.stop();
        } catch {
          // Already stopped.
        }
        cheerNodes = null;
      }
      return muted;
    },
    /** Start the background music loop (call on kickoff). */
    startMusic,
    /** Stop the background music loop (call at full time). */
    stopMusic,
    /** The thump of a boot on the ball. */
    kick() {
      tone(120, 0.09, 'sine', 0.5, 55);
      noise(0.06, 0.25, 900);
    },
    /** A pass: a soft whoosh rising in pitch. */
    pass() {
      noise(0.18, 0.16, 1600);
      tone(420, 0.16, 'sine', 0.1, 760);
    },
    /** A shot: a harder thump plus a rising whistle of air. */
    shoot() {
      tone(95, 0.12, 'sine', 0.6, 45);
      noise(0.22, 0.3, 2200);
    },
    /** A save: a dull thud. */
    save() {
      tone(85, 0.14, 'sine', 0.55, 40);
      noise(0.1, 0.2, 500);
    },
    /** A tackle: a short scuff. */
    tackle() {
      noise(0.09, 0.22, 700);
    },
    /** The referee's whistle: one blast, or two for full time. */
    whistle(blasts) {
      for (let i = 0; i < blasts; i += 1) {
        setTimeout(() => tone(2350, 0.32, 'square', 0.12), i * 420);
      }
    },
    /** The crowd roaring for a goal: a swell of noise that fades. */
    cheer() {
      noise(1.6, 0.5, 700);
      noise(1.2, 0.3, 1400);
      // A rising celebratory arpeggio over the roar.
      tone(523.25, 0.5, 'triangle', 0.12);
      tone(659.25, 0.5, 'triangle', 0.12, undefined, 0.12);
      tone(783.99, 0.7, 'triangle', 0.14, undefined, 0.24);
    },
    /** A small click for menus and kickoff. */
    click() {
      tone(660, 0.07, 'triangle', 0.2);
    },
  };
}
