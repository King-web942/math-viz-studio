export type ConstantSeriesKind = 'harmonic' | 'p_series' | 'alternating_harmonic' | 'geometric';

export interface SeriesTermPoint {
  n: number;
  term: number;
  partialSum: number;
}

export function computeConstantSeries(
  kind: ConstantSeriesKind,
  param: number,
  maxN: number,
): { points: SeriesTermPoint[]; converges: boolean; limit: number | null; formulaLatex: string } {
  const count = Math.max(1, Math.min(80, Math.round(maxN)));
  const points: SeriesTermPoint[] = [];
  let sum = 0;

  for (let n = 1; n <= count; n++) {
    let term = 0;
    if (kind === 'harmonic') {
      term = 1 / n;
    } else if (kind === 'p_series') {
      term = 1 / Math.pow(n, param);
    } else if (kind === 'alternating_harmonic') {
      term = (n % 2 === 1 ? 1 : -1) / n;
    } else {
      term = Math.pow(param, n - 1);
    }
    sum += term;
    points.push({ n, term, partialSum: sum });
  }

  if (kind === 'harmonic') {
    return {
      points,
      converges: false,
      limit: null,
      formulaLatex: '\\sum_{n=1}^{\\infty} \\frac{1}{n} = +\\infty\\ \\text{（发散）}',
    };
  }
  if (kind === 'p_series') {
    const converges = param > 1.001;
    const limit = Math.abs(param - 2) < 0.01 ? (Math.PI * Math.PI) / 6 : null;
    return {
      points,
      converges,
      limit,
      formulaLatex: `\\sum_{n=1}^{\\infty} \\frac{1}{n^{${param.toFixed(2)}}} ${converges ? '\\text{（收敛）}' : '\\text{（发散）}'}`,
    };
  }
  if (kind === 'alternating_harmonic') {
    return {
      points,
      converges: true,
      limit: Math.LN2,
      formulaLatex: '\\sum_{n=1}^{\\infty} \\frac{(-1)^{n-1}}{n} = \\ln 2 \\approx 0.6931',
    };
  }

  const converges = Math.abs(param) < 1 - 1e-4;
  return {
    points,
    converges,
    limit: converges ? 1 / (1 - param) : null,
    formulaLatex: converges
      ? `\\sum_{n=1}^{\\infty} (${param.toFixed(2)})^{n-1} = \\frac{1}{1-${param.toFixed(2)}} = ${(1 / (1 - param)).toFixed(4)}`
      : `\\sum_{n=1}^{\\infty} (${param.toFixed(2)})^{n-1}\\ \\text{（}|r|\\ge 1\\text{ 发散）}`,
  };
}

export interface CobwebSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface CobwebResult {
  sequence: number[];
  segments: CobwebSegment[];
  stoppedEarly: boolean;
}

export function computeCobweb(
  fn: (x: number) => number,
  a0: number,
  iterations: number,
  bound = 1e4,
): CobwebResult {
  const count = Math.max(1, Math.min(40, Math.round(iterations)));
  const sequence: number[] = [a0];
  const segments: CobwebSegment[] = [];
  let cur = a0;
  let stoppedEarly = false;

  for (let i = 0; i < count; i++) {
    const next = fn(cur);
    if (!Number.isFinite(next) || Math.abs(next) > bound) {
      stoppedEarly = true;
      break;
    }
    // Vertical step: (cur, cur) -> (cur, next)
    segments.push({ x1: cur, y1: i === 0 ? 0 : cur, x2: cur, y2: next });
    // Horizontal reflection onto y = x: (cur, next) -> (next, next)
    segments.push({ x1: cur, y1: next, x2: next, y2: next });
    sequence.push(next);
    cur = next;
  }

  return { sequence, segments, stoppedEarly };
}
