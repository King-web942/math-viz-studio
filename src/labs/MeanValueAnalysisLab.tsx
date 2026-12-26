import { useCallback, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { AutoParamSliders, FormulaInput, useAutoParams } from '../components/FormulaInput';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import { MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import { analyzeAngleRad, formatRadianBoundLatex, snapToPiStep } from '../math/angleFormat';
import { parseExpression } from '../math/expression';
import { formatExactCoordLatex, formatExactLatex, matchExactNumber } from '../math/exactSymbolic';
import {
  CAUCHY_PRESETS,
  MVT_PRESETS,
  analyzeCurveShape,
  deriv1HighAcc,
  deriv2HighAcc,
  safeEval,
  solveCauchyPoints,
  solveLagrangePoints,
} from '../math/meanValueAnalysis';

type MvtTab = 'lagrange' | 'cauchy' | 'shape';

const DEFAULT_VP: Viewport2D = { centerX: 0, centerY: 0, scaleX: 68, scaleY: 60 };
const CAUCHY_VP: Viewport2D = { centerX: 0.4, centerY: 0.4, scaleX: 74, scaleY: 74 };
const SHAPE_TOP_VP: Viewport2D = { centerX: 0, centerY: 0, scaleX: 72, scaleY: 46 };
const SHAPE_BOT_VP: Viewport2D = { centerX: 0, centerY: 0, scaleX: 72, scaleY: 32 };

function formatCauchyXiLatex(t: number): string {
  if (!Number.isFinite(t)) return '—';
  if (Math.abs(t) < 1e-6) return '0';
  const piMatch = analyzeAngleRad(t, { maxDenom: 24, exactDegTolerance: 0.08 });
  if (piMatch.isExactFraction && piMatch.fractionLatex && piMatch.fractionLatex !== '0') {
    return `${piMatch.fractionLatex} \\approx ${t.toFixed(3)}`;
  }
  const exactMatch = matchExactNumber(t, 2e-4);
  if (exactMatch) {
    if (!exactMatch.isFraction && !exactMatch.isRadical) {
      return exactMatch.latex;
    }
    return `${exactMatch.latex} \\approx ${t.toFixed(3)}`;
  }
  return t.toFixed(3);
}

function drawStatusBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bgColor: string,
  borderColor: string,
  textColor: string,
): void {
  ctx.save();
  ctx.font = MATH_CANVAS_FONT(11, 'bold');
  const metrics = ctx.measureText(text);
  const padX = 10;
  const h = 24;
  const w = metrics.width + padX * 2;
  const r = 8;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, y + h / 2 + 0.5);
  ctx.restore();
}

export default function MeanValueAnalysisLab() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<MvtTab>('lagrange');
  const [xAxisUnit, setXAxisUnit] = useState<'number' | 'pi'>('number');

  // Rolle / Lagrange / Shape expression & interval
  const [expr, setExpr] = useState<string>('x^3 - 3*x');
  const [intervalA, setIntervalA] = useState<number>(-Math.sqrt(3));
  const [intervalB, setIntervalB] = useState<number>(Math.sqrt(3));
  const [probeX, setProbeX] = useState<number>(0.5);
  const [showDeriv2, setShowDeriv2] = useState<boolean>(true);

  // Cauchy parametric curve (g(t), f(t))
  const [exprG, setExprG] = useState<string>('2*cos(t)');
  const [exprF, setExprF] = useState<string>('sin(t)');
  const [tA, setTA] = useState<number>(0);
  const [tB, setTB] = useState<number>(Math.PI / 2);

  const [topVp, setTopVp] = useState<Viewport2D>(SHAPE_TOP_VP);
  const [botVp, setBotVp] = useState<Viewport2D>(SHAPE_BOT_VP);

  const parsedF = useMemo(() => parseExpression(expr, { variables: ['x'] }), [expr]);
  const parsedCG = useMemo(() => parseExpression(exprG, { variables: ['t'] }), [exprG]);
  const parsedCF = useMemo(() => parseExpression(exprF, { variables: ['t'] }), [exprF]);

  const mergedParams = useMemo(() => {
    const s = new Set<string>();
    if (tab === 'cauchy') {
      if (parsedCG.ok) parsedCG.expr.params.forEach((p) => s.add(p));
      if (parsedCF.ok) parsedCF.expr.params.forEach((p) => s.add(p));
    } else if (parsedF.ok) {
      parsedF.expr.params.forEach((p) => s.add(p));
    }
    return Array.from(s).sort();
  }, [tab, parsedF, parsedCG, parsedCF]);

  const isParsedOk = tab === 'cauchy' ? parsedCG.ok && parsedCF.ok : parsedF.ok;
  const autoParams = useAutoParams(mergedParams, isParsedOk);
  const paramVals = autoParams.values;

  const evalF = useCallback(
    (x: number) => (parsedF.ok ? parsedF.expr.evaluate({ ...paramVals, x }) : Number.NaN),
    [parsedF, paramVals],
  );
  const evalCG = useCallback(
    (t: number) => (parsedCG.ok ? parsedCG.expr.evaluate({ ...paramVals, t }) : Number.NaN),
    [parsedCG, paramVals],
  );
  const evalCF = useCallback(
    (t: number) => (parsedCF.ok ? parsedCF.expr.evaluate({ ...paramVals, t }) : Number.NaN),
    [parsedCF, paramVals],
  );

  const lagrangeRes = useMemo(
    () => solveLagrangePoints(evalF, intervalA, intervalB),
    [evalF, intervalA, intervalB],
  );
  const cauchyRes = useMemo(
    () => solveCauchyPoints(evalCG, evalCF, tA, tB),
    [evalCG, evalCF, tA, tB],
  );
  const shapeRes = useMemo(
    () => analyzeCurveShape(evalF, Math.min(intervalA, intervalB), Math.max(intervalA, intervalB)),
    [evalF, intervalA, intervalB],
  );

  useSceneBridge('mean-value-curve-analysis', {
    captureState: () => ({
      tab,
      xAxisUnit,
      expr,
      intervalA,
      intervalB,
      probeX,
      showDeriv2,
      exprG,
      exprF,
      tA,
      tB,
      autoParams: autoParams.configs,
    }),
    restoreState: (s) => {
      if (s.tab === 'lagrange' || s.tab === 'cauchy' || s.tab === 'shape') setTab(s.tab);
      if (s.xAxisUnit === 'number' || s.xAxisUnit === 'pi') setXAxisUnit(s.xAxisUnit);
      if (typeof s.expr === 'string') setExpr(s.expr);
      if (typeof s.intervalA === 'number') setIntervalA(s.intervalA);
      if (typeof s.intervalB === 'number') setIntervalB(s.intervalB);
      if (typeof s.probeX === 'number') setProbeX(s.probeX);
      if (typeof s.showDeriv2 === 'boolean') setShowDeriv2(s.showDeriv2);
      if (typeof s.exprG === 'string') setExprG(s.exprG);
      if (typeof s.exprF === 'string') setExprF(s.exprF);
      if (typeof s.tA === 'number') setTA(s.tA);
      if (typeof s.tB === 'number') setTB(s.tB);
      if (s.autoParams) autoParams.importConfigs(s.autoParams);
    },
  });

  const handleSelectMvtPreset = (preset: (typeof MVT_PRESETS)[number]) => {
    setExpr(preset.expr);
    setIntervalA(preset.defaultA);
    setIntervalB(preset.defaultB);
    setProbeX(0.5 * (preset.defaultA + preset.defaultB));
    setXAxisUnit(/sin|cos|tan/i.test(preset.expr) ? 'pi' : 'number');
  };

  const handleSelectCauchyPreset = (preset: (typeof CAUCHY_PRESETS)[number]) => {
    setExprG(preset.exprG);
    setExprF(preset.exprF);
    setTA(preset.defaultA);
    setTB(preset.defaultB);
  };

  const drawLagrange = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      vp: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
      unit: 'number' | 'pi',
    ) => {
      const { theme } = helpers;
      const bounds = getWorldBounds(vp, width, height);
      if (showGrid) helpers.drawGrid({ piGridX: unit === 'pi' });
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y', piTicksX: unit === 'pi' });

      // Shaded interval [a, b]
      const { a, b, fa, fb, secantSlope, points, hypothesis, isRolle } = lagrangeRes;
      const sa = helpers.toScreen(a, 0).x;
      const sb = helpers.toScreen(b, 0).x;
      ctx.save();
      ctx.fillStyle = theme.isDark ? 'rgba(96,165,250,0.08)' : 'rgba(37,99,235,0.05)';
      ctx.fillRect(sa, 0, sb - sa, height);
      ctx.restore();

      // Main curve f(x)
      helpers.drawFunction(evalF, theme.primary, 2.5, { samples: 480 });

      // Vertical dashed endpoint drop lines & secant chord AB
      if (Number.isFinite(fa) && Number.isFinite(fb)) {
        helpers.drawSegment(a, 0, a, fa, theme.muted, 1.2, [4, 4]);
        helpers.drawSegment(b, 0, b, fb, theme.muted, 1.2, [4, 4]);
        helpers.drawSegment(a, fa, b, fb, '#d97706', 2.2, [6, 4]);
        helpers.drawPoint(a, fa, '#d97706', 5.2, theme.background, 2);
        helpers.drawLabel('A', a, fa, '#d97706', { offsetX: -12, offsetY: -10, font: MATH_CANVAS_FONT(12, 'bold'), bg: true });
        helpers.drawPoint(b, fb, '#d97706', 5.2, theme.background, 2);
        helpers.drawLabel('B', b, fb, '#d97706', { offsetX: 8, offsetY: -10, font: MATH_CANVAS_FONT(12, 'bold'), bg: true });
      }

      // Parallel tangent lines at all ξ_i
      if (Number.isFinite(secantSlope)) {
        const spanHalf = Math.min(1.5, Math.max(0.7, (b - a) * 0.34));
        points.forEach((pt, idx) => {
          const x1 = Math.max(bounds.xMin, pt.x - spanHalf);
          const x2 = Math.min(bounds.xMax, pt.x + spanHalf);
          const y1 = pt.y + pt.slope * (x1 - pt.x);
          const y2 = pt.y + pt.slope * (x2 - pt.x);
          helpers.drawSegment(x1, y1, x2, y2, '#059669', 2.4);
          helpers.drawSegment(pt.x, 0, pt.x, pt.y, 'rgba(5,150,105,0.45)', 1.2, [3, 3]);
          helpers.drawPoint(pt.x, pt.y, '#059669', 6, theme.background, 2);
          helpers.drawLabel(
            points.length === 1 ? 'ξ' : `ξ${idx + 1}`,
            pt.x,
            pt.y,
            '#059669',
            { offsetY: pt.y >= 0 ? -16 : 16, align: 'center', font: MATH_CANVAS_FONT(12, 'bold'), bg: true },
          );
        });
      }

      // Hypothesis violations drawn as bold red × markers
      for (const v of hypothesis.violations) {
        const vy = safeEval(evalF, v.x);
        const drawY = Number.isFinite(vy) ? vy : 0;
        const sv = helpers.toScreen(v.x, drawY);
        ctx.save();
        ctx.strokeStyle = '#e11d48';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(sv.x - 7, sv.y - 7);
        ctx.lineTo(sv.x + 7, sv.y + 7);
        ctx.moveTo(sv.x + 7, sv.y - 7);
        ctx.lineTo(sv.x - 7, sv.y + 7);
        ctx.stroke();
        ctx.restore();
        helpers.drawLabel(
          v.kind === 'cusp' ? '尖点不可导' : v.kind === 'jump' ? '跳跃间断' : '无定义/奇点',
          v.x,
          drawY,
          '#e11d48',
          { offsetY: -18, align: 'center', font: MATH_CANVAS_FONT(11, 'bold'), bg: true },
        );
      }

      // Corner status badge with translucent rounded pill + border (prevents colliding with curves)
      const badge = !hypothesis.valid
        ? '定理前提失效'
        : lagrangeRes.isDegenerateLinear
          ? '线性/常函数特例'
          : isRolle
            ? '罗尔定理特例 · f(a)=f(b)'
            : `弦斜率 k = ${Number.isFinite(secantSlope) ? secantSlope.toFixed(3) : '—'}`;
      if (!hypothesis.valid) {
        drawStatusBadge(
          ctx,
          badge,
          12,
          12,
          theme.isDark ? 'rgba(136,19,55,0.86)' : 'rgba(255,241,242,0.94)',
          theme.isDark ? 'rgba(251,113,133,0.55)' : 'rgba(225,29,72,0.42)',
          theme.isDark ? '#fecdd3' : '#be123c',
        );
      } else if (isRolle) {
        drawStatusBadge(
          ctx,
          badge,
          12,
          12,
          theme.isDark ? 'rgba(6,78,59,0.82)' : 'rgba(236,253,245,0.94)',
          theme.isDark ? 'rgba(52,211,153,0.5)' : 'rgba(5,150,105,0.4)',
          theme.isDark ? '#a7f3d0' : '#047857',
        );
      } else {
        drawStatusBadge(
          ctx,
          badge,
          12,
          12,
          theme.isDark ? 'rgba(30,41,59,0.88)' : 'rgba(248,250,252,0.94)',
          theme.isDark ? 'rgba(96,165,250,0.45)' : 'rgba(37,99,235,0.35)',
          theme.isDark ? '#bfdbfe' : '#1d4ed8',
        );
      }
    },
    [lagrangeRes, evalF],
  );

  const drawCauchy = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      _vp: Viewport2D,
      helpers: DrawHelpers,
      _w: number,
      _h: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'g(t)', yLabel: 'f(t)' });

      // Sample parametric curve (g(t), f(t))
      const segs = 320;
      const samples: Array<{ x: number; y: number } | null> = [];
      for (let i = 0; i <= segs; i++) {
        const t = cauchyRes.a + ((cauchyRes.b - cauchyRes.a) * i) / segs;
        const gx = safeEval(evalCG, t);
        const fy = safeEval(evalCF, t);
        if (!Number.isFinite(gx) || !Number.isFinite(fy) || Math.abs(gx) > 30 || Math.abs(fy) > 30) {
          samples.push(null);
        } else {
          samples.push({ x: gx, y: fy });
        }
      }

      ctx.save();
      ctx.strokeStyle = theme.primary;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      let down = false;
      for (const s of samples) {
        if (!s) {
          down = false;
          continue;
        }
        const sp = helpers.toScreen(s.x, s.y);
        if (!down) {
          ctx.moveTo(sp.x, sp.y);
          down = true;
        } else {
          ctx.lineTo(sp.x, sp.y);
        }
      }
      ctx.stroke();
      ctx.restore();

      const { ga, fa, gb, fb, points, hypothesisG, hypothesisF } = cauchyRes;
      if (Number.isFinite(ga) && Number.isFinite(fa) && Number.isFinite(gb) && Number.isFinite(fb)) {
        helpers.drawSegment(ga, fa, gb, fb, '#d97706', 2.2, [6, 4]);
        helpers.drawPoint(ga, fa, '#d97706', 5.2, theme.background, 2);
        helpers.drawLabel('A(a)', ga, fa, '#d97706', { offsetX: 8, offsetY: 14, font: MATH_CANVAS_FONT(11, 'bold'), bg: true });
        helpers.drawPoint(gb, fb, '#d97706', 5.2, theme.background, 2);
        helpers.drawLabel('B(b)', gb, fb, '#d97706', { offsetX: 8, offsetY: -12, font: MATH_CANVAS_FONT(11, 'bold'), bg: true });
      }

      // Parallel tangents at Cauchy points (handles vertical tangents cleanly!)
      points.forEach((pt, idx) => {
        const tn = Math.hypot(pt.dg, pt.df);
        if (tn > 1e-8) {
          const ux = (pt.dg / tn) * 1.15;
          const uy = (pt.df / tn) * 1.15;
          helpers.drawSegment(pt.gx - ux, pt.fy - uy, pt.gx + ux, pt.fy + uy, '#059669', 2.4);
        }
        helpers.drawPoint(pt.gx, pt.fy, '#059669', 6, theme.background, 2);
        helpers.drawLabel(
          points.length === 1 ? 'P(ξ)' : `P${idx + 1}(ξ${idx + 1})`,
          pt.gx,
          pt.fy,
          '#059669',
          { offsetX: 10, offsetY: -12, font: MATH_CANVAS_FONT(11, 'bold'), bg: true },
        );
      });

      const allViolations = [...hypothesisG.violations, ...hypothesisF.violations];
      for (const v of allViolations) {
        const gx = safeEval(evalCG, v.x);
        const fy = safeEval(evalCF, v.x);
        if (!Number.isFinite(gx) || !Number.isFinite(fy)) continue;
        helpers.drawPoint(gx, fy, '#e11d48', 6, theme.background, 2);
        helpers.drawLabel('不可导/间断', gx, fy, '#e11d48', { offsetY: -16, align: 'center', font: MATH_CANVAS_FONT(11, 'bold'), bg: true });
      }
    },
    [cauchyRes, evalCG, evalCF],
  );

  const drawShapeTop = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      vp: Viewport2D,
      helpers: DrawHelpers,
      _w: number,
      height: number,
      showGrid: boolean,
      unit: 'number' | 'pi',
    ) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid({ piGridX: unit === 'pi' });
      helpers.drawAxes({ xLabel: 'x', yLabel: 'f(x)', piTicksX: unit === 'pi' });

      // Monotonicity translucent color strips
      for (const seg of shapeRes.monotonicity) {
        const sx1 = helpers.toScreen(seg.from, 0).x;
        const sx2 = helpers.toScreen(seg.to, 0).x;
        ctx.save();
        ctx.fillStyle =
          seg.label === '递增'
            ? theme.isDark
              ? 'rgba(52,211,153,0.08)'
              : 'rgba(5,150,105,0.06)'
            : theme.isDark
              ? 'rgba(251,113,133,0.08)'
              : 'rgba(225,29,72,0.06)';
        ctx.fillRect(sx1, 0, sx2 - sx1, height);
        ctx.restore();
      }

      helpers.drawFunction(evalF, theme.primary, 2.5, { samples: 440 });

      // Mutually exclusive feature points with automatic vertical staggering when < 48px apart
      const placedLabels: Array<{ sx: number; sy: number; offsetY: number }> = [];
      const sortedPts = [...shapeRes.annotatedPoints]
        .map((pt) => ({ pt, sp: helpers.toScreen(pt.x, pt.y) }))
        .sort((u, v) => u.sp.x - v.sp.x);

      for (const { pt, sp } of sortedPts) {
        const col =
          pt.kind === 'local_max'
            ? '#e11d48'
            : pt.kind === 'local_min'
              ? '#059669'
              : pt.kind === 'saddle'
                ? '#d97706'
                : '#7c3aed';
        const ringCol = pt.kind === 'saddle_inflection' ? '#d97706' : theme.background;
        helpers.drawPoint(pt.x, pt.y, col, 5.5, ringCol, pt.kind === 'saddle_inflection' ? 2.4 : 2);

        const defaultOffset = pt.kind === 'local_max' ? -16 : pt.kind === 'local_min' ? 18 : -16;
        const candidates =
          defaultOffset < 0 ? [-16, 20, -34, 36] : [18, -18, 36, -34];
        let chosenOffset = defaultOffset;
        for (const candY of candidates) {
          const overlaps = placedLabels.some(
            (pl) => Math.abs(pl.sx - sp.x) < 48 && Math.abs((pl.sy + pl.offsetY) - (sp.y + candY)) < 18,
          );
          if (!overlaps) {
            chosenOffset = candY;
            break;
          }
        }
        placedLabels.push({ sx: sp.x, sy: sp.y, offsetY: chosenOffset });
        helpers.drawLabel(pt.label, pt.x, pt.y, col, {
          offsetY: chosenOffset,
          align: 'center',
          font: MATH_CANVAS_FONT(11, 'bold'),
          bg: true,
        });
      }

      // Synced probe cursor
      const py = safeEval(evalF, probeX);
      const b = getWorldBounds(vp, _w, height);
      helpers.drawSegment(probeX, b.yMin, probeX, b.yMax, 'rgba(100,116,139,0.55)', 1.2, [4, 3]);
      if (Number.isFinite(py)) helpers.drawPoint(probeX, py, theme.primary, 5.5, theme.background, 2);
    },
    [shapeRes, evalF, probeX],
  );

  const drawShapeBottom = useCallback(
    (
      _ctx: CanvasRenderingContext2D,
      vp: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
      unit: 'number' | 'pi',
    ) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid({ piGridX: unit === 'pi' });
      helpers.drawAxes({ xLabel: 'x', yLabel: "f', f''", piTicksX: unit === 'pi' });

      const d1 = (x: number) => deriv1HighAcc(evalF, x, 1e-4);
      const d2 = (x: number) => deriv2HighAcc(evalF, x, 2e-3);
      helpers.drawFunction(d1, '#059669', 2.2, { samples: 360 });
      if (showDeriv2) {
        helpers.drawFunction(d2, '#7c3aed', 1.9, { dash: [6, 4], samples: 300 });
      }

      const b = getWorldBounds(vp, width, height);
      helpers.drawSegment(probeX, b.yMin, probeX, b.yMax, 'rgba(100,116,139,0.55)', 1.2, [4, 3]);
      const v1 = d1(probeX);
      const v2 = d2(probeX);
      if (Number.isFinite(v1)) helpers.drawPoint(probeX, v1, '#059669', 4.8, theme.background, 1.5);
      if (showDeriv2 && Number.isFinite(v2)) helpers.drawPoint(probeX, v2, '#7c3aed', 4.5, theme.background, 1.5);
    },
    [evalF, showDeriv2, probeX],
  );

  const handleSyncTopVp = useCallback((next: Viewport2D) => {
    setTopVp(next);
    setBotVp((prev) => ({ ...prev, centerX: next.centerX, scaleX: next.scaleX }));
  }, []);

  const handleSyncBotVp = useCallback((next: Viewport2D) => {
    setBotVp(next);
    setTopVp((prev) => ({ ...prev, centerX: next.centerX, scaleX: next.scaleX }));
  }, []);

  const probeF = safeEval(evalF, probeX);
  const probeD1 = deriv1HighAcc(evalF, probeX, 1e-4);
  const probeD2 = deriv2HighAcc(evalF, probeX, 2e-3);

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            {(
              [
                { id: 'lagrange', label: '罗尔 / 拉格朗日' },
                { id: 'cauchy', label: '柯西中值定理' },
                { id: 'shape', label: '函数性态分析' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  tab === t.id
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'shape' ? (
            <div className="grid min-h-0 flex-1 grid-rows-2 divide-y divide-[var(--border-subtle)]">
              <div className="relative min-h-[200px]">
                <Canvas2D
                  initialViewport={SHAPE_TOP_VP}
                  viewport={topVp}
                  onViewportChange={handleSyncTopVp}
                  isDark={isDark}
                  showPiToggle
                  xAxisUnit={xAxisUnit}
                  onXAxisUnitChange={setXAxisUnit}
                  onDraw={drawShapeTop}
                  testId="mvt-shape-top-canvas"
                />
                <div className="pointer-events-none absolute left-3 top-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] backdrop-blur-sm">
                  原函数 f(x) · 绿带=递增 · 红带=递减
                </div>
              </div>
              <div className="relative min-h-[190px]">
                <Canvas2D
                  initialViewport={SHAPE_BOT_VP}
                  viewport={botVp}
                  onViewportChange={handleSyncBotVp}
                  isDark={isDark}
                  showPiToggle
                  xAxisUnit={xAxisUnit}
                  onXAxisUnitChange={setXAxisUnit}
                  onDraw={drawShapeBottom}
                  testId="mvt-shape-bot-canvas"
                />
                <div className="pointer-events-none absolute left-3 top-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] backdrop-blur-sm">
                  绿实线：f′(x) · 紫虚线：f″(x)
                </div>
              </div>
            </div>
          ) : (
            <div className="relative min-h-[360px] flex-1">
              <Canvas2D
                key={tab}
                initialViewport={tab === 'cauchy' ? CAUCHY_VP : DEFAULT_VP}
                isDark={isDark}
                showPiToggle={tab === 'lagrange'}
                xAxisUnit={xAxisUnit}
                onXAxisUnitChange={setXAxisUnit}
                onDraw={tab === 'cauchy' ? drawCauchy : drawLagrange}
                testId={tab === 'cauchy' ? 'mvt-cauchy-canvas' : 'mvt-lagrange-canvas'}
              />
            </div>
          )}
        </div>
      }
      controls={
        tab === 'cauchy' ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              {CAUCHY_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectCauchyPreset(p)}
                  className={`rounded-lg border px-2 py-1 text-left text-[11px] font-medium transition ${
                    p.isCounterexample
                      ? 'border-rose-500/35 bg-rose-500/8 text-rose-700 hover:bg-rose-500/15 dark:text-rose-300'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <FormulaInput
              id="mvt-cauchy-g"
              label="参数函数 g(t)"
              value={exprG}
              onChange={setExprG}
              activeVariables={['t']}
              placeholder="如 2cos(t)"
              latexPreview={parsedCG.ok ? parsedCG.expr.latex : null}
              error={parsedCG.ok ? null : parsedCG.error}
            />
            <FormulaInput
              id="mvt-cauchy-f"
              label="参数函数 f(t)"
              value={exprF}
              onChange={setExprF}
              activeVariables={['t']}
              placeholder="如 sin(t)"
              latexPreview={parsedCF.ok ? parsedCF.expr.latex : null}
              error={parsedCF.ok ? null : parsedCF.error}
            />
            <AutoParamSliders controller={autoParams} />
            <SliderControl
              id="mvt-ta"
              label="参数起点"
              symbol="a"
              value={tA}
              min={-Math.PI}
              max={Math.PI}
              step={Math.PI / 12}
              valueLabel={tA.toFixed(2)}
              valueExtra={<MathFormula latex={formatRadianBoundLatex(tA)} className="text-[11px]" />}
              onChange={(v) => setTA(Math.min(v, tB - 0.1))}
            />
            <SliderControl
              id="mvt-tb"
              label="参数终点"
              symbol="b"
              value={tB}
              min={-Math.PI}
              max={Math.PI * 2}
              step={Math.PI / 12}
              valueLabel={tB.toFixed(2)}
              valueExtra={<MathFormula latex={formatRadianBoundLatex(tB)} className="text-[11px]" />}
              onChange={(v) => setTB(Math.max(v, tA + 0.1))}
            />
          </>
        ) : (
          <>
            <div className="flex flex-wrap gap-1">
              {MVT_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectMvtPreset(p)}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                    p.isCounterexample
                      ? 'border-rose-500/35 bg-rose-500/8 text-rose-700 hover:bg-rose-500/15 dark:text-rose-300'
                      : p.isRolle
                        ? 'border-emerald-500/35 bg-emerald-500/8 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <FormulaInput
              id="mvt-fx"
              label="函数表达式 f(x)"
              value={expr}
              onChange={setExpr}
              activeVariables={['x']}
              placeholder="如 x³ − 3x 或 |x|"
              latexPreview={parsedF.ok ? parsedF.expr.latex : null}
              error={parsedF.ok ? null : parsedF.error}
            />
            <AutoParamSliders controller={autoParams} />
            <SliderControl
              id="mvt-a"
              label="左端点"
              symbol="a"
              value={intervalA}
              min={-4}
              max={3.8}
              step={xAxisUnit === 'pi' ? Math.PI / 12 : 0.1}
              snapStep={xAxisUnit === 'pi' ? Math.PI / 12 : undefined}
              valueLabel={intervalA.toFixed(2)}
              valueExtra={
                <MathFormula
                  latex={
                    xAxisUnit === 'pi'
                      ? formatRadianBoundLatex(intervalA)
                      : `a = ${formatExactLatex(intervalA, 2)}`
                  }
                  className="text-[11px]"
                />
              }
              onChange={(v) => {
                const next = xAxisUnit === 'pi' ? snapToPiStep(v, Math.PI / 12) : v;
                setIntervalA(Math.min(next, intervalB - 0.2));
              }}
            />
            <SliderControl
              id="mvt-b"
              label="右端点"
              symbol="b"
              value={intervalB}
              min={-3.8}
              max={Math.PI * 2}
              step={xAxisUnit === 'pi' ? Math.PI / 12 : 0.1}
              snapStep={xAxisUnit === 'pi' ? Math.PI / 12 : undefined}
              valueLabel={intervalB.toFixed(2)}
              valueExtra={
                <MathFormula
                  latex={
                    xAxisUnit === 'pi'
                      ? formatRadianBoundLatex(intervalB)
                      : `b = ${formatExactLatex(intervalB, 2)}`
                  }
                  className="text-[11px]"
                />
              }
              onChange={(v) => {
                const next = xAxisUnit === 'pi' ? snapToPiStep(v, Math.PI / 12) : v;
                setIntervalB(Math.max(next, intervalA + 0.2));
              }}
            />
            {tab === 'shape' && (
              <>
                <SliderControl
                  id="mvt-probe"
                  label="探针位置"
                  symbol="x₀"
                  value={probeX}
                  min={Math.min(intervalA, intervalB)}
                  max={Math.max(intervalA, intervalB)}
                  step={0.05}
                  valueLabel={probeX.toFixed(2)}
                  onChange={setProbeX}
                />
                <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={showDeriv2}
                    onChange={(e) => setShowDeriv2(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>叠加二阶导数 f″(x) 曲线（凹凸性判别）</span>
                </label>
              </>
            )}
          </>
        )
      }
      formulas={
        tab === 'lagrange' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex="f'(\xi) = \frac{f(b) - f(a)}{b - a}" displayMode />
              {Number.isFinite(lagrangeRes.secantSlope) && (
                <div className="mt-1 text-center font-mono text-[11px] text-[var(--text-secondary)]">
                  k = {lagrangeRes.secantSlope.toFixed(4)} · f(a) = {lagrangeRes.fa.toFixed(3)}, f(b) = {lagrangeRes.fb.toFixed(3)}
                </div>
              )}
            </div>

            <div
              className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] ${
                !lagrangeRes.hypothesis.valid
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  : lagrangeRes.isRolle
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
              }`}
            >
              {!lagrangeRes.hypothesis.valid ? (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ) : lagrangeRes.isRolle ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ) : (
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              )}
              <span>{lagrangeRes.notice ?? lagrangeRes.hypothesis.summary}</span>
            </div>

            {lagrangeRes.points.length > 0 && (
              <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                <div className="text-[10px] font-medium text-[var(--text-muted)]">
                  已定位切点（共 {lagrangeRes.points.length} 个）
                </div>
                {lagrangeRes.points.map((pt, i) => (
                  <div key={`${pt.x}-${i}`} className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                      {lagrangeRes.points.length === 1 ? 'ξ' : `ξ${i + 1}`}
                    </span>
                    <MathFormula
                      latex={`\\left(${xAxisUnit === 'pi' ? formatRadianBoundLatex(pt.x) : formatExactLatex(pt.x, 3)},\\ ${formatExactLatex(pt.y, 3)}\\right)`}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : tab === 'cauchy' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex="[f(b)-f(a)]g'(\xi) - [g(b)-g(a)]f'(\xi) = 0" displayMode />
            </div>
            {cauchyRes.notice && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                {cauchyRes.notice}
              </div>
            )}
            <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <div className="text-[10px] font-medium text-[var(--text-muted)]">
                柯西中值点（共 {cauchyRes.points.length} 个）
              </div>
              {cauchyRes.points.map((pt, i) => (
                <div key={`${pt.t}-${i}`} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-emerald-600 dark:text-emerald-400">
                    <MathFormula latex={`\\xi_{${i + 1}} = ${formatCauchyXiLatex(pt.t)}`} />
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    <MathFormula latex={formatExactCoordLatex(pt.gx, pt.fy, 2)} />
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-[11px] space-y-1">
              <div>f({probeX.toFixed(2)}) = {Number.isFinite(probeF) ? probeF.toFixed(3) : '—'}</div>
              <div className="text-emerald-600 dark:text-emerald-400">f′({probeX.toFixed(2)}) = {Number.isFinite(probeD1) ? probeD1.toFixed(3) : '—'}</div>
              <div className="text-violet-600 dark:text-violet-400">f″({probeX.toFixed(2)}) = {Number.isFinite(probeD2) ? probeD2.toFixed(3) : '—'}</div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 space-y-1">
              <div className="text-[10px] font-medium text-[var(--text-muted)]">单调区间</div>
              <div className="flex flex-wrap gap-1">
                {shapeRes.monotonicity.map((m, i) => (
                  <span
                    key={`m-${i}`}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      m.label === '递增'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    [{m.from.toFixed(2)}, {m.to.toFixed(2)}] {m.label}
                  </span>
                ))}
              </div>
              <div className="pt-1 text-[10px] font-medium text-[var(--text-muted)]">凹凸区间</div>
              <div className="flex flex-wrap gap-1">
                {shapeRes.isZeroCurvature || shapeRes.concavity.length === 0 ? (
                  <span className="rounded bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                    {shapeRes.isZeroCurvature
                      ? '无严格凹凸性（线性/常函数，f″(x) ≡ 0）'
                      : '区间内无严格凹凸段'}
                  </span>
                ) : (
                  shapeRes.concavity.map((c, i) => (
                    <span
                      key={`c-${i}`}
                      className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-700 dark:text-violet-300"
                    >
                      [{c.from.toFixed(2)}, {c.to.toFixed(2)}] {c.label}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        )
      }
      intuition={
        <p>
          <strong>罗尔/拉格朗日中值定理</strong>说明光滑曲线上必有切线平行于两端点弦；<strong>柯西定理</strong>将其推广为参数曲线的共线切点；而 <strong>|x|</strong> 尖点、<strong>1/x</strong> 无穷间断与 <strong>⌊x⌋</strong> 跳跃间断直观展示了连续或可导前提缺失时定理为何失效。
        </p>
      }
    />
  );
}
