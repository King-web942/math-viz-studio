import { describe, expect, it } from 'vitest';
import {
  checkIvtStatus,
  computeBisection,
  getIvtFunction,
} from '../bisection';

describe('bisection & IVT math core', () => {
  it('converges accurately on continuous functions (cubic, trig_mix, log_shift)', () => {
    for (const id of ['cubic', 'trig_mix', 'log_shift']) {
      const fn = getIvtFunction(id);
      const res = computeBisection(fn, fn.defaultParam, fn.defaultA, fn.defaultB, fn.defaultC, 20);
      expect(res.status.code).toBe('valid_bracket');
      expect(res.convergedToJump).toBe(false);
      expect(res.steps.length).toBeGreaterThan(0);

      const last = res.steps[res.steps.length - 1];
      expect(Math.abs(last.gMid)).toBeLessThan(1e-4);
      expect(last.width).toBeLessThan(1e-4);
    }
  });

  it('halves interval width monotonically: width_k = (b - a) / 2^(k - 1)', () => {
    const fn = getIvtFunction('cubic');
    const a = fn.defaultA;
    const b = fn.defaultB;
    const res = computeBisection(fn, fn.defaultParam, a, b, fn.defaultC, 12);
    expect(res.steps.length).toBe(12);

    const initialWidth = b - a;
    for (const step of res.steps) {
      const expectedWidth = initialWidth / Math.pow(2, step.n - 1);
      expect(step.width).toBeCloseTo(expectedWidth, 10);
    }
  });

  it('detects same_sign and invalid_interval status codes', () => {
    const fn = getIvtFunction('cubic');
    const sameSign = checkIvtStatus(fn, fn.defaultParam, 0.0, 0.5, 5.0);
    expect(sameSign.code).toBe('same_sign');

    const sameSignResult = computeBisection(fn, fn.defaultParam, 0.0, 0.5, 5.0);
    expect(sameSignResult.steps).toHaveLength(0);

    const invalid = checkIvtStatus(fn, fn.defaultParam, 1.5, 1.0, 0);
    expect(invalid.code).toBe('invalid_interval');

    const invalidResult = computeBisection(fn, fn.defaultParam, 1.5, 1.0, 0);
    expect(invalidResult.steps).toHaveLength(0);
  });

  it('detects discontinuous_gap and convergedToJump on jump_counterexample', () => {
    const fn = getIvtFunction('jump_counterexample');
    const res = computeBisection(fn, 0.0, -2.0, 2.0, 0.0, 14);
    expect(res.status.code).toBe('discontinuous_gap');
    expect(res.status.hasJumpInInterval).toBe(true);
    expect(res.status.jumpX).toBeCloseTo(0.0, 10);
    expect(res.convergedToJump).toBe(true);

    const last = res.steps[res.steps.length - 1];
    expect(Math.abs(last.mid - 0.0)).toBeLessThan(0.01);
    expect(Math.abs(last.gMid)).toBeGreaterThan(0.15);
  });

  it('rejects out-of-domain NaN endpoints on log_shift as invalid_interval', () => {
    const fn = getIvtFunction('log_shift');
    const status = checkIvtStatus(fn, 1.6, -2.0, 2.0, 0);
    expect(status.code).toBe('invalid_interval');
    expect(Number.isNaN(status.fa)).toBe(true);

    const res = computeBisection(fn, 1.6, -2.0, 2.0, 0);
    expect(res.status.code).toBe('invalid_interval');
    expect(res.steps).toHaveLength(0);
    expect(res.convergedToJump).toBe(false);
  });

  it('detects convergedToJump symmetrically for negative and positive c inside jump gap', () => {
    const fn = getIvtFunction('jump_counterexample');
    const negRes = computeBisection(fn, 0.0, -2.0, 2.0, -0.85, 14);
    expect(negRes.status.code).toBe('discontinuous_gap');
    expect(negRes.convergedToJump).toBe(true);

    const posRes = computeBisection(fn, 0.0, -2.0, 2.0, 0.85, 14);
    expect(posRes.status.code).toBe('discontinuous_gap');
    expect(posRes.convergedToJump).toBe(true);

    // When c lies outside the jump gap (-0.9, 0.9), bisection converges to the true root x = -0.5
    const rootRes = computeBisection(fn, 0.0, -2.0, 2.0, -1.1, 14);
    expect(rootRes.status.code).toBe('discontinuous_gap');
    expect(rootRes.convergedToJump).toBe(false);
    expect(rootRes.steps[rootRes.steps.length - 1].mid).toBeCloseTo(-0.5, 3);
  });
});
