import {
  computePiGridStep,
  formatPiTickParts,
  type PiTickParts,
} from '../../math/angleFormat';
import {
  computeGridStep,
  formatTickValue,
  getWorldBounds,
  worldToScreen,
  type Vec2,
  type Viewport2D,
} from './coordinate';

/**
 * Unified math-friendly Canvas2D font stack supporting Greek letters (θ, α, φ, π)
 * and geometry symbols (∠, △, ⊥) without kerning gaps or baseline drift.
 */
export function MATH_CANVAS_FONT(
  size = 12,
  style: 'normal' | 'italic' | 'bold' = 'normal',
): string {
  const prefix = style === 'bold' ? '700 ' : style === 'italic' ? 'italic 600 ' : '600 ';
  return `${prefix}${size}px "KaTeX_Main", "KaTeX_Math", "Cambria Math", "Segoe UI", system-ui, sans-serif`;
}

export interface CanvasTheme {
  isDark: boolean;
  background: string;
  gridMinor: string;
  gridMajor: string;
  axis: string;
  tickText: string;
  labelBg: string;
  primary: string;
  secondary: string;
  accentRose: string;
  accentEmerald: string;
  accentAmber: string;
  accentViolet: string;
  accentCyan: string;
  muted: string;
}

export function getCanvasTheme(isDark: boolean): CanvasTheme {
  if (isDark) {
    return {
      isDark: true,
      background: '#0b1220',
      gridMinor: 'rgba(148, 163, 184, 0.08)',
      gridMajor: 'rgba(148, 163, 184, 0.16)',
      axis: 'rgba(226, 232, 240, 0.72)',
      tickText: 'rgba(203, 213, 225, 0.8)',
      labelBg: 'rgba(11, 18, 32, 0.84)',
      primary: '#60a5fa',
      secondary: '#94a3b8',
      accentRose: '#fb7185',
      accentEmerald: '#34d399',
      accentAmber: '#fbbf24',
      accentViolet: '#c084fc',
      accentCyan: '#22d3ee',
      muted: 'rgba(148, 163, 184, 0.55)',
    };
  }
  return {
    isDark: false,
    background: '#ffffff',
    gridMinor: 'rgba(100, 116, 139, 0.08)',
    gridMajor: 'rgba(100, 116, 139, 0.18)',
    axis: 'rgba(30, 41, 59, 0.78)',
    tickText: 'rgba(71, 85, 105, 0.9)',
    labelBg: 'rgba(255, 255, 255, 0.88)',
    primary: '#2563eb',
    secondary: '#64748b',
    accentRose: '#e11d48',
    accentEmerald: '#059669',
    accentAmber: '#d97706',
    accentViolet: '#7c3aed',
    accentCyan: '#0891b2',
    muted: 'rgba(100, 116, 139, 0.6)',
  };
}

export interface DrawHelpers {
  theme: CanvasTheme;
  toScreen: (wx: number, wy: number) => Vec2;
  drawGrid: (options?: { showMinor?: boolean; stepX?: number; stepY?: number; piGridX?: boolean }) => void;
  drawAxes: (options?: {
    xLabel?: string;
    yLabel?: string;
    piTicksX?: boolean;
    stepX?: number;
    stepY?: number;
    showTicks?: boolean;
  }) => void;
  drawSegment: (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    lineWidth?: number,
    dash?: number[],
  ) => void;
  drawPolyline: (
    points: ReadonlyArray<{ x: number; y: number }>,
    color: string,
    lineWidth?: number,
    dash?: number[],
    closed?: boolean,
  ) => void;
  drawFunction: (
    fn: (x: number) => number,
    color: string,
    lineWidth?: number,
    options?: {
      dash?: number[];
      xMin?: number;
      xMax?: number;
      samples?: number;
      jumpThreshold?: number;
    },
  ) => void;
  drawPoint: (
    wx: number,
    wy: number,
    color: string,
    radius?: number,
    strokeColor?: string,
    strokeWidth?: number,
  ) => void;
  drawVector: (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    lineWidth?: number,
    headSize?: number,
  ) => void;
  drawLabel: (
    text: string,
    wx: number,
    wy: number,
    color: string,
    options?: {
      offsetX?: number;
      offsetY?: number;
      font?: string;
      align?: CanvasTextAlign;
      bg?: boolean;
    },
  ) => void;
  drawScreenLabel: (
    text: string,
    sx: number,
    sy: number,
    color: string,
    options?: { font?: string; align?: CanvasTextAlign; bg?: boolean },
  ) => void;
}

/**
 * Draws a true vertical stacked π-fraction tick label on Canvas2D (numerator / bar / denominator)
 * using math-friendly fonts — never plain-text slash "π/2".
 */
export function drawVerticalPiFraction(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  parts: PiTickParts,
  color: string,
  fontSize = 11,
): void {
  const mathFont = `${fontSize}px "KaTeX_Main", "KaTeX_Math", "Cambria Math", "Segoe UI", system-ui, sans-serif`;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.font = mathFont;
  ctx.textBaseline = 'middle';

  if (parts.denomText === null) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`${parts.sign}${parts.numText}`, cx, topY + 2);
    ctx.restore();
    return;
  }

  const numW = ctx.measureText(parts.numText).width;
  const denW = ctx.measureText(parts.denomText).width;
  const barW = Math.max(numW, denW) + 5;
  const signW = parts.sign ? ctx.measureText('−').width + 2 : 0;
  const totalW = signW + barW;
  const startX = cx - totalW / 2;
  const barY = topY + fontSize + 1;

  if (parts.sign) {
    ctx.textAlign = 'left';
    ctx.fillText('−', startX, barY);
  }

  const fracCx = startX + signW + barW / 2;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(startX + signW, barY);
  ctx.lineTo(startX + signW + barW, barY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(parts.numText, fracCx, barY - 1.5);
  ctx.textBaseline = 'top';
  ctx.fillText(parts.denomText, fracCx, barY + 1.5);
  ctx.restore();
}

export function createDrawHelpers(
  ctx: CanvasRenderingContext2D,
  viewport: Viewport2D,
  width: number,
  height: number,
  theme: CanvasTheme,
  defaultPiX = false,
): DrawHelpers {
  const toScreen = (wx: number, wy: number) => worldToScreen(wx, wy, viewport, width, height);
  const bounds = getWorldBounds(viewport, width, height);

  const drawGrid: DrawHelpers['drawGrid'] = (options = {}) => {
    const usePiX = options.piGridX ?? defaultPiX;
    const piStep = usePiX ? computePiGridStep(viewport.scaleX, 76) : null;
    const stepX = options.stepX ?? (piStep ? piStep.stepRad : computeGridStep(viewport.scaleX, 72));
    const stepY = options.stepY ?? computeGridStep(viewport.scaleY, 72);
    const showMinor = options.showMinor ?? true;

    ctx.save();
    if (showMinor) {
      const mx = stepX / 2;
      const my = stepY / 2;
      ctx.strokeStyle = theme.gridMinor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = Math.floor(bounds.xMin / mx) * mx; x <= bounds.xMax; x += mx) {
        const s = toScreen(x, 0).x;
        ctx.moveTo(s, 0);
        ctx.lineTo(s, height);
      }
      for (let y = Math.floor(bounds.yMin / my) * my; y <= bounds.yMax; y += my) {
        const s = toScreen(0, y).y;
        ctx.moveTo(0, s);
        ctx.lineTo(width, s);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = theme.gridMajor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.floor(bounds.xMin / stepX) * stepX; x <= bounds.xMax; x += stepX) {
      const s = toScreen(x, 0).x;
      ctx.moveTo(s, 0);
      ctx.lineTo(s, height);
    }
    for (let y = Math.floor(bounds.yMin / stepY) * stepY; y <= bounds.yMax; y += stepY) {
      const s = toScreen(0, y).y;
      ctx.moveTo(0, s);
      ctx.lineTo(width, s);
    }
    ctx.stroke();
    ctx.restore();
  };

  const drawAxes: DrawHelpers['drawAxes'] = (options = {}) => {
    const showTicks = options.showTicks ?? true;
    const usePiX = options.piTicksX ?? defaultPiX;
    const piStep = usePiX ? computePiGridStep(viewport.scaleX, 76) : null;
    const stepX =
      options.stepX ?? (piStep ? piStep.stepRad : computeGridStep(viewport.scaleX, 72));
    const stepY = options.stepY ?? computeGridStep(viewport.scaleY, 72);
    const origin = toScreen(0, 0);
    // Reserve generous bottom padding for two-line vertical π fractions so denominators never clip
    const bottomReserve = usePiX ? 34 : 20;
    const xAxisY = Math.min(height - bottomReserve, Math.max(20, origin.y));
    const yAxisX = Math.min(width - 20, Math.max(24, origin.x));

    ctx.save();
    ctx.strokeStyle = theme.axis;
    ctx.lineWidth = 1.4;

    // X axis
    ctx.beginPath();
    ctx.moveTo(0, origin.y);
    ctx.lineTo(width, origin.y);
    ctx.stroke();

    // Y axis
    ctx.beginPath();
    ctx.moveTo(origin.x, 0);
    ctx.lineTo(origin.x, height);
    ctx.stroke();

    // Arrowheads
    ctx.fillStyle = theme.axis;
    if (origin.y >= 6 && origin.y <= height - 6) {
      ctx.beginPath();
      ctx.moveTo(width - 2, origin.y);
      ctx.lineTo(width - 10, origin.y - 4);
      ctx.lineTo(width - 10, origin.y + 4);
      ctx.closePath();
      ctx.fill();
    }
    if (origin.x >= 6 && origin.x <= width - 6) {
      ctx.beginPath();
      ctx.moveTo(origin.x, 2);
      ctx.lineTo(origin.x - 4, 10);
      ctx.lineTo(origin.x + 4, 10);
      ctx.closePath();
      ctx.fill();
    }

    if (showTicks) {
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = theme.tickText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';

      for (let x = Math.floor(bounds.xMin / stepX) * stepX; x <= bounds.xMax; x += stepX) {
        if (Math.abs(x) < stepX * 1e-4) continue;
        const sx = toScreen(x, 0).x;
        if (sx < 18 || sx > width - 22) continue;
        ctx.beginPath();
        ctx.moveTo(sx, origin.y - 3);
        ctx.lineTo(sx, origin.y + 3);
        ctx.stroke();
        if (usePiX && piStep) {
          const tickDenom = options.stepX ? 2 : piStep.denom;
          const tickNum = options.stepX ? Math.max(1, Math.round((options.stepX * 2) / Math.PI)) : piStep.numPerStep;
          const parts = formatPiTickParts(x, tickDenom, tickNum);
          if (parts.numText !== '0') {
            drawVerticalPiFraction(ctx, sx, Math.min(height - 30, xAxisY + 5), parts, theme.tickText, 11);
          }
        } else {
          ctx.fillText(formatTickValue(x, stepX), sx, Math.min(height - 14, xAxisY + 5));
        }
      }

      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let y = Math.floor(bounds.yMin / stepY) * stepY; y <= bounds.yMax; y += stepY) {
        if (Math.abs(y) < stepY * 1e-4) continue;
        const sy = toScreen(0, y).y;
        if (sy < 16 || sy > height - 16) continue;
        ctx.beginPath();
        ctx.moveTo(origin.x - 3, sy);
        ctx.lineTo(origin.x + 3, sy);
        ctx.stroke();
        ctx.fillText(formatTickValue(y, stepY), Math.max(32, yAxisX - 6), sy);
      }

      if (origin.x > 16 && origin.x < width - 16 && origin.y > 16 && origin.y < height - 16) {
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText('0', origin.x - 5, origin.y + 5);
      }
    }

    ctx.font = 'italic 600 13px system-ui, sans-serif';
    ctx.fillStyle = theme.axis;
    if (options.xLabel) {
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(options.xLabel, width - 8, Math.max(18, Math.min(height - 6, origin.y - 7)));
    }
    if (options.yLabel) {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(options.yLabel, Math.min(width - 24, Math.max(8, origin.x + 9)), 6);
    }
    ctx.restore();
  };

  const drawSegment: DrawHelpers['drawSegment'] = (
    x1,
    y1,
    x2,
    y2,
    color,
    lineWidth = 2,
    dash = [],
  ) => {
    const a = toScreen(x1, y1);
    const b = toScreen(x2, y2);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  };

  const drawPolyline: DrawHelpers['drawPolyline'] = (
    points,
    color,
    lineWidth = 2.2,
    dash = [],
    closed = false,
  ) => {
    if (points.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash(dash);
    ctx.beginPath();
    const first = toScreen(points[0].x, points[0].y);
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < points.length; i++) {
      const p = toScreen(points[i].x, points[i].y);
      ctx.lineTo(p.x, p.y);
    }
    if (closed) ctx.closePath();
    ctx.stroke();
    ctx.restore();
  };

  const drawFunction: DrawHelpers['drawFunction'] = (
    fn,
    color,
    lineWidth = 2.4,
    options = {},
  ) => {
    const xMin = options.xMin ?? bounds.xMin;
    const xMax = options.xMax ?? bounds.xMax;
    const samples = options.samples ?? Math.max(320, Math.round(width * 1.2));
    const jumpThreshold = options.jumpThreshold ?? height * 0.85;
    const step = (xMax - xMin) / samples;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash(options.dash ?? []);
    ctx.beginPath();

    let penDown = false;
    let prevSy = 0;

    for (let i = 0; i <= samples; i++) {
      const x = xMin + i * step;
      const y = fn(x);
      if (!Number.isFinite(y)) {
        penDown = false;
        continue;
      }
      const p = toScreen(x, y);
      if (!penDown || Math.abs(p.y - prevSy) > jumpThreshold) {
        ctx.moveTo(p.x, p.y);
        penDown = true;
      } else {
        ctx.lineTo(p.x, p.y);
      }
      prevSy = p.y;
    }

    ctx.stroke();
    ctx.restore();
  };

  const drawPoint: DrawHelpers['drawPoint'] = (
    wx,
    wy,
    color,
    radius = 5,
    strokeColor = theme.background,
    strokeWidth = 2,
  ) => {
    const p = toScreen(wx, wy);
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    if (strokeWidth > 0) {
      ctx.lineWidth = strokeWidth;
      ctx.strokeStyle = strokeColor;
      ctx.stroke();
    }
    ctx.restore();
  };

  const drawVector: DrawHelpers['drawVector'] = (
    x1,
    y1,
    x2,
    y2,
    color,
    lineWidth = 2.2,
    headSize = 9,
  ) => {
    const a = toScreen(x1, y1);
    const b = toScreen(x2, y2);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - headSize * Math.cos(angle - 0.38), b.y - headSize * Math.sin(angle - 0.38));
    ctx.lineTo(b.x - headSize * Math.cos(angle + 0.38), b.y - headSize * Math.sin(angle + 0.38));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const drawScreenLabel: DrawHelpers['drawScreenLabel'] = (
    text,
    sx,
    sy,
    color,
    options = {},
  ) => {
    ctx.save();
    ctx.font = options.font ?? '600 12px system-ui, -apple-system, sans-serif';
    ctx.textAlign = options.align ?? 'left';
    ctx.textBaseline = 'middle';
    if (options.bg !== false) {
      const metrics = ctx.measureText(text);
      const padX = 4;
      const h = 16;
      let left = sx - padX;
      if (ctx.textAlign === 'center') left = sx - metrics.width / 2 - padX;
      else if (ctx.textAlign === 'right') left = sx - metrics.width - padX;
      ctx.fillStyle = theme.labelBg;
      ctx.beginPath();
      ctx.roundRect(left, sy - h / 2, metrics.width + padX * 2, h, 4);
      ctx.fill();
    }
    ctx.fillStyle = color;
    ctx.fillText(text, sx, sy);
    ctx.restore();
  };

  const drawLabel: DrawHelpers['drawLabel'] = (text, wx, wy, color, options = {}) => {
    const p = toScreen(wx, wy);
    drawScreenLabel(text, p.x + (options.offsetX ?? 8), p.y + (options.offsetY ?? -10), color, options);
  };

  return {
    theme,
    toScreen,
    drawGrid,
    drawAxes,
    drawSegment,
    drawPolyline,
    drawFunction,
    drawPoint,
    drawVector,
    drawLabel,
    drawScreenLabel,
  };
}
