import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RotateCcw } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useTheme } from '../context/ThemeContext';
import { Scene3D, type Scene3DContext } from '../engines/scene3d/Scene3D';
import { disposeObject3D } from '../engines/scene3d/dispose';
import type { Matrix3 } from '../math/linearTransform';
import {
  HOMOGENEOUS_PRESETS,
  combineBasisVectors,
  solveHomogeneous3x3,
  type HomogeneousSolution,
} from '../math/linearSystem';

const PLANE_COLORS_LIGHT = [0x2563eb, 0x059669, 0xd97706];
const PLANE_COLORS_DARK = [0x60a5fa, 0x34d399, 0xfbbf24];

function matrixToDraft(m: Matrix3): string[][] {
  return m.map((row) => row.map((v) => String(Object.is(v, -0) ? 0 : v)));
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
  return Number.isFinite(Number(trimmed));
}

function toThree(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, z, -y);
}

function createTextSprite(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 64, 64);
    ctx.font = 'bold 32px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, 32, 32);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.28, 0.28, 1);
  return sprite;
}

function addSafeArrow(
  group: THREE.Group,
  vecThree: THREE.Vector3,
  originThree: THREE.Vector3,
  color: number,
  dotRadius = 0.06,
): void {
  const len = vecThree.length();
  if (!Number.isFinite(len) || len <= 1e-4) {
    const dotGeo = new THREE.SphereGeometry(dotRadius, 16, 16);
    const dotMat = new THREE.MeshBasicMaterial({ color });
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.position.copy(originThree);
    group.add(dot);
    return;
  }
  const unitDir = vecThree.clone().divideScalar(len);
  const headLength = Math.min(0.2, len * 0.35);
  const headWidth = headLength * 0.55;
  group.add(new THREE.ArrowHelper(unitDir, originThree, len, color, headLength, headWidth));
}

function orthonormalBasisFromNormal(n: THREE.Vector3): { u: THREE.Vector3; v: THREE.Vector3 } {
  const ref = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(ref, n).normalize();
  const v = new THREE.Vector3().crossVectors(n, u).normalize();
  return { u, v };
}

function buildCustomAxes(isDark: boolean): THREE.Group {
  const group = new THREE.Group();
  const len = 2.4;
  const origin = new THREE.Vector3(0, 0, 0);

  // Math (x, y, z) -> Three (x, z, -y)
  addSafeArrow(group, new THREE.Vector3(len, 0, 0), origin, isDark ? 0x94a3b8 : 0x64748b);
  addSafeArrow(group, new THREE.Vector3(0, 0, -len), origin, isDark ? 0x94a3b8 : 0x64748b);
  addSafeArrow(group, new THREE.Vector3(0, len, 0), origin, isDark ? 0x94a3b8 : 0x64748b);

  const lx = createTextSprite('X', isDark ? '#fca5a5' : '#dc2626');
  lx.position.set(len + 0.2, 0, 0);
  const ly = createTextSprite('Y', isDark ? '#6ee7b7' : '#059669');
  ly.position.set(0, 0, -(len + 0.2));
  const lz = createTextSprite('Z', isDark ? '#93c5fd' : '#2563eb');
  lz.position.set(0, len + 0.2, 0);
  group.add(lx, ly, lz);

  return group;
}

function buildNullspaceGroup(
  solution: HomogeneousSolution,
  coeffs: [number, number, number],
  combined: [number, number, number],
  isDark: boolean,
): THREE.Group {
  const group = new THREE.Group();
  group.add(buildCustomAxes(isDark));

  const planePalette = isDark ? PLANE_COLORS_DARK : PLANE_COLORS_LIGHT;

  // 1. Render non-zero equation planes a_i x + b_i y + c_i z = 0
  for (const plane of solution.equationPlanes) {
    if (plane.isZeroRow) continue;

    const [nx, ny, nz] = plane.normal;
    const nThree = toThree(nx, ny, nz).normalize();
    const { u, v } = orthonormalBasisFromNormal(nThree);

    const basisMat = new THREE.Matrix4().makeBasis(u, v, nThree);
    const size = 4.2 - plane.rowIndex * 0.22;

    const geo = new THREE.PlaneGeometry(size, size);
    geo.applyMatrix4(basisMat);

    const mat = new THREE.MeshBasicMaterial({
      color: planePalette[plane.rowIndex % planePalette.length],
      transparent: true,
      opacity: isDark ? 0.16 : 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: plane.rowIndex + 1,
      polygonOffsetUnits: 1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = plane.rowIndex + 1;
    group.add(mesh);

    const half = size / 2;
    const corners = [
      new THREE.Vector3(-half, -half, 0).applyMatrix4(basisMat),
      new THREE.Vector3(half, -half, 0).applyMatrix4(basisMat),
      new THREE.Vector3(half, half, 0).applyMatrix4(basisMat),
      new THREE.Vector3(-half, half, 0).applyMatrix4(basisMat),
    ];
    const borderGeo = new THREE.BufferGeometry().setFromPoints(corners);
    const borderMat = new THREE.LineBasicMaterial({
      color: planePalette[plane.rowIndex % planePalette.length],
      transparent: true,
      opacity: 0.65,
    });
    group.add(new THREE.LineLoop(borderGeo, borderMat));
  }

  // 2. Render nullspace geometry N(A) + basis vectors η_j
  const origin = new THREE.Vector3(0, 0, 0);
  const basisColors = [0xf43f5e, 0x06b6d4, 0xa855f7];

  if (solution.nullity === 0) {
    const dotGeo = new THREE.SphereGeometry(0.11, 20, 20);
    const dotMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 0.6,
    });
    group.add(new THREE.Mesh(dotGeo, dotMat));
  } else if (solution.nullity === 1) {
    const b1 = solution.basis[0];
    const dir = toThree(b1[0], b1[1], b1[2]).normalize();
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      dir.clone().multiplyScalar(-3.2),
      dir.clone().multiplyScalar(3.2),
    ]);
    const lineMat = new THREE.LineBasicMaterial({
      color: isDark ? 0x67e8f9 : 0x0891b2,
    });
    group.add(new THREE.Line(lineGeo, lineMat));
  } else if (solution.nullity === 2) {
    const b1 = toThree(solution.basis[0][0], solution.basis[0][1], solution.basis[0][2]);
    const b2 = toThree(solution.basis[1][0], solution.basis[1][1], solution.basis[1][2]);
    const u = b1.clone().normalize();
    const b2Ortho = b2.clone().addScaledVector(u, -b2.dot(u));
    const v = b2Ortho.length() > 1e-6 ? b2Ortho.normalize() : orthonormalBasisFromNormal(u).v;
    const n = new THREE.Vector3().crossVectors(u, v).normalize();
    const basisMat = new THREE.Matrix4().makeBasis(u, v, n);

    const spanSize = 3.7;
    const spanGeo = new THREE.PlaneGeometry(spanSize, spanSize);
    spanGeo.applyMatrix4(basisMat);
    const spanMat = new THREE.MeshBasicMaterial({
      color: isDark ? 0xa855f7 : 0x7c3aed,
      transparent: true,
      opacity: isDark ? 0.24 : 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const spanMesh = new THREE.Mesh(spanGeo, spanMat);
    spanMesh.renderOrder = 5;
    group.add(spanMesh);

    const half = spanSize / 2;
    const corners = [
      new THREE.Vector3(-half, -half, 0).applyMatrix4(basisMat),
      new THREE.Vector3(half, -half, 0).applyMatrix4(basisMat),
      new THREE.Vector3(half, half, 0).applyMatrix4(basisMat),
      new THREE.Vector3(-half, half, 0).applyMatrix4(basisMat),
    ];
    const frameGeo = new THREE.BufferGeometry().setFromPoints(corners);
    const frameMat = new THREE.LineBasicMaterial({
      color: isDark ? 0xd8b4fe : 0x6d28d9,
      transparent: true,
      opacity: 0.85,
    });
    group.add(new THREE.LineLoop(frameGeo, frameMat));
  } else if (solution.nullity === 3) {
    const cubeGeo = new THREE.BoxGeometry(3.2, 3.2, 3.2);
    const edges = new THREE.EdgesGeometry(cubeGeo);
    cubeGeo.dispose();
    const edgeMat = new THREE.LineBasicMaterial({
      color: isDark ? 0xc084fc : 0x7c3aed,
      transparent: true,
      opacity: 0.35,
    });
    group.add(new THREE.LineSegments(edges, edgeMat));
  }

  // Basis vectors η_j
  solution.basis.forEach((b, idx) => {
    const vecThree = toThree(b[0], b[1], b[2]);
    const color = basisColors[idx % basisColors.length];
    addSafeArrow(group, vecThree, origin, color, 0.05);
    if (vecThree.length() > 1e-4) {
      const lbl = createTextSprite(`η${idx + 1}`, isDark ? '#f8fafc' : '#0f172a');
      lbl.position.copy(vecThree.clone().addScaledVector(vecThree.clone().normalize(), 0.22));
      group.add(lbl);
    }
  });

  // 3. Linear combination guides and combined solution vector x = sum(k_j * η_j)
  if (solution.nullity >= 2) {
    const p1 = toThree(
      coeffs[0] * solution.basis[0][0],
      coeffs[0] * solution.basis[0][1],
      coeffs[0] * solution.basis[0][2],
    );
    const p2 = toThree(
      coeffs[0] * solution.basis[0][0] + coeffs[1] * solution.basis[1][0],
      coeffs[0] * solution.basis[0][1] + coeffs[1] * solution.basis[1][1],
      coeffs[0] * solution.basis[0][2] + coeffs[1] * solution.basis[1][2],
    );
    const guidePts = [origin, p1, p2];
    if (solution.nullity === 3) {
      guidePts.push(toThree(combined[0], combined[1], combined[2]));
    }
    const guideGeo = new THREE.BufferGeometry().setFromPoints(guidePts);
    const guideMat = new THREE.LineDashedMaterial({
      color: isDark ? 0xe2e8f0 : 0x334155,
      dashSize: 0.14,
      gapSize: 0.08,
      transparent: true,
      opacity: 0.72,
    });
    const guideLine = new THREE.Line(guideGeo, guideMat);
    guideLine.computeLineDistances();
    group.add(guideLine);
  }

  const xThree = toThree(combined[0], combined[1], combined[2]);
  const xColor = isDark ? 0xfbbf24 : 0xd97706;
  addSafeArrow(group, xThree, origin, xColor, 0.085);
  if (xThree.length() > 1e-4) {
    const lx = createTextSprite('x', isDark ? '#fde68a' : '#b45309');
    lx.position.copy(xThree.clone().addScaledVector(xThree.clone().normalize(), 0.24));
    group.add(lx);
  }

  return group;
}

export default function NullspaceSystemLab() {
  const { isDark } = useTheme();
  const [matrix, setMatrix] = useState<Matrix3>(() =>
    cloneMatrix3(HOMOGENEOUS_PRESETS[1].matrix),
  );
  const [draft, setDraft] = useState<string[][]>(() =>
    matrixToDraft(HOMOGENEOUS_PRESETS[1].matrix),
  );
  const [coeffs, setCoeffs] = useState<[number, number, number]>([1.2, 0.8, 0.6]);

  const sceneCtxRef = useRef<Scene3DContext | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);

  const solution = useMemo(() => solveHomogeneous3x3(matrix), [matrix]);
  const combined = useMemo(
    () => combineBasisVectors(solution.basis, coeffs),
    [solution.basis, coeffs],
  );

  const handleMountScene = useCallback(
    (ctx: Scene3DContext) => {
      sceneCtxRef.current = ctx;
      const group = buildNullspaceGroup(solution, coeffs, combined, isDark);
      groupRef.current = group;
      ctx.userRoot.add(group);

      return () => {
        sceneCtxRef.current = null;
        groupRef.current = null;
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    if (groupRef.current) {
      ctx.userRoot.remove(groupRef.current);
      disposeObject3D(groupRef.current);
    }
    const nextGroup = buildNullspaceGroup(solution, coeffs, combined, isDark);
    groupRef.current = nextGroup;
    ctx.userRoot.add(nextGroup);
  }, [solution, coeffs, combined, isDark]);

  const handleCellChange = (r: number, c: number, raw: string) => {
    setDraft((prev) =>
      prev.map((row, ri) => row.map((cell, ci) => (ri === r && ci === c ? raw : cell))),
    );
    if (isCommitCandidate(raw)) {
      const val = Number(raw.trim());
      setMatrix((prev) => {
        const next = cloneMatrix3(prev);
        next[r][c] = Object.is(val, -0) ? 0 : val;
        return next;
      });
    }
  };

  const handleCellBlur = (r: number, c: number) => {
    setDraft((prev) =>
      prev.map((row, ri) =>
        row.map((cell, ci) => {
          if (ri !== r || ci !== c) return cell;
          if (!isCommitCandidate(cell)) return String(matrix[r][c]);
          const val = Number(cell.trim());
          return String(Object.is(val, -0) ? 0 : val);
        }),
      ),
    );
  };

  const handleReset = () => {
    const preset = HOMOGENEOUS_PRESETS[1];
    setMatrix(cloneMatrix3(preset.matrix));
    setDraft(matrixToDraft(preset.matrix));
    setCoeffs([1.2, 0.8, 0.6]);
  };

  const spaceDescription =
    solution.nullity === 0
      ? '唯一零解：原点 (0, 0, 0)'
      : solution.nullity === 1
        ? '一维直线：过原点的交线'
        : solution.nullity === 2
          ? '二维平面：过原点的公共平面'
          : <span>全三维空间 <MathFormula latex="\mathbb{R}^3" />（零约束）</span>;

  const varNames = ['x_1', 'x_2', 'x_3'];

  return (
    <LabLayout
      canvas={
        <Scene3D
          isDark={isDark}
          showAxes={false}
          initialCameraPosition={[4.6, 3.2, 4.8]}
          onMountScene={handleMountScene}
        />
      }
      controls={
        <>
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">
              系数矩阵 A (3×3) · 每行对应一个过原点平面
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {draft.map((row, r) =>
                row.map((val, c) => (
                  <input
                    key={`ns-${r}-${c}`}
                    type="text"
                    inputMode="decimal"
                    aria-label={`系数矩阵第 ${r + 1} 行第 ${c + 1} 列`}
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
            <div className="text-[11px] font-medium text-[var(--text-muted)]">秩-零度预设</div>
            <div className="grid grid-cols-2 gap-1.5">
              {HOMOGENEOUS_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.description}
                  onClick={() => {
                    setMatrix(cloneMatrix3(preset.matrix));
                    setDraft(matrixToDraft(preset.matrix));
                  }}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-left text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]"
                >
                  {preset.name}
                </button>
              ))}
            </div>
          </div>

          {solution.nullity > 0 && (
            <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3">
              <div className="text-[11px] font-semibold text-[var(--text-primary)]">
                自由变量线性组合系数
              </div>
              {solution.basis.map((_, idx) => (
                <SliderControl
                  key={`k-${idx}`}
                  id={`ns-k-${idx}`}
                  label={`自由系数 k${idx + 1}`}
                  symbol={`k${idx + 1}`}
                  value={coeffs[idx]}
                  min={-2.5}
                  max={2.5}
                  step={0.05}
                  valueLabel={coeffs[idx].toFixed(2)}
                  accentColor={idx === 0 ? '#f43f5e' : idx === 1 ? '#06b6d4' : '#a855f7'}
                  onChange={(v) =>
                    setCoeffs((prev) => {
                      const next: [number, number, number] = [...prev];
                      next[idx] = v;
                      return next;
                    })
                  }
                />
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
              <div className="text-[10px] text-[var(--text-muted)]">解空间结构 N(A)</div>
              <div className="mt-0.5 font-semibold text-[var(--text-primary)]">
                {spaceDescription}
              </div>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重置
            </button>
          </div>
        </>
      }
      formulas={
        <>
          <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
            <MathFormula
              latex={`A\\mathbf{x} = \\mathbf{0},\\quad \\operatorname{RREF}(A) = ${solution.rrefLatex}`}
              displayMode
            />
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula latex={`\\operatorname{rank}(A) = ${solution.rank}`} />
            </div>
            <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula latex={`\\operatorname{nullity}(A) = ${solution.nullity}`} />
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
              <span>
                主元列：
                {solution.pivotCols.length === 0 ? (
                  '无'
                ) : (
                  <MathFormula
                    latex={solution.pivotCols.map((c) => varNames[c]).join(',\\,')}
                  />
                )}
              </span>
              <span>
                自由变量：
                {solution.freeCols.length === 0 ? (
                  '无'
                ) : (
                  <MathFormula
                    latex={solution.freeCols.map((c) => varNames[c]).join(',\\,')}
                  />
                )}
              </span>
            </div>
          </div>

          {solution.basisLatexList.length > 0 && (
            <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
              <MathFormula
                latex={solution.basisLatexList.join(',\\quad ')}
                displayMode
              />
            </div>
          )}

          <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
            <MathFormula latex={solution.generalSolutionLatex} displayMode />
          </div>

          <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
            <MathFormula
              latex={`\\mathbf{x} = (${combined[0].toFixed(2)},\\ ${combined[1].toFixed(2)},\\ ${combined[2].toFixed(2)})^\\top`}
            />
          </div>
        </>
      }
      intuition={
        <>
          <p>
            矩阵 <MathFormula latex="A" /> 的每一非零行定义了一个法向量与坐标原点垂直的约束平面{' '}
            <MathFormula latex="a_i x + b_i y + c_i z = 0" />。所有约束平面的公共交集即为零空间{' '}
            <MathFormula latex="\mathcal{N}(A)" />。
          </p>
          <p>
            根据<strong>秩-零度定理</strong> <MathFormula latex="\operatorname{rank}(A)+\operatorname{nullity}(A)=3" />：
            每多一个独立约束平面（主元列），解空间就降一维；调节自由系数{' '}
            <MathFormula latex="k_j" /> 可直观看到基础解系{' '}
            <MathFormula latex="\eta_j" /> 的线性组合 <MathFormula latex="\mathbf{x}" /> 始终落在该子空间内部。
          </p>
        </>
      }
    />
  );
}
