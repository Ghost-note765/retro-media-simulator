#version 300 es
precision highp float;

// Full-screen triangle (gl.drawArrays(gl.TRIANGLES, 0, 3)) — no VBO needed.
// With UNPACK_FLIP_Y_WEBGL = false:
//   uFlipY = 0.0 (FBO pass):   vUv = (0,0) top-left, (1,1) bottom-right, gl_FragCoord.y increases downward.
//   uFlipY = 1.0 (Screen blit): flips Y so top of FBO (t=0) displays at top of screen canvas.
uniform float uFlipY;
out vec2 vUv;

void main() {
  vec2 pos;
  if (gl_VertexID == 0) {
    pos = vec2(-1.0, -1.0);
  } else if (gl_VertexID == 1) {
    pos = vec2(3.0, -1.0);
  } else {
    pos = vec2(-1.0, 3.0);
  }
  vec2 uv = pos * 0.5 + 0.5;
  vUv = vec2(uv.x, mix(uv.y, 1.0 - uv.y, uFlipY));
  gl_Position = vec4(pos, 0.0, 1.0);
}
