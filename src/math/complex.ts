export interface Complex {
  re: number;
  im: number;
}

export function complexAdd(a: Complex, b: Complex): Complex {
  return { re: a.re + b.re, im: a.im + b.im };
}

export function complexSub(a: Complex, b: Complex): Complex {
  return { re: a.re - b.re, im: a.im - b.im };
}

export function complexMul(a: Complex, b: Complex): Complex {
  return {
    re: a.re * b.re - a.im * b.im,
    im: a.re * b.im + a.im * b.re,
  };
}

export function complexDiv(a: Complex, b: Complex): Complex | null {
  const denom = b.re * b.re + b.im * b.im;
  if (denom < 1e-10) return null;
  return {
    re: (a.re * b.re + a.im * b.im) / denom,
    im: (a.im * b.re - a.re * b.im) / denom,
  };
}

export function complexAbs(z: Complex): number {
  return Math.hypot(z.re, z.im);
}

export function complexArg(z: Complex): number {
  return Math.atan2(z.im, z.re);
}

export function complexPow(z: Complex, n: number): Complex {
  const r = complexAbs(z);
  const theta = complexArg(z);
  const rn = Math.pow(r, n);
  return {
    re: rn * Math.cos(n * theta),
    im: rn * Math.sin(n * theta),
  };
}

export function eulerExp(theta: number): Complex {
  return { re: Math.cos(theta), im: Math.sin(theta) };
}

/** Computes all n-th roots of w (defaults to roots of unity w = 1). */
export function computeNthRoots(n: number, w: Complex = { re: 1, im: 0 }): Complex[] {
  const count = Math.max(1, Math.min(24, Math.round(n)));
  const r = complexAbs(w);
  const theta = complexArg(w);
  const rootR = Math.pow(r, 1 / count);
  const roots: Complex[] = [];
  for (let k = 0; k < count; k++) {
    const angle = (theta + 2 * Math.PI * k) / count;
    roots.push({
      re: rootR * Math.cos(angle),
      im: rootR * Math.sin(angle),
    });
  }
  return roots;
}

export function formatComplex(z: Complex, digits = 2): string {
  const re = Math.abs(z.re) < 1e-6 ? 0 : z.re;
  const im = Math.abs(z.im) < 1e-6 ? 0 : z.im;
  const sign = im >= 0 ? '+' : '-';
  return `${re.toFixed(digits)} ${sign} ${Math.abs(im).toFixed(digits)}i`;
}
