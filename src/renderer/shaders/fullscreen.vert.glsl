#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  // Fullscreen triangle (3 vertices, no VBO required)
  vec2 pos = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUv = 0.5 * pos + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
