import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import type { DrawHelpers } from '../engines/canvas2d/draw';
import { AutoParamSliders, FormulaInput, useAutoParams } from '../components/FormulaInput';
import {
  INTEGRATION_FUNCTIONS,
  computeFtcState,
  computeRiemannSum,
  getIntegrationFunction,
  type IntegrationFunction,
  type RiemannMethod,
} from '../math/integration';
import { formatRadianBoundLatex } from '../math/angleFormat';
import { parseExpression } from '../math/expression';

const METHOD_OPTIONS: Array<{ id: RiemannMethod; label: string }> = [
  { id: 'left', label: '左矩形' },
  { id: 'right', label: '右矩形' },
  { id: 'midpoint', label: '中点矩形' },
  { id: 'trapezoid', label: '梯形法' },
];

const N_PRESETS = [4, 12, 40, 120];
const MIN_AB_GAP = 0.2;

export default function RiemannFtcLab() {
  const { isDark } = useTheme();
  const [fnId, setFnId] = useState<string>('cubic_wave');
  const [customExpr, setCustomExpr] = useState<string>('sin(k*x) + 1.2');
  const parsedCustom = useMemo(
    () => parseExpression(customExpr, { variables: ['x'] }),
    [customExpr],
  );
  const autoParams = useAutoParams(
    parsedCustom.ok ? parsedCustom.expr.params : [],
    parsedCustom.ok && fnId === 'custom',
  );
  const activeParamValues = autoParams.values;

  const fn: IntegrationFunction = useMemo(() => {
    if (fnId !== 'custom') return getIntegrationFunction(fnId);
    const compiled = parsedCustom.ok ? parsedCustom.expr : null;
    return {
      id: 'custom',
      name: '自定义 f(x)',
      latex: compiled ? `f(x) = ${compiled.latex}` : 'f(x) = \\text{（语法待修正）}',
      antiderivativeLatex: null,
      f: (x: number) =>
        compiled ? compiled.evaluate({ ...activeParamValues, x }) : Number.NaN,
      domain: [-4.0, 5.0],
      defaultA: -1.0,
      defaultB: 3.0,
      defaultX: 1.2,
      yCenter: 0.8,
      fyCenter: 1.4,
    };
  }, [fnId, parsedCustom, activeParamValues]);

  const [method, setMethod] = useState<RiemannMethod>('midpoint');
  const [n, setN] = useState<number>(16);
  const isTrigActive =
    fnId === 'custom'
      ? /\b(sin|cos|tan)\b/i.test(customExpr)
      : /\\(sin|cos|tan)\b/.test(fn.latex);
  const [xAxisUnit, setXAxisUnit] = useState<'number' | 'pi'>(() => (isTrigActive ? 'pi' : 'number'));
  const prevIsTrigRef = useRef<boolean>(isTrigActive);
  useEffect(() => {
    if (prevIsTrigRef.current !== isTrigActive) {
      prevIsTrigRef.current = isTrigActive;
      setXAxisUnit(isTrigActive ? 'pi' : 'number');
    }
  }, [isTrigActive]);
  const [a, setA] = useState<number>(fn.defaultA);
  const [b, setB] = useState<number>(fn.defaultB);
  const [x, setX] = useState<number>(fn.defaultX);
  const [dx, setDx] = useState<number>(0.35);
  const [sweeping, setSweeping] = useState<boolean>(false);

  const sweepDirRef = useRef<1 | -1>(1);

  const [sharedX, setSharedX] = useState<{ centerX: number; scaleX: number }>({
    centerX: 0.6,
    scaleX: 72,
  });
  const [topY, setTopY] = useState<{ centerY: number; scaleY: number }>({
    centerY: fn.yCenter,
    scaleY: 60,
  });
  const [bottomY, setBottomY] = useState<{ centerY: number; scaleY: number }>({
    centerY: fn.fyCenter,
    scaleY: 46,
  });

  useSceneBridge('riemann-ftc', {
    captureState: () => ({
      fnId,
      customExpr,
      method,
      n,
      xAxisUnit,
      a,
      b,
      x,
      dx,
      sharedX,
      topY,
      bottomY,
      autoParams: autoParams.configs,
    }),
    restoreState: (s) => {
      if (typeof s.fnId === 'string') setFnId(s.fnId);
      if (typeof s.customExpr === 'string') setCustomExpr(s.customExpr);
      if (s.method === 'left' || s.method === 'right' || s.method === 'midpoint' || s.method === 'trapezoid') {
        setMethod(s.method);
      }
      if (typeof s.n === 'number') setN(s.n);
      if (s.xAxisUnit === 'number' || s.xAxisUnit === 'pi') setXAxisUnit(s.xAxisUnit);
      if (typeof s.a === 'number') setA(s.a);
      if (typeof s.b === 'number') setB(s.b);
      if (typeof s.x === 'number') setX(s.x);
      if (typeof s.dx === 'number') setDx(s.dx);
      if (s.sharedX && typeof s.sharedX === 'object') setSharedX(s.sharedX as { centerX: number; scaleX: number });
      if (s.topY && typeof s.topY === 'object') setTopY(s.topY as { centerY: number; scaleY: number });
      if (s.bottomY && typeof s.bottomY === 'object') setBottomY(s.bottomY as { centerY: number; scaleY: number });
      if (s.autoParams) autoParams.importConfigs(s.autoParams);
    },
  });

  // Precompute prefix-sum lookup table for F(t) = ∫_{domain[0]}^t f(u) du in O(1) during draw
  const antiderivativeTable = useMemo(() => {
    const [dMin, dMax] = fn.domain;
    const steps = 480;
    const h = (dMax - dMin) / steps;
    const prefix = new Float64Array(steps + 1);
    prefix[0] = 0;

    if (fn.exactF) {
      const f0 = fn.exactF(dMin);
      for (let i = 1; i <= steps; i++) {
        prefix[i] = fn.exactF(dMin + i * h) - f0;
      }
    } else {
      for (let i = 0; i < steps; i++) {
        const x0 = dMin + i * h;
        const xm = x0 + 0.5 * h;
        const x1 = x0 + h;
        const f0 = fn.f(x0);
        const fm = fn.f(xm);
        const f1 = fn.f(x1);
        const delta =
          Number.isFinite(f0) && Number.isFinite(fm) && Number.isFinite(f1)
            ? (h / 6) * (f0 + 4 * fm + f1)
            : 0;
        prefix[i + 1] = prefix[i] + delta;
      }
    }

    const evalFromDomainStart = (t: number): number => {
      if (fn.exactF) {
        return fn.exactF(t) - fn.exactF(dMin);
      }
      const clamped = Math.max(dMin, Math.min(dMax, t));
      const pos = ((clamped - dMin) / (dMax - dMin)) * steps;
      const idx = Math.min(steps - 1, Math.max(0, Math.floor(pos)));
      const frac = pos - idx;
      return prefix[idx] + (prefix[idx + 1] - prefix[idx]) * frac;
    };

    return { dMin, dMax, evalFromDomainStart };
  }, [fn]);

  const evalAccumulation = useCallback(
    (t: number) => antiderivativeTable.evalFromDomainStart(t) - antiderivativeTable.evalFromDomainStart(a),
    [antiderivativeTable, a],
  );

  // Smooth FTC sweep animation of x across [a, b - dx]
  useEffect(() => {
    if (!sweeping) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setX((prev) => {
        const minX = fn.domain[0];
        const maxX = Math.max(minX + 0.05, fn.domain[1] - dx);
        const lo = Math.max(minX, Math.min(a, maxX));
        const hi = Math.min(maxX, Math.max(b - dx, lo + 0.05));
        const next = prev + dt * 1.15 * sweepDirRef.current;
        if (next >= hi) {
          sweepDirRef.current = -1;
          return hi;
        }
        if (next <= lo) {
          sweepDirRef.current = 1;
          return lo;
        }
        return next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [sweeping, fn.domain, a, b, dx]);

  const riemann = useMemo(
    () => computeRiemannSum(fn, a, b, n, method),
    [fn, a, b, n, method],
  );

  const ftc = useMemo(() => computeFtcState(fn, a, x, dx), [fn, a, x, dx]);

  const handleSelectFunction = useCallback((id: string) => {
    setSweeping(false);
    setFnId(id);
    if (id === 'custom') {
      setA(-1.0);
      setB(3.0);
      setX(1.2);
      setSharedX({ centerX: 1.0, scaleX: 72 });
      setTopY({ centerY: 0.8, scaleY: 60 });
      setBottomY({ centerY: 1.4, scaleY: 46 });
      return;
    }
    const nextFn = getIntegrationFunction(id);
    setA(nextFn.defaultA);
    setB(nextFn.defaultB);
    setX(nextFn.defaultX);
    setSharedX({ centerX: 0.5 * (nextFn.defaultA + nextFn.defaultB), scaleX: 72 });
    setTopY({ centerY: nextFn.yCenter, scaleY: 60 });
    setBottomY({ centerY: nextFn.fyCenter, scaleY: 46 });
  }, []);

  const handleReset = useCallback(() => {
    setSweeping(false);
    setMethod('midpoint');
    setN(16);
    setA(fn.defaultA);
    setB(fn.defaultB);
    setX(fn.defaultX);
    setDx(0.35);
    setSharedX({ centerX: 0.5 * (fn.defaultA + fn.defaultB), scaleX: 72 });
    setTopY({ centerY: fn.yCenter, scaleY: 60 });
    setBottomY({ centerY: fn.fyCenter, scaleY: 46 });
  }, [fn]);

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
    setSharedX({ centerX: 0.5 * (fn.defaultA + fn.defaultB), scaleX: 72 });
    setTopY({ centerY: fn.yCenter, scaleY: 60 });
    setBottomY({ centerY: fn.fyCenter, scaleY: 46 });
  }, [fn]);

  const drawTop = useCallback(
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
      helpers.drawAxes({ xLabel: 'x', yLabel: 'f(x)' });

      // Draw Riemann rectangles / trapezoids
      const posFill = theme.isDark ? 'rgba(56, 189, 248, 0.25)' : 'rgba(37, 99, 235, 0.18)';
      const posStroke = theme.isDark ? 'rgba(56, 189, 248, 0.72)' : 'rgba(37, 99, 235, 0.65)';
      const negFill = theme.isDark ? 'rgba(251, 113, 133, 0.26)' : 'rgba(225, 29, 72, 0.18)';
      const negStroke = theme.isDark ? 'rgba(251, 113, 133, 0.75)' : 'rgba(225, 29, 72, 0.65)';

      ctx.save();
      for (const slice of riemann.slices) {
        const isPos = slice.signedArea >= 0;
        ctx.fillStyle = isPos ? posFill : negFill;
        ctx.strokeStyle = isPos ? posStroke : negStroke;
        ctx.lineWidth = n > 80 ? 0.6 : 1.1;

        if (method === 'trapezoid') {
          const p00 = helpers.toScreen(slice.x0, 0);
          const p01 = helpers.toScreen(slice.x0, slice.y0);
          const p11 = helpers.toScreen(slice.x1, slice.y1);
          const p10 = helpers.toScreen(slice.x1, 0);
          ctx.beginPath();
          ctx.moveTo(p00.x, p00.y);
          ctx.lineTo(p01.x, p01.y);
          ctx.lineTo(p11.x, p11.y);
          ctx.lineTo(p10.x, p10.y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          const p00 = helpers.toScreen(slice.x0, 0);
          const p11 = helpers.toScreen(slice.x1, slice.height);
          const left = Math.min(p00.x, p11.x);
          const top = Math.min(p00.y, p11.y);
          const rectW = Math.abs(p11.x - p00.x);
          const rectH = Math.abs(p11.y - p00.y);
          ctx.fillRect(left, top, rectW, rectH);
          ctx.strokeRect(left, top, rectW, rectH);
        }
      }
      ctx.restore();

      // Highlight FTC incremental strip [x, x + dx] in amber
      const stripEnd = x + ftc.dx;
      const samples = 24;
      ctx.save();
      ctx.beginPath();
      const baseStart = helpers.toScreen(x, 0);
      ctx.moveTo(baseStart.x, baseStart.y);
      for (let i = 0; i <= samples; i++) {
        const sx = x + (i / samples) * ftc.dx;
        const p = helpers.toScreen(sx, fn.f(sx));
        ctx.lineTo(p.x, p.y);
      }
      const baseEnd = helpers.toScreen(stripEnd, 0);
      ctx.lineTo(baseEnd.x, baseEnd.y);
      ctx.closePath();
      ctx.fillStyle = theme.isDark ? 'rgba(251, 191, 36, 0.38)' : 'rgba(217, 119, 6, 0.28)';
      ctx.fill();
      ctx.strokeStyle = theme.accentAmber;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      // Function curve
      helpers.drawFunction(fn.f, theme.primary, 2.7, {
        xMin: Math.max(bounds.xMin, fn.domain[0]),
        xMax: Math.min(bounds.xMax, fn.domain[1]),
      });

      // Vertical markers for a, b, x, x+dx
      helpers.drawSegment(a, bounds.yMin, a, bounds.yMax, theme.accentCyan, 1.3, [4, 4]);
      helpers.drawSegment(b, bounds.yMin, b, bounds.yMax, theme.accentCyan, 1.3, [4, 4]);
      helpers.drawSegment(x, bounds.yMin, x, bounds.yMax, theme.accentAmber, 1.5, [3, 3]);
      helpers.drawPoint(x, ftc.fx, theme.accentEmerald, 5.5);

      helpers.drawScreenLabel(
        `被积函数 f(x) · 黎曼分割 n=${n}`,
        14,
        20,
        theme.tickText,
        { font: '600 11px system-ui, sans-serif', bg: false },
      );
    },
    [fn, riemann.slices, method, n, a, b, x, ftc.dx, ftc.fx],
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
      helpers.drawAxes({ xLabel: 'x', yLabel: 'F(x)' });

      // Alignment guides
      helpers.drawSegment(a, bounds.yMin, a, bounds.yMax, theme.muted, 1.1, [3, 4]);
      helpers.drawSegment(x, bounds.yMin, x, bounds.yMax, theme.accentAmber, 1.3, [3, 3]);

      // Plot precomputed accumulation curve F(t) = ∫_a^t f(u) du
      const xStart = Math.max(bounds.xMin, antiderivativeTable.dMin);
      const xEnd = Math.min(bounds.xMax, antiderivativeTable.dMax);
      if (xStart < xEnd) {
        helpers.drawFunction(evalAccumulation, theme.accentViolet, 2.6, {
          xMin: xStart,
          xMax: xEnd,
        });
      }

      // Tangent line at (x, F(x)) with slope f(x)
      helpers.drawFunction(
        (t) => ftc.Fx + ftc.fx * (t - x),
        theme.accentEmerald,
        1.8,
        { samples: 16 },
      );

      // Secant line between (x, F(x)) and (x + dx, F(x + dx))
      helpers.drawSegment(
        x,
        ftc.Fx,
        x + ftc.dx,
        ftc.FxPlusDx,
        theme.accentAmber,
        2.1,
        [5, 3],
      );

      // Δx / ΔF triangle
      helpers.drawSegment(x, ftc.Fx, x + ftc.dx, ftc.Fx, theme.accentCyan, 1.5, [3, 3]);
      helpers.drawSegment(
        x + ftc.dx,
        ftc.Fx,
        x + ftc.dx,
        ftc.FxPlusDx,
        theme.accentRose,
        1.5,
        [3, 3],
      );

      helpers.drawPoint(x, ftc.Fx, theme.accentEmerald, 5.8);
      helpers.drawPoint(x + ftc.dx, ftc.FxPlusDx, theme.accentAmber, 5.5);
      helpers.drawLabel('F(x)', x, ftc.Fx, theme.accentEmerald, {
        offsetX: -12,
        offsetY: -12,
        align: 'right',
        font: '600 11px ui-monospace, monospace',
      });
    },
    [a, x, antiderivativeTable, evalAccumulation, ftc],
  );

  const maxAllowedX = Math.max(fn.domain[0] + 0.05, fn.domain[1] - dx);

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
              testId="riemann-top-canvas"
              toolbarExtra={
                <button
                  type="button"
                  onClick={() => setSweeping((p) => !p)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                    sweeping
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {sweeping ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {sweeping ? '暂停' : '扫描 x'}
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
              testId="riemann-bottom-canvas"
            />
            <div className="pointer-events-none absolute left-3 top-2 rounded-md border border-[var(--border-subtle)]/70 bg-[var(--bg-surface)]/85 px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] backdrop-blur">
              累积面积函数 <MathFormula latex="F(x) = \int_a^x f(t)\,dt" /> · 切线斜率 <MathFormula latex="F'(x) = f(x)" />
            </div>
          </div>
        </div>
      }
      controls={
        <>
          <div className="grid grid-cols-2 gap-1.5">
            {INTEGRATION_FUNCTIONS.map((item) => (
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
                id="riemann-custom-expr"
                label="自定义被积函数 f(x)"
                value={customExpr}
                onChange={setCustomExpr}
                latexPreview={parsedCustom.ok ? `f(x) = ${parsedCustom.expr.latex}` : null}
                error={parsedCustom.ok ? null : parsedCustom.error}
                activeVariables={['x']}
              />
              <AutoParamSliders controller={autoParams} />
            </div>
          )}

          <div className="grid grid-cols-4 gap-1">
            {METHOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMethod(opt.id)}
                className={`rounded-lg border px-1.5 py-1 text-[11px] font-medium transition ${
                  method === opt.id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <SliderControl
            id="riemann-n"
            label="分割数"
            symbol="n"
            value={n}
            min={1}
            max={200}
            step={1}
            valueLabel={`${n}`}
            accentColor="#2563eb"
            onChange={setN}
          />

          <div className="flex flex-wrap gap-1">
            {N_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setN(preset)}
                className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition ${
                  n === preset
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                n={preset}
              </button>
            ))}
          </div>

          <SliderControl
            id="riemann-a"
            label="积分下限"
            symbol="a"
            value={a}
            min={fn.domain[0]}
            max={fn.domain[1] - MIN_AB_GAP}
            step={xAxisUnit === 'pi' ? Math.PI / 12 : 0.05}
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
              const nextA = Math.min(val, b - MIN_AB_GAP);
              setA(nextA);
            }}
          />

          <SliderControl
            id="riemann-b"
            label="积分上限"
            symbol="b"
            value={b}
            min={fn.domain[0] + MIN_AB_GAP}
            max={fn.domain[1]}
            step={xAxisUnit === 'pi' ? Math.PI / 12 : 0.05}
            snapStep={xAxisUnit === 'pi' ? Math.PI / 12 : undefined}
            editDecimals={2}
            valueLabel={b.toFixed(2)}
            valueExtra={
              xAxisUnit === 'pi' ? (
                <MathFormula latex={`b ${formatRadianBoundLatex(b).startsWith('\\approx') ? '' : '= '}${formatRadianBoundLatex(b)}`} className="text-[11px]" />
              ) : undefined
            }
            accentColor="#0891b2"
            onChange={(val) => {
              const nextB = Math.max(val, a + MIN_AB_GAP);
              setB(nextB);
            }}
          />

          <SliderControl
            id="riemann-x"
            label="积分上限动点"
            symbol="x"
            value={Math.min(x, maxAllowedX)}
            min={fn.domain[0]}
            max={maxAllowedX}
            step={xAxisUnit === 'pi' ? Math.PI / 12 : 0.02}
            snapStep={xAxisUnit === 'pi' ? Math.PI / 12 : undefined}
            editDecimals={2}
            valueLabel={x.toFixed(2)}
            valueExtra={
              xAxisUnit === 'pi' ? (
                <MathFormula latex={`x ${formatRadianBoundLatex(x).startsWith('\\approx') ? '' : '= '}${formatRadianBoundLatex(x)}`} className="text-[11px]" />
              ) : undefined
            }
            accentColor="#059669"
            onChange={(val) => {
              setSweeping(false);
              setX(val);
            }}
          />

          <SliderControl
            id="riemann-dx"
            label="微元宽度"
            symbol="Δx"
            value={dx}
            min={0.02}
            max={1.0}
            step={0.01}
            valueLabel={dx.toFixed(2)}
            accentColor="#d97706"
            onChange={(val) => {
              setDx(val);
              setX((prev) => Math.min(prev, Math.max(fn.domain[0], fn.domain[1] - val)));
            }}
          />

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => setSweeping((p) => !p)}
              className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                sweeping
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {sweeping ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {sweeping ? '暂停扫描' : '动画扫描 x'}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重置
            </button>
          </div>
        </>
      }
      formulas={
        <>
          <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
            <MathFormula latex={fn.latex} displayMode />
            {fn.antiderivativeLatex ? (
              <MathFormula latex={fn.antiderivativeLatex} displayMode />
            ) : (
              <div className="text-center text-[11px] text-[var(--text-muted)]">
                {fnId === 'custom'
                  ? '自定义数值积分模式（采用自适应辛普森积分作为精确参考）'
                  : '采用 240 区间辛普森积分作为精确参考'}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <div className="text-[10px] text-[var(--text-muted)]">黎曼近似和 S<sub>n</sub></div>
              <div className="font-mono text-sm font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                {riemann.sum.toFixed(5)}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <div className="text-[10px] text-[var(--text-muted)]">定积分真值</div>
              <div className="font-mono text-sm font-bold text-violet-600 dark:text-violet-400 tabular-nums">
                {riemann.exact.toFixed(5)}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
            <MathFormula latex={`|S_{${n}} - I| = ${riemann.absError.toFixed(6)}`} />
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
            <MathFormula
              latex={`\\frac{\\Delta F}{\\Delta x} = \\frac{${ftc.deltaF.toFixed(4)}}{${ftc.dx.toFixed(2)}} = ${ftc.avgRate.toFixed(4)} \\approx f(x) = ${ftc.fx.toFixed(4)}`}
            />
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
            <MathFormula
              latex={`\\left|\\frac{\\Delta F}{\\Delta x} - f(x)\\right| = ${ftc.absDiff.toFixed(5)}`}
            />
          </div>
        </>
      }
      intuition={
        <>
          <p>
            上方以蓝色（正）与红色（负）矩形或梯形累加逼近有向面积 <MathFormula latex="\int_a^b f(x)\,dx" />；
            中点法与梯形法在光滑函数上的收敛阶通常显著高于左右端点矩形。
          </p>
          <p>
            微积分基本定理：金色微元条带面积 <MathFormula latex="\Delta F \approx f(x)\Delta x" />，
            即下方累积函数 <MathFormula latex="F(x)" /> 的割线斜率在 <MathFormula latex="\Delta x \to 0" /> 时收敛到高度 <MathFormula latex="f(x)" />。
          </p>
        </>
      }
    />
  );
}
