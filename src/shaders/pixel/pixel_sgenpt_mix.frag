#version 300 es
precision highp float;

/*
  SGENPT-MIX — Sega Genesis / Mega Drive Pseudo-Transparency De-Dithering Mixer
  Adapted to GLSL ES 3.00 from Hyllian's sgenpt-mix.slang (MIT License)
  https://github.com/libretro/slang-shaders/blob/master/dithering/shaders/sgenpt-mix.slang
  - Detects 16-bit checkerboard (CB) and vertical-line (VL) dither patterns
  - Smoothly blends only pseudo-transparent dither zones while preserving sharp pixel edges
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;

uniform int uBlendOption;  // 0=VL+CB Balanced, 1=Checkerboard Only, 2=Vertical Lines Only, 3=Aggressive Mix
uniform float uBlendLevel; // 0.0..1.0 pseudo-transparency blend strength
uniform float uEdgeGuard;  // 0.0..1.0 strictness protecting crisp non-dither edges
uniform int uLinearGamma;  // 0 or 1 linear-light gamma-correct mixing

vec3 toLinear(vec3 c) {
  return (uLinearGamma == 1) ? pow(max(c, vec3(0.0)), vec3(2.2)) : c;
}

vec3 toSrgb(vec3 c) {
  return (uLinearGamma == 1) ? pow(max(c, vec3(0.0)), vec3(1.0 / 2.2)) : c;
}

vec3 fetch(vec2 px) {
  vec2 clamped = clamp(px, vec2(0.0), uInputSize - vec2(1.0));
  return toLinear(texture(uInputTex, (clamped + 0.5) / uInputSize).rgb);
}

vec3 min3(vec3 a, vec3 b, vec3 c) { return min(a, min(b, c)); }
vec3 max3(vec3 a, vec3 b, vec3 c) { return max(a, max(b, c)); }

void main() {
  vec2 basePx = floor(vUv * uInputSize);

  // 3x3 neighborhood around center pixel C:
  // UL  U  UR
  //  L  C   R
  // DL  D  DR
  vec3 C  = fetch(basePx);
  vec3 L  = fetch(basePx + vec2(-1.0,  0.0));
  vec3 R  = fetch(basePx + vec2( 1.0,  0.0));
  vec3 U  = fetch(basePx + vec2( 0.0, -1.0));
  vec3 D  = fetch(basePx + vec2( 0.0,  1.0));
  vec3 UL = fetch(basePx + vec2(-1.0, -1.0));
  vec3 UR = fetch(basePx + vec2( 1.0, -1.0));
  vec3 DL = fetch(basePx + vec2(-1.0,  1.0));
  vec3 DR = fetch(basePx + vec2( 1.0,  1.0));

  // Hyllian's SGENPT-MIX pattern consistency metrics:
  // Vertical line (VL) dither: L == R, and U/D align with C (UL==UR, DL==DR)
  vec3 dLR = abs(L - R);
  vec3 dUD = abs(U - D);
  vec3 dCL = abs(C - L);
  vec3 dCR = abs(C - R);
  vec3 dCU = abs(C - U);
  vec3 dCD = abs(C - D);

  // Checkerboard (CB) dither: C matches diagonals (UL, UR, DL, DR), while L==R==U==D differ from C
  vec3 cbDiagMatch = max(max(abs(C - UL), abs(C - UR)), max(abs(C - DL), abs(C - DR)));
  vec3 cbOrthoMatch = max(max(dLR, dUD), max(abs(L - U), abs(R - D)));
  vec3 cbContrast = min(min(dCL, dCR), min(dCU, dCD));

  float guard = mix(0.28, 0.06, uEdgeGuard);

  // Checkerboard confidence [0..1]
  float cbErr = dot(max(cbDiagMatch, cbOrthoMatch), vec3(0.3333));
  float cbDiff = dot(cbContrast, vec3(0.3333));
  float cbScore = smoothstep(guard * 1.4, guard * 0.25, cbErr) * smoothstep(0.015, 0.08, cbDiff);

  // Vertical-line dither confidence [0..1] (Sonic waterfall / Genesis shadow stripes)
  vec3 vlVertAlign = max(abs(C - U), abs(C - D));
  float vlErr = dot(max(dLR, vlVertAlign * 0.85), vec3(0.3333));
  float vlDiff = dot(min(dCL, dCR), vec3(0.3333));
  float vlScore = smoothstep(guard * 1.35, guard * 0.2, vlErr) * smoothstep(0.015, 0.08, vlDiff);

  vec3 cbMix = 0.5 * C + 0.125 * (L + R + U + D);
  vec3 vlMix = 0.5 * C + 0.25 * (L + R);

  // Also clamp blended result to local min/max envelope to prevent ringing
  vec3 lo = min3(L, C, R);
  vec3 hi = max3(L, C, R);
  vlMix = clamp(vlMix, lo, hi);

  vec3 outLin = C;
  if (uBlendOption == 0) {
    // Balanced CB + VL
    float w = max(cbScore, vlScore) * uBlendLevel;
    vec3 target = (cbScore >= vlScore) ? cbMix : vlMix;
    outLin = mix(C, target, w);
  } else if (uBlendOption == 1) {
    // Checkerboard only
    outLin = mix(C, cbMix, cbScore * uBlendLevel);
  } else if (uBlendOption == 2) {
    // Vertical lines only
    outLin = mix(C, vlMix, vlScore * uBlendLevel);
  } else {
    // Aggressive composite-like horizontal & checkerboard dither softening
    float w = clamp(max(cbScore, vlScore) * 1.25 + 0.25 * smoothstep(guard * 1.8, 0.0, dot(dLR, vec3(0.3333))), 0.0, 1.0) * uBlendLevel;
    vec3 target = mix(vlMix, cbMix, step(vlScore, cbScore));
    outLin = mix(C, target, w);
  }

  fragColor = vec4(clamp(toSrgb(outLin), 0.0, 1.0), 1.0);
}
