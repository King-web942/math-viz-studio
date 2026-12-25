import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Trash2 } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D, type Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import { createDrawHelpers, MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import {
  drawDraggableHandle,
  drawWorldAngleArc,
  drawWorldCircle,
  drawWorldInfiniteLine,
  drawWorldPolygon,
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
  computeConicGeometry,
  computeConicVerification,
  sampleConicBranches,
} from '../math/conics';
import {
  computeFocalTriangle,
  computeMongeCircle,
  computeOpticalReflection,
  computeParabolaFocalChord,
  computePolarLine,
  intersectLineWithConic,
  sampleStandardConic,
  type WorkshopConicKind,
} from '../math/conicsWorkshop';
import type { Pt } from '../math/planeGeometry';

type WorkshopTab =
  | 'eccentricity'
  | 'focal_triangle'
  | 'chord_midpoint'
  | 'parabola_focal'
  | 'optics_polar'
  | 'monge_circle';

const DEFAULT_VIEWPORT: Viewport2D = { centerX: 0.4, centerY: 0, scaleX: 54, scaleY: 54 };
const WORKSHOP_VP: Viewport2D = { centerX: 0, centerY: 0, scaleX: 58, scaleY: 58 };

const E_PRESETS: Array<{ label: string; value: number }> = [
  { label: '圆 (0)', value: 0 },
  { label: '椭圆 (0.6)', value: 0.6 },
  { label: '抛物线 (1)', value: 1.0 },
  { label: '双曲线 (1.5)', value: 1.5 },
];

export default function ConicEccentricityLab() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<WorkshopTab>('eccentricity');

  // === Tab 1: Original Eccentricity Evolution (100% preserved) ===
  const [eccentricity, setEccentricity] = useState<number>(0.6);
  const [semiLatus, setSemiLatus] = useState<number>(1.8);
  const [pointAngle, setPointAngle] = useState<number>(Math.PI / 3);
  const [showDirectrix, setShowDirectrix] = useState<boolean>(true);
  const [showAsymptotes, setShowAsymptotes] = useState<boolean>(true);
  const [showVerification, setShowVerification] = useState<boolean>(true);
  const [playing, setPlaying] = useState<boolean>(false);

  // === Shared Workshop Standard Conic Parameters ===
  const [wKind, setWKind] = useState<WorkshopConicKind>('ellipse');
  const [aParam, setAParam] = useState<number>(3.0);
  const [bParam, setBParam] = useState<number>(2.0);
  const [pParam, setPParam] = useState<number>(1.6);

  // Tab 2: Focal triangle
  const [ftAngle, setFtAngle] = useState<number>(Math.PI / 3);

  // Tab 3: Chord & midpoint-chord (点差法)
  const [lineK, setLineK] = useState<number>(0.5);
  const [lineM, setLineM] = useState<number>(0.8);

  // Tab 4: Parabola focal chord
  const [pfAngle, setPfAngle] = useState<number>(Math.PI / 3);

  // Tab 5: Optics & pole-polar
  const [opMode, setOpMode] = useState<'optics' | 'polar'>('optics');
  const [opAngle, setOpAngle] = useState<number>(Math.PI / 4);
  const [pole, setPole] = useState<Pt>({ x: 4.5, y: 2.2 });

  // Tab 6: Monge circle (45° keeps both ellipse & hyperbola a>b orthogonal tangents simultaneously valid)
  const [mgAngle, setMgAngle] = useState<number>(Math.PI / 4);
  const [mgTrace, setMgTrace] = useState<Pt[]>([]);
  const [mgShowTrace, setMgShowTrace] = useState<boolean>(true);

  const [hoverId, setHoverId] = useState<string | null>(null);
  const dragIdRef = useRef<string | null>(null);

  // Ensure a > b cleanly in ellipse mode if user adjusts sliders
  const safeA = wKind === 'ellipse' ? Math.max(aParam, bParam + 0.25) : aParam;
  const safeB = wKind === 'ellipse' ? Math.min(bParam, safeA - 0.25) : bParam;

  // Auto-clear Monge trace when curve parameters or tab change
  useEffect(() => {
    setMgTrace([]);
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
  }, [playing, tab, opMode]);

  // Original Tab 1 memos
  const conic = useMemo(() => computeConicGeometry(semiLatus, eccentricity), [semiLatus, eccentricity]);
  const branches = useMemo(() => sampleConicBranches(semiLatus, eccentricity, 48, 720), [semiLatus, eccentricity]);
  const verification = useMemo(
    () => computeConicVerification(semiLatus, eccentricity, pointAngle),
    [semiLatus, eccentricity, pointAngle],
  );

  // Workshop memos
  const stdBranches = useMemo(
    () => sampleStandardConic(wKind, safeA, safeB, pParam, 14),
    [wKind, safeA, safeB, pParam],
  );

  const focalTri = useMemo(
    () => computeFocalTriangle(wKind === 'hyperbola' ? 'hyperbola' : 'ellipse', safeA, safeB, ftAngle),
    [wKind, safeA, safeB, ftAngle],
  );

  const chordRes = useMemo(
    () => intersectLineWithConic(wKind, safeA, safeB, pParam, lineK, lineM),
    [wKind, safeA, safeB, pParam, lineK, lineM],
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
  const optical = useMemo(
    () => computeOpticalReflection(wKind, safeA, safeB, pParam, opAngle),
    [wKind, safeA, safeB, pParam, opAngle],
  );
  const polarRes = useMemo(
    () => computePolarLine(wKind, safeA, safeB, pParam, pole),
    [wKind, safeA, safeB, pParam, pole],
  );
  const mongeRes = useMemo(
    () => computeMongeCircle(wKind, safeA, safeB, pParam, mgAngle),
    [wKind, safeA, safeB, pParam, mgAngle],
  );

  // Record Monge circle trace points cleanly
  useEffect(() => {
    if (tab !== 'monge_circle' || !mgShowTrace || !mongeRes.intersection) return;
    const ptCur = mongeRes.intersection;
    setMgTrace((prev) => {
      if (prev.length > 0 && Math.hypot(prev[prev.length - 1].x - ptCur.x, prev[prev.length - 1].y - ptCur.y) < 0.06) {
        return prev;
      }
      return [...prev.slice(-260), ptCur];
    });
  }, [tab, mgShowTrace, mongeRes.intersection]);

  const makeTempHelpers = (info: Canvas2DPointerContext) => {
    const dummyCtx = { save() {}, restore() {} } as unknown as CanvasRenderingContext2D;
    return createDrawHelpers(dummyCtx, info.viewport, info.width, info.height, {
      isDark, background: '', gridMinor: '', gridMajor: '', axis: '', tickText: '', labelBg: '',
      primary: '', secondary: '', accentRose: '', accentEmerald: '', accentAmber: '', accentViolet: '', accentCyan: '', muted: '',
    });
  };

  const handlePointerDown = useCallback(
    (info: Canvas2DPointerContext) => {
      if (tab === 'optics_polar' && opMode === 'polar') {
        const hit = hitTestHandle(info.screen, [{ id: 'pole', pt: pole }], makeTempHelpers(info), 18);
        if (hit) {
          dragIdRef.current = hit;
          setHoverId(hit);
          return true;
        }
      }
      return false;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab, opMode, pole, isDark],
  );

  const handlePointerMove = useCallback((info: Canvas2DPointerContext) => {
    if (dragIdRef.current === 'pole') {
      setPole({ x: Number(info.world.x.toFixed(2)), y: Number(info.world.y.toFixed(2)) });
    }
  }, []);

  const handlePointerUp = useCallback(() => {
    dragIdRef.current = null;
  }, []);

  const handlePointerHover = useCallback(
    (info: Canvas2DPointerContext | null) => {
      if (!info || !(tab === 'optics_polar' && opMode === 'polar')) {
        setHoverId(null);
        return;
      }
      setHoverId(hitTestHandle(info.screen, [{ id: 'pole', pt: pole }], makeTempHelpers(info), 18));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab, opMode, pole, isDark],
  );

  const onDraw = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      viewport: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      const bounds = getWorldBounds(viewport, width, height);

      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      if (tab === 'eccentricity') {
        if (showDirectrix && conic.directrixX !== null) {
          helpers.drawSegment(conic.directrixX, bounds.yMin - 2, conic.directrixX, bounds.yMax + 2, theme.accentAmber, 1.8, [6, 5]);
          helpers.drawLabel(`准线 x = ${conic.directrixX.toFixed(2)}`, conic.directrixX, bounds.yMax - 0.55, theme.accentAmber, {
            offsetX: 6, offsetY: 12, font: MATH_CANVAS_FONT(11, 'bold'),
          });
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
        helpers.drawPoint(conic.focus1.x, conic.focus1.y, theme.accentRose, 6);
        helpers.drawLabel('F₁(0,0)', conic.focus1.x, conic.focus1.y, theme.accentRose, { offsetX: 8, offsetY: 14, font: MATH_CANVAS_FONT(11, 'bold') });

        if (showVerification && verification) {
          const pt = verification.point;
          const inRange =
            Math.abs(pt.x - viewport.centerX) < (width / viewport.scaleX) * 1.6 &&
            Math.abs(pt.y - viewport.centerY) < (height / viewport.scaleY) * 1.6;
          if (inRange) {
            helpers.drawSegment(0, 0, pt.x, pt.y, theme.accentRose, 2, [4, 3]);
            helpers.drawLabel(`|PF₁|=${verification.distFocus.toFixed(2)}`, pt.x * 0.5, pt.y * 0.5, theme.accentRose, { offsetX: 6, offsetY: -8, font: MATH_CANVAS_FONT(11, 'bold') });
            if (conic.directrixX !== null && verification.distDirectrix !== null) {
              const hx = conic.directrixX;
              const hy = pt.y;
              helpers.drawSegment(pt.x, pt.y, hx, hy, theme.accentAmber, 2, [4, 3]);
              helpers.drawPoint(hx, hy, theme.accentAmber, 4.5);
              helpers.drawLabel('H', hx, hy, theme.accentAmber, { offsetX: -14, offsetY: -8, font: MATH_CANVAS_FONT(11, 'bold') });
              helpers.drawLabel(`|PH|=${verification.distDirectrix.toFixed(2)}`, (pt.x + hx) * 0.5, hy, theme.accentAmber, { offsetX: 0, offsetY: -12, align: 'center', font: MATH_CANVAS_FONT(11, 'bold') });
            }
            helpers.drawPoint(pt.x, pt.y, theme.accentEmerald, 6.2);
            helpers.drawLabel('P', pt.x, pt.y, theme.accentEmerald, { offsetX: 9, offsetY: -10, font: MATH_CANVAS_FONT(12, 'bold') });
          }
        }
        return;
      }

      // Draw standard conic curve for tabs 2..6
      const drawCurve = tab === 'parabola_focal'
        ? sampleStandardConic('parabola', safeA, safeB, pParam, 14)
        : tab === 'focal_triangle'
          ? sampleStandardConic(wKind === 'hyperbola' ? 'hyperbola' : 'ellipse', safeA, safeB, pParam, 14)
          : stdBranches;
      for (const br of drawCurve) helpers.drawPolyline(br, theme.primary, 2.6);

      if (tab === 'focal_triangle') {
        const { P, F1, F2, thetaRad } = focalTri;
        drawWorldPolygon(ctx, helpers, [F1, F2, P], {
          stroke: '#059669',
          fill: 'rgba(5,150,105,0.13)',
          lineWidth: 2,
        });
        helpers.drawSegment(P.x, P.y, F1.x, F1.y, '#e11d48', 2.2);
        helpers.drawSegment(P.x, P.y, F2.x, F2.y, '#0891b2', 2.2);
        drawWorldAngleArc(ctx, helpers, P, F1, F2, '#d97706', {
          radiusPx: 26,
          fill: 'rgba(217,119,6,0.16)',
          label: `${radToDeg(thetaRad).toFixed(1)}°`,
        });
        helpers.drawPoint(F1.x, F1.y, '#e11d48', 5);
        helpers.drawLabel('F₁', F1.x, F1.y, '#e11d48', { offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawPoint(F2.x, F2.y, '#0891b2', 5);
        helpers.drawLabel('F₂', F2.x, F2.y, '#0891b2', { offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawPoint(P.x, P.y, '#059669', 6);
        helpers.drawLabel('P', P.x, P.y, '#059669', { font: MATH_CANVAS_FONT(12, 'bold') });
      } else if (tab === 'chord_midpoint') {
        if (wKind === 'hyperbola') {
          const sl = safeB / safeA;
          helpers.drawFunction((x) => sl * x, theme.accentViolet, 1.2, { dash: [5, 5], samples: 10 });
          helpers.drawFunction((x) => -sl * x, theme.accentViolet, 1.2, { dash: [5, 5], samples: 10 });
        }
        if (midpointLocusPts.length >= 2) {
          helpers.drawPolyline(midpointLocusPts, '#d97706', 1.8, [5, 4]);
        }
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
      } else if (tab === 'parabola_focal') {
        const { focus, directrixX, A, B, footA, footB, circleCenter, circleRadius } = paraFocal;
        helpers.drawSegment(directrixX, bounds.yMin - 2, directrixX, bounds.yMax + 2, '#d97706', 2, [6, 5]);
        helpers.drawLabel(`准线 x=${directrixX.toFixed(2)}`, directrixX, bounds.yMax - 0.5, '#d97706', { offsetX: 6, offsetY: 12, font: MATH_CANVAS_FONT(11, 'bold') });
        drawWorldCircle(ctx, helpers, viewport, circleCenter, circleRadius, {
          stroke: '#7c3aed',
          fill: 'rgba(124,58,237,0.08)',
          lineWidth: 1.8,
        });
        helpers.drawSegment(A.x, A.y, B.x, B.y, '#e11d48', 2.4);
        helpers.drawSegment(A.x, A.y, footA.x, footA.y, '#059669', 1.7, [4, 3]);
        helpers.drawSegment(B.x, B.y, footB.x, footB.y, '#059669', 1.7, [4, 3]);
        drawWorldRightAngle(ctx, helpers, footA, A, { x: directrixX, y: footA.y - 1 }, '#059669', 8);
        drawWorldRightAngle(ctx, helpers, footB, B, { x: directrixX, y: footB.y + 1 }, '#059669', 8);
        helpers.drawPoint(focus.x, focus.y, '#e11d48', 5.5);
        helpers.drawLabel('F', focus.x, focus.y, '#e11d48', { offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawPoint(A.x, A.y, '#2563eb', 5);
        helpers.drawLabel('A', A.x, A.y, '#2563eb', { font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawPoint(B.x, B.y, '#2563eb', 5);
        helpers.drawLabel('B', B.x, B.y, '#2563eb', { font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawPoint(circleCenter.x, circleCenter.y, '#7c3aed', 4.5);
        helpers.drawLabel('M', circleCenter.x, circleCenter.y, '#7c3aed', { font: MATH_CANVAS_FONT(11, 'bold') });
      } else if (tab === 'optics_polar') {
        if (opMode === 'optics') {
          const { P, F1, F2, tangentDir, normalDir, reflectedDir } = optical;
          // Tangent line & normal line
          drawWorldInfiniteLine(helpers, viewport, width, height, {
            a: -tangentDir.y, b: tangentDir.x, c: tangentDir.y * P.x - tangentDir.x * P.y,
          }, '#d97706', 1.7, [5, 4]);
          helpers.drawSegment(P.x - normalDir.x * 1.4, P.y - normalDir.y * 1.4, P.x + normalDir.x * 1.4, P.y + normalDir.y * 1.4, theme.muted, 1.3, [3, 3]);
          // Incident ray F1 -> P
          helpers.drawVector(F1.x, F1.y, P.x, P.y, '#e11d48', 2.3);
          // Reflected ray
          const rayLen = wKind === 'ellipse' && F2 ? Math.hypot(F2.x - P.x, F2.y - P.y) : 5.5;
          const endX = P.x + reflectedDir.x * rayLen;
          const endY = P.y + reflectedDir.y * rayLen;
          helpers.drawVector(P.x, P.y, endX, endY, '#059669', 2.3);
          if (wKind === 'hyperbola' && F2) {
            helpers.drawSegment(P.x, P.y, F2.x, F2.y, '#059669', 1.3, [4, 4]);
          }
          helpers.drawPoint(F1.x, F1.y, '#e11d48', 5);
          helpers.drawLabel('F₁', F1.x, F1.y, '#e11d48', { offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
          if (F2) {
            helpers.drawPoint(F2.x, F2.y, '#0891b2', 5);
            helpers.drawLabel('F₂', F2.x, F2.y, '#0891b2', { offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
          }
          helpers.drawPoint(P.x, P.y, '#d97706', 6);
          helpers.drawLabel('P', P.x, P.y, '#d97706', { font: MATH_CANVAS_FONT(12, 'bold') });
        } else {
          if (polarRes.line) {
            drawWorldInfiniteLine(helpers, viewport, width, height, polarRes.line, '#7c3aed', 2.1, polarRes.position === 'inside' ? [6, 4] : []);
          }
          if (polarRes.position === 'outside' && polarRes.tangentPoints.length === 2) {
            const [T1, T2] = polarRes.tangentPoints;
            helpers.drawSegment(pole.x, pole.y, T1.x, T1.y, '#e11d48', 1.9, [5, 3]);
            helpers.drawSegment(pole.x, pole.y, T2.x, T2.y, '#e11d48', 1.9, [5, 3]);
            helpers.drawSegment(T1.x, T1.y, T2.x, T2.y, '#059669', 2.4);
            helpers.drawPoint(T1.x, T1.y, '#e11d48', 5);
            helpers.drawLabel('T₁', T1.x, T1.y, '#e11d48', { font: MATH_CANVAS_FONT(11, 'bold') });
            helpers.drawPoint(T2.x, T2.y, '#e11d48', 5);
            helpers.drawLabel('T₂', T2.x, T2.y, '#e11d48', { font: MATH_CANVAS_FONT(11, 'bold') });
          }
          drawDraggableHandle(ctx, helpers, pole, '#d97706', 'P₀', { active: hoverId === 'pole' });
        }
      } else {
        // Monge circle
        if (mongeRes.exists && !mongeRes.isParabolaDirectrix && mongeRes.radius !== null) {
          drawWorldCircle(ctx, helpers, viewport, { x: 0, y: 0 }, mongeRes.radius, {
            stroke: 'rgba(124,58,237,0.38)',
            lineWidth: 1.6,
            dash: [6, 4],
          });
        } else if (mongeRes.isParabolaDirectrix) {
          helpers.drawSegment(-pParam * 0.5, bounds.yMin - 2, -pParam * 0.5, bounds.yMax + 2, 'rgba(124,58,237,0.45)', 1.8, [6, 4]);
        }
        if (mgShowTrace && mgTrace.length >= 2) {
          helpers.drawPolyline(mgTrace, '#7c3aed', 2.4);
        }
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
    },
    [
      tab, conic, branches, showAsymptotes, showDirectrix, showVerification, verification,
      wKind, safeA, safeB, pParam, stdBranches, focalTri,
      lineK, lineM, chordRes, midpointLocusPts,
      paraFocal, opMode, optical, polarRes, pole, hoverId,
      mongeRes, mgShowTrace, mgTrace,
    ],
  );

  const badgeClass =
    conic.kind === 'circle'
      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
      : conic.kind === 'ellipse'
        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
        : conic.kind === 'parabola'
          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
          : 'bg-violet-500/15 text-violet-700 dark:text-violet-300';

  const canAnimate =
    tab === 'eccentricity' ||
    tab === 'focal_triangle' ||
    (tab === 'optics_polar' && opMode === 'optics') ||
    tab === 'monge_circle';

  const showStandardKindPicker = tab === 'chord_midpoint' || tab === 'optics_polar' || tab === 'monge_circle';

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
              initialViewport={tab === 'eccentricity' ? DEFAULT_VIEWPORT : WORKSHOP_VP}
              isDark={isDark}
              onDraw={onDraw}
              onCustomPointerDown={handlePointerDown}
              onCustomPointerMove={handlePointerMove}
              onCustomPointerUp={handlePointerUp}
              onPointerHover={handlePointerHover}
              canvasCursor={dragIdRef.current ? 'grabbing' : hoverId ? 'grab' : undefined}
              testId="conic-canvas-container"
              toolbarExtra={
                canAnimate ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!playing && tab === 'focal_triangle' && ftAngle >= Math.PI * 2 - 1e-4) setFtAngle(0);
                      if (!playing && tab === 'optics_polar' && opAngle >= Math.PI * 2 - 1e-4) setOpAngle(0);
                      if (!playing && tab === 'monge_circle' && mgAngle >= Math.PI * 2 - 1e-4) {
                        setMgAngle(0);
                        setMgTrace([]);
                      }
                      setPlaying((p) => !p);
                    }}
                    title={playing ? '暂停动画' : '播放动画'}
                    aria-label={playing ? '暂停动画' : '播放动画'}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                      playing
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {playing ? '暂停' : '动点'}
                  </button>
                ) : undefined
              }
            />
          </div>
        </div>
      }
      controls={
        tab === 'eccentricity' ? (
          <>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-secondary)]">当前曲线类型</span>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}>{conic.label}</span>
            </div>
            <SliderControl id="conic-e" label="离心率" symbol="e" value={eccentricity} min={0} max={2.5} step={0.01} valueLabel={eccentricity.toFixed(2)} accentColor="#2563eb" minLabel="0 (圆)" maxLabel="2.5 (双曲线)" onChange={setEccentricity} />
            <div className="grid grid-cols-2 gap-1.5">
              {E_PRESETS.map((preset) => (
                <button key={preset.label} type="button" onClick={() => setEccentricity(preset.value)} className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${Math.abs(eccentricity - preset.value) < 0.015 ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'}`}>
                  {preset.label}
                </button>
              ))}
            </div>
            <SliderControl id="conic-p" label="半通径参数" symbol="p = ed" value={semiLatus} min={0.8} max={3.0} step={0.05} valueLabel={semiLatus.toFixed(2)} accentColor="#d97706" onChange={setSemiLatus} />
            <SliderControl
              id="conic-theta"
              label="验证动点极角"
              symbol="θ"
              value={pointAngle}
              min={-Math.PI}
              max={Math.PI}
              step={Math.PI / 36}
              snapStep={Math.PI / 36}
              valueLabel={formatDegBadgeLabel(pointAngle)}
              editValue={radToDeg(pointAngle)}
              editMin={-180}
              editMax={180}
              editDecimals={0}
              onCommitEdit={(deg) => { setPlaying(false); setPointAngle(degToRad(deg)); }}
              onCommitPiRad={(rad) => { setPlaying(false); setPointAngle(Math.max(-Math.PI, Math.min(Math.PI, rad))); }}
              valueExtra={<MathFormula latex={formatDegAndRadLatex(pointAngle, { degDecimals: 0 })} className="text-[11px]" />}
              accentColor="#059669"
              minLabel="-π"
              maxLabel="π"
              onChange={(v) => { setPlaying(false); setPointAngle(v); }}
            />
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
              <SliderControl id="cw-p" label="焦准距参数" symbol="p" value={pParam} min={0.6} max={3.0} step={0.1} valueLabel={pParam.toFixed(1)} accentColor="#d97706" onChange={setPParam} />
            ) : (
              <>
                <SliderControl id="cw-a" label="半长/实轴" symbol="a" value={safeA} min={1.2} max={4.2} step={0.1} valueLabel={safeA.toFixed(1)} accentColor="#2563eb" onChange={setAParam} />
                <SliderControl id="cw-b" label="半短/虚轴" symbol="b" value={safeB} min={0.8} max={3.2} step={0.1} valueLabel={safeB.toFixed(1)} accentColor="#059669" onChange={setBParam} />
              </>
            )}

            {tab === 'focal_triangle' && (
              <SliderControl
                id="cw-ft"
                label="动点参数角"
                symbol="φ"
                value={ftAngle}
                min={0}
                max={Math.PI * 2}
                step={Math.PI / 36}
                snapStep={Math.PI / 36}
                valueLabel={formatDegBadgeLabel(ftAngle)}
                editValue={radToDeg(ftAngle)}
                editMin={0}
                editMax={360}
                editDecimals={0}
                onCommitEdit={(deg) => { setPlaying(false); setFtAngle(degToRad(deg)); }}
                onCommitPiRad={(rad) => { setPlaying(false); setFtAngle(Math.max(0, Math.min(Math.PI * 2, rad))); }}
                valueExtra={<MathFormula latex={formatDegAndRadLatex(ftAngle, { degDecimals: 0 })} className="text-[11px]" />}
                onChange={(v) => { setPlaying(false); setFtAngle(v); }}
              />
            )}

            {tab === 'chord_midpoint' && (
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

            {tab === 'parabola_focal' && (
              <SliderControl
                id="cw-pf"
                label="焦点弦倾角"
                symbol="θ"
                value={pfAngle}
                min={Math.PI / 12}
                max={(11 * Math.PI) / 12}
                step={Math.PI / 36}
                snapStep={Math.PI / 36}
                valueLabel={formatDegBadgeLabel(pfAngle)}
                editValue={radToDeg(pfAngle)}
                editMin={15}
                editMax={165}
                editDecimals={0}
                onCommitEdit={(deg) => setPfAngle(degToRad(deg))}
                onCommitPiRad={setPfAngle}
                valueExtra={<MathFormula latex={formatDegAndRadLatex(pfAngle, { degDecimals: 0 })} className="text-[11px]" />}
                onChange={setPfAngle}
              />
            )}

            {tab === 'optics_polar' && (
              <>
                <div className="grid grid-cols-2 gap-1.5">
                  <button type="button" onClick={() => { setPlaying(false); setOpMode('optics'); }} className={`rounded-lg border py-1 text-xs font-medium ${opMode === 'optics' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>光学反射</button>
                  <button type="button" onClick={() => { setPlaying(false); setOpMode('polar'); }} className={`rounded-lg border py-1 text-xs font-medium ${opMode === 'polar' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>极点与极线</button>
                </div>
                {opMode === 'optics' ? (
                  <SliderControl
                    id="cw-op"
                    label="反射点参数角"
                    symbol="φ"
                    value={opAngle}
                    min={0}
                    max={Math.PI * 2}
                    step={Math.PI / 36}
                    snapStep={Math.PI / 36}
                    valueLabel={formatDegBadgeLabel(opAngle)}
                    editValue={radToDeg(opAngle)}
                    editMin={0}
                    editMax={360}
                    editDecimals={0}
                    onCommitEdit={(deg) => { setPlaying(false); setOpAngle(degToRad(deg)); }}
                    onCommitPiRad={(rad) => { setPlaying(false); setOpAngle(Math.max(0, Math.min(Math.PI * 2, rad))); }}
                    valueExtra={<MathFormula latex={formatDegAndRadLatex(opAngle, { degDecimals: 0 })} className="text-[11px]" />}
                    onChange={(v) => { setPlaying(false); setOpAngle(v); }}
                  />
                ) : (
                  <div className="text-xs text-[var(--text-secondary)]">
                    在画布上直接拖动极点 <strong>P<sub>0</sub></strong> ({pole.x.toFixed(2)}, {pole.y.toFixed(2)})，观察极线与双切线切点弦如何随位置（外/上/内）切换。
                  </div>
                )}
              </>
            )}

            {tab === 'monge_circle' && (
              <>
                <SliderControl
                  id="cw-mg"
                  label="切线法向角"
                  symbol="θ"
                  value={mgAngle}
                  min={0}
                  max={Math.PI * 2}
                  step={Math.PI / 36}
                  snapStep={Math.PI / 36}
                  valueLabel={formatDegBadgeLabel(mgAngle)}
                  editValue={radToDeg(mgAngle)}
                  editMin={0}
                  editMax={360}
                  editDecimals={0}
                  onCommitEdit={(deg) => { setPlaying(false); setMgAngle(degToRad(deg)); }}
                  onCommitPiRad={(rad) => { setPlaying(false); setMgAngle(Math.max(0, Math.min(Math.PI * 2, rad))); }}
                  valueExtra={<MathFormula latex={formatDegAndRadLatex(mgAngle, { degDecimals: 0 })} className="text-[11px]" />}
                  onChange={(v) => { setPlaying(false); setMgAngle(v); }}
                />
                <div className="flex items-center justify-between text-xs">
                  <label className="flex cursor-pointer items-center gap-1.5"><input type="checkbox" checked={mgShowTrace} onChange={(e) => setMgShowTrace(e.target.checked)} className="accent-[var(--accent)]" /> 轨迹留痕</label>
                  <button type="button" onClick={() => setMgTrace([])} className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] hover:bg-[var(--bg-hover)]"><Trash2 className="h-3 w-3" /> 清空</button>
                </div>
              </>
            )}
          </>
        )
      }
      formulas={
        tab === 'eccentricity' ? (
          <>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={`r(\\theta) = \\frac{${semiLatus.toFixed(2)}}{1 - ${eccentricity.toFixed(2)}\\cos\\theta}`} displayMode />
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={conic.cartesianLatex} displayMode />
            </div>
            {verification && verification.ratio !== null && verification.distDirectrix !== null ? (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
                <MathFormula latex={`\\frac{|PF_1|}{|PH|} = \\frac{${verification.distFocus.toFixed(2)}}{${verification.distDirectrix.toFixed(2)}} = ${verification.ratio.toFixed(3)}`} />
              </div>
            ) : (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs text-[var(--text-secondary)]">
                {conic.kind === 'circle' ? <>e = 0 时准线位于无穷远处，曲线为以 F<sub>1</sub> 为圆心、半径为 p 的圆。</> : '当前动点接近渐近方向，请微调极角 θ 观察有限验证线段。'}
              </div>
            )}
          </>
        ) : tab === 'focal_triangle' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula
                latex={focalTri.kind === 'ellipse'
                  ? `|PF_1| + |PF_2| = ${focalTri.combined.toFixed(3)} = 2a`
                  : `\\big||PF_1| - |PF_2|\\big| = ${focalTri.combined.toFixed(3)} = 2a`}
                displayMode
              />
              <MathFormula latex={`\\angle F_1PF_2 = ${formatDegAndRadLatex(focalTri.thetaRad, { degDecimals: 1 })}`} displayMode />
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula
                latex={focalTri.kind === 'ellipse'
                  ? `S = b^2\\tan\\frac{\\theta}{2} = ${focalTri.areaByFormula.toFixed(3)}`
                  : `S = b^2\\cot\\frac{\\theta}{2} = ${focalTri.areaByFormula.toFixed(3)}`}
                displayMode
              />
              <div className="text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                叉积面积 = {focalTri.areaByCross.toFixed(3)}（误差 {focalTri.formulaResidual.toExponential(2)}）
              </div>
            </div>
          </div>
        ) : tab === 'chord_midpoint' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-[11px] space-y-1">
              <div>
                位置关系：{
                  chordRes.relation === 'secant' ? '相交弦（两交点）'
                    : chordRes.relation === 'tangent' ? '相切（单切点）'
                      : chordRes.relation === 'asymptote_parallel' ? '平行渐近线（退化一次方程，单交点）'
                        : '相离（无实交点）'
                }
              </div>
              {chordRes.relation !== 'asymptote_parallel' && <div>判别式 Δ = {chordRes.discriminant.toFixed(3)}</div>}
              {chordRes.chordLength !== null && <div>弦长 |AB| = {chordRes.chordLength.toFixed(4)}</div>}
            </div>
            {chordRes.midpointLawObserved !== null && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                <MathFormula
                  latex={wKind === 'parabola'
                    ? `k_{AB}\\cdot y_M = ${chordRes.midpointLawObserved.toFixed(3)}\\ (\\text{理论 } p=${chordRes.midpointLawTheory.toFixed(3)})`
                    : `k_{AB}\\cdot k_{OM} = ${chordRes.midpointLawObserved.toFixed(3)}\\ (\\text{理论 } ${chordRes.midpointLawTheory.toFixed(3)})`}
                  displayMode
                />
              </div>
            )}
          </div>
        ) : tab === 'parabola_focal' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={`|AB| = \\frac{2p}{\\sin^2\\theta} = ${paraFocal.theoryLength.toFixed(3)}`} displayMode />
              <div className="text-center font-mono text-[10px] text-[var(--text-muted)]">
                实测 |AF|={paraFocal.af.toFixed(2)} (准距 {paraFocal.distDirectrixA.toFixed(2)}) · |BF|={paraFocal.bf.toFixed(2)} (准距 {paraFocal.distDirectrixB.toFixed(2)})
              </div>
            </div>
            <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-center font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
              直径圆相切准线误差 = {paraFocal.tangencyResidual.toExponential(2)}
            </div>
          </div>
        ) : tab === 'optics_polar' ? (
          opMode === 'optics' ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
              <MathFormula latex={`\\theta_{\\text{in}} = ${radToDeg(optical.angleInRad).toFixed(1)}^\\circ,\\quad \\theta_{\\text{out}} = ${radToDeg(optical.angleOutRad).toFixed(1)}^\\circ`} displayMode />
              <div className="text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                反射角误差 = {optical.angleResidual.toExponential(2)} rad
              </div>
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                <MathFormula latex={polarRes.equationLatex} displayMode />
              </div>
              <div className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                polarRes.position === 'outside'
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : polarRes.position === 'on'
                    ? 'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                    : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200'
              }`}>
                {polarRes.position === 'outside'
                  ? <>极点位于曲线外：存在 2 条实切线，极线即切点弦 T<sub>1</sub>T<sub>2</sub>。</>
                  : polarRes.position === 'on'
                    ? <>极点位于曲线上：极线退化为过 P<sub>0</sub> 的切线。</>
                    : polarRes.position === 'inside'
                      ? '极点位于曲线内部：极线位于外部且无实切点。'
                      : '极点位于中心：极线趋于无穷远处。'}
              </div>
            </div>
          )
        ) : (
          <div className="space-y-2 text-xs">
            {mongeRes.reason && (
              <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-amber-800 dark:text-amber-200">
                {mongeRes.reason}
              </div>
            )}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula
                latex={mongeRes.isParabolaDirectrix
                  ? `x = -\\frac{p}{2} = ${(-pParam * 0.5).toFixed(2)}\\text{（准线）}`
                  : mongeRes.radius !== null
                    ? (wKind === 'ellipse'
                        ? `R = \\sqrt{a^2 + b^2} = ${mongeRes.radius.toFixed(3)}`
                        : `R = \\sqrt{a^2 - b^2} = ${mongeRes.radius.toFixed(3)}`)
                    : `R\\text{ 虚化（无实交点）}`}
                displayMode
              />
            </div>
          </div>
        )
      }
      intuition={
        tab === 'eccentricity' ? (
          <p>
            采用恒定半通径 <MathFormula latex="p = ed" /> 参数化，可避免 <MathFormula latex="e=0" /> 退化为单点，直观呈现 <strong>圆 → 椭圆 → 抛物线 → 双曲线</strong> 连续演化。
          </p>
        ) : (
          <p>
            从焦点三角形到点差法、焦半径直径圆、光学反射、极点极线与蒙日圆，圆锥曲线所有高频性质均可统一由标准二次方程与对称性直接推出。
          </p>
        )
      }
    />
  );
}
