import { describe, expect, it } from 'vitest';
import { computeSpriteCanvasMetrics } from '../labelSprite';

describe('3D labelSprite aspect-preserving metrics', () => {
  it('strictly preserves canvasW / canvasH === scaleX / scaleY to prevent horizontal squash', () => {
    for (const widthPx of [28, 96, 180, 320, 480]) {
      const m = computeSpriteCanvasMetrics(widthPx, 52, 26, 16, 0.34);
      expect(m.canvasW).toBeGreaterThanOrEqual(widthPx + 52);
      expect(m.canvasH).toBeGreaterThan(52);
      expect(m.scaleX / m.scaleY).toBeCloseTo(m.canvasW / m.canvasH, 6);
    }
  });

  it('grows sprite width dynamically for longer angle strings like θ = 252°', () => {
    const shortM = computeSpriteCanvasMetrics(42, 52, 24, 14, 0.3);
    const longM = computeSpriteCanvasMetrics(240, 52, 24, 14, 0.3);
    expect(longM.canvasW).toBeGreaterThan(shortM.canvasW);
    expect(longM.scaleX).toBeGreaterThan(shortM.scaleX);
    expect(longM.scaleY).toBe(shortM.scaleY);
  });
});
