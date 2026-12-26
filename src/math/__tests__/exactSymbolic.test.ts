import { describe, expect, it } from 'vitest';
import {
  formatConicEquationLatex,
  formatExactCoordLatex,
  formatExactLatex,
  formatLinearEquationLatex,
  isExactRadicalOrFraction,
  parseMathScalarExpression,
} from '../exactSymbolic';

describe('exactSymbolic radical & fraction simplifier', () => {
  it('recognizes zero, integers, reduced fractions, pure radicals, and mixed quadratic surds', () => {
    expect(formatExactLatex(0)).toBe('0');
    expect(formatExactLatex(4)).toBe('4');
    expect(formatExactLatex(-3 / 4)).toBe('-\\frac{3}{4}');
    expect(formatExactLatex(Math.SQRT2)).toBe('\\sqrt{2}');
    expect(formatExactLatex(-Math.SQRT2)).toBe('-\\sqrt{2}');
    expect(formatExactLatex(Math.sqrt(3))).toBe('\\sqrt{3}');
    expect(formatExactLatex(4 + 2 * Math.sqrt(3))).toBe('4 + 2\\sqrt{3}');
    expect(formatExactLatex((-3 * Math.SQRT2) / 2)).toBe('-\\frac{3\\sqrt{2}}{2}');
    expect(formatExactLatex(3 / Math.SQRT2)).toBe('\\frac{3\\sqrt{2}}{2}');
    expect(formatExactLatex((-4 * Math.sqrt(3)) / 3)).toBe('-\\frac{4\\sqrt{3}}{3}');
    expect(formatExactLatex(-4 / Math.sqrt(3))).toBe('-\\frac{4\\sqrt{3}}{3}');
    // Avoids forcing arbitrary decimals into ugly radicals
    expect(formatExactLatex(2.137)).toBe('2.14');
    expect(isExactRadicalOrFraction(Math.sqrt(3))).toBe(true);
    expect(isExactRadicalOrFraction(2)).toBe(false);
  });

  it('formats coordinates, conic equations, and simplified polar linear equations cleanly', () => {
    expect(formatExactCoordLatex(-Math.SQRT2, 0)).toBe('(-\\sqrt{2},\\ 0)');
    expect(formatConicEquationLatex('ellipse', Math.sqrt(3), 1, 1.6)).toBe('\\frac{x^2}{3} + y^2 = 1');
    expect(formatConicEquationLatex('ellipse', 2, 1, 1.6)).toBe('\\frac{x^2}{4} + y^2 = 1');
    expect(formatConicEquationLatex('hyperbola', Math.sqrt(2), 1, 1.6)).toBe('\\frac{x^2}{2} - y^2 = 1');
    expect(formatConicEquationLatex('parabola', 2, 1, 1.5)).toBe('y^2 = 3x');

    const eq = formatLinearEquationLatex(-0.5, 1, 1);
    expect(eq).toBe('-\\frac{1}{2}x + y = 1');
    expect(eq).not.toContain('1.00');
    expect(eq).not.toContain('\\frac{-');
    expect(formatLinearEquationLatex(0, 1, 1)).toBe('y = 1');
  });

  it('parses safe scalar expressions including pi, sqrt(), and unicode √ without eval', () => {
    expect(parseMathScalarExpression('sqrt(3)')).toBeCloseTo(Math.sqrt(3), 10);
    expect(parseMathScalarExpression('√3')).toBeCloseTo(Math.sqrt(3), 10);
    expect(parseMathScalarExpression('2*sqrt(2)')).toBeCloseTo(2 * Math.SQRT2, 10);
    expect(parseMathScalarExpression('-3*sqrt(2)/2')).toBeCloseTo(-1.5 * Math.SQRT2, 10);
    expect(parseMathScalarExpression('-4*sqrt(3)/3')).toBeCloseTo((-4 * Math.sqrt(3)) / 3, 10);
    expect(parseMathScalarExpression('pi/4')).toBeCloseTo(Math.PI / 4, 10);
    expect(parseMathScalarExpression('3*pi/2')).toBeCloseTo((3 * Math.PI) / 2, 10);
    // Keypad extended tokens: e, ^, √5, sin/cos/tan/ln/log/abs
    expect(parseMathScalarExpression('e^2')).toBeCloseTo(Math.E ** 2, 10);
    expect(parseMathScalarExpression('-√5/2')).toBeCloseTo(-Math.sqrt(5) / 2, 10);
    expect(parseMathScalarExpression('sin(pi/3)')).toBeCloseTo(Math.sqrt(3) / 2, 10);
    expect(parseMathScalarExpression('cos(π/6)')).toBeCloseTo(Math.sqrt(3) / 2, 10);
    expect(parseMathScalarExpression('tan(pi/4)')).toBeCloseTo(1, 10);
    expect(parseMathScalarExpression('ln(e^2)')).toBeCloseTo(2, 10);
    expect(parseMathScalarExpression('log(100)')).toBeCloseTo(2, 10);
    expect(parseMathScalarExpression('abs(-3.5)')).toBeCloseTo(3.5, 10);
    // Vertical absolute-value bars & inverse trig functions
    expect(parseMathScalarExpression('|-√3|')).toBeCloseTo(Math.sqrt(3), 10);
    expect(parseMathScalarExpression('|1-4|')).toBeCloseTo(3, 10);
    expect(parseMathScalarExpression('|-3/2|')).toBeCloseTo(1.5, 10);
    expect(parseMathScalarExpression('arcsin(1/2)')).toBeCloseTo(Math.PI / 6, 10);
    expect(parseMathScalarExpression('arccos(0)')).toBeCloseTo(Math.PI / 2, 10);
    expect(parseMathScalarExpression('arctan(1)')).toBeCloseTo(Math.PI / 4, 10);
    expect(parseMathScalarExpression('abc')).toBeNull();
    expect(parseMathScalarExpression('   ')).toBeNull();
  });
});
