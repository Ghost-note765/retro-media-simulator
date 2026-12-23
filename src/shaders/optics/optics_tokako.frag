#version 300 es
precision highp float;

/*
  Tokako (透過光) — 1980s–1990s Cel Animation Backlit Transmitted Light Optics
  - Thresholded highlight extraction with soft knee
  - Directional multi-tap beam convolution (horizontal + optional cross-axis light rays)
  - Contour edge bleed & additive optical halation without blurring base linework
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;

uniform float uThreshold;      // 0.35..0.95 highlight cutoff
uniform float uKnee;           // 0.05..0.5 soft threshold knee
uniform float uBeamIntensity;  // 0.0..2.0 directional transmitted beam strength
uniform float uBeamLength;     // 4.0..48.0 beam spread radius in pixels
uniform float uBeamAngle;      // -90..90 degrees (0 = horizontal classic cel slit)
uniform float uCrossRays;      // 0.0..1.0 secondary perpendicular/star ray ratio
uniform float uEdgeGlow;       // 0.0..1.2 outline luminous transmission
uniform vec3 uBeamTint;        // default neutral pure white #ffffff (Red Line #2 compliant)

vec3 extractBright(vec3 c) {
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float soft = smoothstep(uThreshold - uKnee, uThreshold + uKnee, luma);
  // Preserve vivid hue of bright light sources while lifting core luminance
  return c * soft * (0.65 + 0.55 * luma);
}

vec3 directionalBeam(vec2 uv, vec2 dirPx, float radiusPx) {
  vec2 invSize = 1.0 / max(uInputSize, vec2(1.0));
  vec3 acc = vec3(0.0);
  float wSum = 0.0;
  // 13-tap symmetric directional light-slit convolution
  for (int i = -6; i <= 6; ++i) {
    float fi = float(i) / 6.0;
    float w = exp(-abs(fi) * 2.35);
    vec2 offset = dirPx * (fi * radiusPx) * invSize;
    vec3 s = texture(uInputTex, clamp(uv + offset, vec2(0.0), vec2(1.0))).rgb;
    acc += extractBright(s) * w;
    wSum += w;
  }
  return acc / max(wSum, 0.001);
}

void main() {
  vec4 src = texture(uInputTex, vUv);
  vec3 base = src.rgb;

  float rad = radians(uBeamAngle);
  vec2 mainDir = vec2(cos(rad), sin(rad));
  vec2 crossDir = vec2(-mainDir.y, mainDir.x);

  vec3 beam = directionalBeam(vUv, mainDir, uBeamLength);
  if (uCrossRays > 0.001) {
    vec3 perp = directionalBeam(vUv, crossDir, uBeamLength * 0.65);
    beam = mix(beam, beam + perp * 0.75, uCrossRays);
  }

  // Contour transmission halo (bright areas bleeding slightly over dark ink lines)
  vec3 edgeLight = vec3(0.0);
  if (uEdgeGlow > 0.001) {
    vec2 invSize = 1.0 / max(uInputSize, vec2(1.0));
    float r = max(1.5, uBeamLength * 0.14);
    vec3 ring =
      extractBright(texture(uInputTex, clamp(vUv + vec2( r,  0.0) * invSize, 0.0, 1.0)).rgb) +
      extractBright(texture(uInputTex, clamp(vUv + vec2(-r,  0.0) * invSize, 0.0, 1.0)).rgb) +
      extractBright(texture(uInputTex, clamp(vUv + vec2(0.0,  r ) * invSize, 0.0, 1.0)).rgb) +
      extractBright(texture(uInputTex, clamp(vUv + vec2(0.0, -r ) * invSize, 0.0, 1.0)).rgb) +
      extractBright(texture(uInputTex, clamp(vUv + vec2( r,  r ) * invSize * 0.7, 0.0, 1.0)).rgb) +
      extractBright(texture(uInputTex, clamp(vUv + vec2(-r, -r ) * invSize * 0.7, 0.0, 1.0)).rgb);
    edgeLight = (ring / 6.0) * uEdgeGlow * 0.65;
  }

  vec3 opticalLight = (beam * uBeamIntensity * 0.85 + edgeLight) * uBeamTint;

  // Screen-like optical rolloff prevents ugly digital channel clipping while staying luminous
  vec3 combined = 1.0 - (1.0 - clamp(base, 0.0, 1.0)) * (1.0 - clamp(opticalLight, 0.0, 0.95));
  vec3 outRgb = mix(base + opticalLight * 0.5, combined, 0.72);
  fragColor = vec4(clamp(outRgb, 0.0, 1.0), src.a);
}
