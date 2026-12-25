import { describe, expect, it } from 'vitest';
import {
  computePiGridStep,
  degToRad,
  formatDegAndRadLatex,
  formatDegBadgeLabel,
  formatPiTickParts,
  formatRadAsPiFractionLatex,
  formatRadianBoundLatex,
  parsePiExpression,
  radToDeg,
  snapToPiStep,
} from '../angleFormat';
import { getIntegrationFunction } from '../integration';

describe('angleFormat vertical true-fraction radian formatter', () => {
  it('converts degrees and radians accurately', () => {
    expect(degToRad(180)).toBeCloseTo(Math.PI, 12);
    expect(radToDeg(Math.PI / 3)).toBeCloseTo(60, 10);
  });

  it('reduces special and denom<=36 integer angles to strict vertical \\frac{p\\pi}{q} (no slash text)', () => {
    const cases: Array<[number, string]> = [
      [0, '0'],
      [30, '\\frac{\\pi}{6}'],
      [45, '\\frac{\\pi}{4}'],
      [60, '\\frac{\\pi}{3}'],
      [90, '\\frac{\\pi}{2}'],
      [120, '\\frac{2\\pi}{3}'],
      [135, '\\frac{3\\pi}{4}'],
      [150, '\\frac{5\\pi}{6}'],
      [180, '\\pi'],
      [255, '\\frac{17\\pi}{12}'],
      [270, '\\frac{3\\pi}{2}'],
      [360, '2\\pi'],
      [-45, '-\\frac{\\pi}{4}'],
      [-180, '-\\pi'],
      [5, '\\frac{\\pi}{36}'],
    ];

    for (const [deg, expected] of cases) {
      const out = formatRadAsPiFractionLatex(degToRad(deg));
      expect(out).toBe(expected);
      expect(out).not.toContain('/');
      expect(out).not.toContain('π/');
      expect(out).not.toContain('Π/');
    }
  });

  it('enforces tight 0.05° tolerance to prevent fake equalities like 35.8° = π/5', () => {
    const fakeCase = formatDegAndRadLatex(degToRad(35.8));
    expect(fakeCase).not.toContain('=');
    expect(fakeCase).toContain('\\approx');
    expect(fakeCase).toContain('\\mathrm{rad}');

    const exactCase = formatDegAndRadLatex(degToRad(60));
    expect(exactCase).toBe('60^\\circ = \\frac{\\pi}{3}');
  });

  it('prevents self-contradictory "30° ≈ 0.52 rad" by preserving fractional degrees on fallback', () => {
    // 0.52 rad = 29.7938° -> must NOT round to 30°!
    expect(formatDegAndRadLatex(0.52, { degDecimals: 0 })).toBe(
      '29.8^\\circ \\approx 0.52\\,\\mathrm{rad}',
    );
    expect(formatDegBadgeLabel(0.52)).toBe('29.8°');

    // Boundary around 0.05° tolerance
    expect(formatDegAndRadLatex(degToRad(29.94), { degDecimals: 0 })).toBe(
      '29.9^\\circ \\approx 0.52\\,\\mathrm{rad}',
    );
    expect(formatDegBadgeLabel(degToRad(29.94))).toBe('29.9°');

    expect(formatDegAndRadLatex(degToRad(29.96), { degDecimals: 0 })).toBe(
      '30^\\circ = \\frac{\\pi}{6}',
    );
    expect(formatDegBadgeLabel(degToRad(29.96))).toBe('30°');

    // Exact 30° / 45° / 60° / 90° / 135° / 180° / 270° / 360° via π/36 snapping
    const step5Deg = Math.PI / 36;
    for (const [deg, frac] of [
      [30, '\\frac{\\pi}{6}'],
      [45, '\\frac{\\pi}{4}'],
      [60, '\\frac{\\pi}{3}'],
      [90, '\\frac{\\pi}{2}'],
      [135, '\\frac{3\\pi}{4}'],
      [180, '\\pi'],
      [270, '\\frac{3\\pi}{2}'],
      [360, '2\\pi'],
    ] as const) {
      const snapped = snapToPiStep(degToRad(deg) + 0.01, step5Deg);
      expect(formatDegBadgeLabel(snapped)).toBe(`${deg}°`);
      expect(formatDegAndRadLatex(snapped, { degDecimals: 0 })).toBe(`${deg}^\\circ = ${frac}`);
    }

    // Integer degree with denom > 36 stays clean integer with ≈ rad
    expect(formatDegAndRadLatex(degToRad(37), { degDecimals: 0 })).toBe(
      '37^\\circ \\approx 0.65\\,\\mathrm{rad}',
    );
    expect(formatDegBadgeLabel(degToRad(37))).toBe('37°');
  });

  it('falls back gracefully to decimal rad for non-special angles (no forced prime-denom fractions)', () => {
    const out37 = formatRadAsPiFractionLatex(degToRad(37));
    expect(out37).toBe('\\approx 0.65\\,\\mathrm{rad}');

    const out547 = formatDegAndRadLatex(degToRad(54.7));
    expect(out547).toBe('54.7^\\circ \\approx 0.95\\,\\mathrm{rad}');

    const out143 = formatDegAndRadLatex(degToRad(143));
    expect(out143).toContain('\\approx');
    expect(out143).toContain('\\mathrm{rad}');
    expect(out143).not.toContain('=');

    const out160 = formatRadAsPiFractionLatex(1.6);
    expect(out160).toBe('\\approx 1.60\\,\\mathrm{rad}');
  });

  it('keeps 3 decimal places for tiny non-zero angles (0 < |rad| < 0.1) so they never round to 0.00', () => {
    expect(formatRadAsPiFractionLatex(degToRad(0.89))).toBe('\\approx 0.016\\,\\mathrm{rad}');
    expect(formatRadAsPiFractionLatex(degToRad(-0.89))).toBe('\\approx -0.016\\,\\mathrm{rad}');
    expect(formatDegAndRadLatex(degToRad(0.89), { degDecimals: 2 })).toBe(
      '0.89^\\circ \\approx 0.016\\,\\mathrm{rad}',
    );
    expect(formatRadianBoundLatex(degToRad(0.89))).toBe('0.016\\,\\mathrm{rad}');
    expect(formatRadianBoundLatex(0.01553)).toBe('0.016\\,\\mathrm{rad}');
    expect(formatRadAsPiFractionLatex(0)).toBe('0');
  });

  it('snaps π-mode slider values cleanly to π/12 multiples with optional clamping', () => {
    const step = Math.PI / 12;
    expect(Object.is(snapToPiStep(-0.01, step), 0)).toBe(true);
    expect(snapToPiStep(1.6, step)).toBeCloseTo(Math.PI / 2, 12);
    expect(snapToPiStep(2.05, step)).toBeCloseTo((2 * Math.PI) / 3, 12);
    expect(snapToPiStep(4.65, step)).toBeCloseTo((3 * Math.PI) / 2, 12);
    expect(snapToPiStep(-1.5, step, -1.0, 2.0)).toBe(-1.0);
    expect(snapToPiStep(10, step, 0, Math.PI)).toBe(Math.PI);
  });

  it('aligns Riemann trig presets to clean vertical π fractions', () => {
    const sine = getIntegrationFunction('sine_arch');
    expect(formatRadianBoundLatex(sine.defaultA)).toBe('\\frac{\\pi}{2}');
    expect(formatRadianBoundLatex(sine.defaultB)).toBe('\\frac{3\\pi}{2}');
    expect(formatRadianBoundLatex(sine.defaultX)).toBe('\\frac{2\\pi}{3}');

    const decay = getIntegrationFunction('decay_osc');
    expect(formatRadianBoundLatex(decay.defaultA)).toBe('0');
    expect(formatRadianBoundLatex(decay.defaultB)).toBe('\\frac{4\\pi}{3}');
    expect(formatRadianBoundLatex(decay.defaultX)).toBe('\\frac{2\\pi}{3}');
  });

  it('recognizes hand-typed polar radian bounds like 6.283 / 6.28 cleanly', () => {
    expect(formatRadianBoundLatex(0)).toBe('0');
    expect(formatRadianBoundLatex(Math.PI * 2)).toBe('2\\pi');
    // 6.283 rad = 359.989° (within 0.05° of 360°); 1.57 rad = 89.954° (within 0.05° of 90°)
    expect(formatRadianBoundLatex(6.283)).toBe('2\\pi');
    expect(formatRadianBoundLatex(6.28)).toBe('\\approx 2\\pi');
    expect(formatRadianBoundLatex(1.57)).toBe('\\frac{\\pi}{2}');
    expect(formatRadianBoundLatex(1.574)).toBe('\\approx \\frac{\\pi}{2}');
    expect(formatRadianBoundLatex(3.1416)).toBe('\\pi');
    expect(formatRadianBoundLatex(1.23)).toBe('1.23\\,\\mathrm{rad}');
    expect(formatRadianBoundLatex(1.6)).toBe('1.60\\,\\mathrm{rad}');
  });

  it('safely parses pi expressions without eval and guards invalid inputs', () => {
    expect(parsePiExpression('pi')).toBeCloseTo(Math.PI, 12);
    expect(parsePiExpression('-pi')).toBeCloseTo(-Math.PI, 12);
    expect(parsePiExpression('2pi')).toBeCloseTo(2 * Math.PI, 12);
    expect(parsePiExpression('pi/2')).toBeCloseTo(Math.PI / 2, 12);
    expect(parsePiExpression('3*pi/2')).toBeCloseTo((3 * Math.PI) / 2, 12);
    expect(parsePiExpression('3pi/2')).toBeCloseTo((3 * Math.PI) / 2, 12);
    expect(parsePiExpression('-pi/4')).toBeCloseTo(-Math.PI / 4, 12);
    expect(parsePiExpression('(5*pi)/6')).toBeCloseTo((5 * Math.PI) / 6, 12);
    expect(parsePiExpression('π÷２')).toBeCloseTo(Math.PI / 2, 12);
    expect(parsePiExpression('0.5*pi')).toBeCloseTo(Math.PI / 2, 12);
    expect(parsePiExpression('-12.5')).toBeCloseTo(-12.5, 12);

    expect(parsePiExpression('pi/0')).toBeNull();
    expect(parsePiExpression('pi/2/3')).toBeNull();
    expect(parsePiExpression('alert(1)')).toBeNull();
    expect(parsePiExpression('')).toBeNull();
  });

  it('computes adaptive π grid steps and vertical tick fraction parts cleanly', () => {
    const fine = computePiGridStep(160, 76);
    expect(fine.denom).toBe(6); // π/6 * 160 ≈ 83.8 >= 76

    const med = computePiGridStep(60, 76);
    expect(med.denom).toBe(2); // π/2 * 60 ≈ 94.2 >= 76

    const coarse = computePiGridStep(20, 76);
    expect(coarse.denom).toBe(1);
    expect(coarse.numPerStep).toBeGreaterThanOrEqual(2);

    expect(formatPiTickParts(0, 2, 1)).toEqual({ sign: '', numText: '0', denomText: null });
    expect(formatPiTickParts(Math.PI / 2, 2, 1)).toEqual({ sign: '', numText: 'π', denomText: '2' });
    expect(formatPiTickParts(-Math.PI / 2, 2, 1)).toEqual({ sign: '-', numText: 'π', denomText: '2' });
    expect(formatPiTickParts(Math.PI, 2, 1)).toEqual({ sign: '', numText: 'π', denomText: null });
    expect(formatPiTickParts((3 * Math.PI) / 2, 2, 1)).toEqual({ sign: '', numText: '3π', denomText: '2' });
    expect(formatPiTickParts((2 * Math.PI) / 3, 6, 1)).toEqual({ sign: '', numText: '2π', denomText: '3' });
  });
});
