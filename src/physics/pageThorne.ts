/**
 * Exact Page & Thorne (1974) / Novikov & Thorne (1973) relativistic thin accretion disk
 * radiative flux F(r; a) and effective blackbody temperature profile T(r) / T_peak.
 *
 * Reference: Page, D. N., & Thorne, K. S. (1974), ApJ, 191, 499, Eq. (15n).
 */

import { iscoRadius } from './kerr';

export interface PageThorneProfile {
  /** Spin parameter a/M used to generate this profile */
  spin: number;
  /** Exact ISCO radius r_ISCO / M */
  rIsco: number;
  /** Radius of peak emission r_peak / M */
  rPeak: number;
  /** Maximum unnormalized dimensionless flux f(r_peak) */
  peakFlux: number;
  /** Outer radius represented in the LUT */
  rOuter: number;
  /** Normalized temperature T(r)/T_peak sampled uniformly in u = (r - r_ISCO) / (r_outer - r_ISCO) */
  lut: Float32Array;
}

/**
 * Computes the dimensionless Page & Thorne (1974) radiative flux f(r; a) >= 0.
 * Satisfies f(r_ISCO) = 0 identically and decays as (3/2) r^-3 for r >> M.
 */
export function pageThorneFlux(r: number, a: number): number {
  const clampedA = Math.max(-0.9995, Math.min(0.9995, a));
  const rIsco = iscoRadius(clampedA);
  if (r <= rIsco) return 0;

  const x = Math.sqrt(r);
  const x0 = Math.sqrt(rIsco);
  const denomPoly = x * x * x - 3 * x + 2 * clampedA;
  if (denomPoly <= 1e-12) return 0;

  let bracket: number;

  if (Math.abs(clampedA) < 1e-5) {
    // Exact Schwarzschild closed form (eliminates the removable 0/0 at x_2 = 0)
    const s3 = Math.sqrt(3);
    const ratio = ((x - s3) * (x0 + s3)) / ((x + s3) * (x0 - s3));
    bracket = x - x0 - (s3 / 2) * Math.log(ratio);
  } else {
    // Exact trigonometric Vieta roots of x^3 - 3x + 2a = 0
    const phi = Math.acos(clampedA) / 3;
    const x1 = 2 * Math.cos(phi - Math.PI / 3);
    const x2 = 2 * Math.cos(phi + Math.PI / 3);
    const x3 = -2 * Math.cos(phi);

    const c1 = (3 * (x1 - clampedA) * (x1 - clampedA)) / (x1 * (x1 - x2) * (x1 - x3));
    const c2 = (3 * (x2 - clampedA) * (x2 - clampedA)) / (x2 * (x2 - x1) * (x2 - x3));
    const c3 = (3 * (x3 - clampedA) * (x3 - clampedA)) / (x3 * (x3 - x1) * (x3 - x2));

    bracket =
      x -
      x0 -
      1.5 * clampedA * Math.log(x / x0) -
      c1 * Math.log((x - x1) / (x0 - x1)) -
      c2 * Math.log((x - x2) / (x0 - x2)) -
      c3 * Math.log((x - x3) / (x0 - x3));
  }

  const flux = (1.5 / (x * x * x * x * denomPoly)) * bracket;
  return Math.max(0, flux);
}

/**
 * Generates a 1D LUT of normalized effective temperature T(r) / T_peak = (F(r)/F_peak)^(1/4)
 * mapped over r in [r_ISCO, rOuter] for GPU texture upload.
 */
export function buildPageThorneLut(
  a: number,
  rOuter = 28.0,
  resolution = 512
): PageThorneProfile {
  const rIsco = iscoRadius(a);
  const rawFlux = new Float64Array(resolution);
  let peakFlux = 0;
  let rPeak = rIsco;

  for (let i = 0; i < resolution; i++) {
    const u = i / (resolution - 1);
    // Quadratic stretch near ISCO to resolve the steep inner temperature gradient accurately
    const r = rIsco + u * u * (rOuter - rIsco);
    const f = pageThorneFlux(r, a);
    rawFlux[i] = f;
    if (f > peakFlux) {
      peakFlux = f;
      rPeak = r;
    }
  }

  const lut = new Float32Array(resolution);
  const invPeak = peakFlux > 0 ? 1 / peakFlux : 0;
  for (let i = 0; i < resolution; i++) {
    const fNorm = rawFlux[i] * invPeak;
    lut[i] = fNorm > 0 ? Math.pow(fNorm, 0.25) : 0;
  }

  return {
    spin: a,
    rIsco,
    rPeak,
    peakFlux,
    rOuter,
    lut,
  };
}
