import { describe, expect, it } from 'vitest';
import { extractConstraintBranches, solveLagrangeConstrained } from '../lagrangeMultipliers';

describe('lagrangeMultipliers kernel', () => {
  it('finds exact extrema on ellipse x²/4 + y² = 1 for f(x,y) = xy', () => {
    const res = solveLagrangeConstrained(
      (x, y) => x * y,
      (x, y) => (x * x) / 4 + y * y - 1,
      2.6,
      64,
    );
    expect(res.branches).toHaveLength(1);
    expect(res.isConstantOnConstraint).toBe(false);
    expect(res.extrema).toHaveLength(4);
    const maxs = res.extrema.filter((e) => e.kind === 'local_max');
    const mins = res.extrema.filter((e) => e.kind === 'local_min');
    expect(maxs).toHaveLength(2);
    expect(mins).toHaveLength(2);
    expect(maxs[0].z).toBeCloseTo(1, 3);
    expect(mins[0].z).toBeCloseTo(-1, 3);
  });

  it('keeps multi-branch hyperbola xy = 1 strictly separated with no cross-branch fly-lines', () => {
    const branches = extractConstraintBranches((x, y) => x * y - 1, 3.0, 60);
    expect(branches.length).toBe(2);
    // All points in one branch stay strictly in the same sign quadrant
    for (const br of branches) {
      const signs = new Set(br.points.map((p) => (p.x >= 0 ? '+' : '-')));
      expect(signs.size).toBe(1);
    }

    const res = solveLagrangeConstrained(
      (x, y) => 0.25 * (x * x + y * y),
      (x, y) => x * y - 1,
      3.0,
      60,
    );
    expect(res.extrema.length).toBeGreaterThanOrEqual(2);
    expect(res.extrema.every((e) => Math.abs(e.z - 0.5) < 0.02)).toBe(true);
  });

  it('detects constant objective on constraint circle without spamming extrema', () => {
    const res = solveLagrangeConstrained(
      (x, y) => x * x + y * y,
      (x, y) => x * x + y * y - 2.25,
      2.6,
      60,
    );
    expect(res.isConstantOnConstraint).toBe(true);
    expect(res.extrema).toHaveLength(0);
    expect(res.notice).toContain('恒为定值');
  });
});
