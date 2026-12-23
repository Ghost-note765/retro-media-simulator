#version 300 es
precision highp float;

// 2002 35mm Film Scan & Optical Anti-Halation Shader (Kodak Vision / Point-and-Shoot Scan).
// Strictly NO global yellow wash (Red Line #2): models real physical red-orange backing reflection
// scatter (Halation) strictly around high-luminance highlights, gentle S-curve + film-base shadow toe,
// and organic multi-scale silver-halide emulsion grain.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

uniform float uHalationStrength; // 0..1.5 red-orange highlight edge halation intensity
uniform float uHalationThreshold;// 0.45..0.95 specular luminance threshold triggering halation
uniform float uHalationRadius;   // 2..20 px physical scatter radius through film base
uniform float uShadowToe;        // 0..0.35 authentic film scanner shadow base density lift (neutral/cool)
uniform float uFilmContrast;     // 0.85..1.35 gentle photochemical S-curve contrast
uniform float uSilverGrain;      // 0..0.45 multi-scale organic silver halide grain
uniform int uAnimated;           // 0/1 animated cinema film grain

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 extractSpecular(vec3 c, float thresh) {
  float peak = max(c.r, max(c.g, c.b));
  float luma = dot(c, vec3(0.299, 0.587, 0.114));
  float energy = max(peak * 0.72 + luma * 0.28, luma);
  float mask = smoothstep(thresh, min(1.0, thresh + 0.22), energy);
  return c * mask;
}

void main() {
  vec4 src = texture(uInputTex, vUv);
  vec3 base = src.rgb;
  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));

  // 1. Physical Film Halation: bright light penetrates emulsion, bounces off film base & re-exposes red-sensitive bottom layer
  vec3 halationAccum = vec3(0.0);
  if (uHalationStrength > 0.001) {
    float rPx = max(1.5, uHalationRadius);
    // 2 concentric 8-direction rings for smooth isotropic red scatter (distinct from directional Tokako beams)
    const vec2 dirs[8] = vec2[8](
      vec2( 1.0,  0.0), vec2(-1.0,  0.0), vec2( 0.0,  1.0), vec2( 0.0, -1.0),
      vec2( 0.7071,  0.7071), vec2(-0.7071,  0.7071),
      vec2( 0.7071, -0.7071), vec2(-0.7071, -0.7071)
    );

    vec3 innerRing = vec3(0.0);
    vec3 outerRing = vec3(0.0);
    for (int i = 0; i < 8; ++i) {
      vec2 uvIn = clamp(vUv + dirs[i] * texel * (rPx * 0.45), 0.0, 1.0);
      vec2 uvOut = clamp(vUv + dirs[i] * texel * rPx, 0.0, 1.0);
      innerRing += extractSpecular(texture(uInputTex, uvIn).rgb, uHalationThreshold);
      outerRing += extractSpecular(texture(uInputTex, uvOut).rgb, uHalationThreshold);
    }
    innerRing *= 0.125;
    outerRing *= 0.125;

    // Inner ring carries warm orange-red core; outer ring is deeper crimson-red backing scatter
    float inEnergy = dot(innerRing, vec3(0.45, 0.40, 0.15));
    float outEnergy = dot(outerRing, vec3(0.55, 0.35, 0.10));
    halationAccum =
      vec3(1.00, 0.34, 0.07) * inEnergy * 0.65 +
      vec3(0.95, 0.14, 0.03) * outEnergy * 0.55;
  }

  // Screen-style optical blend so halation blooms naturally onto dark borders next to bright lights without blowing pure white
  vec3 color = base + (vec3(1.0) - base) * clamp(halationAccum * uHalationStrength * 0.92, 0.0, 0.85);

  // 2. Photochemical S-curve + neutral-cool film scanner shadow toe (no forced yellow tint!)
  vec3 scurve = color * color * (3.0 - 2.0 * color);
  float cAmt = clamp((uFilmContrast - 0.85) * 0.65, 0.0, 0.45);
  color = mix(color, scurve, cAmt);
  color = clamp((color - 0.5) * uFilmContrast + 0.5, 0.0, 1.0);

  if (uShadowToe > 0.001) {
    // Slight neutral-cool matte shadow floor typical of Noritsu/Frontier 2000s film scans
    vec3 toeColor = vec3(0.038, 0.044, 0.048) * (uShadowToe * 2.4);
    color = color * (1.0 - toeColor) + toeColor;
  }

  // 3. Organic two-scale silver-halide emulsion grain (strongest in midtones, softer in pure blacks/whites)
  if (uSilverGrain > 0.001) {
    float tSeed = (uAnimated == 1) ? floor(uTime * 24.0) * 19.13 : 11.7;
    vec2 px = vUv * uOutputSize;
    float fine = hash12(floor(px) + vec2(tSeed, tSeed * 0.61)) - 0.5;
    float clump = hash12(floor(px * 0.52) + vec2(tSeed * 1.41, tSeed * 0.29)) - 0.5;
    float grain = fine * 0.58 + clump * 0.42;

    float luma = dot(color, vec3(0.299, 0.587, 0.114));
    // Real silver halide grain peaks in midtones and tapers off in deep shadows & blown highlights
    float midWeight = 4.0 * luma * (1.0 - luma);
    float env = mix(0.35, 1.0, clamp(midWeight, 0.0, 1.0));
    color += vec3(grain * uSilverGrain * 0.34 * env);
  }

  fragColor = vec4(clamp(color, 0.0, 1.0), src.a);
}
