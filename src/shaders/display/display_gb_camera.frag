#version 300 es
precision highp float;

// Game Boy Camera (1998, Mitsubishi M64282FP 128x112 CMOS sensor) Display & Sensor Shader.
// Models the authentic hardware edge-enhancement register, high-contrast 4-level quantization via
// the classic Game Boy Camera ordered 4x4 threshold matrix, selectable monochrome/DMG/pocket palettes,
// and crisp discrete pixel dot-matrix grid (Red Line #6).
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

// 0 = Classic Grayscale (GB Printer / Camera), 1 = DMG Olive Green, 2 = Pocket Silver, 3 = Thermal Blue
uniform int uPalette;
uniform float uExposure;     // -0.5..0.5
uniform float uContrast;     // 0.7..2.0
uniform float uEdgeBoost;    // 0..1.5 M64282FP hardware 2D edge enhancement
uniform float uDitherAmount; // 0..1.2 ordered 4-shade dither matrix strength
uniform float uGridDarkness; // 0..0.45 discrete dot grid

// Classic 4x4 Game Boy Camera ordered threshold matrix (normalized -0.5..+0.5)
float gbCamDither(ivec2 p) {
  int x = p.x & 3;
  int y = p.y & 3;
  int idx = y * 4 + x;
  const float m[16] = float[16](
     0.0,  8.0,  2.0, 10.0,
    12.0,  4.0, 14.0,  6.0,
     3.0, 11.0,  1.0,  9.0,
    15.0,  7.0, 13.0,  5.0
  );
  return (m[idx] + 0.5) / 16.0 - 0.5;
}

vec3 mapShade(int idx, int pal) {
  if (pal == 1) {
    // DMG Olive Green
    if (idx == 0) return vec3(0.059, 0.220, 0.059);
    if (idx == 1) return vec3(0.188, 0.384, 0.188);
    if (idx == 2) return vec3(0.545, 0.675, 0.059);
    return vec3(0.608, 0.737, 0.059);
  }
  if (pal == 2) {
    // Game Boy Pocket warm silver-olive
    if (idx == 0) return vec3(0.105, 0.118, 0.102);
    if (idx == 1) return vec3(0.325, 0.353, 0.314);
    if (idx == 2) return vec3(0.580, 0.616, 0.553);
    return vec3(0.773, 0.808, 0.737);
  }
  if (pal == 3) {
    // GB Printer thermal blue-ink paper
    if (idx == 0) return vec3(0.075, 0.125, 0.235);
    if (idx == 1) return vec3(0.240, 0.320, 0.460);
    if (idx == 2) return vec3(0.550, 0.625, 0.730);
    return vec3(0.895, 0.915, 0.940);
  }
  // Classic neutral 4-shade GB Camera monochrome
  if (idx == 0) return vec3(0.065, 0.068, 0.072);
  if (idx == 1) return vec3(0.335, 0.345, 0.350);
  if (idx == 2) return vec3(0.645, 0.655, 0.650);
  return vec3(0.905, 0.912, 0.900);
}

float sampleLuma(vec2 uv) {
  vec3 c = texture(uInputTex, clamp(uv, 0.0, 1.0)).rgb;
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec2 gridCoord = vUv * uInputSize;
  vec2 cellIdx = floor(gridCoord);
  vec2 cellUv = fract(gridCoord);
  vec2 invIn = 1.0 / max(uInputSize, vec2(1.0));
  vec2 sampleUv = (cellIdx + 0.5) * invIn;

  float l = sampleLuma(sampleUv);

  // Mitsubishi M64282FP hardware 2D edge enhancement filter (crisp contour pop!)
  if (uEdgeBoost > 0.001) {
    float lN = sampleLuma(sampleUv + vec2(0.0, -invIn.y));
    float lS = sampleLuma(sampleUv + vec2(0.0,  invIn.y));
    float lW = sampleLuma(sampleUv + vec2(-invIn.x, 0.0));
    float lE = sampleLuma(sampleUv + vec2( invIn.x, 0.0));
    float lap = 4.0 * l - (lN + lS + lW + lE);
    l += lap * (uEdgeBoost * 0.35);
  }

  l = clamp((l + uExposure - 0.5) * uContrast + 0.5, 0.0, 1.0);

  // Ordered 4x4 threshold dither into exact 4 shades (0, 1, 2, 3)
  float d = gbCamDither(ivec2(cellIdx)) * (uDitherAmount / 3.0);
  int shadeIdx = int(clamp(floor((l + d) * 3.0 + 0.5), 0.0, 3.0));
  vec3 col = mapShade(shadeIdx, uPalette);

  // Crisp pixel matrix grid
  vec2 pxPerCell = uOutputSize / max(uInputSize, vec2(1.0));
  if (min(pxPerCell.x, pxPerCell.y) >= 2.0 && uGridDarkness > 0.001) {
    float isGap = max(step(0.84, cellUv.x), step(0.84, cellUv.y));
    col *= (1.0 - isGap * uGridDarkness);
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
