/**
 * High-resolution PNG exporter for both 2D Canvas and 3D WebGL (Three.js) views.
 * - 3D views invoke a fresh synchronous render before compositing onto a solid theme-colored offscreen canvas.
 * - Multi-canvas 2D views align strictly to devicePixelRatio and DOM coordinates to avoid clipping or black output.
 */

export type WebGLCaptureFn = () => {
  dataUrl: string;
  width: number;
  height: number;
  domElement?: HTMLCanvasElement;
} | null;

const activeWebGLCapturers = new Set<WebGLCaptureFn>();

export function registerWebGLCapturer(fn: WebGLCaptureFn): () => void {
  activeWebGLCapturers.add(fn);
  return () => {
    activeWebGLCapturers.delete(fn);
  };
}

function formatTimestamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export function buildExportFilename(labTitle: string): string {
  const cleaned = labTitle.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || 'mathviz';
  return `${cleaned}_${formatTimestamp()}.png`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法解码画布图像'));
    img.src = src;
  });
}

/**
 * Composites every visible canvas inside `containerEl` (including freshly rendered 3D WebGL canvases)
 * onto a solid theme-colored HiDPI offscreen canvas and returns a non-black PNG data URL.
 */
export async function captureStageAsPngDataUrl(
  containerEl: HTMLElement | null,
  isDark: boolean,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const bg = isDark ? '#0b1220' : '#ffffff';

  if (!containerEl) {
    // Fallback when container isn't provided: return freshest single WebGL capture
    if (activeWebGLCapturers.size > 0) {
      const lastCapture = Array.from(activeWebGLCapturers)[activeWebGLCapturers.size - 1];
      const grabbed = lastCapture();
      if (grabbed && grabbed.dataUrl.startsWith('data:image/png')) {
        const img = await loadImage(grabbed.dataUrl);
        const out = document.createElement('canvas');
        out.width = Math.max(1, grabbed.width);
        out.height = Math.max(1, grabbed.height);
        const ctx = out.getContext('2d');
        if (!ctx) throw new Error('无法创建导出画布上下文');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, out.width, out.height);
        ctx.drawImage(img, 0, 0, out.width, out.height);
        return { dataUrl: out.toDataURL('image/png'), width: out.width, height: out.height };
      }
    }
    throw new Error('未找到可导出的画布容器');
  }

  // Trigger a fresh synchronous WebGL frame capture for every mounted Scene3D canvas
  const webglByElement = new Map<HTMLCanvasElement, HTMLImageElement>();
  const webglFallbackList: Array<{ width: number; height: number; img: HTMLImageElement }> = [];
  for (const fn of activeWebGLCapturers) {
    const grabbed = fn();
    if (grabbed && grabbed.dataUrl.startsWith('data:image/png')) {
      const img = await loadImage(grabbed.dataUrl);
      if (grabbed.domElement) {
        webglByElement.set(grabbed.domElement, img);
      } else {
        webglFallbackList.push({ width: grabbed.width, height: grabbed.height, img });
      }
    }
  }

  const canvases = Array.from(containerEl.querySelectorAll('canvas')).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 8 && r.height > 8 && el.width > 0 && el.height > 0;
  });

  // If no canvases found inside container (unlikely), fallback to last captured WebGL frame
  if (canvases.length === 0) {
    const first = webglByElement.values().next().value ?? webglFallbackList[0]?.img;
    if (first) {
      const out = document.createElement('canvas');
      out.width = Math.max(1, first.naturalWidth || first.width);
      out.height = Math.max(1, first.naturalHeight || first.height);
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error('无法创建导出画布上下文');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(first, 0, 0, out.width, out.height);
      return { dataUrl: out.toDataURL('image/png'), width: out.width, height: out.height };
    }
    throw new Error('当前页面没有可导出的画布');
  }

  // Single pure-3D canvas fast path preserves full native WebGL buffer resolution
  if (canvases.length === 1 && webglByElement.has(canvases[0])) {
    const img = webglByElement.get(canvases[0])!;
    const out = document.createElement('canvas');
    out.width = Math.max(1, canvases[0].width);
    out.height = Math.max(1, canvases[0].height);
    const ctx = out.getContext('2d');
    if (!ctx) throw new Error('无法创建导出画布上下文');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(img, 0, 0, out.width, out.height);
    return { dataUrl: out.toDataURL('image/png'), width: out.width, height: out.height };
  }

  const rects = canvases.map((c) => c.getBoundingClientRect());
  const minX = Math.min(...rects.map((r) => r.left));
  const minY = Math.min(...rects.map((r) => r.top));
  const maxX = Math.max(...rects.map((r) => r.right));
  const maxY = Math.max(...rects.map((r) => r.bottom));
  const cssW = Math.max(1, maxX - minX);
  const cssH = Math.max(1, maxY - minY);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const out = document.createElement('canvas');
  out.width = Math.round(cssW * dpr);
  out.height = Math.round(cssH * dpr);
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('无法创建 2D 导出画布上下文');

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, out.width, out.height);

  for (let i = 0; i < canvases.length; i++) {
    const src = canvases[i];
    const r = rects[i];
    const dx = Math.round((r.left - minX) * dpr);
    const dy = Math.round((r.top - minY) * dpr);
    const dw = Math.round(r.width * dpr);
    const dh = Math.round(r.height * dpr);
    const glImg = webglByElement.get(src);
    if (glImg) {
      ctx.drawImage(glImg, 0, 0, glImg.naturalWidth || glImg.width, glImg.naturalHeight || glImg.height, dx, dy, dw, dh);
    } else {
      ctx.drawImage(src, 0, 0, src.width, src.height, dx, dy, dw, dh);
    }
  }

  // Subtle divider lines between multi-canvas panes
  if (canvases.length > 1) {
    ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.28)' : 'rgba(100,116,139,0.28)';
    ctx.lineWidth = Math.max(1, Math.round(dpr));
    for (const r of rects) {
      ctx.strokeRect(
        Math.round((r.left - minX) * dpr),
        Math.round((r.top - minY) * dpr),
        Math.round(r.width * dpr),
        Math.round(r.height * dpr),
      );
    }
  }

  return { dataUrl: out.toDataURL('image/png'), width: out.width, height: out.height };
}

export function triggerPngDownload(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
