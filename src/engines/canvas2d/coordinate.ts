export interface Vec2 {
  x: number;
  y: number;
}

export interface Viewport2D {
  /** World X coordinate at the center of the canvas. */
  centerX: number;
  /** World Y coordinate at the center of the canvas. */
  centerY: number;
  /** Pixels per world unit along X. */
  scaleX: number;
  /** Pixels per world unit along Y. */
  scaleY: number;
}

export interface WorldBounds {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export function worldToScreen(
  wx: number,
  wy: number,
  viewport: Viewport2D,
  width: number,
  height: number,
): Vec2 {
  return {
    x: width / 2 + (wx - viewport.centerX) * viewport.scaleX,
    y: height / 2 - (wy - viewport.centerY) * viewport.scaleY,
  };
}

export function screenToWorld(
  sx: number,
  sy: number,
  viewport: Viewport2D,
  width: number,
  height: number,
): Vec2 {
  return {
    x: viewport.centerX + (sx - width / 2) / viewport.scaleX,
    y: viewport.centerY - (sy - height / 2) / viewport.scaleY,
  };
}

export function getWorldBounds(
  viewport: Viewport2D,
  width: number,
  height: number,
): WorldBounds {
  const halfW = width / (2 * viewport.scaleX);
  const halfH = height / (2 * viewport.scaleY);
  return {
    xMin: viewport.centerX - halfW,
    xMax: viewport.centerX + halfW,
    yMin: viewport.centerY - halfH,
    yMax: viewport.centerY + halfH,
  };
}

/**
 * Returns a clean 1-2-5 * 10^k grid step so grid lines stay near targetPixels apart.
 */
export function computeGridStep(pixelsPerUnit: number, targetPixels = 72): number {
  if (!Number.isFinite(pixelsPerUnit) || pixelsPerUnit <= 0) {
    return 1;
  }
  const rawStep = targetPixels / pixelsPerUnit;
  const exponent = Math.floor(Math.log10(rawStep));
  const magnitude = Math.pow(10, exponent);
  const normalized = rawStep / magnitude;

  if (normalized <= 1.5) return 1 * magnitude;
  if (normalized <= 3.5) return 2 * magnitude;
  if (normalized <= 7.5) return 5 * magnitude;
  return 10 * magnitude;
}

export function clampScale(scale: number, minScale: number, maxScale: number): number {
  return Math.min(maxScale, Math.max(minScale, scale));
}

export function zoomAtPoint(
  viewport: Viewport2D,
  screenX: number,
  screenY: number,
  factor: number,
  width: number,
  height: number,
  minScale = 12,
  maxScale = 480,
): Viewport2D {
  const anchor = screenToWorld(screenX, screenY, viewport, width, height);
  const nextScaleX = clampScale(viewport.scaleX * factor, minScale, maxScale);
  const nextScaleY = clampScale(viewport.scaleY * factor, minScale, maxScale);

  const nextCenterX = anchor.x - (screenX - width / 2) / nextScaleX;
  const nextCenterY = anchor.y + (screenY - height / 2) / nextScaleY;

  return {
    centerX: nextCenterX,
    centerY: nextCenterY,
    scaleX: nextScaleX,
    scaleY: nextScaleY,
  };
}

export function panByPixels(
  viewport: Viewport2D,
  dxPixels: number,
  dyPixels: number,
): Viewport2D {
  return {
    ...viewport,
    centerX: viewport.centerX - dxPixels / viewport.scaleX,
    centerY: viewport.centerY + dyPixels / viewport.scaleY,
  };
}

export function formatTickValue(value: number, step: number): string {
  const rounded = Math.abs(value) < step * 1e-6 ? 0 : value;
  const decimals = step >= 1 ? 0 : Math.min(4, Math.max(0, -Math.floor(Math.log10(step)) + 1));
  const text = rounded.toFixed(decimals);
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}
