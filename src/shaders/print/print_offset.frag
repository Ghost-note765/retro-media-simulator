#version 300 es
precision highp float;

// Physical Magazine & Editorial Print Engine (1995-2001) — ZERO coarse comic halftone dots!
// Unifies 4 authentic print aesthetics via decoupled prepress physics:
//   0 = Coated Glossy Magazine (铜版画报胶印, 1997)
//   1 = Flatbed Magazine Scan  (杂志平板扫图, 2001)
//   2 = Uncoated Pulp / Zine   (粗纸周刊 / 道林纸, 1996)
//   3 = Photogravure Artbook   (凹版写真画册, 1995)
// Core mechanisms: subtractive CMYK press ink gamut compression, midtone dot gain, physical CMYK plate
// misregistration (C/M/Y/K independent offsets), TAC matte charcoal black floor, anisotropic cellulose
// paper fiber texture + capillary ink bleed (NOT Gaussian blur), and subtle flatbed scanner micro-weave.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

// 0 = coated_gloss, 1 = flatbed_scan, 2 = uncoated_pulp, 3 = photogravure
uniform int uPaperStock;
// 0 = neutral_white (default, zero yellow wash), 1 = cool_newsprint, 2 = warm_daolin
uniform int uPaperTone;
uniform float uInkGamut;     // 0..1.0 CMYK press ink gamut compression strength
uniform float uDotGain;      // 0..1.0 physical midtone ink expansion / richness
uniform float uPlateShift;   // 0..2.5 px physical CMYK printing plate misregistration
uniform float uBlackFloor;   // 0..0.30 TAC matte charcoal black ink floor
uniform float uPaperFiber;   // 0..1.0 fine cellulose paper fiber & micro-reflectance
uniform float uInkBleed;     // 0..1.0 capillary ink spread along paper fibers
uniform float uScanSharpen;  // 0..1.2 flatbed scanner CCD edge crispness & subtle descreen micro-grain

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

// Fine anisotropic paper cellulose fiber field (cross-laid micro fibers + pulp specks)
float paperFiberField(vec2 px) {
  float fH = valueNoise(vec2(px.x * 0.16, px.y * 0.62));
  float fV = valueNoise(vec2(px.x * 0.64, px.y * 0.18));
  float micro = hash12(floor(px));
  return (fH * 0.42 + fV * 0.36 + micro * 0.22) - 0.5;
}

vec3 getPaperBase(int tone) {
  if (tone == 1) {
    // Cool matte newsprint / weekly pulp paper
    return vec3(0.875, 0.884, 0.892);
  }
  if (tone == 2) {
    // Subtle Japanese Daolin off-white book stock (gentle, never cartoon sepia)
    return vec3(0.955, 0.938, 0.908);
  }
  // Default neutral coated magazine white (Red Line #2 compliant)
  return vec3(0.962, 0.962, 0.958);
}

// Convert linear/sRGB input to physical CMYK separation with GCR black plate
vec4 rgbToCmyk(vec3 rgb) {
  vec3 cmy = 1.0 - clamp(rgb, 0.0, 1.0);
  float kRaw = min(cmy.x, min(cmy.y, cmy.z));
  // GCR: transfer 72% of neutral gray to K plate so darks stay rich without muddy CMY over-inking
  float k = pow(kRaw, 1.18) * 0.82;
  float denom = max(0.001, 1.0 - k);
  vec3 cmyOut = clamp((cmy - vec3(k)) / denom, 0.0, 1.0);
  return vec4(cmyOut, clamp(k, 0.0, 1.0));
}

// Recombine CMYK plates onto paper using realistic physical offset process inks
// Real process Cyan/Magenta/Yellow cannot reach neon RGB peaks — this is the secret of authentic magazine color!
vec3 cmykToPressRgb(vec4 cmyk, vec3 paperBase, float blackFloor) {
  // Real ISO 12647 coated/uncoated process ink subtractive reflectances
  const vec3 inkC = vec3(0.11, 0.64, 0.86); // Process Cyan
  const vec3 inkM = vec3(0.84, 0.17, 0.49); // Process Magenta
  const vec3 inkY = vec3(0.97, 0.88, 0.11); // Process Yellow
  vec3 inkK = vec3(0.09 + blackFloor * 0.42, 0.095 + blackFloor * 0.42, 0.105 + blackFloor * 0.44);

  vec3 col = paperBase;
  col *= mix(vec3(1.0), inkC, cmyk.x);
  col *= mix(vec3(1.0), inkM, cmyk.y);
  col *= mix(vec3(1.0), inkY, cmyk.z);
  col *= mix(vec3(1.0), inkK, cmyk.w);
  return col;
}

vec3 sampleWithBleed(vec2 uv, vec2 texel, vec2 fiberDisp, float bleed) {
  vec3 center = texture(uInputTex, clamp(uv + fiberDisp, 0.0, 1.0)).rgb;
  if (bleed <= 0.001) return center;
  // Capillary ink bleed spreads darker ink subtly along paper fibers (min-biased, NOT isotropic Gaussian blur)
  vec3 a = texture(uInputTex, clamp(uv + fiberDisp + vec2(texel.x * 1.15, 0.0), 0.0, 1.0)).rgb;
  vec3 b = texture(uInputTex, clamp(uv + fiberDisp - vec2(texel.x * 1.15, 0.0), 0.0, 1.0)).rgb;
  vec3 c = texture(uInputTex, clamp(uv + fiberDisp + vec2(0.0, texel.y * 1.15), 0.0, 1.0)).rgb;
  vec3 d = texture(uInputTex, clamp(uv + fiberDisp - vec2(0.0, texel.y * 1.15), 0.0, 1.0)).rgb;
  vec3 avg = (a + b + c + d) * 0.25;
  vec3 darkSpread = min(center, avg * 0.98 + 0.01);
  return mix(center, mix(avg, darkSpread, 0.62), clamp(bleed * 0.55, 0.0, 0.65));
}

void main() {
  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  vec2 outPx = vUv * uOutputSize;
  float fiber = paperFiberField(outPx);

  // Subtle fiber-aligned coordinate micro-displacement when capillary ink bleed is active
  vec2 fiberDisp = vec2(
    fiber * uInkBleed * 1.25 * texel.x,
    paperFiberField(outPx + vec2(37.1, 19.3)) * uInkBleed * 1.1 * texel.y
  );

  // 1. Subtractive CMYK Plate Misregistration (physical press cylinder micro-drift)
  vec3 baseRgb = sampleWithBleed(vUv, texel, fiberDisp, uInkBleed);
  vec4 cmykBase = rgbToCmyk(baseRgb);
  vec4 cmyk = cmykBase;

  if (uPlateShift > 0.001) {
    vec2 shiftC = vec2( 0.85, -0.35) * uPlateShift * texel;
    vec2 shiftM = vec2(-0.65,  0.75) * uPlateShift * texel;
    vec2 shiftY = vec2( 0.35,  0.85) * uPlateShift * texel;
    cmyk.x = rgbToCmyk(sampleWithBleed(vUv + shiftC, texel, fiberDisp, uInkBleed)).x;
    cmyk.y = rgbToCmyk(sampleWithBleed(vUv + shiftM, texel, fiberDisp, uInkBleed)).y;
    cmyk.z = rgbToCmyk(sampleWithBleed(vUv + shiftY, texel, fiberDisp, uInkBleed)).z;
  }

  // 2. Physical Midtone Dot Gain (Murray-Davies style parabolic ink expansion in midtones)
  float stockGainBoost = (uPaperStock == 2) ? 0.16 : ((uPaperStock == 3) ? 0.12 : 0.0);
  float dg = clamp(uDotGain * 0.52 + stockGainBoost, 0.0, 0.65);
  cmyk += dg * cmyk * (vec4(1.0) - cmyk);
  cmyk = clamp(cmyk, 0.0, 1.0);

  // 3. Recombine into physical CMYK ink space on chosen paper stock
  vec3 paperBase = getPaperBase(uPaperTone);
  vec3 pressRgb = cmykToPressRgb(cmyk, paperBase, uBlackFloor);

  // Blend original RGB -> authentic CMYK press gamut by uInkGamut
  vec3 color = mix(baseRgb * paperBase, pressRgb, clamp(uInkGamut, 0.0, 1.0));

  // 4. Stock-specific optical curves (Photogravure deep velvet shadows / Glossy magazine sheen / Uncoated matte compression)
  if (uPaperStock == 0) {
    // Coated Glossy Magazine (1997): clean crisp contrast, punchy darks, clean white highlights
    color = mix(color, smoothstep(0.015, 0.985, color), 0.18);
  } else if (uPaperStock == 2) {
    // Uncoated Pulp / Weekly Zine (1996): compressed dynamic range, chalky charcoal black floor
    float floorLift = 0.07 + uBlackFloor * 0.32;
    color = color * (0.90 - floorLift) + vec3(floorLift);
  } else if (uPaperStock == 3) {
    // Photogravure Artbook (1995): rich velvety S-curve ink thickness, refined slightly muted chroma
    float lum = dot(color, vec3(0.299, 0.587, 0.114));
    vec3 velvet = pow(max(color, vec3(0.0001)), vec3(1.12));
    color = mix(color, mix(vec3(lum), velvet, 0.88), 0.58);
  }

  // 5. Flatbed Scanner CCD sharpening + ultra-fine descreen print micro-weave (barely perceptible, NEVER big halftone dots!)
  if (uScanSharpen > 0.001) {
    vec3 nL = texture(uInputTex, clamp(vUv - vec2(texel.x, 0.0), 0.0, 1.0)).rgb;
    vec3 nR = texture(uInputTex, clamp(vUv + vec2(texel.x, 0.0), 0.0, 1.0)).rgb;
    vec3 nU = texture(uInputTex, clamp(vUv - vec2(0.0, texel.y), 0.0, 1.0)).rgb;
    vec3 nD = texture(uInputTex, clamp(vUv + vec2(0.0, texel.y), 0.0, 1.0)).rgb;
    vec3 lap = 4.0 * baseRgb - (nL + nR + nU + nD);
    color += lap * (uScanSharpen * 0.22);

    if (uPaperStock == 1) {
      // Ultra-high-frequency 45-degree flatbed descreen residual micro-texture in midtones only
      float luma = dot(color, vec3(0.299, 0.587, 0.114));
      float midMask = 4.0 * luma * (1.0 - luma);
      float diagA = sin((outPx.x + outPx.y) * 2.35);
      float diagB = sin((outPx.x - outPx.y) * 2.35);
      float microWeave = diagA * diagB * 0.022 * uScanSharpen * midMask;
      color += vec3(microWeave);
    }
  }

  // 6. Tactile Cellulose Paper Fiber & Ultra-Fine Stochastic FM Ink Grain
  if (uPaperFiber > 0.001) {
    float luma = dot(color, vec3(0.299, 0.587, 0.114));
    // Paper fibers show more naturally on bright exposed stock; stochastic FM ink grain sits in midtones
    float stockVis = mix(0.45, 1.25, luma);
    float fmGrain = (hash12(floor(outPx) + vec2(7.3, 13.9)) - 0.5) * (0.065 * uPaperFiber);
    float fiberMod = fiber * (0.095 * uPaperFiber) * stockVis;
    color += vec3(fiberMod + fmGrain * (1.0 - 0.5 * luma));
  }

  // Soft matte black ink ceiling clamp (printed ink never reflects 0.000 OLED black)
  vec3 minInk = vec3(uBlackFloor * 0.34, uBlackFloor * 0.35, uBlackFloor * 0.37);
  color = max(color, minInk);

  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
