#version 300 es
precision highp float;

// Gen-3 Image Intensifier Night Vision Goggles (NVG).
// P43 phosphor green or Gen-3 white phosphor, tube amplification noise, highlight halation,
// and single/dual circular eyepiece optical mask.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

uniform int uTubePhosphor; // 0=P43 Green, 1=White Phosphor
uniform int uMaskStyle;    // 0=Dual Binocular, 1=Single Monocular, 2=Full Frame
uniform float uGain;       // 0.8..2.2 tube light amplification
uniform float uNoise;      // 0..0.8 scintillation snow
uniform float uHalo;       // 0..1 highlight bloom
uniform int uAnimated;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  float aspect = uOutputSize.x / max(1.0, uOutputSize.y);
  vec2 p = (vUv - 0.5) * 2.0;
  p.x *= aspect;

  float tubeMask = 1.0;
  if (uMaskStyle == 0) {
    // Dual binocular overlapping circles
    float dL = length(p - vec2(-0.42 * aspect, 0.0)) / 0.88;
    float dR = length(p - vec2( 0.42 * aspect, 0.0)) / 0.88;
    float dMin = min(dL, dR);
    tubeMask = 1.0 - smoothstep(0.88, 1.02, dMin);
  } else if (uMaskStyle == 1) {
    float d = length(p) / 0.96;
    tubeMask = 1.0 - smoothstep(0.86, 1.00, d);
  }

  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  vec3 src = texture(uInputTex, vUv).rgb;
  float luma = dot(src, vec3(0.25, 0.65, 0.10));

  // Highlight bloom inside intensifier tube
  vec3 b = (
    texture(uInputTex, clamp(vUv + vec2(texel.x * 2.5, 0.0), 0.0, 1.0)).rgb +
    texture(uInputTex, clamp(vUv - vec2(texel.x * 2.5, 0.0), 0.0, 1.0)).rgb +
    texture(uInputTex, clamp(vUv + vec2(0.0, texel.y * 2.5), 0.0, 1.0)).rgb +
    texture(uInputTex, clamp(vUv - vec2(0.0, texel.y * 2.5), 0.0, 1.0)).rgb
  ) * 0.25;
  float haloLuma = smoothstep(0.45, 1.0, dot(b, vec3(0.25, 0.65, 0.10))) * uHalo * 0.65;

  float tSeed = uAnimated == 1 ? floor(uTime * 30.0) * 19.31 : 2.7;
  float snow = (hash21(floor(vUv * uOutputSize * 0.75) + tSeed) - 0.5) * 0.34 * uNoise;
  float amp = clamp(pow(max(luma, 0.0), 0.72) * uGain + haloLuma + snow, 0.0, 1.35);

  vec3 darkBase, midCol, hotCol;
  if (uTubePhosphor == 0) {
    darkBase = vec3(0.01, 0.05, 0.015);
    midCol   = vec3(0.16, 0.94, 0.30);
    hotCol   = vec3(0.86, 1.00, 0.88);
  } else {
    darkBase = vec3(0.015, 0.03, 0.05);
    midCol   = vec3(0.62, 0.84, 0.98);
    hotCol   = vec3(0.97, 0.99, 1.00);
  }

  vec3 col = mix(darkBase, midCol, clamp(amp, 0.0, 1.0));
  col = mix(col, hotCol, smoothstep(0.75, 1.32, amp));

  // Fine micro-channel plate honeycomb/scan shimmer
  col *= 0.94 + 0.06 * sin(vUv.y * 420.0 * 3.14159);
  col *= tubeMask;

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
