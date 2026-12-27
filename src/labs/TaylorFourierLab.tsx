import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { AutoParamSliders, FormulaInput, useAutoParams } from '../components/FormulaInput';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D, type Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import { createDrawHelpers, MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import {
  degToRad,
  formatDegAndRadLatex,
  formatDegBadgeLabel,
  formatRadAsPiFractionLatex,
  formatRadianBoundLatex,
  radToDeg,
} from '../math/angleFormat';
import {
  computeCobweb,
  computeConstantSeries,
  type ConstantSeriesKind,
} from '../math/cobweb';
import {
  adaptiveSimpson,
  computeTaylorJet,
  evaluateTaylorCoeffs,
  formatTaylorJetLatex,
  parseExpression,
} from '../math/expression';
import {
  FOURIER_WAVES,
  TAYLOR_FUNCTIONS,
  computeEpicycles,
  computeGibbsPeak,
  evaluateFourier,
  evaluateTaylor,
  formatTaylorPolynomialLatex,
  getFourierWave,
  getTaylorFunction,
  type FourierWaveId,
} from '../math/series';

type SeriesTab = 'taylor' | 'fourier' | 'constant';
type ConstantMode = 'series' | 'cobweb';

const DEFAULT_FOURIER_VP: Viewport2D = {
  centerX: 0,
  centerY: 0,
  scaleX: 60,
  scaleY: 60,
};

const COBWEB_PRESETS = [
  { label: 'Logistic', expr: 'k*x*(1 - x)', a0: 0.2 },
  { label: 'cos(x)', expr: 'cos(x)', a0: 0.2 },
  { label: '牛顿√2', expr: '0.5*(x + 2/x)', a0: 0.6 },
  { label: '线性收缩', expr: '0.6*x + 0.8', a0: -1.5 },
];

function getTaylorViewport(fnId: string): Viewport2D {
  if (fnId === 'exp') return { centerX: 0, centerY: 2.2, scaleX: 68, scaleY: 42 };
  if (fnId === 'inv1mx') return { centerX: 0, centerY: 1.0, scaleX: 95, scaleY: 54 };
  if (fnId === 'ln1p') return { centerX: 0.4, centerY: 0, scaleX: 92, scaleY: 72 };
  return { centerX: 0, centerY: 0, scaleX: 54, scaleY: 72 };
}

interface CustomFourierHarmonic {
  freq: number;
  an: number;
  bn: number;
}

function computeCustomFourierCoeffs(
  f: (x: number) => number,
  numTerms: number,
): { a0: number; harmonics: CustomFourierHarmonic[] } {
  const a0 = adaptiveSimpson(f, -Math.PI, Math.PI, 1e-4, 9) / Math.PI;
  const harmonics: CustomFourierHarmonic[] = [];
  for (let n = 1; n <= numTerms; n++) {
    const an =
      adaptiveSimpson((x) => f(x) * Math.cos(n * x), -Math.PI, Math.PI, 1e-4, 8) / Math.PI;
    const bn =
      adaptiveSimpson((x) => f(x) * Math.sin(n * x), -Math.PI, Math.PI, 1e-4, 8) / Math.PI;
    harmonics.push({
      freq: n,
      an: Number.isFinite(an) ? an : 0,
      bn: Number.isFinite(bn) ? bn : 0,
    });
  }
  return { a0: Number.isFinite(a0) ? a0 : 0, harmonics };
}

function evalCustomFourier(
  coeffs: { a0: number; harmonics: CustomFourierHarmonic[] },
  t: number,
): number {
  let sum = coeffs.a0 * 0.5;
  for (const h of coeffs.harmonics) {
    sum += h.an * Math.cos(h.freq * t) + h.bn * Math.sin(h.freq * t);
  }
  return sum;
}

export default function TaylorFourierLab() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<SeriesTab>('taylor');
  const [taylorXAxisUnit, setTaylorXAxisUnit] = useState<'number' | 'pi'>('number');

  // --- Taylor state ---
  const [taylorId, setTaylorId] = useState<string>('sin');
  const [customTaylorExpr, setCustomTaylorExpr] = useState<string>('exp(sin(x))');
  const parsedTaylor = useMemo(
    () => parseExpression(customTaylorExpr, { variables: ['x'] }),
    [customTaylorExpr],
  );
  const taylorAutoParams = useAutoParams(
    parsedTaylor.ok ? parsedTaylor.expr.params : [],
    parsedTaylor.ok && tab === 'taylor' && taylorId === 'custom',
  );
  const taylorParamVals = taylorAutoParams.values;
  const taylorFn = useMemo(() => getTaylorFunction(taylorId), [taylorId]);
  const [x0, setX0] = useState<number>(taylorFn.defaultCenter);
  const [order, setOrder] = useState<number>(5);
  const [probeX, setProbeX] = useState<number>(1.8);
  const [taylorVp, setTaylorVp] = useState<Viewport2D>(() => getTaylorViewport('sin'));

  // --- Fourier state ---
  const [waveId, setWaveId] = useState<FourierWaveId | 'custom'>('square');
  const [customFourierExpr, setCustomFourierExpr] = useState<string>('x / pi');
  const parsedFourier = useMemo(
    () => parseExpression(customFourierExpr, { variables: ['x'] }),
    [customFourierExpr],
  );
  const fourierAutoParams = useAutoParams(
    parsedFourier.ok ? parsedFourier.expr.params : [],
    parsedFourier.ok && tab === 'fourier' && waveId === 'custom',
  );
  const fourierParamVals = fourierAutoParams.values;
  const wave = useMemo(() => getFourierWave(waveId === 'custom' ? 'square' : waveId), [waveId]);
  const [numTerms, setNumTerms] = useState<number>(7);
  const [tPhase, setTPhase] = useState<number>(Math.PI / 3);
  const [playing, setPlaying] = useState<boolean>(false);
  const [gibbsZoom, setGibbsZoom] = useState<boolean>(false);

  // --- Constant Series & Cobweb state ---
  const [constMode, setConstMode] = useState<ConstantMode>('series');
  const [seriesKind, setSeriesKind] = useState<ConstantSeriesKind>('alternating_harmonic');
  const [seriesParam, setSeriesParam] = useState<number>(1.5);
  const [seriesMaxN, setSeriesMaxN] = useState<number>(30);
  const [cobwebExpr, setCobwebExpr] = useState<string>('cos(x)');
  const parsedCobweb = useMemo(
    () => parseExpression(cobwebExpr, { variables: ['x'] }),
    [cobwebExpr],
  );
  const cobwebAutoParams = useAutoParams(
    parsedCobweb.ok ? parsedCobweb.expr.params : [],
    parsedCobweb.ok && tab === 'constant' && constMode === 'cobweb',
  );
  const cobwebParamVals = cobwebAutoParams.values;
  const [cobwebA0, setCobwebA0] = useState<number>(0.2);
  const [cobwebSteps, setCobwebSteps] = useState<number>(18);
  const [cobwebVp, setCobwebVp] = useState<Viewport2D>({
    centerX: 0.7,
    centerY: 0.7,
    scaleX: 165,
    scaleY: 165,
  });
  const [hoveredSeriesBar, setHoveredSeriesBar] = useState<{
    idx: number;
    screenX: number;
    screenY: number;
  } | null>(null);

  useSceneBridge('taylor-fourier-series', {
    captureState: () => ({
      tab,
      taylorXAxisUnit,
      taylorId,
      customTaylorExpr,
      x0,
      order,
      probeX,
      taylorVp,
      waveId,
      customFourierExpr,
      numTerms,
      tPhase,
      gibbsZoom,
      constMode,
      seriesKind,
      seriesParam,
      seriesMaxN,
      cobwebExpr,
      cobwebA0,
      cobwebSteps,
      cobwebVp,
      taylorParams: taylorAutoParams.configs,
      fourierParams: fourierAutoParams.configs,
      cobwebParams: cobwebAutoParams.configs,
    }),
    restoreState: (s) => {
      setPlaying(false);
      if (s.tab === 'taylor' || s.tab === 'fourier' || s.tab === 'constant') setTab(s.tab);
      if (s.taylorXAxisUnit === 'number' || s.taylorXAxisUnit === 'pi') setTaylorXAxisUnit(s.taylorXAxisUnit);
      if (typeof s.taylorId === 'string') setTaylorId(s.taylorId);
      if (typeof s.customTaylorExpr === 'string') setCustomTaylorExpr(s.customTaylorExpr);
      if (typeof s.x0 === 'number') setX0(s.x0);
      if (typeof s.order === 'number') setOrder(s.order);
      if (typeof s.probeX === 'number') setProbeX(s.probeX);
      if (s.taylorVp && typeof s.taylorVp === 'object') setTaylorVp(s.taylorVp as Viewport2D);
      if (typeof s.waveId === 'string') setWaveId(s.waveId as FourierWaveId | 'custom');
      if (typeof s.customFourierExpr === 'string') setCustomFourierExpr(s.customFourierExpr);
      if (typeof s.numTerms === 'number') setNumTerms(s.numTerms);
      if (typeof s.tPhase === 'number') setTPhase(s.tPhase);
      if (typeof s.gibbsZoom === 'boolean') setGibbsZoom(s.gibbsZoom);
      if (s.constMode === 'series' || s.constMode === 'cobweb') setConstMode(s.constMode);
      if (typeof s.seriesKind === 'string') setSeriesKind(s.seriesKind as ConstantSeriesKind);
      if (typeof s.seriesParam === 'number') setSeriesParam(s.seriesParam);
      if (typeof s.seriesMaxN === 'number') setSeriesMaxN(s.seriesMaxN);
      if (typeof s.cobwebExpr === 'string') setCobwebExpr(s.cobwebExpr);
      if (typeof s.cobwebA0 === 'number') setCobwebA0(s.cobwebA0);
      if (typeof s.cobwebSteps === 'number') setCobwebSteps(s.cobwebSteps);
      if (s.cobwebVp && typeof s.cobwebVp === 'object') setCobwebVp(s.cobwebVp as Viewport2D);
      if (s.taylorParams) taylorAutoParams.importConfigs(s.taylorParams);
      if (s.fourierParams) fourierAutoParams.importConfigs(s.fourierParams);
      if (s.cobwebParams) cobwebAutoParams.importConfigs(s.cobwebParams);
    },
  });

  // Fourier animation
  useEffect(() => {
    if (!playing || tab !== 'fourier') return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setTPhase((prev) => {
        const next = prev + dt * 1.15;
        return next > Math.PI * 2 ? next - Math.PI * 2 : next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, tab]);

  const handleSelectTaylorFn = useCallback((id: string) => {
    setTaylorId(id);
    if (id === 'custom') {
      setX0(0);
      setOrder((o) => Math.min(10, o));
      setProbeX(1.0);
      setTaylorVp({ centerX: 0, centerY: 1.0, scaleX: 66, scaleY: 56 });
      return;
    }
    const next = getTaylorFunction(id);
    setX0(next.defaultCenter);
    setProbeX(
      Math.min(next.xRange[1] - 0.3, Math.max(next.xRange[0] + 0.3, next.defaultCenter + 0.8)),
    );
    setTaylorVp(getTaylorViewport(id));
  }, []);

  const handleResetTaylor = useCallback(() => {
    if (taylorId === 'custom') {
      setX0(0);
      setOrder(6);
      setProbeX(1.0);
      setTaylorVp({ centerX: 0, centerY: 1.0, scaleX: 66, scaleY: 56 });
      return;
    }
    setX0(taylorFn.defaultCenter);
    setOrder(5);
    setProbeX(
      Math.min(
        taylorFn.xRange[1] - 0.3,
        Math.max(taylorFn.xRange[0] + 0.3, taylorFn.defaultCenter + 1.2),
      ),
    );
    setTaylorVp(getTaylorViewport(taylorFn.id));
  }, [taylorId, taylorFn]);

  const handleResetFourier = useCallback(() => {
    setPlaying(false);
    setNumTerms(7);
    setTPhase(Math.PI / 3);
    setGibbsZoom(false);
  }, []);

  const customTaylorOrder = Math.min(10, order);
  const customTaylorCoeffs = useMemo(() => {
    if (taylorId !== 'custom' || !parsedTaylor.ok) return null;
    return computeTaylorJet(parsedTaylor.expr, x0, customTaylorOrder, taylorParamVals, 'x');
  }, [taylorId, parsedTaylor, x0, customTaylorOrder, taylorParamVals]);

  const taylorEvalF = useCallback(
    (xv: number) =>
      taylorId === 'custom'
        ? parsedTaylor.ok
          ? parsedTaylor.expr.evaluate({ ...taylorParamVals, x: xv })
          : Number.NaN
        : taylorFn.f(xv),
    [taylorId, parsedTaylor, taylorParamVals, taylorFn],
  );

  const taylorEvalP = useCallback(
    (xv: number) =>
      taylorId === 'custom'
        ? customTaylorCoeffs
          ? evaluateTaylorCoeffs(customTaylorCoeffs, x0, xv)
          : Number.NaN
        : evaluateTaylor(taylorFn, x0, order, xv),
    [taylorId, customTaylorCoeffs, x0, taylorFn, order],
  );

  const radius = taylorId === 'custom' ? null : taylorFn.radius(x0);
  const fxProbe = taylorEvalF(probeX);
  const pnProbe = taylorEvalP(probeX);
  const taylorError =
    Number.isFinite(fxProbe) && Number.isFinite(pnProbe) ? Math.abs(fxProbe - pnProbe) : null;
  const taylorPolyLatex = useMemo(() => {
    if (taylorId === 'custom') {
      return customTaylorCoeffs
        ? formatTaylorJetLatex(customTaylorCoeffs, x0, 6)
        : 'P_N(x) = \\text{（该点不可导或超定义域）}';
    }
    return formatTaylorPolynomialLatex(taylorFn, x0, order, 5);
  }, [taylorId, customTaylorCoeffs, x0, taylorFn, order]);

  const customFourierEval = useCallback(
    (xv: number) => {
      if (!parsedFourier.ok) return 0;
      const wrapped = ((((xv + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
      return parsedFourier.expr.evaluate({ ...fourierParamVals, x: wrapped });
    },
    [parsedFourier, fourierParamVals],
  );

  const customFourierCoeffs = useMemo(() => {
    if (waveId !== 'custom' || !parsedFourier.ok) return null;
    return computeCustomFourierCoeffs(customFourierEval, Math.min(18, numTerms));
  }, [waveId, parsedFourier.ok, customFourierEval, numTerms]);

  const gibbsPeak = useMemo(
    () => (waveId === 'custom' ? 0 : computeGibbsPeak(waveId, numTerms)),
    [waveId, numTerms],
  );
  const fourierCurrentVal = useMemo(() => {
    if (waveId === 'custom') {
      return customFourierCoeffs ? evalCustomFourier(customFourierCoeffs, tPhase) : 0;
    }
    return evaluateFourier(waveId, numTerms, tPhase);
  }, [waveId, customFourierCoeffs, numTerms, tPhase]);

  const constSeriesData = useMemo(
    () => computeConstantSeries(seriesKind, seriesParam, seriesMaxN),
    [seriesKind, seriesParam, seriesMaxN],
  );

  const cobwebEval = useCallback(
    (xv: number) =>
      parsedCobweb.ok ? parsedCobweb.expr.evaluate({ ...cobwebParamVals, x: xv }) : Number.NaN,
    [parsedCobweb, cobwebParamVals],
  );
  const cobwebData = useMemo(
    () => computeCobweb(cobwebEval, cobwebA0, cobwebSteps),
    [cobwebEval, cobwebA0, cobwebSteps],
  );

  const drawTaylor = useCallback(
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

      if (radius !== null) {
        const leftBound = x0 - radius;
        const rightBound = x0 + radius;
        const sLeft = Math.max(0, helpers.toScreen(leftBound, 0).x);
        const sRight = Math.min(width, helpers.toScreen(rightBound, 0).x);
        if (sRight > sLeft) {
          ctx.save();
          ctx.fillStyle = theme.isDark ? 'rgba(52, 211, 153, 0.11)' : 'rgba(5, 150, 105, 0.08)';
          ctx.fillRect(sLeft, 0, sRight - sLeft, height);
          ctx.restore();
        }
        helpers.drawSegment(leftBound, bounds.yMin, leftBound, bounds.yMax, theme.accentRose, 1.5, [6, 4]);
        helpers.drawSegment(rightBound, bounds.yMin, rightBound, bounds.yMax, theme.accentRose, 1.5, [6, 4]);
        helpers.drawScreenLabel(
          `收敛区间 (${leftBound.toFixed(2)}, ${rightBound.toFixed(2)})`,
          Math.max(12, sLeft + 6),
          42,
          theme.accentRose,
          { font: '600 11px ui-monospace, monospace' },
        );
      }

      helpers.drawFunction(taylorEvalF, theme.primary, 2.7);
      helpers.drawFunction(
        (xv) => {
          const val = taylorEvalP(xv);
          return Number.isFinite(val) && Math.abs(val) <= 500 ? val : Number.NaN;
        },
        theme.accentAmber,
        2.5,
      );

      const fx0 = taylorEvalF(x0);
      if (Number.isFinite(fx0)) {
        helpers.drawSegment(x0, bounds.yMin, x0, fx0, theme.muted, 1.1, [3, 4]);
        helpers.drawPoint(x0, fx0, theme.accentEmerald, 6);
        helpers.drawLabel(`x₀=${x0.toFixed(1)}`, x0, fx0, theme.accentEmerald, {
          offsetX: 8,
          offsetY: -12,
          font: '600 11px ui-monospace, monospace',
        });
      }

      if (Number.isFinite(fxProbe) && Number.isFinite(pnProbe)) {
        const clampedPn = Math.max(bounds.yMin - 2, Math.min(bounds.yMax + 2, pnProbe));
        helpers.drawSegment(probeX, fxProbe, probeX, clampedPn, theme.accentRose, 1.8, [4, 3]);
        helpers.drawPoint(probeX, fxProbe, theme.primary, 5);
        if (Math.abs(pnProbe) <= 50) {
          helpers.drawPoint(probeX, pnProbe, theme.accentAmber, 5);
        }
      }

      const shownOrder = taylorId === 'custom' ? customTaylorOrder : order;
      helpers.drawScreenLabel(
        `蓝色: 原函数 f(x) · 琥珀色: ${shownOrder} 阶泰勒多项式${taylorId === 'custom' ? '（自动微分）' : ''}`,
        14,
        20,
        theme.tickText,
        { font: '600 11px system-ui, sans-serif', bg: false },
      );
    },
    [radius, x0, taylorEvalF, taylorEvalP, fxProbe, pnProbe, probeX, taylorId, customTaylorOrder, order],
  );

  const drawFourier = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      _vp: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      const splitX = Math.max(220, Math.min(width * 0.39, 360));
      const circleCx = splitX * 0.5;
      const circleCy = height * 0.52;
      const unitR = Math.max(36, Math.min(splitX * 0.36, height * 0.32));

      ctx.save();
      ctx.strokeStyle = theme.gridMajor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(splitX, 14);
      ctx.lineTo(splitX, height - 14);
      ctx.stroke();
      ctx.restore();

      helpers.drawScreenLabel('旋转本轮矢量叠加', 14, 22, theme.tickText, {
        font: '600 11px system-ui, sans-serif',
        bg: false,
      });
      helpers.drawScreenLabel(
        waveId === 'custom'
          ? `自定义周期波形 · 数值积分 N = ${Math.min(18, numTerms)}`
          : gibbsZoom
            ? '波形面板 · 间断点局部放大（吉布斯过冲）'
            : `波形面板 · N = ${numTerms} 项叠加`,
        splitX + 18,
        22,
        theme.tickText,
        { font: '600 11px system-ui, sans-serif', bg: false },
      );

      ctx.save();
      ctx.strokeStyle = theme.axis;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(16, circleCy);
      ctx.lineTo(splitX - 16, circleCy);
      ctx.moveTo(circleCx, 44);
      ctx.lineTo(circleCx, height - 22);
      ctx.stroke();
      ctx.restore();

      let tipX = 0;
      let tipY = 0;
      if (waveId === 'custom' && customFourierCoeffs) {
        tipY = customFourierCoeffs.a0 * 0.5;
        for (const h of customFourierCoeffs.harmonics) {
          const sx = circleCx + tipX * unitR;
          const sy = circleCy - tipY * unitR;
          const amp = Math.hypot(h.an, h.bn);
          const angle = Math.atan2(h.an, h.bn);
          const ex = tipX + amp * Math.cos(h.freq * tPhase + angle);
          const ey = tipY + amp * Math.sin(h.freq * tPhase + angle);
          const rPx = amp * unitR;
          if (rPx >= 1.2) {
            ctx.save();
            ctx.strokeStyle = theme.isDark ? 'rgba(148, 163, 184, 0.32)' : 'rgba(100, 116, 139, 0.32)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
          ctx.save();
          ctx.strokeStyle = h.freq === 1 ? theme.accentCyan : theme.accentAmber;
          ctx.lineWidth = h.freq <= 3 ? 2 : 1.3;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(circleCx + ex * unitR, circleCy - ey * unitR);
          ctx.stroke();
          ctx.restore();
          tipX = ex;
          tipY = ey;
        }
      } else {
        const links = computeEpicycles(waveId === 'custom' ? 'square' : waveId, numTerms, tPhase);
        for (const link of links) {
          const sx = circleCx + link.startX * unitR;
          const sy = circleCy - link.startY * unitR;
          const ex = circleCx + link.endX * unitR;
          const ey = circleCy - link.endY * unitR;
          const rPx = link.radius * unitR;
          if (rPx >= 1.2) {
            ctx.save();
            ctx.strokeStyle = theme.isDark ? 'rgba(148, 163, 184, 0.32)' : 'rgba(100, 116, 139, 0.32)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
          ctx.save();
          ctx.strokeStyle = link.order === 1 ? theme.accentCyan : theme.accentAmber;
          ctx.lineWidth = link.order <= 3 ? 2 : 1.3;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.stroke();
          ctx.restore();
        }
        const last = links[links.length - 1];
        if (last) {
          tipX = last.endX;
          tipY = last.endY;
        }
      }

      if (waveId !== 'custom') {
        const links = computeEpicycles(waveId, numTerms, tPhase);
        const firstLink = links[0];
        if (firstLink && firstLink.radius * unitR >= 22) {
          const arcR = Math.min(24, firstLink.radius * unitR * 0.45);
          ctx.save();
          ctx.strokeStyle = theme.muted;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(circleCx, circleCy);
          ctx.lineTo(circleCx + firstLink.radius * unitR, circleCy);
          ctx.stroke();
          ctx.setLineDash([]);
          const normT = ((tPhase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          ctx.strokeStyle = theme.accentCyan;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(circleCx, circleCy, arcR, 0, -normT, true);
          ctx.stroke();
          ctx.font = MATH_CANVAS_FONT(11, 'bold');
          ctx.fillStyle = theme.accentCyan;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(`t = ${formatDegBadgeLabel(normT)}`, circleCx + arcR + 6, circleCy - 10);
          ctx.restore();
        }
      }
      void createDrawHelpers;

      const tipSx = circleCx + tipX * unitR;
      const tipSy = circleCy - tipY * unitR;
      ctx.save();
      ctx.beginPath();
      ctx.arc(tipSx, tipSy, 5, 0, Math.PI * 2);
      ctx.fillStyle = theme.accentRose;
      ctx.fill();
      ctx.strokeStyle = theme.background;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();

      const waveLeft = splitX + 26;
      const waveRight = width - 20;
      const waveW = Math.max(120, waveRight - waveLeft);
      const tauMin = waveId !== 'custom' && gibbsZoom ? wave.discontinuityT - 0.65 : -Math.PI;
      const tauMax = waveId !== 'custom' && gibbsZoom ? wave.discontinuityT + 0.65 : Math.PI * 3;
      const yCenterWave =
        waveId !== 'custom' && gibbsZoom && wave.idealGibbsPeak !== null ? 0.92 : 0;
      const waveScaleY = waveId !== 'custom' && gibbsZoom ? unitR * 2.2 : unitR;

      const toWaveX = (tau: number) => waveLeft + ((tau - tauMin) / (tauMax - tauMin)) * waveW;
      const toWaveY = (yv: number) => circleCy - (yv - yCenterWave) * waveScaleY;

      if (showGrid) {
        ctx.save();
        ctx.strokeStyle = theme.gridMinor;
        ctx.lineWidth = 1;
        for (let i = 0; i <= 8; i++) {
          const gx = waveLeft + (i / 8) * waveW;
          ctx.beginPath();
          ctx.moveTo(gx, 44);
          ctx.lineTo(gx, height - 22);
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.save();
      ctx.strokeStyle = theme.axis;
      ctx.lineWidth = 1.2;
      const zeroY = toWaveY(0);
      if (zeroY >= 44 && zeroY <= height - 22) {
        ctx.beginPath();
        ctx.moveTo(waveLeft, zeroY);
        ctx.lineTo(waveRight, zeroY);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(waveLeft, 44);
      ctx.lineTo(waveLeft, height - 22);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(waveLeft, 44, waveW, height - 66);
      ctx.clip();

      const samples = 380;
      ctx.strokeStyle = theme.muted;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      let penDown = false;
      let prevSy = 0;
      for (let i = 0; i <= samples; i++) {
        const tau = tauMin + (i / samples) * (tauMax - tauMin);
        const rawY = waveId === 'custom' ? customFourierEval(tau) : wave.target(tau);
        if (!Number.isFinite(rawY)) {
          penDown = false;
          continue;
        }
        const sx = toWaveX(tau);
        const sy = toWaveY(rawY);
        if (!penDown || Math.abs(sy - prevSy) > height * 0.45) {
          ctx.moveTo(sx, sy);
          penDown = true;
        } else {
          ctx.lineTo(sx, sy);
        }
        prevSy = sy;
      }
      ctx.stroke();
      ctx.setLineDash([]);

      if (waveId !== 'custom' && gibbsZoom && wave.idealGibbsPeak !== null) {
        const peakY = toWaveY(wave.idealGibbsPeak);
        ctx.strokeStyle = theme.accentRose;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(waveLeft, peakY);
        ctx.lineTo(waveRight, peakY);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.strokeStyle = theme.primary;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const tau = tauMin + (i / samples) * (tauMax - tauMin);
        const sx = toWaveX(tau);
        const yv =
          waveId === 'custom'
            ? customFourierCoeffs
              ? evalCustomFourier(customFourierCoeffs, tau)
              : 0
            : evaluateFourier(waveId, numTerms, tau);
        const sy = toWaveY(yv);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.restore();

      const wrappedT =
        tPhase < tauMin ? tPhase + Math.PI * 2 : tPhase > tauMax ? tPhase - Math.PI * 2 : tPhase;
      if (wrappedT >= tauMin && wrappedT <= tauMax) {
        const curSx = toWaveX(wrappedT);
        const curSy = toWaveY(tipY);
        if (curSy >= 44 && curSy <= height - 22) {
          if (waveId === 'custom' || !gibbsZoom) {
            ctx.save();
            ctx.strokeStyle = theme.accentRose;
            ctx.lineWidth = 1.3;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(tipSx, tipSy);
            ctx.lineTo(curSx, curSy);
            ctx.stroke();
            ctx.restore();
          }
          ctx.save();
          ctx.beginPath();
          ctx.arc(curSx, curSy, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = theme.accentRose;
          ctx.fill();
          ctx.strokeStyle = theme.background;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }
      }
    },
    [waveId, wave, numTerms, tPhase, gibbsZoom, customFourierCoeffs, customFourierEval],
  );

  const drawConstantSeries = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      _vp: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      const padL = 58;
      const padR = 28;
      const padT = 46;
      const padB = 46;
      const plotW = Math.max(80, width - padL - padR);
      const plotH = Math.max(80, height - padT - padB);

      const pts = constSeriesData.points;
      const maxS = Math.max(
        1,
        ...pts.map((pt) => Math.abs(pt.partialSum)),
        constSeriesData.limit !== null ? Math.abs(constSeriesData.limit) * 1.2 : 0,
      );
      const minVal = Math.min(0, ...pts.map((pt) => Math.min(pt.term, pt.partialSum))) - 0.15 * maxS;
      const maxVal = maxS * 1.18;
      const span = Math.max(1e-3, maxVal - minVal);

      const toX = (n: number) => padL + ((n - 0.5) / Math.max(1, pts.length)) * plotW;
      const toY = (v: number) => padT + ((maxVal - v) / span) * plotH;

      // Grid lines & Y-axis numeric ticks
      ctx.save();
      ctx.font = '10px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let i = 0; i <= 5; i++) {
        const val = maxVal - (i / 5) * span;
        const gy = padT + (i / 5) * plotH;
        if (showGrid) {
          ctx.strokeStyle = theme.gridMinor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(padL, gy);
          ctx.lineTo(width - padR, gy);
          ctx.stroke();
        }
        ctx.fillStyle = theme.tickText;
        ctx.fillText(Math.abs(val) < 1e-9 ? '0' : val.toFixed(Math.abs(val) < 10 ? 2 : 1), padL - 7, gy);
      }
      ctx.restore();

      const zeroY = toY(0);
      ctx.save();
      ctx.strokeStyle = theme.axis;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(padL, padT);
      ctx.lineTo(padL, height - padB);
      ctx.moveTo(padL, zeroY);
      ctx.lineTo(width - padR, zeroY);
      ctx.stroke();

      // X-axis tick marks & numeric labels (index n)
      const xStep = Math.max(1, Math.ceil(pts.length / 8));
      ctx.font = '10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = theme.tickText;
      for (let i = 0; i < pts.length; i++) {
        const nVal = pts[i].n;
        if (nVal === 1 || nVal === pts.length || nVal % xStep === 0) {
          const tx = toX(nVal);
          ctx.beginPath();
          ctx.moveTo(tx, zeroY - 3);
          ctx.lineTo(tx, zeroY + 3);
          ctx.stroke();
          ctx.fillText(String(nVal), tx, height - padB + 8);
        }
      }
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('项数 n', padL + plotW * 0.5, height - 18);
      ctx.textAlign = 'left';
      ctx.fillText('数值', 10, padT - 18);
      ctx.restore();

      // Subtle vertical guide on hovered bar column
      if (hoveredSeriesBar && hoveredSeriesBar.idx >= 0 && hoveredSeriesBar.idx < pts.length) {
        const hx = toX(pts[hoveredSeriesBar.idx].n);
        ctx.save();
        ctx.strokeStyle = theme.isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(71, 85, 105, 0.25)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(hx, padT);
        ctx.lineTo(hx, height - padB);
        ctx.stroke();
        ctx.restore();
      }

      const barW = Math.max(2, (plotW / Math.max(1, pts.length)) * 0.58);
      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        const bx = toX(pt.n) - barW / 2;
        const by = toY(pt.term);
        const isHovered = hoveredSeriesBar?.idx === i;
        ctx.fillStyle =
          pt.term >= 0
            ? theme.isDark
              ? isHovered
                ? 'rgba(56, 189, 248, 0.85)'
                : 'rgba(56, 189, 248, 0.45)'
              : isHovered
                ? 'rgba(37, 99, 235, 0.78)'
                : 'rgba(37, 99, 235, 0.32)'
            : theme.isDark
              ? isHovered
                ? 'rgba(251, 113, 133, 0.88)'
                : 'rgba(251, 113, 133, 0.48)'
              : isHovered
                ? 'rgba(225, 29, 72, 0.80)'
                : 'rgba(225, 29, 72, 0.35)';
        ctx.fillRect(bx, Math.min(zeroY, by), barW, Math.max(1, Math.abs(by - zeroY)));
      }

      ctx.save();
      ctx.strokeStyle = constSeriesData.converges ? theme.accentAmber : theme.accentRose;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      pts.forEach((pt, i) => {
        const px = toX(pt.n);
        const py = toY(pt.partialSum);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();

      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        const isHovered = hoveredSeriesBar?.idx === i;
        ctx.beginPath();
        ctx.arc(
          toX(pt.n),
          toY(pt.partialSum),
          isHovered ? 5.5 : pts.length > 40 ? 2.5 : 3.8,
          0,
          Math.PI * 2,
        );
        ctx.fillStyle = constSeriesData.converges ? theme.accentAmber : theme.accentRose;
        ctx.fill();
      }

      // Limit dashed line + translucent pill-backed label positioned ABOVE the curve
      if (constSeriesData.limit !== null) {
        const ly = toY(constSeriesData.limit);
        ctx.save();
        ctx.strokeStyle = theme.accentEmerald;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(padL, ly);
        ctx.lineTo(width - padR, ly);
        ctx.stroke();

        const labelText = `收敛极限 L ≈ ${constSeriesData.limit.toFixed(4)}`;
        ctx.font = '600 11px ui-monospace, monospace';
        const tw = ctx.measureText(labelText).width;
        const pillW = tw + 14;
        const pillH = 20;
        const pillX = width - padR - pillW - 4;
        // Ensure clearance above the last partial sums in the right quarter
        const tailYs = pts.slice(Math.floor(pts.length * 0.65)).map((p) => toY(p.partialSum));
        const safeTopY = tailYs.length > 0 ? Math.min(ly, ...tailYs) : ly;
        const pillY = Math.max(padT - 8, safeTopY - pillH - 12);

        ctx.setLineDash([]);
        ctx.fillStyle = theme.isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)';
        ctx.strokeStyle = theme.accentEmerald;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = theme.accentEmerald;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelText, pillX + 7, pillY + pillH / 2);
        ctx.restore();
      }
    },
    [constSeriesData, hoveredSeriesBar],
  );

  const handleConstantSeriesHover = useCallback(
    (info: Canvas2DPointerContext | null) => {
      if (!info) {
        setHoveredSeriesBar((prev) => (prev === null ? prev : null));
        return;
      }
      const padL = 58;
      const padR = 28;
      const padT = 46;
      const padB = 46;
      const plotW = Math.max(80, info.width - padL - padR);
      if (
        info.screen.x < padL ||
        info.screen.x > info.width - padR ||
        info.screen.y < padT ||
        info.screen.y > info.height - padB
      ) {
        setHoveredSeriesBar((prev) => (prev === null ? prev : null));
        return;
      }
      const count = constSeriesData.points.length;
      if (count === 0) return;
      const rawIdx = Math.round(((info.screen.x - padL) / plotW) * count + 0.5) - 1;
      const idx = Math.max(0, Math.min(count - 1, rawIdx));
      setHoveredSeriesBar((prev) =>
        prev && prev.idx === idx && Math.abs(prev.screenY - info.screen.y) < 10
          ? prev
          : { idx, screenX: padL + ((idx + 0.5) / count) * plotW, screenY: info.screen.y },
      );
    },
    [constSeriesData.points.length],
  );

  const drawCobweb = useCallback(
    (
      _ctx: CanvasRenderingContext2D,
      _vp: Viewport2D,
      helpers: DrawHelpers,
      _width: number,
      _height: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'aₙ', yLabel: 'aₙ₊₁' });

      helpers.drawFunction((x) => x, theme.muted, 1.6, { dash: [6, 4], samples: 16 });
      helpers.drawFunction(cobwebEval, theme.primary, 2.6);

      for (const seg of cobwebData.segments) {
        helpers.drawSegment(seg.x1, seg.y1, seg.x2, seg.y2, theme.accentRose, 1.6);
      }
      helpers.drawPoint(cobwebA0, 0, theme.accentEmerald, 5.5);
      const last = cobwebData.sequence[cobwebData.sequence.length - 1];
      if (Number.isFinite(last)) {
        helpers.drawPoint(last, last, theme.accentAmber, 6);
      }
      helpers.drawScreenLabel(
        '蓝色: y = f(x) · 虚线: y = x · 红色阶梯: 递推蛛网轨迹',
        14,
        20,
        theme.tickText,
        { font: '600 11px system-ui, sans-serif', bg: false },
      );
    },
    [cobwebEval, cobwebData, cobwebA0],
  );

  const gibbsOvershootPct =
    waveId !== 'custom' && wave.idealGibbsPeak !== null ? ((gibbsPeak - 1) / 2) * 100 : null;

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
              {(
                [
                  { id: 'taylor', label: '泰勒展开' },
                  { id: 'fourier', label: '傅里叶级数' },
                  { id: 'constant', label: '常数项与蛛网图' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setTab(t.id);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    tab === t.id
                      ? 'bg-[var(--accent)] text-white shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <span className="hidden text-[11px] text-[var(--text-muted)] xl:inline">
              {tab === 'taylor'
                ? '幂级数局部逼近与自动微分高阶展开'
                : tab === 'fourier'
                  ? '本轮矢量合成、频域衰减与吉布斯现象'
                  : '部分和收敛判定与递推数列蛛网迭代'}
            </span>
          </div>

          <div className="relative min-h-0 flex-1">
            {tab === 'taylor' ? (
              <Canvas2D
                initialViewport={getTaylorViewport(taylorFn.id)}
                viewport={taylorVp}
                onViewportChange={setTaylorVp}
                onReset={handleResetTaylor}
                isDark={isDark}
                showPiToggle
                xAxisUnit={taylorXAxisUnit}
                onXAxisUnitChange={setTaylorXAxisUnit}
                onDraw={drawTaylor}
                testId="taylor-canvas"
              />
            ) : tab === 'fourier' ? (
              <Canvas2D
                initialViewport={DEFAULT_FOURIER_VP}
                isDark={isDark}
                allowPanZoom={false}
                showCoords={false}
                onDraw={drawFourier}
                onReset={handleResetFourier}
                testId="fourier-canvas"
                toolbarExtra={
                  <button
                    type="button"
                    onClick={() => setPlaying((p) => !p)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                      playing
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {playing ? '暂停' : '旋转'}
                  </button>
                }
              />
            ) : constMode === 'series' ? (
              <div className="relative h-full w-full">
                <Canvas2D
                  initialViewport={DEFAULT_FOURIER_VP}
                  isDark={isDark}
                  allowPanZoom={false}
                  showCoords={false}
                  onDraw={drawConstantSeries}
                  onPointerHover={handleConstantSeriesHover}
                  testId="constant-series-canvas"
                />
                <div className="pointer-events-none absolute left-14 top-2.5 rounded-md border border-[var(--border-subtle)]/70 bg-[var(--bg-surface)]/85 px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] backdrop-blur">
                  柱状：通项 a<sub>n</sub> · 折线：前 n 项部分和 S<sub>n</sub>（悬停柱子查看数值）
                </div>
                {hoveredSeriesBar && constSeriesData.points[hoveredSeriesBar.idx] && (
                  <div
                    className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 px-2.5 py-1.5 font-mono text-[11px] shadow-md backdrop-blur"
                    style={{
                      left: Math.max(88, hoveredSeriesBar.screenX),
                      top: Math.max(40, hoveredSeriesBar.screenY - 64),
                    }}
                  >
                    <div className="font-semibold text-[var(--text-primary)]">
                      n = {constSeriesData.points[hoveredSeriesBar.idx].n}
                    </div>
                    <div className="text-sky-600 dark:text-sky-400">
                      a<sub>n</sub> = {constSeriesData.points[hoveredSeriesBar.idx].term.toFixed(5)}
                    </div>
                    <div className="text-amber-600 dark:text-amber-400">
                      S<sub>n</sub> = {constSeriesData.points[hoveredSeriesBar.idx].partialSum.toFixed(5)}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <Canvas2D
                initialViewport={cobwebVp}
                viewport={cobwebVp}
                onViewportChange={setCobwebVp}
                isDark={isDark}
                onDraw={drawCobweb}
                testId="cobweb-canvas"
              />
            )}
          </div>
        </div>
      }
      controls={
        tab === 'taylor' ? (
          <>
            <div className="grid grid-cols-3 gap-1.5">
              {TAYLOR_FUNCTIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTaylorFn(item.id)}
                  className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                    item.id === taylorId
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {item.name}
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleSelectTaylorFn('custom')}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  taylorId === 'custom'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                自定义
              </button>
            </div>

            {taylorId === 'custom' && (
              <div className="space-y-2">
                <FormulaInput
                  id="taylor-custom-expr"
                  label="自定义 f(x)（自动微分 N≤10）"
                  value={customTaylorExpr}
                  onChange={setCustomTaylorExpr}
                  latexPreview={parsedTaylor.ok ? `f(x) = ${parsedTaylor.expr.latex}` : null}
                  error={parsedTaylor.ok ? null : parsedTaylor.error}
                  activeVariables={['x']}
                />
                <AutoParamSliders controller={taylorAutoParams} />
              </div>
            )}

            <SliderControl
              id="taylor-x0"
              label="展开中心"
              symbol={<span>x<sub>0</sub></span>}
              value={x0}
              min={taylorId === 'custom' ? -3 : taylorFn.centerRange[0]}
              max={taylorId === 'custom' ? 3 : taylorFn.centerRange[1]}
              step={taylorXAxisUnit === 'pi' ? Math.PI / 12 : 0.1}
              snapStep={taylorXAxisUnit === 'pi' ? Math.PI / 12 : undefined}
              editDecimals={2}
              valueLabel={x0.toFixed(1)}
              valueExtra={
                taylorXAxisUnit === 'pi' ? (
                  <MathFormula latex={`x_0 ${formatRadianBoundLatex(x0).startsWith('\\approx') ? '' : '= '}${formatRadianBoundLatex(x0)}`} className="text-[11px]" />
                ) : undefined
              }
              accentColor="#059669"
              onChange={setX0}
            />

            <SliderControl
              id="taylor-order"
              label="展开阶数"
              symbol="N"
              value={taylorId === 'custom' ? customTaylorOrder : order}
              min={0}
              max={taylorId === 'custom' ? 10 : 15}
              step={1}
              valueLabel={`${taylorId === 'custom' ? customTaylorOrder : order}`}
              accentColor="#d97706"
              onChange={setOrder}
            />

            <SliderControl
              id="taylor-probe"
              label="探测点"
              symbol="x"
              value={probeX}
              min={taylorId === 'custom' ? -4 : taylorFn.xRange[0]}
              max={taylorId === 'custom' ? 4 : taylorFn.xRange[1]}
              step={taylorXAxisUnit === 'pi' ? Math.PI / 12 : 0.05}
              snapStep={taylorXAxisUnit === 'pi' ? Math.PI / 12 : undefined}
              editDecimals={2}
              valueLabel={probeX.toFixed(2)}
              valueExtra={
                taylorXAxisUnit === 'pi' ? (
                  <MathFormula latex={`x ${formatRadianBoundLatex(probeX).startsWith('\\approx') ? '' : '= '}${formatRadianBoundLatex(probeX)}`} className="text-[11px]" />
                ) : undefined
              }
              accentColor="#2563eb"
              onChange={setProbeX}
            />

            <button
              type="button"
              onClick={handleResetTaylor}
              className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重置泰勒参数
            </button>
          </>
        ) : tab === 'fourier' ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              {FOURIER_WAVES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setWaveId(item.id)}
                  className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                    item.id === waveId
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {item.name}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setWaveId('custom')}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  waveId === 'custom'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                自定义周期
              </button>
            </div>

            {waveId === 'custom' && (
              <div className="space-y-2">
                <FormulaInput
                  id="fourier-custom-expr"
                  label="周期 [-π, π] 内 f(x)"
                  value={customFourierExpr}
                  onChange={setCustomFourierExpr}
                  latexPreview={parsedFourier.ok ? `f(x) = ${parsedFourier.expr.latex}` : null}
                  error={parsedFourier.ok ? null : parsedFourier.error}
                  activeVariables={['x']}
                />
                <AutoParamSliders controller={fourierAutoParams} />
              </div>
            )}

            <SliderControl
              id="fourier-terms"
              label="谐波项数"
              symbol="N"
              value={numTerms}
              min={1}
              max={waveId === 'custom' ? 18 : 30}
              step={1}
              valueLabel={`${numTerms}`}
              accentColor="#2563eb"
              onChange={setNumTerms}
            />

            <SliderControl
              id="fourier-t"
              label="相位角"
              symbol="t"
              value={tPhase}
              min={0}
              max={Math.PI * 2}
              step={Math.PI / 36}
              snapStep={Math.PI / 36}
              valueLabel={formatDegBadgeLabel(tPhase)}
              editValue={radToDeg(tPhase)}
              editMin={0}
              editMax={360}
              editDecimals={0}
              onEditStart={() => setPlaying(false)}
              onCommitEdit={(deg) => {
                setPlaying(false);
                setTPhase(degToRad(deg));
              }}
              onCommitPiRad={(rad) => {
                setPlaying(false);
                setTPhase(Math.max(0, Math.min(Math.PI * 2, rad)));
              }}
              valueExtra={
                <MathFormula
                  latex={formatDegAndRadLatex(tPhase, { degDecimals: 0 })}
                  className="text-[11px]"
                />
              }
              accentColor="#e11d48"
              minLabel="0"
              maxLabel="2π"
              onChange={(val) => {
                setPlaying(false);
                setTPhase(val);
              }}
            />

            {waveId !== 'custom' && (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={gibbsZoom}
                  onChange={(e) => setGibbsZoom(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--accent)]"
                />
                <span>放大间断点（吉布斯现象）</span>
              </label>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  playing
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {playing ? '暂停旋转' : '播放旋转'}
              </button>
              <button
                type="button"
                onClick={handleResetFourier}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重置
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setConstMode('series')}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  constMode === 'series'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                }`}
              >
                常数项级数
              </button>
              <button
                type="button"
                onClick={() => setConstMode('cobweb')}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  constMode === 'cobweb'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                }`}
              >
                递推蛛网图
              </button>
            </div>

            {constMode === 'series' ? (
              <>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'harmonic', label: <span>调和级数 <MathFormula latex="\frac{1}{n}" className="text-[11px]" /></span> },
                      { id: 'p_series', label: <span>p-级数 <MathFormula latex="\frac{1}{n^p}" className="text-[11px]" /></span> },
                      { id: 'alternating_harmonic', label: <span>交错调和级数</span> },
                      { id: 'geometric', label: <span>几何级数 <MathFormula latex="r^{n-1}" className="text-[11px]" /></span> },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSeriesKind(item.id);
                        setSeriesParam(item.id === 'geometric' ? 0.65 : 2.0);
                      }}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                        seriesKind === item.id
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {(seriesKind === 'p_series' || seriesKind === 'geometric') && (
                  <SliderControl
                    id="series-param"
                    label={seriesKind === 'p_series' ? '幂指数' : '公比'}
                    symbol={seriesKind === 'p_series' ? 'p' : 'r'}
                    value={seriesParam}
                    min={seriesKind === 'p_series' ? 0.3 : -1.2}
                    max={seriesKind === 'p_series' ? 3.5 : 1.2}
                    step={0.05}
                    valueLabel={seriesParam.toFixed(2)}
                    accentColor="#2563eb"
                    onChange={setSeriesParam}
                  />
                )}

                <SliderControl
                  id="series-n"
                  label="显示项数"
                  symbol="N"
                  value={seriesMaxN}
                  min={5}
                  max={60}
                  step={1}
                  valueLabel={`${seriesMaxN}`}
                  accentColor="#d97706"
                  onChange={setSeriesMaxN}
                />
              </>
            ) : (
              <>
                <div className="flex flex-wrap gap-1">
                  {COBWEB_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setCobwebExpr(preset.expr);
                        setCobwebA0(preset.a0);
                      }}
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <FormulaInput
                  id="cobweb-expr"
                  label={
                    <span>
                      递推关系 a<sub>n+1</sub> = f(a<sub>n</sub>)（以 x 代表 a<sub>n</sub>）
                    </span>
                  }
                  value={cobwebExpr}
                  onChange={setCobwebExpr}
                  latexPreview={parsedCobweb.ok ? `a_{n+1} = ${parsedCobweb.expr.latex}` : null}
                  error={parsedCobweb.ok ? null : parsedCobweb.error}
                  activeVariables={['x']}
                />
                <AutoParamSliders controller={cobwebAutoParams} />
                <SliderControl
                  id="cobweb-a0"
                  label="初值"
                  symbol={<span>a<sub>0</sub></span>}
                  value={cobwebA0}
                  min={-2.5}
                  max={2.5}
                  step={0.05}
                  valueLabel={cobwebA0.toFixed(2)}
                  accentColor="#059669"
                  onChange={setCobwebA0}
                />
                <SliderControl
                  id="cobweb-steps"
                  label="迭代步数"
                  symbol="N"
                  value={cobwebSteps}
                  min={1}
                  max={35}
                  step={1}
                  valueLabel={`${cobwebSteps}`}
                  accentColor="#e11d48"
                  onChange={setCobwebSteps}
                />
              </>
            )}
          </>
        )
      }
      formulas={
        tab === 'taylor' ? (
          <>
            <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula
                latex={
                  taylorId === 'custom'
                    ? parsedTaylor.ok
                      ? `f(x) = ${parsedTaylor.expr.latex}`
                      : 'f(x)'
                    : `f(x) = ${taylorFn.latex}`
                }
                displayMode
              />
              <MathFormula latex={taylorPolyLatex} displayMode />
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
              <MathFormula
                latex={
                  taylorId === 'custom'
                    ? '\\text{截断幂级数自动微分（精确至机器精度）}'
                    : radius === null
                      ? 'R = +\\infty\\ \\text{（全实轴收敛）}'
                      : `R = ${radius.toFixed(2)},\\quad \\text{收敛域 } (${(x0 - radius).toFixed(2)}, ${(x0 + radius).toFixed(2)})`
                }
              />
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
              {taylorError !== null ? (
                <MathFormula
                  latex={`|f(${probeX.toFixed(2)}) - P_{${taylorId === 'custom' ? customTaylorOrder : order}}(${probeX.toFixed(2)})| = ${
                    taylorError > 1000 ? taylorError.toExponential(2) : taylorError.toFixed(5)
                  }`}
                />
              ) : (
                <span className="text-[var(--text-muted)]">探测点位于定义域外或不可导</span>
              )}
            </div>
          </>
        ) : tab === 'fourier' ? (
          <>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula
                latex={
                  waveId === 'custom'
                    ? 'S_N(t) = \\frac{a_0}{2} + \\sum_{n=1}^{N}\\left(a_n\\cos nt + b_n\\sin nt\\right)'
                    : wave.formulaLatex
                }
                displayMode
              />
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
              <MathFormula
                latex={`S_{${waveId === 'custom' ? Math.min(18, numTerms) : numTerms}}(${
                  formatRadAsPiFractionLatex(tPhase).startsWith('\\approx')
                    ? tPhase.toFixed(2)
                    : formatRadAsPiFractionLatex(tPhase)
                }) = ${fourierCurrentVal.toFixed(4)}`}
              />
            </div>
            {waveId !== 'custom' && wave.idealGibbsPeak !== null && gibbsOvershootPct !== null ? (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-700 dark:text-rose-300">
                <div className="font-semibold">
                  吉布斯峰值 ≈ {gibbsPeak.toFixed(4)}（过冲约 {gibbsOvershootPct.toFixed(2)}%）
                </div>
                <div className="mt-0.5 text-[11px] opacity-90">
                  理论极限峰值 ≈ {wave.idealGibbsPeak.toFixed(4)}（占跳变高度 2 的 8.95%）。
                </div>
              </div>
            ) : waveId === 'custom' ? (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs text-[var(--text-secondary)]">
                实时采用自适应辛普森数值积分计算周期 <MathFormula latex="[-\pi, \pi]" /> 内的傅里叶系数 <MathFormula latex="a_n, b_n" />。
              </div>
            ) : (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                连续三角波无吉布斯过冲（当前峰值 ≈ {gibbsPeak.toFixed(4)}）
              </div>
            )}
          </>
        ) : constMode === 'series' ? (
          <>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={constSeriesData.formulaLatex} displayMode />
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
              <MathFormula
                latex={`S_{${seriesMaxN}} = ${constSeriesData.points[constSeriesData.points.length - 1]?.partialSum.toFixed(5) ?? '0'}`}
              />
            </div>
          </>
        ) : (
          <>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula
                latex={parsedCobweb.ok ? `a_{n+1} = ${parsedCobweb.expr.latex}` : 'a_{n+1}=f(a_n)'}
                displayMode
              />
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 font-mono text-[11px] text-[var(--text-secondary)]">
              最近 5 项：
              {cobwebData.sequence
                .slice(-5)
                .map((v) => v.toFixed(4))
                .join(' → ')}
              {cobwebData.stoppedEarly && '（已发散截断）'}
            </div>
          </>
        )
      }
      intuition={
        tab === 'taylor' ? (
          <p>
            {taylorId === 'custom'
              ? '自定义模式利用截断幂级数自动微分直接计算 0~10 阶精确泰勒系数，无需手推高阶导数。'
              : taylorFn.note}
          </p>
        ) : tab === 'fourier' ? (
          <p>
            {waveId === 'custom'
              ? '任意分段光滑周期函数均可分解为正弦与余弦谐波叠加；左侧旋转矢量链按振幅实时驱动右侧波形。'
              : wave.note}
          </p>
        ) : constMode === 'series' ? (
          <p>
            调和级数通项 <MathFormula latex="1/n \to 0" /> 却仍发散；加上交错符号后，部分和在 <MathFormula latex="\ln 2" /> 两侧振荡收敛。
          </p>
        ) : (
          <p>
            蛛网图每次从点 <MathFormula latex="(a_n, a_n)" /> 竖直撞向 <MathFormula latex="y=f(x)" /> 求得 <MathFormula latex="a_{n+1}" />，
            再水平反射回对角线 <MathFormula latex="y=x" /> 开启下一步迭代；交点处若 <MathFormula latex="|f'(x^*)|<1" /> 则稳定吸引收敛。
          </p>
        )
      }
    />
  );
}
