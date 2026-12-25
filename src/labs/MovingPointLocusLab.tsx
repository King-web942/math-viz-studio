import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Trash2 } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D, type Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import type { Viewport2D } from '../engines/canvas2d/coordinate';
import { createDrawHelpers, MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import {
  drawDraggableHandle,
  drawWorldAngleArc,
  drawWorldCircle,
  drawWorldInfiniteLine,
  drawWorldRightAngle,
  hitTestHandle,
} from '../engines/canvas2d/geometryDraw';
import {
  degToRad,
  formatDegAndRadLatex,
  formatDegBadgeLabel,
  radToDeg,
} from '../math/angleFormat';
import {
  computeApolloniusCircle,
  computeGeneralDrinkHorse,
  computePolarization,
  dist,
  pointOnCircle,
  pt,
  rotateScalePoint,
  type Line2D,
  type Pt,
} from '../math/planeGeometry';

type LocusTab = 'drink_horse' | 'apollonius' | 'guadou' | 'polarization';

const DEFAULT_VP: Viewport2D = { centerX: 0, centerY: 0, scaleX: 58, scaleY: 58 };
const MIRROR_LINE: Line2D = { a: 0, b: 1, c: 1.0 }; // y = -1.0

export default function MovingPointLocusLab() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<LocusTab>('drink_horse');

  // 1. General Drink Horse
  const [dhA, setDhA] = useState<Pt>(pt(-2.8, 1.8));
  const [dhB, setDhB] = useState<Pt>(pt(2.6, 0.9));
  const [dhPx, setDhPx] = useState<number>(-0.8);

  // 2. Apollonius Circle
  const [apA, setApA] = useState<Pt>(pt(-2.0, 0));
  const [apB, setApB] = useState<Pt>(pt(1.2, 0));
  const [apK, setApK] = useState<number>(2.0);
  const [apTheta, setApTheta] = useState<number>(Math.PI / 3); // 60°
  const [apTrace, setApTrace] = useState<Pt[]>([]);
  const [apShowTrace, setApShowTrace] = useState(true);

  // 3. Guadou Principle
  const [gdPath, setGdPath] = useState<'line' | 'circle'>('circle');
  const [gdAlpha, setGdAlpha] = useState<number>(Math.PI / 3); // 60°
  const [gdScale, setGdScale] = useState<number>(1.35);
  const [gdParam, setGdParam] = useState<number>(Math.PI / 4); // 45° or linear s
  const [gdTraceP, setGdTraceP] = useState<Pt[]>([]);
  const [gdTraceQ, setGdTraceQ] = useState<Pt[]>([]);
  const [gdShowTrace, setGdShowTrace] = useState(true);

  // 4. Polarization Identity
  const [polA, setPolA] = useState<Pt>(pt(-2.4, -0.8));
  const [polB, setPolB] = useState<Pt>(pt(2.4, -0.8));
  const [polP, setPolP] = useState<Pt>(pt(0.7, 2.0));

  const [playing, setPlaying] = useState(false);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const dragIdRef = useRef<string | null>(null);

  const dhRes = useMemo(() => computeGeneralDrinkHorse(dhA, dhB, MIRROR_LINE), [dhA, dhB]);
  const apRes = useMemo(() => computeApolloniusCircle(apA, apB, apK), [apA, apB, apK]);
  const polRes = useMemo(() => computePolarization(polP, polA, polB), [polP, polA, polB]);

  const gdCenter = pt(-2.2, -0.6);
  const gdActiveCircleCenter = pt(0.5, 0.8);
  const gdActiveCircleR = 1.25;

  const evalGuadouActive = useCallback(
    (param: number): Pt => {
      if (gdPath === 'circle') {
        return pointOnCircle(gdActiveCircleCenter, gdActiveCircleR, param);
      }
      // Line segment from (-0.6, -1.6) to (2.4, 2.2)
      const u = (Math.sin(param) + 1) * 0.5;
      return pt(-0.6 + 3.0 * u, -1.6 + 3.8 * u);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gdPath],
  );

  // Auto-clear traces when parameters or modes change
  useEffect(() => {
    setPlaying(false);
  }, [tab]);

  useEffect(() => {
    setApTrace([]);
  }, [apA, apB, apK, tab]);

  useEffect(() => {
    setGdTraceP([]);
    setGdTraceQ([]);
  }, [gdPath, gdAlpha, gdScale, tab]);

  // Animation loop
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (tab === 'drink_horse') {
        setDhPx((prev) => {
          const target = dhRes.optimalP.x;
          const step = dt * 2.2;
          if (Math.abs(prev - target) <= step) {
            setPlaying(false);
            return target;
          }
          return prev + Math.sign(target - prev) * step;
        });
      } else if (tab === 'apollonius') {
        setApTheta((prev) => {
          const next = prev + dt * 1.45;
          if (next >= Math.PI * 2) {
            setPlaying(false);
            return Math.PI * 2;
          }
          return next;
        });
      } else if (tab === 'guadou') {
        setGdParam((prev) => {
          const next = prev + dt * 1.3;
          if (next >= Math.PI * 2) {
            setPlaying(false);
            return Math.PI * 2;
          }
          return next;
        });
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, tab, dhRes.optimalP.x]);

  // Append trace points cleanly
  useEffect(() => {
    if (tab !== 'apollonius' || !apShowTrace) return;
    const sample =
      apRes.kind === 'circle'
        ? pointOnCircle(apRes.center, apRes.radius, apTheta)
        : pt(apRes.midpoint.x, Math.sin(apTheta) * 3.2);
    setApTrace((prev) => {
      if (prev.length > 0 && dist(prev[prev.length - 1], sample) < 0.05) return prev;
      return [...prev.slice(-260), sample];
    });
  }, [tab, apShowTrace, apRes, apTheta]);

  useEffect(() => {
    if (tab !== 'guadou' || !gdShowTrace) return;
    const pPt = evalGuadouActive(gdParam);
    const qPt = rotateScalePoint(gdCenter, pPt, gdAlpha, gdScale);
    setGdTraceP((prev) =>
      prev.length > 0 && dist(prev[prev.length - 1], pPt) < 0.04 ? prev : [...prev.slice(-260), pPt],
    );
    setGdTraceQ((prev) =>
      prev.length > 0 && dist(prev[prev.length - 1], qPt) < 0.04 ? prev : [...prev.slice(-260), qPt],
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, gdShowTrace, gdParam, gdAlpha, gdScale, evalGuadouActive]);

  const makeTempHelpers = (info: Canvas2DPointerContext) => {
    const dummyCtx = { save() {}, restore() {} } as unknown as CanvasRenderingContext2D;
    return createDrawHelpers(dummyCtx, info.viewport, info.width, info.height, {
      isDark, background: '', gridMinor: '', gridMajor: '', axis: '', tickText: '', labelBg: '',
      primary: '', secondary: '', accentRose: '', accentEmerald: '', accentAmber: '', accentViolet: '', accentCyan: '', muted: '',
    });
  };

  const getHandles = useCallback((): Array<{ id: string; pt: Pt }> => {
    if (tab === 'drink_horse') {
      return [
        { id: 'dhA', pt: dhA },
        { id: 'dhB', pt: dhB },
        { id: 'dhP', pt: pt(dhPx, -1.0) },
      ];
    }
    if (tab === 'apollonius') {
      return [
        { id: 'apA', pt: apA },
        { id: 'apB', pt: apB },
      ];
    }
    if (tab === 'polarization') {
      return [
        { id: 'polA', pt: polA },
        { id: 'polB', pt: polB },
        { id: 'polP', pt: polP },
      ];
    }
    return [];
  }, [tab, dhA, dhB, dhPx, apA, apB, polA, polB, polP]);

  const handlePointerDown = useCallback(
    (info: Canvas2DPointerContext) => {
      const hit = hitTestHandle(info.screen, getHandles(), makeTempHelpers(info), 17);
      if (hit) {
        dragIdRef.current = hit;
        setHoverId(hit);
        setPlaying(false);
        return true;
      }
      return false;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getHandles, isDark],
  );

  const handlePointerMove = useCallback((info: Canvas2DPointerContext) => {
    const id = dragIdRef.current;
    if (!id) return;
    const w = { x: Number(info.world.x.toFixed(3)), y: Number(info.world.y.toFixed(3)) };
    if (id === 'dhA') setDhA({ x: w.x, y: Math.max(-0.6, w.y) });
    else if (id === 'dhB') setDhB({ x: w.x, y: Math.max(-0.6, w.y) });
    else if (id === 'dhP') setDhPx(Math.max(-4.5, Math.min(4.5, w.x)));
    else if (id === 'apA') setApA(w);
    else if (id === 'apB') setApB(w);
    else if (id === 'polA') setPolA(w);
    else if (id === 'polB') setPolB(w);
    else if (id === 'polP') setPolP(w);
  }, []);

  const handlePointerUp = useCallback(() => {
    dragIdRef.current = null;
  }, []);

  const handlePointerHover = useCallback(
    (info: Canvas2DPointerContext | null) => {
      if (!info) {
        setHoverId(null);
        return;
      }
      setHoverId(hitTestHandle(info.screen, getHandles(), makeTempHelpers(info), 17));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getHandles, isDark],
  );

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
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y', showTicks: true });

      if (tab === 'drink_horse') {
        const P = pt(dhPx, -1.0);
        // Mirror river bank line y = -1
        drawWorldInfiniteLine(helpers, vp, width, height, MIRROR_LINE, '#0891b2', 2.4);
        helpers.drawLabel('河岸直线 y = -1', 3.2, -1.0, '#0891b2', {
          offsetX: 0,
          offsetY: 14,
          font: MATH_CANVAS_FONT(11, 'bold'),
        });

        // Reflected B' and straight shortest path AB'
        helpers.drawSegment(dhB.x, dhB.y, dhRes.BPrime.x, dhRes.BPrime.y, theme.muted, 1.3, [4, 4]);
        drawWorldRightAngle(ctx, helpers, pt(dhB.x, -1.0), dhB, pt(dhB.x + 1, -1.0), theme.muted, 8);
        helpers.drawSegment(dhA.x, dhA.y, dhRes.BPrime.x, dhRes.BPrime.y, '#059669', 2, [6, 4]);
        helpers.drawPoint(dhRes.BPrime.x, dhRes.BPrime.y, '#059669', 5);
        helpers.drawLabel("B' (对称点)", dhRes.BPrime.x, dhRes.BPrime.y, '#059669', {
          offsetX: 10,
          offsetY: 14,
          font: MATH_CANVAS_FONT(11, 'bold'),
        });

        // Current path A-P-B
        helpers.drawSegment(dhA.x, dhA.y, P.x, P.y, '#e11d48', 2.5);
        helpers.drawSegment(P.x, P.y, dhB.x, dhB.y, '#e11d48', 2.5);

        // Optimal point P*
        helpers.drawPoint(dhRes.optimalP.x, dhRes.optimalP.y, '#059669', 5.5);
        helpers.drawLabel('P*', dhRes.optimalP.x, dhRes.optimalP.y, '#059669', {
          offsetX: 0,
          offsetY: -14,
          align: 'center',
          font: MATH_CANVAS_FONT(12, 'bold'),
        });

        drawDraggableHandle(ctx, helpers, dhA, theme.primary, 'A', { active: hoverId === 'dhA' });
        drawDraggableHandle(ctx, helpers, dhB, theme.primary, 'B', { active: hoverId === 'dhB' });
        drawDraggableHandle(ctx, helpers, P, '#e11d48', 'P', { active: hoverId === 'dhP', offsetY: 16 });
      } else if (tab === 'apollonius') {
        if (apRes.kind === 'circle') {
          drawWorldCircle(ctx, helpers, vp, apRes.center, apRes.radius, {
            stroke: 'rgba(124,58,237,0.35)',
            fill: 'rgba(124,58,237,0.06)',
            lineWidth: 1.5,
            dash: [5, 4],
          });
          helpers.drawPoint(apRes.center.x, apRes.center.y, '#7c3aed', 4.5);
          helpers.drawLabel('Oₖ', apRes.center.x, apRes.center.y, '#7c3aed', {
            offsetX: 6,
            offsetY: 14,
            font: MATH_CANVAS_FONT(12, 'bold'),
          });
        } else {
          drawWorldInfiniteLine(helpers, vp, width, height, apRes.line, '#7c3aed', 2, [6, 4]);
        }

        if (apShowTrace && apTrace.length >= 2) {
          helpers.drawPolyline(apTrace, '#7c3aed', 2.6);
        }

        const P =
          apRes.kind === 'circle'
            ? pointOnCircle(apRes.center, apRes.radius, apTheta)
            : pt(apRes.midpoint.x, Math.sin(apTheta) * 3.2);
        helpers.drawSegment(apA.x, apA.y, P.x, P.y, '#e11d48', 2);
        helpers.drawSegment(apB.x, apB.y, P.x, P.y, '#059669', 2);
        helpers.drawPoint(P.x, P.y, '#d97706', 6);
        helpers.drawLabel('P', P.x, P.y, '#d97706', { font: MATH_CANVAS_FONT(12, 'bold') });

        drawDraggableHandle(ctx, helpers, apA, theme.primary, 'A', { active: hoverId === 'apA' });
        drawDraggableHandle(ctx, helpers, apB, '#059669', 'B', { active: hoverId === 'apB' });
      } else if (tab === 'guadou') {
        // Underlying active path guide
        if (gdPath === 'circle') {
          drawWorldCircle(ctx, helpers, vp, gdActiveCircleCenter, gdActiveCircleR, {
            stroke: 'rgba(37,99,235,0.35)',
            lineWidth: 1.5,
            dash: [5, 4],
          });
          const qCenter = rotateScalePoint(gdCenter, gdActiveCircleCenter, gdAlpha, gdScale);
          drawWorldCircle(ctx, helpers, vp, qCenter, gdActiveCircleR * gdScale, {
            stroke: 'rgba(225,29,72,0.3)',
            lineWidth: 1.5,
            dash: [5, 4],
          });
        } else {
          const p0 = pt(-0.6, -1.6);
          const p1 = pt(2.4, 2.2);
          helpers.drawSegment(p0.x, p0.y, p1.x, p1.y, 'rgba(37,99,235,0.38)', 1.8, [5, 4]);
          const q0 = rotateScalePoint(gdCenter, p0, gdAlpha, gdScale);
          const q1 = rotateScalePoint(gdCenter, p1, gdAlpha, gdScale);
          helpers.drawSegment(q0.x, q0.y, q1.x, q1.y, 'rgba(225,29,72,0.35)', 1.8, [5, 4]);
        }

        if (gdShowTrace) {
          if (gdTraceP.length >= 2) helpers.drawPolyline(gdTraceP, '#2563eb', 2.4);
          if (gdTraceQ.length >= 2) helpers.drawPolyline(gdTraceQ, '#e11d48', 2.4);
        }

        const pPt = evalGuadouActive(gdParam);
        const qPt = rotateScalePoint(gdCenter, pPt, gdAlpha, gdScale);

        helpers.drawSegment(gdCenter.x, gdCenter.y, pPt.x, pPt.y, '#2563eb', 2);
        helpers.drawSegment(gdCenter.x, gdCenter.y, qPt.x, qPt.y, '#e11d48', 2);
        drawWorldAngleArc(ctx, helpers, gdCenter, pPt, qPt, '#d97706', {
          radiusPx: 28,
          fill: 'rgba(217,119,6,0.16)',
          label: 'α',
        });

        helpers.drawPoint(gdCenter.x, gdCenter.y, '#059669', 5.5);
        helpers.drawLabel('O (定点)', gdCenter.x, gdCenter.y, '#059669', {
          offsetX: -12,
          offsetY: 16,
          align: 'right',
          font: MATH_CANVAS_FONT(11, 'bold'),
        });
        helpers.drawPoint(pPt.x, pPt.y, '#2563eb', 5.8);
        helpers.drawLabel('P (主动)', pPt.x, pPt.y, '#2563eb', { font: MATH_CANVAS_FONT(11, 'bold') });
        helpers.drawPoint(qPt.x, qPt.y, '#e11d48', 5.8);
        helpers.drawLabel('Q (从动)', qPt.x, qPt.y, '#e11d48', { font: MATH_CANVAS_FONT(11, 'bold') });
      } else {
        // Polarization identity
        helpers.drawSegment(polA.x, polA.y, polB.x, polB.y, theme.primary, 2.4);
        helpers.drawVector(polP.x, polP.y, polA.x, polA.y, '#e11d48', 2.2);
        helpers.drawVector(polP.x, polP.y, polB.x, polB.y, '#0891b2', 2.2);
        helpers.drawSegment(polP.x, polP.y, polRes.M.x, polRes.M.y, '#059669', 2.4, [5, 3]);
        helpers.drawPoint(polRes.M.x, polRes.M.y, '#059669', 5);
        helpers.drawLabel('M (AB中点)', polRes.M.x, polRes.M.y, '#059669', {
          offsetX: 0,
          offsetY: 16,
          align: 'center',
          font: MATH_CANVAS_FONT(11, 'bold'),
        });

        drawDraggableHandle(ctx, helpers, polA, theme.primary, 'A', { active: hoverId === 'polA' });
        drawDraggableHandle(ctx, helpers, polB, theme.primary, 'B', { active: hoverId === 'polB' });
        drawDraggableHandle(ctx, helpers, polP, '#d97706', 'P', { active: hoverId === 'polP' });
      }
    },
    [
      tab, dhA, dhB, dhPx, dhRes,
      apA, apB, apRes, apTheta, apShowTrace, apTrace,
      gdPath, gdAlpha, gdScale, gdParam, gdShowTrace, gdTraceP, gdTraceQ, evalGuadouActive,
      polA, polB, polP, polRes, hoverId,
    ],
  );

  const curDhSum = dist(dhA, pt(dhPx, -1.0)) + dist(pt(dhPx, -1.0), dhB);

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            {(
              [
                { id: 'drink_horse', label: '将军饮马' },
                { id: 'apollonius', label: '阿波罗尼斯圆' },
                { id: 'guadou', label: '瓜豆原理' },
                { id: 'polarization', label: '极化恒等式' },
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
          <div className="relative min-h-[360px] flex-1">
            <Canvas2D
              initialViewport={DEFAULT_VP}
              isDark={isDark}
              onDraw={onDraw}
              onCustomPointerDown={handlePointerDown}
              onCustomPointerMove={handlePointerMove}
              onCustomPointerUp={handlePointerUp}
              onPointerHover={handlePointerHover}
              canvasCursor={dragIdRef.current ? 'grabbing' : hoverId ? 'grab' : undefined}
              testId="moving-locus-canvas"
              toolbarExtra={
                tab !== 'polarization' ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!playing && tab === 'apollonius' && apTheta >= Math.PI * 2 - 1e-4) {
                        setApTheta(0);
                        setApTrace([]);
                      }
                      if (!playing && tab === 'guadou' && gdParam >= Math.PI * 2 - 1e-4) {
                        setGdParam(0);
                        setGdTraceP([]);
                        setGdTraceQ([]);
                      }
                      setPlaying((p) => !p);
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                      playing ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {playing ? '暂停' : tab === 'drink_horse' ? '寻优' : '扫描'}
                  </button>
                ) : undefined
              }
            />
          </div>
        </div>
      }
      controls={
        tab === 'drink_horse' ? (
          <>
            <SliderControl
              id="dh-px"
              label="河岸动点横坐标"
              symbol={<span>x<sub>P</sub></span>}
              value={dhPx}
              min={-4.5}
              max={4.5}
              step={0.05}
              valueLabel={dhPx.toFixed(2)}
              accentColor="#e11d48"
              onChange={(v) => {
                setPlaying(false);
                setDhPx(v);
              }}
            />
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setDhPx(dhRes.optimalP.x);
              }}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
            >
              一键拉直定位最优点 P*
            </button>
          </>
        ) : tab === 'apollonius' ? (
          <>
            <SliderControl
              id="ap-k"
              label="距离比值"
              symbol="k = PA/PB"
              value={apK}
              min={0.4}
              max={3.0}
              step={0.05}
              valueLabel={apK.toFixed(2)}
              accentColor="#7c3aed"
              onChange={setApK}
            />
            <div className="flex gap-1.5">
              {[0.5, 1.0, 2.0].map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setApK(k)}
                  className={`flex-1 rounded-lg border py-1 text-xs font-medium ${
                    Math.abs(apK - k) < 0.01
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'
                  }`}
                >
                  k = {k}
                </button>
              ))}
            </div>
            <SliderControl
              id="ap-theta"
              label="扫描参数角"
              symbol="θ"
              value={apTheta}
              min={0}
              max={Math.PI * 2}
              step={Math.PI / 36}
              snapStep={Math.PI / 36}
              valueLabel={formatDegBadgeLabel(apTheta)}
              editValue={radToDeg(apTheta)}
              editMin={0}
              editMax={360}
              editDecimals={0}
              onCommitEdit={(deg) => {
                setPlaying(false);
                setApTheta(degToRad(deg));
              }}
              onCommitPiRad={(rad) => {
                setPlaying(false);
                setApTheta(Math.max(0, Math.min(Math.PI * 2, rad)));
              }}
              valueExtra={<MathFormula latex={formatDegAndRadLatex(apTheta, { degDecimals: 0 })} className="text-[11px]" />}
              onChange={(v) => {
                setPlaying(false);
                setApTheta(v);
              }}
            />
            <div className="flex items-center justify-between text-xs">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" checked={apShowTrace} onChange={(e) => setApShowTrace(e.target.checked)} className="accent-[var(--accent)]" />
                <span>轨迹留痕</span>
              </label>
              <button type="button" onClick={() => setApTrace([])} className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] hover:bg-[var(--bg-hover)]">
                <Trash2 className="h-3 w-3" /> 清空轨迹
              </button>
            </div>
          </>
        ) : tab === 'guadou' ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'circle', label: '主动点沿圆' },
                  { id: 'line', label: '主动点沿直线' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setGdPath(m.id)}
                  className={`rounded-lg border py-1.5 text-xs font-medium ${
                    gdPath === m.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <SliderControl
              id="gd-alpha"
              label="旋转角"
              symbol="α"
              value={gdAlpha}
              min={-Math.PI}
              max={Math.PI}
              step={Math.PI / 36}
              snapStep={Math.PI / 36}
              valueLabel={formatDegBadgeLabel(gdAlpha)}
              editValue={radToDeg(gdAlpha)}
              editMin={-180}
              editMax={180}
              editDecimals={0}
              onCommitEdit={(deg) => setGdAlpha(degToRad(deg))}
              onCommitPiRad={setGdAlpha}
              valueExtra={<MathFormula latex={formatDegAndRadLatex(gdAlpha, { degDecimals: 0 })} className="text-[11px]" />}
              onChange={setGdAlpha}
            />
            <SliderControl
              id="gd-scale"
              label="位似缩放比"
              symbol="k"
              value={gdScale}
              min={0.5}
              max={2.0}
              step={0.05}
              valueLabel={gdScale.toFixed(2)}
              accentColor="#e11d48"
              onChange={setGdScale}
            />
            <SliderControl
              id="gd-param"
              label="主动点进度"
              symbol="θ"
              value={gdParam}
              min={0}
              max={Math.PI * 2}
              step={Math.PI / 36}
              snapStep={Math.PI / 36}
              valueLabel={formatDegBadgeLabel(gdParam)}
              editValue={radToDeg(gdParam)}
              editMin={0}
              editMax={360}
              editDecimals={0}
              onCommitEdit={(deg) => {
                setPlaying(false);
                setGdParam(degToRad(deg));
              }}
              onCommitPiRad={(rad) => {
                setPlaying(false);
                setGdParam(Math.max(0, Math.min(Math.PI * 2, rad)));
              }}
              valueExtra={<MathFormula latex={formatDegAndRadLatex(gdParam, { degDecimals: 0 })} className="text-[11px]" />}
              onChange={(v) => {
                setPlaying(false);
                setGdParam(v);
              }}
            />
            <div className="flex items-center justify-between text-xs">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" checked={gdShowTrace} onChange={(e) => setGdShowTrace(e.target.checked)} className="accent-[var(--accent)]" />
                <span>双轨迹留痕</span>
              </label>
              <button type="button" onClick={() => { setGdTraceP([]); setGdTraceQ([]); }} className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] hover:bg-[var(--bg-hover)]">
                <Trash2 className="h-3 w-3" /> 清空轨迹
              </button>
            </div>
          </>
        ) : (
          <div className="text-xs text-[var(--text-secondary)]">
            直接拖动动点 <strong>P</strong> 或端点 <strong>A、B</strong>，观察中点 <strong>M</strong> 如何把双向量数量积转化为单段距离平方。
          </div>
        )
      }
      formulas={
        tab === 'drink_horse' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={`|PA| + |PB| = ${curDhSum.toFixed(3)}`} displayMode />
              <MathFormula latex={`|AB'| = ${dhRes.minSum.toFixed(3)}`} displayMode />
            </div>
            <div className="text-center font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
              当前差值 = {(curDhSum - dhRes.minSum).toFixed(4)}
            </div>
          </div>
        ) : tab === 'apollonius' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={`\\frac{|PA|}{|PB|} = ${apK.toFixed(2)}`} displayMode />
            </div>
            {apRes.kind === 'line' ? (
              <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-amber-800 dark:text-amber-200">
                k = 1 特例：阿波罗尼斯圆退化为线段 AB 的<strong>垂直平分线</strong>。
              </div>
            ) : (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-center font-mono text-[11px]">
                圆心 ({apRes.center.x.toFixed(2)}, {apRes.center.y.toFixed(2)}) · 半径 r = {apRes.radius.toFixed(3)}
              </div>
            )}
          </div>
        ) : tab === 'guadou' ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
            <MathFormula
              latex={`\\frac{|OQ|}{|OP|} = ${gdScale.toFixed(2)},\\quad \\angle POQ = ${formatDegAndRadLatex(gdAlpha, { degDecimals: 0 })}`}
              displayMode
            />
            <div className="mt-1 text-center text-[11px] text-[var(--text-muted)]">
              种瓜得瓜：主动点轨迹经旋转位似后必为同类型相似图形
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={`\\overrightarrow{PA}\\cdot\\overrightarrow{PB} = |PM|^2 - \\frac{1}{4}|AB|^2`} displayMode />
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-[11px] space-y-1">
              <div>左边点积 = {polRes.dot.toFixed(4)}</div>
              <div>右边 |PM|² − |AB|²/4 = {polRes.rhs.toFixed(4)}</div>
              <div className="text-emerald-600 dark:text-emerald-400">残差 = {polRes.residual.toExponential(2)}</div>
            </div>
          </div>
        )
      }
      intuition={
        <p>
          几何压轴题四大化归武器：<strong>将军饮马</strong>靠对称化折为直；<strong>阿波罗尼斯圆</strong>把比值约束化为定圆；<strong>瓜豆原理</strong>借旋转位似传轨迹；<strong>极化恒等式</strong>以中点降维求数量积最值。
        </p>
      }
    />
  );
}
