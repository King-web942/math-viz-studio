import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Pause, Play, Settings2 } from 'lucide-react';
import { MathFormula } from './MathFormula';
import { MathKeypad, type KeypadAction } from './MathKeypad';
import { EditableNumericBadge } from './SliderControl';
import { NumericMathInput } from './NumericMathInput';

export interface AutoParamConfig {
  value: number;
  min: number;
  max: number;
  step: number;
  playing: boolean;
  dir: 1 | -1;
}

export interface AutoParamsController {
  /** Active parameter names from the latest VALID parse (preserved during transient syntax errors). */
  names: string[];
  /** Current numeric value map for expression evaluation. */
  values: Record<string, number>;
  /** Full per-parameter configuration including min/max/step/playing. */
  configs: Record<string, AutoParamConfig>;
  /** Whether any parameter slider is currently animating. */
  isAnyPlaying: boolean;
  setValue: (name: string, nextValue: number) => void;
  setBounds: (name: string, patch: Partial<Pick<AutoParamConfig, 'min' | 'max' | 'step'>>) => void;
  togglePlay: (name: string) => void;
  importConfigs: (incoming: unknown) => void;
}

const DEFAULT_PARAM_CONFIG: AutoParamConfig = {
  value: 1,
  min: -5,
  max: 5,
  step: 0.1,
  playing: false,
  dir: 1,
};

/**
 * Tracks auto-discovered parameters from parsed expressions.
 * IMPORTANT: When `isValid` is false (e.g. mid-editing syntax error), existing parameter sliders,
 * values, and custom ranges are strictly preserved without resetting or clearing.
 */
export function useAutoParams(
  parsedParams: readonly string[],
  isValid: boolean,
  onInteraction?: () => void,
): AutoParamsController {
  const [visibleNames, setVisibleNames] = useState<string[]>(() => [...parsedParams]);
  const [configs, setConfigs] = useState<Record<string, AutoParamConfig>>(() => {
    const initial: Record<string, AutoParamConfig> = {};
    for (const name of parsedParams) {
      initial[name] = { ...DEFAULT_PARAM_CONFIG };
    }
    return initial;
  });

  const paramKey = parsedParams.join(',');
  useEffect(() => {
    if (!isValid) return;
    const nextNames = paramKey ? paramKey.split(',') : [];
    setVisibleNames(nextNames);
    setConfigs((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const name of nextNames) {
        if (!next[name]) {
          next[name] = { ...DEFAULT_PARAM_CONFIG };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [isValid, paramKey]);

  const isAnyPlaying = useMemo(
    () => visibleNames.some((n) => configs[n]?.playing),
    [visibleNames, configs],
  );

  // Smooth rAF bounce animation for any playing parameter slider
  useEffect(() => {
    if (!isAnyPlaying) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setConfigs((prev) => {
        const next = { ...prev };
        let mutated = false;
        for (const name of visibleNames) {
          const cfg = next[name];
          if (!cfg || !cfg.playing) continue;
          const span = Math.max(0.1, cfg.max - cfg.min);
          const speed = span * 0.22;
          let v = cfg.value + dt * speed * cfg.dir;
          let dir = cfg.dir;
          if (v >= cfg.max) {
            v = cfg.max;
            dir = -1;
          } else if (v <= cfg.min) {
            v = cfg.min;
            dir = 1;
          }
          next[name] = { ...cfg, value: Number(v.toFixed(3)), dir };
          mutated = true;
        }
        return mutated ? next : prev;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isAnyPlaying, visibleNames]);

  const setValue = useCallback(
    (name: string, nextValue: number) => {
      onInteraction?.();
      setConfigs((prev) => {
        const existing = prev[name] ?? { ...DEFAULT_PARAM_CONFIG };
        return {
          ...prev,
          [name]: { ...existing, value: nextValue },
        };
      });
    },
    [onInteraction],
  );

  const setBounds = useCallback(
    (name: string, patch: Partial<Pick<AutoParamConfig, 'min' | 'max' | 'step'>>) => {
      setConfigs((prev) => {
        const existing = prev[name] ?? { ...DEFAULT_PARAM_CONFIG };
        const min = patch.min ?? existing.min;
        const max = patch.max ?? existing.max;
        const step = patch.step !== undefined && patch.step > 0 ? patch.step : existing.step;
        const safeMax = max <= min ? min + 1 : max;
        const value = Math.max(min, Math.min(safeMax, existing.value));
        return {
          ...prev,
          [name]: { ...existing, min, max: safeMax, step, value },
        };
      });
    },
    [],
  );

  const togglePlay = useCallback((name: string) => {
    setConfigs((prev) => {
      const existing = prev[name] ?? { ...DEFAULT_PARAM_CONFIG };
      return {
        ...prev,
        [name]: { ...existing, playing: !existing.playing },
      };
    });
  }, []);

  const importConfigs = useCallback((incoming: unknown) => {
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return;
    setConfigs((prev) => {
      const next = { ...prev };
      for (const [k, raw] of Object.entries(incoming as Record<string, unknown>)) {
        if (!raw || typeof raw !== 'object') continue;
        const c = raw as Partial<AutoParamConfig>;
        if (typeof c.value !== 'number' || !Number.isFinite(c.value)) continue;
        const base = prev[k] ?? DEFAULT_PARAM_CONFIG;
        next[k] = {
          value: c.value,
          min: typeof c.min === 'number' && Number.isFinite(c.min) ? c.min : base.min,
          max: typeof c.max === 'number' && Number.isFinite(c.max) ? c.max : base.max,
          step: typeof c.step === 'number' && c.step > 0 ? c.step : base.step,
          playing: false,
          dir: c.dir === -1 ? -1 : 1,
        };
      }
      return next;
    });
  }, []);

  const values = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [k, cfg] of Object.entries(configs)) {
      out[k] = cfg.value;
    }
    return out;
  }, [configs]);

  return {
    names: visibleNames,
    values,
    configs,
    isAnyPlaying,
    setValue,
    setBounds,
    togglePlay,
    importConfigs,
  };
}

interface AutoParamSlidersProps {
  controller: AutoParamsController;
}

export function AutoParamSliders({ controller }: AutoParamSlidersProps) {
  const [openConfig, setOpenConfig] = useState<string | null>(null);

  if (controller.names.length === 0) return null;

  return (
    <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
        自动识别参数滑块
      </div>
      {controller.names.map((name) => {
        const cfg = controller.configs[name] ?? DEFAULT_PARAM_CONFIG;
        const showCfg = openConfig === name;
        return (
          <div key={name} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="font-mono font-bold text-[var(--accent-text)]">{name}</span>
                <EditableNumericBadge
                  displayText={cfg.value.toFixed(2)}
                  value={cfg.value}
                  min={cfg.min}
                  max={cfg.max}
                  decimals={2}
                  ariaLabel={`参数 ${name} 数值`}
                  onCommit={(val) => controller.setValue(name, val)}
                />
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => controller.togglePlay(name)}
                  aria-label={cfg.playing ? `暂停参数 ${name}` : `动画播放参数 ${name}`}
                  className={`rounded-md p-1 transition ${
                    cfg.playing
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {cfg.playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                </button>
                <button
                  type="button"
                  onClick={() => setOpenConfig((prev) => (prev === name ? null : name))}
                  aria-label={`设置参数 ${name} 范围`}
                  className={`rounded-md p-1 transition ${
                    showCfg
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Settings2 className="h-3 w-3" />
                </button>
              </div>
            </div>

            <input
              type="range"
              className="math-slider"
              min={cfg.min}
              max={cfg.max}
              step={cfg.step}
              value={cfg.value}
              aria-label={`参数 ${name}`}
              onChange={(e) => controller.setValue(name, parseFloat(e.target.value))}
            />

            {showCfg && (
              <div className="grid grid-cols-3 gap-1.5 pt-1 text-[10px]">
                <label className="space-y-0.5 text-[var(--text-muted)]">
                  <span>下限</span>
                  <NumericMathInput
                    value={cfg.min}
                    max={cfg.max - 0.01}
                    maxDecimals={2}
                    compact
                    ariaLabel={`参数 ${name} 下限`}
                    onCommit={(val) => controller.setBounds(name, { min: val })}
                    inputClassName="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)] tabular-nums focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
                <label className="space-y-0.5 text-[var(--text-muted)]">
                  <span>上限</span>
                  <NumericMathInput
                    value={cfg.max}
                    min={cfg.min + 0.01}
                    maxDecimals={2}
                    compact
                    ariaLabel={`参数 ${name} 上限`}
                    onCommit={(val) => controller.setBounds(name, { max: val })}
                    inputClassName="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)] tabular-nums focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
                <label className="space-y-0.5 text-[var(--text-muted)]">
                  <span>步长</span>
                  <NumericMathInput
                    value={cfg.step}
                    min={0.01}
                    maxDecimals={3}
                    compact
                    ariaLabel={`参数 ${name} 步长`}
                    onCommit={(val) => {
                      if (val > 0) controller.setBounds(name, { step: val });
                    }}
                    inputClassName="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)] tabular-nums focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

interface FormulaInputProps {
  id: string;
  label: ReactNode;
  value: string;
  onChange: (next: string) => void;
  latexPreview?: string | null;
  error?: string | null;
  activeVariables?: readonly string[];
  inequalityMode?: boolean;
  placeholder?: string;
  defaultKeypadOpen?: boolean;
  onSubmit?: () => void;
}

export function FormulaInput({
  id,
  label,
  value,
  onChange,
  latexPreview,
  error,
  activeVariables = ['x'],
  inequalityMode = false,
  placeholder = '输入公式，支持全角符号与隐式乘法',
  defaultKeypadOpen = false,
  onSubmit,
}: FormulaInputProps) {
  const [keypadOpen, setKeypadOpen] = useState<boolean>(defaultKeypadOpen);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const applyCaret = (pos: number) => {
    window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      const clamped = Math.max(0, Math.min(el.value.length, pos));
      el.setSelectionRange(clamped, clamped);
    });
  };

  const handleKeypadAction = (action: KeypadAction) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;

    switch (action.type) {
      case 'insert': {
        const next = value.slice(0, start) + action.text + value.slice(end);
        const caret = start + action.text.length + (action.cursorOffset ?? 0);
        onChange(next);
        applyCaret(caret);
        break;
      }
      case 'wrap': {
        const selected = value.slice(start, end);
        const inserted = `${action.prefix}${selected}${action.suffix}`;
        const next = value.slice(0, start) + inserted + value.slice(end);
        // If user had a selection, place caret after suffix; otherwise place caret inside parentheses
        const caret =
          selected.length > 0
            ? start + inserted.length
            : start + action.prefix.length;
        onChange(next);
        applyCaret(caret);
        break;
      }
      case 'left':
        applyCaret(Math.max(0, start - 1));
        break;
      case 'right':
        applyCaret(Math.min(value.length, end + 1));
        break;
      case 'backspace': {
        if (start !== end) {
          onChange(value.slice(0, start) + value.slice(end));
          applyCaret(start);
        } else if (start > 0) {
          onChange(value.slice(0, start - 1) + value.slice(end));
          applyCaret(start - 1);
        }
        break;
      }
      case 'clear':
        onChange('');
        applyCaret(0);
        break;
      case 'enter':
        setKeypadOpen(false);
        onSubmit?.();
        break;
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[11px] font-semibold text-[var(--text-secondary)]">
          {label}
        </label>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setKeypadOpen((prev) => !prev);
            inputRef.current?.focus();
          }}
          aria-expanded={keypadOpen}
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition ${
            keypadOpen
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <Keyboard className="h-3 w-3" />
          {keypadOpen ? '收起键盘' : '数学键盘'}
        </button>
      </div>

      <input
        ref={inputRef}
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            onSubmit?.();
          }
        }}
        spellCheck={false}
        autoComplete="off"
        className={`w-full rounded-lg border bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none ${
          error
            ? 'border-rose-500/70 focus:border-rose-500'
            : 'border-[var(--border-strong)] focus:border-[var(--accent)]'
        }`}
      />

      {error ? (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-700 dark:text-rose-300">
          {error}
        </div>
      ) : (
        latexPreview && (
          <div className="flex min-w-0 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs">
            <span className="shrink-0 text-[10px] text-[var(--text-muted)]">预览</span>
            <div className="min-w-0 flex-1 overflow-x-auto py-0.5 leading-normal">
              <MathFormula latex={latexPreview} className="text-xs" />
            </div>
          </div>
        )
      )}

      {keypadOpen && (
        <MathKeypad
          activeVariables={activeVariables}
          inequalityMode={inequalityMode}
          onAction={handleKeypadAction}
        />
      )}
    </div>
  );
}
