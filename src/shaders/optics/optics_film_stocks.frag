#version 300 es
precision highp float;

// Deterministic Analog Film Stocks & Experimental Emulsions.
// 0 = Kodak Aerochrome III Infrared (foliage->crimson/magenta, skies->deep cyan-blue),
// 1 = Lomo Cross-Process E-6 in C-41 (teal shadows, acid-yellow highlights, punchy vignette),
// 2 = CineStill 800T Tungsten Cinema (cool 3200K night shadows, warm halation neon highlights).
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform int uStockMode;    // 0=Aerochrome, 1=CrossProcess, 2=CineStill800T
uniform float uIntensity;  // 0..1
uniform float uGrain;      // 0..0.8
uniform float uVignette;   // 0..0.8
uniform float uHalation;   // 0..1 highlight glow/red bleed

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 src = texture(uInputTex, vUv).rgb;
  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  vec3 col = src;

  if (uStockMode == 0) {
    // Kodak Aerochrome Infrared false-color mapping:
    // Green-dominant foliage shifts strongly into crimson/magenta; blues deepen into cobalt/cyan.
    float greenExcess = clamp(src.g - max(src.r, src.b) * 0.78, 0.0, 1.0);
    float warmBoost = smoothstep(0.02, 0.35, greenExcess);
    vec3 aero = vec3(
      clamp(src.g * 1.18 + src.r * 0.42 - src.b * 0.12, 0.0, 1.0),
      clamp(src.r * 0.62 + src.b * 0.24 - greenExcess * 0.48, 0.0, 1.0),
      clamp(src.b * 0.96 + src.g * 0.16 - src.r * 0.12, 0.0, 1.0)
    );
    // Vivid infrared crimson punch on vegetation
    vec3 crimsonFoliage = vec3(0.95, 0.10, 0.28) * (0.45 + 0.85 * src.g);
    col = mix(aero, crimsonFoliage, warmBoost * 0.75);
    col = mix(col, col * col * (3.0 - 2.0 * col), 0.25);
  } else if (uStockMode == 1) {
    // Lomo Cross-Process (E-6 slide film developed in C-41 chemistry)
    float luma = dot(src, vec3(0.299, 0.587, 0.114));
    vec3 s = vec3(
      smoothstep(0.05, 0.92, src.r),
      smoothstep(0.02, 0.96, pow(max(src.g, 0.0), 0.90)),
      smoothstep(0.08, 0.98, pow(max(src.b, 0.0), 1.18))
    );
    // Cool emerald-teal shadows + warm acid-yellow highlights
    vec3 shTint = vec3(0.00, 0.11, 0.13) * (1.0 - smoothstep(0.0, 0.55, luma));
    vec3 hiTint = vec3(0.11, 0.09, -0.08) * smoothstep(0.45, 1.0, luma);
    col = clamp(s + shTint + hiTint, 0.0, 1.0);
  } else {
    // CineStill 800T Tungsten 3200K night film + red anti-halation bloom
    float luma = dot(src, vec3(0.299, 0.587, 0.114));
    vec3 tungsten = vec3(
      pow(max(src.r, 0.0), 0.96) * 0.98,
      pow(max(src.g, 0.0), 0.98) * 1.01,
      pow(max(src.b, 0.0), 0.88) * 1.12
    );
    // Cool cyan-blue night shadows, warm golden-red highlights
    tungsten += vec3(-0.02, 0.03, 0.075) * (1.0 - smoothstep(0.0, 0.6, luma));
    tungsten += vec3(0.08, 0.02, -0.04) * smoothstep(0.55, 1.0, luma);

    // Remjet-removed red halation around bright lights
    vec3 hiBlur = vec3(0.0);
    for (int i = -2; i <= 2; i++) {
      float fi = float(i);
      vec3 sh = texture(uInputTex, clamp(vUv + vec2(texel.x * fi * 2.2, 0.0), 0.0, 1.0)).rgb;
      vec3 sv = texture(uInputTex, clamp(vUv + vec2(0.0, texel.y * fi * 2.2), 0.0, 1.0)).rgb;
      hiBlur += max(sh - 0.68, vec3(0.0)) + max(sv - 0.68, vec3(0.0));
    }
    hiBlur *= 0.10;
    float hiLum = dot(hiBlur, vec3(0.35, 0.45, 0.20));
    col = tungsten + vec3(1.0, 0.24, 0.08) * hiLum * uHalation * 1.45;
  }

  // Organic silver halide film grain
  float g = (hash21(floor(vUv * uOutputSize * 0.7)) - 0.5) * 0.13 * uGrain;
  col += vec3(g * 1.05, g, g * 0.92);

  // Lens vignette
  vec2 d = (vUv - 0.5) * 2.0;
  col *= clamp(1.0 - uVignette * 0.48 * dot(d, d), 0.30, 1.0);

  vec3 finalCol = mix(src, clamp(col, 0.0, 1.0), uIntensity);
  fragColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);
}
