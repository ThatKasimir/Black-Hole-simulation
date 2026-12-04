#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSource;
uniform vec2 uTexelSize;
uniform float uThreshold;
uniform float uSoftKnee;
uniform int uFirstPass;

// Karis average suppresses HDR firefly flicker during first downsample
float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 prefilter(vec3 c) {
  float br = max(max(c.r, c.g), c.b);
  float rq = clamp(br - uThreshold + uSoftKnee, 0.0, 2.0 * uSoftKnee);
  rq = (rq * rq) / max(4.0 * uSoftKnee, 1e-5);
  float contrib = max(rq, br - uThreshold) / max(br, 1e-5);
  return c * contrib;
}

void main() {
  vec2 d = uTexelSize;

  // 13-tap Jimenez / Call of Duty energy-conserving downsample
  vec3 a = texture(uSource, vUv + vec2(-2.0,  2.0) * d).rgb;
  vec3 b = texture(uSource, vUv + vec2( 0.0,  2.0) * d).rgb;
  vec3 c = texture(uSource, vUv + vec2( 2.0,  2.0) * d).rgb;
  vec3 e = texture(uSource, vUv + vec2(-2.0,  0.0) * d).rgb;
  vec3 f = texture(uSource, vUv).rgb;
  vec3 g = texture(uSource, vUv + vec2( 2.0,  0.0) * d).rgb;
  vec3 h = texture(uSource, vUv + vec2(-2.0, -2.0) * d).rgb;
  vec3 i = texture(uSource, vUv + vec2( 0.0, -2.0) * d).rgb;
  vec3 j = texture(uSource, vUv + vec2( 2.0, -2.0) * d).rgb;

  vec3 k = texture(uSource, vUv + vec2(-1.0,  1.0) * d).rgb;
  vec3 l = texture(uSource, vUv + vec2( 1.0,  1.0) * d).rgb;
  vec3 m = texture(uSource, vUv + vec2(-1.0, -1.0) * d).rgb;
  vec3 n = texture(uSource, vUv + vec2( 1.0, -1.0) * d).rgb;

  if (uFirstPass == 1) {
    a = prefilter(a); b = prefilter(b); c = prefilter(c);
    e = prefilter(e); f = prefilter(f); g = prefilter(g);
    h = prefilter(h); i = prefilter(i); j = prefilter(j);
    k = prefilter(k); l = prefilter(l); m = prefilter(m); n = prefilter(n);

    vec3 g0 = (k + l + m + n) * 0.25;
    vec3 g1 = (a + b + e + f) * 0.25;
    vec3 g2 = (b + c + f + g) * 0.25;
    vec3 g3 = (e + f + h + i) * 0.25;
    vec3 g4 = (f + g + i + j) * 0.25;

    float w0 = 0.5 / (1.0 + luma(g0));
    float w1 = 0.125 / (1.0 + luma(g1));
    float w2 = 0.125 / (1.0 + luma(g2));
    float w3 = 0.125 / (1.0 + luma(g3));
    float w4 = 0.125 / (1.0 + luma(g4));
    vec3 sum = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / max(w0 + w1 + w2 + w3 + w4, 1e-5);
    fragColor = vec4(max(sum, vec3(0.0)), 1.0);
  } else {
    vec3 sum = f * 0.125;
    sum += (a + c + h + j) * 0.03125;
    sum += (b + e + g + i) * 0.0625;
    sum += (k + l + m + n) * 0.125;
    fragColor = vec4(max(sum, vec3(0.0)), 1.0);
  }
}
