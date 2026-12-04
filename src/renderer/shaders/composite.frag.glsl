#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uExposure;
uniform float uBloomStrength;

// AgX filmic tone mapping (Troy Sobotka / Blender AgX approximation)
// Preserves bright chromatic hues (fiery orange-gold -> warm white) without ACES hue skew
vec3 agxDefaultContrastApprox(vec3 x) {
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return + 15.5     * x4 * x2
         - 40.14    * x4 * x
         + 31.96    * x4
         - 6.868    * x2 * x
         + 0.4298   * x2
         + 0.1191   * x
         - 0.00232;
}

vec3 agxTonemap(vec3 val) {
  const mat3 agxMat = mat3(
    0.842479062253094,  0.0423282422610123, 0.0423756549057051,
    0.0784335999999992, 0.878468636469772,  0.0784336,
    0.0792237451477643, 0.0791661274605434, 0.879142973793104
  );
  const mat3 agxMatInv = mat3(
     1.19687900512017,   -0.0528968517574562, -0.0529716355144438,
    -0.0980208811401368,  1.15190312990417,   -0.0980434501171241,
    -0.0990297440797205, -0.0989611768448433,  1.15107367264116
  );

  const float minEv = -12.47393;
  const float maxEv = 4.026069;

  val = agxMat * max(val, vec3(1e-10));
  val = clamp(log2(val), minEv, maxEv);
  val = (val - minEv) / (maxEv - minEv);
  val = agxDefaultContrastApprox(val);
  val = agxMatInv * val;
  return clamp(val, 0.0, 1.0);
}

void main() {
  vec3 scene = texture(uScene, vUv).rgb;
  vec3 bloom = texture(uBloom, vUv).rgb;

  vec3 hdr = (scene + bloom * uBloomStrength) * uExposure;

  // Filmic AgX tonemap (outputs display-referred sRGB-like curve)
  vec3 col = agxTonemap(hdr);

  // Subtle optical lens vignette
  vec2 centered = vUv * 2.0 - 1.0;
  float vig = 1.0 - 0.16 * dot(centered, centered);
  col *= clamp(vig, 0.72, 1.0);

  // Subtle blue-noise-free triangular dither to eliminate 8-bit dark-space banding
  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  col += dither / 255.0;

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
