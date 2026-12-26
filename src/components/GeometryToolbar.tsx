import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CircleDot,
  Compass,
  Keyboard,
  Minus,
  MousePointer2,
  MoveHorizontal,
  Pause,
  Play,
  Ruler,
  Trash2,
  Triangle,
  Undo2,
  Unlock,
  X,
} from 'lucide-react';
import type { GeoToolMode, useGeometry2DTools } from '../hooks/useGeometry2DTools';
import { formatExactCoordLatex } from '../math/exactSymbolic';
import { CoordKeypad } from './CoordKeypad';
import { MathFormula } from './MathFormula';

export type GeometryToolsController = ReturnType<typeof useGeometry2DTools>;

interface GeometryToolbarProps {
  controller: GeometryToolsController;
  defaultExpanded?: boolean;
  allowCurveTools?: boolean;
  viewportBounds?: { xMin: number; xMax: number; yMin: number; yMax: number };
}

const TOOL_BUTTONS: ReadonlyArray<{
  id: GeoToolMode;
  label: string;
  icon: typeof MousePointer2;
  curveOnly?: boolean;
}> = [
  { id: 'select', label: '浏览', icon: MousePointer2 },
  { id: 'point', label: '智能点', icon: CircleDot },
  { id: 'constrained', label: '曲线动点', icon: Compass, curveOnly: true },
  { id: 'segment', label: '线段', icon: Minus },
  { id: 'line', label: '直线', icon: MoveHorizontal },
  { id: 'perp', label: '垂线', icon: Triangle },
  { id: 'tangent', label: '切/法线', icon: Ruler, curveOnly: true },
  { id: 'measure_len', label: '测距', icon: Ruler },
  { id: 'measure_slope', label: '斜率', icon: Ruler },
  { id: 'measure_mid', label: '中点', icon: CircleDot },
  { id: 'measure_angle', label: '测角', icon: Compass },
  { id: 'measure_dist', label: '点线距', icon: Ruler },
  { id: 'measure_area', label: '面积', icon: Triangle },
];

export function GeometryToolbar({
  controller,
  defaultExpanded = false,
  allowCurveTools = false,
  viewportBounds,
}: GeometryToolbarProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [coordX, setCoordX] = useState('');
  const [coordY, setCoordY] = useState('');
  const [coordFeedback, setCoordFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [activeField, setActiveField] = useState<'x' | 'y'>('x');

  const coordContainerRef = useRef<HTMLDivElement | null>(null);
  const xInputRef = useRef<HTMLInputElement | null>(null);
  const yInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (controller.tool !== 'point') {
      setKeypadOpen(false);
    }
  }, [controller.tool]);

  useEffect(() => {
    if (!keypadOpen) return;
    const onOutsideMouseDown = (e: MouseEvent) => {
      if (coordContainerRef.current && !coordContainerRef.current.contains(e.target as Node)) {
        setKeypadOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideMouseDown);
    return () => document.removeEventListener('mousedown', onOutsideMouseDown);
  }, [keypadOpen]);

  const getActiveInput = () => (activeField === 'x' ? xInputRef.current : yInputRef.current);
  const setActiveValue = (val: string) => {
    if (activeField === 'x') setCoordX(val);
    else setCoordY(val);
    if (coordFeedback) setCoordFeedback(null);
  };

  const insertToken = (token: string, wrapParens = false) => {
    const input = getActiveInput();
    const curVal = activeField === 'x' ? coordX : coordY;
    const start = input?.selectionStart ?? curVal.length;
    const end = input?.selectionEnd ?? curVal.length;
    const selected = curVal.slice(start, end);

    let nextVal: string;
    let nextCaret: number;
    if (wrapParens) {
      nextVal = `${curVal.slice(0, start)}${token}(${selected})${curVal.slice(end)}`;
      nextCaret = selected ? start + token.length + selected.length + 2 : start + token.length + 1;
    } else {
      nextVal = `${curVal.slice(0, start)}${token}${curVal.slice(end)}`;
      nextCaret = start + token.length;
    }

    setActiveValue(nextVal);
    window.requestAnimationFrame(() => {
      const target = getActiveInput();
      if (target) {
        target.focus();
        target.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const insertWrap = (leftDelim: string, rightDelim: string) => {
    const input = getActiveInput();
    const curVal = activeField === 'x' ? coordX : coordY;
    const start = input?.selectionStart ?? curVal.length;
    const end = input?.selectionEnd ?? curVal.length;
    const selected = curVal.slice(start, end);
    const nextVal = `${curVal.slice(0, start)}${leftDelim}${selected}${rightDelim}${curVal.slice(end)}`;
    const nextCaret = selected
      ? start + leftDelim.length + selected.length + rightDelim.length
      : start + leftDelim.length;

    setActiveValue(nextVal);
    window.requestAnimationFrame(() => {
      const target = getActiveInput();
      if (target) {
        target.focus();
        target.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const handleBackspace = () => {
    const input = getActiveInput();
    const curVal = activeField === 'x' ? coordX : coordY;
    const start = input?.selectionStart ?? curVal.length;
    const end = input?.selectionEnd ?? curVal.length;
    if (start === 0 && end === 0) return;

    const nextVal =
      start !== end
        ? `${curVal.slice(0, start)}${curVal.slice(end)}`
        : `${curVal.slice(0, start - 1)}${curVal.slice(end)}`;
    const nextCaret = start !== end ? start : Math.max(0, start - 1);
    setActiveValue(nextVal);
    window.requestAnimationFrame(() => {
      const target = getActiveInput();
      if (target) {
        target.focus();
        target.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const moveCursor = (delta: -1 | 1) => {
    const input = getActiveInput();
    const curVal = activeField === 'x' ? coordX : coordY;
    const start = input?.selectionStart ?? curVal.length;
    const end = input?.selectionEnd ?? curVal.length;
    const targetPos =
      start !== end
        ? delta < 0
          ? start
          : end
        : Math.max(0, Math.min(curVal.length, start + delta));
    window.requestAnimationFrame(() => {
      const target = getActiveInput();
      if (target) {
        target.focus();
        target.setSelectionRange(targetPos, targetPos);
      }
    });
  };

  const handleClearField = () => {
    setActiveValue('');
    window.requestAnimationFrame(() => {
      getActiveInput()?.focus();
    });
  };

  const handleSubmitCoords = () => {
    if (!coordX.trim() || !coordY.trim()) {
      setCoordFeedback({ ok: false, message: '请输入 x 和 y 坐标表达式' });
      return;
    }
    const res = controller.addPointByCoords(coordX, coordY, viewportBounds);
    setCoordFeedback(res);
    if (res.ok) {
      setCoordX('');
      setCoordY('');
      setKeypadOpen(false);
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.key === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault();
      handleSubmitCoords();
    } else if (e.key === 'Escape' && keypadOpen) {
      e.preventDefault();
      setKeypadOpen(false);
    }
  };

  return (
    <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <Ruler className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>2D 作图与测量工具</span>
          {controller.hasAny && (
            <span className="rounded-full bg-[var(--accent-soft)] px-1.5 text-[10px] font-semibold text-[var(--accent-text)]">
              {controller.state.points.length + controller.state.lines.length + controller.state.measures.length}
            </span>
          )}
          {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>

        {controller.stepHint && (
          <div className="flex-1 truncate rounded-md bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">
            {controller.stepHint}
          </div>
        )}
      </div>

      {expanded && (
        <div className="mt-2 space-y-2">
          <div className="flex flex-wrap items-center gap-1">
            {TOOL_BUTTONS.filter((b) => allowCurveTools || !b.curveOnly).map((btn) => {
              const Icon = btn.icon;
              const active = controller.tool === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  title={btn.id === 'point' ? '自由点 / 智能磁吸（靠近点或曲线自动锁定，按住 Alt 取消吸附）' : btn.id === 'constrained' ? '仅锁定到曲线的动点快捷键' : undefined}
                  onClick={() => controller.setTool(btn.id)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white shadow-sm'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{btn.label}</span>
                </button>
              );
            })}

            <div className="ml-auto flex items-center gap-1">
              {controller.hasConstrainedPoints && (
                <button
                  type="button"
                  onClick={controller.toggleAnimateConstrained}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                    controller.animatingConstrained
                      ? 'border-amber-500 bg-amber-500 text-white'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                  }`}
                >
                  {controller.animatingConstrained ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  {controller.animatingConstrained ? '暂停动点' : '播放动点'}
                </button>
              )}
              <button
                type="button"
                disabled={!controller.canUndo}
                onClick={controller.undo}
                title="撤销上一步"
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                <Undo2 className="h-3 w-3" />
                撤销
              </button>
              <button
                type="button"
                disabled={!controller.hasAny}
                onClick={controller.clearAll}
                title="清空全部自建图元"
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-rose-600 hover:bg-rose-500/10 disabled:opacity-40 dark:text-rose-400"
              >
                <Trash2 className="h-3 w-3" />
                清空
              </button>
            </div>
          </div>

          {controller.tool === 'point' && (
            <div
              ref={coordContainerRef}
              className="relative flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5"
            >
              {keypadOpen && (
                <CoordKeypad
                  activeField={activeField}
                  onSelectField={(axis) => {
                    setActiveField(axis);
                    (axis === 'x' ? xInputRef.current : yInputRef.current)?.focus();
                  }}
                  onInsertToken={insertToken}
                  onInsertWrap={insertWrap}
                  onMoveCursor={moveCursor}
                  onBackspace={handleBackspace}
                  onClear={handleClearField}
                  onSubmit={handleSubmitCoords}
                  onClose={() => setKeypadOpen(false)}
                />
              )}

              <span className="text-[11px] font-medium text-[var(--text-secondary)]">精确落点:</span>
              <label className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                <span>x =</span>
                <input
                  ref={xInputRef}
                  type="text"
                  value={coordX}
                  placeholder="如 √3"
                  onFocus={() => setActiveField('x')}
                  onChange={(e) => {
                    setCoordX(e.target.value);
                    if (coordFeedback) setCoordFeedback(null);
                  }}
                  onKeyDown={handleInputKeyDown}
                  className="w-24 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
              </label>
              <label className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                <span>y =</span>
                <input
                  ref={yInputRef}
                  type="text"
                  value={coordY}
                  placeholder="0"
                  onFocus={() => setActiveField('y')}
                  onChange={(e) => {
                    setCoordY(e.target.value);
                    if (coordFeedback) setCoordFeedback(null);
                  }}
                  onKeyDown={handleInputKeyDown}
                  className="w-24 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
              </label>
              <button
                type="button"
                onClick={handleSubmitCoords}
                className="rounded-md bg-[var(--accent)] px-2.5 py-0.5 text-[11px] font-medium text-white hover:opacity-90"
              >
                定位添加
              </button>
              <button
                type="button"
                aria-expanded={keypadOpen}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setKeypadOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                  keypadOpen
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Keyboard className="h-3 w-3" />
                <span>键盘</span>
              </button>
              {coordFeedback && (
                <span
                  className={`text-[11px] font-medium ${
                    coordFeedback.ok
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {coordFeedback.message}
                </span>
              )}
            </div>
          )}

          {controller.selectedPoint && controller.selectedPointPos && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px]">
              <span className="font-semibold text-[var(--text-primary)]">
                已选点 {controller.selectedPoint.label}：
              </span>
              <MathFormula
                latex={formatExactCoordLatex(
                  controller.selectedPointPos.x,
                  controller.selectedPointPos.y,
                )}
              />
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                  controller.selectedPoint.snapAnchorId
                    ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                    : controller.selectedPoint.kind === 'constrained'
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                }`}
              >
                {controller.selectedPoint.snapAnchorId
                  ? '特殊点锁定'
                  : controller.selectedPoint.kind === 'constrained'
                    ? '曲线约束'
                    : '自由点'}
              </span>
              {(controller.selectedPoint.kind === 'constrained' ||
                controller.selectedPoint.snapAnchorId) && (
                <button
                  type="button"
                  onClick={controller.unlockSelectedPoint}
                  className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 hover:bg-amber-500/20 dark:text-amber-200"
                >
                  <Unlock className="h-3 w-3" />
                  解除锁定
                </button>
              )}
              <button
                type="button"
                onClick={controller.removeSelectedPoint}
                className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
              >
                <Trash2 className="h-3 w-3" />
                删除该点
              </button>
            </div>
          )}

          {controller.measuresComputed.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {controller.measuresComputed.map((m) => (
                <div
                  key={m.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px]"
                >
                  <MathFormula latex={m.latex} />
                  <button
                    type="button"
                    aria-label={`删除测量 ${m.label}`}
                    onClick={() => controller.removeMeasure(m.id)}
                    className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-rose-500"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
