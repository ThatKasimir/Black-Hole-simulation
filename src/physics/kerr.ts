/**
 * Exact Kerr spacetime mathematics in geometric units (G = c = M = 1).
 *
 * Sign convention:
 * - Metric signature (-, +, +, +) in Boyer-Lindquist coordinates (t, r, theta, phi).
 * - Accretion disk orbits in the +phi direction (Omega_K > 0).
 * - Dimensionless spin a in (-1, 1): a > 0 is prograde, a < 0 is retrograde,
 *   a = 0 is exact Schwarzschild spacetime.
 *
 * Geodesic integration uses the Binet-Mino formulation:
 *   - Mino time d tau_M = d lambda / Sigma
 *   - Inverse radius u = 1 / r in [0, 1 / r_+]
 *   - Polar cosine v = cos(theta) in [-1, 1]
 *
 * This reduces BOTH radial and polar Kerr null-geodesic ODEs to O(1) quartic
 * polynomial potentials U(u) and Theta_v(v), eliminating:
 *   1. Polar coordinate singularities (1/sin^3 theta)
 *   2. Horizon coordinate singularities (1/Delta)
 *   3. Far-field O(r^4) numerical stiffness (critical for 32-bit GPU floats)
 *   4. Artificial outer cutoff (rays reach true spatial infinity u = 0 in finite Mino time)
 */

export const MAX_SPIN = 0.998;

export interface KerrRadii {
  /** Outer event horizon r_+ = 1 + sqrt(1 - a^2) */
  rPlus: number;
  /** Inner Cauchy horizon r_- = 1 - sqrt(1 - a^2) */
  rMinus: number;
  /** Equatorial ergosphere static limit r_ergo(pi/2) = 2 */
  rErgoEq: number;
  /** Innermost Stable Circular Orbit for a +phi disk */
  rIsco: number;
  /** Equatorial circular photon orbit (prograde for a>0, retrograde for a<0) */
  rPhoton: number;
  /** Opposite equatorial circular photon orbit */
  rPhotonOpp: number;
  /** Horizon angular velocity Omega_H = a / (2 r_+) */
  omegaHorizon: number;
}

export interface ZamoFrame {
  r: number;
  theta: number;
  sigma: number;
  delta: number;
  A: number;
  /** Gravitational lapse alpha = d tau / dt for a ZAMO */
  alpha: number;
  /** Frame-dragging angular velocity omega = -g_{t phi} / g_{phi phi} */
  omega: number;
  /** Ergosphere radius at the observer's polar angle theta */
  rErgo: number;
}

export interface PhotonConstants {
  /** Conserved energy at infinity E = -k_t */
  E: number;
  /** Conserved axial angular momentum L_z = k_phi */
  Lz: number;
  /** Carter constant Q = p_theta^2 + cos^2(theta) * (L_z^2 / sin^2(theta) - a^2 E^2) */
  Q: number;
  /** Non-negative modified Carter constant K = Q + (L_z - a E)^2 >= 0 */
  K: number;
}

export interface GeodesicState {
  /** Inverse radius u = 1 / r */
  u: number;
  /** Inverse-radius velocity du / d tau_M (backward in time from observer) */
  pu: number;
  /** Polar cosine v = cos(theta) */
  v: number;
  /** Polar cosine velocity dv / d tau_M (backward in time from observer) */
  pv: number;
  /** Azimuthal angle phi */
  phi: number;
}

export interface TraceResult {
  captured: boolean;
  escaped: boolean;
  steps: number;
  finalState: GeodesicState;
  constants: PhotonConstants;
  equatorialCrossings: Array<{ r: number; phi: number; gFactor: number }>;
  maxRadialResidual: number;
  maxPolarResidual: number;
  minR: number;
}

export function clampSpin(a: number): number {
  return Math.max(-MAX_SPIN, Math.min(MAX_SPIN, a));
}

export function eventHorizonRadius(a: number): number {
  const a2 = a * a;
  return 1 + Math.sqrt(Math.max(0, 1 - a2));
}

export function innerHorizonRadius(a: number): number {
  const a2 = a * a;
  return 1 - Math.sqrt(Math.max(0, 1 - a2));
}

export function ergosphereRadius(a: number, theta: number): number {
  const c = Math.cos(theta);
  return 1 + Math.sqrt(Math.max(0, 1 - a * a * c * c));
}

/**
 * Exact equatorial circular photon orbit radius (Bardeen, Press & Teukolsky 1972).
 * Returns prograde orbit for a > 0, retrograde for a < 0, and 3M for a = 0.
 */
export function photonOrbitRadius(a: number): number {
  const clamped = Math.max(-1, Math.min(1, a));
  return 2 * (1 + Math.cos((2 / 3) * Math.acos(-clamped)));
}

/**
 * Exact Innermost Stable Circular Orbit (ISCO) radius (Bardeen, Press & Teukolsky 1972).
 * Positive a = prograde disk (+phi), negative a = retrograde disk (+phi against -a spin).
 */
export function iscoRadius(a: number): number {
  const clamped = Math.max(-1, Math.min(1, a));
  const absA = Math.abs(clamped);
  const oneMinusA2 = Math.max(0, 1 - absA * absA);
  const z1 =
    1 +
    Math.cbrt(oneMinusA2) *
      (Math.cbrt(1 + absA) + Math.cbrt(Math.max(0, 1 - absA)));
  const z2 = Math.sqrt(3 * absA * absA + z1 * z1);
  const radicand = Math.max(0, (3 - z1) * (3 + z1 + 2 * z2));
  const sign = clamped >= 0 ? 1 : -1;
  return 3 + z2 - sign * Math.sqrt(radicand);
}

export function computeKerrRadii(a: number): KerrRadii {
  const rPlus = eventHorizonRadius(a);
  const rMinus = innerHorizonRadius(a);
  return {
    rPlus,
    rMinus,
    rErgoEq: 2,
    rIsco: iscoRadius(a),
    rPhoton: photonOrbitRadius(a),
    rPhotonOpp: photonOrbitRadius(-a),
    omegaHorizon: a / (2 * rPlus),
  };
}

/**
 * Computes the ZAMO (Locally Non-Rotating Frame) metric quantities at (r, theta).
 */
export function computeZamoFrame(r: number, theta: number, a: number): ZamoFrame {
  const v = Math.cos(theta);
  const s = Math.sin(theta);
  const r2 = r * r;
  const a2 = a * a;
  const sigma = r2 + a2 * v * v;
  const delta = r2 - 2 * r + a2;
  const r2a2 = r2 + a2;
  const A = r2a2 * r2a2 - a2 * delta * s * s;
  const alpha = Math.sqrt(Math.max(0, (sigma * delta) / A));
  const omega = (2 * a * r) / A;
  const rErgo = ergosphereRadius(a, theta);
  return { r, theta, sigma, delta, A, alpha, omega, rErgo };
}

/**
 * Exact Keplerian angular velocity Omega_K = d phi / dt for a +phi equatorial orbit.
 */
export function keplerianOmega(r: number, a: number): number {
  return 1 / (Math.pow(r, 1.5) + a);
}

/**
 * Exact time component u^t of the 4-velocity for a circular equatorial Keplerian orbit.
 * Normalized so g_{mu nu} u^mu u^nu = -1.
 */
export function keplerianUt(r: number, a: number): number {
  const r32 = Math.pow(r, 1.5);
  const denom = r * r * r - 3 * r * r + 2 * a * r32;
  if (denom <= 0) return Infinity;
  return (r32 + a) / Math.sqrt(denom);
}

/**
 * Exact gravitational + relativistic Doppler redshift factor g = nu_obs / nu_em
 * for an equatorial Keplerian emitter at radius r and a photon observed with E_obs = 1.
 */
export function computeRedshiftFactor(
  r: number,
  a: number,
  E: number,
  Lz: number
): number {
  const omegaK = keplerianOmega(r, a);
  const ut = keplerianUt(r, a);
  if (!Number.isFinite(ut)) return 0;
  const denom = ut * (E - omegaK * Lz);
  if (denom <= 1e-8) return 0;
  return 1 / denom;
}

/**
 * Initializes a backward-traced null geodesic in Binet-Mino coordinates (u, pu, v, pv, phi)
 * from a ZAMO observer at (r0, theta0, phi0) looking along unit direction (nr, nTheta, nPhi).
 */
export function initZamoRay(
  r0: number,
  theta0: number,
  phi0: number,
  a: number,
  nrIn: number,
  nThetaIn: number,
  nPhiIn: number
): { state: GeodesicState; constants: PhotonConstants } {
  const invLen = 1 / Math.hypot(nrIn, nThetaIn, nPhiIn);
  const nr = nrIn * invLen;
  const nTheta = nThetaIn * invLen;
  const nPhi = nPhiIn * invLen;

  const zamo = computeZamoFrame(r0, theta0, a);
  const sinT = Math.sin(theta0);
  const cosT = Math.cos(theta0);
  const u0 = 1 / r0;

  // Physical future-directed photon arriving from +n has local spatial momentum k^(i) = -n^(i), k^(t) = +1.
  const sqrtASigma = Math.sqrt(zamo.A / zamo.sigma);
  const Lz = -sqrtASigma * sinT * nPhi;
  const E = zamo.alpha + zamo.omega * Lz;

  const pTheta = -Math.sqrt(zamo.sigma) * nTheta;
  const Q =
    pTheta * pTheta +
    cosT * cosT * ((Lz * Lz) / Math.max(sinT * sinT, 1e-12) - a * a * E * E);
  const LzMinusAE = Lz - a * E;
  const K = Q + LzMinusAE * LzMinusAE;

  // Backward-traced velocities in Mino time:
  // dr/d tau_M_back = +sqrt(Sigma * Delta) * nr  =>  du/d tau_M_back = -u^2 * sqrt(Sigma * Delta) * nr
  const pu = -u0 * u0 * Math.sqrt(Math.max(0, zamo.sigma * zamo.delta)) * nr;
  const pv = -sinT * Math.sqrt(zamo.sigma) * nTheta;

  return {
    state: {
      u: u0,
      pu,
      v: cosT,
      pv,
      phi: phi0,
    },
    constants: { E, Lz, Q, K },
  };
}

/**
 * Binet-Mino radial potential U(u) = [E + a(aE - Lz) u^2]^2 - K (u^2 - 2 u^3 + a^2 u^4).
 * Always O(1) across [0, u_+].
 */
export function binetRadialPotential(u: number, a: number, c: PhotonConstants): number {
  const u2 = u * u;
  const Pu = c.E + a * (a * c.E - c.Lz) * u2;
  const deltaU = 1 - 2 * u + a * a * u2;
  return Pu * Pu - c.K * u2 * deltaU;
}

/**
 * Polar cosine potential Theta_v(v) = Q - (Q + Lz^2 - a^2 E^2) v^2 - a^2 E^2 v^4.
 */
export function polarPotential(v: number, a: number, c: PhotonConstants): number {
  const a2E2 = a * a * c.E * c.E;
  const v2 = v * v;
  return c.Q - (c.Q + c.Lz * c.Lz - a2E2) * v2 - a2E2 * v2 * v2;
}

function geodesicDeriv(s: GeodesicState, a: number, c: PhotonConstants): GeodesicState {
  const u = s.u;
  const v = s.v;
  const u2 = u * u;
  const a2 = a * a;
  const a2E2 = a2 * c.E * c.E;

  // d^2 u / d tau_M^2 = 0.5 * U'(u)
  const aShift = a * (a * c.E - c.Lz);
  const Pu = c.E + aShift * u2;
  const dpu = 2 * aShift * u * Pu - c.K * (u - 3 * u2 + 2 * a2 * u2 * u);

  // d^2 v / d tau_M^2 = 0.5 * Theta_v'(v)
  const dpv = -(c.Q + c.Lz * c.Lz - a2E2) * v - 2 * a2E2 * v * v * v;

  // d phi / d tau_M_back: frame-dragging + spherical rotation (handled analytically inside polar cap)
  const deltaU = Math.max(1 - 2 * u + a2 * u2, 1e-6);
  const dphiFd = -(a * (2 * c.E * u - a * c.Lz * u2)) / deltaU;
  const sin2 = Math.max(1 - v * v, 1e-4);
  const dphiSph = -c.Lz / sin2;

  return {
    u: s.pu,
    pu: dpu,
    v: s.pv,
    pv: dpv,
    phi: dphiFd + dphiSph,
  };
}

function addScaled(base: GeodesicState, k: GeodesicState, h: number): GeodesicState {
  return {
    u: base.u + h * k.u,
    pu: base.pu + h * k.pu,
    v: base.v + h * k.v,
    pv: base.pv + h * k.pv,
    phi: base.phi + h * k.phi,
  };
}

/**
 * Single 4th-order Runge-Kutta step in backward Mino time with exact analytical
 * polar-cap azimuthal integration (eliminating 1/sin^2(theta) seams at v -> +-1).
 */
export function rk4Step(s: GeodesicState, h: number, a: number, c: PhotonConstants): GeodesicState {
  const k1 = geodesicDeriv(s, a, c);
  const k2 = geodesicDeriv(addScaled(s, k1, 0.5 * h), a, c);
  const k3 = geodesicDeriv(addScaled(s, k2, 0.5 * h), a, c);
  const k4 = geodesicDeriv(addScaled(s, k3, h), a, c);
  const h6 = h / 6;
  const next: GeodesicState = {
    u: s.u + h6 * (k1.u + 2 * k2.u + 2 * k3.u + k4.u),
    pu: s.pu + h6 * (k1.pu + 2 * k2.pu + 2 * k3.pu + k4.pu),
    v: s.v + h6 * (k1.v + 2 * k2.v + 2 * k3.v + k4.v),
    pv: s.pv + h6 * (k1.pv + 2 * k2.pv + 2 * k3.pv + k4.pv),
    phi: s.phi + h6 * (k1.phi + 2 * k2.phi + 2 * k3.phi + k4.phi),
  };

  const inPolarCap =
    Math.abs(s.v) > 0.92 ||
    Math.abs(next.v) > 0.92 ||
    (s.pv * next.pv < 0 && Math.abs(s.v) > 0.8);
  if (inPolarCap) {
    const a2 = a * a;
    const u0 = s.u;
    const u1 = next.u;
    const uM = 0.5 * (u0 + u1);
    const fd0 = -(a * (2 * c.E * u0 - a * c.Lz * u0 * u0)) / Math.max(1 - 2 * u0 + a2 * u0 * u0, 1e-6);
    const fdM = -(a * (2 * c.E * uM - a * c.Lz * uM * uM)) / Math.max(1 - 2 * uM + a2 * uM * uM, 1e-6);
    const fd1 = -(a * (2 * c.E * u1 - a * c.Lz * u1 * u1)) / Math.max(1 - 2 * u1 + a2 * u1 * u1, 1e-6);
    const dPhiFd = (h / 6) * (fd0 + 4 * fdM + fd1);

    let dPhiSph = 0;
    if (Math.abs(c.Lz) > 1e-9) {
      dPhiSph = Math.atan((next.v * next.pv) / c.Lz) - Math.atan((s.v * s.pv) / c.Lz);
    } else if (s.pv * next.pv < 0) {
      dPhiSph = Math.PI;
    }
    next.phi = s.phi + dPhiFd + dPhiSph;
  }

  return next;
}

/**
 * CPU reference Kerr null-geodesic tracer matching the GLSL shader formulation.
 */
export function traceKerrGeodesic(
  r0: number,
  theta0: number,
  phi0: number,
  a: number,
  nr: number,
  nTheta: number,
  nPhi: number,
  options?: {
    maxSteps?: number;
    baseStep?: number;
    escapeU?: number;
  }
): TraceResult {
  const maxSteps = options?.maxSteps ?? 900;
  const baseStep = options?.baseStep ?? 0.02;
  const escapeU = options?.escapeU ?? 1e-4; // r = 10,000 M
  const rPlus = eventHorizonRadius(a);
  const uCapture = 1 / (rPlus + 1e-3);

  const { state: initState, constants } = initZamoRay(r0, theta0, phi0, a, nr, nTheta, nPhi);
  let state = initState;

  let captured = false;
  let escaped = false;
  let steps = 0;
  let maxRadialResidual = 0;
  let maxPolarResidual = 0;
  let minR = r0;
  const equatorialCrossings: Array<{ r: number; phi: number; gFactor: number }> = [];

  const freqScale = Math.sqrt(constants.E * constants.E + Math.max(0, constants.K));

  for (let i = 0; i < maxSteps; i++) {
    steps = i + 1;
    // Scale-invariant Mino-time step: h ~ baseStep / sqrt(E^2 + K) keeps angular phase
    // per step uniform across all impact parameters b, with extra refinement in strong field.
    const strongFieldScale = 1 / (1 + 1.5 * Math.max(0, state.u));
    const nearEqFactor = Math.abs(state.v) < 0.08 ? 0.65 : 1.0;
    const h = (baseStep / Math.max(freqScale, 0.5)) * strongFieldScale * nearEqFactor;

    const prev = state;
    state = rk4Step(prev, h, a, constants);

    if (state.u > 0) {
      const rCur = 1 / state.u;
      if (rCur < minR) minR = rCur;
    }

    // Track exact Binet-Mino radial and polar Hamiltonian invariants
    const uPot = binetRadialPotential(state.u, a, constants);
    const rRes = Math.abs(state.pu * state.pu - uPot) / Math.max(1, constants.E * constants.E + constants.K * state.u * state.u);
    const vPot = polarPotential(state.v, a, constants);
    const vRes = Math.abs(state.pv * state.pv - vPot) / Math.max(1, Math.abs(constants.Q) + constants.Lz * constants.Lz);

    if (rRes > maxRadialResidual) maxRadialResidual = rRes;
    if (vRes > maxPolarResidual) maxPolarResidual = vRes;

    // Detect equatorial plane crossing (v = cos(theta) = 0)
    if (prev.v * state.v <= 0 && prev.v !== state.v) {
      const t = prev.v / (prev.v - state.v);
      const uCross = prev.u + t * (state.u - prev.u);
      const phiCross = prev.phi + t * (state.phi - prev.phi);
      if (uCross > 0 && uCross < uCapture) {
        const rCross = 1 / uCross;
        equatorialCrossings.push({
          r: rCross,
          phi: phiCross,
          gFactor: computeRedshiftFactor(rCross, a, constants.E, constants.Lz),
        });
      }
    }

    if (state.u >= uCapture) {
      captured = true;
      break;
    }

    if (state.u <= escapeU && state.pu < 0) {
      escaped = true;
      break;
    }
  }

  return {
    captured,
    escaped,
    steps,
    finalState: state,
    constants,
    equatorialCrossings,
    maxRadialResidual,
    maxPolarResidual,
    minR,
  };
}

/**
 * Bardeen (1973) exact analytical critical impact parameters (alpha_sh, beta_sh)
 * for a Kerr black hole shadow as viewed from infinity at inclination theta0.
 */
export function bardeenShadowBoundary(
  a: number,
  theta0: number,
  samples = 128
): Array<{ alpha: number; beta: number; rSphere: number }> {
  const absA = Math.abs(a);
  if (absA < 1e-6) {
    const bc = 3 * Math.sqrt(3);
    const pts: Array<{ alpha: number; beta: number; rSphere: number }> = [];
    for (let i = 0; i < samples; i++) {
      const ang = (i / samples) * Math.PI * 2;
      pts.push({ alpha: bc * Math.cos(ang), beta: bc * Math.sin(ang), rSphere: 3 });
    }
    return pts;
  }

  const r1 = photonOrbitRadius(absA);
  const r2 = photonOrbitRadius(-absA);
  const sinT = Math.sin(theta0);
  const cosT = Math.cos(theta0);
  const cotT = cosT / Math.max(sinT, 1e-9);
  const signA = a >= 0 ? 1 : -1;

  const upper: Array<{ alpha: number; beta: number; rSphere: number }> = [];
  for (let i = 0; i <= samples; i++) {
    const rs = r1 + (i / samples) * (r2 - r1);
    if (Math.abs(rs - 1) < 1e-9) continue;
    const xi = -signA * ((rs * rs * (rs - 3) + absA * absA * (rs + 1)) / (absA * (rs - 1)));
    const eta =
      -(rs * rs * rs * (rs * (rs - 3) * (rs - 3) - 4 * absA * absA)) /
      (absA * absA * (rs - 1) * (rs - 1));
    const beta2 = eta + a * a * cosT * cosT - xi * xi * cotT * cotT;
    if (beta2 >= 0) {
      upper.push({
        alpha: -xi / Math.max(sinT, 1e-9),
        beta: Math.sqrt(beta2),
        rSphere: rs,
      });
    }
  }
  return upper;
}
