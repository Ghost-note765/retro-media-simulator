#version 300 es
precision highp float;

/*
  GBA LCD Display (Dual-Mode WebGL2 GLSL ES 3.00 port):
  - mode 0 (reflective): Full physical reflective GBA LCD ported from legacy_shaders/gba_lcd_display.frag
  - mode 1 (vba_matrix): Lightweight VBA GBA color matrix ported from legacy_shaders/preview_filters.gdshader (preset 3)
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

// 0 = Reflective Physical GBA LCD (self-made), 1 = VBA Color Matrix (lightweight)
uniform int uMode;
uniform float uGamma;         // default 2.2
uniform float uGamut;         // default 0.85
uniform float uLeak;          // default 0.04
uniform float uBleed;         // default 0.25
uniform float uGap;           // default 0.14
uniform float uCornerRadius;  // default 0.16
uniform float uSubpixel;      // default 0.45
uniform float uLineDim;       // default 0.06
uniform float uShadow;        // default 0.25
uniform float uShadowOffsetX; // default 0.45
uniform float uShadowOffsetY; // default 0.55
uniform float uAmbient;       // default 1.12
uniform float uFrost;         // default 0.18
uniform float uStrength;      // default 1.0
uniform float uGridDarkness;  // used in VBA Matrix mode (0..0.5)

const float PI = 3.141592653589793;

const mat3 GBA_GAMUT = mat3(
  vec3(0.810, 0.100, 0.065),
  vec3(0.130, 0.735, 0.185),
  vec3(0.060, 0.165, 0.750)
);

const mat3 VBA_MATRIX = mat3(
  vec3(0.73, 0.085, 0.085),
  vec3(0.27, 0.675, 0.24),
  vec3(0.0,  0.24,  0.675)
);

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 srgbEncode(vec3 c) {
  c = max(c, vec3(0.0));
  vec3 safeC = max(c, vec3(1e-6));
  return mix(12.92 * c, 1.055 * pow(safeC, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

float roundedBox(vec2 q, vec2 halfSize, float r, float aa) {
  r = min(r, min(halfSize.x, halfSize.y));
  vec2 d = abs(q) - halfSize + r;
  float sd = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
  return 1.0 - smoothstep(-aa, aa, sd);
}

float roundedBoxArea(vec2 halfSize, float r) {
  r = min(r, min(halfSize.x, halfSize.y));
  return 4.0 * halfSize.x * halfSize.y - (4.0 - PI) * r * r;
}

vec3 cellTransmit(ivec2 c, vec2 lcdSize) {
  c = clamp(c, ivec2(0), ivec2(lcdSize) - 1);
  vec2 uv = (vec2(c) + 0.5) / lcdSize;
  vec3 drive = textureLod(uInputTex, clamp(uv, 0.5 / uInputSize, 1.0 - 0.5 / uInputSize), 0.0).rgb;
  vec3 t = pow(max(drive, vec3(1e-6)), vec3(uGamma));
  t = mix(t, GBA_GAMUT * t, uGamut);
  float oddRow = mod(float(c.y), 2.0);
  t *= 1.0 - uLineDim * oddRow;
  return mix(vec3(uLeak), vec3(1.0), t);
}

vec3 halo(vec2 p, float sigma, vec2 lcdSize) {
  vec2 c0 = floor(p);
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int j = -1; j <= 1; ++j) {
    for (int i = -1; i <= 1; ++i) {
      vec2 c = c0 + vec2(float(i), float(j));
      vec2 d = p - (c + 0.5);
      float w = exp(-dot(d, d) / (2.0 * sigma * sigma));
      acc += w * cellTransmit(ivec2(c), lcdSize);
      wsum += w;
    }
  }
  return acc / wsum;
}

void main() {
  vec4 orig = textureLod(uInputTex, vUv, 0.0);

  if (uMode == 1) {
    // Lightweight VBA GBA color matrix + optional crisp rounded pixel grid
    vec3 vbaLin = clamp(VBA_MATRIX * pow(max(orig.rgb, vec3(1e-6)), vec3(1.65)), vec3(1e-6), vec3(1.0));
    vec3 vba = pow(vbaLin, vec3(1.0 / 1.45));
    vec3 outC = mix(orig.rgb, vba, uGamut);
    if (uGridDarkness > 0.001) {
      vec2 cell = fract(vUv * uInputSize) - 0.5;
      float pxPerCell = max(1.0, uOutputSize.x / max(1.0, uInputSize.x));
      float aa = 0.65 / pxPerCell;
      float box = roundedBox(cell, vec2(0.5 - 0.5 * uGap), uCornerRadius, aa);
      float vis = smoothstep(1.5, 3.5, pxPerCell);
      outC *= mix(1.0, mix(1.0 - uGridDarkness, 1.0, box), vis);
    }
    fragColor = vec4(mix(orig.rgb, clamp(outC, 0.0, 1.0), uStrength), orig.a);
    return;
  }

  // Reflective physical GBA LCD (top-down UV: vUv.y = 0 at top, 1 at bottom)
  vec2 lcdSize = max(uInputSize, vec2(1.0));
  vec2 fragPx = vUv * uOutputSize;
  float pxPerCell = max(1.0, uOutputSize.x / lcdSize.x);
  // Overhead ambient light stronger near top (vUv.y = 0)
  float topWeight = 1.0 - vUv.y;
  vec3 ambientTint = vec3(1.0, 0.995, 0.985);
  vec3 illum = uAmbient * ambientTint * (0.86 + 0.28 * topWeight);

  vec2 p = vUv * lcdSize;
  ivec2 cell = ivec2(floor(p));
  vec2 f = fract(p) - 0.5;

  vec3 T = cellTransmit(cell, lcdSize);
  vec3 H = halo(p, 0.45 + 0.3 * uFrost, lcdSize);

  float aa = 0.75 / pxPerCell + 0.06 * uFrost;
  vec2 cellHalf = vec2(0.5 - 0.5 * uGap);
  float cellMask = roundedBox(f, cellHalf, uCornerRadius, aa);
  float cellArea = max(0.05, roundedBoxArea(cellHalf, uCornerRadius));

  float stripeW = (1.0 - uGap) / 3.0;
  vec2 stripeHalf = vec2(max(0.02, 0.5 * stripeW - 0.25 * uGap), cellHalf.y);
  float stripeR = uCornerRadius * 0.6;
  vec3 stripes = vec3(
    roundedBox(f - vec2(-stripeW, 0.0), stripeHalf, stripeR, aa),
    roundedBox(f, stripeHalf, stripeR, aa),
    roundedBox(f - vec2(stripeW, 0.0), stripeHalf, stripeR, aa)
  );
  float stripeArea = max(0.01, roundedBoxArea(stripeHalf, stripeR));

  vec3 mask = mix(vec3(cellMask), stripes * (cellArea / stripeArea), uSubpixel);
  float gridVis = smoothstep(1.5, 4.0, pxPerCell);
  mask = mix(vec3(cellArea), mask, gridVis);
  mask = mix(mask, vec3(cellArea), 0.35 * uFrost);
  float gapAmount = 1.0 - mix(cellArea, cellMask, gridVis);

  vec3 exitT = T * mask + uBleed * H * gapAmount;
  exitT = mix(exitT, H * cellArea, 0.25 * uFrost);

  vec2 shadowOffset = vec2(uShadowOffsetX, uShadowOffsetY);
  vec3 enterT = mix(vec3(1.0), halo(p - shadowOffset, 0.75, lcdSize), uShadow);

  vec3 col = illum * 0.92 * exitT * enterT / cellArea;

  // Recessed bezel frame shades edges, stronger at top edge (p.y near 0)
  vec2 e = min(p, lcdSize - p);
  float edge = min(min(e.x, p.y * 0.6), lcdSize.y - p.y);
  col *= 1.0 - 0.35 * exp(-edge / 2.5);

  // Matte plastic lens sheen near top-left + subtle grain
  vec2 s = (vUv - vec2(0.3, 0.15)) * vec2(1.6, 2.2);
  col += illum * uFrost * (0.03 + 0.06 * exp(-dot(s, s)));
  float grain = hash12(floor(fragPx * 0.75)) - 0.5;
  col *= 1.0 + 0.06 * uFrost * grain;

  vec3 encoded = clamp(srgbEncode(col), 0.0, 1.0);
  fragColor = vec4(mix(orig.rgb, encoded, uStrength), orig.a);
}
