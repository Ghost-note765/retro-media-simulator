#version 300 es
precision highp float;

// 1990s Xerox Zine Photocopy Machine & Thermal Receipt Printer.
// Mode 0: High-contrast toner photocopy with fly-speck dust, dark paper-edge bleed, and xerographic grain.
// Mode 1: Convenience-store thermal receipt paper with crisp blue-noise/Bayer dithering and faded thermal head bands.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform int uDeviceMode;    // 0=Xerox Zine Photocopy, 1=Thermal Receipt Printer
uniform float uExposure;    // 0.2..0.85 toner darkness / thermal heat
uniform float uContrast;    // 1.0..4.0 xerographic hardness
uniform float uTonerNoise;  // 0..1 toner specks & streaks
uniform float uPaperWear;   // 0..1 edge shadow / paper warmth

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float bayer4(vec2 p) {
  int x = int(mod(p.x, 4.0));
  int y = int(mod(p.y, 4.0));
  int m[16] = int[16](0,8,2,10, 12,4,14,6, 3,11,1,9, 15,7,13,5);
  return (float(m[y * 4 + x]) + 0.5) / 16.0 - 0.5;
}

void main() {
  vec3 src = texture(uInputTex, vUv).rgb;
  float luma = dot(src, vec3(0.299, 0.587, 0.114));
  vec2 px = floor(vUv * uOutputSize);

  if (uDeviceMode == 0) {
    // Xerox 90s Underground Zine Photocopy
    float grain = (hash21(floor(px * 0.65)) - 0.5) * 0.28 * uTonerNoise;
    float streak = (hash21(vec2(floor(vUv.x * 160.0), 3.7)) - 0.5) * 0.12 * uTonerNoise;
    float val = (luma - uExposure + grain + streak) * uContrast + 0.5;
    float toner = clamp(val, 0.0, 1.0);
    // Occasional black toner fly-speck dust
    float dust = step(0.994 - uTonerNoise * 0.008, hash21(floor(px * 0.5) + 91.2));
    toner *= (1.0 - dust * 0.85);
    // Scanner lid edge darkening
    vec2 edge = min(vUv, 1.0 - vUv);
    float lidDark = smoothstep(0.0, 0.045 * uPaperWear + 0.001, min(edge.x, edge.y));
    vec3 paper = mix(vec3(0.93, 0.92, 0.89), vec3(0.89, 0.86, 0.79), uPaperWear);
    vec3 carbon = vec3(0.08, 0.08, 0.09);
    vec3 col = mix(carbon, paper, toner) * mix(0.62, 1.0, lidDark);
    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    return;
  }

  // Convenience-store Thermal Receipt Printer (crisp low-res thermal dots)
  vec2 dotPx = floor(vUv * min(uOutputSize, vec2(384.0)));
  vec2 qUv = (dotPx + 0.5) / min(uOutputSize, vec2(384.0));
  float tLuma = dot(texture(uInputTex, clamp(qUv, 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
  // Subtle uneven thermal printhead vertical heating streaks
  float headStreak = (hash21(vec2(dotPx.x, 5.1)) - 0.5) * 0.14 * uTonerNoise;
  float d = bayer4(dotPx) * 0.42;
  float inkBit = step(uExposure, tLuma + d + headStreak);

  // Classic slightly bluish-grey faded thermal dye on smooth off-white receipt roll
  vec3 receiptPaper = mix(vec3(0.95, 0.95, 0.94), vec3(0.94, 0.91, 0.85), uPaperWear);
  vec3 thermalInk   = vec3(0.16, 0.19, 0.25);
  float paperCrease = sin(vUv.y * 22.0) * 0.015 * uPaperWear;
  vec3 col = mix(thermalInk, receiptPaper, inkBit) + paperCrease;
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
