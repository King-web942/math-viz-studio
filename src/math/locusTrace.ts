import type { Pt } from './planeGeometry';

/**
 * Interval-merged locus trace state.
 * Prevents discrete chord polygons, ghosting, and double-drawing when users
 * drag sliders rapidly or scrub back and forth across a curve parameter.
 */
export type ParamInterval = readonly [start: number, end: number];

export interface LocusTraceState {
  intervals: ParamInterval[];
  lastParam: number | null;
}

export const EMPTY_LOCUS_TRACE: LocusTraceState = {
  intervals: [],
  lastParam: null,
};

export function createEmptyTrace(): LocusTraceState {
  return { intervals: [], lastParam: null };
}

const TAU = Math.PI * 2;

function normalizePeriodic(t: number, period: number): number {
  const m = t % period;
  return m < 0 ? m + period : m;
}

/**
 * Merges overlapping or nearly-touching [start, end] intervals into sorted disjoint ranges.
 */
export function mergeIntervals(
  intervals: ReadonlyArray<ParamInterval>,
  eps = 1e-6,
): ParamInterval[] {
  const valid = intervals
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b >= a)
    .map(([a, b]): ParamInterval => [a, b])
    .sort((u, v) => u[0] - v[0]);

  if (valid.length === 0) return [];
  const out: ParamInterval[] = [valid[0]];
  for (let i = 1; i < valid.length; i++) {
    const [curStart, curEnd] = valid[i];
    const last = out[out.length - 1];
    if (curStart <= last[1] + eps) {
      out[out.length - 1] = [last[0], Math.max(last[1], curEnd)];
    } else {
      out.push([curStart, curEnd]);
    }
  }
  return out;
}

export interface RecordTraceOptions {
  /** If true, parameter wraps around `period` (default 2π). */
  periodic?: boolean;
  period?: number;
  /** Minimum half-width seeded on first click/reset so a dot or short arc appears immediately. */
  seedHalfSpan?: number;
  /** Optional clamp for non-periodic parameters. */
  minParam?: number;
  maxParam?: number;
  /** Guard against huge sudden teleports when dragging across opposite branches. */
  maxStepSpan?: number;
}

/**
 * Records a parameter update into the trace by merging the swept interval
 * [prev, next] (with shortest-arc wrapping for periodic angles).
 */
export function recordTraceStep(
  prev: LocusTraceState,
  rawParam: number,
  options: RecordTraceOptions = {},
): LocusTraceState {
  if (!Number.isFinite(rawParam)) return prev;
  const periodic = options.periodic ?? false;
  const period = options.period ?? TAU;
  const seedHalf = options.seedHalfSpan ?? 0;

  let cur = periodic ? normalizePeriodic(rawParam, period) : rawParam;
  if (!periodic) {
    if (options.minParam !== undefined) cur = Math.max(options.minParam, cur);
    if (options.maxParam !== undefined) cur = Math.min(options.maxParam, cur);
  }

  const additions: ParamInterval[] = [];

  if (prev.lastParam === null) {
    if (seedHalf > 0) {
      if (periodic) {
        const a = cur - seedHalf;
        const b = cur + seedHalf;
        if (a < 0) {
          additions.push([0, b], [a + period, period]);
        } else if (b > period) {
          additions.push([a, period], [0, b - period]);
        } else {
          additions.push([a, b]);
        }
      } else {
        const a = options.minParam !== undefined ? Math.max(options.minParam, cur - seedHalf) : cur - seedHalf;
        const b = options.maxParam !== undefined ? Math.min(options.maxParam, cur + seedHalf) : cur + seedHalf;
        additions.push([a, b]);
      }
    } else {
      additions.push([cur, cur]);
    }
    return {
      intervals: mergeIntervals([...prev.intervals, ...additions]),
      lastParam: cur,
    };
  }

  const last = prev.lastParam;
  if (periodic) {
    let diff = cur - last;
    if (diff > period / 2) diff -= period;
    if (diff < -period / 2) diff += period;
    if (options.maxStepSpan !== undefined && Math.abs(diff) > options.maxStepSpan) {
      return {
        intervals: mergeIntervals([...prev.intervals, [cur, cur]]),
        lastParam: cur,
      };
    }
    const rawA = Math.min(last, last + diff);
    const rawB = Math.max(last, last + diff);
    if (rawA < 0) {
      additions.push([0, rawB], [rawA + period, period]);
    } else if (rawB > period) {
      additions.push([rawA, period], [0, rawB - period]);
    } else {
      additions.push([rawA, rawB]);
    }
  } else {
    const span = Math.abs(cur - last);
    if (options.maxStepSpan !== undefined && span > options.maxStepSpan) {
      additions.push([cur, cur]);
    } else {
      additions.push([Math.min(last, cur), Math.max(last, cur)]);
    }
  }

  return {
    intervals: mergeIntervals([...prev.intervals, ...additions]),
    lastParam: cur,
  };
}

/**
 * Samples smooth continuous polylines along the merged intervals at fine `step` resolution.
 * Automatically breaks polylines on non-finite values or jumps exceeding `maxJump`
 * (e.g. hyperbola asymptote branch transitions).
 */
export function sampleTracePolylines(
  trace: LocusTraceState,
  evalFn: (t: number) => Pt | null,
  options: {
    /** Sampling step size in parameter units (default 1.5° ≈ 0.02618 rad). */
    step?: number;
    /** Break polyline if consecutive points jump farther than this world distance. */
    maxJump?: number;
  } = {},
): Pt[][] {
  const step = Math.max(1e-4, options.step ?? (1.5 * Math.PI) / 180);
  const maxJump = options.maxJump ?? 2.8;
  const polylines: Pt[][] = [];

  for (const [start, end] of trace.intervals) {
    const span = end - start;
    if (span <= 1e-7) continue;
    const count = Math.max(2, Math.ceil(span / step));
    let current: Pt[] = [];

    for (let i = 0; i <= count; i++) {
      const t = start + (span * i) / count;
      const pt = evalFn(t);
      if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
        if (current.length >= 2) polylines.push(current);
        current = [];
        continue;
      }
      if (current.length > 0) {
        const prev = current[current.length - 1];
        if (Math.hypot(pt.x - prev.x, pt.y - prev.y) > maxJump) {
          if (current.length >= 2) polylines.push(current);
          current = [pt];
          continue;
        }
      }
      current.push(pt);
    }
    if (current.length >= 2) {
      polylines.push(current);
    }
  }

  return polylines;
}
