import { describe, expect, it } from 'vitest';
import {
  integrateOdeRK4,
  sampleSlopeField,
  solveDampedOscillator,
} from '../odeSolver';

describe('odeSolver kernel (RK4 & 2nd-order damped oscillator)', () => {
  it('integrates y′ = y, y(0) = 1 accurately against e at x = 1', () => {
    const traj = integrateOdeRK4((_x, y) => y, 0, 1, {
      xMin: -2,
      xMax: 1,
      yMin: -5,
      yMax: 5,
      step: 0.02,
    });
    const last = traj.points[traj.points.length - 1];
    expect(last.x).toBeCloseTo(1, 4);
    expect(Math.abs(last.y - Math.E)).toBeLessThan(1e-4);
    expect(traj.hitBlowupForward).toBe(false);
    expect(traj.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
  });

  it('safely truncates finite-time blow-up y′ = y², y(0) = 1 near x = 1⁻ with zero NaN', () => {
    const traj = integrateOdeRK4((_x, y) => y * y, 0, 1, {
      xMin: -3,
      xMax: 3,
      yMin: -6,
      yMax: 6,
      step: 0.025,
    });
    expect(traj.hitBlowupForward).toBe(true);
    expect(traj.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    const maxX = Math.max(...traj.points.map((p) => p.x));
    expect(maxX).toBeLessThan(1.0);
    expect(maxX).toBeGreaterThan(0.8);
  });

  it('samples finite normalized slope field segments and skips poles', () => {
    const segs = sampleSlopeField((x, y) => -x / y, { xMin: -2, xMax: 2, yMin: -2, yMax: 2 }, 10, 10);
    expect(segs.length).toBeGreaterThan(80);
    expect(segs.every((s) => Number.isFinite(s.dx) && Number.isFinite(s.dy))).toBe(true);
  });

  it('classifies all 4 damping regimes and formats exact radical roots', () => {
    const undamped = solveDampedOscillator(1, 0, 4, 1.5, 0);
    expect(undamped.regime).toBe('undamped');
    expect(undamped.rootsLatex).toContain('2i');
    expect(undamped.evalAt(0).y).toBeCloseTo(1.5, 8);
    expect(undamped.evalAt(Math.PI / 2).y).toBeCloseTo(-1.5, 8);

    const under = solveDampedOscillator(1, 0.8, 4, 1.5, 0);
    expect(under.regime).toBe('underdamped');
    expect(under.discriminant).toBeLessThan(0);
    expect(under.rootsLatex).toContain('-\\frac{2}{5} \\pm \\frac{4\\sqrt{6}}{5}i');
    expect(under.envelopeAt).not.toBeNull();
    expect(Math.abs(under.evalAt(10).y)).toBeLessThan(0.1);

    const crit = solveDampedOscillator(1, 4, 4, 1.5, 0);
    expect(crit.regime).toBe('critical');
    expect(crit.rootsLatex).toContain('-2');
    expect(crit.evalAt(0).y).toBeCloseTo(1.5, 8);

    const over = solveDampedOscillator(1, 4, 2, 1.5, 0);
    expect(over.regime).toBe('overdamped');
    expect(over.rootsLatex).toContain('\\lambda_{1,2} = -2 \\pm \\sqrt{2}');
    // Check numerical derivative matches closed-form velocity v(t)
    const t = 0.7;
    const h = 1e-5;
    const numV = (over.evalAt(t + h).y - over.evalAt(t - h).y) / (2 * h);
    expect(numV).toBeCloseTo(over.evalAt(t).v, 5);
  });

  it('computes exact integer-reduced discriminant and radical roots for finite decimals (m=3.1, c=4, k=1)', () => {
    const sol = solveDampedOscillator(3.1, 4.0, 1.0, 1.5, 0);
    expect(sol.regime).toBe('overdamped');
    expect(sol.discriminantLatex).toBe('\\frac{18}{5} = 3.6');
    expect(sol.rootsLatex).toContain('\\frac{-20 \\pm 3\\sqrt{10}}{31}');
    expect(sol.rootsLatex).toContain('-0.34');
    expect(sol.rootsLatex).toContain('-0.95');
    expect(sol.solutionLatex).toContain('\\approx');
  });
});
