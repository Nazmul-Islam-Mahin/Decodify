import { describe, expect, it } from 'vitest';
import { EchoBuffer } from '@/systems/EchoBuffer';
import { rectsOverlap } from '@/utils/math';

describe('EchoBuffer', () => {
  it('records position, frame, and flipX and prunes samples older than 3s', () => {
    const buffer = new EchoBuffer(3000);

    buffer.record(0, { x: 0, y: 10, frame: 0, flipX: false });
    buffer.record(1000, { x: 10, y: 10, frame: 1, flipX: false });
    buffer.record(1000, { x: 20, y: 10, frame: 2, flipX: false });
    buffer.record(1000, { x: 30, y: 10, frame: 3, flipX: true });
    expect(buffer.length).toBe(4);
    expect(buffer.durationMs).toBe(3000);

    // Advancing 1000ms pushes elapsed time to 4000ms -> t=0 sample is pruned, t=1000..4000 remain.
    buffer.record(1000, { x: 40, y: 10, frame: 4, flipX: true });
    const snap = buffer.snapshot();
    expect(snap).toEqual([
      { timeMs: 0, x: 10, y: 10, frame: 1, flipX: false },
      { timeMs: 1000, x: 20, y: 10, frame: 2, flipX: false },
      { timeMs: 2000, x: 30, y: 10, frame: 3, flipX: true },
      { timeMs: 3000, x: 40, y: 10, frame: 4, flipX: true },
    ]);
  });

  it('uses delta time so pauses (zero calls) do not age out samples', () => {
    const buffer = new EchoBuffer(3000);
    buffer.record(1000, { x: 10, y: 20, frame: 1, flipX: false });
    buffer.record(1500, { x: 25, y: 20, frame: 2, flipX: true });

    // Simulate a pause: wall clock time passes, but no delta is recorded.
    // Resuming with a 500ms delta keeps total active window at 3000ms.
    buffer.record(500, { x: 30, y: 20, frame: 3, flipX: true });

    expect(buffer.length).toBe(3);
    expect(buffer.durationMs).toBe(2000);
  });

  it('creates a playback that interpolates positions, preserves frame/flipX, and ends cleanly', () => {
    const buffer = new EchoBuffer(3000);
    expect(buffer.createPlayback()).toBeNull();

    buffer.record(0, { x: 0, y: 100, frame: 0, flipX: false });
    buffer.record(1000, { x: 100, y: 200, frame: 2, flipX: true });
    buffer.record(1000, { x: 200, y: 200, frame: 5, flipX: false });

    const playback = buffer.createPlayback();
    expect(playback).not.toBeNull();
    if (!playback) return;

    expect(playback.current()).toEqual({ timeMs: 0, x: 0, y: 100, frame: 0, flipX: false });

    const mid = playback.advance(500);
    expect(mid).toEqual({ timeMs: 500, x: 50, y: 150, frame: 0, flipX: false });

    const second = playback.advance(1000);
    expect(second).toEqual({ timeMs: 1500, x: 150, y: 200, frame: 2, flipX: true });

    const end = playback.advance(500);
    expect(end).toEqual({ timeMs: 2000, x: 200, y: 200, frame: 5, flipX: false });

    expect(playback.advance(16)).toBeNull();
    expect(playback.finished).toBe(true);
  });

  it('clears samples and elapsed time on reset', () => {
    const buffer = new EchoBuffer(3000);
    buffer.record(1000, { x: 50, y: 60, frame: 1, flipX: false });
    buffer.reset();

    expect(buffer.length).toBe(0);
    expect(buffer.durationMs).toBe(0);
    expect(buffer.createPlayback()).toBeNull();
  });
});

describe('rectsOverlap', () => {
  it('detects overlapping rectangles and ignores separated or edge-touching ones', () => {
    const a = { x: 10, y: 10, width: 20, height: 20 };
    expect(rectsOverlap(a, { x: 20, y: 20, width: 10, height: 10 })).toBe(true);
    expect(rectsOverlap(a, { x: 30, y: 10, width: 10, height: 20 })).toBe(false);
    expect(rectsOverlap(a, { x: 50, y: 50, width: 10, height: 10 })).toBe(false);
  });
});
