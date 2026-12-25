import { describe, expect, it } from 'vitest';
import {
  adaptiveSimpson,
  computeTaylorJet,
  evaluateTaylorCoeffs,
  formatTaylorCoeffMagnitudeLatex,
  formatTaylorJetLatex,
  normalizeExpressionInput,
  numericalDerivative,
  numericalPartialX,
  numericalPartialY,
  parseExpression,
  parseInequality,
} from '../expression';

describe('safe expression engine', () => {
  it('normalizes Chinese/full-width symbols, superscripts, π, θ, and √', () => {
    expect(normalizeExpressionInput('（ａ×ｘ²＋１）÷２')).toBe('(a*x^2+1)/2');
    expect(normalizeExpressionInput('√（ｘ＋１），π·θ')).toBe('sqrt(x+1), pi * theta');
    expect(normalizeExpressionInput('ｙ ≥ ｓｉｎ（ｘ）')).toBe('y >= sin(x)');
  });

  it('supports implicit multiplication and smart multi-letter splitting without breaking typo detection', () => {
    const p1 = parseExpression('2x + x sin(x) + 3(x+1)', { variables: ['x'] });
    expect(p1.ok).toBe(true);
    if (!p1.ok) return;
    expect(p1.expr.evaluate({ x: Math.PI / 2 })).toBeCloseTo(
      Math.PI + Math.PI / 2 + 3 * (Math.PI / 2 + 1),
      8,
    );

    // Non-call multi-letter products: xy, ax + b, kx
    const p2 = parseExpression('z = xy + ax + b', { variables: ['x', 'y'] });
    expect(p2.ok).toBe(true);
    if (!p2.ok) return;
    expect(p2.expr.params).toEqual(['a', 'b']);
    expect(p2.expr.evaluate({ x: 2, y: 3, a: 4, b: -1 })).toBeCloseTo(13, 10);

    // Unknown function followed immediately by '(' must fail with Chinese spelling message
    const badFn = parseExpression('sinn(x)', { variables: ['x'] });
    expect(badFn.ok).toBe(false);
    if (!badFn.ok) {
      expect(badFn.error).toContain('未识别的函数');
    }
  });

  it('respects unary minus and right-associative power precedence', () => {
    const p1 = parseExpression('-x^2', { variables: ['x'] });
    expect(p1.ok).toBe(true);
    if (p1.ok) expect(p1.expr.evaluate({ x: 3 })).toBe(-9);

    const p2 = parseExpression('2^3^2');
    expect(p2.ok).toBe(true);
    if (p2.ok) expect(p2.expr.evaluate({})).toBe(512);
  });

  it('guards division by zero, negative sqrt, ln domain, and malformed syntax safely', () => {
    const pDiv = parseExpression('1 / x');
    expect(pDiv.ok).toBe(true);
    if (pDiv.ok) expect(Number.isNaN(pDiv.expr.evaluate({ x: 0 }))).toBe(true);

    const pLn = parseExpression('ln(x) + sqrt(x)');
    expect(pLn.ok).toBe(true);
    if (pLn.ok) expect(Number.isNaN(pLn.expr.evaluate({ x: -1 }))).toBe(true);

    expect(parseExpression('').ok).toBe(false);
    expect(parseExpression('sin(x').ok).toBe(false);
    expect(parseExpression('2 + * 3').ok).toBe(false);
    expect(parseExpression('sin()').ok).toBe(false);
  });

  it('distinguishes ln (base e) and log (base 10 or custom base)', () => {
    const p = parseExpression('ln(e^2) + log(100) + log(8, 2)');
    expect(p.ok).toBe(true);
    if (p.ok) expect(p.expr.evaluate({})).toBeCloseTo(2 + 2 + 3, 10);
  });

  it('parses inequalities with full-width operators cleanly', () => {
    const res = parseInequality('ｙ ≥ ｓｉｎ（ｘ）');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.inequality.op).toBe('>=');
    expect(res.inequality.test({ x: Math.PI / 2, y: 1.5 })).toBe(true);
    expect(res.inequality.test({ x: Math.PI / 2, y: 0.2 })).toBe(false);

    expect(parseInequality('x = 1').ok).toBe(false);
    expect(parseInequality('0 <= x <= 1').ok).toBe(false);
  });

  it('computes exact derivatives and partials numerically', () => {
    const p = parseExpression('x^3 + 2x*y - cos(y)', { variables: ['x', 'y'] });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const f = (x: number, y: number) => p.expr.evaluate({ x, y });
    expect(numericalDerivative((x) => f(x, 1), 2)).toBeCloseTo(12 + 2, 5);
    expect(numericalPartialX(f, 2, 1)).toBeCloseTo(14, 5);
    expect(numericalPartialY(f, 2, Math.PI / 2)).toBeCloseTo(4 + 1, 5);
  });

  it('computes exact high-order Taylor jets (up to N = 10) via automatic differentiation', () => {
    // sin(x) around 0 up to N = 9
    const sinP = parseExpression('sin(x)');
    expect(sinP.ok).toBe(true);
    if (sinP.ok) {
      const jet = computeTaylorJet(sinP.expr, 0, 9);
      expect(jet).not.toBeNull();
      if (jet) {
        expect(jet[0]).toBeCloseTo(0, 12);
        expect(jet[1]).toBeCloseTo(1, 12);
        expect(jet[3]).toBeCloseTo(-1 / 6, 12);
        expect(jet[5]).toBeCloseTo(1 / 120, 12);
        expect(jet[7]).toBeCloseTo(-1 / 5040, 12);
        expect(jet[9]).toBeCloseTo(1 / 362880, 12);
      }
    }

    // 1 / (1 - x) around 0 up to N = 10 => all coefficients exactly 1
    const geom = parseExpression('1 / (1 - x)');
    expect(geom.ok).toBe(true);
    if (geom.ok) {
      const jet = computeTaylorJet(geom.expr, 0, 10);
      expect(jet).not.toBeNull();
      if (jet) {
        for (let k = 0; k <= 10; k++) {
          expect(jet[k]).toBeCloseTo(1, 10);
        }
      }
    }

    // Composite exp(sin(x)) exact Maclaurin coeffs: 1 + x + x^2/2 - x^4/8 - x^5/15 ...
    const comp = parseExpression('exp(sin(x))');
    expect(comp.ok).toBe(true);
    if (comp.ok) {
      const jet = computeTaylorJet(comp.expr, 0, 10);
      expect(jet).not.toBeNull();
      if (jet) {
        expect(jet[0]).toBeCloseTo(1, 12);
        expect(jet[1]).toBeCloseTo(1, 12);
        expect(jet[2]).toBeCloseTo(0.5, 12);
        expect(jet[3]).toBeCloseTo(0, 12);
        expect(jet[4]).toBeCloseTo(-1 / 8, 12);
        expect(jet[5]).toBeCloseTo(-1 / 15, 12);
        expect(evaluateTaylorCoeffs(jet, 0, 0.5)).toBeCloseTo(Math.exp(Math.sin(0.5)), 6);
      }
    }

    // ln(1+x) at x0 = -1 is outside domain -> safely returns null
    const lnP = parseExpression('ln(1 + x)');
    expect(lnP.ok).toBe(true);
    if (lnP.ok) {
      expect(computeTaylorJet(lnP.expr, -1, 5)).toBeNull();
    }
  });

  it('integrates smooth functions accurately with adaptive Simpson quadrature', () => {
    expect(adaptiveSimpson((x) => Math.sin(x), 0, Math.PI)).toBeCloseTo(2, 6);
    expect(adaptiveSimpson((x) => x * x * x, 0, 2)).toBeCloseTo(4, 6);
    expect(adaptiveSimpson((x) => Math.exp(-x * x), 0, 1)).toBeCloseTo(0.7468241, 6);
  });

  it('supports arcsin, arccos, arctan aliases and outputs valid KaTeX macros', () => {
    const p = parseExpression('arcsin(x) + arccos(x) + arctan(x)', { variables: ['x'] });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.expr.evaluate({ x: 0.5 })).toBeCloseTo(Math.PI / 2 + Math.atan(0.5), 10);
    expect(p.expr.latex).toContain('\\arcsin');
    expect(p.expr.latex).toContain('\\arccos');
    expect(p.expr.latex).toContain('\\arctan');
  });

  it('parses paired, adjacent, and nested absolute value bars |...| and rejects malformed bars', () => {
    const p1 = parseExpression('|x - 2|', { variables: ['x'] });
    expect(p1.ok).toBe(true);
    if (p1.ok) {
      expect(p1.expr.evaluate({ x: -1 })).toBe(3);
      expect(p1.expr.latex).toBe('\\left|x - 2\\right|');
    }

    const p2 = parseExpression('|x| + |y|', { variables: ['x', 'y'] });
    expect(p2.ok).toBe(true);
    if (p2.ok) expect(p2.expr.evaluate({ x: -2, y: -3 })).toBe(5);

    const p3 = parseExpression('2|x - 1| + |x||y|', { variables: ['x', 'y'] });
    expect(p3.ok).toBe(true);
    if (p3.ok) expect(p3.expr.evaluate({ x: -2, y: 3 })).toBe(6 + 6);

    const pNested = parseExpression('||x| - 1|', { variables: ['x'] });
    expect(pNested.ok).toBe(true);
    if (pNested.ok) {
      expect(pNested.expr.evaluate({ x: -3 })).toBe(2);
      expect(pNested.expr.evaluate({ x: 0.2 })).toBeCloseTo(0.8, 10);
    }

    const pInner = parseExpression('|1 - |x||', { variables: ['x'] });
    expect(pInner.ok).toBe(true);
    if (pInner.ok) expect(pInner.expr.evaluate({ x: -2.5 })).toBeCloseTo(1.5, 10);

    const pFullWidth = parseInequality('y >= ｜x｜');
    expect(pFullWidth.ok).toBe(true);
    if (pFullWidth.ok) {
      expect(pFullWidth.inequality.test({ x: -2, y: 2.5 })).toBe(true);
      expect(pFullWidth.inequality.test({ x: -2, y: 1.5 })).toBe(false);
    }

    expect(parseExpression('|x').ok).toBe(false);
    expect(parseExpression('||').ok).toBe(false);
    expect(parseExpression('|(x|)').ok).toBe(false);
  });

  it('formats Taylor coefficients as clean rational fractions or adaptive significant figures', () => {
    expect(formatTaylorCoeffMagnitudeLatex(1 / 6)).toBe('\\frac{1}{6}');
    expect(formatTaylorCoeffMagnitudeLatex(1 / 120)).toBe('\\frac{1}{120}');
    expect(formatTaylorCoeffMagnitudeLatex(1 / 5040)).toBe('\\frac{1}{5040}');
    expect(formatTaylorCoeffMagnitudeLatex(1 / 362880)).toBe('\\frac{1}{362880}');

    const sin1 = Math.sin(1);
    const formattedIrrational = formatTaylorCoeffMagnitudeLatex(sin1 / 120);
    expect(formattedIrrational).not.toBe('0.000');
    expect(formattedIrrational).not.toBe('0');
    expect(formattedIrrational).toContain('0.00701');

    const sinP = parseExpression('sin(x)');
    expect(sinP.ok).toBe(true);
    if (sinP.ok) {
      const jet = computeTaylorJet(sinP.expr, 0, 7);
      expect(jet).not.toBeNull();
      if (jet) {
        const latex = formatTaylorJetLatex(jet, 0, 6);
        expect(latex).toContain('\\frac{1}{6}');
        expect(latex).toContain('\\frac{1}{120}');
        expect(latex).toContain('\\frac{1}{5040}');
      }
    }
  });
});
