import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D, type Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import type { Viewport2D } from '../engines/canvas2d/coordinate';
import { createDrawHelpers, MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import {
  drawDraggableHandle,
  drawWorldAngleArc,
  drawWorldInfiniteLine,
  drawWorldPolygon,
  drawWorldRightAngle,
  hitTestHandle,
} from '../engines/canvas2d/geometryDraw';
import {
  degToRad,
  formatDegAndRadLatex,
  formatDegBadgeLabel,
  radToDeg,
} from '../math/angleFormat';
import {
  buildHalfAngleModel,
  buildHandInHandModel,
  buildKShapeModel,
  lineThroughPoints,
  pt,
  rotateScalePoint,
  transformPoint,
  vecAdd,
  type GeoTransformKind,
  type Pt,
} from '../math/planeGeometry';

type LabMode = 'transforms' | 'models';
type ClassicModelKind = 'hand_in_hand' | 'half_angle' | 'k_shape';

const DEFAULT_VP: Viewport2D = { centerX: 0.4, centerY: 0.4, scaleX: 60, scaleY: 60 };

export default function GeometricTransformsLab() {
  const { isDark } = useTheme();
  const [mode, setMode] = useState<LabMode>('transforms');

  // Mode 1: Geometric Transforms
  const [tKind, setTKind] = useState<GeoTransformKind>('rotate');
  const [triA, setTriA] = useState<Pt>(pt(0.6, 2.0));
  const [triB, setTriB] = useState<Pt>(pt(0.3, 0.3));
  const [triC, setTriC] = useState<Pt>(pt(2.3, 0.5));
  const [center, setCenter] = useState<Pt>(pt(-0.6, -0.3));
  const [dx, setDx] = useState<number>(-2.2);
  const [dy, setDy] = useState<number>(1.2);
  const [angleRad, setAngleRad] = useState<number>(Math.PI / 2); // 90°
  const [axisAngle, setAxisAngle] = useState<number>(Math.PI / 4); // 45°
  const [scaleK, setScaleK] = useState<number>(1.5);
  const [progress, setProgress] = useState<number>(1.0);

  // Mode 2: Classic Models
  const [modelKind, setModelKind] = useState<ClassicModelKind>('hand_in_hand');
  const [hihSpread, setHihSpread] = useState<number>(Math.PI / 2); // 90°
  const [hihApex, setHihApex] = useState<number>(Math.PI / 3); // 60°
  const [hihSimK, setHihSimK] = useState<number>(1.0);
  const [haTheta, setHaTheta] = useState<number>(Math.PI / 9); // 20°
  const [kPx, setKPx] = useState<number>(0.2);
  const [kScale, setKScale] = useState<number>(1.0);
  const [modelAnim, setModelAnim] = useState<number>(1.0);

  const [playing, setPlaying] = useState(false);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const dragIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (mode === 'transforms') {
        setProgress((prev) => {
          const next = prev + dt * 0.7;
          if (next >= 1) {
            setPlaying(false);
            return 1;
          }
          return next;
        });
      } else {
        setModelAnim((prev) => {
          const next = prev + dt * 0.75;
          if (next >= 1) {
            setPlaying(false);
            return 1;
          }
          return next;
        });
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, mode]);

  const hih = useMemo(
    () => buildHandInHandModel(pt(0, 0), -Math.PI / 6, hihSpread, hihApex, 1.8, 2.3, hihSimK),
    [hihSpread, hihApex, hihSimK],
  );
  const halfAngle = useMemo(() => buildHalfAngleModel(2.6, haTheta), [haTheta]);
  const kShape = useMemo(() => buildKShapeModel(kPx, 2.1, 1.4, kScale), [kPx, kScale]);

  const makeTempHelpers = (info: Canvas2DPointerContext) => {
    const dummyCtx = { save() {}, restore() {} } as unknown as CanvasRenderingContext2D;
    return createDrawHelpers(dummyCtx, info.viewport, info.width, info.height, {
      isDark, background: '', gridMinor: '', gridMajor: '', axis: '', tickText: '', labelBg: '',
      primary: '', secondary: '', accentRose: '', accentEmerald: '', accentAmber: '', accentViolet: '', accentCyan: '', muted: '',
    });
  };

  const getHandles = useCallback((): Array<{ id: string; pt: Pt }> => {
    if (mode !== 'transforms') return [];
    const list: Array<{ id: string; pt: Pt }> = [
      { id: 'A', pt: triA },
      { id: 'B', pt: triB },
      { id: 'C', pt: triC },
    ];
    if (tKind !== 'translate') list.push({ id: 'O', pt: center });
    return list;
  }, [mode, tKind, triA, triB, triC, center]);

  const handlePointerDown = useCallback(
    (info: Canvas2DPointerContext) => {
      const hit = hitTestHandle(info.screen, getHandles(), makeTempHelpers(info), 17);
      if (hit) {
        dragIdRef.current = hit;
        setHoverId(hit);
        return true;
      }
      return false;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getHandles, isDark],
  );

  const handlePointerMove = useCallback((info: Canvas2DPointerContext) => {
    const id = dragIdRef.current;
    if (!id) return;
    const w = { x: Number(info.world.x.toFixed(3)), y: Number(info.world.y.toFixed(3)) };
    if (id === 'A') setTriA(w);
    else if (id === 'B') setTriB(w);
    else if (id === 'C') setTriC(w);
    else if (id === 'O') setCenter(w);
  }, []);

  const handlePointerUp = useCallback(() => {
    dragIdRef.current = null;
  }, []);

  const handlePointerHover = useCallback(
    (info: Canvas2DPointerContext | null) => {
      if (!info) {
        setHoverId(null);
        return;
      }
      setHoverId(hitTestHandle(info.screen, getHandles(), makeTempHelpers(info), 17));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getHandles, isDark],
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
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y', showTicks: true });

      if (mode === 'transforms') {
        const params = { dx, dy, center, angleRad, axisAngleRad: axisAngle, scaleK };
        const pA = transformPoint(triA, tKind, progress, params);
        const pB = transformPoint(triB, tKind, progress, params);
        const pC = transformPoint(triC, tKind, progress, params);

        if (tKind === 'reflect') {
          const line = lineThroughPoints(center, vecAdd(center, pt(Math.cos(axisAngle), Math.sin(axisAngle))));
          if (line) drawWorldInfiniteLine(helpers, vp, width, height, line, '#d97706', 2, [7, 4]);
        }

        if (tKind === 'homothety') {
          helpers.drawSegment(center.x, center.y, pA.x, pA.y, theme.muted, 1.2, [4, 4]);
          helpers.drawSegment(center.x, center.y, pB.x, pB.y, theme.muted, 1.2, [4, 4]);
          helpers.drawSegment(center.x, center.y, pC.x, pC.y, theme.muted, 1.2, [4, 4]);
        }

        drawWorldPolygon(ctx, helpers, [triA, triB, triC], {
          stroke: theme.primary,
          fill: theme.isDark ? 'rgba(96,165,250,0.12)' : 'rgba(37,99,235,0.09)',
          lineWidth: 2.2,
          dash: [5, 3],
        });

        drawWorldPolygon(ctx, helpers, [pA, pB, pC], {
          stroke: '#e11d48',
          fill: theme.isDark ? 'rgba(251,113,133,0.18)' : 'rgba(225,29,72,0.14)',
          lineWidth: 2.5,
        });

        if (tKind === 'translate') {
          helpers.drawVector(triB.x, triB.y, pB.x, pB.y, '#059669', 1.8);
        } else {
          drawDraggableHandle(ctx, helpers, center, '#d97706', 'O', { active: hoverId === 'O' });
        }

        drawDraggableHandle(ctx, helpers, triA, theme.primary, 'A', { active: hoverId === 'A' });
        drawDraggableHandle(ctx, helpers, triB, theme.primary, 'B', { active: hoverId === 'B' });
        drawDraggableHandle(ctx, helpers, triC, theme.primary, 'C', { active: hoverId === 'C' });

        helpers.drawLabel("A'", pA.x, pA.y, '#e11d48', { font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawLabel("B'", pB.x, pB.y, '#e11d48', { font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawLabel("C'", pC.x, pC.y, '#e11d48', { font: MATH_CANVAS_FONT(12, 'bold') });
      } else if (modelKind === 'hand_in_hand') {
        drawWorldPolygon(ctx, helpers, [hih.O, hih.A, hih.B], {
          stroke: '#2563eb',
          fill: 'rgba(37,99,235,0.12)',
          lineWidth: 2,
        });
        drawWorldPolygon(ctx, helpers, [hih.O, hih.C, hih.D], {
          stroke: '#059669',
          fill: 'rgba(5,150,105,0.12)',
          lineWidth: 2,
        });
        // Paired triangles ΔOAC -> rotated ΔOBD
        const rotC = rotateScalePoint(hih.O, hih.C, hihApex * modelAnim, 1 + (hihSimK - 1) * modelAnim);
        const rotA = rotateScalePoint(hih.O, hih.A, hihApex * modelAnim, 1 + (hihSimK - 1) * modelAnim);
        drawWorldPolygon(ctx, helpers, [hih.O, rotA, rotC], {
          stroke: '#d97706',
          fill: 'rgba(217,119,6,0.14)',
          lineWidth: 2,
          dash: [4, 3],
        });
        helpers.drawSegment(hih.A.x, hih.A.y, hih.C.x, hih.C.y, '#e11d48', 2.4);
        helpers.drawSegment(hih.B.x, hih.B.y, hih.D.x, hih.D.y, '#7c3aed', 2.4);
        drawWorldAngleArc(ctx, helpers, hih.O, hih.A, hih.B, '#2563eb', { radiusPx: 22, label: 'α' });

        helpers.drawLabel('O', hih.O.x, hih.O.y, theme.primary, { offsetX: -12, offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawLabel('A', hih.A.x, hih.A.y, '#2563eb', { font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawLabel('B', hih.B.x, hih.B.y, '#2563eb', { font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawLabel('C', hih.C.x, hih.C.y, '#059669', { font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawLabel('D', hih.D.x, hih.D.y, '#059669', { font: MATH_CANVAS_FONT(12, 'bold') });
      } else if (modelKind === 'half_angle') {
        const { A, B, C, D, E, F } = halfAngle;
        drawWorldPolygon(ctx, helpers, [A, B, C, D], {
          stroke: theme.primary,
          fill: theme.isDark ? 'rgba(96,165,250,0.06)' : 'rgba(37,99,235,0.05)',
          lineWidth: 2,
        });
        helpers.drawSegment(A.x, A.y, E.x, E.y, '#059669', 2.2);
        helpers.drawSegment(A.x, A.y, F.x, F.y, '#059669', 2.2);
        helpers.drawSegment(E.x, E.y, F.x, F.y, '#e11d48', 2.6);
        drawWorldAngleArc(ctx, helpers, A, E, F, '#059669', { radiusPx: 26, label: '45°' });

        // Animate ΔADF rotating by -90° around A into ΔABG
        const rotD = rotateScalePoint(A, D, (-Math.PI / 2) * modelAnim, 1);
        const rotF = rotateScalePoint(A, F, (-Math.PI / 2) * modelAnim, 1);
        drawWorldPolygon(ctx, helpers, [A, rotD, rotF], {
          stroke: '#d97706',
          fill: 'rgba(217,119,6,0.18)',
          lineWidth: 2.2,
          dash: modelAnim < 0.99 ? [4, 3] : [],
        });
        drawWorldRightAngle(ctx, helpers, B, A, C, theme.muted, 9);
        helpers.drawLabel('A', A.x, A.y, theme.primary, { offsetX: -12, offsetY: -12, font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawLabel('B', B.x, B.y, theme.primary, { offsetX: -12, offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawLabel('C', C.x, C.y, theme.primary, { offsetX: 8, offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawLabel('D', D.x, D.y, theme.primary, { offsetX: 8, offsetY: -12, font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawLabel('E', E.x, E.y, '#e11d48', { offsetX: 0, offsetY: 16, align: 'center', font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawLabel('F', F.x, F.y, '#e11d48', { offsetX: 10, offsetY: 0, font: MATH_CANVAS_FONT(12, 'bold') });
        if (modelAnim > 0.8) {
          helpers.drawLabel('G', rotF.x, rotF.y, '#d97706', { offsetX: -14, offsetY: 14, font: MATH_CANVAS_FONT(12, 'bold') });
        }
      } else {
        // K-shape (一线三垂直)
        const { P, A, A1, B, B1 } = kShape;
        helpers.drawSegment(-3.6, 0, 4.2, 0, theme.axis, 2.2);
        drawWorldPolygon(ctx, helpers, [A, A1, P], {
          stroke: '#2563eb',
          fill: 'rgba(37,99,235,0.14)',
          lineWidth: 2.2,
        });
        drawWorldPolygon(ctx, helpers, [P, B1, B], {
          stroke: '#e11d48',
          fill: 'rgba(225,29,72,0.14)',
          lineWidth: 2.2,
        });
        drawWorldRightAngle(ctx, helpers, A1, A, P, '#2563eb', 9);
        drawWorldRightAngle(ctx, helpers, P, A, B, '#059669', 10);
        drawWorldRightAngle(ctx, helpers, B1, B, P, '#e11d48', 9);
        helpers.drawLabel('A', A.x, A.y, '#2563eb', { font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawLabel('A₁', A1.x, A1.y, '#2563eb', { offsetY: 15, font: MATH_CANVAS_FONT(11, 'bold') });
        helpers.drawLabel('P', P.x, P.y, '#059669', { offsetY: 16, font: MATH_CANVAS_FONT(12, 'bold') });
        helpers.drawLabel('B₁', B1.x, B1.y, '#e11d48', { offsetY: 15, font: MATH_CANVAS_FONT(11, 'bold') });
        helpers.drawLabel('B', B.x, B.y, '#e11d48', { font: MATH_CANVAS_FONT(12, 'bold') });
      }
    },
    [
      mode, tKind, triA, triB, triC, center, dx, dy, angleRad, axisAngle, scaleK, progress,
      modelKind, hih, hihApex, hihSimK, halfAngle, kShape, modelAnim, hoverId,
    ],
  );

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            {(
              [
                { id: 'transforms', label: '几何变换演示' },
                { id: 'models', label: '经典辅助线模型' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setMode(m.id);
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  mode === m.id
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="relative min-h-[360px] flex-1">
            <Canvas2D
              initialViewport={DEFAULT_VP}
              isDark={isDark}
              onDraw={onDraw}
              onCustomPointerDown={handlePointerDown}
              onCustomPointerMove={handlePointerMove}
              onCustomPointerUp={handlePointerUp}
              onPointerHover={handlePointerHover}
              canvasCursor={dragIdRef.current ? 'grabbing' : hoverId ? 'grab' : undefined}
              testId="geo-transforms-canvas"
              toolbarExtra={
                <button
                  type="button"
                  onClick={() => {
                    if (mode === 'transforms' && !playing && progress >= 0.999) setProgress(0);
                    if (mode === 'models' && !playing && modelAnim >= 0.999) setModelAnim(0);
                    setPlaying((p) => !p);
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                    playing ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {playing ? '暂停' : '动画'}
                </button>
              }
            />
          </div>
        </div>
      }
      controls={
        mode === 'transforms' ? (
          <>
            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  { id: 'translate', label: '平移' },
                  { id: 'rotate', label: '旋转' },
                  { id: 'reflect', label: '轴对称' },
                  { id: 'homothety', label: '位似' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTKind(t.id);
                    setProgress(1);
                    setPlaying(false);
                  }}
                  className={`rounded-lg border py-1.5 text-xs font-medium ${
                    tKind === t.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <SliderControl id="gt-prog" label="变换进度" symbol="t" value={progress} min={0} max={1} step={0.01} valueLabel={`${(progress * 100).toFixed(0)}%`} onChange={(v) => { setPlaying(false); setProgress(v); }} />
            {tKind === 'translate' && (
              <>
                <SliderControl id="gt-dx" label="水平平移" symbol="Δx" value={dx} min={-4} max={4} step={0.1} valueLabel={dx.toFixed(1)} onChange={setDx} />
                <SliderControl id="gt-dy" label="垂直平移" symbol="Δy" value={dy} min={-3} max={3} step={0.1} valueLabel={dy.toFixed(1)} onChange={setDy} />
              </>
            )}
            {tKind === 'rotate' && (
              <SliderControl
                id="gt-ang"
                label="旋转角"
                symbol="θ"
                value={angleRad}
                min={-Math.PI}
                max={Math.PI}
                step={Math.PI / 36}
                snapStep={Math.PI / 36}
                valueLabel={formatDegBadgeLabel(angleRad)}
                editValue={radToDeg(angleRad)}
                editMin={-180}
                editMax={180}
                editDecimals={0}
                onCommitEdit={(deg) => setAngleRad(degToRad(deg))}
                onCommitPiRad={setAngleRad}
                valueExtra={<MathFormula latex={formatDegAndRadLatex(angleRad, { degDecimals: 0 })} className="text-[11px]" />}
                onChange={setAngleRad}
              />
            )}
            {tKind === 'reflect' && (
              <SliderControl
                id="gt-axis"
                label="对称轴倾角"
                symbol="θ"
                value={axisAngle}
                min={0}
                max={Math.PI}
                step={Math.PI / 36}
                snapStep={Math.PI / 36}
                valueLabel={formatDegBadgeLabel(axisAngle)}
                editValue={radToDeg(axisAngle)}
                editMin={0}
                editMax={180}
                editDecimals={0}
                onCommitEdit={(deg) => setAxisAngle(degToRad(deg))}
                onCommitPiRad={setAxisAngle}
                valueExtra={<MathFormula latex={formatDegAndRadLatex(axisAngle, { degDecimals: 0 })} className="text-[11px]" />}
                onChange={setAxisAngle}
              />
            )}
            {tKind === 'homothety' && (
              <SliderControl id="gt-scale" label="位似比" symbol="k" value={scaleK} min={-1.8} max={2.2} step={0.1} valueLabel={scaleK.toFixed(1)} onChange={setScaleK} />
            )}
          </>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'hand_in_hand', label: '手拉手' },
                  { id: 'half_angle', label: '半角模型' },
                  { id: 'k_shape', label: 'K 字型' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setModelKind(m.id);
                    setModelAnim(1);
                    setPlaying(false);
                  }}
                  className={`rounded-lg border py-1.5 text-[11px] font-medium ${
                    modelKind === m.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {modelKind === 'hand_in_hand' && (
              <>
                <SliderControl
                  id="hih-spread"
                  label="夹角张开"
                  symbol="β"
                  value={hihSpread}
                  min={Math.PI / 12}
                  max={Math.PI}
                  step={Math.PI / 36}
                  snapStep={Math.PI / 36}
                  valueLabel={formatDegBadgeLabel(hihSpread)}
                  editValue={radToDeg(hihSpread)}
                  editMin={15}
                  editMax={180}
                  editDecimals={0}
                  onCommitEdit={(deg) => setHihSpread(degToRad(deg))}
                  onCommitPiRad={setHihSpread}
                  valueExtra={<MathFormula latex={formatDegAndRadLatex(hihSpread, { degDecimals: 0 })} className="text-[11px]" />}
                  onChange={setHihSpread}
                />
                <SliderControl
                  id="hih-apex"
                  label="公共顶角"
                  symbol="α"
                  value={hihApex}
                  min={Math.PI / 6}
                  max={Math.PI / 2}
                  step={Math.PI / 36}
                  snapStep={Math.PI / 36}
                  valueLabel={formatDegBadgeLabel(hihApex)}
                  editValue={radToDeg(hihApex)}
                  editMin={30}
                  editMax={90}
                  editDecimals={0}
                  onCommitEdit={(deg) => setHihApex(degToRad(deg))}
                  onCommitPiRad={setHihApex}
                  valueExtra={<MathFormula latex={formatDegAndRadLatex(hihApex, { degDecimals: 0 })} className="text-[11px]" />}
                  onChange={setHihApex}
                />
                <SliderControl id="hih-k" label="相似比" symbol="k" value={hihSimK} min={0.6} max={1.6} step={0.05} valueLabel={hihSimK.toFixed(2)} onChange={setHihSimK} />
                <SliderControl id="hih-anim" label="旋转重合进度" value={modelAnim} min={0} max={1} step={0.01} valueLabel={`${(modelAnim * 100).toFixed(0)}%`} onChange={(v) => { setPlaying(false); setModelAnim(v); }} />
              </>
            )}
            {modelKind === 'half_angle' && (
              <>
                <SliderControl
                  id="ha-theta"
                  label="∠BAE 倾角"
                  symbol="θ"
                  value={haTheta}
                  min={Math.PI / 36}
                  max={(40 * Math.PI) / 180}
                  step={Math.PI / 36}
                  snapStep={Math.PI / 36}
                  valueLabel={formatDegBadgeLabel(haTheta)}
                  editValue={radToDeg(haTheta)}
                  editMin={5}
                  editMax={40}
                  editDecimals={0}
                  onCommitEdit={(deg) => setHaTheta(degToRad(deg))}
                  onCommitPiRad={setHaTheta}
                  valueExtra={<MathFormula latex={formatDegAndRadLatex(haTheta, { degDecimals: 0 })} className="text-[11px]" />}
                  onChange={setHaTheta}
                />
                <SliderControl id="ha-anim" label="△ADF 旋转拼接进度" value={modelAnim} min={0} max={1} step={0.01} valueLabel={`${(modelAnim * 100).toFixed(0)}%`} onChange={(v) => { setPlaying(false); setModelAnim(v); }} />
              </>
            )}
            {modelKind === 'k_shape' && (
              <>
                <SliderControl id="k-px" label="直角顶点位置" symbol={<span>x<sub>P</sub></span>} value={kPx} min={-1.2} max={1.6} step={0.05} valueLabel={kPx.toFixed(2)} onChange={setKPx} />
                <SliderControl id="k-scale" label="相似比" symbol="k" value={kScale} min={0.6} max={1.5} step={0.05} valueLabel={kScale.toFixed(2)} onChange={setKScale} />
              </>
            )}
          </>
        )
      }
      formulas={
        mode === 'transforms' ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
            <MathFormula
              latex={
                tKind === 'translate'
                  ? `P' = P + (${dx.toFixed(1)}, ${dy.toFixed(1)})`
                  : tKind === 'rotate'
                    ? `\\triangle ABC \\cong \\triangle A'B'C',\\quad \\theta = ${formatDegAndRadLatex(angleRad, { degDecimals: 0 })}`
                    : tKind === 'reflect'
                      ? `\\triangle ABC \\cong \\triangle A'B'C'\\text{（镜像反转定向）}`
                      : `\\frac{|A'B'|}{|AB|} = |k| = ${Math.abs(scaleK).toFixed(2)},\\quad \\frac{S'}{S} = k^2 = ${(scaleK * scaleK).toFixed(2)}`
              }
              displayMode
            />
          </div>
        ) : modelKind === 'hand_in_hand' ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs space-y-1">
            <MathFormula latex={`\\triangle OAC \\sim \\triangle OBD,\\quad \\frac{|BD|}{|AC|} = ${hih.lenRatio.toFixed(3)}`} displayMode />
            <div className="text-center font-mono text-[10px] text-[var(--text-muted)]">|AC| = {hih.acLen.toFixed(3)} · |BD| = {hih.bdLen.toFixed(3)}</div>
          </div>
        ) : modelKind === 'half_angle' ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs space-y-1">
            <MathFormula latex={`|EF| = |BE| + |DF| = ${halfAngle.ef.toFixed(3)}`} displayMode />
            <div className="text-center font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
              |BE| ({halfAngle.be.toFixed(2)}) + |DF| ({halfAngle.df.toFixed(2)}) = {halfAngle.bePlusDf.toFixed(3)}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs space-y-1">
            <MathFormula latex={`\\triangle AA_1P \\sim \\triangle PB_1B`} displayMode />
            <div className="text-center font-mono text-[10px] text-[var(--text-muted)]">
              PB<sub>1</sub> / AA<sub>1</sub> = {kShape.ratio1.toFixed(3)} · B<sub>1</sub>B / A<sub>1</sub>P = {kShape.ratio2.toFixed(3)}
            </div>
          </div>
        )
      }
      intuition={
        <p>
          平移、旋转、轴对称是保距<strong>全等变换</strong>；位似是保角<strong>相似变换</strong>。经典辅助线（手拉手、半角、一线三垂直）本质都是通过构造刚体旋转或相似变换，把分散条件聚拢到同一三角形内。
        </p>
      }
    />
  );
}
