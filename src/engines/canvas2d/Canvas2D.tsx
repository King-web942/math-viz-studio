import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Grid3X3, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import {
  panByPixels,
  screenToWorld,
  zoomAtPoint,
  type Vec2,
  type Viewport2D,
} from './coordinate';
import { createDrawHelpers, getCanvasTheme, type DrawHelpers } from './draw';

export interface Canvas2DPointerContext {
  screen: Vec2;
  world: Vec2;
  width: number;
  height: number;
  viewport: Viewport2D;
  altKey?: boolean;
}

export interface Canvas2DProps {
  initialViewport: Viewport2D;
  /** Optional controlled viewport for synchronized multi-canvas views. */
  viewport?: Viewport2D;
  onViewportChange?: (next: Viewport2D) => void;
  isDark: boolean;
  showGrid?: boolean;
  allowPanZoom?: boolean;
  showToolbar?: boolean;
  showCoords?: boolean;
  /** Optional x-axis tick mode toggle button ('π') in the top-right toolbar. */
  showPiToggle?: boolean;
  xAxisUnit?: 'number' | 'pi';
  defaultXAxisUnit?: 'number' | 'pi';
  onXAxisUnitChange?: (unit: 'number' | 'pi') => void;
  toolbarExtra?: ReactNode;
  minScale?: number;
  maxScale?: number;
  className?: string;
  onDraw: (
    ctx: CanvasRenderingContext2D,
    viewport: Viewport2D,
    helpers: DrawHelpers,
    width: number,
    height: number,
    showGrid: boolean,
    xAxisUnit: 'number' | 'pi',
  ) => void;
  /** Return true to consume the pointer down event (e.g., dragging a geometric handle). */
  onCustomPointerDown?: (info: Canvas2DPointerContext) => boolean;
  onCustomPointerMove?: (info: Canvas2DPointerContext) => void;
  onCustomPointerUp?: () => void;
  /** Optional non-dragging hover listener (receives null on pointer leave). */
  onPointerHover?: (info: Canvas2DPointerContext | null) => void;
  /** Optional custom CSS cursor override (e.g., 'grab' when hovering a draggable geometric handle). */
  canvasCursor?: string;
  onReset?: () => void;
  testId?: string;
}

export function Canvas2D({
  initialViewport,
  viewport: controlledViewport,
  onViewportChange,
  isDark,
  showGrid: initialShowGrid = true,
  allowPanZoom = true,
  showToolbar = true,
  showCoords = true,
  showPiToggle = false,
  xAxisUnit: controlledXAxisUnit,
  defaultXAxisUnit = 'number',
  onXAxisUnitChange,
  toolbarExtra,
  minScale = 14,
  maxScale = 420,
  className = '',
  onDraw,
  onCustomPointerDown,
  onCustomPointerMove,
  onCustomPointerUp,
  onPointerHover,
  canvasCursor,
  onReset,
  testId,
}: Canvas2DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [internalViewport, setInternalViewport] = useState<Viewport2D>(initialViewport);
  const [internalXAxisUnit, setInternalXAxisUnit] = useState<'number' | 'pi'>(defaultXAxisUnit);
  const [showGrid, setShowGrid] = useState(initialShowGrid);
  const [cursorWorld, setCursorWorld] = useState<Vec2 | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  const activeXAxisUnit = controlledXAxisUnit ?? internalXAxisUnit;
  const toggleXAxisUnit = useCallback(() => {
    const next: 'number' | 'pi' = activeXAxisUnit === 'pi' ? 'number' : 'pi';
    if (onXAxisUnitChange) onXAxisUnitChange(next);
    else setInternalXAxisUnit(next);
  }, [activeXAxisUnit, onXAxisUnitChange]);

  const activeViewport = controlledViewport ?? internalViewport;
  const viewportRef = useRef(activeViewport);
  viewportRef.current = activeViewport;

  const sizeRef = useRef(size);
  sizeRef.current = size;

  const onDrawRef = useRef(onDraw);
  onDrawRef.current = onDraw;

  const dragModeRef = useRef<'none' | 'pan' | 'custom'>('none');
  const lastPointerRef = useRef<Vec2>({ x: 0, y: 0 });

  const commitViewport = useCallback(
    (next: Viewport2D) => {
      if (onViewportChange) {
        onViewportChange(next);
      } else {
        setInternalViewport(next);
      }
    },
    [onViewportChange],
  );

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const { width, height } = sizeRef.current;
    if (!canvas || width <= 0 || height <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const theme = getCanvasTheme(isDark);
    ctx.fillStyle = theme.background;
    ctx.fillRect(0, 0, width, height);

    const helpers = createDrawHelpers(
      ctx,
      viewportRef.current,
      width,
      height,
      theme,
      activeXAxisUnit === 'pi',
    );
    onDrawRef.current(ctx, viewportRef.current, helpers, width, height, showGrid, activeXAxisUnit);
  }, [isDark, showGrid, activeXAxisUnit]);

  // Observe container resize for crisp DPR scaling
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      setSize((prev) =>
        Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - rect.height) < 0.5
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Paint immediately when layout or draw inputs change (zero blank-frame flicker)
  useEffect(() => {
    paint();
  }, [size, activeViewport, isDark, showGrid, activeXAxisUnit, onDraw, paint]);

  // Wheel zoom listener (non-passive so scrolling inside canvas zooms cleanly)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !allowPanZoom) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const next = zoomAtPoint(
        viewportRef.current,
        sx,
        sy,
        factor,
        rect.width,
        rect.height,
        minScale,
        maxScale,
      );
      commitViewport(next);
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [allowPanZoom, commitViewport, minScale, maxScale]);

  const getPointerInfo = (e: React.PointerEvent<HTMLCanvasElement>): Canvas2DPointerContext => {
    const rect = e.currentTarget.getBoundingClientRect();
    const screen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const world = screenToWorld(screen.x, screen.y, viewportRef.current, rect.width, rect.height);
    return {
      screen,
      world,
      width: rect.width,
      height: rect.height,
      viewport: viewportRef.current,
      altKey: e.altKey,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const info = getPointerInfo(e);
    lastPointerRef.current = info.screen;
    e.currentTarget.setPointerCapture(e.pointerId);

    if (onCustomPointerDown && onCustomPointerDown(info)) {
      dragModeRef.current = 'custom';
      return;
    }

    if (allowPanZoom) {
      dragModeRef.current = 'pan';
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const info = getPointerInfo(e);
    if (showCoords) {
      setCursorWorld(info.world);
    }

    if (dragModeRef.current === 'custom') {
      onCustomPointerMove?.(info);
      return;
    }

    if (dragModeRef.current === 'pan' && allowPanZoom) {
      const dx = info.screen.x - lastPointerRef.current.x;
      const dy = info.screen.y - lastPointerRef.current.y;
      lastPointerRef.current = info.screen;
      commitViewport(panByPixels(viewportRef.current, dx, dy));
      return;
    }

    onPointerHover?.(info);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (dragModeRef.current === 'custom') {
      onCustomPointerUp?.();
    }
    dragModeRef.current = 'none';
  };

  const handlePointerLeave = () => {
    setCursorWorld(null);
    onPointerHover?.(null);
  };

  const handleReset = () => {
    if (onReset) {
      onReset();
    } else {
      commitViewport(initialViewport);
    }
  };

  const handleZoomButton = (factor: number) => {
    const { width, height } = sizeRef.current;
    if (width <= 0 || height <= 0) return;
    commitViewport(
      zoomAtPoint(
        viewportRef.current,
        width / 2,
        height / 2,
        factor,
        width,
        height,
        minScale,
        maxScale,
      ),
    );
  };

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      className={`relative h-full w-full select-none overflow-hidden ${className}`}
    >
      <canvas
        ref={canvasRef}
        style={canvasCursor ? { cursor: canvasCursor } : undefined}
        className={`block h-full w-full touch-none ${
          allowPanZoom ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onDoubleClick={allowPanZoom ? handleReset : undefined}
      />

      {showToolbar && (
        <div className="pointer-events-auto absolute right-3 top-3 flex items-center gap-1 rounded-xl border border-[var(--border-strong)]/70 bg-[var(--bg-surface)]/95 p-1 shadow-md backdrop-blur-md">
          {toolbarExtra}
          {showPiToggle && (
            <button
              type="button"
              onClick={toggleXAxisUnit}
              title={activeXAxisUnit === 'pi' ? '切回十进制横轴刻度' : '切换横轴为 π 弧度刻度'}
              aria-label={activeXAxisUnit === 'pi' ? '切回十进制横轴刻度' : '切换横轴为 π 弧度刻度'}
              aria-pressed={activeXAxisUnit === 'pi'}
              className={`inline-flex h-[26px] min-w-[26px] items-center justify-center rounded-lg px-1.5 font-serif text-xs font-bold transition ${
                activeXAxisUnit === 'pi'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              π
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowGrid((prev) => !prev)}
            title={showGrid ? '隐藏网格' : '显示网格'}
            aria-label={showGrid ? '隐藏网格' : '显示网格'}
            className={`rounded-lg p-1.5 transition ${
              showGrid
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Grid3X3 className="h-3.5 w-3.5" />
          </button>
          {allowPanZoom && (
            <>
              <button
                type="button"
                onClick={() => handleZoomButton(1.25)}
                title="放大"
                aria-label="放大"
                className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleZoomButton(0.8)}
                title="缩小"
                aria-label="缩小"
                className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleReset}
            title="重置视角"
            aria-label="重置视角"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {showCoords && cursorWorld && (
        <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)] shadow-sm backdrop-blur-sm tabular-nums">
          ({cursorWorld.x.toFixed(2)}, {cursorWorld.y.toFixed(2)})
        </div>
      )}
    </div>
  );
}
