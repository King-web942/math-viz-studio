import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import type { DrawHelpers } from '../engines/canvas2d/draw';
import {
  FOURIER_WAVES,
  TAYLOR_FUNCTIONS,
  computeEpicycles,
  computeGibbsPeak,
  evaluateFourier,
  evaluateTaylor,
  formatTaylorPolynomialLatex,
  getFourierWave,
  getTaylorFunction,
  type FourierWaveId,
} from '../math/series';

type SeriesTab = 'taylor' | 'fourier';

const DEFAULT_FOURIER_VP: Viewport2D = {
  centerX: 0,
  centerY: 0,
  scaleX: 60,
  scaleY: 60,
};

function getTaylorViewport(fnId: string): Viewport2D {
  if (fnId === 'exp') {
    return { centerX: 0, centerY: 2.2, scaleX: 68, scaleY: 42 };
  }
  if (fnId === 'inv1mx') {
    return { centerX: 0, centerY: 1.0, scaleX: 95, scaleY: 54 };
  }
  if (fnId === 'ln1p') {
    return { centerX: 0.4, centerY: 0, scaleX: 92, scaleY: 72 };
  }
  return { centerX: 0, centerY: 0, scaleX: 54, scaleY: 72 };
}

export default function TaylorFourierLab() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<SeriesTab>('taylor');

  // --- Taylor state ---
  const [taylorId, setTaylorId] = useState<string>('sin');
  const taylorFn = useMemo(() => getTaylorFunction(taylorId), [taylorId]);
  const [x0, setX0] = useState<number>(taylorFn.defaultCenter);
  const [order, setOrder] = useState<number>(5);
  const [probeX, setProbeX] = useState<number>(1.8);
  const [taylorVp, setTaylorVp] = useState<Viewport2D>(() => getTaylorViewport('sin'));

  // --- Fourier state ---
  const [waveId, setWaveId] = useState<FourierWaveId>('square');
  const wave = useMemo(() => getFourierWave(waveId), [waveId]);
  const [numTerms, setNumTerms] = useState<number>(7);
  const [tPhase, setTPhase] = useState<number>(Math.PI / 3);
  const [playing, setPlaying] = useState<boolean>(false);
  const [gibbsZoom, setGibbsZoom] = useState<boolean>(false);

  // Fourier phase animation
  useEffect(() => {
    if (!playing || tab !== 'fourier') return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setTPhase((prev) => {
        const next = prev + dt * 1.15;
        return next > Math.PI * 2 ? next - Math.PI * 2 : next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, tab]);

  const handleSelectTaylorFn = useCallback((id: string) => {
    const next = getTaylorFunction(id);
    setTaylorId(id);
    setX0(next.defaultCenter);
    setProbeX(Math.min(next.xRange[1] - 0.3, Math.max(next.xRange[0] + 0.3, next.defaultCenter + 0.8)));
    setTaylorVp(getTaylorViewport(id));
  }, []);

  const handleResetTaylor = useCallback(() => {
    setX0(taylorFn.defaultCenter);
    setOrder(5);
    setProbeX(
      Math.min(
        taylorFn.xRange[1] - 0.3,
        Math.max(taylorFn.xRange[0] + 0.3, taylorFn.defaultCenter + 1.2),
      ),
    );
    setTaylorVp(getTaylorViewport(taylorFn.id));
  }, [taylorFn]);

  const handleResetFourier = useCallback(() => {
    setPlaying(false);
    setNumTerms(7);
    setTPhase(Math.PI / 3);
    setGibbsZoom(false);
  }, []);

  const radius = useMemo(() => taylorFn.radius(x0), [taylorFn, x0]);
  const fxProbe = useMemo(() => taylorFn.f(probeX), [taylorFn, probeX]);
  const pnProbe = useMemo(
    () => evaluateTaylor(taylorFn, x0, order, probeX),
    [taylorFn, x0, order, probeX],
  );
  const taylorError = Number.isFinite(fxProbe) ? Math.abs(fxProbe - pnProbe) : null;
  const taylorPolyLatex = useMemo(
    () => formatTaylorPolynomialLatex(taylorFn, x0, order, 5),
    [taylorFn, x0, order],
  );

  const gibbsPeak = useMemo(() => computeGibbsPeak(waveId, numTerms), [waveId, numTerms]);
  const fourierCurrentVal = useMemo(
    () => evaluateFourier(waveId, numTerms, tPhase),
    [waveId, numTerms, tPhase],
  );

  const drawTaylor = useCallback(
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

      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      // Shaded finite convergence band (x0 - R, x0 + R)
      if (radius !== null) {
        const leftBound = x0 - radius;
        const rightBound = x0 + radius;
        const sLeft = Math.max(0, helpers.toScreen(leftBound, 0).x);
        const sRight = Math.min(width, helpers.toScreen(rightBound, 0).x);
        if (sRight > sLeft) {
          ctx.save();
          ctx.fillStyle = theme.isDark
            ? 'rgba(52, 211, 153, 0.11)'
            : 'rgba(5, 150, 105, 0.08)';
          ctx.fillRect(sLeft, 0, sRight - sLeft, height);
          ctx.restore();
        }
        helpers.drawSegment(leftBound, bounds.yMin, leftBound, bounds.yMax, theme.accentRose, 1.5, [6, 4]);
        helpers.drawSegment(rightBound, bounds.yMin, rightBound, bounds.yMax, theme.accentRose, 1.5, [6, 4]);
        helpers.drawScreenLabel(
          `收敛区间 (${leftBound.toFixed(2)}, ${rightBound.toFixed(2)})`,
          Math.max(12, sLeft + 6),
          42,
          theme.accentRose,
          { font: '600 11px ui-monospace, monospace' },
        );
      }

      // Target function f(x)
      helpers.drawFunction(taylorFn.f, theme.primary, 2.7);

      // Taylor polynomial P_N(x) clipped against extreme divergence blowups
      helpers.drawFunction(
        (xv) => {
          const val = evaluateTaylor(taylorFn, x0, order, xv);
          return Math.abs(val) > 500 ? Number.NaN : val;
        },
        theme.accentAmber,
        2.5,
      );

      // Expansion point (x0, f(x0))
      const fx0 = taylorFn.f(x0);
      if (Number.isFinite(fx0)) {
        helpers.drawSegment(x0, bounds.yMin, x0, fx0, theme.muted, 1.1, [3, 4]);
        helpers.drawPoint(x0, fx0, theme.accentEmerald, 6);
        helpers.drawLabel(`x₀=${x0.toFixed(1)}`, x0, fx0, theme.accentEmerald, {
          offsetX: 8,
          offsetY: -12,
          font: '600 11px ui-monospace, monospace',
        });
      }

      // Probe point error segment
      if (Number.isFinite(fxProbe) && Number.isFinite(pnProbe)) {
        const clampedPn = Math.max(bounds.yMin - 2, Math.min(bounds.yMax + 2, pnProbe));
        helpers.drawSegment(probeX, fxProbe, probeX, clampedPn, theme.accentRose, 1.8, [4, 3]);
        helpers.drawPoint(probeX, fxProbe, theme.primary, 5);
        if (Math.abs(pnProbe) <= 50) {
          helpers.drawPoint(probeX, pnProbe, theme.accentAmber, 5);
        }
      }

      helpers.drawScreenLabel(
        `蓝色: 原函数 f(x) · 琥珀色: ${order} 阶泰勒多项式 P_${order}(x)`,
        14,
        20,
        theme.tickText,
        { font: '600 11px system-ui, sans-serif', bg: false },
      );
    },
    [taylorFn, x0, order, probeX, radius, fxProbe, pnProbe],
  );

  const drawFourier = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      _vp: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      const splitX = Math.max(220, Math.min(width * 0.39, 360));
      const circleCx = splitX * 0.5;
      const circleCy = height * 0.52;
      const unitR = Math.max(36, Math.min(splitX * 0.36, height * 0.32));

      // Divider
      ctx.save();
      ctx.strokeStyle = theme.gridMajor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(splitX, 14);
      ctx.lineTo(splitX, height - 14);
      ctx.stroke();
      ctx.restore();

      helpers.drawScreenLabel('旋转本轮矢量叠加', 14, 22, theme.tickText, {
        font: '600 11px system-ui, sans-serif',
        bg: false,
      });
      helpers.drawScreenLabel(
        gibbsZoom ? '波形面板 · 间断点局部放大（吉布斯过冲）' : `波形面板 · N = ${numTerms} 项叠加`,
        splitX + 18,
        22,
        theme.tickText,
        { font: '600 11px system-ui, sans-serif', bg: false },
      );

      // Left panel axes
      ctx.save();
      ctx.strokeStyle = theme.axis;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(16, circleCy);
      ctx.lineTo(splitX - 16, circleCy);
      ctx.moveTo(circleCx, 44);
      ctx.lineTo(circleCx, height - 22);
      ctx.stroke();
      ctx.restore();

      // Draw epicycles chain
      const links = computeEpicycles(waveId, numTerms, tPhase);
      for (const link of links) {
        const sx = circleCx + link.startX * unitR;
        const sy = circleCy - link.startY * unitR;
        const ex = circleCx + link.endX * unitR;
        const ey = circleCy - link.endY * unitR;
        const rPx = link.radius * unitR;

        if (rPx >= 1.2) {
          ctx.save();
          ctx.strokeStyle = theme.isDark ? 'rgba(148, 163, 184, 0.32)' : 'rgba(100, 116, 139, 0.32)';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        ctx.save();
        ctx.strokeStyle = link.order === 1 ? theme.accentCyan : theme.accentAmber;
        ctx.lineWidth = link.order <= 3 ? 2 : 1.3;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.restore();
      }

      const tip = links[links.length - 1] ?? { endX: 0, endY: 0 };
      const tipSx = circleCx + tip.endX * unitR;
      const tipSy = circleCy - tip.endY * unitR;

      ctx.save();
      ctx.beginPath();
      ctx.arc(tipSx, tipSy, 5, 0, Math.PI * 2);
      ctx.fillStyle = theme.accentRose;
      ctx.fill();
      ctx.strokeStyle = theme.background;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();

      // Right panel: waveform
      const waveLeft = splitX + 26;
      const waveRight = width - 20;
      const waveW = Math.max(120, waveRight - waveLeft);

      const tauMin = gibbsZoom ? wave.discontinuityT - 0.65 : -Math.PI;
      const tauMax = gibbsZoom ? wave.discontinuityT + 0.65 : Math.PI * 3;
      const yCenterWave = gibbsZoom && wave.idealGibbsPeak !== null ? 0.92 : 0;
      const waveScaleY = gibbsZoom ? unitR * 2.2 : unitR;
      const waveBaseY = circleCy;

      const toWaveX = (tau: number) => waveLeft + ((tau - tauMin) / (tauMax - tauMin)) * waveW;
      const toWaveY = (yv: number) => waveBaseY - (yv - yCenterWave) * waveScaleY;

      if (showGrid) {
        ctx.save();
        ctx.strokeStyle = theme.gridMinor;
        ctx.lineWidth = 1;
        for (let i = 0; i <= 8; i++) {
          const gx = waveLeft + (i / 8) * waveW;
          ctx.beginPath();
          ctx.moveTo(gx, 44);
          ctx.lineTo(gx, height - 22);
          ctx.stroke();
        }
        for (let yk = -2; yk <= 2; yk++) {
          const gy = toWaveY(yk * 0.5);
          if (gy < 44 || gy > height - 22) continue;
          ctx.beginPath();
          ctx.moveTo(waveLeft, gy);
          ctx.lineTo(waveRight, gy);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Waveform axes
      ctx.save();
      ctx.strokeStyle = theme.axis;
      ctx.lineWidth = 1.2;
      const zeroY = toWaveY(0);
      if (zeroY >= 44 && zeroY <= height - 22) {
        ctx.beginPath();
        ctx.moveTo(waveLeft, zeroY);
        ctx.lineTo(waveRight, zeroY);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(waveLeft, 44);
      ctx.lineTo(waveLeft, height - 22);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(waveLeft, 44, waveW, height - 66);
      ctx.clip();

      // Target wave (dashed muted)
      const samples = 420;
      ctx.strokeStyle = theme.muted;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      let prevTargetSy = 0;
      let penDown = false;
      for (let i = 0; i <= samples; i++) {
        const tau = tauMin + (i / samples) * (tauMax - tauMin);
        const sy = toWaveY(wave.target(tau));
        const sx = toWaveX(tau);
        if (!penDown || Math.abs(sy - prevTargetSy) > height * 0.45) {
          ctx.moveTo(sx, sy);
          penDown = true;
        } else {
          ctx.lineTo(sx, sy);
        }
        prevTargetSy = sy;
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Gibbs theoretical peak reference line when zoomed on discontinuous wave
      if (gibbsZoom && wave.idealGibbsPeak !== null) {
        const peakY = toWaveY(wave.idealGibbsPeak);
        ctx.strokeStyle = theme.accentRose;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(waveLeft, peakY);
        ctx.lineTo(waveRight, peakY);
        ctx.stroke();
        ctx.setLineDash([]);
        helpers.drawScreenLabel(
          `吉布斯理论峰值 ≈ ${wave.idealGibbsPeak.toFixed(3)}`,
          waveLeft + 10,
          Math.max(54, peakY - 11),
          theme.accentRose,
          { font: '600 11px ui-monospace, monospace' },
        );
      }

      // Partial sum S_N(t)
      ctx.strokeStyle = theme.primary;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const tau = tauMin + (i / samples) * (tauMax - tauMin);
        const sx = toWaveX(tau);
        const sy = toWaveY(evaluateFourier(waveId, numTerms, tau));
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.restore();

      // Horizontal projection line from epicycle tip to current phase point on waveform
      const wrappedT =
        tPhase < tauMin
          ? tPhase + Math.PI * 2
          : tPhase > tauMax
            ? tPhase - Math.PI * 2
            : tPhase;
      if (wrappedT >= tauMin && wrappedT <= tauMax) {
        const curSx = toWaveX(wrappedT);
        const curSy = toWaveY(tip.endY);
        if (curSy >= 44 && curSy <= height - 22) {
          if (!gibbsZoom) {
            ctx.save();
            ctx.strokeStyle = theme.accentRose;
            ctx.lineWidth = 1.3;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(tipSx, tipSy);
            ctx.lineTo(curSx, curSy);
            ctx.stroke();
            ctx.restore();
          }
          ctx.save();
          ctx.beginPath();
          ctx.arc(curSx, curSy, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = theme.accentRose;
          ctx.fill();
          ctx.strokeStyle = theme.background;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }
      }
    },
    [waveId, wave, numTerms, tPhase, gibbsZoom],
  );

  const gibbsOvershootPct =
    wave.idealGibbsPeak !== null ? ((gibbsPeak - 1) / 2) * 100 : null;

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setTab('taylor');
                }}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                  tab === 'taylor'
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                泰勒展开
              </button>
              <button
                type="button"
                onClick={() => setTab('fourier')}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                  tab === 'fourier'
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                傅里叶级数
              </button>
            </div>
            <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">
              {tab === 'taylor'
                ? '幂级数局部逼近与收敛半径边界'
                : '本轮矢量合成、频域衰减与吉布斯现象'}
            </span>
          </div>

          <div className="relative min-h-0 flex-1">
            {tab === 'taylor' ? (
              <Canvas2D
                initialViewport={getTaylorViewport(taylorFn.id)}
                viewport={taylorVp}
                onViewportChange={setTaylorVp}
                onReset={() => setTaylorVp(getTaylorViewport(taylorFn.id))}
                isDark={isDark}
                onDraw={drawTaylor}
                testId="taylor-canvas"
              />
            ) : (
              <Canvas2D
                initialViewport={DEFAULT_FOURIER_VP}
                isDark={isDark}
                allowPanZoom={false}
                showCoords={false}
                onDraw={drawFourier}
                onReset={handleResetFourier}
                testId="fourier-canvas"
                toolbarExtra={
                  <button
                    type="button"
                    onClick={() => setPlaying((p) => !p)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                      playing
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {playing ? '暂停' : '旋转'}
                  </button>
                }
              />
            )}
          </div>
        </div>
      }
      controls={
        tab === 'taylor' ? (
          <>
            <div className="grid grid-cols-3 gap-1.5">
              {TAYLOR_FUNCTIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTaylorFn(item.id)}
                  className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                    item.id === taylorFn.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {item.name}
                </button>
              ))}
            </div>

            <SliderControl
              id="taylor-x0"
              label="展开中心"
              symbol="x₀"
              value={x0}
              min={taylorFn.centerRange[0]}
              max={taylorFn.centerRange[1]}
              step={0.1}
              valueLabel={x0.toFixed(1)}
              accentColor="#059669"
              onChange={setX0}
            />

            <SliderControl
              id="taylor-order"
              label="展开阶数"
              symbol="N"
              value={order}
              min={0}
              max={15}
              step={1}
              valueLabel={`${order}`}
              accentColor="#d97706"
              onChange={setOrder}
            />

            <SliderControl
              id="taylor-probe"
              label="探测点"
              symbol="x"
              value={probeX}
              min={taylorFn.xRange[0]}
              max={taylorFn.xRange[1]}
              step={0.05}
              valueLabel={probeX.toFixed(2)}
              accentColor="#2563eb"
              onChange={setProbeX}
            />

            <button
              type="button"
              onClick={handleResetTaylor}
              className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重置泰勒参数
            </button>
          </>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-1.5">
              {FOURIER_WAVES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setWaveId(item.id)}
                  className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                    item.id === waveId
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {item.name}
                </button>
              ))}
            </div>

            <SliderControl
              id="fourier-terms"
              label="谐波项数"
              symbol="N"
              value={numTerms}
              min={1}
              max={30}
              step={1}
              valueLabel={`${numTerms}`}
              accentColor="#2563eb"
              onChange={setNumTerms}
            />

            <SliderControl
              id="fourier-t"
              label="相位角"
              symbol="t"
              value={tPhase}
              min={0}
              max={Math.PI * 2}
              step={0.02}
              valueLabel={tPhase.toFixed(2)}
              accentColor="#e11d48"
              minLabel="0"
              maxLabel="2π"
              onChange={(val) => {
                setPlaying(false);
                setTPhase(val);
              }}
            />

            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={gibbsZoom}
                onChange={(e) => setGibbsZoom(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent)]"
              />
              <span>放大间断点（吉布斯现象）</span>
            </label>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  playing
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {playing ? '暂停旋转' : '播放旋转'}
              </button>
              <button
                type="button"
                onClick={handleResetFourier}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重置
              </button>
            </div>
          </>
        )
      }
      formulas={
        tab === 'taylor' ? (
          <>
            <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={`f(x) = ${taylorFn.latex}`} displayMode />
              <MathFormula latex={taylorPolyLatex} displayMode />
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
              <MathFormula
                latex={
                  radius === null
                    ? 'R = +\\infty\\ \\text{（全实轴收敛）}'
                    : `R = ${radius.toFixed(2)},\\quad \\text{收敛域 } (${(x0 - radius).toFixed(2)}, ${(x0 + radius).toFixed(2)})`
                }
              />
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
              {taylorError !== null ? (
                <MathFormula
                  latex={`|f(${probeX.toFixed(2)}) - P_{${order}}(${probeX.toFixed(2)})| = ${
                    taylorError > 1000 ? taylorError.toExponential(2) : taylorError.toFixed(5)
                  }`}
                />
              ) : (
                <span className="text-[var(--text-muted)]">探测点位于 f(x) 定义域外</span>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={wave.formulaLatex} displayMode />
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
              <MathFormula
                latex={`S_{${numTerms}}(${tPhase.toFixed(2)}) = ${fourierCurrentVal.toFixed(4)}`}
              />
            </div>
            {wave.idealGibbsPeak !== null && gibbsOvershootPct !== null ? (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-700 dark:text-rose-300">
                <div className="font-semibold">
                  吉布斯峰值 ≈ {gibbsPeak.toFixed(4)}（过冲约 {gibbsOvershootPct.toFixed(2)}%）
                </div>
                <div className="mt-0.5 text-[11px] opacity-90">
                  理论极限峰值 ≈ {wave.idealGibbsPeak.toFixed(4)}（占跳变高度 2 的 8.95%）。
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                连续三角波无吉布斯过冲（当前峰值 ≈ {gibbsPeak.toFixed(4)}）
              </div>
            )}
          </>
        )
      }
      intuition={
        tab === 'taylor' ? (
          <>
            <p>{taylorFn.note}</p>
            <p>
              当存在有限收敛半径 <MathFormula latex="R" /> 时，即使把阶数 <MathFormula latex="N" /> 拉到最大，
              收敛区间外的多项式仍会剧烈甩飞，体现了复平面最近奇点对实轴幂级数的“距离锁定”。
            </p>
          </>
        ) : (
          <>
            <p>{wave.note}</p>
            <p>
              左侧旋转的圆链对应不同频率谐波的矢量和，末端的纵坐标投影到右侧即为傅里叶部分和波形 <MathFormula latex="S_N(t)" />。
            </p>
          </>
        )
      }
    />
  );
}
