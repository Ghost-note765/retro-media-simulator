#version 300 es
precision highp float;

/*
  Early-2000s Anime Blue Optical Glow (2000–2008 Digital Cel / DVD Era)
  - Blue-cyan biased optical diffusion halo (misty highlight bloom)
  - Subtle atmospheric shadow lift & crisp base ink preservation
  - Optional fine analog/telecine film grain
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform float uTime;

uniform float uGlowStrength;  // 0.0..1.5
uniform float uBlueBias;      // 0.0..1.0 cool blue-cyan channel weighting
uniform float uThreshold;     // 0.25..0.90
uniform float uRadius;        // 2.0..24.0 pixels
uniform float uAtmosphere;    // 0.0..0.6 cool highlight/shadow airiness
uniform float uFilmGrain;     // 0.0..0.3 lightweight telecine grain
uniform int uAnimated;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 extractAnimeGlow(vec3 c) {
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float mask = smoothstep(uThreshold * 0.75, min(0.99, uThreshold + 0.22), luma);
  // Blue-cyan biased optical filter (characteristic of early 2000s anime compositing)
  vec3 coolWeight = mix(vec3(1.0), vec3(0.62, 0.94, 1.32), uBlueBias);
  return c * mask * coolWeight;
}

void main() {
  vec4 src = texture(uInputTex, vUv);
  vec3 base = src.rgb;
  vec2 invSize = 1.0 / max(uInputSize, vec2(1.0));

  // 12-tap dual-ring radial optical diffusion (retains crisp base lines underneath)
  vec3 halo = extractAnimeGlow(base) * 0.20;
  float wSum = 0.20;

  const vec2 ringDirs[8] = vec2[8](
    vec2( 1.0,  0.0), vec2(-1.0,  0.0),
    vec2( 0.0,  1.0), vec2( 0.0, -1.0),
    vec2( 0.707,  0.707), vec2(-0.707,  0.707),
    vec2( 0.707, -0.707), vec2(-0.707, -0.707)
  );

  for (int i = 0; i < 8; ++i) {
    vec2 offInner = ringDirs[i] * (uRadius * 0.45) * invSize;
    vec2 offOuter = ringDirs[i] * uRadius * invSize;
    halo += extractAnimeGlow(texture(uInputTex, clamp(vUv + offInner, 0.0, 1.0)).rgb) * 0.10;
    halo += extractAnimeGlow(texture(uInputTex, clamp(vUv + offOuter, 0.0, 1.0)).rgb) * 0.05;
    wSum += 0.15;
  }
  halo /= wSum;

  // Soft screen blend of blue-cyan optical veil
  vec3 glowAdd = clamp(halo * uGlowStrength * 1.15, 0.0, 0.92);
  vec3 col = 1.0 - (1.0 - base) * (1.0 - glowAdd);

  // Subtle cool atmospheric tone without muddy yellowing
  if (uAtmosphere > 0.001) {
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 coolVeil = mix(vec3(0.03, 0.07, 0.13), vec3(0.86, 0.96, 1.05), luma);
    col = mix(col, clamp(col * 0.92 + coolVeil * 0.14, 0.0, 1.0), uAtmosphere);
  }

  if (uFilmGrain > 0.001) {
    float tSeed = (uAnimated == 1) ? floor(uTime * 24.0) * 19.37 : 0.0;
    vec2 px = floor(vUv * uInputSize);
    float g = (hash12(px + vec2(tSeed, tSeed * 0.71)) - 0.5) * uFilmGrain * 0.24;
    col += vec3(g);
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), src.a);
}
