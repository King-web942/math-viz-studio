import { describe, expect, it } from 'vitest';
import { formatZeroSafeResidual } from '../formatResidual';

describe('formatZeroSafeResidual', () => {
  it('normalizes zero, negative zero, and sub-1e-9 errors to exact "0"', () => {
    expect(formatZeroSafeResidual(0)).toBe('0');
    expect(formatZeroSafeResidual(-0)).toBe('0');
    expect(formatZeroSafeResidual(1e-12)).toBe('0');
    expect(formatZeroSafeResidual(-5e-10)).toBe('0');
    expect(formatZeroSafeResidual(-5e-10, { latex: true })).toBe('0');
  });

  it('formats tiny non-zero errors cleanly for plain UI and KaTeX modes', () => {
    expect(formatZeroSafeResidual(5e-7)).toBe('< 10⁻⁶');
    expect(formatZeroSafeResidual(-5e-7)).toBe('< 10⁻⁶');
    expect(formatZeroSafeResidual(5e-7, { latex: true })).toBe('< 10^{-6}');

    expect(formatZeroSafeResidual(5e-5)).toBe('< 10⁻⁴');
    expect(formatZeroSafeResidual(5e-5, { latex: true })).toBe('< 10^{-4}');
  });

  it('formats regular residuals and non-finite inputs safely', () => {
    expect(formatZeroSafeResidual(0.01234)).toBe('0.0123');
    expect(formatZeroSafeResidual(-0.01234, { decimals: 3 })).toBe('0.012');
    expect(formatZeroSafeResidual(Number.NaN)).toBe('—');
    expect(formatZeroSafeResidual(Number.POSITIVE_INFINITY)).toBe('—');
  });
});
