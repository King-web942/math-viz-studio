import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import type { DrawHelpers } from '../engines/canvas2d/draw';
import { degToRad, formatDegAndRadLatex, formatDegBadgeLabel, radToDeg } from '../math/angleFormat';
import {
  computeConicGeometry,
  computeConicVerification,
  sampleConicBranches,
} from '../math/conics';

const DEFAULT_VIEWPORT: Viewport2D = {
  centerX: 0.4,
  centerY: 0,
  scaleX: 54,
  scaleY: 54,
};

const E_PRESETS: Array<{ label: string; value: number }> = [
  { label: '圆 (0)', value: 0 },
  { label: '椭圆 (0.6)', value: 0.6 },
  { label: '抛物线 (1)', value: 1.0 },
  { label: '双曲线 (1.5)', value: 1.5 },
];

export default function ConicEccentricityLab() {
  const { isDark } = useTheme();
  const [eccentricity, setEccentricity] = useState<number>(0.6);
  const [semiLatus, setSemiLatus] = useState<number>(1.8);
  const [pointAngle, setPointAngle] = useState<number>(Math.PI / 3);
  const [showDirectrix, setShowDirectrix] = useState<boolean>(true);
  const [showAsymptotes, setShowAsymptotes] = useState<boolean>(true);
  const [showVerification, setShowVerification] = useState<boolean>(true);
  const [playing, setPlaying] = useState<boolean>(false);

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setPointAngle((prev) => {
        const next = prev + dt * 0.85;
        return next > Math.PI ? next - Math.PI * 2 : next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing]);

  const conic = useMemo(
    () => computeConicGeometry(semiLatus, eccentricity),
    [semiLatus, eccentricity],
  );

  const branches = useMemo(
    () => sampleConicBranches(semiLatus, eccentricity, 48, 720),
    [semiLatus, eccentricity],
  );

  const verification = useMemo(
    () => computeConicVerification(semiLatus, eccentricity, pointAngle),
    [semiLatus, eccentricity, pointAngle],
  );

  const onDraw = useCallback(
    (
      _ctx: CanvasRenderingContext2D,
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

      // Directrix x = -p/e
      if (showDirectrix && conic.directrixX !== null) {
        helpers.drawSegment(
          conic.directrixX,
          bounds.yMin - 2,
          conic.directrixX,
          bounds.yMax + 2,
          theme.accentAmber,
          1.8,
          [6, 5],
        );
        helpers.drawLabel(
          `准线 x = ${conic.directrixX.toFixed(2)}`,
          conic.directrixX,
          bounds.yMax - 0.55,
          theme.accentAmber,
          { offsetX: 6, offsetY: 12, font: '600 11px system-ui, sans-serif' },
        );
      }

      // Asymptotes for hyperbola
      if (showAsymptotes && conic.asymptoteSlope !== null && conic.center) {
        const cx = conic.center.x;
        const slope = conic.asymptoteSlope;
        helpers.drawFunction((x) => slope * (x - cx), theme.accentViolet, 1.5, {
          dash: [6, 5],
          samples: 20,
        });
        helpers.drawFunction((x) => -slope * (x - cx), theme.accentViolet, 1.5, {
          dash: [6, 5],
          samples: 20,
        });
      }

      // Conic curve branch(es)
      for (const branch of branches) {
        helpers.drawPolyline(branch, theme.primary, 2.8);
      }

      // Center & second focus
      if (conic.center && conic.kind !== 'circle') {
        helpers.drawPoint(conic.center.x, conic.center.y, theme.secondary, 4);
        helpers.drawLabel('C', conic.center.x, conic.center.y, theme.secondary, {
          offsetX: 6,
          offsetY: 13,
          font: '600 11px ui-monospace, monospace',
        });
      }

      if (conic.focus2) {
        helpers.drawPoint(conic.focus2.x, conic.focus2.y, theme.accentCyan, 5);
        helpers.drawLabel('F₂', conic.focus2.x, conic.focus2.y, theme.accentCyan, {
          offsetX: 6,
          offsetY: -12,
          font: '600 11px system-ui, sans-serif',
        });
      }

      // Vertices
      for (const v of conic.vertices) {
        helpers.drawPoint(v.x, v.y, theme.primary, 3.8);
      }

      // Primary focus F1 at origin
      helpers.drawPoint(conic.focus1.x, conic.focus1.y, theme.accentRose, 6);
      helpers.drawLabel('F₁(0,0)', conic.focus1.x, conic.focus1.y, theme.accentRose, {
        offsetX: 8,
        offsetY: 14,
        font: '600 11px system-ui, sans-serif',
      });

      // Dynamic verification segments PF1 and PH
      if (showVerification && verification) {
        const pt = verification.point;
        const inRange =
          Math.abs(pt.x - viewport.centerX) < (width / viewport.scaleX) * 1.6 &&
          Math.abs(pt.y - viewport.centerY) < (height / viewport.scaleY) * 1.6;

        if (inRange) {
          helpers.drawSegment(0, 0, pt.x, pt.y, theme.accentRose, 2, [4, 3]);
          helpers.drawLabel(
            `|PF₁|=${verification.distFocus.toFixed(2)}`,
            pt.x * 0.5,
            pt.y * 0.5,
            theme.accentRose,
            { offsetX: 6, offsetY: -8, font: '600 11px ui-monospace, monospace' },
          );

          if (conic.directrixX !== null && verification.distDirectrix !== null) {
            const hx = conic.directrixX;
            const hy = pt.y;
            helpers.drawSegment(pt.x, pt.y, hx, hy, theme.accentAmber, 2, [4, 3]);
            helpers.drawPoint(hx, hy, theme.accentAmber, 4.5);
            helpers.drawLabel('H', hx, hy, theme.accentAmber, {
              offsetX: -14,
              offsetY: -8,
              font: '600 11px ui-monospace, monospace',
            });
            helpers.drawLabel(
              `|PH|=${verification.distDirectrix.toFixed(2)}`,
              (pt.x + hx) * 0.5,
              hy,
              theme.accentAmber,
              { offsetX: 0, offsetY: -12, align: 'center', font: '600 11px ui-monospace, monospace' },
            );
          }

          helpers.drawPoint(pt.x, pt.y, theme.accentEmerald, 6.2);
          helpers.drawLabel('P', pt.x, pt.y, theme.accentEmerald, {
            offsetX: 9,
            offsetY: -10,
            font: '700 12px system-ui, sans-serif',
          });
        }
      }
    },
    [branches, conic, showAsymptotes, showDirectrix, showVerification, verification],
  );

  const badgeClass =
    conic.kind === 'circle'
      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
      : conic.kind === 'ellipse'
        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
        : conic.kind === 'parabola'
          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
          : 'bg-violet-500/15 text-violet-700 dark:text-violet-300';

  return (
    <LabLayout
      canvas={
        <Canvas2D
          initialViewport={DEFAULT_VIEWPORT}
          isDark={isDark}
          onDraw={onDraw}
          testId="conic-canvas-container"
          toolbarExtra={
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              title={playing ? '暂停动点' : '演示动点 P'}
              aria-label={playing ? '暂停动点' : '演示动点 P'}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                playing
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? '暂停' : '动点'}
            </button>
          }
        />
      }
      controls={
        <>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">当前曲线类型</span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}>
              {conic.label}
            </span>
          </div>

          <SliderControl
            id="conic-e"
            label="离心率"
            symbol="e"
            value={eccentricity}
            min={0}
            max={2.5}
            step={0.01}
            valueLabel={eccentricity.toFixed(2)}
            accentColor="#2563eb"
            minLabel="0 (圆)"
            maxLabel="2.5 (双曲线)"
            onChange={setEccentricity}
          />

          <div className="grid grid-cols-2 gap-1.5">
            {E_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setEccentricity(preset.value)}
                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                  Math.abs(eccentricity - preset.value) < 0.015
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <SliderControl
            id="conic-p"
            label="半通径参数"
            symbol="p = ed"
            value={semiLatus}
            min={0.8}
            max={3.0}
            step={0.05}
            valueLabel={semiLatus.toFixed(2)}
            accentColor="#d97706"
            onChange={setSemiLatus}
          />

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
            onCommitEdit={(deg) => {
              setPlaying(false);
              setPointAngle(degToRad(deg));
            }}
            onCommitPiRad={(rad) => {
              setPlaying(false);
              setPointAngle(Math.max(-Math.PI, Math.min(Math.PI, rad)));
            }}
            valueExtra={
              <MathFormula
                latex={formatDegAndRadLatex(pointAngle, { degDecimals: 0 })}
                className="text-[11px]"
              />
            }
            accentColor="#059669"
            minLabel="-π"
            maxLabel="π"
            onChange={(v) => {
              setPlaying(false);
              setPointAngle(v);
            }}
          />

          <div className="space-y-1.5 pt-1 text-xs text-[var(--text-secondary)]">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={showDirectrix}
                onChange={(e) => setShowDirectrix(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              显示准线 <span className="font-mono text-[11px] text-[var(--text-muted)]">x = -p/e</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={showAsymptotes}
                onChange={(e) => setShowAsymptotes(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              显示双曲线渐近线
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={showVerification}
                onChange={(e) => setShowVerification(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>显示 |PF<sub>1</sub>| / |PH| 验证线段</span>
            </label>
          </div>
        </>
      }
      formulas={
        <>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
            <MathFormula
              latex={`r(\\theta) = \\frac{${semiLatus.toFixed(2)}}{1 - ${eccentricity.toFixed(2)}\\cos\\theta}`}
              displayMode
            />
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
            <MathFormula latex={conic.cartesianLatex} displayMode />
          </div>
          {verification && verification.ratio !== null && verification.distDirectrix !== null ? (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
              <MathFormula
                latex={`\\frac{|PF_1|}{|PH|} = \\frac{${verification.distFocus.toFixed(2)}}{${verification.distDirectrix.toFixed(2)}} = ${verification.ratio.toFixed(3)}`}
              />
            </div>
          ) : (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs text-[var(--text-secondary)]">
              {conic.kind === 'circle'
                ? <>e = 0 时准线位于无穷远处，曲线为以 F<sub>1</sub> 为圆心、半径为 p 的圆。</>
                : '当前动点接近渐近方向，请微调极角 θ 观察有限验证线段。'}
            </div>
          )}
          {conic.asymptoteSlope !== null && conic.center && (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
              <MathFormula
                latex={`y = \\pm ${conic.asymptoteSlope.toFixed(2)}\\left(x + ${(-conic.center.x).toFixed(2)}\\right)`}
              />
            </div>
          )}
        </>
      }
      intuition={
        <>
          <p>
            采用恒定半通径 <MathFormula latex="p = ed" /> 参数化，可避免 <MathFormula latex="e=0" /> 时图形退化为单点，
            使 <strong>圆 → 椭圆 → 抛物线 → 双曲线</strong> 呈现连续丝滑演化。
          </p>
          <p>
            无论曲线位于哪一支，任意动点到焦点距离 <MathFormula latex="|PF_1|" /> 与到准线垂距 <MathFormula latex="|PH|" /> 之比恒等于离心率 <MathFormula latex="e" />。
          </p>
        </>
      }
    />
  );
}
