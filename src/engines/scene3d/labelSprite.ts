import * as THREE from 'three';

export interface SpriteCanvasMetrics {
  canvasW: number;
  canvasH: number;
  scaleX: number;
  scaleY: number;
  fontPx: number;
  padX: number;
  padY: number;
}

export interface PillLabelOptions {
  /** World-space height of the sprite (width is strictly derived from canvas aspect ratio). */
  worldHeight?: number;
  /** Tighter ~28% smaller padding/size preset for short angle & marker pills (e.g. θ, 投影). */
  compact?: boolean;
  /** Internal canvas font size in px (default 52 for crisp retina rendering). */
  fontPx?: number;
  textColor?: string;
  bgColor?: string;
  borderColor?: string;
  borderWidth?: number;
  fontWeight?: string | number;
  paddingX?: number;
  paddingY?: number;
  cornerRadius?: number;
  renderOrder?: number;
}

export interface AxisLabelOptions {
  worldHeight?: number;
  fontPx?: number;
  color: string;
  haloColor?: string;
  haloWidth?: number;
  fontWeight?: string | number;
  renderOrder?: number;
}

export const LABEL_SPRITE_FONT_STACK =
  '"Segoe UI", "Microsoft YaHei", "Cambria Math", system-ui, -apple-system, sans-serif';

/**
 * Pure sizing math guaranteeing sprite.scale aspect === canvas pixel aspect
 * so 3D text is NEVER horizontally squashed, stretched, or clipped.
 */
export function computeSpriteCanvasMetrics(
  textWidthPx: number,
  fontPx: number,
  padX: number,
  padY: number,
  worldHeight: number,
): SpriteCanvasMetrics {
  const safeTextW = Math.max(12, Math.ceil(textWidthPx));
  const safeFont = Math.max(16, Math.round(fontPx));
  const safePadX = Math.max(8, Math.round(padX));
  const safePadY = Math.max(6, Math.round(padY));
  const lineH = Math.ceil(safeFont * 1.28);
  const canvasW = Math.max(64, safeTextW + safePadX * 2);
  const canvasH = Math.max(48, lineH + safePadY * 2);
  const safeWorldH = Math.max(0.05, worldHeight);
  const scaleX = safeWorldH * (canvasW / canvasH);
  return {
    canvasW,
    canvasH,
    scaleX,
    scaleY: safeWorldH,
    fontPx: safeFont,
    padX: safePadX,
    padY: safePadY,
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function makeSpriteTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function measureTextWidth(text: string, font: string): number {
  const probe = document.createElement('canvas');
  const pCtx = probe.getContext('2d');
  if (!pCtx) {
    return text.length * 32;
  }
  pCtx.font = font;
  return pCtx.measureText(text).width;
}

/**
 * Creates a crisp, high-DPI rounded-pill 3D label sprite (for angles, points, vectors).
 * Always configures SRGBColorSpace, depthTest=false, renderOrder=999, and exact aspect scale.
 */
export function create3DPillLabelSprite(
  text: string,
  options: PillLabelOptions = {},
): THREE.Sprite {
  const isCompact = Boolean(options.compact);
  const fontPx = options.fontPx ?? (isCompact ? 48 : 52);
  const weight = options.fontWeight ?? 700;
  const font = `${weight} ${fontPx}px ${LABEL_SPRITE_FONT_STACK}`;
  const padX = options.paddingX ?? (isCompact ? 14 : 22);
  const padY = options.paddingY ?? (isCompact ? 7 : 12);
  const worldHeight = options.worldHeight ?? (isCompact ? 0.24 : 0.36);
  const borderWidth = options.borderWidth ?? (isCompact ? 3 : 4);

  const textWidthPx = measureTextWidth(text, font);
  const metrics = computeSpriteCanvasMetrics(
    textWidthPx,
    fontPx,
    padX + borderWidth,
    padY + borderWidth,
    worldHeight,
  );

  const canvas = document.createElement('canvas');
  canvas.width = metrics.canvasW;
  canvas.height = metrics.canvasH;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const inset = borderWidth / 2 + 2;
    const rx = inset;
    const ry = inset;
    const rw = canvas.width - inset * 2;
    const rh = canvas.height - inset * 2;
    const cornerRadius = options.cornerRadius ?? rh / 2;

    drawRoundedRectPath(ctx, rx, ry, rw, rh, cornerRadius);
    ctx.fillStyle = options.bgColor ?? 'rgba(255, 255, 255, 0.94)';
    ctx.fill();

    if (options.borderColor) {
      ctx.strokeStyle = options.borderColor;
      ctx.lineWidth = borderWidth;
      ctx.stroke();
    }

    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = options.textColor ?? '#0f172a';
    // Slight +1px optical nudge improves CJK / Greek vertical centering inside pill
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);
  }

  const texture = makeSpriteTexture(canvas);
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(metrics.scaleX, metrics.scaleY, 1);
  sprite.renderOrder = options.renderOrder ?? 999;
  return sprite;
}

/**
 * Creates a frameless, halo-stroked 3D axis label sprite (X / Y / Z / Re / Im / θ / eᵢ).
 * Never clips or squashes text; halo ensures high readability over both light and dark scenes.
 */
export function create3DAxisLabelSprite(
  text: string,
  options: AxisLabelOptions,
): THREE.Sprite {
  const fontPx = options.fontPx ?? 56;
  const weight = options.fontWeight ?? 700;
  const font = `${weight} ${fontPx}px ${LABEL_SPRITE_FONT_STACK}`;
  const haloWidth = options.haloWidth ?? 10;
  const padX = Math.max(16, Math.ceil(haloWidth + 8));
  const padY = Math.max(12, Math.ceil(haloWidth + 6));
  const worldHeight = options.worldHeight ?? 0.34;

  const textWidthPx = measureTextWidth(text, font);
  const metrics = computeSpriteCanvasMetrics(textWidthPx, fontPx, padX, padY, worldHeight);

  const canvas = document.createElement('canvas');
  canvas.width = metrics.canvasW;
  canvas.height = metrics.canvasH;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    if (options.haloColor) {
      ctx.strokeStyle = options.haloColor;
      ctx.lineWidth = haloWidth;
      ctx.strokeText(text, canvas.width / 2, canvas.height / 2 + 1);
    }
    ctx.fillStyle = options.color;
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);
  }

  const texture = makeSpriteTexture(canvas);
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(metrics.scaleX, metrics.scaleY, 1);
  sprite.renderOrder = options.renderOrder ?? 999;
  return sprite;
}
