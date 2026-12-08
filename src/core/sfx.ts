/**
 * Lightweight Web Audio synthesizer for game sound effects.
 *
 * No external audio files required; safely no-ops in Node or environments
 * without Web Audio support.
 */

type ToneWave = OscillatorType;

let audioCtx: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

function playTone(
  startFreq: number,
  endFreq: number,
  durationSec: number,
  wave: ToneWave = 'sine',
  volume = 0.14,
  delaySec = 0,
): void {
  const ctx = getContext();
  if (!ctx) return;

  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = wave;
  osc.frequency.setValueAtTime(Math.max(20, startFreq), now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + durationSec);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playJump(): void {
  playTone(230, 520, 0.11, 'triangle', 0.12);
}

export function playCoin(): void {
  playTone(987.77, 987.77, 0.055, 'sine', 0.11, 0);
  playTone(1318.51, 1318.51, 0.09, 'sine', 0.11, 0.05);
}

export function playStomp(): void {
  playTone(220, 72, 0.11, 'triangle', 0.16);
}

export function playHurt(): void {
  playTone(260, 105, 0.16, 'sawtooth', 0.12);
}

export function playSpring(): void {
  playTone(220, 760, 0.18, 'sine', 0.13);
}

export function playEcho(): void {
  playTone(480, 740, 0.14, 'sine', 0.09);
}

export function playComplete(): void {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, i) => {
    playTone(freq, freq, 0.12, 'triangle', 0.12, i * 0.07);
  });
}
