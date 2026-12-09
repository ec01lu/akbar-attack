type Ctx = AudioContext;

/**
 * Fully procedural audio: synthesized gunshots, echoes, footsteps, impacts,
 * ambience. No audio files to download.
 */
export class AudioEngine {
  ctx: Ctx | null = null;
  master!: GainNode;
  sfx!: GainNode;
  amb!: GainNode;
  echoSend!: GainNode;
  muted = false;
  volume = 0.8;

  private noise!: AudioBuffer;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private rumbleTimer = 4;
  private heartbeatTimer = 0;
  private lowHealth = false;

  // Secret ALLAHU SNACKBAR voice. One bundled clip, one voice at a time.
  private snackbarBuf: AudioBuffer | null = null;
  private snackbarLoading = false;
  private snackbarUntil = 0;
  snackbarPlays = 0;
  snackbarSkips = 0;

  init() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const ctx: Ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);

    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.9;
    this.sfx.connect(this.master);

    this.amb = ctx.createGain();
    this.amb.gain.value = 0.55;
    this.amb.connect(this.master);

    this.noise = this.makeNoise(2.2);

    // Open-desert slapback echo bus.
    const echoIn = ctx.createGain();
    echoIn.gain.value = 0.42;
    echoIn.connect(this.sfx);
    this.echoSend = ctx.createGain();
    this.echoSend.gain.value = 0.5;
    this.echoSend.connect(echoIn);
    for (const [time, fb, lp] of [[0.19, 0.32, 1600], [0.43, 0.24, 900], [0.85, 0.12, 520]] as const) {
      const d = ctx.createDelay(2);
      d.delayTime.value = time;
      const g = ctx.createGain();
      g.gain.value = fb;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lp;
      this.echoSend.connect(d);
      d.connect(f).connect(g).connect(echoIn);
      g.connect(d);
    }

    this.startAmbience();
    this.loadSnackbarVoice();
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : v, this.ctx.currentTime, 0.05);
  }

  setMuted(m: boolean) {
    this.muted = m;
    this.setVolume(this.volume);
  }

  private makeNoise(seconds: number) {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  private startAmbience() {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 340;
    const gain = ctx.createGain();
    gain.gain.value = 0.035;
    src.connect(filt).connect(gain).connect(this.amb);
    src.start();
    this.windGain = gain;
    this.windFilter = filt;

    // Slow wind modulator.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.015;
    lfo.connect(lfoGain).connect(gain.gain);
    lfo.start();
  }

  /** Call every frame. */
  update(dt: number) {
    if (!this.ctx) return;
    this.rumbleTimer -= dt;
    if (this.rumbleTimer <= 0) {
      this.rumbleTimer = 7 + Math.random() * 12;
      if (Math.random() < 0.65) this.distantRumble();
    }
    if (this.lowHealth) {
      this.heartbeatTimer -= dt;
      const rate = 0.72;
      if (this.heartbeatTimer <= 0) {
        this.heartbeatTimer = rate;
        this.heartbeat(0.35);
      }
    }
  }

  setLowHealth(on: boolean) {
    this.lowHealth = on;
  }

  private heartbeat(vol = 0.5) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const [off, g] of [[0, 1], [0.16, 0.55]] as const) {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(62, t + off);
      o.frequency.exponentialRampToValueAtTime(38, t + off + 0.12);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t + off);
      gain.gain.exponentialRampToValueAtTime(vol * g, t + off + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.2);
      o.connect(gain).connect(this.sfx);
      o.start(t + off);
      o.stop(t + off + 0.24);
    }
  }

  private noiseSource(dur: number) {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    return src;
  }

  private burst(o: {
    dur: number;
    type?: BiquadFilterType;
    freq: number;
    q?: number;
    gain: number;
    attack?: number;
    when?: number;
    dest?: AudioNode;
    rate?: number;
  }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + (o.when ?? 0);
    const src = this.noiseSource(o.dur);
    src.playbackRate.value = o.rate ?? 1;
    const f = ctx.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.frequency.setValueAtTime(o.freq, t);
    f.Q.value = o.q ?? 0.8;
    const g = ctx.createGain();
    const attack = o.attack ?? 0.002;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f).connect(g).connect(o.dest ?? this.sfx);
    src.start(t);
    src.stop(t + o.dur + 0.05);
    return { filter: f, gain: g, start: t };
  }

  private tone(o: {
    freq: number;
    endFreq?: number;
    dur: number;
    gain: number;
    type?: OscillatorType;
    when?: number;
    dest?: AudioNode;
  }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + (o.when ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.freq, t);
    if (o.endFreq) osc.frequency.exponentialRampToValueAtTime(o.endFreq, t + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    osc.connect(g).connect(o.dest ?? this.sfx);
    osc.start(t);
    osc.stop(t + o.dur + 0.05);
  }

  shot(kind: 'sniper' | 'rifle' | 'pistol' | 'enemyRifle' | 'enemySniper', dist = 0, pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const far = Math.min(1, dist / 420);
    const vol = 1 - far * 0.72;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    panner.connect(this.sfx);
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 16000 - far * 12500;
    lowpass.connect(panner);
    const dest = lowpass;

    const isHeavy = kind === 'sniper' || kind === 'enemySniper';
    const isPistol = kind === 'pistol';
    const base = isHeavy ? 1 : isPistol ? 0.62 : 0.78;

    // Supersonic crack
    this.burst({ dur: 0.045, type: 'highpass', freq: 2600 - far * 1500, gain: 0.5 * base * vol, dest, rate: 0.9 });
    // Body / boom
    this.burst({
      dur: isHeavy ? 0.4 : 0.22,
      type: 'lowpass',
      freq: isHeavy ? 900 : 1200,
      gain: 0.85 * base * vol,
      dest,
    });
    this.tone({
      freq: isHeavy ? 96 : isPistol ? 150 : 120,
      endFreq: isHeavy ? 38 : 58,
      dur: isHeavy ? 0.34 : 0.16,
      gain: 0.5 * base * vol,
      dest,
    });
    // Mechanical snap
    this.burst({ dur: 0.06, type: 'bandpass', freq: 3400, q: 3.2, gain: 0.14 * base * vol, dest, when: 0.01 });
    // Echo send for heavy guns
    if (this.echoSend && (isHeavy || dist > 30)) {
      const send = this.ctx.createGain();
      send.gain.value = (isHeavy ? 0.55 : 0.16) * (1 - far * 0.4);
      dest.connect(send).connect(this.echoSend);
    }
  }

  boltCycle() {
    if (!this.ctx) return;
    this.burst({ dur: 0.05, type: 'bandpass', freq: 2400, q: 2.5, gain: 0.16 });
    this.burst({ dur: 0.07, type: 'bandpass', freq: 1500, q: 2.0, gain: 0.20, when: 0.13 });
    this.burst({ dur: 0.04, type: 'highpass', freq: 3600, gain: 0.10, when: 0.30 });
    this.tone({ freq: 680, endFreq: 320, dur: 0.05, gain: 0.05, type: 'triangle', when: 0.13 });
  }

  reloadStep(step: number) {
    if (!this.ctx) return;
    if (step === 0) {
      this.burst({ dur: 0.06, type: 'bandpass', freq: 2100, q: 2, gain: 0.13 });
    } else if (step === 1) {
      this.burst({ dur: 0.09, type: 'bandpass', freq: 900, q: 1.5, gain: 0.18 });
      this.tone({ freq: 220, endFreq: 120, dur: 0.08, gain: 0.08 });
    } else if (step === 2) {
      this.burst({ dur: 0.05, type: 'bandpass', freq: 2800, q: 3, gain: 0.14 });
    } else {
      this.burst({ dur: 0.07, type: 'bandpass', freq: 1700, q: 2.4, gain: 0.15 });
    }
  }

  dryFire() {
    if (!this.ctx) return;
    this.burst({ dur: 0.035, type: 'bandpass', freq: 2600, q: 4, gain: 0.16 });
  }

  weaponSwitch() {
    if (!this.ctx) return;
    this.burst({ dur: 0.05, type: 'bandpass', freq: 1800, q: 2, gain: 0.10 });
    this.burst({ dur: 0.06, type: 'bandpass', freq: 2600, q: 2, gain: 0.08, when: 0.12 });
  }

  footstep(surface: string, vol = 1) {
    if (!this.ctx) return;
    const freq = surface === 'concrete' ? 900 : surface === 'metal' ? 1500 : 380;
    const dur = surface === 'metal' ? 0.09 : 0.11;
    this.burst({ dur, type: 'bandpass', freq, q: 1.1, gain: 0.055 * vol });
    this.tone({ freq: surface === 'concrete' ? 90 : 70, endFreq: 45, dur: 0.09, gain: 0.035 * vol });
  }

  land(vol = 1) {
    if (!this.ctx) return;
    this.burst({ dur: 0.14, type: 'lowpass', freq: 500, gain: 0.16 * vol });
    this.tone({ freq: 70, endFreq: 40, dur: 0.12, gain: 0.12 * vol });
  }

  impact(mat: string, dist: number, pan = 0) {
    if (!this.ctx) return;
    const far = Math.min(1, dist / 250);
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    panner.connect(this.sfx);
    const vol = 1 - far * 0.8;
    if (mat === 'metal') {
      this.burst({ dur: 0.06, type: 'highpass', freq: 2400, gain: 0.09 * vol, dest: panner });
      this.tone({ freq: 2400 + Math.random() * 1400, endFreq: 900, dur: 0.14, gain: 0.035 * vol, type: 'triangle', dest: panner });
    } else if (mat === 'concrete' || mat === 'stone') {
      this.burst({ dur: 0.07, type: 'bandpass', freq: 1400, q: 1, gain: 0.10 * vol, dest: panner });
    } else if (mat === 'wood') {
      this.burst({ dur: 0.09, type: 'bandpass', freq: 700, q: 1.4, gain: 0.11 * vol, dest: panner });
    } else {
      this.burst({ dur: 0.1, type: 'lowpass', freq: 700, gain: 0.055 * vol, dest: panner });
    }
  }

  whiz(pan = 0) {
    if (!this.ctx) return;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    panner.connect(this.sfx);
    const src = this.noiseSource(0.16);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(3200, this.ctx.currentTime);
    f.frequency.exponentialRampToValueAtTime(900, this.ctx.currentTime + 0.14);
    f.Q.value = 3;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.12, this.ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.15);
    src.connect(f).connect(g).connect(panner);
    src.start();
    src.stop(this.ctx.currentTime + 0.18);
  }

  hitmarker(kill = false, head = false) {
    if (!this.ctx) return;
    if (kill) {
      this.tone({ freq: head ? 2100 : 1500, endFreq: head ? 2600 : 1200, dur: 0.11, gain: 0.16, type: 'triangle' });
      this.tone({ freq: head ? 900 : 700, endFreq: 500, dur: 0.09, gain: 0.08, type: 'sine', when: 0.01 });
    } else {
      this.burst({ dur: 0.03, type: 'bandpass', freq: 1800, q: 2.5, gain: 0.10 });
      this.tone({ freq: 720, dur: 0.04, gain: 0.035, type: 'square' });
    }
  }

  hurt() {
    if (!this.ctx) return;
    this.burst({ dur: 0.18, type: 'lowpass', freq: 340, gain: 0.22 });
    this.tone({ freq: 90, endFreq: 50, dur: 0.2, gain: 0.14 });
  }

  uiClick() {
    if (!this.ctx) return;
    this.burst({ dur: 0.025, type: 'bandpass', freq: 2600, q: 3, gain: 0.05 });
  }

  uiHover() {
    if (!this.ctx) return;
    this.burst({ dur: 0.02, type: 'bandpass', freq: 3200, q: 4, gain: 0.025 });
  }

  scopedIn() {
    if (!this.ctx) return;
    this.burst({ dur: 0.10, type: 'lowpass', freq: 700, gain: 0.05 });
    this.tone({ freq: 420, endFreq: 260, dur: 0.09, gain: 0.03, type: 'triangle' });
  }

  holdBreath(on: boolean) {
    if (!this.ctx) return;
    const g = this.ctx.createGain();
    g.gain.value = 0.02;
    g.connect(this.sfx);
    this.burst({ dur: on ? 0.3 : 0.2, type: 'bandpass', freq: on ? 900 : 600, q: 0.9, gain: 0.03, dest: g });
  }

  private loadSnackbarVoice() {
    if (!this.ctx || this.snackbarBuf || this.snackbarLoading) return;
    this.snackbarLoading = true;
    fetch('akbar-snackbar/alahu-akbar.mp3')
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((b) => this.ctx!.decodeAudioData(b))
      .then((buf) => {
        this.snackbarBuf = buf;
      })
      .catch(() => {
        this.snackbarLoading = false;
      });
  }

  /**
   * Explosion thump plus the ALLAHU AKBAR voice for the secret AK. The clip
   * is a single voice: a kill while it is still playing is skipped, never
   * layered, so overlapping kills cannot stack into noise.
   */
  snackbarBoom(pan = 0, dist = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.bombBoom(pan, dist);
    if (t < this.snackbarUntil - 0.1) {
      this.snackbarSkips++;
      return;
    }
    if (!this.snackbarBuf) {
      this.speakFallback(t);
      return;
    }
    this.snackbarPlays++;
    this.snackbarUntil = t + this.snackbarBuf.duration;
    const src = this.ctx.createBufferSource();
    src.buffer = this.snackbarBuf;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    const gain = this.ctx.createGain();
    gain.gain.value = 0.5;
    src.connect(gain).connect(panner).connect(this.sfx);
    src.start(t);
  }

  /**
   * Generated bomb: a sub drop, a lowpassed noise body, a sharp crack and a
   * delayed rolling rumble. Everything is synthesised at runtime. Distance
   * dulls and quiets it, and at most three booms sound at once so a burst of
   * kills cannot stack into clipping or node pile-ups.
   */
  private boomLive = 0;
  private bombBoom(pan: number, dist: number) {
    const ctx = this.ctx;
    if (!ctx || this.boomLive >= 3) return;
    this.boomLive++;
    const life = 3.4;
    setTimeout(() => {
      this.boomLive = Math.max(0, this.boomLive - 1);
    }, life * 1000);
    const near = 1 - Math.min(1, dist / 90) * 0.65;
    const dull = 1 - Math.min(1, dist / 120) * 0.7;
    const out = ctx.createGain();
    out.gain.value = near;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 18000 * dull;
    out.connect(lp).connect(panner).connect(this.sfx);
    setTimeout(() => {
      try {
        out.disconnect();
        lp.disconnect();
        panner.disconnect();
      } catch {
        /* already gone */
      }
    }, life * 1000 + 200);
    // Sub drop and a deeper second pass.
    this.tone({ freq: 95, endFreq: 24, dur: 1.1, gain: 0.85, dest: out });
    this.tone({ freq: 52, endFreq: 20, dur: 1.5, gain: 0.55, type: 'triangle', when: 0.02, dest: out });
    // Body of the blast.
    this.burst({ dur: 0.9, type: 'lowpass', freq: 520, gain: 0.95, attack: 0.004, rate: 0.7, dest: out });
    this.burst({ dur: 0.5, type: 'bandpass', freq: 900, q: 0.6, gain: 0.5, attack: 0.002, rate: 1.1, dest: out });
    // Crack on the front edge.
    this.burst({ dur: 0.1, type: 'highpass', freq: 2600, gain: 0.4, attack: 0.001, dest: out });
    // Rolling rumble arriving a beat later, as the pressure wave rebounds.
    this.burst({ dur: 2.4, type: 'lowpass', freq: 190, gain: 0.55, attack: 0.35, when: 0.28, rate: 0.55, dest: out });
    this.tone({ freq: 41, endFreq: 28, dur: 2.0, gain: 0.3, when: 0.3, dest: out });
  }

  /** Runtime speech synthesis only when the bundled clip is unavailable. */
  private speakFallback(t: number) {
    this.snackbarUntil = t + 1.8;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const u = new SpeechSynthesisUtterance('Allahu Akbar');
      u.rate = 0.9;
      u.pitch = 0.5;
      u.volume = 0.6;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
      this.snackbarPlays++;
    } catch {
      /* no speech support: the explosion thump still plays */
    }
  }

  private distantRumble() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const dur = 1.4 + Math.random() * 1.6;
    const src = this.noiseSource(dur);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(240 + Math.random() * 120, t);
    f.frequency.exponentialRampToValueAtTime(70, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.035, t + 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.amb);
    src.start(t);
    src.stop(t + dur + 0.1);
  }

  victory() {
    if (!this.ctx) return;
    [220, 330, 440, 660].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.5, gain: 0.07, type: 'triangle', when: i * 0.13 })
    );
  }

  death() {
    if (!this.ctx) return;
    this.tone({ freq: 180, endFreq: 40, dur: 1.2, gain: 0.12, type: 'sine' });
    this.burst({ dur: 0.8, type: 'lowpass', freq: 300, gain: 0.12 });
  }
}
