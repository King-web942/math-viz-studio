import { describe, expect, it } from 'vitest';
import {
  backspaceMathInput,
  evaluateScalarDraft,
  formatCompactScalar,
  insertMathToken,
  moveMathCaret,
  wrapMathSelection,
} from '../mathInputOps';

describe('mathInputOps', () => {
  it('evaluates textbook scalar expressions accurately with single-source clamping & integer rounding', () => {
    const sq = evaluateScalarDraft('√2/2', { min: -5, max: 5 });
    expect(sq.status).toBe('valid');
    if (sq.status === 'valid') {
      expect(sq.committedValue).toBeCloseTo(Math.SQRT2 / 2, 6);
      expect(sq.outOfRange).toBe(false);
      expect(sq.preview.text).toBe('= 0.7071');
    }

    const piDeg = evaluateScalarDraft('π/3', { min: 0, max: 180, piRadToDeg: true, unitSuffix: '°' });
    expect(piDeg.status).toBe('valid');
    if (piDeg.status === 'valid') {
      expect(piDeg.isPiRadCommit).toBe(true);
      expect(piDeg.committedValue).toBeCloseTo(60, 6);
      expect(piDeg.committedRadValue).toBeCloseTo(Math.PI / 3, 6);
      expect(piDeg.preview.text).toBe('= 60°');
    }

    const third = evaluateScalarDraft('1/3', { min: -1, max: 1 });
    expect(third.status).toBe('valid');
    if (third.status === 'valid') {
      expect(third.committedValue).toBeCloseTo(1 / 3, 6);
    }

    const absVal = evaluateScalarDraft('|-√3|', { min: 0, max: 5 });
    expect(absVal.status).toBe('valid');
    if (absVal.status === 'valid') {
      expect(absVal.committedValue).toBeCloseTo(Math.sqrt(3), 6);
    }

    const trig = evaluateScalarDraft('sin(pi/6)', { min: -1, max: 1 });
    expect(trig.status).toBe('valid');
    if (trig.status === 'valid') {
      expect(trig.committedValue).toBeCloseTo(0.5, 6);
    }

    const pow = evaluateScalarDraft('2^3', { min: -10, max: 5 });
    expect(pow.status).toBe('valid');
    if (pow.status === 'valid') {
      expect(pow.outOfRange).toBe(true);
      expect(pow.committedValue).toBe(5);
      expect(pow.preview.rangeHint).toContain('[-10, 5]');
    }

    const intAlign = evaluateScalarDraft('12.7', { min: 1, max: 50, integerOnly: true });
    expect(intAlign.status).toBe('valid');
    if (intAlign.status === 'valid') {
      expect(intAlign.committedValue).toBe(13);
      expect(intAlign.preview.text).toBe('= 13');
    }

    expect(evaluateScalarDraft('', {}).status).toBe('empty');
    expect(evaluateScalarDraft('√(', {}).status).toBe('invalid');
  });

  it('handles zero-blur cursor insertion, wrapping, backspace, and caret collapse', () => {
    // Auto-selected initial value replaced on first tap
    expect(insertMathToken('0.42', 0, 4, '√2')).toEqual({ nextValue: '√2', nextCaret: 2 });
    // Function button puts caret inside parentheses when nothing is selected
    expect(insertMathToken('', 0, 0, 'sin', true)).toEqual({ nextValue: 'sin()', nextCaret: 4 });
    // Function button wraps selected range
    expect(insertMathToken('π/3', 0, 3, 'cos', true)).toEqual({ nextValue: 'cos(π/3)', nextCaret: 8 });
    // Absolute value wrap
    expect(wrapMathSelection('-√3', 0, 3, '|', '|')).toEqual({ nextValue: '|-√3|', nextCaret: 5 });
    expect(wrapMathSelection('', 0, 0, '|', '|')).toEqual({ nextValue: '||', nextCaret: 1 });
    // Backspace deletes selection or preceding char
    expect(backspaceMathInput('1234', 1, 3)).toEqual({ nextValue: '14', nextCaret: 1 });
    expect(backspaceMathInput('√2/2', 4, 4)).toEqual({ nextValue: '√2/', nextCaret: 3 });
    // Caret arrow collapses auto-selection cleanly
    expect(moveMathCaret('0.42', 0, 4, -1)).toBe(0);
    expect(moveMathCaret('0.42', 0, 4, 1)).toBe(4);
    expect(moveMathCaret('0.42', 2, 2, -1)).toBe(1);
    expect(moveMathCaret('0.42', 4, 4, 1)).toBe(4);
  });

  it('formats scalars compactly with trimmed trailing zeros and no -0', () => {
    expect(formatCompactScalar(Math.sqrt(3) / 2, 3)).toBe('0.866');
    expect(formatCompactScalar(-0, 3)).toBe('0');
    expect(formatCompactScalar(2.00001, 3)).toBe('2');
    expect(formatCompactScalar(-0.5, 3)).toBe('-0.5');
  });

  it('supports percentage conversion, custom compound previews, and safe angle vs radian π handling', () => {
    // Rule A: percentage slider (0~100% editing maps cleanly to 0~1 ratio)
    const pct = evaluateScalarDraft('60', {
      min: 5,
      max: 95,
      integerOnly: true,
      unitSuffix: '%',
    });
    expect(pct.status).toBe('valid');
    if (pct.status === 'valid') {
      expect(pct.committedValue).toBe(60);
      expect(pct.committedValue / 100).toBeCloseTo(0.6, 6);
      expect(pct.preview.text).toBe('= 60%');
    }

    // Rule B: compound grid preview (e.g. 4×4)
    const grid = evaluateScalarDraft('4', {
      min: 1,
      max: 10,
      integerOnly: true,
      formatPreview: (v) => `n = ${v} (${v}×${v} 网格)`,
    });
    expect(grid.status).toBe('valid');
    if (grid.status === 'valid') {
      expect(grid.preview.text).toBe('n = 4 (4×4 网格)');
    }

    // Rule D: degree-stored angle slider converts π/3 -> 60°, while plain radian slider stays 1.0472
    const degAngle = evaluateScalarDraft('π/3', {
      min: 5,
      max: 85,
      piRadToDeg: true,
      unitSuffix: '°',
    });
    expect(degAngle.status).toBe('valid');
    if (degAngle.status === 'valid') {
      expect(degAngle.committedValue).toBeCloseTo(60, 6);
      expect(degAngle.preview.text).toBe('= 60°');
    }

    const radVal = evaluateScalarDraft('π/3', {
      min: -5,
      max: 5,
      piRadToDeg: false,
    });
    expect(radVal.status).toBe('valid');
    if (radVal.status === 'valid') {
      expect(radVal.committedValue).toBeCloseTo(Math.PI / 3, 6);
      expect(radVal.preview.text).toBe('= 1.0472');
    }
  });
});
