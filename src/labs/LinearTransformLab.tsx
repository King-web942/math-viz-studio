import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import type { DrawHelpers } from '../engines/canvas2d/draw';
import { drawWorldAngleArc } from '../engines/canvas2d/geometryDraw';
import { formatDegBadgeLabel } from '../math/angleFormat';
import { Scene3D, type Scene3DContext } from '../engines/scene3d/Scene3D';
import { disposeObject3D } from '../engines/scene3d/dispose';
import { create3DAxisLabelSprite } from '../engines/scene3d/labelSprite';
import {
  IDENTITY_2,
  IDENTITY_3,
  TRANSFORM_PRESETS_2D,
  TRANSFORM_PRESETS_3D,
  applyMatrix2,
  applyMatrix3,
  classifyDeterminant,
  det2,
  det3,
  formatMatrix2Latex,
  formatMatrix3Latex,
  interpolateFromIdentity2,
  interpolateFromIdentity3,
  rank2,
  rank3,
  type Matrix2,
  type Matrix3,
  type TransformDimension,
} from '../math/linearTransform';

const DEFAULT_VIEWPORT_2D: Viewport2D = {
  centerX: 0,
  centerY: 0,
  scaleX: 68,
  scaleY: 68,
};

function matrixToDraft(m: ReadonlyArray<ReadonlyArray<number>>): string[][] {
  return m.map((row) => row.map((v) => String(Object.is(v, -0) ? 0 : v)));
}

function cloneMatrix2(m: Matrix2): Matrix2 {
  return [
    [m[0][0], m[0][1]],
    [m[1][0], m[1][1]],
  ];
}

function cloneMatrix3(m: Matrix3): Matrix3 {
  return [
    [m[0][0], m[0][1], m[0][2]],
    [m[1][0], m[1][1], m[1][2]],
    [m[2][0], m[2][1], m[2][2]],
  ];
}

function isCommitCandidate(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '-' || trimmed === '+' || trimmed === '.' || trimmed === '-.') {
    return false;
  }
  const n = Number(trimmed);
  return Number.isFinite(n);
}

function toThree(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, z, -y);
}

function addSafeArrow(
  group: THREE.Group,
  dirThree: THREE.Vector3,
  originThree: THREE.Vector3,
  length: number,
  color: number,
  dotRadius = 0.055,
): void {
  if (!Number.isFinite(length) || length <= 1e-4) {
    const dotGeo = new THREE.SphereGeometry(dotRadius, 12, 12);
    const dotMat = new THREE.MeshBasicMaterial({ color });
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.position.copy(originThree);
    group.add(dot);
    return;
  }
  const dirLen = dirThree.length();
  if (!Number.isFinite(dirLen) || dirLen <= 1e-4) {
    const dotGeo = new THREE.SphereGeometry(dotRadius, 12, 12);
    const dotMat = new THREE.MeshBasicMaterial({ color });
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.position.copy(originThree);
    group.add(dot);
    return;
  }
  const unitDir = dirThree.clone().divideScalar(dirLen);
  const headLength = Math.min(0.18, length * 0.35);
  const headWidth = headLength * 0.55;
  group.add(new THREE.ArrowHelper(unitDir, originThree, length, color, headLength, headWidth));
}

function build3DStaticReferences(isDark: boolean): THREE.Group {
  const group = new THREE.Group();
  const len = 2.4;
  const origin = new THREE.Vector3(0, 0, 0);

  // Math (x, y, z) -> Three (x, z, -y)
  addSafeArrow(group, new THREE.Vector3(1, 0, 0), origin, len, isDark ? 0x94a3b8 : 0x64748b);
  addSafeArrow(group, new THREE.Vector3(0, 0, -1), origin, len, isDark ? 0x94a3b8 : 0x64748b);
  addSafeArrow(group, new THREE.Vector3(0, 1, 0), origin, len, isDark ? 0x94a3b8 : 0x64748b);

  const halo = isDark ? 'rgba(11,18,32,0.92)' : 'rgba(244,247,251,0.92)';
  const lx = create3DAxisLabelSprite('X', { color: isDark ? '#fca5a5' : '#dc2626', haloColor: halo });
  lx.position.set(len + 0.24, 0, 0);
  const ly = create3DAxisLabelSprite('Y', { color: isDark ? '#6ee7b7' : '#059669', haloColor: halo });
  ly.position.set(0, 0, -(len + 0.24));
  const lz = create3DAxisLabelSprite('Z', { color: isDark ? '#93c5fd' : '#2563eb', haloColor: halo });
  lz.position.set(0, len + 0.24, 0);
  group.add(lx, ly, lz);

  // Faint static reference unit cube [0,1]^3 wireframe
  const refGeo = new THREE.BoxGeometry(1, 1, 1);
  // Shift from [-0.5, 0.5]^3 to math [0,1]^3 -> Three [0,1]x[0,1]x[-1,0]
  refGeo.translate(0.5, 0.5, -0.5);
  const refEdges = new THREE.EdgesGeometry(refGeo);
  refGeo.dispose();
  const refMat = new THREE.LineBasicMaterial({
    color: isDark ? 0x475569 : 0x94a3b8,
    transparent: true,
    opacity: 0.45,
  });
  group.add(new THREE.LineSegments(refEdges, refMat));

  return group;
}

function build3DDynamicGroup(
  mt3: Matrix3,
  detVal: number,
  rankVal: number,
  isDark: boolean,
): THREE.Group {
  const group = new THREE.Group();
  const cls = classifyDeterminant(detVal, rankVal, 3);

  // 1. Transformed 3D grid cage in [-1, 1]^3 (subtle space warp reference)
  const cageVerts: number[] = [];
  const ticks = [-1, 0, 1];
  for (const a of ticks) {
    for (const b of ticks) {
      const lines: Array<[{ x: number; y: number; z: number }, { x: number; y: number; z: number }]> = [
        [{ x: -1, y: a, z: b }, { x: 1, y: a, z: b }],
        [{ x: a, y: -1, z: b }, { x: a, y: 1, z: b }],
        [{ x: a, y: b, z: -1 }, { x: a, y: b, z: 1 }],
      ];
      for (const [p0, p1] of lines) {
        const tp0 = applyMatrix3(mt3, p0);
        const tp1 = applyMatrix3(mt3, p1);
        const v0 = toThree(tp0.x, tp0.y, tp0.z);
        const v1 = toThree(tp1.x, tp1.y, tp1.z);
        cageVerts.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z);
      }
    }
  }
  const cageGeo = new THREE.BufferGeometry();
  cageGeo.setAttribute('position', new THREE.Float32BufferAttribute(cageVerts, 3));
  const cageMat = new THREE.LineBasicMaterial({
    color: isDark ? 0x38bdf8 : 0x0284c7,
    transparent: true,
    opacity: 0.22,
  });
  group.add(new THREE.LineSegments(cageGeo, cageMat));

  // 2. Transformed unit cube [0, 1]^3 with THREE.DoubleSide
  const cubeGeo = new THREE.BoxGeometry(1, 1, 1);
  // BoxGeometry has vertices in [-0.5, 0.5]^3; shift to math [0, 1]^3
  cubeGeo.translate(0.5, 0.5, 0.5);
  const posAttr = cubeGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const mx = posAttr.getX(i);
    const my = posAttr.getY(i);
    const mz = posAttr.getZ(i);
    const t = applyMatrix3(mt3, { x: mx, y: my, z: mz });
    const p = toThree(t.x, t.y, t.z);
    posAttr.setXYZ(i, p.x, p.y, p.z);
  }
  posAttr.needsUpdate = true;
  cubeGeo.computeVertexNormals();

  let fillColor = isDark ? 0x3b82f6 : 0x2563eb;
  let edgeColor = isDark ? 0x93c5fd : 0x1d4ed8;
  if (cls.orientation === 'reversed') {
    fillColor = isDark ? 0xf43f5e : 0xe11d48;
    edgeColor = isDark ? 0xfda4af : 0xbe123c;
  } else if (cls.orientation === 'collapsed') {
    fillColor = isDark ? 0xf59e0b : 0xd97706;
    edgeColor = isDark ? 0xfcd34d : 0xb45309;
  }

  const cubeMat = new THREE.MeshPhysicalMaterial({
    color: fillColor,
    transparent: true,
    opacity: cls.orientation === 'collapsed' ? 0.36 : 0.28,
    roughness: 0.32,
    metalness: 0.04,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(cubeGeo, cubeMat));

  // Cube frame edges directly from transformed unit cube corners
  const cornersMath = [
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
    { x: 1, y: 1, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: 1, y: 0, z: 1 },
    { x: 1, y: 1, z: 1 },
    { x: 0, y: 1, z: 1 },
  ].map((c) => {
    const t = applyMatrix3(mt3, c);
    return toThree(t.x, t.y, t.z);
  });
  const edgePairs: Array<[number, number]> = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const edgeVerts: number[] = [];
  for (const [a, b] of edgePairs) {
    edgeVerts.push(
      cornersMath[a].x, cornersMath[a].y, cornersMath[a].z,
      cornersMath[b].x, cornersMath[b].y, cornersMath[b].z,
    );
  }
  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgeVerts, 3));
  const edgeMat = new THREE.LineBasicMaterial({
    color: edgeColor,
    transparent: true,
    opacity: 0.88,
  });
  group.add(new THREE.LineSegments(edgeGeo, edgeMat));

  // 3. Transformed basis vectors i', j', k' (safe against zero norm)
  const origin = new THREE.Vector3(0, 0, 0);
  const e1 = applyMatrix3(mt3, { x: 1, y: 0, z: 0 });
  const e2 = applyMatrix3(mt3, { x: 0, y: 1, z: 0 });
  const e3 = applyMatrix3(mt3, { x: 0, y: 0, z: 1 });

  const v1 = toThree(e1.x, e1.y, e1.z);
  const v2 = toThree(e2.x, e2.y, e2.z);
  const v3 = toThree(e3.x, e3.y, e3.z);

  addSafeArrow(group, v1, origin, v1.length(), 0xf43f5e);
  addSafeArrow(group, v2, origin, v2.length(), 0x10b981);
  addSafeArrow(group, v3, origin, v3.length(), 0x3b82f6);

  const vecHalo = isDark ? 'rgba(11,18,32,0.92)' : 'rgba(244,247,251,0.92)';
  if (v1.length() > 1e-4) {
    const l1 = create3DAxisLabelSprite("i'", { color: isDark ? '#fda4af' : '#e11d48', haloColor: vecHalo, worldHeight: 0.30 });
    l1.position.copy(v1.clone().addScaledVector(v1.clone().normalize(), 0.22));
    group.add(l1);
  }
  if (v2.length() > 1e-4) {
    const l2 = create3DAxisLabelSprite("j'", { color: isDark ? '#6ee7b7' : '#059669', haloColor: vecHalo, worldHeight: 0.30 });
    l2.position.copy(v2.clone().addScaledVector(v2.clone().normalize(), 0.22));
    group.add(l2);
  }
  if (v3.length() > 1e-4) {
    const l3 = create3DAxisLabelSprite("k'", { color: isDark ? '#93c5fd' : '#2563eb', haloColor: vecHalo, worldHeight: 0.30 });
    l3.position.copy(v3.clone().addScaledVector(v3.clone().normalize(), 0.22));
    group.add(l3);
  }

  return group;
}

export default function LinearTransformLab() {
  const { isDark } = useTheme();
  const [mode, setMode] = useState<TransformDimension>('2d');
  const [matrix2, setMatrix2] = useState<Matrix2>(() =>
    cloneMatrix2(TRANSFORM_PRESETS_2D[0].matrix),
  );
  const [draft2, setDraft2] = useState<string[][]>(() =>
    matrixToDraft(TRANSFORM_PRESETS_2D[0].matrix),
  );
  const [matrix3, setMatrix3] = useState<Matrix3>(() =>
    cloneMatrix3(TRANSFORM_PRESETS_3D[0].matrix),
  );
  const [draft3, setDraft3] = useState<string[][]>(() =>
    matrixToDraft(TRANSFORM_PRESETS_3D[0].matrix),
  );
  const [t, setT] = useState<number>(1);
  const [playing, setPlaying] = useState<boolean>(false);

  const sceneCtxRef = useRef<Scene3DContext | null>(null);
  const staticGroupRef = useRef<THREE.Group | null>(null);
  const dynamicGroupRef = useRef<THREE.Group | null>(null);

  // Smooth t: 0 -> 1 animation
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let shouldStop = false;
      setT((prev) => {
        const next = prev + dt * 0.48;
        if (next >= 1) {
          shouldStop = true;
          return 1;
        }
        return next;
      });
      if (shouldStop) {
        setPlaying(false);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing]);

  const mt2 = useMemo(() => interpolateFromIdentity2(matrix2, t), [matrix2, t]);
  const mt3 = useMemo(() => interpolateFromIdentity3(matrix3, t), [matrix3, t]);

  const targetDet = useMemo(
    () => (mode === '2d' ? det2(matrix2) : det3(matrix3)),
    [mode, matrix2, matrix3],
  );
  const targetRank = useMemo(
    () => (mode === '2d' ? rank2(matrix2) : rank3(matrix3)),
    [mode, matrix2, matrix3],
  );
  const currentDet = useMemo(
    () => (mode === '2d' ? det2(mt2) : det3(mt3)),
    [mode, mt2, mt3],
  );
  const currentRank = useMemo(
    () => (mode === '2d' ? rank2(mt2) : rank3(mt3)),
    [mode, mt2, mt3],
  );

  const targetClassification = useMemo(
    () => classifyDeterminant(targetDet, targetRank, mode === '2d' ? 2 : 3),
    [targetDet, targetRank, mode],
  );
  const currentClassification = useMemo(
    () => classifyDeterminant(currentDet, currentRank, mode === '2d' ? 2 : 3),
    [currentDet, currentRank, mode],
  );

  const handleTogglePlay = useCallback(() => {
    setPlaying((prev) => {
      if (!prev && t >= 0.999) {
        setT(0);
      }
      return !prev;
    });
  }, [t]);

  const handleReset = useCallback(() => {
    setPlaying(false);
    setT(1);
    if (mode === '2d') {
      const m = cloneMatrix2(TRANSFORM_PRESETS_2D[0].matrix);
      setMatrix2(m);
      setDraft2(matrixToDraft(m));
    } else {
      const m = cloneMatrix3(TRANSFORM_PRESETS_3D[0].matrix);
      setMatrix3(m);
      setDraft3(matrixToDraft(m));
    }
  }, [mode]);

  const handleCellChange = (r: number, c: number, raw: string) => {
    if (mode === '2d') {
      setDraft2((prev) =>
        prev.map((row, ri) => row.map((cell, ci) => (ri === r && ci === c ? raw : cell))),
      );
      if (isCommitCandidate(raw)) {
        const val = Number(raw.trim());
        setMatrix2((prev) => {
          const next = cloneMatrix2(prev);
          next[r][c] = Object.is(val, -0) ? 0 : val;
          return next;
        });
      }
    } else {
      setDraft3((prev) =>
        prev.map((row, ri) => row.map((cell, ci) => (ri === r && ci === c ? raw : cell))),
      );
      if (isCommitCandidate(raw)) {
        const val = Number(raw.trim());
        setMatrix3((prev) => {
          const next = cloneMatrix3(prev);
          next[r][c] = Object.is(val, -0) ? 0 : val;
          return next;
        });
      }
    }
  };

  const handleCellBlur = (r: number, c: number) => {
    if (mode === '2d') {
      setDraft2((prev) =>
        prev.map((row, ri) =>
          row.map((cell, ci) => {
            if (ri !== r || ci !== c) return cell;
            if (!isCommitCandidate(cell)) return String(matrix2[r][c]);
            const v = Number(cell.trim());
            return String(Object.is(v, -0) ? 0 : v);
          }),
        ),
      );
    } else {
      setDraft3((prev) =>
        prev.map((row, ri) =>
          row.map((cell, ci) => {
            if (ri !== r || ci !== c) return cell;
            if (!isCommitCandidate(cell)) return String(matrix3[r][c]);
            const v = Number(cell.trim());
            return String(Object.is(v, -0) ? 0 : v);
          }),
        ),
      );
    }
  };

  // 2D Drawing
  const onDraw2D = useCallback(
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

      // Static reference grid & axes
      if (showGrid) {
        helpers.drawGrid({ showMinor: true });
      }
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      // Static reference unit square [0,1]^2 dashed
      helpers.drawPolyline(
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
        ],
        theme.muted,
        1.3,
        [4, 4],
        true,
      );

      // Transformed grid lines M(t) applied to [-6, 6]^2
      const span = Math.max(6, Math.ceil(Math.max(Math.abs(bounds.xMin), Math.abs(bounds.xMax), Math.abs(bounds.yMin), Math.abs(bounds.yMax))) + 2);
      ctx.save();
      ctx.strokeStyle = theme.isDark ? 'rgba(56, 189, 248, 0.22)' : 'rgba(2, 132, 199, 0.18)';
      ctx.lineWidth = 1.1;
      for (let k = -6; k <= 6; k++) {
        // Vertical line x = k
        const a = applyMatrix2(mt2, { x: k, y: -span });
        const b = applyMatrix2(mt2, { x: k, y: span });
        const sa = helpers.toScreen(a.x, a.y);
        const sb = helpers.toScreen(b.x, b.y);
        ctx.beginPath();
        ctx.moveTo(sa.x, sa.y);
        ctx.lineTo(sb.x, sb.y);
        ctx.stroke();

        // Horizontal line y = k
        const c = applyMatrix2(mt2, { x: -span, y: k });
        const d = applyMatrix2(mt2, { x: span, y: k });
        const sc = helpers.toScreen(c.x, c.y);
        const sd = helpers.toScreen(d.x, d.y);
        ctx.beginPath();
        ctx.moveTo(sc.x, sc.y);
        ctx.lineTo(sd.x, sd.y);
        ctx.stroke();
      }
      ctx.restore();

      // Transformed unit square [0, 1]^2
      const p0 = { x: 0, y: 0 };
      const p1 = applyMatrix2(mt2, { x: 1, y: 0 });
      const p2 = applyMatrix2(mt2, { x: 1, y: 1 });
      const p3 = applyMatrix2(mt2, { x: 0, y: 1 });

      const cls = currentClassification;
      let fillRgba = theme.isDark ? 'rgba(59, 130, 246, 0.24)' : 'rgba(37, 99, 235, 0.18)';
      let strokeColor = theme.primary;
      if (cls.orientation === 'reversed') {
        fillRgba = theme.isDark ? 'rgba(244, 63, 94, 0.24)' : 'rgba(225, 29, 72, 0.18)';
        strokeColor = theme.accentRose;
      } else if (cls.orientation === 'collapsed') {
        fillRgba = theme.isDark ? 'rgba(245, 158, 11, 0.25)' : 'rgba(217, 119, 6, 0.2)';
        strokeColor = theme.accentAmber;
      }

      const s0 = helpers.toScreen(p0.x, p0.y);
      const s1 = helpers.toScreen(p1.x, p1.y);
      const s2 = helpers.toScreen(p2.x, p2.y);
      const s3 = helpers.toScreen(p3.x, p3.y);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(s0.x, s0.y);
      ctx.lineTo(s1.x, s1.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.lineTo(s3.x, s3.y);
      ctx.closePath();
      ctx.fillStyle = fillRgba;
      ctx.fill();
      ctx.lineWidth = cls.orientation === 'collapsed' ? 2.8 : 2;
      ctx.strokeStyle = strokeColor;
      ctx.stroke();
      ctx.restore();

      // Transformed basis vectors i' and j' (with zero-vector guards)
      const normI = Math.hypot(p1.x, p1.y);
      if (normI > 1e-4) {
        // Show rotation angle arc θ when matrix approximates a rotation / similarity rotation
        const isRotLike = Math.abs(mt2[0][0] - mt2[1][1]) < 0.05 && Math.abs(mt2[0][1] + mt2[1][0]) < 0.05;
        const rotAng = Math.atan2(p1.y, p1.x);
        if (isRotLike && Math.abs(rotAng) > (2 * Math.PI) / 180) {
          drawWorldAngleArc(ctx, helpers, { x: 0, y: 0 }, { x: 1, y: 0 }, p1, theme.accentAmber, {
            radiusPx: 28,
            fill: 'rgba(217,119,6,0.14)',
            signedDirection: rotAng >= 0 ? 'ccw' : 'cw',
            label: `θ = ${formatDegBadgeLabel(rotAng)}`,
          });
        }
        helpers.drawVector(0, 0, p1.x, p1.y, theme.accentRose, 2.8, 10);
        helpers.drawLabel(`î' (${p1.x.toFixed(2)}, ${p1.y.toFixed(2)})`, p1.x, p1.y, theme.accentRose, {
          offsetX: 8,
          offsetY: -10,
        });
      } else {
        helpers.drawPoint(0, 0, theme.accentRose, 5);
        helpers.drawLabel("î' = 0", 0, 0, theme.accentRose, { offsetX: 10, offsetY: -12 });
      }

      const normJ = Math.hypot(p3.x, p3.y);
      if (normJ > 1e-4) {
        helpers.drawVector(0, 0, p3.x, p3.y, theme.accentEmerald, 2.8, 10);
        helpers.drawLabel(`ĵ' (${p3.x.toFixed(2)}, ${p3.y.toFixed(2)})`, p3.x, p3.y, theme.accentEmerald, {
          offsetX: 8,
          offsetY: 12,
        });
      } else {
        helpers.drawPoint(0, 0, theme.accentEmerald, 5);
        helpers.drawLabel("ĵ' = 0", 0, 0, theme.accentEmerald, { offsetX: 10, offsetY: 14 });
      }

      // Status badge on canvas when reversed or collapsed
      if (cls.orientation === 'reversed') {
        helpers.drawScreenLabel(
          `定向反转 · det(M(t)) = ${cls.det.toFixed(2)}`,
          16,
          24,
          theme.accentRose,
          { font: '600 12px system-ui, sans-serif' },
        );
      } else if (cls.orientation === 'collapsed') {
        helpers.drawScreenLabel(
          `维度坍缩 · rank = ${cls.rank}, det = 0`,
          16,
          24,
          theme.accentAmber,
          { font: '600 12px system-ui, sans-serif' },
        );
      } else {
        helpers.drawScreenLabel(
          `面积缩放 |det(M(t))| = ${cls.absDet.toFixed(2)}×`,
          16,
          24,
          theme.primary,
          { font: '600 12px system-ui, sans-serif' },
        );
      }
    },
    [mt2, currentClassification],
  );

  // 3D Scene mount & cleanup
  const handleMountScene = useCallback(
    (ctx: Scene3DContext) => {
      sceneCtxRef.current = ctx;
      const staticGroup = build3DStaticReferences(isDark);
      const dynamicGroup = build3DDynamicGroup(mt3, currentDet, currentRank, isDark);
      staticGroupRef.current = staticGroup;
      dynamicGroupRef.current = dynamicGroup;
      ctx.userRoot.add(staticGroup, dynamicGroup);

      return () => {
        sceneCtxRef.current = null;
        staticGroupRef.current = null;
        dynamicGroupRef.current = null;
      };
    },
    // Initial mount builds current state; subsequent updates run in dedicated effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Guarded 3D static references sync on theme change
  useEffect(() => {
    if (mode !== '3d' || !sceneCtxRef.current) return;
    const ctx = sceneCtxRef.current;
    if (staticGroupRef.current) {
      ctx.userRoot.remove(staticGroupRef.current);
      disposeObject3D(staticGroupRef.current);
    }
    const nextStatic = build3DStaticReferences(isDark);
    staticGroupRef.current = nextStatic;
    ctx.userRoot.add(nextStatic);
  }, [mode, isDark]);

  // Guarded 3D dynamic transform sync
  useEffect(() => {
    if (mode !== '3d' || !sceneCtxRef.current) return;
    const ctx = sceneCtxRef.current;
    if (dynamicGroupRef.current) {
      ctx.userRoot.remove(dynamicGroupRef.current);
      disposeObject3D(dynamicGroupRef.current);
    }
    const nextDynamic = build3DDynamicGroup(mt3, currentDet, currentRank, isDark);
    dynamicGroupRef.current = nextDynamic;
    ctx.userRoot.add(nextDynamic);
  }, [mode, mt3, currentDet, currentRank, isDark]);

  const activeMatrixLatex =
    mode === '2d' ? formatMatrix2Latex(matrix2, 2) : formatMatrix3Latex(matrix3, 2);
  const currentMatrixLatex =
    mode === '2d' ? formatMatrix2Latex(mt2, 2) : formatMatrix3Latex(mt3, 2);

  return (
    <LabLayout
      canvas={
        mode === '2d' ? (
          <Canvas2D
            initialViewport={DEFAULT_VIEWPORT_2D}
            isDark={isDark}
            onDraw={onDraw2D}
            onReset={handleReset}
            testId="linear-transform-2d-canvas"
            toolbarExtra={
              <button
                type="button"
                onClick={handleTogglePlay}
                title={playing ? '暂停插值' : '播放变换动画'}
                aria-label={playing ? '暂停插值' : '播放变换动画'}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                  playing
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {playing ? '暂停' : '动画'}
              </button>
            }
          />
        ) : (
          <Scene3D
            isDark={isDark}
            showAxes={false}
            initialCameraPosition={[5.4, 3.6, 5.8]}
            initialTarget={[0, 0.35, 0]}
            onMountScene={handleMountScene}
            toolbarExtra={
              <button
                type="button"
                onClick={handleTogglePlay}
                title={playing ? '暂停插值' : '播放变换动画'}
                aria-label={playing ? '暂停插值' : '播放变换动画'}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                  playing
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {playing ? '暂停' : '动画'}
              </button>
            }
          />
        )
      }
      controls={
        <>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: '2d', label: '2D 平面变换' },
                { id: '3d', label: '3D 空间变换' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setMode(opt.id);
                }}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  mode === opt.id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--text-muted)]">
                目标矩阵 A ({mode === '2d' ? '2×2' : '3×3'})
              </span>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setT(1);
                  if (mode === '2d') {
                    setMatrix2(cloneMatrix2(IDENTITY_2));
                    setDraft2(matrixToDraft(IDENTITY_2));
                  } else {
                    setMatrix3(cloneMatrix3(IDENTITY_3));
                    setDraft3(matrixToDraft(IDENTITY_3));
                  }
                }}
                className="text-[11px] font-medium text-[var(--accent-text)] hover:underline"
              >
                设为单位阵 I
              </button>
            </div>
            <div
              className={`grid gap-1.5 ${mode === '2d' ? 'grid-cols-2' : 'grid-cols-3'}`}
            >
              {(mode === '2d' ? draft2 : draft3).map((row, r) =>
                row.map((val, c) => (
                  <input
                    key={`${mode}-${r}-${c}`}
                    type="text"
                    inputMode="decimal"
                    aria-label={`矩阵第 ${r + 1} 行第 ${c + 1} 列`}
                    value={val}
                    onChange={(e) => handleCellChange(r, c, e.target.value)}
                    onBlur={() => handleCellBlur(r, c)}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-center font-mono text-xs text-[var(--text-primary)] tabular-nums focus:border-[var(--accent)] focus:outline-none"
                  />
                )),
              )}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">经典变换预设</div>
            <div className="flex flex-wrap gap-1.5">
              {mode === '2d'
                ? TRANSFORM_PRESETS_2D.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.description}
                      onClick={() => {
                        setPlaying(false);
                        setMatrix2(cloneMatrix2(preset.matrix));
                        setDraft2(matrixToDraft(preset.matrix));
                        setT(1);
                      }}
                      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]"
                    >
                      {preset.name}
                    </button>
                  ))
                : TRANSFORM_PRESETS_3D.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.description}
                      onClick={() => {
                        setPlaying(false);
                        setMatrix3(cloneMatrix3(preset.matrix));
                        setDraft3(matrixToDraft(preset.matrix));
                        setT(1);
                      }}
                      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]"
                    >
                      {preset.name}
                    </button>
                  ))}
            </div>
          </div>

          <SliderControl
            id="lt-t"
            label="线性插值进度"
            symbol="t"
            value={t}
            min={0}
            max={1}
            step={0.01}
            valueLabel={t.toFixed(2)}
            accentColor="#2563eb"
            minLabel="0 (I)"
            maxLabel="1 (A)"
            onChange={(v) => {
              setPlaying(false);
              setT(v);
            }}
          />

          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleTogglePlay}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? '暂停动画' : '播放 (0 → 1)'}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重置
            </button>
          </div>

          <div
            className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${
              targetClassification.orientation === 'reversed'
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                : targetClassification.orientation === 'collapsed'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            <div className="font-semibold">
              {targetClassification.orientation === 'reversed'
                ? '定向反转警告'
                : targetClassification.orientation === 'collapsed'
                  ? '空间降维警告'
                  : '可逆保定向'}
            </div>
            <div className="mt-0.5 text-[11px]">
              {targetClassification.label}
              {((mode === '2d' &&
                Math.abs(matrix2[0][0] - Math.SQRT1_2) < 1e-2 &&
                Math.abs(matrix2[0][1] + Math.SQRT1_2) < 1e-2 &&
                Math.abs(matrix2[1][0] - Math.SQRT1_2) < 1e-2 &&
                Math.abs(matrix2[1][1] - Math.SQRT1_2) < 1e-2) ||
                (mode === '3d' &&
                  Math.abs(matrix3[0][0] - Math.SQRT1_2) < 1e-2 &&
                  Math.abs(matrix3[0][1] + Math.SQRT1_2) < 1e-2 &&
                  Math.abs(matrix3[1][0] - Math.SQRT1_2) < 1e-2 &&
                  Math.abs(matrix3[1][1] - Math.SQRT1_2) < 1e-2 &&
                  Math.abs(matrix3[2][2] - 1) < 1e-2)) && (
                <span className="ml-1.5 inline-flex items-center">
                  （旋转角 <MathFormula latex="45^\circ = \frac{\pi}{4}" className="text-[11px]" />）
                </span>
              )}
            </div>
          </div>
        </>
      }
      formulas={
        <>
          <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
            <MathFormula latex={`A = ${activeMatrixLatex}`} displayMode />
          </div>
          <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
            <MathFormula
              latex={`M(${t.toFixed(2)}) = (1-t)I + tA = ${currentMatrixLatex}`}
              displayMode
            />
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula latex={`\\det(A) = ${targetDet.toFixed(3)}`} />
            </div>
            <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula latex={`\\det(M(t)) = ${currentDet.toFixed(3)}`} />
            </div>
            <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula
                latex={`${mode === '2d' ? 'S' : 'V'}' = |\\det(A)| = ${Math.abs(targetDet).toFixed(3)}\\times`}
              />
            </div>
            <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula latex={`\\operatorname{rank}(A) = ${targetRank}`} />
            </div>
          </div>
        </>
      }
      intuition={
        <>
          <p>
            矩阵 <MathFormula latex="A" /> 的各列正是变换后的基向量{' '}
            <MathFormula latex={mode === '2d' ? "\\hat{\\imath}',\\hat{\\jmath}'" : "\\hat{\\imath}',\\hat{\\jmath}',\\hat{k}'"} />{' '}
            的坐标。保持网格线平行且等距，整个空间随基向量一同被线性拉伸、旋转或错切。
          </p>
          <p>
            行列式 <MathFormula latex="|\det(A)|" /> 刻画单位{mode === '2d' ? '正方形面积' : '立方体体积'}的缩放倍率；当{' '}
            <MathFormula latex="\det(A) < 0" /> 时空间发生镜像翻转，当{' '}
            <MathFormula latex="\det(A) = 0" /> 时空间被压扁到更低维度的子空间中。
          </p>
        </>
      }
    />
  );
}
