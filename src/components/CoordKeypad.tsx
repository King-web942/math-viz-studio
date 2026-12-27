import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp, Delete, X } from 'lucide-react';
import type { ScalarPreviewPayload } from '../utils/mathInputOps';

export interface CoordKeypadProps {
  /** 'xy' keeps the dual-field coordinate switcher (default); 'single' targets one scalar numeric input. */
  mode?: 'xy' | 'single';
  /** 'full' shows all scientific keys (default); 'basic' shows only compact digits + arithmetic for integer/percent sliders. */
  variant?: 'full' | 'basic';
  activeField?: 'x' | 'y';
  /** Display labels for the two input targets (default ['x', 'y'], e.g. ['x₀', 'y₀']). */
  fieldLabels?: readonly [string, string];
  /** Label for the right bottom submit button (defaults to '定位添加 ↵' in xy mode, '确认 ↵' in single mode). */
  submitLabel?: string;
  /** Optional custom clear button label in single mode (defaults to '清空'). */
  clearLabel?: string;
  /** Accessible dialog label. */
  ariaLabel?: string;
  /** Additional positioning classes when rendered inline (non-portal). */
  className?: string;
  /** When provided, renders via React Portal into document.body anchored safely within viewport bounds. */
  portalAnchorEl?: HTMLElement | null;
  /** Live scalar evaluation preview displayed in the header bar when mode === 'single'. */
  preview?: ScalarPreviewPayload;
  onSelectField?: (field: 'x' | 'y') => void;
  onInsertToken: (token: string, wrapParens?: boolean) => void;
  onInsertWrap: (leftDelim: string, rightDelim: string) => void;
  onMoveCursor: (delta: -1 | 1) => void;
  onBackspace: () => void;
  onClear: () => void;
  onSubmit: () => void;
  onClose: () => void;
}

function preventFocusLoss(e: React.MouseEvent<HTMLElement>) {
  e.preventDefault();
}

const KEYPAD_WIDTH = 288;
const VIEWPORT_MARGIN = 8;

/**
 * Shared textbook-style floating math keypad (zero programming symbols).
 * - mode='xy': inline dual-coordinate switcher for GeometryToolbar & OdeSlopePhaseLab.
 * - mode='single': unified Portal-floating scalar keypad for SliderControl & NumericMathInput.
 * Root container and every button preventDefault on mousedown so focused inputs never blur.
 */
export function CoordKeypad({
  mode = 'xy',
  variant = 'full',
  activeField = 'x',
  fieldLabels = ['x', 'y'],
  submitLabel,
  clearLabel,
  ariaLabel,
  className = 'absolute bottom-full left-0 z-30 mb-1.5',
  portalAnchorEl = null,
  preview,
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
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [portalPos, setPortalPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: 8,
    left: 8,
    ready: false,
  });

  const activeLabel = activeField === 'x' ? fieldLabels[0] : fieldLabels[1];
  const resolvedSubmitLabel = submitLabel ?? (mode === 'single' ? '确认 ↵' : '定位添加 ↵');
  const resolvedClearLabel =
    clearLabel ?? (mode === 'single' ? '清空' : `清空 ${activeLabel}`);
  const resolvedAriaLabel =
    ariaLabel ?? (mode === 'single' ? '数学数值输入小键盘' : '精确坐标输入小键盘');

  const updatePortalPosition = useCallback(() => {
    if (!portalAnchorEl) return;
    const anchorRect = portalAnchorEl.getBoundingClientRect();
    const panelRect = panelRef.current?.getBoundingClientRect();
    const panelW = panelRect?.width || KEYPAD_WIDTH;
    const panelH = panelRect?.height || (funcsOpen ? 365 : 292);
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const clamp = (val: number, lo: number, hi: number) =>
      Math.max(lo, Math.min(Math.max(lo, hi), val));

    // Candidate 1: Directly below anchor, right-aligned
    const belowTop = anchorRect.bottom + 6;
    const rightAlignedLeft = clamp(
      anchorRect.right - panelW,
      VIEWPORT_MARGIN,
      vw - panelW - VIEWPORT_MARGIN,
    );
    if (belowTop + panelH <= vh - VIEWPORT_MARGIN) {
      setPortalPos({ top: belowTop, left: rightAlignedLeft, ready: true });
      return;
    }

    // Candidate 2: Directly above anchor, right-aligned
    const aboveTop = anchorRect.top - panelH - 6;
    if (aboveTop >= VIEWPORT_MARGIN) {
      setPortalPos({ top: aboveTop, left: rightAlignedLeft, ready: true });
      return;
    }

    // Candidate 3: To the left of the anchor/sidebar into open canvas space
    const leftSideLeft = anchorRect.left - panelW - 10;
    const clampedTop = clamp(
      anchorRect.top - 16,
      VIEWPORT_MARGIN,
      vh - panelH - VIEWPORT_MARGIN,
    );
    if (leftSideLeft >= VIEWPORT_MARGIN) {
      setPortalPos({ top: clampedTop, left: leftSideLeft, ready: true });
      return;
    }

    // Fallback: clamp cleanly inside viewport
    setPortalPos({ top: clampedTop, left: rightAlignedLeft, ready: true });
  }, [portalAnchorEl, funcsOpen]);

  useLayoutEffect(() => {
    if (!portalAnchorEl) return;
    updatePortalPosition();
  }, [portalAnchorEl, updatePortalPosition, funcsOpen, preview?.text]);

  useEffect(() => {
    if (!portalAnchorEl) return;
    const handler = () => updatePortalPosition();
    window.addEventListener('scroll', handler, true);
    window.addEventListener('resize', handler);
    return () => {
      window.removeEventListener('scroll', handler, true);
      window.removeEventListener('resize', handler);
    };
  }, [portalAnchorEl, updatePortalPosition]);

  const isPortal = Boolean(portalAnchorEl) && typeof document !== 'undefined';
  const isBasic = mode === 'single' && variant === 'basic';
  const widthClass = isBasic ? 'w-[244px]' : 'w-[288px]';

  const panelContent = (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={resolvedAriaLabel}
      onMouseDown={preventFocusLoss}
      style={
        isPortal
          ? {
              position: 'fixed',
              top: portalPos.top,
              left: portalPos.left,
              zIndex: 9999,
              visibility: portalPos.ready ? 'visible' : 'hidden',
            }
          : undefined
      }
      className={`${isPortal ? '' : className} ${widthClass} rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 shadow-2xl ring-1 ring-black/5 dark:ring-white/10`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-1.5">
        {mode === 'xy' ? (
          <div className="flex items-center gap-1">
            <span className="text-[10px] font-medium text-[var(--text-muted)]">输入至:</span>
            {(['x', 'y'] as const).map((axis, idx) => (
              <button
                key={axis}
                type="button"
                onMouseDown={preventFocusLoss}
                onClick={() => onSelectField?.(axis)}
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
        ) : (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]">
            <span
              data-testid="scalar-keypad-preview"
              className={`truncate font-mono font-semibold ${
                preview?.status === 'valid'
                  ? preview.outOfRange
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                  : 'text-[var(--text-muted)] font-normal text-[10px]'
              }`}
            >
              {preview?.text ?? '输入数值、根式或 π 表达式'}
            </span>
            {preview?.rangeHint && (
              <span className="text-[10px] text-amber-600/90 dark:text-amber-400/90">
                （{preview.rangeHint}）
              </span>
            )}
          </div>
        )}
        <button
          type="button"
          aria-label="收起小键盘"
          onMouseDown={preventFocusLoss}
          onClick={onClose}
          className="shrink-0 rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {isBasic ? (
        <div className="mb-1 grid grid-cols-3 gap-1">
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
      ) : (
        <>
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
        </>
      )}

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
          {resolvedClearLabel}
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={onSubmit}
          className="rounded-md bg-[var(--accent)] py-1 text-[11px] font-medium text-white hover:opacity-90"
        >
          {resolvedSubmitLabel}
        </button>
      </div>
    </div>
  );

  return isPortal && portalAnchorEl ? createPortal(panelContent, document.body) : panelContent;
}
