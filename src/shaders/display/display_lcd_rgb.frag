#version 300 es
precision highp float;

/*
  LCD RGB Subpixel Grid (WebGL2 GLSL ES 3.00 faithful port)
  Ported from legacy_shaders/preview_filters.gdshader (preset == 2).
  Exposes stripe strength, inter-row gap darkness, and fwidth anti-moire toggle.
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform float uStripeStrength; // default 0.24 (matches original)
uniform float uRowDarkness;    // default 0.32 (1.0 - 0.68 matches original)
uniform int uAntiMoire;        // 1 = original fwidth anti-moire fade, 0 = always crisp mask

vec3 rgb_lcd_mask(vec2 cell, vec2 source_pixel_per_fragment) {
  float segment = floor(cell.x * 3.0);
  vec3 stripe = 1.0 - step(vec3(0.5), abs(vec3(0.0, 1.0, 2.0) - segment));

  float sFade = 1.0;
  float rFade = 1.0;
  if (uAntiMoire == 1) {
    sFade = 1.0 - smoothstep(0.25, 0.38, source_pixel_per_fragment.x);
    rFade = 1.0 - smoothstep(0.40, 0.68, source_pixel_per_fragment.y);
  }

  float edge = min(cell.y, 1.0 - cell.y);
  float rowMin = clamp(1.0 - uRowDarkness, 0.0, 1.0);
  float row = mix(1.0, mix(rowMin, 1.0, smoothstep(0.03, 0.27, edge)), rFade);
  vec3 subMask = vec3(1.0 - uStripeStrength) + stripe * uStripeStrength;
  return mix(vec3(1.0), subMask, sFade) * row;
}

void main() {
  vec2 pixel = vUv * uInputSize;
  vec2 cell = fract(pixel);
  vec2 footprint = fwidth(pixel);
  vec4 source = texture(uInputTex, vUv);
  source.rgb *= rgb_lcd_mask(cell, footprint);
  fragColor = vec4(clamp(source.rgb, 0.0, 1.0), source.a);
}
