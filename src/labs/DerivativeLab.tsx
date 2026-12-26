import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import type { DrawHelpers } from '../engines/canvas2d/draw';
import { FormulaInput, AutoParamSliders, useAutoParams } from '../components/FormulaInput';
import {
  CALCULUS_FUNCTIONS,
  computeSecantState,
  getCalculusFunction,
  type CalculusFunction,
} from '../math/calculus';
import { formatRadianBoundLatex } from '../math/angleFormat';
import { numericalDerivative, parseExpression } from '../math/expression';

const DX_PRESETS = [-1.0, -0.3, 0.05, 0.3, 1.2];

export default function DerivativeLab() {
  const { isDark } = useTheme();
  const [fnId, setFnId] = useState<string>('cubic');
  const [xAxisUnit, setXAxisUnit] = useState<'number' | 'pi'>('number');
  const [customExpr, setCustomExpr] = useState<string>('a*sin(k*x) + 0.3*x');
  const parsedCustom = useMemo(
    () => parseExpression(customExpr, { variables: ['x'] }),
    [customExpr],
  );
  const autoParams = useAutoParams(
    parsedCustom.ok ? parsedCustom.expr.params : [],
    parsedCustom.ok && fnId === 'custom',
  );
  const activeParamValues = autoParams.values;

  const fn: CalculusFunction = useMemo(() => {
    if (fnId !== 'custom') return getCalculusFunction(fnId);
    const compiled = parsedCustom.ok ? parsedCustom.expr : null;
    const fEval = (x: number) =>
      compiled ? compiled.evaluate({ ...activeParamValues, x }) : Number.NaN;
    return {
      id: 'custom',
      name: '自定义 f(x)',
      latex: compiled ? `f(x) = ${compiled.latex}` : 'f(x) = \\text{（语法待修正）}',
      derivativeLatex: "f'(x) \\approx \\frac{f(x+h)-f(x-h)}{2h}",
      f: fEval,
      df: (x: number) => numericalDerivative(fEval, x),
      xRange: [-4.5, 4.5],
      defaultX0: 0.8,
      defaultCenterY: 0,
      defaultDerivativeCenterY: 0,
      intuition:
        '自定义函数模式使用中心差分计算数值导数并在定义域外/间断点安全断开，可自由输入含参表达式并拖动参数滑块观察斜率变化。',
    };
  }, [fnId, parsedCustom, activeParamValues]);

  const [x0, setX0] = useState<number>(fn.defaultX0);
  const [dx, setDx] = useState<number>(1.0);
  const [animating, setAnimating] = useState<boolean>(false);

  const [sharedX, setSharedX] = useState<{ centerX: number; scaleX: number }>({
    centerX: 0,
    scaleX: 72,
  });
  const [topY, setTopY] = useState<{ centerY: number; scaleY: number }>({
    centerY: fn.defaultCenterY,
    scaleY: 64,
  });
  const [bottomY, setBottomY] = useState<{ centerY: number; scaleY: number }>({
    centerY: fn.defaultDerivativeCenterY,
    scaleY: 56,
  });

  useSceneBridge('derivative-secant-tangent', {
    captureState: () => ({
      fnId,
      xAxisUnit,
      customExpr,
      x0,
      dx,
      sharedX,
      topY,
      bottomY,
      autoParams: autoParams.configs,
    }),
    restoreState: (s) => {
      setAnimating(false);
      if (typeof s.fnId === 'string') setFnId(s.fnId);
      if (s.xAxisUnit === 'number' || s.xAxisUnit === 'pi') setXAxisUnit(s.xAxisUnit);
      if (typeof s.customExpr === 'string') setCustomExpr(s.customExpr);
      if (typeof s.x0 === 'number') setX0(s.x0);
      if (typeof s.dx === 'number') setDx(s.dx);
      if (s.sharedX && typeof s.sharedX === 'object') setSharedX(s.sharedX as { centerX: number; scaleX: number });
      if (s.topY && typeof s.topY === 'object') setTopY(s.topY as { centerY: number; scaleY: number });
      if (s.bottomY && typeof s.bottomY === 'object') setBottomY(s.bottomY as { centerY: number; scaleY: number });
      if (s.autoParams) autoParams.importConfigs(s.autoParams);
    },
  });

  const handleSelectFunction = useCallback((id: string) => {
    setAnimating(false);
    setFnId(id);
    if (id === 'custom') {
      setX0(0.8);
      setDx(1.0);
      setSharedX({ centerX: 0, scaleX: 72 });
      setTopY({ centerY: 0, scaleY: 64 });
      setBottomY({ centerY: 0, scaleY: 56 });
      return;
    }
    const nextFn = getCalculusFunction(id);
    setX0(nextFn.defaultX0);
    setDx(1.0);
    setSharedX({ centerX: 0, scaleX: 72 });
    setTopY({ centerY: nextFn.defaultCenterY, scaleY: 64 });
    setBottomY({ centerY: nextFn.defaultDerivativeCenterY, scaleY: 56 });
  }, []);

  // Animate Δx smoothly converging toward 0
  useEffect(() => {
    if (!animating) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setDx((prev) => {
        if (Math.abs(prev) <= 0.01) {
          setAnimating(false);
          return 0.005 * (prev >= 0 ? 1 : -1);
        }
        return prev * Math.pow(0.28, dt);
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [animating]);

  const secant = useMemo(() => computeSecantState(fn, x0, dx), [fn, x0, dx]);

  const topViewport: Viewport2D = useMemo(
    () => ({
      centerX: sharedX.centerX,
      scaleX: sharedX.scaleX,
      centerY: topY.centerY,
      scaleY: topY.scaleY,
    }),
    [sharedX, topY],
  );

  const bottomViewport: Viewport2D = useMemo(
    () => ({
      centerX: sharedX.centerX,
      scaleX: sharedX.scaleX,
      centerY: bottomY.centerY,
      scaleY: bottomY.scaleY,
    }),
    [sharedX, bottomY],
  );

  const handleTopViewportChange = useCallback((next: Viewport2D) => {
    setSharedX({ centerX: next.centerX, scaleX: next.scaleX });
    setTopY({ centerY: next.centerY, scaleY: next.scaleY });
  }, []);

  const handleBottomViewportChange = useCallback((next: Viewport2D) => {
    setSharedX({ centerX: next.centerX, scaleX: next.scaleX });
    setBottomY({ centerY: next.centerY, scaleY: next.scaleY });
  }, []);

  const handleResetView = useCallback(() => {
    setSharedX({ centerX: 0, scaleX: 72 });
    setTopY({ centerY: fn.defaultCenterY, scaleY: 64 });
    setBottomY({ centerY: fn.defaultDerivativeCenterY, scaleY: 56 });
  }, [fn]);

  const drawTop = useCallback(
    (
      _ctx: CanvasRenderingContext2D,
      vp: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      const bounds = getWorldBounds(vp, width, height);

      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'f(x)' });

      helpers.drawScreenLabel('原函数 f(x) · 割线与切线逼近', 14, 20, theme.tickText, {
        font: '600 11px system-ui, sans-serif',
        bg: false,
      });

      // Exact tangent line at x0
      helpers.drawFunction(
        (x) => secant.y0 + secant.tangentSlope * (x - secant.x0),
        theme.accentEmerald,
        2.1,
        { samples: 16 },
      );

      // Secant line through P and Q
      if (!secant.isLimit) {
        helpers.drawFunction(
          (x) => secant.y0 + secant.secantSlope * (x - secant.x0),
          theme.accentAmber,
          2.1,
          { dash: [7, 4], samples: 16 },
        );
      }

      // Main function curve f(x)
      helpers.drawFunction(fn.f, theme.primary, 2.8);

      // Δx / Δy auxiliary right triangle
      if (!secant.isLimit && Math.abs(secant.dx) > 0.02) {
        helpers.drawSegment(secant.x0, secant.y0, secant.x1, secant.y0, theme.accentCyan, 1.8, [4, 3]);
        helpers.drawSegment(secant.x1, secant.y0, secant.x1, secant.y1, theme.accentRose, 1.8, [4, 3]);
        helpers.drawLabel('Δx', (secant.x0 + secant.x1) * 0.5, secant.y0, theme.accentCyan, {
          offsetX: 0,
          offsetY: 13,
          align: 'center',
          font: '600 11px ui-monospace, monospace',
        });
        helpers.drawLabel('Δy', secant.x1, (secant.y0 + secant.y1) * 0.5, theme.accentRose, {
          offsetX: secant.dx >= 0 ? 14 : -14,
          offsetY: 0,
          align: 'center',
          font: '600 11px ui-monospace, monospace',
        });
      }

      // Guide drop line from P to x-axis
      helpers.drawSegment(secant.x0, Math.min(bounds.yMin, 0), secant.x0, secant.y0, theme.muted, 1.1, [3, 4]);

      // Points P & Q
      if (!secant.isLimit) {
        helpers.drawPoint(secant.x1, secant.y1, theme.accentAmber, 5.5);
        helpers.drawLabel('Q', secant.x1, secant.y1, theme.accentAmber, {
          offsetX: 8,
          offsetY: -12,
          font: '700 11px system-ui, sans-serif',
        });
      }
      helpers.drawPoint(secant.x0, secant.y0, theme.accentEmerald, 6);
      helpers.drawLabel('P', secant.x0, secant.y0, theme.accentEmerald, {
        offsetX: -14,
        offsetY: -12,
        font: '700 12px system-ui, sans-serif',
      });
    },
    [fn, secant],
  );

  const drawBottom = useCallback(
    (
      _ctx: CanvasRenderingContext2D,
      vp: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      const bounds = getWorldBounds(vp, width, height);

      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: "f'(x)" });

      helpers.drawScreenLabel("导函数 f'(x) · 斜率收敛对照", 14, 20, theme.tickText, {
        font: '600 11px system-ui, sans-serif',
        bg: false,
      });

      // Vertical alignment line at x0
      helpers.drawSegment(secant.x0, bounds.yMin, secant.x0, bounds.yMax, theme.muted, 1.1, [3, 4]);

      // Derivative curve f'(x)
      helpers.drawFunction(fn.df, theme.accentViolet, 2.5);

      // Vertical error bridge between secant slope and exact derivative
      if (!secant.isLimit) {
        helpers.drawSegment(
          secant.x0,
          secant.tangentSlope,
          secant.x0,
          secant.secantSlope,
          theme.accentAmber,
          2,
          [4, 3],
        );
        helpers.drawPoint(secant.x0, secant.secantSlope, theme.accentAmber, 5.5);
        helpers.drawLabel(
          `割线斜率 ${secant.secantSlope.toFixed(3)}`,
          secant.x0,
          secant.secantSlope,
          theme.accentAmber,
          { offsetX: 10, offsetY: secant.secantSlope >= secant.tangentSlope ? -10 : 12, font: '600 11px system-ui, sans-serif' },
        );
      }

      helpers.drawPoint(secant.x0, secant.tangentSlope, theme.accentEmerald, 6);
      helpers.drawLabel(
        `f'(${secant.x0.toFixed(2)}) = ${secant.tangentSlope.toFixed(3)}`,
        secant.x0,
        secant.tangentSlope,
        theme.accentEmerald,
        { offsetX: 10, offsetY: secant.secantSlope >= secant.tangentSlope ? 14 : -12, font: '600 11px system-ui, sans-serif' },
      );
    },
    [fn, secant],
  );

  const tangentIntercept = secant.y0 - secant.tangentSlope * secant.x0;
  const interceptSign = tangentIntercept >= 0 ? '+' : '-';

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col divide-y divide-[var(--border-subtle)]">
          <div className="relative min-h-[260px] flex-[1.35]">
            <Canvas2D
              initialViewport={topViewport}
              viewport={topViewport}
              onViewportChange={handleTopViewportChange}
              onReset={handleResetView}
              isDark={isDark}
              showPiToggle
              xAxisUnit={xAxisUnit}
              onXAxisUnitChange={setXAxisUnit}
              onDraw={drawTop}
              testId="derivative-top-canvas"
              toolbarExtra={
                <button
                  type="button"
                  onClick={() => {
                    if (Math.abs(dx) <= 0.02) setDx(1.2);
                    setAnimating((prev) => !prev);
                  }}
                  title={animating ? '暂停逼近' : '动画逼近 Δx → 0'}
                  aria-label={animating ? '暂停逼近' : '动画逼近 Δx → 0'}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                    animating
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {animating ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {animating ? '暂停' : '逼近'}
                </button>
              }
            />
          </div>
          <div className="relative min-h-[190px] flex-1">
            <Canvas2D
              initialViewport={bottomViewport}
              viewport={bottomViewport}
              onViewportChange={handleBottomViewportChange}
              onReset={handleResetView}
              isDark={isDark}
              showToolbar={false}
              xAxisUnit={xAxisUnit}
              onDraw={drawBottom}
              testId="derivative-bottom-canvas"
            />
          </div>
        </div>
      }
      controls={
        <>
          <div className="grid grid-cols-2 gap-1.5">
            {CALCULUS_FUNCTIONS.map((item) => (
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
              自定义函数 f(x)（支持数学键盘与参数）
            </button>
          </div>

          {fnId === 'custom' && (
            <div className="space-y-2.5">
              <FormulaInput
                id="deriv-custom-expr"
                label="自定义函数 f(x)"
                value={customExpr}
                onChange={setCustomExpr}
                latexPreview={parsedCustom.ok ? `f(x) = ${parsedCustom.expr.latex}` : null}
                error={parsedCustom.ok ? null : parsedCustom.error}
                activeVariables={['x']}
              />
              <AutoParamSliders controller={autoParams} />
            </div>
          )}

          <SliderControl
            id="deriv-x0"
            label="基准点"
            symbol={<span>x<sub>0</sub></span>}
            value={x0}
            min={fn.xRange[0]}
            max={fn.xRange[1]}
            step={xAxisUnit === 'pi' ? Math.PI / 12 : 0.02}
            snapStep={xAxisUnit === 'pi' ? Math.PI / 12 : undefined}
            editDecimals={2}
            valueLabel={x0.toFixed(2)}
            valueExtra={
              xAxisUnit === 'pi' ? (
                <MathFormula latex={`x_0 ${formatRadianBoundLatex(x0).startsWith('\\approx') ? '' : '= '}${formatRadianBoundLatex(x0)}`} className="text-[11px]" />
              ) : undefined
            }
            accentColor="#059669"
            onChange={setX0}
          />

          <SliderControl
            id="deriv-dx"
            label="增量"
            symbol="Δx"
            value={dx}
            min={-2.0}
            max={2.0}
            step={0.01}
            valueLabel={Math.abs(dx) < 0.001 ? '0 (极限)' : dx.toFixed(2)}
            accentColor="#d97706"
            minLabel="-2.0"
            maxLabel="+2.0"
            onChange={(v) => {
              setAnimating(false);
              setDx(v);
            }}
          />

          <div className="space-y-1">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">快速设定 Δx</div>
            <div className="flex flex-wrap gap-1">
              {DX_PRESETS.map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setAnimating(false);
                    setDx(val);
                  }}
                  className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition ${
                    Math.abs(dx - val) < 0.008
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {val > 0 ? `+${val}` : val}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <div className="text-[10px] text-[var(--text-muted)]">割线斜率</div>
              <div className="font-mono text-sm font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                {Number.isFinite(secant.secantSlope) ? secant.secantSlope.toFixed(4) : '无定义'}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <div className="text-[10px] text-[var(--text-muted)]">切线斜率</div>
              <div className="font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {Number.isFinite(secant.tangentSlope) ? secant.tangentSlope.toFixed(4) : '无定义'}
              </div>
            </div>
          </div>
        </>
      }
      formulas={
        <>
          <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
            <MathFormula latex={fn.latex} displayMode />
            <MathFormula latex={fn.derivativeLatex} displayMode />
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
            {secant.isLimit ? (
              <MathFormula latex={`\\lim_{\\Delta x \\to 0}\\frac{\\Delta y}{\\Delta x} = f'(${secant.x0.toFixed(2)}) = ${secant.tangentSlope.toFixed(4)}`} />
            ) : (
              <MathFormula latex={`\\frac{\\Delta y}{\\Delta x} = \\frac{${secant.dy.toFixed(3)}}{${secant.dx.toFixed(2)}} = ${secant.secantSlope.toFixed(4)}`} />
            )}
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
            <MathFormula
              latex={`\\left|\\frac{\\Delta y}{\\Delta x} - f'(x_0)\\right| = ${secant.absError.toFixed(5)}`}
            />
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
            <MathFormula
              latex={`\\text{切线: } y = ${secant.tangentSlope.toFixed(2)}x ${interceptSign} ${Math.abs(tangentIntercept).toFixed(2)}`}
            />
          </div>
        </>
      }
      intuition={
        <>
          <p>{fn.intuition}</p>
          <p>
            点击画布右上角「<strong>逼近</strong>」，可观察黄色割线绕点 <MathFormula latex="P" /> 旋转并与绿色切线重合，
            同时下方图中黄色差商点纵向收敛到紫色导函数曲线上。
          </p>
        </>
      }
    />
  );
}
