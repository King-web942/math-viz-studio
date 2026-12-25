export interface FeaturePoint {
  x: number;
  y: number;
  kind: 'zero' | 'max' | 'min' | 'intersection';
  label: string;
  /** Optional 1-based curve slot numbers associated with this point (e.g. [1] or [1, 2]). */
  curveIds?: number[];
  /** Optional hex colors of the associated curves for legend dots. */
  colors?: string[];
}

function refineBisection(
  fn: (x: number) => number,
  loInit: number,
  hiInit: number,
  iterations = 24,
): number | null {
  let lo = loInit;
  let hi = hiInit;
  let fLo = fn(lo);
  let fHi = fn(hi);
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi)) return null;
  if (Math.abs(fLo) < 1e-10) return lo;
  if (Math.abs(fHi) < 1e-10) return hi;
  if (fLo * fHi > 0) return null;

  for (let i = 0; i < iterations; i++) {
    const mid = 0.5 * (lo + hi);
    const fMid = fn(mid);
    if (!Number.isFinite(fMid)) return null;
    if (Math.abs(fMid) < 1e-10) return mid;
    if (fLo * fMid < 0) {
      hi = mid;
      fHi = fMid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  const root = 0.5 * (lo + hi);
  const check = fn(root);
  return Number.isFinite(check) && Math.abs(check) < 0.05 ? root : null;
}

export function findZerosInRange(
  fn: (x: number) => number,
  xMin: number,
  xMax: number,
  samples = 360,
): FeaturePoint[] {
  const step = (xMax - xMin) / samples;
  const pts: FeaturePoint[] = [];

  let prevX = xMin;
  let prevY = fn(prevX);

  for (let i = 1; i <= samples; i++) {
    const curX = xMin + i * step;
    const curY = fn(curX);
    if (Number.isFinite(prevY) && Number.isFinite(curY)) {
      if (Math.abs(curY) < 1e-7) {
        if (!pts.some((p) => Math.abs(p.x - curX) < 0.05)) {
          pts.push({ x: curX, y: 0, kind: 'zero', label: `(${curX.toFixed(2)}, 0)` });
        }
      } else if (prevY * curY < 0 && Math.abs(curY - prevY) < 10) {
        const root = refineBisection(fn, prevX, curX);
        if (root !== null && !pts.some((p) => Math.abs(p.x - root) < 0.05)) {
          pts.push({ x: root, y: 0, kind: 'zero', label: `(${root.toFixed(2)}, 0)` });
        }
      }
    }
    prevX = curX;
    prevY = curY;
  }
  return pts.slice(0, 12);
}

export function findExtremaInRange(
  fn: (x: number) => number,
  xMin: number,
  xMax: number,
  samples = 360,
): FeaturePoint[] {
  const step = (xMax - xMin) / samples;
  const pts: FeaturePoint[] = [];

  let y0 = fn(xMin);
  let y1 = fn(xMin + step);

  for (let i = 2; i <= samples; i++) {
    const x2 = xMin + i * step;
    const x1 = x2 - step;
    const y2 = fn(x2);

    if (Number.isFinite(y0) && Number.isFinite(y1) && Number.isFinite(y2)) {
      const isMax = y1 > y0 && y1 > y2 && Math.abs(y1 - y0) < 5 && Math.abs(y1 - y2) < 5;
      const isMin = y1 < y0 && y1 < y2 && Math.abs(y1 - y0) < 5 && Math.abs(y1 - y2) < 5;
      if ((isMax || isMin) && !pts.some((p) => Math.abs(p.x - x1) < 0.08)) {
        // Quick golden-section refinement on [x1 - step, x2]
        const target = isMax ? 1 : -1;
        let a = x1 - step;
        let b = x2;
        const phi = 0.618033988749895;
        let c = b - phi * (b - a);
        let d = a + phi * (b - a);
        for (let iter = 0; iter < 16; iter++) {
          const fc = target * fn(c);
          const fd = target * fn(d);
          if (!Number.isFinite(fc) || !Number.isFinite(fd)) break;
          if (fc < fd) {
            a = c;
            c = d;
            d = a + phi * (b - a);
          } else {
            b = d;
            d = c;
            c = b - phi * (b - a);
          }
        }
        const ex = 0.5 * (a + b);
        const ey = fn(ex);
        if (Number.isFinite(ey)) {
          pts.push({
            x: ex,
            y: ey,
            kind: isMax ? 'max' : 'min',
            label: `${isMax ? '极大' : '极小'}(${ex.toFixed(2)}, ${ey.toFixed(2)})`,
          });
        }
      }
    }

    y0 = y1;
    y1 = y2;
  }

  return pts.slice(0, 10);
}

export function findIntersectionsInRange(
  f1: (x: number) => number,
  f2: (x: number) => number,
  xMin: number,
  xMax: number,
  samples = 360,
): FeaturePoint[] {
  const diff = (x: number) => {
    const a = f1(x);
    const b = f2(x);
    return Number.isFinite(a) && Number.isFinite(b) ? a - b : Number.NaN;
  };
  const roots = findZerosInRange(diff, xMin, xMax, samples);
  const out: FeaturePoint[] = [];
  for (const r of roots) {
    const y = f1(r.x);
    if (Number.isFinite(y)) {
      out.push({
        x: r.x,
        y,
        kind: 'intersection',
        label: `交(${r.x.toFixed(2)}, ${y.toFixed(2)})`,
      });
    }
  }
  return out.slice(0, 10);
}
