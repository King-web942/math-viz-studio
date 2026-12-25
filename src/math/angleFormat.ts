/**
 * Pure TypeScript angle & radian KaTeX formatter.
 * Enforces strict vertical true-fraction LaTeX (\frac{p\pi}{q}) — never slash plain text (π/3).
 */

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

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function buildPiFractionLatex(num: number, denom: number): string {
  if (num === 0) return '0';
  const d = gcd(num, denom);
  const sn = Math.round(num / d);
  const sd = Math.round(denom / d);
  const sign = sn < 0 ? '-' : '';
  const absN = Math.abs(sn);
  if (sd === 1) {
    return absN === 1 ? `${sign}\\pi` : `${sign}${absN}\\pi`;
  }
  return absN === 1 ? `${sign}\\frac{\\pi}{${sd}}` : `${sign}\\frac{${absN}\\pi}{${sd}}`;
}

export interface AngleFormatOptions {
  /** Max reduced denominator for exact \frac{p\pi}{q} output (default 36 covers every multiple of 5°). */
  maxDenom?: number;
  /** Exact equality tolerance in degrees for emitting "=" (default 0.05°). */
  exactDegTolerance?: number;
  /** Decimal precision for fallback rad value (default 2). */
  approxDecimals?: number;
  /** Append approximate decimal rad after exact fraction when true. */
  includeApproxForFraction?: boolean;
}

export interface AnalyzedAngle {
  deg: number;
  rad: number;
  /** True only when within exactDegTolerance (0.05°) of an integer degree with reduced denom <= maxDenom. */
  isExactFraction: boolean;
  fractionLatex: string | null;
  approxRad: string;
}

function formatApproxRad(rad: number, approxDecimals = 2): string {
  if (!Number.isFinite(rad) || Math.abs(rad) < 1e-10) return '0';
  // Keep at least 3 decimal places for tiny non-zero angles (0 < |rad| < 0.1) to avoid rounding to 0.00.
  const decimals = Math.abs(rad) < 0.1 ? Math.max(approxDecimals, 3) : approxDecimals;
  return rad.toFixed(decimals);
}

/**
 * Snaps a coordinate/angle value to the nearest multiple of `step` (default π/12),
 * optionally clamped to [min, max]. Prevents -0 drift when dragging range sliders in π mode.
 */
export function snapToPiStep(
  value: number,
  step = Math.PI / 12,
  min?: number,
  max?: number,
): number {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) return value;
  const snapped = Math.round(value / step) * step;
  const normalized = Math.abs(snapped) < 1e-12 ? 0 : snapped;
  if (min !== undefined && max !== undefined) {
    return Math.max(min, Math.min(max, normalized));
  }
  if (min !== undefined) return Math.max(min, normalized);
  if (max !== undefined) return Math.min(max, normalized);
  return normalized;
}

export function analyzeAngleRad(rad: number, options: AngleFormatOptions = {}): AnalyzedAngle {
  const maxDenom = options.maxDenom ?? 36;
  const exactDegTolerance = options.exactDegTolerance ?? 0.05;
  const approxDecimals = options.approxDecimals ?? 2;

  if (!Number.isFinite(rad)) {
    return { deg: Number.NaN, rad, isExactFraction: false, fractionLatex: null, approxRad: '0' };
  }

  const deg = radToDeg(rad);
  const approxRad = formatApproxRad(rad, approxDecimals);
  const roundedDeg = Math.round(deg);

  if (Math.abs(deg - roundedDeg) <= exactDegTolerance) {
    if (roundedDeg === 0) {
      return { deg: 0, rad: 0, isExactFraction: true, fractionLatex: '0', approxRad: '0' };
    }
    const g = gcd(roundedDeg, 180);
    const denom = 180 / g;
    if (denom <= maxDenom) {
      return {
        deg,
        rad,
        isExactFraction: true,
        fractionLatex: buildPiFractionLatex(roundedDeg / g, denom),
        approxRad,
      };
    }
  }

  return { deg, rad, isExactFraction: false, fractionLatex: null, approxRad };
}

/**
 * Formats an angle in radians as exact vertical \frac{p\pi}{q} when within 0.05° of an integer
 * degree reducing to denominator <= 36; otherwise falls back to approximate decimal radians.
 */
export function formatRadAsPiFractionLatex(rad: number, options: AngleFormatOptions = {}): string {
  const info = analyzeAngleRad(rad, options);
  if (info.isExactFraction && info.fractionLatex !== null) {
    if (options.includeApproxForFraction && info.fractionLatex !== '0') {
      return `${info.fractionLatex}\\ (\\approx ${info.approxRad}\\,\\mathrm{rad})`;
    }
    return info.fractionLatex;
  }
  return `\\approx ${info.approxRad}\\,\\mathrm{rad}`;
}

/**
 * Formats a degree badge string consistently with formatDegAndRadLatex:
 * - Within 0.05° of an integer degree → clean integer with no ".0" (e.g. "30°")
 * - Otherwise → at least 1 decimal place (e.g. "29.8°"), never falsely rounded to "30°".
 */
export function formatDegBadgeLabel(rad: number, preferredDecimals = 0, exactDegTolerance = 0.05): string {
  if (!Number.isFinite(rad)) return '0°';
  const deg = radToDeg(rad);
  const displayDeg = Math.abs(deg) < 1e-9 ? 0 : deg;
  const rounded = Math.round(displayDeg);
  if (Math.abs(displayDeg - rounded) <= exactDegTolerance) {
    return `${rounded === 0 ? 0 : rounded}°`;
  }
  return `${displayDeg.toFixed(Math.max(1, preferredDecimals))}°`;
}

/**
 * Formats a degree + radian pair in KaTeX with strict "=" only when exact (<= 0.05°),
 * preventing fake equalities such as 35.8° = π/5 and self-contradictory "30° ≈ 0.52 rad".
 */
export function formatDegAndRadLatex(
  rad: number,
  options: AngleFormatOptions & { degDecimals?: number } = {},
): string {
  const degDecimals = options.degDecimals ?? 1;
  const tol = options.exactDegTolerance ?? 0.05;
  const info = analyzeAngleRad(rad, options);
  const displayDeg = Math.abs(info.deg) < 1e-9 ? 0 : info.deg;
  const rounded = Math.round(displayDeg);
  const nearInteger = Math.abs(displayDeg - rounded) <= tol;

  if (info.isExactFraction && info.fractionLatex !== null) {
    const degStr = nearInteger ? String(rounded === 0 ? 0 : rounded) : displayDeg.toFixed(degDecimals);
    return `${degStr}^\\circ = ${info.fractionLatex}`;
  }

  // Non-exact fallback: NEVER round a fractional angle (e.g. 29.79°) to an integer (30°)!
  const degStr = nearInteger
    ? String(rounded === 0 ? 0 : rounded)
    : displayDeg.toFixed(Math.max(1, degDecimals));
  return `${degStr}^\\circ \\approx ${info.approxRad}\\,\\mathrm{rad}`;
}

/**
 * Formats user-typed radian bounds (e.g., polar θ in [0, 6.283]) into clean vertical \frac{p\pi}{q}.
 * Recognizes exact values directly and common special multiples (denom <= 12) within 0.005 rad with "≈".
 */
export function formatRadianBoundLatex(rad: number, approxTol = 0.005): string {
  if (!Number.isFinite(rad)) return '0';
  if (Math.abs(rad) < 1e-6) return '0';

  const exact = analyzeAngleRad(rad, { maxDenom: 36, exactDegTolerance: 0.05 });
  if (exact.isExactFraction && exact.fractionLatex !== null) {
    return exact.fractionLatex;
  }

  // Moderate recognition for hand-typed floats like 6.283 ≈ 2π, 3.14 ≈ π, 1.57 ≈ π/2
  const denom = 12;
  const num = Math.round((rad / Math.PI) * denom);
  const target = (num * Math.PI) / denom;
  if (num !== 0 && Math.abs(rad - target) <= approxTol) {
    return `\\approx ${buildPiFractionLatex(num, denom)}`;
  }

  return `${formatApproxRad(rad)}\\,\\mathrm{rad}`;
}

/**
 * Pure TS safe parser for plain numbers and common π expressions (zero eval / new Function).
 * Supports: pi, -pi, +pi, 2pi, -3*pi, 0.5pi, pi/2, 3pi/2, 3*pi/2, -pi/4, (5*pi)/6, full-width π/－/×/÷.
 */
export function parsePiExpression(raw: string): number | null {
  let s = raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .replace(/[πΠ]/g, 'pi')
    .replace(/[－—–−]/g, '-')
    .replace(/[＋]/g, '+')
    .replace(/[×·•＊]/g, '*')
    .replace(/[÷／]/g, '/')
    .replace(/\s+/g, '')
    .toLowerCase();

  if (!s) return null;

  // Strip balanced single outer parens, e.g. "(pi/2)"
  while (s.startsWith('(') && s.endsWith(')')) {
    let depth = 0;
    let wrapsWhole = true;
    for (let i = 0; i < s.length - 1; i++) {
      if (s[i] === '(') depth += 1;
      else if (s[i] === ')') depth -= 1;
      if (depth === 0) {
        wrapsWhole = false;
        break;
      }
    }
    if (wrapsWhole) s = s.slice(1, -1);
    else break;
  }

  // Plain finite decimal / scientific notation
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  // Handle rational form: <numerator> / <denomNumber> where numerator may contain pi
  const slashIdx = s.indexOf('/');
  if (slashIdx !== -1) {
    if (s.indexOf('/', slashIdx + 1) !== -1) return null; // forbid chained slashes
    const numStr = s.slice(0, slashIdx).replace(/^\((.+)\)$/, '$1');
    const denStr = s.slice(slashIdx + 1).replace(/^\((.+)\)$/, '$1');
    const denVal = Number(denStr);
    if (!denStr || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(denStr) || !Number.isFinite(denVal) || Math.abs(denVal) < 1e-12) {
      return null;
    }
    const numVal = parseLinearPiTerm(numStr);
    if (numVal === null) return null;
    const res = numVal / denVal;
    return Number.isFinite(res) ? res : null;
  }

  return parseLinearPiTerm(s);
}

function parseLinearPiTerm(s: string): number | null {
  if (!s.includes('pi')) {
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s)) {
      const n = Number(s);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }

  // Match: [+-]? <coeff>? *? pi  OR  [+-]? pi * <coeff>
  const m1 = s.match(/^([+-]?)(\d+\.?\d*|\.\d+)?\*?pi$/);
  if (m1) {
    const sign = m1[1] === '-' ? -1 : 1;
    const coeff = m1[2] ? Number(m1[2]) : 1;
    return Number.isFinite(coeff) ? sign * coeff * Math.PI : null;
  }

  const m2 = s.match(/^([+-]?)pi\*([+-]?(?:\d+\.?\d*|\.\d+))$/);
  if (m2) {
    const sign = m2[1] === '-' ? -1 : 1;
    const coeff = Number(m2[2]);
    return Number.isFinite(coeff) ? sign * coeff * Math.PI : null;
  }

  return null;
}

/** Returns whether raw user input references π (used to auto-detect radian input on degree sliders). */
export function containsPiToken(raw: string): boolean {
  return /[πΠ]|\bpi\b|\d+pi\b/i.test(raw.replace(/\s+/g, ' '));
}

export interface PiGridStep {
  stepRad: number;
  /** Denominator relative to π (e.g., 2 means π/2, 1 means π, 0.5 means 2π). */
  numPerStep: number;
  denom: number;
}

const PI_STEP_CANDIDATES: ReadonlyArray<{ num: number; denom: number }> = [
  { num: 1, denom: 6 },
  { num: 1, denom: 4 },
  { num: 1, denom: 3 },
  { num: 1, denom: 2 },
  { num: 1, denom: 1 },
  { num: 2, denom: 1 },
  { num: 4, denom: 1 },
  { num: 8, denom: 1 },
];

/**
 * Selects an adaptive π-multiple grid step so ticks stay nicely spaced on screen.
 */
export function computePiGridStep(scaleX: number, targetPx = 76): PiGridStep {
  const safeScale = Math.max(1e-3, scaleX);
  for (const cand of PI_STEP_CANDIDATES) {
    const stepRad = (cand.num / cand.denom) * Math.PI;
    if (stepRad * safeScale >= targetPx) {
      return { stepRad, numPerStep: cand.num, denom: cand.denom };
    }
  }
  const k = Math.max(8, Math.ceil(targetPx / (safeScale * Math.PI)));
  return { stepRad: k * Math.PI, numPerStep: k, denom: 1 };
}

export interface PiTickParts {
  sign: '' | '-';
  numText: string;
  denomText: string | null;
}

/**
 * Breaks a radian tick coordinate into reduced vertical-fraction parts (never slash text).
 * Returns '0' cleanly at the origin (never '0π').
 */
export function formatPiTickParts(value: number, stepDenom = 2, stepNum = 1): PiTickParts {
  const stepRad = (stepNum / stepDenom) * Math.PI;
  const idx = Math.round(value / stepRad);
  if (idx === 0) return { sign: '', numText: '0', denomText: null };

  const rawNum = idx * stepNum;
  const g = gcd(rawNum, stepDenom);
  const sn = Math.round(rawNum / g);
  const sd = Math.round(stepDenom / g);
  const sign: '' | '-' = sn < 0 ? '-' : '';
  const absN = Math.abs(sn);
  const numText = absN === 1 ? 'π' : `${absN}π`;
  return {
    sign,
    numText,
    denomText: sd === 1 ? null : String(sd),
  };
}

/**
 * Legacy helper compatible with formatPiLatex(rad, toleranceRad) used by existing trig tests.
 * Always emits vertical \frac{p\pi}{q} (never slash text).
 */
export function formatPiMultipleLatex(rad: number, toleranceRad = 0.02, denom = 12): string {
  const ratio = rad / Math.PI;
  if (Math.abs(ratio) < toleranceRad / Math.PI) return '0';
  const num = Math.round(ratio * denom);
  if (Math.abs(ratio - num / denom) <= toleranceRad / Math.PI) {
    return buildPiFractionLatex(num, denom);
  }
  return rad.toFixed(2);
}
