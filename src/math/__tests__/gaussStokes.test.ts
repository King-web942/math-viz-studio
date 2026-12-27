import { describe, expect, it } from 'vitest';
import {
  GAUSS_FIELDS,
  STOKES_FIELDS,
  computeGaussTheorem,
  computeStokesTheorem,
  formatTheoremError,
} from '../gaussStokes';

describe('gaussStokes kernel', () => {
  it('verifies Gauss divergence theorem on sphere and cube across all 4 fields (< 1e-3)', () => {
    const params = { a: 1.2, b: -0.4, c: 0.7 };
    for (const field of GAUSS_FIELDS) {
      for (const shape of ['sphere', 'cube'] as const) {
        const res = computeGaussTheorem(field, shape, 1.3, params);
        expect(res.absDiff).toBeLessThan(1e-3);
        expect(Object.is(res.surfaceFlux, -0)).toBe(false);
        expect(Object.is(res.volumeDivergence, -0)).toBe(false);
      }
    }
    // Divergence-free rotational field has exact 0 flux
    const rot = computeGaussTheorem(GAUSS_FIELDS[2], 'sphere', 1.4, params);
    expect(rot.surfaceFlux).toBe(0);
    expect(rot.volumeDivergence).toBe(0);
  });

  it('verifies Stokes curl theorem stays invariant as cap Σ_h deforms from disk to dome (< 1e-3)', () => {
    for (const field of STOKES_FIELDS) {
      const flat = computeStokesTheorem(field, 1.4, 0.0);
      const parab = computeStokesTheorem(field, 1.4, 0.85);
      const dome = computeStokesTheorem(field, 1.4, 1.4);
      expect(flat.absDiff).toBeLessThan(1e-3);
      expect(parab.absDiff).toBeLessThan(1e-3);
      expect(dome.absDiff).toBeLessThan(1e-3);
      expect(Math.abs(flat.surfaceCurlFlux - dome.surfaceCurlFlux)).toBeLessThan(1e-3);
    }
  });

  it('formats near-zero theorem errors cleanly without e+0 scientific notation', () => {
    expect(formatTheoremError(0)).toBe('0');
    expect(formatTheoremError(1e-10)).toBe('0');
    expect(formatTheoremError(0)).not.toContain('e+0');
    expect(formatTheoremError(5e-5)).toBe('< 0.0001');
    expect(formatTheoremError(0.00234)).toBe('0.0023');
    expect(formatTheoremError(Number.NaN)).toBe('—');
  });
});
