#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform int uColorMode;
uniform int uCellSize;
uniform float uContrast;
uniform float uBgOpacity;
uniform int uInvertLuma;

float sampleGlyph(int level, vec2 cellUv) {
  vec2 p = floor(cellUv * 6.0);
  if (p.x >= 5.0 || p.y >= 5.0) return 0.0;
  int x = int(p.x);
  int y = int(p.y);
  int bitIdx = (4 - y) * 5 + (4 - x);

  int mask = 0;
  if (level <= 0)      mask = 0;
  else if (level == 1) mask = 132;
  else if (level == 2) mask = 135172;
  else if (level == 3) mask = 14336;
  else if (level == 4) mask = 460224;
  else if (level == 5) mask = 145668;
  else if (level == 6) mask = 11303060;
  else if (level == 7) mask = 11512810;
  else if (level == 8) mask = 26552979;
  else                 mask = 15255086;

  return float((mask >> bitIdx) & 1);
}

void main() {
  float cs = float(max(6, uCellSize));
  vec2 outPx = vUv * uOutputSize;
  vec2 cellIdx = floor(outPx / cs);
  vec2 cellUv = fract(outPx / cs);
  vec2 sampleUv = clamp((cellIdx + 0.5) * cs / max(uOutputSize, vec2(1.0)), 0.0, 1.0);

  vec3 src = texture(uInputTex, sampleUv).rgb;
  float luma = dot(src, vec3(0.299, 0.587, 0.114));
  luma = clamp((luma - 0.5) * uContrast + 0.5, 0.0, 1.0);
  if (uInvertLuma == 1) luma = 1.0 - luma;

  int level = int(clamp(floor(luma * 9.99), 0.0, 9.0));
  float glyph = sampleGlyph(level, cellUv);

  vec3 fg, bg;
  if (uColorMode == 0) {
    bg = mix(vec3(0.04, 0.045, 0.055), src * 0.28, uBgOpacity);
    fg = clamp(src * 1.28 + 0.06, 0.0, 1.0);
  } else if (uColorMode == 1) {
    bg = mix(vec3(0.015, 0.035, 0.02), vec3(0.02, 0.12, 0.04) * luma, uBgOpacity);
    fg = mix(vec3(0.15, 0.86, 0.35), vec3(0.75, 1.0, 0.80), luma);
  } else if (uColorMode == 2) {
    int invLevel = 9 - level;
    glyph = sampleGlyph(invLevel, cellUv);
    bg = vec3(0.94, 0.91, 0.84);
    fg = vec3(0.13, 0.12, 0.11);
  } else {
    bg = mix(vec3(0.05, 0.18, 0.38), vec3(0.08, 0.28, 0.52) * luma, uBgOpacity);
    fg = vec3(0.84, 0.94, 1.0);
  }

  vec3 col = mix(bg, fg, glyph);
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
