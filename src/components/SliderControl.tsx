import { useRef, useState, type ReactNode } from 'react';
import { containsPiToken, snapToPiStep } from '../math/angleFormat';
import { parseMathScalarExpression } from '../math/exactSymbolic';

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
  ariaLabel: string;
  onCommit: (clampedValue: number) => void;
  /** Optional handler invoked when input contains π/pi on a degree-stored slider (receives radians). */
  onCommitPiRad?: (radValue: number) => void;
  className?: string;
}

/**
 * Compact click-to-edit numeric pill.
 * - Keeps identical visual footprint when unfocused (inline-grid sizing).
 * - Auto-selects full text on focus so users can immediately type a replacement number.
 * - Supports plain numbers and safe π expressions (e.g., pi, pi/2, 3*pi/2, -pi/4).
 * - Maintains isolated local draft during typing; Enter/blur clamps to [min, max]; Escape reverts.
 */
export function EditableNumericBadge({
  displayText,
  value,
  min,
  max,
  decimals = 2,
  ariaLabel,
  onCommit,
  onCommitPiRad,
  className = '',
}: EditableNumericBadgeProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const cancelledRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const formatForEdit = (v: number): string => {
    if (!Number.isFinite(v)) return '0';
    return decimals === 0 ? String(Math.round(v)) : Number(v.toFixed(decimals)).toString();
  };

  const startEditing = () => {
    cancelledRef.current = false;
    setDraft(formatForEdit(value));
    setEditing(true);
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
      return;
    }
    const trimmed = draft.trim();
    const parsed = parseMathScalarExpression(trimmed);
    setEditing(false);
    if (trimmed === '' || parsed === null || !Number.isFinite(parsed)) {
      return;
    }
    if (onCommitPiRad && containsPiToken(trimmed)) {
      onCommitPiRad(parsed);
      return;
    }
    const clamped = Math.max(min, Math.min(max, parsed));
    onCommit(clamped);
  };

  const cancelDraft = () => {
    cancelledRef.current = true;
    setEditing(false);
    inputRef.current?.blur();
  };

  if (editing) {
    const sizingText = draft.length > displayText.length ? draft : displayText;
    return (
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
  valueExtra,
}: SliderControlProps) {
  const effectiveDecimals = editDecimals ?? inferDecimals(step);
  const labelText = typeof label === 'string' ? label : id;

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
              value={editValue ?? value}
              min={editMin ?? min}
              max={editMax ?? max}
              decimals={effectiveDecimals}
              ariaLabel={`${labelText} 数值`}
              onCommit={(nextVal) => {
                if (onCommitEdit) {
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
