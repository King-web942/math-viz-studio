import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RotateCcw, Trash2 } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { NumericMathInput } from '../components/NumericMathInput';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D, type Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import { MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import { Scene3D, type Scene3DContext } from '../engines/scene3d/Scene3D';
import { disposeObject3D } from '../engines/scene3d/dispose';
import { create3DPillLabelSprite } from '../engines/scene3d/labelSprite';
import {
  addDashedLine3D,
  addMathPoint3D,
  addRightAngleMarker3D,
  addSafeArrow3D,
  addTubePolyline3D,
  buildMathZUpAxes,
  formatCleanFixed,
  normalizeZero,
  threeToMath,
  vec3ToThree,
  type Vec3Math,
} from '../engines/scene3d/mathZUp';
import {
  DEFAULT_REGRESSION_POINTS,
  LEAST_SQUARES_PRESETS,
  REGRESSION_PRESETS,
  formatErrorScalar,
  solveLinearRegression2D,
  solveLinearSystemAndLeastSquares,
  type LeastSquaresAnalysis,
  type LsMatrixShape,
  type ScatterPoint2D,
} from '../math/leastSquaresSubspaces';

type MainTab = '3d' | 'regression';
type SpaceView = 'domain' | 'codomain';

const DEFAULT_CAM: [number, number, number] = [6.9, 4.9, 6.8];
const DEFAULT_2D_VP: Viewport2D = { centerX: 0, centerY: 0.8, scaleX: 62, scaleY: 62 };

function cloneMat(m: ReadonlyArray<ReadonlyArray<number>>, cols: number): number[][] {
  return [0, 1, 2].map((r) =>
    Array.from({ length: cols }, (_, c) => {
      const v = m[r]?.[c] ?? 0;
      return Number.isFinite(v) ? normalizeZero(v) : 0;
    }),
  );
}

function toVec3Math(v: readonly number[]): Vec3Math {
  return { x: v[0] ?? 0, y: v[1] ?? 0, z: v[2] ?? 0 };
}

function vecLen(v: Vec3Math): number {
  return Math.hypot(v.x, v.y, v.z);
}

function addVec(a: Vec3Math, b: Vec3Math): Vec3Math {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scaleVec(a: Vec3Math, s: number): Vec3Math {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function normalizeVec(v: Vec3Math): Vec3Math {
  const l = vecLen(v);
  if (l < 1e-9) return { x: 1, y: 0, z: 0 };
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

function orthonormalBasisFromTwo(uRaw: Vec3Math, vRaw: Vec3Math): { u: THREE.Vector3; v: THREE.Vector3; n: THREE.Vector3 } {
  const u = vec3ToThree(uRaw).normalize();
  const vT = vec3ToThree(vRaw);
  const vOrtho = vT.clone().addScaledVector(u, -vT.dot(u));
  const v =
    vOrtho.lengthSq() > 1e-8
      ? vOrtho.normalize()
      : new THREE.Vector3()
          .crossVectors(u, Math.abs(u.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0))
          .normalize();
  const n = new THREE.Vector3().crossVectors(u, v).normalize();
  return { u, v, n };
}

function addCompactLabelWithLeader(
  group: THREE.Group,
  anchorMath: Vec3Math,
  offsetMath: Vec3Math,
  text: string,
  colorHex: string,
  isDark: boolean,
  showLeader = true,
): void {
  const lPos = addVec(anchorMath, offsetMath);
  if (showLeader) {
    addDashedLine3D(
      group,
      anchorMath,
      lPos,
      Number.parseInt(colorHex.slice(1), 16),
      0.06,
      0.04,
      0.78,
      24,
      false,
    );
  }
  const sprite = create3DPillLabelSprite(text, {
    compact: true,
    worldHeight: 0.24,
    textColor: isDark ? '#f8fafc' : colorHex,
    bgColor: isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)',
    borderColor: colorHex,
    renderOrder: 999,
  });
  sprite.position.copy(vec3ToThree(lPos));
  group.add(sprite);
}

function buildDomainScene(
  analysis: LeastSquaresAnalysis,
  freeCoeffs: [number, number, number],
  isDark: boolean,
): THREE.Group {
  const group = new THREE.Group();
  const is3x2 = analysis.cols === 2;

  group.add(
    buildMathZUpAxes(isDark, {
      length: 2.95,
      labelOffset: 0.3,
      showNegative: true,
      labels: ['x₁', 'x₂', 'x₃'],
      worldHeight: 0.32,
    }),
  );

  // For 3x2 matrix, visually embed domain R^2 as the translucent z = 0 plane
  if (is3x2) {
    const planeGeo = new THREE.PlaneGeometry(5.0, 5.0);
    const basisMat = new THREE.Matrix4().makeBasis(
      vec3ToThree({ x: 1, y: 0, z: 0 }),
      vec3ToThree({ x: 0, y: 1, z: 0 }),
      vec3ToThree({ x: 0, y: 0, z: 1 }),
    );
    planeGeo.applyMatrix4(basisMat);
    const planeMat = new THREE.MeshBasicMaterial({
      color: isDark ? 0x1e293b : 0xcbd5e1,
      transparent: true,
      opacity: isDark ? 0.28 : 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const planeMesh = new THREE.Mesh(planeGeo, planeMat);
    planeMesh.renderOrder = 1;
    group.add(planeMesh);
  }

  const origin: Vec3Math = { x: 0, y: 0, z: 0 };
  const nullBasis3 = analysis.subspaces.nullBasis.map((v) => toVec3Math(v));
  const nullDim = nullBasis3.length;

  // Draw Null(A) passing through origin (dashed/translucent reference)
  if (nullDim === 1) {
    const d = normalizeVec(nullBasis3[0]);
    addDashedLine3D(group, scaleVec(d, -3.1), scaleVec(d, 3.1), isDark ? 0x94a3b8 : 0x64748b, 0.14, 0.1, 0.72, 10);
    addCompactLabelWithLeader(group, scaleVec(d, 2.0), { x: 0.25, y: 0.25, z: 0.38 }, 'Null(A)', isDark ? '#cbd5e1' : '#475569', isDark, true);
  } else if (nullDim === 2) {
    const { u, v, n } = orthonormalBasisFromTwo(nullBasis3[0], nullBasis3[1]);
    const basisMat = new THREE.Matrix4().makeBasis(u, v, n);
    const geo = new THREE.PlaneGeometry(4.4, 4.4);
    geo.applyMatrix4(basisMat);
    const mat = new THREE.MeshBasicMaterial({
      color: isDark ? 0x64748b : 0x94a3b8,
      transparent: true,
      opacity: isDark ? 0.16 : 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 2;
    group.add(mesh);
    addCompactLabelWithLeader(group, { x: 1.4, y: -1.1, z: 0.3 }, { x: 0.2, y: 0.2, z: 0.35 }, 'Null(A)', isDark ? '#cbd5e1' : '#475569', isDark, false);
  }

  // Draw particular solution x_p (or minimum-norm LS x_hat) & affine shifted solution set
  const anchorRaw = analysis.hasSolution && analysis.xParticular ? analysis.xParticular : analysis.xHat;
  const anchor = toVec3Math(anchorRaw);

  if (analysis.hasSolution) {
    addSafeArrow3D(group, origin, anchor, vecLen(anchor), 0xf59e0b, { renderOrder: 16 });
    addMathPoint3D(group, anchor, 0xf59e0b, 0.085, 19);
    const anchorOffset: Vec3Math =
      vecLen(anchor) < 0.3 ? { x: 0.45, y: 0.45, z: 0.55 } : { x: 0.25, y: -0.25, z: 0.42 };
    addCompactLabelWithLeader(
      group,
      anchor,
      anchorOffset,
      analysis.solutionStatus === 'unique' ? '唯一解 x' : '特解 xₚ',
      isDark ? '#fbbf24' : '#d97706',
      isDark,
      true,
    );

    // Affine shifted solution set: x_p + Null(A)
    if (nullDim === 1) {
      const d = normalizeVec(nullBasis3[0]);
      addTubePolyline3D(
        group,
        [addVec(anchor, scaleVec(d, -2.8)), addVec(anchor, scaleVec(d, 2.8))],
        isDark ? 0x22d3ee : 0x0891b2,
        0.032,
        15,
        0.95,
        false,
      );
      addCompactLabelWithLeader(
        group,
        addVec(anchor, scaleVec(d, 1.5)),
        { x: -0.35, y: 0.35, z: 0.45 },
        'xₚ + Null(A)',
        isDark ? '#22d3ee' : '#0891b2',
        isDark,
        true,
      );
    } else if (nullDim === 2) {
      const { u, v, n } = orthonormalBasisFromTwo(nullBasis3[0], nullBasis3[1]);
      const basisMat = new THREE.Matrix4().makeBasis(u, v, n);
      const geo = new THREE.PlaneGeometry(4.4, 4.4);
      geo.applyMatrix4(basisMat);
      geo.translate(vec3ToThree(anchor).x, vec3ToThree(anchor).y, vec3ToThree(anchor).z);
      const mat = new THREE.MeshBasicMaterial({
        color: isDark ? 0x06b6d4 : 0x0891b2,
        transparent: true,
        opacity: isDark ? 0.22 : 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 3;
      group.add(mesh);
    }

    // Combined affine solution vector x = x_p + sum(k_j * eta_j)
    if (nullDim >= 1) {
      let xComb = { ...anchor };
      for (let i = 0; i < nullDim; i++) {
        xComb = addVec(xComb, scaleVec(nullBasis3[i], freeCoeffs[i] ?? 0));
      }
      addDashedLine3D(group, anchor, xComb, isDark ? 0x34d399 : 0x059669, 0.08, 0.05, 0.9, 17, false);
      addMathPoint3D(group, xComb, 0x10b981, 0.095, 21);
      addCompactLabelWithLeader(
        group,
        xComb,
        { x: 0.35, y: 0.35, z: 0.45 },
        '组合解 x',
        isDark ? '#34d399' : '#059669',
        isDark,
        true,
      );
    }
  } else {
    // Unsolvable case viewed in domain space: show minimum-norm LS vector x_hat
    addSafeArrow3D(group, origin, anchor, vecLen(anchor), 0x10b981, { renderOrder: 16 });
    addMathPoint3D(group, anchor, 0x10b981, 0.09, 20);
    addCompactLabelWithLeader(
      group,
      anchor,
      { x: 0.35, y: 0.25, z: 0.48 },
      '最小二乘解 x̂',
      isDark ? '#34d399' : '#059669',
      isDark,
      true,
    );
  }

  return group;
}

function buildCodomainScene(
  analysis: LeastSquaresAnalysis,
  isDark: boolean,
): { group: THREE.Group; handleMesh: THREE.Mesh; hitMesh: THREE.Mesh } {
  const group = new THREE.Group();

  group.add(
    buildMathZUpAxes(isDark, {
      length: 3.15,
      labelOffset: 0.3,
      showNegative: true,
      labels: ['b₁', 'b₂', 'b₃'],
      worldHeight: 0.32,
    }),
  );

  const origin: Vec3Math = { x: 0, y: 0, z: 0 };
  const colBasis = analysis.subspaces.colBasis.map((v) => toVec3Math(v));
  const leftNullBasis = analysis.subspaces.leftNullBasis.map((v) => toVec3Math(v));

  // Column space Col(A)
  if (analysis.rank === 2 && colBasis.length === 2) {
    const { u, v, n } = orthonormalBasisFromTwo(colBasis[0], colBasis[1]);
    const basisMat = new THREE.Matrix4().makeBasis(u, v, n);
    const size = 5.4;
    const planeGeo = new THREE.PlaneGeometry(size, size);
    planeGeo.applyMatrix4(basisMat);
    const planeMat = new THREE.MeshBasicMaterial({
      color: isDark ? 0x38bdf8 : 0x0284c7,
      transparent: true,
      opacity: isDark ? 0.22 : 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const planeMesh = new THREE.Mesh(planeGeo, planeMat);
    planeMesh.renderOrder = 2;
    group.add(planeMesh);

    const half = size * 0.5;
    const corners = [
      new THREE.Vector3(-half, -half, 0).applyMatrix4(basisMat),
      new THREE.Vector3(half, -half, 0).applyMatrix4(basisMat),
      new THREE.Vector3(half, half, 0).applyMatrix4(basisMat),
      new THREE.Vector3(-half, half, 0).applyMatrix4(basisMat),
    ];
    const borderGeo = new THREE.BufferGeometry().setFromPoints(corners);
    const borderMat = new THREE.LineBasicMaterial({
      color: isDark ? 0x38bdf8 : 0x0284c7,
      transparent: true,
      opacity: 0.6,
    });
    group.add(new THREE.LineLoop(borderGeo, borderMat));

    addCompactLabelWithLeader(
      group,
      threeToMath(u.clone().multiplyScalar(1.9).addScaledVector(v, 1.6)),
      { x: 0.05, y: 0.05, z: 0.3 },
      'Col(A)',
      isDark ? '#38bdf8' : '#0284c7',
      isDark,
      false,
    );
  } else if (analysis.rank === 1 && colBasis.length === 1) {
    const d = normalizeVec(colBasis[0]);
    addTubePolyline3D(
      group,
      [scaleVec(d, -3.2), scaleVec(d, 3.2)],
      isDark ? 0x38bdf8 : 0x0284c7,
      0.032,
      8,
      0.9,
      false,
    );
    addCompactLabelWithLeader(
      group,
      scaleVec(d, 2.2),
      { x: 0.25, y: 0.25, z: 0.42 },
      'Col(A)',
      isDark ? '#38bdf8' : '#0284c7',
      isDark,
      true,
    );
  } else if (analysis.rank === 3) {
    const boxGeo = new THREE.BoxGeometry(3.8, 3.8, 3.8);
    const edges = new THREE.EdgesGeometry(boxGeo);
    boxGeo.dispose();
    const edgeMat = new THREE.LineBasicMaterial({
      color: isDark ? 0x38bdf8 : 0x0284c7,
      transparent: true,
      opacity: 0.26,
    });
    group.add(new THREE.LineSegments(edges, edgeMat));
    addCompactLabelWithLeader(
      group,
      { x: 1.8, y: 1.8, z: 1.8 },
      { x: 0.15, y: 0.15, z: 0.2 },
      'Col(A) = ℝ³',
      isDark ? '#38bdf8' : '#0284c7',
      isDark,
      false,
    );
  } else {
    addMathPoint3D(group, origin, 0x38bdf8, 0.08, 12);
  }

  // Subtle Null(A^T) orthogonal direction line
  if (leftNullBasis.length === 1) {
    const ln = normalizeVec(leftNullBasis[0]);
    addDashedLine3D(group, scaleVec(ln, -2.5), scaleVec(ln, 2.5), isDark ? 0xfb7185 : 0xe11d48, 0.1, 0.08, 0.42, 6);
  }

  const bVec = toVec3Math(analysis.b);
  const bHatVec = toVec3Math(analysis.bHat);
  const eVec = toVec3Math(analysis.residual);
  const eLen = vecLen(eVec);
  const bHatLen = vecLen(bHatVec);

  // Target vector b
  addSafeArrow3D(group, origin, bVec, vecLen(bVec), 0xf59e0b, { renderOrder: 16 });

  // Projection b̂ on Col(A)
  if (bHatLen > 1e-4) {
    addSafeArrow3D(group, origin, bHatVec, bHatLen, 0x10b981, { renderOrder: 17 });
    addMathPoint3D(group, bHatVec, 0x10b981, 0.075, 20);
    addCompactLabelWithLeader(
      group,
      bHatVec,
      { x: 0.35, y: -0.42, z: -0.35 },
      'b̂ = Ax̂',
      isDark ? '#34d399' : '#059669',
      isDark,
      true,
    );
  }

  // Residual vector e = b - b̂
  if (eLen > 1e-3) {
    addTubePolyline3D(group, [bHatVec, bVec], isDark ? 0xfb7185 : 0xe11d48, 0.028, 18, 0.95, false);
    const eMid = addVec(bHatVec, scaleVec(eVec, 0.5));
    addCompactLabelWithLeader(
      group,
      eMid,
      { x: -0.58, y: 0.42, z: 0.25 },
      'e ∈ Null(Aᵀ)',
      isDark ? '#fb7185' : '#e11d48',
      isDark,
      true,
    );

    if (bHatLen > 1e-3) {
      addRightAngleMarker3D(
        group,
        bHatVec,
        scaleVec(bHatVec, -1),
        eVec,
        0.26,
        isDark ? 0xfb7185 : 0xe11d48,
        false,
        0.2,
      );
    }
  }

  // Visible draggable glowing handle sphere at b tip + larger invisible raycast target
  const handleMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.115, 20, 20),
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.45,
      roughness: 0.25,
    }),
  );
  handleMesh.position.copy(vec3ToThree(bVec));
  handleMesh.renderOrder = 25;
  group.add(handleMesh);

  const hitMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 12, 12),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitMesh.position.copy(vec3ToThree(bVec));
  group.add(hitMesh);

  addCompactLabelWithLeader(
    group,
    bVec,
    { x: 0.36, y: 0.32, z: 0.42 },
    'b (可拖)',
    isDark ? '#fbbf24' : '#d97706',
    isDark,
    true,
  );

  return { group, handleMesh, hitMesh };
}

export default function LeastSquaresSubspacesLab() {
  const { isDark } = useTheme();
  const [mainTab, setMainTab] = useState<MainTab>('3d');
  const [spaceView, setSpaceView] = useState<SpaceView>('codomain');
  const [shape, setShape] = useState<LsMatrixShape>('3x2');
  const [matrix, setMatrix] = useState<number[][]>(() =>
    cloneMat(LEAST_SQUARES_PRESETS[2].matrix, 2),
  );
  const [b, setB] = useState<[number, number, number]>([...LEAST_SQUARES_PRESETS[2].b]);
  const [freeCoeffs, setFreeCoeffs] = useState<[number, number, number]>([1.0, 0.5, 0.5]);
  const [points, setPoints] = useState<ScatterPoint2D[]>(() =>
    DEFAULT_REGRESSION_POINTS.map((p) => ({ ...p })),
  );
  const [draggingB, setDraggingB] = useState(false);

  const nextPointIdRef = useRef<number>(20);
  const downScreenRef = useRef<{ x: number; y: number } | null>(null);
  const viewport2DRef = useRef<Viewport2D>(DEFAULT_2D_VP);

  const sceneCtxRef = useRef<Scene3DContext | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const hitMeshRef = useRef<THREE.Mesh | null>(null);
  const handleMeshRef = useRef<THREE.Mesh | null>(null);
  const spaceViewRef = useRef<SpaceView>(spaceView);
  spaceViewRef.current = spaceView;
  const bRef = useRef<[number, number, number]>(b);
  bRef.current = b;

  const analysis = useMemo(() => solveLinearSystemAndLeastSquares(matrix, b), [matrix, b]);
  const regression = useMemo(() => solveLinearRegression2D(points), [points]);

  // If system becomes unsolvable while editing, automatically show codomain projection
  useEffect(() => {
    if (analysis.solutionStatus === 'none' && spaceView === 'domain') {
      setSpaceView('codomain');
    }
  }, [analysis.solutionStatus, spaceView]);

  // Scene bookmark bridge
  useSceneBridge('least-squares-subspaces-3d', {
    captureState: () => ({ mainTab, spaceView, shape, matrix, b, freeCoeffs, points }),
    restoreState: (s) => {
      if (s.mainTab === '3d' || s.mainTab === 'regression') setMainTab(s.mainTab);
      if (s.spaceView === 'domain' || s.spaceView === 'codomain') setSpaceView(s.spaceView);
      const nextShape: LsMatrixShape = s.shape === '3x3' ? '3x3' : '3x2';
      setShape(nextShape);
      if (Array.isArray(s.matrix)) setMatrix(cloneMat(s.matrix as number[][], nextShape === '3x2' ? 2 : 3));
      if (Array.isArray(s.b) && s.b.length === 3) {
        setB([Number(s.b[0]) || 0, Number(s.b[1]) || 0, Number(s.b[2]) || 0]);
      }
      if (Array.isArray(s.freeCoeffs) && s.freeCoeffs.length === 3) {
        setFreeCoeffs([Number(s.freeCoeffs[0]) || 0, Number(s.freeCoeffs[1]) || 0, Number(s.freeCoeffs[2]) || 0]);
      }
      if (Array.isArray(s.points)) {
        const cleanPts = (s.points as ScatterPoint2D[])
          .filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))
          .map((p, i) => ({ id: typeof p.id === 'number' ? p.id : i + 1, x: p.x, y: p.y }));
        if (cleanPts.length > 0) setPoints(cleanPts);
      }
    },
  });

  // Mount Scene3D + raycast drag handler strictly restricted to codomain view
  const handleMountScene = useCallback((ctx: Scene3DContext) => {
    sceneCtxRef.current = ctx;
    const dom = ctx.renderer.domElement;
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const dragPlane = new THREE.Plane();
    const camDir = new THREE.Vector3();
    const hitPoint = new THREE.Vector3();
    let isDraggingHandle = false;

    const endDrag = () => {
      if (!isDraggingHandle) return;
      isDraggingHandle = false;
      ctx.controls.enabled = true;
      dom.style.cursor = '';
      setDraggingB(false);
    };

    const setNdcFromEvent = (e: PointerEvent) => {
      const rect = dom.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || spaceViewRef.current !== 'codomain' || !hitMeshRef.current) return;
      setNdcFromEvent(e);
      raycaster.setFromCamera(pointerNdc, ctx.camera);
      const hits = raycaster.intersectObject(hitMeshRef.current, false);
      if (hits.length > 0) {
        e.stopPropagation();
        e.preventDefault();
        isDraggingHandle = true;
        ctx.controls.enabled = false;
        dom.style.cursor = 'grabbing';
        setDraggingB(true);
        ctx.camera.getWorldDirection(camDir);
        const curThree = vec3ToThree(toVec3Math(bRef.current));
        dragPlane.setFromNormalAndCoplanarPoint(camDir, curThree);
        dom.setPointerCapture?.(e.pointerId);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      setNdcFromEvent(e);
      raycaster.setFromCamera(pointerNdc, ctx.camera);

      if (isDraggingHandle) {
        if (raycaster.ray.intersectPlane(dragPlane, hitPoint)) {
          const m = threeToMath(hitPoint);
          const clamp = (v: number) => normalizeZero(Math.max(-4, Math.min(4, Math.round(v * 20) / 20)));
          setB([clamp(m.x), clamp(m.y), clamp(m.z)]);
        }
        return;
      }

      if (spaceViewRef.current === 'codomain' && hitMeshRef.current) {
        const hits = raycaster.intersectObject(hitMeshRef.current, false);
        dom.style.cursor = hits.length > 0 ? 'grab' : '';
      } else {
        dom.style.cursor = '';
      }
    };

    const onWindowBlur = () => endDrag();

    dom.addEventListener('pointerdown', onPointerDown, true);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', endDrag);
    dom.addEventListener('pointercancel', endDrag);
    window.addEventListener('blur', onWindowBlur);

    return () => {
      endDrag();
      dom.removeEventListener('pointerdown', onPointerDown, true);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', endDrag);
      dom.removeEventListener('pointercancel', endDrag);
      window.removeEventListener('blur', onWindowBlur);
      sceneCtxRef.current = null;
      groupRef.current = null;
      hitMeshRef.current = null;
      handleMeshRef.current = null;
    };
  }, []);

  // Rebuild 3D content cleanly whenever state changes
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;

    if (groupRef.current) {
      ctx.userRoot.remove(groupRef.current);
      disposeObject3D(groupRef.current);
      groupRef.current = null;
      hitMeshRef.current = null;
      handleMeshRef.current = null;
    }

    if (spaceView === 'domain') {
      ctx.controls.enabled = true;
      const g = buildDomainScene(analysis, freeCoeffs, isDark);
      groupRef.current = g;
      ctx.userRoot.add(g);
    } else {
      const built = buildCodomainScene(analysis, isDark);
      groupRef.current = built.group;
      hitMeshRef.current = built.hitMesh;
      handleMeshRef.current = built.handleMesh;
      ctx.userRoot.add(built.group);
    }
  }, [analysis, freeCoeffs, spaceView, isDark, mainTab]);

  // 2D regression draw
  const drawRegression2D = useCallback(
    (
      _ctx: CanvasRenderingContext2D,
      viewport: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
    ) => {
      viewport2DRef.current = viewport;
      if (showGrid) {
        helpers.drawGrid({ showMinor: true });
      }
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });
      const bounds = getWorldBounds(viewport, width, height);

      if (regression.valid) {
        const yLeft = regression.c0 + regression.c1 * bounds.xMin;
        const yRight = regression.c0 + regression.c1 * bounds.xMax;
        helpers.drawSegment(bounds.xMin, yLeft, bounds.xMax, yRight, helpers.theme.primary, 2.6);

        // Draw vertical residual segments e_i
        points.forEach((p, idx) => {
          const yHat = regression.yHat[idx];
          if (yHat === undefined) return;
          helpers.drawSegment(p.x, p.y, p.x, yHat, helpers.theme.accentRose, 1.8, [5, 4]);
          helpers.drawPoint(p.x, yHat, helpers.theme.accentEmerald, 3.2);
        });
      }

      // Draw scatter dots with coordinate tag
      points.forEach((p, idx) => {
        helpers.drawPoint(p.x, p.y, helpers.theme.accentAmber, 6.2, helpers.theme.background, 2);
        helpers.drawLabel(`P${idx + 1}`, p.x, p.y, isDark ? '#fde68a' : '#b45309', {
          offsetX: 9,
          offsetY: -9,
          font: MATH_CANVAS_FONT(11, 'bold'),
          bg: true,
        });
      });
    },
    [points, regression, isDark],
  );

  // Click (< 5px displacement) to add point or remove existing nearby point
  const handleRegPointerDown = useCallback((info: Canvas2DPointerContext) => {
    downScreenRef.current = { x: info.screen.x, y: info.screen.y };
    return false;
  }, []);

  const handleRegPointerUp = useCallback(() => {
    downScreenRef.current = null;
  }, []);

  const handleRegClickAddRemove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.currentTarget;
      const down = downScreenRef.current;
      const rect = target.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      if (down && Math.hypot(sx - down.x, sy - down.y) > 5) return;

      const vp = viewport2DRef.current;
      const w = rect.width;
      const h = rect.height;

      // Hit-test existing points within 13px to delete
      let removeIdx = -1;
      let minDist = 13;
      points.forEach((p, idx) => {
        const px = w / 2 + (p.x - vp.centerX) * vp.scaleX;
        const py = h / 2 - (p.y - vp.centerY) * vp.scaleY;
        const d = Math.hypot(sx - px, sy - py);
        if (d < minDist) {
          minDist = d;
          removeIdx = idx;
        }
      });

      if (removeIdx >= 0) {
        setPoints((prev) => prev.filter((_, i) => i !== removeIdx));
        return;
      }

      const wx = vp.centerX + (sx - w / 2) / vp.scaleX;
      const wy = vp.centerY - (sy - h / 2) / vp.scaleY;
      const round2 = (v: number) => normalizeZero(Math.round(v * 10) / 10);
      nextPointIdRef.current += 1;
      setPoints((prev) => [...prev, { id: nextPointIdRef.current, x: round2(wx), y: round2(wy) }]);
    },
    [points],
  );

  const applyPreset = (id: string) => {
    const p = LEAST_SQUARES_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setShape(p.shape);
    setMatrix(cloneMat(p.matrix, p.shape === '3x2' ? 2 : 3));
    setB([...p.b]);
    setFreeCoeffs([1.0, 0.5, 0.5]);
    if (p.id === 'unique_3x3' || p.id === 'infinite_3x3') {
      setSpaceView('domain');
    } else {
      setSpaceView('codomain');
    }
  };

  const handleShapeToggle = (nextShape: LsMatrixShape) => {
    if (nextShape === shape) return;
    setShape(nextShape);
    if (nextShape === '3x2') {
      setMatrix((prev) => prev.map((row) => [row[0] ?? 0, row[1] ?? 0]));
    } else {
      setMatrix((prev) => prev.map((row, r) => [row[0] ?? 0, row[1] ?? 0, r === 2 ? 1 : 0]));
    }
  };

  const handleCellCommit = (r: number, c: number, val: number) => {
    setMatrix((prev) => {
      const cols = shape === '3x2' ? 2 : 3;
      const next = cloneMat(prev, cols);
      next[r][c] = normalizeZero(val);
      return next;
    });
  };

  const statusBadge =
    analysis.solutionStatus === 'unique'
      ? { text: '唯一精确解', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30' }
      : analysis.solutionStatus === 'infinite'
        ? { text: '无穷多解（仿射解集）', cls: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-500/30' }
        : { text: '无精确解（最小二乘投影）', cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30' };

  return (
    <LabLayout
      canvas={
        <div className="flex h-full min-h-[440px] flex-col">
          {/* Top Sub-Tab Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            <div className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
              <button
                type="button"
                onClick={() => setMainTab('3d')}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  mainTab === '3d'
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                3D 方程组与最小二乘投影
              </button>
              <button
                type="button"
                onClick={() => setMainTab('regression')}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  mainTab === 'regression'
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                2D 散点线性回归等价视图
              </button>
            </div>

            {mainTab === '3d' && (
              <div className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSpaceView('domain')}
                  disabled={analysis.solutionStatus === 'none'}
                  title={analysis.solutionStatus === 'none' ? '无精确解时请查看值域列空间投影' : '切换到定义域 x 空间'}
                  className={`rounded-lg px-2 py-1 font-medium transition ${
                    spaceView === 'domain'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45'
                  }`}
                >
                  定义域 x 空间
                </button>
                <button
                  type="button"
                  onClick={() => setSpaceView('codomain')}
                  className={`rounded-lg px-2 py-1 font-medium transition ${
                    spaceView === 'codomain'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  值域 b 空间（列空间）
                </button>
              </div>
            )}
          </div>

          {/* Canvas Body */}
          {mainTab === '3d' ? (
            <div className="relative min-h-[380px] flex-1">
              <Scene3D
                isDark={isDark}
                showAxes={false}
                showGrid={false}
                initialCameraPosition={DEFAULT_CAM}
                initialTarget={[0, 0.25, 0]}
                onMountScene={handleMountScene}
              />
              <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-col gap-1.5">
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] shadow-sm backdrop-blur-sm">
                  {spaceView === 'domain'
                    ? shape === '3x2'
                      ? '当前视图：定义域 x 空间（x ∈ ℝ² 嵌入 z = 0 平面）'
                      : '当前视图：定义域 x 空间（x ∈ ℝ³）'
                    : '当前视图：值域 b 空间（列空间 Col(A) ⊂ ℝ³）· 可直接拖拽 b 尖端'}
                </div>
                {draggingB && (
                  <div className="w-fit rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    正在拖拽 b = ({formatCleanFixed(b[0], 2)}, {formatCleanFixed(b[1], 2)}, {formatCleanFixed(b[2], 2)})
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="relative min-h-[380px] flex-1" onClick={handleRegClickAddRemove}>
              <Canvas2D
                initialViewport={DEFAULT_2D_VP}
                isDark={isDark}
                onDraw={drawRegression2D}
                onCustomPointerDown={handleRegPointerDown}
                onCustomPointerUp={handleRegPointerUp}
                canvasCursor="crosshair"
              />
              <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 px-2.5 py-1 text-[11px] text-[var(--text-secondary)] shadow-sm backdrop-blur-sm">
                单击空白处添加散点 · 单击已有散点删除 · 拖拽平移 / 滚轮缩放
              </div>
            </div>
          )}
        </div>
      }
      controls={
        mainTab === '3d' ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadge.cls}`}>
                {statusBadge.text}
              </span>
              <div className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-[11px]">
                {(['3x2', '3x3'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => handleShapeToggle(s)}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      shape === s
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {s.replace('x', '×')}
                  </button>
                ))}
              </div>
            </div>

            {analysis.warning && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/12 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                {analysis.warning}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">经典预设</div>
              <div className="grid grid-cols-2 gap-1.5">
                {LEAST_SQUARES_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    title={p.description}
                    onClick={() => applyPreset(p.id)}
                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-left text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]"
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">
                系数矩阵 A（{shape === '3x2' ? '3×2' : '3×3'}）
              </div>
              <div className={`grid gap-1.5 ${shape === '3x2' ? 'grid-cols-2' : 'grid-cols-3'}`}>
                {analysis.matrix.map((row, r) =>
                  row.map((val, c) => (
                    <NumericMathInput
                      key={`ls-${shape}-${r}-${c}`}
                      value={val}
                      compact
                      maxDecimals={3}
                      ariaLabel={`矩阵第 ${r + 1} 行第 ${c + 1} 列`}
                      onCommit={(nextVal) => handleCellCommit(r, c, nextVal)}
                      inputClassName="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-center font-mono text-xs text-[var(--text-primary)] tabular-nums focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
                    />
                  )),
                )}
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 p-3">
              <div className="text-[11px] font-semibold text-[var(--text-primary)]">
                目标向量 b（与值域 3D 手柄双向同步）
              </div>
              {([0, 1, 2] as const).map((i) => (
                <SliderControl
                  key={`ls-b-${i}`}
                  id={`ls-b-${i}`}
                  label={
                    <span>
                      分量 b<sub>{i + 1}</sub>
                    </span>
                  }
                  value={b[i]}
                  min={-4}
                  max={4}
                  step={0.1}
                  valueLabel={formatCleanFixed(b[i], 2)}
                  accentColor="#f59e0b"
                  onChange={(v) =>
                    setB((prev) => {
                      const next: [number, number, number] = [...prev];
                      next[i] = normalizeZero(v);
                      return next;
                    })
                  }
                />
              ))}
            </div>

            {spaceView === 'domain' && analysis.hasSolution && analysis.nullity > 0 && (
              <div className="space-y-2.5 rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3">
                <div className="text-[11px] font-semibold text-[var(--text-primary)]">
                  自由变量系数（在仿射解集内滑动）
                </div>
                {analysis.subspaces.nullBasis.map((_, idx) => (
                  <SliderControl
                    key={`ls-k-${idx}`}
                    id={`ls-k-${idx}`}
                    label={
                      <span>
                        系数 k<sub>{idx + 1}</sub>
                      </span>
                    }
                    value={freeCoeffs[idx] ?? 0}
                    min={-2.5}
                    max={2.5}
                    step={0.05}
                    valueLabel={formatCleanFixed(freeCoeffs[idx] ?? 0, 2)}
                    accentColor="#06b6d4"
                    onChange={(v) =>
                      setFreeCoeffs((prev) => {
                        const next: [number, number, number] = [...prev];
                        next[idx] = normalizeZero(v);
                        return next;
                      })
                    }
                  />
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => applyPreset('ls_3x2')}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重置为最小二乘默认预设
            </button>
          </>
        ) : (
          <>
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">回归散点预设</div>
              <div className="grid grid-cols-3 gap-1.5">
                {REGRESSION_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPoints(p.points.map((pt) => ({ ...pt })))}
                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]"
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
              <span className="text-[var(--text-secondary)]">
                当前散点：<strong className="font-mono text-[var(--text-primary)]">{points.length}</strong> 个
              </span>
              <button
                type="button"
                onClick={() => setPoints([])}
                className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-600 transition hover:bg-rose-500/20 dark:text-rose-300"
              >
                <Trash2 className="h-3 w-3" />
                清空
              </button>
            </div>

            {!regression.valid && regression.reason && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/12 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                {regression.reason}
              </div>
            )}

            <div className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
              2D 直线回归等价于超定线性系统 <MathFormula latex="A\mathbf{c} = \mathbf{b}" /> 的最小二乘投影，其中{' '}
              <MathFormula latex="A = [\mathbf{1},\ \mathbf{x}]" />、<MathFormula latex="\mathbf{b} = \mathbf{y}" />，
              竖直残差平方和即为 <MathFormula latex="\operatorname{SSE} = \|\mathbf{e}\|^2" />。
            </div>
          </>
        )
      }
      formulas={
        mainTab === '3d' ? (
          <>
            <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
              <MathFormula latex={`\\operatorname{RREF}([A\\mid \\mathbf{b}]) = ${analysis.augmentedRrefLatex}`} displayMode />
            </div>

            <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
              <MathFormula latex={analysis.generalSolutionLatex} displayMode />
            </div>

            <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs space-y-1">
              <div className="text-[10px] font-medium text-[var(--text-muted)]">正规方程与最小二乘结果</div>
              <MathFormula latex={`A^\\top A\\hat{\\mathbf{x}} = A^\\top\\mathbf{b},\\quad \\hat{\\mathbf{x}} = ${analysis.xHatLatex}`} displayMode />
              <MathFormula
                latex={`\\hat{\\mathbf{b}} = ${analysis.bHatLatex},\\quad \\mathbf{e} = ${analysis.residualLatex}`}
                displayMode
              />
              <div className="flex flex-wrap justify-between gap-2 pt-1 text-[11px] text-[var(--text-secondary)]">
                <span>
                  <MathFormula latex={`\\|\\mathbf{e}\\| = ${formatCleanFixed(analysis.residualNorm, 4)}`} />
                </span>
                <span>
                  <MathFormula latex={`\\|A^\\top\\mathbf{e}\\| = ${formatErrorScalar(analysis.atResidualNorm)}`} />
                </span>
                <span>
                  <MathFormula latex={`\\operatorname{SSE} = ${formatCleanFixed(analysis.sse, 4)}`} />
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <div className="rounded-lg border border-sky-500/25 bg-sky-500/5 px-2.5 py-2">
                <div className="font-semibold text-sky-700 dark:text-sky-300">
                  列空间 Col(A) · 维数 {analysis.subspaces.colDim}
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                  与 Null(Aᵀ) 正交误差：{formatErrorScalar(analysis.subspaces.colLeftNullMaxDot)}
                </div>
              </div>
              <div className="rounded-lg border border-rose-500/25 bg-rose-500/5 px-2.5 py-2">
                <div className="font-semibold text-rose-700 dark:text-rose-300">
                  左零空间 Null(Aᵀ) · 维数 {analysis.subspaces.leftNullDim}
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                  dim Col + dim Null(Aᵀ) = 3
                </div>
              </div>
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-2.5 py-2">
                <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                  行空间 Row(A) · 维数 {analysis.subspaces.rowDim}
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                  与 Null(A) 正交误差：{formatErrorScalar(analysis.subspaces.rowNullMaxDot)}
                </div>
              </div>
              <div className="rounded-lg border border-violet-500/25 bg-violet-500/5 px-2.5 py-2">
                <div className="font-semibold text-violet-700 dark:text-violet-300">
                  零空间 Null(A) · 维数 {analysis.subspaces.nullDim}
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                  dim Row + dim Null = {analysis.cols}
                </div>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
              <MathFormula latex={regression.lineLatex} displayMode />
            </div>
            {regression.designMatrixLatex && (
              <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
                <MathFormula latex={`A = ${regression.designMatrixLatex},\\quad \\mathbf{b} = ${regression.obsVectorLatex}`} displayMode />
              </div>
            )}
            {regression.normalEqLatex && (
              <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
                <MathFormula latex={regression.normalEqLatex} displayMode />
              </div>
            )}
            {regression.valid && (
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
                  <MathFormula latex={`\\operatorname{SSE} = ${formatCleanFixed(regression.sse, 4)}`} />
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
                  <MathFormula latex={`R^2 = ${formatCleanFixed(regression.rSquared, 4)}`} />
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
                  <MathFormula latex={`\\sum e_i = ${formatErrorScalar(regression.sumE)}`} />
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
                  <MathFormula latex={`\\sum x_i e_i = ${formatErrorScalar(regression.sumXE)}`} />
                </div>
              </div>
            )}
          </>
        )
      }
      intuition={
        mainTab === '3d' ? (
          <>
            <p>
              <strong>定义域 vs 值域严格分离：</strong>有解时仿射解集{' '}
              <MathFormula latex="\mathbf{x}_p + \operatorname{Null}(A)" /> 位于定义域 <MathFormula latex="\mathbf{x}" /> 空间；而投影{' '}
              <MathFormula latex="\hat{\mathbf{b}}" /> 与残差 <MathFormula latex="\mathbf{e}" /> 位于值域 <MathFormula latex="\mathbf{b}" /> 空间。
            </p>
            <p>
              当 <MathFormula latex="\mathbf{b} \notin \operatorname{Col}(A)" /> 时，垂足{' '}
              <MathFormula latex="\hat{\mathbf{b}}" /> 使残差长度最短，此时残差向量严格正交于列空间，即{' '}
              <MathFormula latex="\mathbf{e} \in \operatorname{Null}(A^\top)" />，等价于正规方程{' '}
              <MathFormula latex="A^\top A\hat{\mathbf{x}} = A^\top\mathbf{b}" />。
            </p>
          </>
        ) : (
          <>
            <p>
              每个散点 <MathFormula latex="(x_i, y_i)" /> 对应超定方程组的一行{' '}
              <MathFormula latex="c_0 + c_1 x_i \approx y_i" />。红虚线即观测向量{' '}
              <MathFormula latex="\mathbf{b}" /> 在列空间 <MathFormula latex="\operatorname{Col}([\mathbf{1}, \mathbf{x}])" /> 上的正交残差。
            </p>
            <p>
              最优直线的两个正交条件 <MathFormula latex="\sum e_i = 0" /> 与{' '}
              <MathFormula latex="\sum x_i e_i = 0" /> 正是 <MathFormula latex="A^\top\mathbf{e} = \mathbf{0}" />。
            </p>
          </>
        )
      }
    />
  );
}
