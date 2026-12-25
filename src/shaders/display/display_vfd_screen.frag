#version 300 es
precision highp float;

/*
  1980s-1990s Vacuum Fluorescent Display (VFD) — Hi-Fi / VCR / Car Dash Dot-Matrix Tube
  Reference: gokayfem/glsl-studies VFD vacuum fluorescent study (MIT)
  - ZnO:Zn (~505nm) cyan-teal phosphor dot matrix with multiplexed brightness quantization
  - Optional red-amber peak-meter highlight phosphor zone (classic stereo VU/spectrum decks)
  - Fine metallic anode control grid wire mesh + smoked-glass reflection sheen
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uOutputSize;

uniform int uPhosphorMode; // 0=Hi-Fi Cyan + Peak Red/Amber, 1=Pure ZnO:Zn Cyan-Green, 2=Car Dash Ice Blue
uniform float uCellPx;     // 3.0..14.0 phosphor dot cell pitch in pixels
uniform float uSteps;      // 3.0..16.0 multiplexed luminance steps
uniform float uGlow;       // 0.0..1.0 phosphor glass bloom halo
uniform float uGridMesh;   // 0.0..1.0 metallic control-grid wire mesh visibility
uniform float uGlassSheen; // 0.0..0.6 smoked dark acrylic cover glass sheen
uniform float uContrast;   // 0.7..2.0 input luminance contrast

void main() {
  vec2 px = vUv * uOutputSize;
  float pitch = max(3.0, uCellPx);
  vec2 cell = floor(px / pitch);
  vec2 f = fract(px / pitch) - 0.5;

  vec2 suv = clamp(((cell + 0.5) * pitch) / max(uOutputSize, vec2(1.0)), vec2(0.0), vec2(1.0));
  vec4 src = texture(uInputTex, suv);
  float luma = dot(src.rgb, vec3(0.299, 0.587, 0.114));
  luma = clamp((luma - 0.45) * uContrast + 0.48, 0.0, 1.0);

  // Quantize to realistic multiplexed VFD duty-cycle levels
  float levels = max(2.0, floor(uSteps + 0.5));
  float q = floor(luma * levels + 0.5) / levels;

  // Slightly rounded rectangular phosphor anode dot
  vec2 d = abs(f) - vec2(0.30, 0.32);
  float sd = length(max(d, vec2(0.0))) + min(max(d.x, d.y), 0.0);
  float dotCore = smoothstep(0.07, -0.04, sd);
  float dotHalo = exp(-max(0.0, sd + 0.05) * 5.5);

  // Phosphor spectral tint
  vec3 basePhosphor;
  vec3 peakPhosphor;
  if (uPhosphorMode == 0) {
    basePhosphor = vec3(0.14, 0.96, 0.86); // Classic ZnO:Zn cyan-mint
    peakPhosphor = vec3(1.00, 0.30, 0.14); // Hi-Fi peak-meter red-orange phosphor
  } else if (uPhosphorMode == 1) {
    basePhosphor = vec3(0.20, 0.98, 0.62); // Pure green-cyan instrument VFD
    peakPhosphor = vec3(0.76, 1.00, 0.92);
  } else {
    basePhosphor = vec3(0.34, 0.78, 1.00); // 90s automotive ice-blue VFD
    peakPhosphor = vec3(0.95, 0.98, 1.00);
  }

  float peakMix = (uPhosphorMode == 0) ? smoothstep(0.80, 0.95, luma) : smoothstep(0.86, 1.0, luma);
  vec3 tint = mix(basePhosphor, peakPhosphor, peakMix);

  // Local neighboring phosphor glow bleed through thick vacuum tube front glass
  vec3 neighborGlow = vec3(0.0);
  if (uGlow > 0.001) {
    vec2 stepUv = pitch / max(uOutputSize, vec2(1.0));
    float lAvg = (
      dot(texture(uInputTex, clamp(suv + vec2( stepUv.x, 0.0), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114)) +
      dot(texture(uInputTex, clamp(suv - vec2( stepUv.x, 0.0), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114)) +
      dot(texture(uInputTex, clamp(suv + vec2(0.0,  stepUv.y), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114)) +
      dot(texture(uInputTex, clamp(suv - vec2(0.0,  stepUv.y), 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114))
    ) * 0.25;
    lAvg = clamp((lAvg - 0.45) * uContrast + 0.48, 0.0, 1.0);
    neighborGlow = tint * lAvg * uGlow * 0.34;
  }

  // Fine hexagonal/diamond metallic control-grid wire mesh suspended in front of phosphor dots
  float mesh = 1.0;
  if (uGridMesh > 0.001) {
    float g1 = abs(sin((px.x + px.y) * 1.15));
    float g2 = abs(sin((px.x - px.y) * 1.15));
    float wire = min(g1, g2);
    mesh = 1.0 - uGridMesh * 0.34 * (1.0 - smoothstep(0.06, 0.22, wire));
  }

  // Unlit ceramic dark substrate + smoked glass bezel reflection
  vec3 unlitDot = vec3(0.032, 0.060, 0.062) * dotCore;
  vec3 tubeBg = vec3(0.012, 0.026, 0.030);
  vec3 emit = tint * q * (dotCore * 1.18 + dotHalo * uGlow * 0.42) + neighborGlow;

  // Subtle diagonal smoked-glass sheen
  float sheen = 0.0;
  if (uGlassSheen > 0.001) {
    float diag = exp(-pow((vUv.x * 0.7 + vUv.y * 0.9 - 0.55) * 3.4, 2.0));
    sheen = diag * 0.085 * uGlassSheen;
  }

  vec3 col = (tubeBg + unlitDot + emit) * mesh + vec3(0.55, 0.80, 0.85) * sheen;
  fragColor = vec4(clamp(col, 0.0, 1.0), src.a);
}
