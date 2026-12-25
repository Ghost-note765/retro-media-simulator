#version 300 es
precision highp float;

/*
  Analog FM Satellite TV Downlink Degradation (1980s-1990s C/Ku-Band Dish)
  Reference: stoatworks-labs/downlink (MIT) FM discriminator threshold model
  - Authentic black/white horizontal exponential-tail "sparklies" (FM threshold clicks)
  - High-contrast / saturated color edges trigger stronger FM overmodulation spikes
  - Keyed clamp line sync horizontal click jitter + transponder energy-dispersal hum bar
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform float uTime;

uniform float uRainFade;        // 0.0..1.0 carrier-to-noise drop (sparklie density)
uniform float uTailLength;      // 0.2..2.5 horizontal de-emphasis impulse tail length
uniform float uSyncJitter;      // 0.0..1.0 horizontal scanline clamp-click slip
uniform float uChromaNoise;     // 0.0..1.0 FM demodulated color snow
uniform float uDispersalFlicker;// 0.0..0.6 analog transponder dispersal wave bar
uniform float uSeed;            // 0..100 static frame seed when paused
uniform int uAnimated;          // 0 or 1

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  float tBucket = (uAnimated == 1) ? floor(uTime * 25.0) : floor(uSeed * 2.0);
  float scanLine = floor(vUv.y * 480.0);

  // Isolated line horizontal click displacement when clamp catches an FM spike
  float lineNoise = hash21(vec2(scanLine, tBucket * 1.37 + 9.1));
  float slip = 0.0;
  if (uSyncJitter > 0.001 && lineNoise > (1.0 - 0.12 * uSyncJitter)) {
    float dir = (hash21(vec2(scanLine * 3.1, tBucket + 2.3)) - 0.5) * 2.0;
    slip = dir * 0.018 * uSyncJitter;
  }

  vec2 uv = vec2(fract(vUv.x + slip), vUv.y);
  vec4 src = texture(uInputTex, uv);
  vec3 col = src.rgb;

  // Compute local horizontal edge energy & saturation (FM deviation peaks cause sparklies!)
  vec2 invSize = 1.0 / max(uInputSize, vec2(1.0));
  vec3 prevCol = texture(uInputTex, clamp(uv - vec2(invSize.x * 2.0, 0.0), 0.0, 1.0)).rgb;
  float edgeEnergy = length(col - prevCol);
  float maxC = max(col.r, max(col.g, col.b));
  float minC = min(col.r, min(col.g, col.b));
  float sat = (maxC > 0.001) ? ((maxC - minC) / maxC) : 0.0;

  // FM threshold sparklies: scan horizontal cells and project right-ward exponential tail
  if (uRainFade > 0.001) {
    float cellsX = 140.0 / max(0.35, uTailLength);
    float gx = uv.x * cellsX;
    float cellIdx = floor(gx);
    float localX = fract(gx);

    float sparklie = 0.0;
    float sparkPolarity = 0.0;

    // Check current cell and preceding cell so impulse tails cross cell seams smoothly
    for (int back = 0; back <= 1; ++back) {
      float ci = cellIdx - float(back);
      float dx = localX + float(back);
      float r = hash21(vec2(ci + tBucket * 17.3, scanLine + tBucket * 5.7));
      float onset = hash21(vec2(ci * 2.7 + 4.1, scanLine * 1.9 + tBucket)) * 0.55;
      float prob = uRainFade * 0.058 * (0.45 + 1.15 * sat + 1.45 * edgeEnergy);

      if (r < prob && dx >= onset) {
        float dist = dx - onset;
        float tail = exp(-dist * (3.6 / max(0.3, uTailLength)));
        float pol = step(0.48, hash21(vec2(ci * 5.3 + 1.7, scanLine + tBucket * 3.1)));
        if (tail > sparklie) {
          sparklie = tail;
          sparkPolarity = pol;
        }
      }
    }

    if (sparklie > 0.02) {
      // Classic satellite white/black spikes with faint blue-magenta chroma ring on tail
      vec3 spikeCol = mix(vec3(sparkPolarity), vec3(sparkPolarity, sparkPolarity * 0.86, 1.0 - sparkPolarity * 0.2), 0.16);
      col = mix(col, spikeCol, clamp(sparklie * 0.94, 0.0, 1.0));
    }
  }

  // Fine FM demodulated chroma snow (triangular noise spectrum hits color subcarrier hardest)
  if (uChromaNoise > 0.001) {
    vec2 nCoord = vec2(floor(uv.x * 360.0), scanLine);
    float nr = hash21(nCoord + vec2(tBucket * 3.1, 1.0)) - 0.5;
    float ng = hash21(nCoord + vec2(tBucket * 5.3, 7.0)) - 0.5;
    float nb = hash21(nCoord + vec2(tBucket * 7.9, 13.0)) - 0.5;
    vec3 fmSnow = vec3(nr, ng * 0.72, nb) * (0.16 + 0.14 * sat) * uChromaNoise;
    col += fmSnow;
  }

  // Satellite transponder energy-dispersal low-frequency brightness wave
  if (uDispersalFlicker > 0.001) {
    float wave = sin(vUv.y * 6.2831853 + (uAnimated == 1 ? uTime * 3.5 : uSeed * 0.3));
    col += wave * 0.055 * uDispersalFlicker;
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), src.a);
}
