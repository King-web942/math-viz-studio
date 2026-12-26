/**
 * Standalone Canvas2D geometric drawing helpers for plane geometry & conic workshops.
 * Always uses MATH_CANVAS_FONT for labels containing Greek letters or geometry symbols.
 */
import type { Pt, Line2D } from '../../math/planeGeometry';
import { getWorldBounds, type Viewport2D } from './coordinate';
import { MATH_CANVAS_FONT, type DrawHelpers } from './draw';

export function drawWorldCircle(
  ctx: CanvasRenderingContext2D,
  helpers: DrawHelpers,
  viewport: Viewport2D,
  center: Pt,
  radius: number,
  options: {
    stroke?: string;
    fill?: string;
    lineWidth?: number;
    dash?: number[];
  } = {},
): void {
  if (!Number.isFinite(radius) || radius <= 1e-6) return;
  const c = helpers.toScreen(center.x, center.y);
  const rx = Math.abs(radius * viewport.scaleX);
  const ry = Math.abs(radius * viewport.scaleY);
  if (rx > 4000 || ry > 4000) return;

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
  if (options.fill) {
    ctx.fillStyle = options.fill;
    ctx.fill();
  }
  if (options.stroke) {
    ctx.strokeStyle = options.stroke;
    ctx.lineWidth = options.lineWidth ?? 1.8;
    ctx.setLineDash(options.dash ?? []);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawWorldPolygon(
  ctx: CanvasRenderingContext2D,
  helpers: DrawHelpers,
  points: ReadonlyArray<Pt>,
  options: {
    stroke?: string;
    fill?: string;
    lineWidth?: number;
    dash?: number[];
  } = {},
): void {
  if (points.length < 3) return;
  ctx.save();
  ctx.beginPath();
  const p0 = helpers.toScreen(points[0].x, points[0].y);
  ctx.moveTo(p0.x, p0.y);
  for (let i = 1; i < points.length; i++) {
    const p = helpers.toScreen(points[i].x, points[i].y);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  if (options.fill) {
    ctx.fillStyle = options.fill;
    ctx.fill();
  }
  if (options.stroke) {
    ctx.strokeStyle = options.stroke;
    ctx.lineWidth = options.lineWidth ?? 2;
    ctx.lineJoin = 'round';
    ctx.setLineDash(options.dash ?? []);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Clips and draws an infinite line ax + by + c = 0 across the current viewport bounds.
 */
export function drawWorldInfiniteLine(
  helpers: DrawHelpers,
  viewport: Viewport2D,
  width: number,
  height: number,
  line: Line2D,
  color: string,
  lineWidth = 1.6,
  dash: number[] = [],
): void {
  const { a, b, c } = line;
  const norm = Math.hypot(a, b);
  if (norm < 1e-12) return;
  const bounds = getWorldBounds(viewport, width, height);
  const padX = (bounds.xMax - bounds.xMin) * 0.25;
  const padY = (bounds.yMax - bounds.yMin) * 0.25;
  const xMin = bounds.xMin - padX;
  const xMax = bounds.xMax + padX;
  const yMin = bounds.yMin - padY;
  const yMax = bounds.yMax + padY;

  if (Math.abs(b) >= Math.abs(a)) {
    const y1 = (-a * xMin - c) / b;
    const y2 = (-a * xMax - c) / b;
    helpers.drawSegment(xMin, y1, xMax, y2, color, lineWidth, dash);
  } else {
    const x1 = (-b * yMin - c) / a;
    const x2 = (-b * yMax - c) / a;
    helpers.drawSegment(x1, yMin, x2, yMax, color, lineWidth, dash);
  }
}

/**
 * Draws the smaller interior angle arc at `vertex` between rays to `p1` and `p2`.
 * Automatically places an optional math-font label along the bisector.
 */
export function drawWorldAngleArc(
  ctx: CanvasRenderingContext2D,
  helpers: DrawHelpers,
  vertex: Pt,
  p1: Pt,
  p2: Pt,
  color: string,
  options: {
    radiusPx?: number;
    label?: string;
    fill?: string;
    lineWidth?: number;
    forceSweepCCW?: boolean;
    /** Explicit mathematical direction: 'ccw' (+angle), 'cw' (-angle), or 'shortest' (default). */
    signedDirection?: 'ccw' | 'cw' | 'shortest';
  } = {},
): void {
  const v = helpers.toScreen(vertex.x, vertex.y);
  const s1 = helpers.toScreen(p1.x, p1.y);
  const s2 = helpers.toScreen(p2.x, p2.y);
  const a1 = Math.atan2(s1.y - v.y, s1.x - v.x);
  const a2 = Math.atan2(s2.y - v.y, s2.x - v.x);
  if (Math.hypot(s1.x - v.x, s1.y - v.y) < 1e-4 || Math.hypot(s2.x - v.x, s2.y - v.y) < 1e-4) return;

  const r = options.radiusPx ?? 24;
  let diff = a2 - a1;
  if (options.signedDirection === 'ccw') {
    // Canvas Y points down: math counter-clockwise (+θ) is negative diff in ctx.arc
    while (diff > 0) diff -= Math.PI * 2;
    while (diff <= -Math.PI * 2) diff += Math.PI * 2;
  } else if (options.signedDirection === 'cw') {
    // Canvas Y points down: math clockwise (-θ) is positive diff in ctx.arc
    while (diff < 0) diff += Math.PI * 2;
    while (diff >= Math.PI * 2) diff -= Math.PI * 2;
  } else if (options.forceSweepCCW) {
    while (diff < 0) diff += Math.PI * 2;
    while (diff >= Math.PI * 2) diff -= Math.PI * 2;
  } else {
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
  }
  const anticlockwise = diff < 0;

  ctx.save();
  if (options.fill) {
    ctx.beginPath();
    ctx.moveTo(v.x, v.y);
    ctx.arc(v.x, v.y, r, a1, a1 + diff, anticlockwise);
    ctx.closePath();
    ctx.fillStyle = options.fill;
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(v.x, v.y, r, a1, a1 + diff, anticlockwise);
  ctx.strokeStyle = color;
  ctx.lineWidth = options.lineWidth ?? 1.7;
  ctx.stroke();

  if (options.label) {
    const midAngle = a1 + diff * 0.5;
    const lx = v.x + Math.cos(midAngle) * (r + 14);
    const ly = v.y + Math.sin(midAngle) * (r + 14);
    ctx.font = MATH_CANVAS_FONT(12, 'normal');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeStyle = helpers.theme.background;
    ctx.lineWidth = 3.8;
    ctx.strokeText(options.label, lx, ly);
    ctx.fillStyle = color;
    ctx.fillText(options.label, lx, ly);
  }
  ctx.restore();
}

/**
 * Draws a crisp right-angle square symbol at `vertex` along directions toward `p1` and `p2`.
 */
export function drawWorldRightAngle(
  ctx: CanvasRenderingContext2D,
  helpers: DrawHelpers,
  vertex: Pt,
  p1: Pt,
  p2: Pt,
  color: string,
  sizePx = 10,
): void {
  const v = helpers.toScreen(vertex.x, vertex.y);
  const s1 = helpers.toScreen(p1.x, p1.y);
  const s2 = helpers.toScreen(p2.x, p2.y);
  const d1x = s1.x - v.x;
  const d1y = s1.y - v.y;
  const d2x = s2.x - v.x;
  const d2y = s2.y - v.y;
  const l1 = Math.hypot(d1x, d1y);
  const l2 = Math.hypot(d2x, d2y);
  if (l1 < 1e-4 || l2 < 1e-4) return;
  const u1x = (d1x / l1) * sizePx;
  const u1y = (d1y / l1) * sizePx;
  const u2x = (d2x / l2) * sizePx;
  const u2y = (d2y / l2) * sizePx;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(v.x + u1x, v.y + u1y);
  ctx.lineTo(v.x + u1x + u2x, v.y + u1y + u2y);
  ctx.lineTo(v.x + u2x, v.y + u2y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a draggable handle point with a subtle outer ring indicating interactivity.
 */
export function drawDraggableHandle(
  ctx: CanvasRenderingContext2D,
  helpers: DrawHelpers,
  pt: Pt,
  color: string,
  label: string,
  options: {
    active?: boolean;
    offsetX?: number;
    offsetY?: number;
    radius?: number;
  } = {},
): void {
  const p = helpers.toScreen(pt.x, pt.y);
  const r = options.radius ?? 6.5;
  ctx.save();
  // Outer interactive halo
  ctx.beginPath();
  ctx.arc(p.x, p.y, r + (options.active ? 6 : 4), 0, Math.PI * 2);
  ctx.fillStyle = options.active ? `${color}40` : `${color}22`;
  ctx.fill();
  ctx.restore();

  helpers.drawPoint(pt.x, pt.y, color, r, helpers.theme.background, 2);
  helpers.drawLabel(label, pt.x, pt.y, color, {
    offsetX: options.offsetX ?? 10,
    offsetY: options.offsetY ?? -12,
    font: MATH_CANVAS_FONT(13, 'bold'),
  });
}

/**
 * Screen-space hit test helper with generous 16px default radius so dragging handles
 * reliably intercepts pointer events without accidentally panning the canvas.
 */
export function hitTestHandle<K extends string>(
  screenPt: Pt,
  handles: ReadonlyArray<{ id: K; pt: Pt }>,
  helpers: DrawHelpers,
  radiusPx = 16,
): K | null {
  let bestId: K | null = null;
  let bestDist = radiusPx;
  for (const h of handles) {
    const s = helpers.toScreen(h.pt.x, h.pt.y);
    const d = Math.hypot(screenPt.x - s.x, screenPt.y - s.y);
    if (d <= bestDist) {
      bestDist = d;
      bestId = h.id;
    }
  }
  return bestId;
}

/**
 * Draws small equal-length tick marks perpendicular to segment AB at its midpoint.
 */
export function drawSegmentTicks(
  ctx: CanvasRenderingContext2D,
  helpers: DrawHelpers,
  a: Pt,
  b: Pt,
  color: string,
  count = 1,
): void {
  const sa = helpers.toScreen(a.x, a.y);
  const sb = helpers.toScreen(b.x, b.y);
  const dx = sb.x - sa.x;
  const dy = sb.y - sa.y;
  const len = Math.hypot(dx, dy);
  if (len < 16) return;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const mx = 0.5 * (sa.x + sb.x);
  const my = 0.5 * (sa.y + sb.y);
  const spacing = 4;
  const halfTick = 5;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  for (let i = 0; i < count; i++) {
    const offset = (i - (count - 1) / 2) * spacing;
    const cx = mx + ux * offset;
    const cy = my + uy * offset;
    ctx.beginPath();
    ctx.moveTo(cx - nx * halfTick, cy - ny * halfTick);
    ctx.lineTo(cx + nx * halfTick, cy + ny * halfTick);
    ctx.stroke();
  }
  ctx.restore();
}
