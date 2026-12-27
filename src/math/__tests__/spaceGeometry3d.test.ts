import { describe, expect, it } from 'vitest';
import {
  clipPolyline3DToSurface,
  computeDihedralAngle,
  computeLinePlaneAngle,
  computeQuadricTrace,
  computeSkewLinesPerpendicular,
  computeVectorOps3D,
  isPointInsideQuadricSurface,
} from '../spaceGeometry3d';

describe('spaceGeometry3d kernel', () => {
  it('computes analytical quadric traces including degenerate points, lines, and hyperbolas', () => {
    const ell = computeQuadricTrace('ellipsoid', 2, 1, 1, 'z', 0);
    expect(ell.isEmpty).toBe(false);
    expect(ell.kindLabel).toBe('椭圆');

    const ellEmpty = computeQuadricTrace('ellipsoid', 1, 1, 1, 'z', 2.0);
    expect(ellEmpty.isEmpty).toBe(true);

    const saddleCross = computeQuadricTrace('hyperbolic_paraboloid', 1, 1, 1, 'z', 0);
    expect(saddleCross.kindLabel).toContain('相交直线');
    expect(saddleCross.polylines2D).toHaveLength(2);

    const hyp2 = computeQuadricTrace('hyperboloid2', 1, 1, 1, 'z', 0);
    expect(hyp2.isEmpty).toBe(true);
  });

  it('computes line-plane angle, dihedral angle, and skew-lines common perpendicular accurately', () => {
    const lp = computeLinePlaneAngle({ x: 1, y: 0, z: 1 }, { x: 0, y: 0, z: 1 });
    expect(lp.angleRad).toBeCloseTo(Math.PI / 4, 6);

    const dh = computeDihedralAngle({ x: 0, y: 0, z: 1 }, { x: 0, y: -1, z: 0 });
    expect(dh.angleRad).toBeCloseTo(Math.PI / 2, 6);

    const sk = computeSkewLinesPerpendicular(
      { x: 0, y: 0, z: 1 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 0, z: -1 },
      { x: 0, y: 1, z: 0 },
    );
    expect(sk.kind).toBe('skew');
    expect(sk.distance).toBeCloseTo(2, 6);
    expect(sk.orthoResidual1).toBeLessThan(1e-8);
    expect(sk.orthoResidual2).toBeLessThan(1e-8);
  });

  it('computes dot, cross, and scalar triple product including coplanar degeneracy', () => {
    const ortho = computeVectorOps3D({ x: 2, y: 0, z: 0 }, { x: 0, y: 3, z: 0 }, { x: 0, y: 0, z: 4 });
    expect(ortho.dot).toBeCloseTo(0, 8);
    expect(ortho.parallelogramArea).toBeCloseTo(6, 6);
    expect(ortho.parallelepipedVolume).toBeCloseTo(24, 6);
    expect(ortho.isCoplanar).toBe(false);

    const flat = computeVectorOps3D({ x: 1, y: 2, z: 0 }, { x: -1, y: 3, z: 0 }, { x: 4, y: 1, z: 0 });
    expect(flat.isCoplanar).toBe(true);
    expect(flat.tripleProduct).toBe(0);
  });

  it('omits zero constant terms in paraboloid trace equations (no +0)', () => {
    const saddleX0 = computeQuadricTrace('hyperbolic_paraboloid', 1.2, 1.2, 1, 'x', 0);
    expect(saddleX0.eqLatex).not.toMatch(/\+\s*0(?![.\d])/);
    expect(saddleX0.eqLatex).toContain('z=-\\frac{y^2}');

    const saddleY0 = computeQuadricTrace('hyperbolic_paraboloid', 1.2, 1.2, 1, 'y', 0);
    expect(saddleY0.eqLatex).not.toMatch(/\+\s*0(?![.\d])/);

    const epX0 = computeQuadricTrace('elliptic_paraboloid', 1, 1, 1, 'x', 0);
    expect(epX0.eqLatex).not.toMatch(/\+\s*0(?![.\d])/);
  });

  it('clips 3D traces to surface mesh bounds and splits re-entering polylines', () => {
    const segs = clipPolyline3DToSurface('hyperbolic_paraboloid', 1, 1, 1, [
      { x: -1.0, y: 0, z: 1 },
      { x: -2.5, y: 0, z: 6 },
      { x: -2.5, y: 1, z: 5 },
      { x: 0, y: 0, z: 0 },
      { x: 1.0, y: 0, z: 1 },
    ]);
    expect(segs.length).toBeGreaterThanOrEqual(2);
    for (const seg of segs) {
      for (const p of seg) {
        expect(isPointInsideQuadricSurface('hyperbolic_paraboloid', 1, 1, 1, p)).toBe(true);
      }
    }

    const coneTrace = computeQuadricTrace('elliptic_cone', 1, 1, 1, 'x', 0.5, 2.8);
    for (const poly of coneTrace.polylines3D) {
      for (const p of poly) {
        expect(isPointInsideQuadricSurface('elliptic_cone', 1, 1, 1, p)).toBe(true);
      }
    }
  });
});
