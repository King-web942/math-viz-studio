import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Pause, Play } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D, type Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import type { Viewport2D } from '../engines/canvas2d/coordinate';
import { MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import { Scene3D, type Scene3DContext } from '../engines/scene3d/Scene3D';
import { disposeObject3D } from '../engines/scene3d/dispose';
import {
  create3DAxisLabelSprite,
  create3DPillLabelSprite,
} from '../engines/scene3d/labelSprite';
import {
  degToRad,
  formatDegAndRadLatex,
  formatDegBadgeLabel,
  formatRadAsPiFractionLatex,
  radToDeg,
} from '../math/angleFormat';
import {
  complexAbs,
  complexAdd,
  complexArg,
  complexDiv,
  complexMul,
  complexSub,
  computeNthRoots,
  eulerExp,
  type Complex,
} from '../math/complex';

type ComplexTab = 'ops' | 'euler_2d' | 'euler_3d';
type OpMode = 'add' | 'sub' | 'mul' | 'div' | 'roots';

const DEFAULT_VP: Viewport2D = {
  centerX: 0,
  centerY: 0,
  scaleX: 90,
  scaleY: 90,
};

const MIN_EULER_THETA = Math.PI / 12; // 15°, keeps 3D helix non-degenerate and aligned to 5° steps

function buildHelixGroup(theta: number, isDark: boolean): THREE.Group {
  const group = new THREE.Group();
  const maxT = Math.max(MIN_EULER_THETA, Math.min(Math.PI * 4, theta));
  const segs = 160;

  // Strict coordinate plane alignment:
  // Re = cos(t) along +X
  // Im = sin(t) along -Z  (so looking from +X/+Y/+Z shows standard right-handed Re -> Im floor)
  // θ  = t      along +Y
  const floorY = -1.0;
  const wallX = -1.4; // Im-θ projection wall (fixed Re = -1.4)
  const wallZ = -1.4; // Re-θ projection wall (fixed Im = +1.4 => z = -1.4)
  const tToY = (t: number) => floorY + (t / (Math.PI * 4)) * 2.02;

  // Custom semantic axes strictly matching (Re, Im, θ)
  const origin = new THREE.Vector3(0, floorY, 0);
  const reArrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), origin, 1.55, isDark ? 0x38bdf8 : 0x0284c7, 0.14, 0.08);
  const imArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), origin, 1.55, isDark ? 0xfb7185 : 0xe11d48, 0.14, 0.08);
  const thArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), origin, 2.32, isDark ? 0xfbbf24 : 0xd97706, 0.15, 0.085);
  group.add(reArrow, imArrow, thArrow);

  const halo = isDark ? 'rgba(11,18,32,0.92)' : 'rgba(244,247,251,0.92)';
  const reLbl = create3DAxisLabelSprite('Re', { color: isDark ? '#7dd3fc' : '#0284c7', haloColor: halo, worldHeight: 0.34 });
  reLbl.position.set(1.86, floorY, 0);
  const imLbl = create3DAxisLabelSprite('Im', { color: isDark ? '#fda4af' : '#e11d48', haloColor: halo, worldHeight: 0.34 });
  imLbl.position.set(0, floorY, -1.86);
  const thLbl = create3DAxisLabelSprite('θ', { color: isDark ? '#fde68a' : '#d97706', haloColor: halo, worldHeight: 0.38 });
  thLbl.position.set(0, floorY + 2.52, 0);
  group.add(reLbl, imLbl, thLbl);

  const helixPts: THREE.Vector3[] = [];
  const cosPts: THREE.Vector3[] = [];
  const sinPts: THREE.Vector3[] = [];
  const circlePts: THREE.Vector3[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = (i / segs) * maxT;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const y = tToY(t);
    helixPts.push(new THREE.Vector3(c, y, -s));
    cosPts.push(new THREE.Vector3(c, y, wallZ)); // Re-θ wall: (cos θ, θ)
    sinPts.push(new THREE.Vector3(wallX, y, -s)); // Im-θ wall: (sin θ, θ)
    circlePts.push(new THREE.Vector3(c, floorY, -s)); // Re-Im floor: unit circle
  }

  // Thick TubeGeometry for main helix e^{iθ}
  const helixCurve = new THREE.CatmullRomCurve3(helixPts, false, 'centripetal', 0.2);
  const helixTubeGeo = new THREE.TubeGeometry(helixCurve, Math.min(180, segs), 0.036, 10, false);
  const helixTubeMat = new THREE.MeshStandardMaterial({
    color: isDark ? 0xfbbf24 : 0xd97706,
    emissive: isDark ? 0x78350f : 0x92400e,
    emissiveIntensity: 0.22,
    roughness: 0.3,
    metalness: 0.1,
  });
  group.add(new THREE.Mesh(helixTubeGeo, helixTubeMat));

  // Crisp orthogonal projection curves
  const cosCurve = new THREE.CatmullRomCurve3(cosPts);
  group.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(cosCurve, Math.min(140, segs), 0.015, 6, false),
      new THREE.MeshStandardMaterial({
        color: isDark ? 0x38bdf8 : 0x0284c7,
        transparent: true,
        opacity: 0.85,
        roughness: 0.4,
      }),
    ),
  );
  const sinCurve = new THREE.CatmullRomCurve3(sinPts);
  group.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(sinCurve, Math.min(140, segs), 0.015, 6, false),
      new THREE.MeshStandardMaterial({
        color: isDark ? 0xfb7185 : 0xe11d48,
        transparent: true,
        opacity: 0.85,
        roughness: 0.4,
      }),
    ),
  );
  const circleCurve = new THREE.CatmullRomCurve3(circlePts);
  group.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(circleCurve, Math.min(120, segs), 0.016, 6, false),
      new THREE.MeshStandardMaterial({
        color: isDark ? 0x34d399 : 0x059669,
        transparent: true,
        opacity: 0.9,
        roughness: 0.4,
      }),
    ),
  );

  // Subtle translucent backdrop planes marking Re-θ and Im-θ projection walls
  const wallMat = new THREE.MeshBasicMaterial({
    color: isDark ? 0x334155 : 0x94a3b8,
    transparent: true,
    opacity: isDark ? 0.10 : 0.08,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const wallCos = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.25), wallMat);
  wallCos.position.set(0, floorY + 1.12, wallZ);
  group.add(wallCos);

  const wallSin = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.25), wallMat.clone());
  wallSin.rotation.y = Math.PI / 2;
  wallSin.position.set(wallX, floorY + 1.12, 0);
  group.add(wallSin);

  // Current e^(i*theta) phasor tip and projection guide rays
  const curC = Math.cos(maxT);
  const curS = Math.sin(maxT);
  const curY = tToY(maxT);
  const tip = new THREE.Vector3(curC, curY, -curS);
  const axisPt = new THREE.Vector3(0, curY, 0);

  group.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([axisPt, tip]),
      new THREE.LineBasicMaterial({ color: isDark ? 0xf8fafc : 0x0f172a }),
    ),
  );

  const tipDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.082, 16, 16),
    new THREE.MeshStandardMaterial({ color: isDark ? 0xfbbf24 : 0xd97706 }),
  );
  tipDot.position.copy(tip);
  group.add(tipDot);

  const addDashedGuide = (end: THREE.Vector3, colorHex: number) => {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([tip, end]),
      new THREE.LineDashedMaterial({ color: colorHex, dashSize: 0.08, gapSize: 0.06 }),
    );
    line.computeLineDistances();
    group.add(line);
  };
  addDashedGuide(new THREE.Vector3(curC, curY, wallZ), isDark ? 0x38bdf8 : 0x0284c7);
  addDashedGuide(new THREE.Vector3(wallX, curY, -curS), isDark ? 0xfb7185 : 0xe11d48);
  addDashedGuide(new THREE.Vector3(curC, floorY, -curS), isDark ? 0x34d399 : 0x059669);

  // Floor radius reference ray + translucent amber sector wedge + crisp non-clipped pill label
  const floorTip = new THREE.Vector3(curC, floorY + 0.015, -curS);
  group.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, floorY + 0.015, 0),
        floorTip,
      ]),
      new THREE.LineBasicMaterial({ color: isDark ? 0x34d399 : 0x059669 }),
    ),
  );
  const floorTheta = Math.min(Math.PI * 2, Math.max(0, maxT));
  if (floorTheta > 0.05) {
    const rF = 0.56;
    const fArcPts: THREE.Vector3[] = [];
    const wedgePositions: number[] = [];
    const fSegs = 36;
    for (let i = 0; i <= fSegs; i++) {
      const a = (i / fSegs) * floorTheta;
      fArcPts.push(new THREE.Vector3(rF * Math.cos(a), floorY + 0.018, -rF * Math.sin(a)));
    }
    for (let i = 0; i < fSegs; i++) {
      const a0 = (i / fSegs) * floorTheta;
      const a1 = ((i + 1) / fSegs) * floorTheta;
      wedgePositions.push(
        0, floorY + 0.012, 0,
        rF * Math.cos(a0), floorY + 0.012, -rF * Math.sin(a0),
        rF * Math.cos(a1), floorY + 0.012, -rF * Math.sin(a1),
      );
    }
    const wedgeGeo = new THREE.BufferGeometry();
    wedgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(wedgePositions, 3));
    wedgeGeo.computeVertexNormals();
    group.add(
      new THREE.Mesh(
        wedgeGeo,
        new THREE.MeshBasicMaterial({
          color: isDark ? 0xfbbf24 : 0xf59e0b,
          transparent: true,
          opacity: isDark ? 0.24 : 0.2,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );
    group.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(fArcPts),
        new THREE.LineBasicMaterial({ color: isDark ? 0xfbbf24 : 0xd97706 }),
      ),
    );
    const spFloor = create3DPillLabelSprite(`θ = ${formatDegBadgeLabel(maxT)}`, {
      worldHeight: 0.30,
      textColor: isDark ? '#fde68a' : '#92400e',
      bgColor: isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)',
      borderColor: isDark ? '#fbbf24' : '#d97706',
      borderWidth: 4,
    });
    const midF = floorTheta * 0.5;
    spFloor.position.set(
      (rF + 0.34) * Math.cos(midF),
      floorY + 0.14,
      -(rF + 0.34) * Math.sin(midF),
    );
    group.add(spFloor);
  }

  return group;
}

function complexToLatex(z: Complex): string {
  const re = z.re.toFixed(2);
  const imAbs = Math.abs(z.im).toFixed(2);
  return `${re} ${z.im >= 0 ? '+' : '-'} ${imAbs}i`;
}

function normalizeAngleDeg(rad: number): number {
  let deg = (rad * 180) / Math.PI;
  while (deg <= -180) deg += 360;
  while (deg > 180) deg -= 360;
  return deg;
}

function drawAngleArc(
  ctx: CanvasRenderingContext2D,
  helpers: DrawHelpers,
  radiusWorld: number,
  angleRad: number,
  color: string,
  label: string,
): void {
  const origin = helpers.toScreen(0, 0);
  const rPx = Math.abs(helpers.toScreen(radiusWorld, 0).x - origin.x);
  if (rPx < 8) return;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  // Canvas Y points down, so mathematical counterclockwise angle θ maps to -θ in ctx.arc
  ctx.arc(origin.x, origin.y, rPx, 0, -angleRad, angleRad >= 0);
  ctx.stroke();

  const mid = angleRad * 0.5;
  const lx = origin.x + (rPx + 16) * Math.cos(mid);
  const ly = origin.y - (rPx + 16) * Math.sin(mid);
  ctx.font = MATH_CANVAS_FONT(11, 'bold');
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, lx, ly);
  ctx.restore();
}

export default function ComplexEulerLab() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<ComplexTab>('ops');
  const [opMode, setOpMode] = useState<OpMode>('mul');
  const [z1, setZ1] = useState<Complex>({ re: 1.5, im: 0.9 });
  const [z2, setZ2] = useState<Complex>({ re: 0.8, im: 1.2 });
  const [rootN, setRootN] = useState<number>(6);
  const [theta, setTheta] = useState<number>(Math.PI * 1.4);
  const [playing, setPlaying] = useState<boolean>(false);
  const [viewport, setViewport] = useState<Viewport2D>(DEFAULT_VP);

  const draggingRef = useRef<'z1' | 'z2' | null>(null);
  const sceneCtxRef = useRef<Scene3DContext | null>(null);
  const helixGroupRef = useRef<THREE.Group | null>(null);

  useEffect(() => {
    if (!playing || tab === 'ops') return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setTheta((prev) => {
        const next = prev + dt * 1.1;
        if (next >= Math.PI * 4) {
          setPlaying(false);
          return Math.PI * 4;
        }
        return next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, tab]);

  const opResult = useMemo(() => {
    if (opMode === 'add') return complexAdd(z1, z2);
    if (opMode === 'sub') return complexSub(z1, z2);
    if (opMode === 'mul') return complexMul(z1, z2);
    if (opMode === 'div') return complexDiv(z1, z2);
    return null;
  }, [opMode, z1, z2]);

  const roots = useMemo(() => computeNthRoots(rootN, { re: 1, im: 0 }), [rootN]);
  const eulerVal = useMemo(() => eulerExp(theta), [theta]);

  const syncHelix = useCallback(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    if (helixGroupRef.current) {
      ctx.userRoot.remove(helixGroupRef.current);
      disposeObject3D(helixGroupRef.current);
    }
    const g = buildHelixGroup(theta, isDark);
    helixGroupRef.current = g;
    ctx.userRoot.add(g);
  }, [theta, isDark]);

  const handleMountHelix = useCallback(
    (ctx: Scene3DContext) => {
      sceneCtxRef.current = ctx;
      const g = buildHelixGroup(theta, isDark);
      helixGroupRef.current = g;
      ctx.userRoot.add(g);
      return () => {
        sceneCtxRef.current = null;
        helixGroupRef.current = null;
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    syncHelix();
  }, [syncHelix]);

  const handlePointerDown = useCallback(
    (info: Canvas2DPointerContext) => {
      if (tab !== 'ops') return false;
      const d1 = Math.hypot(info.world.x - z1.re, info.world.y - z1.im);
      const d2 = Math.hypot(info.world.x - z2.re, info.world.y - z2.im);
      if (d1 < 0.35 && d1 <= d2) {
        draggingRef.current = 'z1';
        return true;
      }
      if (opMode !== 'roots' && d2 < 0.35) {
        draggingRef.current = 'z2';
        return true;
      }
      return false;
    },
    [tab, opMode, z1, z2],
  );

  const handlePointerMove = useCallback((info: Canvas2DPointerContext) => {
    if (!draggingRef.current) return;
    const clamped: Complex = {
      re: Math.max(-3.5, Math.min(3.5, Number(info.world.x.toFixed(2)))),
      im: Math.max(-3.5, Math.min(3.5, Number(info.world.y.toFixed(2)))),
    };
    if (draggingRef.current === 'z1') setZ1(clamped);
    else setZ2(clamped);
  }, []);

  const drawOps = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      _vp: Viewport2D,
      helpers: DrawHelpers,
      _width: number,
      _height: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'Re', yLabel: 'Im' });

      // Unit circle reference
      const origin = helpers.toScreen(0, 0);
      const rPx = Math.abs(helpers.toScreen(1, 0).x - origin.x);
      ctx.save();
      ctx.strokeStyle = theme.muted;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(origin.x, origin.y, rPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      if (opMode === 'roots') {
        helpers.drawPolyline(
          roots.map((r) => ({ x: r.re, y: r.im })),
          theme.accentEmerald,
          2,
          [],
          true,
        );
        roots.forEach((r, i) => {
          helpers.drawVector(0, 0, r.re, r.im, theme.primary, 1.8, 7);
          helpers.drawPoint(r.re, r.im, theme.accentAmber, 5);
          helpers.drawLabel(`ω${i}`, r.re, r.im, theme.accentAmber, {
            offsetX: 7,
            offsetY: -8,
            font: '600 11px ui-monospace, monospace',
          });
        });
        return;
      }

      if (opMode === 'add' && opResult) {
        helpers.drawSegment(z1.re, z1.im, opResult.re, opResult.im, theme.muted, 1.4, [4, 4]);
        helpers.drawSegment(z2.re, z2.im, opResult.re, opResult.im, theme.muted, 1.4, [4, 4]);
      }

      // Colored argument angle arcs for multiply / divide
      if (opMode === 'mul' || opMode === 'div') {
        const a1 = complexArg(z1);
        const a2 = complexArg(z2);
        if (complexAbs(z1) > 0.08) {
          drawAngleArc(ctx, helpers, 0.42, a1, theme.primary, 'θ1');
        }
        if (complexAbs(z2) > 0.08) {
          drawAngleArc(ctx, helpers, 0.62, a2, theme.accentCyan, 'θ2');
        }
        if (opResult && complexAbs(opResult) > 0.08) {
          const ar = complexArg(opResult);
          drawAngleArc(
            ctx,
            helpers,
            0.84,
            ar,
            theme.accentRose,
            opMode === 'mul' ? 'θ1+θ2' : 'θ1−θ2',
          );
        }
      }

      helpers.drawVector(0, 0, z1.re, z1.im, theme.primary, 2.6, 10);
      helpers.drawPoint(z1.re, z1.im, theme.primary, 6.5);
      helpers.drawLabel('z1', z1.re, z1.im, theme.primary, { offsetX: 9, offsetY: -10 });

      helpers.drawVector(0, 0, z2.re, z2.im, theme.accentCyan, 2.6, 10);
      helpers.drawPoint(z2.re, z2.im, theme.accentCyan, 6.5);
      helpers.drawLabel('z2', z2.re, z2.im, theme.accentCyan, { offsetX: 9, offsetY: -10 });

      if (opResult) {
        helpers.drawVector(0, 0, opResult.re, opResult.im, theme.accentRose, 2.8, 11);
        helpers.drawPoint(opResult.re, opResult.im, theme.accentRose, 6.5);
        helpers.drawLabel(
          opMode === 'add' ? 'z1+z2' : opMode === 'sub' ? 'z1−z2' : opMode === 'mul' ? 'z1·z2' : 'z1/z2',
          opResult.re,
          opResult.im,
          theme.accentRose,
          { offsetX: 10, offsetY: -12 },
        );
      }
      helpers.drawScreenLabel('可直接拖拽复平面上的 z1 / z2 端点', 14, 20, theme.tickText, {
        font: '600 11px system-ui, sans-serif',
        bg: false,
      });
    },
    [opMode, z1, z2, opResult, roots],
  );

  const drawEuler2D = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      _vp: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      const splitX = Math.max(220, Math.min(width * 0.4, 340));
      const cx = splitX * 0.5;
      const cy = height * 0.52;
      const unitR = Math.max(42, Math.min(splitX * 0.36, height * 0.32));

      ctx.save();
      ctx.strokeStyle = theme.gridMajor;
      ctx.beginPath();
      ctx.moveTo(splitX, 14);
      ctx.lineTo(splitX, height - 14);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = theme.primary;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, unitR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const px = cx + eulerVal.re * unitR;
      const py = cy - eulerVal.im * unitR;
      ctx.save();
      ctx.strokeStyle = theme.axis;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(16, cy);
      ctx.lineTo(splitX - 16, cy);
      ctx.moveTo(cx, 40);
      ctx.lineTo(cx, height - 20);
      ctx.stroke();
      ctx.restore();

      // Angle wedge & arc θ on Euler 2D unit circle
      const normTheta = ((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      if (normTheta > 0.04) {
        const wR = Math.min(28, unitR * 0.42);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, wR, 0, -normTheta, true);
        ctx.closePath();
        ctx.fillStyle = theme.isDark ? 'rgba(251,191,36,0.18)' : 'rgba(217,119,6,0.14)';
        ctx.fill();
        ctx.strokeStyle = theme.accentAmber;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy, wR, 0, -normTheta, true);
        ctx.stroke();
        const mid = normTheta * 0.5;
        ctx.font = MATH_CANVAS_FONT(11, 'bold');
        ctx.fillStyle = theme.accentAmber;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`θ = ${formatDegBadgeLabel(theta)}`, cx + (wR + 20) * Math.cos(mid), cy - (wR + 14) * Math.sin(mid));
        ctx.restore();
      }

      ctx.save();
      ctx.strokeStyle = theme.accentCyan;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(px, cy);
      ctx.stroke();
      ctx.strokeStyle = theme.accentRose;
      ctx.beginPath();
      ctx.moveTo(px, cy);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.strokeStyle = theme.accentAmber;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fillStyle = theme.accentAmber;
      ctx.fill();

      const wl = splitX + 24;
      const wr = width - 20;
      const ww = Math.max(120, wr - wl);
      const tMax = Math.PI * 4;
      const toX = (t: number) => wl + (t / tMax) * ww;
      const toY = (v: number) => cy - v * unitR;

      if (showGrid) {
        ctx.save();
        ctx.strokeStyle = theme.gridMinor;
        for (let i = 0; i <= 8; i++) {
          const gx = wl + (i / 8) * ww;
          ctx.beginPath();
          ctx.moveTo(gx, 40);
          ctx.lineTo(gx, height - 20);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Angle wedge & arc θ on Euler 2D unit circle (drawn once on unit circle above)
      ctx.save();
      ctx.strokeStyle = theme.accentCyan;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i <= 200; i++) {
        const t = (i / 200) * theta;
        const sx = toX(t);
        const sy = toY(Math.cos(t));
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      ctx.strokeStyle = theme.accentRose;
      ctx.beginPath();
      for (let i = 0; i <= 200; i++) {
        const t = (i / 200) * theta;
        const sx = toX(t);
        const sy = toY(Math.sin(t));
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.restore();

      const curX = toX(theta);
      ctx.beginPath();
      ctx.arc(curX, toY(eulerVal.re), 4.5, 0, Math.PI * 2);
      ctx.fillStyle = theme.accentCyan;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(curX, toY(eulerVal.im), 4.5, 0, Math.PI * 2);
      ctx.fillStyle = theme.accentRose;
      ctx.fill();

      helpers.drawScreenLabel('青色: cos(θ) 实部 · 玫红: sin(θ) 虚部', wl, 20, theme.tickText, {
        font: '600 11px system-ui, sans-serif',
        bg: false,
      });
    },
    [eulerVal, theta],
  );

  const abs1 = complexAbs(z1);
  const abs2 = complexAbs(z2);
  const arg1 = complexArg(z1);
  const arg2 = complexArg(z2);
  const argRes = opResult ? complexArg(opResult) : 0;
  const absRes = opResult ? complexAbs(opResult) : 0;
  const degRes = opResult ? normalizeAngleDeg(argRes) : 0;
  const fmtArgShort = (rad: number) => formatDegAndRadLatex(rad, { degDecimals: 0 });

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
              {(
                [
                  { id: 'ops', label: '复数运算与单位根' },
                  { id: 'euler_2d', label: '欧拉公式 2D' },
                  { id: 'euler_3d', label: '欧拉 3D 螺旋' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setTab(t.id);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    tab === t.id
                      ? 'bg-[var(--accent)] text-white shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative min-h-0 flex-1">
            {tab === 'ops' ? (
              <Canvas2D
                initialViewport={DEFAULT_VP}
                viewport={viewport}
                onViewportChange={setViewport}
                isDark={isDark}
                onDraw={drawOps}
                onCustomPointerDown={handlePointerDown}
                onCustomPointerMove={handlePointerMove}
                onCustomPointerUp={() => {
                  draggingRef.current = null;
                }}
                testId="complex-ops-canvas"
              />
            ) : tab === 'euler_2d' ? (
              <div className="relative h-full w-full">
                <Canvas2D
                  initialViewport={DEFAULT_VP}
                  isDark={isDark}
                  allowPanZoom={false}
                  showCoords={false}
                  onDraw={drawEuler2D}
                  testId="euler-2d-canvas"
                  toolbarExtra={
                    <button
                      type="button"
                      onClick={() => setPlaying((p) => !p)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                        playing ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {playing ? '暂停' : '旋转'}
                    </button>
                  }
                />
                <div className="pointer-events-none absolute left-3 top-2.5 rounded-md bg-[var(--bg-surface)]/80 px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] backdrop-blur">
                  复平面 <MathFormula latex="e^{i\theta}" />
                </div>
              </div>
            ) : (
              <div className="relative h-full w-full">
                <Scene3D
                  isDark={isDark}
                  showAxes={false}
                  onMountScene={handleMountHelix}
                  initialCameraPosition={[5.2, 2.65, 5.5]}
                  initialTarget={[0, 0.2, 0]}
                  toolbarExtra={
                    <button
                      type="button"
                      onClick={() => setPlaying((p) => !p)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                        playing ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {playing ? '暂停' : '生长'}
                    </button>
                  }
                />
                <div className="pointer-events-none absolute left-3 top-3 z-10 space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/88 px-3 py-2 text-[10px] text-[var(--text-secondary)] shadow-sm backdrop-blur">
                  <div className="font-semibold text-[var(--text-primary)]">正交投影图例</div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-amber-500" />
                    <span>主螺旋曲线 <MathFormula latex="e^{i\theta}" /></span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    <span>底面单位圆（Re–Im 投影）</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-sky-500" />
                    <span>实部波形 <MathFormula latex="\cos\theta" />（Re–θ 墙面）</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-rose-500" />
                    <span>虚部波形 <MathFormula latex="\sin\theta" />（Im–θ 墙面）</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      }
      controls={
        tab === 'ops' ? (
          <>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'add', label: <span>加法 z<sub>1</sub>+z<sub>2</sub></span> },
                  { id: 'sub', label: <span>减法 z<sub>1</sub>−z<sub>2</sub></span> },
                  { id: 'mul', label: <span>乘法 z<sub>1</sub>·z<sub>2</sub></span> },
                  { id: 'div', label: <span>除法 z<sub>1</sub>/z<sub>2</sub></span> },
                  { id: 'roots', label: <span>n 次单位根</span> },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setOpMode(m.id)}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                    opMode === m.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {opMode === 'roots' ? (
              <SliderControl
                id="complex-n"
                label="根次数"
                symbol="n"
                value={rootN}
                min={2}
                max={12}
                step={1}
                valueLabel={`${rootN}`}
                accentColor="#059669"
                onChange={setRootN}
              />
            ) : (
              <>
                <SliderControl id="z1-re" label="实部" symbol={<span>Re(z<sub>1</sub>)</span>} value={z1.re} min={-3} max={3} step={0.1} valueLabel={z1.re.toFixed(1)} accentColor="#2563eb" onChange={(v) => setZ1((p) => ({ ...p, re: v }))} />
                <SliderControl id="z1-im" label="虚部" symbol={<span>Im(z<sub>1</sub>)</span>} value={z1.im} min={-3} max={3} step={0.1} valueLabel={z1.im.toFixed(1)} accentColor="#2563eb" onChange={(v) => setZ1((p) => ({ ...p, im: v }))} />
                <SliderControl id="z2-re" label="实部" symbol={<span>Re(z<sub>2</sub>)</span>} value={z2.re} min={-3} max={3} step={0.1} valueLabel={z2.re.toFixed(1)} accentColor="#0891b2" onChange={(v) => setZ2((p) => ({ ...p, re: v }))} />
                <SliderControl id="z2-im" label="虚部" symbol={<span>Im(z<sub>2</sub>)</span>} value={z2.im} min={-3} max={3} step={0.1} valueLabel={z2.im.toFixed(1)} accentColor="#0891b2" onChange={(v) => setZ2((p) => ({ ...p, im: v }))} />
              </>
            )}
          </>
        ) : (
          <>
            <SliderControl
              id="euler-theta"
              label="相位角"
              symbol="θ"
              value={theta}
              min={MIN_EULER_THETA}
              max={Math.PI * 4}
              step={Math.PI / 36}
              snapStep={Math.PI / 36}
              valueLabel={formatDegBadgeLabel(theta)}
              editValue={radToDeg(theta)}
              editMin={15}
              editMax={720}
              editDecimals={0}
              onEditStart={() => setPlaying(false)}
              onCommitEdit={(deg) => {
                setPlaying(false);
                setTheta(degToRad(deg));
              }}
              onCommitPiRad={(rad) => {
                setPlaying(false);
                setTheta(Math.max(MIN_EULER_THETA, Math.min(Math.PI * 4, rad)));
              }}
              valueExtra={
                <MathFormula
                  latex={formatDegAndRadLatex(theta, { degDecimals: 0 })}
                  className="text-[11px]"
                />
              }
              accentColor="#d97706"
              minLabel="0"
              maxLabel="4π"
              onChange={(v) => {
                setPlaying(false);
                setTheta(v);
              }}
            />
            <button
              type="button"
              onClick={() => {
                if (!playing && theta >= Math.PI * 4 - 1e-4) {
                  setTheta(MIN_EULER_THETA);
                }
                setPlaying((p) => !p);
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? '暂停动画' : '播放旋转动画'}
            </button>
          </>
        )
      }
      formulas={
        tab === 'ops' ? (
          opMode === 'roots' ? (
            <div className="space-y-2">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                <MathFormula
                  latex={`\\omega_k = e^{i\\frac{2k\\pi}{${rootN}}},\\quad k = 0,1,\\dots,${rootN - 1}`}
                  displayMode
                />
              </div>
              <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2 text-[11px]">
                {roots.map((_, k) => {
                  const rad = (2 * k * Math.PI) / rootN;
                  return (
                    <div
                      key={k}
                      className="flex items-center justify-between gap-2 rounded px-1 py-0.5 hover:bg-[var(--bg-hover)]"
                    >
                      <MathFormula latex={`\\omega_{${k}}`} />
                      <MathFormula latex={formatDegAndRadLatex(rad, { degDecimals: 1 })} />
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-1.5 text-xs">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5">
                <MathFormula
                  latex={`z_1 = ${complexToLatex(z1)},\\quad |z_1|=${abs1.toFixed(2)}`}
                />
                <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  <MathFormula latex={`\\theta_1 = ${fmtArgShort(arg1)}`} />
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5">
                <MathFormula
                  latex={`z_2 = ${complexToLatex(z2)},\\quad |z_2|=${abs2.toFixed(2)}`}
                />
                <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  <MathFormula latex={`\\theta_2 = ${fmtArgShort(arg2)}`} />
                </div>
              </div>
              {opResult ? (
                <>
                  <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-rose-700 dark:text-rose-300">
                    <MathFormula
                      latex={`${
                        opMode === 'add'
                          ? 'z_1 + z_2'
                          : opMode === 'sub'
                            ? 'z_1 - z_2'
                            : opMode === 'mul'
                              ? 'z_1 z_2'
                              : '\\frac{z_1}{z_2}'
                      } = ${complexToLatex(opResult)}`}
                    />
                  </div>
                  {opMode === 'mul' && (
                    <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
                      <MathFormula
                        latex={`|z_1 z_2| = |z_1|\\cdot|z_2| = ${abs1.toFixed(2)} \\times ${abs2.toFixed(2)} = ${absRes.toFixed(2)}`}
                      />
                      <MathFormula
                        latex={`\\arg(z_1 z_2) = \\theta_1 + \\theta_2 = ${formatDegBadgeLabel(arg1).replace('°', '')}^\\circ + (${formatDegBadgeLabel(arg2).replace('°', '')}^\\circ) \\equiv ${fmtArgShort(degToRad(degRes))}`}
                      />
                    </div>
                  )}
                  {opMode === 'div' && (
                    <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
                      <MathFormula
                        latex={`\\left|\\frac{z_1}{z_2}\\right| = \\frac{|z_1|}{|z_2|} = \\frac{${abs1.toFixed(2)}}{${abs2.toFixed(2)}} = ${absRes.toFixed(2)}`}
                      />
                      <MathFormula
                        latex={`\\arg\\!\\left(\\frac{z_1}{z_2}\\right) = \\theta_1 - \\theta_2 = ${formatDegBadgeLabel(arg1).replace('°', '')}^\\circ - (${formatDegBadgeLabel(arg2).replace('°', '')}^\\circ) \\equiv ${fmtArgShort(degToRad(degRes))}`}
                      />
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-rose-700 dark:text-rose-300">
                  除数不能为零
                </div>
              )}
            </div>
          )
        ) : (
          <div className="space-y-1.5">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex="e^{i\theta} = \cos\theta + i\sin\theta" displayMode />
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
              <MathFormula
                latex={
                  formatRadAsPiFractionLatex(theta).startsWith('\\approx')
                    ? `e^{${theta.toFixed(2)}i} = ${eulerVal.re.toFixed(3)} ${eulerVal.im >= 0 ? '+' : '-'} ${Math.abs(eulerVal.im).toFixed(3)}i`
                    : `e^{i\\left(${formatRadAsPiFractionLatex(theta)}\\right)} = ${eulerVal.re.toFixed(3)} ${eulerVal.im >= 0 ? '+' : '-'} ${Math.abs(eulerVal.im).toFixed(3)}i`
                }
              />
            </div>
          </div>
        )
      }
      intuition={
        <p>
          复数乘法将几何上的“长度相乘、角度相加”合为一体；欧拉公式 <MathFormula latex="e^{i\theta}" />
          在三维 <MathFormula latex="(\mathrm{Re}, \mathrm{Im}, \theta)" /> 空间中是一条螺旋线，
          其三视图正交投影严格对应底面单位圆、实部余弦波与虚部正弦波。
        </p>
      }
    />
  );
}
