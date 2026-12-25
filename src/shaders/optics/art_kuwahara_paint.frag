#version 300 es
precision highp float;

// Classic 4-Quadrant / 8-Sector Kuwahara Painterly Filter (Kuwahara 1976 / Papari 2007).
// Edge-preserving brushstroke abstraction ideal for Makoto Shinkai anime backgrounds & oil painting.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform int uRadius;       // 2..6 brush kernel radius
uniform float uSaturation; // 0.8..1.6 painterly color vibrancy
uniform float uCanvasTex;  // 0..0.5 subtle woven oil canvas texture
uniform float uBlend;      // 0..1 mix with original

void main() {
  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  int rad = clamp(uRadius, 2, 6);

  vec3 mean[4];
  vec3 sqSum[4];
  float cnt[4];
  for (int k = 0; k < 4; k++) {
    mean[k] = vec3(0.0);
    sqSum[k] = vec3(0.0);
    cnt[k] = 0.0;
  }

  for (int dy = -6; dy <= 6; dy++) {
    if (dy < -rad || dy > rad) continue;
    for (int dx = -6; dx <= 6; dx++) {
      if (dx < -rad || dx > rad) continue;
      vec3 c = texture(uInputTex, clamp(vUv + vec2(float(dx), float(dy)) * texel, 0.0, 1.0)).rgb;
      if (dx <= 0 && dy <= 0) { mean[0] += c; sqSum[0] += c * c; cnt[0] += 1.0; }
      if (dx >= 0 && dy <= 0) { mean[1] += c; sqSum[1] += c * c; cnt[1] += 1.0; }
      if (dx <= 0 && dy >= 0) { mean[2] += c; sqSum[2] += c * c; cnt[2] += 1.0; }
      if (dx >= 0 && dy >= 0) { mean[3] += c; sqSum[3] += c * c; cnt[3] += 1.0; }
    }
  }

  float minVar = 1e9;
  vec3 bestCol = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    vec3 m = mean[k] / max(1.0, cnt[k]);
    vec3 v = abs(sqSum[k] / max(1.0, cnt[k]) - m * m);
    float sigma2 = v.r + v.g + v.b;
    if (sigma2 < minVar) {
      minVar = sigma2;
      bestCol = m;
    }
  }

  // Painterly saturation lift
  float lum = dot(bestCol, vec3(0.299, 0.587, 0.114));
  bestCol = clamp(mix(vec3(lum), bestCol, uSaturation), 0.0, 1.0);

  // Subtle woven linen canvas relief
  if (uCanvasTex > 0.01) {
    vec2 px = vUv * uOutputSize;
    float weave = (sin(px.x * 1.4) * sin(px.y * 1.4) + 0.5 * sin((px.x + px.y) * 0.7)) * 0.045 * uCanvasTex;
    bestCol += weave;
  }

  vec3 src = texture(uInputTex, vUv).rgb;
  fragColor = vec4(clamp(mix(src, bestCol, uBlend), 0.0, 1.0), 1.0);
}
