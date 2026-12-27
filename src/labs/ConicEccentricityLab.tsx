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
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import { createDrawHelpers, MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import type { ConstraintSpec, SnapAnchor } from '../engines/canvas2d/geometry2d';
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
  computeConicGeometry,
  computeConicVerification,
  sampleConicBranches,
} from '../math/conics';
import {
  computeFocalTriangle,
  computeMongeCircle,
  computeOpticalReflection,
  computeParabolaFocalChord,
  computePolarCrossChordConstruction,
  computePolarFixedPointForVerticalLine,
  computePolarLine,
  computeThirdDefinition,
  intersectLineWithConic,
  sampleStandardConic,
  type WorkshopConicKind,
} from '../math/conicsWorkshop';
import {
  formatConicEquationLatex,
  formatExactCoordLatex,
  formatExactLatex,
  isExactRadicalOrFraction,
} from '../math/exactSymbolic';
import {
  createEmptyTrace,
  recordTraceStep,
  sampleTracePolylines,
  type LocusTraceState,
} from '../math/locusTrace';
import type { Pt } from '../math/planeGeometry';

type WorkshopTab =
  | 'eccentricity'
  | 'focal_triangle'
  | 'chord_midpoint'
  | 'parabola_focal'
  | 'optics_polar'
  | 'monge_circle'
  | 'free_draw';

const DEFAULT_VIEWPORT: Viewport2D = { centerX: 0.4, centerY: 0, scaleX: 54, scaleY: 54 };
const WORKSHOP_VP: Viewport2D = { centerX: 0, centerY: 0, scaleX: 72, scaleY: 72 };
const RESERVED_LABELS = ['P', 'H', 'C', 'F₁', 'F₂', 'F', 'A', 'B', 'D', 'M', 'T₁', 'T₂', 'P₀', 'Q', 'R', 'O', 'Pₐ'];

const E_PRESETS: Array<{ label: string; value: number }> = [
  { label: '圆 (0)', value: 0 },
  { label: '椭圆 (0.6)', value: 0.6 },
  { label: '抛物线 (1)', value: 1.0 },
  { label: '双曲线 (1.5)', value: 1.5 },
];

export default function ConicEccentricityLab() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<WorkshopTab>('eccentricity');

  // Tab 1: Eccentricity Evolution
  const [eccentricity, setEccentricity] = useState<number>(0.6);
  const [semiLatus, setSemiLatus] = useState<number>(1.8);
  const [pointAngle, setPointAngle] = useState<number>((50 * Math.PI) / 180);
  const [showDirectrix, setShowDirectrix] = useState<boolean>(true);
  const [showAsymptotes, setShowAsymptotes] = useState<boolean>(true);
  const [showVerification, setShowVerification] = useState<boolean>(true);
  const [playing, setPlaying] = useState<boolean>(false);

  // Shared Workshop Standard Conic Parameters
  // Focal triangle defaults to a = 2, b = 1 (max angle 120°, perimeter 4+2√3, area √3)
  const [wKind, setWKind] = useState<WorkshopConicKind>('ellipse');
  const [aParam, setAParam] = useState<number>(2.0);
  const [bParam, setBParam] = useState<number>(1.0);
  const [pParam, setPParam] = useState<number>(1.6);
  const userEditedABRef = useRef<boolean>(false);
  const appliedPolarDefaultRef = useRef<boolean>(false);

  // Tab 2: Focal triangle
  const [ftAngle, setFtAngle] = useState<number>(Math.PI / 2);

  // Tab 3: Chord & midpoint-chord (+ Third Definition toggle)
  const [lineK, setLineK] = useState<number>(0.5);
  const [lineM, setLineM] = useState<number>(0.4);
  const [showThirdDef, setShowThirdDef] = useState<boolean>(false);
  const [tdParamA, setTdParamA] = useState<number>(Math.PI / 6);
  const [tdParamP, setTdParamP] = useState<number>((2 * Math.PI) / 3);

  // Tab 4: Parabola focal chord
  const [pfAngle, setPfAngle] = useState<number>(Math.PI / 3);

  // Tab 5: Optics & Pole-Polar (+ Cross-chord construction + 定点问题)
  const [opMode, setOpMode] = useState<'optics' | 'polar'>('optics');
  const [opAngle, setOpAngle] = useState<number>(Math.PI / 4);
  const [pole, setPole] = useState<Pt>({ x: 0.7, y: 0.4 });
  const [polarSlideMode, setPolarSlideMode] = useState<'free' | 'line'>('free');
  const [slideLineX, setSlideLineX] = useState<number>(-1.5 * Math.SQRT2); // -3√2/2 for a=√3, b=1
  const [slideY, setSlideY] = useState<number>(1.2);
  const [showCrossChord, setShowCrossChord] = useState<boolean>(false);
  const [ccAngle1, setCcAngle1] = useState<number>((25 * Math.PI) / 180);
  const [ccAngle2, setCcAngle2] = useState<number>((115 * Math.PI) / 180);
  const [ccStep, setCcStep] = useState<'all' | 'chords' | 'intersect' | 'polar'>('all');

  // Tab 6: Monge circle (interval-merged trace prevents ghosting & chord polygons)
  const [mgAngle, setMgAngle] = useState<number>(Math.PI / 4);
  const [mgTrace, setMgTrace] = useState<LocusTraceState>(() => createEmptyTrace());
  const [mgShowTrace, setMgShowTrace] = useState<boolean>(true);

  const [hoverId, setHoverId] = useState<string | null>(null);
  const dragIdRef = useRef<string | null>(null);

  const safeA = wKind === 'ellipse' ? Math.max(aParam, bParam + 0.25) : aParam;
  const safeB = wKind === 'ellipse' ? Math.min(bParam, safeA - 0.25) : bParam;
  const focalC =
    wKind === 'ellipse'
      ? Math.sqrt(Math.max(0, safeA * safeA - safeB * safeB))
      : Math.sqrt(safeA * safeA + safeB * safeB);
  const directrixXStd =
    wKind === 'parabola' ? -pParam * 0.5 : -((safeA * safeA) / Math.max(0.1, focalC));

  const activePole: Pt = polarSlideMode === 'line' ? { x: slideLineX, y: slideY } : pole;

  // Apply classic a=√3, b=1 & left directrix x=-3√2/2 on FIRST entry to polar mode if user hasn't manually edited a/b
  const enterPolarMode = useCallback(() => {
    setPlaying(false);
    setOpMode('polar');
    if (!appliedPolarDefaultRef.current && !userEditedABRef.current) {
      appliedPolarDefaultRef.current = true;
      setWKind('ellipse');
      setAParam(Math.sqrt(3));
      setBParam(1);
      setSlideLineX(-1.5 * Math.SQRT2);
      setPole({ x: 0.7, y: 0.4 });
    }
  }, []);

  useEffect(() => {
    setMgTrace(createEmptyTrace());
  }, [wKind, safeA, safeB, pParam, tab]);

  useEffect(() => {
    setPlaying(false);
  }, [tab]);

  // Unified animation loop
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (tab === 'eccentricity') {
        setPointAngle((prev) => {
          const next = prev + dt * 0.85;
          return next > Math.PI ? next - Math.PI * 2 : next;
        });
      } else if (tab === 'focal_triangle') {
        setFtAngle((prev) => {
          const next = prev + dt * 0.85;
          if (next >= Math.PI * 2) {
            setPlaying(false);
            return Math.PI * 2;
          }
          return next;
        });
      } else if (tab === 'optics_polar' && opMode === 'optics') {
        setOpAngle((prev) => {
          const next = prev + dt * 0.75;
          if (next >= Math.PI * 2) {
            setPlaying(false);
            return Math.PI * 2;
          }
          return next;
        });
      } else if (tab === 'optics_polar' && opMode === 'polar' && polarSlideMode === 'line') {
        setSlideY((prev) => {
          const next = prev + dt * 1.4;
          if (next >= 3.2) {
            setPlaying(false);
            return 3.2;
          }
          return next;
        });
      } else if (tab === 'monge_circle') {
        setMgAngle((prev) => {
          const next = prev + dt * 0.9;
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
  }, [playing, tab, opMode, polarSlideMode]);

  const conic = useMemo(() => computeConicGeometry(semiLatus, eccentricity), [semiLatus, eccentricity]);
  const branches = useMemo(() => sampleConicBranches(semiLatus, eccentricity, 48, 720), [semiLatus, eccentricity]);
  const verification = useMemo(() => computeConicVerification(semiLatus, eccentricity, pointAngle), [semiLatus, eccentricity, pointAngle]);

  const stdBranches = useMemo(() => sampleStandardConic(wKind, safeA, safeB, pParam, 14), [wKind, safeA, safeB, pParam]);
  const focalTri = useMemo(
    () => computeFocalTriangle(wKind === 'hyperbola' ? 'hyperbola' : 'ellipse', safeA, safeB, ftAngle),
    [wKind, safeA, safeB, ftAngle],
  );
  const chordRes = useMemo(() => intersectLineWithConic(wKind, safeA, safeB, pParam, lineK, lineM), [wKind, safeA, safeB, pParam, lineK, lineM]);
  const thirdDef = useMemo(
    () => computeThirdDefinition(wKind === 'hyperbola' ? 'hyperbola' : 'ellipse', safeA, safeB, tdParamA, tdParamP),
    [wKind, safeA, safeB, tdParamA, tdParamP],
  );
  const midpointLocusPts = useMemo(() => {
    const pts: Pt[] = [];
    for (let m = -5.5; m <= 5.5; m += 0.2) {
      const r = intersectLineWithConic(wKind, safeA, safeB, pParam, lineK, m);
      if (r.relation === 'secant' && r.midpoint) pts.push(r.midpoint);
    }
    return pts;
  }, [wKind, safeA, safeB, pParam, lineK]);

  const paraFocal = useMemo(() => computeParabolaFocalChord(pParam, pfAngle), [pParam, pfAngle]);
  const optical = useMemo(() => computeOpticalReflection(wKind, safeA, safeB, pParam, opAngle), [wKind, safeA, safeB, pParam, opAngle]);
  const polarRes = useMemo(() => computePolarLine(wKind, safeA, safeB, pParam, activePole), [wKind, safeA, safeB, pParam, activePole]);
  const polarFixed = useMemo(
    () => computePolarFixedPointForVerticalLine(wKind, safeA, safeB, pParam, slideLineX),
    [wKind, safeA, safeB, pParam, slideLineX],
  );
  const crossChord = useMemo(
    () =>
      showCrossChord && tab === 'optics_polar' && opMode === 'polar'
        ? computePolarCrossChordConstruction(wKind, safeA, safeB, pParam, activePole, ccAngle1, ccAngle2)
        : null,
    [showCrossChord, tab, opMode, wKind, safeA, safeB, pParam, activePole, ccAngle1, ccAngle2],
  );
  const mongeRes = useMemo(() => computeMongeCircle(wKind, safeA, safeB, pParam, mgAngle), [wKind, safeA, safeB, pParam, mgAngle]);

  useEffect(() => {
    if (tab !== 'monge_circle' || !mgShowTrace) return;
    setMgTrace((prev) =>
      recordTraceStep(prev, mgAngle, {
        periodic: true,
        seedHalfSpan: (1.5 * Math.PI) / 180,
      }),
    );
  }, [tab, mgShowTrace, mgAngle]);

  const mgTracePolylines = useMemo(() => {
    if (tab !== 'monge_circle' || !mgShowTrace || mgTrace.intervals.length === 0) return [];
    return sampleTracePolylines(
      mgTrace,
      (theta) => computeMongeCircle(wKind, safeA, safeB, pParam, theta).intersection,
      { step: (1.5 * Math.PI) / 180, maxJump: 2.8 },
    );
  }, [tab, mgShowTrace, mgTrace, wKind, safeA, safeB, pParam]);

  // Active curve constraint (INCLUDES polar_conic on Tab 1!) & snap anchors for 3-tier GeoGebra snapping
  const activeCurves: ConstraintSpec[] = useMemo(() => {
    if (tab === 'eccentricity') {
      return [{ kind: 'polar_conic', id: 'polar-conic-main', label: conic.label, p: semiLatus, e: eccentricity }];
    }
    if (tab === 'parabola_focal' || wKind === 'parabola') {
      return [{ kind: 'parabola', id: 'std-parabola', label: '抛物线', p: pParam }];
    }
    if (wKind === 'hyperbola') {
      return [{ kind: 'hyperbola', id: 'std-hyperbola', label: '双曲线', a: safeA, b: safeB }];
    }
    return [{ kind: 'ellipse', id: 'std-ellipse', label: '椭圆', a: safeA, b: safeB }];
  }, [tab, conic.label, semiLatus, eccentricity, wKind, safeA, safeB, pParam]);

  const snapAnchors: SnapAnchor[] = useMemo(() => {
    if (tab === 'eccentricity') {
      const list: SnapAnchor[] = [{ id: 'e-f1', label: 'F₁', pt: conic.focus1 }];
      if (conic.focus2) list.push({ id: 'e-f2', label: 'F₂', pt: conic.focus2 });
      if (conic.center && conic.kind !== 'circle') list.push({ id: 'e-c', label: 'C', pt: conic.center });
      conic.vertices.forEach((v, idx) => list.push({ id: `e-v${idx}`, label: `V${idx + 1}`, pt: v }));
      return list;
    }
    if (wKind === 'parabola') {
      return [
        { id: 'p-f', label: 'F', pt: { x: pParam * 0.5, y: 0 } },
        { id: 'p-o', label: 'O', pt: { x: 0, y: 0 } },
        { id: 'p-l1', label: 'L₁', pt: { x: pParam * 0.5, y: pParam } },
        { id: 'p-l2', label: 'L₂', pt: { x: pParam * 0.5, y: -pParam } },
      ];
    }
    if (wKind === 'hyperbola') {
      return [
        { id: 'c-o', label: 'O', pt: { x: 0, y: 0 } },
        { id: 'c-f1', label: 'F₁', pt: { x: -focalC, y: 0 } },
        { id: 'c-f2', label: 'F₂', pt: { x: focalC, y: 0 } },
        { id: 'c-vx1', label: 'A₁', pt: { x: -safeA, y: 0 } },
        { id: 'c-vx2', label: 'A₂', pt: { x: safeA, y: 0 } },
      ];
    }
    // Ellipse: stable semantic anchor IDs for all 4 vertices, center, and both foci
    return [
      { id: 'c-o', label: 'O', pt: { x: 0, y: 0 } },
      { id: 'c-f1', label: 'F₁', pt: { x: -focalC, y: 0 } },
      { id: 'c-f2', label: 'F₂', pt: { x: focalC, y: 0 } },
      { id: 'c-vx1', label: 'A₁', pt: { x: -safeA, y: 0 } },
      { id: 'c-vx2', label: 'A₂', pt: { x: safeA, y: 0 } },
      { id: 'c-vy1', label: 'B₁', pt: { x: 0, y: -safeB } },
      { id: 'c-vy2', label: 'B₂', pt: { x: 0, y: safeB } },
    ];
  }, [tab, conic, wKind, pParam, focalC, safeA, safeB]);

  const geoTools = useGeometry2DTools({
    anchors: snapAnchors,
    curves: activeCurves,
    reservedLabels: RESERVED_LABELS,
    resetKey: `${tab}-${opMode}`,
  });

  useSceneBridge('conic-eccentricity', {
    captureState: () => ({
      tab,
      eccentricity,
      semiLatus,
      pointAngle,
      wKind,
      aParam,
      bParam,
      pParam,
      ftAngle,
      lineK,
      lineM,
      showThirdDef,
      tdParamA,
      tdParamP,
      pfAngle,
      opMode,
      opAngle,
      pole,
      polarSlideMode,
      slideLineX,
      slideY,
      showCrossChord,
      ccAngle1,
      ccAngle2,
      mgAngle,
      geometry2d: geoTools.exportState(),
    }),
    restoreState: (s) => {
      if (typeof s.tab === 'string') setTab(s.tab as WorkshopTab);
      if (typeof s.eccentricity === 'number') setEccentricity(s.eccentricity);
      if (typeof s.semiLatus === 'number') setSemiLatus(s.semiLatus);
      if (typeof s.pointAngle === 'number') setPointAngle(s.pointAngle);
      if (s.wKind === 'ellipse' || s.wKind === 'hyperbola' || s.wKind === 'parabola') setWKind(s.wKind);
      if (typeof s.aParam === 'number') { setAParam(s.aParam); userEditedABRef.current = true; }
      if (typeof s.bParam === 'number') { setBParam(s.bParam); userEditedABRef.current = true; }
      if (typeof s.pParam === 'number') setPParam(s.pParam);
      if (typeof s.ftAngle === 'number') setFtAngle(s.ftAngle);
      if (typeof s.lineK === 'number') setLineK(s.lineK);
      if (typeof s.lineM === 'number') setLineM(s.lineM);
      if (typeof s.showThirdDef === 'boolean') setShowThirdDef(s.showThirdDef);
      if (typeof s.tdParamA === 'number') setTdParamA(s.tdParamA);
      if (typeof s.tdParamP === 'number') setTdParamP(s.tdParamP);
      if (typeof s.pfAngle === 'number') setPfAngle(s.pfAngle);
      if (s.opMode === 'optics' || s.opMode === 'polar') setOpMode(s.opMode);
      if (typeof s.opAngle === 'number') setOpAngle(s.opAngle);
      if (s.pole && typeof s.pole === 'object') setPole(s.pole as Pt);
      if (s.polarSlideMode === 'free' || s.polarSlideMode === 'line') setPolarSlideMode(s.polarSlideMode);
      if (typeof s.slideLineX === 'number') setSlideLineX(s.slideLineX);
      if (typeof s.slideY === 'number') setSlideY(s.slideY);
      if (typeof s.showCrossChord === 'boolean') setShowCrossChord(s.showCrossChord);
      if (typeof s.ccAngle1 === 'number') setCcAngle1(s.ccAngle1);
      if (typeof s.ccAngle2 === 'number') setCcAngle2(s.ccAngle2);
      if (typeof s.mgAngle === 'number') setMgAngle(s.mgAngle);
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

  const handlePointerDown = useCallback(
    (info: Canvas2DPointerContext) => {
      if (geoTools.tool !== 'select') return geoTools.handlePointerDown(info);
      if (tab === 'optics_polar' && opMode === 'polar' && polarSlideMode === 'free') {
        const hit = hitTestHandle(info.screen, [{ id: 'pole', pt: pole }], makeTempHelpers(info), 18);
        if (hit) {
          dragIdRef.current = hit;
          setHoverId(hit);
          return true;
        }
      }
      return geoTools.handlePointerDown(info);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab, opMode, polarSlideMode, pole, isDark, geoTools],
  );

  const handlePointerMove = useCallback(
    (info: Canvas2DPointerContext) => {
      if (dragIdRef.current === 'pole') {
        setPole({ x: Number(info.world.x.toFixed(2)), y: Number(info.world.y.toFixed(2)) });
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
      if (!info || geoTools.tool !== 'select' || !(tab === 'optics_polar' && opMode === 'polar' && polarSlideMode === 'free')) {
        setHoverId(null);
        return;
      }
      setHoverId(hitTestHandle(info.screen, [{ id: 'pole', pt: pole }], makeTempHelpers(info), 18));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab, opMode, polarSlideMode, pole, isDark, geoTools],
  );

  const onDraw = useCallback(
    (ctx: CanvasRenderingContext2D, viewport: Viewport2D, helpers: DrawHelpers, width: number, height: number, showGrid: boolean) => {
      const { theme } = helpers;
      const bounds = getWorldBounds(viewport, width, height);
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      if (tab === 'eccentricity') {
        if (showDirectrix && conic.directrixX !== null) {
          helpers.drawSegment(conic.directrixX, bounds.yMin - 2, conic.directrixX, bounds.yMax + 2, theme.accentAmber, 1.8, [6, 5]);
          helpers.drawLabel(`准线 x = ${conic.directrixX.toFixed(2)}`, conic.directrixX, bounds.yMax - 0.55, theme.accentAmber, { offsetX: 6, offsetY: 12, font: MATH_CANVAS_FONT(11, 'bold'), bg: true });
        }
        if (showAsymptotes && conic.asymptoteSlope !== null && conic.center) {
          const cx = conic.center.x;
          const slope = conic.asymptoteSlope;
          helpers.drawFunction((x) => slope * (x - cx), theme.accentViolet, 1.5, { dash: [6, 5], samples: 20 });
          helpers.drawFunction((x) => -slope * (x - cx), theme.accentViolet, 1.5, { dash: [6, 5], samples: 20 });
        }
        for (const branch of branches) helpers.drawPolyline(branch, theme.primary, 2.8);
        if (conic.center && conic.kind !== 'circle') {
          helpers.drawPoint(conic.center.x, conic.center.y, theme.secondary, 4);
          helpers.drawLabel('C', conic.center.x, conic.center.y, theme.secondary, { offsetX: 6, offsetY: 13, font: MATH_CANVAS_FONT(11, 'bold') });
        }
        if (conic.focus2) {
          helpers.drawPoint(conic.focus2.x, conic.focus2.y, theme.accentCyan, 5);
          helpers.drawLabel('F₂', conic.focus2.x, conic.focus2.y, theme.accentCyan, { offsetX: 6, offsetY: -12, font: MATH_CANVAS_FONT(11, 'bold') });
        }
        for (const v of conic.vertices) helpers.drawPoint(v.x, v.y, theme.primary, 3.8);

        if (showVerification && verification) {
          const pt = verification.point;
          const inRange =
            Math.abs(pt.x - viewport.centerX) < (width / viewport.scaleX) * 1.6 &&
            Math.abs(pt.y - viewport.centerY) < (height / viewport.scaleY) * 1.6;
          if (inRange) {
            // Polar angle arc θ at F₁(0,0) distinguishing + (CCW) vs - (CW) direction
            if (Math.abs(pointAngle) > (2 * Math.PI) / 180) {
              drawWorldAngleArc(ctx, helpers, { x: 0, y: 0 }, { x: 1, y: 0 }, pt, '#059669', {
                radiusPx: 28,
                fill: 'rgba(5,150,105,0.14)',
                lineWidth: 1.8,
                signedDirection: pointAngle >= 0 ? 'ccw' : 'cw',
                label: `θ = ${formatDegBadgeLabel(pointAngle)}`,
              });
            }
            helpers.drawSegment(0, 0, pt.x, pt.y, theme.accentRose, 2, [4, 3]);
            helpers.drawLabel(`|PF₁|=${verification.distFocus.toFixed(2)}`, pt.x * 0.5, pt.y * 0.5, theme.accentRose, { offsetX: 6, offsetY: -8, font: MATH_CANVAS_FONT(11, 'bold'), bg: true });
            if (conic.directrixX !== null && verification.distDirectrix !== null) {
              const hx = conic.directrixX;
              helpers.drawSegment(pt.x, pt.y, hx, pt.y, theme.accentAmber, 2, [4, 3]);
              helpers.drawPoint(hx, pt.y, theme.accentAmber, 4.5);
              helpers.drawLabel('H', hx, pt.y, theme.accentAmber, { offsetX: -14, offsetY: -8, font: MATH_CANVAS_FONT(11, 'bold') });
              helpers.drawLabel(`|PH|=${verification.distDirectrix.toFixed(2)}`, (pt.x + hx) * 0.5, pt.y, theme.accentAmber, { offsetY: -12, align: 'center', font: MATH_CANVAS_FONT(11, 'bold'), bg: true });
            }
            helpers.drawPoint(pt.x, pt.y, theme.accentEmerald, 6.2);
            helpers.drawLabel('P', pt.x, pt.y, theme.accentEmerald, { offsetX: 9, offsetY: -10, font: MATH_CANVAS_FONT(12, 'bold') });
          }
        }
        // F₁(0,0) drawn last with opposite-quadrant anti-overlap badge
        helpers.drawPoint(conic.focus1.x, conic.focus1.y, theme.accentRose, 6);
        helpers.drawLabel('F₁(0,0)', conic.focus1.x, conic.focus1.y, theme.accentRose, {
          offsetX: -10,
          offsetY: pointAngle >= 0 ? 22 : -18,
          align: 'right',
          font: MATH_CANVAS_FONT(11, 'bold'),
          bg: true,
        });
        geoTools.drawOverlay(ctx, viewport, helpers, width, height);
        return;
      }

      const drawCurve =
        tab === 'parabola_focal'
          ? sampleStandardConic('parabola', safeA, safeB, pParam, 14)
          : tab === 'focal_triangle'
            ? sampleStandardConic(wKind === 'hyperbola' ? 'hyperbola' : 'ellipse', safeA, safeB, pParam, 14)
            : stdBranches;
      for (const br of drawCurve) helpers.drawPolyline(br, theme.primary, 2.6);

      // Subtle locator dots on standard conic special vertices (A₁, A₂, B₁, B₂, L₁, L₂)
      const stdDotColor = theme.isDark ? 'rgba(148,163,184,0.5)' : 'rgba(100,116,139,0.48)';
      if (wKind === 'ellipse' && tab !== 'parabola_focal') {
        for (const vpPt of [{ x: -safeA, y: 0 }, { x: safeA, y: 0 }, { x: 0, y: -safeB }, { x: 0, y: safeB }]) {
          helpers.drawPoint(vpPt.x, vpPt.y, stdDotColor, 2.8);
        }
      } else if (wKind === 'hyperbola' && tab !== 'parabola_focal') {
        for (const vpPt of [{ x: -safeA, y: 0 }, { x: safeA, y: 0 }]) {
          helpers.drawPoint(vpPt.x, vpPt.y, stdDotColor, 2.8);
        }
      } else if (wKind === 'parabola' || tab === 'parabola_focal') {
        for (const vpPt of [{ x: 0, y: 0 }, { x: pParam * 0.5, y: pParam }, { x: pParam * 0.5, y: -pParam }]) {
          helpers.drawPoint(vpPt.x, vpPt.y, stdDotColor, 2.8);
        }
      }

      if (tab === 'free_draw') {
        if (wKind === 'parabola') {
          helpers.drawPoint(pParam * 0.5, 0, '#e11d48', 5);
          helpers.drawLabel('F', pParam * 0.5, 0, '#e11d48', { offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
        } else {
          helpers.drawPoint(-focalC, 0, '#e11d48', 5);
          helpers.drawLabel('F₁', -focalC, 0, '#e11d48', { offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
          helpers.drawPoint(focalC, 0, '#0891b2', 5);
          helpers.drawLabel('F₂', focalC, 0, '#0891b2', { offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
        }
      } else if (tab === 'focal_triangle') {
        const { P, F1, F2, thetaRad } = focalTri;
        // Faint auxiliary circle of radius a + parameter angle φ (ellipse only)
        if (focalTri.kind === 'ellipse') {
          drawWorldCircle(ctx, helpers, viewport, { x: 0, y: 0 }, safeA, {
            stroke: isDark ? 'rgba(148,163,184,0.28)' : 'rgba(100,116,139,0.28)',
            lineWidth: 1.1,
            dash: [4, 4],
          });
          const pAux: Pt = { x: safeA * Math.cos(ftAngle), y: safeA * Math.sin(ftAngle) };
          helpers.drawSegment(pAux.x, pAux.y, P.x, P.y, isDark ? 'rgba(148,163,184,0.38)' : 'rgba(100,116,139,0.38)', 1.0, [3, 3]);
          helpers.drawSegment(0, 0, pAux.x, pAux.y, isDark ? 'rgba(148,163,184,0.45)' : 'rgba(100,116,139,0.45)', 1.1, [3, 3]);
          helpers.drawPoint(pAux.x, pAux.y, theme.muted, 3.2);
          if (Math.abs(ftAngle) > 0.08 && Math.abs(ftAngle - Math.PI * 2) > 0.08) {
            drawWorldAngleArc(ctx, helpers, { x: 0, y: 0 }, { x: safeA, y: 0 }, pAux, isDark ? 'rgba(148,163,184,0.75)' : 'rgba(71,85,105,0.68)', {
              radiusPx: 22,
              lineWidth: 1.2,
              signedDirection: 'ccw',
              label: `φ = ${formatDegBadgeLabel(ftAngle)}`,
            });
          }
        }
        drawWorldPolygon(ctx, helpers, [F1, F2, P], { stroke: '#059669', fill: 'rgba(5,150,105,0.13)', lineWidth: 2 });
        helpers.drawSegment(P.x, P.y, F1.x, F1.y, '#e11d48', 2.2);
        helpers.drawSegment(P.x, P.y, F2.x, F2.y, '#0891b2', 2.2);
        drawWorldAngleArc(ctx, helpers, P, F1, F2, '#d97706', {
          radiusPx: 28,
          fill: 'rgba(217,119,6,0.16)',
          label: `θ = ${formatDegBadgeLabel(thetaRad)}`,
        });
        helpers.drawPoint(F1.x, F1.y, '#e11d48', 5);
        helpers.drawLabel('F₁', F1.x, F1.y, '#e11d48', { offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawPoint(F2.x, F2.y, '#0891b2', 5);
        helpers.drawLabel('F₂', F2.x, F2.y, '#0891b2', { offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawPoint(P.x, P.y, '#059669', 6);
        helpers.drawLabel('P', P.x, P.y, '#059669', { offsetY: -12, font: MATH_CANVAS_FONT(12, 'bold') });
      } else if (tab === 'chord_midpoint') {
        if (showThirdDef && wKind !== 'parabola') {
          if (wKind === 'ellipse') {
            drawWorldCircle(ctx, helpers, viewport, { x: 0, y: 0 }, safeA, {
              stroke: 'rgba(148,163,184,0.25)',
              lineWidth: 1.0,
              dash: [4, 4],
            });
            drawWorldAngleArc(ctx, helpers, { x: 0, y: 0 }, { x: 1, y: 0 }, { x: Math.cos(tdParamA), y: Math.sin(tdParamA) }, 'rgba(124,58,237,0.65)', {
              radiusPx: 20,
              lineWidth: 1.2,
              signedDirection: 'ccw',
              label: `α = ${formatDegBadgeLabel(tdParamA)}`,
            });
          }
          helpers.drawSegment(thirdDef.A.x, thirdDef.A.y, thirdDef.B.x, thirdDef.B.y, '#7c3aed', 1.8, [5, 4]);
          helpers.drawSegment(thirdDef.P.x, thirdDef.P.y, thirdDef.A.x, thirdDef.A.y, '#e11d48', 2.2);
          helpers.drawSegment(thirdDef.P.x, thirdDef.P.y, thirdDef.B.x, thirdDef.B.y, '#059669', 2.2);
          helpers.drawPoint(thirdDef.A.x, thirdDef.A.y, '#7c3aed', 5);
          helpers.drawLabel('A', thirdDef.A.x, thirdDef.A.y, '#7c3aed', { font: MATH_CANVAS_FONT(12, 'bold') });
          helpers.drawPoint(thirdDef.B.x, thirdDef.B.y, '#7c3aed', 5);
          helpers.drawLabel('B', thirdDef.B.x, thirdDef.B.y, '#7c3aed', { font: MATH_CANVAS_FONT(12, 'bold') });
          helpers.drawPoint(thirdDef.P.x, thirdDef.P.y, '#d97706', 6);
          helpers.drawLabel('P', thirdDef.P.x, thirdDef.P.y, '#d97706', { font: MATH_CANVAS_FONT(12, 'bold') });
        } else {
          if (wKind === 'hyperbola') {
            const sl = safeB / safeA;
            helpers.drawFunction((x) => sl * x, theme.accentViolet, 1.2, { dash: [5, 5], samples: 10 });
            helpers.drawFunction((x) => -sl * x, theme.accentViolet, 1.2, { dash: [5, 5], samples: 10 });
          }
          if (midpointLocusPts.length >= 2) helpers.drawPolyline(midpointLocusPts, '#d97706', 1.8, [5, 4]);
          helpers.drawFunction((x) => lineK * x + lineM, '#e11d48', 2.1, { samples: 10 });
          if (chordRes.intersections.length === 2) {
            const [A, B] = chordRes.intersections;
            helpers.drawSegment(A.x, A.y, B.x, B.y, '#e11d48', 3.0);
            helpers.drawPoint(A.x, A.y, '#e11d48', 5);
            helpers.drawLabel('A', A.x, A.y, '#e11d48', { font: MATH_CANVAS_FONT(12, 'bold') });
            helpers.drawPoint(B.x, B.y, '#e11d48', 5);
            helpers.drawLabel('B', B.x, B.y, '#e11d48', { font: MATH_CANVAS_FONT(12, 'bold') });
            if (chordRes.midpoint) {
              const M = chordRes.midpoint;
              if (wKind !== 'parabola') helpers.drawSegment(0, 0, M.x, M.y, '#059669', 1.6, [4, 3]);
              helpers.drawPoint(M.x, M.y, '#059669', 5.5);
              helpers.drawLabel('M', M.x, M.y, '#059669', { font: MATH_CANVAS_FONT(12, 'bold') });
            }
          } else if (chordRes.intersections.length === 1) {
            const T = chordRes.intersections[0];
            helpers.drawPoint(T.x, T.y, '#d97706', 5.8);
            helpers.drawLabel(chordRes.relation === 'asymptote_parallel' ? '单交点' : '切点', T.x, T.y, '#d97706', { font: MATH_CANVAS_FONT(11, 'bold') });
          }
        }
      } else if (tab === 'parabola_focal') {
        const { focus, directrixX, A, B, footA, footB, circleCenter, circleRadius, angleRad } = paraFocal;
        helpers.drawSegment(directrixX, bounds.yMin - 2, directrixX, bounds.yMax + 2, '#d97706', 2, [6, 5]);
        helpers.drawLabel(`准线 x=${directrixX.toFixed(2)}`, directrixX, bounds.yMax - 0.5, '#d97706', { offsetX: 6, offsetY: 12, font: MATH_CANVAS_FONT(11, 'bold'), bg: true });
        drawWorldCircle(ctx, helpers, viewport, circleCenter, circleRadius, { stroke: '#7c3aed', fill: 'rgba(124,58,237,0.08)', lineWidth: 1.8 });
        // Inclination angle arc θ at F from +x ray to A
        helpers.drawSegment(focus.x, 0, focus.x + 1.3, 0, 'rgba(225,29,72,0.45)', 1.2, [4, 3]);
        drawWorldAngleArc(ctx, helpers, focus, { x: focus.x + 1, y: 0 }, A, '#e11d48', {
          radiusPx: 26,
          fill: 'rgba(225,29,72,0.14)',
          signedDirection: 'ccw',
          label: `θ = ${formatDegBadgeLabel(angleRad)}`,
        });
        helpers.drawSegment(A.x, A.y, B.x, B.y, '#e11d48', 2.4);
        helpers.drawSegment(A.x, A.y, footA.x, footA.y, '#059669', 1.7, [4, 3]);
        helpers.drawSegment(B.x, B.y, footB.x, footB.y, '#059669', 1.7, [4, 3]);
        drawWorldRightAngle(ctx, helpers, footA, A, { x: directrixX, y: footA.y - 1 }, '#059669', 8);
        drawWorldRightAngle(ctx, helpers, footB, B, { x: directrixX, y: footB.y + 1 }, '#059669', 8);
        helpers.drawPoint(focus.x, focus.y, '#e11d48', 5.5);
        helpers.drawLabel('F', focus.x, focus.y, '#e11d48', { offsetY: 16, font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawPoint(A.x, A.y, '#2563eb', 5);
        helpers.drawLabel('A', A.x, A.y, '#2563eb', { font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawPoint(B.x, B.y, '#2563eb', 5);
        helpers.drawLabel('B', B.x, B.y, '#2563eb', { font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawPoint(circleCenter.x, circleCenter.y, '#7c3aed', 4.5);
        helpers.drawLabel('M', circleCenter.x, circleCenter.y, '#7c3aed', { font: MATH_CANVAS_FONT(11, 'bold') });
      } else if (tab === 'optics_polar') {
        if (opMode === 'optics') {
          const { P, F1, F2, tangentDir, normalDir, reflectedDir, angleInRad } = optical;
          drawWorldInfiniteLine(helpers, viewport, width, height, { a: -tangentDir.y, b: tangentDir.x, c: tangentDir.y * P.x - tangentDir.x * P.y }, '#d97706', 1.7, [5, 4]);
          helpers.drawSegment(P.x - normalDir.x * 1.4, P.y - normalDir.y * 1.4, P.x + normalDir.x * 1.4, P.y + normalDir.y * 1.4, theme.muted, 1.3, [3, 3]);
          helpers.drawVector(F1.x, F1.y, P.x, P.y, '#e11d48', 2.3);
          const rayLen = wKind === 'ellipse' && F2 ? Math.hypot(F2.x - P.x, F2.y - P.y) : 5.5;
          const reflEnd = { x: P.x + reflectedDir.x * rayLen, y: P.y + reflectedDir.y * rayLen };
          helpers.drawVector(P.x, P.y, reflEnd.x, reflEnd.y, '#059669', 2.3);
          // Equal angle arcs θᵢ & θᵣ at P around the normal
          const normTarget = { x: P.x + normalDir.x, y: P.y + normalDir.y };
          if (angleInRad > 0.06) {
            drawWorldAngleArc(ctx, helpers, P, normTarget, F1, '#e11d48', {
              radiusPx: 26,
              fill: 'rgba(225,29,72,0.12)',
              label: `θᵢ=${formatDegBadgeLabel(angleInRad)}`,
            });
            drawWorldAngleArc(ctx, helpers, P, normTarget, reflEnd, '#059669', {
              radiusPx: 32,
              fill: 'rgba(5,150,105,0.12)',
              label: `θᵣ=${formatDegBadgeLabel(angleInRad)}`,
            });
          }
          if (wKind === 'hyperbola' && F2) helpers.drawSegment(P.x, P.y, F2.x, F2.y, '#059669', 1.3, [4, 4]);
          helpers.drawPoint(F1.x, F1.y, '#e11d48', 5);
          helpers.drawLabel('F₁', F1.x, F1.y, '#e11d48', { offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
          if (F2) {
            helpers.drawPoint(F2.x, F2.y, '#0891b2', 5);
            helpers.drawLabel('F₂', F2.x, F2.y, '#0891b2', { offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
          }
          helpers.drawPoint(P.x, P.y, '#d97706', 6);
          helpers.drawLabel('P', P.x, P.y, '#d97706', { font: MATH_CANVAS_FONT(12, 'bold') });
        } else {
          if (polarSlideMode === 'line') {
            helpers.drawSegment(slideLineX, bounds.yMin - 2, slideLineX, bounds.yMax + 2, '#d97706', 1.8, [6, 4]);
            if (polarFixed.fixedPoint) {
              helpers.drawPoint(polarFixed.fixedPoint.x, polarFixed.fixedPoint.y, '#059669', 6.5);
              helpers.drawLabel(polarFixed.isDirectrix ? '定点(焦点)' : '定点', polarFixed.fixedPoint.x, polarFixed.fixedPoint.y, '#059669', { offsetY: 16, align: 'center', font: MATH_CANVAS_FONT(11, 'bold'), bg: true });
            }
          }
          const showPolarLineLayer = !crossChord || ccStep === 'all' || ccStep === 'polar';
          if (polarRes.line && showPolarLineLayer) {
            drawWorldInfiniteLine(
              helpers,
              viewport,
              width,
              height,
              polarRes.line,
              crossChord ? '#e11d48' : '#7c3aed',
              crossChord ? 2.4 : 2.1,
              !crossChord && polarRes.position === 'inside' ? [6, 4] : [],
            );
          }
          if (polarRes.position === 'outside' && polarRes.tangentPoints.length === 2) {
            const [T1, T2] = polarRes.tangentPoints;
            helpers.drawSegment(activePole.x, activePole.y, T1.x, T1.y, '#e11d48', 1.7, [5, 3]);
            helpers.drawSegment(activePole.x, activePole.y, T2.x, T2.y, '#e11d48', 1.7, [5, 3]);
            if (!crossChord) {
              helpers.drawSegment(T1.x, T1.y, T2.x, T2.y, '#059669', 2.4);
            }
            helpers.drawPoint(T1.x, T1.y, '#e11d48', 5);
            helpers.drawLabel('T₁', T1.x, T1.y, '#e11d48', { font: MATH_CANVAS_FONT(11, 'bold') });
            helpers.drawPoint(T2.x, T2.y, '#e11d48', 5);
            helpers.drawLabel('T₂', T2.x, T2.y, '#e11d48', { font: MATH_CANVAS_FONT(11, 'bold') });
          }

          // Cross-chord construction overlay (交错弦法找极线)
          if (crossChord && crossChord.valid && crossChord.A && crossChord.B && crossChord.C && crossChord.D) {
            const { A, B, C, D } = crossChord;
            const drawChords = ccStep === 'all' || ccStep === 'chords' || ccStep === 'intersect';
            const drawIntersects = ccStep === 'all' || ccStep === 'intersect' || ccStep === 'polar';
            if (crossChord.mode === 'inside') {
              if (drawChords) {
                helpers.drawSegment(A.x, A.y, D.x, D.y, '#0284c7', 2.1);
                helpers.drawSegment(B.x, B.y, C.x, C.y, '#0891b2', 2.1);
              }
              if (drawIntersects) {
                if (crossChord.P) {
                  helpers.drawSegment(A.x, A.y, crossChord.P.x, crossChord.P.y, '#f59e0b', 1.4, [4, 3]);
                  helpers.drawSegment(D.x, D.y, crossChord.P.x, crossChord.P.y, '#f59e0b', 1.4, [4, 3]);
                  helpers.drawPoint(crossChord.P.x, crossChord.P.y, '#e11d48', 6.5);
                  helpers.drawLabel('P', crossChord.P.x, crossChord.P.y, '#e11d48', { offsetY: -12, font: MATH_CANVAS_FONT(12, 'bold'), bg: true });
                }
                if (crossChord.R) {
                  helpers.drawSegment(A.x, A.y, crossChord.R.x, crossChord.R.y, 'rgba(217,119,6,0.55)', 1.2, [4, 3]);
                  helpers.drawSegment(B.x, B.y, crossChord.R.x, crossChord.R.y, 'rgba(217,119,6,0.55)', 1.2, [4, 3]);
                  helpers.drawPoint(crossChord.R.x, crossChord.R.y, '#e11d48', 5.5);
                  helpers.drawLabel('R', crossChord.R.x, crossChord.R.y, '#e11d48', { offsetY: -12, font: MATH_CANVAS_FONT(12, 'bold'), bg: true });
                }
              }
              for (const [ptItem, lbl] of [[A, 'A'], [D, 'D'], [B, 'B'], [C, 'C']] as const) {
                helpers.drawPoint(ptItem.x, ptItem.y, '#0284c7', 4.5);
                helpers.drawLabel(lbl, ptItem.x, ptItem.y, '#0284c7', { font: MATH_CANVAS_FONT(11, 'bold') });
              }
            } else {
              // Outside pole secants + cross-chords AD∩BC=Q, AC∩BD=R
              if (drawChords) {
                helpers.drawSegment(activePole.x, activePole.y, B.x, B.y, '#0284c7', 1.9);
                helpers.drawSegment(activePole.x, activePole.y, D.x, D.y, '#0891b2', 1.9);
              }
              if (drawIntersects) {
                helpers.drawSegment(A.x, A.y, D.x, D.y, '#f59e0b', 1.5, [4, 3]);
                helpers.drawSegment(B.x, B.y, C.x, C.y, '#f59e0b', 1.5, [4, 3]);
                if (crossChord.Q) {
                  helpers.drawPoint(crossChord.Q.x, crossChord.Q.y, '#e11d48', 6.5);
                  helpers.drawLabel('Q', crossChord.Q.x, crossChord.Q.y, '#e11d48', { offsetY: -12, font: MATH_CANVAS_FONT(12, 'bold'), bg: true });
                }
                if (crossChord.R) {
                  helpers.drawSegment(A.x, A.y, crossChord.R.x, crossChord.R.y, 'rgba(217,119,6,0.55)', 1.2, [4, 3]);
                  helpers.drawSegment(B.x, B.y, crossChord.R.x, crossChord.R.y, 'rgba(217,119,6,0.55)', 1.2, [4, 3]);
                  helpers.drawPoint(crossChord.R.x, crossChord.R.y, '#e11d48', 5.5);
                  helpers.drawLabel('R', crossChord.R.x, crossChord.R.y, '#e11d48', { offsetY: -12, font: MATH_CANVAS_FONT(12, 'bold'), bg: true });
                }
              }
              for (const [ptItem, lbl] of [[A, 'A'], [B, 'B'], [C, 'C'], [D, 'D']] as const) {
                helpers.drawPoint(ptItem.x, ptItem.y, '#0284c7', 4.5);
                helpers.drawLabel(lbl, ptItem.x, ptItem.y, '#0284c7', { font: MATH_CANVAS_FONT(11, 'bold') });
              }
            }
          }

          const poleLabel = polarRes.position === 'inside' && crossChord ? 'Q (极点)' : 'P₀';
          if (polarSlideMode === 'free') {
            drawDraggableHandle(ctx, helpers, activePole, '#d97706', poleLabel, { active: hoverId === 'pole' });
          } else {
            helpers.drawPoint(activePole.x, activePole.y, '#d97706', 6);
            helpers.drawLabel(poleLabel, activePole.x, activePole.y, '#d97706', { font: MATH_CANVAS_FONT(12, 'bold') });
          }
        }
      } else {
        if (mongeRes.exists && !mongeRes.isParabolaDirectrix && mongeRes.radius !== null) {
          drawWorldCircle(ctx, helpers, viewport, { x: 0, y: 0 }, mongeRes.radius, { stroke: 'rgba(124,58,237,0.38)', lineWidth: 1.6, dash: [6, 4] });
        } else if (mongeRes.isParabolaDirectrix) {
          helpers.drawSegment(-pParam * 0.5, bounds.yMin - 2, -pParam * 0.5, bounds.yMax + 2, 'rgba(124,58,237,0.45)', 1.8, [6, 4]);
        }
        if (mgShowTrace && mgTracePolylines.length > 0) {
          for (const pl of mgTracePolylines) {
            helpers.drawPolyline(pl, '#7c3aed', 2.4);
          }
        }
        // Normal angle arc θ at origin
        helpers.drawSegment(0, 0, 1.3 * Math.cos(mgAngle), 1.3 * Math.sin(mgAngle), 'rgba(225,29,72,0.45)', 1.2, [4, 3]);
        drawWorldAngleArc(ctx, helpers, { x: 0, y: 0 }, { x: 1, y: 0 }, { x: Math.cos(mgAngle), y: Math.sin(mgAngle) }, '#e11d48', {
          radiusPx: 22,
          signedDirection: 'ccw',
          label: `θ = ${formatDegBadgeLabel(mgAngle)}`,
        });
        if (mongeRes.tangent1 && mongeRes.tangent2 && mongeRes.intersection) {
          drawWorldInfiniteLine(helpers, viewport, width, height, mongeRes.tangent1, '#e11d48', 1.7);
          drawWorldInfiniteLine(helpers, viewport, width, height, mongeRes.tangent2, '#059669', 1.7);
          drawWorldRightAngle(ctx, helpers, mongeRes.intersection, mongeRes.tangent1.touch, mongeRes.tangent2.touch, '#7c3aed', 10);
          helpers.drawPoint(mongeRes.tangent1.touch.x, mongeRes.tangent1.touch.y, '#e11d48', 4.5);
          helpers.drawPoint(mongeRes.tangent2.touch.x, mongeRes.tangent2.touch.y, '#059669', 4.5);
          helpers.drawPoint(mongeRes.intersection.x, mongeRes.intersection.y, '#7c3aed', 6);
          helpers.drawLabel('Q', mongeRes.intersection.x, mongeRes.intersection.y, '#7c3aed', { font: MATH_CANVAS_FONT(12, 'bold') });
        }
      }

      geoTools.drawOverlay(ctx, viewport, helpers, width, height);
    },
    [
      tab, conic, branches, showAsymptotes, showDirectrix, showVerification, verification, pointAngle, isDark,
      wKind, safeA, safeB, pParam, focalC, stdBranches, focalTri, ftAngle,
      showThirdDef, thirdDef, tdParamA, lineK, lineM, chordRes, midpointLocusPts,
      paraFocal, opMode, optical, polarSlideMode, slideLineX, polarFixed, polarRes, activePole, hoverId,
      crossChord, ccStep, mongeRes, mgShowTrace, mgTracePolylines, mgAngle, geoTools,
    ],
  );

  const badgeClass =
    conic.kind === 'circle' ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
      : conic.kind === 'ellipse' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
        : conic.kind === 'parabola' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
          : 'bg-violet-500/15 text-violet-700 dark:text-violet-300';

  const canAnimate =
    tab === 'eccentricity' ||
    tab === 'focal_triangle' ||
    (tab === 'optics_polar' && (opMode === 'optics' || polarSlideMode === 'line')) ||
    tab === 'monge_circle';

  const showStandardKindPicker = tab === 'chord_midpoint' || tab === 'optics_polar' || tab === 'monge_circle' || tab === 'free_draw';

  const intuitionContent = (() => {
    switch (tab) {
      case 'eccentricity':
        return <p>采用恒定半通径 <MathFormula latex="p = ed" /> 参数化，可避免 <MathFormula latex="e = 0" /> 时退化为单点，通过统一极角 <MathFormula latex="\theta" /> 与比值 <MathFormula latex="|PF_1|/|PH| = e" /> 连续呈现 <strong>圆 → 椭圆 → 抛物线 → 双曲线</strong>。</p>;
      case 'focal_triangle':
        return <p>椭圆上动点参数角 <MathFormula latex="\varphi" />（来自半径 <MathFormula latex="a" /> 辅助圆）控制 <MathFormula latex="P(a\cos\varphi, b\sin\varphi)" />，区别于焦点三角形顶角 <MathFormula latex="\theta = \angle F_1PF_2" />；在短轴顶点处张角取得最大值（如 <MathFormula latex="a=2, b=1" /> 时恰为 <MathFormula latex="120^\circ" />）。</p>;
      case 'chord_midpoint':
        return showThirdDef
          ? <p><strong>第三定义</strong>揭示椭圆/双曲线上任意动点 <MathFormula latex="P" /> 与关于原点对称的两点 <MathFormula latex="A, B" /> 连线斜率之积恒为定值 <MathFormula latex="e^2 - 1" />（不随点位置变化）。</p>
          : <p><strong>点差法</strong>将平行弦中点 <MathFormula latex="M" /> 的轨迹与斜率 <MathFormula latex="k_{AB}" /> 直接联系起来；双曲线中平行于渐近线的直线会退化为一次方程，仅有单个交点。</p>;
      case 'parabola_focal':
        return <p>由定义 <MathFormula latex="|PF| = d" /> 可将抛物线焦半径转化为水平准线距；过焦点的弦满足 <MathFormula latex="|AB| = x_1 + x_2 + p = \frac{2p}{\sin^2\theta}" />、<MathFormula latex="\frac{1}{|AF|}+\frac{1}{|BF|}=\frac{2}{p}" />，且以焦点弦为直径的圆恒与准线相切。</p>;
      case 'optics_polar':
        return opMode === 'optics'
          ? <p><strong>光学反射性质</strong>：从一焦点发出的光线经曲线切线反射后，对椭圆汇聚于另一焦点、对双曲线反向延长过另一焦点、对抛物线平行于对称轴射出。</p>
          : <p><strong>极点与极线</strong>具有严格射影对偶性：外点极线即切点弦，内点极线可通过<strong>交错弦法</strong>（完全四点形对边交点）纯几何作出；当外点沿准线滑动时，切点弦恒过对应焦点。</p>;
      case 'monge_circle':
        return <p>两条互相垂直的切线交点 <MathFormula latex="Q" /> 轨迹称为<strong>蒙日圆（准圆）</strong>：椭圆半径为 <MathFormula latex="\sqrt{a^2 + b^2}" />，双曲线（<MathFormula latex="a > b" />）为 <MathFormula latex="\sqrt{a^2 - b^2}" />，抛物线退化为准线 <MathFormula latex="x = -\frac{p}{2}" />。</p>;
      case 'free_draw':
        return <p>可利用底部 2D 工具栏的「智能点」直接磁吸锁定到曲线或焦点/顶点，再作切线、法线并实时测距、测斜率与测角，全部图元支持随场景收藏夹保存与恢复。</p>;
    }
  })();

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            {(
              [
                { id: 'eccentricity', label: '离心率演化' },
                { id: 'focal_triangle', label: '焦点三角形' },
                { id: 'chord_midpoint', label: '弦长与点差法' },
                { id: 'parabola_focal', label: '抛物线焦半径' },
                { id: 'optics_polar', label: '光学反射与极线' },
                { id: 'monge_circle', label: '蒙日圆轨迹' },
                { id: 'free_draw', label: '自由解析作图' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${tab === t.id ? 'bg-[var(--accent)] text-white shadow-sm' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'}`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="relative min-h-[340px] flex-1">
            <Canvas2D
              initialViewport={tab === 'eccentricity' ? DEFAULT_VIEWPORT : WORKSHOP_VP}
              isDark={isDark}
              onDraw={onDraw}
              onCustomPointerDown={handlePointerDown}
              onCustomPointerMove={handlePointerMove}
              onCustomPointerUp={handlePointerUp}
              onPointerHover={handlePointerHover}
              canvasCursor={geoTools.tool !== 'select' ? 'crosshair' : dragIdRef.current ? 'grabbing' : hoverId ? 'grab' : undefined}
              testId="conic-canvas-container"
              toolbarExtra={
                canAnimate ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!playing && tab === 'focal_triangle' && ftAngle >= Math.PI * 2 - 1e-4) setFtAngle(0);
                      if (!playing && tab === 'optics_polar' && opMode === 'optics' && opAngle >= Math.PI * 2 - 1e-4) setOpAngle(0);
                      if (!playing && tab === 'optics_polar' && opMode === 'polar' && slideY >= 3.19) setSlideY(-3.0);
                      if (!playing && tab === 'monge_circle' && mgAngle >= Math.PI * 2 - 1e-4) {
                        setMgAngle(0);
                        setMgTrace(createEmptyTrace());
                      }
                      setPlaying((p) => !p);
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${playing ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'}`}
                  >
                    {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {playing ? '暂停' : '动点'}
                  </button>
                ) : undefined
              }
            />
          </div>
          <GeometryToolbar
            key={tab === 'free_draw' ? 'conic-free-expanded' : 'conic-other-collapsed'}
            controller={geoTools}
            defaultExpanded={tab === 'free_draw'}
            allowCurveTools
          />
        </div>
      }
      controls={
        tab === 'eccentricity' ? (
          <>
            <div className="flex items-center justify-between"><span className="text-xs font-medium text-[var(--text-secondary)]">当前曲线类型</span><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}>{conic.label}</span></div>
            <SliderControl id="conic-e" label="离心率" symbol="e" value={eccentricity} min={0} max={2.5} step={0.01} valueLabel={eccentricity.toFixed(2)} accentColor="#2563eb" minLabel="0 (圆)" maxLabel="2.5 (双曲线)" onChange={setEccentricity} />
            <div className="grid grid-cols-2 gap-1.5">
              {E_PRESETS.map((preset) => (
                <button key={preset.label} type="button" onClick={() => setEccentricity(preset.value)} className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${Math.abs(eccentricity - preset.value) < 0.015 ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'}`}>{preset.label}</button>
              ))}
            </div>
            <SliderControl id="conic-p" label="半通径参数" symbol="p = ed" value={semiLatus} min={0.8} max={3.0} step={0.05} valueLabel={semiLatus.toFixed(2)} accentColor="#d97706" onChange={setSemiLatus} />
            <SliderControl id="conic-theta" label="验证动点极角" symbol="θ" value={pointAngle} min={-Math.PI} max={Math.PI} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(pointAngle)} editValue={radToDeg(pointAngle)} editMin={-180} editMax={180} editDecimals={0} onEditStart={() => setPlaying(false)} onCommitEdit={(deg) => { setPlaying(false); setPointAngle(degToRad(deg)); }} onCommitPiRad={(rad) => { setPlaying(false); setPointAngle(Math.max(-Math.PI, Math.min(Math.PI, rad))); }} valueExtra={<MathFormula latex={formatDegAndRadLatex(pointAngle, { degDecimals: 0 })} className="text-[11px]" />} accentColor="#059669" minLabel="-π" maxLabel="π" onChange={(v) => { setPlaying(false); setPointAngle(v); }} />
            <div className="space-y-1.5 pt-1 text-xs text-[var(--text-secondary)]">
              <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={showDirectrix} onChange={(e) => setShowDirectrix(e.target.checked)} className="accent-[var(--accent)]" /> 显示准线 <span className="font-mono text-[11px] text-[var(--text-muted)]">x = -p/e</span></label>
              <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={showAsymptotes} onChange={(e) => setShowAsymptotes(e.target.checked)} className="accent-[var(--accent)]" /> 显示双曲线渐近线</label>
              <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={showVerification} onChange={(e) => setShowVerification(e.target.checked)} className="accent-[var(--accent)]" /> <span>显示 |PF<sub>1</sub>| / |PH| 验证线段</span></label>
            </div>
          </>
        ) : (
          <>
            {showStandardKindPicker && (
              <div className="grid grid-cols-3 gap-1">
                {(['ellipse', 'hyperbola', 'parabola'] as const).map((k) => (
                  <button key={k} type="button" onClick={() => setWKind(k)} className={`rounded-lg border py-1 text-[11px] font-medium ${wKind === k ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>
                    {k === 'ellipse' ? '椭圆' : k === 'hyperbola' ? '双曲线' : '抛物线'}
                  </button>
                ))}
              </div>
            )}
            {tab === 'focal_triangle' && (
              <div className="grid grid-cols-2 gap-1.5">
                {(['ellipse', 'hyperbola'] as const).map((k) => (
                  <button key={k} type="button" onClick={() => setWKind(k)} className={`rounded-lg border py-1 text-xs font-medium ${(wKind === 'hyperbola' ? 'hyperbola' : 'ellipse') === k ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>
                    {k === 'ellipse' ? '椭圆焦点三角形' : '双曲线焦点三角形'}
                  </button>
                ))}
              </div>
            )}

            {(tab === 'parabola_focal' || (showStandardKindPicker && wKind === 'parabola')) ? (
              <SliderControl id="cw-p" label="焦准距参数" symbol="p" value={pParam} min={0.6} max={3.0} step={0.1} valueLabel={pParam.toFixed(1)} editDecimals={4} valueExtra={isExactRadicalOrFraction(pParam) ? <MathFormula latex={`p = ${formatExactLatex(pParam)}`} className="text-[11px]" /> : undefined} accentColor="#d97706" onChange={setPParam} />
            ) : (
              <>
                <SliderControl
                  id="cw-a"
                  label="半长/实轴"
                  symbol="a"
                  value={safeA}
                  min={1.2}
                  max={4.2}
                  step={0.1}
                  valueLabel={safeA.toFixed(2)}
                  editDecimals={4}
                  valueExtra={isExactRadicalOrFraction(safeA) ? <MathFormula latex={`a = ${formatExactLatex(safeA)}`} className="text-[11px]" /> : undefined}
                  accentColor="#2563eb"
                  onChange={(v) => { userEditedABRef.current = true; setAParam(v); }}
                />
                <SliderControl
                  id="cw-b"
                  label="半短/虚轴"
                  symbol="b"
                  value={safeB}
                  min={0.8}
                  max={3.2}
                  step={0.1}
                  valueLabel={safeB.toFixed(2)}
                  editDecimals={4}
                  valueExtra={isExactRadicalOrFraction(safeB) ? <MathFormula latex={`b = ${formatExactLatex(safeB)}`} className="text-[11px]" /> : undefined}
                  accentColor="#059669"
                  onChange={(v) => { userEditedABRef.current = true; setBParam(v); }}
                />
                {wKind === 'ellipse' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        userEditedABRef.current = true;
                        setAParam(2);
                        setBParam(1);
                        setSlideLineX(-4 / Math.sqrt(3));
                      }}
                      className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${Math.abs(safeA - 2) < 1e-4 && Math.abs(safeB - 1) < 1e-4 ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)]'}`}
                    >
                      <MathFormula latex="a=2,\ b=1" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        userEditedABRef.current = true;
                        setAParam(Math.sqrt(3));
                        setBParam(1);
                        setSlideLineX(-1.5 * Math.SQRT2);
                      }}
                      className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${Math.abs(safeA - Math.sqrt(3)) < 1e-4 && Math.abs(safeB - 1) < 1e-4 ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)]'}`}
                    >
                      <MathFormula latex="a=\sqrt{3},\ b=1" />
                    </button>
                  </div>
                )}
              </>
            )}

            {tab === 'free_draw' && (
              <div className="rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-2 text-[11px] text-sky-800 dark:text-sky-200">
                下方「2D 作图与测量工具」已默认展开：使用「智能点」靠近曲线自动锁定（按住 Alt 取消吸附），再用「切/法线」「测距」「斜率」「测角」「面积」自由探究。
              </div>
            )}

            {tab === 'focal_triangle' && (
              <>
                <SliderControl id="cw-ft" label="动点参数角" symbol="φ" value={ftAngle} min={0} max={Math.PI * 2} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(ftAngle)} editValue={radToDeg(ftAngle)} editMin={0} editMax={360} editDecimals={0} onEditStart={() => setPlaying(false)} onCommitEdit={(deg) => { setPlaying(false); setFtAngle(degToRad(deg)); }} onCommitPiRad={(rad) => { setPlaying(false); setFtAngle(Math.max(0, Math.min(Math.PI * 2, rad))); }} valueExtra={<MathFormula latex={formatDegAndRadLatex(ftAngle, { degDecimals: 0 })} className="text-[11px]" />} onChange={(v) => { setPlaying(false); setFtAngle(v); }} />
                {focalTri.kind === 'ellipse' && (
                  <button type="button" onClick={() => { setPlaying(false); setFtAngle(Math.PI / 2); }} className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]">
                    一键跳转短轴顶点（最大张角 ∠F<sub>1</sub>PF<sub>2</sub>）
                  </button>
                )}
              </>
            )}

            {tab === 'chord_midpoint' && (
              <>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium">
                  <input type="checkbox" checked={showThirdDef} onChange={(e) => setShowThirdDef(e.target.checked)} className="accent-[var(--accent)]" />
                  <span>切换为第三定义验证（k<sub>PA</sub>·k<sub>PB</sub> = e²−1）</span>
                </label>
                {showThirdDef && wKind !== 'parabola' ? (
                  <>
                    <SliderControl id="cw-tda" label="对称点 A 参数角" symbol="α" value={tdParamA} min={0} max={Math.PI} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(tdParamA)} editValue={radToDeg(tdParamA)} editMin={0} editMax={180} editDecimals={0} onCommitEdit={(deg) => setTdParamA(degToRad(deg))} onCommitPiRad={setTdParamA} valueExtra={<MathFormula latex={formatDegAndRadLatex(tdParamA, { degDecimals: 0 })} className="text-[11px]" />} onChange={setTdParamA} />
                    <SliderControl id="cw-tdp" label="动点 P 参数角" symbol="θ" value={tdParamP} min={0} max={Math.PI * 2} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(tdParamP)} editValue={radToDeg(tdParamP)} editMin={0} editMax={360} editDecimals={0} onCommitEdit={(deg) => setTdParamP(degToRad(deg))} onCommitPiRad={setTdParamP} valueExtra={<MathFormula latex={formatDegAndRadLatex(tdParamP, { degDecimals: 0 })} className="text-[11px]" />} onChange={setTdParamP} />
                  </>
                ) : (
                  <>
                    <SliderControl id="cw-lk" label="直线斜率" symbol="k" value={lineK} min={-2.5} max={2.5} step={0.05} valueLabel={lineK.toFixed(2)} accentColor="#e11d48" onChange={setLineK} />
                    <SliderControl id="cw-lm" label="纵截距" symbol="m" value={lineM} min={-4.0} max={4.0} step={0.1} valueLabel={lineM.toFixed(1)} accentColor="#d97706" onChange={setLineM} />
                    {wKind === 'hyperbola' && (
                      <button type="button" onClick={() => setLineK(safeB / safeA)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] hover:bg-[var(--bg-hover)]">
                        设为平行渐近线斜率 (k = b/a，验证单交点)
                      </button>
                    )}
                  </>
                )}
              </>
            )}

            {tab === 'parabola_focal' && (
              <SliderControl id="cw-pf" label="焦点弦倾角" symbol="θ" value={pfAngle} min={Math.PI / 12} max={(11 * Math.PI) / 12} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(pfAngle)} editValue={radToDeg(pfAngle)} editMin={15} editMax={165} editDecimals={0} onCommitEdit={(deg) => setPfAngle(degToRad(deg))} onCommitPiRad={setPfAngle} valueExtra={<MathFormula latex={formatDegAndRadLatex(pfAngle, { degDecimals: 0 })} className="text-[11px]" />} onChange={setPfAngle} />
            )}

            {tab === 'optics_polar' && (
              <>
                <div className="grid grid-cols-2 gap-1.5">
                  <button type="button" onClick={() => { setPlaying(false); setOpMode('optics'); }} className={`rounded-lg border py-1 text-xs font-medium ${opMode === 'optics' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>光学反射</button>
                  <button type="button" onClick={enterPolarMode} className={`rounded-lg border py-1 text-xs font-medium ${opMode === 'polar' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>极点与极线</button>
                </div>
                {opMode === 'optics' ? (
                  <SliderControl id="cw-op" label="反射点参数角" symbol="φ" value={opAngle} min={0} max={Math.PI * 2} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(opAngle)} editValue={radToDeg(opAngle)} editMin={0} editMax={360} editDecimals={0} onEditStart={() => setPlaying(false)} onCommitEdit={(deg) => { setPlaying(false); setOpAngle(degToRad(deg)); }} onCommitPiRad={(rad) => { setPlaying(false); setOpAngle(Math.max(0, Math.min(Math.PI * 2, rad))); }} valueExtra={<MathFormula latex={formatDegAndRadLatex(opAngle, { degDecimals: 0 })} className="text-[11px]" />} onChange={(v) => { setPlaying(false); setOpAngle(v); }} />
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button type="button" onClick={() => setPolarSlideMode('free')} className={`rounded-lg border py-1 text-[11px] font-medium ${polarSlideMode === 'free' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>自由拖动 P<sub>0</sub></button>
                      <button
                        type="button"
                        onClick={() => {
                          setPolarSlideMode('line');
                          setSlideLineX(directrixXStd);
                        }}
                        className={`rounded-lg border py-1 text-[11px] font-medium ${polarSlideMode === 'line' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}
                      >
                        定点问题
                      </button>
                    </div>
                    {polarSlideMode === 'line' ? (
                      <>
                        <SliderControl
                          id="cw-slx"
                          label="定直线位置"
                          symbol="x₀"
                          value={slideLineX}
                          min={-6}
                          max={6}
                          step={0.1}
                          valueLabel={slideLineX.toFixed(2)}
                          editDecimals={4}
                          valueExtra={isExactRadicalOrFraction(slideLineX) ? <MathFormula latex={`x_0 = ${formatExactLatex(slideLineX)}`} className="text-[11px]" /> : undefined}
                          onChange={setSlideLineX}
                        />
                        <SliderControl id="cw-sly" label="极点纵坐标" symbol="y₀" value={slideY} min={-3.2} max={3.2} step={0.1} valueLabel={slideY.toFixed(2)} onEditStart={() => setPlaying(false)} onChange={(v) => { setPlaying(false); setSlideY(v); }} />
                        <button
                          type="button"
                          onClick={() => setSlideLineX(directrixXStd)}
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] hover:bg-[var(--bg-hover)]"
                        >
                          <MathFormula latex={`\\text{左准线 } x = ${formatExactLatex(directrixXStd)}\\text{（恒过焦点）}`} />
                        </button>
                      </>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="text-xs text-[var(--text-secondary)]">
                          拖动极点 <strong>P<sub>0</sub></strong> <MathFormula latex={formatExactCoordLatex(pole.x, pole.y)} />，观察极线变化。
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button type="button" onClick={() => setPole({ x: 0.7, y: 0.4 })} className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 text-[10px] hover:bg-[var(--bg-hover)]">置于曲线内部</button>
                          <button type="button" onClick={() => setPole({ x: -1.5 * Math.SQRT2, y: 1.2 })} className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 text-[10px] hover:bg-[var(--bg-hover)]">置于曲线外部</button>
                        </div>
                      </div>
                    )}

                    <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium">
                      <input type="checkbox" checked={showCrossChord} onChange={(e) => setShowCrossChord(e.target.checked)} className="accent-[var(--accent)]" />
                      <span>展示找极线构造过程（交错弦法）</span>
                    </label>
                    {showCrossChord && (
                      <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
                        <SliderControl id="cw-cc1" label="第一条弦角" symbol="ψ₁" value={ccAngle1} min={0} max={Math.PI} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(ccAngle1)} editValue={radToDeg(ccAngle1)} editMin={0} editMax={180} editDecimals={0} onCommitEdit={(deg) => setCcAngle1(degToRad(deg))} onCommitPiRad={setCcAngle1} valueExtra={<MathFormula latex={formatDegAndRadLatex(ccAngle1, { degDecimals: 0 })} className="text-[11px]" />} onChange={setCcAngle1} />
                        <SliderControl id="cw-cc2" label="第二条弦角" symbol="ψ₂" value={ccAngle2} min={0} max={Math.PI} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(ccAngle2)} editValue={radToDeg(ccAngle2)} editMin={0} editMax={180} editDecimals={0} onCommitEdit={(deg) => setCcAngle2(degToRad(deg))} onCommitPiRad={setCcAngle2} valueExtra={<MathFormula latex={formatDegAndRadLatex(ccAngle2, { degDecimals: 0 })} className="text-[11px]" />} onChange={setCcAngle2} />
                        <div className="grid grid-cols-4 gap-1">
                          {([
                            { id: 'all', label: '全部' },
                            { id: 'chords', label: '①两弦' },
                            { id: 'intersect', label: '②交点' },
                            { id: 'polar', label: '③极线' },
                          ] as const).map((st) => (
                            <button key={st.id} type="button" onClick={() => setCcStep(st.id)} className={`rounded border py-0.5 text-[10px] font-medium ${ccStep === st.id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'}`}>
                              {st.label}
                            </button>
                          ))}
                        </div>
                        <div className="text-[10px] leading-relaxed text-[var(--text-secondary)]">
                          {crossChord?.mode === 'inside'
                            ? '内点 Q：过 Q 作两弦 AD、BC，对边延长线交于 P = AB∩CD 与 R = AC∩BD（红点），拖动弦角可见 P 始终沿红极线滑动。'
                            : crossChord?.mode === 'outside'
                              ? '外点 P₀：过 P₀ 作两割线 AB、CD，交错弦交于 Q = AD∩BC 与 R = AC∩BD（红点），连线 QR 与切点弦 T₁T₂ 严格重合。'
                              : crossChord?.reason ?? ''}
                        </div>
                        {crossChord?.parallelNote && (
                          <div className="rounded bg-amber-500/12 px-2 py-1 text-[10px] text-amber-800 dark:text-amber-200">
                            {crossChord.parallelNote}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            {tab === 'monge_circle' && (
              <>
                <SliderControl id="cw-mg" label="切线法向角" symbol="θ" value={mgAngle} min={0} max={Math.PI * 2} step={Math.PI / 36} snapStep={Math.PI / 36} valueLabel={formatDegBadgeLabel(mgAngle)} editValue={radToDeg(mgAngle)} editMin={0} editMax={360} editDecimals={0} onEditStart={() => setPlaying(false)} onCommitEdit={(deg) => { setPlaying(false); setMgAngle(degToRad(deg)); }} onCommitPiRad={(rad) => { setPlaying(false); setMgAngle(Math.max(0, Math.min(Math.PI * 2, rad))); }} valueExtra={<MathFormula latex={formatDegAndRadLatex(mgAngle, { degDecimals: 0 })} className="text-[11px]" />} onChange={(v) => { setPlaying(false); setMgAngle(v); }} />
                <div className="flex items-center justify-between text-xs">
                  <label className="flex cursor-pointer items-center gap-1.5"><input type="checkbox" checked={mgShowTrace} onChange={(e) => setMgShowTrace(e.target.checked)} className="accent-[var(--accent)]" /> 轨迹留痕</label>
                  <button type="button" onClick={() => setMgTrace(createEmptyTrace())} className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] hover:bg-[var(--bg-hover)]"><Trash2 className="h-3 w-3" /> 清空</button>
                </div>
              </>
            )}
          </>
        )
      }
      formulas={
        tab === 'eccentricity' ? (
          <>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2"><MathFormula latex={`r(\\theta) = \\frac{${semiLatus.toFixed(2)}}{1 - ${eccentricity.toFixed(2)}\\cos\\theta}`} displayMode /></div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2"><MathFormula latex={conic.cartesianLatex} displayMode /></div>
            {verification && verification.ratio !== null && verification.distDirectrix !== null ? (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs"><MathFormula latex={`\\frac{|PF_1|}{|PH|} = \\frac{${verification.distFocus.toFixed(2)}}{${verification.distDirectrix.toFixed(2)}} = ${verification.ratio.toFixed(3)}`} /></div>
            ) : (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs text-[var(--text-secondary)]">
                {conic.kind === 'circle' ? <>e = 0 时准线位于无穷远处，曲线为圆。</> : '当前动点接近渐近方向，请微调极角 θ。'}
              </div>
            )}
          </>
        ) : tab === 'free_draw' ? (
          <div className="space-y-2 text-xs text-[var(--text-secondary)]">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2"><MathFormula latex={formatConicEquationLatex(wKind, safeA, safeB, pParam)} displayMode /></div>
            <div>实时几何测量结果会显示在画布底部工具条内，支持随曲线动点拖动与动画自动更新。</div>
          </div>
        ) : tab === 'focal_triangle' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={formatConicEquationLatex(wKind === 'hyperbola' ? 'hyperbola' : 'ellipse', safeA, safeB, pParam)} displayMode />
              <MathFormula latex={focalTri.kind === 'ellipse' ? `|PF_1| + |PF_2| = ${formatExactLatex(focalTri.combined)} = 2a` : `\\big||PF_1| - |PF_2|\\big| = ${formatExactLatex(focalTri.combined)} = 2a`} displayMode />
              {focalTri.kind === 'ellipse' && (
                <MathFormula latex={`\\text{周长 } L = 2a + 2c = ${formatExactLatex(focalTri.perimeter)}`} displayMode />
              )}
              <MathFormula latex={`\\theta = \\angle F_1PF_2 = ${formatDegAndRadLatex(focalTri.thetaRad, { degDecimals: 1 })}`} displayMode />
              {focalTri.kind === 'ellipse' && focalTri.maxAngleRad !== null && (
                <div className="mt-0.5 text-center text-[10px] text-amber-700 dark:text-amber-300">
                  短轴顶点处张角最大：{formatDegBadgeLabel(focalTri.maxAngleRad)}
                </div>
              )}
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={focalTri.kind === 'ellipse' ? `S = b^2\\tan\\frac{\\theta}{2} = ${formatExactLatex(focalTri.areaByFormula)}` : `S = b^2\\cot\\frac{\\theta}{2} = ${formatExactLatex(focalTri.areaByFormula)}`} displayMode />
              <div className="text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400">误差 = {formatZeroSafeResidual(focalTri.formulaResidual)}</div>
            </div>
          </div>
        ) : tab === 'chord_midpoint' ? (
          showThirdDef && wKind !== 'parabola' ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
              <MathFormula latex={formatConicEquationLatex(wKind, safeA, safeB, pParam)} displayMode />
              <MathFormula latex={`k_{PA}\\cdot k_{PB} = ${thirdDef.product !== null ? formatExactLatex(thirdDef.product, 4) : '\\text{—}'}`} displayMode />
              <MathFormula latex={`e^2 - 1 = ${formatExactLatex(thirdDef.eSquaredMinusOne, 4)}`} displayMode />
              {thirdDef.residual !== null && (
                <div className="text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400">误差 = {formatZeroSafeResidual(thirdDef.residual)}</div>
              )}
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-[11px] space-y-1">
                <div>位置关系：{chordRes.relation === 'secant' ? '相交弦（两交点）' : chordRes.relation === 'tangent' ? '相切（单切点）' : chordRes.relation === 'asymptote_parallel' ? '平行渐近线（退化一次方程，单交点）' : '相离（无实交点）'}</div>
                {chordRes.relation !== 'asymptote_parallel' && <div>判别式 Δ = {chordRes.discriminant.toFixed(3)}</div>}
                {chordRes.chordLength !== null && <div>弦长 |AB| = {chordRes.chordLength.toFixed(4)}</div>}
              </div>
              {chordRes.midpointLawObserved !== null && (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                  <MathFormula latex={wKind === 'parabola' ? `k_{AB}\\cdot y_M = ${chordRes.midpointLawObserved.toFixed(3)}\\ (p=${formatExactLatex(chordRes.midpointLawTheory)})` : `k_{AB}\\cdot k_{OM} = ${chordRes.midpointLawObserved.toFixed(3)}\\ (${formatExactLatex(chordRes.midpointLawTheory)})`} displayMode />
                </div>
              )}
            </div>
          )
        ) : tab === 'parabola_focal' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 space-y-1">
              <MathFormula latex={formatConicEquationLatex('parabola', safeA, safeB, pParam)} displayMode />
              <MathFormula latex={`|AB| = \\frac{2p}{\\sin^2\\theta} = ${formatExactLatex(paraFocal.theoryLength, 3)}`} displayMode />
              <MathFormula latex={`x_1 + x_2 + p = ${formatExactLatex(paraFocal.x1PlusX2PlusP, 3)}`} displayMode />
              <MathFormula latex={`\\frac{1}{|AF|} + \\frac{1}{|BF|} = ${formatExactLatex(paraFocal.reciprocalSum, 4)} = \\frac{2}{p}`} displayMode />
            </div>
            <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-center font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
              直径圆相切准线误差 = {formatZeroSafeResidual(paraFocal.tangencyResidual)} · 倒数和误差 = {formatZeroSafeResidual(paraFocal.reciprocalResidual)}
            </div>
          </div>
        ) : tab === 'optics_polar' ? (
          opMode === 'optics' ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
              <MathFormula latex={`\\theta_{\\text{in}} = ${formatDegBadgeLabel(optical.angleInRad).replace('°', '^\\circ')},\\quad \\theta_{\\text{out}} = ${formatDegBadgeLabel(optical.angleOutRad).replace('°', '^\\circ')}`} displayMode />
              <div className="text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400">反射角误差 = {formatZeroSafeResidual(optical.angleResidual)} rad</div>
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 space-y-1">
                <MathFormula latex={formatConicEquationLatex(wKind, safeA, safeB, pParam)} displayMode />
                <div className="text-center text-[10px] text-[var(--text-muted)]">
                  {wKind !== 'parabola' && (
                    <MathFormula latex={`\\text{顶点 } (${formatExactLatex(-safeA)},0),\\ (${formatExactLatex(safeA)},0)\\quad \\text{焦点 } (${formatExactLatex(-focalC)},0),\\ (${formatExactLatex(focalC)},0)`} />
                  )}
                </div>
                <MathFormula latex={`\\text{极线：} ${polarRes.equationLatex}`} displayMode />
              </div>
              {polarSlideMode === 'line' && (
                <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-center text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <MathFormula latex={`\\text{切点弦恒过：} ${polarFixed.labelLatex}`} />
                </div>
              )}
              {crossChord && crossChord.valid && (
                <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-center font-mono text-[10px] text-rose-700 dark:text-rose-300">
                  交错弦误差：{crossChord.residual1 !== null && crossChord.residual1 !== undefined ? formatZeroSafeResidual(crossChord.residual1) : '—'} / {crossChord.residual2 !== null && crossChord.residual2 !== undefined ? formatZeroSafeResidual(crossChord.residual2) : '—'}
                </div>
              )}
              <div className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${polarRes.position === 'outside' ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : polarRes.position === 'on' ? 'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300' : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200'}`}>
                {polarRes.position === 'outside' ? <>极点在曲线外：极线即切点弦 T<sub>1</sub>T<sub>2</sub>。</> : polarRes.position === 'on' ? <>极点在曲线上：极线退化为该点切线。</> : polarRes.position === 'inside' ? '极点在曲线内：极线在外部且无实切点。' : '极点位于中心：极线趋于无穷远处。'}
              </div>
            </div>
          )
        ) : (
          <div className="space-y-2 text-xs">
            {mongeRes.reason && <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-amber-800 dark:text-amber-200">{mongeRes.reason}</div>}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={mongeRes.isParabolaDirectrix ? `x = -\\frac{p}{2} = ${formatExactLatex(-pParam * 0.5)}\\text{（准线）}` : mongeRes.radius !== null ? (wKind === 'ellipse' ? `R = \\sqrt{a^2 + b^2} = ${formatExactLatex(mongeRes.radius, 3)}` : `R = \\sqrt{a^2 - b^2} = ${formatExactLatex(mongeRes.radius, 3)}`) : `R\\text{ 虚化（无实交点）}`} displayMode />
            </div>
          </div>
        )
      }
      intuition={intuitionContent}
    />
  );
}
