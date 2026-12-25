import { describe, expect, it } from 'vitest';
import {
  CONE_HEIGHT,
  CONE_RADIUS,
  CYLINDER_HEIGHT,
  CYLINDER_RADIUS,
  buildPlaneBasis,
  computeConeCrossSection,
  computeCubeCrossSection,
  computeCylinderCrossSection,
} from '../crossSection3d';

describe('3D cross-section solvers', () => {
  it('computes exact square, diagonal rectangle, and regular hexagon on cube (a = 2)', () => {
    const horizontal = computeCubeCrossSection(buildPlaneBasis(0, 0, 0));
    expect(horizontal.vertexCount).toBe(4);
    expect(horizontal.area).toBeCloseTo(4.0, 6);
    expect(horizontal.shapeName).toBe('正方形');

    const diagonal = computeCubeCrossSection(buildPlaneBasis(0, 45, 0));
    expect(diagonal.vertexCount).toBe(4);
    expect(diagonal.area).toBeCloseTo(4 * Math.SQRT2, 5);
    expect(diagonal.shapeName).toBe('矩形');

    // Regular hexagon: plane perpendicular to body diagonal (1,1,1) through origin
    const hexAngle = (Math.acos(1 / Math.sqrt(3)) * 180) / Math.PI;
    const hexagon = computeCubeCrossSection(buildPlaneBasis(45, hexAngle, 0));
    expect(hexagon.vertexCount).toBe(6);
    expect(hexagon.area).toBeCloseTo(3 * Math.sqrt(3), 4);
    expect(hexagon.shapeName).toBe('六边形');

    // Out-of-range plane returns empty section
    const empty = computeCubeCrossSection(buildPlaneBasis(0, 0, 3.0));
    expect(empty.area).toBe(0);
    expect(empty.shapeName).toBe('无截面');
  });

  it('computes circle, ellipse, and vertical rectangle on cylinder', () => {
    const circle = computeCylinderCrossSection(buildPlaneBasis(0, 0, 0));
    expect(circle.shapeName).toBe('圆');
    expect(circle.area).toBeCloseTo(Math.PI * CYLINDER_RADIUS * CYLINDER_RADIUS, 2);

    const rect = computeCylinderCrossSection(buildPlaneBasis(25, 90, 0));
    expect(rect.shapeName).toBe('矩形');
    expect(rect.area).toBeCloseTo(2 * CYLINDER_RADIUS * CYLINDER_HEIGHT, 4);

    // Oblique 30° cut that stays strictly inside cylinder height
    const ellipse = computeCylinderCrossSection(buildPlaneBasis(0, 30, 0));
    expect(ellipse.shapeName).toBe('椭圆');
    const expectedArea = (Math.PI * CYLINDER_RADIUS * CYLINDER_RADIUS) / Math.cos((30 * Math.PI) / 180);
    expect(ellipse.area).toBeCloseTo(expectedArea, 2);
  });

  it('computes circle, triangle through apex, and empty out-of-range on cone', () => {
    // Horizontal cut at mid-height y = 0 => radius = R / 2
    const midCircle = computeConeCrossSection(buildPlaneBasis(0, 0, 0));
    expect(midCircle.shapeName).toBe('圆');
    const expectedR = CONE_RADIUS / 2;
    expect(midCircle.area).toBeCloseTo(Math.PI * expectedR * expectedR, 2);

    // Vertical plane through apex => isosceles triangle of base 2R and height H
    const triangle = computeConeCrossSection(buildPlaneBasis(0, 90, 0));
    expect(triangle.shapeName).toBe('三角形（过顶点）');
    expect(triangle.area).toBeCloseTo(CONE_RADIUS * CONE_HEIGHT, 2);

    // Plane parallel to generator => parabola arc closed by base chord
    const parabolaTilt = (Math.atan2(CONE_HEIGHT, CONE_RADIUS) * 180) / Math.PI;
    const parabola = computeConeCrossSection(buildPlaneBasis(0, parabolaTilt, -0.35));
    expect(parabola.shapeName).toContain('抛物线');
    expect(parabola.area).toBeGreaterThan(0.5);

    // Above apex => empty section
    const empty = computeConeCrossSection(buildPlaneBasis(0, 0, 2.5));
    expect(empty.area).toBe(0);
    expect(empty.shapeName).toBe('无截面');
  });
});
