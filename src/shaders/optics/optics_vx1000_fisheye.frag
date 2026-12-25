#version 300 es
precision highp float;

// 1990s Skate Video Fisheye Lens (Sony DCR-VX1000 + Century MK1 0.3x Death Lens).
// Equidistant barrel fisheye projection, signature circular black hood vignette,
// strong radial chromatic aberration near edges, and subtle camcorder edge crispness.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform float uDistortion;   // 0.1..1.2 barrel strength
uniform float uZoom;         // 0.75..1.35 lens crop scale
uniform float uHoodVignette; // 0..1 circular MK1 black lens hood mask
uniform float uChromatic;    // 0..1 edge purple/green fringing
uniform float uCrispness;    // 0..0.8 camcorder edge punch

vec2 barrelMap(vec2 uv, float k, float zoom, float aspect) {
  vec2 p = (uv - 0.5) * 2.0;
  p.x *= aspect;
  float r = length(p);
  float rNorm = r / max(0.001, zoom);
  float theta = atan(rNorm * (1.0 + k * 0.65));
  float scale = r > 0.0001 ? (theta / (r * max(0.2, 1.0 + k * 0.18))) : 1.0;
  vec2 warped = p * scale;
  warped.x /= aspect;
  return warped * 0.5 + 0.5;
}

void main() {
  float aspect = uOutputSize.x / max(1.0, uOutputSize.y);
  vec2 p = (vUv - 0.5) * 2.0;
  vec2 pAspect = vec2(p.x * aspect, p.y);
  float rHood = length(pAspect) / max(1.0, aspect * 0.92);

  vec2 uvG = barrelMap(vUv, uDistortion, uZoom, aspect);
  vec2 uvR = barrelMap(vUv, uDistortion * (1.0 + 0.045 * uChromatic), uZoom, aspect);
  vec2 uvB = barrelMap(vUv, uDistortion * (1.0 - 0.045 * uChromatic), uZoom, aspect);

  if (uvG.x < 0.0 || uvG.x > 1.0 || uvG.y < 0.0 || uvG.y > 1.0) {
    fragColor = vec4(0.01, 0.01, 0.012, 1.0);
    return;
  }

  vec3 col;
  col.r = texture(uInputTex, clamp(uvR, 0.0, 1.0)).r;
  col.g = texture(uInputTex, clamp(uvG, 0.0, 1.0)).g;
  col.b = texture(uInputTex, clamp(uvB, 0.0, 1.0)).b;

  if (uCrispness > 0.01) {
    vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
    vec3 blur = (
      texture(uInputTex, clamp(uvG + vec2(texel.x, 0.0), 0.0, 1.0)).rgb +
      texture(uInputTex, clamp(uvG - vec2(texel.x, 0.0), 0.0, 1.0)).rgb +
      texture(uInputTex, clamp(uvG + vec2(0.0, texel.y), 0.0, 1.0)).rgb +
      texture(uInputTex, clamp(uvG - vec2(0.0, texel.y), 0.0, 1.0)).rgb
    ) * 0.25;
    col = clamp(col + (col - blur) * uCrispness * 0.9, 0.0, 1.0);
  }

  // Signature VX1000 Death Lens circular hood shadow at corners
  float hood = 1.0 - smoothstep(0.86 - uHoodVignette * 0.24, 1.06 - uHoodVignette * 0.14, rHood);
  col *= mix(1.0, hood, uHoodVignette);

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
