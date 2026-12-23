#version 300 es
precision highp float;

// VHS Magnetic Tape Recorder (1994) Deterministic Analog Signal Model.
// Distinct from clean NTSC broadcast: ultra-narrow ~0.4MHz VHS color-under chroma bandwidth (heavy horizontal
// chroma lag/smear), VCR luminance sharpening overshoot ringing, horizontal tape-transport sync jitter,
// bottom head-switching noise band, and magnetic tape oxide dropouts/snow.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

uniform float uChromaSmear;    // 0..1.5 narrowband VHS color-under horizontal smear & rightward lag
uniform float uTrackingJitter; // 0..1.5 per-scanline horizontal sync instability
uniform float uHeadSwitch;     // 0..1.0 authentic VHS bottom head-switching tear & noise band
uniform float uDropouts;       // 0..1.0 magnetic oxide dropouts (white/dark horizontal streaks)
uniform float uSharpRing;      // 0..1.2 VCR detail enhancer black/white halo overshoot
uniform float uTapeWear;       // 0..1.0 analog tape snow & luma compression
uniform int uAnimated;         // 0/1 animated tape playback

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 rgbToYiq(vec3 c) {
  return vec3(
    dot(c, vec3(0.299,  0.587,  0.114)),
    dot(c, vec3(0.596, -0.274, -0.322)),
    dot(c, vec3(0.211, -0.523,  0.312))
  );
}

vec3 yiqToRgb(vec3 yiq) {
  return vec3(
    yiq.x + 0.956 * yiq.y + 0.621 * yiq.z,
    yiq.x - 0.272 * yiq.y - 0.647 * yiq.z,
    yiq.x - 1.106 * yiq.y + 1.703 * yiq.z
  );
}

void main() {
  float tTick = (uAnimated == 1) ? floor(uTime * 29.97) : 7.0;
  float vLines = max(180.0, min(uInputSize.y, 260.0));
  float scanIdx = floor(vUv.y * vLines);
  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));

  // 1. Horizontal tape-transport sync jitter (micro line wobble + occasional tracking hiccup)
  float lineNoise = (hash12(vec2(scanIdx, tTick)) - 0.5) * 2.0;
  float slowWave = sin(vUv.y * 19.0 + tTick * 0.37) * 0.45;
  float jitterPx = (lineNoise * 0.65 + slowWave * 0.35) * uTrackingJitter * 2.4;

  // 2. Authentic VHS bottom head-switching band (bottom ~4.5% of frame where video drum heads swap)
  float hsBand = 0.0;
  float hsTearPx = 0.0;
  if (uHeadSwitch > 0.001) {
    float bandStart = 1.0 - (0.025 + uHeadSwitch * 0.038);
    if (vUv.y > bandStart) {
      float localY = (vUv.y - bandStart) / max(0.001, 1.0 - bandStart);
      hsBand = smoothstep(0.0, 0.25, localY);
      float tearSign = sin(localY * 14.0 + tTick * 1.9);
      hsTearPx = (tearSign * 14.0 + (hash12(vec2(scanIdx, tTick + 3.1)) - 0.5) * 22.0) * hsBand * uHeadSwitch;
    }
  }

  vec2 uv = vUv;
  uv.x = clamp(uv.x + (jitterPx + hsTearPx) * texel.x, 0.0, 1.0);

  // 3. Luminance (~2.4 MHz VHS luma horizontal bandwidth + VCR edge ringing overshoot)
  vec3 c0 = texture(uInputTex, uv).rgb;
  vec3 yiqC = rgbToYiq(c0);

  float yL = rgbToYiq(texture(uInputTex, clamp(uv - vec2(texel.x * 1.35, 0.0), 0.0, 1.0)).rgb).x;
  float yR = rgbToYiq(texture(uInputTex, clamp(uv + vec2(texel.x * 1.35, 0.0), 0.0, 1.0)).rgb).x;
  float yL2 = rgbToYiq(texture(uInputTex, clamp(uv - vec2(texel.x * 2.7, 0.0), 0.0, 1.0)).rgb).x;
  float yR2 = rgbToYiq(texture(uInputTex, clamp(uv + vec2(texel.x * 2.7, 0.0), 0.0, 1.0)).rgb).x;

  // VCR sharpness filter rings horizontally around high-contrast vertical edges
  float yBase = yiqC.x * 0.62 + (yL + yR) * 0.19;
  float yRing = (yiqC.x - 0.5 * (yL2 + yR2)) * uSharpRing * 0.42;
  float finalY = clamp(yBase + yRing, 0.0, 1.0);

  // 4. Ultra-narrow VHS color-under chroma (~0.4 MHz) shifted slightly right (chroma delay)
  float smearSpan = max(1.0, 2.5 + uChromaSmear * 6.5);
  float chromaDelay = (1.2 + uChromaSmear * 2.2) * texel.x;
  vec2 iqAccum = vec2(0.0);
  float wSum = 0.0;
  for (int i = -4; i <= 4; ++i) {
    float fi = float(i);
    float w = exp(-0.16 * fi * fi);
    vec2 sUv = clamp(vec2(uv.x - chromaDelay + fi * smearSpan * 0.28 * texel.x, uv.y), 0.0, 1.0);
    vec3 sYiq = rgbToYiq(texture(uInputTex, sUv).rgb);
    iqAccum += sYiq.yz * w;
    wSum += w;
  }
  vec2 finalIQ = iqAccum / max(wSum, 0.001);
  // Subtle VHS chroma saturation roll-off on heavily worn tapes
  finalIQ *= (1.0 - uTapeWear * 0.14);

  vec3 rgb = yiqToRgb(vec3(finalY, finalIQ));

  // 5. Magnetic oxide dropouts (thin horizontal bright/dark streaks on scattered scanlines)
  if (uDropouts > 0.001) {
    float rowProb = hash12(vec2(scanIdx * 1.37, tTick * 3.17));
    float threshold = 1.0 - uDropouts * 0.055;
    if (rowProb > threshold) {
      float segStart = hash12(vec2(scanIdx, tTick + 19.3));
      float segLen = 0.04 + 0.18 * hash11(scanIdx + tTick * 2.7);
      float inSeg = smoothstep(segStart, segStart + 0.006, vUv.x) *
                    (1.0 - smoothstep(segStart + segLen - 0.01, segStart + segLen, vUv.x));
      float dropNoise = hash12(vec2(floor(vUv.x * 160.0), scanIdx + tTick));
      vec3 dropCol = mix(vec3(0.08), vec3(0.95), step(0.32, dropNoise));
      rgb = mix(rgb, dropCol, inSeg * (0.55 + 0.4 * uDropouts));
    }
  }

  // 6. Analog tape wear snow & head-switching snow bursts
  float snow = hash12(vec2(floor(vUv.x * uOutputSize.x * 0.5), scanIdx + tTick * 7.3)) - 0.5;
  rgb += vec3(snow * uTapeWear * 0.18);
  if (hsBand > 0.01) {
    float hsStatic = hash12(vec2(floor(vUv.x * 220.0), scanIdx * 3.0 + tTick));
    rgb = mix(rgb, vec3(hsStatic), hsBand * uHeadSwitch * 0.42);
  }

  // Slightly lifted VHS black pedestal (7.5 IRE feel without yellow tint)
  rgb = mix(rgb, rgb * 0.94 + vec3(0.03), uTapeWear * 0.45);

  fragColor = vec4(clamp(rgb, 0.0, 1.0), 1.0);
}
