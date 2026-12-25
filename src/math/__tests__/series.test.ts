import { describe, expect, it } from 'vitest';
import {
  computeEpicycles,
  computeGibbsPeak,
  evaluateFourier,
  evaluateTaylor,
  getTaylorFunction,
  type FourierWaveId,
} from '../series';

describe('Taylor & Fourier series math core', () => {
  it('decreases Taylor approximation error as order N increases inside convergence radius', () => {
    for (const id of ['sin', 'cos', 'exp', 'ln1p', 'inv1mx']) {
      const fn = getTaylorFunction(id);
      const x0 = 0;
      const testX = 0.4;
      const exact = fn.f(testX);
      const err1 = Math.abs(exact - evaluateTaylor(fn, x0, 1, testX));
      const err4 = Math.abs(exact - evaluateTaylor(fn, x0, 4, testX));
      const err10 = Math.abs(exact - evaluateTaylor(fn, x0, 10, testX));

      expect(err4).toBeLessThan(err1);
      expect(err10).toBeLessThan(err4);
      expect(err10).toBeLessThan(1e-4);
    }
  });

  it('diverges outside finite radius of convergence for inv1mx and ln1p', () => {
    const inv = getTaylorFunction('inv1mx');
    expect(inv.radius(0)).toBeCloseTo(1, 10);
    const outsideInvX = -1.5;
    const errInv2 = Math.abs(inv.f(outsideInvX) - evaluateTaylor(inv, 0, 2, outsideInvX));
    const errInv10 = Math.abs(inv.f(outsideInvX) - evaluateTaylor(inv, 0, 10, outsideInvX));
    expect(errInv10).toBeGreaterThan(errInv2);
    expect(errInv10).toBeGreaterThan(10);

    const ln1p = getTaylorFunction('ln1p');
    expect(ln1p.radius(0)).toBeCloseTo(1, 10);
    const outsideLnX = 1.6;
    const errLn2 = Math.abs(ln1p.f(outsideLnX) - evaluateTaylor(ln1p, 0, 2, outsideLnX));
    const errLn12 = Math.abs(ln1p.f(outsideLnX) - evaluateTaylor(ln1p, 0, 12, outsideLnX));
    expect(errLn12).toBeGreaterThan(errLn2);
    expect(errLn12).toBeGreaterThan(5);
  });

  it('matches final epicycle endY to evaluateFourier across all wave types', () => {
    const waves: FourierWaveId[] = ['square', 'sawtooth', 'triangle'];
    for (const waveId of waves) {
      for (const t of [0.2, 1.1, 2.7]) {
        const links = computeEpicycles(waveId, 9, t);
        expect(links).toHaveLength(9);
        const last = links[links.length - 1];
        const sumVal = evaluateFourier(waveId, 9, t);
        expect(last.endY).toBeCloseTo(sumVal, 10);
      }
    }
  });

  it('demonstrates Gibbs phenomenon peak ~1.179 for large N on square wave', () => {
    const peak = computeGibbsPeak('square', 35);
    expect(peak).toBeGreaterThan(1.15);
    expect(peak).toBeLessThan(1.21);
    expect(peak).toBeCloseTo(1.17898, 1);
  });
});
