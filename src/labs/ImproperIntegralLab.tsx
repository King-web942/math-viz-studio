import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import type { DrawHelpers } from '../engines/canvas2d/draw';
import { AutoParamSliders, FormulaInput, useAutoParams } from '../components/FormulaInput';
import {
  SUBSTITUTION_CASES,
  buildSubstitutionSlices,
  computePIntegralState,
  getSubstitutionCase,
  type PTestKind,
  type SubstitutionCase,
} from '../math/improperIntegral';
import { adaptiveSimpson, parseExpression } from '../math/expression';

type ImproperTab = 'p_test' | 'substitution';

const P_PRESETS = [0.5, 1.0, 1.5, 2.0];

function getDefaultPTopViewport(kind: PTestKind): Viewport2D {
  return kind === 'infinite'
    ? { centerX: 6.5, centerY: 1.2, scaleX: 38, scaleY: 90 }
    : { centerX: 0.52, centerY: 2.2, scaleX: 320, scaleY: 46 };
}

function getDefaultPBottomViewport(kind: PTestKind, converges: boolean, exactLimit: number | null): Viewport2D {
  const maxY = converges && exactLimit !== null ? Math.min(18, Math.max(3.2, exactLimit * 1.45)) : 8.5;
  const centerY = maxY * 0.48;
  const scaleY = Math.max(12, Math.min(110, 160 / maxY));
  return kind === 'infinite'
    ? { centerX: 15.5, centerY, scaleX: 18, scaleY }
    : { centerX: 0.25, centerY, scaleX: 360, scaleY };
}

function getSubXViewport(caseId: string): Viewport2D {
  if (caseId === 'trig_arcsin') {
    return { centerX: 0.52, centerY: 2.1, scaleX: 240, scaleY: 50 };
  }
  return { centerX: 5.2, centerY: 0.55, scaleX: 28, scaleY: 165 };
}

function getSubUViewport(caseId: string): Viewport2D {
  if (caseId === 'trig_arcsin') {
    return { centerX: Math.PI / 4, centerY: 0.72, scaleX: 155, scaleY: 155 };
  }
  return { centerX: 0.5, centerY: 0.65, scaleX: 230, scaleY: 165 };
}

export default function ImproperIntegralLab() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<ImproperTab>('p_test');

  // --- Tab 1: p-integral state + optional custom integrand ---
  const [kind, setKind] = useState<PTestKind>('infinite');
  const [pMode, setPMode] = useState<'p_rule' | 'custom'>('p_rule');
  const [customExpr, setCustomExpr] = useState<string>('exp(-a*x)');
  const parsedCustom = useMemo(
    () => parseExpression(customExpr, { variables: ['x'] }),
    [customExpr],
  );
  const autoParams = useAutoParams(
    parsedCustom.ok ? parsedCustom.expr.params : [],
    parsedCustom.ok && pMode === 'custom',
  );
  const customParamVals = autoParams.values;
  const customEval = useCallback(
    (x: number) =>
      parsedCustom.ok ? parsedCustom.expr.evaluate({ ...customParamVals, x }) : Number.NaN,
    [parsedCustom, customParamVals],
  );
  const [p, setP] = useState<number>(1.5);
  const [mParam, setMParam] = useState<number>(12);
  const [epsParam, setEpsParam] = useState<number>(0.12);
  const [pPlaying, setPPlaying] = useState<boolean>(false);

  const pState = useMemo(() => {
    if (pMode === 'p_rule') {
      return computePIntegralState(kind, p, kind === 'infinite' ? mParam : epsParam);
    }
    const xA = kind === 'infinite' ? 1 : epsParam;
    const xB = kind === 'infinite' ? mParam : 1;
    const val = parsedCustom.ok ? adaptiveSimpson(customEval, xA, xB, 1e-5, 11) : 0;
    const tailVal =
      kind === 'infinite' && parsedCustom.ok
        ? adaptiveSimpson(customEval, mParam, mParam + 20, 1e-4, 9)
        : kind === 'singular' && parsedCustom.ok
          ? adaptiveSimpson(customEval, Math.max(1e-4, epsParam * 0.25), epsParam, 1e-4, 9)
          : 0;
    const approxConverges =
      Number.isFinite(val) && Number.isFinite(tailVal) && Math.abs(tailVal) < 0.08;
    return {
      kind,
      p,
      limitParam: kind === 'infinite' ? mParam : epsParam,
      partialValue: Number.isFinite(val) ? val : 0,
      converges: approxConverges,
      exactLimit: null,
    };
  }, [pMode, kind, p, mParam, epsParam, parsedCustom.ok, customEval]);

  const [pTopVp, setPTopVp] = useState<Viewport2D>(() => getDefaultPTopViewport('infinite'));
  const [pBottomVp, setPBottomVp] = useState<Viewport2D>(() =>
    getDefaultPBottomViewport('infinite', true, 2),
  );

  // --- Tab 2: substitution dual-view state ---
  const [subCaseId, setSubCaseId] = useState<string>('inv_arctan');
  const [subScaleA, setSubScaleA] = useState<number>(1.0);
  const baseSubCase = useMemo(() => getSubstitutionCase(subCaseId), [subCaseId]);
  const subCase: SubstitutionCase = useMemo(() => {
    const a = Math.max(0.4, Math.min(2.5, subScaleA));
    if (Math.abs(a - 1) < 1e-3) return baseSubCase;
    if (baseSubCase.id === 'inv_arctan') {
      return {
        ...baseSubCase,
        xDomain: [a, a * 10],
        totalExact: Math.PI / (4 * a),
        totalLatex: `\\int_{${a.toFixed(1)}}^{+\\infty}\\frac{dx}{${(a * a).toFixed(2)}+x^2}=\\int_0^1\\frac{du}{${a.toFixed(1)}(1+u^2)}=\\frac{\\pi}{${(4 * a).toFixed(1)}}`,
        transformLatex: `u = \\tfrac{${a.toFixed(1)}}{x},\\quad dx = -\\tfrac{${a.toFixed(1)}}{u^2}\\,du`,
        jacobianLatex: `\\left|\\frac{dx}{du}\\right| = \\frac{${a.toFixed(1)}}{u^2}`,
        f: (x) => 1 / (a * a + x * x),
        g: (u) => 1 / (a * (1 + u * u)),
        xFromU: (u) => a / Math.max(1e-4, u),
        uFromX: (x) => a / Math.max(1e-4, x),
        jacobianFromU: (u) => a / (u * u),
        Fx: (x) => Math.atan(x / a) / a,
        Gu: (u) => Math.atan(u) / a,
      };
    }
    if (baseSubCase.id === 'inv_square') {
      return {
        ...baseSubCase,
        xDomain: [a, a * 10],
        totalExact: 1 / a,
        totalLatex: `\\int_{${a.toFixed(1)}}^{+\\infty}\\frac{dx}{x^2}=\\int_0^1\\frac{1}{${a.toFixed(1)}}\\,du=${(1 / a).toFixed(3)}`,
        transformLatex: `u = \\tfrac{${a.toFixed(1)}}{x},\\quad dx = -\\tfrac{${a.toFixed(1)}}{u^2}\\,du`,
        jacobianLatex: `\\left|\\frac{dx}{du}\\right| = \\frac{${a.toFixed(1)}}{u^2}`,
        f: (x) => 1 / (x * x),
        g: () => 1 / a,
        xFromU: (u) => a / Math.max(1e-4, u),
        uFromX: (x) => a / Math.max(1e-4, x),
        jacobianFromU: (u) => a / (u * u),
        Fx: (x) => -1 / x,
        Gu: (u) => u / a,
      };
    }
    return {
      ...baseSubCase,
      xDomain: [0, a],
      totalExact: Math.PI / 2,
      totalLatex: `\\int_0^{${a.toFixed(1)}}\\frac{dx}{\\sqrt{${(a * a).toFixed(2)}-x^2}}=\\int_0^{\\frac{\\pi}{2}}1\\,du=\\frac{\\pi}{2}`,
      transformLatex: `x = ${a.toFixed(1)}\\sin u,\\quad dx = ${a.toFixed(1)}\\cos u\\,du`,
      jacobianLatex: `\\left|\\frac{dx}{du}\\right| = ${a.toFixed(1)}\\cos u`,
      f: (x) => {
        const inside = a * a - x * x;
        return inside <= 1e-6 ? Number.POSITIVE_INFINITY : 1 / Math.sqrt(inside);
      },
      g: () => 1,
      xFromU: (u) => a * Math.sin(u),
      uFromX: (x) => Math.asin(Math.max(-1, Math.min(1, x / a))),
      jacobianFromU: (u) => a * Math.cos(u),
      Fx: (x) => Math.asin(Math.max(-1, Math.min(1, x / a))),
      Gu: (u) => u,
    };
  }, [baseSubCase, subScaleA]);
  const [sliceCount, setSliceCount] = useState<number>(8);
  const [activeSliceIdx, setActiveSliceIdx] = useState<number>(2);
  const [subPlaying, setSubPlaying] = useState<boolean>(false);
  const [subXVp, setSubXVp] = useState<Viewport2D>(() => getSubXViewport('inv_arctan'));
  const [subUVp, setSubUVp] = useState<Viewport2D>(() => getSubUViewport('inv_arctan'));

  const slices = useMemo(
    () => buildSubstitutionSlices(subCase, sliceCount),
    [subCase, sliceCount],
  );
  const clampedSliceIdx = Math.max(0, Math.min(slices.length - 1, activeSliceIdx));
  const activeSlice = slices[clampedSliceIdx] ?? slices[0];

  const pSweepDirRef = useRef<1 | -1>(1);

  // Animate M or ε sweep in p-test mode
  useEffect(() => {
    if (!pPlaying || tab !== 'p_test') return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (kind === 'infinite') {
        setMParam((prev) => {
          const next = prev + dt * 6.5 * pSweepDirRef.current;
          if (next >= 30) {
            pSweepDirRef.current = -1;
            return 30;
          }
          if (next <= 2) {
            pSweepDirRef.current = 1;
            return 2;
          }
          return next;
        });
      } else {
        setEpsParam((prev) => {
          const next = prev - dt * 0.14 * pSweepDirRef.current;
          if (next <= 0.005) {
            pSweepDirRef.current = -1;
            return 0.005;
          }
          if (next >= 0.5) {
            pSweepDirRef.current = 1;
            return 0.5;
          }
          return next;
        });
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [pPlaying, tab, kind]);

  // Animate slice sweep in substitution mode
  useEffect(() => {
    if (!subPlaying || tab !== 'substitution') return;
    const timer = window.setInterval(() => {
      setActiveSliceIdx((prev) => (prev + 1) % slices.length);
    }, 680);
    return () => window.clearInterval(timer);
  }, [subPlaying, tab, slices.length]);

  const handleSelectKind = useCallback(
    (nextKind: PTestKind) => {
      setPPlaying(false);
      setKind(nextKind);
      const nextState = computePIntegralState(
        nextKind,
        p,
        nextKind === 'infinite' ? mParam : epsParam,
      );
      setPTopVp(getDefaultPTopViewport(nextKind));
      setPBottomVp(
        getDefaultPBottomViewport(nextKind, nextState.converges, nextState.exactLimit),
      );
    },
    [p, mParam, epsParam],
  );

  const handleChangeP = useCallback(
    (nextP: number) => {
      setP(nextP);
      const nextState = computePIntegralState(
        kind,
        nextP,
        kind === 'infinite' ? mParam : epsParam,
      );
      setPBottomVp(
        getDefaultPBottomViewport(kind, nextState.converges, nextState.exactLimit),
      );
    },
    [kind, mParam, epsParam],
  );

  const handleResetPTest = useCallback(() => {
    setPPlaying(false);
    const defaultP = 1.5;
    setP(defaultP);
    setMParam(12);
    setEpsParam(0.12);
    const nextState = computePIntegralState(
      kind,
      defaultP,
      kind === 'infinite' ? 12 : 0.12,
    );
    setPTopVp(getDefaultPTopViewport(kind));
    setPBottomVp(
      getDefaultPBottomViewport(kind, nextState.converges, nextState.exactLimit),
    );
  }, [kind]);

  const handleSelectSubCase = useCallback((id: string) => {
    setSubPlaying(false);
    setSubCaseId(id);
    setActiveSliceIdx(2);
    setSubXVp(getSubXViewport(id));
    setSubUVp(getSubUViewport(id));
  }, []);

  const handleResetSub = useCallback(() => {
    setSubPlaying(false);
    setSliceCount(8);
    setActiveSliceIdx(2);
    setSubXVp(getSubXViewport(subCase.id));
    setSubUVp(getSubUViewport(subCase.id));
  }, [subCase.id]);

  // --- Draw handlers for p-integral ---
  const drawPTop = useCallback(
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
      helpers.drawAxes({ xLabel: 'x', yLabel: pMode === 'p_rule' ? 'f(x)' : 'y' });

      const yClampMin = Math.max(bounds.yMin, -50);
      const yClampMax = Math.min(bounds.yMax, 50);
      const clampY = (val: number) =>
        Number.isFinite(val) ? Math.max(yClampMin, Math.min(yClampMax, val)) : yClampMax;

      const xStart = kind === 'infinite' ? 1 : epsParam;
      const xEnd = kind === 'infinite' ? mParam : 1;

      const evalIntegrand = (sx: number) =>
        pMode === 'p_rule' ? Math.pow(sx, -p) : customEval(sx);

      // Shaded area polygon clamped to viewport bounds
      if (xEnd > xStart) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, width, height);
        ctx.clip();

        ctx.beginPath();
        const pStart = helpers.toScreen(xStart, clampY(0));
        ctx.moveTo(pStart.x, pStart.y);
        const samples = 160;
        for (let i = 0; i <= samples; i++) {
          const sx = xStart + (i / samples) * (xEnd - xStart);
          const sy = clampY(evalIntegrand(sx));
          const pt = helpers.toScreen(sx, sy);
          ctx.lineTo(pt.x, pt.y);
        }
        const pEnd = helpers.toScreen(xEnd, clampY(0));
        ctx.lineTo(pEnd.x, pEnd.y);
        ctx.closePath();

        ctx.fillStyle = pState.converges
          ? theme.isDark
            ? 'rgba(52, 211, 153, 0.25)'
            : 'rgba(5, 150, 105, 0.18)'
          : theme.isDark
            ? 'rgba(251, 113, 133, 0.26)'
            : 'rgba(225, 29, 72, 0.18)';
        ctx.fill();
        ctx.restore();
      }

      // Vertical boundary lines
      helpers.drawSegment(xStart, bounds.yMin, xStart, bounds.yMax, theme.accentCyan, 1.4, [4, 4]);
      helpers.drawSegment(xEnd, bounds.yMin, xEnd, bounds.yMax, theme.accentAmber, 1.6, [4, 3]);

      // Function curve
      const curveMin = Math.max(0.002, bounds.xMin);
      if (curveMin < bounds.xMax) {
        helpers.drawFunction(
          (x) => (x > 1e-4 ? evalIntegrand(x) : Number.NaN),
          theme.primary,
          2.6,
          { xMin: curveMin, xMax: bounds.xMax },
        );
      }
    },
    [kind, p, pMode, customEval, mParam, epsParam, pState.converges],
  );

  const drawPBottom = useCallback(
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
      helpers.drawAxes({
        xLabel: kind === 'infinite' ? 'M' : 'ε',
        yLabel: kind === 'infinite' ? 'I(M)' : 'I(ε)',
      });

      const yClampMin = Math.max(bounds.yMin, -50);
      const yClampMax = Math.min(bounds.yMax, 50);

      // Horizontal asymptote L when convergent
      if (pState.converges && pState.exactLimit !== null) {
        helpers.drawSegment(
          bounds.xMin,
          pState.exactLimit,
          bounds.xMax,
          pState.exactLimit,
          theme.accentEmerald,
          1.7,
          [6, 4],
        );
        helpers.drawScreenLabel(
          `收敛极限 L = ${pState.exactLimit.toFixed(3)}`,
          Math.max(120, width - 135),
          Math.max(24, Math.min(height - 20, helpers.toScreen(0, pState.exactLimit).y - 12)),
          theme.accentEmerald,
          { font: '600 11px ui-monospace, monospace' },
        );
      }

      // Partial integral curve clipped to viewport
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();

      const curveMin = kind === 'infinite' ? Math.max(1.01, bounds.xMin) : Math.max(0.004, bounds.xMin);
      const curveMax = kind === 'infinite' ? Math.min(32, bounds.xMax) : Math.min(0.99, bounds.xMax);
      if (curveMin < curveMax) {
        if (pMode === 'p_rule') {
          helpers.drawFunction(
            (t) => {
              const st = computePIntegralState(kind, p, t);
              if (!Number.isFinite(st.partialValue)) return Number.NaN;
              return Math.max(yClampMin - 2, Math.min(yClampMax + 2, st.partialValue));
            },
            pState.converges ? theme.accentEmerald : theme.accentRose,
            2.6,
            { xMin: curveMin, xMax: curveMax },
          );
        } else if (parsedCustom.ok) {
          // Sample cumulative integral curve efficiently for custom f(x)
          const pts: Array<{ x: number; y: number }> = [];
          const nPts = 64;
          let acc = 0;
          if (kind === 'infinite') {
            let prevT = 1;
            for (let i = 0; i <= nPts; i++) {
              const t = 1 + (i / nPts) * (Math.min(30, curveMax) - 1);
              if (i > 0) acc += adaptiveSimpson(customEval, prevT, t, 1e-4, 8);
              prevT = t;
              if (Number.isFinite(acc)) {
                pts.push({ x: t, y: Math.max(yClampMin - 2, Math.min(yClampMax + 2, acc)) });
              }
            }
          } else {
            let prevT = 1;
            for (let i = 0; i <= nPts; i++) {
              const t = 1 - (i / nPts) * (1 - Math.max(0.005, curveMin));
              if (i > 0) acc += adaptiveSimpson(customEval, t, prevT, 1e-4, 8);
              prevT = t;
              if (Number.isFinite(acc)) {
                pts.push({ x: t, y: Math.max(yClampMin - 2, Math.min(yClampMax + 2, acc)) });
              }
            }
          }
          helpers.drawPolyline(pts, pState.converges ? theme.accentEmerald : theme.accentRose, 2.5);
        }
      }
      ctx.restore();

      const curX = kind === 'infinite' ? mParam : epsParam;
      const curY = pState.partialValue;
      if (Number.isFinite(curY) && curY <= yClampMax) {
        helpers.drawPoint(curX, curY, theme.accentAmber, 5.5);
        helpers.drawLabel(
          `I = ${curY.toFixed(3)}`,
          curX,
          curY,
          theme.accentAmber,
          { offsetX: 8, offsetY: -12, font: '600 11px ui-monospace, monospace' },
        );
      } else {
        helpers.drawScreenLabel(
          `发散溢出视野: I = ${curY > 1000 ? curY.toExponential(2) : curY.toFixed(2)} → +∞`,
          14,
          42,
          theme.accentRose,
          { font: '600 11px ui-monospace, monospace' },
        );
      }

      helpers.drawScreenLabel(
        pState.converges
          ? `部分积分曲线（${kind === 'infinite' ? 'p > 1 收敛' : 'p < 1 收敛'}）`
          : `部分积分曲线（${kind === 'infinite' ? 'p ≤ 1 发散至 +∞' : 'p ≥ 1 发散至 +∞'}）`,
        14,
        20,
        theme.tickText,
        { font: '600 11px system-ui, sans-serif', bg: false },
      );
    },
    [kind, p, pMode, parsedCustom.ok, customEval, mParam, epsParam, pState],
  );

  // --- Draw handlers for substitution dual view ---
  const drawSubX = useCallback(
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

      const yClampMin = Math.max(bounds.yMin, -50);
      const yClampMax = Math.min(bounds.yMax, 50);
      const clampY = (val: number) =>
        Number.isFinite(val) ? Math.max(yClampMin, Math.min(yClampMax, val)) : yClampMax;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();

      // Render all slices in x-domain
      slices.forEach((slice, idx) => {
        const isActive = idx === clampedSliceIdx;
        ctx.beginPath();
        const p0 = helpers.toScreen(slice.x0, clampY(0));
        ctx.moveTo(p0.x, p0.y);
        const subSamples = 20;
        for (let i = 0; i <= subSamples; i++) {
          const sx = slice.x0 + (i / subSamples) * (slice.x1 - slice.x0);
          const sy = clampY(subCase.f(sx));
          const pt = helpers.toScreen(sx, sy);
          ctx.lineTo(pt.x, pt.y);
        }
        const p1 = helpers.toScreen(slice.x1, clampY(0));
        ctx.lineTo(p1.x, p1.y);
        ctx.closePath();

        ctx.fillStyle = isActive
          ? theme.isDark
            ? 'rgba(251, 191, 36, 0.45)'
            : 'rgba(217, 119, 6, 0.34)'
          : theme.isDark
            ? 'rgba(96, 165, 250, 0.2)'
            : 'rgba(37, 99, 235, 0.14)';
        ctx.fill();
        ctx.strokeStyle = isActive ? theme.accentAmber : theme.primary;
        ctx.lineWidth = isActive ? 2 : 0.9;
        ctx.stroke();
      });
      ctx.restore();

      // Curve f(x)
      const xMin = Math.max(bounds.xMin, subCase.xDomain[0]);
      const xMax = Math.min(bounds.xMax, subCase.xDomain[1] - (subCase.id === 'trig_arcsin' ? 1e-3 : 0));
      if (xMin < xMax) {
        helpers.drawFunction(
          (xv) => clampY(subCase.f(xv)),
          theme.primary,
          2.6,
          { xMin, xMax },
        );
      }
    },
    [subCase, slices, clampedSliceIdx],
  );

  const drawSubU = useCallback(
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
      helpers.drawAxes({
        xLabel: 'u',
        yLabel: 'g(u)',
        piTicksX: subCase.id === 'trig_arcsin',
      });

      const yClampMin = Math.max(bounds.yMin, -50);
      const yClampMax = Math.min(bounds.yMax, 50);
      const clampY = (val: number) =>
        Number.isFinite(val) ? Math.max(yClampMin, Math.min(yClampMax, val)) : yClampMax;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();

      slices.forEach((slice, idx) => {
        const isActive = idx === clampedSliceIdx;
        ctx.beginPath();
        const p0 = helpers.toScreen(slice.u0, clampY(0));
        ctx.moveTo(p0.x, p0.y);
        const subSamples = 16;
        for (let i = 0; i <= subSamples; i++) {
          const su = slice.u0 + (i / subSamples) * (slice.u1 - slice.u0);
          const sy = clampY(subCase.g(su));
          const pt = helpers.toScreen(su, sy);
          ctx.lineTo(pt.x, pt.y);
        }
        const p1 = helpers.toScreen(slice.u1, clampY(0));
        ctx.lineTo(p1.x, p1.y);
        ctx.closePath();

        ctx.fillStyle = isActive
          ? theme.isDark
            ? 'rgba(251, 191, 36, 0.45)'
            : 'rgba(217, 119, 6, 0.34)'
          : theme.isDark
            ? 'rgba(52, 211, 153, 0.22)'
            : 'rgba(5, 150, 105, 0.16)';
        ctx.fill();
        ctx.strokeStyle = isActive ? theme.accentAmber : theme.accentEmerald;
        ctx.lineWidth = isActive ? 2 : 0.9;
        ctx.stroke();
      });
      ctx.restore();

      const uMin = Math.max(bounds.xMin, subCase.uDomain[0]);
      const uMax = Math.min(bounds.xMax, subCase.uDomain[1]);
      if (uMin < uMax) {
        helpers.drawFunction(
          (uv) => clampY(subCase.g(uv)),
          theme.accentEmerald,
          2.6,
          { xMin: uMin, xMax: uMax },
        );
      }
    },
    [subCase, slices, clampedSliceIdx],
  );

  const widthRatio = activeSlice.du > 1e-8 ? activeSlice.dx / activeSlice.du : 0;

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setSubPlaying(false);
                  setTab('p_test');
                }}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                  tab === 'p_test'
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                p-积分临界实验
              </button>
              <button
                type="button"
                onClick={() => {
                  setPPlaying(false);
                  setTab('substitution');
                }}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                  tab === 'substitution'
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                换元双视图对照
              </button>
            </div>
            <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">
              {tab === 'p_test'
                ? '观察 p = 1 临界收敛边界与部分积分极限'
                : '同步高亮微元条带，验证雅可比伸缩与面积守恒'}
            </span>
          </div>

          {tab === 'p_test' ? (
            <div className="flex min-h-0 flex-1 flex-col divide-y divide-[var(--border-subtle)]">
              <div className="relative min-h-[230px] flex-[1.25]">
                <Canvas2D
                  initialViewport={getDefaultPTopViewport(kind)}
                  viewport={pTopVp}
                  onViewportChange={setPTopVp}
                  onReset={() => setPTopVp(getDefaultPTopViewport(kind))}
                  isDark={isDark}
                  showPiToggle
                  onDraw={drawPTop}
                  testId="improper-p-top-canvas"
                  toolbarExtra={
                    <button
                      type="button"
                      onClick={() => setPPlaying((prev) => !prev)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                        pPlaying
                          ? 'bg-[var(--accent)] text-white'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {pPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {pPlaying ? '暂停' : '扫描'}
                    </button>
                  }
                />
                <div className="pointer-events-none absolute left-3 top-2 rounded-md border border-[var(--border-subtle)]/70 bg-[var(--bg-surface)]/85 px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] backdrop-blur">
                  {kind === 'infinite' ? (
                    <>
                      无穷限 <MathFormula latex={`\\int_1^{M} ${pMode === 'p_rule' ? 'x^{-p}' : 'f(x)'}\\,dx`} /> · M = {mParam.toFixed(1)}
                    </>
                  ) : (
                    <>
                      瑕积分 <MathFormula latex={`\\int_{\\varepsilon}^{1} ${pMode === 'p_rule' ? 'x^{-p}' : 'f(x)'}\\,dx`} /> · ε = {epsParam.toFixed(3)}
                    </>
                  )}
                </div>
              </div>
              <div className="relative min-h-[190px] flex-1">
                <Canvas2D
                  initialViewport={getDefaultPBottomViewport(kind, pState.converges, pState.exactLimit)}
                  viewport={pBottomVp}
                  onViewportChange={setPBottomVp}
                  onReset={() =>
                    setPBottomVp(
                      getDefaultPBottomViewport(kind, pState.converges, pState.exactLimit),
                    )
                  }
                  isDark={isDark}
                  showToolbar={false}
                  onDraw={drawPBottom}
                  testId="improper-p-bottom-canvas"
                />
              </div>
            </div>
          ) : (
            <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--border-subtle)] md:grid-cols-2 md:divide-x md:divide-y-0">
              <div className="flex min-h-[260px] flex-col">
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  <span className="truncate">
                    原坐标 <MathFormula latex="x" /> 视图 · 条带 k={clampedSliceIdx + 1} [{activeSlice.x0.toFixed(2)}, {activeSlice.x1.toFixed(2)}]
                  </span>
                </div>
                <div className="relative min-h-[220px] flex-1">
                  <Canvas2D
                    initialViewport={getSubXViewport(subCase.id)}
                    viewport={subXVp}
                    onViewportChange={setSubXVp}
                    onReset={() => setSubXVp(getSubXViewport(subCase.id))}
                    isDark={isDark}
                    onDraw={drawSubX}
                    testId="improper-sub-x-canvas"
                    toolbarExtra={
                      <button
                        type="button"
                        onClick={() => setSubPlaying((prev) => !prev)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                          subPlaying
                            ? 'bg-[var(--accent)] text-white'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        {subPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                        {subPlaying ? '暂停' : '轮播微元'}
                      </button>
                    }
                  />
                </div>
              </div>
              <div className="flex min-h-[260px] flex-col">
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  <span className="truncate">
                    换元坐标 <MathFormula latex="u" /> 视图 · 对应条带 [{activeSlice.u0.toFixed(2)}, {activeSlice.u1.toFixed(2)}]
                  </span>
                </div>
                <div className="relative min-h-[220px] flex-1">
                  <Canvas2D
                    initialViewport={getSubUViewport(subCase.id)}
                    viewport={subUVp}
                    onViewportChange={setSubUVp}
                    onReset={() => setSubUVp(getSubUViewport(subCase.id))}
                    isDark={isDark}
                    onDraw={drawSubU}
                    testId="improper-sub-u-canvas"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      }
      controls={
        tab === 'p_test' ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => handleSelectKind('infinite')}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  kind === 'infinite'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="inline-flex flex-col items-center leading-tight">
                  <span>无穷限</span>
                  <MathFormula latex="\int_{1}^{+\infty} x^{-p}\,dx" className="text-[11px]" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectKind('singular')}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  kind === 'singular'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="inline-flex flex-col items-center leading-tight">
                  <span>无界瑕积分</span>
                  <MathFormula latex="\int_{0}^{1} x^{-p}\,dx" className="text-[11px]" />
                </span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setPMode('p_rule')}
                className={`rounded-lg border px-2 py-1 text-xs font-medium transition ${
                  pMode === 'p_rule'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                }`}
              >
                p-积分临界规律
              </button>
              <button
                type="button"
                onClick={() => setPMode('custom')}
                className={`rounded-lg border px-2 py-1 text-xs font-medium transition ${
                  pMode === 'custom'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                }`}
              >
                自定义被积函数
              </button>
            </div>

            {pMode === 'p_rule' ? (
              <>
                <SliderControl
                  id="improper-p"
                  label="幂指数"
                  symbol="p"
                  value={p}
                  min={0.2}
                  max={2.8}
                  step={0.05}
                  valueLabel={p.toFixed(2)}
                  accentColor="#2563eb"
                  onChange={handleChangeP}
                />

                <div className="flex flex-wrap gap-1">
                  {P_PRESETS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => handleChangeP(val)}
                      className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition ${
                        Math.abs(p - val) < 0.02
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      p={val.toFixed(1)}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <FormulaInput
                  id="improper-custom-expr"
                  label="自定义 f(x)"
                  value={customExpr}
                  onChange={setCustomExpr}
                  latexPreview={parsedCustom.ok ? `f(x) = ${parsedCustom.expr.latex}` : null}
                  error={parsedCustom.ok ? null : parsedCustom.error}
                  activeVariables={['x']}
                />
                <div className="flex flex-wrap gap-1">
                  {['exp(-a*x)', '1/(1+x^2)', '1/sqrt(x)', '1/x'].map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      onClick={() => setCustomExpr(ex)}
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    >
                      {ex}
                    </button>
                  ))}
                </div>
                <AutoParamSliders controller={autoParams} />
              </div>
            )}

            {kind === 'infinite' ? (
              <SliderControl
                id="improper-m"
                label="积分上限"
                symbol="M"
                value={mParam}
                min={2}
                max={30}
                step={0.2}
                valueLabel={mParam.toFixed(1)}
                accentColor="#d97706"
                onChange={(v) => {
                  setPPlaying(false);
                  setMParam(v);
                }}
              />
            ) : (
              <SliderControl
                id="improper-eps"
                label="逼近下限"
                symbol="ε"
                value={epsParam}
                min={0.005}
                max={0.5}
                step={0.005}
                valueLabel={epsParam.toFixed(3)}
                accentColor="#d97706"
                onChange={(v) => {
                  setPPlaying(false);
                  setEpsParam(v);
                }}
              />
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPPlaying((prev) => !prev)}
                className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  pPlaying
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {pPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {pPlaying ? '暂停扫描' : kind === 'infinite' ? '动画推远 M' : '动画逼近 ε→0'}
              </button>
              <button
                type="button"
                onClick={handleResetPTest}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重置
              </button>
            </div>

            <div
              className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                pState.converges
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              {pState.converges
                ? `收敛：有限极限值 L = ${pState.exactLimit?.toFixed(4)}`
                : Math.abs(p - 1) < 1e-3
                  ? '临界发散（p = 1 呈对数增长至 +∞）'
                  : '发散：部分积分无界趋于 +∞'}
            </div>
          </>
        ) : (
          <>
            <div className="space-y-1.5">
              {SUBSTITUTION_CASES.map((item) => {
                const katexLabel =
                  item.id === 'inv_arctan'
                    ? <>倒数换元 <MathFormula latex="\frac{1}{1+x^2}" className="text-[11px]" /></>
                    : item.id === 'inv_square'
                      ? <>倒数换元 <MathFormula latex="\frac{1}{x^2}" className="text-[11px]" /></>
                      : <>三角代换 <MathFormula latex="\frac{1}{\sqrt{1-x^2}}" className="text-[11px]" /></>;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSubCase(item.id)}
                    className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition ${
                      item.id === subCase.id
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">{katexLabel}</span>
                  </button>
                );
              })}
            </div>

            <SliderControl
              id="sub-scale-a"
              label="尺度参数"
              symbol="a"
              value={subScaleA}
              min={0.5}
              max={2.0}
              step={0.1}
              valueLabel={subScaleA.toFixed(1)}
              accentColor="#059669"
              onChange={setSubScaleA}
            />

            <SliderControl
              id="sub-slices"
              label="分割条带数"
              symbol="N"
              value={sliceCount}
              min={4}
              max={16}
              step={1}
              valueLabel={`${sliceCount}`}
              accentColor="#2563eb"
              onChange={setSliceCount}
            />

            <SliderControl
              id="sub-k"
              label="当前对照微元"
              symbol="k"
              value={clampedSliceIdx}
              min={0}
              max={Math.max(0, slices.length - 1)}
              step={1}
              valueLabel={`#${clampedSliceIdx + 1}`}
              editValue={clampedSliceIdx + 1}
              editMin={1}
              editMax={Math.max(1, slices.length)}
              editDecimals={0}
              keypadMode="basic"
              onEditStart={() => setSubPlaying(false)}
              onCommitEdit={(val) => {
                setSubPlaying(false);
                setActiveSliceIdx(Math.max(0, Math.min(slices.length - 1, Math.round(val) - 1)));
              }}
              formatPreview={(v) => `第 #${v} 条微元`}
              accentColor="#d97706"
              onChange={(val) => {
                setSubPlaying(false);
                setActiveSliceIdx(val);
              }}
            />

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSubPlaying((prev) => !prev)}
                className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  subPlaying
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {subPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {subPlaying ? '暂停轮播' : '动画轮播微元'}
              </button>
              <button
                type="button"
                onClick={handleResetSub}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重置
              </button>
            </div>
          </>
        )
      }
      formulas={
        tab === 'p_test' ? (
          <>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula
                latex={
                  kind === 'infinite'
                    ? `I(M)=\\int_1^{${mParam.toFixed(1)}} x^{-${p.toFixed(2)}}\\,dx = ${
                        pState.partialValue > 1000
                          ? pState.partialValue.toExponential(3)
                          : pState.partialValue.toFixed(4)
                      }`
                    : `I(\\varepsilon)=\\int_{${epsParam.toFixed(3)}}^{1} x^{-${p.toFixed(2)}}\\,dx = ${
                        pState.partialValue > 1000
                          ? pState.partialValue.toExponential(3)
                          : pState.partialValue.toFixed(4)
                      }`
                }
                displayMode
              />
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
              <MathFormula
                latex={
                  kind === 'infinite'
                    ? `\\text{收敛判别: } p = ${p.toFixed(2)} ${pState.converges ? '> 1 \\text{（收敛）}' : '\\le 1 \\text{（发散）}'}`
                    : `\\text{收敛判别: } p = ${p.toFixed(2)} ${pState.converges ? '< 1 \\text{（收敛）}' : '\\ge 1 \\text{（发散）}'}`
                }
              />
            </div>
            {pState.converges && pState.exactLimit !== null && (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
                <MathFormula
                  latex={`\\lim = \\frac{1}{${kind === 'infinite' ? 'p-1' : '1-p'}} = ${pState.exactLimit.toFixed(4)}`}
                />
              </div>
            )}
          </>
        ) : (
          <>
            <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={subCase.totalLatex} displayMode />
              <MathFormula latex={subCase.transformLatex} displayMode />
              <MathFormula latex={subCase.jacobianLatex} displayMode />
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
                <div className="text-[10px] text-[var(--text-muted)]">x 域微元面积</div>
                <div className="font-mono font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                  {activeSlice.areaX.toFixed(6)}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
                <div className="text-[10px] text-[var(--text-muted)]">u 域微元面积</div>
                <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {activeSlice.areaU.toFixed(6)}
                </div>
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
              <MathFormula
                latex={`\\frac{\\Delta x}{\\Delta u} = ${widthRatio.toFixed(3)},\\quad \\text{中点雅可比 } \\left|\\frac{dx}{du}\\right| = ${activeSlice.jacobianMid.toFixed(3)}`}
              />
            </div>
          </>
        )
      }
      intuition={
        tab === 'p_test' ? (
          <>
            <p>
              无穷限积分 <MathFormula latex="\int_1^\infty x^{-p}dx" /> 与瑕积分 <MathFormula latex="\int_0^1 x^{-p}dx" /> 呈现精确的对偶性：
              <MathFormula latex="p=1" /> 恰为对数发散临界线，大指数压制无穷长尾，小指数缓和原点奇性。
            </p>
          </>
        ) : (
          <>
            <p>{subCase.note}</p>
            <p>
              左右两侧高亮条带的面积始终严格相等（<MathFormula latex="\text{area}_x = \text{area}_u" />），换元本质是“宽度伸缩 × 高度补偿”的面积守恒映射。
            </p>
          </>
        )
      }
    />
  );
}
