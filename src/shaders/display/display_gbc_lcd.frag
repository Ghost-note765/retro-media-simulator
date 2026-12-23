#version 300 es
precision highp float;

// Game Boy Color (1998) Reflective TFT LCD Shader.
// Colorimetry ported from libretro/slang-shaders gbc-color.slang (Pokefan531 / hunterk, Public Domain):
// Models the unlit reflective Sharp GBC TFT gamut (washed-out primaries, elevated gamma response)
// paired with crisp discrete pixel cell boundaries and faint specular polarizer tint.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform float uGamutMix;       // 0..1 blend between raw RGB and authentic GBC reflective matrix
uniform float uDisplayGamma;   // 1.6..2.8 (classic GBC reflective panel ~2.2)
uniform float uGridDarkness;   // 0..0.6 pixel border darkness
uniform float uSubpixelTint;   // 0..0.5 subtle RGB vertical stripe tint inside each pixel cell
uniform float uReflectiveLift; // 0..0.12 ambient polarizer lift in dark cells

// Exact Pokefan531 / hunterk GBC-Color matrix (Public Domain)
// Columns in GLSL mat3 correspond to input R, G, B weights
const mat3 GBC_MATRIX = mat3(
  vec3(0.788235, 0.121569, 0.000000),
  vec3(0.250980, 0.725490, 0.160784),
  vec3(-0.039216, 0.152941, 0.839216)
);

void main() {
  // Snap UV to exact source texel center so pixel boundaries stay razor-sharp (Red Line #6)
  vec2 gridCoord = vUv * uInputSize;
  vec2 cellIdx = floor(gridCoord);
  vec2 cellUv = fract(gridCoord);
  vec2 sampleUv = (cellIdx + 0.5) / max(uInputSize, vec2(1.0));

  vec4 src = texture(uInputTex, sampleUv);
  vec3 c = clamp(src.rgb, 0.0, 1.0);

  // Quantize subtly to GBC 15-bit RGB555 hardware palette before display transform
  c = floor(c * 31.0 + 0.5) / 31.0;

  // Apply Pokefan531 GBC-Color gamma & matrix transform (Public Domain)
  float inGamma = max(1.0, uDisplayGamma);
  vec3 lin = pow(max(c, vec3(0.0001)), vec3(inGamma));
  vec3 gbcLin = clamp(GBC_MATRIX * lin, 0.0, 1.0);
  // Subtle authentic GBC luminance curve & ambient reflective floor
  gbcLin = gbcLin * 0.94 + vec3(uReflectiveLift * 0.35, uReflectiveLift * 0.38, uReflectiveLift * 0.34);
  vec3 gbcRgb = pow(clamp(gbcLin, 0.0, 1.0), vec3(1.0 / 2.2));

  vec3 color = mix(c, gbcRgb, clamp(uGamutMix, 0.0, 1.0));

  // Subtle vertical RGB subpixel stripe modulation (anti-aliased only when zoomed down)
  vec2 pixelsPerCell = uOutputSize / max(uInputSize, vec2(1.0));
  float minCellPx = min(pixelsPerCell.x, pixelsPerCell.y);

  if (minCellPx >= 2.0 && uSubpixelTint > 0.001) {
    float sx = cellUv.x * 3.0;
    vec3 stripe = vec3(
      smoothstep(1.15, 0.75, abs(sx - 0.5)),
      smoothstep(1.15, 0.75, abs(sx - 1.5)),
      smoothstep(1.15, 0.75, abs(sx - 2.5))
    );
    // Preserve overall brightness while showing faint RGB triad
    vec3 tint = mix(vec3(1.0), stripe * 1.18 + 0.25, uSubpixelTint * 0.65);
    color *= tint;
  }

  // Crisp discrete pixel cell grid gap
  if (minCellPx >= 2.0 && uGridDarkness > 0.001) {
    float borderX = step(0.84, cellUv.x);
    float borderY = step(0.84, cellUv.y);
    float isGap = max(borderX, borderY);
    // Reflective Sharp GBC grid reflects faint grey ambient light rather than pure OLED black
    vec3 gapColor = color * (1.0 - uGridDarkness) + vec3(uReflectiveLift * 0.45);
    color = mix(color, gapColor, isGap);
  }

  fragColor = vec4(clamp(color, 0.0, 1.0), src.a);
}
