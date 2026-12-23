#version 300 es
precision highp float;

/*
  LCD3x (WebGL2 GLSL ES 3.00 port)
  Classic mode ported verbatim from libretro/slang-shaders handheld/shaders/lcd3x.slang
  Author: Gigaherz (Public Domain).
  Pairs with 3x integer output FBO and gl.NEAREST sampling for razor-sharp pixel boundaries.
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform float uBrightenScanlines; // 1.0..32.0, default 16.0
uniform float uBrightenLcd;       // 1.0..12.0, default 4.0
// 0 = Classic Gigaherz LCD3x, 1 = Crisp Discrete 3x RGB Block
uniform int uGridStyle;
uniform float uGridDarkness;      // Used in Crisp Discrete mode (0.0..0.6)

const float PI = 3.141592654;
const vec3 OFFSETS = vec3(PI * 0.5, PI * (0.5 - 2.0 / 3.0), PI * (0.5 - 4.0 / 3.0));

void main() {
  // Force exact nearest texel center fetch so source pixels stay razor sharp
  vec2 snappedUv = (floor(vUv * uInputSize) + 0.5) / uInputSize;
  vec4 src = texture(uInputTex, clamp(snappedUv, vec2(0.0), vec2(1.0)));

  if (uGridStyle == 1) {
    vec2 cell = fract(vUv * uInputSize);
    int subX = int(floor(cell.x * 3.0));
    int subY = int(floor(cell.y * 3.0));
    float dim = clamp(1.0 - uGridDarkness, 0.25, 1.0);
    vec3 subMask = vec3(dim);
    if (subX == 0) subMask.r = 1.0;
    else if (subX == 1) subMask.g = 1.0;
    else subMask.b = 1.0;
    float rowMask = (subY == 2) ? mix(1.0, dim, 0.85) : 1.0;
    // Slight brightness compensation so average luminance stays balanced
    vec3 color = src.rgb * subMask * rowMask * mix(1.0, 1.18, uGridDarkness);
    fragColor = vec4(clamp(color, 0.0, 1.0), src.a);
    return;
  }

  vec2 omega = vec2(PI * 2.0) * uInputSize;
  vec2 angle = vUv * omega;
  float yfactor = (uBrightenScanlines + sin(angle.y)) / (uBrightenScanlines + 1.0);
  vec3 xfactors = (uBrightenLcd + sin(angle.x + OFFSETS)) / (uBrightenLcd + 1.0);
  vec3 color = yfactor * xfactors * src.rgb;
  fragColor = vec4(clamp(color, 0.0, 1.0), src.a);
}
