import { describe, expect, it } from 'vitest';
import {
  applyMatrix2,
  applyMatrix3,
  classifyDeterminant,
  det2,
  det3,
  formatMatrix2Latex,
  formatMatrix3Latex,
  IDENTITY_2,
  IDENTITY_3,
  interpolateFromIdentity2,
  interpolateFromIdentity3,
  lerpMatrix2,
  lerpMatrix3,
  rank2,
  rank3,
  TRANSFORM_PRESETS_2D,
  TRANSFORM_PRESETS_3D,
  type Matrix2,
  type Matrix3,
} from '../linearTransform';

describe('linearTransform math core', () => {
  it('computes 2x2 and 3x3 determinants accurately across presets and edge cases', () => {
    expect(det2(IDENTITY_2)).toBe(1);
    expect(det3(IDENTITY_3)).toBe(1);

    expect(
      det2([
        [3, 2],
        [1, 4],
      ]),
    ).toBe(10);
    expect(
      det2([
        [0, 1],
        [1, 0],
      ]),
    ).toBe(-1);

    expect(
      det3([
        [2, 1, 0],
        [0, 3, -1],
        [1, 0, 2],
      ]),
    ).toBe(11);

    for (const preset of TRANSFORM_PRESETS_2D) {
      expect(Number.isFinite(det2(preset.matrix))).toBe(true);
    }
    for (const preset of TRANSFORM_PRESETS_3D) {
      expect(Number.isFinite(det3(preset.matrix))).toBe(true);
    }
  });

  it('computes rank2 and rank3 accurately including zero, rank-deficient, and full-rank matrices', () => {
    expect(
      rank2([
        [0, 0],
        [0, 0],
      ]),
    ).toBe(0);
    expect(
      rank2([
        [1, 0.5],
        [2, 1],
      ]),
    ).toBe(1);
    expect(
      rank2([
        [0, 1],
        [2, 3],
      ]),
    ).toBe(2);
    expect(
      rank2([
        [1e-4, 0],
        [0, 1e-4],
      ]),
    ).toBe(2);

    expect(
      rank3([
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ]),
    ).toBe(0);
    expect(
      rank3([
        [1, 2, -1],
        [2, 4, -2],
        [-3, -6, 3],
      ]),
    ).toBe(1);
    expect(
      rank3([
        [0, 1, 2],
        [1, 0, 1],
        [1, 1, 3],
      ]),
    ).toBe(2);
    expect(rank3(IDENTITY_3)).toBe(3);

    // Heterogeneous-scale rank stability
    expect(
      rank2([
        [1e6, 0],
        [0, 1],
      ]),
    ).toBe(2);
    expect(
      rank2([
        [1, 1e7],
        [0, 1],
      ]),
    ).toBe(2);
    expect(
      rank3([
        [1, 1e7, 0],
        [0, 1, 0],
        [0, 0, 1],
      ]),
    ).toBe(3);
  });

  it('interpolates cleanly between identity and target with [0, 1] clamping', () => {
    const target2: Matrix2 = [
      [2, -1],
      [0.5, 3],
    ];
    expect(interpolateFromIdentity2(target2, 0)).toEqual(IDENTITY_2);
    expect(interpolateFromIdentity2(target2, -0.5)).toEqual(IDENTITY_2);
    expect(interpolateFromIdentity2(target2, 1)).toEqual(target2);
    expect(interpolateFromIdentity2(target2, 1.8)).toEqual(target2);
    expect(lerpMatrix2(IDENTITY_2, target2, 0.5)).toEqual([
      [1.5, -0.5],
      [0.25, 2],
    ]);

    const target3: Matrix3 = [
      [2, 1, 0],
      [0, -1, 2],
      [1, 0, 3],
    ];
    expect(interpolateFromIdentity3(target3, 0)).toEqual(IDENTITY_3);
    expect(interpolateFromIdentity3(target3, -1)).toEqual(IDENTITY_3);
    expect(interpolateFromIdentity3(target3, 1)).toEqual(target3);
    expect(interpolateFromIdentity3(target3, 2)).toEqual(target3);
    expect(lerpMatrix3(IDENTITY_3, target3, 0.5)).toEqual([
      [1.5, 0.5, 0],
      [0, 0, 1],
      [0.5, 0, 2],
    ]);
  });

  it('applies 2D and 3D matrices to vectors accurately', () => {
    expect(
      applyMatrix2(
        [
          [2, -1],
          [1, 3],
        ],
        { x: 3, y: 2 },
      ),
    ).toEqual({ x: 4, y: 9 });

    expect(
      applyMatrix3(
        [
          [1, 2, 0],
          [0, -1, 3],
          [2, 0, 1],
        ],
        { x: 1, y: 2, z: -1 },
      ),
    ).toEqual({ x: 5, y: -5, z: 1 });
  });

  it('classifies determinant orientation and dimensional collapse accurately', () => {
    const pos = classifyDeterminant(2.5, 2, 2);
    expect(pos.orientation).toBe('positive');
    expect(pos.absDet).toBe(2.5);
    expect(pos.collapsedDim).toBe(0);

    const rev = classifyDeterminant(-1.5, 3, 3);
    expect(rev.orientation).toBe('reversed');
    expect(rev.absDet).toBe(1.5);
    expect(rev.collapsedDim).toBe(0);

    const col1 = classifyDeterminant(0, 1, 2);
    expect(col1.orientation).toBe('collapsed');
    expect(col1.collapsedDim).toBe(1);

    const col0 = classifyDeterminant(0, 0, 3);
    expect(col0.orientation).toBe('collapsed');
    expect(col0.collapsedDim).toBe(3);

    const smallFull = classifyDeterminant(
      det3([
        [1e-3, 0, 0],
        [0, 1e-3, 0],
        [0, 0, 1e-3],
      ]),
      3,
      3,
    );
    expect(smallFull.orientation).toBe('positive');
    expect(smallFull.det).toBeCloseTo(1e-9, 15);
    expect(smallFull.collapsedDim).toBe(0);
  });

  it('sanitizes -0.00 in LaTeX matrix formatting', () => {
    const m2: Matrix2 = [
      [-1e-8, -0],
      [1.234, -2.5],
    ];
    const latex2 = formatMatrix2Latex(m2, 2);
    expect(latex2).not.toContain('-0.00');
    expect(latex2).toContain('0.00 & 0.00');

    const m3: Matrix3 = [
      [-0.0001, 0, -0],
      [0, -1e-9, 1],
      [2, -3, -0.001],
    ];
    const latex3 = formatMatrix3Latex(m3, 2);
    expect(latex3).not.toContain('-0.00');
  });
});
