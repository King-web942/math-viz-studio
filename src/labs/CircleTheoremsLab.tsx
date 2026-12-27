import { useCallback, useMemo, useRef, useState } from 'react';
import { GeometryToolbar } from '../components/GeometryToolbar';
import { formatZeroSafeResidual } from '../utils/formatResidual';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D, type Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import type { Viewport2D } from '../engines/canvas2d/coordinate';
import { createDrawHelpers, MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import type { ConstraintSpec, SnapAnchor } from '../engines/canvas2d/geometry2d';
import {
  drawDraggableHandle,
  drawSegmentTicks,
  drawWorldAngleArc,
  drawWorldCircle,
  drawWorldInfiniteLine,
  drawWorldPolygon,
  drawWorldRightAngle,
  hitTestHandle,
} from '../engines/canvas2d/geometryDraw';
import { useGeometry2DTools } from '../hooks/useGeometry2DTools';
import {
  degToRad,
  formatDegAndRadLatex,
  formatDegBadgeLabel,
  radToDeg,
} from '../math/angleFormat';
import {
  circlePower,
  computeChordPerpendicular,
  computePtolemy,
  dist,
  interiorAngle,
  lineCircleIntersections,
  lineThroughPoints,
  pointOnCircle,
  pt,
  tangentsFromPointToCircle,
  type Circle2D,
  type Pt,
} from '../math/planeGeometry';

type CircleTab = 'inscribed' | 'chord_perp' | 'tangent' | 'power' | 'ptolemy';

const DEFAULT_VP: Viewport2D = { centerX: 0, centerY: 0, scaleX: 66, scaleY: 66 };
const CENTER: Pt = pt(0, 0);
const RADIUS = 2.4;
const CIRCLE: Circle2D = { center: CENTER, radius: RADIUS };

export default function CircleTheoremsLab() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<CircleTab>('inscribed');

  const [angA, setAngA] = useState<number>(Math.PI / 6);
  const [angB, setAngB] = useState<number>((5 * Math.PI) / 6);
  const [angP, setAngP] = useState<number>((5 * Math.PI) / 4);

  // Chord-perpendicular bisector (垂径定理)
  const [cpAngA, setCpAngA] = useState<number>(Math.PI / 6); // 30°
  const [cpAngB, setCpAngB] = useState<number>((5 * Math.PI) / 6); // 150°

  const [extP, setExtP] = useState<Pt>(pt(4.1, 0.9));
  const [chordAng, setChordAng] = useState<number>((2 * Math.PI) / 3);

  const [powerMode, setPowerMode] = useState<'chords' | 'secant' | 'tangent_secant'>('chords');
  const [powerM, setPowerM] = useState<Pt>(pt(0.6, 0.3));
  const [dir1, setDir1] = useState<number>(Math.PI / 6);
  const [dir2, setDir2] = useState<number>((2 * Math.PI) / 3);

  const [quadAngles, setQuadAngles] = useState<[number, number, number, number]>([
    Math.PI / 6,
    (2 * Math.PI) / 3,
    (7 * Math.PI) / 6,
    (7 * Math.PI) / 4,
  ]);

  const [hoverId, setHoverId] = useState<string | null>(null);
  const dragIdRef = useRef<string | null>(null);

  const ptolemy = useMemo(() => computePtolemy(CENTER, RADIUS, quadAngles), [quadAngles]);
  const chordPerp = useMemo(() => computeChordPerpendicular(CENTER, RADIUS, cpAngA, cpAngB), [cpAngA, cpAngB]);

  const powerCalc = useMemo(() => {
    const m = powerMode === 'chords'
      ? (dist(powerM, CENTER) > RADIUS - 0.2 ? pt(0.8, 0.3) : powerM)
      : (dist(powerM, CENTER) < RADIUS + 0.35 ? pt(3.8, 0.6) : powerM);
    const l1 = lineThroughPoints(m, { x: m.x + Math.cos(dir1), y: m.y + Math.sin(dir1) });
    const l2 = lineThroughPoints(m, { x: m.x + Math.cos(dir2), y: m.y + Math.sin(dir2) });
    const pts1 = l1 ? lineCircleIntersections(l1, CIRCLE) : [];
    const pts2 = l2 ? lineCircleIntersections(l2, CIRCLE) : [];
    const tangents = powerMode === 'tangent_secant' ? tangentsFromPointToCircle(m, CIRCLE) : [];
    const pow = Math.abs(circlePower(m, CIRCLE));
    const prod1 = pts1.length === 2 ? dist(m, pts1[0]) * dist(m, pts1[1]) : null;
    const prod2 = powerMode === 'tangent_secant' && tangents.length >= 1
      ? dist(m, tangents[0]) ** 2
      : pts2.length === 2
        ? dist(m, pts2[0]) * dist(m, pts2[1])
        : null;
    return { m, pts1, pts2, tangents, pow, prod1, prod2 };
  }, [powerMode, powerM, dir1, dir2]);

  const tangentPts = useMemo(() => {
    const d = dist(extP, CENTER);
    const safeP = d < RADIUS + 0.25 ? pt(RADIUS + 1.2, 0.6) : extP;
    return { P: safeP, touches: tangentsFromPointToCircle(safeP, CIRCLE) };
  }, [extP]);

  const curves: ConstraintSpec[] = useMemo(() => [{ kind: 'circle', center: CENTER, radius: RADIUS }], []);
  const snapAnchors: SnapAnchor[] = useMemo(() => {
    const base: SnapAnchor[] = [
      { id: 'c-O', label: 'O', pt: CENTER },
      { id: 'c-east', label: '右端点', pt: pt(RADIUS, 0) },
      { id: 'c-west', label: '左端点', pt: pt(-RADIUS, 0) },
      { id: 'c-north', label: '上端点', pt: pt(0, RADIUS) },
      { id: 'c-south', label: '下端点', pt: pt(0, -RADIUS) },
    ];
    if (tab === 'inscribed') {
      base.push(
        { id: 'c-A', label: 'A', pt: pointOnCircle(CENTER, RADIUS, angA) },
        { id: 'c-B', label: 'B', pt: pointOnCircle(CENTER, RADIUS, angB) },
        { id: 'c-P', label: 'P', pt: pointOnCircle(CENTER, RADIUS, angP) },
      );
    } else if (tab === 'chord_perp') {
      base.push(
        { id: 'cp-A', label: 'A', pt: chordPerp.A },
        { id: 'cp-B', label: 'B', pt: chordPerp.B },
        { id: 'cp-M', label: 'M', pt: chordPerp.M },
      );
    } else if (tab === 'tangent') {
      base.push(
        { id: 'tan-P', label: 'P', pt: tangentPts.P },
        { id: 'tan-C', label: 'C', pt: pointOnCircle(CENTER, RADIUS, chordAng) },
      );
      if (tangentPts.touches.length === 2) {
        base.push(
          { id: 'tan-T1', label: 'T₁', pt: tangentPts.touches[0] },
          { id: 'tan-T2', label: 'T₂', pt: tangentPts.touches[1] },
        );
      }
    } else if (tab === 'power') {
      base.push({ id: 'pw-M', label: 'M', pt: powerCalc.m });
      if (powerCalc.pts1.length === 2) {
        base.push(
          { id: 'pw-A', label: 'A', pt: powerCalc.pts1[0] },
          { id: 'pw-B', label: 'B', pt: powerCalc.pts1[1] },
        );
      }
      if (powerMode === 'tangent_secant' && powerCalc.tangents.length >= 1) {
        base.push({ id: 'pw-T', label: 'T', pt: powerCalc.tangents[0] });
      } else if (powerCalc.pts2.length === 2) {
        base.push(
          { id: 'pw-C', label: 'C', pt: powerCalc.pts2[0] },
          { id: 'pw-D', label: 'D', pt: powerCalc.pts2[1] },
        );
      }
    } else if (tab === 'ptolemy') {
      base.push(
        { id: 'q-A', label: 'A', pt: ptolemy.A },
        { id: 'q-B', label: 'B', pt: ptolemy.B },
        { id: 'q-C', label: 'C', pt: ptolemy.C },
        { id: 'q-D', label: 'D', pt: ptolemy.D },
      );
    }
    return base;
  }, [tab, angA, angB, angP, chordPerp, tangentPts, chordAng, powerCalc, powerMode, ptolemy]);

  const geoTools = useGeometry2DTools({
    anchors: snapAnchors,
    curves,
    reservedLabels: ['O', 'A', 'B', 'C', 'D', 'P', 'M', 'T₁', 'T₂'],
    resetKey: `${tab}-${powerMode}`,
  });

  useSceneBridge('circle-theorems-lab', {
    captureState: () => ({
      tab, angA, angB, angP, cpAngA, cpAngB, extP, chordAng, powerMode, powerM, dir1, dir2, quadAngles,
      geometry2d: geoTools.exportState(),
    }),
    restoreState: (s) => {
      if (typeof s.tab === 'string') setTab(s.tab as CircleTab);
      if (typeof s.angA === 'number') setAngA(s.angA);
      if (typeof s.angB === 'number') setAngB(s.angB);
      if (typeof s.angP === 'number') setAngP(s.angP);
      if (typeof s.cpAngA === 'number') setCpAngA(s.cpAngA);
      if (typeof s.cpAngB === 'number') setCpAngB(s.cpAngB);
      if (s.extP && typeof s.extP === 'object') setExtP(s.extP as Pt);
      if (typeof s.chordAng === 'number') setChordAng(s.chordAng);
      if (typeof s.powerMode === 'string') setPowerMode(s.powerMode as 'chords' | 'secant' | 'tangent_secant');
      if (s.powerM && typeof s.powerM === 'object') setPowerM(s.powerM as Pt);
      if (typeof s.dir1 === 'number') setDir1(s.dir1);
      if (typeof s.dir2 === 'number') setDir2(s.dir2);
      if (Array.isArray(s.quadAngles) && s.quadAngles.length === 4) {
        setQuadAngles(s.quadAngles as [number, number, number, number]);
      }
      if (s.geometry2d) geoTools.importState(s.geometry2d);
    },
  });

  const makeTempHelpers = (info: Canvas2DPointerContext) => {
    const dummyCtx = { save() {}, restore() {} } as unknown as CanvasRenderingContext2D;
    return createDrawHelpers(dummyCtx, info.viewport, info.width, info.height, {
      isDark, background: '', gridMinor: '', gridMajor: '', axis: '', tickText: '', labelBg: '',
      primary: '', secondary: '', accentRose: '', accentEmerald: '', accentAmber: '', accentViolet: '', accentCyan: '', muted: '',
    });
  };

  const getActiveHandles = useCallback((): Array<{ id: string; pt: Pt }> => {
    if (tab === 'inscribed') {
      return [
        { id: 'A', pt: pointOnCircle(CENTER, RADIUS, angA) },
        { id: 'B', pt: pointOnCircle(CENTER, RADIUS, angB) },
        { id: 'P', pt: pointOnCircle(CENTER, RADIUS, angP) },
      ];
    }
    if (tab === 'chord_perp') {
      return [
        { id: 'cpA', pt: chordPerp.A },
        { id: 'cpB', pt: chordPerp.B },
      ];
    }
    if (tab === 'tangent') {
      return [{ id: 'extP', pt: tangentPts.P }, { id: 'C', pt: pointOnCircle(CENTER, RADIUS, chordAng) }];
    }
    if (tab === 'power') return [{ id: 'M', pt: powerCalc.m }];
    return [
      { id: 'q0', pt: pointOnCircle(CENTER, RADIUS, quadAngles[0]) },
      { id: 'q1', pt: pointOnCircle(CENTER, RADIUS, quadAngles[1]) },
      { id: 'q2', pt: pointOnCircle(CENTER, RADIUS, quadAngles[2]) },
      { id: 'q3', pt: pointOnCircle(CENTER, RADIUS, quadAngles[3]) },
    ];
  }, [tab, angA, angB, angP, chordPerp, tangentPts.P, chordAng, powerCalc.m, quadAngles]);

  const handlePointerDown = useCallback(
    (info: Canvas2DPointerContext) => {
      if (geoTools.tool !== 'select') return geoTools.handlePointerDown(info);
      const hit = hitTestHandle(info.screen, getActiveHandles(), makeTempHelpers(info), 17);
      if (hit) {
        dragIdRef.current = hit;
        setHoverId(hit);
        return true;
      }
      return geoTools.handlePointerDown(info);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getActiveHandles, isDark, geoTools],
  );

  const handlePointerMove = useCallback(
    (info: Canvas2DPointerContext) => {
      const id = dragIdRef.current;
      if (!id) {
        geoTools.handlePointerMove(info);
        return;
      }
      const worldAngle = Math.atan2(info.world.y - CENTER.y, info.world.x - CENTER.x);
      if (id === 'A') setAngA(worldAngle);
      else if (id === 'B') setAngB(worldAngle);
      else if (id === 'P') setAngP(worldAngle);
      else if (id === 'cpA') setCpAngA(worldAngle);
      else if (id === 'cpB') setCpAngB(worldAngle);
      else if (id === 'C') setChordAng(worldAngle);
      else if (id === 'extP') {
        const d = Math.hypot(info.world.x, info.world.y);
        if (d >= RADIUS + 0.25) setExtP({ x: info.world.x, y: info.world.y });
        else {
          const ang = Math.atan2(info.world.y, info.world.x);
          setExtP({ x: (RADIUS + 0.25) * Math.cos(ang), y: (RADIUS + 0.25) * Math.sin(ang) });
        }
      } else if (id === 'M') {
        const d = Math.hypot(info.world.x, info.world.y);
        const clampedD = powerMode === 'chords' ? Math.min(RADIUS - 0.2, d) : Math.max(RADIUS + 0.35, d);
        const ang = Math.atan2(info.world.y, info.world.x);
        setPowerM({ x: clampedD * Math.cos(ang), y: clampedD * Math.sin(ang) });
      } else if (id.startsWith('q')) {
        const idx = Number(id.slice(1));
        setQuadAngles((prev) => {
          const next = [...prev] as [number, number, number, number];
          next[idx] = worldAngle;
          return next;
        });
      }
    },
    [powerMode, geoTools],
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
      setHoverId(hitTestHandle(info.screen, getActiveHandles(), makeTempHelpers(info), 17));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getActiveHandles, isDark, geoTools],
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
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y', showTicks: false });

      drawWorldCircle(ctx, helpers, vp, CENTER, RADIUS, {
        stroke: theme.primary,
        fill: theme.isDark ? 'rgba(96,165,250,0.06)' : 'rgba(37,99,235,0.04)',
        lineWidth: 2.4,
      });
      helpers.drawPoint(CENTER.x, CENTER.y, theme.secondary, 4);
      helpers.drawLabel('O', CENTER.x, CENTER.y, theme.secondary, { offsetX: 6, offsetY: 13, font: MATH_CANVAS_FONT(12, 'bold') });
      // Subtle locator dots for the 4 cardinal diameter endpoints so magnetic snap feels tangible
      for (const cp of [pt(RADIUS, 0), pt(-RADIUS, 0), pt(0, RADIUS), pt(0, -RADIUS)]) {
        helpers.drawPoint(cp.x, cp.y, theme.isDark ? 'rgba(148,163,184,0.45)' : 'rgba(100,116,139,0.45)', 2.4);
      }

      if (tab === 'inscribed') {
        const A = pointOnCircle(CENTER, RADIUS, angA);
        const B = pointOnCircle(CENTER, RADIUS, angB);
        const P = pointOnCircle(CENTER, RADIUS, angP);
        const central = interiorAngle(CENTER, A, B);
        const inscribed = interiorAngle(P, A, B);
        const isDiameter = Math.abs(central - Math.PI) < (1.5 * Math.PI) / 180;

        helpers.drawSegment(CENTER.x, CENTER.y, A.x, A.y, '#d97706', 2);
        helpers.drawSegment(CENTER.x, CENTER.y, B.x, B.y, '#d97706', 2);
        helpers.drawSegment(P.x, P.y, A.x, A.y, '#059669', 2.2);
        helpers.drawSegment(P.x, P.y, B.x, B.y, '#059669', 2.2);
        helpers.drawSegment(A.x, A.y, B.x, B.y, theme.muted, 1.3, [5, 4]);

        drawWorldAngleArc(ctx, helpers, CENTER, A, B, '#d97706', { radiusPx: 26, fill: 'rgba(217,119,6,0.16)', label: formatDegBadgeLabel(central) });
        if (isDiameter) drawWorldRightAngle(ctx, helpers, P, A, B, '#059669', 11);
        else drawWorldAngleArc(ctx, helpers, P, A, B, '#059669', { radiusPx: 28, fill: 'rgba(5,150,105,0.18)', label: formatDegBadgeLabel(inscribed) });

        drawDraggableHandle(ctx, helpers, A, theme.primary, 'A', { active: hoverId === 'A' });
        drawDraggableHandle(ctx, helpers, B, theme.primary, 'B', { active: hoverId === 'B' });
        drawDraggableHandle(ctx, helpers, P, '#059669', 'P', { active: hoverId === 'P' });
      } else if (tab === 'chord_perp') {
        const { A, B, M } = chordPerp;
        helpers.drawSegment(A.x, A.y, B.x, B.y, theme.primary, 2.6);
        // Perpendicular radius/diameter through O and M
        const lOM = lineThroughPoints(CENTER, M);
        if (lOM) {
          const diamPts = lineCircleIntersections(lOM, CIRCLE);
          if (diamPts.length === 2) {
            helpers.drawSegment(diamPts[0].x, diamPts[0].y, diamPts[1].x, diamPts[1].y, '#e11d48', 1.8, [6, 4]);
          }
        }
        helpers.drawSegment(CENTER.x, CENTER.y, M.x, M.y, '#e11d48', 2.4);
        helpers.drawSegment(CENTER.x, CENTER.y, A.x, A.y, '#d97706', 1.8, [4, 3]);
        drawWorldRightAngle(ctx, helpers, M, CENTER, A, '#e11d48', 10);
        drawWorldAngleArc(ctx, helpers, CENTER, A, M, '#d97706', { radiusPx: 24, fill: 'rgba(217,119,6,0.12)', label: formatDegBadgeLabel(interiorAngle(CENTER, A, M)) });
        drawSegmentTicks(ctx, helpers, A, M, '#059669', 2);
        drawSegmentTicks(ctx, helpers, M, B, '#059669', 2);
        helpers.drawPoint(M.x, M.y, '#e11d48', 5);
        helpers.drawLabel('M', M.x, M.y, '#e11d48', { offsetX: 8, offsetY: -10, font: MATH_CANVAS_FONT(12, 'bold') });
        drawDraggableHandle(ctx, helpers, A, theme.primary, 'A', { active: hoverId === 'cpA' });
        drawDraggableHandle(ctx, helpers, B, theme.primary, 'B', { active: hoverId === 'cpB' });
      } else if (tab === 'tangent') {
        const { P, touches } = tangentPts;
        if (touches.length === 2) {
          const [T1, T2] = touches;
          const C = pointOnCircle(CENTER, RADIUS, chordAng);
          const lTan = lineThroughPoints(P, T1);
          if (lTan) drawWorldInfiniteLine(helpers, vp, width, height, lTan, '#e11d48', 1.4, [5, 4]);
          helpers.drawSegment(P.x, P.y, T1.x, T1.y, '#e11d48', 2.4);
          helpers.drawSegment(P.x, P.y, T2.x, T2.y, '#e11d48', 2.4);
          helpers.drawSegment(CENTER.x, CENTER.y, T1.x, T1.y, theme.muted, 1.3, [4, 3]);
          helpers.drawSegment(CENTER.x, CENTER.y, T2.x, T2.y, theme.muted, 1.3, [4, 3]);
          drawWorldRightAngle(ctx, helpers, T1, CENTER, P, '#e11d48', 9);
          drawWorldRightAngle(ctx, helpers, T2, CENTER, P, '#e11d48', 9);
          helpers.drawSegment(T1.x, T1.y, T2.x, T2.y, theme.primary, 2);
          helpers.drawSegment(T1.x, T1.y, C.x, C.y, '#059669', 1.8);
          helpers.drawSegment(T2.x, T2.y, C.x, C.y, '#059669', 1.8);
          drawWorldAngleArc(ctx, helpers, T1, P, T2, '#e11d48', { radiusPx: 24, fill: 'rgba(225,29,72,0.16)', label: formatDegBadgeLabel(interiorAngle(T1, P, T2)) });
          drawWorldAngleArc(ctx, helpers, C, T1, T2, '#059669', { radiusPx: 24, fill: 'rgba(5,150,105,0.16)', label: formatDegBadgeLabel(interiorAngle(C, T1, T2)) });
          helpers.drawPoint(T1.x, T1.y, '#e11d48', 5);
          helpers.drawLabel('T₁', T1.x, T1.y, '#e11d48', { offsetX: -12, offsetY: -12, font: MATH_CANVAS_FONT(12, 'bold') });
          helpers.drawPoint(T2.x, T2.y, '#e11d48', 5);
          helpers.drawLabel('T₂', T2.x, T2.y, '#e11d48', { offsetX: 8, offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
          drawDraggableHandle(ctx, helpers, C, '#059669', 'C', { active: hoverId === 'C' });
        }
        drawDraggableHandle(ctx, helpers, P, '#e11d48', 'P', { active: hoverId === 'extP' });
      } else if (tab === 'power') {
        const { m, pts1, pts2, tangents } = powerCalc;
        if (pts1.length === 2) {
          helpers.drawSegment(m.x, m.y, pts1[0].x, pts1[0].y, '#2563eb', 2.2);
          helpers.drawSegment(m.x, m.y, pts1[1].x, pts1[1].y, '#2563eb', 2.2);
          helpers.drawPoint(pts1[0].x, pts1[0].y, '#2563eb', 4.8);
          helpers.drawLabel('A', pts1[0].x, pts1[0].y, '#2563eb', { font: MATH_CANVAS_FONT(12, 'bold') });
          helpers.drawPoint(pts1[1].x, pts1[1].y, '#2563eb', 4.8);
          helpers.drawLabel('B', pts1[1].x, pts1[1].y, '#2563eb', { font: MATH_CANVAS_FONT(12, 'bold') });
        }
        if (powerMode === 'tangent_secant' && tangents.length >= 1) {
          const T = tangents[0];
          helpers.drawSegment(m.x, m.y, T.x, T.y, '#e11d48', 2.4);
          helpers.drawSegment(CENTER.x, CENTER.y, T.x, T.y, theme.muted, 1.3, [4, 3]);
          drawWorldRightAngle(ctx, helpers, T, CENTER, m, '#e11d48', 9);
          helpers.drawPoint(T.x, T.y, '#e11d48', 5);
          helpers.drawLabel('T', T.x, T.y, '#e11d48', { font: MATH_CANVAS_FONT(12, 'bold') });
        } else if (pts2.length === 2) {
          helpers.drawSegment(m.x, m.y, pts2[0].x, pts2[0].y, '#059669', 2.2);
          helpers.drawSegment(m.x, m.y, pts2[1].x, pts2[1].y, '#059669', 2.2);
          helpers.drawPoint(pts2[0].x, pts2[0].y, '#059669', 4.8);
          helpers.drawLabel('C', pts2[0].x, pts2[0].y, '#059669', { font: MATH_CANVAS_FONT(12, 'bold') });
          helpers.drawPoint(pts2[1].x, pts2[1].y, '#059669', 4.8);
          helpers.drawLabel('D', pts2[1].x, pts2[1].y, '#059669', { font: MATH_CANVAS_FONT(12, 'bold') });
        }
        drawWorldAngleArc(ctx, helpers, m, { x: m.x + 1, y: m.y }, { x: m.x + Math.cos(dir1), y: m.y + Math.sin(dir1) }, 'rgba(37,99,235,0.6)', { radiusPx: 20, lineWidth: 1.2, label: `α₁=${formatDegBadgeLabel(dir1)}` });
        if (powerMode !== 'tangent_secant') {
          drawWorldAngleArc(ctx, helpers, m, { x: m.x + 1, y: m.y }, { x: m.x + Math.cos(dir2), y: m.y + Math.sin(dir2) }, 'rgba(5,150,105,0.6)', { radiusPx: 29, lineWidth: 1.2, label: `α₂=${formatDegBadgeLabel(dir2)}` });
        }
        drawDraggableHandle(ctx, helpers, m, '#d97706', 'M', { active: hoverId === 'M' });
      } else {
        const { A, B, C, D } = ptolemy;
        drawWorldPolygon(ctx, helpers, [A, B, C, D], { stroke: theme.primary, fill: theme.isDark ? 'rgba(96,165,250,0.12)' : 'rgba(37,99,235,0.08)', lineWidth: 2.3 });
        helpers.drawSegment(A.x, A.y, C.x, C.y, '#e11d48', 2, [5, 4]);
        helpers.drawSegment(B.x, B.y, D.x, D.y, '#059669', 2, [5, 4]);
        drawWorldAngleArc(ctx, helpers, A, B, D, '#7c3aed', { radiusPx: 22, fill: 'rgba(124,58,237,0.15)', label: formatDegBadgeLabel(ptolemy.angleA) });
        drawWorldAngleArc(ctx, helpers, C, B, D, '#d97706', { radiusPx: 22, fill: 'rgba(217,119,6,0.15)', label: formatDegBadgeLabel(ptolemy.angleC) });
        drawDraggableHandle(ctx, helpers, A, theme.primary, 'A');
        drawDraggableHandle(ctx, helpers, B, theme.primary, 'B');
        drawDraggableHandle(ctx, helpers, C, theme.primary, 'C');
        drawDraggableHandle(ctx, helpers, D, theme.primary, 'D');
      }

      geoTools.drawOverlay(ctx, vp, helpers, width, height);
    },
    [tab, angA, angB, angP, chordPerp, tangentPts, chordAng, powerCalc, powerMode, ptolemy, hoverId, geoTools],
  );

  const centralAng = interiorAngle(CENTER, pointOnCircle(CENTER, RADIUS, angA), pointOnCircle(CENTER, RADIUS, angB));
  const inscribedAng = interiorAngle(pointOnCircle(CENTER, RADIUS, angP), pointOnCircle(CENTER, RADIUS, angA), pointOnCircle(CENTER, RADIUS, angB));

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            {(
              [
                { id: 'inscribed', label: '圆周角与圆心角' },
                { id: 'chord_perp', label: '垂径定理' },
                { id: 'tangent', label: '弦切角与切线长' },
                { id: 'power', label: '圆幂定理' },
                { id: 'ptolemy', label: '四点共圆与托勒密' },
              ] as const
            ).map((t) => (
              <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${tab === t.id ? 'bg-[var(--accent)] text-white shadow-sm' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'}`}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="relative min-h-[340px] flex-1">
            <Canvas2D
              initialViewport={DEFAULT_VP}
              isDark={isDark}
              onDraw={onDraw}
              onCustomPointerDown={handlePointerDown}
              onCustomPointerMove={handlePointerMove}
              onCustomPointerUp={handlePointerUp}
              onPointerHover={handlePointerHover}
              canvasCursor={geoTools.tool !== 'select' ? 'crosshair' : dragIdRef.current ? 'grabbing' : hoverId ? 'grab' : undefined}
              testId="circle-theorems-canvas"
            />
            <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] backdrop-blur-sm">
              {tab === 'ptolemy' ? '拖动圆上 4 点（已按极角自动维持循环序，防交叉自交）' : '直接拖动画布上的高亮控制点观察等量守恒'}
            </div>
          </div>
          <GeometryToolbar controller={geoTools} allowCurveTools />
        </div>
      }
      controls={
        tab === 'inscribed' ? (
          <>
            <button type="button" onClick={() => { setAngA(0); setAngB(Math.PI); setAngP(Math.PI / 3); }} className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]">
              一键设为直径 AB（验证直径所对圆周角 = 90°）
            </button>
            <SliderControl id="ct-a" label="端点 A 极角" symbol="α" value={angA} min={-Math.PI} max={Math.PI} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(angA)} editValue={radToDeg(angA)} editMin={-180} editMax={180} editDecimals={0} onCommitEdit={(deg) => setAngA(degToRad(deg))} onCommitPiRad={setAngA} valueExtra={<MathFormula latex={formatDegAndRadLatex(angA, { degDecimals: 0 })} className="text-[11px]" />} onChange={setAngA} />
            <SliderControl id="ct-b" label="端点 B 极角" symbol="β" value={angB} min={-Math.PI} max={Math.PI} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(angB)} editValue={radToDeg(angB)} editMin={-180} editMax={180} editDecimals={0} onCommitEdit={(deg) => setAngB(degToRad(deg))} onCommitPiRad={setAngB} valueExtra={<MathFormula latex={formatDegAndRadLatex(angB, { degDecimals: 0 })} className="text-[11px]" />} onChange={setAngB} />
            <SliderControl id="ct-p" label="圆周点 P 极角" symbol="θ" value={angP} min={-Math.PI} max={Math.PI} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(angP)} editValue={radToDeg(angP)} editMin={-180} editMax={180} editDecimals={0} onCommitEdit={(deg) => setAngP(degToRad(deg))} onCommitPiRad={setAngP} valueExtra={<MathFormula latex={formatDegAndRadLatex(angP, { degDecimals: 0 })} className="text-[11px]" />} onChange={setAngP} />
          </>
        ) : tab === 'chord_perp' ? (
          <>
            <SliderControl id="cp-a" label="弦端点 A 极角" symbol="α" value={cpAngA} min={-Math.PI} max={Math.PI} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(cpAngA)} editValue={radToDeg(cpAngA)} editMin={-180} editMax={180} editDecimals={0} onCommitEdit={(deg) => setCpAngA(degToRad(deg))} onCommitPiRad={setCpAngA} valueExtra={<MathFormula latex={formatDegAndRadLatex(cpAngA, { degDecimals: 0 })} className="text-[11px]" />} onChange={setCpAngA} />
            <SliderControl id="cp-b" label="弦端点 B 极角" symbol="β" value={cpAngB} min={-Math.PI} max={Math.PI} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(cpAngB)} editValue={radToDeg(cpAngB)} editMin={-180} editMax={180} editDecimals={0} onCommitEdit={(deg) => setCpAngB(degToRad(deg))} onCommitPiRad={setCpAngB} valueExtra={<MathFormula latex={formatDegAndRadLatex(cpAngB, { degDecimals: 0 })} className="text-[11px]" />} onChange={setCpAngB} />
          </>
        ) : tab === 'tangent' ? (
          <>
            <div className="text-xs text-[var(--text-secondary)]">拖动圆外点 <strong>P</strong> 与圆上点 <strong>C</strong>，切点 T<sub>1</sub>、T<sub>2</sub> 自动随 P 更新。</div>
            <SliderControl id="ct-chord" label="圆周点 C 极角" symbol="γ" value={chordAng} min={-Math.PI} max={Math.PI} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(chordAng)} editValue={radToDeg(chordAng)} editMin={-180} editMax={180} editDecimals={0} onCommitEdit={(deg) => setChordAng(degToRad(deg))} onCommitPiRad={setChordAng} valueExtra={<MathFormula latex={formatDegAndRadLatex(chordAng, { degDecimals: 0 })} className="text-[11px]" />} onChange={setChordAng} />
          </>
        ) : tab === 'power' ? (
          <>
            <div className="grid grid-cols-3 gap-1.5">
              {([{ id: 'chords', label: '相交弦' }, { id: 'secant', label: '割线定理' }, { id: 'tangent_secant', label: '切割线' }] as const).map((m) => (
                <button key={m.id} type="button" onClick={() => { setPowerMode(m.id); setPowerM(m.id === 'chords' ? pt(0.6, 0.3) : pt(3.8, 0.6)); }} className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium ${powerMode === m.id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'}`}>
                  {m.label}
                </button>
              ))}
            </div>
            <SliderControl id="ct-d1" label="第一条线方向角" symbol={<span>θ<sub>1</sub></span>} value={dir1} min={0} max={Math.PI} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(dir1)} editValue={radToDeg(dir1)} editMin={0} editMax={180} editDecimals={0} onCommitEdit={(deg) => setDir1(degToRad(deg))} onCommitPiRad={setDir1} valueExtra={<MathFormula latex={formatDegAndRadLatex(dir1, { degDecimals: 0 })} className="text-[11px]" />} onChange={setDir1} />
            {powerMode !== 'tangent_secant' && (
              <SliderControl id="ct-d2" label="第二条线方向角" symbol={<span>θ<sub>2</sub></span>} value={dir2} min={0} max={Math.PI} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(dir2)} editValue={radToDeg(dir2)} editMin={0} editMax={180} editDecimals={0} onCommitEdit={(deg) => setDir2(degToRad(deg))} onCommitPiRad={setDir2} valueExtra={<MathFormula latex={formatDegAndRadLatex(dir2, { degDecimals: 0 })} className="text-[11px]" />} onChange={setDir2} />
            )}
          </>
        ) : (
          <div className="space-y-2 text-xs text-[var(--text-secondary)]">
            <p>圆内接四边形顶点已按极角逆时针自动重排，拖动任意顶点都不会产生交叉蝶形。</p>
            <button type="button" onClick={() => setQuadAngles([Math.PI / 6, (2 * Math.PI) / 3, (7 * Math.PI) / 6, (7 * Math.PI) / 4])} className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">
              重置默认圆内接四边形
            </button>
          </div>
        )
      }
      formulas={
        tab === 'inscribed' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={`\\angle AOB = ${formatDegAndRadLatex(centralAng, { degDecimals: 1 })}`} displayMode />
              <MathFormula latex={`\\angle APB = ${formatDegAndRadLatex(inscribedAng, { degDecimals: 1 })}`} displayMode />
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-center text-[11px]">
              {Math.abs(inscribedAng * 2 - centralAng) < 0.02 ? <span className="text-emerald-600 dark:text-emerald-400">同弧所对：圆心角 = 2 × 圆周角</span> : <span className="text-amber-600 dark:text-amber-400">P 位于优弧/劣弧另一侧，与同弧圆周角互补</span>}
            </div>
          </div>
        ) : tab === 'chord_perp' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={`|AM| = ${chordPerp.am.toFixed(3)},\\quad |BM| = ${chordPerp.bm.toFixed(3)}`} displayMode />
              <MathFormula latex={`r^2 = d^2 + \\left(\\frac{AB}{2}\\right)^2 = ${(chordPerp.d ** 2 + chordPerp.am ** 2).toFixed(3)}`} displayMode />
              <div className="text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                勾股误差 = {formatZeroSafeResidual(chordPerp.pythagoreanResidual)} · 弦心距 d = {chordPerp.d.toFixed(3)}
              </div>
            </div>
          </div>
        ) : tab === 'tangent' ? (
          <div className="space-y-2 text-xs">
            {tangentPts.touches.length === 2 && (
              <>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                  <MathFormula latex={`|PT_1| = ${dist(tangentPts.P, tangentPts.touches[0]).toFixed(3)},\\quad |PT_2| = ${dist(tangentPts.P, tangentPts.touches[1]).toFixed(3)}`} displayMode />
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                  <MathFormula latex={`\\angle PT_1T_2 = ${formatDegBadgeLabel(interiorAngle(tangentPts.touches[0], tangentPts.P, tangentPts.touches[1]), 1).replace('°', '^\\circ')},\\quad \\angle T_1CT_2 = ${formatDegBadgeLabel(interiorAngle(pointOnCircle(CENTER, RADIUS, chordAng), tangentPts.touches[0], tangentPts.touches[1]), 1).replace('°', '^\\circ')}`} displayMode />
                </div>
              </>
            )}
          </div>
        ) : tab === 'power' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={powerMode === 'tangent_secant' ? `|MA|\\cdot|MB| = |MT|^2 = ||MO|^2 - R^2|` : `|MA|\\cdot|MB| = |MC|\\cdot|MD| = ||MO|^2 - R^2|`} displayMode />
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-[11px] space-y-1">
              <div>第一线乘积 = {powerCalc.prod1 !== null ? powerCalc.prod1.toFixed(4) : '—'}</div>
              <div>{powerMode === 'tangent_secant' ? '切线长平方' : '第二线乘积'} = {powerCalc.prod2 !== null ? powerCalc.prod2.toFixed(4) : '—'}</div>
              <div className="text-emerald-600 dark:text-emerald-400">圆幂绝对值 = {powerCalc.pow.toFixed(4)}</div>
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={`\\angle A + \\angle C = ${formatDegBadgeLabel(ptolemy.angleA + ptolemy.angleC, 1).replace('°', '^\\circ')}`} displayMode />
              <MathFormula latex={`\\angle B + \\angle D = ${formatDegBadgeLabel(ptolemy.angleB + ptolemy.angleD, 1).replace('°', '^\\circ')}`} displayMode />
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={`|AC|\\cdot|BD| = ${ptolemy.lhs.toFixed(3)}`} displayMode />
              <MathFormula latex={`|AB|\\cdot|CD| + |AD|\\cdot|BC| = ${ptolemy.rhs.toFixed(3)}`} displayMode />
              <div className="mt-0.5 text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                托勒密误差 = {formatZeroSafeResidual(ptolemy.residual)}
              </div>
            </div>
          </div>
        )
      }
      intuition={
        <p>
          圆内的一切比例与角度守恒本质上都来自<strong>圆的旋转对称性</strong>与<strong>相似三角形</strong>：垂径定理把弦长转化为直角三角形勾股关系，圆幂定理统一了相交弦、割线与切割线三种位置关系，托勒密定理则是四点共圆的充要判别式。
        </p>
      }
    />
  );
}
