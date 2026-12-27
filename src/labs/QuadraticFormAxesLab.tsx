import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RotateCcw, Sparkles } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { NumericMathInput } from '../components/NumericMathInput';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { useInteractiveQuality } from '../hooks/useQualityThrottle';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import { MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import { drawWorldAngleArc } from '../engines/canvas2d/geometryDraw';
import { Scene3D, type Scene3DContext } from '../engines/scene3d/Scene3D';
import { disposeObject3D } from '../engines/scene3d/dispose';
import { create3DPillLabelSprite } from '../engines/scene3d/labelSprite';
import {
  addDashedLine3D,
  addSafeArrow3D,
  buildMathZUpAxes,
  createMathZClipPlanes,
  formatCleanFixed,
  mathToThree,
  normalizeZero,
  vec3ToThree,
} from '../engines/scene3d/mathZUp';
import { degToRad, formatDegAndRadLatex, formatDegBadgeLabel, radToDeg } from '../math/angleFormat';
import { formatErrorScalar } from '../math/leastSquaresSubspaces';
import type { Matrix3 } from '../math/linearTransform';
import { sampleHeightColor } from '../math/multivariate';
import {
  QUADRATIC_2D_PRESETS,
  QUADRATIC_3D_PRESETS,
  analyzeQuadraticForm2,
  analyzeQuadraticForm3,
  sampleQuadratic2LevelCurves,
  type Quadratic2Analysis,
  type Quadratic3Analysis,
} from '../math/quadraticForm';

type SubTab = '2d_axes' | '3d_inertia';

const DEFAULT_CAM: [number, number, number] = [9.5, 6.6, 9.3];
const DEFAULT_2D_VP: Viewport2D = { centerX: 0, centerY: 0, scaleX: 64, scaleY: 64 };
const DEFAULT_SPEC_VP: Viewport2D = { centerX: 0, centerY: 0, scaleX: 1, scaleY: 1 };
const Z_CLIP_MAX = 2.25; // Keeps surface strictly below Z axis tip at 2.75
const R_DISK = 2.05;
const EIG_SUBSCRIPTS = ['₁', '₂', '₃'] as const;

function cloneMatrix3(m: Matrix3): Matrix3 {
  return [
    [m[0][0], m[0][1], m[0][2]],
    [m[1][0], m[1][1], m[1][2]],
    [m[2][0], m[2][1], m[2][2]],
  ];
}

function buildQuadratic3DGroup(
  info: Quadratic2Analysis,
  isDark: boolean,
  isLowRes: boolean,
): THREE.Group {
  const group = new THREE.Group();
  group.add(
    buildMathZUpAxes(isDark, {
      length: 2.75,
      labelOffset: 0.26,
      showNegative: true,
      labels: ['x₁', 'x₂', 'z'],
      worldHeight: 0.3,
    }),
  );

  // GPU pixel-exact horizontal clipping planes at math z ∈ [-Z_CLIP_MAX, Z_CLIP_MAX]
  const clipPlanes = createMathZClipPlanes(-Z_CLIP_MAX, Z_CLIP_MAX);
  const zGuard = Z_CLIP_MAX * 4;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const pushVertex = (x: number, y: number, rawZ: number) => {
    const zSafe = Math.max(-zGuard, Math.min(zGuard, rawZ));
    const p3 = mathToThree(x, y, zSafe);
    positions.push(p3.x, p3.y, p3.z);

    // Exact gradient ∇z = (2a₁₁x + 2a₁₂y, 2a₁₂x + 2a₂₂y), n = (-gx, -gy, 1) / ||·||
    const gx = 2 * info.a11 * x + 2 * info.a12 * y;
    const gy = 2 * info.a12 * x + 2 * info.a22 * y;
    const invLen = 1 / Math.hypot(gx, gy, 1);
    const n3 = mathToThree(-gx * invLen, -gy * invLen, invLen);
    normals.push(n3.x, n3.y, n3.z);

    const [cr, cg, cb] = sampleHeightColor((rawZ + Z_CLIP_MAX) / (2 * Z_CLIP_MAX));
    colors.push(cr, cg, cb);
  };

  if (info.kind === 'positive_semidefinite' || info.kind === 'negative_semidefinite') {
    // Principal-axis rectangular grid for parabolic cylinders: razor-straight GPU-clipped edges & zero corner notches
    const useV1Curv = Math.abs(info.lambda1) >= Math.abs(info.lambda2);
    const lambdaCurv = useV1Curv ? info.lambda1 : info.lambda2;
    const eCurv = useV1Curv ? info.v1 : info.v2;
    const eFlat = useV1Curv ? info.v2 : info.v1;
    const uBound = Math.min(3.2, Math.sqrt(Z_CLIP_MAX / Math.max(1e-6, Math.abs(lambdaCurv))) * 1.25);
    const wBound = 2.05;
    const uSegs = isLowRes ? 36 : 64;
    const wSegs = isLowRes ? 12 : 20;

    for (let j = 0; j <= wSegs; j++) {
      const w = -wBound + (2 * wBound * j) / wSegs;
      for (let i = 0; i <= uSegs; i++) {
        const u = -uBound + (2 * uBound * i) / uSegs;
        const x = u * eCurv[0] + w * eFlat[0];
        const y = u * eCurv[1] + w * eFlat[1];
        const rawZ = lambdaCurv * u * u;
        pushVertex(x, y, rawZ);
      }
    }

    const rowStride = uSegs + 1;
    for (let j = 0; j < wSegs; j++) {
      for (let i = 0; i < uSegs; i++) {
        const a = j * rowStride + i;
        const b = a + 1;
        const c = (j + 1) * rowStride + i;
        const d = c + 1;
        indices.push(a, b, d, a, d, c);
      }
    }
  } else {
    // Expanded polar disk extending smoothly PAST ±Z_CLIP_MAX (GPU clips along exact z = ±Z_CLIP_MAX!)
    const rDiskGen = 2.35;
    const angSegs = isLowRes ? 48 : 96;
    const radSegs = isLowRes ? 20 : 34;

    for (let j = 0; j <= angSegs; j++) {
      const phi = (j / angSegs) * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      const qRay = info.a11 * cosP * cosP + 2 * info.a12 * sinP * cosP + info.a22 * sinP * sinP;
      const rOuter =
        Math.abs(qRay) > 1e-8
          ? Math.min(rDiskGen, Math.sqrt((Z_CLIP_MAX * 1.28) / Math.abs(qRay)))
          : rDiskGen;

      for (let k = 0; k <= radSegs; k++) {
        const r = (k / radSegs) * rOuter;
        const x = r * cosP;
        const y = r * sinP;
        const rawZ = qRay * r * r;
        pushVertex(x, y, rawZ);
      }
    }

    const ringStride = radSegs + 1;
    for (let j = 0; j < angSegs; j++) {
      for (let k = 0; k < radSegs; k++) {
        const a = j * ringStride + k;
        const b = a + 1;
        const c = (j + 1) * ringStride + k;
        const d = c + 1;
        indices.push(a, b, d, a, d, c);
      }
    }
  }

  if (indices.length > 0) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.4,
      metalness: 0.08,
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
      depthWrite: false,
      clippingPlanes: clipPlanes,
    });
    const surf = new THREE.Mesh(geo, mat);
    surf.renderOrder = 3;
    group.add(surf);
  }

  // Horizontal slicing plane(s) & crisp 3D intersection curves
  for (const level of info.highlightLevels) {
    const planeColor = level > 0 ? (isDark ? 0xfb7185 : 0xe11d48) : isDark ? 0x22d3ee : 0x0891b2;
    const planeGeo = new THREE.PlaneGeometry(4.2, 4.2);
    const basisMat = new THREE.Matrix4().makeBasis(
      vec3ToThree({ x: 1, y: 0, z: 0 }),
      vec3ToThree({ x: 0, y: 1, z: 0 }),
      vec3ToThree({ x: 0, y: 0, z: 1 }),
    );
    planeGeo.applyMatrix4(basisMat);
    const pOffset = mathToThree(0, 0, level);
    planeGeo.translate(pOffset.x, pOffset.y, pOffset.z);
    const planeMat = new THREE.MeshBasicMaterial({
      color: planeColor,
      transparent: true,
      opacity: isDark ? 0.14 : 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const planeMesh = new THREE.Mesh(planeGeo, planeMat);
    planeMesh.renderOrder = 2;
    group.add(planeMesh);

    const curves = sampleQuadratic2LevelCurves(info, level, R_DISK);
    if (curves.length > 0) {
      const lineVerts: number[] = [];
      for (const curve of curves) {
        const pts = curve.pts;
        for (let i = 0; i < pts.length - 1; i++) {
          const [x1, y1] = pts[i];
          const [x2, y2] = pts[i + 1];
          if (Math.hypot(x1, y1) > R_DISK + 0.06 || Math.hypot(x2, y2) > R_DISK + 0.06) continue;
          const p1 = mathToThree(x1, y1, level);
          const p2 = mathToThree(x2, y2, level);
          lineVerts.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
        }
      }
      if (lineVerts.length > 0) {
        const lGeo = new THREE.BufferGeometry();
        lGeo.setAttribute('position', new THREE.Float32BufferAttribute(lineVerts, 3));
        const lMat = new THREE.LineBasicMaterial({ color: planeColor, depthTest: false });
        const lines = new THREE.LineSegments(lGeo, lMat);
        lines.renderOrder = 16;
        group.add(lines);
      }
    }
  }

  // Rotated basis axes x', y'
  const c = Math.cos(info.thetaRad);
  const s = Math.sin(info.thetaRad);
  const xPrime = { x: c, y: s, z: 0 };
  const yPrime = { x: -s, y: c, z: 0 };
  addSafeArrow3D(group, { x: 0, y: 0, z: 0 }, xPrime, 2.15, 0xf59e0b, { renderOrder: 18 });
  addSafeArrow3D(group, { x: 0, y: 0, z: 0 }, yPrime, 2.15, 0xf59e0b, { renderOrder: 18 });

  const makeTag = (
    text: string,
    anchor: { x: number; y: number; z: number },
    labelPos: { x: number; y: number; z: number },
    hex: string,
    leader = false,
  ) => {
    if (leader) {
      addDashedLine3D(group, anchor, labelPos, Number.parseInt(hex.slice(1), 16), 0.055, 0.04, 0.72, 20, false);
    }
    const sp = create3DPillLabelSprite(text, {
      compact: true,
      worldHeight: 0.22,
      textColor: isDark ? '#f8fafc' : hex,
      bgColor: isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)',
      borderColor: hex,
      renderOrder: 999,
    });
    sp.position.copy(mathToThree(labelPos.x, labelPos.y, labelPos.z));
    group.add(sp);
  };
  // Staggered heights & radii prevent rotated axes from overlapping principal axes when θ = θ*
  makeTag(
    "x'₁",
    { x: xPrime.x * 2.15, y: xPrime.y * 2.15, z: 0 },
    { x: xPrime.x * 2.32, y: xPrime.y * 2.32, z: 0.36 },
    isDark ? '#fbbf24' : '#d97706',
    true,
  );
  makeTag(
    "x'₂",
    { x: yPrime.x * 2.15, y: yPrime.y * 2.15, z: 0 },
    { x: yPrime.x * 2.32, y: yPrime.y * 2.32, z: 0.36 },
    isDark ? '#fbbf24' : '#d97706',
    true,
  );

  // Principal eigenvector axes (dashed violet)
  if (!info.isRepeatedEigenvalue) {
    const v1 = { x: info.v1[0], y: info.v1[1], z: 0 };
    const v2 = { x: info.v2[0], y: info.v2[1], z: 0 };
    addDashedLine3D(group, { x: -v1.x * 2.15, y: -v1.y * 2.15, z: 0.02 }, { x: v1.x * 2.15, y: v1.y * 2.15, z: 0.02 }, 0xa855f7, 0.12, 0.08, 0.85, 17, false);
    addDashedLine3D(group, { x: -v2.x * 2.15, y: -v2.y * 2.15, z: 0.02 }, { x: v2.x * 2.15, y: v2.y * 2.15, z: 0.02 }, 0xa855f7, 0.12, 0.08, 0.85, 17, false);
    makeTag(
      '主轴 v₁',
      { x: v1.x * 1.5, y: v1.y * 1.5, z: 0.02 },
      { x: v1.x * 1.62, y: v1.y * 1.62, z: -0.38 },
      isDark ? '#c084fc' : '#7c3aed',
      true,
    );
    makeTag(
      '主轴 v₂',
      { x: v2.x * 1.5, y: v2.y * 1.5, z: 0.02 },
      { x: v2.x * 1.62, y: v2.y * 1.62, z: -0.38 },
      isDark ? '#c084fc' : '#7c3aed',
      true,
    );
  }

  return group;
}

function drawSpectrumCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  info3: Quadratic3Analysis,
  isDark: boolean,
): void {
  const bg = isDark ? '#0b1220' : '#ffffff';
  const textMain = isDark ? '#e2e8f0' : '#0f172a';
  const textMuted = isDark ? '#94a3b8' : '#64748b';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const padX = Math.max(48, width * 0.09);
  const axisY = height * 0.56;
  const maxAbs = Math.max(2.5, ...info3.eigenvalues.map((v) => Math.abs(v) * 1.32));
  const xFor = (v: number) => padX + ((v + maxAbs) / (2 * maxAbs)) * (width - padX * 2);
  const zeroX = xFor(0);

  // Shaded negative / positive inertia bands
  ctx.fillStyle = isDark ? 'rgba(34,211,238,0.08)' : 'rgba(8,145,178,0.07)';
  ctx.fillRect(padX, axisY - 110, zeroX - padX, 200);
  ctx.fillStyle = isDark ? 'rgba(251,113,133,0.08)' : 'rgba(225,29,72,0.07)';
  ctx.fillRect(zeroX, axisY - 110, width - padX - zeroX, 200);

  // Header badge
  ctx.font = MATH_CANVAS_FONT(15, 'bold');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = textMain;
  ctx.fillText(`特征值谱轴与惯性分布 · 定性：${info3.kindLabel}（p = ${info3.posCount}, q = ${info3.negCount}）`, padX, 24);

  // Band labels (well clear of eigenvalue callout pills)
  ctx.font = MATH_CANVAS_FONT(12, 'bold');
  ctx.fillStyle = isDark ? '#22d3ee' : '#0e7490';
  ctx.textAlign = 'left';
  ctx.fillText(`负特征值区间 (q = ${info3.negCount})`, padX + 10, axisY - 102);
  ctx.fillStyle = isDark ? '#fb7185' : '#be123c';
  ctx.textAlign = 'right';
  ctx.fillText(`正特征值区间 (p = ${info3.posCount})`, width - padX - 10, axisY - 102);

  // Main axis line & zero divider
  ctx.strokeStyle = isDark ? '#94a3b8' : '#334155';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, axisY);
  ctx.lineTo(width - padX, axisY);
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = isDark ? '#cbd5e1' : '#475569';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(zeroX, axisY - 116);
  ctx.lineTo(zeroX, axisY + 96);
  ctx.stroke();
  ctx.restore();

  // Ticks (with backdrop halo & slight left offset for 0 when a zero eigenvalue stem is present)
  const hasZeroEig = info3.eigenvalues.some((ev) => Math.abs(ev) < 1e-7);
  const tickStep = maxAbs <= 4 ? 1 : maxAbs <= 8 ? 2 : 5;
  ctx.font = MATH_CANVAS_FONT(11, 'normal');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let t = -Math.floor(maxAbs / tickStep) * tickStep; t <= maxAbs; t += tickStep) {
    const tx = xFor(t);
    ctx.beginPath();
    ctx.moveTo(tx, axisY - 5);
    ctx.lineTo(tx, axisY + 5);
    ctx.strokeStyle = textMuted;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    const labelX = t === 0 && hasZeroEig ? tx - 12 : tx;
    const labelY = axisY + 10;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = bg;
    ctx.lineWidth = 4;
    ctx.strokeText(String(t), labelX, labelY);
    ctx.fillStyle = textMuted;
    ctx.fillText(String(t), labelX, labelY);
    ctx.restore();
  }

  // Eigenvalue stems & staggered pill labels with proper Unicode subscripts λ₁, λ₂, λ₃
  const offsetsY = [-36, 48, -54];
  info3.eigenvalues.forEach((ev, idx) => {
    const px = xFor(ev);
    const color = ev > 1e-7 ? (isDark ? '#fb7185' : '#e11d48') : ev < -1e-7 ? (isDark ? '#22d3ee' : '#0891b2') : (isDark ? '#fbbf24' : '#d97706');
    const dy = offsetsY[idx];
    ctx.beginPath();
    ctx.moveTo(px, axisY);
    ctx.lineTo(px, axisY + dy);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(px, axisY, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = bg;
    ctx.stroke();

    const label = `λ${EIG_SUBSCRIPTS[idx]} = ${formatCleanFixed(ev, 3)}`;
    ctx.font = MATH_CANVAS_FONT(12, 'bold');
    const tw = ctx.measureText(label).width;
    const lx = Math.max(padX + tw / 2 + 4, Math.min(width - padX - tw / 2 - 4, px));
    const ly = axisY + dy + (dy < 0 ? -16 : 16);
    ctx.fillStyle = isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(lx - tw / 2 - 8, ly - 12, tw + 16, 24, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isDark ? '#f8fafc' : color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, lx, ly);
  });

  // Footer note on Sylvester vs Jacobi
  ctx.font = MATH_CANVAS_FONT(12, 'normal');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = info3.isSemiDefiniteTrap ? (isDark ? '#fde68a' : '#b45309') : textMuted;
  ctx.fillText(
    info3.isSemiDefiniteTrap
      ? `陷阱警示：顺序主子式 (${info3.leadingMinors.map((m) => formatCleanFixed(m, 2)).join(', ')}) 全非负，但存在负特征值，实际为「不定」二次型！`
      : `顺序主子式：Δ₁ = ${formatCleanFixed(info3.leadingMinors[0], 2)}, Δ₂ = ${formatCleanFixed(info3.leadingMinors[1], 2)}, Δ₃ = ${formatCleanFixed(info3.leadingMinors[2], 2)}  ·  符号差 p − q = ${info3.signature}`,
    width / 2,
    height - 22,
  );
}

export default function QuadraticFormAxesLab() {
  const { isDark } = useTheme();
  const [subTab, setSubTab] = useState<SubTab>('2d_axes');
  const [a11, setA11] = useState<number>(QUADRATIC_2D_PRESETS[0].a11);
  const [a12, setA12] = useState<number>(QUADRATIC_2D_PRESETS[0].a12);
  const [a22, setA22] = useState<number>(QUADRATIC_2D_PRESETS[0].a22);
  const [thetaRad, setThetaRad] = useState<number>(0);
  const [diagAnimating, setDiagAnimating] = useState<boolean>(false);
  const [matrix3, setMatrix3] = useState<Matrix3>(() =>
    cloneMatrix3(QUADRATIC_3D_PRESETS[0].matrix),
  );

  const diagStartRef = useRef<{ from: number; to: number; startTime: number } | null>(null);
  const sceneCtxRef = useRef<Scene3DContext | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);

  const { isLowRes, triggerInteraction } = useInteractiveQuality(diagAnimating);

  const info2 = useMemo(() => analyzeQuadraticForm2(a11, a12, a22, thetaRad), [a11, a12, a22, thetaRad]);
  const info3 = useMemo(() => analyzeQuadraticForm3(matrix3), [matrix3]);

  useSceneBridge('quadratic-form-axes-3d', {
    captureState: () => ({ subTab, a11, a12, a22, thetaDeg: radToDeg(thetaRad), matrix3 }),
    restoreState: (s) => {
      if (s.subTab === '2d_axes' || s.subTab === '3d_inertia') setSubTab(s.subTab);
      if (typeof s.a11 === 'number' && Number.isFinite(s.a11)) setA11(s.a11);
      if (typeof s.a12 === 'number' && Number.isFinite(s.a12)) setA12(s.a12);
      if (typeof s.a22 === 'number' && Number.isFinite(s.a22)) setA22(s.a22);
      if (typeof s.thetaDeg === 'number' && Number.isFinite(s.thetaDeg)) setThetaRad(degToRad(s.thetaDeg));
      if (Array.isArray(s.matrix3) && s.matrix3.length === 3) {
        setMatrix3(cloneMatrix3(s.matrix3 as Matrix3));
      }
    },
  });

  // One-click smooth diagonalization animation
  useEffect(() => {
    if (!diagAnimating) return;
    const start = diagStartRef.current;
    if (!start) {
      setDiagAnimating(false);
      return;
    }
    let rafId = 0;
    const duration = 680;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start.startTime) / duration);
      const ease = 1 - (1 - t) ** 3;
      setThetaRad(start.from + (start.to - start.from) * ease);
      if (t >= 1) {
        setThetaRad(start.to);
        setDiagAnimating(false);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [diagAnimating]);

  const handleMountScene = useCallback((ctx: Scene3DContext) => {
    sceneCtxRef.current = ctx;
    return () => {
      sceneCtxRef.current = null;
      groupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    if (groupRef.current) {
      ctx.userRoot.remove(groupRef.current);
      disposeObject3D(groupRef.current);
    }
    const g = buildQuadratic3DGroup(info2, isDark, isLowRes);
    groupRef.current = g;
    ctx.userRoot.add(g);
  }, [info2, isDark, isLowRes, subTab]);

  const drawContours2D = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      vp: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
    ) => {
      if (showGrid) {
        helpers.drawGrid({ showMinor: true });
      }
      helpers.drawAxes({ xLabel: 'x₁', yLabel: 'x₂' });

      const bounds = getWorldBounds(vp, width, height);
      const half = Math.max(2.6, Math.abs(bounds.xMin), Math.abs(bounds.xMax), Math.abs(bounds.yMin), Math.abs(bounds.yMax));

      if (info2.kind !== 'zero') {
        const strokeCurveList = (curves: ReturnType<typeof sampleQuadratic2LevelCurves>) => {
          for (const curve of curves) {
            if (curve.pts.length < 2) continue;
            ctx.beginPath();
            const [x0, y0] = curve.pts[0];
            const p0 = helpers.toScreen(x0, y0);
            ctx.moveTo(p0.x, p0.y);
            for (let i = 1; i < curve.pts.length; i++) {
              const p = helpers.toScreen(curve.pts[i][0], curve.pts[i][1]);
              ctx.lineTo(p.x, p.y);
            }
            if (curve.closed) ctx.closePath();
            ctx.stroke();
          }
        };

        // Smooth analytic background contour family (zero Marching Squares artifacts at any zoom!)
        const bgLevels = [-3, -2, -0.5, 0.5, 2, 3];
        ctx.save();
        ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.28)' : 'rgba(100,116,139,0.26)';
        ctx.lineWidth = 1.15;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        for (const lvl of bgLevels) {
          strokeCurveList(sampleQuadratic2LevelCurves(info2, lvl, half));
        }
        ctx.restore();

        // Highlighted analytic level curves (±1)
        for (const lvl of info2.highlightLevels) {
          const color = lvl > 0 ? (isDark ? '#fb7185' : '#e11d48') : isDark ? '#22d3ee' : '#0891b2';
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.6;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          strokeCurveList(sampleQuadratic2LevelCurves(info2, lvl, half));
          ctx.restore();
        }
      }

      // Principal axes (dashed violet)
      if (!info2.isRepeatedEigenvalue) {
        const v1 = info2.v1;
        const v2 = info2.v2;
        helpers.drawSegment(-v1[0] * 3, -v1[1] * 3, v1[0] * 3, v1[1] * 3, isDark ? 'rgba(192,132,252,0.55)' : 'rgba(124,58,237,0.45)', 1.4, [6, 5]);
        helpers.drawSegment(-v2[0] * 3, -v2[1] * 3, v2[0] * 3, v2[1] * 3, isDark ? 'rgba(192,132,252,0.55)' : 'rgba(124,58,237,0.45)', 1.4, [6, 5]);
      }

      // Rotated axes x'_1, x'_2
      const c = Math.cos(info2.thetaRad);
      const s = Math.sin(info2.thetaRad);
      const amber = isDark ? '#fbbf24' : '#d97706';
      helpers.drawVector(0, 0, c * 2.1, s * 2.1, amber, 2.2, 8);
      helpers.drawVector(0, 0, -s * 2.1, c * 2.1, amber, 2.2, 8);
      helpers.drawLabel("x'₁", c * 2.35, s * 2.35, amber, { font: MATH_CANVAS_FONT(12, 'bold'), bg: true });
      helpers.drawLabel("x'₂", -s * 2.35, c * 2.35, amber, { font: MATH_CANVAS_FONT(12, 'bold'), bg: true });

      if (Math.abs(info2.thetaRad) > 0.02) {
        drawWorldAngleArc(
          ctx,
          helpers,
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: c, y: s },
          amber,
          {
            radiusPx: 34,
            label: `θ = ${formatDegBadgeLabel(info2.thetaRad)}`,
            signedDirection: info2.thetaRad >= 0 ? 'ccw' : 'cw',
            fill: isDark ? 'rgba(251,191,36,0.16)' : 'rgba(217,119,6,0.12)',
          },
        );
      }
    },
    [info2, isDark],
  );

  const drawSpectrum = useCallback(
    (ctx: CanvasRenderingContext2D, _vp: Viewport2D, _h: DrawHelpers, width: number, height: number) => {
      drawSpectrumCanvas(ctx, width, height, info3, isDark);
    },
    [info3, isDark],
  );

  const handleDiagonalize = () => {
    if (info2.isRepeatedEigenvalue) {
      setThetaRad(0);
      return;
    }
    diagStartRef.current = { from: thetaRad, to: info2.thetaStarRad, startTime: performance.now() };
    setDiagAnimating(true);
  };

  const handleMirror3 = (r: number, c: number, val: number) => {
    setMatrix3((prev) => {
      const next = cloneMatrix3(prev);
      const clean = normalizeZero(val);
      next[r][c] = clean;
      next[c][r] = clean;
      return next;
    });
  };

  return (
    <LabLayout
      canvas={
        <div className="flex h-full min-h-[440px] flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            <div className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
              <button
                type="button"
                onClick={() => setSubTab('2d_axes')}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  subTab === '2d_axes'
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                2 元二次型（3D 曲面 + 2D 等值线主轴）
              </button>
              <button
                type="button"
                onClick={() => setSubTab('3d_inertia')}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  subTab === '3d_inertia'
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                3 元二次型惯性指数速查
              </button>
            </div>
          </div>

          {subTab === '2d_axes' ? (
            <div className="grid min-h-[380px] flex-1 grid-cols-1 lg:grid-cols-2">
              <div className="relative min-h-[300px] border-b border-[var(--border-subtle)] lg:border-b-0 lg:border-r">
                <Scene3D
                  isDark={isDark}
                  showAxes={false}
                  showGrid={false}
                  initialCameraPosition={DEFAULT_CAM}
                  initialTarget={[0, 0, 0]}
                  onMountScene={handleMountScene}
                />
                <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] shadow-sm backdrop-blur-sm">
                  3D 热力曲面 z = xᵀAx（高度限幅 ±{Z_CLIP_MAX}）
                </div>
              </div>
              <div className="relative min-h-[300px]">
                <Canvas2D initialViewport={DEFAULT_2D_VP} isDark={isDark} onDraw={drawContours2D} />
                <div className="pointer-events-none absolute bottom-3 right-3 z-10 max-w-[66%] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 px-2.5 py-1 text-right text-[11px] text-[var(--text-primary)] shadow-sm backdrop-blur-sm">
                  {info2.kind === 'zero'
                    ? '零二次型：f(x₁, x₂) ≡ 0'
                    : info2.positiveLevelEmpty
                      ? '负定/半负定：xᵀAx = 1 无实轨迹，高亮 xᵀAx = -1'
                      : info2.kind === 'indefinite'
                        ? '红：xᵀAx = +1 · 青：xᵀAx = -1'
                        : '高亮等值线：xᵀAx = 1'}
                </div>
              </div>
            </div>
          ) : (
            <div className="relative min-h-[380px] flex-1">
              <Canvas2D
                initialViewport={DEFAULT_SPEC_VP}
                isDark={isDark}
                showGrid={false}
                showCoords={false}
                allowPanZoom={false}
                showToolbar={false}
                onDraw={drawSpectrum}
              />
            </div>
          )}
        </div>
      }
      controls={
        subTab === '2d_axes' ? (
          <>
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">2 元二次型预设</div>
              <div className="grid grid-cols-2 gap-1.5">
                {QUADRATIC_2D_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    title={p.description}
                    onClick={() => {
                      setDiagAnimating(false);
                      setA11(p.a11);
                      setA12(p.a12);
                      setA22(p.a22);
                      setThetaRad(0);
                    }}
                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-left text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]"
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">
                对称矩阵 A（改非对角元自动镜像）
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <NumericMathInput
                  value={a11}
                  compact
                  maxDecimals={3}
                  ariaLabel="对称矩阵第 1 行第 1 列"
                  onCommit={(v) => {
                    triggerInteraction();
                    setA11(normalizeZero(v));
                  }}
                  inputClassName="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-center font-mono text-xs text-[var(--text-primary)] tabular-nums focus:border-[var(--accent)] focus:outline-none"
                />
                <NumericMathInput
                  value={a12}
                  compact
                  maxDecimals={3}
                  ariaLabel="对称矩阵第 1 行第 2 列（镜像同步）"
                  onCommit={(v) => {
                    triggerInteraction();
                    setA12(normalizeZero(v));
                  }}
                  inputClassName="w-full rounded-lg border border-amber-500/40 bg-amber-500/5 px-2 py-1.5 text-center font-mono text-xs text-[var(--text-primary)] tabular-nums focus:border-[var(--accent)] focus:outline-none"
                />
                <NumericMathInput
                  value={a12}
                  compact
                  maxDecimals={3}
                  ariaLabel="对称矩阵第 2 行第 1 列（镜像同步）"
                  onCommit={(v) => {
                    triggerInteraction();
                    setA12(normalizeZero(v));
                  }}
                  inputClassName="w-full rounded-lg border border-amber-500/40 bg-amber-500/5 px-2 py-1.5 text-center font-mono text-xs text-[var(--text-primary)] tabular-nums focus:border-[var(--accent)] focus:outline-none"
                />
                <NumericMathInput
                  value={a22}
                  compact
                  maxDecimals={3}
                  ariaLabel="对称矩阵第 2 行第 2 列"
                  onCommit={(v) => {
                    triggerInteraction();
                    setA22(normalizeZero(v));
                  }}
                  inputClassName="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-center font-mono text-xs text-[var(--text-primary)] tabular-nums focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3">
              <SliderControl
                id="qf-theta"
                label="正交旋转角"
                symbol="θ"
                value={thetaRad}
                min={-Math.PI / 2}
                max={Math.PI / 2}
                step={Math.PI / 36}
                snapStep={Math.PI / 36}
                valueLabel={formatDegBadgeLabel(thetaRad)}
                editValue={Math.round(radToDeg(thetaRad) * 10) / 10}
                editMin={-90}
                editMax={90}
                editDecimals={1}
                onEditStart={() => setDiagAnimating(false)}
                onCommitEdit={(deg) => {
                  triggerInteraction();
                  setDiagAnimating(false);
                  setThetaRad(degToRad(Math.max(-90, Math.min(90, deg))));
                }}
                onCommitPiRad={(rad) => {
                  triggerInteraction();
                  setDiagAnimating(false);
                  setThetaRad(Math.max(-Math.PI / 2, Math.min(Math.PI / 2, rad)));
                }}
                valueExtra={<MathFormula latex={`\\theta : ${formatDegAndRadLatex(thetaRad)}`} />}
                accentColor="#f59e0b"
                onChange={(v) => {
                  triggerInteraction();
                  setDiagAnimating(false);
                  setThetaRad(v);
                }}
              />
              <button
                type="button"
                onClick={handleDiagonalize}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
              >
                <Sparkles className="h-3.5 w-3.5" />
                一键对角化（消去交叉项）
              </button>
              {info2.isRepeatedEigenvalue && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300">
                  当前为重特征值矩阵：任意正交旋转均已对角化。
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                const p = QUADRATIC_2D_PRESETS[0];
                setDiagAnimating(false);
                setA11(p.a11);
                setA12(p.a12);
                setA22(p.a22);
                setThetaRad(0);
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重置预设
            </button>
          </>
        ) : (
          <>
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">3 元经典预设（含顺序主子式陷阱）</div>
              <div className="grid grid-cols-1 gap-1.5">
                {QUADRATIC_3D_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    title={p.description}
                    onClick={() => setMatrix3(cloneMatrix3(p.matrix))}
                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-left text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]"
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">
                3×3 实对称矩阵（改任一非对角元自动镜像）
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[0, 1, 2].map((r) =>
                  [0, 1, 2].map((c) => (
                    <NumericMathInput
                      key={`qf3-${r}-${c}`}
                      value={matrix3[r][c]}
                      compact
                      maxDecimals={3}
                      ariaLabel={`3 元对称矩阵第 ${r + 1} 行第 ${c + 1} 列`}
                      onCommit={(v) => handleMirror3(r, c, v)}
                      inputClassName={`w-full rounded-lg border px-2 py-1.5 text-center font-mono text-xs text-[var(--text-primary)] tabular-nums focus:border-[var(--accent)] focus:outline-none ${
                        r === c
                          ? 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'
                          : 'border-amber-500/35 bg-amber-500/5'
                      }`}
                    />
                  )),
                )}
              </div>
            </div>

            {info3.isSemiDefiniteTrap && (
              <div className="rounded-xl border border-amber-500/45 bg-amber-500/12 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                <strong>⚠ 半正定误判陷阱：</strong>顺序主子式全非负（Δ₁ ≥ 0, Δ₂ ≥ 0, Δ₃ ≥ 0），但雅可比特征值含负值，因此<strong>并不是半正定，而是不定二次型</strong>！半正定必须要求全部主子式（不仅是顺序主子式）均非负。
              </div>
            )}
          </>
        )
      }
      formulas={
        subTab === '2d_axes' ? (
          <>
            <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs space-y-1">
              <div className="text-[10px] font-medium text-[var(--text-muted)]">原二次型 f(x₁, x₂)</div>
              <MathFormula latex={`f = ${info2.originalLatex}`} displayMode />
            </div>

            <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-medium text-[var(--text-muted)]">
                <span>
                  旋转坐标系下 <MathFormula latex="f'(x'_1, x'_2)" />
                </span>
                <span
                  className={`font-semibold ${
                    Math.abs(info2.crossTerm) < 1e-4
                      ? 'text-emerald-600 dark:text-emerald-300'
                      : 'text-amber-600 dark:text-amber-300'
                  }`}
                >
                  交叉项 <MathFormula latex={`2a'_{12} = ${formatCleanFixed(info2.crossTerm, 4)}`} />
                </span>
              </div>
              <MathFormula latex={`f' = ${info2.rotatedLatex}`} displayMode />
            </div>

            <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs space-y-1">
              <div className="text-[10px] font-medium text-[var(--text-muted)]">标准形与特征值</div>
              <MathFormula latex={`f = ${info2.canonicalLatex}`} displayMode />
              <div className="flex flex-wrap justify-between gap-2 pt-1 text-[11px] text-[var(--text-secondary)]">
                <span>
                  <MathFormula latex={`\\lambda_1 = ${formatCleanFixed(info2.lambda1, 3)},\\ \\lambda_2 = ${formatCleanFixed(info2.lambda2, 3)}`} />
                </span>
                <span>
                  惯性指数 ({info2.posCount}, {info2.negCount}) · <strong>{info2.kindLabel}</strong>
                </span>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs space-y-1">
              <div className="text-[10px] font-medium text-[var(--text-muted)]">展开二次型</div>
              <MathFormula latex={`f = ${info3.expandedLatex}`} displayMode />
            </div>

            <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs space-y-1">
              <div className="text-[10px] font-medium text-[var(--text-muted)]">顺序主子式与雅可比精确特征值</div>
              <MathFormula
                latex={`\\Delta_1 = ${formatCleanFixed(info3.leadingMinors[0], 3)},\\quad \\Delta_2 = ${formatCleanFixed(info3.leadingMinors[1], 3)},\\quad \\Delta_3 = ${formatCleanFixed(info3.leadingMinors[2], 3)}`}
                displayMode
              />
              <MathFormula
                latex={`\\lambda = (${info3.eigenvalues.map((v) => formatCleanFixed(v, 3)).join(',\\ ')})`}
                displayMode
              />
            </div>

            <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs space-y-1.5">
              <div className="text-[10px] font-medium text-[var(--text-muted)]">正交标准形、规范形与判定结论</div>
              <div className="space-y-0.5">
                <div className="text-[10px] text-[var(--text-muted)]">正交标准形（特征值系数）：</div>
                <MathFormula latex={`f = ${info3.canonicalLatex}`} displayMode />
              </div>
              <div className="space-y-0.5 border-t border-[var(--border-subtle)] pt-1.5">
                <div className="text-[10px] text-[var(--text-muted)]">规范形（系数仅 ±1，由惯性指数决定）：</div>
                <MathFormula latex={`f = ${info3.normalFormLatex}`} displayMode />
              </div>
              <div className="flex flex-wrap justify-between gap-2 pt-0.5 text-[11px] text-[var(--text-secondary)]">
                <span>
                  (p, q) = ({info3.posCount}, {info3.negCount}) · 符号差 {info3.signature}
                </span>
                <strong className="text-[var(--text-primary)]">{info3.kindLabel}</strong>
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                重构误差 <MathFormula latex={`\\|A - Q\\Lambda Q^\\top\\|_F = ${formatErrorScalar(info3.reconstructionError)}`} />
              </div>
            </div>

            <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
              <div className="mb-1 text-[10px] font-medium text-[var(--text-muted)]">正交矩阵 Q</div>
              <MathFormula latex={`Q = ${info3.qMatrixLatex}`} displayMode />
            </div>
          </>
        )
      }
      intuition={
        subTab === '2d_axes' ? (
          <>
            <p>{info2.kindExplanation}</p>
            <p>
              正交旋转 <MathFormula latex="\mathbf{x} = Q(\theta)\mathbf{x}'" /> 保持距离与角度不变，当坐标轴对齐到特征主轴{' '}
              <MathFormula latex="\mathbf{v}_1, \mathbf{v}_2" /> 时交叉项 <MathFormula latex="2a'_{12}" /> 严格归零，二次型化为最简标准形。
            </p>
          </>
        ) : (
          <>
            <p>{info3.kindExplanation}</p>
            <p>
              <strong>重要辨析：</strong>赫尔维茨/西尔维斯特顺序主子式判据仅适用于<strong>严格正定/负定</strong>；判定<strong>半正定</strong>必须检查全部特征值均非负（或所有阶主子式均非负），不能只看顺序主子式。
            </p>
          </>
        )
      }
    />
  );
}
