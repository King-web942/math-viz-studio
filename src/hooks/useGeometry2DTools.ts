import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import { MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import {
  drawWorldAngleArc,
  drawWorldInfiniteLine,
  drawWorldPolygon,
  drawWorldRightAngle,
} from '../engines/canvas2d/geometryDraw';
import {
  computeMeasureOutput,
  EMPTY_GEOMETRY_2D_STATE,
  evaluateConstraint,
  findSmartSnapTarget,
  nextPointLabel,
  projectOntoConstraint,
  resolveLineEquation,
  resolvePointPosition,
  serializeConstraintForStorage,
  type ConstraintSpec,
  type GeoLineEntity,
  type GeoMeasureEntity,
  type Geometry2DState,
  type GeoPointEntity,
  type SmartSnapResult,
  type SnapAnchor,
} from '../engines/canvas2d/geometry2d';
import type { Viewport2D } from '../engines/canvas2d/coordinate';
import { worldToScreen } from '../engines/canvas2d/coordinate';
import { parseMathScalarExpression } from '../math/exactSymbolic';
import { projectPointOntoLine } from '../math/planeGeometry';

export type GeoToolMode =
  | 'select'
  | 'point'
  | 'constrained'
  | 'segment'
  | 'line'
  | 'perp'
  | 'tangent'
  | 'measure_len'
  | 'measure_slope'
  | 'measure_mid'
  | 'measure_angle'
  | 'measure_dist'
  | 'measure_area';

export interface UseGeometry2DOptions {
  anchors: ReadonlyArray<SnapAnchor>;
  curves: ReadonlyArray<ConstraintSpec>;
  /** Host-lab labels that newly created points should skip (e.g. P, F₁, F₂, A, B, C, O). */
  reservedLabels?: ReadonlyArray<string>;
  /** Automatically cleared when this key changes (e.g. tab/submode change). */
  resetKey?: string;
}

let seqCounter = 1;
const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${seqCounter++}`;

export function getToolStepHint(mode: GeoToolMode, pickedCount: number): string | null {
  switch (mode) {
    case 'select':
      return null;
    case 'point':
      return '智能磁吸：靠近点/曲线自动锁定（≤14px），按住 Alt 取消吸附，按 Esc 返回浏览';
    case 'constrained':
      return '点击当前曲线附近添加曲线约束动点（可沿曲线拖动或动画，按 Esc 取消）';
    case 'segment':
      return `请依次点击 2 点连线段：已选 ${pickedCount}/2，按 Esc 取消`;
    case 'line':
      return `请依次点击 2 点作直线：已选 ${pickedCount}/2，按 Esc 取消`;
    case 'perp':
      return pickedCount === 0
        ? '请先点击目标点，再点击参考线段/直线作垂线（已选 0/2，按 Esc 取消）'
        : '已选目标点，请点击一条自建线段或直线作垂线（按 Esc 取消）';
    case 'tangent':
      return '点击一个曲线约束点（或曲线附近）一键作出切线与法线（按 Esc 取消）';
    case 'measure_len':
      return `请依次点击 2 点测长度 |AB|：已选 ${pickedCount}/2，按 Esc 取消`;
    case 'measure_slope':
      return `请依次点击 2 点测斜率 k：已选 ${pickedCount}/2，按 Esc 取消`;
    case 'measure_mid':
      return `请依次点击 2 点标中点：已选 ${pickedCount}/2，按 Esc 取消`;
    case 'measure_angle':
      return `请依次点击 3 点测夹角（第 2 点为顶点）：已选 ${pickedCount}/3，按 Esc 取消`;
    case 'measure_dist':
      return pickedCount === 0
        ? '请先点击目标点，再点击自建线段/直线测距离（按 Esc 取消）'
        : '已选目标点，请点击目标线段/直线计算点线距（按 Esc 取消）';
    case 'measure_area':
      return `请依次点击 3 点测三角形面积：已选 ${pickedCount}/3，按 Esc 取消`;
  }
}

export function useGeometry2DTools({ anchors, curves, reservedLabels = [], resetKey }: UseGeometry2DOptions) {
  const [tool, setTool] = useState<GeoToolMode>('select');
  const [state, setState] = useState<Geometry2DState>(EMPTY_GEOMETRY_2D_STATE);
  const [history, setHistory] = useState<Geometry2DState[]>([]);
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [hoverSnap, setHoverSnap] = useState<SmartSnapResult | null>(null);
  const [animatingConstrained, setAnimatingConstrained] = useState(false);

  const draggingPtIdRef = useRef<string | null>(null);
  const prevResetKeyRef = useRef<string | undefined>(resetKey);
  const justImportedRef = useRef<boolean>(false);

  // Clear temporary constructions automatically when submode / tab changes
  // (skipped once when importState runs together with a cross-tab/cross-lab bookmark restore)
  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      if (!justImportedRef.current) {
        setState(EMPTY_GEOMETRY_2D_STATE);
        setHistory([]);
        setPendingIds([]);
        setSelectedPointId(null);
        setTool('select');
        setAnimatingConstrained(false);
      }
    }
  }, [resetKey]);

  useEffect(() => {
    if (justImportedRef.current) {
      justImportedRef.current = false;
    }
  });

  // Esc cancels multi-step tool cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && tool !== 'select') {
        setPendingIds([]);
        setTool('select');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tool]);

  // Smooth animation for constrained points
  useEffect(() => {
    if (!animatingConstrained) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setState((prev) => ({
        ...prev,
        points: prev.points.map((p) => {
          if (p.kind !== 'constrained') return p;
          const liveCurve =
            (p.curveId ? curves.find((c) => c.id === p.curveId) : undefined) ??
            p.constraint ??
            curves[0];
          if (!liveCurve) return p;
          const base = p.param ?? 0;
          let nextParam = base;
          if (
            liveCurve.kind === 'circle' ||
            liveCurve.kind === 'ellipse' ||
            liveCurve.kind === 'polar_conic'
          ) {
            nextParam = (base + dt * 0.85) % (Math.PI * 2);
          } else if (liveCurve.kind === 'polar_custom' || liveCurve.kind === 'parametric_custom') {
            const span = Math.max(0.2, liveCurve.tMax - liveCurve.tMin);
            nextParam = liveCurve.tMin + (((base - liveCurve.tMin) + dt * span * 0.14) % span);
          } else if (liveCurve.kind === 'function_explicit') {
            const mid = 0.5 * (liveCurve.xMin + liveCurve.xMax);
            const half = Math.max(0.5, 0.4 * (liveCurve.xMax - liveCurve.xMin));
            nextParam = mid + Math.sin(now * 0.0009) * half;
          } else if (liveCurve.kind === 'segment') {
            nextParam = (base + dt * 0.45) % 1;
          } else if (liveCurve.kind === 'parabola') {
            nextParam = Math.sin(now * 0.001) * 3.2;
          } else if (liveCurve.kind === 'hyperbola') {
            const isLeft = base >= 5;
            const u = Math.sin(now * 0.001) * 1.4;
            nextParam = isLeft ? u + 10 : u;
          } else {
            nextParam = Math.sin(now * 0.001) * 3.0;
          }
          const pos = evaluateConstraint(liveCurve, nextParam);
          if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return p;
          return { ...p, param: nextParam, pos };
        }),
      }));
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [animatingConstrained]);

  const pushHistory = useCallback((snapshot: Geometry2DState) => {
    setHistory((prev) => [...prev.slice(-24), snapshot]);
  }, []);

  const changeTool = useCallback((next: GeoToolMode) => {
    setPendingIds([]);
    setTool(next);
  }, []);

  const undo = useCallback(() => {
    setPendingIds([]);
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setState(last);
      return prev.slice(0, -1);
    });
  }, []);

  const clearAll = useCallback(() => {
    setPendingIds([]);
    setAnimatingConstrained(false);
    setState((prev) => {
      if (prev.points.length === 0 && prev.lines.length === 0 && prev.measures.length === 0) return prev;
      pushHistory(prev);
      return EMPTY_GEOMETRY_2D_STATE;
    });
  }, [pushHistory]);

  const removeMeasure = useCallback(
    (id: string) => {
      setState((prev) => {
        pushHistory(prev);
        return { ...prev, measures: prev.measures.filter((m) => m.id !== id) };
      });
    },
    [pushHistory],
  );

  const removeLine = useCallback(
    (id: string) => {
      setState((prev) => {
        pushHistory(prev);
        return {
          ...prev,
          lines: prev.lines.filter((l) => l.id !== id && l.refLineId !== id),
          measures: prev.measures.filter((m) => m.lineId !== id),
        };
      });
    },
    [pushHistory],
  );

  const exportState = useCallback((): Geometry2DState => {
    const cleanPoints = state.points.map((p) => ({
      ...p,
      pos: resolvePointPosition(p, anchors, curves),
      constraint: serializeConstraintForStorage(p.constraint),
    }));
    return JSON.parse(
      JSON.stringify({
        points: cleanPoints,
        lines: state.lines,
        measures: state.measures,
      }),
    ) as Geometry2DState;
  }, [state, anchors, curves]);

  const importState = useCallback((incoming: unknown) => {
    if (!incoming || typeof incoming !== 'object') return;
    const obj = incoming as Partial<Geometry2DState>;
    justImportedRef.current = true;
    setState({
      points: Array.isArray(obj.points) ? obj.points : [],
      lines: Array.isArray(obj.lines) ? obj.lines : [],
      measures: Array.isArray(obj.measures) ? obj.measures : [],
    });
    setPendingIds([]);
    setSelectedPointId(null);
    setHistory([]);
  }, []);

  const unlockSelectedPoint = useCallback(() => {
    if (!selectedPointId) return;
    const target = state.points.find((p) => p.id === selectedPointId);
    if (!target || (target.kind !== 'constrained' && !target.snapAnchorId)) return;
    const livePos = resolvePointPosition(target, anchors, curves);
    pushHistory(state);
    setState((prev) => ({
      ...prev,
      points: prev.points.map((p) =>
        p.id === selectedPointId
          ? {
              id: p.id,
              label: p.label,
              kind: 'free',
              pos: { x: Number(livePos.x.toFixed(6)), y: Number(livePos.y.toFixed(6)) },
            }
          : p,
      ),
    }));
  }, [selectedPointId, state, anchors, curves, pushHistory]);

  const removeSelectedPoint = useCallback(() => {
    if (!selectedPointId) return;
    const id = selectedPointId;
    setState((prev) => {
      if (!prev.points.some((p) => p.id === id)) return prev;
      pushHistory(prev);
      const removedLineIds = new Set(
        prev.lines.filter((l) => l.p1Id === id || l.p2Id === id).map((l) => l.id),
      );
      return {
        points: prev.points.filter((p) => p.id !== id),
        lines: prev.lines.filter(
          (l) => l.p1Id !== id && l.p2Id !== id && !(l.refLineId && removedLineIds.has(l.refLineId)),
        ),
        measures: prev.measures.filter(
          (m) => !m.pointIds.includes(id) && !(m.lineId && removedLineIds.has(m.lineId)),
        ),
      };
    });
    setPendingIds((prev) => prev.filter((pid) => pid !== id));
    setSelectedPointId(null);
  }, [selectedPointId, pushHistory]);

  const addPointByCoords = useCallback(
    (
      xExpr: string,
      yExpr: string,
      viewportBounds?: { xMin: number; xMax: number; yMin: number; yMax: number },
    ): { ok: boolean; message: string } => {
      const x = parseMathScalarExpression(xExpr);
      const y = parseMathScalarExpression(yExpr);
      if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) {
        return { ok: false, message: '无法解析坐标，支持整数、分数、√3、π/2、|-√3| 等' };
      }

      const outOfView =
        viewportBounds &&
        (x < viewportBounds.xMin ||
          x > viewportBounds.xMax ||
          y < viewportBounds.yMin ||
          y > viewportBounds.yMax);
      const viewSuffix = outOfView ? '（点在当前视图外，可缩放画布查看）' : '';

      // 1. Check high-priority special anchors (dist < 1e-3)
      let bestAnchor: SnapAnchor | null = null;
      let bestAnchorDist = 1e-3;
      for (const a of anchors) {
        const d = Math.hypot(x - a.pt.x, y - a.pt.y);
        if (d < bestAnchorDist) {
          bestAnchorDist = d;
          bestAnchor = a;
        }
      }
      if (bestAnchor) {
        const existing = state.points.find((p) => p.snapAnchorId === bestAnchor.id);
        if (existing) {
          setSelectedPointId(existing.id);
          return {
            ok: true,
            message: `该位置已有锁定点 ${existing.label}（锚点 ${bestAnchor.label}）${viewSuffix}`,
          };
        }
        const label = nextPointLabel(state.points, reservedLabels);
        const nextPt: GeoPointEntity = {
          id: uid('gp'),
          label,
          kind: 'free',
          pos: { ...bestAnchor.pt },
          snapAnchorId: bestAnchor.id,
        };
        pushHistory(state);
        setState((prev) => ({ ...prev, points: [...prev.points, nextPt] }));
        setSelectedPointId(nextPt.id);
        return {
          ok: true,
          message: `已添加 ${label} 并锁定至特殊点 ${bestAnchor.label}${viewSuffix}`,
        };
      }

      // 2. Check curves (dist < 1e-2)
      let bestCurve: ConstraintSpec | null = null;
      let bestProj: ReturnType<typeof projectOntoConstraint> | null = null;
      for (const c of curves) {
        const proj = projectOntoConstraint({ x, y }, c);
        if (Number.isFinite(proj.distance) && proj.distance < 1e-2) {
          if (!bestProj || proj.distance < bestProj.distance) {
            bestProj = proj;
            bestCurve = c;
          }
        }
      }
      if (bestCurve && bestProj) {
        const label = nextPointLabel(state.points, reservedLabels);
        const nextPt: GeoPointEntity = {
          id: uid('gc'),
          label,
          kind: 'constrained',
          pos: bestProj.pos,
          curveId: bestCurve.id,
          constraint: serializeConstraintForStorage(bestCurve) ?? bestCurve,
          param: bestProj.param,
        };
        pushHistory(state);
        setState((prev) => ({ ...prev, points: [...prev.points, nextPt] }));
        setSelectedPointId(nextPt.id);
        return {
          ok: true,
          message: `已添加曲线约束点 ${label}（可拖动或作切/法线）${viewSuffix}`,
        };
      }

      // 3. Otherwise free point keeping exact float precision for radical matching
      const label = nextPointLabel(state.points, reservedLabels);
      const nextPt: GeoPointEntity = {
        id: uid('gp'),
        label,
        kind: 'free',
        pos: { x: Number(x.toFixed(6)), y: Number(y.toFixed(6)) },
      };
      pushHistory(state);
      setState((prev) => ({ ...prev, points: [...prev.points, nextPt] }));
      setSelectedPointId(nextPt.id);
      return {
        ok: true,
        message: `已添加自由点 ${label}${viewSuffix}`,
      };
    },
    [anchors, curves, state, reservedLabels, pushHistory],
  );

  const hitTestUserPoint = (info: Canvas2DPointerContext): GeoPointEntity | null => {
    const toScr = (x: number, y: number) => worldToScreen(x, y, info.viewport, info.width, info.height);
    let best: GeoPointEntity | null = null;
    let bestD = 15;
    for (const p of state.points) {
      const pos = resolvePointPosition(p, anchors, curves);
      const s = toScr(pos.x, pos.y);
      const d = Math.hypot(info.screen.x - s.x, info.screen.y - s.y);
      if (d <= bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  };

  const hitTestUserLine = (info: Canvas2DPointerContext): GeoLineEntity | null => {
    const toScr = (x: number, y: number) => worldToScreen(x, y, info.viewport, info.width, info.height);
    const dummyCtx = { save() {}, restore() {} } as unknown as CanvasRenderingContext2D;
    void dummyCtx;
    let best: GeoLineEntity | null = null;
    let bestD = 12;
    for (const l of state.lines) {
      const eq = resolveLineEquation(l, state, anchors, curves);
      if (!eq) continue;
      const foot = projectPointOntoLine(info.world, eq.line);
      const sf = toScr(foot.x, foot.y);
      const d = Math.hypot(info.screen.x - sf.x, info.screen.y - sf.y);
      if (d <= bestD) {
        bestD = d;
        best = l;
      }
    }
    return best;
  };

  const createOrReusePointAt = (info: Canvas2DPointerContext, forceConstrained = false): GeoPointEntity | null => {
    const existing = hitTestUserPoint(info);
    if (existing) {
      setSelectedPointId(existing.id);
      return existing;
    }

    const toScr = (x: number, y: number) => worldToScreen(x, y, info.viewport, info.width, info.height);

    // Explicit "curve only" shortcut
    if (forceConstrained && curves.length > 0) {
      let bestSpec = curves[0];
      let bestProj = projectOntoConstraint(info.world, curves[0]);
      for (let i = 1; i < curves.length; i++) {
        const proj = projectOntoConstraint(info.world, curves[i]);
        if (proj.distance < bestProj.distance) {
          bestProj = proj;
          bestSpec = curves[i];
        }
      }
      if (!Number.isFinite(bestProj.distance)) return null;
      const nextPt: GeoPointEntity = {
        id: uid('gc'),
        label: nextPointLabel(state.points, reservedLabels),
        kind: 'constrained',
        pos: bestProj.pos,
        curveId: bestSpec.id,
        constraint: serializeConstraintForStorage(bestSpec) ?? bestSpec,
        param: bestProj.param,
      };
      pushHistory(state);
      setState((prev) => ({ ...prev, points: [...prev.points, nextPt] }));
      setSelectedPointId(nextPt.id);
      return nextPt;
    }

    // GeoGebra-style 3-tier smart magnetic snap (Alt temporarily disables snapping)
    const snap = findSmartSnapTarget(info.screen, info.world, anchors, curves, toScr, {
      snapRadiusPx: 14,
      altKey: info.altKey,
    });

    if (snap.kind === 'anchor') {
      const already = state.points.find((p) => p.snapAnchorId === snap.anchor.id);
      if (already) {
        setSelectedPointId(already.id);
        return already;
      }
      const nextPt: GeoPointEntity = {
        id: uid('gp'),
        label: nextPointLabel(state.points, reservedLabels),
        kind: 'free',
        pos: { ...snap.pos },
        snapAnchorId: snap.anchor.id,
      };
      pushHistory(state);
      setState((prev) => ({ ...prev, points: [...prev.points, nextPt] }));
      setSelectedPointId(nextPt.id);
      return nextPt;
    }

    if (snap.kind === 'curve') {
      const nextPt: GeoPointEntity = {
        id: uid('gc'),
        label: nextPointLabel(state.points, reservedLabels),
        kind: 'constrained',
        pos: snap.pos,
        curveId: snap.curveId,
        constraint: serializeConstraintForStorage(snap.curve) ?? snap.curve,
        param: snap.param,
      };
      pushHistory(state);
      setState((prev) => ({ ...prev, points: [...prev.points, nextPt] }));
      setSelectedPointId(nextPt.id);
      return nextPt;
    }

    const nextPt: GeoPointEntity = {
      id: uid('gp'),
      label: nextPointLabel(state.points, reservedLabels),
      kind: 'free',
      pos: { x: Number(info.world.x.toFixed(3)), y: Number(info.world.y.toFixed(3)) },
    };
    pushHistory(state);
    setState((prev) => ({ ...prev, points: [...prev.points, nextPt] }));
    setSelectedPointId(nextPt.id);
    return nextPt;
  };

  const handlePointerDown = useCallback(
    (info: Canvas2DPointerContext): boolean => {
      if (tool === 'select') {
        const hitPt = hitTestUserPoint(info);
        if (hitPt) {
          setSelectedPointId(hitPt.id);
          if (!hitPt.snapAnchorId) {
            draggingPtIdRef.current = hitPt.id;
          }
          return true;
        }
        setSelectedPointId(null);
        return false;
      }

      if (tool === 'point') {
        createOrReusePointAt(info, false);
        return true;
      }
      if (tool === 'constrained') {
        createOrReusePointAt(info, true);
        return true;
      }
      if (tool === 'tangent') {
        const ptEnt = createOrReusePointAt(info, true);
        if (!ptEnt) return true;
        pushHistory(state);
        setState((prev) => ({
          ...prev,
          lines: [
            ...prev.lines,
            { id: uid('gl'), kind: 'tangent', p1Id: ptEnt.id },
            { id: uid('gl'), kind: 'normal', p1Id: ptEnt.id },
          ],
        }));
        return true;
      }
      if (tool === 'perp' || tool === 'measure_dist') {
        if (pendingIds.length === 0) {
          const ptEnt = createOrReusePointAt(info, false);
          if (ptEnt) setPendingIds([ptEnt.id]);
          return true;
        }
        const lineEnt = hitTestUserLine(info);
        if (!lineEnt) return true;
        const p1Id = pendingIds[0];
        pushHistory(state);
        if (tool === 'perp') {
          setState((prev) => ({
            ...prev,
            lines: [...prev.lines, { id: uid('gl'), kind: 'perp', p1Id, refLineId: lineEnt.id }],
          }));
        } else {
          setState((prev) => ({
            ...prev,
            measures: [
              ...prev.measures,
              { id: uid('gm'), kind: 'dist_pt_line', pointIds: [p1Id], lineId: lineEnt.id },
            ],
          }));
        }
        setPendingIds([]);
        return true;
      }

      // Multi-point tools (2 or 3 points)
      const needed = tool === 'measure_angle' || tool === 'measure_area' ? 3 : 2;
      const ptEnt = createOrReusePointAt(info, false);
      if (!ptEnt) return true;
      const nextPicked = [...pendingIds, ptEnt.id];
      if (nextPicked.length < needed) {
        setPendingIds(nextPicked);
        return true;
      }
      pushHistory(state);
      if (tool === 'segment' || tool === 'line') {
        setState((prev) => ({
          ...prev,
          lines: [...prev.lines, { id: uid('gl'), kind: tool, p1Id: nextPicked[0], p2Id: nextPicked[1] }],
        }));
      } else {
        const mKind: GeoMeasureEntity['kind'] =
          tool === 'measure_len'
            ? 'length'
            : tool === 'measure_slope'
              ? 'slope'
              : tool === 'measure_mid'
                ? 'midpoint'
                : tool === 'measure_angle'
                  ? 'angle'
                  : 'area';
        setState((prev) => ({
          ...prev,
          measures: [...prev.measures, { id: uid('gm'), kind: mKind, pointIds: nextPicked }],
        }));
      }
      setPendingIds([]);
      return true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tool, state, pendingIds, anchors, curves],
  );

  const handlePointerMove = useCallback(
    (info: Canvas2DPointerContext) => {
      const id = draggingPtIdRef.current;
      if (!id) return;
      setState((prev) => ({
        ...prev,
        points: prev.points.map((p) => {
          if (p.id !== id) return p;
          if (p.kind === 'constrained') {
            const liveCurve =
              (p.curveId ? curves.find((c) => c.id === p.curveId) : undefined) ??
              p.constraint ??
              curves[0];
            if (liveCurve) {
              const proj = projectOntoConstraint(info.world, liveCurve);
              if (Number.isFinite(proj.distance)) {
                return { ...p, pos: proj.pos, param: proj.param };
              }
            }
          }
          return { ...p, pos: { x: Number(info.world.x.toFixed(3)), y: Number(info.world.y.toFixed(3)) } };
        }),
      }));
    },
    [curves],
  );

  const handlePointerUp = useCallback(() => {
    draggingPtIdRef.current = null;
  }, []);

  const handlePointerHover = useCallback(
    (info: Canvas2DPointerContext | null) => {
      if (!info || tool === 'select') {
        setHoverSnap(null);
        return;
      }
      const toScr = (x: number, y: number) => worldToScreen(x, y, info.viewport, info.width, info.height);
      const curveOnly = tool === 'constrained' || tool === 'tangent';
      setHoverSnap(
        findSmartSnapTarget(info.screen, info.world, anchors, curves, toScr, {
          snapRadiusPx: curveOnly ? 26 : 14,
          altKey: info.altKey,
          curveOnly,
        }),
      );
    },
    [tool, anchors, curves],
  );

  const measuresComputed = useMemo(
    () =>
      state.measures
        .map((m) => computeMeasureOutput(m, state, anchors, curves))
        .filter((m): m is NonNullable<typeof m> => Boolean(m)),
    [state, anchors, curves],
  );

  const drawOverlay = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      vp: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
    ) => {
      // Draw constructed lines
      for (const l of state.lines) {
        const eq = resolveLineEquation(l, state, anchors, curves);
        if (!eq) continue;
        if (l.kind === 'segment' && eq.p2) {
          helpers.drawSegment(eq.p1.x, eq.p1.y, eq.p2.x, eq.p2.y, '#0ea5e9', 2.2);
        } else if (l.kind === 'line') {
          drawWorldInfiniteLine(helpers, vp, width, height, eq.line, '#0ea5e9', 1.7, [6, 4]);
        } else if (l.kind === 'perp' && eq.p2) {
          helpers.drawSegment(eq.p1.x, eq.p1.y, eq.p2.x, eq.p2.y, '#f97316', 1.8, [4, 3]);
          drawWorldRightAngle(ctx, helpers, eq.p2, eq.p1, { x: eq.p2.x - eq.line.a, y: eq.p2.y - eq.line.b }, '#f97316', 8);
          helpers.drawPoint(eq.p2.x, eq.p2.y, '#f97316', 3.5);
        } else if (l.kind === 'tangent') {
          drawWorldInfiniteLine(helpers, vp, width, height, eq.line, '#e11d48', 1.9);
        } else if (l.kind === 'normal') {
          drawWorldInfiniteLine(helpers, vp, width, height, eq.line, '#059669', 1.6, [5, 4]);
        }
      }

      // Draw measurement overlays
      for (const m of measuresComputed) {
        if (m.kind === 'midpoint' && m.foot) {
          helpers.drawPoint(m.foot.x, m.foot.y, '#a855f7', 4.5);
          helpers.drawLabel('M', m.foot.x, m.foot.y, '#a855f7', { font: MATH_CANVAS_FONT(11, 'bold') });
        } else if (m.kind === 'dist_pt_line' && m.p1 && m.foot) {
          helpers.drawSegment(m.p1.x, m.p1.y, m.foot.x, m.foot.y, '#14b8a6', 1.8, [4, 3]);
          helpers.drawPoint(m.foot.x, m.foot.y, '#14b8a6', 3.5);
        } else if (m.kind === 'angle' && m.p1 && m.p2 && m.p3) {
          drawWorldAngleArc(ctx, helpers, m.p2, m.p1, m.p3, '#d97706', {
            radiusPx: 22,
            fill: 'rgba(217,119,6,0.16)',
          });
        } else if (m.kind === 'area' && m.p1 && m.p2 && m.p3) {
          drawWorldPolygon(ctx, helpers, [m.p1, m.p2, m.p3], {
            stroke: '#10b981',
            fill: 'rgba(16,185,129,0.12)',
            lineWidth: 1.5,
            dash: [4, 3],
          });
        }
      }

      // Draw user points
      for (const p of state.points) {
        const pos = resolvePointPosition(p, anchors, curves);
        const isPending = pendingIds.includes(p.id);
        const isSelected = p.id === selectedPointId;
        const color = p.kind === 'constrained' ? '#f59e0b' : p.snapAnchorId ? '#8b5cf6' : '#0ea5e9';
        if (isSelected) {
          const sp = helpers.toScreen(pos.x, pos.y);
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 10, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        helpers.drawPoint(pos.x, pos.y, color, isPending ? 7 : 5.5, helpers.theme.background, 2);
        helpers.drawLabel(p.label, pos.x, pos.y, color, {
          offsetX: 8,
          offsetY: -10,
          font: MATH_CANVAS_FONT(12, 'bold'),
        });
      }

      // Smart 3-tier magnetic snap ring preview + inline hint pill
      if (hoverSnap && (hoverSnap.kind === 'anchor' || hoverSnap.kind === 'curve')) {
        const s = helpers.toScreen(hoverSnap.pos.x, hoverSnap.pos.y);
        const snapColor = hoverSnap.kind === 'anchor' ? '#8b5cf6' : '#f59e0b';
        ctx.save();
        ctx.strokeStyle = snapColor;
        ctx.lineWidth = 2.2;
        ctx.setLineDash(hoverSnap.kind === 'anchor' ? [3, 2] : []);
        ctx.beginPath();
        ctx.arc(s.x, s.y, 11, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.fillStyle = snapColor;
        ctx.arc(s.x, s.y, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        if (hoverSnap.hint) {
          helpers.drawScreenLabel(
            hoverSnap.hint,
            Math.min(width - 130, Math.max(12, s.x + 14)),
            Math.max(24, s.y - 16),
            snapColor,
            { font: MATH_CANVAS_FONT(11, 'bold'), bg: true },
          );
        }
      }
    },
    [state, anchors, curves, measuresComputed, pendingIds, selectedPointId, hoverSnap],
  );

  const selectedPoint = useMemo(
    () => (selectedPointId ? state.points.find((p) => p.id === selectedPointId) ?? null : null),
    [selectedPointId, state.points],
  );

  const selectedPointPos = useMemo(
    () => (selectedPoint ? resolvePointPosition(selectedPoint, anchors, curves) : null),
    [selectedPoint, anchors, curves],
  );

  const hasConstrainedPoints = state.points.some((p) => p.kind === 'constrained');
  const hasAny = state.points.length > 0 || state.lines.length > 0 || state.measures.length > 0;
  const stepHint = hoverSnap?.hint ?? getToolStepHint(tool, pendingIds.length);

  return {
    tool,
    setTool: changeTool,
    state,
    selectedPoint,
    selectedPointPos,
    unlockSelectedPoint,
    removeSelectedPoint,
    addPointByCoords,
    measuresComputed,
    canUndo: history.length > 0,
    hasAny,
    hasConstrainedPoints,
    animatingConstrained,
    toggleAnimateConstrained: () => setAnimatingConstrained((p) => !p),
    stepHint,
    undo,
    clearAll,
    removeMeasure,
    removeLine,
    exportState,
    importState,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerHover,
    drawOverlay,
  };
}
