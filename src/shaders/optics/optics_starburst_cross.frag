#version 300 es
precision highp float;

/*
  Cross-Screen Starburst Diffraction Filter (1980s-1990s Showa / HK Cinema Night Optics)
  - Deterministic bright-pass extraction with soft knee
  - Multi-axis diffraction spike convolution (4-point / 6-point / 8-point)
  - Wavelength-dependent chromatic dispersion along diffraction rays
  - Screen-blended optical rolloff preserving underlying base sharpness
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;

uniform int uSpikeCount;    // 0=4-point (2 axes), 1=6-point (3 axes), 2=8-point (4 axes)
uniform float uThreshold;   // 0.45..0.96 highlight cutoff
uniform float uIntensity;   // 0.0..2.0 diffraction spike brightness
uniform float uRayLength;   // 8.0..96.0 spike reach in pixels
uniform float uAngleDeg;    // 0..90 rotation angle in degrees
uniform float uDispersion;  // 0.0..1.0 prism spectral separation along rays
uniform float uCoreGlow;    // 0.0..1.0 tight specular core halo

vec3 sampleBright(vec2 uv) {
  vec3 c = texture(uInputTex, clamp(uv, vec2(0.0), vec2(1.0))).rgb;
  float peak = max(c.r, max(c.g, c.b));
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float energy = mix(luma, peak, 0.65);
  float w = smoothstep(uThreshold - 0.08, min(0.999, uThreshold + 0.14), energy);
  return c * (w * w);
}

vec3 sampleDispersedBright(vec2 baseUv, vec2 dirUv, float distPx) {
  float disp = uDispersion * 0.12;
  vec2 dR = dirUv * (distPx * (1.0 + disp));
  vec2 dG = dirUv * distPx;
  vec2 dB = dirUv * (distPx * (1.0 - disp));
  float r = sampleBright(baseUv + dR).r;
  float g = sampleBright(baseUv + dG).g;
  float b = sampleBright(baseUv + dB).b;
  return vec3(r, g, b);
}

void main() {
  vec4 src = texture(uInputTex, vUv);
  vec3 base = src.rgb;
  vec2 invSize = 1.0 / max(uInputSize, vec2(1.0));

  int axes = (uSpikeCount == 0) ? 2 : ((uSpikeCount == 1) ? 3 : 4);
  float stepAngle = 3.14159265 / float(axes);
  float baseRad = radians(uAngleDeg);

  vec3 spikes = vec3(0.0);
  const int TAPS = 20;
  float stepPx = max(0.85, uRayLength / float(TAPS));

  for (int a = 0; a < 4; ++a) {
    if (a >= axes) break;
    float ang = baseRad + float(a) * stepAngle;
    vec2 dirUv = vec2(cos(ang), sin(ang)) * invSize;
    float axisWeight = (axes == 4 && (a == 1 || a == 3)) ? 0.68 : 1.0;

    for (int i = 1; i <= TAPS; ++i) {
      float fi = float(i);
      float t = fi / float(TAPS);
      float falloff = exp(-t * 2.45) * axisWeight;
      float d = fi * stepPx;
      vec3 pPos = sampleDispersedBright(vUv, dirUv, d);
      vec3 pNeg = sampleDispersedBright(vUv, -dirUv, d);
      spikes += (pPos + pNeg) * falloff;
    }
  }

  spikes /= (float(axes) * 3.2);

  // Subtle specular core bloom around bright point lights
  vec3 core = vec3(0.0);
  if (uCoreGlow > 0.001) {
    float r = max(1.5, uRayLength * 0.07);
    core = (
      sampleBright(vUv + vec2( r,  0.0) * invSize) +
      sampleBright(vUv + vec2(-r,  0.0) * invSize) +
      sampleBright(vUv + vec2( 0.0,  r) * invSize) +
      sampleBright(vUv + vec2( 0.0, -r) * invSize) +
      sampleBright(vUv + vec2( r,  r) * invSize * 0.707) +
      sampleBright(vUv + vec2(-r, -r) * invSize * 0.707)
    ) / 6.0;
  }

  vec3 light = clamp((spikes * 1.55 + core * uCoreGlow * 0.50) * uIntensity, vec3(0.0), vec3(0.96));
  vec3 combined = 1.0 - (1.0 - clamp(base, 0.0, 1.0)) * (1.0 - light);
  fragColor = vec4(clamp(combined, 0.0, 1.0), src.a);
}
