#version 300 es
precision highp float;

// Game Boy DMG Reflective LCD with Physical Driven-Dot Cast Shadows.
// Inspired by sinedied/perfect-retroshaders dmg-perfect (MIT License):
// Driven dark liquid-crystal dots cast an angled shadow onto the pale olive reflective backing layer,
// while the pale pixel grid disappears on bright lit cells just like real hardware.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform int uPaletteStyle;  // 0=Classic Pea Green, 1=Game Boy Pocket Silver, 2=Warm Sunlight Olive
uniform float uShadowDepth; // 0..0.85 physical shadow cast by driven LCD dots
uniform float uGridGap;     // 0.05..0.35 pale gap between dots
uniform float uContrast;    // 0.8..1.5
uniform int uDither;        // 0 or 1 Bayer 4x4

float bayer4(vec2 p) {
  int x = int(mod(p.x, 4.0));
  int y = int(mod(p.y, 4.0));
  int m[16] = int[16](0,8,2,10, 12,4,14,6, 3,11,1,9, 15,7,13,5);
  return (float(m[y * 4 + x]) + 0.5) / 16.0 - 0.5;
}

float sampleDotDrive(vec2 cellIdx) {
  vec2 uv = clamp((cellIdx + 0.5) / max(uInputSize, vec2(1.0)), 0.0, 1.0);
  vec3 c = texture(uInputTex, uv).rgb;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  l = clamp((l - 0.5) * uContrast + 0.5, 0.0, 1.0);
  if (uDither == 1) l = clamp(l + bayer4(cellIdx) * 0.24, 0.0, 1.0);
  // 4-level quantization; return darkness/drive [0 = bright off, 1 = dark driven]
  float q = floor(l * 3.999) / 3.0;
  return 1.0 - q;
}

void main() {
  vec2 pos = vUv * uInputSize;
  vec2 cellIdx = floor(pos);
  vec2 cellUv = fract(pos);

  float drive = sampleDotDrive(cellIdx);

  // Sample slightly up-left to simulate top-left ambient light casting dot shadows onto backing reflector
  vec2 shadowPos = pos - vec2(0.22, 0.26);
  vec2 shadowCell = floor(shadowPos);
  vec2 shadowUv = fract(shadowPos);
  float shadowDrive = sampleDotDrive(shadowCell);
  float inShadowDot = step(uGridGap * 0.5, shadowUv.x) * step(shadowUv.x, 1.0 - uGridGap * 0.5) *
                      step(uGridGap * 0.5, shadowUv.y) * step(shadowUv.y, 1.0 - uGridGap * 0.5);

  float inDot = smoothstep(0.0, uGridGap * 0.55, cellUv.x) *
                smoothstep(0.0, uGridGap * 0.55, 1.0 - cellUv.x) *
                smoothstep(0.0, uGridGap * 0.55, cellUv.y) *
                smoothstep(0.0, uGridGap * 0.55, 1.0 - cellUv.y);

  // Combine foreground liquid-crystal opacity + cast shadow onto reflective backing
  float pixelDark = drive * inDot;
  float backingShadow = shadowDrive * inShadowDot * (1.0 - pixelDark) * uShadowDepth * 0.42;
  float totalDark = clamp(pixelDark + backingShadow, 0.0, 1.0);

  vec3 bgCol, inkCol;
  if (uPaletteStyle == 0) {
    bgCol  = vec3(0.612, 0.698, 0.263); // Classic DMG pea-olive reflector
    inkCol = vec3(0.075, 0.165, 0.082);
  } else if (uPaletteStyle == 1) {
    bgCol  = vec3(0.755, 0.775, 0.725); // Game Boy Pocket silver-grey reflector
    inkCol = vec3(0.115, 0.130, 0.125);
  } else {
    bgCol  = vec3(0.685, 0.715, 0.365); // Warm sunlight olive
    inkCol = vec3(0.125, 0.165, 0.085);
  }

  // Gentle ambient lighting gradient across LCD glass
  float lightGrad = 1.04 - 0.10 * (vUv.x * 0.4 + vUv.y * 0.6);
  vec3 col = mix(bgCol, inkCol, totalDark) * lightGrad;

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
