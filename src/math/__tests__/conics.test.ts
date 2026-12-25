import { describe, expect, it } from 'vitest';
import {
  classifyConic,
  computeConicGeometry,
  computeConicVerification,
  sampleConicBranches,
} from '../conics';

describe('conics math core', () => {
  it('classifies circle, ellipse, parabola, and hyperbola cleanly', () => {
    expect(classifyConic(0)).toBe('circle');
    expect(classifyConic(0.6)).toBe('ellipse');
    expect(classifyConic(1.0)).toBe('parabola');
    expect(classifyConic(1.5)).toBe('hyperbola');
  });

  it('keeps circle non-degenerate at e = 0 with radius p', () => {
    const c = computeConicGeometry(1.8, 0);
    expect(c.kind).toBe('circle');
    expect(c.directrixX).toBeNull();
    expect(c.semiMajor).toBeCloseTo(1.8, 10);
    const branches = sampleConicBranches(1.8, 0, 40, 120);
    expect(branches).toHaveLength(1);
    for (const pt of branches[0]) {
      expect(Math.hypot(pt.x, pt.y)).toBeCloseTo(1.8, 6);
    }
  });

  it('satisfies focus-directrix ratio |PF| / |PH| = e for ellipse, parabola, and hyperbola', () => {
    const p = 1.6;
    for (const e of [0.55, 1.0, 1.6]) {
      const angles = [2.2, Math.PI, -2.1];
      for (const theta of angles) {
        const v = computeConicVerification(p, e, theta);
        expect(v).not.toBeNull();
        expect(v?.ratio).toBeCloseTo(e, 6);
      }
    }
  });

  it('computes accurate hyperbola branches and asymptote slopes', () => {
    const h = computeConicGeometry(1.2, 1.5);
    expect(h.kind).toBe('hyperbola');
    expect(h.semiMajor).toBeCloseTo(1.2 / 1.25, 10);
    expect(h.asymptoteSlope).toBeCloseTo(Math.sqrt(1.25), 8);
    const branches = sampleConicBranches(1.2, 1.5, 40, 400);
    expect(branches).toHaveLength(2);
    expect(branches[0].length).toBeGreaterThan(20);
    expect(branches[1].length).toBeGreaterThan(20);
  });
});
