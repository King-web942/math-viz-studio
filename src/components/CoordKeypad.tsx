import { useState } from 'react';
import { ChevronDown, ChevronUp, Delete, X } from 'lucide-react';

export interface CoordKeypadProps {
  activeField: 'x' | 'y';
  /** Display labels for the two input targets (default ['x', 'y'], e.g. ['x₀', 'y₀']). */
  fieldLabels?: readonly [string, string];
  /** Label for the right bottom submit button (default '定位添加 ↵'). */
  submitLabel?: string;
  /** Accessible dialog label. */
  ariaLabel?: string;
  /** Additional positioning classes (default floats directly above the parent bar). */
  className?: string;
  onSelectField: (field: 'x' | 'y') => void;
  onInsertToken: (token: string, wrapParens?: boolean) => void;
  onInsertWrap: (leftDelim: string, rightDelim: string) => void;
  onMoveCursor: (delta: -1 | 1) => void;
  onBackspace: () => void;
  onClear: () => void;
  onSubmit: () => void;
  onClose: () => void;
}

function preventFocusLoss(e: React.MouseEvent<HTMLButtonElement>) {
  e.preventDefault();
}

/**
 * Shared textbook-style floating coordinate keypad (zero programming symbols).
 * Keeps focused x/y inputs active on click via onMouseDown preventDefault.
 */
export function CoordKeypad({
  activeField,
  fieldLabels = ['x', 'y'],
  submitLabel = '定位添加 ↵',
  ariaLabel = '精确坐标输入小键盘',
  className = 'absolute bottom-full left-0 z-30 mb-1.5',
  onSelectField,
  onInsertToken,
  onInsertWrap,
  onMoveCursor,
  onBackspace,
  onClear,
  onSubmit,
  onClose,
}: CoordKeypadProps) {
  const [funcsOpen, setFuncsOpen] = useState(false);
  const activeLabel = activeField === 'x' ? fieldLabels[0] : fieldLabels[1];

  return (
    <div
      role="dialog"
      aria-label={ariaLabel}
      className={`${className} w-[288px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 shadow-xl`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-1">
        <div className="flex items-center gap-1">
          <span className="text-[10px] font-medium text-[var(--text-muted)]">输入至:</span>
          {(['x', 'y'] as const).map((axis, idx) => (
            <button
              key={axis}
              type="button"
              onMouseDown={preventFocusLoss}
              onClick={() => onSelectField(axis)}
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition ${
                activeField === axis
                  ? 'bg-[var(--accent)] text-white'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {fieldLabels[idx]}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label="收起小键盘"
          onMouseDown={preventFocusLoss}
          onClick={onClose}
          className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Row 1: exact constants & radicals */}
      <div className="mb-1 grid grid-cols-6 gap-1">
        {[
          { label: '√2', insert: '√2', wrap: false },
          { label: '√3', insert: '√3', wrap: false },
          { label: '√5', insert: '√5', wrap: false },
          { label: '√', insert: '√', wrap: true },
          { label: 'π', insert: 'π', wrap: false },
          { label: 'e', insert: 'e', wrap: false },
        ].map((k) => (
          <button
            key={k.label}
            type="button"
            onMouseDown={preventFocusLoss}
            onClick={() => onInsertToken(k.insert, k.wrap)}
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--accent-soft)] py-1 font-mono text-[11px] font-semibold text-[var(--accent-text)] transition hover:brightness-95"
          >
            {k.label}
          </button>
        ))}
      </div>

      {/* Row 2: parens, power & cursor navigation */}
      <div className="mb-1 grid grid-cols-6 gap-1">
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => onInsertToken('(')}
          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 font-mono text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          (
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => onInsertToken(')')}
          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 font-mono text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          )
        </button>
        <button
          type="button"
          aria-label="乘方"
          onMouseDown={preventFocusLoss}
          onClick={() => onInsertToken('^')}
          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-hover)] py-1 font-mono text-[11px] font-semibold text-[var(--accent-text)] hover:brightness-95"
        >
          x<sup>n</sup>
        </button>
        <button
          type="button"
          aria-label="光标左移"
          onMouseDown={preventFocusLoss}
          onClick={() => onMoveCursor(-1)}
          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 font-mono text-[11px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
        >
          ←
        </button>
        <button
          type="button"
          aria-label="光标右移"
          onMouseDown={preventFocusLoss}
          onClick={() => onMoveCursor(1)}
          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 font-mono text-[11px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
        >
          →
        </button>
        <button
          type="button"
          aria-label="退格"
          onMouseDown={preventFocusLoss}
          onClick={onBackspace}
          className="flex items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 text-[var(--text-secondary)] hover:bg-rose-500/10 hover:text-rose-600"
        >
          <Delete className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Collapsible textbook elementary functions drawer (default collapsed) */}
      <div className="mb-1.5">
        <button
          type="button"
          aria-expanded={funcsOpen}
          onMouseDown={preventFocusLoss}
          onClick={() => setFuncsOpen((prev) => !prev)}
          className="flex w-full items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
        >
          <span>常用函数（三角 · 对数 · 绝对值）</span>
          {funcsOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
        {funcsOpen && (
          <div className="mt-1 space-y-1">
            <div className="grid grid-cols-6 gap-1">
              {(
                [
                  { key: 'sin', label: 'sin', token: 'sin' },
                  { key: 'cos', label: 'cos', token: 'cos' },
                  { key: 'tan', label: 'tan', token: 'tan' },
                  { key: 'ln', label: 'ln', token: 'ln' },
                  {
                    key: 'log',
                    label: (
                      <>
                        log<sub>10</sub>
                      </>
                    ),
                    token: 'log',
                  },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onMouseDown={preventFocusLoss}
                  onClick={() => onInsertToken(item.token, true)}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--accent-soft)] py-1 text-[10px] font-semibold text-[var(--accent-text)] transition hover:brightness-95"
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                onMouseDown={preventFocusLoss}
                onClick={() => onInsertWrap('|', '|')}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--accent-soft)] py-1 text-[10px] font-semibold text-[var(--accent-text)] transition hover:brightness-95"
              >
                |x|
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(['arcsin', 'arccos', 'arctan'] as const).map((fnName) => (
                <button
                  key={fnName}
                  type="button"
                  onMouseDown={preventFocusLoss}
                  onClick={() => onInsertToken(fnName, true)}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 text-[10px] font-semibold text-[var(--accent-text)] transition hover:bg-[var(--accent-soft)]"
                >
                  {fnName}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Standard calculator 4-column numeric & operator grid */}
      <div className="grid grid-cols-4 gap-1">
        {['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-'].map((k) => {
          const isOp = k === '/' || k === '*' || k === '-';
          return (
            <button
              key={k}
              type="button"
              onMouseDown={preventFocusLoss}
              onClick={() => onInsertToken(k)}
              className={`rounded-md border border-[var(--border-subtle)] py-1.5 font-mono text-xs font-semibold transition ${
                isOp
                  ? 'bg-[var(--bg-hover)] text-[var(--accent-text)] hover:brightness-95'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {k === '*' ? '×' : k === '/' ? '÷' : k}
            </button>
          );
        })}
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => onInsertToken('0')}
          className="col-span-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1.5 font-mono text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
        >
          0
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => onInsertToken('.')}
          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1.5 font-mono text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
        >
          .
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => onInsertToken('+')}
          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-hover)] py-1.5 font-mono text-xs font-semibold text-[var(--accent-text)] transition hover:brightness-95"
        >
          +
        </button>
      </div>

      <div className="mt-1.5 grid grid-cols-2 gap-1">
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={onClear}
          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-rose-500/10 hover:text-rose-600"
        >
          清空 {activeLabel}
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={onSubmit}
          className="rounded-md bg-[var(--accent)] py-1 text-[11px] font-medium text-white hover:opacity-90"
        >
          {submitLabel}
        </button>
      </div>
    </div>
  );
}
