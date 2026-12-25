import { describe, expect, it } from 'vitest';
import {
  computeTrigState,
  formatPiLatex,
  normalizeAngle,
  sampleTrigWave,
} from '../trig';

describe('trig math core', () => {
  it('normalizes negative and multi-turn angles into [0, 2π)', () => {
    expect(normalizeAngle(-Math.PI / 2)).toBeCloseTo(1.5 * Math.PI, 10);
    expect(normalizeAngle(Math.PI * 5)).toBeCloseTo(Math.PI, 10);
    expect(normalizeAngle(0)).toBe(0);
  });

  it('computes special angles and guards tan asymptotes', () => {
    const s0 = computeTrigState(0, 1, 1, 0, 'sin');
    expect(s0.sinTheta).toBeCloseTo(0, 10);
    expect(s0.cosTheta).toBeCloseTo(1, 10);
    expect(s0.tanTheta).toBeCloseTo(0, 10);

    const s90 = computeTrigState(Math.PI / 2, 1.5, 2, 0, 'sin');
    expect(s90.sinTheta).toBeCloseTo(1, 10);
    expect(s90.cosTheta).toBeCloseTo(0, 10);
    expect(s90.tanTheta).toBeNull();
    expect(s90.period).toBeCloseTo(Math.PI, 10);
    expect(s90.pythagoreanCheck).toBeCloseTo(1, 10);

    const s270 = computeTrigState((3 * Math.PI) / 2, 1, 1, 0, 'tan');
    expect(s270.tanTheta).toBeNull();
    expect(s270.waveValue).toBeNull();
    expect(s270.period).toBeCloseTo(Math.PI, 10);
  });

  it('respects amplitude, frequency, and phase shift in wave samples', () => {
    const samples = sampleTrigWave('sin', 2, 2, Math.PI / 2, 0, Math.PI, 5);
    expect(samples).toHaveLength(5);
    // At x = 0, phase = π/2 => 2 * sin(π/2) = 2
    expect(samples[0].y).toBeCloseTo(2, 10);
    // At x = π/2, phase = 3π/2 => 2 * sin(3π/2) = -2
    expect(samples[2].y).toBeCloseTo(-2, 10);
  });

  it('splits tan wave across vertical asymptotes using null markers', () => {
    const samples = sampleTrigWave('tan', 1, 1, 0, 0, Math.PI, 101);
    expect(samples.some((s) => s.y === null)).toBe(true);
  });

  it('formats common π fractions cleanly', () => {
    expect(formatPiLatex(0)).toBe('0');
    expect(formatPiLatex(Math.PI / 6)).toBe('\\frac{\\pi}{6}');
    expect(formatPiLatex(Math.PI / 2)).toBe('\\frac{\\pi}{2}');
    expect(formatPiLatex((3 * Math.PI) / 4)).toBe('\\frac{3\\pi}{4}');
    expect(formatPiLatex(Math.PI * 2)).toBe('2\\pi');
    expect(formatPiLatex(-Math.PI)).toBe('-\\pi');
  });
});
