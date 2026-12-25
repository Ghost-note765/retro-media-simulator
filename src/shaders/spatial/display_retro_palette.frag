#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform int uSystemMode;
uniform float uDitherAmount;
uniform float uContrast;
uniform float uScanlines;

float bayer4(vec2 p) {
  int x = int(mod(p.x, 4.0));
  int y = int(mod(p.y, 4.0));
  int idx = y * 4 + x;
  int m[16] = int[16](
     0,  8,  2, 10,
    12,  4, 14,  6,
     3, 11,  1,  9,
    15,  7, 13,  5
  );
  return (float(m[idx]) + 0.5) / 16.0 - 0.5;
}

vec3 nearestCGA(vec3 c) {
  vec3 pal[4] = vec3[4](
    vec3(0.00, 0.00, 0.00),
    vec3(0.33, 1.00, 1.00),
    vec3(1.00, 0.33, 1.00),
    vec3(1.00, 1.00, 1.00)
  );
  float bestD = 1e9;
  vec3 best = pal[0];
  for (int i = 0; i < 4; i++) {
    vec3 d = c - pal[i];
    float dist = dot(d * vec3(0.3, 0.59, 0.11), d);
    if (dist < bestD) { bestD = dist; best = pal[i]; }
  }
  return best;
}

vec3 nearestC64(vec3 c) {
  vec3 pal[16] = vec3[16](
    vec3(0.000, 0.000, 0.000), vec3(1.000, 1.000, 1.000),
    vec3(0.408, 0.216, 0.169), vec3(0.439, 0.643, 0.698),
    vec3(0.435, 0.239, 0.525), vec3(0.345, 0.553, 0.263),
    vec3(0.208, 0.157, 0.475), vec3(0.722, 0.780, 0.435),
    vec3(0.435, 0.310, 0.145), vec3(0.263, 0.224, 0.000),
    vec3(0.604, 0.404, 0.349), vec3(0.267, 0.267, 0.267),
    vec3(0.424, 0.424, 0.424), vec3(0.604, 0.824, 0.518),
    vec3(0.424, 0.369, 0.710), vec3(0.584, 0.584, 0.584)
  );
  float bestD = 1e9;
  vec3 best = pal[0];
  for (int i = 0; i < 16; i++) {
    vec3 d = c - pal[i];
    float dist = dot(d, d);
    if (dist < bestD) { bestD = dist; best = pal[i]; }
  }
  return best;
}

vec3 nearestPC98(vec3 c) {
  vec3 pal[16] = vec3[16](
    vec3(0.05, 0.04, 0.08), vec3(0.16, 0.14, 0.24),
    vec3(0.30, 0.25, 0.40), vec3(0.53, 0.46, 0.58),
    vec3(0.80, 0.73, 0.78), vec3(0.96, 0.94, 0.92),
    vec3(0.55, 0.18, 0.24), vec3(0.86, 0.36, 0.34),
    vec3(0.95, 0.68, 0.56), vec3(0.78, 0.52, 0.26),
    vec3(0.95, 0.84, 0.45), vec3(0.22, 0.48, 0.34),
    vec3(0.48, 0.76, 0.46), vec3(0.16, 0.36, 0.62),
    vec3(0.36, 0.66, 0.86), vec3(0.72, 0.88, 0.95)
  );
  float bestD = 1e9;
  vec3 best = pal[0];
  for (int i = 0; i < 16; i++) {
    vec3 d = c - pal[i];
    float dist = dot(d * vec3(0.35, 0.50, 0.15), d);
    if (dist < bestD) { bestD = dist; best = pal[i]; }
  }
  return best;
}

void main() {
  vec2 px = floor(vUv * uInputSize);
  vec2 uv = (px + 0.5) / max(uInputSize, vec2(1.0));
  vec3 col = texture(uInputTex, clamp(uv, 0.0, 1.0)).rgb;
  col = clamp((col - 0.5) * uContrast + 0.5, 0.0, 1.0);

  float d = bayer4(px);
  vec3 outCol;

  if (uSystemMode == 0) {
    outCol = nearestCGA(clamp(col + d * 0.36 * uDitherAmount, 0.0, 1.0));
  } else if (uSystemMode == 1) {
    outCol = nearestC64(clamp(col + d * 0.22 * uDitherAmount, 0.0, 1.0));
  } else if (uSystemMode == 2) {
    outCol = nearestPC98(clamp(col + d * 0.18 * uDitherAmount, 0.0, 1.0));
  } else {
    float l = clamp(dot(col, vec3(0.299, 0.587, 0.114)) + d * 0.28 * uDitherAmount, 0.0, 1.0);
    float q = floor(l * 3.999) / 3.0;
    outCol = mix(vec3(0.03, 0.0, 0.0), vec3(1.0, 0.06, 0.04), q);
  }

  if (uScanlines > 0.001) {
    float sl = 1.0 - uScanlines * (0.5 + 0.5 * sin(vUv.y * uInputSize.y * 6.2831853));
    outCol *= sl;
  }

  fragColor = vec4(clamp(outCol, 0.0, 1.0), 1.0);
}
