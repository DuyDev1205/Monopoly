// Studio-grade Procedural WebAudio SFX Engine (zero external audio files, 100% offline & instant).
// Layered synthesis: master compressor, warm studio reverb send, stereo panning, filtered noise bursts,
// harmonic bell/brass/impact layers, UI micro-feedback, and full cinematic bankruptcy cutscene audio.

export function createAudio(getCtx, { initialEnabled = true, initialVolume = 0.8 } = {}) {
  let enabled = !!initialEnabled;
  let volume = Math.max(0, Math.min(1, Number.isFinite(initialVolume) ? initialVolume : 0.8));

  let ctx = null;
  let master = null;
  let dryBus = null;
  let wetBus = null;
  let noiseBuf = null;
  let lastHoverAt = 0;

  function ensure() {
    if (!enabled || volume <= 0.001) return null;
    const c = getCtx?.();
    if (!c) return null;
    if (c.state === 'suspended') {
      try { c.resume()?.catch?.(() => {}); } catch {}
    }
    if (ctx !== c || !master) {
      ctx = c;
      master = ctx.createGain();
      master.gain.value = volume;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.16;

      dryBus = ctx.createGain();
      dryBus.gain.value = 1.0;

      // Algorithmic warm hall reverb impulse (~1.35s)
      const irLen = Math.floor(ctx.sampleRate * 1.35);
      const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < irLen; i++) {
          const env = Math.pow(1 - i / irLen, 2.75);
          const raw = (Math.random() * 2 - 1) * env;
          lp = lp * 0.62 + raw * 0.38;
          d[i] = lp;
        }
      }
      const conv = ctx.createConvolver();
      conv.buffer = ir;
      wetBus = ctx.createGain();
      wetBus.gain.value = 0.28;

      dryBus.connect(master);
      conv.connect(wetBus);
      wetBus.connect(master);
      master.connect(comp).connect(ctx.destination);
      wetBus._conv = conv;

      // Shared white-noise buffer (2 seconds)
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const nd = noiseBuf.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    }
    return ctx;
  }

  function route(node, { pan = 0, wet = 0.15 } = {}) {
    if (!ctx) return;
    let out = node;
    if (pan && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(p);
      out = p;
    }
    out.connect(dryBus);
    if (wet > 0.001 && wetBus?._conv) {
      const sg = ctx.createGain();
      sg.gain.value = wet;
      out.connect(sg).connect(wetBus._conv);
    }
  }

  // Synthesize a shaped tone with optional pitch glide, filter & reverb send
  function tone({
    freq = 440,
    freqEnd = null,
    type = 'sine',
    start = 0,
    dur = 0.14,
    attack = 0.004,
    vol = 0.16,
    cutoff = 8000,
    q = 1,
    pan = 0,
    wet = 0.18,
  } = {}) {
    const c = ensure();
    if (!c) return;
    const t0 = c.currentTime + Math.max(0, start);
    const osc = c.createOscillator();
    const flt = c.createBiquadFilter();
    const g = c.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (freqEnd != null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
    }

    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(cutoff, t0);
    flt.Q.value = q;

    const peak = Math.max(0.0002, vol);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + Math.min(attack, dur * 0.4));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    osc.connect(flt).connect(g);
    route(g, { pan, wet });
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  // Synthesize filtered noise burst (impacts, dice rattle, whoosh, fire, shatter)
  function noise({
    start = 0,
    dur = 0.12,
    attack = 0.003,
    vol = 0.14,
    filterType = 'bandpass',
    freq = 1600,
    freqEnd = null,
    q = 1.2,
    pan = 0,
    wet = 0.16,
  } = {}) {
    const c = ensure();
    if (!c || !noiseBuf) return;
    const t0 = c.currentTime + Math.max(0, start);
    const src = c.createBufferSource();
    src.buffer = noiseBuf;
    const flt = c.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(Math.max(30, freq), t0);
    if (freqEnd != null) {
      flt.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t0 + dur);
    }
    flt.Q.value = q;

    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t0 + Math.min(attack, dur * 0.45));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    src.connect(flt).connect(g);
    route(g, { pan, wet });
    src.start(t0, Math.random() * 0.8);
    src.stop(t0 + dur + 0.03);
  }

  // Metallic bell / royal chime voice
  function chime(freq, { start = 0, dur = 0.42, vol = 0.12, pan = 0, wet = 0.35 } = {}) {
    tone({ freq, type: 'triangle', start, dur, vol, cutoff: 7200, pan, wet });
    tone({ freq: freq * 2.0, type: 'sine', start, dur: dur * 0.72, vol: vol * 0.42, cutoff: 9500, pan, wet });
    tone({ freq: freq * 3.01, type: 'sine', start, dur: dur * 0.38, vol: vol * 0.18, cutoff: 11000, pan, wet });
  }

  const STEP_SCALE = [523.25, 587.33, 659.25, 739.99, 783.99, 880.0, 987.77, 1046.5, 1174.66, 1318.51, 1396.91, 1567.98];

  const api = {
    get enabled() { return enabled; },
    get volume() { return volume; },
    setEnabled(v) {
      enabled = !!v;
      if (master && ctx) master.gain.setTargetAtTime(enabled ? volume : 0, ctx.currentTime, 0.02);
    },
    setVolume(v) {
      volume = Math.max(0, Math.min(1, Number(v) || 0));
      if (master && ctx) master.gain.setTargetAtTime(enabled ? volume : 0, ctx.currentTime, 0.02);
    },

    // ---------- UI Micro-interactions ----------
    uiClick() {
      tone({ freq: 780, freqEnd: 420, type: 'triangle', dur: 0.045, vol: 0.11, cutoff: 3400, wet: 0.08 });
      noise({ dur: 0.022, vol: 0.04, filterType: 'highpass', freq: 2600, wet: 0.05 });
    },
    uiHover() {
      const now = performance.now();
      if (now - lastHoverAt < 55) return;
      lastHoverAt = now;
      tone({ freq: 1120, freqEnd: 940, type: 'sine', dur: 0.026, vol: 0.035, cutoff: 4000, wet: 0.05 });
    },
    uiOpen() {
      tone({ freq: 330, freqEnd: 660, type: 'sine', dur: 0.16, attack: 0.02, vol: 0.09, wet: 0.25 });
      chime(880, { start: 0.04, dur: 0.22, vol: 0.06, wet: 0.28 });
    },
    uiClose() {
      tone({ freq: 520, freqEnd: 260, type: 'sine', dur: 0.13, attack: 0.01, vol: 0.08, wet: 0.18 });
    },
    uiSelect() {
      chime(659.25, { dur: 0.18, vol: 0.09, pan: -0.15 });
      chime(987.77, { start: 0.045, dur: 0.24, vol: 0.09, pan: 0.15 });
    },
    uiError() {
      tone({ freq: 210, freqEnd: 155, type: 'sawtooth', dur: 0.11, vol: 0.11, cutoff: 950, wet: 0.1 });
      tone({ freq: 165, freqEnd: 120, type: 'sawtooth', start: 0.09, dur: 0.14, vol: 0.11, cutoff: 820, wet: 0.1 });
    },

    // ---------- Dice & Movement ----------
    dice(i = 0) {
      const pan = (Math.random() - 0.5) * 0.5;
      const pitch = 210 + Math.random() * 140 + i * 16;
      // Ivory/wooden tap resonance + dry percussive transient
      tone({ freq: pitch, freqEnd: pitch * 0.58, type: 'triangle', dur: 0.052, vol: 0.13, cutoff: 2600, pan, wet: 0.14 });
      noise({ dur: 0.036, vol: 0.12, filterType: 'bandpass', freq: 1550 + Math.random() * 950, q: 2.2, pan, wet: 0.12 });
    },
    diceLand() {
      tone({ freq: 145, freqEnd: 72, type: 'sine', dur: 0.12, vol: 0.19, cutoff: 800, wet: 0.16 });
      noise({ dur: 0.05, vol: 0.13, filterType: 'bandpass', freq: 1100, q: 1.5, wet: 0.14 });
    },
    diceDouble() {
      [587.33, 739.99, 880, 1174.66].forEach((f, k) => {
        chime(f, { start: k * 0.055, dur: 0.36, vol: 0.11, pan: (k - 1.5) * 0.22, wet: 0.38 });
      });
    },
    step(idx = 0) {
      const f = STEP_SCALE[idx % STEP_SCALE.length];
      tone({ freq: f * 0.5, freqEnd: f * 0.48, type: 'triangle', dur: 0.075, vol: 0.13, cutoff: 2400, wet: 0.16 });
      tone({ freq: f, type: 'sine', dur: 0.06, vol: 0.065, cutoff: 4200, wet: 0.18 });
      noise({ dur: 0.02, vol: 0.045, filterType: 'bandpass', freq: 1900, q: 2.0, wet: 0.08 });
    },
    flyTakeoff() {
      noise({ dur: 0.48, attack: 0.08, vol: 0.15, filterType: 'bandpass', freq: 420, freqEnd: 2400, q: 1.8, wet: 0.28 });
      tone({ freq: 240, freqEnd: 720, type: 'sine', dur: 0.44, attack: 0.06, vol: 0.11, wet: 0.32 });
    },
    flyLand() {
      noise({ dur: 0.24, attack: 0.01, vol: 0.13, filterType: 'bandpass', freq: 1600, freqEnd: 380, q: 1.4, wet: 0.22 });
      tone({ freq: 170, freqEnd: 62, type: 'sine', dur: 0.20, vol: 0.20, wet: 0.22 });
    },

    // ---------- Economy & Transactions ----------
    clink() {
      const base = 2250 + Math.random() * 620;
      const pan = (Math.random() - 0.5) * 0.65;
      tone({ freq: base, type: 'sine', dur: 0.11, vol: 0.075, pan, wet: 0.28 });
      tone({ freq: base * 1.49, type: 'sine', dur: 0.085, vol: 0.048, pan, wet: 0.28 });
    },
    coin() {
      chime(1046.5, { dur: 0.24, vol: 0.11, pan: -0.15 });
      chime(1318.51, { start: 0.065, dur: 0.32, vol: 0.12, pan: 0.15 });
    },
    salary() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, k) => {
        chime(f, { start: k * 0.06, dur: 0.42, vol: 0.11, pan: (k - 1.5) * 0.18, wet: 0.36 });
      });
    },
    pay(heavy = false) {
      const f0 = heavy ? 220 : 280;
      tone({ freq: f0, freqEnd: f0 * 0.48, type: 'sawtooth', dur: heavy ? 0.36 : 0.22, vol: heavy ? 0.15 : 0.10, cutoff: heavy ? 1100 : 1400, wet: 0.24 });
      tone({ freq: heavy ? 86 : 115, freqEnd: 42, type: 'sine', dur: heavy ? 0.38 : 0.18, vol: heavy ? 0.28 : 0.16, wet: 0.22 });
      if (heavy) {
        noise({ dur: 0.22, vol: 0.14, filterType: 'lowpass', freq: 900, freqEnd: 220, wet: 0.25 });
      }
    },

    // ---------- Building & Property ----------
    buy() {
      tone({ freq: 155, freqEnd: 78, type: 'sine', dur: 0.14, vol: 0.20, wet: 0.18 });
      chime(523.25, { start: 0.03, dur: 0.30, vol: 0.10, pan: -0.2 });
      chime(659.25, { start: 0.085, dur: 0.34, vol: 0.11, pan: 0.2 });
      chime(783.99, { start: 0.14, dur: 0.42, vol: 0.12, pan: 0 });
    },
    build() {
      tone({ freq: 185, freqEnd: 74, type: 'triangle', dur: 0.15, vol: 0.22, cutoff: 1200, wet: 0.18 });
      noise({ dur: 0.06, vol: 0.13, filterType: 'bandpass', freq: 920, q: 1.5, wet: 0.16 });
      chime(440, { start: 0.06, dur: 0.26, vol: 0.10 });
      chime(554.37, { start: 0.12, dur: 0.30, vol: 0.10 });
    },
    upgrade(lvl = 2) {
      const notes = lvl >= 4
        ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98]
        : [523.25, 659.25, 783.99, 1046.5];
      if (lvl >= 4) {
        tone({ freq: 130.81, type: 'triangle', dur: 0.95, attack: 0.04, vol: 0.20, cutoff: 900, wet: 0.4 });
      }
      notes.forEach((f, k) => {
        chime(f, { start: k * 0.075, dur: lvl >= 4 ? 0.62 : 0.38, vol: 0.11, pan: ((k % 2 ? 1 : -1) * 0.25), wet: 0.4 });
      });
    },
    buyout() {
      // Dramatic gavel + takeover chord
      tone({ freq: 140, freqEnd: 52, type: 'sine', dur: 0.28, vol: 0.28, wet: 0.28 });
      noise({ dur: 0.09, vol: 0.18, filterType: 'bandpass', freq: 1200, q: 1.2, wet: 0.22 });
      [392, 493.88, 587.33, 783.99].forEach((f, k) => {
        chime(f, { start: 0.08 + k * 0.05, dur: 0.48, vol: 0.10, pan: (k - 1.5) * 0.2, wet: 0.38 });
      });
    },
    sell() {
      tone({ freq: 340, freqEnd: 170, type: 'triangle', dur: 0.22, vol: 0.15, cutoff: 1400, wet: 0.22 });
      noise({ dur: 0.16, vol: 0.12, filterType: 'lowpass', freq: 1100, freqEnd: 320, wet: 0.2 });
      setTimeout(() => api.clink(), 90);
      setTimeout(() => api.clink(), 180);
    },

    // ---------- Cards, Festival, Monopoly, Attacks ----------
    card(toneKind = 'move') {
      // Card swoosh
      noise({ dur: 0.18, attack: 0.03, vol: 0.12, filterType: 'bandpass', freq: 900, freqEnd: 2800, q: 1.5, wet: 0.22 });
      if (toneKind === 'good') {
        [659.25, 783.99, 987.77, 1318.51].forEach((f, k) => chime(f, { start: 0.16 + k * 0.06, dur: 0.42, vol: 0.10, wet: 0.36 }));
      } else if (toneKind === 'bad') {
        tone({ freq: 311.13, freqEnd: 277.18, type: 'sawtooth', start: 0.18, dur: 0.38, vol: 0.11, cutoff: 1300, wet: 0.34 });
        tone({ freq: 220, freqEnd: 185, type: 'triangle', start: 0.24, dur: 0.45, vol: 0.14, cutoff: 900, wet: 0.36 });
      } else if (toneKind === 'fire') {
        noise({ start: 0.14, dur: 0.42, attack: 0.04, vol: 0.18, filterType: 'bandpass', freq: 620, freqEnd: 1750, q: 1.0, wet: 0.32 });
        tone({ freq: 240, freqEnd: 145, type: 'sawtooth', start: 0.18, dur: 0.34, vol: 0.12, cutoff: 1400, wet: 0.28 });
      } else {
        chime(659.25, { start: 0.14, dur: 0.32, vol: 0.10, pan: -0.2 });
        chime(880, { start: 0.22, dur: 0.38, vol: 0.11, pan: 0.2 });
      }
    },
    festival() {
      [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, k) => {
        chime(f, { start: k * 0.065, dur: 0.5, vol: 0.11, pan: (k - 2) * 0.2, wet: 0.42 });
      });
      setTimeout(() => api.fireworkPop(), 220);
      setTimeout(() => api.fireworkPop(), 480);
    },
    fireworkPop() {
      const pan = (Math.random() - 0.5) * 0.8;
      tone({ freq: 150, freqEnd: 46, type: 'sine', dur: 0.18, vol: 0.20, pan, wet: 0.32 });
      noise({ dur: 0.28, attack: 0.005, vol: 0.16, filterType: 'bandpass', freq: 2600, freqEnd: 780, q: 0.9, pan, wet: 0.38 });
      for (let k = 0; k < 4; k++) {
        noise({ start: 0.06 + k * 0.055, dur: 0.045, vol: 0.075, filterType: 'highpass', freq: 3400, pan: pan + (Math.random() - 0.5) * 0.3, wet: 0.3 });
      }
    },
    monopoly() {
      // Royal brass + sparkling arpeggio
      [261.63, 329.63, 392.0, 523.25].forEach((f) => {
        tone({ freq: f, type: 'sawtooth', start: 0.02, dur: 0.85, attack: 0.06, vol: 0.065, cutoff: 1850, wet: 0.44 });
      });
      [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].forEach((f, k) => {
        chime(f, { start: 0.12 + k * 0.075, dur: 0.65, vol: 0.11, pan: (k - 2.5) * 0.18, wet: 0.45 });
      });
    },
    burn() {
      noise({ dur: 0.72, attack: 0.06, vol: 0.22, filterType: 'bandpass', freq: 480, freqEnd: 1350, q: 0.9, wet: 0.32 });
      tone({ freq: 140, freqEnd: 58, type: 'sawtooth', dur: 0.52, vol: 0.16, cutoff: 760, wet: 0.3 });
      for (let k = 0; k < 6; k++) {
        noise({ start: 0.08 + k * 0.1, dur: 0.05, vol: 0.09, filterType: 'highpass', freq: 2800 + Math.random() * 1600, pan: (Math.random() - 0.5) * 0.5, wet: 0.24 });
      }
    },
    demolish() {
      // Deep seismic detonation + crumbling rubble
      tone({ freq: 112, freqEnd: 28, type: 'sine', dur: 0.65, vol: 0.38, wet: 0.36 });
      tone({ freq: 195, freqEnd: 46, type: 'sawtooth', dur: 0.48, vol: 0.18, cutoff: 950, wet: 0.32 });
      noise({ dur: 0.58, attack: 0.008, vol: 0.26, filterType: 'lowpass', freq: 1900, freqEnd: 240, wet: 0.38 });
      for (let k = 0; k < 5; k++) {
        noise({ start: 0.15 + k * 0.09, dur: 0.08, vol: 0.11, filterType: 'bandpass', freq: 900 + Math.random() * 1400, q: 1.4, pan: (Math.random() - 0.5) * 0.7, wet: 0.25 });
      }
    },
    island() {
      tone({ freq: 520, freqEnd: 115, type: 'triangle', dur: 0.55, vol: 0.16, cutoff: 2100, wet: 0.36 });
      noise({ start: 0.28, dur: 0.32, vol: 0.14, filterType: 'bandpass', freq: 720, freqEnd: 220, q: 1.2, wet: 0.3 });
    },
    turn() {
      chime(739.99, { dur: 0.28, vol: 0.10, pan: -0.12, wet: 0.32 });
      chime(987.77, { start: 0.065, dur: 0.34, vol: 0.11, pan: 0.12, wet: 0.35 });
    },
    debtWarn() {
      tone({ freq: 78, freqEnd: 48, type: 'sine', dur: 0.24, vol: 0.25, wet: 0.24 });
      tone({ freq: 72, freqEnd: 44, type: 'sine', start: 0.22, dur: 0.28, vol: 0.20, wet: 0.24 });
    },
    win() {
      const fanfare = [
        [523.25, 0.0, 0.24], [659.25, 0.12, 0.24], [783.99, 0.24, 0.24],
        [1046.5, 0.38, 0.65], [783.99, 0.62, 0.24], [1046.5, 0.78, 0.95],
      ];
      [130.81, 196.0, 261.63].forEach((f) => {
        tone({ freq: f, type: 'triangle', start: 0.38, dur: 1.4, attack: 0.06, vol: 0.12, cutoff: 1200, wet: 0.46 });
      });
      fanfare.forEach(([f, st, d], k) => {
        chime(f, { start: st, dur: d, vol: 0.13, pan: (k % 2 ? 0.18 : -0.18), wet: 0.44 });
      });
      setTimeout(() => api.fireworkPop(), 480);
      setTimeout(() => api.fireworkPop(), 860);
      setTimeout(() => api.fireworkPop(), 1250);
    },

    // ---------- Cinematic Bankruptcy Elimination Cutscene Audio ----------
    cutsceneStart() {
      // Iconic cinematic sub-drop + brass BWAAAM + time-freeze downsweep
      tone({ freq: 118, freqEnd: 30, type: 'sine', dur: 1.35, attack: 0.02, vol: 0.42, wet: 0.45 });
      tone({ freq: 82.41, freqEnd: 73.42, type: 'sawtooth', start: 0.04, dur: 1.45, attack: 0.08, vol: 0.15, cutoff: 760, wet: 0.48 });
      tone({ freq: 123.47, freqEnd: 110.0, type: 'sawtooth', start: 0.06, dur: 1.4, attack: 0.1, vol: 0.11, cutoff: 1120, wet: 0.48 });
      noise({ dur: 0.65, attack: 0.02, vol: 0.22, filterType: 'bandpass', freq: 2400, freqEnd: 180, q: 1.2, wet: 0.42 });
    },
    cutsceneCharge() {
      // Tiếng tích tụ năng lượng dâng cao trào + tiếng rút kiếm kim loại lanh lảnh
      tone({ freq: 110, freqEnd: 680, type: 'sawtooth', dur: 0.72, attack: 0.12, vol: 0.11, cutoff: 2600, wet: 0.42 });
      tone({ freq: 220, freqEnd: 1320, type: 'sine', start: 0.08, dur: 0.65, attack: 0.14, vol: 0.085, wet: 0.44 });
      noise({ dur: 0.68, attack: 0.15, vol: 0.16, filterType: 'bandpass', freq: 380, freqEnd: 4600, q: 2.2, wet: 0.36 });
      // Ánh mắt lóe sáng (anime glint chime)
      chime(1760, { start: 0.18, dur: 0.38, vol: 0.10, wet: 0.45 });
    },
    cutsceneComboSlash(idx = 0) {
      const pan = idx === 0 ? -0.45 : idx === 1 ? 0.45 : 0;
      const mul = 1 + idx * 0.22;
      noise({ dur: 0.19, attack: 0.003, vol: 0.28, filterType: 'bandpass', freq: 3800 * mul, freqEnd: 580, q: 1.3, pan, wet: 0.36 });
      tone({ freq: 1650 * mul, freqEnd: 290, type: 'sawtooth', dur: 0.20, vol: 0.14, cutoff: 5200, pan, wet: 0.36 });
      tone({ freq: 135 * mul, freqEnd: 40, type: 'sine', dur: 0.24, vol: 0.30, pan, wet: 0.28 });
    },
    cutsceneImpactBoom() {
      // Đòn kết liễu thiên lôi giáng thế + nổ địa chấn + bão mảnh kính + chuông tử thần
      tone({ freq: 130, freqEnd: 24, type: 'sine', dur: 1.15, attack: 0.005, vol: 0.48, wet: 0.48 });
      tone({ freq: 92, freqEnd: 32, type: 'sawtooth', dur: 0.85, attack: 0.01, vol: 0.22, cutoff: 900, wet: 0.46 });
      noise({ dur: 0.78, attack: 0.004, vol: 0.36, filterType: 'lowpass', freq: 4200, freqEnd: 160, wet: 0.48 });
      // Tia sét rẹt điện
      for (let k = 0; k < 4; k++) {
        noise({ start: k * 0.055, dur: 0.07, vol: 0.22, filterType: 'bandpass', freq: 3200 + k * 700, q: 2.0, pan: (Math.random() - 0.5) * 1.2, wet: 0.38 });
      }
      // Mảnh kính vỡ tan rải stereo
      for (let k = 0; k < 14; k++) {
        const f = 1700 + Math.random() * 3400;
        tone({ freq: f, freqEnd: f * 0.9, type: 'sine', start: 0.04 + k * 0.036, dur: 0.16 + Math.random() * 0.16, vol: 0.068, pan: (Math.random() - 0.5) * 1.5, wet: 0.44 });
      }
      // Chuông tử thần ngân dài
      tone({ freq: 146.83, type: 'triangle', start: 0.12, dur: 1.9, attack: 0.01, vol: 0.18, cutoff: 1650, wet: 0.58 });
      tone({ freq: 293.66 * 1.18, type: 'sine', start: 0.12, dur: 1.35, attack: 0.01, vol: 0.09, wet: 0.58 });
    },
    cutsceneSlash() {
      api.cutsceneComboSlash(0);
    },
    cutsceneShatter() {
      // Crown shatter + solemn doom bell toll
      tone({ freq: 96, freqEnd: 34, type: 'sine', dur: 0.72, vol: 0.36, wet: 0.42 });
      noise({ dur: 0.42, attack: 0.005, vol: 0.24, filterType: 'highpass', freq: 2200, wet: 0.44 });
      // Glass / gold crystal shards tinkling across stereo field
      for (let k = 0; k < 10; k++) {
        const f = 1800 + Math.random() * 2800;
        tone({ freq: f, freqEnd: f * 0.92, type: 'sine', start: 0.03 + k * 0.042, dur: 0.16 + Math.random() * 0.14, vol: 0.065, pan: (Math.random() - 0.5) * 1.4, wet: 0.42 });
      }
      // Deep funeral bell partial
      tone({ freq: 146.83, type: 'triangle', start: 0.08, dur: 1.6, attack: 0.01, vol: 0.16, cutoff: 1600, wet: 0.55 });
      tone({ freq: 293.66 * 1.18, type: 'sine', start: 0.08, dur: 1.1, attack: 0.01, vol: 0.08, wet: 0.55 });
    },
    cutsceneSeal() {
      // Heavy iron PHÁ SẢN stamp slam
      tone({ freq: 105, freqEnd: 26, type: 'sine', dur: 0.55, vol: 0.42, wet: 0.4 });
      tone({ freq: 196, freqEnd: 62, type: 'square', dur: 0.18, vol: 0.12, cutoff: 900, wet: 0.35 });
      noise({ dur: 0.28, attack: 0.004, vol: 0.28, filterType: 'lowpass', freq: 1500, freqEnd: 200, wet: 0.4 });
    },
    cutsceneOut() {
      // Somber low chord fade
      tone({ freq: 110, freqEnd: 98, type: 'triangle', dur: 0.9, attack: 0.08, vol: 0.10, cutoff: 650, wet: 0.5 });
      tone({ freq: 164.81, freqEnd: 146.83, type: 'sine', start: 0.05, dur: 0.85, attack: 0.1, vol: 0.065, wet: 0.5 });
    },
  };

  return api;
}
