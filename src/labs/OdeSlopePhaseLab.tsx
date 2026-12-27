import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pause, Play, Trash2 } from 'lucide-react';
import { CoordKeypad } from '../components/CoordKeypad';
import { AutoParamSliders, FormulaInput, useAutoParams } from '../components/FormulaInput';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, screenToWorld, type Viewport2D } from '../engines/canvas2d/coordinate';
import { MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import { parseExpression } from '../math/expression';
import { formatExactCoordLatex, parseMathScalarExpression } from '../math/exactSymbolic';
import {
  DAMPING_PRESETS,
  ODE1_PRESETS,
  integrateOdeRK4,
  sampleOscillator,
  sampleSlopeField,
  solveDampedOscillator,
} from '../math/odeSolver';

type OdeTab = 'slope1' | 'damped2';

type OdeSeedSource = 'preset' | 'manual' | 'click';

interface OdeSeed {
  id: number;
  x0: number;
  y0: number;
  color: string;
  source?: OdeSeedSource;
}

function cleanSeedCoord(v: number, decimals = 2): string {
  if (!Number.isFinite(v) || Math.abs(v) < 0.5 * 10 ** -decimals) {
    return (0).toFixed(decimals);
  }
  return v.toFixed(decimals);
}

const SEED_COLORS = ['#e11d48', '#2563eb', '#059669', '#d97706', '#7c3aed', '#0891b2'] as const;
const SLOPE_VP: Viewport2D = { centerX: 0, centerY: 0.8, scaleX: 56, scaleY: 56 };
const TIME_VP: Viewport2D = { centerX: 4.6, centerY: 0, scaleX: 30, scaleY: 56 };

export default function OdeSlopePhaseLab() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<OdeTab>('slope1');

  // Tab 1: 1st-order slope field & RK4 solutions
  const [expr, setExpr] = useState<string>('a*y*(1 - y/3)');
  const [seeds, setSeeds] = useState<OdeSeed[]>([
    { id: 1, x0: -3, y0: 0.4, color: SEED_COLORS[0], source: 'preset' },
    { id: 2, x0: -3, y0: 1.5, color: SEED_COLORS[1], source: 'preset' },
    { id: 3, x0: -3, y0: 4.0, color: SEED_COLORS[2], source: 'preset' },
  ]);
  const [seedXInput, setSeedXInput] = useState('');
  const [seedYInput, setSeedYInput] = useState('');
  const [seedFeedback, setSeedFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [activeField, setActiveField] = useState<'x' | 'y'>('x');
  const [slopeVp, setSlopeVp] = useState<Viewport2D>(SLOPE_VP);

  const seedBarRef = useRef<HTMLDivElement | null>(null);
  const xInputRef = useRef<HTMLInputElement | null>(null);
  const yInputRef = useRef<HTMLInputElement | null>(null);
  const pointerDownScrRef = useRef<{ x: number; y: number } | null>(null);
  const pointerMovedRef = useRef<boolean>(false);
  const nextIdRef = useRef<number>(4);

  // Tab 2: 2nd-order damped oscillator
  const [mass, setMass] = useState<number>(1.0);
  const [damping, setDamping] = useState<number>(0.8);
  const [stiffness, setStiffness] = useState<number>(4.0);
  const [y0, setY0] = useState<number>(1.5);
  const [v0, setV0] = useState<number>(0.0);
  const [animT, setAnimT] = useState<number>(1.8);
  const [playing, setPlaying] = useState<boolean>(false);
  const tMax = 10;

  const parsed = useMemo(() => parseExpression(expr, { variables: ['x', 'y'] }), [expr]);
  const autoParams = useAutoParams(parsed.ok ? parsed.expr.params : [], parsed.ok);
  const paramVals = autoParams.values;

  const evalF = useCallback(
    (x: number, y: number) => (parsed.ok ? parsed.expr.evaluate({ ...paramVals, x, y }) : Number.NaN),
    [parsed, paramVals],
  );

  const trajectories = useMemo(
    () =>
      seeds.map((s) => ({
        seed: s,
        traj: integrateOdeRK4(evalF, s.x0, s.y0, {
          xMin: slopeVp.centerX - 9,
          xMax: slopeVp.centerX + 9,
          yMin: slopeVp.centerY - 7,
          yMax: slopeVp.centerY + 7,
          step: 0.025,
        }),
      })),
    [seeds, evalF, slopeVp.centerX, slopeVp.centerY],
  );
  const anyBlowup = trajectories.some((t) => t.traj.hitBlowupForward || t.traj.hitBlowupBackward);

  const oscSol = useMemo(
    () => solveDampedOscillator(mass, damping, stiffness, y0, v0),
    [mass, damping, stiffness, y0, v0],
  );
  const oscSamples = useMemo(() => sampleOscillator(oscSol, tMax, 300), [oscSol]);

  // Auto-fit phase portrait viewport to the current solution envelope
  const phaseVp = useMemo<Viewport2D>(() => {
    let maxY = 1.6;
    let maxV = 2.0;
    for (const s of oscSamples) {
      if (Number.isFinite(s.y)) maxY = Math.max(maxY, Math.abs(s.y));
      if (Number.isFinite(s.v)) maxV = Math.max(maxV, Math.abs(s.v));
    }
    return {
      centerX: 0,
      centerY: 0,
      scaleX: Math.max(24, Math.min(90, 150 / (maxY * 1.15))),
      scaleY: Math.max(16, Math.min(72, 130 / (maxV * 1.15))),
    };
  }, [oscSamples]);

  // Strict rAF cleanup on pause, tab switch, or unmount
  useEffect(() => {
    if (!playing || tab !== 'damped2') return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setAnimT((prev) => {
        const next = prev + dt * 1.1;
        if (next >= tMax) {
          setPlaying(false);
          return tMax;
        }
        return next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, tab]);

  useEffect(() => {
    if (tab !== 'damped2') setPlaying(false);
    if (tab !== 'slope1') setKeypadOpen(false);
  }, [tab]);

  useEffect(() => {
    if (!keypadOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (seedBarRef.current && !seedBarRef.current.contains(e.target as Node)) {
        setKeypadOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [keypadOpen]);

  useSceneBridge('ode-slope-phase-plane', {
    captureState: () => ({
      tab,
      expr,
      seeds,
      mass,
      damping,
      stiffness,
      y0,
      v0,
      animT,
      autoParams: autoParams.configs,
    }),
    restoreState: (s) => {
      setPlaying(false);
      if (s.tab === 'slope1' || s.tab === 'damped2') setTab(s.tab);
      if (typeof s.expr === 'string') setExpr(s.expr);
      if (Array.isArray(s.seeds)) {
        setSeeds(
          (s.seeds as OdeSeed[]).map((item) => ({
            ...item,
            source: item.source ?? 'preset',
          })),
        );
      }
      if (typeof s.mass === 'number') setMass(s.mass);
      if (typeof s.damping === 'number') setDamping(s.damping);
      if (typeof s.stiffness === 'number') setStiffness(s.stiffness);
      if (typeof s.y0 === 'number') setY0(s.y0);
      if (typeof s.v0 === 'number') setV0(s.v0);
      if (typeof s.animT === 'number') setAnimT(s.animT);
      if (s.autoParams) autoParams.importConfigs(s.autoParams);
    },
  });

  const addSeed = useCallback((x0: number, sy0: number, source: OdeSeedSource = 'click') => {
    const id = nextIdRef.current++;
    const color = SEED_COLORS[(id - 1) % SEED_COLORS.length];
    setSeeds((prev) => [
      ...prev.slice(-7),
      { id, x0: Number(x0.toFixed(6)), y0: Number(sy0.toFixed(6)), color, source },
    ]);
  }, []);

  // Shared CoordKeypad handlers
  const getActiveInput = () => (activeField === 'x' ? xInputRef.current : yInputRef.current);
  const setActiveValue = (val: string) => {
    if (activeField === 'x') setSeedXInput(val);
    else setSeedYInput(val);
    if (seedFeedback) setSeedFeedback(null);
  };
  const insertToken = (token: string, wrapParens = false) => {
    const input = getActiveInput();
    const curVal = activeField === 'x' ? seedXInput : seedYInput;
    const start = input?.selectionStart ?? curVal.length;
    const end = input?.selectionEnd ?? curVal.length;
    const selected = curVal.slice(start, end);
    const nextVal = wrapParens
      ? `${curVal.slice(0, start)}${token}(${selected})${curVal.slice(end)}`
      : `${curVal.slice(0, start)}${token}${curVal.slice(end)}`;
    const nextCaret = wrapParens
      ? selected
        ? start + token.length + selected.length + 2
        : start + token.length + 1
      : start + token.length;
    setActiveValue(nextVal);
    window.requestAnimationFrame(() => {
      const t = getActiveInput();
      if (t) { t.focus(); t.setSelectionRange(nextCaret, nextCaret); }
    });
  };
  const insertWrap = (left: string, right: string) => {
    const input = getActiveInput();
    const curVal = activeField === 'x' ? seedXInput : seedYInput;
    const start = input?.selectionStart ?? curVal.length;
    const end = input?.selectionEnd ?? curVal.length;
    const selected = curVal.slice(start, end);
    const nextVal = `${curVal.slice(0, start)}${left}${selected}${right}${curVal.slice(end)}`;
    const nextCaret = selected ? start + left.length + selected.length + right.length : start + left.length;
    setActiveValue(nextVal);
    window.requestAnimationFrame(() => {
      const t = getActiveInput();
      if (t) { t.focus(); t.setSelectionRange(nextCaret, nextCaret); }
    });
  };
  const moveCursor = (delta: -1 | 1) => {
    const input = getActiveInput();
    const curVal = activeField === 'x' ? seedXInput : seedYInput;
    const start = input?.selectionStart ?? curVal.length;
    const end = input?.selectionEnd ?? curVal.length;
    const target = start !== end ? (delta < 0 ? start : end) : Math.max(0, Math.min(curVal.length, start + delta));
    window.requestAnimationFrame(() => {
      const t = getActiveInput();
      if (t) { t.focus(); t.setSelectionRange(target, target); }
    });
  };
  const handleBackspace = () => {
    const input = getActiveInput();
    const curVal = activeField === 'x' ? seedXInput : seedYInput;
    const start = input?.selectionStart ?? curVal.length;
    const end = input?.selectionEnd ?? curVal.length;
    if (start === 0 && end === 0) return;
    const nextVal = start !== end ? `${curVal.slice(0, start)}${curVal.slice(end)}` : `${curVal.slice(0, start - 1)}${curVal.slice(end)}`;
    const nextCaret = start !== end ? start : Math.max(0, start - 1);
    setActiveValue(nextVal);
    window.requestAnimationFrame(() => {
      const t = getActiveInput();
      if (t) { t.focus(); t.setSelectionRange(nextCaret, nextCaret); }
    });
  };
  const handleSubmitSeed = () => {
    const xVal = parseMathScalarExpression(seedXInput);
    const yVal = parseMathScalarExpression(seedYInput);
    if (xVal === null || yVal === null) {
      setSeedFeedback({ ok: false, message: '无法解析初值，支持整数、分数、√2、π/2、|-√3| 等' });
      return;
    }
    addSeed(xVal, yVal, 'manual');
    setSeedFeedback({ ok: true, message: `已添加初值特解 (${cleanSeedCoord(xVal, 2)}, ${cleanSeedCoord(yVal, 2)})` });
    setSeedXInput('');
    setSeedYInput('');
    setKeypadOpen(false);
  };

  // Click-vs-pan disambiguation using screen client coords so Canvas2D pan never triggers stale seed drops
  const handleWrapperPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).tagName !== 'CANVAS') {
      pointerDownScrRef.current = null;
      return;
    }
    pointerDownScrRef.current = { x: e.clientX, y: e.clientY };
    pointerMovedRef.current = false;
  }, []);

  const handleWrapperPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerDownScrRef.current) return;
    const dist = Math.hypot(
      e.clientX - pointerDownScrRef.current.x,
      e.clientY - pointerDownScrRef.current.y,
    );
    if (dist >= 5) pointerMovedRef.current = true;
  }, []);

  const handleWrapperPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const wasDown = pointerDownScrRef.current;
      const moved = pointerMovedRef.current;
      pointerDownScrRef.current = null;
      pointerMovedRef.current = false;
      if (!wasDown || moved) return;
      if ((e.target as HTMLElement).tagName !== 'CANVAS') return;
      const rect = (e.target as HTMLCanvasElement).getBoundingClientRect();
      const world = screenToWorld(
        e.clientX - rect.left,
        e.clientY - rect.top,
        slopeVp,
        rect.width,
        rect.height,
      );
      addSeed(world.x, world.y, 'click');
      setSeedFeedback({
        ok: true,
        message: `已在 (${cleanSeedCoord(world.x, 2)}, ${cleanSeedCoord(world.y, 2)}) 添加特解`,
      });
    },
    [addSeed, slopeVp],
  );

  const drawSlopeCanvas = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      vp: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      const bounds = getWorldBounds(vp, width, height);
      const segs = sampleSlopeField(evalF, bounds, 22, 15);
      ctx.save();
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      ctx.strokeStyle = theme.isDark ? 'rgba(148,163,184,0.45)' : 'rgba(71,85,105,0.42)';
      ctx.beginPath();
      for (const s of segs) {
        const p1 = helpers.toScreen(s.x - s.dx, s.y - s.dy);
        const p2 = helpers.toScreen(s.x + s.dx, s.y + s.dy);
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
      }
      ctx.stroke();
      ctx.restore();

      for (const { seed, traj } of trajectories) {
        if (traj.points.length >= 2) {
          helpers.drawPolyline(traj.points, seed.color, 2.5);
        }
        helpers.drawPoint(seed.x0, seed.y0, seed.color, 5.5, theme.background, 2);
      }

      helpers.drawScreenLabel(
        '点击画布落点添加 RK4 特解 · 拖拽画布平移',
        14,
        22,
        theme.tickText,
        { font: MATH_CANVAS_FONT(11, 'normal'), bg: true },
      );
    },
    [evalF, trajectories],
  );

  const drawTimeCanvas = useCallback(
    (
      _ctx: CanvasRenderingContext2D,
      _vp: Viewport2D,
      helpers: DrawHelpers,
      _w: number,
      _h: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 't', yLabel: '' });
      const yAxisX = Math.max(24, helpers.toScreen(0, 0).x);
      helpers.drawScreenLabel('y(t)', yAxisX + 8, 42, theme.axis, {
        font: MATH_CANVAS_FONT(12, 'bold'),
        bg: true,
      });

      if (oscSol.envelopeAt) {
        helpers.drawPolyline(
          oscSamples.filter((s) => s.env !== null).map((s) => ({ x: s.t, y: s.env as number })),
          'rgba(217,119,6,0.55)',
          1.4,
          [5, 4],
        );
        helpers.drawPolyline(
          oscSamples.filter((s) => s.env !== null).map((s) => ({ x: s.t, y: -(s.env as number) })),
          'rgba(217,119,6,0.55)',
          1.4,
          [5, 4],
        );
      }

      helpers.drawPolyline(
        oscSamples.map((s) => ({ x: s.t, y: s.y })),
        theme.primary,
        2.5,
      );

      const cur = oscSol.evalAt(animT);
      helpers.drawSegment(animT, 0, animT, cur.y, 'rgba(225,29,72,0.5)', 1.2, [4, 3]);
      helpers.drawPoint(animT, cur.y, '#e11d48', 6, theme.background, 2);
      helpers.drawLabel(`t=${animT.toFixed(2)}s`, animT, cur.y, '#e11d48', {
        offsetX: animT < 1.2 ? 10 : 0,
        offsetY: -14,
        align: animT < 1.2 ? 'left' : 'center',
        font: MATH_CANVAS_FONT(11, 'bold'),
        bg: true,
      });
    },
    [oscSol, oscSamples, animT],
  );

  const drawPhaseCanvas = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      vp: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'y', yLabel: "y'" });

      // Background phase vector field (y, v) -> (v, -(c*v + k*y)/m)
      const bounds = getWorldBounds(vp, width, height);
      const cols = 14;
      const rows = 12;
      const sx = (bounds.xMax - bounds.xMin) / cols;
      const sy = (bounds.yMax - bounds.yMin) / rows;
      const segLen = Math.min(sx, sy) * 0.56;
      ctx.save();
      ctx.strokeStyle = theme.isDark ? 'rgba(148,163,184,0.34)' : 'rgba(71,85,105,0.3)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i <= cols; i++) {
        const yv = bounds.xMin + i * sx;
        for (let j = 0; j <= rows; j++) {
          const vv = bounds.yMin + j * sy;
          const dv = -(damping * vv + stiffness * yv) / Math.max(0.1, mass);
          const norm = Math.hypot(vv, dv);
          if (norm < 1e-4) continue;
          const ux = (vv / norm) * segLen * 0.5;
          const uy = (dv / norm) * segLen * 0.5;
          const p1 = helpers.toScreen(yv - ux, vv - uy);
          const p2 = helpers.toScreen(yv + ux, vv + uy);
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
        }
      }
      ctx.stroke();
      ctx.restore();

      // Phase trajectory
      helpers.drawPolyline(
        oscSamples.map((s) => ({ x: s.y, y: s.v })),
        '#7c3aed',
        2.5,
      );

      // Start point & directional arrow markers
      helpers.drawPoint(y0, v0, '#059669', 5.2, theme.background, 2);
      helpers.drawLabel('初值', y0, v0, '#059669', { offsetX: 8, offsetY: -10, font: MATH_CANVAS_FONT(11, 'bold'), bg: true });

      const cur = oscSol.evalAt(animT);
      helpers.drawPoint(cur.y, cur.v, '#e11d48', 6.2, theme.background, 2);

      // Direction arrow near t = animT + 0.05
      const nxt = oscSol.evalAt(Math.min(tMax, animT + 0.06));
      const pCur = helpers.toScreen(cur.y, cur.v);
      const pNxt = helpers.toScreen(nxt.y, nxt.v);
      const adx = pNxt.x - pCur.x;
      const ady = pNxt.y - pCur.y;
      const alen = Math.hypot(adx, ady);
      if (alen > 1) {
        const ux = adx / alen;
        const uy = ady / alen;
        ctx.save();
        ctx.fillStyle = '#e11d48';
        ctx.beginPath();
        ctx.moveTo(pCur.x + ux * 12, pCur.y + uy * 12);
        ctx.lineTo(pCur.x + ux * 2 - uy * 4.5, pCur.y + uy * 2 + ux * 4.5);
        ctx.lineTo(pCur.x + ux * 2 + uy * 4.5, pCur.y + uy * 2 - ux * 4.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    },
    [mass, damping, stiffness, oscSamples, oscSol, animT, y0, v0],
  );

  // Listen to pointerup on container for clean click-vs-pan seed creation
  const slopeContainerRef = useRef<HTMLDivElement | null>(null);

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            {(
              [
                { id: 'slope1', label: '一阶斜率场与特解' },
                { id: 'damped2', label: '二阶弹簧阻尼系统' },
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

          {tab === 'slope1' ? (
            <>
              <div
                ref={slopeContainerRef}
                className="relative min-h-[340px] flex-1"
                onPointerDown={handleWrapperPointerDown}
                onPointerMove={handleWrapperPointerMove}
                onPointerUp={handleWrapperPointerUp}
                onPointerCancel={() => {
                  pointerDownScrRef.current = null;
                  pointerMovedRef.current = false;
                }}
              >
                <Canvas2D
                  initialViewport={SLOPE_VP}
                  viewport={slopeVp}
                  onViewportChange={setSlopeVp}
                  isDark={isDark}
                  onDraw={drawSlopeCanvas}
                  testId="ode-slope-canvas"
                />
              </div>

              {/* Compact exact initial-value bar sharing CoordKeypad */}
              <div
                ref={seedBarRef}
                className="relative flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
              >
                {keypadOpen && (
                  <CoordKeypad
                    activeField={activeField}
                    fieldLabels={['x₀', 'y₀']}
                    submitLabel="添加特解 ↵"
                    ariaLabel="初值点精确输入小键盘"
                    onSelectField={(axis) => {
                      setActiveField(axis);
                      (axis === 'x' ? xInputRef.current : yInputRef.current)?.focus();
                    }}
                    onInsertToken={insertToken}
                    onInsertWrap={insertWrap}
                    onMoveCursor={moveCursor}
                    onBackspace={handleBackspace}
                    onClear={() => {
                      setActiveValue('');
                      window.requestAnimationFrame(() => getActiveInput()?.focus());
                    }}
                    onSubmit={handleSubmitSeed}
                    onClose={() => setKeypadOpen(false)}
                  />
                )}
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">精确初值:</span>
                <label className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                  <span>x₀ =</span>
                  <input
                    ref={xInputRef}
                    type="text"
                    value={seedXInput}
                    placeholder="如 √2"
                    onFocus={() => setActiveField('x')}
                    onChange={(e) => { setSeedXInput(e.target.value); if (seedFeedback) setSeedFeedback(null); }}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); handleSubmitSeed(); }
                      else if (e.key === 'Escape') setKeypadOpen(false);
                    }}
                    className="w-20 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] outline-none focus:border-[var(--accent)]"
                  />
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                  <span>y₀ =</span>
                  <input
                    ref={yInputRef}
                    type="text"
                    value={seedYInput}
                    placeholder="如 1"
                    onFocus={() => setActiveField('y')}
                    onChange={(e) => { setSeedYInput(e.target.value); if (seedFeedback) setSeedFeedback(null); }}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); handleSubmitSeed(); }
                      else if (e.key === 'Escape') setKeypadOpen(false);
                    }}
                    className="w-20 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] outline-none focus:border-[var(--accent)]"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleSubmitSeed}
                  className="rounded-md bg-[var(--accent)] px-2.5 py-0.5 text-[11px] font-medium text-white hover:opacity-90"
                >
                  添加特解
                </button>
                <button
                  type="button"
                  aria-expanded={keypadOpen}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setKeypadOpen((prev) => !prev)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                    keypadOpen
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Keyboard className="h-3 w-3" />
                  <span>键盘</span>
                </button>
                {seedFeedback && (
                  <span
                    className={`truncate text-[11px] font-medium ${
                      seedFeedback.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {seedFeedback.message}
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--border-subtle)] md:grid-cols-2 md:divide-x md:divide-y-0">
              <div className="relative min-h-[260px]">
                <Canvas2D
                  initialViewport={TIME_VP}
                  isDark={isDark}
                  onDraw={drawTimeCanvas}
                  testId="ode-time-canvas"
                  toolbarExtra={
                    <button
                      type="button"
                      onClick={() => {
                        if (!playing && animT >= tMax - 0.02) setAnimT(0);
                        setPlaying((p) => !p);
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                        playing ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {playing ? '暂停' : '播放'}
                    </button>
                  }
                />
                <div className="pointer-events-none absolute left-3 top-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] backdrop-blur-sm">
                  时域响应 y(t)（虚线为衰减包络）
                </div>
              </div>
              <div className="relative min-h-[260px]">
                <Canvas2D
                  key={`phase-${mass}-${damping}-${stiffness}-${y0}-${v0}`}
                  initialViewport={phaseVp}
                  isDark={isDark}
                  onDraw={drawPhaseCanvas}
                  testId="ode-phase-canvas"
                />
                <div className="pointer-events-none absolute left-3 top-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] backdrop-blur-sm">
                  相平面轨迹 (y, y′)
                </div>
              </div>
            </div>
          )}
        </div>
      }
      controls={
        tab === 'slope1' ? (
          <>
            <div className="flex flex-wrap gap-1">
              {ODE1_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setExpr(p.expr);
                    setSeeds(
                      p.defaultSeeds.map((s, i) => ({
                        id: nextIdRef.current++,
                        x0: s.x,
                        y0: s.y,
                        color: SEED_COLORS[i % SEED_COLORS.length],
                        source: 'preset' as const,
                      })),
                    );
                  }}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"
                >
                  {p.label}
                </button>
              ))}
            </div>
            <FormulaInput
              id="ode-fxy"
              label="微分方程 y′ = f(x, y)"
              value={expr}
              onChange={setExpr}
              activeVariables={['x', 'y']}
              placeholder="如 y(1 − y/3)"
              latexPreview={parsed.ok ? `y' = ${parsed.expr.latex}` : null}
              error={parsed.ok ? null : parsed.error}
            />
            <AutoParamSliders controller={autoParams} />
            <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[var(--text-primary)]">
                  已绘特解曲线（{seeds.length}）
                </span>
                <button
                  type="button"
                  onClick={() => setSeeds([])}
                  disabled={seeds.length === 0}
                  className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] text-rose-600 hover:bg-rose-500/10 disabled:opacity-40 dark:text-rose-400"
                >
                  <Trash2 className="h-3 w-3" />
                  清空
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {seeds.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    title="点击移除该特解"
                    onClick={() => setSeeds((prev) => prev.filter((item) => item.id !== s.id))}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] hover:border-rose-500/50"
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                    <MathFormula
                      latex={
                        s.source === 'click'
                          ? `(${cleanSeedCoord(s.x0, 2)},\\ ${cleanSeedCoord(s.y0, 2)})`
                          : formatExactCoordLatex(s.x0, s.y0, 2)
                      }
                    />
                  </button>
                ))}
              </div>
              {anyBlowup && (
                <div className="rounded bg-amber-500/12 px-2 py-1 text-[10px] text-amber-800 dark:text-amber-200">
                  检测到轨迹发生有限时间爆破或斜率剧增，已在安全边界自动截断防止溢出飞线。
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              {DAMPING_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setMass(p.m);
                    setDamping(p.c);
                    setStiffness(p.k);
                    setY0(p.y0);
                    setV0(p.v0);
                    setAnimT(0);
                  }}
                  className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                    oscSol.regime === p.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <SliderControl id="ode-m" label="质量" symbol="m" value={mass} min={0.5} max={4} step={0.1} valueLabel={mass.toFixed(1)} onChange={setMass} />
            <SliderControl id="ode-c" label="阻尼系数" symbol="c" value={damping} min={0} max={8} step={0.1} valueLabel={damping.toFixed(1)} accentColor="#e11d48" onChange={setDamping} />
            <SliderControl id="ode-k" label="刚度系数" symbol="k" value={stiffness} min={0.5} max={9} step={0.1} valueLabel={stiffness.toFixed(1)} accentColor="#059669" onChange={setStiffness} />
            <SliderControl id="ode-y0" label="初始位移" symbol="y₀" value={y0} min={-3} max={3} step={0.1} valueLabel={y0.toFixed(1)} onChange={setY0} />
            <SliderControl id="ode-v0" label="初始速度" symbol="y′₀" value={v0} min={-4} max={4} step={0.1} valueLabel={v0.toFixed(1)} onChange={setV0} />
            <SliderControl id="ode-t" label="同步时刻" symbol="t" value={animT} min={0} max={tMax} step={0.05} valueLabel={`${animT.toFixed(2)}s`} onEditStart={() => setPlaying(false)} onChange={(v) => { setPlaying(false); setAnimT(v); }} />
          </>
        )
      }
      formulas={
        tab === 'slope1' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={parsed.ok ? `\\frac{dy}{dx} = ${parsed.expr.latex}` : '\\text{等待合法表达式}'} displayMode />
            </div>
            <div className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
              采用双向<strong>四阶龙格-库塔法（RK4）</strong>积分，陡峭区域自动细分步长，遇到奇点或发散爆破自动截断保护。
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={oscSol.charEqLatex} displayMode />
              <MathFormula latex={`\\Delta = c^2 - 4mk = ${oscSol.discriminantLatex}`} displayMode />
              <MathFormula latex={oscSol.rootsLatex} displayMode />
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-center text-[11px]">
              <span className="font-semibold text-[var(--accent-text)]">{oscSol.regimeLabel}</span>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 overflow-x-auto">
              <MathFormula latex={oscSol.solutionLatex} displayMode />
            </div>
          </div>
        )
      }
      intuition={
        <p>
          <strong>一阶斜率场</strong>的每段短线给出解曲线经过该点的切线斜率；<strong>二阶阻尼系统</strong>的判别式 <MathFormula latex="\Delta = c^2 - 4mk" /> 直接决定相平面几何形态：无阻尼为闭合椭圆、欠阻尼为向原点盘旋的螺线、临界与过阻尼则沿实特征方向直接回稳原点。
        </p>
      }
    />
  );
}
