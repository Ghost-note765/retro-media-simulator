#version 300 es
precision highp float;

/*
  Game Boy DMG 4-Tone Dot-Matrix LCD
  Palette logic ported from legacy_shaders/preview_filters.gdshader (preset == 4),
  plus selectable GB Pocket / GB Light palettes and crisp dot-matrix grid.
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

// 0 = Classic DMG Green, 1 = GB Pocket Olive-Gray, 2 = GB Light Teal Backlight
uniform int uPalette;
uniform float uContrast;     // 0.6..1.8, default 1.0
uniform float uGridDarkness; // 0.0..0.5, default 0.22
uniform int uDither;         // 0 = hard 4-level threshold, 1 = Bayer 4x4 dither

float bayer4(ivec2 p) {
  int idx = (p.y & 3) * 4 + (p.x & 3);
  const float m[16] = float[16](
     0.0,  8.0,  2.0, 10.0,
    12.0,  4.0, 14.0,  6.0,
     3.0, 11.0,  1.0,  9.0,
    15.0,  7.0, 13.0,  5.0
  );
  return (m[idx] + 0.5) / 16.0 - 0.5;
}

vec3 getTone(int idx, int pal) {
  if (pal == 1) {
    // Game Boy Pocket monochrome olive-gray
    if (idx == 0) return vec3(28.0, 34.0, 26.0) / 255.0;
    if (idx == 1) return vec3(84.0, 96.0, 78.0) / 255.0;
    if (idx == 2) return vec3(156.0, 168.0, 144.0) / 255.0;
    return vec3(208.0, 218.0, 196.0) / 255.0;
  }
  if (pal == 2) {
    // Game Boy Light electroluminescent teal backlight
    if (idx == 0) return vec3(12.0, 44.0, 46.0) / 255.0;
    if (idx == 1) return vec3(32.0, 98.0, 96.0) / 255.0;
    if (idx == 2) return vec3(86.0, 174.0, 162.0) / 255.0;
    return vec3(148.0, 224.0, 210.0) / 255.0;
  }
  // Original preview_filters.gdshader DMG palette
  if (idx == 0) return vec3(15.0, 56.0, 15.0) / 255.0;
  if (idx == 1) return vec3(48.0, 98.0, 48.0) / 255.0;
  if (idx == 2) return vec3(139.0, 172.0, 15.0) / 255.0;
  return vec3(155.0, 188.0, 15.0) / 255.0;
}

void main() {
  vec2 cellCoord = floor(vUv * uInputSize);
  vec2 snappedUv = (cellCoord + 0.5) / uInputSize;
  vec4 src = texture(uInputTex, clamp(snappedUv, 0.0, 1.0));

  float luma = dot(src.rgb, vec3(0.2126, 0.7152, 0.0722));
  luma = clamp((luma - 0.5) * uContrast + 0.5, 0.0, 1.0);
  if (uDither == 1) {
    luma = clamp(luma + bayer4(ivec2(cellCoord)) * 0.25, 0.0, 1.0);
  }

  int toneIdx = (luma < 0.25) ? 0 : (luma < 0.50) ? 1 : (luma < 0.75) ? 2 : 3;
  vec3 col = getTone(toneIdx, uPalette);

  if (uGridDarkness > 0.001) {
    vec2 cell = fract(vUv * uInputSize);
    float pxPerCell = max(1.0, uOutputSize.x / max(1.0, uInputSize.x));
    float vis = smoothstep(1.5, 3.0, pxPerCell);
    float border = (cell.x < 0.12 || cell.y < 0.12) ? 1.0 : 0.0;
    col *= mix(1.0, 1.0 - uGridDarkness * border, vis);
  }

  fragColor = vec4(col, src.a);
}
