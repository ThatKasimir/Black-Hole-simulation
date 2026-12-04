#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uLowRes;
uniform sampler2D uHighRes;
uniform vec2 uTexelSize;
uniform float uRadius;

void main() {
  vec2 d = uTexelSize * uRadius;

  // 3x3 tent filter upsample
  vec3 s = vec3(0.0);
  s += texture(uLowRes, vUv + vec2(-d.x,  d.y)).rgb * 1.0;
  s += texture(uLowRes, vUv + vec2( 0.0,  d.y)).rgb * 2.0;
  s += texture(uLowRes, vUv + vec2( d.x,  d.y)).rgb * 1.0;
  s += texture(uLowRes, vUv + vec2(-d.x,  0.0)).rgb * 2.0;
  s += texture(uLowRes, vUv).rgb * 4.0;
  s += texture(uLowRes, vUv + vec2( d.x,  0.0)).rgb * 2.0;
  s += texture(uLowRes, vUv + vec2(-d.x, -d.y)).rgb * 1.0;
  s += texture(uLowRes, vUv + vec2( 0.0, -d.y)).rgb * 2.0;
  s += texture(uLowRes, vUv + vec2( d.x, -d.y)).rgb * 1.0;
  s *= (1.0 / 16.0);

  vec3 base = texture(uHighRes, vUv).rgb;
  fragColor = vec4(base + s, 1.0);
}
