import { describe, expect, it } from 'vitest';
import {
  createEmptyTrace,
  mergeIntervals,
  recordTraceStep,
  sampleTracePolylines,
} from '../locusTrace';

describe('locusTrace interval merging & anti-ghosting', () => {
  it('merges overlapping and touching intervals in sorted order', () => {
    const merged = mergeIntervals([
      [2, 3],
      [0, 1.2],
      [1.2, 2.1],
      [4, 4.5],
    ]);
    expect(merged).toEqual([
      [0, 3],
      [4, 4.5],
    ]);
  });

  it('merges repeated forward/backward scrubbing without duplicating intervals', () => {
    let t = createEmptyTrace();
    t = recordTraceStep(t, 0.2, { periodic: true });
    t = recordTraceStep(t, 1.0, { periodic: true });
    t = recordTraceStep(t, 0.4, { periodic: true });
    t = recordTraceStep(t, 1.0, { periodic: true });
    expect(t.intervals.length).toBe(1);
    expect(t.intervals[0][0]).toBeCloseTo(0.2, 6);
    expect(t.intervals[0][1]).toBeCloseTo(1.0, 6);
  });

  it('wraps shortest arc smoothly across the 0 / 2π periodic boundary', () => {
    let t = createEmptyTrace();
    t = recordTraceStep(t, (350 * Math.PI) / 180, { periodic: true });
    t = recordTraceStep(t, (10 * Math.PI) / 180, { periodic: true });
    expect(t.intervals.length).toBe(2);
    expect(t.intervals[0][0]).toBeCloseTo(0, 6);
    expect(t.intervals[0][1]).toBeCloseTo((10 * Math.PI) / 180, 6);
    expect(t.intervals[1][0]).toBeCloseTo((350 * Math.PI) / 180, 6);
    expect(t.intervals[1][1]).toBeCloseTo(Math.PI * 2, 6);
  });

  it('clears lastParam on empty trace so next drag does not bridge old span', () => {
    let t = createEmptyTrace();
    t = recordTraceStep(t, 0.5, { periodic: true });
    t = createEmptyTrace();
    t = recordTraceStep(t, 2.5, { periodic: true, seedHalfSpan: 0.02 });
    expect(t.intervals.length).toBe(1);
    expect(t.intervals[0][0]).toBeCloseTo(2.48, 4);
    expect(t.intervals[0][1]).toBeCloseTo(2.52, 4);
  });

  it('breaks sampled polylines on NaN or large branch jumps (hyperbola protection)', () => {
    const trace = { intervals: [[0, 2] as const], lastParam: 2 };
    const pls = sampleTracePolylines(
      trace,
      (x) => {
        if (x > 0.9 && x < 1.1) return null;
        return { x, y: x < 1 ? 0 : 10 };
      },
      { step: 0.1, maxJump: 2.8 },
    );
    expect(pls.length).toBe(2);
    expect(pls[0].every((p) => p.y === 0)).toBe(true);
    expect(pls[1].every((p) => p.y === 10)).toBe(true);
  });

  it('breaks sampled polylines even without null when jump exceeds maxJump', () => {
    const trace = { intervals: [[0, 1] as const], lastParam: 1 };
    const pls = sampleTracePolylines(
      trace,
      (x) => ({ x, y: x < 0.5 ? -5 : 5 }),
      { step: 0.1, maxJump: 2.8 },
    );
    expect(pls.length).toBe(2);
  });
});
