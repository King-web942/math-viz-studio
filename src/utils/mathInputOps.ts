/**
 * Pure TypeScript cursor editing and single-source-of-truth scalar expression
 * evaluation helpers shared by CoordKeypad, SliderControl, and NumericMathInput.
 * Zero eval() / new Function().
 */
import { containsPiToken } from '../math/angleFormat';
import { parseMathScalarExpression } from '../math/exactSymbolic';

export interface CaretEditResult {
  nextValue: string;
  nextCaret: number;
}

export function insertMathToken(
  value: string,
  start: number,
  end: number,
  token: string,
  wrapParens = false,
): CaretEditResult {
  const s = Math.max(0, Math.min(value.length, Math.min(start, end)));
  const e = Math.max(0, Math.min(value.length, Math.max(start, end)));
  const before = value.slice(0, s);
  const selected = value.slice(s, e);
  const after = value.slice(e);

  if (wrapParens) {
    if (selected.length > 0) {
      const inserted = `${token}(${selected})`;
      return {
        nextValue: `${before}${inserted}${after}`,
        nextCaret: s + inserted.length,
      };
    }
    const inserted = `${token}()`;
    return {
      nextValue: `${before}${inserted}${after}`,
      nextCaret: s + token.length + 1,
    };
  }

  return {
    nextValue: `${before}${token}${after}`,
    nextCaret: s + token.length,
  };
}

export function wrapMathSelection(
  value: string,
  start: number,
  end: number,
  leftDelim: string,
  rightDelim: string,
): CaretEditResult {
  const s = Math.max(0, Math.min(value.length, Math.min(start, end)));
  const e = Math.max(0, Math.min(value.length, Math.max(start, end)));
  const before = value.slice(0, s);
  const selected = value.slice(s, e);
  const after = value.slice(e);

  const inserted = `${leftDelim}${selected}${rightDelim}`;
  const nextCaret =
    selected.length > 0 ? s + inserted.length : s + leftDelim.length;

  return {
    nextValue: `${before}${inserted}${after}`,
    nextCaret,
  };
}

export function backspaceMathInput(
  value: string,
  start: number,
  end: number,
): CaretEditResult {
  const s = Math.max(0, Math.min(value.length, Math.min(start, end)));
  const e = Math.max(0, Math.min(value.length, Math.max(start, end)));

  if (s !== e) {
    return {
      nextValue: `${value.slice(0, s)}${value.slice(e)}`,
      nextCaret: s,
    };
  }
  if (s > 0) {
    return {
      nextValue: `${value.slice(0, s - 1)}${value.slice(s)}`,
      nextCaret: s - 1,
    };
  }
  return { nextValue: value, nextCaret: 0 };
}

export function moveMathCaret(
  value: string,
  start: number,
  end: number,
  delta: -1 | 1,
): number {
  const s = Math.max(0, Math.min(value.length, Math.min(start, end)));
  const e = Math.max(0, Math.min(value.length, Math.max(start, end)));
  if (s !== e) {
    return delta < 0 ? s : e;
  }
  return Math.max(0, Math.min(value.length, s + delta));
}

export function formatCompactScalar(v: number, maxDecimals = 3): string {
  if (!Number.isFinite(v)) return '0';
  const normalized = Math.abs(v) < 1e-10 ? 0 : v;
  if (maxDecimals <= 0) return String(Math.round(normalized));
  const fixed = Number(normalized.toFixed(maxDecimals));
  return Object.is(fixed, -0) ? '0' : fixed.toString();
}

export interface ScalarEvalOptions {
  min?: number;
  max?: number;
  integerOnly?: boolean;
  piRadToDeg?: boolean;
  unitSuffix?: string;
  /** Optional custom preview formatter for valid values (e.g., "n = 4 (4×4 网格)"). */
  formatPreview?: (val: number) => string;
}

export interface ScalarPreviewPayload {
  status: 'empty' | 'invalid' | 'valid';
  text: string;
  outOfRange?: boolean;
  rangeHint?: string;
}

export type ScalarEvalResult =
  | { status: 'empty'; preview: ScalarPreviewPayload }
  | { status: 'invalid'; preview: ScalarPreviewPayload }
  | {
      status: 'valid';
      rawValue: number;
      committedValue: number;
      committedRadValue?: number;
      isPiRadCommit: boolean;
      outOfRange: boolean;
      preview: ScalarPreviewPayload;
    };

function formatRangeBound(v: number): string {
  return formatCompactScalar(v, 3);
}

/**
 * Single source of truth for BOTH live keypad preview and final commit.
 * Ensures preview values and committed slider/matrix/bound values never diverge.
 */
export function evaluateScalarDraft(
  draft: string,
  opts: ScalarEvalOptions = {},
): ScalarEvalResult {
  const trimmed = draft.trim();
  if (trimmed === '') {
    return {
      status: 'empty',
      preview: { status: 'empty', text: '输入数值、根式或 π 表达式' },
    };
  }

  const parsed = parseMathScalarExpression(trimmed);
  if (parsed === null || !Number.isFinite(parsed)) {
    return {
      status: 'invalid',
      preview: { status: 'invalid', text: '等待完整表达式…' },
    };
  }

  const suffix = opts.unitSuffix ?? '';
  const hasMin = opts.min !== undefined && Number.isFinite(opts.min);
  const hasMax = opts.max !== undefined && Number.isFinite(opts.max);

  const clampVal = (val: number): { clamped: number; out: boolean } => {
    let clamped = val;
    let out = false;
    if (hasMin && clamped < (opts.min as number) - 1e-9) {
      clamped = opts.min as number;
      out = true;
    }
    if (hasMax && clamped > (opts.max as number) + 1e-9) {
      clamped = opts.max as number;
      out = true;
    }
    if (opts.integerOnly) {
      clamped = Math.round(clamped);
      if (hasMin && clamped < (opts.min as number)) clamped = Math.ceil(opts.min as number);
      if (hasMax && clamped > (opts.max as number)) clamped = Math.floor(opts.max as number);
    }
    return { clamped, out };
  };

  const rangeStr =
    hasMin && hasMax
      ? `[${formatRangeBound(opts.min as number)}, ${formatRangeBound(opts.max as number)}]${suffix}`
      : hasMin
        ? `≥ ${formatRangeBound(opts.min as number)}${suffix}`
        : hasMax
          ? `≤ ${formatRangeBound(opts.max as number)}${suffix}`
          : '';

  if (opts.piRadToDeg && containsPiToken(trimmed)) {
    const rawDeg = (parsed * 180) / Math.PI;
    const { clamped: clampedDeg, out } = clampVal(rawDeg);
    const clampedRad = (clampedDeg * Math.PI) / 180;
    const previewText = opts.formatPreview
      ? opts.formatPreview(out ? clampedDeg : rawDeg)
      : `= ${formatCompactScalar(rawDeg, 2)}${suffix || '°'}`;
    return {
      status: 'valid',
      rawValue: rawDeg,
      committedValue: clampedDeg,
      committedRadValue: clampedRad,
      isPiRadCommit: true,
      outOfRange: out,
      preview: {
        status: 'valid',
        text: previewText,
        outOfRange: out,
        rangeHint: out && rangeStr ? `确认后限至 ${rangeStr}` : undefined,
      },
    };
  }

  const { clamped, out } = clampVal(parsed);
  const roundedForPreview =
    opts.integerOnly && !out ? Math.round(parsed) : parsed;
  const previewText = opts.formatPreview
    ? opts.formatPreview(opts.integerOnly ? Math.round(clamped) : roundedForPreview)
    : `= ${formatCompactScalar(roundedForPreview, opts.integerOnly ? 0 : 4)}${suffix}`;

  return {
    status: 'valid',
    rawValue: parsed,
    committedValue: clamped,
    isPiRadCommit: false,
    outOfRange: out,
    preview: {
      status: 'valid',
      text: previewText,
      outOfRange: out,
      rangeHint: out && rangeStr ? `确认后限至 ${rangeStr}` : undefined,
    },
  };
}
