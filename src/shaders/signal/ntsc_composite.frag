#version 300 es
precision highp float;

/*
  NTSC Composite Analog Signal Simulator (GLSL ES 3.00)
  - True RGB <-> YIQ conversion (FCC / Rec.601 NTSC matrix)
  - Independent horizontal luma (Y) and chroma (I/Q) low-pass bandwidth filtering
  - Authentic color bleed, subcarrier dot-crawl phase modulation, and luma->chroma edge crosstalk
  - Zero Gaussian blur faking; 1D horizontal analog signal bandwidth model only.
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform float uTime;

uniform float uLumaBandwidth;    // 0.25..1.0 (lower = softer horizontal Y bandwidth)
uniform float uChromaBandwidth;  // 0.08..0.8 (NTSC chroma is ~1/4 of luma bandwidth)
uniform float uColorBleed;       // 0.0..1.5 horizontal chroma smear/phase lag
uniform float uEdgeInterference; // 0.0..1.5 rainbow cross-color on sharp luma edges
uniform float uDotCrawl;         // 0.0..1.0 subcarrier checkerboard crawl
uniform float uChromaPhase;      // -1.0..1.0 NTSC hue/tint drift ("Never Twice the Same Color")
uniform float uSignalNoise;      // 0.0..0.4 RF/composite snow streaks
uniform int uAnimated;           // 0 = static frame, 1 = rolling subcarrier phase

const float PI = 3.14159265359;

vec3 rgbToYiq(vec3 rgb) {
  return vec3(
    0.2990 * rgb.r + 0.5870 * rgb.g + 0.1140 * rgb.b,
    0.5957 * rgb.r - 0.2745 * rgb.g - 0.3213 * rgb.b,
    0.2115 * rgb.r - 0.5226 * rgb.g + 0.3111 * rgb.b
  );
}

vec3 yiqToRgb(vec3 yiq) {
  return vec3(
    yiq.x + 0.9563 * yiq.y + 0.6210 * yiq.z,
    yiq.x - 0.2721 * yiq.y - 0.6474 * yiq.z,
    yiq.x - 1.1070 * yiq.y + 1.7046 * yiq.z
  );
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 sampleYiq(vec2 uv) {
  return rgbToYiq(texture(uInputTex, clamp(uv, vec2(0.0), vec2(1.0))).rgb);
}

void main() {
  vec2 px = 1.0 / max(uInputSize, vec2(1.0));
  vec2 pixelCoord = vUv * uInputSize;
  float framePhase = (uAnimated == 1) ? floor(uTime * 30.0) * 1.0471975 : 0.0;

  // 1. Horizontal Luma (Y) low-pass filter (3-tap to 5-tap sinc-like horizontal response)
  vec3 center = sampleYiq(vUv);
  float lumaSpread = mix(1.8, 0.0, clamp(uLumaBandwidth, 0.0, 1.0));
  float yAcc = center.x;
  if (lumaSpread > 0.02) {
    float yL1 = sampleYiq(vUv - vec2(px.x * lumaSpread, 0.0)).x;
    float yR1 = sampleYiq(vUv + vec2(px.x * lumaSpread, 0.0)).x;
    float yL2 = sampleYiq(vUv - vec2(px.x * lumaSpread * 2.0, 0.0)).x;
    float yR2 = sampleYiq(vUv + vec2(px.x * lumaSpread * 2.0, 0.0)).x;
    // Slight composite peaking overshoot (ringing) + bandwidth rolloff
    yAcc = center.x * 0.56 + (yL1 + yR1) * 0.26 - (yL2 + yR2) * 0.04;
  }

  // 2. Horizontal Chroma (I, Q) narrow-band low-pass + causal rightward color bleed
  float chromaRadius = mix(5.5, 0.5, clamp(uChromaBandwidth, 0.05, 1.0)) * (0.5 + 0.5 * uColorBleed);
  vec2 iqAcc = vec2(0.0);
  float iqWeight = 0.0;
  for (int i = -4; i <= 4; ++i) {
    float fi = float(i);
    // Asymmetric tap: analog delay line smears chroma slightly to the right
    float offsetPx = (fi - 0.35 * uColorBleed) * (chromaRadius * 0.32);
    float w = exp(-0.22 * fi * fi);
    vec3 s = sampleYiq(vUv + vec2(offsetPx * px.x, 0.0));
    iqAcc += s.yz * w;
    iqWeight += w;
  }
  vec2 iq = iqAcc / max(iqWeight, 0.001);

  // 3. Subcarrier phase & high-frequency luma-to-chroma edge crosstalk (rainbowing / dot crawl)
  float yPrev = sampleYiq(vUv - vec2(px.x, 0.0)).x;
  float yNext = sampleYiq(vUv + vec2(px.x, 0.0)).x;
  float lumaEdge = (yNext - yPrev);
  float subAngle = (pixelCoord.x * 0.5 + pixelCoord.y * 0.5) * PI + framePhase;

  if (uEdgeInterference > 0.001) {
    float crossAmp = lumaEdge * uEdgeInterference * 0.42;
    iq.x += cos(subAngle) * crossAmp;
    iq.y += sin(subAngle) * crossAmp;
  }

  if (uDotCrawl > 0.001) {
    float chromaMag = length(iq);
    float crawl = sin(subAngle * 1.5) * chromaMag * uDotCrawl * 0.16;
    yAcc += crawl;
  }

  // 4. Optional NTSC chroma phase rotation (hue tint drift)
  if (abs(uChromaPhase) > 0.001) {
    float ang = uChromaPhase * 0.65;
    float ca = cos(ang);
    float sa = sin(ang);
    iq = vec2(iq.x * ca - iq.y * sa, iq.x * sa + iq.y * ca);
  }

  // 5. Horizontal RF composite snow streaks
  if (uSignalNoise > 0.001) {
    float tSeed = (uAnimated == 1) ? floor(uTime * 30.0) * 13.7 : 0.0;
    vec2 streakCoord = vec2(floor(pixelCoord.x * 0.35), floor(pixelCoord.y));
    float n = hash12(streakCoord + vec2(tSeed, tSeed * 0.43)) - 0.5;
    yAcc += n * uSignalNoise * 0.25;
    iq += vec2(n, -n) * (uSignalNoise * 0.12);
  }

  vec3 outRgb = clamp(yiqToRgb(vec3(yAcc, iq)), 0.0, 1.0);
  fragColor = vec4(outRgb, texture(uInputTex, vUv).a);
}
