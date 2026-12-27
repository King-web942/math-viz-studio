import { describe, expect, it } from 'vitest';
import {
  DOUBLE_REGIONS,
  TRIPLE_SOLIDS,
  integrateDoublePolar,
  integrateDoubleX,
  integrateDoubleY,
  verifyTripleBySliceZ,
} from '../multipleIntegrals';

describe('multipleIntegrals kernel', () => {
  it('verifies X-type, Y-type, and Polar double integrals match closely across regions', () => {
    const f = (x: number, y: number) => 0.4 * x * x + 0.3 * y + 0.7;
    for (const region of DOUBLE_REGIONS) {
      const vx = integrateDoubleX(region, f, 6);
      const vy = integrateDoubleY(region, f, 6);
      expect(Math.abs(vx - vy)).toBeLessThan(1e-3);
      const vp = integrateDoublePolar(region, f, 6);
      expect(Math.abs(vx - vp)).toBeLessThan(1e-3);
    }
  });

  it('uses exact π/4 polar upper bound (never π/2) for the triangle region', () => {
    const tri = DOUBLE_REGIONS.find((r) => r.id === 'triangle');
    expect(tri).toBeDefined();
    expect(tri!.thetaRange[0]).toBe(0);
    expect(tri!.thetaRange[1]).toBeCloseTo(Math.PI / 4, 8);
    expect(tri!.polarLatex).toContain('\\frac{\\pi}{4}');
    expect(tri!.polarLatex).not.toContain('\\frac{\\pi}{2}');
    // Default integrand 0.4*(x+y)+0.8 over triangle (0,0),(2,0),(1,1) equals 4/3 ≈ 1.3333
    const fDefault = (x: number, y: number) => 0.4 * (x + y) + 0.8;
    expect(integrateDoublePolar(tri!, fDefault, 6)).toBeCloseTo(4 / 3, 3);
  });

  it('produces strictly closed, finely subdivided boundary loops containing all corner points', () => {
    for (const region of DOUBLE_REGIONS) {
      const loops = region.boundaryPolylines();
      expect(loops.length).toBeGreaterThanOrEqual(1);
      for (const loop of loops) {
        expect(loop.length).toBeGreaterThanOrEqual(40);
        const first = loop[0];
        const last = loop[loop.length - 1];
        expect(Math.hypot(first.x - last.x, first.y - last.y)).toBeLessThan(1e-9);
        for (const corner of region.cornerPoints) {
          const hit = loop.some((p) => Math.hypot(p.x - corner.x, p.y - corner.y) < 1e-9);
          expect(hit).toBe(true);
        }
      }
    }
  });

  it('verifies exact analytical volumes vs 3D Gauss-Legendre & slice-by-z for all 3 solids', () => {
    for (const solid of TRIPLE_SOLIDS) {
      const vol3d = solid.integrateTriple();
      const volSlice = verifyTripleBySliceZ(solid, 6);
      expect(Math.abs(vol3d - solid.exactVolume)).toBeLessThan(5e-3);
      expect(Math.abs(volSlice - solid.exactVolume)).toBeLessThan(1e-3);
    }
  });
});
