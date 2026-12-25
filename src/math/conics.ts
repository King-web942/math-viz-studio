export type ConicKind = 'circle' | 'ellipse' | 'parabola' | 'hyperbola';

export interface ConicPoint {
  x: number;
  y: number;
}

export interface ConicGeometry {
  kind: ConicKind;
  label: string;
  p: number;
  e: number;
  /** Focus F1 is fixed at (0, 0). */
  focus1: ConicPoint;
  /** Second focus for ellipse and hyperbola; null for circle (coincides) and parabola. */
  focus2: ConicPoint | null;
  /** Center of circle, ellipse, or hyperbola; null for parabola. */
  center: ConicPoint | null;
  /** Directrix x = directrixX; null for circle (tends to infinity). */
  directrixX: number | null;
  semiMajor: number | null;
  semiMinor: number | null;
  /** Asymptote slope ±b/a for hyperbola. */
  asymptoteSlope: number | null;
  /** Vertices on the x-axis. */
  vertices: ConicPoint[];
  /** Standard Cartesian equation in LaTeX. */
  cartesianLatex: string;
}

export interface ConicVerification {
  theta: number;
  point: ConicPoint;
  r: number;
  distFocus: number;
  distDirectrix: number | null;
  ratio: number | null;
}

const E_ZERO_EPS = 1e-4;
const E_ONE_EPS = 1e-3;

export function classifyConic(e: number): ConicKind {
  if (Math.abs(e) <= E_ZERO_EPS) return 'circle';
  if (Math.abs(e - 1) <= E_ONE_EPS) return 'parabola';
  return e < 1 ? 'ellipse' : 'hyperbola';
}

export function getConicLabel(kind: ConicKind): string {
  switch (kind) {
    case 'circle':
      return '圆';
    case 'ellipse':
      return '椭圆';
    case 'parabola':
      return '抛物线';
    case 'hyperbola':
      return '双曲线';
  }
}

/**
 * Polar conic with constant semi-latus rectum p > 0:
 *   r(θ) = p / (1 - e cos θ)
 * Focus F1 at origin (0, 0); directrix at x = -p / e (for e > 0).
 * Keeping p constant guarantees a smooth, non-degenerate circle at e = 0.
 */
export function computeConicGeometry(p: number, rawE: number): ConicGeometry {
  const safeP = Math.max(0.2, p);
  const e = Math.max(0, Math.min(2.5, rawE));
  const kind = classifyConic(e);
  const focus1: ConicPoint = { x: 0, y: 0 };

  if (kind === 'circle') {
    return {
      kind,
      label: getConicLabel(kind),
      p: safeP,
      e: 0,
      focus1,
      focus2: null,
      center: { x: 0, y: 0 },
      directrixX: null,
      semiMajor: safeP,
      semiMinor: safeP,
      asymptoteSlope: null,
      vertices: [
        { x: safeP, y: 0 },
        { x: -safeP, y: 0 },
      ],
      cartesianLatex: `x^2 + y^2 = ${safeP.toFixed(2)}^2`,
    };
  }

  const directrixX = -safeP / e;

  if (kind === 'parabola') {
    const vx = -safeP / 2;
    return {
      kind,
      label: getConicLabel(kind),
      p: safeP,
      e: 1,
      focus1,
      focus2: null,
      center: null,
      directrixX: -safeP,
      semiMajor: null,
      semiMinor: null,
      asymptoteSlope: null,
      vertices: [{ x: vx, y: 0 }],
      cartesianLatex: `y^2 = ${(2 * safeP).toFixed(2)}\\left(x + ${(-vx).toFixed(2)}\\right)`,
    };
  }

  if (kind === 'ellipse') {
    const denom = 1 - e * e;
    const a = safeP / denom;
    const b = safeP / Math.sqrt(denom);
    const c = a * e;
    const cx = c;
    const xTerm = cx >= 0 ? `(x - ${cx.toFixed(2)})` : `(x + ${(-cx).toFixed(2)})`;
    return {
      kind,
      label: getConicLabel(kind),
      p: safeP,
      e,
      focus1,
      focus2: { x: 2 * c, y: 0 },
      center: { x: cx, y: 0 },
      directrixX,
      semiMajor: a,
      semiMinor: b,
      asymptoteSlope: null,
      vertices: [
        { x: safeP / (1 - e), y: 0 },
        { x: -safeP / (1 + e), y: 0 },
      ],
      cartesianLatex: `\\frac{${xTerm}^2}{${a.toFixed(2)}^2} + \\frac{y^2}{${b.toFixed(2)}^2} = 1`,
    };
  }

  // Hyperbola (e > 1)
  const denom = e * e - 1;
  const a = safeP / denom;
  const b = safeP / Math.sqrt(denom);
  const c = a * e;
  const cx = -c;
  const slope = b / a;
  return {
    kind,
    label: getConicLabel(kind),
    p: safeP,
    e,
    focus1,
    focus2: { x: -2 * c, y: 0 },
    center: { x: cx, y: 0 },
    directrixX,
    semiMajor: a,
    semiMinor: b,
    asymptoteSlope: slope,
    vertices: [
      { x: -safeP / (1 + e), y: 0 },
      { x: -safeP / (e - 1), y: 0 },
    ],
    cartesianLatex: `\\frac{(x + ${(-cx).toFixed(2)})^2}{${a.toFixed(2)}^2} - \\frac{y^2}{${b.toFixed(2)}^2} = 1`,
  };
}

/**
 * Samples curve branches in Cartesian coordinates.
 * Hyperbolas and parabolas automatically split at denominator asymptotes.
 */
export function sampleConicBranches(
  p: number,
  rawE: number,
  maxRadius = 40,
  totalSamples = 720,
): ConicPoint[][] {
  const safeP = Math.max(0.2, p);
  const e = Math.max(0, Math.min(2.5, rawE));
  const kind = classifyConic(e);

  if (kind === 'circle' || kind === 'ellipse') {
    const pts: ConicPoint[] = [];
    for (let i = 0; i <= totalSamples; i++) {
      const theta = (i / totalSamples) * Math.PI * 2;
      const r = safeP / (1 - e * Math.cos(theta));
      pts.push({ x: r * Math.cos(theta), y: r * Math.sin(theta) });
    }
    return [pts];
  }

  if (kind === 'parabola') {
    const pts: ConicPoint[] = [];
    const margin = 0.04;
    const count = Math.floor(totalSamples * 0.8);
    for (let i = 0; i <= count; i++) {
      const theta = margin + (i / count) * (Math.PI * 2 - 2 * margin);
      const denom = 1 - Math.cos(theta);
      if (Math.abs(denom) < 1e-4) continue;
      const r = safeP / denom;
      if (r <= maxRadius) {
        pts.push({ x: r * Math.cos(theta), y: r * Math.sin(theta) });
      }
    }
    return pts.length >= 2 ? [pts] : [];
  }

  // Hyperbola: split cleanly around ±thetaAsym where cos(theta) = 1/e
  const thetaAsym = Math.acos(1 / e);
  const eps = 0.015;
  const branches: ConicPoint[][] = [];

  // Branch 1 (contains F1, opens right): theta in (thetaAsym + eps, 2π - thetaAsym - eps)
  const sampleRange = (start: number, end: number, n: number): ConicPoint[] => {
    const pts: ConicPoint[] = [];
    for (let i = 0; i <= n; i++) {
      const theta = start + (i / n) * (end - start);
      const denom = 1 - e * Math.cos(theta);
      if (Math.abs(denom) < 1e-4) continue;
      const r = safeP / denom;
      if (Math.abs(r) <= maxRadius) {
        pts.push({ x: r * Math.cos(theta), y: r * Math.sin(theta) });
      }
    }
    return pts;
  };

  const b1 = sampleRange(thetaAsym + eps, Math.PI * 2 - thetaAsym - eps, Math.floor(totalSamples / 2));
  const b2 = sampleRange(-thetaAsym + eps, thetaAsym - eps, Math.floor(totalSamples / 2));

  if (b1.length >= 2) branches.push(b1);
  if (b2.length >= 2) branches.push(b2);
  return branches;
}

export function computeConicVerification(
  p: number,
  rawE: number,
  theta: number,
): ConicVerification | null {
  const safeP = Math.max(0.2, p);
  const e = Math.max(0, Math.min(2.5, rawE));
  const denom = 1 - e * Math.cos(theta);
  if (Math.abs(denom) < 0.04) return null;

  const r = safeP / denom;
  const point: ConicPoint = {
    x: r * Math.cos(theta),
    y: r * Math.sin(theta),
  };
  const distFocus = Math.hypot(point.x, point.y);

  if (Math.abs(e) <= E_ZERO_EPS) {
    return {
      theta,
      point,
      r,
      distFocus,
      distDirectrix: null,
      ratio: null,
    };
  }

  const directrixX = -safeP / e;
  const distDirectrix = Math.abs(point.x - directrixX);
  const ratio = distDirectrix > 1e-9 ? distFocus / distDirectrix : null;

  return {
    theta,
    point,
    r,
    distFocus,
    distDirectrix,
    ratio,
  };
}
