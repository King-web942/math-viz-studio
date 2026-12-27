import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Trash2 } from 'lucide-react';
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
import {
  degToRad,
  formatDegAndRadLatex,
  formatDegBadgeLabel,
  radToDeg,
} from '../math/angleFormat';
import {
  createEmptyTrace,
  recordTraceStep,
  sampleTracePolylines,
  type LocusTraceState,
} from '../math/locusTrace';
import {
  computeApolloniusCircle,
  computeApolloniusWeightedMin,
  computeGeneralDrinkHorse,
  computeHuBuGui,
  computeInscribedArcCircle,
  computePolarization,
  computePolarizationCircleExtrema,
  dist,
  evaluatePolygonMovingPoint,
  interiorAngle,
  pointOnCircle,
  pt,
  rotateScalePoint,
  type Line2D,
  type MovingPolygonShape,
  type Pt,
} from '../math/planeGeometry';

type LocusTab =
  | 'drink_horse'
  | 'weighted'
  | 'apollonius'
  | 'inscribed_arc'
  | 'guadou'
  | 'area_func'
  | 'polarization';

const DEFAULT_VP: Viewport2D = { centerX: 0, centerY: 0, scaleX: 56, scaleY: 56 };
const GUADOU_VP: Viewport2D = { centerX: -0.35, centerY: 0.65, scaleX: 48, scaleY: 48 };
const AREA_LEFT_VP: Viewport2D = { centerX: 0, centerY: 0.2, scaleX: 56, scaleY: 56 };
const AREA_RIGHT_VP: Viewport2D = { centerX: 0.5, centerY: 3.2, scaleX: 280, scaleY: 38 };
const MIRROR_LINE: Line2D = { a: 0, b: 1, c: 1.0 }; // y = -1.0

export default function MovingPointLocusLab() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<LocusTab>('drink_horse');

  // 1. General Drink Horse
  const [dhA, setDhA] = useState<Pt>(pt(-2.8, 1.8));
  const [dhB, setDhB] = useState<Pt>(pt(2.6, 0.9));
  const [dhPx, setDhPx] = useState<number>(-0.8);

  // 2. Weighted path: HuBuGui / Apollonius inversion min
  const [wMode, setWMode] = useState<'hubugui' | 'apollonius_min'>('hubugui');
  const [hbAlpha, setHbAlpha] = useState<number>(Math.PI / 6); // 30°, k = 0.5
  const [hbPx, setHbPx] = useState<number>(-0.6);
  const [amTheta, setAmTheta] = useState<number>(Math.PI / 3); // 60°
  const [amB, setAmB] = useState<Pt>(pt(3.4, 0));

  // 3. Apollonius Circle (locus PA/PB=k)
  const [apA, setApA] = useState<Pt>(pt(-2.0, 0));
  const [apB, setApB] = useState<Pt>(pt(1.2, 0));
  const [apK, setApK] = useState<number>(2.0);
  const [apTheta, setApTheta] = useState<number>(Math.PI / 3);
  const [apTrace, setApTrace] = useState<LocusTraceState>(() => createEmptyTrace());
  const [apShowTrace, setApShowTrace] = useState(true);

  // 4. Inscribed Arc (定弦定角 / 隐圆)
  const [iaA, setIaA] = useState<Pt>(pt(-2.0, -0.6));
  const [iaB, setIaB] = useState<Pt>(pt(2.0, -0.6));
  const [iaTheta, setIaTheta] = useState<number>(Math.PI / 3); // 60°
  const [iaPPos, setIaPPos] = useState<number>(Math.PI / 2); // angle on circle
  const [iaTrace, setIaTrace] = useState<LocusTraceState>(() => createEmptyTrace());

  // 5. Guadou Principle
  const [gdPath, setGdPath] = useState<'line' | 'circle'>('circle');
  const [gdAlpha, setGdAlpha] = useState<number>(Math.PI / 3);
  const [gdScale, setGdScale] = useState<number>(1.2);
  const [gdParam, setGdParam] = useState<number>(Math.PI / 4);
  const [gdTrace, setGdTrace] = useState<LocusTraceState>(() => createEmptyTrace());
  const [gdShowTrace, setGdShowTrace] = useState(true);

  // 6. Moving Point Area Function S(t)
  const [polyShape, setPolyShape] = useState<MovingPolygonShape>('trapezoid');
  const [polyT, setPolyT] = useState<number>(0.35);

  // 7. Polarization Identity (+ circle extrema mode)
  const [polA, setPolA] = useState<Pt>(pt(-2.4, -0.8));
  const [polB, setPolB] = useState<Pt>(pt(2.4, -0.8));
  const [polP, setPolP] = useState<Pt>(pt(0.7, 2.0));
  const [polCircleMode, setPolCircleMode] = useState<boolean>(false);
  const [polCircleAngle, setPolCircleAngle] = useState<number>(Math.PI / 4);
  const polCircleCenter = pt(1.5, 1.8);
  const polCircleRadius = 1.05;

  const [playing, setPlaying] = useState(false);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const dragIdRef = useRef<string | null>(null);

  const dhRes = useMemo(() => computeGeneralDrinkHorse(dhA, dhB, MIRROR_LINE), [dhA, dhB]);
  const hbRes = useMemo(() => computeHuBuGui(pt(-2.6, 2.0), pt(2.6, 0), 0, hbAlpha, hbPx), [hbAlpha, hbPx]);
  const amRes = useMemo(() => computeApolloniusWeightedMin(pt(-1.0, 0), 1.6, pt(-2.2, 2.4), amB, amTheta), [amB, amTheta]);
  const apRes = useMemo(() => computeApolloniusCircle(apA, apB, apK), [apA, apB, apK]);
  const iaCircle = useMemo(() => computeInscribedArcCircle(iaA, iaB, iaTheta), [iaA, iaB, iaTheta]);
  const polyCur = useMemo(() => evaluatePolygonMovingPoint(polyShape, polyT), [polyShape, polyT]);
  const polyCurveSamples = useMemo(() => {
    const out: Pt[] = [];
    for (let i = 0; i <= 120; i++) {
      const t = i / 120;
      const s = evaluatePolygonMovingPoint(polyShape, t);
      out.push({ x: t, y: s.area });
    }
    return out;
  }, [polyShape]);

  const activePolP = polCircleMode ? pointOnCircle(polCircleCenter, polCircleRadius, polCircleAngle) : polP;
  const polRes = useMemo(() => computePolarization(activePolP, polA, polB), [activePolP, polA, polB]);
  const polExtrema = useMemo(
    () => (polCircleMode ? computePolarizationCircleExtrema(polA, polB, polCircleCenter, polCircleRadius) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [polCircleMode, polA, polB],
  );

  const gdCenter = pt(-1.8, -0.9);
  const gdActiveCircleCenter = pt(0.6, 0.1);
  const gdActiveCircleR = 1.0;
  const evalGuadouActive = useCallback(
    (param: number): Pt => {
      if (gdPath === 'circle') return pointOnCircle(gdActiveCircleCenter, gdActiveCircleR, param);
      const u = (Math.sin(param) + 1) * 0.5;
      return pt(-0.6 + 3.0 * u, -1.6 + 3.8 * u);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gdPath],
  );

  const snapAnchors: SnapAnchor[] = useMemo(() => {
    if (tab === 'drink_horse') {
      return [
        { id: 'dh-A', label: 'A', pt: dhA },
        { id: 'dh-B', label: 'B', pt: dhB },
        { id: 'dh-Bp', label: "B'", pt: dhRes.BPrime },
        { id: 'dh-opt', label: 'P*', pt: dhRes.optimalP },
      ];
    }
    if (tab === 'weighted') {
      if (wMode === 'hubugui') {
        return [
          { id: 'hb-A', label: 'A', pt: hbRes.A },
          { id: 'hb-B', label: 'B', pt: hbRes.B },
          { id: 'hb-P', label: 'P', pt: hbRes.P },
          { id: 'hb-Q', label: 'Q', pt: hbRes.Q },
          { id: 'hb-opt', label: 'P*', pt: hbRes.optP },
        ];
      }
      const list: SnapAnchor[] = [
        { id: 'am-O', label: 'O', pt: amRes.O },
        { id: 'am-A', label: 'A', pt: amRes.A },
        { id: 'am-B', label: 'B', pt: amRes.B },
        { id: 'am-C', label: 'C', pt: amRes.C },
        { id: 'am-P', label: 'P', pt: amRes.P },
      ];
      if (amRes.optP) list.push({ id: 'am-opt', label: 'P*', pt: amRes.optP });
      return list;
    }
    if (tab === 'apollonius') {
      const list: SnapAnchor[] = [
        { id: 'ap-A', label: 'A', pt: apA },
        { id: 'ap-B', label: 'B', pt: apB },
      ];
      if (apRes.kind === 'circle') {
        list.push({ id: 'ap-O', label: 'Oₖ', pt: apRes.center });
      } else {
        list.push({ id: 'ap-M', label: 'M', pt: apRes.midpoint });
      }
      return list;
    }
    if (tab === 'inscribed_arc') {
      const list: SnapAnchor[] = [
        { id: 'ia-A', label: 'A', pt: iaA },
        { id: 'ia-B', label: 'B', pt: iaB },
      ];
      if (iaCircle) list.push({ id: 'ia-O', label: 'O', pt: iaCircle.center });
      return list;
    }
    if (tab === 'guadou') {
      const pPt = evalGuadouActive(gdParam);
      const qPt = rotateScalePoint(gdCenter, pPt, gdAlpha, gdScale);
      return [
        { id: 'gd-O', label: 'O', pt: gdCenter },
        { id: 'gd-P', label: 'P', pt: pPt },
        { id: 'gd-Q', label: 'Q', pt: qPt },
      ];
    }
    if (tab === 'polarization') {
      const list: SnapAnchor[] = [
        { id: 'po-A', label: 'A', pt: polA },
        { id: 'po-B', label: 'B', pt: polB },
        { id: 'po-M', label: 'M', pt: polRes.M },
      ];
      if (polCircleMode && polExtrema) {
        list.push(
          { id: 'po-C', label: '圆心', pt: polCircleCenter },
          { id: 'po-min', label: 'P_min', pt: polExtrema.pMin },
          { id: 'po-max', label: 'P_max', pt: polExtrema.pMax },
        );
      }
      return list;
    }
    return [];
  }, [tab, wMode, dhA, dhB, dhRes, hbRes, amRes, apA, apB, apRes, iaA, iaB, iaCircle, gdParam, gdAlpha, gdScale, evalGuadouActive, polA, polB, polRes.M, polCircleMode, polExtrema]);

  const geoTools = useGeometry2DTools({
    anchors: snapAnchors,
    curves: [],
    reservedLabels: ['A', 'B', 'C', 'O', 'P', 'Q', 'M'],
    resetKey: `${tab}-${wMode}-${polyShape}`,
  });

  useSceneBridge('moving-point-locus-extrema', {
    captureState: () => ({
      tab, wMode, dhA, dhB, dhPx, hbAlpha, hbPx, amTheta, amB,
      apA, apB, apK, apTheta, iaA, iaB, iaTheta, iaPPos,
      gdPath, gdAlpha, gdScale, gdParam, polyShape, polyT,
      polA, polB, polP, polCircleMode, polCircleAngle,
      geometry2d: geoTools.exportState(),
    }),
    restoreState: (s) => {
      if (typeof s.tab === 'string') setTab(s.tab as LocusTab);
      if (s.wMode === 'hubugui' || s.wMode === 'apollonius_min') setWMode(s.wMode);
      if (s.dhA && typeof s.dhA === 'object') setDhA(s.dhA as Pt);
      if (s.dhB && typeof s.dhB === 'object') setDhB(s.dhB as Pt);
      if (typeof s.dhPx === 'number') setDhPx(s.dhPx);
      if (typeof s.hbAlpha === 'number') setHbAlpha(s.hbAlpha);
      if (typeof s.hbPx === 'number') setHbPx(s.hbPx);
      if (typeof s.amTheta === 'number') setAmTheta(s.amTheta);
      if (s.amB && typeof s.amB === 'object') setAmB(s.amB as Pt);
      if (s.apA && typeof s.apA === 'object') setApA(s.apA as Pt);
      if (s.apB && typeof s.apB === 'object') setApB(s.apB as Pt);
      if (typeof s.apK === 'number') setApK(s.apK);
      if (typeof s.apTheta === 'number') setApTheta(s.apTheta);
      if (s.iaA && typeof s.iaA === 'object') setIaA(s.iaA as Pt);
      if (s.iaB && typeof s.iaB === 'object') setIaB(s.iaB as Pt);
      if (typeof s.iaTheta === 'number') setIaTheta(s.iaTheta);
      if (typeof s.iaPPos === 'number') setIaPPos(s.iaPPos);
      if (s.gdPath === 'line' || s.gdPath === 'circle') setGdPath(s.gdPath);
      if (typeof s.gdAlpha === 'number') setGdAlpha(s.gdAlpha);
      if (typeof s.gdScale === 'number') setGdScale(s.gdScale);
      if (typeof s.gdParam === 'number') setGdParam(s.gdParam);
      if (typeof s.polyShape === 'string') setPolyShape(s.polyShape as MovingPolygonShape);
      if (typeof s.polyT === 'number') setPolyT(s.polyT);
      if (s.polA && typeof s.polA === 'object') setPolA(s.polA as Pt);
      if (s.polB && typeof s.polB === 'object') setPolB(s.polB as Pt);
      if (s.polP && typeof s.polP === 'object') setPolP(s.polP as Pt);
      if (typeof s.polCircleMode === 'boolean') setPolCircleMode(s.polCircleMode);
      if (typeof s.polCircleAngle === 'number') setPolCircleAngle(s.polCircleAngle);
      if (s.geometry2d) geoTools.importState(s.geometry2d);
    },
  });

  // Auto-clear traces (including lastParam) when parameters or modes change
  useEffect(() => { setPlaying(false); }, [tab, wMode]);
  useEffect(() => { setApTrace(createEmptyTrace()); }, [apA, apB, apK, tab]);
  useEffect(() => { setIaTrace(createEmptyTrace()); }, [iaA, iaB, iaTheta, tab]);
  useEffect(() => { setGdTrace(createEmptyTrace()); }, [gdPath, gdAlpha, gdScale, tab]);

  // Unified animation loop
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
          if (Math.abs(prev - target) <= step) { setPlaying(false); return target; }
          return prev + Math.sign(target - prev) * step;
        });
      } else if (tab === 'apollonius') {
        setApTheta((prev) => {
          const next = prev + dt * 1.45;
          if (next >= Math.PI * 2) { setPlaying(false); return Math.PI * 2; }
          return next;
        });
      } else if (tab === 'guadou') {
        setGdParam((prev) => {
          const next = prev + dt * 1.3;
          if (next >= Math.PI * 2) { setPlaying(false); return Math.PI * 2; }
          return next;
        });
      } else if (tab === 'area_func') {
        setPolyT((prev) => {
          const next = prev + dt * 0.25;
          if (next >= 1) { setPlaying(false); return 1; }
          return next;
        });
      } else if (tab === 'weighted' && wMode === 'apollonius_min') {
        setAmTheta((prev) => {
          const next = prev + dt * 1.25;
          if (next >= Math.PI * 2) { setPlaying(false); return Math.PI * 2; }
          return next;
        });
      } else if (tab === 'inscribed_arc') {
        setIaPPos((prev) => {
          const next = prev + dt * 1.2;
          if (next >= Math.PI * 2) { setPlaying(false); return Math.PI * 2; }
          return next;
        });
      } else if (tab === 'polarization' && polCircleMode) {
        setPolCircleAngle((prev) => {
          const next = prev + dt * 1.2;
          if (next >= Math.PI * 2) { setPlaying(false); return Math.PI * 2; }
          return next;
        });
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, tab, wMode, dhRes.optimalP.x, polCircleMode]);

  useEffect(() => {
    if (tab !== 'apollonius' || !apShowTrace) return;
    setApTrace((prev) =>
      recordTraceStep(prev, apTheta, {
        periodic: apRes.kind === 'circle',
        seedHalfSpan: (1.5 * Math.PI) / 180,
      }),
    );
  }, [tab, apShowTrace, apRes.kind, apTheta]);

  useEffect(() => {
    if (tab !== 'inscribed_arc' || !iaCircle) return;
    setIaTrace((prev) =>
      recordTraceStep(prev, iaPPos, {
        periodic: true,
        seedHalfSpan: (1.5 * Math.PI) / 180,
      }),
    );
  }, [tab, iaCircle, iaPPos]);

  useEffect(() => {
    if (tab !== 'guadou' || !gdShowTrace) return;
    setGdTrace((prev) =>
      recordTraceStep(prev, gdParam, {
        periodic: true,
        seedHalfSpan: (1.5 * Math.PI) / 180,
      }),
    );
  }, [tab, gdShowTrace, gdParam]);

  const apTracePolylines = useMemo(() => {
    if (tab !== 'apollonius' || !apShowTrace || apTrace.intervals.length === 0) return [];
    return sampleTracePolylines(
      apTrace,
      (t) =>
        apRes.kind === 'circle'
          ? pointOnCircle(apRes.center, apRes.radius, t)
          : pt(apRes.midpoint.x, Math.sin(t) * 3.2),
      { step: (1.5 * Math.PI) / 180 },
    );
  }, [tab, apShowTrace, apTrace, apRes]);

  const iaTracePolylines = useMemo(() => {
    if (tab !== 'inscribed_arc' || !iaCircle || iaTrace.intervals.length === 0) return [];
    return sampleTracePolylines(
      iaTrace,
      (t) => pointOnCircle(iaCircle.center, iaCircle.radius, t),
      { step: (1.5 * Math.PI) / 180 },
    );
  }, [tab, iaCircle, iaTrace]);

  const gdTracePolylines = useMemo(() => {
    if (tab !== 'guadou' || !gdShowTrace || gdTrace.intervals.length === 0) {
      return { P: [] as Pt[][], Q: [] as Pt[][] };
    }
    const P = sampleTracePolylines(gdTrace, (t) => evalGuadouActive(t), {
      step: (1.5 * Math.PI) / 180,
    });
    const Q = sampleTracePolylines(
      gdTrace,
      (t) => rotateScalePoint(gdCenter, evalGuadouActive(t), gdAlpha, gdScale),
      { step: (1.5 * Math.PI) / 180 },
    );
    return { P, Q };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, gdShowTrace, gdTrace, evalGuadouActive, gdAlpha, gdScale]);

  const makeTempHelpers = (info: Canvas2DPointerContext) => {
    const dummyCtx = { save() {}, restore() {} } as unknown as CanvasRenderingContext2D;
    return createDrawHelpers(dummyCtx, info.viewport, info.width, info.height, {
      isDark, background: '', gridMinor: '', gridMajor: '', axis: '', tickText: '', labelBg: '',
      primary: '', secondary: '', accentRose: '', accentEmerald: '', accentAmber: '', accentViolet: '', accentCyan: '', muted: '',
    });
  };

  const getHandles = useCallback((): Array<{ id: string; pt: Pt }> => {
    if (tab === 'drink_horse') return [{ id: 'dhA', pt: dhA }, { id: 'dhB', pt: dhB }, { id: 'dhP', pt: pt(dhPx, -1.0) }];
    if (tab === 'apollonius') return [{ id: 'apA', pt: apA }, { id: 'apB', pt: apB }];
    if (tab === 'inscribed_arc') return [{ id: 'iaA', pt: iaA }, { id: 'iaB', pt: iaB }];
    if (tab === 'polarization') return polCircleMode ? [{ id: 'polA', pt: polA }, { id: 'polB', pt: polB }] : [{ id: 'polA', pt: polA }, { id: 'polB', pt: polB }, { id: 'polP', pt: polP }];
    return [];
  }, [tab, dhA, dhB, dhPx, apA, apB, iaA, iaB, polA, polB, polP, polCircleMode]);

  const handlePointerDown = useCallback(
    (info: Canvas2DPointerContext) => {
      if (geoTools.tool !== 'select') return geoTools.handlePointerDown(info);
      const hit = hitTestHandle(info.screen, getHandles(), makeTempHelpers(info), 17);
      if (hit) {
        dragIdRef.current = hit;
        setHoverId(hit);
        setPlaying(false);
        return true;
      }
      return geoTools.handlePointerDown(info);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getHandles, isDark, geoTools],
  );

  const handlePointerMove = useCallback(
    (info: Canvas2DPointerContext) => {
      const id = dragIdRef.current;
      if (!id) { geoTools.handlePointerMove(info); return; }
      const w = { x: Number(info.world.x.toFixed(3)), y: Number(info.world.y.toFixed(3)) };
      if (id === 'dhA') setDhA({ x: w.x, y: Math.max(-0.6, w.y) });
      else if (id === 'dhB') setDhB({ x: w.x, y: Math.max(-0.6, w.y) });
      else if (id === 'dhP') setDhPx(Math.max(-4.5, Math.min(4.5, w.x)));
      else if (id === 'apA') setApA(w);
      else if (id === 'apB') setApB(w);
      else if (id === 'iaA') setIaA(w);
      else if (id === 'iaB') setIaB(w);
      else if (id === 'polA') setPolA(w);
      else if (id === 'polB') setPolB(w);
      else if (id === 'polP') setPolP(w);
    },
    [geoTools],
  );

  const handlePointerUp = useCallback(() => { dragIdRef.current = null; geoTools.handlePointerUp(); }, [geoTools]);

  const handlePointerHover = useCallback(
    (info: Canvas2DPointerContext | null) => {
      geoTools.handlePointerHover(info);
      if (!info || geoTools.tool !== 'select') { setHoverId(null); return; }
      setHoverId(hitTestHandle(info.screen, getHandles(), makeTempHelpers(info), 17));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getHandles, isDark, geoTools],
  );

  const drawMain = useCallback(
    (ctx: CanvasRenderingContext2D, vp: Viewport2D, helpers: DrawHelpers, width: number, height: number, showGrid: boolean) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y', showTicks: true });

      if (tab === 'drink_horse') {
        const P = pt(dhPx, -1.0);
        drawWorldInfiniteLine(helpers, vp, width, height, MIRROR_LINE, '#0891b2', 2.4);
        helpers.drawLabel('河岸 y = -1', 3.2, -1.0, '#0891b2', { offsetX: 0, offsetY: 14, font: MATH_CANVAS_FONT(11, 'bold') });
        helpers.drawSegment(dhB.x, dhB.y, dhRes.BPrime.x, dhRes.BPrime.y, theme.muted, 1.3, [4, 4]);
        drawWorldRightAngle(ctx, helpers, pt(dhB.x, -1.0), dhB, pt(dhB.x + 1, -1.0), theme.muted, 8);
        helpers.drawSegment(dhA.x, dhA.y, dhRes.BPrime.x, dhRes.BPrime.y, '#059669', 2, [6, 4]);
        helpers.drawPoint(dhRes.BPrime.x, dhRes.BPrime.y, '#059669', 5);
        helpers.drawLabel("B'", dhRes.BPrime.x, dhRes.BPrime.y, '#059669', { offsetX: 10, offsetY: 14, font: MATH_CANVAS_FONT(11, 'bold') });
        helpers.drawSegment(dhA.x, dhA.y, P.x, P.y, '#e11d48', 2.5);
        helpers.drawSegment(P.x, P.y, dhB.x, dhB.y, '#e11d48', 2.5);
        helpers.drawPoint(dhRes.optimalP.x, dhRes.optimalP.y, '#059669', 5.5);
        helpers.drawLabel('P*', dhRes.optimalP.x, dhRes.optimalP.y, '#059669', { offsetY: -14, align: 'center', font: MATH_CANVAS_FONT(12, 'bold') });
        drawDraggableHandle(ctx, helpers, dhA, theme.primary, 'A', { active: hoverId === 'dhA' });
        drawDraggableHandle(ctx, helpers, dhB, theme.primary, 'B', { active: hoverId === 'dhB' });
        drawDraggableHandle(ctx, helpers, P, '#e11d48', 'P', { active: hoverId === 'dhP', offsetY: 16 });
      } else if (tab === 'weighted') {
        if (wMode === 'hubugui') {
          drawWorldInfiniteLine(helpers, vp, width, height, { a: 0, b: 1, c: 0 }, '#0891b2', 2.2);
          drawWorldInfiniteLine(helpers, vp, width, height, hbRes.auxLine, '#7c3aed', 1.9, [6, 4]);
          helpers.drawSegment(hbRes.A.x, hbRes.A.y, hbRes.P.x, hbRes.P.y, '#e11d48', 2.4);
          helpers.drawSegment(hbRes.P.x, hbRes.P.y, hbRes.B.x, hbRes.B.y, '#2563eb', 2.1);
          helpers.drawSegment(hbRes.P.x, hbRes.P.y, hbRes.Q.x, hbRes.Q.y, '#7c3aed', 2.2, [4, 3]);
          helpers.drawSegment(hbRes.A.x, hbRes.A.y, hbRes.optQ.x, hbRes.optQ.y, '#059669', 2, [6, 4]);
          drawWorldRightAngle(ctx, helpers, hbRes.Q, hbRes.P, hbRes.B, '#7c3aed', 8);
          drawWorldAngleArc(ctx, helpers, hbRes.B, hbRes.P, hbRes.Q, '#7c3aed', { radiusPx: 26, label: `α = ${formatDegBadgeLabel(hbAlpha)}` });
          helpers.drawPoint(hbRes.A.x, hbRes.A.y, '#e11d48', 5); helpers.drawLabel('A', hbRes.A.x, hbRes.A.y, '#e11d48', { font: MATH_CANVAS_FONT(12, 'bold') });
          helpers.drawPoint(hbRes.B.x, hbRes.B.y, '#2563eb', 5); helpers.drawLabel('B', hbRes.B.x, hbRes.B.y, '#2563eb', { font: MATH_CANVAS_FONT(12, 'bold') });
          helpers.drawPoint(hbRes.P.x, hbRes.P.y, '#d97706', 5.8); helpers.drawLabel('P', hbRes.P.x, hbRes.P.y, '#d97706', { offsetY: -12, font: MATH_CANVAS_FONT(12, 'bold') });
          helpers.drawPoint(hbRes.Q.x, hbRes.Q.y, '#7c3aed', 4.5); helpers.drawLabel('Q', hbRes.Q.x, hbRes.Q.y, '#7c3aed', { offsetY: 14, font: MATH_CANVAS_FONT(11, 'bold') });
          helpers.drawPoint(hbRes.optP.x, hbRes.optP.y, '#059669', 5); helpers.drawLabel('P*', hbRes.optP.x, hbRes.optP.y, '#059669', { offsetY: 14, font: MATH_CANVAS_FONT(11, 'bold') });
        } else {
          drawWorldCircle(ctx, helpers, vp, amRes.O, amRes.r, { stroke: theme.primary, fill: 'rgba(37,99,235,0.06)', lineWidth: 2.2 });
          helpers.drawSegment(amRes.O.x, amRes.O.y, amRes.P.x, amRes.P.y, 'rgba(217,119,6,0.5)', 1.2, [4, 3]);
          drawWorldAngleArc(ctx, helpers, amRes.O, amRes.B, amRes.P, '#d97706', { radiusPx: 22, signedDirection: 'ccw', label: `θ = ${formatDegBadgeLabel(amTheta)}` });
          helpers.drawSegment(amRes.O.x, amRes.O.y, amRes.B.x, amRes.B.y, theme.muted, 1.4, [4, 3]);
          helpers.drawSegment(amRes.P.x, amRes.P.y, amRes.A.x, amRes.A.y, '#e11d48', 2.2);
          helpers.drawSegment(amRes.P.x, amRes.P.y, amRes.B.x, amRes.B.y, '#2563eb', 2.0, [4, 3]);
          helpers.drawSegment(amRes.P.x, amRes.P.y, amRes.C.x, amRes.C.y, '#7c3aed', 2.2);
          helpers.drawSegment(amRes.A.x, amRes.A.y, amRes.C.x, amRes.C.y, '#059669', 2.0, [6, 4]);
          helpers.drawPoint(amRes.O.x, amRes.O.y, theme.secondary, 4); helpers.drawLabel('O', amRes.O.x, amRes.O.y, theme.secondary, { offsetY: 14, font: MATH_CANVAS_FONT(11, 'bold') });
          helpers.drawPoint(amRes.A.x, amRes.A.y, '#e11d48', 5); helpers.drawLabel('A', amRes.A.x, amRes.A.y, '#e11d48', { font: MATH_CANVAS_FONT(12, 'bold') });
          helpers.drawPoint(amRes.B.x, amRes.B.y, '#2563eb', 5); helpers.drawLabel('B', amRes.B.x, amRes.B.y, '#2563eb', { font: MATH_CANVAS_FONT(12, 'bold') });
          helpers.drawPoint(amRes.C.x, amRes.C.y, '#7c3aed', 5.2); helpers.drawLabel('C (反演点)', amRes.C.x, amRes.C.y, '#7c3aed', { offsetY: 15, font: MATH_CANVAS_FONT(11, 'bold') });
          helpers.drawPoint(amRes.P.x, amRes.P.y, '#d97706', 5.8); helpers.drawLabel('P', amRes.P.x, amRes.P.y, '#d97706', { font: MATH_CANVAS_FONT(12, 'bold') });
          if (amRes.optP) {
            helpers.drawPoint(amRes.optP.x, amRes.optP.y, '#059669', 5); helpers.drawLabel('P*', amRes.optP.x, amRes.optP.y, '#059669', { offsetY: -12, font: MATH_CANVAS_FONT(11, 'bold') });
          }
        }
      } else if (tab === 'apollonius') {
        if (apRes.kind === 'circle') {
          drawWorldCircle(ctx, helpers, vp, apRes.center, apRes.radius, { stroke: 'rgba(124,58,237,0.35)', fill: 'rgba(124,58,237,0.06)', lineWidth: 1.5, dash: [5, 4] });
          helpers.drawPoint(apRes.center.x, apRes.center.y, '#7c3aed', 4.5);
          helpers.drawLabel('Oₖ', apRes.center.x, apRes.center.y, '#7c3aed', { offsetX: 6, offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
          const curApP = pointOnCircle(apRes.center, apRes.radius, apTheta);
          helpers.drawSegment(apRes.center.x, apRes.center.y, curApP.x, curApP.y, 'rgba(124,58,237,0.45)', 1.1, [4, 3]);
          drawWorldAngleArc(ctx, helpers, apRes.center, { x: apRes.center.x + 1, y: apRes.center.y }, curApP, '#7c3aed', { radiusPx: 20, signedDirection: 'ccw', label: `θ = ${formatDegBadgeLabel(apTheta)}` });
        } else {
          drawWorldInfiniteLine(helpers, vp, width, height, apRes.line, '#7c3aed', 2, [6, 4]);
        }
        if (apShowTrace) {
          for (const pl of apTracePolylines) helpers.drawPolyline(pl, '#7c3aed', 2.6);
        }
        const P = apRes.kind === 'circle' ? pointOnCircle(apRes.center, apRes.radius, apTheta) : pt(apRes.midpoint.x, Math.sin(apTheta) * 3.2);
        helpers.drawSegment(apA.x, apA.y, P.x, P.y, '#e11d48', 2);
        helpers.drawSegment(apB.x, apB.y, P.x, P.y, '#059669', 2);
        helpers.drawPoint(P.x, P.y, '#d97706', 6);
        helpers.drawLabel('P', P.x, P.y, '#d97706', { font: MATH_CANVAS_FONT(12, 'bold') });
        drawDraggableHandle(ctx, helpers, apA, theme.primary, 'A', { active: hoverId === 'apA' });
        drawDraggableHandle(ctx, helpers, apB, '#059669', 'B', { active: hoverId === 'apB' });
      } else if (tab === 'inscribed_arc' && iaCircle) {
        drawWorldCircle(ctx, helpers, vp, iaCircle.center, iaCircle.radius, { stroke: 'rgba(124,58,237,0.3)', lineWidth: 1.4, dash: [5, 4] });
        for (const pl of iaTracePolylines) helpers.drawPolyline(pl, '#7c3aed', 2.4);
        const P = pointOnCircle(iaCircle.center, iaCircle.radius, iaPPos);
        helpers.drawSegment(iaA.x, iaA.y, iaB.x, iaB.y, theme.primary, 2.6);
        helpers.drawSegment(P.x, P.y, iaA.x, iaA.y, '#059669', 2.1);
        helpers.drawSegment(P.x, P.y, iaB.x, iaB.y, '#059669', 2.1);
        const curAng = interiorAngle(P, iaA, iaB);
        drawWorldAngleArc(ctx, helpers, P, iaA, iaB, '#d97706', { radiusPx: 26, fill: 'rgba(217,119,6,0.16)', label: `θ = ${formatDegBadgeLabel(curAng)}` });
        helpers.drawPoint(P.x, P.y, '#d97706', 6); helpers.drawLabel('P', P.x, P.y, '#d97706', { font: MATH_CANVAS_FONT(12, 'bold') });
        drawDraggableHandle(ctx, helpers, iaA, theme.primary, 'A', { active: hoverId === 'iaA' });
        drawDraggableHandle(ctx, helpers, iaB, theme.primary, 'B', { active: hoverId === 'iaB' });
      } else if (tab === 'guadou') {
        if (gdPath === 'circle') {
          drawWorldCircle(ctx, helpers, vp, gdActiveCircleCenter, gdActiveCircleR, { stroke: 'rgba(37,99,235,0.35)', lineWidth: 1.5, dash: [5, 4] });
          const qCenter = rotateScalePoint(gdCenter, gdActiveCircleCenter, gdAlpha, gdScale);
          drawWorldCircle(ctx, helpers, vp, qCenter, gdActiveCircleR * gdScale, { stroke: 'rgba(225,29,72,0.3)', lineWidth: 1.5, dash: [5, 4] });
        } else {
          const p0 = pt(-0.6, -1.6); const p1 = pt(2.4, 2.2);
          helpers.drawSegment(p0.x, p0.y, p1.x, p1.y, 'rgba(37,99,235,0.38)', 1.8, [5, 4]);
          const q0 = rotateScalePoint(gdCenter, p0, gdAlpha, gdScale); const q1 = rotateScalePoint(gdCenter, p1, gdAlpha, gdScale);
          helpers.drawSegment(q0.x, q0.y, q1.x, q1.y, 'rgba(225,29,72,0.35)', 1.8, [5, 4]);
        }
        if (gdShowTrace) {
          for (const pl of gdTracePolylines.P) helpers.drawPolyline(pl, '#2563eb', 2.4);
          for (const pl of gdTracePolylines.Q) helpers.drawPolyline(pl, '#e11d48', 2.4);
        }
        const pPt = evalGuadouActive(gdParam);
        const qPt = rotateScalePoint(gdCenter, pPt, gdAlpha, gdScale);
        helpers.drawSegment(gdCenter.x, gdCenter.y, pPt.x, pPt.y, '#2563eb', 2);
        helpers.drawSegment(gdCenter.x, gdCenter.y, qPt.x, qPt.y, '#e11d48', 2);
        drawWorldAngleArc(ctx, helpers, gdCenter, pPt, qPt, '#d97706', { radiusPx: 34, fill: 'rgba(217,119,6,0.18)', label: `α = ${formatDegBadgeLabel(gdAlpha)}` });
        helpers.drawPoint(gdCenter.x, gdCenter.y, '#059669', 5.5); helpers.drawLabel('O (定点)', gdCenter.x, gdCenter.y, '#059669', { offsetX: -12, offsetY: 16, align: 'right', font: MATH_CANVAS_FONT(11, 'bold') });
        helpers.drawPoint(pPt.x, pPt.y, '#2563eb', 5.8); helpers.drawLabel('P (主动)', pPt.x, pPt.y, '#2563eb', { font: MATH_CANVAS_FONT(11, 'bold') });
        helpers.drawPoint(qPt.x, qPt.y, '#e11d48', 5.8); helpers.drawLabel('Q (从动)', qPt.x, qPt.y, '#e11d48', { font: MATH_CANVAS_FONT(11, 'bold') });
      } else if (tab === 'polarization') {
        if (polCircleMode && polExtrema) {
          drawWorldCircle(ctx, helpers, vp, polCircleCenter, polCircleRadius, { stroke: 'rgba(124,58,237,0.45)', lineWidth: 1.8, dash: [5, 4] });
          helpers.drawSegment(polCircleCenter.x, polCircleCenter.y, activePolP.x, activePolP.y, 'rgba(124,58,237,0.45)', 1.1, [3, 3]);
          drawWorldAngleArc(ctx, helpers, polCircleCenter, { x: polCircleCenter.x + 1, y: polCircleCenter.y }, activePolP, '#7c3aed', { radiusPx: 20, signedDirection: 'ccw', label: `θ = ${formatDegBadgeLabel(polCircleAngle)}` });
          helpers.drawPoint(polExtrema.pMin.x, polExtrema.pMin.y, '#059669', 5);
          helpers.drawLabel('P_min', polExtrema.pMin.x, polExtrema.pMin.y, '#059669', { offsetY: 14, font: MATH_CANVAS_FONT(11, 'bold') });
          helpers.drawPoint(polExtrema.pMax.x, polExtrema.pMax.y, '#e11d48', 5);
          helpers.drawLabel('P_max', polExtrema.pMax.x, polExtrema.pMax.y, '#e11d48', { offsetY: -12, font: MATH_CANVAS_FONT(11, 'bold') });
        }
        helpers.drawSegment(polA.x, polA.y, polB.x, polB.y, theme.primary, 2.4);
        helpers.drawVector(activePolP.x, activePolP.y, polA.x, polA.y, '#e11d48', 2.2);
        helpers.drawVector(activePolP.x, activePolP.y, polB.x, polB.y, '#0891b2', 2.2);
        helpers.drawSegment(activePolP.x, activePolP.y, polRes.M.x, polRes.M.y, '#059669', 2.4, [5, 3]);
        helpers.drawPoint(polRes.M.x, polRes.M.y, '#059669', 5);
        helpers.drawLabel('M (中点)', polRes.M.x, polRes.M.y, '#059669', { offsetY: 16, align: 'center', font: MATH_CANVAS_FONT(11, 'bold') });
        drawDraggableHandle(ctx, helpers, polA, theme.primary, 'A', { active: hoverId === 'polA' });
        drawDraggableHandle(ctx, helpers, polB, theme.primary, 'B', { active: hoverId === 'polB' });
        if (!polCircleMode) {
          drawDraggableHandle(ctx, helpers, polP, '#d97706', 'P', { active: hoverId === 'polP' });
        } else {
          helpers.drawPoint(activePolP.x, activePolP.y, '#d97706', 6);
          helpers.drawLabel('P', activePolP.x, activePolP.y, '#d97706', { font: MATH_CANVAS_FONT(12, 'bold') });
        }
      }

      geoTools.drawOverlay(ctx, vp, helpers, width, height);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      tab, wMode, dhA, dhB, dhPx, dhRes, hbRes, amRes,
      apA, apB, apRes, apTheta, apShowTrace, apTracePolylines,
      iaCircle, iaA, iaB, iaPPos, iaTracePolylines,
      gdPath, gdAlpha, gdScale, gdParam, gdShowTrace, gdTracePolylines, evalGuadouActive,
      polA, polB, polP, activePolP, polRes, polCircleMode, polExtrema, hoverId, geoTools,
    ],
  );

  const drawAreaLeft = useCallback(
    (ctx: CanvasRenderingContext2D, _vp: Viewport2D, helpers: DrawHelpers, _w: number, _h: number, showGrid: boolean) => {
      if (showGrid) helpers.drawGrid();
      drawWorldPolygon(ctx, helpers, polyCur.vertices, { stroke: helpers.theme.primary, fill: 'rgba(37,99,235,0.06)', lineWidth: 2 });
      drawWorldPolygon(ctx, helpers, [polyCur.vertices[0], polyCur.vertices[1], polyCur.P], { stroke: '#e11d48', fill: 'rgba(225,29,72,0.2)', lineWidth: 2.2 });
      helpers.drawPoint(polyCur.vertices[0].x, polyCur.vertices[0].y, '#2563eb', 5);
      helpers.drawLabel('A', polyCur.vertices[0].x, polyCur.vertices[0].y, '#2563eb', { offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
      helpers.drawPoint(polyCur.vertices[1].x, polyCur.vertices[1].y, '#2563eb', 5);
      helpers.drawLabel('B', polyCur.vertices[1].x, polyCur.vertices[1].y, '#2563eb', { offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
      helpers.drawPoint(polyCur.P.x, polyCur.P.y, '#e11d48', 6);
      helpers.drawLabel('P(t)', polyCur.P.x, polyCur.P.y, '#e11d48', { font: MATH_CANVAS_FONT(12, 'bold') });
    },
    [polyCur],
  );

  const drawAreaRight = useCallback(
    (_ctx: CanvasRenderingContext2D, _vp: Viewport2D, helpers: DrawHelpers, _w: number, _h: number, showGrid: boolean) => {
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 't', yLabel: 'S(t)', showTicks: true });
      helpers.drawPolyline(polyCurveSamples, '#7c3aed', 2.5);
      helpers.drawSegment(polyT, 0, polyT, polyCur.area, '#e11d48', 1.5, [4, 3]);
      helpers.drawPoint(polyT, polyCur.area, '#e11d48', 6);
      helpers.drawLabel(`S=${polyCur.area.toFixed(2)}`, polyT, polyCur.area, '#e11d48', { offsetY: -12, font: MATH_CANVAS_FONT(11, 'bold') });
    },
    [polyCurveSamples, polyT, polyCur.area],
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
                { id: 'weighted', label: '胡不归与阿氏圆最值' },
                { id: 'apollonius', label: '阿波罗尼斯圆' },
                { id: 'inscribed_arc', label: '定弦定角(隐圆)' },
                { id: 'guadou', label: '瓜豆原理' },
                { id: 'area_func', label: '动点面积双视图' },
                { id: 'polarization', label: '极化恒等式' },
              ] as const
            ).map((t) => (
              <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${tab === t.id ? 'bg-[var(--accent)] text-white shadow-sm' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'}`}>
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'area_func' ? (
            <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--border-subtle)] md:grid-cols-2 md:divide-x md:divide-y-0">
              <div className="flex min-h-[260px] flex-col">
                <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  多边形边界动点 P(t) · 进度 {(polyT * 100).toFixed(0)}%
                </div>
                <div className="relative min-h-[220px] flex-1">
                  <Canvas2D initialViewport={AREA_LEFT_VP} isDark={isDark} onDraw={drawAreaLeft} toolbarExtra={
                    <button type="button" onClick={() => { if (!playing && polyT >= 0.999) setPolyT(0); setPlaying((p) => !p); }} className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${playing ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'}`}>
                      {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {playing ? '暂停' : '播放'}
                    </button>
                  } />
                </div>
              </div>
              <div className="flex min-h-[260px] flex-col">
                <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  分段面积函数 S(t) = {polyCur.area.toFixed(3)}
                </div>
                <div className="relative min-h-[220px] flex-1">
                  <Canvas2D initialViewport={AREA_RIGHT_VP} isDark={isDark} onDraw={drawAreaRight} />
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="relative min-h-[340px] flex-1">
                <Canvas2D
                  key={tab === 'guadou' ? 'guadou-vp' : 'default-vp'}
                  initialViewport={tab === 'guadou' ? GUADOU_VP : DEFAULT_VP}
                  isDark={isDark}
                  onDraw={drawMain}
                  onCustomPointerDown={handlePointerDown}
                  onCustomPointerMove={handlePointerMove}
                  onCustomPointerUp={handlePointerUp}
                  onPointerHover={handlePointerHover}
                  canvasCursor={geoTools.tool !== 'select' ? 'crosshair' : dragIdRef.current ? 'grabbing' : hoverId ? 'grab' : undefined}
                  testId="moving-locus-canvas"
                  toolbarExtra={
                    (tab !== 'polarization' || polCircleMode) ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (!playing && tab === 'apollonius' && apTheta >= Math.PI * 2 - 1e-4) { setApTheta(0); setApTrace(createEmptyTrace()); }
                          if (!playing && tab === 'guadou' && gdParam >= Math.PI * 2 - 1e-4) { setGdParam(0); setGdTrace(createEmptyTrace()); }
                          if (!playing && tab === 'inscribed_arc' && iaPPos >= Math.PI * 2 - 1e-4) { setIaPPos(0); setIaTrace(createEmptyTrace()); }
                          if (!playing && tab === 'weighted' && wMode === 'apollonius_min' && amTheta >= Math.PI * 2 - 1e-4) setAmTheta(0);
                          if (!playing && tab === 'polarization' && polCircleAngle >= Math.PI * 2 - 1e-4) setPolCircleAngle(0);
                          setPlaying((p) => !p);
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${playing ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'}`}
                      >
                        {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                        {playing ? '暂停' : tab === 'drink_horse' ? '寻优' : '扫描'}
                      </button>
                    ) : undefined
                  }
                />
              </div>
              <GeometryToolbar controller={geoTools} />
            </>
          )}
        </div>
      }
      controls={
        tab === 'drink_horse' ? (
          <>
            <SliderControl id="dh-px" label="河岸动点横坐标" symbol={<span>x<sub>P</sub></span>} value={dhPx} min={-4.5} max={4.5} step={0.05} valueLabel={dhPx.toFixed(2)} accentColor="#e11d48" onEditStart={() => setPlaying(false)} onChange={(v) => { setPlaying(false); setDhPx(v); }} />
            <button type="button" onClick={() => { setPlaying(false); setDhPx(dhRes.optimalP.x); }} className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]">一键拉直定位最优点 P*</button>
          </>
        ) : tab === 'weighted' ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => setWMode('hubugui')} className={`rounded-lg border py-1.5 text-xs font-medium ${wMode === 'hubugui' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>胡不归</button>
              <button type="button" onClick={() => setWMode('apollonius_min')} className={`rounded-lg border py-1.5 text-xs font-medium ${wMode === 'apollonius_min' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>阿氏圆加权最值</button>
            </div>
            {wMode === 'hubugui' ? (
              <>
                <SliderControl id="hb-alpha" label="辅助线倾角" symbol="α" value={hbAlpha} min={Math.PI / 18} max={(75 * Math.PI) / 180} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(hbAlpha)} editValue={radToDeg(hbAlpha)} editMin={10} editMax={75} editDecimals={0} onCommitEdit={(deg) => setHbAlpha(degToRad(deg))} onCommitPiRad={setHbAlpha} valueExtra={<MathFormula latex={formatDegAndRadLatex(hbAlpha, { degDecimals: 0 })} className="text-[11px]" />} onChange={setHbAlpha} />
                <SliderControl id="hb-px" label="路上动点位置" symbol={<span>x<sub>P</sub></span>} value={hbPx} min={-4.0} max={2.5} step={0.05} valueLabel={hbPx.toFixed(2)} onChange={setHbPx} />
                <button type="button" onClick={() => setHbPx(hbRes.optP.x)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs hover:bg-[var(--bg-hover)]">定位垂足最优点 P*</button>
              </>
            ) : (
              <>
                <SliderControl id="am-theta" label="圆上动点 P 极角" symbol="θ" value={amTheta} min={0} max={Math.PI * 2} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(amTheta)} editValue={radToDeg(amTheta)} editMin={0} editMax={360} editDecimals={0} onEditStart={() => setPlaying(false)} onCommitEdit={(deg) => { setPlaying(false); setAmTheta(degToRad(deg)); }} onCommitPiRad={(rad) => { setPlaying(false); setAmTheta(Math.max(0, Math.min(Math.PI * 2, rad))); }} valueExtra={<MathFormula latex={formatDegAndRadLatex(amTheta, { degDecimals: 0 })} className="text-[11px]" />} onChange={(v) => { setPlaying(false); setAmTheta(v); }} />
                <SliderControl id="am-bx" label="圆外点 B 横坐标" symbol={<span>x<sub>B</sub></span>} value={amB.x} min={1.2} max={4.8} step={0.1} valueLabel={amB.x.toFixed(1)} onChange={(v) => setAmB(pt(v, 0))} />
              </>
            )}
          </>
        ) : tab === 'apollonius' ? (
          <>
            <SliderControl id="ap-k" label="距离比值" symbol="k = PA/PB" value={apK} min={0.4} max={3.0} step={0.05} valueLabel={apK.toFixed(2)} accentColor="#7c3aed" onChange={setApK} />
            <div className="flex gap-1.5">
              {[0.5, 1.0, 2.0].map((k) => (
                <button key={k} type="button" onClick={() => setApK(k)} className={`flex-1 rounded-lg border py-1 text-xs font-medium ${Math.abs(apK - k) < 0.01 ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>k = {k}</button>
              ))}
            </div>
            <SliderControl id="ap-theta" label="扫描参数角" symbol="θ" value={apTheta} min={0} max={Math.PI * 2} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(apTheta)} editValue={radToDeg(apTheta)} editMin={0} editMax={360} editDecimals={0} onEditStart={() => setPlaying(false)} onCommitEdit={(deg) => { setPlaying(false); setApTheta(degToRad(deg)); }} onCommitPiRad={(rad) => { setPlaying(false); setApTheta(Math.max(0, Math.min(Math.PI * 2, rad))); }} valueExtra={<MathFormula latex={formatDegAndRadLatex(apTheta, { degDecimals: 0 })} className="text-[11px]" />} onChange={(v) => { setPlaying(false); setApTheta(v); }} />
            <div className="flex items-center justify-between text-xs">
              <label className="flex cursor-pointer items-center gap-1.5"><input type="checkbox" checked={apShowTrace} onChange={(e) => setApShowTrace(e.target.checked)} className="accent-[var(--accent)]" /> 轨迹留痕</label>
              <button type="button" onClick={() => setApTrace(createEmptyTrace())} className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] hover:bg-[var(--bg-hover)]"><Trash2 className="h-3 w-3" /> 清空</button>
            </div>
          </>
        ) : tab === 'inscribed_arc' ? (
          <>
            <SliderControl id="ia-theta" label="定角 ∠APB" symbol="θ" value={iaTheta} min={Math.PI / 12} max={(150 * Math.PI) / 180} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(iaTheta)} editValue={radToDeg(iaTheta)} editMin={15} editMax={150} editDecimals={0} onCommitEdit={(deg) => setIaTheta(degToRad(deg))} onCommitPiRad={setIaTheta} valueExtra={<MathFormula latex={formatDegAndRadLatex(iaTheta, { degDecimals: 0 })} className="text-[11px]" />} onChange={setIaTheta} />
            <SliderControl id="ia-pos" label="弧上动点 P 极角" symbol="φ" value={iaPPos} min={0} max={Math.PI * 2} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(iaPPos)} editValue={radToDeg(iaPPos)} editMin={0} editMax={360} editDecimals={0} onEditStart={() => setPlaying(false)} onCommitEdit={(deg) => { setPlaying(false); setIaPPos(degToRad(deg)); }} onCommitPiRad={(rad) => { setPlaying(false); setIaPPos(Math.max(0, Math.min(Math.PI * 2, rad))); }} valueExtra={<MathFormula latex={formatDegAndRadLatex(iaPPos, { degDecimals: 0 })} className="text-[11px]" />} onChange={(v) => { setPlaying(false); setIaPPos(v); }} />
          </>
        ) : tab === 'guadou' ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => setGdPath('circle')} className={`rounded-lg border py-1.5 text-xs font-medium ${gdPath === 'circle' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>主动点沿圆</button>
              <button type="button" onClick={() => setGdPath('line')} className={`rounded-lg border py-1.5 text-xs font-medium ${gdPath === 'line' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>主动点沿直线</button>
            </div>
            <SliderControl id="gd-alpha" label="旋转角" symbol="α" value={gdAlpha} min={-Math.PI} max={Math.PI} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(gdAlpha)} editValue={radToDeg(gdAlpha)} editMin={-180} editMax={180} editDecimals={0} onCommitEdit={(deg) => setGdAlpha(degToRad(deg))} onCommitPiRad={setGdAlpha} valueExtra={<MathFormula latex={formatDegAndRadLatex(gdAlpha, { degDecimals: 0 })} className="text-[11px]" />} onChange={setGdAlpha} />
            <SliderControl id="gd-scale" label="位似缩放比" symbol="k" value={gdScale} min={0.5} max={2.0} step={0.05} valueLabel={gdScale.toFixed(2)} accentColor="#e11d48" onChange={setGdScale} />
            <SliderControl id="gd-param" label="主动点进度" symbol="θ" value={gdParam} min={0} max={Math.PI * 2} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(gdParam)} editValue={radToDeg(gdParam)} editMin={0} editMax={360} editDecimals={0} onEditStart={() => setPlaying(false)} onCommitEdit={(deg) => { setPlaying(false); setGdParam(degToRad(deg)); }} onCommitPiRad={(rad) => { setPlaying(false); setGdParam(Math.max(0, Math.min(Math.PI * 2, rad))); }} valueExtra={<MathFormula latex={formatDegAndRadLatex(gdParam, { degDecimals: 0 })} className="text-[11px]" />} onChange={(v) => { setPlaying(false); setGdParam(v); }} />
            <div className="flex items-center justify-between text-xs">
              <label className="flex cursor-pointer items-center gap-1.5"><input type="checkbox" checked={gdShowTrace} onChange={(e) => setGdShowTrace(e.target.checked)} className="accent-[var(--accent)]" /> 双轨迹留痕</label>
              <button type="button" onClick={() => setGdTrace(createEmptyTrace())} className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] hover:bg-[var(--bg-hover)]"><Trash2 className="h-3 w-3" /> 清空</button>
            </div>
          </>
        ) : tab === 'area_func' ? (
          <>
            <div className="grid grid-cols-3 gap-1.5">
              {([{ id: 'rectangle', label: '矩形' }, { id: 'trapezoid', label: '梯形' }, { id: 'triangle', label: '三角形' }] as const).map((s) => (
                <button key={s.id} type="button" onClick={() => setPolyShape(s.id)} className={`rounded-lg border py-1.5 text-xs font-medium ${polyShape === s.id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>
                  {s.label}
                </button>
              ))}
            </div>
            <SliderControl id="poly-t" label="动点进度" symbol="t" value={polyT} min={0} max={1} step={0.01} valueLabel={`${(polyT * 100).toFixed(0)}%`} onEditStart={() => setPlaying(false)} onChange={(v) => { setPlaying(false); setPolyT(v); }} />
          </>
        ) : (
          <>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-medium">
              <input type="checkbox" checked={polCircleMode} onChange={(e) => setPolCircleMode(e.target.checked)} className="accent-[var(--accent)]" />
              <span>圆上动点最值模式（P 沿圆滑动）</span>
            </label>
            {polCircleMode && (
              <SliderControl id="pol-cang" label="圆上动点极角" symbol="θ" value={polCircleAngle} min={0} max={Math.PI * 2} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(polCircleAngle)} editValue={radToDeg(polCircleAngle)} editMin={0} editMax={360} editDecimals={0} onEditStart={() => setPlaying(false)} onCommitEdit={(deg) => { setPlaying(false); setPolCircleAngle(degToRad(deg)); }} onCommitPiRad={(rad) => { setPlaying(false); setPolCircleAngle(Math.max(0, Math.min(Math.PI * 2, rad))); }} valueExtra={<MathFormula latex={formatDegAndRadLatex(polCircleAngle, { degDecimals: 0 })} className="text-[11px]" />} onChange={(v) => { setPlaying(false); setPolCircleAngle(v); }} />
            )}
          </>
        )
      }
      formulas={
        tab === 'drink_horse' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={`|PA| + |PB| = ${curDhSum.toFixed(3)}`} displayMode />
              <MathFormula latex={`|AB'| = ${dhRes.minSum.toFixed(3)}`} displayMode />
            </div>
            <div className="text-center font-mono text-[11px] text-emerald-600 dark:text-emerald-400">差值 = {(curDhSum - dhRes.minSum).toFixed(4)}</div>
          </div>
        ) : tab === 'weighted' ? (
          wMode === 'hubugui' ? (
            <div className="space-y-2 text-xs">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                <MathFormula latex={`|PQ| = \\sin\\alpha\\cdot|PB| = ${hbRes.pq.toFixed(3)}\\ (k=${hbRes.k.toFixed(3)})`} displayMode />
                <MathFormula latex={`|PA| + k|PB| = ${hbRes.weightedCurrent.toFixed(3)} \\ge ${hbRes.weightedMin.toFixed(3)}`} displayMode />
              </div>
              <div className="text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400">恒等误差 ||PQ| − k|PB|| = {formatZeroSafeResidual(hbRes.identityResidual)}</div>
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                <MathFormula latex={`|OC|\\cdot|OB| = r^2 = ${(amRes.r * amRes.r).toFixed(2)},\\quad k = \\frac{r}{|OB|} = ${amRes.k.toFixed(3)}`} displayMode />
                <MathFormula latex={`k|PB| = |PC| = ${amRes.pc.toFixed(3)}`} displayMode />
                <MathFormula latex={`|PA| + k|PB| = ${amRes.weightedCurrent.toFixed(3)} \\ge |AC| = ${amRes.weightedMin.toFixed(3)}`} displayMode />
              </div>
              <div className="text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400">相似误差 |k|PB| − |PC|| = {formatZeroSafeResidual(amRes.similarityResidual)}</div>
            </div>
          )
        ) : tab === 'apollonius' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2"><MathFormula latex={`\\frac{|PA|}{|PB|} = ${apK.toFixed(2)}`} displayMode /></div>
            {apRes.kind === 'line' ? <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-amber-800 dark:text-amber-200">k = 1 特例：轨迹退化为 AB 的<strong>垂直平分线</strong>。</div> : <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-center font-mono text-[11px]">圆心 ({apRes.center.x.toFixed(2)}, {apRes.center.y.toFixed(2)}) · 半径 r = {apRes.radius.toFixed(3)}</div>}
          </div>
        ) : tab === 'inscribed_arc' ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
            <MathFormula latex={`\\angle APB = ${formatDegAndRadLatex(iaTheta, { degDecimals: 0 })}`} displayMode />
            <MathFormula latex={`R = \\frac{|AB|}{2\\sin\\theta} = ${iaCircle ? iaCircle.radius.toFixed(3) : '—'}`} displayMode />
          </div>
        ) : tab === 'guadou' ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
            <MathFormula latex={`\\frac{|OQ|}{|OP|} = ${gdScale.toFixed(2)},\\quad \\angle POQ = ${formatDegAndRadLatex(gdAlpha, { degDecimals: 0 })}`} displayMode />
          </div>
        ) : tab === 'area_func' ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-center">
            <MathFormula latex={`S_{\\triangle ABP}(${polyT.toFixed(2)}) = ${polyCur.area.toFixed(3)}`} displayMode />
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={`\\overrightarrow{PA}\\cdot\\overrightarrow{PB} = |PM|^2 - \\frac{1}{4}|AB|^2 = ${polRes.dot.toFixed(3)}`} displayMode />
            </div>
            {polCircleMode && polExtrema && (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 font-mono text-[11px] text-emerald-700 dark:text-emerald-300 space-y-0.5">
                <div>|PM|<sub>min</sub> = {polExtrema.pmMin.toFixed(3)} → 最小点积 = {polExtrema.dotMin.toFixed(3)}</div>
                <div>|PM|<sub>max</sub> = {polExtrema.pmMax.toFixed(3)} → 最大点积 = {polExtrema.dotMax.toFixed(3)}</div>
              </div>
            )}
          </div>
        )
      }
      intuition={
        <p>
          <strong>胡不归</strong>借正弦构造垂线段化加权折线为垂距；<strong>阿氏圆加权最值</strong>借反演相似点 <MathFormula latex="C" />（<MathFormula latex="|OC|\cdot|OB|=r^2" />）将 <MathFormula latex="k|PB|" /> 替换为 <MathFormula latex="|PC|" />；<strong>定弦定角</strong>由同弧圆周角恒等生成隐圆。
        </p>
      }
    />
  );
}
