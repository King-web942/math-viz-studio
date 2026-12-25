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

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

/**
 * Formats an angle in radians as a clean LaTeX multiple of π when close to kπ/12.
 */
export function formatPiLatex(rad: number, tolerance = 0.02): string {
  const ratio = rad / Math.PI;
  if (Math.abs(ratio) < tolerance / Math.PI) return '0';
  const denom = 12;
  const num = Math.round(ratio * denom);
  if (Math.abs(ratio - num / denom) <= tolerance / Math.PI) {
    if (num === 0) return '0';
    const d = gcd(num, denom);
    const sn = num / d;
    const sd = denom / d;
    const sign = sn < 0 ? '-' : '';
    const absN = Math.abs(sn);
    if (sd === 1) {
      return absN === 1 ? `${sign}\\pi` : `${sign}${absN}\\pi`;
    }
    return absN === 1 ? `${sign}\\frac{\\pi}{${sd}}` : `${sign}\\frac{${absN}\\pi}{${sd}}`;
  }
  return rad.toFixed(2);
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}
