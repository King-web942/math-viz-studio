import { useCallback, useMemo, useRef, useState } from 'react';
import { GeometryToolbar } from '../components/GeometryToolbar';
import { formatZeroSafeResidual } from '../utils/formatResidual';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D, type Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import type { Viewport2D } from '../engines/canvas2d/coordinate';
import { createDrawHelpers, MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import type { SnapAnchor } from '../engines/canvas2d/geometry2d';
import {
  drawDraggableHandle,
  drawWorldAngleArc,
  drawWorldCircle,
  drawWorldInfiniteLine,
  drawWorldPolygon,
  drawWorldRightAngle,
  hitTestHandle,
} from '../engines/canvas2d/geometryDraw';
import { useGeometry2DTools } from '../hooks/useGeometry2DTools';
import { formatDegAndRadLatex, radToDeg } from '../math/angleFormat';
import { formatDegBadgeLabel } from '../math/angleFormat';
import {
  computeCentroidMedianRatios,
  computeExcenters,
  computeTriangleGeometry,
  lineThroughPoints,
  pt,
  type Pt,
} from '../math/planeGeometry';

const DEFAULT_VP: Viewport2D = { centerX: 0, centerY: 0.2, scaleX: 52, scaleY: 52 };

type VertexId = 'A' | 'B' | 'C';

const PRESETS: ReadonlyArray<{ id: string; label: string; A: Pt; B: Pt; C: Pt }> = [
  { id: 'acute', label: '锐角', A: pt(-0.8, 2.7), B: pt(-3.0, -1.6), C: pt(3.2, -1.6) },
  { id: 'right', label: '直角', A: pt(-2.4, 2.4), B: pt(-2.4, -1.6), C: pt(3.0, -1.6) },
  { id: 'obtuse', label: '钝角', A: pt(-2.8, 1.5), B: pt(-1.1, -1.6), C: pt(3.4, -1.6) },
  {
    id: 'equilateral',
    label: '等边',
    A: pt(0, Math.sqrt(3) * 1.8 - 0.5),
    B: pt(-2.7, -Math.sqrt(3) * 0.9 - 0.5),
    C: pt(2.7, -Math.sqrt(3) * 0.9 - 0.5),
  },
];

export default function TriangleCentersLab() {
  const { isDark } = useTheme();
  const [vA, setVA] = useState<Pt>(PRESETS[0].A);
  const [vB, setVB] = useState<Pt>(PRESETS[0].B);
  const [vC, setVC] = useState<Pt>(PRESETS[0].C);

  const [showCircum, setShowCircum] = useState(true);
  const [showCentroid, setShowCentroid] = useState(true);
  const [showOrtho, setShowOrtho] = useState(true);
  const [showIncenter, setShowIncenter] = useState(false);
  const [showNinePoint, setShowNinePoint] = useState(false);
  const [showEulerLine, setShowEulerLine] = useState(true);
  const [showExcenters, setShowExcenters] = useState(false);
  const [excenterAll, setExcenterAll] = useState(false);

  const [hoverId, setHoverId] = useState<VertexId | null>(null);
  const dragIdRef = useRef<VertexId | null>(null);

  const tri = useMemo(() => computeTriangleGeometry(vA, vB, vC), [vA, vB, vC]);
  const medianRatios = useMemo(() => computeCentroidMedianRatios(tri), [tri]);
  const excenters = useMemo(() => (showExcenters ? computeExcenters(vA, vB, vC) : []), [showExcenters, vA, vB, vC]);

  const snapAnchors: SnapAnchor[] = useMemo(() => {
    const base: SnapAnchor[] = [
      { id: 'tri-A', label: 'A', pt: vA },
      { id: 'tri-B', label: 'B', pt: vB },
      { id: 'tri-C', label: 'C', pt: vC },
      { id: 'tri-O', label: 'O', pt: tri.circumcenter },
      { id: 'tri-G', label: 'G', pt: tri.centroid },
      { id: 'tri-H', label: 'H', pt: tri.orthocenter },
      { id: 'tri-I', label: 'I', pt: tri.incenter },
      { id: 'tri-Ma', label: 'M_a', pt: tri.midpoints[0] },
      { id: 'tri-Mb', label: 'M_b', pt: tri.midpoints[1] },
      { id: 'tri-Mc', label: 'M_c', pt: tri.midpoints[2] },
    ];
    if (!tri.degenerate) {
      base.push(
        { id: 'tri-Ha', label: 'H_a', pt: tri.altitudeFeet[0] },
        { id: 'tri-Hb', label: 'H_b', pt: tri.altitudeFeet[1] },
        { id: 'tri-Hc', label: 'H_c', pt: tri.altitudeFeet[2] },
      );
      if (showNinePoint) {
        base.push({ id: 'tri-N', label: 'N', pt: tri.ninePointCenter });
      }
      if (showExcenters && excenters.length > 0) {
        const list = excenterAll ? excenters : [excenters[0]];
        list.forEach((ex, i) => {
          base.push({ id: `tri-ex-${i}`, label: ex.label, pt: ex.center });
        });
      }
    }
    return base;
  }, [vA, vB, vC, tri, showNinePoint, showExcenters, excenters, excenterAll]);

  const geoTools = useGeometry2DTools({
    anchors: snapAnchors,
    curves: [],
    reservedLabels: ['A', 'B', 'C', 'O', 'G', 'H', 'I', 'N'],
  });

  useSceneBridge('triangle-centers-euler-line', {
    captureState: () => ({
      vA, vB, vC,
      showCircum, showCentroid, showOrtho, showIncenter, showNinePoint, showEulerLine,
      showExcenters, excenterAll,
      geometry2d: geoTools.exportState(),
    }),
    restoreState: (s) => {
      if (s.vA && typeof s.vA === 'object') setVA(s.vA as Pt);
      if (s.vB && typeof s.vB === 'object') setVB(s.vB as Pt);
      if (s.vC && typeof s.vC === 'object') setVC(s.vC as Pt);
      if (typeof s.showCircum === 'boolean') setShowCircum(s.showCircum);
      if (typeof s.showCentroid === 'boolean') setShowCentroid(s.showCentroid);
      if (typeof s.showOrtho === 'boolean') setShowOrtho(s.showOrtho);
      if (typeof s.showIncenter === 'boolean') setShowIncenter(s.showIncenter);
      if (typeof s.showNinePoint === 'boolean') setShowNinePoint(s.showNinePoint);
      if (typeof s.showEulerLine === 'boolean') setShowEulerLine(s.showEulerLine);
      if (typeof s.showExcenters === 'boolean') setShowExcenters(s.showExcenters);
      if (typeof s.excenterAll === 'boolean') setExcenterAll(s.excenterAll);
      if (s.geometry2d) geoTools.importState(s.geometry2d);
    },
  });

  const applyPreset = (p: (typeof PRESETS)[number]) => {
    setVA({ ...p.A });
    setVB({ ...p.B });
    setVC({ ...p.C });
  };

  const makeTempHelpers = (info: Canvas2DPointerContext) => {
    const dummyCtx = { save() {}, restore() {} } as unknown as CanvasRenderingContext2D;
    return createDrawHelpers(dummyCtx, info.viewport, info.width, info.height, {
      isDark, background: '', gridMinor: '', gridMajor: '', axis: '', tickText: '', labelBg: '',
      primary: '', secondary: '', accentRose: '', accentEmerald: '', accentAmber: '', accentViolet: '', accentCyan: '', muted: '',
    });
  };

  const handlePointerDown = useCallback(
    (info: Canvas2DPointerContext) => {
      if (geoTools.tool !== 'select') {
        return geoTools.handlePointerDown(info);
      }
      const h = makeTempHelpers(info);
      const hit = hitTestHandle<VertexId>(info.screen, [{ id: 'A', pt: vA }, { id: 'B', pt: vB }, { id: 'C', pt: vC }], h, 17);
      if (hit) {
        dragIdRef.current = hit;
        setHoverId(hit);
        return true;
      }
      return geoTools.handlePointerDown(info);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vA, vB, vC, isDark, geoTools],
  );

  const handlePointerMove = useCallback(
    (info: Canvas2DPointerContext) => {
      const id = dragIdRef.current;
      if (id) {
        const next = { x: Number(info.world.x.toFixed(3)), y: Number(info.world.y.toFixed(3)) };
        if (id === 'A') setVA(next);
        else if (id === 'B') setVB(next);
        else setVC(next);
        return;
      }
      geoTools.handlePointerMove(info);
    },
    [geoTools],
  );

  const handlePointerUp = useCallback(() => {
    dragIdRef.current = null;
    geoTools.handlePointerUp();
  }, [geoTools]);

  const handlePointerHover = useCallback(
    (info: Canvas2DPointerContext | null) => {
      geoTools.handlePointerHover(info);
      if (!info || geoTools.tool !== 'select') {
        setHoverId(null);
        return;
      }
      const h = makeTempHelpers(info);
      setHoverId(hitTestHandle<VertexId>(info.screen, [{ id: 'A', pt: vA }, { id: 'B', pt: vB }, { id: 'C', pt: vC }], h, 17));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vA, vB, vC, isDark, geoTools],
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

      drawWorldPolygon(ctx, helpers, [vA, vB, vC], {
        stroke: theme.primary,
        fill: theme.isDark ? 'rgba(96, 165, 250, 0.1)' : 'rgba(37, 99, 235, 0.08)',
        lineWidth: 2.5,
      });

      if (!tri.degenerate) {
        // Low-saturation subtle interior angle arcs at A, B, C (right-angle square at 90°)
        const arcSpecs: Array<{ v: Pt; p1: Pt; p2: Pt; ang: number }> = [
          { v: vA, p1: vB, p2: vC, ang: tri.angleA },
          { v: vB, p1: vA, p2: vC, ang: tri.angleB },
          { v: vC, p1: vA, p2: vB, ang: tri.angleC },
        ];
        for (const sp of arcSpecs) {
          if (Math.abs(sp.ang - Math.PI / 2) < (0.6 * Math.PI) / 180) {
            drawWorldRightAngle(ctx, helpers, sp.v, sp.p1, sp.p2, isDark ? 'rgba(148,163,184,0.65)' : 'rgba(71,85,105,0.55)', 9);
          } else {
            drawWorldAngleArc(ctx, helpers, sp.v, sp.p1, sp.p2, isDark ? 'rgba(148,163,184,0.72)' : 'rgba(71,85,105,0.6)', {
              radiusPx: 19,
              lineWidth: 1.2,
              fill: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(100,116,139,0.07)',
              label: formatDegBadgeLabel(sp.ang),
            });
          }
        }
        if (showCircum) {
          drawWorldCircle(ctx, helpers, vp, tri.circumcenter, tri.circumradius, { stroke: '#0891b2', lineWidth: 1.6, dash: [6, 5] });
          helpers.drawPoint(tri.circumcenter.x, tri.circumcenter.y, '#0891b2', 5);
          helpers.drawLabel('O (外心)', tri.circumcenter.x, tri.circumcenter.y, '#0891b2', { offsetX: 8, offsetY: 14, font: MATH_CANVAS_FONT(11, 'bold') });
        }
        if (showNinePoint) {
          drawWorldCircle(ctx, helpers, vp, tri.ninePointCenter, tri.ninePointRadius, { stroke: '#7c3aed', lineWidth: 1.6, dash: [4, 4] });
          for (const p of [...tri.midpoints, ...tri.altitudeFeet, ...tri.eulerMidpoints]) {
            helpers.drawPoint(p.x, p.y, '#7c3aed', 3, theme.background, 1);
          }
          helpers.drawPoint(tri.ninePointCenter.x, tri.ninePointCenter.y, '#7c3aed', 4.5);
          helpers.drawLabel('N (九点圆心)', tri.ninePointCenter.x, tri.ninePointCenter.y, '#7c3aed', { offsetX: 8, offsetY: -12, font: MATH_CANVAS_FONT(11, 'bold') });
        }
        if (showCentroid) {
          const verts = [vA, vB, vC];
          for (let i = 0; i < 3; i++) {
            helpers.drawSegment(verts[i].x, verts[i].y, tri.midpoints[i].x, tri.midpoints[i].y, '#059669', 1.35, [5, 4]);
            helpers.drawPoint(tri.midpoints[i].x, tri.midpoints[i].y, '#059669', 3.5);
          }
          helpers.drawPoint(tri.centroid.x, tri.centroid.y, '#059669', 5.2);
          helpers.drawLabel('G (重心)', tri.centroid.x, tri.centroid.y, '#059669', { offsetX: 8, offsetY: -10, font: MATH_CANVAS_FONT(11, 'bold') });
        }
        if (showOrtho) {
          const verts = [vA, vB, vC];
          const sideEnds: Array<[Pt, Pt]> = [[vB, vC], [vC, vA], [vA, vB]];
          for (let i = 0; i < 3; i++) {
            const foot = tri.altitudeFeet[i];
            helpers.drawSegment(verts[i].x, verts[i].y, foot.x, foot.y, '#e11d48', 1.35, [3, 3]);
            helpers.drawSegment(foot.x, foot.y, tri.orthocenter.x, tri.orthocenter.y, '#e11d48', 1.1, [2, 3]);
            drawWorldRightAngle(ctx, helpers, foot, verts[i], sideEnds[i][0], '#e11d48', 8);
          }
          helpers.drawPoint(tri.orthocenter.x, tri.orthocenter.y, '#e11d48', 5.2);
          helpers.drawLabel('H (垂心)', tri.orthocenter.x, tri.orthocenter.y, '#e11d48', { offsetX: -12, offsetY: -12, align: 'right', font: MATH_CANVAS_FONT(11, 'bold') });
        }
        if (showIncenter) {
          drawWorldCircle(ctx, helpers, vp, tri.incenter, tri.inradius, { stroke: '#d97706', fill: theme.isDark ? 'rgba(251, 191, 36, 0.1)' : 'rgba(217, 119, 6, 0.08)', lineWidth: 1.7 });
          for (const t of tri.inTouchPoints) helpers.drawPoint(t.x, t.y, '#d97706', 3);
          helpers.drawPoint(tri.incenter.x, tri.incenter.y, '#d97706', 5.2);
          helpers.drawLabel('I (内心)', tri.incenter.x, tri.incenter.y, '#d97706', { offsetX: -10, offsetY: 14, align: 'right', font: MATH_CANVAS_FONT(11, 'bold') });
        }
        if (showExcenters && excenters.length > 0) {
          const list = excenterAll ? excenters : [excenters[0]];
          // Extended side lines lightly for tangency intuition
          for (const [p1, p2] of [[vA, vB], [vB, vC], [vC, vA]]) {
            const l = lineThroughPoints(p1, p2);
            if (l) drawWorldInfiniteLine(helpers, vp, width, height, l, 'rgba(236,72,153,0.22)', 1, [3, 4]);
          }
          for (const ex of list) {
            drawWorldCircle(ctx, helpers, vp, ex.center, ex.radius, { stroke: '#ec4899', lineWidth: 1.6, dash: [6, 3] });
            helpers.drawPoint(ex.center.x, ex.center.y, '#ec4899', 5);
            const lbl = ex.label === 'I_A' ? 'Iₐ (旁心)' : ex.label === 'I_B' ? 'I_B' : 'I_C';
            helpers.drawLabel(lbl, ex.center.x, ex.center.y, '#ec4899', { offsetX: 8, offsetY: -10, font: MATH_CANVAS_FONT(11, 'bold') });
            for (const tp of [ex.touchBC, ex.touchCA, ex.touchAB]) {
              helpers.drawPoint(tp.x, tp.y, '#ec4899', 2.8);
            }
          }
        }
        if (showEulerLine && tri.eulerLine) {
          drawWorldInfiniteLine(helpers, vp, width, height, tri.eulerLine, '#f59e0b', 2.2, [8, 4]);
          helpers.drawSegment(tri.circumcenter.x, tri.circumcenter.y, tri.orthocenter.x, tri.orthocenter.y, '#f59e0b', 3.0);
        }
      }

      drawDraggableHandle(ctx, helpers, vA, theme.primary, 'A', { active: hoverId === 'A', offsetX: -10, offsetY: -14 });
      drawDraggableHandle(ctx, helpers, vB, theme.primary, 'B', { active: hoverId === 'B', offsetX: -14, offsetY: 16 });
      drawDraggableHandle(ctx, helpers, vC, theme.primary, 'C', { active: hoverId === 'C', offsetX: 12, offsetY: 16 });

      geoTools.drawOverlay(ctx, vp, helpers, width, height);
    },
    [vA, vB, vC, tri, showCircum, showCentroid, showOrtho, showIncenter, showNinePoint, showEulerLine, showExcenters, excenterAll, excenters, hoverId, geoTools],
  );

  const kindLabel =
    tri.kind === 'degenerate'
      ? '三点共线（退化）'
      : tri.kind === 'equilateral'
        ? '等边三角形（五心重合）'
        : tri.kind === 'right'
          ? '直角三角形'
          : tri.kind === 'obtuse'
            ? '钝角三角形'
            : '锐角三角形';

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="relative min-h-[360px] flex-1">
            <Canvas2D
              initialViewport={DEFAULT_VP}
              isDark={isDark}
              onDraw={onDraw}
              onCustomPointerDown={handlePointerDown}
              onCustomPointerMove={handlePointerMove}
              onCustomPointerUp={handlePointerUp}
              onPointerHover={handlePointerHover}
              canvasCursor={geoTools.tool !== 'select' ? 'crosshair' : dragIdRef.current ? 'grabbing' : hoverId ? 'grab' : undefined}
              testId="triangle-centers-canvas"
            />
            <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] backdrop-blur-sm">
              拖动顶点 A、B、C · 当前：{kindLabel}
            </div>
          </div>
          <GeometryToolbar controller={geoTools} />
        </div>
      }
      controls={
        <>
          <div className="grid grid-cols-4 gap-1.5">
            {PRESETS.map((p) => (
              <button key={p.id} type="button" onClick={() => applyPreset(p)} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]">
                {p.label}
              </button>
            ))}
          </div>

          <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs">
            <div className="font-semibold text-[var(--text-primary)]">叠加显示元素</div>
            {[
              { label: '外心 O 与外接圆', color: '#0891b2', checked: showCircum, set: setShowCircum },
              { label: '重心 G 与三中线', color: '#059669', checked: showCentroid, set: setShowCentroid },
              { label: '垂心 H 与三高线', color: '#e11d48', checked: showOrtho, set: setShowOrtho },
              { label: '内心 I 与内切圆', color: '#d97706', checked: showIncenter, set: setShowIncenter },
              { label: '旁心与旁切圆', color: '#ec4899', checked: showExcenters, set: setShowExcenters },
              { label: '九点圆 N（共九特征点）', color: '#7c3aed', checked: showNinePoint, set: setShowNinePoint },
              { label: '欧拉线 (O–G–H)', color: '#f59e0b', checked: showEulerLine, set: setShowEulerLine },
            ].map((item) => (
              <label key={item.label} className="flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
                <input type="checkbox" checked={item.checked} onChange={(e) => item.set(e.target.checked)} className="accent-[var(--accent)]" />
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                <span>{item.label}</span>
              </label>
            ))}
            {showExcenters && (
              <div className="flex gap-1.5 pl-6 pt-1">
                <button type="button" onClick={() => setExcenterAll(false)} className={`flex-1 rounded border py-0.5 text-[11px] ${!excenterAll ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'}`}>主旁心 I<sub>A</sub></button>
                <button type="button" onClick={() => setExcenterAll(true)} className={`flex-1 rounded border py-0.5 text-[11px] ${excenterAll ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'}`}>全部三旁心</button>
              </div>
            )}
          </div>

          {tri.degenerate ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              当前三点接近共线，请拖动任一顶点恢复非退化三角形。
            </div>
          ) : tri.isEquilateral ? (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              等边三角形特例：外心 O、重心 G、垂心 H、内心 I 与九点圆心 N 五心重合，欧拉线退化为单点。
            </div>
          ) : (
            <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)]">
              <div className="flex justify-between"><span>∠A</span><MathFormula latex={formatDegAndRadLatex(tri.angleA, { degDecimals: 1 })} className="text-[11px]" /></div>
              <div className="flex justify-between"><span>∠B</span><MathFormula latex={formatDegAndRadLatex(tri.angleB, { degDecimals: 1 })} className="text-[11px]" /></div>
              <div className="flex justify-between"><span>∠C</span><MathFormula latex={formatDegAndRadLatex(tri.angleC, { degDecimals: 1 })} className="text-[11px]" /></div>
              <div className="flex justify-between border-t border-[var(--border-subtle)] pt-1 font-mono text-[11px]">
                <span>边长 a, b, c</span>
                <span>{tri.a.toFixed(2)}, {tri.b.toFixed(2)}, {tri.c.toFixed(2)}</span>
              </div>
            </div>
          )}
        </>
      }
      formulas={
        tri.degenerate ? (
          <div className="text-xs text-[var(--text-muted)]">等待构成非退化三角形…</div>
        ) : (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <div className="mb-1 text-[10px] font-medium text-[var(--text-muted)]">欧拉线比例验证（O–G–H 共线）</div>
              <MathFormula latex={`|GH| = ${tri.distGH.toFixed(3)},\\quad 2|GO| = ${(2 * tri.distGO).toFixed(3)}`} displayMode />
              <div className="mt-0.5 text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                误差 |GH − 2GO| = {formatZeroSafeResidual(tri.eulerResidual)}
              </div>
            </div>

            {showCentroid && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                <div className="mb-1 text-[10px] font-medium text-[var(--text-muted)]">重心分中线 2:1 定理</div>
                <MathFormula
                  latex={`\\frac{|AG|}{|GM_a|} = ${medianRatios.ratioA.toFixed(2)},\\ \\frac{|BG|}{|GM_b|} = ${medianRatios.ratioB.toFixed(2)},\\ \\frac{|CG|}{|GM_c|} = ${medianRatios.ratioC.toFixed(2)}`}
                  displayMode
                />
              </div>
            )}

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <div className="mb-1 text-[10px] font-medium text-[var(--text-muted)]">正弦定理与外接圆直径</div>
              <MathFormula latex={`\\frac{a}{\\sin A} = \\frac{b}{\\sin B} = \\frac{c}{\\sin C} = 2R = ${tri.sineLaw.twoR.toFixed(3)}`} displayMode />
              <div className="mt-0.5 text-center font-mono text-[10px] text-[var(--text-muted)]">
                内切圆 r = {tri.inradius.toFixed(3)} · 九点圆 R<sub>9</sub> = {tri.ninePointRadius.toFixed(3)}
                {excenters.length > 0 && (
                  <>
                    {' '}· 旁切圆 r<sub>A</sub> = {excenters[0].radius.toFixed(3)}
                  </>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <div className="mb-1 text-[10px] font-medium text-[var(--text-muted)]">余弦定理验证（∠A = {radToDeg(tri.angleA).toFixed(1)}°）</div>
              <MathFormula latex={`a^2 = b^2 + c^2 - 2bc\\cos A = ${(tri.a * tri.a).toFixed(3)}`} displayMode />
            </div>
          </div>
        )
      }
      intuition={
        <>
          <p>
            拖过直角边界切换到<strong>钝角三角形</strong>时，外心 <MathFormula latex="O" /> 与垂心 <MathFormula latex="H" /> 会移到三角形外部，但重心 <MathFormula latex="G" /> 始终落在内部且将三条中线严格按 <MathFormula latex="2:1" /> 分割。
          </p>
          <p>
            <strong>旁心</strong>由两条外角平分线与第三条内角平分线交得，旁切圆与一边及另两边的延长线同时相切。
          </p>
        </>
      }
    />
  );
}
