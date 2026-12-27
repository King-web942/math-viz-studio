import { describe, expect, it } from 'vitest';
import {
  LAB_CATEGORIES,
  LAB_METADATA,
  filterLabs,
  findLabById,
  groupLabsByCategory,
  validateLabRegistry,
} from '../labs';

const EXPECTED_PHASE1_IDS = [
  'trig-unit-circle',
  'conic-eccentricity',
  'solid-cross-section-3d',
  'derivative-secant-tangent',
] as const;

const EXPECTED_PHASE2_IDS = [
  'ivt-bisection',
  'riemann-ftc',
  'improper-integral-sub',
  'taylor-fourier-series',
  'multivariate-surface-3d',
] as const;

const EXPECTED_PHASE3_IDS = [
  'linear-transform',
  'nullspace-linear-system',
  'eigen-power-iteration',
  'svd-geometry',
] as const;

const EXPECTED_PHASE4_IDS = [
  'epsilon-delta-squeeze',
  'multi-plot-board',
  'area-solid-revolution',
  'complex-euler-plane',
] as const;

const EXPECTED_PHASE5_IDS = [
  'triangle-centers-euler-line',
  'circle-theorems-lab',
  'moving-point-locus-extrema',
  'geometric-transforms-models',
] as const;

const EXPECTED_PHASE6A_IDS = [
  'mean-value-curve-analysis',
  'ode-slope-phase-plane',
  'vector-field-green-2d',
] as const;

const EXPECTED_PHASE6B_IDS = [
  'space-geometry-quadrics-3d',
  'multiple-integrals-3d',
  'lagrange-multipliers-3d',
  'gauss-stokes-3d',
] as const;

const EXPECTED_PHASE7A_IDS = [
  'least-squares-subspaces-3d',
  'gram-schmidt-qr-3d',
  'quadratic-form-axes-3d',
] as const;

describe('lab registry', () => {
  it('contains valid unique metadata for all 31 labs across Phase 1-7A', () => {
    const result = validateLabRegistry(LAB_METADATA);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(LAB_METADATA).toHaveLength(31);

    const ids = LAB_METADATA.map((lab) => lab.id);
    for (const id of [
      ...EXPECTED_PHASE1_IDS,
      ...EXPECTED_PHASE2_IDS,
      ...EXPECTED_PHASE3_IDS,
      ...EXPECTED_PHASE4_IDS,
      ...EXPECTED_PHASE5_IDS,
      ...EXPECTED_PHASE6A_IDS,
      ...EXPECTED_PHASE6B_IDS,
      ...EXPECTED_PHASE7A_IDS,
    ]) {
      expect(ids).toContain(id);
    }
  });

  it('rejects duplicate IDs and empty fields', () => {
    const bad = [
      {
        id: 'dup',
        title: 'A',
        category: '初高中基础' as const,
        tags: ['t'],
        summary: 's',
        engine: '2d' as const,
        phase: 1,
      },
      {
        id: 'dup',
        title: '',
        category: '初高中基础' as const,
        tags: [],
        summary: '',
        engine: '2d' as const,
        phase: 0,
      },
    ];
    const result = validateLabRegistry(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(4);
  });

  it('filters labs by keyword and category accurately across all 7 phases', () => {
    expect(filterLabs(LAB_METADATA, '', '全部')).toHaveLength(31);
    expect(filterLabs(LAB_METADATA, '', '初高中基础')).toHaveLength(5);
    expect(filterLabs(LAB_METADATA, '', '平面几何')).toHaveLength(4);
    expect(filterLabs(LAB_METADATA, '', '大学微积分')).toHaveLength(15);
    expect(filterLabs(LAB_METADATA, '', '线性代数')).toHaveLength(7);

    // Phase 7A keyword search
    expect(filterLabs(LAB_METADATA, '最小二乘', '全部').map((l) => l.id)).toEqual([
      'least-squares-subspaces-3d',
    ]);
    expect(filterLabs(LAB_METADATA, '施密特', '全部').map((l) => l.id)).toEqual([
      'gram-schmidt-qr-3d',
    ]);
    expect(filterLabs(LAB_METADATA, '二次型', '全部').map((l) => l.id)).toEqual([
      'quadratic-form-axes-3d',
    ]);

    // Phase 6B keyword search
    expect(filterLabs(LAB_METADATA, '二次曲面', '全部').map((l) => l.id)).toEqual([
      'space-geometry-quadrics-3d',
    ]);
    expect(filterLabs(LAB_METADATA, '三重积分', '全部').map((l) => l.id)).toEqual([
      'multiple-integrals-3d',
    ]);
    expect(filterLabs(LAB_METADATA, '拉格朗日乘数法', '全部').map((l) => l.id)).toEqual([
      'lagrange-multipliers-3d',
    ]);
    expect(filterLabs(LAB_METADATA, '斯托克斯公式', '全部').map((l) => l.id)).toEqual([
      'gauss-stokes-3d',
    ]);

    // Phase 6A keyword search
    expect(filterLabs(LAB_METADATA, '中值定理', '全部').map((l) => l.id)).toEqual([
      'mean-value-curve-analysis',
    ]);
    expect(filterLabs(LAB_METADATA, '斜率场', '全部').map((l) => l.id)).toEqual([
      'ode-slope-phase-plane',
    ]);
    expect(filterLabs(LAB_METADATA, '格林公式', '全部').map((l) => l.id)).toEqual([
      'vector-field-green-2d',
    ]);

    // Phase 5 keyword search
    expect(filterLabs(LAB_METADATA, '欧拉线', '全部').map((l) => l.id)).toEqual([
      'triangle-centers-euler-line',
    ]);
    expect(filterLabs(LAB_METADATA, '托勒密', '全部').map((l) => l.id)).toEqual([
      'circle-theorems-lab',
    ]);
    expect(filterLabs(LAB_METADATA, '瓜豆', '全部').map((l) => l.id)).toEqual([
      'moving-point-locus-extrema',
    ]);
    expect(filterLabs(LAB_METADATA, '手拉手', '全部').map((l) => l.id)).toEqual([
      'geometric-transforms-models',
    ]);

    // Phase 4 keyword search
    expect(filterLabs(LAB_METADATA, '夹逼', '全部').map((l) => l.id)).toEqual([
      'epsilon-delta-squeeze',
    ]);
    expect(filterLabs(LAB_METADATA, '旋转体', '全部').map((l) => l.id)).toEqual([
      'area-solid-revolution',
    ]);
    expect(filterLabs(LAB_METADATA, '欧拉公式', '全部').map((l) => l.id)).toEqual([
      'complex-euler-plane',
    ]);
    expect(filterLabs(LAB_METADATA, '多函数', '全部').map((l) => l.id)).toEqual([
      'multi-plot-board',
    ]);

    // Phase 1 keyword search
    expect(filterLabs(LAB_METADATA, '离心率', '全部').map((l) => l.id)).toEqual([
      'conic-eccentricity',
    ]);
    expect(filterLabs(LAB_METADATA, '解析几何工坊', '全部').map((l) => l.id)).toEqual([
      'conic-eccentricity',
    ]);
    expect(filterLabs(LAB_METADATA, 'Three.js', '全部').map((l) => l.id)).toEqual([
      'solid-cross-section-3d',
      'area-solid-revolution',
    ]);

    // Phase 2 keyword search
    expect(filterLabs(LAB_METADATA, '二分', '全部').map((l) => l.id)).toEqual([
      'ivt-bisection',
    ]);
    expect(filterLabs(LAB_METADATA, '傅里叶', '全部').map((l) => l.id)).toEqual([
      'taylor-fourier-series',
    ]);
    expect(filterLabs(LAB_METADATA, '梯度', '全部').map((l) => l.id)).toEqual([
      'multivariate-surface-3d',
      'lagrange-multipliers-3d',
    ]);

    // Phase 3 keyword search
    expect(filterLabs(LAB_METADATA, '奇异值', '全部').map((l) => l.id)).toEqual([
      'svd-geometry',
    ]);
    expect(filterLabs(LAB_METADATA, '特征值', '全部').map((l) => l.id)).toEqual([
      'eigen-power-iteration',
      'quadratic-form-axes-3d',
    ]);
    expect(filterLabs(LAB_METADATA, '零空间', '全部').map((l) => l.id)).toEqual([
      'nullspace-linear-system',
    ]);
    expect(filterLabs(LAB_METADATA, '行列式', '全部').map((l) => l.id)).toEqual([
      'linear-transform',
    ]);
  });

  it('groups labs in textbook category and exact learning order', () => {
    expect([...LAB_CATEGORIES]).toEqual(['平面几何', '初高中基础', '大学微积分', '线性代数']);
    const groups = groupLabsByCategory(LAB_METADATA);
    expect(groups.map((g) => g.category)).toEqual([...LAB_CATEGORIES]);
    expect(groups.map((g) => [g.category, g.items.length])).toEqual([
      ['平面几何', 4],
      ['初高中基础', 5],
      ['大学微积分', 15],
      ['线性代数', 7],
    ]);

    expect(groups[0].items.map((l) => l.id)).toEqual([
      'triangle-centers-euler-line',
      'circle-theorems-lab',
      'geometric-transforms-models',
      'moving-point-locus-extrema',
    ]);
    expect(groups[1].items.map((l) => l.id)).toEqual([
      'multi-plot-board',
      'trig-unit-circle',
      'solid-cross-section-3d',
      'conic-eccentricity',
      'complex-euler-plane',
    ]);
    expect(groups[2].items.map((l) => l.id)).toEqual([
      'epsilon-delta-squeeze',
      'ivt-bisection',
      'derivative-secant-tangent',
      'mean-value-curve-analysis',
      'riemann-ftc',
      'improper-integral-sub',
      'area-solid-revolution',
      'ode-slope-phase-plane',
      'space-geometry-quadrics-3d',
      'multivariate-surface-3d',
      'lagrange-multipliers-3d',
      'multiple-integrals-3d',
      'vector-field-green-2d',
      'gauss-stokes-3d',
      'taylor-fourier-series',
    ]);
    expect(groups[3].items.map((l) => l.id)).toEqual([
      'linear-transform',
      'nullspace-linear-system',
      'least-squares-subspaces-3d',
      'gram-schmidt-qr-3d',
      'eigen-power-iteration',
      'quadratic-form-axes-3d',
      'svd-geometry',
    ]);
  });

  it('finds labs by id safely', () => {
    expect(findLabById(LAB_METADATA, 'trig-unit-circle')?.title).toContain('三角函数');
    expect(findLabById(LAB_METADATA, 'svd-geometry')?.title).toContain('奇异值分解');
    expect(findLabById(LAB_METADATA, 'missing-id')).toBeUndefined();
    expect(findLabById(LAB_METADATA, null)).toBeUndefined();
  });
});
