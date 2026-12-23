#version 300 es
precision highp float;

// Color bit-depth quantization & ordered dithering (Bayer 4x4 / 8x8 / Web 216 / 16-color VGA).
// Strictly crisp per-pixel operation; pairs with gl.NEAREST sampling.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uOutputSize;

// 0 = RGB Bit Depth (1..8 bit/ch), 1 = 216 Web Safe (6x6x6), 2 = 16-color VGA
uniform int uColorMode;
uniform int uBitDepth;         // 1..8 (5 = 15-bit GBA/SNES, 3 = 9-bit MD)
// 0 = none, 1 = bayer4x4, 2 = bayer8x8
uniform int uDitherMode;
uniform float uDitherStrength; // 0..1.5

float bayer4(ivec2 p) {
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

float bayer8(ivec2 p) {
  ivec2 pLow = p & 3;
  ivec2 pHigh = (p >> 2) & 1;
  float low = (bayer4(pLow) + 0.5) * 16.0;
  // Recursive 2x2 quad index for 8x8 Bayer matrix
  int q = (pHigh.y == 0) ? (pHigh.x == 0 ? 0 : 2) : (pHigh.x == 0 ? 3 : 1);
  float val = low * 4.0 + float(q);
  return (val + 0.5) / 64.0 - 0.5;
}

vec3 nearestVga16(vec3 c) {
  const vec3 pal[16] = vec3[16](
    vec3(0.000, 0.000, 0.000),
    vec3(0.502, 0.000, 0.000),
    vec3(0.000, 0.502, 0.000),
    vec3(0.502, 0.502, 0.000),
    vec3(0.000, 0.000, 0.502),
    vec3(0.502, 0.000, 0.502),
    vec3(0.000, 0.502, 0.502),
    vec3(0.753, 0.753, 0.753),
    vec3(0.502, 0.502, 0.502),
    vec3(1.000, 0.000, 0.000),
    vec3(0.000, 1.000, 0.000),
    vec3(1.000, 1.000, 0.000),
    vec3(0.000, 0.000, 1.000),
    vec3(1.000, 0.000, 1.000),
    vec3(0.000, 1.000, 1.000),
    vec3(1.000, 1.000, 1.000)
  );
  vec3 best = pal[0];
  float bestD = 999.0;
  for (int i = 0; i < 16; ++i) {
    vec3 d = c - pal[i];
    // Perceptual RGB distance
    float dist = dot(d * d, vec3(0.299, 0.587, 0.114));
    if (dist < bestD) {
      bestD = dist;
      best = pal[i];
    }
  }
  return best;
}

void main() {
  vec4 src = texture(uInputTex, vUv);
  vec3 c = src.rgb;

  ivec2 px = ivec2(floor(vUv * uOutputSize));
  float threshold = 0.0;
  if (uDitherMode == 1) {
    threshold = bayer4(px);
  } else if (uDitherMode == 2) {
    threshold = bayer8(px);
  }

  vec3 outC;
  if (uColorMode == 1) {
    // 216 web-safe 6x6x6 cube (levels = 5 intervals)
    float steps = 5.0;
    vec3 dithered = clamp(c + vec3(threshold * uDitherStrength / steps), 0.0, 1.0);
    outC = floor(dithered * steps + 0.5) / steps;
  } else if (uColorMode == 2) {
    // 16-color VGA palette
    vec3 dithered = clamp(c + vec3(threshold * uDitherStrength * 0.28), 0.0, 1.0);
    outC = nearestVga16(dithered);
  } else {
    float bits = clamp(float(uBitDepth), 1.0, 8.0);
    float levels = pow(2.0, bits) - 1.0;
    vec3 dithered = clamp(c + vec3(threshold * uDitherStrength / levels), 0.0, 1.0);
    outC = floor(dithered * levels + 0.5) / levels;
  }

  fragColor = vec4(clamp(outC, 0.0, 1.0), src.a);
}
