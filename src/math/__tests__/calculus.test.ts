import { describe, expect, it } from 'vitest';
import {
  CALCULUS_FUNCTIONS,
  computeSecantState,
  getCalculusFunction,
} from '../calculus';

describe('calculus math core', () => {
  it('matches analytical derivatives numerically for every built-in function', () => {
    const h = 1e-6;
    for (const fn of CALCULUS_FUNCTIONS) {
      const x = fn.defaultX0;
      const centralDiff = (fn.f(x + h) - fn.f(x - h)) / (2 * h);
      expect(fn.df(x)).toBeCloseTo(centralDiff, 5);
    }
  });

  it('converges secant slope to tangent slope from both sides', () => {
    const fn = getCalculusFunction('cubic');
    const large = computeSecantState(fn, 1.0, 1.0);
    const small = computeSecantState(fn, 1.0, 0.05);
    const tiny = computeSecantState(fn, 1.0, 0.001);
    expect(small.absError).toBeLessThan(large.absError);
    expect(tiny.absError).toBeLessThan(small.absError);

    const negLarge = computeSecantState(fn, 1.0, -1.0);
    const negSmall = computeSecantState(fn, 1.0, -0.05);
    expect(negSmall.absError).toBeLessThan(negLarge.absError);
  });

  it('handles Δx = 0 gracefully using exact limit derivative', () => {
    const fn = getCalculusFunction('exp');
    const state = computeSecantState(fn, 0.5, 0);
    expect(state.isLimit).toBe(true);
    expect(state.secantSlope).toBeCloseTo(fn.df(0.5), 10);
    expect(state.absError).toBe(0);
  });
});
