import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { formatRadianBoundLatex } from '../math/angleFormat';
import { Canvas2D, type Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import type { DrawHelpers } from '../engines/canvas2d/draw';
import { AutoParamSliders, FormulaInput, useAutoParams } from '../components/FormulaInput';
import {
  IVT_FUNCTIONS,
  computeBisection,
  getIvtFunction,
  type IvtFunction,
} from '../math/bisection';
import { parseExpression } from '../math/expression';

const DEFAULT_VIEWPORT: Viewport2D = {
  centerX: 0,
  centerY: 0,
  scaleX: 76,
  scaleY: 76,
};

const MAX_BISECTION_STEPS = 14;
const MIN_INTERVAL_WIDTH = 0.05;

function clampInterval(
  rawA: number,
  rawB: number,
  xRange: [number, number],
): [number, number] {
  const [minX, maxX] = xRange;
  let a = Math.max(minX, Math.min(maxX - MIN_INTERVAL_WIDTH, rawA));
  let b = Math.min(maxX, Math.max(minX + MIN_INTERVAL_WIDTH, rawB));
  if (a > b - MIN_INTERVAL_WIDTH) {
    a = Math.max(minX, b - MIN_INTERVAL_WIDTH);
    b = Math.min(maxX, a + MIN_INTERVAL_WIDTH);
  }
  return [a, b];
}

export default function IvtBisectionLab() {
  const { isDark } = useTheme();
  const [fnId, setFnId] = useState<string>('cubic');
  const [customExpr, setCustomExpr] = useState<string>('a*x^3 - x - 0.5');
  const parsedCustom = useMemo(
    () => parseExpression(customExpr, { variables: ['x'] }),
    [customExpr],
  );
  const autoParams = useAutoParams(
    parsedCustom.ok ? parsedCustom.expr.params : [],
    parsedCustom.ok && fnId === 'custom',
  );
  const activeParamValues = autoParams.values;

  const fn: IvtFunction = useMemo(() => {
    if (fnId !== 'custom') return getIvtFunction(fnId);
    const compiled = parsedCustom.ok ? parsedCustom.expr : null;
    return {
      id: 'custom',
      name: '自定义 f(x)',
      isContinuous: true,
      paramLabel: '默认缩放（由下方参数滑块控制）',
      paramSymbol: 'p',
      paramRange: [1, 1],
      paramStep: 1,
      defaultParam: 1,
      xRange: [-4.5, 4.5],
      defaultA: -1.5,
      defaultB: 2.0,
      defaultC: 0.0,
      eval: (x: number) =>
        compiled ? compiled.evaluate({ ...activeParamValues, x }) : Number.NaN,
      latex: () => (compiled ? `f(x) = ${compiled.latex}` : 'f(x) = \\text{（语法待修正）}'),
      description: '自动扫描区间 [a, b] 内是否存在无定义点或跳跃突变，并给出中文连续性警告。',
    };
  }, [fnId, parsedCustom, activeParamValues]);

  const [param, setParam] = useState<number>(fn.defaultParam);
  const [a, setA] = useState<number>(fn.defaultA);
  const [b, setB] = useState<number>(fn.defaultB);
  const [c, setC] = useState<number>(fn.defaultC);
  const [visibleCount, setVisibleCount] = useState<number>(1);
  const [playing, setPlaying] = useState<boolean>(false);
  const [viewport, setViewport] = useState<Viewport2D>(DEFAULT_VIEWPORT);
  const [xAxisUnit, setXAxisUnit] = useState<'number' | 'pi'>('number');

  useSceneBridge('ivt-bisection', {
    captureState: () => ({
      fnId,
      customExpr,
      param,
      a,
      b,
      c,
      visibleCount,
      viewport,
      xAxisUnit,
      autoParams: autoParams.configs,
    }),
    restoreState: (s) => {
      setPlaying(false);
      if (typeof s.fnId === 'string') setFnId(s.fnId);
      if (typeof s.customExpr === 'string') setCustomExpr(s.customExpr);
      if (typeof s.param === 'number') setParam(s.param);
      if (typeof s.a === 'number') setA(s.a);
      if (typeof s.b === 'number') setB(s.b);
      if (typeof s.c === 'number') setC(s.c);
      if (typeof s.visibleCount === 'number') setVisibleCount(s.visibleCount);
      if (s.viewport && typeof s.viewport === 'object') setViewport(s.viewport as Viewport2D);
      if (s.xAxisUnit === 'number' || s.xAxisUnit === 'pi') setXAxisUnit(s.xAxisUnit);
      if (s.autoParams) autoParams.importConfigs(s.autoParams);
    },
  });

  const dragTargetRef = useRef<'a' | 'b' | 'c' | null>(null);

  const bisection = useMemo(
    () => computeBisection(fn, param, a, b, c, MAX_BISECTION_STEPS),
    [fn, param, a, b, c],
  );

  // Scan custom expression across [a, b] for undefined points or sharp jump discontinuities
  const customDiscontinuityMsg = useMemo(() => {
    if (fnId !== 'custom' || !parsedCustom.ok) return null;
    const samples = 160;
    const step = (b - a) / samples;
    let prevY = fn.eval(a, param);
    if (!Number.isFinite(prevY)) {
      return `左端点 x=${a.toFixed(2)} 处函数无定义，区间不满足连续性前提。`;
    }
    for (let i = 1; i <= samples; i++) {
      const tx = a + i * step;
      const ty = fn.eval(tx, param);
      if (!Number.isFinite(ty)) {
        return `检测到区间内 x ≈ ${tx.toFixed(2)} 处函数无定义或趋于无穷，介值定理可能失效。`;
      }
      if (Math.abs(ty - prevY) > 12) {
        return `检测到区间内 x ≈ ${tx.toFixed(2)} 处可能存在跳跃/垂直渐近线间断，请谨慎判断二分结果。`;
      }
      prevY = ty;
    }
    return null;
  }, [fnId, parsedCustom.ok, fn, a, b, param]);

  const totalSteps = bisection.steps.length;
  const activeStepCount = totalSteps === 0 ? 0 : Math.max(1, Math.min(visibleCount, totalSteps));
  const currentStep = activeStepCount > 0 ? bisection.steps[activeStepCount - 1] : null;
  const recentSteps = useMemo(() => {
    if (activeStepCount === 0) return [];
    const shown = bisection.steps.slice(0, activeStepCount);
    return shown.slice(Math.max(0, shown.length - 5));
  }, [bisection.steps, activeStepCount]);

  // Auto-play step progression
  useEffect(() => {
    if (!playing) return;
    if (totalSteps === 0 || activeStepCount >= totalSteps) {
      setPlaying(false);
      return;
    }
    const timer = window.setInterval(() => {
      setVisibleCount((prev) => {
        if (prev >= totalSteps) {
          setPlaying(false);
          return totalSteps;
        }
        return prev + 1;
      });
    }, 520);
    return () => window.clearInterval(timer);
  }, [playing, totalSteps, activeStepCount]);

  const handleSelectFunction = useCallback((id: string) => {
    setPlaying(false);
    setFnId(id);
    if (id === 'custom') {
      setParam(1);
      setA(-1.5);
      setB(2.0);
      setC(0);
      setVisibleCount(1);
      setViewport(DEFAULT_VIEWPORT);
      return;
    }
    const nextFn = getIvtFunction(id);
    setParam(nextFn.defaultParam);
    setA(nextFn.defaultA);
    setB(nextFn.defaultB);
    setC(nextFn.defaultC);
    setVisibleCount(1);
    setViewport(DEFAULT_VIEWPORT);
  }, []);

  const handleReset = useCallback(() => {
    setPlaying(false);
    setParam(fn.defaultParam);
    setA(fn.defaultA);
    setB(fn.defaultB);
    setC(fn.defaultC);
    setVisibleCount(1);
    setViewport(DEFAULT_VIEWPORT);
  }, [fn]);

  const handlePointerDown = useCallback(
    (info: Canvas2DPointerContext) => {
      const aScreenX = info.width / 2 + (a - info.viewport.centerX) * info.viewport.scaleX;
      const bScreenX = info.width / 2 + (b - info.viewport.centerX) * info.viewport.scaleX;
      const cScreenY = info.height / 2 - (c - info.viewport.centerY) * info.viewport.scaleY;

      const distA = Math.abs(info.screen.x - aScreenX);
      const distB = Math.abs(info.screen.x - bScreenX);
      const distC = Math.abs(info.screen.y - cScreenY);

      const candidates: Array<{ key: 'a' | 'b' | 'c'; dist: number }> = [];
      if (distA <= 12) candidates.push({ key: 'a', dist: distA });
      if (distB <= 12) candidates.push({ key: 'b', dist: distB });
      if (distC <= 12) candidates.push({ key: 'c', dist: distC });

      if (candidates.length === 0) return false;
      candidates.sort((u, v) => u.dist - v.dist);
      dragTargetRef.current = candidates[0].key;
      setPlaying(false);
      return true;
    },
    [a, b, c],
  );

  const handlePointerMove = useCallback(
    (info: Canvas2DPointerContext) => {
      const target = dragTargetRef.current;
      if (!target) return;
      if (target === 'a') {
        const [nextA] = clampInterval(
          Math.min(info.world.x, b - MIN_INTERVAL_WIDTH),
          b,
          fn.xRange,
        );
        setA(nextA);
      } else if (target === 'b') {
        const [, nextB] = clampInterval(
          a,
          Math.max(info.world.x, a + MIN_INTERVAL_WIDTH),
          fn.xRange,
        );
        setB(nextB);
      } else if (target === 'c') {
        const clampedC = Math.max(-2.5, Math.min(2.5, info.world.y));
        setC(clampedC);
      }
    },
    [a, b, fn.xRange],
  );

  const handlePointerUp = useCallback(() => {
    dragTargetRef.current = null;
  }, []);

  const onDraw = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      vp: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      const bounds = getWorldBounds(vp, width, height);

      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      // Shade active bracket [left_k, right_k] or initial [a, b]
      const bracketLeft = currentStep ? currentStep.left : a;
      const bracketRight = currentStep ? currentStep.right : b;
      const sLeft = helpers.toScreen(bracketLeft, 0).x;
      const sRight = helpers.toScreen(bracketRight, 0).x;
      if (sRight > sLeft) {
        ctx.save();
        ctx.fillStyle =
          bisection.status.code === 'discontinuous_gap'
            ? theme.isDark
              ? 'rgba(251, 113, 133, 0.14)'
              : 'rgba(225, 29, 72, 0.09)'
            : theme.isDark
              ? 'rgba(52, 211, 153, 0.14)'
              : 'rgba(5, 150, 105, 0.10)';
        ctx.fillRect(sLeft, 0, sRight - sLeft, height);
        ctx.restore();
      }

      // Outer [a, b] vertical guide handles
      helpers.drawSegment(a, bounds.yMin, a, bounds.yMax, theme.accentCyan, 1.4, [5, 4]);
      helpers.drawSegment(b, bounds.yMin, b, bounds.yMax, theme.accentViolet, 1.4, [5, 4]);

      // Target line y = c
      helpers.drawSegment(bounds.xMin, c, bounds.xMax, c, theme.accentAmber, 1.8, [6, 4]);
      helpers.drawScreenLabel(
        `y = c (${c.toFixed(2)})`,
        Math.max(56, width - 92),
        helpers.toScreen(0, c).y - 12,
        theme.accentAmber,
        { font: '600 11px ui-monospace, monospace' },
      );

      // Function curve with jump discontinuity handling
      const jumpX = !fn.isContinuous && fn.jumpPoint ? fn.jumpPoint(param) : null;
      if (jumpX !== null) {
        const leftMax = Math.min(bounds.xMax, jumpX - 1e-4);
        if (bounds.xMin < leftMax) {
          helpers.drawFunction((x) => fn.eval(x, param), theme.primary, 2.8, {
            xMin: bounds.xMin,
            xMax: leftMax,
          });
        }
        if (jumpX < bounds.xMax) {
          helpers.drawFunction((x) => fn.eval(x, param), theme.primary, 2.8, {
            xMin: Math.max(bounds.xMin, jumpX),
            xMax: bounds.xMax,
          });
        }

        // Open circle for left limit, solid dot for right value at jumpX
        if (fn.leftLimitAtJump) {
          const leftLimY = fn.leftLimitAtJump(param);
          helpers.drawPoint(jumpX, leftLimY, theme.background, 5, theme.primary, 2.2);
        }
        const rightValY = fn.eval(jumpX, param);
        helpers.drawPoint(jumpX, rightValY, theme.primary, 5.5);
        helpers.drawSegment(jumpX, bounds.yMin, jumpX, bounds.yMax, theme.accentRose, 1, [3, 4]);
      } else {
        helpers.drawFunction((x) => fn.eval(x, param), theme.primary, 2.8);
      }

      // Active bracket boundary lines & midpoint
      if (currentStep) {
        helpers.drawSegment(
          currentStep.left,
          bounds.yMin,
          currentStep.left,
          bounds.yMax,
          theme.accentEmerald,
          1.5,
        );
        helpers.drawSegment(
          currentStep.right,
          bounds.yMin,
          currentStep.right,
          bounds.yMax,
          theme.accentEmerald,
          1.5,
        );
        helpers.drawSegment(
          currentStep.mid,
          bounds.yMin,
          currentStep.mid,
          bounds.yMax,
          theme.accentRose,
          1.8,
          [4, 3],
        );
        if (Number.isFinite(currentStep.fMid)) {
          helpers.drawPoint(currentStep.mid, currentStep.fMid, theme.accentRose, 5.8);
          helpers.drawLabel(
            `m${currentStep.n}`,
            currentStep.mid,
            currentStep.fMid,
            theme.accentRose,
            { offsetX: 8, offsetY: -12, font: '700 11px ui-monospace, monospace' },
          );
        }
      }

      // Endpoints (a, f(a)) and (b, f(b))
      const fa = bisection.status.fa;
      const fb = bisection.status.fb;
      if (Number.isFinite(fa)) {
        helpers.drawPoint(a, fa, theme.accentCyan, 5.5);
        helpers.drawLabel(`a (${a.toFixed(2)})`, a, fa, theme.accentCyan, {
          offsetX: -8,
          offsetY: 14,
          align: 'right',
          font: '600 11px ui-monospace, monospace',
        });
      }
      if (Number.isFinite(fb)) {
        helpers.drawPoint(b, fb, theme.accentViolet, 5.5);
        helpers.drawLabel(`b (${b.toFixed(2)})`, b, fb, theme.accentViolet, {
          offsetX: 8,
          offsetY: -12,
          font: '600 11px ui-monospace, monospace',
        });
      }

      helpers.drawScreenLabel(
        '拖拽竖线 a/b 或水平线 y=c 可直接交互',
        14,
        20,
        theme.tickText,
        { font: '600 11px system-ui, sans-serif', bg: false },
      );
    },
    [a, b, c, param, fn, bisection.status, currentStep],
  );

  const statusToneClass = useMemo(() => {
    if (bisection.status.code === 'discontinuous_gap' || bisection.convergedToJump) {
      return 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300';
    }
    if (
      bisection.status.code === 'valid_bracket' ||
      bisection.status.code === 'exact_endpoint'
    ) {
      return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
    }
    return 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300';
  }, [bisection.status.code, bisection.convergedToJump]);

  return (
    <LabLayout
      canvas={
        <Canvas2D
          initialViewport={DEFAULT_VIEWPORT}
          viewport={viewport}
          onViewportChange={setViewport}
          onReset={handleReset}
          isDark={isDark}
          showPiToggle
          xAxisUnit={xAxisUnit}
          onXAxisUnitChange={setXAxisUnit}
          onDraw={onDraw}
          onCustomPointerDown={handlePointerDown}
          onCustomPointerMove={handlePointerMove}
          onCustomPointerUp={handlePointerUp}
          testId="ivt-bisection-canvas"
          toolbarExtra={
            <button
              type="button"
              onClick={() => {
                if (activeStepCount >= totalSteps) setVisibleCount(1);
                setPlaying((p) => !p);
              }}
              disabled={totalSteps === 0}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition disabled:opacity-40 ${
                playing
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? '暂停' : '自动收敛'}
            </button>
          }
        />
      }
      controls={
        <>
          <div className="grid grid-cols-2 gap-1.5">
            {IVT_FUNCTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectFunction(item.id)}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  item.id === fnId
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {item.name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleSelectFunction('custom')}
              className={`col-span-2 rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                fnId === 'custom'
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              自定义函数 f(x)（自动检测间断点）
            </button>
          </div>

          {fnId === 'custom' ? (
            <div className="space-y-2.5">
              <FormulaInput
                id="ivt-custom-expr"
                label="自定义函数 f(x)"
                value={customExpr}
                onChange={setCustomExpr}
                latexPreview={parsedCustom.ok ? `f(x) = ${parsedCustom.expr.latex}` : null}
                error={parsedCustom.ok ? null : parsedCustom.error}
                activeVariables={['x']}
              />
              <AutoParamSliders controller={autoParams} />
            </div>
          ) : (
            <SliderControl
              id="ivt-param"
              label={fn.paramLabel}
              symbol={fn.paramSymbol}
              value={param}
              min={fn.paramRange[0]}
              max={fn.paramRange[1]}
              step={fn.paramStep}
              valueLabel={param.toFixed(1)}
              accentColor="#2563eb"
              onChange={(val) => {
                setPlaying(false);
                setParam(val);
              }}
            />
          )}

          <SliderControl
            id="ivt-a"
            label="左端点"
            symbol="a"
            value={a}
            min={fn.xRange[0]}
            max={fn.xRange[1] - MIN_INTERVAL_WIDTH}
            step={xAxisUnit === 'pi' ? Math.PI / 12 : 0.02}
            snapStep={xAxisUnit === 'pi' ? Math.PI / 12 : undefined}
            editDecimals={2}
            valueLabel={a.toFixed(2)}
            valueExtra={
              xAxisUnit === 'pi' ? (
                <MathFormula latex={`a ${formatRadianBoundLatex(a).startsWith('\\approx') ? '' : '= '}${formatRadianBoundLatex(a)}`} className="text-[11px]" />
              ) : undefined
            }
            accentColor="#0891b2"
            onChange={(val) => {
              setPlaying(false);
              const [nextA, nextB] = clampInterval(val, Math.max(b, val + MIN_INTERVAL_WIDTH), fn.xRange);
              setA(nextA);
              setB(nextB);
            }}
          />

          <SliderControl
            id="ivt-b"
            label="右端点"
            symbol="b"
            value={b}
            min={fn.xRange[0] + MIN_INTERVAL_WIDTH}
            max={fn.xRange[1]}
            step={xAxisUnit === 'pi' ? Math.PI / 12 : 0.02}
            snapStep={xAxisUnit === 'pi' ? Math.PI / 12 : undefined}
            editDecimals={2}
            valueLabel={b.toFixed(2)}
            valueExtra={
              xAxisUnit === 'pi' ? (
                <MathFormula latex={`b ${formatRadianBoundLatex(b).startsWith('\\approx') ? '' : '= '}${formatRadianBoundLatex(b)}`} className="text-[11px]" />
              ) : undefined
            }
            accentColor="#7c3aed"
            onChange={(val) => {
              setPlaying(false);
              const [nextA, nextB] = clampInterval(Math.min(a, val - MIN_INTERVAL_WIDTH), val, fn.xRange);
              setA(nextA);
              setB(nextB);
            }}
          />

          <SliderControl
            id="ivt-c"
            label="目标介值"
            symbol="c"
            value={c}
            min={-2.5}
            max={2.5}
            step={0.05}
            valueLabel={c.toFixed(2)}
            accentColor="#d97706"
            onChange={(val) => {
              setPlaying(false);
              setC(val);
            }}
          />

          <div className="flex flex-wrap gap-1.5 pt-1">
            <button
              type="button"
              disabled={totalSteps === 0 || activeStepCount >= totalSteps}
              onClick={() => {
                setPlaying(false);
                setVisibleCount((prev) => Math.min(totalSteps, prev + 1));
              }}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              <StepForward className="h-3.5 w-3.5" />
              单步二分
            </button>
            <button
              type="button"
              disabled={totalSteps === 0}
              onClick={() => {
                if (activeStepCount >= totalSteps) setVisibleCount(1);
                setPlaying((p) => !p);
              }}
              className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                playing
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? '暂停' : '自动收敛'}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重置区间
            </button>
          </div>

          <div className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${statusToneClass}`}>
            <div className="font-semibold">{bisection.status.label}</div>
            {(bisection.status.code === 'discontinuous_gap' || bisection.convergedToJump) && (
              <div className="mt-1 text-[11px] opacity-90">
                因函数在 <span className="font-mono">x = {bisection.status.jumpX?.toFixed(1)}</span>{' '}
                处不连续，二分法不断缩向跳跃间断点而非真正零点，无法保证存在 <span className="font-mono">f(ξ)=c</span>。
              </div>
            )}
          </div>

          {customDiscontinuityMsg && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              {customDiscontinuityMsg}
            </div>
          )}
        </>
      }
      formulas={
        <>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
            <MathFormula latex={fn.latex(param)} displayMode />
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-xs">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5">
              <div className="text-[10px] text-[var(--text-muted)]">f(a)</div>
              <div className="font-mono font-semibold tabular-nums">
                {bisection.status.fa.toFixed(3)}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5">
              <div className="text-[10px] text-[var(--text-muted)]">f(b)</div>
              <div className="font-mono font-semibold tabular-nums">
                {bisection.status.fb.toFixed(3)}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5">
              <div className="text-[10px] text-[var(--text-muted)]">目标 c</div>
              <div className="font-mono font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                {c.toFixed(2)}
              </div>
            </div>
          </div>

          {currentStep ? (
            <>
              <div className="space-y-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
                <div className="font-medium text-[var(--text-primary)]">
                  二分步数：k = {activeStepCount}（共 {totalSteps} 步）
                </div>
                <MathFormula
                  latex={`m_k = ${currentStep.mid.toFixed(4)},\\quad f(m_k) = ${currentStep.fMid.toFixed(4)}`}
                />
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
                <MathFormula
                  latex={`\\text{误差界 } \\frac{|b_k - a_k|}{2} = ${(currentStep.width / 2).toFixed(5)}`}
                />
              </div>
            </>
          ) : (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs text-[var(--text-muted)]">
              当前区间不满足变号条件，请调整 a、b 或 c 使 f(a)−c 与 f(b)−c 异号。
            </div>
          )}

          {recentSteps.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
              <table className="w-full text-left font-mono text-[11px] tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                    <th className="px-2 py-1">k</th>
                    <th className="px-2 py-1">[a<sub>k</sub>, b<sub>k</sub>]</th>
                    <th className="px-2 py-1">m<sub>k</sub></th>
                    <th className="px-2 py-1">f(m<sub>k</sub>)−c</th>
                  </tr>
                </thead>
                <tbody>
                  {recentSteps.map((step) => (
                    <tr
                      key={step.n}
                      className={`border-b border-[var(--border-subtle)] last:border-b-0 ${
                        step.n === currentStep?.n ? 'bg-[var(--accent-soft)]/50 font-semibold' : ''
                      }`}
                    >
                      <td className="px-2 py-1">{step.n}</td>
                      <td className="px-2 py-1">
                        [{step.left.toFixed(2)}, {step.right.toFixed(2)}]
                      </td>
                      <td className="px-2 py-1">{step.mid.toFixed(3)}</td>
                      <td className="px-2 py-1">{step.gMid.toFixed(3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      }
      intuition={
        <>
          <p>{fn.description}</p>
          <p>
            介值定理需要<strong>闭区间连续</strong>与<strong>端点异号</strong>两个条件。
            尝试「跳跃间断（反例）」并把 <MathFormula latex="c" /> 移入 <MathFormula latex="(-0.9, 0.9)" />，
            观察二分法虽然仍能不断缩小区间，却会锁定在间断点而非解点。
          </p>
        </>
      }
    />
  );
}
