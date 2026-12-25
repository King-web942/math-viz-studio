import { describe, expect, it } from 'vitest';
import {
  computeGridStep,
  formatTickValue,
  panByPixels,
  screenToWorld,
  worldToScreen,
  zoomAtPoint,
  type Viewport2D,
} from '../coordinate';

describe('Canvas2D coordinate helpers', () => {
  const viewport: Viewport2D = {
    centerX: 1.5,
    centerY: -0.5,
    scaleX: 60,
    scaleY: 80,
  };

  it('round-trips world and screen coordinates cleanly', () => {
    const w = 800;
    const h = 500;
    const s = worldToScreen(3.25, -2.75, viewport, w, h);
    const back = screenToWorld(s.x, s.y, viewport, w, h);
    expect(back.x).toBeCloseTo(3.25, 10);
    expect(back.y).toBeCloseTo(-2.75, 10);
  });

  it('computes 1-2-5 adaptive grid steps', () => {
    expect(computeGridStep(70)).toBe(1);
    expect(computeGridStep(35)).toBe(2);
    expect(computeGridStep(14)).toBe(5);
    expect(computeGridStep(700)).toBeCloseTo(0.1, 10);
    expect(computeGridStep(0)).toBe(1);
  });

  it('keeps the world point under the cursor fixed during zoomAtPoint', () => {
    const w = 900;
    const h = 600;
    const sx = 310;
    const sy = 215;
    const before = screenToWorld(sx, sy, viewport, w, h);
    const zoomed = zoomAtPoint(viewport, sx, sy, 1.5, w, h);
    const after = screenToWorld(sx, sy, zoomed, w, h);
    expect(after.x).toBeCloseTo(before.x, 10);
    expect(after.y).toBeCloseTo(before.y, 10);
  });

  it('clamps scale limits during zoom', () => {
    const zoomedIn = zoomAtPoint(viewport, 400, 300, 1000, 800, 600, 10, 300);
    expect(zoomedIn.scaleX).toBe(300);
    expect(zoomedIn.scaleY).toBe(300);
    const zoomedOut = zoomAtPoint(viewport, 400, 300, 0.001, 800, 600, 10, 300);
    expect(zoomedOut.scaleX).toBe(10);
    expect(zoomedOut.scaleY).toBe(10);
  });

  it('pans correctly in pixel deltas', () => {
    const next = panByPixels(viewport, 60, -80);
    expect(next.centerX).toBeCloseTo(0.5, 10);
    expect(next.centerY).toBeCloseTo(-1.5, 10);
  });

  it('formats near-zero ticks cleanly without -0', () => {
    expect(formatTickValue(-1e-12, 0.5)).toBe('0');
    expect(formatTickValue(2.5, 0.5)).toBe('2.5');
    expect(formatTickValue(4, 1)).toBe('4');
  });
});
