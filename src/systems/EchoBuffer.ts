export interface EchoInput {
  x: number;
  y: number;
  frame: string | number;
  flipX: boolean;
}

export interface EchoSample extends EchoInput {
  /** Active game time (ms) accumulated via frame deltas. */
  timeMs: number;
}

/**
 * Phaser-free sliding-window recorder for the Echo ghost mechanic.
 *
 * Advances strictly by game `delta` so pausing the scene freezes both the
 * recording window and ghost playback.
 */
export class EchoBuffer {
  private samples: EchoSample[] = [];
  private elapsedMs = 0;

  constructor(readonly windowMs = 3000) {}

  get length(): number {
    return this.samples.length;
  }

  get durationMs(): number {
    if (this.samples.length < 2) return 0;
    return this.samples[this.samples.length - 1].timeMs - this.samples[0].timeMs;
  }

  /** Record a sample after advancing active time by `deltaMs`, pruning entries older than `windowMs`. */
  record(deltaMs: number, input: EchoInput): void {
    const dt = Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs : 0;
    this.elapsedMs += dt;
    this.samples.push({ ...input, timeMs: this.elapsedMs });

    const cutoff = this.elapsedMs - this.windowMs;
    while (this.samples.length > 0 && this.samples[0].timeMs < cutoff) {
      this.samples.shift();
    }
  }

  /** Return a normalized copy of the buffered samples starting at `timeMs = 0`. */
  snapshot(): EchoSample[] {
    if (this.samples.length === 0) return [];
    const origin = this.samples[0].timeMs;
    return this.samples.map((sample) => ({
      ...sample,
      timeMs: sample.timeMs - origin,
    }));
  }

  /** Create a playback cursor from the current recording, or `null` if nothing is recorded. */
  createPlayback(): EchoPlayback | null {
    const samples = this.snapshot();
    return samples.length > 0 ? new EchoPlayback(samples) : null;
  }

  /** Clear all recorded samples and reset accumulated time. */
  reset(): void {
    this.samples = [];
    this.elapsedMs = 0;
  }
}

/**
 * Phaser-free playback cursor over a snapshotted Echo recording.
 */
export class EchoPlayback {
  readonly durationMs: number;
  private cursor = 0;
  private elapsedMs = 0;

  constructor(private readonly samples: EchoSample[]) {
    this.durationMs = samples.length < 2 ? 0 : samples[samples.length - 1].timeMs - samples[0].timeMs;
  }

  get finished(): boolean {
    return this.elapsedMs > this.durationMs;
  }

  /** Sample at the current playback time (interpolating position between neighbouring frames). */
  current(): EchoSample {
    if (this.samples.length === 1) return { ...this.samples[0] };

    while (
      this.cursor + 1 < this.samples.length &&
      this.samples[this.cursor + 1].timeMs <= this.elapsedMs
    ) {
      this.cursor += 1;
    }

    const a = this.samples[this.cursor];
    const b = this.samples[this.cursor + 1];
    if (!b) return { ...a };

    const span = b.timeMs - a.timeMs;
    if (span <= 0) return { ...b };

    const t = Math.min(1, Math.max(0, (this.elapsedMs - a.timeMs) / span));
    return {
      timeMs: this.elapsedMs,
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      frame: a.frame,
      flipX: a.flipX,
    };
  }

  /** Advance playback by `deltaMs` and return the current sample, or `null` once finished. */
  advance(deltaMs: number): EchoSample | null {
    const dt = Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs : 0;
    this.elapsedMs += dt;
    if (this.finished) return null;
    return this.current();
  }
}
