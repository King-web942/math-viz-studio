import { useCallback, useMemo, useRef, useState } from 'react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D, type Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import type { Viewport2D } from '../engines/canvas2d/coordinate';
import { createDrawHelpers, MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import {
  drawDraggableHandle,
  drawWorldCircle,
  drawWorldInfiniteLine,
  drawWorldPolygon,
  drawWorldRightAngle,
  hitTestHandle,
} from '../engines/canvas2d/geometryDraw';
import { formatDegAndRadLatex, radToDeg } from '../math/angleFormat';
import { computeTriangleGeometry, pt, type Pt } from '../math/planeGeometry';

const DEFAULT_VP: Viewport2D = { centerX: 0, centerY: 0.2, scaleX: 62, scaleY: 62 };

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

  const [hoverId, setHoverId] = useState<VertexId | null>(null);
  const dragIdRef = useRef<VertexId | null>(null);

  const tri = useMemo(() => computeTriangleGeometry(vA, vB, vC), [vA, vB, vC]);

  const applyPreset = (p: (typeof PRESETS)[number]) => {
    setVA({ ...p.A });
    setVB({ ...p.B });
    setVC({ ...p.C });
  };

  const makeTempHelpers = (info: Canvas2DPointerContext) => {
    const dummyCtx = {
      save() {},
      restore() {},
    } as unknown as CanvasRenderingContext2D;
    return createDrawHelpers(dummyCtx, info.viewport, info.width, info.height, {
      isDark,
      background: '',
      gridMinor: '',
      gridMajor: '',
      axis: '',
      tickText: '',
      labelBg: '',
      primary: '',
      secondary: '',
      accentRose: '',
      accentEmerald: '',
      accentAmber: '',
      accentViolet: '',
      accentCyan: '',
      muted: '',
    });
  };

  const handlePointerDown = useCallback(
    (info: Canvas2DPointerContext) => {
      const h = makeTempHelpers(info);
      const hit = hitTestHandle<VertexId>(
        info.screen,
        [
          { id: 'A', pt: vA },
          { id: 'B', pt: vB },
          { id: 'C', pt: vC },
        ],
        h,
        17,
      );
      if (hit) {
        dragIdRef.current = hit;
        setHoverId(hit);
        return true;
      }
      return false;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vA, vB, vC, isDark],
  );

  const handlePointerMove = useCallback((info: Canvas2DPointerContext) => {
    const id = dragIdRef.current;
    if (!id) return;
    const next = { x: Number(info.world.x.toFixed(3)), y: Number(info.world.y.toFixed(3)) };
    if (id === 'A') setVA(next);
    else if (id === 'B') setVB(next);
    else setVC(next);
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
      const h = makeTempHelpers(info);
      const hit = hitTestHandle<VertexId>(
        info.screen,
        [
          { id: 'A', pt: vA },
          { id: 'B', pt: vB },
          { id: 'C', pt: vC },
        ],
        h,
        17,
      );
      setHoverId(hit);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vA, vB, vC, isDark],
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

      // Base triangle
      drawWorldPolygon(ctx, helpers, [vA, vB, vC], {
        stroke: theme.primary,
        fill: theme.isDark ? 'rgba(96, 165, 250, 0.1)' : 'rgba(37, 99, 235, 0.08)',
        lineWidth: 2.5,
      });

      if (!tri.degenerate) {
        // Circumcircle & O
        if (showCircum) {
          drawWorldCircle(ctx, helpers, vp, tri.circumcenter, tri.circumradius, {
            stroke: '#0891b2',
            lineWidth: 1.6,
            dash: [6, 5],
          });
          helpers.drawPoint(tri.circumcenter.x, tri.circumcenter.y, '#0891b2', 5);
          helpers.drawLabel('O (外心)', tri.circumcenter.x, tri.circumcenter.y, '#0891b2', {
            offsetX: 8,
            offsetY: 14,
            font: MATH_CANVAS_FONT(11, 'bold'),
          });
        }

        // Nine-point circle & N
        if (showNinePoint) {
          drawWorldCircle(ctx, helpers, vp, tri.ninePointCenter, tri.ninePointRadius, {
            stroke: '#7c3aed',
            lineWidth: 1.6,
            dash: [4, 4],
          });
          for (const p of [...tri.midpoints, ...tri.altitudeFeet, ...tri.eulerMidpoints]) {
            helpers.drawPoint(p.x, p.y, '#7c3aed', 3, theme.background, 1);
          }
          helpers.drawPoint(tri.ninePointCenter.x, tri.ninePointCenter.y, '#7c3aed', 4.5);
          helpers.drawLabel('N (九点圆心)', tri.ninePointCenter.x, tri.ninePointCenter.y, '#7c3aed', {
            offsetX: 8,
            offsetY: -12,
            font: MATH_CANVAS_FONT(11, 'bold'),
          });
        }

        // Medians & centroid G
        if (showCentroid) {
          const verts = [vA, vB, vC];
          for (let i = 0; i < 3; i++) {
            helpers.drawSegment(
              verts[i].x,
              verts[i].y,
              tri.midpoints[i].x,
              tri.midpoints[i].y,
              '#059669',
              1.35,
              [5, 4],
            );
            helpers.drawPoint(tri.midpoints[i].x, tri.midpoints[i].y, '#059669', 3.5);
          }
          helpers.drawPoint(tri.centroid.x, tri.centroid.y, '#059669', 5.2);
          helpers.drawLabel('G (重心)', tri.centroid.x, tri.centroid.y, '#059669', {
            offsetX: 8,
            offsetY: -10,
            font: MATH_CANVAS_FONT(11, 'bold'),
          });
        }

        // Altitudes & orthocenter H
        if (showOrtho) {
          const verts = [vA, vB, vC];
          const sideEnds: Array<[Pt, Pt]> = [
            [vB, vC],
            [vC, vA],
            [vA, vB],
          ];
          for (let i = 0; i < 3; i++) {
            const foot = tri.altitudeFeet[i];
            helpers.drawSegment(verts[i].x, verts[i].y, foot.x, foot.y, '#e11d48', 1.35, [3, 3]);
            helpers.drawSegment(foot.x, foot.y, tri.orthocenter.x, tri.orthocenter.y, '#e11d48', 1.1, [2, 3]);
            drawWorldRightAngle(ctx, helpers, foot, verts[i], sideEnds[i][0], '#e11d48', 8);
          }
          helpers.drawPoint(tri.orthocenter.x, tri.orthocenter.y, '#e11d48', 5.2);
          helpers.drawLabel('H (垂心)', tri.orthocenter.x, tri.orthocenter.y, '#e11d48', {
            offsetX: -12,
            offsetY: -12,
            align: 'right',
            font: MATH_CANVAS_FONT(11, 'bold'),
          });
        }

        // Incircle & incenter I
        if (showIncenter) {
          drawWorldCircle(ctx, helpers, vp, tri.incenter, tri.inradius, {
            stroke: '#d97706',
            fill: theme.isDark ? 'rgba(251, 191, 36, 0.1)' : 'rgba(217, 119, 6, 0.08)',
            lineWidth: 1.7,
          });
          for (const t of tri.inTouchPoints) {
            helpers.drawPoint(t.x, t.y, '#d97706', 3);
          }
          helpers.drawPoint(tri.incenter.x, tri.incenter.y, '#d97706', 5.2);
          helpers.drawLabel('I (内心)', tri.incenter.x, tri.incenter.y, '#d97706', {
            offsetX: -10,
            offsetY: 14,
            align: 'right',
            font: MATH_CANVAS_FONT(11, 'bold'),
          });
        }

        // Euler line O - G - H
        if (showEulerLine && tri.eulerLine) {
          drawWorldInfiniteLine(helpers, vp, width, height, tri.eulerLine, '#f59e0b', 2.2, [8, 4]);
          helpers.drawSegment(
            tri.circumcenter.x,
            tri.circumcenter.y,
            tri.orthocenter.x,
            tri.orthocenter.y,
            '#f59e0b',
            3.0,
          );
        }
      }

      // Draggable vertices A, B, C
      drawDraggableHandle(ctx, helpers, vA, theme.primary, 'A', {
        active: hoverId === 'A',
        offsetX: -10,
        offsetY: -14,
      });
      drawDraggableHandle(ctx, helpers, vB, theme.primary, 'B', {
        active: hoverId === 'B',
        offsetX: -14,
        offsetY: 16,
      });
      drawDraggableHandle(ctx, helpers, vC, theme.primary, 'C', {
        active: hoverId === 'C',
        offsetX: 12,
        offsetY: 16,
      });
    },
    [vA, vB, vC, tri, showCircum, showCentroid, showOrtho, showIncenter, showNinePoint, showEulerLine, hoverId],
  );

  const kindLabel =
    tri.kind === 'degenerate'
      ? '三点共线（退化）'
      : tri.kind === 'equilateral'
        ? '等边三角形（四心重合）'
        : tri.kind === 'right'
          ? '直角三角形'
          : tri.kind === 'obtuse'
            ? '钝角三角形'
            : '锐角三角形';

  return (
    <LabLayout
      canvas={
        <div className="relative h-full w-full">
          <Canvas2D
            initialViewport={DEFAULT_VP}
            isDark={isDark}
            onDraw={onDraw}
            onCustomPointerDown={handlePointerDown}
            onCustomPointerMove={handlePointerMove}
            onCustomPointerUp={handlePointerUp}
            onPointerHover={handlePointerHover}
            canvasCursor={dragIdRef.current ? 'grabbing' : hoverId ? 'grab' : undefined}
            testId="triangle-centers-canvas"
          />
          <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] backdrop-blur-sm">
            直接拖动顶点 A、B、C · 当前：{kindLabel}
          </div>
        </div>
      }
      controls={
        <>
          <div className="grid grid-cols-4 gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]"
              >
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
              { label: '九点圆 N（共九特征点）', color: '#7c3aed', checked: showNinePoint, set: setShowNinePoint },
              { label: '欧拉线 (O–G–H)', color: '#f59e0b', checked: showEulerLine, set: setShowEulerLine },
            ].map((item) => (
              <label key={item.label} className="flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={(e) => item.set(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                <span>{item.label}</span>
              </label>
            ))}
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
              <div className="flex justify-between">
                <span>∠A</span>
                <MathFormula latex={formatDegAndRadLatex(tri.angleA, { degDecimals: 1 })} className="text-[11px]" />
              </div>
              <div className="flex justify-between">
                <span>∠B</span>
                <MathFormula latex={formatDegAndRadLatex(tri.angleB, { degDecimals: 1 })} className="text-[11px]" />
              </div>
              <div className="flex justify-between">
                <span>∠C</span>
                <MathFormula latex={formatDegAndRadLatex(tri.angleC, { degDecimals: 1 })} className="text-[11px]" />
              </div>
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
              <MathFormula
                latex={`|GH| = ${tri.distGH.toFixed(3)},\\quad 2|GO| = ${(2 * tri.distGO).toFixed(3)}`}
                displayMode
              />
              <div className="mt-0.5 text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                误差 |GH − 2GO| = {tri.eulerResidual.toExponential(2)}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <div className="mb-1 text-[10px] font-medium text-[var(--text-muted)]">正弦定理与外接圆直径</div>
              <MathFormula
                latex={`\\frac{a}{\\sin A} = \\frac{b}{\\sin B} = \\frac{c}{\\sin C} = 2R = ${tri.sineLaw.twoR.toFixed(3)}`}
                displayMode
              />
              <div className="mt-0.5 text-center font-mono text-[10px] text-[var(--text-muted)]">
                最大偏差 {tri.sineLaw.maxDiff.toExponential(2)} · 内切圆 r = {tri.inradius.toFixed(3)} · 九点圆 R<sub>9</sub> = {tri.ninePointRadius.toFixed(3)}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <div className="mb-1 text-[10px] font-medium text-[var(--text-muted)]">余弦定理验证（∠A = {radToDeg(tri.angleA).toFixed(1)}°）</div>
              <MathFormula
                latex={`a^2 = b^2 + c^2 - 2bc\\cos A = ${(tri.a * tri.a).toFixed(3)}`}
                displayMode
              />
            </div>
          </div>
        )
      }
      intuition={
        <>
          <p>
            拖过直角边界切换到<strong>钝角三角形</strong>时，外心 <MathFormula latex="O" /> 与垂心 <MathFormula latex="H" /> 会一起移到三角形外部，但重心 <MathFormula latex="G" /> 始终落在内部且严格满足 <MathFormula latex="\overrightarrow{OH} = 3\overrightarrow{OG}" />。
          </p>
          <p>
            <strong>九点圆</strong>圆心 <MathFormula latex="N" /> 恰好位于 <MathFormula latex="OH" /> 中点，半径为外接圆的一半，同时穿过三边中点、三高线垂足与三条垂心连线中点。
          </p>
        </>
      }
    />
  );
}
