#version 300 es
precision highp float;

// Realistic lossy JPEG / early MPEG-1/2/4 / 3GP / RMVB block codec simulator (GPU real-time):
// - True Rec.601 YCbCr conversion & 4:4:4 / 4:2:0 / 4:1:1 chroma subsampling
// - True separable 4x4 (low+mid 8x8) 2D DCT forward transform -> MPEG/JPEG progressive frequency
//   quantization matrix with dead-zone -> exact inverse 2D DCT reconstruction (natural Gibbs ringing!)
// - Localized edge-gradient mosquito noise (only near real high-contrast edges, zero artificial plaid!)
// - Subtle multi-generation YCbCr rounding drift (passes >= 3)
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;

uniform float uQuality;       // 5..95 (lower = heavier quantization)
uniform int uChromaMode;      // 0 = 4:4:4, 1 = 4:2:0, 2 = 4:1:1
uniform float uBlockStrength; // 0..1.5
uniform float uMosquitoNoise; // 0..1.5
uniform int uPasses;          // 1..6 simulated re-encode generations

const float PI = 3.14159265359;

vec3 rgbToYcbcr(vec3 rgb) {
  float y  =  0.2990 * rgb.r + 0.5870 * rgb.g + 0.1140 * rgb.b;
  float cb = -0.1687 * rgb.r - 0.3313 * rgb.g + 0.5000 * rgb.b + 0.5;
  float cr =  0.5000 * rgb.r - 0.4187 * rgb.g - 0.0813 * rgb.b + 0.5;
  return vec3(y, cb, cr);
}

vec3 ycbcrToRgb(vec3 ycc) {
  float y  = ycc.x;
  float cb = ycc.y - 0.5;
  float cr = ycc.z - 0.5;
  return vec3(
    y + 1.4020 * cr,
    y - 0.3441 * cb - 0.7141 * cr,
    y + 1.7720 * cb
  );
}

vec3 sampleYcc(vec2 pxCoord) {
  vec2 uv = clamp((pxCoord + 0.5) / uInputSize, vec2(0.0), vec2(1.0));
  return rgbToYcbcr(texture(uInputTex, uv).rgb);
}

// MPEG/H.263 dead-zone scalar quantizer: preserves DC smoothly while zeroing weak high-freq AC
float quantDeadZone(float v, float stepSize, float deadZone) {
  if (stepSize <= 0.0001) return v;
  float av = abs(v);
  float s = sign(v);
  float q = floor(max(0.0, av - stepSize * deadZone) / stepSize + 0.5);
  return s * q * stepSize;
}

// 4-point orthonormal 1D DCT-II: maps 4 samples -> (k=0 DC, k=1, k=2, k=3)
vec4 dct4(vec4 x) {
  const float c0 = 0.5;
  const float c1 = 0.65328148; // sqrt(0.5) * cos(pi/8)
  const float c3 = 0.27059805; // sqrt(0.5) * cos(3pi/8)
  const float c2 = 0.5;        // sqrt(0.5) * cos(2pi/8)

  float k0 = c0 * (x.x + x.y + x.z + x.w);
  float k1 = c1 * (x.x - x.w) + c3 * (x.y - x.z);
  float k2 = c2 * (x.x - x.y - x.z + x.w);
  float k3 = c3 * (x.x - x.w) - c1 * (x.y - x.z);
  return vec4(k0, k1, k2, k3);
}

// Evaluate 1D inverse 4-point DCT basis at continuous position p in [0, 3]
vec4 idct4Basis(float p) {
  float a = PI * (p + 0.5) / 4.0;
  return vec4(
    0.5,
    0.70710678 * cos(a),
    0.70710678 * cos(2.0 * a),
    0.70710678 * cos(3.0 * a)
  );
}

void main() {
  vec2 px = floor(vUv * uInputSize);
  vec2 blockOrigin = floor(px / 8.0) * 8.0;
  vec2 local = px - blockOrigin; // 0..7

  // Smooth codec bitrate curve: quality 5..95 -> natural non-cartoon severity
  float qNorm = clamp((98.0 - uQuality) / 93.0, 1e-5, 1.0);
  float genBoost = 1.0 + float(max(0, uPasses - 1)) * 0.16;
  float severity = clamp(pow(qNorm, 1.75) * genBoost, 0.0, 1.65);
  float bStr = clamp(uBlockStrength, 0.0, 1.5);

  vec3 centerYcc = sampleYcc(px);

  // 1. Chroma subsampling (4:2:0 / 4:1:1) with smooth bilinear-like cell averaging (no hard neon squares)
  vec2 chromaCbCr = centerYcc.yz;
  if (uChromaMode == 1) {
    // 4:2:0 2x2 chroma cell (3x3/4x4 only under extreme re-saves)
    float cell = severity > 1.15 ? 4.0 : 2.0;
    vec2 cOrig = floor(px / cell) * cell;
    vec2 cAvg = (
      sampleYcc(cOrig + vec2(0.0, 0.0)).yz +
      sampleYcc(cOrig + vec2(cell - 1.0, 0.0)).yz +
      sampleYcc(cOrig + vec2(0.0, cell - 1.0)).yz +
      sampleYcc(cOrig + vec2(cell - 1.0, cell - 1.0)).yz
    ) * 0.25;
    chromaCbCr = mix(centerYcc.yz, cAvg, clamp(0.45 + severity * 0.55, 0.0, 1.0));
  } else if (uChromaMode == 2) {
    // 4:1:1 horizontal 4-pixel DV/MPEG chroma span
    vec2 cOrig = vec2(floor(px.x / 4.0) * 4.0, px.y);
    vec2 cAvg = (
      sampleYcc(cOrig + vec2(0.0, 0.0)).yz +
      sampleYcc(cOrig + vec2(1.0, 0.0)).yz +
      sampleYcc(cOrig + vec2(2.0, 0.0)).yz +
      sampleYcc(cOrig + vec2(3.0, 0.0)).yz
    ) * 0.25;
    chromaCbCr = mix(centerYcc.yz, cAvg, 0.85);
  }

  // 2. Sample 4x4 strided grid over the 8x8 macroblock (2x2 average per tap -> anti-aliased real 8x8 low/mid spectrum)
  vec4 row0, row1, row2, row3;
  vec2 blockCbCr = vec2(0.0);

  for (int by = 0; by < 4; ++by) {
    vec4 r = vec4(0.0);
    for (int bx = 0; bx < 4; ++bx) {
      vec2 base = blockOrigin + vec2(float(bx) * 2.0, float(by) * 2.0);
      // Sample centered between the 2x2 sub-block using bilinear tap on uInputTex (still 16 taps total!)
      vec2 subUv = clamp((base + vec2(1.0, 1.0)) / uInputSize, vec2(0.0), vec2(1.0));
      vec3 ycc = rgbToYcbcr(texture(uInputTex, subUv).rgb);
      if (bx == 0) r.x = ycc.x;
      else if (bx == 1) r.y = ycc.x;
      else if (bx == 2) r.z = ycc.x;
      else r.w = ycc.x;
      blockCbCr += ycc.yz;
    }
    if (by == 0) row0 = r;
    else if (by == 1) row1 = r;
    else if (by == 2) row2 = r;
    else row3 = r;
  }
  blockCbCr /= 16.0;

  // Separable 2D DCT: transform rows, then transform columns
  vec4 h0 = dct4(row0);
  vec4 h1 = dct4(row1);
  vec4 h2 = dct4(row2);
  vec4 h3 = dct4(row3);

  vec4 col0 = dct4(vec4(h0.x, h1.x, h2.x, h3.x)); // u = 0 (DC + vertical freqs)
  vec4 col1 = dct4(vec4(h0.y, h1.y, h2.y, h3.y)); // u = 1
  vec4 col2 = dct4(vec4(h0.z, h1.z, h2.z, h3.z)); // u = 2
  vec4 col3 = dct4(vec4(h0.w, h1.w, h2.w, h3.w)); // u = 3

  // Progressive JPEG/MPEG quantization matrix: DC stays fine, higher frequencies quantize progressively harder
  float qBase = (0.008 + severity * 0.075) * bStr;
  float dz = 0.28 + severity * 0.14;

  // u = 0 column: keep DC (0,0) much finer than AC so smooth gradients never turn into harsh 7-step stripes
  vec4 qCol0 = vec4(
    quantDeadZone(col0.x, qBase * 0.42, 0.0),
    quantDeadZone(col0.y, qBase * 1.15, dz * 0.7),
    quantDeadZone(col0.z, qBase * 2.05, dz),
    quantDeadZone(col0.w, qBase * 3.10, dz * 1.15)
  );
  vec4 qCol1 = vec4(
    quantDeadZone(col1.x, qBase * 1.15, dz * 0.7),
    quantDeadZone(col1.y, qBase * 1.65, dz * 0.9),
    quantDeadZone(col1.z, qBase * 2.55, dz * 1.05),
    quantDeadZone(col1.w, qBase * 3.70, dz * 1.2)
  );
  vec4 qCol2 = vec4(
    quantDeadZone(col2.x, qBase * 2.05, dz),
    quantDeadZone(col2.y, qBase * 2.55, dz * 1.05),
    quantDeadZone(col2.z, qBase * 3.45, dz * 1.15),
    quantDeadZone(col2.w, qBase * 4.55, dz * 1.3)
  );
  vec4 qCol3 = vec4(
    quantDeadZone(col3.x, qBase * 3.10, dz * 1.15),
    quantDeadZone(col3.y, qBase * 3.70, dz * 1.2),
    quantDeadZone(col3.z, qBase * 4.55, dz * 1.3),
    quantDeadZone(col3.w, qBase * 5.80, dz * 1.4)
  );

  // Exact inverse 2D DCT evaluated at this pixel's position inside the 8x8 macroblock
  vec2 subPos = (local + 0.5) * 0.5 - 0.5; // maps 0..7 -> -0.25..3.25 cleanly centered on the 4x4 grid
  vec4 bx = idct4Basis(clamp(subPos.x, 0.0, 3.0));
  vec4 by = idct4Basis(clamp(subPos.y, 0.0, 3.0));

  float unquantY =
    bx.x * dot(col0, by) +
    bx.y * dot(col1, by) +
    bx.z * dot(col2, by) +
    bx.w * dot(col3, by);

  float quantY =
    bx.x * dot(qCol0, by) +
    bx.y * dot(qCol1, by) +
    bx.z * dot(qCol2, by) +
    bx.w * dot(qCol3, by);

  // Preserve crisp ultra-fine micro-detail progressively as quality rises (zero fake Gaussian blur!)
  float fineResidual = centerYcc.x - unquantY;
  float fineKeep = clamp(1.0 - severity * 0.62 * bStr, 0.12, 1.0);
  float fineQuant = quantDeadZone(fineResidual * fineKeep, qBase * 1.85, dz);

  // Smooth blend controlled by severity & blockStrength so low/mid quality looks genuinely organic
  float codecMix = clamp((0.18 + severity * 0.78) * bStr, 0.0, 1.0);
  float finalY = mix(centerYcc.x, quantY + fineQuant, codecMix);

  // 3. Localized directional Gibbs / mosquito ringing ONLY near actual high-contrast edges
  if (uMosquitoNoise > 0.001 && severity > 0.05) {
    float yL = sampleYcc(px - vec2(1.0, 0.0)).x;
    float yR = sampleYcc(px + vec2(1.0, 0.0)).x;
    float yU = sampleYcc(px - vec2(0.0, 1.0)).x;
    float yD = sampleYcc(px + vec2(0.0, 1.0)).x;
    float yL2 = sampleYcc(px - vec2(2.0, 0.0)).x;
    float yR2 = sampleYcc(px + vec2(2.0, 0.0)).x;
    float yU2 = sampleYcc(px - vec2(0.0, 2.0)).x;
    float yD2 = sampleYcc(px + vec2(0.0, 2.0)).x;

    // 2nd-derivative overshoot (true Gibbs ringing halo right beside sharp edges, quiet in flat regions)
    float lap1 = (yL + yR + yU + yD) * 0.25 - centerYcc.x;
    float lap2 = (yL2 + yR2 + yU2 + yD2) * 0.25 - centerYcc.x;
    float edgeMag = max(abs(yR - yL), abs(yD - yU)) + 0.5 * max(abs(yR2 - yL2), abs(yD2 - yU2));
    float edgeMask = smoothstep(0.10, 0.45, edgeMag);

    float gibbs = (lap2 - lap1 * 1.15) * edgeMask * severity * 0.55 * uMosquitoNoise;
    finalY += clamp(gibbs, -0.09, 0.09);
    chromaCbCr += vec2(gibbs * 0.22, -gibbs * 0.18);
  }

  // 4. Organic chroma quantization (gentle muddy color blocks & slight desaturation on heavy MPEG/JPEG)
  float qC = (0.014 + severity * 0.085) * bStr;
  float chromaMix = clamp(severity * 0.72 * bStr, 0.0, 0.92);
  vec2 blendedC = mix(chromaCbCr, blockCbCr, chromaMix * 0.52);
  vec2 quantC = vec2(
    0.5 + quantDeadZone(blendedC.x - 0.5, qC, 0.20),
    0.5 + quantDeadZone(blendedC.y - 0.5, qC, 0.20)
  );
  vec2 finalCbCr = mix(chromaCbCr, quantC, chromaMix);

  // Subtle multi-generation green/magenta drift only on heavy re-saves (passes >= 3)
  if (uPasses >= 3) {
    float drift = float(uPasses - 2) * severity * 0.005;
    finalCbCr += vec2(-drift * 0.55, drift * 0.35);
  }

  vec3 outRgb = clamp(ycbcrToRgb(vec3(finalY, finalCbCr)), 0.0, 1.0);
  fragColor = vec4(outRgb, texture(uInputTex, vUv).a);
}
