#version 300 es
precision highp float;

// Extended Difference-of-Gaussians (XDoG, Winnemoller et al. 2012).
// Produces crisp pen-and-ink / manga linework with optional pastel watercolor wash.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform int uSketchStyle; // 0=Ink on Warm Paper, 1=Watercolor & Ink Wash, 2=Manga Screentone B&W
uniform float uEdgeGain;  // 0.5..3.0 contour crispness
uniform float uThreshold; // 0.2..0.85 ink density threshold
uniform float uWashMix;   // 0..1 pastel color wash strength (in wash mode)
uniform float uPaperTone; // 0..1 warm sketchbook cream paper

float lumaAt(vec2 uv) {
  vec3 c = texture(uInputTex, clamp(uv, 0.0, 1.0)).rgb;
  return dot(c, vec3(0.299, 0.587, 0.114));
}

float gaussBlur(vec2 uv, float spread) {
  vec2 t = (1.0 / max(uInputSize, vec2(1.0))) * spread;
  float sum = lumaAt(uv) * 0.25;
  sum += (lumaAt(uv + vec2(t.x, 0.0)) + lumaAt(uv - vec2(t.x, 0.0)) +
          lumaAt(uv + vec2(0.0, t.y)) + lumaAt(uv - vec2(0.0, t.y))) * 0.125;
  sum += (lumaAt(uv + vec2(t.x, t.y)) + lumaAt(uv - vec2(t.x, t.y)) +
          lumaAt(uv + vec2(t.x, -t.y)) + lumaAt(uv - vec2(t.x, -t.y))) * 0.0625;
  return sum;
}

void main() {
  float g1 = gaussBlur(vUv, 0.9);
  float g2 = gaussBlur(vUv, 2.6);
  float dog = g1 - 0.975 * g2;

  // XDoG soft ramp thresholding
  float response = g1 + uEdgeGain * 8.0 * dog;
  float ink = response >= uThreshold ? 1.0 : 1.0 + tanh(14.0 * (response - uThreshold));
  ink = clamp(ink, 0.0, 1.0);

  vec3 paper = mix(vec3(0.98, 0.98, 0.97), vec3(0.95, 0.91, 0.82), uPaperTone);
  vec3 penCol = vec3(0.11, 0.105, 0.12);

  if (uSketchStyle == 0) {
    vec3 col = mix(penCol, paper, ink);
    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    return;
  }

  if (uSketchStyle == 1) {
    vec3 src = texture(uInputTex, vUv).rgb;
    // Soften & lighten source for watercolor wash under ink lines
    vec3 wash = mix(paper, pow(max(src, vec3(0.0)), vec3(0.85)) * 1.05, 0.35 + 0.55 * uWashMix);
    vec3 col = mix(penCol, wash, ink);
    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    return;
  }

  // Manga B&W Screentone shading in midtones
  vec2 px = vUv * uOutputSize;
  float tone = 0.5 + 0.5 * sin((px.x + px.y) * 1.15) * sin((px.x - px.y) * 1.15);
  float shade = g1 < 0.25 ? 0.0 : (g1 < 0.56 ? step(0.42, tone) : 1.0);
  float manga = min(ink, mix(0.25, 1.0, shade));
  fragColor = vec4(mix(penCol, paper, manga), 1.0);
}
