#version 300 es
precision highp float;

// PAL (Phase Alternating Line, 1995 European 50Hz Broadcast) Deterministic Signal Shader.
// Distinct from NTSC rainbow dot crawl: uses Rec.601 YUV space, PAL delay-line vertical U/V chroma averaging
// across adjacent scanlines, subtle Hanover Bars (alternating-line phase-error luminance/tint striping),
// and authentic PAL ~1.3MHz chroma horizontal bandwidth roll-off.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

uniform float uChromaLimit;  // 0..1.5 PAL horizontal U/V low-pass bandwidth reduction
uniform float uDelayBlend;   // 0..1.0 PAL 64us delay-line vertical chroma averaging
uniform float uHanoverBars;  // 0..1.0 alternating scanline phase-error Hanover bar stripes
uniform float uPhaseError;   // -0.6..0.6 subcarrier V-phase error driving Hanover bar saturation/shift
uniform float uCrossColor;   // 0..1.0 subtle high-frequency luma-to-chroma cross-color shimmer
uniform float uSignalNoise;  // 0..0.35 subtle RF snow
uniform int uAnimated;       // 0/1 toggle 50Hz alternating phase animation

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 rgbToYuv(vec3 c) {
  float y = dot(c, vec3(0.299, 0.587, 0.114));
  float u = (c.b - y) * 0.492;
  float v = (c.r - y) * 0.877;
  return vec3(y, u, v);
}

vec3 yuvToRgb(vec3 yuv) {
  float r = yuv.x + 1.140 * yuv.z;
  float g = yuv.x - 0.395 * yuv.y - 0.581 * yuv.z;
  float b = yuv.x + 2.032 * yuv.y;
  return vec3(r, g, b);
}

vec2 sampleFilteredUV(vec2 uv, vec2 texel, float span) {
  vec2 accum = vec2(0.0);
  float wSum = 0.0;
  for (int i = -3; i <= 3; ++i) {
    float fi = float(i);
    float w = exp(-0.22 * fi * fi);
    vec2 sUv = clamp(uv + vec2(fi * span * texel.x, 0.0), 0.0, 1.0);
    accum += rgbToYuv(texture(uInputTex, sUv).rgb).yz * w;
    wSum += w;
  }
  return accum / max(wSum, 0.001);
}

void main() {
  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  float lines = max(240.0, min(uInputSize.y, 576.0));
  float lineIdx = floor(vUv.y * lines);
  float fieldTick = (uAnimated == 1) ? floor(uTime * 25.0) : 0.0;

  // Alternating PAL V-axis sign (+1 on even lines, -1 on odd lines)
  float lineSign = (mod(lineIdx + fieldTick, 2.0) < 0.5) ? 1.0 : -1.0;

  // Luminance with slight broadcast PAL ~5.0MHz sharpness & subtle horizontal notch
  vec3 yuvC = rgbToYuv(texture(uInputTex, vUv).rgb);
  float yL = rgbToYuv(texture(uInputTex, clamp(vUv - vec2(texel.x, 0.0), 0.0, 1.0)).rgb).x;
  float yR = rgbToYuv(texture(uInputTex, clamp(vUv + vec2(texel.x, 0.0), 0.0, 1.0)).rgb).x;
  float lumaDetail = abs(2.0 * yuvC.x - yL - yR);
  float finalY = mix(yuvC.x, yuvC.x * 0.72 + (yL + yR) * 0.14, clamp(uChromaLimit * 0.25, 0.0, 0.45));

  // PAL narrowband U/V horizontal filter on current line and previous 64us delay line
  float span = 0.75 + uChromaLimit * 1.45;
  vec2 uvCurr = sampleFilteredUV(vUv, texel, span);
  vec2 uvPrev = sampleFilteredUV(clamp(vUv - vec2(0.0, 1.0 / lines), 0.0, 1.0), texel, span);

  // Rotate phase error differently on alternating lines; delay-line averaging converts hue error into mild desaturation
  float phi = uPhaseError * 0.78 + (uHanoverBars * 0.34);
  float cPhi = cos(phi * lineSign);
  float sPhi = sin(phi * lineSign);
  vec2 uvCurrRot = vec2(uvCurr.x * cPhi - uvCurr.y * sPhi, uvCurr.x * sPhi + uvCurr.y * cPhi);

  float cPrev = cos(-phi * lineSign);
  float sPrev = sin(-phi * lineSign);
  vec2 uvPrevRot = vec2(uvPrev.x * cPrev - uvPrev.y * sPrev, uvPrev.x * sPrev + uvPrev.y * cPrev);

  // Authentic PAL delay-line averaging blends current line with previous line chroma
  // When delayBlend < 1 (cheap "Simple PAL" receiver), alternating Hanover bars become distinctly visible!
  float effectiveDelay = clamp(uDelayBlend * (1.0 - uHanoverBars * 0.45), 0.0, 1.0);
  vec2 finalUV = mix(uvCurrRot, 0.5 * (uvCurrRot + uvPrevRot), effectiveDelay);

  // Authentic Hanover Bar subtle alternating brightness/chroma micro-modulation
  if (uHanoverBars > 0.001) {
    float chromaSat = length(uvCurr);
    float hanoverAmt = uHanoverBars * (0.045 + 0.12 * chromaSat);
    finalY *= (1.0 + lineSign * hanoverAmt * 0.55);
    finalUV.y += lineSign * hanoverAmt * 0.18 * (abs(uPhaseError) + 0.35);
  }

  // PAL 4.43MHz cross-color shimmer on fine high-frequency edges
  if (uCrossColor > 0.001) {
    float carrier = vUv.x * uInputSize.x * 1.85 + lineIdx * 1.570796 + fieldTick * 0.785;
    vec2 crossUV = vec2(cos(carrier), sin(carrier) * lineSign) * lumaDetail * uCrossColor * 0.38;
    finalUV += crossUV;
  }

  vec3 rgb = yuvToRgb(vec3(finalY, finalUV));

  // Subtle PAL 576i RF broadcast noise
  if (uSignalNoise > 0.001) {
    float n = hash12(floor(vUv * uOutputSize * 0.5) + vec2(fieldTick * 9.7, fieldTick * 3.1)) - 0.5;
    rgb += vec3(n * uSignalNoise * 0.22);
  }

  fragColor = vec4(clamp(rgb, 0.0, 1.0), 1.0);
}
