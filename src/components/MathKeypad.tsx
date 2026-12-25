import { useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronRight,
  CornerDownLeft,
  Delete,
  MoveLeft,
  MoveRight,
  RotateCcw,
} from 'lucide-react';

export type KeypadAction =
  | { type: 'insert'; text: string; cursorOffset?: number }
  | { type: 'wrap'; prefix: string; suffix: string }
  | { type: 'left' }
  | { type: 'right' }
  | { type: 'backspace' }
  | { type: 'clear' }
  | { type: 'enter' };

interface MathKeypadProps {
  /** Highlighted independent variables available in the current lab/mode. */
  activeVariables?: readonly string[];
  /** When true, exposes inequality operators (≥ ≤ > <). */
  inequalityMode?: boolean;
  onAction: (action: KeypadAction) => void;
}

interface KeyDef {
  key: string;
  label: ReactNode;
  action: KeypadAction;
  title?: string;
  span?: 1 | 2;
  accent?: boolean;
}

// Strict 4-column standard calculator grid (zero empty cells):
// Row 1: 7 8 9 ÷
// Row 2: 4 5 6 ×
// Row 3: 1 2 3 -
// Row 4: [ 0 (2 cols) ] . +
const CALCULATOR_KEYS: readonly KeyDef[] = [
  { key: '7', label: '7', action: { type: 'insert', text: '7' } },
  { key: '8', label: '8', action: { type: 'insert', text: '8' } },
  { key: '9', label: '9', action: { type: 'insert', text: '9' } },
  { key: 'div', label: '÷', action: { type: 'insert', text: '÷' }, accent: true, title: '除号' },
  { key: '4', label: '4', action: { type: 'insert', text: '4' } },
  { key: '5', label: '5', action: { type: 'insert', text: '5' } },
  { key: '6', label: '6', action: { type: 'insert', text: '6' } },
  { key: 'mul', label: '×', action: { type: 'insert', text: '×' }, accent: true, title: '乘号' },
  { key: '1', label: '1', action: { type: 'insert', text: '1' } },
  { key: '2', label: '2', action: { type: 'insert', text: '2' } },
  { key: '3', label: '3', action: { type: 'insert', text: '3' } },
  { key: 'sub', label: '−', action: { type: 'insert', text: '-' }, accent: true, title: '减号/负号' },
  { key: '0', label: '0', action: { type: 'insert', text: '0' }, span: 2 },
  { key: 'dot', label: '.', action: { type: 'insert', text: '.' }, title: '小数点' },
  { key: 'add', label: '+', action: { type: 'insert', text: '+' }, accent: true, title: '加号' },
];

const VAR_ITEMS: ReadonlyArray<{
  key: string;
  label: ReactNode;
  action: KeypadAction;
  varName?: string;
  title?: string;
}> = [
  { key: 'paren', label: '( )', action: { type: 'wrap', prefix: '(', suffix: ')' }, title: '插入圆括号' },
  { key: 'x', label: 'x', action: { type: 'insert', text: 'x' }, varName: 'x' },
  { key: 'y', label: 'y', action: { type: 'insert', text: 'y' }, varName: 'y' },
  { key: 't', label: 't', action: { type: 'insert', text: 't' }, varName: 't' },
  { key: 'theta', label: 'θ', action: { type: 'insert', text: 'θ' }, varName: 'theta' },
  { key: 'pi', label: 'π', action: { type: 'insert', text: 'π' }, title: '圆周率 π' },
  { key: 'e', label: 'e', action: { type: 'insert', text: 'e' }, title: '自然常数 e' },
  { key: 'a', label: 'a', action: { type: 'insert', text: 'a' }, title: '参数 a' },
  { key: 'b', label: 'b', action: { type: 'insert', text: 'b' }, title: '参数 b' },
  { key: 'k', label: 'k', action: { type: 'insert', text: 'k' }, title: '参数 k' },
];

const COMMON_FUNC_KEYS: ReadonlyArray<KeyDef> = [
  { key: 'sin', label: 'sin', action: { type: 'wrap', prefix: 'sin(', suffix: ')' }, title: '正弦函数' },
  { key: 'cos', label: 'cos', action: { type: 'wrap', prefix: 'cos(', suffix: ')' }, title: '余弦函数' },
  { key: 'tan', label: 'tan', action: { type: 'wrap', prefix: 'tan(', suffix: ')' }, title: '正切函数' },
  { key: 'ln', label: 'ln', action: { type: 'wrap', prefix: 'ln(', suffix: ')' }, title: '自然对数（底为 e）' },
  {
    key: 'log10',
    label: (
      <span>
        log<sub className="text-[9px]">10</sub>
      </span>
    ),
    action: { type: 'wrap', prefix: 'log(', suffix: ')' },
    title: '常用对数（底为 10）',
  },
  {
    key: 'ex',
    label: (
      <span className="italic">
        e<sup className="text-[9px] not-italic">x</sup>
      </span>
    ),
    action: { type: 'wrap', prefix: 'e^(', suffix: ')' },
    title: '指数函数 e^()（亦兼容 exp()）',
  },
  { key: 'sqrt', label: '√', action: { type: 'wrap', prefix: '√(', suffix: ')' }, title: '平方根' },
  { key: 'abs', label: '|x|', action: { type: 'wrap', prefix: '|', suffix: '|' }, title: '绝对值 |...|' },
  {
    key: 'sq',
    label: (
      <span>
        x<sup className="text-[9px]">2</sup>
      </span>
    ),
    action: { type: 'insert', text: '²' },
    title: '平方',
  },
  {
    key: 'pow',
    label: (
      <span>
        x<sup className="text-[9px] italic">n</sup>
      </span>
    ),
    action: { type: 'wrap', prefix: '^(', suffix: ')' },
    title: '任意次幂',
  },
];

const ADVANCED_FUNC_KEYS: ReadonlyArray<{
  key: string;
  symbol: string;
  hint: string;
  action: KeypadAction;
}> = [
  { key: 'arcsin', symbol: 'arcsin', hint: '反正弦', action: { type: 'wrap', prefix: 'arcsin(', suffix: ')' } },
  { key: 'arccos', symbol: 'arccos', hint: '反余弦', action: { type: 'wrap', prefix: 'arccos(', suffix: ')' } },
  { key: 'arctan', symbol: 'arctan', hint: '反正切', action: { type: 'wrap', prefix: 'arctan(', suffix: ')' } },
  { key: 'floor', symbol: '⌊x⌋', hint: '下取整', action: { type: 'wrap', prefix: 'floor(', suffix: ')' } },
  { key: 'ceil', symbol: '⌈x⌉', hint: '上取整', action: { type: 'wrap', prefix: 'ceil(', suffix: ')' } },
  { key: 'sinh', symbol: 'sinh', hint: '双曲正弦', action: { type: 'wrap', prefix: 'sinh(', suffix: ')' } },
  { key: 'cosh', symbol: 'cosh', hint: '双曲余弦', action: { type: 'wrap', prefix: 'cosh(', suffix: ')' } },
];

const INEQUALITY_KEYS = ['≥', '≤', '>', '<'] as const;

function preventFocusLoss(e: React.MouseEvent<HTMLButtonElement>) {
  e.preventDefault();
}

export function MathKeypad({
  activeVariables = ['x'],
  inequalityMode = false,
  onAction,
}: MathKeypadProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const activeSet = new Set(activeVariables.map((v) => v.toLowerCase()));

  const btnShape =
    'flex h-8 items-center justify-center rounded-lg border px-1.5 text-xs font-medium transition active:scale-95';
  const btnDefault = `${btnShape} border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)]/50 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]`;
  const btnAccent = `${btnShape} border-[var(--border-subtle)] bg-[var(--accent-soft)]/75 font-bold text-[var(--accent-text)] hover:border-[var(--accent)]/60 hover:bg-[var(--accent-soft)]`;
  const btnDanger = `${btnShape} border-[var(--border-subtle)] bg-[var(--bg-surface)] text-rose-600 hover:border-rose-500/40 hover:bg-rose-500/10 dark:text-rose-400`;
  const btnConfirm = `${btnShape} gap-1 border-[var(--accent)] bg-[var(--accent)] text-[11px] font-semibold text-white hover:opacity-90`;
  const btnIneq = `${btnShape} border-amber-500/40 bg-amber-500/10 font-mono text-xs font-bold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300`;

  return (
    <div
      className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 shadow-inner"
      role="group"
      aria-label="可视化数学虚拟键盘"
    >
      {/* 1. Standard 4-column Calculator Digits & Basic Operators */}
      <div>
        <div className="mb-1 text-[10px] font-medium text-[var(--text-muted)]">
          数字与基础运算
        </div>
        <div className="grid grid-cols-4 gap-1">
          {CALCULATOR_KEYS.map((item) => (
            <button
              key={item.key}
              type="button"
              onMouseDown={preventFocusLoss}
              onClick={() => onAction(item.action)}
              title={item.title}
              className={`${item.accent ? btnAccent : btnDefault} font-mono ${item.span === 2 ? 'col-span-2' : ''}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* 2. Brackets, Variables & Constants (dim unused independent variables) */}
      <div>
        <div className="mb-1 text-[10px] font-medium text-[var(--text-muted)]">
          括号、变量与常数
        </div>
        <div className="grid grid-cols-5 gap-1">
          {VAR_ITEMS.map((item) => {
            const isVarKey = Boolean(item.varName);
            const isActiveVar = item.varName ? activeSet.has(item.varName) : false;
            const isUnusedVar = isVarKey && !isActiveVar;
            return (
              <button
                key={item.key}
                type="button"
                onMouseDown={preventFocusLoss}
                onClick={() => onAction(item.action)}
                title={
                  isVarKey
                    ? isActiveVar
                      ? `当前自变量 ${item.varName === 'theta' ? 'θ' : item.varName}`
                      : `当前模式未启用变量 ${item.varName === 'theta' ? 'θ' : item.varName}`
                    : item.title
                }
                className={`${isActiveVar ? btnAccent : btnDefault} font-mono ${
                  isUnusedVar ? 'opacity-35 hover:opacity-80' : ''
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. High-Frequency Textbook Functions & Optional Inequalities */}
      <div>
        <div className="mb-1 flex items-center justify-between text-[10px] font-medium text-[var(--text-muted)]">
          <span>常用函数与幂根{inequalityMode ? ' · 不等号' : ''}</span>
          <span>点击自动定位光标</span>
        </div>
        <div className="grid grid-cols-5 gap-1">
          {COMMON_FUNC_KEYS.map((item) => (
            <button
              key={item.key}
              type="button"
              onMouseDown={preventFocusLoss}
              onClick={() => onAction(item.action)}
              title={item.title}
              className={`${btnDefault} font-mono text-[11px]`}
            >
              {item.label}
            </button>
          ))}
        </div>
        {inequalityMode && (
          <div className="mt-1 grid grid-cols-4 gap-1">
            {INEQUALITY_KEYS.map((op) => (
              <button
                key={op}
                type="button"
                onMouseDown={preventFocusLoss}
                onClick={() => onAction({ type: 'insert', text: ` ${op} ` })}
                className={btnIneq}
              >
                {op}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 4. Cursor & Editing Controls */}
      <div className="grid grid-cols-[1fr_1fr_1fr_1fr_1.6fr] gap-1 border-t border-[var(--border-subtle)] pt-1.5">
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => onAction({ type: 'left' })}
          title="光标左移"
          aria-label="光标左移"
          className={btnDefault}
        >
          <MoveLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => onAction({ type: 'right' })}
          title="光标右移"
          aria-label="光标右移"
          className={btnDefault}
        >
          <MoveRight className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => onAction({ type: 'backspace' })}
          title="退格删除"
          aria-label="退格删除"
          className={btnDefault}
        >
          <Delete className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => onAction({ type: 'clear' })}
          title="清空"
          aria-label="清空"
          className={btnDanger}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span className="ml-0.5 text-[10px]">C</span>
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => onAction({ type: 'enter' })}
          title="确认并收起键盘"
          aria-label="确认 / 收起"
          className={btnConfirm}
        >
          <CornerDownLeft className="h-3 w-3 shrink-0" />
          <span className="whitespace-nowrap">确认 / 收起</span>
        </button>
      </div>

      {/* 5. Collapsible Advanced Functions Drawer (collapsed by default) */}
      <div className="border-t border-[var(--border-subtle)] pt-1.5">
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => setAdvancedOpen((prev) => !prev)}
          aria-expanded={advancedOpen}
          className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <span>更多进阶函数</span>
          {advancedOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          )}
        </button>

        {advancedOpen && (
          <div className="mt-1.5 grid grid-cols-2 gap-1">
            {ADVANCED_FUNC_KEYS.map((item) => (
              <button
                key={item.key}
                type="button"
                onMouseDown={preventFocusLoss}
                onClick={() => onAction(item.action)}
                className={`${btnDefault} justify-between px-2 font-mono text-[11px]`}
              >
                <span className="font-semibold">{item.symbol}</span>
                <span className="font-sans text-[10px] text-[var(--text-muted)]">
                  {item.hint}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
