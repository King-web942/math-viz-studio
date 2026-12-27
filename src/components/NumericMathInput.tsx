import { useRef, useState } from 'react';
import { Keyboard } from 'lucide-react';
import { CoordKeypad } from './CoordKeypad';
import {
  backspaceMathInput,
  evaluateScalarDraft,
  formatCompactScalar,
  insertMathToken,
  moveMathCaret,
  wrapMathSelection,
} from '../utils/mathInputOps';

export interface NumericMathInputProps {
  value: number;
  onCommit: (nextVal: number) => void;
  min?: number;
  max?: number;
  integerOnly?: boolean;
  maxDecimals?: number;
  unitSuffix?: string;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  /** Compact mode hides the inline keyboard icon when unfocused (great for tight matrix grids). */
  compact?: boolean;
}

/**
 * Unified standalone numeric expression input (always type="text", NEVER type="number").
 * - Displays concise decimal when unfocused while parent holds full double precision.
 * - Auto-selects text on focus so first keypad tap replaces old value cleanly.
 * - Shares the single Portal-floating CoordKeypad (mode="single") with zero multi-cell race.
 */
export function NumericMathInput({
  value,
  onCommit,
  min,
  max,
  integerOnly = false,
  maxDecimals = 3,
  unitSuffix,
  ariaLabel,
  placeholder,
  className = '',
  inputClassName = '',
  compact = false,
}: NumericMathInputProps) {
  const [anchorEl, setAnchorEl] = useState<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cancelledRef = useRef(false);
  const [focused, setFocused] = useState(false);
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [draft, setDraft] = useState(() => formatCompactScalar(value, maxDecimals));

  const evalRes = evaluateScalarDraft(draft, {
    min,
    max,
    integerOnly,
    unitSuffix,
  });

  const displayValue = focused ? draft : formatCompactScalar(value, maxDecimals);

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

  const handleFocus = () => {
    cancelledRef.current = false;
    const initial = formatCompactScalar(value, maxDecimals);
    setDraft(initial);
    setFocused(true);
    setKeypadOpen(true);
    window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el && document.activeElement === el) {
        el.select();
      }
    });
  };

  const commitValue = (sourceDraft: string) => {
    const res = evaluateScalarDraft(sourceDraft, {
      min,
      max,
      integerOnly,
      unitSuffix,
    });
    if (res.status === 'valid') {
      onCommit(res.committedValue);
    }
  };

  const handleBlur = () => {
    setFocused(false);
    setKeypadOpen(false);
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    commitValue(draft);
  };

  const handleSubmit = () => {
    cancelledRef.current = false;
    commitValue(draft);
    inputRef.current?.blur();
  };

  const handleCancel = () => {
    cancelledRef.current = true;
    setDraft(formatCompactScalar(value, maxDecimals));
    setFocused(false);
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
    const nextCaret = moveMathCaret(draft, s, e, delta);
    restoreCaret(nextCaret);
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

  const showIcon = !compact || focused;

  return (
    <div ref={setAnchorEl} className={`relative flex items-center ${className}`}>
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={displayValue}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            handleSubmit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            handleCancel();
          }
        }}
        className={
          inputClassName ||
          `w-full rounded-lg border bg-[var(--bg-surface)] px-2 py-1 font-mono text-xs text-[var(--text-primary)] tabular-nums transition focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20 ${
            focused ? 'border-[var(--accent)]' : 'border-[var(--border-subtle)]'
          } ${showIcon ? 'pr-6' : ''}`
        }
      />
      {showIcon && (
        <button
          type="button"
          tabIndex={-1}
          aria-label={keypadOpen ? '收起数学小键盘' : '打开数学小键盘'}
          title="切换数学小键盘"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (!focused) {
              inputRef.current?.focus();
              setKeypadOpen(true);
            } else {
              setKeypadOpen((prev) => !prev);
            }
          }}
          className={`absolute right-1 top-1/2 -translate-y-1/2 rounded p-0.5 transition ${
            keypadOpen && focused
              ? 'text-[var(--accent)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Keyboard className="h-3 w-3" />
        </button>
      )}
      {focused && keypadOpen && anchorEl && (
        <CoordKeypad
          mode="single"
          portalAnchorEl={anchorEl}
          preview={evalRes.preview}
          onInsertToken={handleInsertToken}
          onInsertWrap={handleInsertWrap}
          onMoveCursor={handleMoveCursor}
          onBackspace={handleBackspace}
          onClear={handleClear}
          onSubmit={handleSubmit}
          onClose={() => setKeypadOpen(false)}
        />
      )}
    </div>
  );
}
