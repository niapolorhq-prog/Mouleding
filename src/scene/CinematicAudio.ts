/**
 * Original Procedural Cinematic Score & Horological Sound Engine
 * Synthesizes an obsidian luxury watch film score (deep pad, glassy bell accents,
 * and crisp Swiss mechanical tick-tock pulses) with zero external audio files.
 * Feeds both live speakers and a MediaStreamAudioDestinationNode for MP4/WebM export.
 */
export class CinematicAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private padGain: GainNode | null = null;
  private mediaDest: MediaStreamAudioDestinationNode | null = null;
  private droneOscs: OscillatorNode[] = [];
  private running = false;
  private tickTimer = 0;
  private lastSceneId = '';
  private tickStep = 0;
  private muted = false;

  public start(connectSpeakers = true): MediaStream | null {
    if (this.running && this.ctx) {
      return this.mediaDest?.stream ?? null;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.65;

    this.mediaDest = this.ctx.createMediaStreamDestination();
    this.masterGain.connect(this.mediaDest);
    if (connectSpeakers) {
      this.masterGain.connect(this.ctx.destination);
    }

    // Warm obsidian ambient harmonic pad (D minor 9 luxury cinema chord)
    this.padGain = this.ctx.createGain();
    this.padGain.gain.value = 0.0;
    const padFilter = this.ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 340;
    padFilter.Q.value = 1.2;
    this.padGain.connect(padFilter);
    padFilter.connect(this.masterGain);

    const freqs = [73.42, 110.0, 146.83, 174.61, 261.63]; // D2, A2, D3, F3, C4
    this.droneOscs = freqs.map((f, idx) => {
      const osc = this.ctx!.createOscillator();
      osc.type = idx < 2 ? 'sawtooth' : 'triangle';
      osc.frequency.value = f;
      osc.detune.value = (idx - 2) * 3.5;
      const g = this.ctx!.createGain();
      g.gain.value = idx === 0 ? 0.14 : idx === 1 ? 0.1 : 0.055;
      osc.connect(g);
      g.connect(this.padGain!);
      osc.start();
      return osc;
    });

    // Smooth cinematic fade in
    const now = this.ctx.currentTime;
    this.padGain.gain.setValueAtTime(0.0, now);
    this.padGain.gain.linearRampToValueAtTime(0.85, now + 2.2);

    this.running = true;
    this.lastSceneId = '';

    // Subtle crisp Swiss mechanical tick-tock pulse every 250ms (4 Hz visual feel)
    this.tickTimer = window.setInterval(() => {
      if (!this.running || this.muted) return;
      this.playTick();
    }, 250);

    return this.mediaDest.stream;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.65, this.ctx.currentTime, 0.08);
    }
  }

  public onSceneTransition(sceneId: string): void {
    if (!this.ctx || !this.masterGain || !this.running || this.muted) return;
    if (sceneId === this.lastSceneId) return;
    this.lastSceneId = sceneId;

    // Emotional harmonic swell chime tailored to each storyboard beat
    const chordMap: Record<string, number[]> = {
      intro: [293.66, 440.0],
      silhouette: [261.63, 392.0, 523.25],
      orbit: [329.63, 440.0, 587.33],
      engravings: [349.23, 440.0, 659.25],
      heart: [349.23, 523.25],
      exploded: [293.66, 440.0, 659.25],
      explanation: [329.63, 493.88],
      reassembly: [293.66, 392.0, 587.33],
      caseback: [261.63, 349.23, 523.25, 659.25],
      signature: [293.66, 440.0, 587.33],
    };
    const notes = chordMap[sceneId] ?? [293.66, 440.0];
    const now = this.ctx.currentTime;

    notes.forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.0001, now + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.06, now + i * 0.06 + 0.14);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.06 + 2.6);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 2.7);
    });
  }

  private playTick(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const isMajor = this.tickStep % 2 === 0;
    this.tickStep++;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isMajor ? 2250 : 1920, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.02);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(isMajor ? 0.032 : 0.022, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  public stop(): void {
    this.running = false;
    window.clearInterval(this.tickTimer);
    this.droneOscs.forEach((o) => {
      try {
        o.stop();
      } catch {
        // already stopped
      }
    });
    this.droneOscs = [];
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.masterGain = null;
    this.padGain = null;
    this.mediaDest = null;
  }
}

/**
 * Renders the complete 56-second NIAPOLOR AM-01 cinematic score, scene transition chimes,
 * and exact 4 Hz mechanical tick-tock pulses offline into a stereo AudioBuffer for
 * drift-free MP4 audio muxing via WebCodecs AudioEncoder.
 */
export async function renderCinematicScoreOffline(
  durationSec: number,
  sceneStarts: { id: string; startSec: number }[],
  sampleRate = 48000
): Promise<AudioBuffer | null> {
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;
  if (!OfflineCtx) return null;

  const totalFrames = Math.ceil(durationSec * sampleRate);
  const ctx = new OfflineCtx(2, totalFrames, sampleRate);

  const master = ctx.createGain();
  master.gain.value = 0.65;
  master.connect(ctx.destination);

  // Warm obsidian ambient harmonic pad (D minor 9 luxury cinema chord)
  const padGain = ctx.createGain();
  padGain.gain.setValueAtTime(0.0, 0);
  padGain.gain.linearRampToValueAtTime(0.85, 2.2);
  padGain.gain.setValueAtTime(0.85, Math.max(2.3, durationSec - 3.2));
  padGain.gain.linearRampToValueAtTime(0.0001, durationSec);

  const padFilter = ctx.createBiquadFilter();
  padFilter.type = 'lowpass';
  padFilter.frequency.value = 340;
  padFilter.Q.value = 1.2;
  padGain.connect(padFilter);
  padFilter.connect(master);

  const freqs = [73.42, 110.0, 146.83, 174.61, 261.63];
  freqs.forEach((f, idx) => {
    const osc = ctx.createOscillator();
    osc.type = idx < 2 ? 'sawtooth' : 'triangle';
    osc.frequency.value = f;
    osc.detune.value = (idx - 2) * 3.5;
    const g = ctx.createGain();
    g.gain.value = idx === 0 ? 0.14 : idx === 1 ? 0.1 : 0.055;
    osc.connect(g);
    g.connect(padGain);
    osc.start(0);
    osc.stop(durationSec);
  });

  // Scene-transition harmonic swells synchronized to exact timeline timestamps
  const chordMap: Record<string, number[]> = {
    intro: [293.66, 440.0],
    silhouette: [261.63, 392.0, 523.25],
    orbit: [329.63, 440.0, 587.33],
    engravings: [349.23, 440.0, 659.25],
    heart: [349.23, 523.25],
    exploded: [293.66, 440.0, 659.25],
    explanation: [329.63, 493.88],
    workbench: [261.63, 329.63, 392.0],
    closing: [293.66, 392.0, 440.0],
    reassembly: [293.66, 392.0, 587.33],
    pressload: [220.0, 329.63, 440.0],
    injection: [261.63, 329.63, 440.0, 587.33],
    ejection: [293.66, 392.0, 523.25, 659.25],
    qc: [329.63, 440.0, 523.25, 659.25],
    caseback: [261.63, 349.23, 523.25, 659.25],
    signature: [293.66, 440.0, 587.33],
  };

  for (const s of sceneStarts) {
    const notes = chordMap[s.id] ?? [293.66, 440.0];
    notes.forEach((freq, i) => {
      const start = Math.max(0, s.startSec + i * 0.06);
      if (start >= durationSec - 0.1) return;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.06, start + 0.14);
      g.gain.exponentialRampToValueAtTime(0.0001, Math.min(durationSec, start + 2.6));
      osc.connect(g);
      g.connect(master);
      osc.start(start);
      osc.stop(Math.min(durationSec, start + 2.7));
    });
  }

  // Exact 4 Hz Swiss mechanical tick-tock pulse (softens during exploded view)
  const tickInterval = 0.25;
  let step = 0;
  for (let t = 0.25; t < durationSec - 0.5; t += tickInterval) {
    const isMajor = step % 2 === 0;
    step++;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isMajor ? 2250 : 1920, t);
    osc.frequency.exponentialRampToValueAtTime(340, t + 0.02);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(isMajor ? 0.032 : 0.022, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);

    osc.connect(g);
    g.connect(master);
    osc.start(t);
    osc.stop(t + 0.04);
  }

  return ctx.startRendering();
}

