#version 300 es
precision highp float;

/*
  19th-Century Wet Plate Collodion / Tintype / Ambrotype Emulsion
  Reference: stoatworks-labs/wetplate (MIT) spectral & physical collodion principles
  - UV/blue-sensitive orthochromatic silver halide response (reds darken, blue skies lift)
  - Organic hand-poured collodion corner voids, drainage flow bands & edge oxidation
  - Authentic tintype/ambrotype metallic tone curves (zero generic yellow wash)
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;

uniform int uPlateType;      // 0=Tintype (cool iron-silver), 1=Ambrotype (deep bronze-black), 2=Aged Silver
uniform float uOrthoStrength;// 0.0..1.0 blue-sensitive spectral weighting
uniform float uContrast;     // 0.7..1.8 silver emulsion contrast
uniform float uPourEdge;     // 0.0..1.0 hand-poured collodion corner voids & oxidation border
uniform float uFlowMarks;    // 0.0..1.0 subtle vertical coating streaks & chemical specks
uniform float uGrain;        // 0.0..0.6 silver halide micro-grain

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; ++i) {
    v += a * valueNoise(p);
    p = p * 2.03 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec4 src = texture(uInputTex, vUv);
  vec3 c = clamp(src.rgb, 0.0, 1.0);

  // Neutral panchromatic luminance vs authentic 1850s UV/blue-sensitive collodion response
  float panchro = dot(c, vec3(0.299, 0.587, 0.114));
  float ortho = clamp(c.b * 0.72 + c.g * 0.24 + c.r * 0.04, 0.0, 1.0);
  // Extra red darkening on warm skin / lips / red cloth
  float redSuppress = max(0.0, c.r - max(c.g, c.b)) * 0.32 * uOrthoStrength;
  float exposure = clamp(mix(panchro, ortho, uOrthoStrength) - redSuppress, 0.0, 1.0);

  // Collodion characteristic curve: deep metallic shadows + luminous milky highlights
  float tone = pow(exposure, 0.86);
  tone = clamp((tone - 0.48) * uContrast + 0.50, 0.0, 1.0);
  tone = smoothstep(0.03, 0.97, tone);

  // Hand-poured collodion coating flow streaks (vertical pour trails + chemical mottling)
  if (uFlowMarks > 0.001) {
    float streak = (fbm(vec2(vUv.x * 16.0, vUv.y * 2.8)) - 0.5) * 0.22;
    float mottle = (fbm(vUv * 9.0 + vec2(3.4, 8.2)) - 0.5) * 0.14;
    // Tiny dark pinholes / silver bromide comet specks
    vec2 cell = floor(vUv * 190.0);
    float rnd = hash21(cell);
    float speck = (rnd > 0.9965) ? -0.35 : ((rnd < 0.0022) ? 0.22 : 0.0);
    tone = clamp(tone + (streak + mottle + speck) * uFlowMarks, 0.0, 1.0);
  }

  // Hand-poured plate edges & bare-metal corner drainage voids
  float plateBorder = 1.0;
  if (uPourEdge > 0.001) {
    vec2 q = vUv * 2.0 - 1.0;
    float edgeDist = max(abs(q.x), abs(q.y));
    float cornerDist = pow(abs(q.x), 3.2) + pow(abs(q.y), 3.2);
    float warp = (fbm(vUv * 7.5 + vec2(11.0, 5.0)) - 0.5) * 0.26;
    float vig = 1.0 - smoothstep(0.58, 1.25, length(q) * 0.85 + warp * 0.4) * 0.45 * uPourEdge;
    float bareEdge = 1.0 - smoothstep(0.88, 1.04, edgeDist + warp * 0.35) * 0.88 * uPourEdge;
    float cornerVoid = 1.0 - smoothstep(0.92, 1.32, cornerDist + warp * 0.5) * 0.78 * uPourEdge;
    plateBorder = vig * min(bareEdge, cornerVoid);
    tone *= plateBorder;
  }

  // Silver halide micro-grain
  if (uGrain > 0.001) {
    float g = (hash21(floor(vUv * uInputSize * 0.75) + vec2(5.7, 13.3)) - 0.5) * 0.24 * uGrain;
    tone = clamp(tone + g * (0.45 + 0.55 * (1.0 - abs(tone - 0.5) * 2.0)), 0.0, 1.0);
  }

  vec3 darkMetal;
  vec3 midSilver;
  vec3 highSilver;
  if (uPlateType == 0) {
    // Tintype: japanned dark iron plate + cool pewter-silver highlights
    darkMetal  = vec3(0.055, 0.060, 0.068);
    midSilver  = vec3(0.420, 0.435, 0.430);
    highSilver = vec3(0.840, 0.855, 0.835);
  } else if (uPlateType == 1) {
    // Ambrotype: blackened glass backing + deep warm bronze-silver sheen
    darkMetal  = vec3(0.065, 0.052, 0.044);
    midSilver  = vec3(0.450, 0.405, 0.355);
    highSilver = vec3(0.880, 0.845, 0.785);
  } else {
    // Aged oxidized silver plate: cool charcoal shadows + oxidized warm pewter highlights
    darkMetal  = vec3(0.075, 0.072, 0.068);
    midSilver  = vec3(0.465, 0.450, 0.420);
    highSilver = vec3(0.910, 0.885, 0.830);
  }

  vec3 col = (tone < 0.5)
    ? mix(darkMetal, midSilver, tone * 2.0)
    : mix(midSilver, highSilver, (tone - 0.5) * 2.0);

  // Subtle darkened oxidation rim near bare plate edges
  col = mix(darkMetal * 0.75, col, clamp(plateBorder + 0.15, 0.0, 1.0));
  fragColor = vec4(clamp(col, 0.0, 1.0), src.a);
}
