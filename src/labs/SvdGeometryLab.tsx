import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import type { Viewport2D } from '../engines/canvas2d/coordinate';
import type { DrawHelpers } from '../engines/canvas2d/draw';
import { drawWorldAngleArc } from '../engines/canvas2d/geometryDraw';
import {
  applyMatrix2,
  formatMatrix2Latex,
  type Matrix2,
} from '../math/linearTransform';
import { formatDegAndRadLatex, formatDegBadgeLabel } from '../math/angleFormat';
import {
  SVD_PRESETS,
  computeSvd2x2,
  evaluateSvdStageMatrix,
} from '../math/svd';

const DEFAULT_VIEWPORT: Viewport2D = {
  centerX: 0,
  centerY: 0,
  scaleX: 78,
  scaleY: 78,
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
  lineWidth = 2.6,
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

export default function SvdGeometryLab() {
  const { isDark } = useTheme();
  const [matrix, setMatrix] = useState<Matrix2>(() =>
    cloneMatrix2(SVD_PRESETS[0].matrix),
  );
  const [draft, setDraft] = useState<string[][]>(() =>
    matrixToDraft(SVD_PRESETS[0].matrix),
  );
  const [progress, setProgress] = useState<number>(3);
  const [playing, setPlaying] = useState<boolean>(false);
  const [rank1Only, setRank1Only] = useState<boolean>(false);

  const svd = useMemo(() => computeSvd2x2(matrix), [matrix]);
  const currentMatrix = useMemo(
    () => evaluateSvdStageMatrix(svd, progress, rank1Only),
    [svd, progress, rank1Only],
  );

  // Smooth p: 0 -> 3 timeline animation
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let done = false;
      setProgress((prev) => {
        const next = prev + dt * 0.72;
        if (next >= 3) {
          done = true;
          return 3;
        }
        return next;
      });
      if (done) {
        setPlaying(false);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing]);

  const handleTogglePlay = useCallback(() => {
    setPlaying((prev) => {
      if (!prev && progress >= 2.999) {
        setProgress(0);
      }
      return !prev;
    });
  }, [progress]);

  const handleReset = useCallback(() => {
    setPlaying(false);
    setProgress(3);
    setRank1Only(false);
    const p = SVD_PRESETS[0];
    setMatrix(cloneMatrix2(p.matrix));
    setDraft(matrixToDraft(p.matrix));
  }, []);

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

  const onDraw = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      vp: Viewport2D,
      helpers: DrawHelpers,
      _width: number,
      _height: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;

      if (showGrid) {
        helpers.drawGrid({ showMinor: true });
      }
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      // Reference unit circle x^2 + y^2 = 1
      const originS = helpers.toScreen(0, 0);
      ctx.save();
      ctx.strokeStyle = theme.muted;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.ellipse(originS.x, originS.y, vp.scaleX, vp.scaleY, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Input right-singular basis vectors v1, v2 on unit circle (muted)
      const v1 = { x: svd.V[0][0], y: svd.V[1][0] };
      const v2 = { x: svd.V[0][1], y: svd.V[1][1] };
      if (progress < 0.99) {
        drawSafeVector(helpers, 0, 0, v1.x, v1.y, theme.muted, 1.5, 7);
        drawSafeVector(helpers, 0, 0, v2.x, v2.y, theme.muted, 1.5, 7);
        helpers.drawLabel('v₁', v1.x, v1.y, theme.secondary, { offsetX: 6, offsetY: -10 });
        helpers.drawLabel('v₂', v2.x, v2.y, theme.secondary, { offsetX: 6, offsetY: 10 });
      }

      // When rank1Only is enabled, render faint ghost ellipse of full A for comparison
      if (rank1Only) {
        const ghostPts: Array<{ x: number; y: number }> = [];
        for (let i = 0; i <= 180; i++) {
          const theta = (i / 180) * Math.PI * 2;
          ghostPts.push(
            applyMatrix2(matrix, { x: Math.cos(theta), y: Math.sin(theta) }),
          );
        }
        helpers.drawPolyline(ghostPts, theme.muted, 1.5, [4, 4], true);
      }

      // Current transformed unit circle M(p)
      const curvePts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= 180; i++) {
        const theta = (i / 180) * Math.PI * 2;
        curvePts.push(
          applyMatrix2(currentMatrix, { x: Math.cos(theta), y: Math.sin(theta) }),
        );
      }

      const s2Eff = rank1Only ? 0 : svd.sigma[1];
      const isCollapsed = (progress >= 1.999 && s2Eff <= 1e-4) || svd.sigma[0] <= 1e-4;

      if (curvePts.length >= 3) {
        ctx.save();
        ctx.beginPath();
        const first = helpers.toScreen(curvePts[0].x, curvePts[0].y);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < curvePts.length; i++) {
          const p = helpers.toScreen(curvePts[i].x, curvePts[i].y);
          ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.fillStyle = isCollapsed
          ? theme.isDark
            ? 'rgba(245, 158, 11, 0.2)'
            : 'rgba(217, 119, 6, 0.16)'
          : theme.isDark
            ? 'rgba(59, 130, 246, 0.18)'
            : 'rgba(37, 99, 235, 0.14)';
        if (!isCollapsed) {
          ctx.fill();
        }
        ctx.strokeStyle = isCollapsed ? theme.accentAmber : theme.primary;
        ctx.lineWidth = isCollapsed ? 3 : 2.4;
        ctx.stroke();
        ctx.restore();
      }

      // Transformed principal axes w1 = M(p) v1, w2 = M(p) v2 (strict zero-vector guards!)
      const w1 = applyMatrix2(currentMatrix, v1);
      const w2 = applyMatrix2(currentMatrix, v2);
      const w1Norm = Math.hypot(w1.x, w1.y);
      const w2Norm = Math.hypot(w2.x, w2.y);

      const drawn1 = drawSafeVector(helpers, 0, 0, w1.x, w1.y, theme.accentRose, 2.8, 10);
      if (drawn1 && ((progress > 0.05 && progress < 1.05) || (progress > 2.05 && progress <= 3.0))) {
        const srcVec = progress < 1.05 ? v1 : applyMatrix2(evaluateSvdStageMatrix(svd, 2), v1);
        if (Math.hypot(srcVec.x, srcVec.y) > 0.08 && w1Norm > 0.08) {
          let dAng = Math.atan2(w1.y, w1.x) - Math.atan2(srcVec.y, srcVec.x);
          while (dAng > Math.PI) dAng -= Math.PI * 2;
          while (dAng < -Math.PI) dAng += Math.PI * 2;
          if (Math.abs(dAng) > (2 * Math.PI) / 180) {
            drawWorldAngleArc(ctx, helpers, { x: 0, y: 0 }, srcVec, w1, theme.accentAmber, {
              radiusPx: 26,
              fill: 'rgba(217,119,6,0.12)',
              label: `${progress < 1.05 ? 'Vᵀ' : 'U'} ${formatDegBadgeLabel(dAng)}`,
            });
          }
        }
      }
      if (drawn1) {
        const label1 =
          progress >= 1.9
            ? `σ₁ u₁ (${w1Norm.toFixed(2)})`
            : progress >= 1.0
              ? `M(p)v₁ (${w1Norm.toFixed(2)})`
              : 'Vᵀv₁';
        helpers.drawLabel(label1, w1.x, w1.y, theme.accentRose, {
          offsetX: 8,
          offsetY: -12,
        });
      } else {
        helpers.drawLabel('σ₁ ≈ 0', 0, 0, theme.accentRose, { offsetX: 10, offsetY: -12 });
      }

      const drawn2 = drawSafeVector(helpers, 0, 0, w2.x, w2.y, theme.accentEmerald, 2.8, 10);
      if (drawn2) {
        const label2 =
          progress >= 1.9
            ? `σ₂ u₂ (${w2Norm.toFixed(2)})`
            : progress >= 1.0
              ? `M(p)v₂ (${w2Norm.toFixed(2)})`
              : 'Vᵀv₂';
        helpers.drawLabel(label2, w2.x, w2.y, theme.accentEmerald, {
          offsetX: 8,
          offsetY: 12,
        });
      } else {
        helpers.drawLabel(
          rank1Only ? 'σ₂ → 0 (低秩截断)' : 'σ₂ ≈ 0',
          0,
          0,
          theme.accentAmber,
          { offsetX: 10, offsetY: 14 },
        );
      }

      // Stage annotation banner on canvas
      const stageLabel =
        progress <= 1
          ? `第 1 步 (Vᵀ 旋转): p = ${progress.toFixed(2)}`
          : progress <= 2
            ? `第 2 步 (Σ 轴向缩放): p = ${progress.toFixed(2)}`
            : svd.detU < 0
              ? `第 3 步 (U 旋转 + 镜像反射): p = ${progress.toFixed(2)}`
              : `第 3 步 (U 旋转对齐): p = ${progress.toFixed(2)}`;
      helpers.drawScreenLabel(stageLabel, 16, 24, theme.primary, {
        font: '600 12px system-ui, sans-serif',
      });
    },
    [currentMatrix, matrix, progress, rank1Only, svd],
  );

  const stageIndex = progress <= 1 ? 1 : progress <= 2 ? 2 : 3;
  const sigmaMatrix: Matrix2 = [
    [svd.sigma[0], 0],
    [0, rank1Only ? 0 : svd.sigma[1]],
  ];

  return (
    <LabLayout
      canvas={
        <Canvas2D
          initialViewport={DEFAULT_VIEWPORT}
          isDark={isDark}
          onDraw={onDraw}
          onReset={handleReset}
          testId="svd-geometry-canvas"
          toolbarExtra={
            <button
              type="button"
              onClick={handleTogglePlay}
              title={playing ? '暂停三步动画' : '播放三步 SVD 动画'}
              aria-label={playing ? '暂停三步动画' : '播放三步 SVD 动画'}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                playing
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? '暂停' : '播放'}
            </button>
          }
        />
      }
      controls={
        <>
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">目标矩阵 A (2×2)</div>
            <div className="grid grid-cols-2 gap-1.5">
              {draft.map((row, r) =>
                row.map((val, c) => (
                  <input
                    key={`svd-${r}-${c}`}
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
            <div className="text-[11px] font-medium text-[var(--text-muted)]">分解场景预设</div>
            <div className="flex flex-wrap gap-1.5">
              {SVD_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.description}
                  onClick={() => {
                    setPlaying(false);
                    setMatrix(cloneMatrix2(preset.matrix));
                    setDraft(matrixToDraft(preset.matrix));
                    setProgress(3);
                  }}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]"
                >
                  {preset.name}
                </button>
              ))}
            </div>
          </div>

          {/* Segmented 3-step stage pills */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">SVD 三步几何分解</div>
            <div className="grid grid-cols-3 gap-1">
              {[
                { step: 1, label: '0→1: Vᵀ 旋转', target: 1 },
                { step: 2, label: '1→2: Σ 缩放', target: 2 },
                {
                  step: 3,
                  label: svd.detU < 0 ? '2→3: U 含反射' : '2→3: U 旋转',
                  target: 3,
                },
              ].map((pill) => (
                <button
                  key={pill.step}
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setProgress(pill.target);
                  }}
                  className={`rounded-lg border px-1.5 py-1.5 text-[10px] font-semibold transition ${
                    stageIndex === pill.step
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          <SliderControl
            id="svd-progress"
            label="分解阶段进度"
            symbol="p"
            value={progress}
            min={0}
            max={3}
            step={0.01}
            valueLabel={progress.toFixed(2)}
            accentColor="#2563eb"
            minLabel="0 (I)"
            maxLabel="3 (UΣVᵀ)"
            onChange={(v) => {
              setPlaying(false);
              setProgress(v);
            }}
          />

          <div className="grid grid-cols-4 gap-1">
            {[
              { label: '重置', val: 0 },
              { label: '第1步', val: 1 },
              { label: '第2步', val: 2 },
              { label: '第3步', val: 3 },
            ].map((btn) => (
              <button
                key={btn.label}
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setProgress(btn.val);
                }}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
              >
                {btn.label}
              </button>
            ))}
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={rank1Only}
              onChange={(e) => setRank1Only(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
            />
            <span>低秩近似（置零较小奇异值 <MathFormula latex="\sigma_2 \to 0" />）</span>
          </label>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleTogglePlay}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? '暂停动画' : '播放全过程 (0 → 3)'}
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
        </>
      }
      formulas={
        <>
          <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
            <MathFormula
              latex={`A = U\\Sigma V^\\top = ${formatMatrix2Latex(svd.U, 2)} ${formatMatrix2Latex(sigmaMatrix, 2)} ${formatMatrix2Latex(svd.VT, 2)}`}
              displayMode
            />
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula latex={`\\sigma_1 = ${svd.sigma[0].toFixed(3)}`} />
            </div>
            <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula
                latex={`\\sigma_2 = ${svd.sigma[1].toFixed(3)}${rank1Only ? '\\to 0' : ''}`}
              />
            </div>
            <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula
                latex={
                  svd.conditionNumber === null
                    ? '\\kappa(A) = \\infty'
                    : `\\kappa(A) = \\frac{\\sigma_1}{\\sigma_2} = ${svd.conditionNumber.toFixed(2)}`
                }
              />
            </div>
            <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula latex={`\\operatorname{rank}(A) = ${svd.rank}`} />
            </div>
            <div className="col-span-2 max-w-full overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 space-y-0.5">
              <MathFormula
                latex={`\\theta_{V^\\top} = ${formatDegAndRadLatex(svd.thetaVT, { degDecimals: 1 })}`}
              />
              <div>
                <MathFormula
                  latex={`\\theta_U = ${formatDegAndRadLatex(svd.thetaU, { degDecimals: 1 })}`}
                />
              </div>
            </div>
          </div>

          {rank1Only && (
            <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
              <div className="max-w-full overflow-x-auto">
                <MathFormula
                  latex={`A_1 = \\sigma_1 \\mathbf{u}_1 \\mathbf{v}_1^\\top = ${formatMatrix2Latex(svd.rank1Matrix, 2)}`}
                  displayMode
                />
              </div>
              <div className="max-w-full overflow-x-auto">
                <MathFormula
                  latex={`\\|A - A_1\\|_F = \\sigma_2 = ${svd.rank1Error.toFixed(3)},\\quad \\text{保留能量 } ${(svd.energyRatio * 100).toFixed(1)}\\%`}
                />
              </div>
            </div>
          )}
        </>
      }
      intuition={
        <>
          <p>
            <strong>奇异值分解</strong>指出任意二维线性变换 <MathFormula latex="A = U\Sigma V^\top" />{' '}
            都可拆解为三步纯几何动作：先用正交矩阵 <MathFormula latex="V^\top" />{' '}
            将输入圆旋转至主奇异轴方向，再用对角阵 <MathFormula latex="\Sigma" />{' '}
            沿两正交轴独立拉伸 <MathFormula latex="\sigma_1, \sigma_2" /> 倍，最后用{' '}
            <MathFormula latex="U" /> 旋转（或含反射）至输出椭圆姿态。
          </p>
          <p>
            勾选<strong>低秩近似</strong>置零 <MathFormula latex="\sigma_2" /> 后，输出椭圆被压扁为沿着{' '}
            <MathFormula latex="\mathbf{u}_1" /> 方向的一维线段 <MathFormula latex="A_1" />，它是在 Frobenius 范数下最接近原矩阵的秩-1 压缩。
          </p>
        </>
      }
    />
  );
}
