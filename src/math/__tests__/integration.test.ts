import { describe, expect, it } from 'vitest';
import {
  computeExactIntegral,
  computeFtcState,
  computeRiemannSum,
  getIntegrationFunction,
  type RiemannMethod,
} from '../integration';

describe('integration & FTC math core', () => {
  it('reduces approximation error as n increases for all 4 Riemann methods', () => {
    const fn = getIntegrationFunction('sine_arch');
    const methods: RiemannMethod[] = ['left', 'right', 'midpoint', 'trapezoid'];

    for (const method of methods) {
      const coarse = computeRiemannSum(fn, 0, 4.0, 6, method);
      const medium = computeRiemannSum(fn, 0, 4.0, 24, method);
      const fine = computeRiemannSum(fn, 0, 4.0, 120, method);

      expect(medium.absError).toBeLessThan(coarse.absError);
      expect(fine.absError).toBeLessThan(medium.absError);
    }
  });

  it('shows midpoint and trapezoid outperforming left and right on smooth nonlinear functions', () => {
    const fn = getIntegrationFunction('quadratic');
    const n = 16;
    const left = computeRiemannSum(fn, -1.0, 2.5, n, 'left');
    const right = computeRiemannSum(fn, -1.0, 2.5, n, 'right');
    const midpoint = computeRiemannSum(fn, -1.0, 2.5, n, 'midpoint');
    const trapezoid = computeRiemannSum(fn, -1.0, 2.5, n, 'trapezoid');

    const worstLR = Math.min(left.absError, right.absError);
    expect(midpoint.absError).toBeLessThan(worstLR);
    expect(trapezoid.absError).toBeLessThan(worstLR);
  });

  it('matches analytical exact integral values', () => {
    const quad = getIntegrationFunction('quadratic');
    // ∫_0^3 (0.35 x^2 + 0.25) dx = [0.35/3 x^3 + 0.25 x]_0^3 = 3.15 + 0.75 = 3.90
    expect(computeExactIntegral(quad, 0, 3)).toBeCloseTo(3.9, 10);

    const sine = getIntegrationFunction('sine_arch');
    // ∫_0^π (sin x + 0.6) dx = 2 + 0.6π
    expect(computeExactIntegral(sine, 0, Math.PI)).toBeCloseTo(2 + 0.6 * Math.PI, 10);

    const decay = getIntegrationFunction('decay_osc');
    // Analytical value of ∫_0^2 (e^(-0.25x)cos(2x) + 0.8) dx:
    // Re[ (e^{(-0.25+2i)2} - 1)/(-0.25+2i) ] + 1.6
    const e2 = Math.exp(-0.5);
    const analytical =
      ((-0.25 * (e2 * Math.cos(4) - 1) + 2 * e2 * Math.sin(4)) / (0.0625 + 4)) + 1.6;
    expect(computeExactIntegral(decay, 0, 2)).toBeCloseTo(analytical, 7);
  });

  it('converges FTC average rate ΔF/Δx to f(x) as Δx -> 0', () => {
    for (const id of ['cubic_wave', 'sine_arch', 'quadratic', 'decay_osc']) {
      const fn = getIntegrationFunction(id);
      const largeDx = computeFtcState(fn, fn.defaultA, fn.defaultX, 0.5);
      const medDx = computeFtcState(fn, fn.defaultA, fn.defaultX, 0.05);
      const tinyDx = computeFtcState(fn, fn.defaultA, fn.defaultX, 0.002);

      expect(medDx.absDiff).toBeLessThan(largeDx.absDiff);
      expect(tinyDx.absDiff).toBeLessThan(medDx.absDiff);
      expect(tinyDx.absDiff).toBeLessThan(2e-3);
    }
  });
});
