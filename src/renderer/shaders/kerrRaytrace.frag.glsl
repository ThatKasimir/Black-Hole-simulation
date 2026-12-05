#version 300 es
precision highp float;
precision highp sampler3D;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;

// Kerr spacetime & camera parameters (G = c = M = 1)
uniform float uSpin;            // a/M in [-0.998, +0.998]
uniform float uRPlus;           // outer event horizon r_+
uniform float uRIsco;           // exact Bardeen-Press-Teukolsky ISCO
uniform float uCamR;            // Boyer-Lindquist r_0
uniform float uCamTheta;        // Boyer-Lindquist theta_0 in (0.04, pi - 0.04)
uniform float uCamPhi;          // Boyer-Lindquist phi_0
uniform float uCamRoll;         // camera roll angle (radians)
uniform float uFovTan;          // tan(fovY / 2)

// Accretion disk & astrophysical parameters
uniform float uDiskOuter;       // outer disk radius (M)
uniform float uDiskOuterMax;    // max LUT outer radius (28.0 M)
uniform float uDiskTempPeak;    // peak effective temperature (K)
uniform float uDiskDensity;     // optical density multiplier
uniform float uDiskThickness;   // vertical flaring scale multiplier
uniform float uJetPower;        // Blandford-Znajek jet intensity multiplier
uniform float uStarBrightness;  // background Milky Way & starfield brightness

// Feature toggles & modes
uniform int uEnableDisk;
uniform int uEnableDoppler;
uniform int uEnableGravRedshift;
uniform int uEnableJets;
uniform int uEnableStars;
uniform int uViewMode;          // 0=Blackbody, 1=g-Factor, 2=Winding/PhotonRing, 3=EHT 230GHz
uniform int uMaxSteps;
uniform float uBaseStep;

// Precomputed exact physics LUTs & hardware 3D tileable FBM noise
uniform sampler2D uPageThorneLut; // 1D (512x1) normalized T(r)/T_peak
uniform sampler2D uBlackbodyLut;  // 1D (256x1) Planck -> CIE XYZ -> linear sRGB
uniform sampler3D uNoiseTex3D;    // 3D (64x64x64) seamless periodic FBM (R=FBM, G=detail, B=filaments)

const float PI = 3.14159265359;
const float TWO_PI = 6.28318530718;
const float LOG_BB_MIN = 6.684611727667927;  // ln(800)
const float LOG_BB_MAX = 11.289781913656018; // ln(80000)

// -----------------------------------------------------------------------------
// Hardware-accelerated 3D FBM noise (TMU texture lookup instead of 32x ALU hash)
// -----------------------------------------------------------------------------
vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

// Single hardware trilinear fetch: R=3-oct FBM, G=high-freq FBM, B=filament ridges
vec3 sampleNoise3(vec3 p) {
  return texture(uNoiseTex3D, p * 0.21).rgb;
}

float fbm3(vec3 p) {
  vec3 n = texture(uNoiseTex3D, p * 0.21).rgb;
  return n.r * 0.72 + n.g * 0.28;
}

// -----------------------------------------------------------------------------
// Physics LUT sampling & diagnostic colormaps
// -----------------------------------------------------------------------------
vec3 sampleBlackbody(float kelvin) {
  float k = clamp(kelvin, 800.0, 80000.0);
  float u = (log(k) - LOG_BB_MIN) / (LOG_BB_MAX - LOG_BB_MIN);
  return texture(uBlackbodyLut, vec2(clamp(u, 0.002, 0.998), 0.5)).rgb;
}

float samplePageThorneTemp(float r) {
  if (r <= uRIsco || r >= uDiskOuter) return 0.0;
  float span = max(uDiskOuterMax - uRIsco, 1e-4);
  float frac = clamp((r - uRIsco) / span, 0.0, 1.0);
  // Inverse of quadratic stretch u -> r = rIsco + u^2 * span
  float lutU = sqrt(frac);
  return texture(uPageThorneLut, vec2(clamp(lutU, 0.001, 0.999), 0.5)).r;
}

// Scientific diverging redshift colormap: deep red (g<0.5) -> white (g=1) -> cyan/blue (g>1.6)
vec3 redshiftColormap(float g) {
  vec3 cRed = vec3(0.75, 0.05, 0.03);
  vec3 cOrange = vec3(1.0, 0.42, 0.08);
  vec3 cNeutral = vec3(0.96, 0.96, 0.98);
  vec3 cCyan = vec3(0.12, 0.72, 1.0);
  vec3 cBlue = vec3(0.25, 0.28, 1.0);

  if (g < 1.0) {
    float t = clamp((g - 0.25) / 0.75, 0.0, 1.0);
    return t < 0.5 ? mix(cRed, cOrange, t * 2.0) : mix(cOrange, cNeutral, (t - 0.5) * 2.0);
  } else {
    float t = clamp((g - 1.0) / 1.1, 0.0, 1.0);
    return t < 0.5 ? mix(cNeutral, cCyan, t * 2.0) : mix(cCyan, cBlue, (t - 0.5) * 2.0);
  }
}

// Event Horizon Telescope 230 GHz "afmhot" radio-interferometry false-color palette
vec3 ehtPalette(float x) {
  float t = clamp(x, 0.0, 1.0);
  vec3 r = vec3(
    smoothstep(0.0, 0.48, t),
    smoothstep(0.26, 0.80, t),
    smoothstep(0.62, 1.0, t)
  );
  // Warm amber highlight curve matching M87* / Sgr A* EHT release
  return pow(r, vec3(0.92, 1.08, 1.35));
}

// -----------------------------------------------------------------------------
// Exact relativistic redshift factor g = nu_obs / nu_em for equatorial Keplerian orbit
// -----------------------------------------------------------------------------
float computeDiskGFactor(float r, float a, float E, float Lz, float alphaObs) {
  if (uEnableDoppler == 0 && uEnableGravRedshift == 0) {
    return 1.0;
  }

  float r32 = pow(max(r, 1.001), 1.5);
  float omegaK = 1.0 / (r32 + a);
  float utDenom = r * r * r - 3.0 * r * r + 2.0 * a * r32;
  if (utDenom <= 1e-4) return 0.05;
  float ut = (r32 + a) / sqrt(utDenom);

  float gFull = 1.0 / max(ut * (E - omegaK * Lz), 1e-4);

  // Pure static gravitational redshift at equatorial r (relative to ZAMO observer)
  float gGrav = sqrt(max(1.0 - 2.0 / max(r, 2.001), 0.01)) / max(alphaObs, 0.05);

  if (uEnableDoppler == 1 && uEnableGravRedshift == 1) {
    return gFull;
  } else if (uEnableGravRedshift == 1) {
    // Static gravitational redshift only (remove orbital Doppler)
    return gGrav;
  } else {
    // Orbital Doppler beaming only (factor out gravitational well)
    return gFull / max(gGrav, 0.05);
  }
}

// -----------------------------------------------------------------------------
// Procedural Lensed Celestial Sphere (Milky Way + Spectral-Class Starfield)
// -----------------------------------------------------------------------------
vec3 sampleCelestialSphere(vec3 dir) {
  if (uEnableStars == 0) return vec3(0.0);

  vec3 d = normalize(dir);

  // Tilt galactic plane for dramatic Einstein-ring framing
  vec3 galUp = normalize(vec3(0.28, 0.82, 0.50));
  vec3 galRight = normalize(cross(galUp, vec3(0.0, 0.0, 1.0)));
  vec3 galFwd = cross(galRight, galUp);
  vec3 gDir = vec3(dot(d, galRight), dot(d, galUp), dot(d, galFwd));

  float galLat = abs(gDir.y);
  float band = exp(-galLat * galLat * 14.0);
  float coreLon = max(0.0, gDir.z);
  float coreGlow = exp(-galLat * galLat * 26.0) * pow(coreLon, 3.0);

  // Multi-scale galactic clouds and dark molecular dust lanes
  float nCloud = fbm3(gDir * 4.5 + vec3(2.1, -1.3, 0.7));
  float nFine = fbm3(gDir * 11.5 - vec3(4.2, 1.9, 3.3));
  float dustLane = smoothstep(0.44, 0.72, fbm3(gDir * 7.8 + vec3(0.0, 3.1, 1.4))) * exp(-galLat * galLat * 55.0);

  vec3 milkyWay =
    mix(vec3(0.07, 0.11, 0.22), vec3(0.45, 0.34, 0.24), coreGlow * 0.85 + 0.15) *
    band * (0.28 + 0.95 * nCloud * nFine) * (1.0 - 0.78 * dustLane);

  // Subtle deep-space warm/cool cosmic background tint
  vec3 bg = vec3(0.0025, 0.0038, 0.0072) + milkyWay * 0.32;

  // Multi-octave procedural 3D cell starfield (anti-aliased smooth Gaussian stars)
  vec3 starCol = vec3(0.0);
  for (int layer = 0; layer < 2; layer++) {
    float scale = (layer == 0) ? 145.0 : 280.0;
    float threshold = (layer == 0) ? 0.962 : 0.972;
    vec3 p = d * scale;
    vec3 cell = floor(p);
    vec3 local = fract(p) - 0.5;
    vec3 rnd = hash33(cell + float(layer) * 71.3);

    if (rnd.x > threshold) {
      vec3 offset = (rnd - 0.5) * 0.65;
      float dist2 = dot(local - offset, local - offset);
      float radius = mix(0.012, 0.036, rnd.y * rnd.y);
      float intensity = exp(-dist2 / (radius * radius));
      float mag = pow((rnd.x - threshold) / (1.0 - threshold), 2.4);

      // Realistic stellar temperature distribution (3200K M-stars to 24000K B-stars)
      float starTemp = mix(3400.0, 22000.0, pow(rnd.z, 2.2));
      vec3 rgb = sampleBlackbody(starTemp);
      float boost = (layer == 0) ? 4.2 : 1.9;
      starCol += rgb * intensity * mag * boost;
    }
  }

  return (bg + starCol) * uStarBrightness;
}

// -----------------------------------------------------------------------------
// Volumetric Page-Thorne Accretion Disk Emission & Density Evaluation
// -----------------------------------------------------------------------------
void evalDiskSample(
  float r,
  float phi,
  float z,
  float a,
  float E,
  float Lz,
  float alphaObs,
  out vec3 emission,
  out float sigmaT,
  out float outG
) {
  emission = vec3(0.0);
  sigmaT = 0.0;
  outG = 1.0;

  if (uEnableDisk == 0 || r < uRIsco * 0.96 || r > uDiskOuter) return;

  // Flared disk scale height H(r)
  float drIsco = max(0.0, r - uRIsco);
  float H = uDiskThickness * (0.09 + 0.042 * pow(drIsco + 0.25, 0.72));
  float zNorm = abs(z) / max(H, 0.02);
  if (zNorm > 3.2) return;

  float vertProfile = exp(-0.5 * zNorm * zNorm * 2.1);

  // Exact Page-Thorne temperature profile T(r) / T_peak
  float tNorm = samplePageThorneTemp(r);

  // Soft plunge glow right at inner edge (ISCO -> 0.96*ISCO) + outer taper
  float innerSoft = smoothstep(uRIsco * 0.96, uRIsco * 1.06, r);
  float outerFade = 1.0 - smoothstep(uDiskOuter * 0.70, uDiskOuter, r);
  float radialEnv = innerSoft * outerFade;

  if (radialEnv <= 1e-4) return;

  // Phase-blended Keplerian differential shear (never tangles over long runtimes!)
  float r32 = pow(max(r, 1.05), 1.5);
  float omegaVis = 2.6 / (r32 + a); // visual angular rate proportional to exact Omega_K
  float cycle = 14.0;
  float phase1 = fract(uTime / cycle);
  float phase2 = fract(uTime / cycle + 0.5);
  float w1 = 1.0 - abs(2.0 * phase1 - 1.0);
  float w2 = 1.0 - abs(2.0 * phase2 - 1.0);

  float logR = log(max(r, 1.0));
  float spiral1 = phi - omegaVis * (phase1 - 0.5) * cycle * 2.2 + 3.4 * logR;
  float spiral2 = phi - omegaVis * (phase2 - 0.5) * cycle * 2.2 + 3.4 * logR;

  vec3 q1 = vec3(cos(spiral1) * 1.6, sin(spiral1) * 1.6, logR * 3.8 + z * 1.5);
  vec3 q2 = vec3(cos(spiral2) * 1.6, sin(spiral2) * 1.6, logR * 3.8 + z * 1.5);

  vec3 n1 = sampleNoise3(q1 * 1.25 + vec3(0.0, 0.0, 0.35));
  vec3 n2 = sampleNoise3(q2 * 1.25 + vec3(0.47, 0.21, -0.19));
  float turb1 = n1.r * 0.58 + n1.b * 0.42;
  float turb2 = n2.r * 0.58 + n2.b * 0.42;
  float filaments = w1 * turb1 + w2 * turb2;

  // Add fine concentric sheared streaks
  float rings = 0.5 + 0.5 * sin(logR * 22.0 + filaments * 5.2);
  float densityTex = mix(0.28, 1.38, smoothstep(0.18, 0.85, filaments * 0.78 + rings * 0.22));

  // Exact relativistic redshift factor g
  float g = computeDiskGFactor(r, a, E, Lz, alphaObs);
  outG = g;

  // Local temperature modulated by turbulent plasma compression
  float tEmit = max(400.0, uDiskTempPeak * max(tNorm, 0.08 * innerSoft) * mix(0.80, 1.18, filaments));
  float tObs = tEmit * g;

  // Physical Stefan-Boltzmann + Liouville g^4 bolometric intensity
  float relFlux = pow(max(tNorm, 0.05 * innerSoft), 4.0);
  float gBoost = pow(clamp(g, 0.08, 3.6), 4.0);

  // Gentle high-end compression only for extreme blueshift so HDR stays crisp without NaN
  float intensity = relFlux * gBoost * densityTex * vertProfile * radialEnv * 9.5;
  sigmaT = uDiskDensity * densityTex * vertProfile * radialEnv * (0.45 + 0.85 * tNorm);

  if (uViewMode == 0) {
    vec3 bbCol = sampleBlackbody(tObs);
    emission = bbCol * intensity * uDiskDensity;
  } else if (uViewMode == 1) {
    // Diagnostic: g-factor heatmap with iso-redshift contour lines at 0.5, 1.0, 1.5, 2.0
    vec3 gCol = redshiftColormap(g);
    float contour = 1.0 - 0.55 * smoothstep(0.025, 0.0, abs(fract(g * 2.0 + 0.5) - 0.5));
    emission = gCol * contour * (0.65 + 1.4 * tNorm) * densityTex * vertProfile * radialEnv * uDiskDensity * 1.6;
  } else if (uViewMode == 3) {
    // EHT 230 GHz synchrotron brightness temperature view (smooth optically-thin radio emission)
    float radioI = pow(clamp(g, 0.1, 3.2), 3.0) * pow(max(tNorm, 0.06 * innerSoft), 2.2) * mix(0.65, 1.25, filaments) * vertProfile * radialEnv;
    emission = ehtPalette(pow(clamp(radioI * 1.35, 0.0, 1.0), 0.75)) * radioI * 5.2 * uDiskDensity;
  } else {
    emission = vec3(0.0);
  }
}

// -----------------------------------------------------------------------------
// Spin-Coupled Blandford-Znajek Relativistic Polar Jets
// -----------------------------------------------------------------------------
vec3 evalJetSample(float r, float v, float phi, float a, vec3 camDirHint) {
  if (uEnableJets == 0 || uJetPower <= 0.001) return vec3(0.0);

  // Blandford-Znajek power scales with Omega_H^2 = (a / (2 r_+))^2 -> vanishes cleanly at a = 0!
  float omegaH = abs(a) / (2.0 * uRPlus);
  float omegaHMax = 0.998 / (2.0 * (1.0 + sqrt(1.0 - 0.998 * 0.998)));
  float bzScale = clamp((omegaH * omegaH) / (omegaHMax * omegaHMax), 0.0, 1.0);
  if (bzScale < 0.002) return vec3(0.0);

  float absZ = r * abs(v);
  if (absZ < uRPlus * 1.15 || absZ > 38.0) return vec3(0.0);

  float sinT = sqrt(max(0.0, 1.0 - v * v));
  float rho = r * sinT;

  // Parabolic collimated magnetic funnel (limb-brightened hollow sheath)
  float rJet = uRPlus * 0.62 + 0.24 * pow(absZ, 0.68);
  float wallWidth = max(0.28, 0.34 * rJet);
  float radialDist = abs(rho - rJet * 0.72) / wallWidth;
  if (radialDist > 2.8) return vec3(0.0);

  float sheath = exp(-radialDist * radialDist * 1.45) + 0.28 * exp(-(rho * rho) / (rJet * rJet * 0.45));
  float launchFade = smoothstep(uRPlus * 1.15, uRPlus * 3.2, absZ);
  float farFade = exp(-absZ * 0.075);

  // Helical plasma knots flowing outward along +-z at relativistic speed
  float signZ = sign(v);
  float helixAngle = phi - sign(a) * (0.45 * absZ - uTime * 0.9);
  vec3 jp = vec3(cos(helixAngle) * 1.4, sin(helixAngle) * 1.4, absZ * 0.55 - uTime * 2.4);
  float knots = 0.45 + 0.85 * fbm3(jp);

  // Relativistic bulk Doppler beaming along polar axis (beta = 0.68c, Gamma = 1.36)
  float betaJet = 0.68;
  float gammaJet = 1.0 / sqrt(1.0 - betaJet * betaJet);
  // Approaching jet when sign(z_jet) matches sign(z_camera)
  float cosView = signZ * camDirHint.z;
  float dopplerJet = 1.0 / (gammaJet * (1.0 - betaJet * cosView));
  float beam = pow(clamp(dopplerJet, 0.25, 2.8), 2.6);

  vec3 jetColor = (uViewMode == 3)
    ? vec3(1.0, 0.42, 0.14)
    : mix(vec3(0.32, 0.58, 1.0), vec3(0.75, 0.88, 1.0), clamp(knots * 0.7, 0.0, 1.0));

  return jetColor * sheath * launchFade * farFade * knots * bzScale * beam * uJetPower * 0.48;
}

// -----------------------------------------------------------------------------
// Exact Binet-Mino Kerr Null Geodesic ODE Right-Hand Side
// State: y = (u, pu, v, pv), plus scalar phi
// -----------------------------------------------------------------------------
struct GeodesicState {
  float u;
  float pu;
  float v;
  float pv;
  float phi;
};

struct PhotonConst {
  float E;
  float Lz;
  float Q;
  float K;
  float aShift;  // a * (a*E - Lz)
  float a2E2;    // a^2 * E^2
  float cV;      // Q + Lz^2 - a^2 * E^2
};

GeodesicState geodesicDeriv(GeodesicState s, float a, float a2, PhotonConst c) {
  float u = s.u;
  float u2 = u * u;
  float v = s.v;

  // d^2 u / d tau_M^2 = 0.5 * U'(u)  [Pure polynomial, zero singularities!]
  float Pu = c.E + c.aShift * u2;
  float dpu = 2.0 * c.aShift * u * Pu - c.K * (u - 3.0 * u2 + 2.0 * a2 * u2 * u);

  // d^2 v / d tau_M^2 = 0.5 * Theta_v'(v)  [Pure polynomial, zero polar singularity!]
  float dpv = -c.cV * v - 2.0 * c.a2E2 * v * v * v;

  // d phi / d tau_M_back:
  // Frame-dragging term is completely regular at the poles (v = +-1).
  // Inside the polar cap (|v| > 0.92), rk4Step replaces next.phi using the exact
  // analytical integral atan(v * pv / Lz) to eliminate any 1/sin^2(theta) seam.
  float deltaU = max(1.0 - 2.0 * u + a2 * u2, 1e-5);
  float dphiFd = -(a * (2.0 * c.E * u - a * c.Lz * u2)) / deltaU;
  float sin2 = max(1.0 - v * v, 1e-4);
  float dphiSph = -c.Lz / sin2;

  return GeodesicState(s.pu, dpu, s.pv, dpv, dphiFd + dphiSph);
}

GeodesicState addState(GeodesicState a, GeodesicState b, float h) {
  return GeodesicState(
    a.u + h * b.u,
    a.pu + h * b.pu,
    a.v + h * b.v,
    a.pv + h * b.pv,
    a.phi + h * b.phi
  );
}

GeodesicState rk4Step(GeodesicState s, float h, float a, float a2, PhotonConst c) {
  GeodesicState k1 = geodesicDeriv(s, a, a2, c);
  GeodesicState k2 = geodesicDeriv(addState(s, k1, 0.5 * h), a, a2, c);
  GeodesicState k3 = geodesicDeriv(addState(s, k2, 0.5 * h), a, a2, c);
  GeodesicState k4 = geodesicDeriv(addState(s, k3, h), a, a2, c);
  float h6 = h / 6.0;
  GeodesicState next = GeodesicState(
    s.u + h6 * (k1.u + 2.0 * k2.u + 2.0 * k3.u + k4.u),
    s.pu + h6 * (k1.pu + 2.0 * k2.pu + 2.0 * k3.pu + k4.pu),
    s.v + h6 * (k1.v + 2.0 * k2.v + 2.0 * k3.v + k4.v),
    s.pv + h6 * (k1.pv + 2.0 * k2.pv + 2.0 * k3.pv + k4.pv),
    s.phi + h6 * (k1.phi + 2.0 * k2.phi + 2.0 * k3.phi + k4.phi)
  );

  // Exact analytical integral of -Lz / (1 - v^2) d tau_M inside the polar cap (|v| > 0.92):
  //   integral(-Lz / (1 - v^2) d tau_M) = atan(v1 * pv1 / Lz) - atan(v0 * pv0 / Lz)
  // Completely eliminates the 1/sin^2(theta) polar seam for arbitrary Lz -> 0.
  bool inPolarCap = (abs(s.v) > 0.92) || (abs(next.v) > 0.92) || (s.pv * next.pv < 0.0 && abs(s.v) > 0.80);
  if (inPolarCap) {
    // Recompute pure frame-dragging phi increment cleanly for this step
    float u0 = s.u;
    float u1 = next.u;
    float uM = 0.5 * (u0 + u1);
    float fd0 = -(a * (2.0 * c.E * u0 - a * c.Lz * u0 * u0)) / max(1.0 - 2.0 * u0 + a2 * u0 * u0, 1e-5);
    float fdM = -(a * (2.0 * c.E * uM - a * c.Lz * uM * uM)) / max(1.0 - 2.0 * uM + a2 * uM * uM, 1e-5);
    float fd1 = -(a * (2.0 * c.E * u1 - a * c.Lz * u1 * u1)) / max(1.0 - 2.0 * u1 + a2 * u1 * u1, 1e-5);
    float dPhiFd = (h / 6.0) * (fd0 + 4.0 * fdM + fd1);

    float dPhiSph = 0.0;
    if (abs(c.Lz) > 1e-7) {
      dPhiSph = atan(next.v * next.pv / c.Lz) - atan(s.v * s.pv / c.Lz);
    } else if (s.pv * next.pv < 0.0) {
      dPhiSph = PI;
    }
    next.phi = s.phi + dPhiFd + dPhiSph;
  }

  return next;
}

void main() {
  // Normalized screen coordinates with aspect ratio
  vec2 ndc = (gl_FragCoord.xy / uResolution) * 2.0 - 1.0;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 screen = vec2(ndc.x * aspect, ndc.y) * uFovTan;

  // Apply optional camera roll
  float cr = cos(uCamRoll);
  float sr = sin(uCamRoll);
  vec2 scr = vec2(cr * screen.x - sr * screen.y, sr * screen.x + cr * screen.y);

  // Viewing direction in local ZAMO orthonormal tetrad:
  // Forward = -e_(r), Up = -e_(theta), Right = +e_(phi)
  vec3 nLocal = normalize(vec3(-1.0, -scr.y, scr.x)); // (nr, nTheta, nPhi)

  float a = uSpin;
  float a2 = a * a;
  float r0 = uCamR;
  float u0 = 1.0 / r0;
  float cosT0 = cos(uCamTheta);
  float sinT0 = max(sin(uCamTheta), 1e-4);

  // Exact ZAMO metric quantities at observer
  float r02 = r0 * r0;
  float sigma0 = r02 + a2 * cosT0 * cosT0;
  float delta0 = r02 - 2.0 * r0 + a2;
  float r2a2 = r02 + a2;
  float A0 = r2a2 * r2a2 - a2 * delta0 * sinT0 * sinT0;
  float alpha0 = sqrt(max((sigma0 * delta0) / max(A0, 1e-6), 1e-6));
  float omega0 = (2.0 * a * r0) / max(A0, 1e-6);

  // Conserved photon 4-momentum constants (E_obs = 1 in local ZAMO rest frame)
  float sqrtASigma = sqrt(max(A0 / sigma0, 1e-6));
  float Lz = -sqrtASigma * sinT0 * nLocal.z;
  float E = alpha0 + omega0 * Lz;
  float pTheta = -sqrt(sigma0) * nLocal.y;
  float Q = pTheta * pTheta + cosT0 * cosT0 * ((Lz * Lz) / (sinT0 * sinT0) - a2 * E * E);
  float LzMinusAE = Lz - a * E;
  float K = max(0.0, Q + LzMinusAE * LzMinusAE);

  PhotonConst pc = PhotonConst(
    E,
    Lz,
    Q,
    K,
    a * (a * E - Lz),
    a2 * E * E,
    Q + Lz * Lz - a2 * E * E
  );

  // Backward-traced initial state in Binet-Mino coordinates
  float pu0 = -u0 * u0 * sqrt(max(sigma0 * delta0, 0.0)) * nLocal.x;
  float pv0 = -sinT0 * sqrt(sigma0) * nLocal.y;
  GeodesicState st = GeodesicState(u0, pu0, cosT0, pv0, uCamPhi);

  float uCapture = 1.0 / (uRPlus + 0.012);
  float uDiskMin = 1.0 / (uDiskOuter + 1.5);
  float uDiskMax = 1.0 / max(uRIsco * 0.92, 0.5);
  float uFarField = 1.0 / max(uDiskOuter + 3.0, 24.0);
  float freqScale = max(sqrt(E * E + K), 0.5);
  vec3 camUnit = vec3(sinT0 * cos(uCamPhi), sinT0 * sin(uCamPhi), cosT0);

  vec3 radiance = vec3(0.0);
  float transmittance = 1.0;
  bool captured = false;
  int eqCrossings = 0;
  float totalDPhi = 0.0;

  for (int i = 0; i < 420; i++) {
    if (i >= uMaxSteps) break;

    float strongScale = 1.0 / (1.0 + 1.5 * max(st.u, 0.0));
    float nearEq = (abs(st.v) < 0.14 && st.u > uDiskMin) ? 0.58 : 1.0;
    float farBoost = (st.u < uFarField && (uEnableJets == 0 || abs(st.v) < 0.45)) ? 2.15 : 1.0;
    float h = (uBaseStep / freqScale) * strongScale * nearEq * farBoost;

    GeodesicState prev = st;
    st = rk4Step(prev, h, a, a2, pc);
    totalDPhi += abs(st.phi - prev.phi);

    // Horizon capture check
    if (st.u >= uCapture) {
      captured = true;
      break;
    }

    // Escape to spatial infinity (u <= 0)
    if (st.u <= 0.0008 && st.pu < 0.0) {
      // Linearly interpolate exact asymptotic (v_inf, phi_inf) at u = 0
      float denomU = prev.u - st.u;
      float tInf = (abs(denomU) > 1e-7) ? clamp(prev.u / denomU, 0.0, 1.0) : 0.0;
      st.v = clamp(mix(prev.v, st.v, tInf), -1.0, 1.0);
      st.phi = mix(prev.phi, st.phi, tInf);
      break;
    }

    float uMid = 0.5 * (prev.u + st.u);
    float vMid = clamp(0.5 * (prev.v + st.v), -0.9999, 0.9999);

    bool inDiskBand = (uEnableDisk == 1 && uMid > uDiskMin && uMid < uDiskMax && abs(vMid) < 0.34 && transmittance > 0.005);
    bool inJetZone = (uEnableJets == 1 && uJetPower > 0.001 && uViewMode != 2 && uMid > 0.025 && abs(vMid) > 0.30 && transmittance > 0.01);

    // Only compute Boyer-Lindquist path length ds when actually inside an emitting volume
    if (inDiskBand || inJetZone) {
      float rMid = 1.0 / max(uMid, 1e-4);
      float phiMid = 0.5 * (prev.phi + st.phi);
      float drStep = abs(1.0 / max(st.u, 1e-4) - 1.0 / max(prev.u, 1e-4));
      float sinMid = sqrt(max(1.0 - vMid * vMid, 1e-4));
      float dThetaStep = abs(st.v - prev.v) / sinMid;
      float dPhiStep = abs(st.phi - prev.phi);
      float ds = min(sqrt(drStep * drStep + rMid * rMid * (dThetaStep * dThetaStep + sinMid * sinMid * dPhiStep * dPhiStep)), 1.8);

      // 1) Volumetric accretion disk sampling
      if (inDiskBand) {
        float zMid = rMid * vMid;
        vec3 diskEm;
        float sigmaT;
        float gVal;
        evalDiskSample(rMid, phiMid, zMid, a, E, Lz, alpha0, diskEm, sigmaT, gVal);

        if (sigmaT > 1e-5 || length(diskEm) > 1e-5) {
          float stepTau = sigmaT * ds;
          float atten = exp(-stepTau);
          // Exact homogeneous slab integration: integral_0^ds em * exp(-sigma*s) ds
          float weight = (stepTau > 1e-4) ? ((1.0 - atten) / sigmaT) : ds;
          radiance += transmittance * diskEm * weight;
          transmittance *= atten;
        }
      }

      // 3) Spin-coupled Blandford-Znajek relativistic polar jets
      if (inJetZone) {
        vec3 jetEm = evalJetSample(rMid, vMid, phiMid, a, camUnit);
        radiance += transmittance * jetEm * ds * 0.55;
      }
    }

    // 2) Exact equatorial plane crossing detection (anti-aliases razor-sharp photon rings & winding mode)
    if (prev.v * st.v <= 0.0 && prev.v != st.v) {
      float tCross = prev.v / (prev.v - st.v);
      float uCross = mix(prev.u, st.u, tCross);
      float phiCross = mix(prev.phi, st.phi, tCross);
      if (uCross > 0.0 && uCross < uCapture) {
        float rCross = 1.0 / uCross;
        if (rCross >= uRIsco * 0.96 && rCross <= uDiskOuter) {
          eqCrossings++;
          // Thin razor-core equatorial contribution guarantees crisp n=1,2+ photon rings
          if (uEnableDisk == 1 && uViewMode != 2 && transmittance > 0.005) {
            vec3 eqEm;
            float eqSig;
            float eqG;
            evalDiskSample(rCross, phiCross, 0.0, a, E, Lz, alpha0, eqEm, eqSig, eqG);
            float coreBoost = (eqCrossings >= 2) ? 0.34 : 0.16;
            radiance += transmittance * eqEm * coreBoost;
            transmittance *= exp(-eqSig * coreBoost * 0.65);
          }
        }
      }
    }

    if (transmittance < 0.004 && uViewMode != 2) {
      break;
    }
  }

  // Diagnostic Mode 2: Geodesic Winding & Multi-Order Photon Ring Order
  if (uViewMode == 2) {
    float windings = totalDPhi / TWO_PI;
    if (captured) {
      // Event horizon shadow interior with subtle winding glow right at photon-ring edge
      float edgeGlow = smoothstep(0.45, 2.2, windings);
      vec3 col = mix(vec3(0.01, 0.012, 0.02), vec3(0.95, 0.22, 0.68), edgeGlow);
      fragColor = vec4(col, 1.0);
      return;
    } else {
      vec3 orderCol = vec3(0.04, 0.06, 0.11);
      if (eqCrossings == 1) orderCol = vec3(0.14, 0.52, 0.92);       // n = 0 direct disk image
      else if (eqCrossings == 2) orderCol = vec3(0.98, 0.68, 0.15);  // n = 1 primary lensed ring
      else if (eqCrossings >= 3) orderCol = vec3(1.0, 0.25, 0.62);   // n >= 2 narrow photon sub-rings
      float windRing = smoothstep(0.6, 2.5, windings);
      orderCol += vec3(0.25, 0.95, 0.85) * windRing * 0.8;
      // Add faint lensed starfield reference grid
      float sinTInf = sqrt(max(0.0, 1.0 - st.v * st.v));
      vec3 dirInf = vec3(sinTInf * cos(st.phi), sinTInf * sin(st.phi), st.v);
      orderCol += sampleCelestialSphere(dirInf) * 0.28;
      fragColor = vec4(orderCol, 1.0);
      return;
    }
  }

  // Background celestial sphere for escaped rays
  if (!captured && transmittance > 0.004) {
    float sinTInf = sqrt(max(0.0, 1.0 - st.v * st.v));
    vec3 dirInf = vec3(sinTInf * cos(st.phi), sinTInf * sin(st.phi), st.v);
    vec3 sky = sampleCelestialSphere(dirInf);
    if (uViewMode == 3) {
      sky *= 0.06; // radio telescope dark sky
    }
    radiance += transmittance * sky;
  }

  // Clamp NaN/Inf safely for HDR floating-point pipeline
  radiance = max(radiance, vec3(0.0));
  if (any(isnan(radiance)) || any(isinf(radiance))) {
    radiance = vec3(0.0);
  }

  fragColor = vec4(radiance, 1.0);
}
