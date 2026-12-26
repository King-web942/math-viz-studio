import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Move, MousePointerClick, Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D, type Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import {
  getWorldBounds,
  screenToWorld,
  type Viewport2D,
} from '../engines/canvas2d/coordinate';
import type { DrawHelpers } from '../engines/canvas2d/draw';
import { drawWorldAngleArc } from '../engines/canvas2d/geometryDraw';
import { degToRad, formatDegAndRadLatex, formatDegBadgeLabel } from '../math/angleFormat';
import {
  EIGEN_PRESETS,
  analyzeEigen2x2,
  computePowerIteration,
} from '../math/eigen';
import {
  applyMatrix2,
  formatMatrix2Latex,
  interpolateFromIdentity2,
  type Matrix2,
} from '../math/linearTransform';

const DEFAULT_VIEWPORT: Viewport2D = {
  centerX: 0,
  centerY: 0,
  scaleX: 74,
  scaleY: 74,
};

function matrixToDraft(m: Matrix2): string[][] {
  return m.map((row) => row.map((v) => String(Object.is(v, -0) ? 0 : v)));
}

function cloneMatrix2(m: Matrix2): Matrix2 {
  return [
    [m[0][0], m[0][1]],
    [m[1][0], m[1][1]],
  ];
}

function isCommitCandidate(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '-' || trimmed === '+' || trimmed === '.' || trimmed === '-.') {
    return false;
  }
  return Number.isFinite(Number(trimmed));
}

function drawSafeVector(
  helpers: DrawHelpers,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  lineWidth = 2.4,
  headSize = 9,
  dotRadius = 5,
): boolean {
  const norm = Math.hypot(x2 - x1, y2 - y1);
  if (!Number.isFinite(norm) || norm <= 1e-4) {
    helpers.drawPoint(x1, y1, color, dotRadius);
    return false;
  }
  helpers.drawVector(x1, y1, x2, y2, color, lineWidth, headSize);
  return true;
}

export default function EigenPowerLab() {
  const { isDark } = useTheme();
  const [matrix, setMatrix] = useState<Matrix2>(() =>
    cloneMatrix2(EIGEN_PRESETS[0].matrix),
  );
  const [draft, setDraft] = useState<string[][]>(() =>
    matrixToDraft(EIGEN_PRESETS[0].matrix),
  );
  const [v0, setV0] = useState<{ x: number; y: number }>(EIGEN_PRESETS[0].defaultV0);
  const [stepK, setStepK] = useState<number>(4);
  const [autoIter, setAutoIter] = useState<boolean>(false);
  const [previewT, setPreviewT] = useState<number>(0);
  const [previewPlaying, setPreviewPlaying] = useState<boolean>(false);
  const [pointerMode, setPointerMode] = useState<'pan' | 'place'>('pan');
  const [viewport, setViewport] = useState<Viewport2D>(DEFAULT_VIEWPORT);

  const viewportRef = useRef<Viewport2D>(DEFAULT_VIEWPORT);
  const downPosRef = useRef<{ x: number; y: number } | null>(null);
  const customDraggedRef = useRef<boolean>(false);

  const handleViewportChange = useCallback((next: Viewport2D) => {
    viewportRef.current = next;
    setViewport(next);
  }, []);

  const analysis = useMemo(() => analyzeEigen2x2(matrix), [matrix]);
  const steps = useMemo(() => computePowerIteration(matrix, v0, 16), [matrix, v0]);
  const clampedK = Math.min(stepK, Math.max(0, steps.length - 1));
  const currentStep = steps[clampedK] ?? steps[0];

  const hasEqualOppositeEigenvalues = useMemo(() => {
    if (analysis.kind !== 'distinct_real' || analysis.realPairs.length < 2) return false;
    const l1 = analysis.realPairs[0].value;
    const l2 = analysis.realPairs[1].value;
    const scale = Math.max(1, Math.abs(l1), Math.abs(l2));
    return Math.abs(Math.abs(l1) - Math.abs(l2)) <= 1e-4 * scale && l1 * l2 < 0;
  }, [analysis]);

  // Auto-step timer for power iteration
  useEffect(() => {
    if (!autoIter) return;
    const id = window.setInterval(() => {
      setStepK((prev) => {
        if (prev >= steps.length - 1) {
          setAutoIter(false);
          return prev;
        }
        return prev + 1;
      });
    }, 520);
    return () => window.clearInterval(id);
  }, [autoIter, steps.length]);

  // Smooth t: 0 -> 1 transform preview animation
  useEffect(() => {
    if (!previewPlaying) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let done = false;
      setPreviewT((prev) => {
        const next = prev + dt * 0.55;
        if (next >= 1) {
          done = true;
          return 1;
        }
        return next;
      });
      if (done) {
        setPreviewPlaying(false);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [previewPlaying]);

  const handleCustomPointerDown = useCallback(
    (info: Canvas2DPointerContext) => {
      if (pointerMode === 'place') {
        customDraggedRef.current = true;
        setV0({ x: info.world.x, y: info.world.y });
        return true;
      }
      const tipX = info.width / 2 + (v0.x - info.viewport.centerX) * info.viewport.scaleX;
      const tipY = info.height / 2 - (v0.y - info.viewport.centerY) * info.viewport.scaleY;
      const dist = Math.hypot(info.screen.x - tipX, info.screen.y - tipY);
      if (dist <= 18) {
        customDraggedRef.current = true;
        return true;
      }
      return false;
    },
    [pointerMode, v0],
  );

  const handleCustomPointerMove = useCallback((info: Canvas2DPointerContext) => {
    setV0({ x: info.world.x, y: info.world.y });
  }, []);

  const handleWrapperPointerDownCapture = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.target instanceof HTMLCanvasElement) {
        downPosRef.current = { x: e.clientX, y: e.clientY };
        customDraggedRef.current = false;
      } else {
        downPosRef.current = null;
      }
    },
    [],
  );

  const handleWrapperPointerUpCapture = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (
        !downPosRef.current ||
        !(e.target instanceof HTMLCanvasElement) ||
        customDraggedRef.current
      ) {
        downPosRef.current = null;
        return;
      }
      const travel = Math.hypot(
        e.clientX - downPosRef.current.x,
        e.clientY - downPosRef.current.y,
      );
      downPosRef.current = null;
      if (travel < 4) {
        const rect = e.target.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const world = screenToWorld(
          sx,
          sy,
          viewportRef.current,
          rect.width,
          rect.height,
        );
        setV0({ x: world.x, y: world.y });
      }
    },
    [],
  );

  const handleReset = useCallback(() => {
    setAutoIter(false);
    setPreviewPlaying(false);
    setPreviewT(0);
    setStepK(4);
    const p = EIGEN_PRESETS[0];
    setMatrix(cloneMatrix2(p.matrix));
    setDraft(matrixToDraft(p.matrix));
    setV0(p.defaultV0);
    handleViewportChange(DEFAULT_VIEWPORT);
  }, [handleViewportChange]);

  const handleCellChange = (r: number, c: number, raw: string) => {
    setDraft((prev) =>
      prev.map((row, ri) => row.map((cell, ci) => (ri === r && ci === c ? raw : cell))),
    );
    if (isCommitCandidate(raw)) {
      const val = Number(raw.trim());
      setMatrix((prev) => {
        const next = cloneMatrix2(prev);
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

  const previewMatrix = useMemo(
    () => interpolateFromIdentity2(matrix, previewT),
    [matrix, previewT],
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
      const bounds = getWorldBounds(vp, width, height);

      if (showGrid) {
        helpers.drawGrid({ showMinor: true });
      }
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      // Reference unit circle x^2 + y^2 = 1
      const originS = helpers.toScreen(0, 0);
      const unitRx = vp.scaleX;
      const unitRy = vp.scaleY;
      ctx.save();
      ctx.strokeStyle = theme.muted;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.ellipse(originS.x, originS.y, unitRx, unitRy, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Transform preview M(t) on unit circle when previewT > 0
      if (previewT > 1e-3) {
        const previewPts: Array<{ x: number; y: number }> = [];
        for (let i = 0; i <= 120; i++) {
          const theta = (i / 120) * Math.PI * 2;
          previewPts.push(
            applyMatrix2(previewMatrix, { x: Math.cos(theta), y: Math.sin(theta) }),
          );
        }
        helpers.drawPolyline(
          previewPts,
          theme.isDark ? 'rgba(192, 132, 252, 0.55)' : 'rgba(124, 58, 237, 0.45)',
          1.8,
          [4, 4],
          true,
        );
      }

      // Eigenvector invariant lines & unit vectors (when real eigenvalues exist)
      const diagRadius = Math.hypot(
        Math.max(Math.abs(bounds.xMin), Math.abs(bounds.xMax)),
        Math.max(Math.abs(bounds.yMin), Math.abs(bounds.yMax)),
      ) + 1;

      if (analysis.kind !== 'complex') {
        analysis.realPairs.forEach((pair, idx) => {
          const color = idx === 0 ? theme.accentRose : theme.accentEmerald;
          const vx = pair.vector.x;
          const vy = pair.vector.y;
          helpers.drawSegment(
            -vx * diagRadius,
            -vy * diagRadius,
            vx * diagRadius,
            vy * diagRadius,
            color,
            1.4,
            [6, 5],
          );

          drawSafeVector(helpers, 0, 0, vx, vy, color, 2.5, 9);
          helpers.drawLabel(
            `v${idx + 1} (λ=${pair.value.toFixed(2)})`,
            vx,
            vy,
            color,
            { offsetX: 8, offsetY: idx === 0 ? -12 : 12 },
          );

          // During transform preview, highlight M(t)v_i staying strictly on the invariant line
          if (previewT > 1e-3) {
            const mv = applyMatrix2(previewMatrix, pair.vector);
            drawSafeVector(helpers, 0, 0, mv.x, mv.y, color, 3.2, 10);
            helpers.drawPoint(mv.x, mv.y, color, 4.5);
          }
        });
      }

      // Complex spiral orbit (bounded and finite)
      if (analysis.kind === 'complex' && clampedK > 0) {
        const rawSlice = steps.slice(0, clampedK + 1);
        let maxRaw = 0;
        for (const s of rawSlice) {
          if (s.norm > maxRaw) maxRaw = s.norm;
        }
        const spiralScale = maxRaw > 3.2 ? 3.2 / maxRaw : 1;
        const scaledPts = rawSlice.map((s) => ({
          x: s.raw.x * spiralScale,
          y: s.raw.y * spiralScale,
        }));

        helpers.drawPolyline(scaledPts, theme.accentViolet, 2.1);
        for (let i = 1; i < scaledPts.length; i++) {
          const prev = scaledPts[i - 1];
          const curr = scaledPts[i];
          drawSafeVector(helpers, prev.x, prev.y, curr.x, curr.y, theme.accentViolet, 1.8, 7, 3.5);
          helpers.drawPoint(curr.x, curr.y, theme.accentViolet, 3.5);
        }
        if (rawSlice.length >= 2 && Math.hypot(rawSlice[0].raw.x, rawSlice[0].raw.y) > 0.08 && Math.hypot(rawSlice[1].raw.x, rawSlice[1].raw.y) > 0.08) {
          const a0 = Math.atan2(rawSlice[0].raw.y, rawSlice[0].raw.x);
          const a1 = Math.atan2(rawSlice[1].raw.y, rawSlice[1].raw.x);
          let stepAng = a1 - a0;
          while (stepAng > Math.PI) stepAng -= Math.PI * 2;
          while (stepAng < -Math.PI) stepAng += Math.PI * 2;
          if (Math.abs(stepAng) > 0.05) {
            drawWorldAngleArc(ctx, helpers, { x: 0, y: 0 }, scaledPts[0], scaledPts[1], theme.accentViolet, {
              radiusPx: 26,
              fill: 'rgba(124,58,237,0.14)',
              label: `θ = ${formatDegBadgeLabel(stepAng)}`,
            });
          }
        }
        if (spiralScale < 1) {
          helpers.drawScreenLabel(
            `螺旋轨道已按 ${spiralScale.toFixed(2)}× 等比缩放以保持在视野内`,
            16,
            24,
            theme.accentViolet,
            { font: '600 11px system-ui, sans-serif' },
          );
        }
      } else {
        // Real / general normalized power iteration trail
        const trail = steps.slice(0, clampedK + 1).map((s) => s.normalized);
        if (trail.length >= 2) {
          helpers.drawPolyline(trail, theme.accentAmber, 1.8, [3, 3]);
        }
        for (let i = 0; i < trail.length; i++) {
          const pt = trail[i];
          const alphaRadius = i === trail.length - 1 ? 5.5 : 3.5;
          helpers.drawPoint(
            pt.x,
            pt.y,
            i === 0 ? theme.accentCyan : theme.accentAmber,
            alphaRadius,
          );
        }
      }

      // Initial vector v0 (draggable handle)
      const v0Norm = Math.hypot(v0.x, v0.y);
      if (v0Norm > 1e-4) {
        drawSafeVector(helpers, 0, 0, v0.x, v0.y, theme.accentCyan, 2.5, 9);
        helpers.drawPoint(v0.x, v0.y, theme.accentCyan, 6);
        helpers.drawLabel(
          `v₀ (${v0.x.toFixed(2)}, ${v0.y.toFixed(2)})`,
          v0.x,
          v0.y,
          theme.accentCyan,
          { offsetX: 8, offsetY: -12 },
        );
      } else {
        helpers.drawPoint(0, 0, theme.accentCyan, 6);
        helpers.drawLabel('v₀ = 0', 0, 0, theme.accentCyan, { offsetX: 10, offsetY: -12 });
      }

      // Transform preview on v0: M(t) v0
      if (previewT > 1e-3 && v0Norm > 1e-4) {
        const mv0 = applyMatrix2(previewMatrix, v0);
        drawSafeVector(helpers, 0, 0, mv0.x, mv0.y, theme.primary, 2.6, 9);
        helpers.drawLabel(`M(t)v₀`, mv0.x, mv0.y, theme.primary, { offsetX: 8, offsetY: 12 });
      }

      // Current power iterate v_k (normalized direction)
      if (clampedK > 0) {
        const vk = currentStep.normalized;
        const drawn = drawSafeVector(
          helpers,
          0,
          0,
          vk.x,
          vk.y,
          theme.accentAmber,
          3.0,
          10,
          5.5,
        );
        if (drawn) {
          helpers.drawLabel(`v̂_${clampedK}`, vk.x, vk.y, theme.accentAmber, {
            offsetX: 10,
            offsetY: 12,
          });
        } else {
          helpers.drawLabel(`v_${clampedK} = 0`, 0, 0, theme.accentAmber, {
            offsetX: 10,
            offsetY: 14,
          });
        }
      }

      // Canvas warning badges
      if (hasEqualOppositeEigenvalues) {
        helpers.drawScreenLabel(
          '等模异号特征值 (|λ₁|=|λ₂|)：方向交替振荡，不收敛至单一轴',
          16,
          24,
          theme.accentAmber,
          { font: '600 11px system-ui, sans-serif' },
        );
      } else if (analysis.kind === 'complex' && analysis.complex) {
        const stabText =
          analysis.complex.stability === 'expanding'
            ? '发散螺旋 (|λ| > 1)'
            : analysis.complex.stability === 'decaying'
              ? '收敛螺旋 (|λ| < 1)'
              : '纯旋转中心 (|λ| = 1)';
        helpers.drawScreenLabel(
          `复特征值：无实特征方向 · ${stabText}`,
          16,
          height - 20,
          theme.accentViolet,
          { font: '600 11px system-ui, sans-serif' },
        );
      }
    },
    [
      analysis,
      clampedK,
      currentStep,
      hasEqualOppositeEigenvalues,
      previewMatrix,
      previewT,
      steps,
      v0,
    ],
  );

  return (
    <LabLayout
      canvas={
        <div
          className="h-full w-full"
          onPointerDownCapture={handleWrapperPointerDownCapture}
          onPointerUpCapture={handleWrapperPointerUpCapture}
        >
          <Canvas2D
            initialViewport={DEFAULT_VIEWPORT}
            viewport={viewport}
            onViewportChange={handleViewportChange}
            isDark={isDark}
            onDraw={onDraw}
            onCustomPointerDown={handleCustomPointerDown}
            onCustomPointerMove={handleCustomPointerMove}
            onReset={handleReset}
            testId="eigen-power-canvas"
            toolbarExtra={
              <div className="flex items-center gap-1 border-r border-[var(--border-subtle)] pr-1 mr-0.5">
                <button
                  type="button"
                  onClick={() => setPointerMode('place')}
                  title="点击/拖拽画布直接放置初始向量 v0"
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                    pointerMode === 'place'
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <MousePointerClick className="h-3.5 w-3.5" />
                  <span>设 v<sub>0</sub></span>
                </button>
                <button
                  type="button"
                  onClick={() => setPointerMode('pan')}
                  title="拖拽平移画布（点击空白处或拖动 v0 箭头可改向量）"
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                    pointerMode === 'pan'
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Move className="h-3.5 w-3.5" />
                  平移
                </button>
              </div>
            }
          />
        </div>
      }
      controls={
        <>
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">
              矩阵 A (2×2) · 画布点击或拖动端点可改 v<sub>0</sub>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {draft.map((row, r) =>
                row.map((val, c) => (
                  <input
                    key={`eig-${r}-${c}`}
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
            <div className="text-[11px] font-medium text-[var(--text-muted)]">特征结构预设</div>
            <div className="grid grid-cols-2 gap-1.5">
              {EIGEN_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.description}
                  onClick={() => {
                    setAutoIter(false);
                    setPreviewPlaying(false);
                    setPreviewT(0);
                    setStepK(4);
                    setMatrix(cloneMatrix2(preset.matrix));
                    setDraft(matrixToDraft(preset.matrix));
                    setV0(preset.defaultV0);
                  }}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-left text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]"
                >
                  {preset.name}
                </button>
              ))}
            </div>
          </div>

          <SliderControl
            id="eig-k"
            label="幂迭代步数"
            symbol="k"
            value={clampedK}
            min={0}
            max={Math.max(0, steps.length - 1)}
            step={1}
            valueLabel={`${clampedK} / ${Math.max(0, steps.length - 1)}`}
            accentColor="#d97706"
            onChange={(v) => {
              setAutoIter(false);
              setStepK(Math.round(v));
            }}
          />

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setAutoIter(false);
                setStepK((prev) => Math.min(steps.length - 1, prev + 1));
              }}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
            >
              <StepForward className="h-3.5 w-3.5" />
              单步幂迭代 (+1)
            </button>
            <button
              type="button"
              onClick={() => {
                if (!autoIter && clampedK >= steps.length - 1) {
                  setStepK(0);
                }
                setAutoIter((p) => !p);
              }}
              className={`inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                autoIter
                  ? 'bg-amber-600 text-white'
                  : 'bg-[var(--accent)] text-white hover:opacity-90'
              }`}
            >
              {autoIter ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {autoIter ? '暂停迭代' : '自动迭代'}
            </button>
          </div>

          <SliderControl
            id="eig-preview-t"
            label="不变方向预览 (I → A)"
            symbol="t"
            value={previewT}
            min={0}
            max={1}
            step={0.01}
            valueLabel={previewT.toFixed(2)}
            accentColor="#7c3aed"
            onChange={(v) => {
              setPreviewPlaying(false);
              setPreviewT(v);
            }}
          />

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setPreviewPlaying((prev) => {
                  if (!prev && previewT >= 0.999) {
                    setPreviewT(0);
                  }
                  return !prev;
                });
              }}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 py-1.5 text-xs font-semibold text-violet-700 transition hover:bg-violet-500/20 dark:text-violet-300"
            >
              {previewPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {previewPlaying ? '暂停变换预览' : '变换动画 (t: 0→1)'}
            </button>
            <button
              type="button"
              onClick={() => {
                setAutoIter(false);
                setStepK(0);
                setV0(EIGEN_PRESETS[0].defaultV0);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>重置 v<sub>0</sub></span>
            </button>
          </div>

          {hasEqualOppositeEigenvalues && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
              检测到 <MathFormula latex="|\lambda_1| = |\lambda_2|" /> 且符号相反：幂迭代方向会在两个对称角度间来回振荡，无法收敛到唯一方向。
            </div>
          )}
        </>
      }
      formulas={
        <>
          <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
            <MathFormula latex={`A = ${formatMatrix2Latex(matrix, 2)}`} displayMode />
          </div>

          {analysis.latexList.map((tex, idx) => (
            <div
              key={idx}
              className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs"
            >
              <MathFormula latex={tex} displayMode={idx === 0} />
            </div>
          ))}

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula
                latex={`R(v_{${clampedK}}) = ${currentStep.rayleighQuotient.toFixed(3)}`}
              />
            </div>
            <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula
                latex={
                  currentStep.angleDiffDeg === null
                    ? '\\Delta\\theta = \\text{—}'
                    : `\\Delta\\theta = ${formatDegAndRadLatex(degToRad(currentStep.angleDiffDeg), { degDecimals: 2 })}`
                }
              />
            </div>
          </div>

          <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
            <MathFormula
              latex={`\\operatorname{tr}(A) = ${analysis.trace.toFixed(2)},\\quad \\det(A) = ${analysis.det.toFixed(2)},\\quad \\Delta = ${analysis.discriminant.toFixed(2)}`}
            />
          </div>
        </>
      }
      intuition={
        <>
          <p>
            <strong>特征向量</strong>是矩阵变换下只伸缩不旋转的“不变轴”：在{' '}
            <MathFormula latex="t: 0 \to 1" /> 动画中，普通向量 <MathFormula latex="v_0" />{' '}
            会发生偏转，而 <MathFormula latex="\mathbf{v}_1, \mathbf{v}_2" />{' '}
            始终严格停留在各自虚线直线上，仅按 <MathFormula latex="\lambda_i" /> 倍率伸缩。
          </p>
          <p>
            <strong>幂迭代</strong>反复计算 <MathFormula latex="\hat{v}_{k+1} = A\hat{v}_k / \|A\hat{v}_k\|" />：
            当主特征值严格占优（<MathFormula latex="|\lambda_1| > |\lambda_2|" />）时，主分量每步放大倍比更高，方向迅速向主特征轴对齐；瑞利商{' '}
            <MathFormula latex="R(v_k) = \hat{v}_k^\top A \hat{v}_k" /> 则同步逼近 <MathFormula latex="\lambda_1" />。
          </p>
        </>
      }
    />
  );
}
