#version 300 es
precision highp float;

// Risograph Stencil Duplicator Spot-Ink Print Shader (1998 Indie Zine / Art Print).
// Inspired by physical RISO soy-ink stencil mechanics & MIT riso-windowseat stochastic grain principles.
// Separates image into 2-3 physical spot-ink drums (Multiply overprint), applies authentic per-drum
// mechanical misregistration (1-3px) and porous soy-ink stochastic grain on textured paper stock.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

// 0 = Black + Fluo Pink + Federal Blue (90s Tokyo Indie Zine)
// 1 = Black + Bright Red + Teal (Editorial Print)
// 2 = Federal Blue + Sunflower Yellow + Bright Red (3-Ink Riso CMY)
// 3 = Indigo + Coral Orange (Duotone Zine)
// 4 = Hunter Green + Burgundy (Japanese Artbook)
uniform int uInkSet;
uniform float uDrumShift;   // 0..3.5 px physical stencil drum misregistration
uniform float uInkGrain;    // 0..1.0 porous soy-ink stochastic stencil grain
uniform float uInkDensity;  // 0.6..1.4 spot ink saturation / stencil pressure
uniform float uPaperTexture;// 0..1.0 uncoated zine paper fiber texture
uniform int uPaperTone;     // 0 = neutral_white, 1 = warm_zine, 2 = cool_gray

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i + vec2(0.0, 0.0)), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

vec3 getPaperColor(int tone) {
  if (tone == 1) return vec3(0.955, 0.935, 0.892);
  if (tone == 2) return vec3(0.890, 0.898, 0.905);
  return vec3(0.962, 0.962, 0.956);
}

// Compute coverage weights (inkA, inkB, inkC) for a sampled RGB pixel under the chosen spot-ink palette
vec3 computeInkWeights(vec3 rgb, int inkSet) {
  float luma = dot(rgb, vec3(0.299, 0.587, 0.114));
  if (inkSet == 0) {
    // Ink A: Black (shadows), Ink B: Fluorescent Pink (warm/red/magenta), Ink C: Federal Blue (cool/blue/green)
    float k = smoothstep(0.55, 0.04, luma) * 0.88;
    float warm = clamp((rgb.r * 0.95 + rgb.b * 0.25 - rgb.g * 0.65) * 1.15 + (1.0 - luma) * 0.22, 0.0, 1.0);
    float cool = clamp((rgb.b * 0.85 + rgb.g * 0.55 - rgb.r * 0.68) * 1.15 + (1.0 - luma) * 0.20, 0.0, 1.0);
    return vec3(k, warm, cool);
  }
  if (inkSet == 1) {
    // Ink A: Black, Ink B: Bright Red, Ink C: Teal
    float k = smoothstep(0.50, 0.05, luma) * 0.86;
    float red = clamp((rgb.r - 0.5 * (rgb.g + rgb.b)) * 1.45 + (1.0 - luma) * 0.24, 0.0, 1.0);
    float teal = clamp((0.55 * rgb.g + 0.55 * rgb.b - rgb.r * 0.72) * 1.35 + (1.0 - luma) * 0.20, 0.0, 1.0);
    return vec3(k, red, teal);
  }
  if (inkSet == 2) {
    // 3-Ink Riso CMY: Federal Blue (C), Sunflower Yellow (Y), Bright Red (M)
    vec3 cmy = 1.0 - clamp(rgb, 0.0, 1.0);
    return vec3(cmy.x * 0.92, cmy.z * 0.95, cmy.y * 0.90);
  }
  if (inkSet == 3) {
    // Duotone: Deep Indigo (shadows/cool) + Coral Orange (mid/warm)
    float indigo = smoothstep(0.76, 0.05, luma) * 0.95;
    float coral = clamp((1.0 - luma) * 0.62 + (rgb.r - rgb.b) * 0.52, 0.0, 1.0) * smoothstep(0.96, 0.22, luma);
    return vec3(indigo, coral, 0.0);
  }
  // InkSet 4: Hunter Green (shadows/cool) + Burgundy (warm/mid)
  float green = clamp(smoothstep(0.72, 0.06, luma) * 0.85 + (rgb.g - rgb.r) * 0.35, 0.0, 1.0);
  float burg = clamp((rgb.r - rgb.g * 0.65) * 0.95 + smoothstep(0.65, 0.12, luma) * 0.45, 0.0, 1.0);
  return vec3(green, burg, 0.0);
}

void getInkColors(int inkSet, out vec3 cA, out vec3 cB, out vec3 cC) {
  if (inkSet == 0) {
    cA = vec3(0.11, 0.12, 0.13); // Riso Black
    cB = vec3(1.00, 0.28, 0.54); // Fluorescent Pink
    cC = vec3(0.16, 0.34, 0.72); // Federal Blue
  } else if (inkSet == 1) {
    cA = vec3(0.12, 0.12, 0.13); // Riso Black
    cB = vec3(0.92, 0.22, 0.20); // Bright Red
    cC = vec3(0.06, 0.52, 0.54); // Riso Teal
  } else if (inkSet == 2) {
    cA = vec3(0.14, 0.36, 0.75); // Federal Blue
    cB = vec3(0.99, 0.78, 0.08); // Sunflower Yellow
    cC = vec3(0.94, 0.24, 0.28); // Bright Red
  } else if (inkSet == 3) {
    cA = vec3(0.15, 0.22, 0.49); // Indigo
    cB = vec3(0.97, 0.42, 0.28); // Coral Orange
    cC = vec3(1.0);
  } else {
    cA = vec3(0.13, 0.39, 0.27); // Hunter Green
    cB = vec3(0.62, 0.16, 0.27); // Burgundy
    cC = vec3(1.0);
  }
}

void main() {
  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  vec2 outPx = vUv * uOutputSize;

  // Separate mechanical drum offsets per ink pass
  vec2 uvA = vUv;
  vec2 uvB = clamp(vUv + vec2( 1.05, -0.65) * uDrumShift * texel, 0.0, 1.0);
  vec2 uvC = clamp(vUv + vec2(-0.85,  0.90) * uDrumShift * texel, 0.0, 1.0);

  float covA = computeInkWeights(texture(uInputTex, uvA).rgb, uInkSet).x;
  float covB = computeInkWeights(texture(uInputTex, uvB).rgb, uInkSet).y;
  float covC = computeInkWeights(texture(uInputTex, uvC).rgb, uInkSet).z;

  // Porous stochastic soy-ink grain (independent seed per stencil drum so inks interleave organically)
  float nA = (hash12(floor(outPx) + vec2(1.7, 3.1)) * 0.65 + valueNoise(outPx * 0.55) * 0.35) - 0.5;
  float nB = (hash12(floor(outPx) + vec2(19.3, 7.9)) * 0.65 + valueNoise(outPx * 0.55 + vec2(11.0, 5.0)) * 0.35) - 0.5;
  float nC = (hash12(floor(outPx) + vec2(41.1, 23.7)) * 0.65 + valueNoise(outPx * 0.55 + vec2(27.0, 17.0)) * 0.35) - 0.5;

  float gAmp = uInkGrain * 0.55;
  // Grain opens tiny porous paper specks inside ink coverage (strongest in mid-coverage areas)
  covA = clamp((covA + nA * gAmp * smoothstep(0.02, 0.25, covA)) * uInkDensity, 0.0, 1.0);
  covB = clamp((covB + nB * gAmp * smoothstep(0.02, 0.25, covB)) * uInkDensity, 0.0, 1.0);
  covC = clamp((covC + nC * gAmp * smoothstep(0.02, 0.25, covC)) * uInkDensity, 0.0, 1.0);

  vec3 cA, cB, cC;
  getInkColors(uInkSet, cA, cB, cC);

  // Real physical subtractive Multiply overprint of translucent soy inks onto paper stock
  vec3 col = getPaperColor(uPaperTone);
  col *= mix(vec3(1.0), cA, covA);
  col *= mix(vec3(1.0), cB, covB);
  col *= mix(vec3(1.0), cC, covC);

  // Uncoated zine paper texture
  if (uPaperTexture > 0.001) {
    float fH = valueNoise(vec2(outPx.x * 0.18, outPx.y * 0.58));
    float fV = valueNoise(vec2(outPx.x * 0.58, outPx.y * 0.18));
    float paperGrain = ((fH + fV) * 0.5 - 0.5) * uPaperTexture * 0.12;
    col += vec3(paperGrain);
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
