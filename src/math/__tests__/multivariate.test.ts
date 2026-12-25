import { describe, expect, it } from 'vitest';
import {
  SURFACE_FUNCTIONS,
  computeSurfaceState,
  generateContourSegments,
  getSurfaceFunction,
} from '../multivariate';

describe('multivariate surface & gradient math core', () => {
  it('matches analytical fx/fy against central finite differences across all surface functions', () => {
    const h = 1e-6;
    for (const fn of SURFACE_FUNCTIONS) {
      const x0 = fn.defaultX0;
      const y0 = fn.defaultY0;
      const dfx = (fn.f(x0 + h, y0) - fn.f(x0 - h, y0)) / (2 * h);
      const dfy = (fn.f(x0, y0 + h) - fn.f(x0, y0 - h)) / (2 * h);
      const state = computeSurfaceState(fn, x0, y0);

      expect(state.fx).toBeCloseTo(dfx, 5);
      expect(state.fy).toBeCloseTo(dfy, 5);
    }
  });

  it('returns finite zero gradient at (0, 0) for damped_ripple without NaN', () => {
    const ripple = getSurfaceFunction('damped_ripple');
    const state = computeSurfaceState(ripple, 0, 0);

    expect(Number.isFinite(state.z0)).toBe(true);
    expect(Number.isFinite(state.fx)).toBe(true);
    expect(Number.isFinite(state.fy)).toBe(true);
    expect(state.fx).toBeCloseTo(0, 12);
    expect(state.fy).toBeCloseTo(0, 12);
    expect(state.gradMagnitude).toBe(0);
    expect(state.normal.x).toBeCloseTo(0, 12);
    expect(state.normal.y).toBeCloseTo(0, 12);
    expect(state.normal.z).toBe(1);
  });

  it('produces unit normal vector orthogonal to tangent vectors (1, 0, fx) and (0, 1, fy)', () => {
    for (const fn of SURFACE_FUNCTIONS) {
      const state = computeSurfaceState(fn, fn.defaultX0, fn.defaultY0);
      const { normal, fx, fy } = state;
      const len = Math.hypot(normal.x, normal.y, normal.z);
      expect(len).toBeCloseTo(1, 10);
      expect(normal.z).toBeGreaterThan(0);

      const dotX = normal.x * 1 + normal.y * 0 + normal.z * fx;
      const dotY = normal.x * 0 + normal.y * 1 + normal.z * fy;
      expect(Math.abs(dotX)).toBeLessThan(1e-10);
      expect(Math.abs(dotY)).toBeLessThan(1e-10);
    }
  });

  it('generates non-empty Marching Squares contour segments on concentric and saddle levels', () => {
    const gaussian = getSurfaceFunction('gaussian');
    const circleContours = generateContourSegments(gaussian, 0.85, 36);
    expect(circleContours.length).toBeGreaterThan(10);

    const saddle = getSurfaceFunction('saddle');
    const zeroSaddleContours = generateContourSegments(saddle, 0, 36);
    expect(zeroSaddleContours.length).toBeGreaterThan(10);
    const hyperbolaContours = generateContourSegments(saddle, 0.35, 36);
    expect(hyperbolaContours.length).toBeGreaterThan(10);
  });
});
