import { useCallback, useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { AutoParamSliders, FormulaInput, useAutoParams } from '../components/FormulaInput';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import type { DrawHelpers } from '../engines/canvas2d/draw';
import { formatRadianBoundLatex } from '../math/angleFormat';
import { parseExpression } from '../math/expression';
import {
  EPSILON_DELTA_PRESETS,
  SQUEEZE_PRESETS,
  checkEpsilonDelta,
} from '../math/limits';

type LimitTab = 'eps_delta' | 'squeeze';

export default function EpsilonDeltaSqueezeLab() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<LimitTab>('eps_delta');
  const [xAxisUnit, setXAxisUnit] = useState<'number' | 'pi'>('number');

  // --- ε-δ state ---
  const [edPresetId, setEdPresetId] = useState<string>('removable');
  const [edExpr, setEdExpr] = useState<string>('(x^2 - 1)/(x - 1)');
  const [x0, setX0] = useState<number>(1);
  const [limitA, setLimitA] = useState<number>(2);
  const [eps, setEps] = useState<number>(0.4);
  const [delta, setDelta] = useState<number>(0.35);
  const [edVp, setEdVp] = useState<Viewport2D>({
    centerX: 1,
    centerY: 2,
    scaleX: 110,
    scaleY: 110,
  });

  const parsedEd = useMemo(() => parseExpression(edExpr, { variables: ['x'] }), [edExpr]);
  const edAutoParams = useAutoParams(
    parsedEd.ok ? parsedEd.expr.params : [],
    parsedEd.ok && tab === 'eps_delta',
  );
  const edParamVals = edAutoParams.values;
  const edEval = useCallback(
    (x: number) =>
      parsedEd.ok ? parsedEd.expr.evaluate({ ...edParamVals, x }) : Number.NaN,
    [parsedEd, edParamVals],
  );

  const edCheck = useMemo(
    () => checkEpsilonDelta(edEval, x0, limitA, eps, delta, 200),
    [edEval, x0, limitA, eps, delta],
  );

  // --- Squeeze state ---
  const [sqPresetId, setSqPresetId] = useState<string>('x2sin');
  const [gExpr, setGExpr] = useState<string>('-x^2');
  const [fExpr, setFExpr] = useState<string>('x^2 * sin(1/x)');
  const [hExpr, setHExpr] = useState<string>('x^2');
  const [sqX0, setSqX0] = useState<number>(0);
  const [sqVp, setSqVp] = useState<Viewport2D>({
    centerX: 0,
    centerY: 0,
    scaleX: 210,
    scaleY: 160,
  });

  useSceneBridge('epsilon-delta-squeeze', {
    captureState: () => ({
      tab,
      xAxisUnit,
      edPresetId,
      edExpr,
      x0,
      limitA,
      eps,
      delta,
      edVp,
      sqPresetId,
      gExpr,
      fExpr,
      hExpr,
      sqX0,
      sqVp,
      autoParams: edAutoParams.configs,
    }),
    restoreState: (s) => {
      if (s.tab === 'eps_delta' || s.tab === 'squeeze') setTab(s.tab);
      if (s.xAxisUnit === 'number' || s.xAxisUnit === 'pi') setXAxisUnit(s.xAxisUnit);
      if (typeof s.edPresetId === 'string') setEdPresetId(s.edPresetId);
      if (typeof s.edExpr === 'string') setEdExpr(s.edExpr);
      if (typeof s.x0 === 'number') setX0(s.x0);
      if (typeof s.limitA === 'number') setLimitA(s.limitA);
      if (typeof s.eps === 'number') setEps(s.eps);
      if (typeof s.delta === 'number') setDelta(s.delta);
      if (s.edVp && typeof s.edVp === 'object') setEdVp(s.edVp as Viewport2D);
      if (typeof s.sqPresetId === 'string') setSqPresetId(s.sqPresetId);
      if (typeof s.gExpr === 'string') setGExpr(s.gExpr);
      if (typeof s.fExpr === 'string') setFExpr(s.fExpr);
      if (typeof s.hExpr === 'string') setHExpr(s.hExpr);
      if (typeof s.sqX0 === 'number') setSqX0(s.sqX0);
      if (s.sqVp && typeof s.sqVp === 'object') setSqVp(s.sqVp as Viewport2D);
      if (s.autoParams) edAutoParams.importConfigs(s.autoParams);
    },
  });

  const parsedG = useMemo(() => parseExpression(gExpr, { variables: ['x'] }), [gExpr]);
  const parsedF = useMemo(() => parseExpression(fExpr, { variables: ['x'] }), [fExpr]);
  const parsedH = useMemo(() => parseExpression(hExpr, { variables: ['x'] }), [hExpr]);

  const gEval = useCallback((x: number) => (parsedG.ok ? parsedG.expr.evaluate({ x }) : Number.NaN), [parsedG]);
  const fEval = useCallback((x: number) => (parsedF.ok ? parsedF.expr.evaluate({ x }) : Number.NaN), [parsedF]);
  const hEval = useCallback((x: number) => (parsedH.ok ? parsedH.expr.evaluate({ x }) : Number.NaN), [parsedH]);

  const squeezeCheck = useMemo(() => {
    let ok = true;
    for (let i = -80; i <= 80; i++) {
      const tx = sqX0 + (i / 80) * 0.8;
      if (Math.abs(tx - sqX0) < 1e-4) continue;
      const gv = gEval(tx);
      const fv = fEval(tx);
      const hv = hEval(tx);
      if (Number.isFinite(gv) && Number.isFinite(fv) && Number.isFinite(hv)) {
        if (fv < gv - 1e-4 || fv > hv + 1e-4) {
          ok = false;
          break;
        }
      }
    }
    return ok;
  }, [gEval, fEval, hEval, sqX0]);

  const applyEdPreset = (id: string) => {
    const p = EPSILON_DELTA_PRESETS.find((item) => item.id === id);
    if (!p) return;
    setEdPresetId(id);
    setEdExpr(p.expr);
    setX0(p.x0);
    setLimitA(p.limitA);
    setEps(p.eps);
    setDelta(p.delta);
    setEdVp({
      centerX: 0.5 * (p.xRange[0] + p.xRange[1]),
      centerY: 0.5 * (p.yRange[0] + p.yRange[1]),
      scaleX: 460 / (p.xRange[1] - p.xRange[0]),
      scaleY: 380 / (p.yRange[1] - p.yRange[0]),
    });
  };

  const applySqPreset = (id: string) => {
    const p = SQUEEZE_PRESETS.find((item) => item.id === id);
    if (!p) return;
    setSqPresetId(id);
    setGExpr(p.gExpr);
    setFExpr(p.fExpr);
    setHExpr(p.hExpr);
    setSqX0(p.x0);
    setSqVp({
      centerX: 0.5 * (p.xRange[0] + p.xRange[1]),
      centerY: 0.5 * (p.yRange[0] + p.yRange[1]),
      scaleX: 480 / (p.xRange[1] - p.xRange[0]),
      scaleY: 380 / (p.yRange[1] - p.yRange[0]),
    });
  };

  const drawEpsDelta = useCallback(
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

      // Green horizontal ε-band: (A - ε, A + ε)
      const epsTop = helpers.toScreen(0, limitA + eps).y;
      const epsBot = helpers.toScreen(0, limitA - eps).y;
      ctx.save();
      ctx.fillStyle = theme.isDark ? 'rgba(52, 211, 153, 0.16)' : 'rgba(16, 185, 129, 0.14)';
      ctx.fillRect(0, Math.min(epsTop, epsBot), width, Math.abs(epsBot - epsTop));
      ctx.restore();
      helpers.drawSegment(bounds.xMin, limitA + eps, bounds.xMax, limitA + eps, theme.accentEmerald, 1.3, [5, 4]);
      helpers.drawSegment(bounds.xMin, limitA - eps, bounds.xMax, limitA - eps, theme.accentEmerald, 1.3, [5, 4]);
      helpers.drawSegment(bounds.xMin, limitA, bounds.xMax, limitA, theme.accentEmerald, 1.2);

      // Blue vertical δ-neighborhood: (x0 - δ, x0 + δ)
      const dLeft = helpers.toScreen(x0 - delta, 0).x;
      const dRight = helpers.toScreen(x0 + delta, 0).x;
      ctx.save();
      ctx.fillStyle = theme.isDark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(37, 99, 235, 0.11)';
      ctx.fillRect(Math.min(dLeft, dRight), 0, Math.abs(dRight - dLeft), height);
      ctx.restore();
      helpers.drawSegment(x0 - delta, bounds.yMin, x0 - delta, bounds.yMax, theme.primary, 1.3, [5, 4]);
      helpers.drawSegment(x0 + delta, bounds.yMin, x0 + delta, bounds.yMax, theme.primary, 1.3, [5, 4]);

      // Target box border highlight
      ctx.save();
      ctx.strokeStyle = edCheck.allInside ? theme.accentEmerald : theme.accentRose;
      ctx.lineWidth = 2;
      ctx.strokeRect(
        Math.min(dLeft, dRight),
        Math.min(epsTop, epsBot),
        Math.abs(dRight - dLeft),
        Math.abs(epsBot - epsTop),
      );
      ctx.restore();

      // Plot f(x) with higher density around x0
      helpers.drawFunction(edEval, theme.primary, 2.4, { samples: Math.max(520, width) });

      // Highlight violating points outside ε-band in red
      const step = Math.max(1, Math.floor(edCheck.violations.length / 40));
      for (let i = 0; i < edCheck.violations.length; i += step) {
        const pt = edCheck.violations[i];
        helpers.drawPoint(pt.x, pt.y, theme.accentRose, 3.6, theme.background, 1);
      }

      // Hollow target point (x0, A)
      helpers.drawPoint(x0, limitA, theme.background, 5.5, edCheck.allInside ? theme.accentEmerald : theme.accentRose, 2.4);
      helpers.drawLabel(`(x₀, A) = (${x0.toFixed(2)}, ${limitA.toFixed(2)})`, x0, limitA, theme.accentEmerald, {
        offsetX: 10,
        offsetY: -12,
        font: '600 11px ui-monospace, monospace',
      });

      helpers.drawScreenLabel(
        '绿带: (A−ε, A+ε) · 蓝带: 去心邻域 0 < |x−x₀| < δ',
        14,
        20,
        theme.tickText,
        { font: '600 11px system-ui, sans-serif', bg: false },
      );
    },
    [edEval, x0, limitA, eps, delta, edCheck],
  );

  const drawSqueeze = useCallback(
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

      // Shaded envelope between g(x) and h(x)
      const samples = 240;
      const step = (bounds.xMax - bounds.xMin) / samples;
      ctx.save();
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= samples; i++) {
        const x = bounds.xMin + i * step;
        const y = hEval(x);
        if (!Number.isFinite(y)) continue;
        const pt = helpers.toScreen(x, y);
        if (!started) {
          ctx.moveTo(pt.x, pt.y);
          started = true;
        } else {
          ctx.lineTo(pt.x, pt.y);
        }
      }
      for (let i = samples; i >= 0; i--) {
        const x = bounds.xMin + i * step;
        const y = gEval(x);
        if (!Number.isFinite(y)) continue;
        const pt = helpers.toScreen(x, y);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      ctx.fillStyle = theme.isDark ? 'rgba(52, 211, 153, 0.14)' : 'rgba(5, 150, 105, 0.10)';
      ctx.fill();
      ctx.restore();

      helpers.drawFunction(hEval, theme.accentEmerald, 2.2, { dash: [6, 4] });
      helpers.drawFunction(gEval, theme.accentCyan, 2.2, { dash: [6, 4] });
      helpers.drawFunction(fEval, theme.accentRose, 2.3, { samples: 680 });

      helpers.drawSegment(sqX0, bounds.yMin, sqX0, bounds.yMax, theme.muted, 1.1, [3, 4]);
      const limG = gEval(sqX0 + 1e-4);
      if (Number.isFinite(limG)) {
        helpers.drawPoint(sqX0, limG, theme.accentAmber, 6);
      }

      helpers.drawScreenLabel(
        '上界 h(x) 绿虚线 · 下界 g(x) 青虚线 · 目标 f(x) 红实线',
        14,
        20,
        theme.tickText,
        { font: '600 11px system-ui, sans-serif', bg: false },
      );
    },
    [gEval, fEval, hEval, sqX0],
  );

  const activeEdPreset = EPSILON_DELTA_PRESETS.find((p) => p.id === edPresetId);
  const activeSqPreset = SQUEEZE_PRESETS.find((p) => p.id === sqPresetId);

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
              <button
                type="button"
                onClick={() => setTab('eps_delta')}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                  tab === 'eps_delta'
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                ε-δ 严格定义
              </button>
              <button
                type="button"
                onClick={() => setTab('squeeze')}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                  tab === 'squeeze'
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                夹逼准则
              </button>
            </div>
            <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">
              {tab === 'eps_delta' ? '检验去心 δ 邻域是否完整落入 ε 误差带' : '上下界同步逼近锁定中心极限'}
            </span>
          </div>

          <div className="relative min-h-0 flex-1">
            {tab === 'eps_delta' ? (
              <Canvas2D
                initialViewport={edVp}
                viewport={edVp}
                onViewportChange={setEdVp}
                isDark={isDark}
                showPiToggle
                xAxisUnit={xAxisUnit}
                onXAxisUnitChange={setXAxisUnit}
                onDraw={drawEpsDelta}
                testId="epsilon-delta-canvas"
              />
            ) : (
              <Canvas2D
                initialViewport={sqVp}
                viewport={sqVp}
                onViewportChange={setSqVp}
                isDark={isDark}
                showPiToggle
                xAxisUnit={xAxisUnit}
                onXAxisUnitChange={setXAxisUnit}
                onDraw={drawSqueeze}
                testId="squeeze-canvas"
              />
            )}
          </div>
        </div>
      }
      controls={
        tab === 'eps_delta' ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              {EPSILON_DELTA_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyEdPreset(p.id)}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                    edPresetId === p.id && edExpr === p.expr
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                  }`}
                >
                  {p.name}
                </button>
              ))}
            </div>

            <FormulaInput
              id="ed-expr"
              label="目标函数 f(x)"
              value={edExpr}
              onChange={(v) => {
                setEdPresetId('custom');
                setEdExpr(v);
              }}
              latexPreview={parsedEd.ok ? `f(x) = ${parsedEd.expr.latex}` : null}
              error={parsedEd.ok ? null : parsedEd.error}
              activeVariables={['x']}
            />
            <AutoParamSliders controller={edAutoParams} />

            <SliderControl
              id="ed-x0"
              label="趋近点"
              symbol={<span>x<sub>0</sub></span>}
              value={x0}
              min={-3}
              max={3}
              step={xAxisUnit === 'pi' ? Math.PI / 12 : 0.05}
              snapStep={xAxisUnit === 'pi' ? Math.PI / 12 : undefined}
              editDecimals={2}
              valueLabel={x0.toFixed(2)}
              valueExtra={
                xAxisUnit === 'pi' ? (
                  <MathFormula latex={`x_0 ${formatRadianBoundLatex(x0).startsWith('\\approx') ? '' : '= '}${formatRadianBoundLatex(x0)}`} className="text-[11px]" />
                ) : undefined
              }
              accentColor="#2563eb"
              onChange={setX0}
            />
            <SliderControl
              id="ed-a"
              label="候选极限"
              symbol="A"
              value={limitA}
              min={-3}
              max={4}
              step={0.05}
              valueLabel={limitA.toFixed(2)}
              accentColor="#059669"
              onChange={setLimitA}
            />
            <SliderControl
              id="ed-eps"
              label="误差容限"
              symbol="ε"
              value={eps}
              min={0.05}
              max={1.5}
              step={0.02}
              valueLabel={eps.toFixed(2)}
              accentColor="#10b981"
              onChange={setEps}
            />
            <SliderControl
              id="ed-delta"
              label="邻域半径"
              symbol="δ"
              value={delta}
              min={0.01}
              max={1.2}
              step={0.01}
              valueLabel={delta.toFixed(2)}
              accentColor="#3b82f6"
              onChange={setDelta}
            />

            <button
              type="button"
              disabled={edCheck.suggestedDelta === null}
              onClick={() => {
                if (edCheck.suggestedDelta !== null) setDelta(edCheck.suggestedDelta);
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              {edCheck.suggestedDelta !== null
                ? `一键套用建议 δ = ${edCheck.suggestedDelta}`
                : '当前 ε 下未找到可行 δ（极限可能不存在）'}
            </button>

            <div
              className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                edCheck.allInside
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              {edCheck.allInside
                ? `满足条件！去心邻域内全部 ${edCheck.testedCount} 个采样点均落入绿色 ε 带。`
                : `存在越界点：${edCheck.violationCount} / ${edCheck.testedCount} 个采样点溢出 ε 带（已标红）。`}
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-1.5">
              {SQUEEZE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applySqPreset(p.id)}
                  className={`rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition ${
                    sqPresetId === p.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                  }`}
                >
                  {p.name}
                </button>
              ))}
            </div>

            <FormulaInput
              id="sq-h"
              label="上界函数 h(x)"
              value={hExpr}
              onChange={(v) => {
                setSqPresetId('custom');
                setHExpr(v);
              }}
              latexPreview={parsedH.ok ? `h(x) = ${parsedH.expr.latex}` : null}
              error={parsedH.ok ? null : parsedH.error}
            />
            <FormulaInput
              id="sq-f"
              label="目标函数 f(x)"
              value={fExpr}
              onChange={(v) => {
                setSqPresetId('custom');
                setFExpr(v);
              }}
              latexPreview={parsedF.ok ? `f(x) = ${parsedF.expr.latex}` : null}
              error={parsedF.ok ? null : parsedF.error}
            />
            <FormulaInput
              id="sq-g"
              label="下界函数 g(x)"
              value={gExpr}
              onChange={(v) => {
                setSqPresetId('custom');
                setGExpr(v);
              }}
              latexPreview={parsedG.ok ? `g(x) = ${parsedG.expr.latex}` : null}
              error={parsedG.ok ? null : parsedG.error}
            />
            <SliderControl
              id="sq-x0"
              label="考察点"
              symbol={<span>x<sub>0</sub></span>}
              value={sqX0}
              min={-2}
              max={2}
              step={xAxisUnit === 'pi' ? Math.PI / 12 : 0.05}
              snapStep={xAxisUnit === 'pi' ? Math.PI / 12 : undefined}
              editDecimals={2}
              valueLabel={sqX0.toFixed(2)}
              valueExtra={
                xAxisUnit === 'pi' ? (
                  <MathFormula latex={`x_0 ${formatRadianBoundLatex(sqX0).startsWith('\\approx') ? '' : '= '}${formatRadianBoundLatex(sqX0)}`} className="text-[11px]" />
                ) : undefined
              }
              accentColor="#d97706"
              onChange={setSqX0}
            />
            <div
              className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                squeezeCheck
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
              }`}
            >
              {squeezeCheck
                ? '邻域内校验通过：g(x) ≤ f(x) ≤ h(x)'
                : '当前邻域内部分位置未满足 g(x) ≤ f(x) ≤ h(x)'}
            </div>
          </>
        )
      }
      formulas={
        tab === 'eps_delta' ? (
          <>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula
                latex={String.raw`\begin{aligned} \forall \varepsilon > 0,\ \exists \delta > 0,\ & \\ 0 < |x - x_0| < \delta &\Rightarrow |f(x) - A| < \varepsilon \end{aligned}`}
                displayMode
              />
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
              <MathFormula
                latex={`0 < |x - ${x0.toFixed(2)}| < ${delta.toFixed(2)} \\Rightarrow |f(x) - ${limitA.toFixed(2)}| < ${eps.toFixed(2)}`}
              />
            </div>
          </>
        ) : (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
            <MathFormula
              latex="g(x) \le f(x) \le h(x),\ \lim g = \lim h = L \Rightarrow \lim f = L"
              displayMode
            />
          </div>
        )
      }
      intuition={
        tab === 'eps_delta' ? (
          <p>{activeEdPreset?.note ?? '先任意压窄绿色 ε 横带，再寻找足够小的蓝色 δ 纵带，使去心邻域内所有函数点都锁在矩形框内。'}</p>
        ) : (
          <p>{activeSqPreset?.note ?? '若中间函数在目标点附近振荡复杂，只要夹在两个收敛到同一极限的简单函数之间即可证明极限存在。'}</p>
        )
      }
    />
  );
}
