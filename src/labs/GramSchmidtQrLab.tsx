import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { NumericMathInput } from '../components/NumericMathInput';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { Scene3D, type Scene3DContext } from '../engines/scene3d/Scene3D';
import { disposeObject3D } from '../engines/scene3d/dispose';
import { create3DPillLabelSprite } from '../engines/scene3d/labelSprite';
import {
  addDashedLine3D,
  addMathPoint3D,
  addRightAngleMarker3D,
  addSafeArrow3D,
  buildMathZUpAxes,
  formatCleanFixed,
  normalizeZero,
  vec3ToThree,
  type Vec3Math,
} from '../engines/scene3d/mathZUp';
import {
  GRAM_SCHMIDT_PRESETS,
  computeGramSchmidtQr,
  lerpVec3,
  type GramSchmidtResult,
  type Vec3Tuple,
} from '../math/gramSchmidtQr';
import { formatErrorScalar } from '../math/leastSquaresSubspaces';

const DEFAULT_CAM: [number, number, number] = [6.4, 4.5, 6.2];

const STEP_LABELS = [
  { step: 0, title: 'Step 0', desc: '初始斜交向量 α₁, α₂, α₃' },
  { step: 1, title: 'Step 1', desc: '固定 β₁ = α₁' },
  { step: 2, title: 'Step 2', desc: 'α₂ 减去在 β₁ 上投影得 β₂' },
  { step: 3, title: 'Step 3', desc: 'α₃ 减去在 span(β₁,β₂) 投影得 β₃' },
  { step: 4, title: 'Step 4', desc: '单位球面上归一化为 q₁, q₂, q₃' },
] as const;

function cloneAlphas(src: readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple]): [Vec3Tuple, Vec3Tuple, Vec3Tuple] {
  return [
    [src[0][0], src[0][1], src[0][2]],
    [src[1][0], src[1][1], src[1][2]],
    [src[2][0], src[2][1], src[2][2]],
  ];
}

function addVec(a: Vec3Math, b: Vec3Math): Vec3Math {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scaleVec(a: Vec3Math, s: number): Vec3Math {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function vecLen(v: Vec3Math): number {
  return Math.hypot(v.x, v.y, v.z);
}

function addCompactTag(
  group: THREE.Group,
  anchor: Vec3Math,
  offset: Vec3Math,
  text: string,
  colorHex: string,
  isDark: boolean,
  leader = true,
): void {
  const pos = addVec(anchor, offset);
  if (leader) {
    addDashedLine3D(group, anchor, pos, Number.parseInt(colorHex.slice(1), 16), 0.055, 0.04, 0.72, 24, false);
  }
  const sprite = create3DPillLabelSprite(text, {
    compact: true,
    worldHeight: 0.23,
    textColor: isDark ? '#f8fafc' : colorHex,
    bgColor: isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)',
    borderColor: colorHex,
    renderOrder: 999,
  });
  sprite.position.copy(vec3ToThree(pos));
  group.add(sprite);
}

function addUnitSphereWithRings(group: THREE.Group, opacity: number, isDark: boolean): void {
  const sphereGeo = new THREE.SphereGeometry(1, 32, 24);
  const sphereMat = new THREE.MeshBasicMaterial({
    color: isDark ? 0x38bdf8 : 0x0284c7,
    transparent: true,
    opacity: opacity * (isDark ? 0.14 : 0.1),
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const sphere = new THREE.Mesh(sphereGeo, sphereMat);
  sphere.renderOrder = 1;
  group.add(sphere);

  const ringColor = isDark ? 0x7dd3fc : 0x0369a1;
  const segs = 48;
  const makeRing = (fn: (t: number) => Vec3Math) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      pts.push(vec3ToThree(fn((i / segs) * Math.PI * 2)));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: ringColor,
      transparent: true,
      opacity: opacity * 0.48,
      depthWrite: false,
    });
    const line = new THREE.Line(geo, mat);
    line.renderOrder = 2;
    group.add(line);
  };

  makeRing((t) => ({ x: Math.cos(t), y: Math.sin(t), z: 0 }));
  makeRing((t) => ({ x: Math.cos(t), y: 0, z: Math.sin(t) }));
  makeRing((t) => ({ x: 0, y: Math.cos(t), z: Math.sin(t) }));
}

function buildGramSchmidtGroup(
  res: GramSchmidtResult,
  progress: number,
  isDark: boolean,
): THREE.Group {
  const group = new THREE.Group();
  const origin: Vec3Math = { x: 0, y: 0, z: 0 };

  group.add(
    buildMathZUpAxes(isDark, {
      length: 2.85,
      labelOffset: 0.3,
      showNegative: true,
      worldHeight: 0.32,
    }),
  );

  const p = Math.max(0, Math.min(4, progress));
  const t2 = Math.max(0, Math.min(1, p - 1)); // Step 1→2
  const t3 = Math.max(0, Math.min(1, p - 2)); // Step 2→3
  const t4 = Math.max(0, Math.min(1, p - 3)); // Step 3→4

  const c1Hex = isDark ? '#fb7185' : '#e11d48';
  const c2Hex = isDark ? '#34d399' : '#059669';
  const c3Hex = isDark ? '#60a5fa' : '#2563eb';
  const c1 = 0xf43f5e;
  const c2 = 0x10b981;
  const c3 = 0x3b82f6;

  // Working vectors (only valid non-zero vectors normalize during Step 4!)
  const w1 = res.valid1 ? lerpVec3(res.beta1, res.q1, t4) : res.beta1;
  const w2 =
    p <= 1
      ? res.alphas[1]
      : p <= 2
        ? lerpVec3(res.alphas[1], res.beta2, t2)
        : res.valid2
          ? lerpVec3(res.beta2, res.q2, t4)
          : res.beta2;
  const w3 =
    p <= 2
      ? res.alphas[2]
      : p <= 3
        ? lerpVec3(res.alphas[2], res.beta3, t3)
        : res.valid3
          ? lerpVec3(res.beta3, res.q3, t4)
          : res.beta3;

  // Step 2 ghost α₂ + projection onto β₁ + right angle
  if (p > 1 && p < 3.1 && res.valid1) {
    addDashedLine3D(group, origin, res.alphas[1], c2, 0.09, 0.07, 0.55, 8);
    addMathPoint3D(group, res.alphas[1], c2, 0.048, 12);
    addCompactTag(group, res.alphas[1], { x: 0.28, y: 0.22, z: 0.36 }, 'α₂', c2Hex, isDark, true);

    if (vecLen(res.proj2On1) > 1e-3) {
      addDashedLine3D(group, origin, res.proj2On1, 0xf59e0b, 0.07, 0.04, 0.9, 13, false);
      addMathPoint3D(group, res.proj2On1, 0xf59e0b, 0.055, 16);
      addDashedLine3D(group, res.alphas[1], res.proj2On1, 0xf59e0b, 0.06, 0.05, 0.85, 13, false);
      if (res.valid2) {
        addRightAngleMarker3D(group, res.proj2On1, scaleVec(res.beta1, -1), res.beta2, 0.2, 0xf59e0b, false, 0.2);
      }
      if (p <= 2.2) {
        addCompactTag(group, res.proj2On1, { x: 0.2, y: -0.35, z: -0.38 }, 'proj(α₂)', isDark ? '#fbbf24' : '#d97706', isDark, true);
      }
    }
  }

  // Step 3 translucent span(β₁, β₂) plane + ghost α₃ + projection onto plane + right angle
  if (p > 2 && res.valid1 && res.valid2) {
    const u = vec3ToThree(res.q1).normalize();
    const v = vec3ToThree(res.q2).normalize();
    const n = new THREE.Vector3().crossVectors(u, v).normalize();
    const basisMat = new THREE.Matrix4().makeBasis(u, v, n);
    const planeGeo = new THREE.PlaneGeometry(4.4, 4.4);
    planeGeo.applyMatrix4(basisMat);
    const planeFade = p <= 3 ? 1 : Math.max(0.35, 1 - t4 * 0.65);
    const planeMat = new THREE.MeshBasicMaterial({
      color: isDark ? 0x2dd4bf : 0x0d9488,
      transparent: true,
      opacity: (isDark ? 0.18 : 0.14) * planeFade,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const planeMesh = new THREE.Mesh(planeGeo, planeMat);
    planeMesh.renderOrder = 2;
    group.add(planeMesh);

    if (p < 3.6) {
      addDashedLine3D(group, origin, res.alphas[2], c3, 0.09, 0.07, 0.55, 8);
      addMathPoint3D(group, res.alphas[2], c3, 0.048, 12);
      addCompactTag(group, res.alphas[2], { x: -0.35, y: 0.22, z: 0.32 }, 'α₃', c3Hex, isDark, true);

      if (vecLen(res.proj3Total) > 1e-3) {
        addDashedLine3D(group, origin, res.proj3Total, 0xa855f7, 0.07, 0.04, 0.9, 13, false);
        addMathPoint3D(group, res.proj3Total, 0xa855f7, 0.055, 16);
        addDashedLine3D(group, res.alphas[2], res.proj3Total, 0xa855f7, 0.06, 0.05, 0.85, 13, false);
        if (res.valid3) {
          addRightAngleMarker3D(group, res.proj3Total, scaleVec(res.proj3Total, -1), res.beta3, 0.2, 0xa855f7, false, 0.2);
        }
        addCompactTag(group, res.proj3Total, { x: -0.36, y: -0.34, z: -0.32 }, 'proj(α₃)', isDark ? '#c084fc' : '#7c3aed', isDark, true);
      }
    }
  }

  // Step 4 translucent unit sphere
  if (p > 3.01) {
    addUnitSphereWithRings(group, t4, isDark);
  }

  // Primary working vectors
  if (vecLen(w1) > 1e-4) {
    addSafeArrow3D(group, origin, w1, vecLen(w1), c1, { renderOrder: 16 });
    const l1 = p >= 3.6 && res.valid1 ? 'q₁' : p >= 1 ? 'β₁' : 'α₁';
    addCompactTag(group, w1, { x: 0.26, y: -0.26, z: 0.28 }, l1, c1Hex, isDark, true);
  } else {
    addMathPoint3D(group, origin, c1, 0.08, 16);
  }

  if (vecLen(w2) > 1e-4) {
    addSafeArrow3D(group, origin, w2, vecLen(w2), c2, { renderOrder: 17 });
    const l2 = p >= 3.6 && res.valid2 ? 'q₂' : p >= 1.9 ? 'β₂' : 'α₂';
    addCompactTag(group, w2, { x: -0.28, y: 0.34, z: 0.3 }, l2, c2Hex, isDark, true);
  }

  if (vecLen(w3) > 1e-4) {
    addSafeArrow3D(group, origin, w3, vecLen(w3), c3, { renderOrder: 18 });
    const l3 = p >= 3.6 && res.valid3 ? 'q₃' : p >= 2.9 ? 'β₃' : 'α₃';
    addCompactTag(group, w3, { x: 0.28, y: 0.22, z: 0.38 }, l3, c3Hex, isDark, true);
  }

  // Mutual right-angle markers at origin once orthonormalized (Step 4)
  if (p >= 3.5) {
    if (res.valid1 && res.valid2) {
      addRightAngleMarker3D(group, origin, res.q1, res.q2, 0.22, isDark ? 0x94a3b8 : 0x475569, false, 0.14);
    }
    if (res.valid1 && res.valid3) {
      addRightAngleMarker3D(group, origin, res.q1, res.q3, 0.22, isDark ? 0x94a3b8 : 0x475569, false, 0.14);
    }
    if (res.valid2 && res.valid3) {
      addRightAngleMarker3D(group, origin, res.q2, res.q3, 0.22, isDark ? 0x94a3b8 : 0x475569, false, 0.14);
    }
  }

  return group;
}

export default function GramSchmidtQrLab() {
  const { isDark } = useTheme();
  const [alphas, setAlphas] = useState<[Vec3Tuple, Vec3Tuple, Vec3Tuple]>(() =>
    cloneAlphas(GRAM_SCHMIDT_PRESETS[0].alphas),
  );
  const [progress, setProgress] = useState<number>(2);
  const [playing, setPlaying] = useState<boolean>(false);

  const sceneCtxRef = useRef<Scene3DContext | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);

  const result = useMemo(() => computeGramSchmidtQr(alphas), [alphas]);

  useSceneBridge('gram-schmidt-qr-3d', {
    captureState: () => ({ alphas, progress }),
    restoreState: (s) => {
      if (Array.isArray(s.alphas) && s.alphas.length === 3) {
        const next = (s.alphas as Vec3Tuple[]).map((col) => [
          Number(col?.[0]) || 0,
          Number(col?.[1]) || 0,
          Number(col?.[2]) || 0,
        ]) as [Vec3Tuple, Vec3Tuple, Vec3Tuple];
        setAlphas(next);
      }
      if (typeof s.progress === 'number' && Number.isFinite(s.progress)) {
        setPlaying(false);
        setProgress(Math.max(0, Math.min(4, s.progress)));
      }
    },
  });

  // Smooth rAF animation from 0 -> 4 with strict unmount cleanup
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let finished = false;
      setProgress((prev) => {
        const next = prev + dt * 0.72;
        if (next >= 4) {
          finished = true;
          return 4;
        }
        return next;
      });
      if (finished) {
        setPlaying(false);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing]);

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
    const g = buildGramSchmidtGroup(result, progress, isDark);
    groupRef.current = g;
    ctx.userRoot.add(g);
  }, [result, progress, isDark]);

  const handleEntryCommit = (row: number, col: number, val: number) => {
    setAlphas((prev) => {
      const next = cloneAlphas(prev);
      next[col][row] = normalizeZero(val);
      return next;
    });
  };

  const handleTogglePlay = () => {
    setPlaying((prev) => {
      if (!prev && progress >= 3.99) setProgress(0);
      return !prev;
    });
  };

  const handleStepDelta = (delta: -1 | 1) => {
    setPlaying(false);
    setProgress((prev) => {
      const target = delta > 0 ? Math.floor(prev + 1e-4) + 1 : Math.ceil(prev - 1e-4) - 1;
      return Math.max(0, Math.min(4, target));
    });
  };

  const activeStepIdx = Math.min(4, Math.max(0, Math.round(progress)));

  return (
    <LabLayout
      canvas={
        <div className="relative h-full min-h-[440px] w-full">
          <Scene3D
            isDark={isDark}
            showAxes={false}
            showGrid={false}
            initialCameraPosition={DEFAULT_CAM}
            initialTarget={[0, 0.25, 0]}
            onMountScene={handleMountScene}
          />
          <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] shadow-sm backdrop-blur-sm">
            {STEP_LABELS[activeStepIdx].title}：{STEP_LABELS[activeStepIdx].desc}
          </div>
        </div>
      }
      controls={
        <>
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">经典预设</div>
            <div className="grid grid-cols-2 gap-1.5">
              {GRAM_SCHMIDT_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  title={p.description}
                  onClick={() => {
                    setPlaying(false);
                    setAlphas(cloneAlphas(p.alphas));
                    setProgress(p.id === 'coplanar' ? 3 : 2);
                  }}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-left text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]"
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>

          {result.warnings.length > 0 && (
            <div className="space-y-1 rounded-xl border border-amber-500/40 bg-amber-500/12 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
              {result.warnings.map((w, i) => (
                <div key={i}>⚠ {w}</div>
              ))}
            </div>
          )}

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">
              初始列向量矩阵 A = [α₁, α₂, α₃]
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-center text-[10px] font-semibold">
              <span className="text-rose-500">α₁</span>
              <span className="text-emerald-500">α₂</span>
              <span className="text-blue-500">α₃</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {[0, 1, 2].map((row) =>
                [0, 1, 2].map((col) => (
                  <NumericMathInput
                    key={`gs-${row}-${col}`}
                    value={alphas[col][row]}
                    compact
                    maxDecimals={3}
                    ariaLabel={`向量 α${col + 1} 第 ${row + 1} 分量`}
                    onCommit={(val) => handleEntryCommit(row, col, val)}
                    inputClassName="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-center font-mono text-xs text-[var(--text-primary)] tabular-nums focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
                  />
                )),
              )}
            </div>
          </div>

          {/* Step 0-4 controls */}
          <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3">
            <div className="grid grid-cols-5 gap-1">
              {STEP_LABELS.map((item) => (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setProgress(item.step);
                  }}
                  className={`rounded-md py-1 text-[11px] font-semibold transition ${
                    activeStepIdx === item.step
                      ? 'bg-[var(--accent)] text-white shadow-sm'
                      : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {item.step}
                </button>
              ))}
            </div>

            <SliderControl
              id="gs-progress"
              label="动画进度"
              value={progress}
              min={0}
              max={4}
              step={0.02}
              valueLabel={`Step ${formatCleanFixed(progress, 2)}`}
              keypadMode="basic"
              onEditStart={() => setPlaying(false)}
              onChange={(v) => {
                setPlaying(false);
                setProgress(v);
              }}
            />

            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => handleStepDelta(-1)}
                className="inline-flex items-center justify-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                上步
              </button>
              <button
                type="button"
                onClick={handleTogglePlay}
                className="col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-[var(--accent)] px-2 py-1.5 text-[11px] font-semibold text-white transition hover:opacity-90"
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {playing ? '暂停' : '播放动画'}
              </button>
              <button
                type="button"
                onClick={() => handleStepDelta(1)}
                className="inline-flex items-center justify-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
              >
                下步
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setAlphas(cloneAlphas(GRAM_SCHMIDT_PRESETS[0].alphas));
              setProgress(2);
            }}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重置实验
          </button>
        </>
      }
      formulas={
        <>
          <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs space-y-1">
            <div className="text-[10px] font-medium text-[var(--text-muted)]">当前正交化投影公式</div>
            <MathFormula
              latex={
                activeStepIdx <= 1
                  ? '\\beta_1 = \\alpha_1'
                  : activeStepIdx === 2
                    ? result.step2FormulaLatex
                    : activeStepIdx === 3
                      ? result.step3FormulaLatex
                      : 'q_k = \\frac{\\beta_k}{\\|\\beta_k\\|} \\quad (\\|\\beta_k\\| \\ge 10^{-6})'
              }
              displayMode
            />
          </div>

          <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs space-y-1">
            <div className="text-[10px] font-medium text-[var(--text-muted)]">正交检验 QᵀQ（有效列应为 δᵢⱼ）</div>
            <MathFormula latex={`Q^\\top Q = ${result.qtqLatex}`} displayMode />
            <div className="text-[11px] text-[var(--text-secondary)]">
              正交误差：<MathFormula latex={formatErrorScalar(result.orthoError)} />
            </div>
          </div>

          <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs space-y-1.5">
            <div className="text-[10px] font-medium text-[var(--text-muted)]">QR 分解验证 A = QR</div>
            <MathFormula latex={`Q = ${result.matrixQLatex}`} displayMode />
            <MathFormula latex={`R = ${result.matrixRLatex}`} displayMode />
            <div className="text-[11px] text-[var(--text-secondary)]">
              分解残差 <MathFormula latex={`\\|A - QR\\|_F = ${formatErrorScalar(result.frobeniusError)}`} />
            </div>
          </div>
        </>
      }
      intuition={
        <>
          <p>
            <strong>几何本质：</strong>施密特正交化每次把新向量沿着已构建的正交子空间作垂直投影，再减掉投影分量（保留虚线原向量构成直观直角三角形），剩下的分量必然与前面所有基向量正交。
          </p>
          <p>
            <strong>QR 分解：</strong>把单位化后的正交基排成 <MathFormula latex="Q" />，各步投影内积系数排成上三角阵{' '}
            <MathFormula latex="R" />，即可无损还原 <MathFormula latex="A = QR" />；当新向量落入已有张成空间时，残余分量归零并安全截断。
          </p>
        </>
      }
    />
  );
}
