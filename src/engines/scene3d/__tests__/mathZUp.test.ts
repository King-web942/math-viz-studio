import { describe, expect, it, vi } from 'vitest';
import { disposeObject3D } from '../dispose';
import { formatCleanFixed, mathToThree, normalizeZero, threeToMath } from '../mathZUp';

describe('mathZUp right-handed Z-up coordinate system & dispose', () => {
  it('maps math (x, y, z) to Three.js (y, z, x) with det = +1 and exact inverse', () => {
    const ex = mathToThree(1, 0, 0);
    const ey = mathToThree(0, 1, 0);
    const ez = mathToThree(0, 0, 1);
    // Right-hand rule: ex × ey = ez
    const cross = ex.clone().cross(ey);
    expect(cross.x).toBeCloseTo(ez.x, 8);
    expect(cross.y).toBeCloseTo(ez.y, 8);
    expect(cross.z).toBeCloseTo(ez.z, 8);
    // +Z points strictly upward in Three.js (+Y)
    expect(ez.y).toBe(1);
    expect(threeToMath(mathToThree(1.5, -2.3, 4.1))).toEqual({ x: 1.5, y: -2.3, z: 4.1 });
  });

  it('normalizes negative zero cleanly', () => {
    expect(Object.is(normalizeZero(-0), 0)).toBe(true);
    expect(Object.is(normalizeZero(-1e-12), 0)).toBe(true);
    expect(formatCleanFixed(-0, 4)).toBe('0.0000');
    expect(formatCleanFixed(-0.00002, 4)).toBe('0.0000');
  });

  it('invokes node.dispose() for InstancedMesh buffers inside disposeObject3D', () => {
    const geoDispose = vi.fn();
    const matDispose = vi.fn();
    const nodeDispose = vi.fn();
    disposeObject3D({
      children: [
        {
          geometry: { dispose: geoDispose },
          material: { dispose: matDispose },
          dispose: nodeDispose,
        },
      ],
    });
    expect(geoDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(1);
    expect(nodeDispose).toHaveBeenCalledTimes(1);
  });
});
