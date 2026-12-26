import { describe, expect, it } from 'vitest';
import {
  computeTrigState,
  formatPiLatex,
  formatTrigEquationLatex,
  formatTrigPeriodLatex,
  normalizeAngle,
  sampleGeneralizedAngleArc,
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

  it('formats exact symbolic trig periods without decimal 6.28 fallback', () => {
    expect(formatTrigPeriodLatex('sin', 1)).toBe('2\\pi');
    expect(formatTrigPeriodLatex('cos', 2)).toBe('\\pi');
    expect(formatTrigPeriodLatex('sin', 1.5)).toBe('\\frac{4\\pi}{3}');
    expect(formatTrigPeriodLatex('sin', 0.5)).toBe('4\\pi');
    expect(formatTrigPeriodLatex('tan', 1)).toBe('\\pi');
    expect(formatTrigPeriodLatex('tan', 2)).toBe('\\frac{\\pi}{2}');
  });

  it('simplifies trig equations when ω = 1, A = 1, φ = 0', () => {
    expect(formatTrigEquationLatex('sin', 1.2, 1.0, 0)).toBe('y = 1.20\\sin\\theta');
    expect(formatTrigEquationLatex('cos', 1.0, 1.0, 0)).toBe('y = \\cos\\theta');
    expect(formatTrigEquationLatex('sin', 1.5, 2.0, 0)).toBe('y = 1.50\\sin\\left(2\\theta\\right)');
    expect(formatTrigEquationLatex('sin', 1.0, 1.0, Math.PI / 3)).toBe(
      'y = \\sin\\left(\\theta + \\frac{\\pi}{3}\\right)',
    );
  });

  it('generates Archimedes spiral for 410° starting on +x with strictly increasing radius ending on 50° ray', () => {
    const raw410 = (410 * Math.PI) / 180;
    const sample = sampleGeneralizedAngleArc(raw410, { baseRadius: 28, maxRadius: 56, spiralGapPerTurn: 11 });
    expect(sample).not.toBeNull();
    expect(sample!.isSpiral).toBe(true);
    // Starts cleanly on +x axis
    expect(sample!.points[0].y).toBeCloseTo(0, 8);
    expect(sample!.points[0].x).toBeGreaterThan(0);
    // Radius increases strictly at every step
    for (let i = 1; i < sample!.points.length; i++) {
      expect(sample!.points[i].r).toBeGreaterThan(sample!.points[i - 1].r);
    }
    // Ends cleanly on the 50° terminal ray
    const endPt = sample!.points[sample!.points.length - 1];
    expect(Math.atan2(endPt.y, endPt.x)).toBeCloseTo((50 * Math.PI) / 180, 6);
    // Positive angle tangent has positive CCW cross product with radius vector
    expect(endPt.x * sample!.tipTangent.y - endPt.y * sample!.tipTangent.x).toBeGreaterThan(0);
  });

  it('keeps constant radius for standard angles <= 360° and skips zero', () => {
    expect(sampleGeneralizedAngleArc(0, { baseRadius: 28, maxRadius: 56 })).toBeNull();
    const s60 = sampleGeneralizedAngleArc(Math.PI / 3, { baseRadius: 28, maxRadius: 56 });
    expect(s60).not.toBeNull();
    expect(s60!.isSpiral).toBe(false);
    expect(s60!.startRadius).toBeCloseTo(28, 6);
    expect(s60!.endRadius).toBeCloseTo(28, 6);
    const sNeg = sampleGeneralizedAngleArc(-Math.PI / 2, { baseRadius: 28, maxRadius: 56 });
    expect(sNeg).not.toBeNull();
    const lastNeg = sNeg!.points[sNeg!.points.length - 1];
    // Negative angle tangent is clockwise (negative cross product)
    expect(lastNeg.x * sNeg!.tipTangent.y - lastNeg.y * sNeg!.tipTangent.x).toBeLessThan(0);
  });
});
