import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Pause, Play } from 'lucide-react';
import { AutoParamSliders, FormulaInput, useAutoParams } from '../components/FormulaInput';
import { formatZeroSafeResidual } from '../utils/formatResidual';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D, type Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import { createDrawHelpers, MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import { drawDraggableHandle, hitTestHandle } from '../engines/canvas2d/geometryDraw';
import { parseExpression } from '../math/expression';
import {
  VECTOR_FIELD_PRESETS,
  computeBezierPathIntegrals,
  computeGreenTheorem,
  evalBezier,
  formatCleanFixed,
  sampleVectorFieldArrows,
  type Vec2Pt,
} from '../math/vectorFieldGreen';

type VfTab = 'line_integral' | 'green';
type HandleId = 'A' | 'B' | 'M1' | 'M2';

const DEFAULT_VP: Viewport2D = { centerX: 0, centerY: 0, scaleX: 68, scaleY: 68 };

function drawSmallArrowHead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dirX: number,
  dirY: number,
  size: number,
  color: string,
): void {
  const len = Math.hypot(dirX, dirY);
  if (len < 1e-6) return;
  const ux = dirX / len;
  const uy = dirY / len;
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + ux * size, y + uy * size);
  ctx.lineTo(x - ux * size * 0.65 - uy * size * 0.52, y - uy * size * 0.65 + ux * size * 0.52);
  ctx.lineTo(x - ux * size * 0.65 + uy * size * 0.52, y - uy * size * 0.65 - ux * size * 0.52);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export default function VectorFieldGreenLab() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<VfTab>('line_integral');

  const [exprP, setExprP] = useState<string>('-y');
  const [exprQ, setExprQ] = useState<string>('x');

  // Tab 1: two Bézier paths sharing endpoints A -> B
  const [ptA, setPtA] = useState<Vec2Pt>({ x: -2.2, y: -1.0 });
  const [ptB, setPtB] = useState<Vec2Pt>({ x: 2.2, y: 1.0 });
  const [ctrl1, setCtrl1] = useState<Vec2Pt>({ x: -0.8, y: 2.4 });
  const [ctrl2, setCtrl2] = useState<Vec2Pt>({ x: 1.0, y: -2.3 });
  const [animT, setAnimT] = useState<number>(0.35);
  const [playing, setPlaying] = useState<boolean>(false);
  const [hoverId, setHoverId] = useState<HandleId | null>(null);
  const dragIdRef = useRef<HandleId | null>(null);

  // Tab 2: Green's Theorem domain & cancellation options
  const [rectX1, setRectX1] = useState<number>(-1.6);
  const [rectX2, setRectX2] = useState<number>(1.6);
  const [rectY1, setRectY1] = useState<number>(-1.4);
  const [rectY2, setRectY2] = useState<number>(1.4);
  const [gridN, setGridN] = useState<number>(4);
  const [showCancelEdges, setShowCancelEdges] = useState<boolean>(true);

  const parsedP = useMemo(() => parseExpression(exprP, { variables: ['x', 'y'] }), [exprP]);
  const parsedQ = useMemo(() => parseExpression(exprQ, { variables: ['x', 'y'] }), [exprQ]);

  const mergedParams = useMemo(() => {
    const s = new Set<string>();
    if (parsedP.ok) parsedP.expr.params.forEach((p) => s.add(p));
    if (parsedQ.ok) parsedQ.expr.params.forEach((p) => s.add(p));
    return Array.from(s).sort();
  }, [parsedP, parsedQ]);

  const autoParams = useAutoParams(mergedParams, parsedP.ok && parsedQ.ok);
  const paramVals = autoParams.values;

  const evalP = useCallback(
    (x: number, y: number) => (parsedP.ok ? parsedP.expr.evaluate({ ...paramVals, x, y }) : Number.NaN),
    [parsedP, paramVals],
  );
  const evalQ = useCallback(
    (x: number, y: number) => (parsedQ.ok ? parsedQ.expr.evaluate({ ...paramVals, x, y }) : Number.NaN),
    [parsedQ, paramVals],
  );

  const path1Res = useMemo(
    () => computeBezierPathIntegrals(evalP, evalQ, ptA, ctrl1, ptB, 200),
    [evalP, evalQ, ptA, ctrl1, ptB],
  );
  const path2Res = useMemo(
    () => computeBezierPathIntegrals(evalP, evalQ, ptA, ctrl2, ptB, 200),
    [evalP, evalQ, ptA, ctrl2, ptB],
  );

  const greenRes = useMemo(
    () =>
      computeGreenTheorem(
        evalP,
        evalQ,
        { x1: rectX1, x2: rectX2, y1: rectY1, y2: rectY2 },
        gridN,
      ),
    [evalP, evalQ, rectX1, rectX2, rectY1, rectY2, gridN],
  );

  const isSingPreset =
    Math.abs(greenRes.lhsBoundary) > 1e4 || greenRes.singularityAtOrigin || exprP.includes('x^2 + y^2');

  useEffect(() => {
    if (!playing || tab !== 'line_integral') return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setAnimT((prev) => {
        const next = prev + dt * 0.35;
        return next > 1 ? 0 : next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, tab]);

  useEffect(() => {
    if (tab !== 'line_integral') setPlaying(false);
  }, [tab]);

  useSceneBridge('vector-field-green-2d', {
    captureState: () => ({
      tab,
      exprP,
      exprQ,
      ptA,
      ptB,
      ctrl1,
      ctrl2,
      rectX1,
      rectX2,
      rectY1,
      rectY2,
      gridN,
      showCancelEdges,
      autoParams: autoParams.configs,
    }),
    restoreState: (s) => {
      setPlaying(false);
      if (s.tab === 'line_integral' || s.tab === 'green') setTab(s.tab);
      if (typeof s.exprP === 'string') setExprP(s.exprP);
      if (typeof s.exprQ === 'string') setExprQ(s.exprQ);
      if (s.ptA && typeof s.ptA === 'object') setPtA(s.ptA as Vec2Pt);
      if (s.ptB && typeof s.ptB === 'object') setPtB(s.ptB as Vec2Pt);
      if (s.ctrl1 && typeof s.ctrl1 === 'object') setCtrl1(s.ctrl1 as Vec2Pt);
      if (s.ctrl2 && typeof s.ctrl2 === 'object') setCtrl2(s.ctrl2 as Vec2Pt);
      if (typeof s.rectX1 === 'number') setRectX1(s.rectX1);
      if (typeof s.rectX2 === 'number') setRectX2(s.rectX2);
      if (typeof s.rectY1 === 'number') setRectY1(s.rectY1);
      if (typeof s.rectY2 === 'number') setRectY2(s.rectY2);
      if (typeof s.gridN === 'number') setGridN(s.gridN);
      if (typeof s.showCancelEdges === 'boolean') setShowCancelEdges(s.showCancelEdges);
      if (s.autoParams) autoParams.importConfigs(s.autoParams);
    },
  });

  const makeTempHelpers = (info: Canvas2DPointerContext) => {
    const dummyCtx = { save() {}, restore() {} } as unknown as CanvasRenderingContext2D;
    return createDrawHelpers(dummyCtx, info.viewport, info.width, info.height, {
      isDark, background: '', gridMinor: '', gridMajor: '', axis: '', tickText: '', labelBg: '',
      primary: '', secondary: '', accentRose: '', accentEmerald: '', accentAmber: '', accentViolet: '', accentCyan: '', muted: '',
    });
  };

  const getHandles = useCallback(
    (): Array<{ id: HandleId; pt: Vec2Pt }> =>
      tab === 'line_integral'
        ? [
            { id: 'A', pt: ptA },
            { id: 'B', pt: ptB },
            { id: 'M1', pt: ctrl1 },
            { id: 'M2', pt: ctrl2 },
          ]
        : [],
    [tab, ptA, ptB, ctrl1, ctrl2],
  );

  const handlePointerDown = useCallback(
    (info: Canvas2DPointerContext) => {
      if (tab !== 'line_integral') return false;
      const hit = hitTestHandle(info.screen, getHandles(), makeTempHelpers(info), 17);
      if (hit) {
        dragIdRef.current = hit;
        setHoverId(hit);
        return true;
      }
      return false;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab, getHandles, isDark],
  );

  const handlePointerMove = useCallback((info: Canvas2DPointerContext) => {
    const id = dragIdRef.current;
    if (!id) return;
    const next = { x: Number(info.world.x.toFixed(2)), y: Number(info.world.y.toFixed(2)) };
    if (id === 'A') setPtA(next);
    else if (id === 'B') setPtB(next);
    else if (id === 'M1') setCtrl1(next);
    else if (id === 'M2') setCtrl2(next);
  }, []);

  const handlePointerUp = useCallback(() => {
    dragIdRef.current = null;
  }, []);

  const handlePointerHover = useCallback(
    (info: Canvas2DPointerContext | null) => {
      if (!info || tab !== 'line_integral') {
        setHoverId(null);
        return;
      }
      setHoverId(hitTestHandle(info.screen, getHandles(), makeTempHelpers(info), 17));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab, getHandles, isDark],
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
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      const bounds = getWorldBounds(vp, width, height);
      const excludeR = isSingPreset ? 0.28 : 0;
      const arrows = sampleVectorFieldArrows(evalP, evalQ, bounds, 16, 11, excludeR);

      // Draw capped heatmap vector field arrows
      for (const a of arrows) {
        const hue = 215 - a.intensity * 190; // blue (weak) -> amber/red (strong)
        const alpha = theme.isDark ? 0.58 + a.intensity * 0.3 : 0.48 + a.intensity * 0.34;
        const col = `hsla(${Math.round(hue)}, 82%, ${theme.isDark ? 64 : 44}%, ${alpha.toFixed(2)})`;
        const p1 = helpers.toScreen(a.x - a.ux * a.length * 0.45, a.y - a.uy * a.length * 0.45);
        const p2 = helpers.toScreen(a.x + a.ux * a.length * 0.55, a.y + a.uy * a.length * 0.55);
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.45;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        ctx.restore();
        drawSmallArrowHead(ctx, p2.x, p2.y, p2.x - p1.x, p2.y - p1.y, 4.6, col);
      }

      if (tab === 'line_integral') {
        const drawCurve = (M: Vec2Pt, color: string, label: string) => {
          const pts: Vec2Pt[] = [];
          for (let i = 0; i <= 80; i++) pts.push(evalBezier(ptA, M, ptB, i / 80));
          helpers.drawPolyline(pts, color, 2.7);
          // Guide polygon lightly
          helpers.drawSegment(ptA.x, ptA.y, M.x, M.y, `${color}44`, 1.1, [4, 4]);
          helpers.drawSegment(M.x, M.y, ptB.x, ptB.y, `${color}44`, 1.1, [4, 4]);
          // Midpoint direction arrow
          const mid = evalBezier(ptA, M, ptB, 0.52);
          const pre = evalBezier(ptA, M, ptB, 0.48);
          const sm = helpers.toScreen(mid.x, mid.y);
          const sp = helpers.toScreen(pre.x, pre.y);
          drawSmallArrowHead(ctx, sm.x, sm.y, sm.x - sp.x, sm.y - sp.y, 7, color);
          helpers.drawLabel(label, mid.x, mid.y, color, { offsetX: 10, offsetY: -12, font: MATH_CANVAS_FONT(12, 'bold'), bg: true });

          // Moving particle
          const cur = evalBezier(ptA, M, ptB, animT);
          helpers.drawPoint(cur.x, cur.y, color, 6, theme.background, 2);
        };

        drawCurve(ctrl1, '#2563eb', 'C₁');
        drawCurve(ctrl2, '#e11d48', 'C₂');

        drawDraggableHandle(ctx, helpers, ptA, '#059669', 'A', { active: hoverId === 'A', offsetX: -14, offsetY: 14 });
        drawDraggableHandle(ctx, helpers, ptB, '#7c3aed', 'B', { active: hoverId === 'B', offsetX: 10, offsetY: -10 });
        drawDraggableHandle(ctx, helpers, ctrl1, '#2563eb', 'M₁', { active: hoverId === 'M1', radius: 5.5 });
        drawDraggableHandle(ctx, helpers, ctrl2, '#e11d48', 'M₂', { active: hoverId === 'M2', radius: 5.5 });
      } else {
        // Green's theorem grid cells + curl heatmap + opposite interior shared-edge cancellation
        const maxAbsCurl = Math.max(
          1,
          ...greenRes.cells.filter((c) => !c.isSingular).map((c) => Math.abs(c.curl)),
        );

        for (const c of greenRes.cells) {
          const sBL = helpers.toScreen(c.x1, c.y1);
          const sTR = helpers.toScreen(c.x2, c.y2);
          const rw = sTR.x - sBL.x;
          const rh = sBL.y - sTR.y;

          ctx.save();
          if (c.isSingular) {
            ctx.fillStyle = 'rgba(225,29,72,0.18)';
          } else {
            const norm = Math.min(1, Math.abs(c.curl) / maxAbsCurl);
            ctx.fillStyle =
              Math.abs(c.curl) < 1e-3
                ? theme.isDark
                  ? 'rgba(148,163,184,0.08)'
                  : 'rgba(100,116,139,0.06)'
                : c.curl > 0
                  ? `rgba(16,185,129,${(0.08 + norm * 0.24).toFixed(2)})`
                  : `rgba(225,29,72,${(0.08 + norm * 0.24).toFixed(2)})`;
          }
          ctx.fillRect(sBL.x, sTR.y, rw, rh);
          ctx.strokeStyle = theme.isDark ? 'rgba(148,163,184,0.35)' : 'rgba(71,85,105,0.28)';
          ctx.lineWidth = 1;
          ctx.strokeRect(sBL.x, sTR.y, rw, rh);
          ctx.restore();

          // Local CCW curl loop arrow inside each non-singular cell
          if (!c.isSingular && Math.min(Math.abs(rw), Math.abs(rh)) > 26) {
            const sC = helpers.toScreen(c.cx, c.cy);
            const rLoop = Math.min(Math.abs(rw), Math.abs(rh)) * 0.28;
            const colLoop = Math.abs(c.curl) < 1e-3 ? theme.muted : c.curl > 0 ? '#059669' : '#e11d48';
            ctx.save();
            ctx.strokeStyle = colLoop;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(sC.x, sC.y, rLoop, 0.35, Math.PI * 1.85, false);
            ctx.stroke();
            ctx.restore();
            // Tiny CCW arrowhead (if curl < 0 flip visual cue CW)
            const angTip = c.curl >= 0 ? Math.PI * 1.85 : 0.35;
            const tx = sC.x + rLoop * Math.cos(angTip);
            const ty = sC.y - rLoop * Math.sin(angTip);
            const tanX = c.curl >= 0 ? -Math.sin(angTip) : Math.sin(angTip);
            const tanY = c.curl >= 0 ? -Math.cos(angTip) : Math.cos(angTip);
            drawSmallArrowHead(ctx, tx, ty, tanX, tanY, 4.2, colLoop);
          }
        }

        // Highlight paired opposite interior shared edges cancelling out
        if (showCancelEdges && gridN > 1) {
          const { x1, x2, y1, y2 } = greenRes.rect;
          const dx = (x2 - x1) / gridN;
          const dy = (y2 - y1) / gridN;
          // Internal vertical edges
          for (let i = 1; i < gridN; i++) {
            const vx = x1 + i * dx;
            for (let j = 0; j < gridN; j++) {
              const midY = y1 + (j + 0.5) * dy;
              const sL = helpers.toScreen(vx, midY);
              drawSmallArrowHead(ctx, sL.x - 4, sL.y - 5, 0, -1, 4.5, '#0891b2'); // up (left cell)
              drawSmallArrowHead(ctx, sL.x + 4, sL.y + 5, 0, 1, 4.5, '#e11d48'); // down (right cell)
            }
          }
          // Internal horizontal edges
          for (let j = 1; j < gridN; j++) {
            const hy = y1 + j * dy;
            for (let i = 0; i < gridN; i++) {
              const midX = x1 + (i + 0.5) * dx;
              const sM = helpers.toScreen(midX, hy);
              drawSmallArrowHead(ctx, sM.x + 5, sM.y + 4, 1, 0, 4.5, '#0891b2'); // right (lower cell)
              drawSmallArrowHead(ctx, sM.x - 5, sM.y - 4, -1, 0, 4.5, '#e11d48'); // left (upper cell)
            }
          }
        }

        // Outer CCW boundary ∂D highlighted in bold emerald
        const { x1, x2, y1, y2 } = greenRes.rect;
        const corners: Vec2Pt[] = [
          { x: x1, y: y1 },
          { x: x2, y: y1 },
          { x: x2, y: y2 },
          { x: x1, y: y2 },
          { x: x1, y: y1 },
        ];
        helpers.drawPolyline(corners, '#059669', 3.0);
        const edgeMids: Array<{ p: Vec2Pt; dx: number; dy: number }> = [
          { p: { x: 0.5 * (x1 + x2), y: y1 }, dx: 1, dy: 0 },
          { p: { x: x2, y: 0.5 * (y1 + y2) }, dx: 0, dy: -1 },
          { p: { x: 0.5 * (x1 + x2), y: y2 }, dx: -1, dy: 0 },
          { p: { x: x1, y: 0.5 * (y1 + y2) }, dx: 0, dy: 1 },
        ];
        for (const em of edgeMids) {
          const sp = helpers.toScreen(em.p.x, em.p.y);
          drawSmallArrowHead(ctx, sp.x, sp.y, em.dx, em.dy, 7.2, '#059669');
        }
        helpers.drawLabel('∂D (正向)', x2, y2, '#059669', { offsetX: 8, offsetY: -10, font: MATH_CANVAS_FONT(11, 'bold'), bg: true });
      }

      // Origin singularity hollow red ring
      if (isSingPreset || greenRes.singularityAtOrigin) {
        const sO = helpers.toScreen(0, 0);
        ctx.save();
        ctx.strokeStyle = '#e11d48';
        ctx.fillStyle = theme.background;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(sO.x, sO.y, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        helpers.drawLabel('奇点 (0,0)', 0, 0, '#e11d48', { offsetX: 12, offsetY: 16, font: MATH_CANVAS_FONT(11, 'bold'), bg: true });
      }
    },
    [tab, evalP, evalQ, isSingPreset, ptA, ptB, ctrl1, ctrl2, animT, hoverId, greenRes, gridN, showCancelEdges],
  );

  const workDiff =
    path1Res.valid && path2Res.valid ? Math.abs(path1Res.type2Work - path2Res.type2Work) : Number.NaN;

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            {(
              [
                { id: 'line_integral', label: '两类曲线积分与路径无关' },
                { id: 'green', label: '格林公式几何演示' },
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

          <div className="relative min-h-[380px] flex-1">
            <Canvas2D
              initialViewport={DEFAULT_VP}
              isDark={isDark}
              onDraw={onDraw}
              onCustomPointerDown={handlePointerDown}
              onCustomPointerMove={handlePointerMove}
              onCustomPointerUp={handlePointerUp}
              onPointerHover={handlePointerHover}
              canvasCursor={dragIdRef.current ? 'grabbing' : hoverId ? 'grab' : undefined}
              testId="vector-field-green-canvas"
              toolbarExtra={
                tab === 'line_integral' ? (
                  <button
                    type="button"
                    onClick={() => setPlaying((p) => !p)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                      playing ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {playing ? '暂停' : '质点动画'}
                  </button>
                ) : undefined
              }
            />
            <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] backdrop-blur-sm">
              {tab === 'line_integral'
                ? '拖拽 A、B、M₁、M₂ 实时弯曲路径（拖点时锁定不带偏画布）'
                : '绿边为外边界 ∂D 正向环流 · 相邻内部边青/红反向两两抵消'}
            </div>
          </div>
        </div>
      }
      controls={
        <>
          <div className="flex flex-wrap gap-1">
            {VECTOR_FIELD_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setExprP(p.exprP);
                  setExprQ(p.exprQ);
                  if (p.hasOriginSingularity) {
                    setRectX1(-1.6); setRectX2(1.6); setRectY1(-1.4); setRectY2(1.4);
                  }
                }}
                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                  p.hasOriginSingularity
                    ? 'border-rose-500/35 bg-rose-500/8 text-rose-700 hover:bg-rose-500/15 dark:text-rose-300'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <FormulaInput
            id="vf-p"
            label="水平分量 P(x, y)"
            value={exprP}
            onChange={setExprP}
            activeVariables={['x', 'y']}
            placeholder="如 -y"
            latexPreview={parsedP.ok ? `P = ${parsedP.expr.latex}` : null}
            error={parsedP.ok ? null : parsedP.error}
          />
          <FormulaInput
            id="vf-q"
            label="竖直分量 Q(x, y)"
            value={exprQ}
            onChange={setExprQ}
            activeVariables={['x', 'y']}
            placeholder="如 x"
            latexPreview={parsedQ.ok ? `Q = ${parsedQ.expr.latex}` : null}
            error={parsedQ.ok ? null : parsedQ.error}
          />
          <AutoParamSliders controller={autoParams} />

          {tab === 'green' && (
            <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-2">
              {isSingPreset && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => { setRectX1(-1.6); setRectX2(1.6); setRectY1(-1.4); setRectY2(1.4); }}
                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
                  >
                    框住原点（验证 2π）
                  </button>
                  <button
                    type="button"
                    onClick={() => { setRectX1(0.8); setRectX2(2.6); setRectY1(0.7); setRectY2(2.2); }}
                    className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                  >
                    避开原点（验证 0）
                  </button>
                </div>
              )}
              <SliderControl id="vf-gn" label="网格细分数" symbol="n" value={gridN} min={1} max={10} step={1} valueLabel={`${gridN}×${gridN}`} keypadMode="basic" formatPreview={(v) => `n = ${v} (${v}×${v} 网格)`} onChange={setGridN} />
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={showCancelEdges}
                  onChange={(e) => setShowCancelEdges(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>高亮相邻内部公共边反向抵消</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <SliderControl id="vf-x1" label="左界" symbol="x₁" value={rectX1} min={-3.5} max={rectX2 - 0.5} step={0.1} valueLabel={rectX1.toFixed(1)} onChange={setRectX1} />
                <SliderControl id="vf-x2" label="右界" symbol="x₂" value={rectX2} min={rectX1 + 0.5} max={3.5} step={0.1} valueLabel={rectX2.toFixed(1)} onChange={setRectX2} />
                <SliderControl id="vf-y1" label="下界" symbol="y₁" value={rectY1} min={-2.8} max={rectY2 - 0.5} step={0.1} valueLabel={rectY1.toFixed(1)} onChange={setRectY1} />
                <SliderControl id="vf-y2" label="上界" symbol="y₂" value={rectY2} min={rectY1 + 0.5} max={2.8} step={0.1} valueLabel={rectY2.toFixed(1)} onChange={setRectY2} />
              </div>
            </div>
          )}
        </>
      }
      formulas={
        tab === 'line_integral' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-blue-500/35 bg-blue-500/8 px-3 py-2">
              <div className="mb-1 text-[10px] font-semibold text-blue-700 dark:text-blue-300">路径 C₁（蓝色）</div>
              <MathFormula latex={`\\int_{C_1} \\|\\mathbf{F}\\|\\,ds = ${path1Res.valid ? formatCleanFixed(path1Res.type1ArcLength, 3) : '\\text{奇点}'}`} displayMode />
              <MathFormula latex={`\\int_{C_1} P\\,dx + Q\\,dy = ${path1Res.valid ? formatCleanFixed(path1Res.type2Work, 3) : '\\text{奇点}'}`} displayMode />
            </div>
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/8 px-3 py-2">
              <div className="mb-1 text-[10px] font-semibold text-rose-700 dark:text-rose-300">路径 C₂（玫红）</div>
              <MathFormula latex={`\\int_{C_2} \\|\\mathbf{F}\\|\\,ds = ${path2Res.valid ? formatCleanFixed(path2Res.type1ArcLength, 3) : '\\text{奇点}'}`} displayMode />
              <MathFormula latex={`\\int_{C_2} P\\,dx + Q\\,dy = ${path2Res.valid ? formatCleanFixed(path2Res.type2Work, 3) : '\\text{奇点}'}`} displayMode />
            </div>
            <div
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] ${
                Number.isFinite(workDiff) && workDiff < 1e-3
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
              }`}
            >
              {Number.isFinite(workDiff) && workDiff < 1e-3 ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>第二类做功差值 {formatZeroSafeResidual(workDiff)} → 当前路径无关</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>第二类做功差值 {Number.isFinite(workDiff) ? workDiff.toFixed(3) : '—'} → 与路径相关</span>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex="\oint_{\partial D} P\,dx + Q\,dy = \iint_D \left(\frac{\partial Q}{\partial x} - \frac{\partial P}{\partial y}\right) dA" displayMode />
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 space-y-1">
              <MathFormula
                latex={`\\text{左端 } \\oint_{\\partial D} = ${
                  greenRes.exactLhsPiLatex && greenRes.singularityAtOrigin
                    ? `${greenRes.exactLhsPiLatex}\\ (\\approx ${formatCleanFixed(greenRes.lhsBoundary, 3)})`
                    : Number.isFinite(greenRes.lhsBoundary)
                      ? formatCleanFixed(greenRes.lhsBoundary, 4)
                      : '\\text{发散}'
                }`}
                displayMode
              />
              <MathFormula
                latex={`\\text{右端 } \\iint_D = ${
                  Number.isFinite(greenRes.rhsAreaCurl) ? formatCleanFixed(greenRes.rhsAreaCurl, 4) : '\\text{不适用}'
                }`}
                displayMode
              />
              {!greenRes.hasSingularityInside && Number.isFinite(greenRes.absDiff) && (
                <div className="text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                  数值恒等误差 |LHS − RHS| = {formatZeroSafeResidual(greenRes.absDiff)}
                </div>
              )}
            </div>

            {greenRes.hasSingularityInside && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{greenRes.singularityReason}</span>
              </div>
            )}
          </div>
        )
      }
      intuition={
        <p>
          <strong>第一类积分</strong>对弧长累加恒为正值，依赖路径长度；<strong>第二类积分</strong>衡量沿路径做功，保守场只取决于起终点。<strong>格林公式</strong>将整块区域拆为无数小方格，相邻公共边流向相反两两抵消，最终仅剩外边界正向环流——一旦区域内藏有奇点，这一抵消链条即被打破。
        </p>
      }
    />
  );
}
