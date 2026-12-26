/**
 * Pure TypeScript Exact Symbolic Radical & Fraction Simplifier + Scalar Expression Parser.
 * Zero eval() / new Function() — reuses AST parser from ./expression.
 */
import { parseExpression } from './expression';

export const SQRT_CANDIDATES = [2, 3, 5, 6, 7, 10, 11, 13, 14, 15] as const;

export interface ExactResult {
  exact: boolean;
  latex: string;
  isZero: boolean;
  isNegative: boolean;
  isRadical: boolean;
  isFraction: boolean;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

/**
 * Recognizes zero, integers, reduced fractions p/q (q <= 24),
 * pure quadratic radicals (p*sqrt(d))/q (rationalized denominator),
 * and mixed quadratic surds (a + b*sqrt(d))/q within strict tolerance.
 */
export function matchExactNumber(val: number, tol = 2e-5): ExactResult | null {
  if (!Number.isFinite(val)) return null;

  // 1. Zero
  if (Math.abs(val) < 1e-7) {
    return {
      exact: true,
      latex: '0',
      isZero: true,
      isNegative: false,
      isRadical: false,
      isFraction: false,
    };
  }

  // 2. Integer
  const roundedInt = Math.round(val);
  if (Math.abs(val - roundedInt) < 1e-6) {
    return {
      exact: true,
      latex: String(roundedInt),
      isZero: false,
      isNegative: roundedInt < 0,
      isRadical: false,
      isFraction: false,
    };
  }

  // 3. Reduced rational p / q (2 <= q <= 24, |p| <= 240)
  for (let q = 2; q <= 24; q++) {
    const p = Math.round(val * q);
    if (p === 0 || Math.abs(p) > 240) continue;
    if (Math.abs(val - p / q) < tol) {
      const g = gcd(p, q);
      const sn = Math.round(p / g);
      const sd = Math.round(q / g);
      if (sd === 1) {
        return {
          exact: true,
          latex: String(sn),
          isZero: false,
          isNegative: sn < 0,
          isRadical: false,
          isFraction: false,
        };
      }
      const sign = sn < 0 ? '-' : '';
      return {
        exact: true,
        latex: `${sign}\\frac{${Math.abs(sn)}}{${sd}}`,
        isZero: false,
        isNegative: sn < 0,
        isRadical: false,
        isFraction: true,
      };
    }
  }

  // 4. Pure quadratic radical (p * sqrt(d)) / q (rationalized denominator)
  const pureDenoms = [1, 2, 3, 4, 6, 8, 9, 12];
  for (const q of pureDenoms) {
    for (const d of SQRT_CANDIDATES) {
      const sdVal = Math.sqrt(d);
      const p = Math.round((val * q) / sdVal);
      if (p === 0 || Math.abs(p) > 24) continue;
      if (Math.abs(val - (p * sdVal) / q) < tol) {
        const g = gcd(p, q);
        const sn = Math.round(p / g);
        const sd = Math.round(q / g);
        const sign = sn < 0 ? '-' : '';
        const absN = Math.abs(sn);
        const numLatex = absN === 1 ? `\\sqrt{${d}}` : `${absN}\\sqrt{${d}}`;
        const latex = sd === 1 ? `${sign}${numLatex}` : `${sign}\\frac{${numLatex}}{${sd}}`;
        return {
          exact: true,
          latex,
          isZero: false,
          isNegative: sn < 0,
          isRadical: true,
          isFraction: sd > 1,
        };
      }
    }
  }

  // 5. Mixed quadratic surd (a + b * sqrt(d)) / q
  const mixedDenoms = [1, 2, 3, 4, 6];
  for (const q of mixedDenoms) {
    const maxA = q === 1 ? 24 : 16;
    const maxB = q === 1 ? 12 : 8;
    for (const d of SQRT_CANDIDATES) {
      const sdVal = Math.sqrt(d);
      for (let bAbs = 1; bAbs <= maxB; bAbs++) {
        for (const bSign of [1, -1] as const) {
          const b = bAbs * bSign;
          const a = Math.round(val * q - b * sdVal);
          if (a === 0 || Math.abs(a) > maxA) continue;
          if (Math.abs(val - (a + b * sdVal) / q) < tol) {
            const g = gcd(gcd(a, b), q);
            const sa = Math.round(a / g);
            const sb = Math.round(b / g);
            const sq = Math.round(q / g);
            const absB = Math.abs(sb);
            const radPart = absB === 1 ? `\\sqrt{${d}}` : `${absB}\\sqrt{${d}}`;
            let latex: string;
            if (sq === 1) {
              latex = sb > 0 ? `${sa} + ${radPart}` : `${sa} - ${radPart}`;
            } else if (sa < 0 && sb < 0) {
              latex = `-\\frac{${Math.abs(sa)} + ${radPart}}{${sq}}`;
            } else {
              latex = sb > 0
                ? `\\frac{${sa} + ${radPart}}{${sq}}`
                : `\\frac{${sa} - ${radPart}}{${sq}}`;
            }
            return {
              exact: true,
              latex,
              isZero: false,
              isNegative: val < 0,
              isRadical: true,
              isFraction: sq > 1,
            };
          }
        }
      }
    }
  }

  return null;
}

export function formatExactLatex(val: number, fallbackDecimals = 2, tol = 2e-5): string {
  const m = matchExactNumber(val, tol);
  if (m) return m.latex;
  if (!Number.isFinite(val)) return '—';
  return Math.abs(val) < 1e-9 ? '0' : val.toFixed(fallbackDecimals);
}

export function isExactRadicalOrFraction(val: number, tol = 2e-5): boolean {
  const m = matchExactNumber(val, tol);
  return Boolean(m && (m.isRadical || m.isFraction));
}

export function formatExactCoordLatex(x: number, y: number, fallbackDecimals = 2): string {
  const lx = formatExactLatex(x, fallbackDecimals);
  const ly = formatExactLatex(y, fallbackDecimals);
  const hasFrac = lx.includes('\\frac') || ly.includes('\\frac');
  return hasFrac ? `\\left(${lx},\\ ${ly}\\right)` : `(${lx},\\ ${ly})`;
}

function formatAxisDenomTerm(varPowLatex: string, denomSq: number): { hasDenom: boolean; latex: string } {
  if (Math.abs(denomSq - 1) < 1e-5) {
    return { hasDenom: false, latex: varPowLatex };
  }
  const dLatex = formatExactLatex(denomSq, 2);
  if (dLatex === '1') {
    return { hasDenom: false, latex: varPowLatex };
  }
  return { hasDenom: true, latex: `\\frac{${varPowLatex}}{${dLatex}}` };
}

export function formatConicEquationLatex(
  kind: 'ellipse' | 'hyperbola' | 'parabola',
  a: number,
  b: number,
  p: number,
): string {
  if (kind === 'parabola') {
    const twoP = formatExactLatex(2 * p, 2);
    return `y^2 = ${twoP === '1' ? '' : twoP}x`;
  }
  const tx = formatAxisDenomTerm('x^2', a * a).latex;
  const ty = formatAxisDenomTerm('y^2', b * b).latex;
  return kind === 'ellipse' ? `${tx} + ${ty} = 1` : `${tx} - ${ty} = 1`;
}

function formatSignedCoeffVar(coeff: number, varSym: string, isFirst: boolean, fallbackDecimals: number): string | null {
  if (!Number.isFinite(coeff) || Math.abs(coeff) < 1e-7) return null;
  const neg = coeff < 0;
  const absVal = Math.abs(coeff);
  const magLatex = Math.abs(absVal - 1) < 1e-6 ? '' : formatExactLatex(absVal, fallbackDecimals);
  const term = magLatex === '' ? varSym : `${magLatex}${varSym}`;
  if (isFirst) {
    return neg ? `-${term}` : term;
  }
  return neg ? ` - ${term}` : ` + ${term}`;
}

/**
 * Formats linear equation A*x + B*y = rhs cleanly:
 * - Drops zero terms
 * - Pulls negative signs outside fractions (never \frac{-3x}{4})
 * - Omits coefficient 1 and denominator 1.00
 */
export function formatLinearEquationLatex(
  A: number,
  B: number,
  rhs: number,
  fallbackDecimals = 2,
): string {
  const parts: string[] = [];
  const tX = formatSignedCoeffVar(A, 'x', parts.length === 0, fallbackDecimals);
  if (tX) parts.push(tX);
  const tY = formatSignedCoeffVar(B, 'y', parts.length === 0, fallbackDecimals);
  if (tY) parts.push(tY);
  if (parts.length === 0) return `0 = ${formatExactLatex(rhs, fallbackDecimals)}`;
  return `${parts.join('')} = ${formatExactLatex(rhs, fallbackDecimals)}`;
}

/**
 * Pure TS safe scalar constant expression parser (zero eval / new Function).
 * Supports plain decimals, full-width chars, π/pi expressions (pi/2, 3*pi/4),
 * absolute-value bars (|-√3|, |1-4|), inverse trig (arcsin/arccos/arctan),
 * and radicals (sqrt(3), √3, 2*sqrt(2), -3*sqrt(2)/2, -4*sqrt(3)/3, √(5)/2).
 */
export function parseMathScalarExpression(raw: string): number | null {
  const cleaned = raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .replace(/[｜│]/g, '|')
    .replace(/[πΠ]/g, 'pi')
    .replace(/[－—–−]/g, '-')
    .replace(/[＋]/g, '+')
    .replace(/[×·•＊]/g, '*')
    .replace(/[÷／]/g, '/')
    .replace(/√\s*\(/g, 'sqrt(')
    .replace(/√\s*(\d+(?:\.\d+)?)/g, 'sqrt($1)')
    .replace(/√\s*pi/gi, 'sqrt(pi)')
    .replace(/√\s*e\b/g, 'sqrt(e)')
    .trim();

  if (!cleaned) return null;

  const parsed = parseExpression(cleaned, { variables: [] });
  if (!parsed.ok || parsed.expr.params.length > 0) return null;

  const val = parsed.expr.evaluate({});
  return Number.isFinite(val) ? val : null;
}
