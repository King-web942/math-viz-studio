import { formatPiMultipleLatex, radToDeg } from './angleFormat';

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

/**
 * Formats an angle in radians as a clean LaTeX multiple of π when close to kπ/12.
 * Delegates to angleFormat.ts to guarantee strict vertical \frac{p\pi}{q} output.
 */
export function formatPiLatex(rad: number, tolerance = 0.02): string {
  return formatPiMultipleLatex(rad, tolerance, 12);
}

export { radToDeg };
