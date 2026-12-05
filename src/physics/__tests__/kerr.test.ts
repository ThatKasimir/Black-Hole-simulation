import { describe, expect, it } from 'vitest';
import {
  bardeenShadowBoundary,
  computeKerrRadii,
  computeRedshiftFactor,
  computeZamoFrame,
  ergosphereRadius,
  eventHorizonRadius,
  iscoRadius,
  keplerianOmega,
  keplerianUt,
  photonOrbitRadius,
  traceKerrGeodesic,
} from '../kerr';
import { buildPageThorneLut, pageThorneFlux } from '../pageThorne';
import { blackbodyLinearRgb, buildBlackbodyLut } from '../blackbody';

/**
 * Helper: binary-searches the critical equatorial impact parameter b = L_z / E
 * (or viewing angle nPhi) from a distant observer at r0 = 100M, theta0 = pi/2.
 */
function findCriticalEquatorialImpactParam(
  a: number,
  side: 'prograde' | 'retrograde',
  r0 = 100
): number {
  const zamo = computeZamoFrame(r0, Math.PI / 2, a);
  const sqrtASigma = Math.sqrt(zamo.A / zamo.sigma);

  // Looking at +nPhi => Lz < 0 (retrograde side for a > 0)
  // Looking at -nPhi => Lz > 0 (prograde side for a > 0)
  const dirSign = side === 'prograde' ? -1 : 1;

  // Bisect sin(psi) = |nPhi| in [0.005, 0.12]
  let lo = 0.005;
  let hi = 0.12;
  for (let iter = 0; iter < 32; iter++) {
    const mid = 0.5 * (lo + hi);
    const nPhi = dirSign * mid;
    const nr = -Math.sqrt(1 - mid * mid);
    const res = traceKerrGeodesic(r0, Math.PI / 2, 0, a, nr, 0, nPhi, {
      maxSteps: 1200,
      baseStep: 0.02,
      escapeU: 1e-4,
    });
    if (res.captured) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const sinCrit = 0.5 * (lo + hi);
  const nPhiCrit = dirSign * sinCrit;
  const Lz = -sqrtASigma * nPhiCrit;
  const E = zamo.alpha + zamo.omega * Lz;
  return Lz / E; // xi = L_z / E
}

describe('Kerr Spacetime Analytical Benchmarks', () => {
  it('reproduces exact Schwarzschild radii at a = 0', () => {
    const r = computeKerrRadii(0);
    expect(r.rPlus).toBeCloseTo(2.0, 10);
    expect(r.rMinus).toBeCloseTo(0.0, 10);
    expect(r.rIsco).toBeCloseTo(6.0, 10);
    expect(r.rPhoton).toBeCloseTo(3.0, 10);
    expect(r.rPhotonOpp).toBeCloseTo(3.0, 10);
    expect(r.omegaHorizon).toBeCloseTo(0.0, 10);
    expect(ergosphereRadius(0, Math.PI / 2)).toBeCloseTo(2.0, 10);
  });

  it('reproduces Bardeen-Press-Teukolsky (1972) ISCO across prograde & retrograde spins', () => {
    // Extremal prograde (a -> +1): r_ISCO -> 1M
    expect(iscoRadius(1.0)).toBeCloseTo(1.0, 8);
    // Thorne limit (a = 0.998): r_ISCO = 1.23697M
    expect(iscoRadius(0.998)).toBeCloseTo(1.23697, 4);
    // Extremal retrograde (a -> -1): r_ISCO -> 9M
    expect(iscoRadius(-1.0)).toBeCloseTo(9.0, 8);
    // Mid-spin check (a = 0.5): r_ISCO = 4.23300M
    expect(iscoRadius(0.5)).toBeCloseTo(4.23300, 4);
    // Mid-spin retrograde (a = -0.5): r_ISCO = 7.55458M
    expect(iscoRadius(-0.5)).toBeCloseTo(7.55458, 4);
  });

  it('reproduces exact equatorial circular photon orbits', () => {
    expect(photonOrbitRadius(0)).toBeCloseTo(3.0, 10);
    expect(photonOrbitRadius(1)).toBeCloseTo(1.0, 10);
    expect(photonOrbitRadius(-1)).toBeCloseTo(4.0, 10);
    expect(eventHorizonRadius(0.998)).toBeCloseTo(1.06321, 4);
  });

  it('computes exact gravitational redshift & Doppler g-factor limits', () => {
    // Static limit check at a = 0: circular orbit at r = 10M, photon with Lz = 0, E = alpha_obs = 1
    // u^t = (1 - 3/10)^(-1/2) = sqrt(10/7) => g = sqrt(0.7)
    const gStatic = computeRedshiftFactor(10, 0, 1.0, 0.0);
    expect(gStatic).toBeCloseTo(Math.sqrt(0.7), 10);

    // Approaching limb (Lz = +5.0 at r = 6M) is net blueshifted (g > 1);
    // receding limb (Lz = -5.0) is strongly redshifted (g < 1).
    const gApproaching = computeRedshiftFactor(6, 0.9, 1.0, 5.0);
    const gReceding = computeRedshiftFactor(6, 0.9, 1.0, -5.0);
    expect(gApproaching).toBeGreaterThan(gReceding);
    expect(gApproaching).toBeGreaterThan(1.0);
    expect(gReceding).toBeLessThan(1.0);

    // 4-velocity normalization sanity: u^t -> 1 as r -> infinity
    expect(keplerianUt(1e6, 0.998)).toBeCloseTo(1.0, 5);
    expect(keplerianOmega(100, 0)).toBeCloseTo(1e-3, 10);
  });
});

describe('Mino-Time RK4 Null Geodesic Integrator Verification', () => {
  it('conserves radial and polar Hamiltonian null invariants along curved orbits', () => {
    // Launch a strongly bent ray grazing the photon sphere of a rapidly spinning Kerr BH
    const a = 0.95;
    const res = traceKerrGeodesic(25, 1.15, 0, a, -0.965, 0.08, -0.2496, {
      maxSteps: 1200,
      baseStep: 0.025,
    });
    expect(res.escaped || res.captured).toBe(true);
    expect(res.maxRadialResidual).toBeLessThan(1e-5);
    expect(res.maxPolarResidual).toBeLessThan(1e-5);
  });

  it('passes cleanly over the polar axis (theta = 0) with zero azimuthal seam', () => {
    // Compare three rays grazing the north pole: Lz > 0, Lz = 0, and Lz < 0.
    // All three must converge to virtually identical asymptotic sky directions (no seam!).
    const rLeft = traceKerrGeodesic(50, 1.15, 0, 0.998, -0.92, -0.39, -1e-4, {
      maxSteps: 900,
      baseStep: 0.04,
    });
    const rCenter = traceKerrGeodesic(50, 1.15, 0, 0.998, -0.92, -0.39, 0, {
      maxSteps: 900,
      baseStep: 0.04,
    });
    const rRight = traceKerrGeodesic(50, 1.15, 0, 0.998, -0.92, -0.39, 1e-4, {
      maxSteps: 900,
      baseStep: 0.04,
    });

    for (const res of [rLeft, rCenter, rRight]) {
      expect(res.escaped).toBe(true);
      expect(Number.isFinite(res.finalState.u)).toBe(true);
      expect(Number.isFinite(res.finalState.v)).toBe(true);
      expect(Number.isFinite(res.finalState.phi)).toBe(true);
      expect(res.maxPolarResidual).toBeLessThan(1e-5);
    }

    const toDir = (s: { v: number; phi: number }) => {
      const sinT = Math.sqrt(Math.max(0, 1 - s.v * s.v));
      return [sinT * Math.cos(s.phi), sinT * Math.sin(s.phi), s.v];
    };
    const dL = toDir(rLeft.finalState);
    const dC = toDir(rCenter.finalState);
    const dR = toDir(rRight.finalState);
    const dotLC = dL[0] * dC[0] + dL[1] * dC[1] + dL[2] * dC[2];
    const dotRC = dR[0] * dC[0] + dR[1] * dC[1] + dR[2] * dC[2];
    // Angular continuity across the north pole better than 0.005 rad (~0.3 deg)
    expect(dotLC).toBeGreaterThan(0.99998);
    expect(dotRC).toBeGreaterThan(0.99998);
  });

  it('matches exact Schwarzschild critical impact parameter b_c = 3*sqrt(3) M', () => {
    const xiPro = findCriticalEquatorialImpactParam(0, 'prograde', 120);
    const xiRetro = findCriticalEquatorialImpactParam(0, 'retrograde', 120);
    const exactBc = 3 * Math.sqrt(3); // 5.1961524227...

    expect(Math.abs(xiPro - exactBc)).toBeLessThan(0.015);
    expect(Math.abs(Math.abs(xiRetro) - exactBc)).toBeLessThan(0.015);
    // Exact symmetry at a = 0
    expect(Math.abs(xiPro + xiRetro)).toBeLessThan(1e-3);
  });

  it('reproduces Bardeen (1973) asymmetric Kerr shadow at a = 0.998', () => {
    const a = 0.998;
    const xiPro = findCriticalEquatorialImpactParam(a, 'prograde', 120);
    const xiRetro = findCriticalEquatorialImpactParam(a, 'retrograde', 120);

    // Compare against Bardeen (1973) exact analytical shadow edges at theta_0 = pi/2
    const shadow = bardeenShadowBoundary(a, Math.PI / 2, 256);
    const alphaMin = Math.min(...shadow.map((p) => p.alpha)); // -xi_pro (around -2.1M)
    const alphaMax = Math.max(...shadow.map((p) => p.alpha)); // -xi_retro (around +7.0M)

    // Note: alpha_sh = -xi / sin(theta0) => xi_pro = -alphaMin, xi_retro = -alphaMax
    expect(Math.abs(xiPro - -alphaMin)).toBeLessThan(0.03);
    expect(Math.abs(xiRetro - -alphaMax)).toBeLessThan(0.03);
    // Strong D-shaped asymmetry: retrograde side (~7M) is >3x wider than prograde side (~2.1M)
    expect(Math.abs(xiRetro) / xiPro).toBeGreaterThan(3.0);
  });
});

describe('Page-Thorne (1974) Accretion Disk & Blackbody Colorimetry', () => {
  it('satisfies Page-Thorne boundary condition F(r_ISCO) = 0 and asymptotic r^-3 decay', () => {
    for (const a of [-0.9, 0.0, 0.5, 0.998]) {
      const rIsco = iscoRadius(a);
      expect(pageThorneFlux(rIsco, a)).toBe(0);
      expect(pageThorneFlux(rIsco * 0.99, a)).toBe(0);

      // Flux is strictly positive outside ISCO
      const fMid = pageThorneFlux(rIsco + 2.0, a);
      expect(fMid).toBeGreaterThan(0);

      // Asymptotic behavior: F(r) ~ (3/2) r^-3 for r >> M (leading O(r^-1/2) vanishes as r -> inf)
      const rFar = 1e6;
      const fFar = pageThorneFlux(rFar, a);
      const asymptotic = 1.5 / (rFar * rFar * rFar);
      expect(fFar / asymptotic).toBeCloseTo(1.0, 2);
    }
  });

  it('generates normalized Page-Thorne temperature LUT peaking at 1.0', () => {
    const prof = buildPageThorneLut(0.998, 28, 512);
    expect(prof.lut[0]).toBe(0);
    const maxT = Math.max(...prof.lut);
    expect(maxT).toBeCloseTo(1.0, 5);
    expect(prof.rPeak).toBeGreaterThan(prof.rIsco);
  });

  it('produces physically ordered Planckian blackbody sRGB colors (red -> white -> blue)', () => {
    const [rCool, gCool, bCool] = blackbodyLinearRgb(1500);
    expect(rCool).toBeCloseTo(1.0, 4);
    expect(rCool).toBeGreaterThan(gCool);
    expect(gCool).toBeGreaterThan(bCool);

    const [rSun, gSun, bSun] = blackbodyLinearRgb(6500);
    expect(rSun).toBeGreaterThan(0.85);
    expect(gSun).toBeGreaterThan(0.85);
    expect(bSun).toBeGreaterThan(0.85);

    const [rHot, gHot, bHot] = blackbodyLinearRgb(30000);
    expect(bHot).toBeCloseTo(1.0, 4);
    expect(bHot).toBeGreaterThan(gHot);
    expect(gHot).toBeGreaterThan(rHot);

    const lut = buildBlackbodyLut(256);
    expect(lut.length).toBe(256 * 4);
    expect(Number.isFinite(lut[0])).toBe(true);
  });
});
