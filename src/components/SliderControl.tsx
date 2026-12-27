import { useRef, useState, type ReactNode } from 'react';
import { Keyboard } from 'lucide-react';
import { snapToPiStep } from '../math/angleFormat';
import {
  backspaceMathInput,
  evaluateScalarDraft,
  insertMathToken,
  moveMathCaret,
  wrapMathSelection,
} from '../utils/mathInputOps';
import { CoordKeypad } from './CoordKeypad';

function inferDecimals(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 2;
  if (Number.isInteger(step) && step >= 1) return 0;
  const str = step.toString();
  if (str.includes('e-')) {
    return Math.min(6, Number(str.split('e-')[1]) || 2);
  }
  const dot = str.indexOf('.');
  return dot >= 0 ? Math.min(6, str.length - dot - 1) : 2;
}

export interface EditableNumericBadgeProps {
  /** Formatted display text shown while NOT focused (e.g., "60.0°", "0.50", "0 (极限)"). */
  displayText: string;
  /** Numeric value placed into the editable input when focused. */
  value: number;
  min: number;
  max: number;
  decimals?: number;
  integerOnly?: boolean;
  unitSuffix?: string;
  /** Keypad density preset: 'full' (scientific), 'basic' (compact digits + arithmetic), 'none' (keyboard only). */
  keypadMode?: 'full' | 'basic' | 'none';
  /** Optional custom preview formatter for valid expressions in the keypad header. */
  formatPreview?: (val: number) => string;
  /** Invoked as soon as editing starts (useful to auto-pause running animations). */
  onEditStart?: () => void;
  ariaLabel: string;
  onCommit: (clampedValue: number) => void;
  /** Optional handler invoked when input contains π/pi on a degree-stored slider (receives radians). */
  onCommitPiRad?: (radValue: number) => void;
  className?: string;
}

/**
 * Compact click-to-edit numeric pill with Portal-floating scalar math keypad.
 * - Keeps identical visual footprint when unfocused (inline-grid sizing).
 * - Auto-selects full text on focus so first keypad tap replaces old value cleanly.
 * - Live preview and commit share evaluateScalarDraft (single source of truth).
 * - Maintains isolated local draft during typing; Enter/确认/blur commits; Escape reverts.
 */
export function EditableNumericBadge({
  displayText,
  value,
  min,
  max,
  decimals = 2,
  integerOnly = false,
  unitSuffix,
  keypadMode,
  formatPreview,
  onEditStart,
  ariaLabel,
  onCommit,
  onCommitPiRad,
  className = '',
}: EditableNumericBadgeProps) {
  const [editing, setEditing] = useState(false);
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const cancelledRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [anchorEl, setAnchorEl] = useState<HTMLSpanElement | null>(null);

  const resolvedKeypadMode: 'full' | 'basic' | 'none' =
    keypadMode ?? (integerOnly || unitSuffix === '%' ? 'basic' : 'full');

  const formatForEdit = (v: number): string => {
    if (!Number.isFinite(v)) return '0';
    return decimals === 0 ? String(Math.round(v)) : Number(v.toFixed(decimals)).toString();
  };

  const evalOpts = {
    min,
    max,
    integerOnly,
    piRadToDeg: Boolean(onCommitPiRad) || unitSuffix === '°',
    unitSuffix,
    formatPreview,
  };
  const evalRes = evaluateScalarDraft(draft, evalOpts);

  const restoreCaret = (caret: number) => {
    window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  const getSelection = (): [number, number] => {
    const el = inputRef.current;
    if (!el) return [draft.length, draft.length];
    return [el.selectionStart ?? draft.length, el.selectionEnd ?? draft.length];
  };

  const startEditing = () => {
    onEditStart?.();
    cancelledRef.current = false;
    setDraft(formatForEdit(value));
    setEditing(true);
    setKeypadOpen(resolvedKeypadMode !== 'none');
    window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.select();
    });
  };

  const commitDraft = () => {
    if (cancelledRef.current) {
      cancelledRef.current = false;
      setEditing(false);
      setKeypadOpen(false);
      return;
    }
    const res = evaluateScalarDraft(draft, evalOpts);
    setEditing(false);
    setKeypadOpen(false);
    if (res.status !== 'valid') {
      return;
    }
    if (res.isPiRadCommit && onCommitPiRad && res.committedRadValue !== undefined) {
      onCommitPiRad(res.committedRadValue);
      return;
    }
    onCommit(res.committedValue);
  };

  const cancelDraft = () => {
    cancelledRef.current = true;
    setEditing(false);
    setKeypadOpen(false);
    inputRef.current?.blur();
  };

  const handleInsertToken = (token: string, wrapParens = false) => {
    const [s, e] = getSelection();
    const res = insertMathToken(draft, s, e, token, wrapParens);
    setDraft(res.nextValue);
    restoreCaret(res.nextCaret);
  };

  const handleInsertWrap = (leftDelim: string, rightDelim: string) => {
    const [s, e] = getSelection();
    const res = wrapMathSelection(draft, s, e, leftDelim, rightDelim);
    setDraft(res.nextValue);
    restoreCaret(res.nextCaret);
  };

  const handleMoveCursor = (delta: -1 | 1) => {
    const [s, e] = getSelection();
    restoreCaret(moveMathCaret(draft, s, e, delta));
  };

  const handleBackspace = () => {
    const [s, e] = getSelection();
    const res = backspaceMathInput(draft, s, e);
    setDraft(res.nextValue);
    restoreCaret(res.nextCaret);
  };

  const handleClear = () => {
    setDraft('');
    restoreCaret(0);
  };

  if (editing) {
    const sizingText = draft.length > displayText.length ? draft : displayText;
    return (
      <span ref={setAnchorEl} className="inline-flex shrink-0 items-center gap-1">
        <span
          className={`inline-grid min-w-[44px] items-center rounded-md border border-[var(--accent)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-primary)] shadow-sm ring-2 ring-[var(--accent)]/20 ${className}`}
        >
          <span className="invisible col-start-1 row-start-1 whitespace-pre px-0.5 tabular-nums">
            {sizingText || '0'}
          </span>
          <input
            ref={inputRef}
            type="text"
            inputMode="decimal"
            aria-label={ariaLabel}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                commitDraft();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancelDraft();
              }
            }}
            className="col-start-1 row-start-1 w-full bg-transparent text-right font-mono text-[11px] font-semibold text-[var(--text-primary)] tabular-nums focus:outline-none"
          />
        </span>
        {resolvedKeypadMode !== 'none' && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={keypadOpen ? '收起数学小键盘' : '展开数学小键盘'}
            title={keypadOpen ? '收起数学小键盘' : '展开数学小键盘'}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setKeypadOpen((prev) => !prev)}
            className={`inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md border transition ${
              keypadOpen
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Keyboard className="h-3 w-3" />
          </button>
        )}
        {resolvedKeypadMode !== 'none' && keypadOpen && anchorEl && (
          <CoordKeypad
            mode="single"
            variant={resolvedKeypadMode}
            portalAnchorEl={anchorEl}
            preview={evalRes.preview}
            onInsertToken={handleInsertToken}
            onInsertWrap={handleInsertWrap}
            onMoveCursor={handleMoveCursor}
            onBackspace={handleBackspace}
            onClear={handleClear}
            onSubmit={commitDraft}
            onClose={() => setKeypadOpen(false)}
          />
        )}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={startEditing}
      onFocus={startEditing}
      title="点击或按 Tab 键直接输入数值、π 或根式（如 π/2、√3；Enter 确认，Esc 撤销）"
      aria-label={`${ariaLabel}，当前 ${displayText}，点击输入数值`}
      className={`inline-flex shrink-0 cursor-text items-center justify-end whitespace-nowrap rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-primary)] tabular-nums transition hover:border-[var(--accent)]/60 hover:bg-[var(--bg-hover)] ${className}`}
    >
      {displayText}
    </button>
  );
}

interface SliderControlProps {
  id: string;
  label: ReactNode;
  symbol?: ReactNode;
  value: number;
  min: number;
  max: number;
  step: number;
  valueLabel: string;
  accentColor?: string;
  onChange: (value: number) => void;
  minLabel?: string;
  maxLabel?: string;
  /** Enable direct click/keyboard editing on the right value badge (default true). */
  editable?: boolean;
  /** Optional custom numeric representation for editing (e.g. degrees for radian sliders). */
  editValue?: number;
  editMin?: number;
  editMax?: number;
  editDecimals?: number;
  onCommitEdit?: (nextEditValue: number) => void;
  /** Optional handler when user types a π expression (e.g. pi/4) into a degree-stored angle slider. */
  onCommitPiRad?: (radValue: number) => void;
  /** Optional snap increment applied ONLY when dragging the range slider (never blocks direct keyboard input). */
  snapStep?: number;
  /** Keypad density preset ('full' scientific, 'basic' compact numeric, 'none' keyboard only). */
  keypadMode?: 'full' | 'basic' | 'none';
  /** Optional custom preview formatter shown inside the keypad header. */
  formatPreview?: (val: number) => string;
  /** Invoked when numeric editing begins (auto-pauses running animations). */
  onEditStart?: () => void;
  /** Optional compact secondary KaTeX readout (e.g. vertical π fraction radians) aligned beneath the header row. */
  valueExtra?: ReactNode;
}

export function SliderControl({
  id,
  label,
  symbol,
  value,
  min,
  max,
  step,
  valueLabel,
  accentColor,
  onChange,
  minLabel,
  maxLabel,
  editable = true,
  editValue,
  editMin,
  editMax,
  editDecimals,
  onCommitEdit,
  onCommitPiRad,
  snapStep,
  keypadMode,
  formatPreview,
  onEditStart,
  valueExtra,
}: SliderControlProps) {
  const effectiveDecimals = editDecimals ?? inferDecimals(step);
  const labelText = typeof label === 'string' ? label : id;
  const trimmedLabel = valueLabel.trim();
  const isPercentSlider =
    trimmedLabel.endsWith('%') &&
    max <= 1.0001 &&
    min >= 0 &&
    editValue === undefined &&
    !onCommitEdit;
  const isAngleSlider = valueLabel.includes('°') || Boolean(onCommitPiRad);
  const integerOnly =
    isPercentSlider ||
    (Number.isInteger(step) && step === 1 && !isAngleSlider && !onCommitEdit);
  const unitSuffix = isPercentSlider
    ? '%'
    : valueLabel.includes('°')
      ? '°'
      : /\ds$/.test(trimmedLabel)
        ? 's'
        : undefined;

  const resolvedEditValue = isPercentSlider ? Math.round(value * 100) : (editValue ?? value);
  const resolvedEditMin = isPercentSlider ? Math.round(min * 100) : (editMin ?? min);
  const resolvedEditMax = isPercentSlider ? Math.round(max * 100) : (editMax ?? max);
  const resolvedDecimals = isPercentSlider ? 0 : effectiveDecimals;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <label
          htmlFor={id}
          className="flex min-w-0 items-center gap-1.5 whitespace-nowrap font-medium text-[var(--text-secondary)]"
        >
          {accentColor && (
            <span
              className="inline-block h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: accentColor }}
            />
          )}
          <span className="truncate">{label}</span>
          {symbol && (
            <span className="shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
              ({symbol})
            </span>
          )}
        </label>
        <div className="flex shrink-0 items-center gap-1.5">
          {editable ? (
            <EditableNumericBadge
              displayText={valueLabel}
              value={resolvedEditValue}
              min={resolvedEditMin}
              max={resolvedEditMax}
              decimals={resolvedDecimals}
              integerOnly={integerOnly}
              unitSuffix={unitSuffix}
              keypadMode={keypadMode}
              formatPreview={formatPreview}
              onEditStart={onEditStart}
              ariaLabel={`${labelText} 数值`}
              onCommit={(nextVal) => {
                if (isPercentSlider) {
                  onChange(Math.max(min, Math.min(max, nextVal / 100)));
                } else if (onCommitEdit) {
                  onCommitEdit(nextVal);
                } else {
                  onChange(nextVal);
                }
              }}
              onCommitPiRad={onCommitPiRad}
            />
          ) : (
            <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-primary)] tabular-nums">
              {valueLabel}
            </span>
          )}
        </div>
      </div>
      {valueExtra && (
        <div className="flex items-center justify-end text-[11px] leading-tight text-[var(--text-muted)]">
          {valueExtra}
        </div>
      )}
      <input
        id={id}
        type="range"
        className="math-slider"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          const raw = parseFloat(e.target.value);
          onChange(snapStep ? snapToPiStep(raw, snapStep, min, max) : raw);
        }}
      />
      {(minLabel || maxLabel) && (
        <div className="flex justify-between font-mono text-[10px] text-[var(--text-muted)]">
          <span>{minLabel ?? min}</span>
          <span>{maxLabel ?? max}</span>
        </div>
      )}
    </div>
  );
}
