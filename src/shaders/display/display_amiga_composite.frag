#version 300 es
precision highp float;

// Analog Composite Dither-Melting CRT (Amiga 1084S / Mega Drive Composite Chain).
// Inspired by zoran123456/lola-retro (MIT License): horizontal luma/chroma bandwidth separation
// melts 1-pixel checkerboard dithering into smooth analog gradients and adds subtle rainbow shimmer.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

uniform float uDitherMelt;     // 0..1 horizontal chroma lowpass blending
uniform float uRainbowShimmer; // 0..1 composite high-frequency color artifacting
uniform float uScanlineBloom;  // 0..1 warm European 1084S scanline bloom
uniform float uSaturation;     // 0.7..1.5
uniform int uAnimated;

vec3 rgb2yiq(vec3 c) {
  return vec3(
    dot(c, vec3(0.299, 0.587, 0.114)),
    dot(c, vec3(0.596, -0.274, -0.322)),
    dot(c, vec3(0.211, -0.523, 0.312))
  );
}

vec3 yiq2rgb(vec3 yiq) {
  return vec3(
    yiq.x + 0.956 * yiq.y + 0.621 * yiq.z,
    yiq.x - 0.272 * yiq.y - 0.647 * yiq.z,
    yiq.x - 1.106 * yiq.y + 1.703 * yiq.z
  );
}

void main() {
  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  vec3 c0 = texture(uInputTex, vUv).rgb;
  vec3 cL1 = texture(uInputTex, clamp(vUv - vec2(texel.x, 0.0), 0.0, 1.0)).rgb;
  vec3 cR1 = texture(uInputTex, clamp(vUv + vec2(texel.x, 0.0), 0.0, 1.0)).rgb;
  vec3 cL2 = texture(uInputTex, clamp(vUv - vec2(texel.x * 2.0, 0.0), 0.0, 1.0)).rgb;
  vec3 cR2 = texture(uInputTex, clamp(vUv + vec2(texel.x * 2.0, 0.0), 0.0, 1.0)).rgb;

  vec3 yiq0 = rgb2yiq(c0);
  // Horizontal luma gentle blend + wider chroma low-pass melts dithering into smooth gradients
  float yBlur = yiq0.x * 0.50 + (rgb2yiq(cL1).x + rgb2yiq(cR1).x) * 0.25;
  vec2 iqBlur =
    yiq0.yz * 0.30 +
    (rgb2yiq(cL1).yz + rgb2yiq(cR1).yz) * 0.22 +
    (rgb2yiq(cL2).yz + rgb2yiq(cR2).yz) * 0.13;

  float yOut = mix(yiq0.x, yBlur, uDitherMelt * 0.65);
  vec2 iqOut = mix(yiq0.yz, iqBlur, uDitherMelt) * uSaturation;

  // High-frequency luma transitions bleed into composite subcarrier rainbow shimmer
  float edgeEnergy = abs(rgb2yiq(cR1).x - rgb2yiq(cL1).x);
  float phase = vUv.x * uInputSize.x * 2.35 + floor(vUv.y * uInputSize.y) * 1.57;
  if (uAnimated == 1) phase += uTime * 8.0;
  iqOut += vec2(cos(phase), sin(phase)) * edgeEnergy * uRainbowShimmer * 0.28;

  vec3 analog = clamp(yiq2rgb(vec3(yOut, iqOut)), 0.0, 1.0);
  vec3 lin = pow(max(analog, vec3(0.0)), vec3(2.2));

  // Amiga 1084S warm CRT scanlines & beam bloom
  float scanPhase = abs(fract(vUv.y * min(uInputSize.y, 288.0)) - 0.5) * 2.0;
  float beam = mix(0.60, 1.15, clamp(yOut, 0.0, 1.0));
  float scan = mix(1.0, mix(0.55, 1.12, exp(-scanPhase * scanPhase * (3.0 / (beam * beam)))), uScanlineBloom * 0.85);

  vec3 outLin = lin * scan * vec3(1.03, 1.01, 0.96);
  vec2 d = (vUv - 0.5) * 2.0;
  outLin *= clamp(1.0 - 0.16 * dot(d, d), 0.5, 1.0);

  fragColor = vec4(clamp(pow(max(outLin, vec3(0.0)), vec3(1.0 / 2.18)), 0.0, 1.0), 1.0);
}
