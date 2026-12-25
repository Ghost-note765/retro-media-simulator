#version 300 es
precision highp float;

/*
  Camera-Filmed LED Video Wall Pitch, Subpixel Mask & PWM Rolling Shutter
  Reference: stoatworks-labs/pitch (MIT) LED wall camera simulation principles
  - Discrete SMD / DIP / COB pixel pitch grid with dark matte cabinet mask
  - Low-grey PWM quantization breakup
  - Rolling-shutter dark refresh bands & subtle modular cabinet seams
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

uniform float uPitchPx;        // 3.0..14.0 LED lamp pitch in output pixels
uniform int uLedLayout;        // 0=SMD 3-in-1 Vertical Stripes, 1=DIP Triad Dots, 2=Micro-COB Square
uniform float uMaskDarkness;   // 0.2..1.0 black matte PCB louver darkness
uniform float uPwmBand;        // 0.0..1.0 rolling-shutter PWM dark scan bands
uniform float uPwmFreq;        // 4.0..28.0 PWM stripe frequency
uniform float uCabinetGrid;    // 0.0..0.6 LED modular panel seam visibility
uniform float uLowGreyBreakup; // 0.0..1.0 low-luminance PWM bit-depth contour flicker
uniform int uAnimated;         // 0 or 1

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 px = vUv * uOutputSize;
  float pitch = max(2.5, uPitchPx);
  vec2 cell = floor(px / pitch);
  vec2 f = fract(px / pitch) - 0.5; // -0.5..0.5 inside one LED pixel

  vec2 sampleUv = clamp(((cell + 0.5) * pitch) / max(uOutputSize, vec2(1.0)), vec2(0.0), vec2(1.0));
  vec4 src = texture(uInputTex, sampleUv);
  vec3 col = clamp(src.rgb, 0.0, 1.0);

  // Subtle LED cabinet tile calibration variance & seam dark lines (every 16 LEDs)
  vec2 cabIdx = floor(cell / 16.0);
  if (uCabinetGrid > 0.001) {
    float cabGain = 1.0 + (hash21(cabIdx + vec2(3.1, 7.7)) - 0.5) * 0.08 * uCabinetGrid;
    col *= cabGain;
  }

  // Low-grey PWM breakup: dark regions drop to stepped low-bit PWM states with subtle jitter
  if (uLowGreyBreakup > 0.001) {
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    float lowMask = 1.0 - smoothstep(0.04, 0.24, luma);
    float tSeed = (uAnimated == 1) ? floor(uTime * 18.0) : 0.0;
    float d = hash21(cell + tSeed * 0.13) - 0.5;
    vec3 stepped = floor(col * 16.0 + d * 0.8 + 0.5) / 16.0;
    col = mix(col, stepped, lowMask * uLowGreyBreakup * 0.85);
  }

  // LED subpixel emitter mask
  vec3 mask;
  if (uLedLayout == 0) {
    // SMD 3-in-1 chip: 3 tight vertical RGB emitters inside a square LED housing
    float vy = smoothstep(0.42, 0.26, abs(f.y));
    float mR = smoothstep(0.18, 0.06, abs(f.x + 0.22)) * vy;
    float mG = smoothstep(0.18, 0.06, abs(f.x)) * vy;
    float mB = smoothstep(0.18, 0.06, abs(f.x - 0.22)) * vy;
    mask = vec3(mR, mG, mB) * 1.55;
  } else if (uLedLayout == 1) {
    // Classic outdoor DIP stadium wall: triangular R/G/B circular bulb cluster
    float mR = smoothstep(0.26, 0.11, length(f - vec2(-0.18, -0.14)));
    float mG = smoothstep(0.26, 0.11, length(f - vec2( 0.00,  0.17)));
    float mB = smoothstep(0.26, 0.11, length(f - vec2( 0.18, -0.14)));
    mask = vec3(mR, mG, mB) * 1.75;
  } else {
    // Fine-pitch COB square micro-LED tile
    vec2 boxD = abs(f) - vec2(0.34);
    float sq = smoothstep(0.08, -0.02, max(boxD.x, boxD.y));
    mask = vec3(sq) * 1.25;
  }

  // Slight optical bloom spill over the black matte louver around bright diodes
  float bright = max(col.r, max(col.g, col.b));
  vec3 pcbBg = vec3(0.018, 0.020, 0.024);
  vec3 effectiveMask = mix(vec3(1.0), mask + vec3(bright * 0.16), uMaskDarkness);
  vec3 ledCol = mix(pcbBg, col * effectiveMask, clamp(0.15 + 0.85 * (1.0 - uMaskDarkness) + max(mask.r, max(mask.g, mask.b)) * 0.65, 0.0, 1.0));

  // Modular cabinet physical dark seam
  if (uCabinetGrid > 0.001) {
    vec2 modCab = fract(px / (pitch * 16.0));
    float seam = step(0.014, modCab.x) * step(0.014, modCab.y);
    ledCol *= mix(1.0, 0.25 + 0.75 * seam, uCabinetGrid);
  }

  // Rolling-shutter vs LED PWM scan dark bar interference (slightly tilted as handheld camera)
  if (uPwmBand > 0.001) {
    float phase = (uAnimated == 1) ? uTime * 7.5 : 0.85;
    float wave = 0.5 + 0.5 * sin((vUv.y * uPwmFreq + vUv.x * 0.65) * 6.2831853 + phase);
    float darkBand = 1.0 - uPwmBand * 0.48 * pow(wave, 3.2);
    ledCol *= darkBand;
  }

  fragColor = vec4(clamp(ledCol, 0.0, 1.0), src.a);
}
