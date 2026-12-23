#version 300 es
precision highp float;

// NewPixie Home Color TV CRT (1993) — inspired by Mattias Gustavsson's newpixie-crt (Public Domain / MIT).
// Distinct from sharp arcade CRT-Lottes: softer consumer RF/composite living-room color TV glass curvature,
// gentle rounded shadow-mask vignette, soft phosphor bloom/halation, subtle rolling scanline texture,
// and optional faint RF interference.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

uniform float uCurvature;     // 0..1 spherical tube warp
uniform float uScanlineSoft;  // 0..1 gentle living-room TV scanlines
uniform float uBloomHalo;     // 0..1.2 warm phosphor halation / persistence glow
uniform float uVignette;      // 0..1 rounded TV bezel & corner darkening
uniform float uRfSoftness;    // 0..1 consumer RF horizontal chroma softness (NOT Gaussian blur)
uniform float uRfNoise;       // 0..0.35 subtle analog tuner grain & hum
uniform int uAnimated;        // 0/1 toggle animated tuner hum

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 curveUv(vec2 uv, float amount) {
  vec2 c = uv * 2.0 - 1.0;
  float k = amount * 0.22;
  vec2 offset = abs(c.yx) / vec2(4.2, 3.6);
  c = c + c * offset * offset * (k * 5.2);
  return c * 0.5 + 0.5;
}

vec3 sampleRf(vec2 uv, vec2 texel, float soft) {
  vec3 center = texture(uInputTex, uv).rgb;
  if (soft <= 0.001) return center;
  // Horizontal-only consumer TV beam & RF bandwidth roll-off (preserves vertical scanline structure)
  vec3 l1 = texture(uInputTex, clamp(uv - vec2(texel.x * 1.1, 0.0), 0.0, 1.0)).rgb;
  vec3 r1 = texture(uInputTex, clamp(uv + vec2(texel.x * 1.1, 0.0), 0.0, 1.0)).rgb;
  // Slight red/blue gun convergence misalignment near screen edges
  vec2 edge = (uv - 0.5) * 2.0;
  float misConv = length(edge) * soft * 1.25;
  float rCh = texture(uInputTex, clamp(uv + vec2(texel.x * misConv, 0.0), 0.0, 1.0)).r;
  float bCh = texture(uInputTex, clamp(uv - vec2(texel.x * misConv, 0.0), 0.0, 1.0)).b;
  vec3 conv = vec3(rCh, center.g, bCh);
  vec3 horiz = conv * 0.56 + (l1 + r1) * 0.22;
  return mix(center, horiz, clamp(soft, 0.0, 1.0));
}

void main() {
  vec2 uv = curveUv(vUv, uCurvature);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    fragColor = vec4(0.015, 0.016, 0.018, 1.0);
    return;
  }

  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  vec3 base = sampleRf(uv, texel, uRfSoftness);

  // Phosphor bloom / glass halation (9-tap sparse directional halo, bright-weighted)
  vec3 halo = vec3(0.0);
  if (uBloomHalo > 0.001) {
    vec2 stepUv = texel * vec2(2.4, 2.0);
    halo += texture(uInputTex, clamp(uv + vec2( stepUv.x, 0.0), 0.0, 1.0)).rgb * 0.16;
    halo += texture(uInputTex, clamp(uv + vec2(-stepUv.x, 0.0), 0.0, 1.0)).rgb * 0.16;
    halo += texture(uInputTex, clamp(uv + vec2(0.0,  stepUv.y), 0.0, 1.0)).rgb * 0.16;
    halo += texture(uInputTex, clamp(uv + vec2(0.0, -stepUv.y), 0.0, 1.0)).rgb * 0.16;
    halo += texture(uInputTex, clamp(uv + vec2( stepUv.x,  stepUv.y) * 1.35, 0.0, 1.0)).rgb * 0.09;
    halo += texture(uInputTex, clamp(uv + vec2(-stepUv.x,  stepUv.y) * 1.35, 0.0, 1.0)).rgb * 0.09;
    halo += texture(uInputTex, clamp(uv + vec2( stepUv.x, -stepUv.y) * 1.35, 0.0, 1.0)).rgb * 0.09;
    halo += texture(uInputTex, clamp(uv + vec2(-stepUv.x, -stepUv.y) * 1.35, 0.0, 1.0)).rgb * 0.09;
    // Only bright phosphors bloom across the curved shadow-mask glass
    vec3 brightHalo = max(halo - vec3(0.28), vec3(0.0)) * 1.35;
    base += brightHalo * (uBloomHalo * 0.42);
  }

  // Gentle home-TV sinusoidal scanlines (softer than sharp PVM/arcade Lottes)
  float lineCount = max(120.0, min(uInputSize.y, 280.0));
  float scanWave = 0.5 + 0.5 * cos(uv.y * lineCount * 6.2831853);
  float luma = dot(clamp(base, 0.0, 1.0), vec3(0.299, 0.587, 0.114));
  // Bright scanlines widen naturally on consumer CRT phosphors
  float scanDepth = uScanlineSoft * mix(0.36, 0.12, luma);
  base *= (1.0 - scanDepth * (1.0 - scanWave));

  // Subtle shadow-mask dot grille (non-intrusive at home viewing distance)
  vec2 outPx = vUv * uOutputSize;
  float maskPhase = mod(outPx.x + floor(outPx.y * 0.5) * 1.5, 3.0);
  vec3 maskCol = vec3(
    maskPhase < 1.0 ? 1.04 : 0.94,
    (maskPhase >= 1.0 && maskPhase < 2.0) ? 1.04 : 0.94,
    maskPhase >= 2.0 ? 1.04 : 0.94
  );
  base *= mix(vec3(1.0), maskCol, uScanlineSoft * 0.55);

  // Faint analog RF snow + rolling 60Hz hum bar
  if (uRfNoise > 0.001) {
    float tSeed = (uAnimated == 1) ? floor(uTime * 24.0) * 13.7 : 0.0;
    float n = hash12(floor(outPx * 0.5) + vec2(tSeed, tSeed * 0.7)) - 0.5;
    float hum = sin(uv.y * 9.0 + (uAnimated == 1 ? uTime * 2.2 : 0.4)) * 0.5 + 0.5;
    base += vec3(n * uRfNoise * 0.22);
    base *= 1.0 - uRfNoise * 0.06 * hum;
  }

  // Soft curved glass bezel edge falloff + subtle dark glass sheen
  vec2 edgeDist = min(uv, 1.0 - uv);
  float bezel = smoothstep(0.0, 0.032, edgeDist.x) * smoothstep(0.0, 0.032, edgeDist.y);
  vec2 centered = (uv - 0.5) * 2.0;
  float vig = 1.0 - dot(centered, centered) * (0.24 * uVignette);
  base *= clamp(vig, 0.35, 1.0) * mix(1.0, bezel, clamp(uVignette * 1.2 + uCurvature * 0.5, 0.0, 1.0));

  // Slight consumer CRT S-curve punch without yellow tint
  base = mix(base, smoothstep(0.0, 1.0, base), 0.12);

  fragColor = vec4(clamp(base, 0.0, 1.0), 1.0);
}
