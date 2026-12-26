import { useCallback, useMemo, useState } from 'react';
import { Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { GeometryToolbar } from '../components/GeometryToolbar';
import { AutoParamSliders, FormulaInput, useAutoParams } from '../components/FormulaInput';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D, type Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, worldToScreen, type Viewport2D } from '../engines/canvas2d/coordinate';
import type { DrawHelpers } from '../engines/canvas2d/draw';
import type { ConstraintSpec, SnapAnchor } from '../engines/canvas2d/geometry2d';
import { useGeometry2DTools } from '../hooks/useGeometry2DTools';
import { formatRadianBoundLatex } from '../math/angleFormat';
import { parseExpression } from '../math/expression';
import {
  findExtremaInRange,
  findIntersectionsInRange,
  findZerosInRange,
  type FeaturePoint,
} from '../math/multiPlot';

type CurveMode = 'explicit' | 'parametric' | 'polar';

interface CurveSlot {
  id: number;
  mode: CurveMode;
  visible: boolean;
  color: string;
  expr1: string; // y=f(x), x(t), or r(theta)
  expr2: string; // y(t) for parametric
  tMin: number;
  tMax: number;
}

const SLOT_COLORS = ['#2563eb', '#e11d48', '#059669', '#d97706'] as const;

const INITIAL_SLOTS: CurveSlot[] = [
  {
    id: 1,
    mode: 'explicit',
    visible: true,
    color: SLOT_COLORS[0],
    expr1: 'a*sin(x)',
    expr2: 'sin(t)',
    tMin: 0,
    tMax: Math.PI * 2,
  },
  {
    id: 2,
    mode: 'explicit',
    visible: true,
    color: SLOT_COLORS[1],
    expr1: '0.25*x^2 - 1',
    expr2: 'cos(t)',
    tMin: 0,
    tMax: Math.PI * 2,
  },
  {
    id: 3,
    mode: 'polar',
    visible: false,
    color: SLOT_COLORS[2],
    expr1: '1.5 + cos(2*theta)',
    expr2: 'sin(2*t)',
    tMin: 0,
    tMax: Math.PI * 2,
  },
];

const DEFAULT_VP: Viewport2D = {
  centerX: 0,
  centerY: 0,
  scaleX: 70,
  scaleY: 70,
};

export default function MultiPlotBoardLab() {
  const { isDark } = useTheme();
  const [slots, setSlots] = useState<CurveSlot[]>(INITIAL_SLOTS);
  const [selectedId, setSelectedId] = useState<number>(1);
  const [showZeros, setShowZeros] = useState<boolean>(true);
  const [showExtrema, setShowExtrema] = useState<boolean>(true);
  const [showIntersections, setShowIntersections] = useState<boolean>(true);
  const anyFeatureEnabled = showZeros || showExtrema || showIntersections;
  const [viewport, setViewport] = useState<Viewport2D>(DEFAULT_VP);
  const [hoveredFeature, setHoveredFeature] = useState<{
    fp: FeaturePoint;
    x: number;
    y: number;
  } | null>(null);

  const compiledSlots = useMemo(
    () =>
      slots.map((slot) => {
        const vars =
          slot.mode === 'explicit'
            ? ['x']
            : slot.mode === 'parametric'
              ? ['t']
              : ['theta'];
        const p1 = parseExpression(slot.expr1, { variables: vars });
        const p2 =
          slot.mode === 'parametric'
            ? parseExpression(slot.expr2, { variables: vars })
            : null;
        return { slot, p1, p2 };
      }),
    [slots],
  );

  const allParsedOk = useMemo(
    () =>
      compiledSlots.every(
        (cs) => !cs.slot.visible || (cs.p1.ok && (!cs.p2 || cs.p2.ok)),
      ),
    [compiledSlots],
  );

  const mergedParams = useMemo(() => {
    const set = new Set<string>();
    for (const cs of compiledSlots) {
      if (cs.p1.ok) cs.p1.expr.params.forEach((p) => set.add(p));
      if (cs.p2 && cs.p2.ok) cs.p2.expr.params.forEach((p) => set.add(p));
    }
    return Array.from(set).sort();
  }, [compiledSlots]);

  const autoParams = useAutoParams(mergedParams, allParsedOk);
  const paramVals = autoParams.values;

  const activeSlot = slots.find((s) => s.id === selectedId) ?? slots[0];
  const activeCompiled =
    compiledSlots.find((c) => c.slot.id === activeSlot.id) ?? compiledSlots[0];

  const updateSlot = (id: number, patch: Partial<CurveSlot>) => {
    setSlots((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const addSlot = () => {
    if (slots.length >= 4) return;
    const nextId = Math.max(0, ...slots.map((s) => s.id)) + 1;
    setSlots((prev) => [
      ...prev,
      {
        id: nextId,
        mode: 'parametric',
        visible: true,
        color: SLOT_COLORS[(nextId - 1) % SLOT_COLORS.length],
        expr1: '2*cos(t)',
        expr2: '1.5*sin(2*t)',
        tMin: 0,
        tMax: Math.PI * 2,
      },
    ]);
    setSelectedId(nextId);
  };

  const removeSlot = (id: number) => {
    if (slots.length <= 1) return;
    setSlots((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (selectedId === id) setSelectedId(next[0].id);
      return next;
    });
  };

  const detectedFeatures = useMemo<FeaturePoint[]>(() => {
    if (!anyFeatureEnabled) return [];
    const xMin = viewport.centerX - 360 / viewport.scaleX;
    const xMax = viewport.centerX + 360 / viewport.scaleX;
    const out: FeaturePoint[] = [];

    const explicitList: Array<{
      slotNum: number;
      color: string;
      fn: (x: number) => number;
    }> = [];
    compiledSlots.forEach((cs, idx) => {
      if (!cs.slot.visible || cs.slot.mode !== 'explicit' || !cs.p1.ok) return;
      const slotNum = idx + 1;
      const color = cs.slot.color;
      const fn = (x: number) => (cs.p1.ok ? cs.p1.expr.evaluate({ ...paramVals, x }) : Number.NaN);
      explicitList.push({ slotNum, color, fn });
      if (showZeros) {
        for (const z of findZerosInRange(fn, xMin, xMax, 260)) {
          out.push({ ...z, curveIds: [slotNum], colors: [color] });
        }
      }
      if (showExtrema) {
        for (const ex of findExtremaInRange(fn, xMin, xMax, 260)) {
          out.push({ ...ex, curveIds: [slotNum], colors: [color] });
        }
      }
    });

    if (showIntersections) {
      for (let i = 0; i < explicitList.length; i++) {
        for (let j = i + 1; j < explicitList.length; j++) {
          const a = explicitList[i];
          const b = explicitList[j];
          for (const hit of findIntersectionsInRange(a.fn, b.fn, xMin, xMax, 260)) {
            out.push({
              ...hit,
              curveIds: [a.slotNum, b.slotNum],
              colors: [a.color, b.color],
            });
          }
        }
      }
    }

    // Always place intersections first, then zeros, then extrema
    const rank = (k: FeaturePoint['kind']) =>
      k === 'intersection' ? 0 : k === 'zero' ? 1 : 2;
    out.sort((a, b) => {
      const dr = rank(a.kind) - rank(b.kind);
      return dr !== 0 ? dr : a.x - b.x;
    });
    return out;
  }, [anyFeatureEnabled, showZeros, showExtrema, showIntersections, compiledSlots, paramVals, viewport.centerX, viewport.scaleX]);

  // Register visible curves & detected features for GeoGebra-style smart magnetic snapping
  const activeCurves: ConstraintSpec[] = useMemo(() => {
    const xMin = viewport.centerX - 640 / viewport.scaleX;
    const xMax = viewport.centerX + 640 / viewport.scaleX;
    const list: ConstraintSpec[] = [];
    compiledSlots.forEach((cs, idx) => {
      if (!cs.slot.visible || !cs.p1.ok) return;
      const id = `slot-${cs.slot.id}`;
      const label = `#${idx + 1}`;
      if (cs.slot.mode === 'explicit') {
        const expr1 = cs.p1.expr;
        list.push({
          kind: 'function_explicit',
          id,
          label,
          evalY: (x) => expr1.evaluate({ ...paramVals, x }),
          xMin,
          xMax,
        });
      } else if (cs.slot.mode === 'parametric' && cs.p2 && cs.p2.ok) {
        const expr1 = cs.p1.expr;
        const expr2 = cs.p2.expr;
        list.push({
          kind: 'parametric_custom',
          id,
          label,
          evalPt: (t) => ({
            x: expr1.evaluate({ ...paramVals, t }),
            y: expr2.evaluate({ ...paramVals, t }),
          }),
          tMin: cs.slot.tMin,
          tMax: cs.slot.tMax,
        });
      } else if (cs.slot.mode === 'polar') {
        const expr1 = cs.p1.expr;
        list.push({
          kind: 'polar_custom',
          id,
          label,
          evalR: (theta) => expr1.evaluate({ ...paramVals, theta }),
          tMin: cs.slot.tMin,
          tMax: cs.slot.tMax,
        });
      }
    });
    return list;
  }, [compiledSlots, paramVals, viewport.centerX, viewport.scaleX]);

  const snapAnchors: SnapAnchor[] = useMemo(() => {
    const out: SnapAnchor[] = [{ id: 'origin', label: 'O', pt: { x: 0, y: 0 } }];
    // Add y-intercepts (0, f(0)) for visible explicit curves
    compiledSlots.forEach((cs, idx) => {
      if (!cs.slot.visible || cs.slot.mode !== 'explicit' || !cs.p1.ok) return;
      const y0 = cs.p1.expr.evaluate({ ...paramVals, x: 0 });
      if (Number.isFinite(y0) && Math.abs(y0) < 1e4) {
        out.push({
          id: `yint-${cs.slot.id}`,
          label: `y截距#${idx + 1}`,
          pt: { x: 0, y: y0 },
        });
      }
    });
    detectedFeatures.forEach((fp, i) => {
      const kindLbl =
        fp.kind === 'intersection' ? '交点' : fp.kind === 'zero' ? '零点' : '极值';
      out.push({
        id: `feat-${fp.kind}-${i}`,
        label: kindLbl,
        pt: { x: fp.x, y: fp.y },
      });
    });
    return out;
  }, [compiledSlots, paramVals, detectedFeatures]);

  const geoTools = useGeometry2DTools({
    anchors: snapAnchors,
    curves: activeCurves,
    reservedLabels: ['O'],
  });

  useSceneBridge('multi-plot-board', {
    captureState: () => ({
      slots,
      selectedId,
      showZeros,
      showExtrema,
      showIntersections,
      viewport,
      autoParams: autoParams.configs,
      geometry2d: geoTools.exportState(),
    }),
    restoreState: (s) => {
      if (Array.isArray(s.slots) && s.slots.length > 0) setSlots(s.slots as CurveSlot[]);
      if (typeof s.selectedId === 'number') setSelectedId(s.selectedId);
      if (typeof s.showZeros === 'boolean') setShowZeros(s.showZeros);
      if (typeof s.showExtrema === 'boolean') setShowExtrema(s.showExtrema);
      if (typeof s.showIntersections === 'boolean') setShowIntersections(s.showIntersections);
      if (s.viewport && typeof s.viewport === 'object') setViewport(s.viewport as Viewport2D);
      if (s.autoParams) autoParams.importConfigs(s.autoParams);
      if (s.geometry2d) geoTools.importState(s.geometry2d);
    },
  });

  const handlePointerHover = useCallback(
    (info: Canvas2DPointerContext | null) => {
      geoTools.handlePointerHover(info);
      if (!info || geoTools.tool !== 'select' || !anyFeatureEnabled || detectedFeatures.length === 0) {
        setHoveredFeature((prev) => (prev === null ? prev : null));
        return;
      }
      let best: { fp: FeaturePoint; x: number; y: number; dist: number } | null = null;
      for (const fp of detectedFeatures) {
        const pt = worldToScreen(fp.x, fp.y, info.viewport, info.width, info.height);
        const dist = Math.hypot(pt.x - info.screen.x, pt.y - info.screen.y);
        if (dist <= 14 && (!best || dist < best.dist)) {
          best = { fp, x: pt.x, y: pt.y, dist };
        }
      }
      setHoveredFeature((prev) => {
        if (!best) return prev === null ? prev : null;
        if (
          prev &&
          Math.abs(prev.fp.x - best.fp.x) < 1e-6 &&
          Math.abs(prev.fp.y - best.fp.y) < 1e-6 &&
          prev.fp.kind === best.fp.kind
        ) {
          return prev;
        }
        return { fp: best.fp, x: best.x, y: best.y };
      });
    },
    [anyFeatureEnabled, detectedFeatures, geoTools],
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
      const bounds = getWorldBounds(vp, width, height);

      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      for (const cs of compiledSlots) {
        if (!cs.slot.visible || !cs.p1.ok) continue;
        if (cs.slot.mode === 'explicit') {
          helpers.drawFunction(
            (x) => (cs.p1.ok ? cs.p1.expr.evaluate({ ...paramVals, x }) : Number.NaN),
            cs.slot.color,
            2.6,
          );
        } else if (cs.slot.mode === 'parametric' && cs.p2 && cs.p2.ok) {
          const pts: Array<{ x: number; y: number }> = [];
          const samples = 420;
          const tSpan = cs.slot.tMax - cs.slot.tMin;
          for (let i = 0; i <= samples; i++) {
            const t = cs.slot.tMin + (i / samples) * tSpan;
            const px = cs.p1.expr.evaluate({ ...paramVals, t });
            const py = cs.p2.expr.evaluate({ ...paramVals, t });
            if (Number.isFinite(px) && Number.isFinite(py) && Math.abs(px) < 100 && Math.abs(py) < 100) {
              pts.push({ x: px, y: py });
            } else if (pts.length >= 2) {
              helpers.drawPolyline(pts, cs.slot.color, 2.5);
              pts.length = 0;
            }
          }
          if (pts.length >= 2) helpers.drawPolyline(pts, cs.slot.color, 2.5);
        } else if (cs.slot.mode === 'polar') {
          const pts: Array<{ x: number; y: number }> = [];
          const samples = 460;
          const tSpan = cs.slot.tMax - cs.slot.tMin;
          for (let i = 0; i <= samples; i++) {
            const theta = cs.slot.tMin + (i / samples) * tSpan;
            const r = cs.p1.expr.evaluate({ ...paramVals, theta });
            if (Number.isFinite(r) && Math.abs(r) < 100) {
              pts.push({ x: r * Math.cos(theta), y: r * Math.sin(theta) });
            } else if (pts.length >= 2) {
              helpers.drawPolyline(pts, cs.slot.color, 2.5);
              pts.length = 0;
            }
          }
          if (pts.length >= 2) helpers.drawPolyline(pts, cs.slot.color, 2.5);
        }
      }

      // Draw auto-detected feature points (zeros, extrema, intersections)
      for (const fp of detectedFeatures) {
        if (fp.x < bounds.xMin || fp.x > bounds.xMax || fp.y < bounds.yMin || fp.y > bounds.yMax) {
          continue;
        }
        const color =
          fp.kind === 'intersection'
            ? theme.accentViolet
            : fp.kind === 'zero'
              ? theme.accentEmerald
              : theme.accentAmber;
        const isHovered =
          hoveredFeature &&
          Math.abs(hoveredFeature.fp.x - fp.x) < 1e-6 &&
          Math.abs(hoveredFeature.fp.y - fp.y) < 1e-6 &&
          hoveredFeature.fp.kind === fp.kind;
        helpers.drawPoint(fp.x, fp.y, color, isHovered ? 7 : 4.5);
      }

      helpers.drawScreenLabel(
        '同屏支持显式 / 参数 / 极坐标混合绘图 · 绿色=零点 琥珀=极值 紫=交点（悬停圆点查看坐标）',
        14,
        20,
        theme.tickText,
        { font: '600 11px system-ui, sans-serif', bg: false },
      );

      geoTools.drawOverlay(ctx, vp, helpers, width, height);
    },
    [compiledSlots, paramVals, detectedFeatures, hoveredFeature, geoTools],
  );

  const activeVars =
    activeSlot.mode === 'explicit'
      ? ['x']
      : activeSlot.mode === 'parametric'
        ? ['t']
        : ['theta'];

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="relative min-h-[340px] flex-1">
            <Canvas2D
              initialViewport={DEFAULT_VP}
              viewport={viewport}
              onViewportChange={setViewport}
              onReset={() => setViewport(DEFAULT_VP)}
              isDark={isDark}
              showPiToggle
              onDraw={onDraw}
              onCustomPointerDown={geoTools.handlePointerDown}
              onCustomPointerMove={geoTools.handlePointerMove}
              onCustomPointerUp={geoTools.handlePointerUp}
              onPointerHover={handlePointerHover}
              canvasCursor={geoTools.tool !== 'select' ? 'crosshair' : undefined}
              testId="multi-plot-canvas"
            />
            {hoveredFeature && (
              <div
                className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 px-2.5 py-1.5 text-[11px] shadow-md backdrop-blur"
                style={{
                  left: Math.max(76, hoveredFeature.x),
                  top: Math.max(44, hoveredFeature.y - 12),
                }}
              >
                <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                  {(hoveredFeature.fp.colors ?? []).map((c, idx) => (
                    <span
                      key={idx}
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  <span>
                    {hoveredFeature.fp.kind === 'intersection'
                      ? '交点'
                      : hoveredFeature.fp.kind === 'zero'
                        ? '零点'
                        : hoveredFeature.fp.kind === 'max'
                          ? '极大值'
                          : '极小值'}
                  </span>
                  {hoveredFeature.fp.curveIds && (
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      {hoveredFeature.fp.curveIds.map((id) => `#${id}`).join('∩')}
                    </span>
                  )}
                </div>
                <div className="font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
                  ({hoveredFeature.fp.x.toFixed(3)}, {hoveredFeature.fp.y.toFixed(3)})
                </div>
              </div>
            )}
          </div>
          <GeometryToolbar controller={geoTools} allowCurveTools />
        </div>
      }
      controls={
        <>
          <div className="space-y-1.5">
            {slots.map((slot, idx) => (
              <div
                key={slot.id}
                onClick={() => setSelectedId(slot.id)}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                  slot.id === selectedId
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: slot.color }}
                  />
                  <span className="shrink-0 font-mono text-[11px] font-semibold">
                    #{idx + 1}{' '}
                    {slot.mode === 'explicit' ? 'y=' : slot.mode === 'polar' ? 'r=' : '(x,y)'}
                  </span>
                  <span className="truncate font-mono text-[11px] text-[var(--text-secondary)]">
                    {slot.mode === 'parametric' ? `${slot.expr1}, ${slot.expr2}` : slot.expr1}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={slot.visible ? '隐藏曲线' : '显示曲线'}
                    onClick={(e) => {
                      e.stopPropagation();
                      updateSlot(slot.id, { visible: !slot.visible });
                    }}
                    className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    {slot.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  </button>
                  {slots.length > 1 && (
                    <button
                      type="button"
                      aria-label="删除曲线"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeSlot(slot.id);
                      }}
                      className="rounded p-1 text-[var(--text-muted)] hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}

            {slots.length < 4 && (
              <button
                type="button"
                onClick={addSlot}
                className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--border-strong)] py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                新增曲线（最多 4 条）
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'explicit', label: '显式 y=f(x)' },
                { id: 'parametric', label: '参数 (x,y)' },
                { id: 'polar', label: '极坐标 r(θ)' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => updateSlot(activeSlot.id, { mode: m.id })}
                className={`rounded-lg border px-1.5 py-1 text-[11px] font-medium transition ${
                  activeSlot.mode === m.id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <FormulaInput
            id={`plot-expr1-${activeSlot.id}`}
            label={
              activeSlot.mode === 'explicit'
                ? 'y = f(x)'
                : activeSlot.mode === 'parametric'
                  ? 'x(t)'
                  : 'r(θ)'
            }
            value={activeSlot.expr1}
            onChange={(val) => updateSlot(activeSlot.id, { expr1: val })}
            latexPreview={activeCompiled.p1.ok ? activeCompiled.p1.expr.latex : null}
            error={activeCompiled.p1.ok ? null : activeCompiled.p1.error}
            activeVariables={activeVars}
          />

          {activeSlot.mode === 'parametric' && (
            <FormulaInput
              id={`plot-expr2-${activeSlot.id}`}
              label="y(t)"
              value={activeSlot.expr2}
              onChange={(val) => updateSlot(activeSlot.id, { expr2: val })}
              latexPreview={
                activeCompiled.p2 && activeCompiled.p2.ok ? activeCompiled.p2.expr.latex : null
              }
              error={
                activeCompiled.p2 && !activeCompiled.p2.ok ? activeCompiled.p2.error : null
              }
              activeVariables={['t']}
            />
          )}

          {activeSlot.mode !== 'explicit' && (
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-1 text-[var(--text-muted)]">
                <div className="flex items-center justify-between gap-1">
                  <span>{activeSlot.mode === 'polar' ? 'θ 下限' : 't 下限'}</span>
                  {activeSlot.mode === 'polar' && (
                    <MathFormula latex={formatRadianBoundLatex(activeSlot.tMin)} className="text-[11px]" />
                  )}
                </div>
                <input
                  type="number"
                  step="0.5"
                  value={activeSlot.tMin}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v)) updateSlot(activeSlot.id, { tMin: v });
                  }}
                  className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-xs text-[var(--text-primary)]"
                />
              </label>
              <label className="space-y-1 text-[var(--text-muted)]">
                <div className="flex items-center justify-between gap-1">
                  <span>{activeSlot.mode === 'polar' ? 'θ 上限' : 't 上限'}</span>
                  {activeSlot.mode === 'polar' && (
                    <MathFormula latex={formatRadianBoundLatex(activeSlot.tMax)} className="text-[11px]" />
                  )}
                </div>
                <input
                  type="number"
                  step="0.5"
                  value={activeSlot.tMax}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v)) updateSlot(activeSlot.id, { tMax: v });
                  }}
                  className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-xs text-[var(--text-primary)]"
                />
              </label>
            </div>
          )}

          <AutoParamSliders controller={autoParams} />

          <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
            <div className="text-[10px] font-medium text-[var(--text-muted)]">关键点标注开关</div>
            <div className="grid grid-cols-3 gap-1.5 text-xs">
              <label className="flex cursor-pointer items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1.5 text-[11px] font-medium transition hover:bg-[var(--bg-hover)]">
                <input
                  type="checkbox"
                  checked={showZeros}
                  onChange={(e) => setShowZeros(e.target.checked)}
                  className="h-3.5 w-3.5 accent-emerald-600"
                />
                <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                <span>零点</span>
              </label>
              <label className="flex cursor-pointer items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1.5 text-[11px] font-medium transition hover:bg-[var(--bg-hover)]">
                <input
                  type="checkbox"
                  checked={showExtrema}
                  onChange={(e) => setShowExtrema(e.target.checked)}
                  className="h-3.5 w-3.5 accent-amber-600"
                />
                <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                <span>极值点</span>
              </label>
              <label className="flex cursor-pointer items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1.5 text-[11px] font-medium transition hover:bg-[var(--bg-hover)]">
                <input
                  type="checkbox"
                  checked={showIntersections}
                  onChange={(e) => setShowIntersections(e.target.checked)}
                  className="h-3.5 w-3.5 accent-violet-600"
                />
                <span className="h-2 w-2 shrink-0 rounded-full bg-violet-500" />
                <span>交点</span>
              </label>
            </div>
          </div>
        </>
      }
      formulas={
        <div className="space-y-2">
          {compiledSlots.map((cs, idx) =>
            cs.slot.visible && cs.p1.ok ? (
              <div
                key={cs.slot.id}
                className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: cs.slot.color }}
                />
                <MathFormula
                  latex={
                    cs.slot.mode === 'explicit'
                      ? `y_${idx + 1} = ${cs.p1.expr.latex}`
                      : cs.slot.mode === 'polar'
                        ? `r_${idx + 1}(\\theta) = ${cs.p1.expr.latex}`
                        : `(${cs.p1.expr.latex},\\ ${cs.p2 && cs.p2.ok ? cs.p2.expr.latex : '?'})`
                  }
                />
              </div>
            ) : null,
          )}
          {!anyFeatureEnabled ? (
            <div className="rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-center text-[11px] text-[var(--text-muted)]">
              已关闭全部关键点标注
            </div>
          ) : detectedFeatures.length > 0 ? (
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2 text-[11px] text-[var(--text-secondary)]">
              {detectedFeatures.slice(0, 14).map((fp, i) => (
                <div
                  key={`${fp.kind}-${i}`}
                  className="flex items-center justify-between gap-2 rounded px-1 py-0.5 hover:bg-[var(--bg-hover)]"
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <span className="inline-flex items-center gap-0.5">
                      {(fp.colors ?? []).map((c, ci) => (
                        <span
                          key={ci}
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {fp.kind === 'intersection'
                        ? '交点'
                        : fp.kind === 'zero'
                          ? '零点'
                          : fp.kind === 'max'
                            ? '极大值'
                            : '极小值'}
                    </span>
                    {fp.curveIds && (
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        {fp.curveIds.map((id) => `#${id}`).join('∩')}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums">
                    ({fp.x.toFixed(2)}, {fp.y.toFixed(2)})
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-center text-[11px] text-[var(--text-muted)]">
              当前视口内暂无已开启类型的关键点
            </div>
          )}
        </div>
      }
      intuition={
        <p>
          所有可见曲线共享同一组自动识别参数滑块（如 <MathFormula latex="a, k" />），支持同时叠加显式函数、参数曲线与极坐标曲线，
          并利用符号扫描与二分法精化当前视口内的零点、极值点与交点。
        </p>
      }
    />
  );
}
