#version 300 es
precision highp float;

// FLIR Thermal Infrared Imaging Camera (Ironbow / White-Hot / Arctic / Predator Rainbow).
// Deterministic bolometer heat mapping, micro-bolometer sensor noise, thermal bloom, and optional reticle.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

uniform int uPalette;       // 0=Ironbow, 1=White-Hot, 2=Rainbow HC, 3=Black-Hot
uniform float uSensitivity; // 0.6..2.0 thermal contrast gain
uniform float uThermalGlow; // 0..0.8 infrared bloom
uniform float uNoise;       // 0..0.4 bolometer fixed-pattern noise
uniform int uReticle;       // 0 or 1 center spot-meter crosshair
uniform int uAnimated;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 ironbow(float t) {
  vec3 c0 = vec3(0.02, 0.01, 0.08);
  vec3 c1 = vec3(0.24, 0.03, 0.42);
  vec3 c2 = vec3(0.68, 0.08, 0.44);
  vec3 c3 = vec3(0.95, 0.38, 0.06);
  vec3 c4 = vec3(0.99, 0.86, 0.20);
  vec3 c5 = vec3(1.00, 0.99, 0.96);
  if (t < 0.2) return mix(c0, c1, t / 0.2);
  if (t < 0.4) return mix(c1, c2, (t - 0.2) / 0.2);
  if (t < 0.65) return mix(c2, c3, (t - 0.4) / 0.25);
  if (t < 0.88) return mix(c3, c4, (t - 0.65) / 0.23);
  return mix(c4, c5, (t - 0.88) / 0.12);
}

vec3 rainbowHC(float t) {
  vec3 c0 = vec3(0.03, 0.04, 0.28);
  vec3 c1 = vec3(0.02, 0.58, 0.85);
  vec3 c2 = vec3(0.18, 0.88, 0.28);
  vec3 c3 = vec3(0.98, 0.88, 0.08);
  vec3 c4 = vec3(0.96, 0.14, 0.08);
  vec3 c5 = vec3(1.00, 0.96, 0.98);
  if (t < 0.22) return mix(c0, c1, t / 0.22);
  if (t < 0.45) return mix(c1, c2, (t - 0.22) / 0.23);
  if (t < 0.70) return mix(c2, c3, (t - 0.45) / 0.25);
  if (t < 0.90) return mix(c3, c4, (t - 0.70) / 0.20);
  return mix(c4, c5, (t - 0.90) / 0.10);
}

float heatOf(vec3 rgb) {
  // Weight warm red/skin tones + luminance as stronger thermal emitters
  return clamp(rgb.r * 0.46 + rgb.g * 0.40 + rgb.b * 0.14, 0.0, 1.0);
}

void main() {
  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  float h = heatOf(texture(uInputTex, vUv).rgb);
  float hBlur = (
    heatOf(texture(uInputTex, clamp(vUv + vec2(texel.x * 2.0, 0.0), 0.0, 1.0)).rgb) +
    heatOf(texture(uInputTex, clamp(vUv - vec2(texel.x * 2.0, 0.0), 0.0, 1.0)).rgb) +
    heatOf(texture(uInputTex, clamp(vUv + vec2(0.0, texel.y * 2.0), 0.0, 1.0)).rgb) +
    heatOf(texture(uInputTex, clamp(vUv - vec2(0.0, texel.y * 2.0), 0.0, 1.0)).rgb)
  ) * 0.25;

  float heat = mix(h, hBlur, uThermalGlow * 0.42);
  heat = clamp((heat - 0.48) * uSensitivity + 0.50, 0.0, 1.0);

  float tSeed = uAnimated == 1 ? floor(uTime * 24.0) * 7.13 : 0.0;
  float n = (hash21(floor(vUv * uOutputSize * 0.5) + tSeed) - 0.5) * 0.18 * uNoise;
  // Faint horizontal bolometer row bias
  float rowBias = (hash21(vec2(floor(vUv.y * 180.0), tSeed * 0.1)) - 0.5) * 0.04 * uNoise;
  heat = clamp(heat + n + rowBias, 0.0, 1.0);

  vec3 col;
  if (uPalette == 0) col = ironbow(heat);
  else if (uPalette == 1) col = vec3(heat);
  else if (uPalette == 2) col = rainbowHC(heat);
  else col = vec3(1.0 - heat);

  // Subtle scanlines
  col *= 0.95 + 0.05 * sin(vUv.y * 320.0 * 3.14159);

  // Optional FLIR center spot-meter crosshair
  if (uReticle == 1) {
    vec2 px = (vUv - 0.5) * uOutputSize;
    float ax = abs(px.x);
    float ay = abs(px.y);
    float crossH = step(ay, 1.0) * step(6.0, ax) * step(ax, 20.0);
    float crossV = step(ax, 1.0) * step(6.0, ay) * step(ay, 20.0);
    float dotC = step(length(px), 1.8);
    float hud = clamp(crossH + crossV + dotC, 0.0, 1.0);
    col = mix(col, vec3(0.98, 1.0, 0.96), hud * 0.85);
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
