/**
 * Physically-based Planckian blackbody colorimetry:
 *   B_lambda(T) -> CIE 1931 2-deg XYZ -> Linear Rec.709 / sRGB chromaticity.
 *
 * Uses Wyman, Sloan & Shirley (2013) multi-lobe analytic CIE 1931 2-degree CMFs
 * integrated from 380 nm to 780 nm at 5 nm spacing via composite Simpson/trapezoid rule.
 */

const H_PLANCK = 6.62607015e-34;
const C_LIGHT = 2.99792458e8;
const K_BOLTZ = 1.380649e-23;
const HC_OVER_K = (H_PLANCK * C_LIGHT) / K_BOLTZ; // 0.01438776877 m*K

export const BLACKBODY_MIN_K = 800;
export const BLACKBODY_MAX_K = 80000;

function cieX(lambdaNm: number): number {
  const t1 = (lambdaNm - 442.0) * (lambdaNm < 442.0 ? 0.0624 : 0.0374);
  const t2 = (lambdaNm - 599.8) * (lambdaNm < 599.8 ? 0.0264 : 0.0323);
  const t3 = (lambdaNm - 501.1) * (lambdaNm < 501.1 ? 0.049 : 0.0382);
  return 0.362 * Math.exp(-0.5 * t1 * t1) + 1.056 * Math.exp(-0.5 * t2 * t2) - 0.065 * Math.exp(-0.5 * t3 * t3);
}

function cieY(lambdaNm: number): number {
  const t1 = (lambdaNm - 568.8) * (lambdaNm < 568.8 ? 0.0213 : 0.0247);
  const t2 = (lambdaNm - 530.9) * (lambdaNm < 530.9 ? 0.0613 : 0.0322);
  return 0.821 * Math.exp(-0.5 * t1 * t1) + 0.286 * Math.exp(-0.5 * t2 * t2);
}

function cieZ(lambdaNm: number): number {
  const t1 = (lambdaNm - 437.0) * (lambdaNm < 437.0 ? 0.0845 : 0.0278);
  const t2 = (lambdaNm - 459.0) * (lambdaNm < 459.0 ? 0.0385 : 0.0725);
  return 1.217 * Math.exp(-0.5 * t1 * t1) + 0.681 * Math.exp(-0.5 * t2 * t2);
}

/**
 * Computes normalized linear sRGB chromaticity [r, g, b] (max channel = 1.0)
 * for an ideal Planckian blackbody radiator at temperature kelvin (K).
 */
export function blackbodyLinearRgb(kelvin: number): [number, number, number] {
  const T = Math.max(400, kelvin);
  let X = 0;
  let Y = 0;
  let Z = 0;

  // Integrate Planck's law B_lambda(T) ~ lambda^-5 / (exp(hc / (lambda k T)) - 1)
  // Normalize exponent against peak wavelength to prevent floating-point under/overflow.
  const lambdaStart = 380;
  const lambdaEnd = 780;
  const dLambda = 5;

  // Find minimum exponent across visible range for safe scaling
  let minExp = Infinity;
  for (let l = lambdaStart; l <= lambdaEnd; l += dLambda) {
    const expArg = HC_OVER_K / (l * 1e-9 * T);
    if (expArg < minExp) minExp = expArg;
  }
  const shift = minExp > 40 ? minExp - 20 : 0;

  for (let l = lambdaStart; l <= lambdaEnd; l += dLambda) {
    const lm = l * 1e-9;
    const expArg = HC_OVER_K / (lm * T);
    // Relative spectral radiance (scaled by exp(shift) for low-T numerical stability)
    const denom = expArg > 50 ? Math.exp(expArg - shift) : (Math.exp(expArg) - 1) * Math.exp(-shift);
    const invL5 = Math.pow(550 / l, 5);
    const B = denom > 0 && Number.isFinite(denom) ? invL5 / denom : 0;
    const w = l === lambdaStart || l === lambdaEnd ? 0.5 : 1.0;

    X += w * B * cieX(l);
    Y += w * B * cieY(l);
    Z += w * B * cieZ(l);
  }

  // CIE XYZ (D65) -> Linear Rec.709 / sRGB matrix
  let r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
  let g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
  let b = 0.0557 * X - 0.204 * Y + 1.057 * Z;

  // Clamp out-of-gamut tiny negatives at extreme temperatures
  r = Math.max(0, r);
  g = Math.max(0, g);
  b = Math.max(0, b);

  // Normalize to unit luminance-preserving peak (max channel = 1) so GPU can multiply by physical intensity
  const maxC = Math.max(r, g, b, 1e-12);
  return [r / maxC, g / maxC, b / maxC];
}

/**
 * Generates an RGBA32F 1D LUT (width = resolution) indexed logarithmically in temperature:
 *   u = log(T / BLACKBODY_MIN_K) / log(BLACKBODY_MAX_K / BLACKBODY_MIN_K)
 * Stores [r, g, b, 1.0] in linear sRGB.
 */
export function buildBlackbodyLut(resolution = 256): Float32Array {
  const data = new Float32Array(resolution * 4);
  const logMin = Math.log(BLACKBODY_MIN_K);
  const logMax = Math.log(BLACKBODY_MAX_K);

  for (let i = 0; i < resolution; i++) {
    const u = i / (resolution - 1);
    const T = Math.exp(logMin + u * (logMax - logMin));
    const [r, g, b] = blackbodyLinearRgb(T);
    data[i * 4 + 0] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 1.0;
  }
  return data;
}
