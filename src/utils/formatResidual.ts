/**
 * Zero-safe residual / error formatter for both plain UI text and KaTeX formulas.
 * Eliminates "-0", "0.00e+0", and raw scientific notation on tiny numerical errors.
 */
export interface ResidualFormatOptions {
  /** Emit KaTeX-safe exponent markup (`< 10^{-6}`) instead of Unicode superscripts (`< 10⁻⁶`). */
  latex?: boolean;
  /** Decimal digits for normal residuals >= 1e-4 (default 4). */
  decimals?: number;
}

export function formatZeroSafeResidual(
  value: number,
  options: ResidualFormatOptions = {},
): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs < 1e-9) return '0';
  const latex = Boolean(options.latex);
  if (abs < 1e-6) return latex ? '< 10^{-6}' : '< 10⁻⁶';
  if (abs < 1e-4) return latex ? '< 10^{-4}' : '< 10⁻⁴';
  return abs.toFixed(options.decimals ?? 4);
}
