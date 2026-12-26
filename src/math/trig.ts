import { buildPiFractionLatex, formatPiMultipleLatex, radToDeg } from './angleFormat';

export type TrigMode = 'sin' | 'cos' | 'tan';

export interface TrigState {
  rawTheta: number;
  normalizedTheta: number;
  cosTheta: number;
  sinTheta: number;
  /** Null when cos(theta) is essentially 0 (vertical asymptote). */
  tanTheta: number | null;
  phase: number;
  waveValue: number | null;
  period: number;
  pythagoreanCheck: number;
}

export interface WaveSample {
  x: number;
  y: number | null;
}

const TAU = Math.PI * 2;
const ASYMPTOTE_EPS = 1e-4;

export function normalizeAngle(theta: number): number {
  const mod = theta % TAU;
  return mod < 0 ? mod + TAU : mod;
}

export function computeTrigState(
  theta: number,
  amplitude: number,
  omega: number,
  phi: number,
  mode: TrigMode,
): TrigState {
  const normalizedTheta = normalizeAngle(theta);
  const cosTheta = Math.cos(theta);
  const sinTheta = Math.sin(theta);
  const tanTheta = Math.abs(cosTheta) < ASYMPTOTE_EPS ? null : sinTheta / cosTheta;

  const safeOmega = Math.max(0.05, omega);
  const phase = safeOmega * theta + phi;
  const pCos = Math.cos(phase);
  const pSin = Math.sin(phase);

  let waveValue: number | null;
  if (mode === 'sin') {
    waveValue = amplitude * pSin;
  } else if (mode === 'cos') {
    waveValue = amplitude * pCos;
  } else {
    waveValue = Math.abs(pCos) < 1e-3 ? null : amplitude * (pSin / pCos);
  }

  return {
    rawTheta: theta,
    normalizedTheta,
    cosTheta,
    sinTheta,
    tanTheta,
    phase,
    waveValue,
    period: mode === 'tan' ? Math.PI / safeOmega : TAU / safeOmega,
    pythagoreanCheck: sinTheta * sinTheta + cosTheta * cosTheta,
  };
}

export function sampleTrigWave(
  mode: TrigMode,
  amplitude: number,
  omega: number,
  phi: number,
  xMin: number,
  xMax: number,
  count = 400,
): WaveSample[] {
  const safeCount = Math.max(2, count);
  const step = (xMax - xMin) / (safeCount - 1);
  const samples: WaveSample[] = [];

  for (let i = 0; i < safeCount; i++) {
    const x = xMin + i * step;
    const phase = omega * x + phi;
    if (mode === 'sin') {
      samples.push({ x, y: amplitude * Math.sin(phase) });
    } else if (mode === 'cos') {
      samples.push({ x, y: amplitude * Math.cos(phase) });
    } else {
      const c = Math.cos(phase);
      if (Math.abs(c) < 1.5e-2) {
        samples.push({ x, y: null });
      } else {
        const y = amplitude * (Math.sin(phase) / c);
        samples.push({ x, y: Math.abs(y) > 20 ? null : y });
      }
    }
  }
  return samples;
}

function gcdInt(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

/**
 * Formats the exact fundamental period T = 2π/ω (or π/ω for tan) as crisp vertical KaTeX π-fraction.
 * Examples: ω=1 (sin) -> "2\pi", ω=2 (sin) -> "\pi", ω=1.5 (sin) -> "\frac{4\pi}{3}", ω=2 (tan) -> "\frac{\pi}{2}".
 */
export function formatTrigPeriodLatex(mode: TrigMode, omega: number): string {
  const safeOmega = Math.max(0.05, omega);
  const scale = 100;
  const scaledOmega = Math.round(safeOmega * scale);
  if (scaledOmega > 0 && Math.abs(safeOmega - scaledOmega / scale) < 1e-4) {
    const rawNum = (mode === 'tan' ? 1 : 2) * scale;
    const g = gcdInt(rawNum, scaledOmega);
    const num = rawNum / g;
    const den = scaledOmega / g;
    if (den <= 24) {
      return buildPiFractionLatex(num, den);
    }
  }
  const period = mode === 'tan' ? Math.PI / safeOmega : TAU / safeOmega;
  return `\\approx ${period.toFixed(2)}`;
}

/**
 * Formats the live trig equation with clean algebraic simplification:
 * - Omits coefficient 1 on A and ω
 * - Drops parentheses when ω = 1 and φ = 0 (e.g. "y = 1.20\\sin\\theta")
 * - Formats φ with exact vertical π-fraction
 */
export function formatTrigEquationLatex(
  mode: TrigMode,
  amplitude: number,
  omega: number,
  phi: number,
): string {
  const ampStr = Math.abs(amplitude - 1) < 1e-3 ? '' : amplitude.toFixed(2);
  const isOmegaOne = Math.abs(omega - 1) < 1e-3;
  const isPhiZero = Math.abs(phi) < 1e-3;
  const omegaStr = isOmegaOne
    ? ''
    : Math.abs(omega - Math.round(omega)) < 1e-3
      ? String(Math.round(omega))
      : Math.abs(omega * 10 - Math.round(omega * 10)) < 1e-3
        ? omega.toFixed(1)
        : omega.toFixed(2);

  if (isPhiZero && isOmegaOne) {
    return `y = ${ampStr}\\${mode}\\theta`;
  }
  const phiStr = isPhiZero
    ? ''
    : phi > 0
      ? ` + ${formatPiLatex(phi)}`
      : ` - ${formatPiLatex(-phi)}`;
  return `y = ${ampStr}\\${mode}\\left(${omegaStr}\\theta${phiStr}\\right)`;
}

export interface GeneralizedAngleArcSample {
  /** Local math coordinates relative to unit circle origin (y points UP). */
  points: Array<{ x: number; y: number; r: number; angle: number }>;
  isSpiral: boolean;
  startRadius: number;
  endRadius: number;
  /** Unit tangent direction at the terminal point (math coordinates, y UP). */
  tipTangent: { x: number; y: number };
}

/**
 * Samples a standard circular arc for 0 < |rawAngle| <= 2π, or an Archimedes spiral
 * for |rawAngle| > 2π starting on +x and expanding linearly toward the terminal ray.
 */
export function sampleGeneralizedAngleArc(
  rawAngle: number,
  options: {
    baseRadius: number;
    maxRadius: number;
    spiralGapPerTurn?: number;
  },
): GeneralizedAngleArcSample | null {
  if (!Number.isFinite(rawAngle) || Math.abs(rawAngle) < 1e-3) return null;

  const absAngle = Math.abs(rawAngle);
  const isSpiral = absAngle > TAU + 1e-6;
  const baseR = Math.max(8, options.baseRadius);
  const maxR = Math.max(baseR, options.maxRadius);
  const gap = options.spiralGapPerTurn ?? 11;

  const startRadius = isSpiral ? Math.max(11, baseR * 0.48) : baseR;
  const endRadius = isSpiral
    ? Math.min(maxR, startRadius + gap * (absAngle / TAU))
    : baseR;

  const steps = Math.max(
    isSpiral ? 64 : 28,
    Math.ceil(absAngle / (Math.PI / 36)) * (isSpiral ? 4 : 2),
  );

  const points: GeneralizedAngleArcSample['points'] = [];
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const angle = frac * rawAngle;
    const r = startRadius + (endRadius - startRadius) * frac;
    points.push({
      x: r * Math.cos(angle),
      y: r * Math.sin(angle),
      r,
      angle,
    });
  }

  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  const dx = last.x - prev.x;
  const dy = last.y - prev.y;
  const len = Math.hypot(dx, dy);
  const tipTangent =
    len > 1e-9
      ? { x: dx / len, y: dy / len }
      : { x: -Math.sin(rawAngle) * Math.sign(rawAngle), y: Math.cos(rawAngle) * Math.sign(rawAngle) };

  return {
    points,
    isSpiral,
    startRadius,
    endRadius,
    tipTangent,
  };
}

/**
 * Formats an angle in radians as a clean LaTeX multiple of π when close to kπ/12.
 * Delegates to angleFormat.ts to guarantee strict vertical \frac{p\pi}{q} output.
 */
export function formatPiLatex(rad: number, tolerance = 0.02): string {
  return formatPiMultipleLatex(rad, tolerance, 12);
}

export { radToDeg };
