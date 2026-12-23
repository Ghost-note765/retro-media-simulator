#version 300 es
precision highp float;

// Spatial resolution downsample / sharp-bilinear resampling node.
// Sharp Bilinear formula ported from preview_filters.gdshader (preset 5)
// originally by Themaister (Public Domain).
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
// 0 = nearest, 1 = linear, 2 = sharp_bilinear
uniform int uFilterMode;

void main() {
  if (uFilterMode == 2) {
    vec2 pixel = vUv * uInputSize;
    vec2 cell = fract(pixel);
    vec2 footprint = max(vec2(0.001), uInputSize / max(uOutputSize, vec2(1.0)));
    vec2 prescale = max(vec2(1.0), floor(1.01 / footprint));
    vec2 plateau = 0.5 - 0.5 / prescale;
    vec2 offset = cell - 0.5;
    vec2 samplePixel = floor(pixel) + 0.5 + (offset - clamp(offset, -plateau, plateau)) * prescale;
    fragColor = texture(uInputTex, clamp(samplePixel / uInputSize, vec2(0.0), vec2(1.0)));
    return;
  }

  if (uFilterMode == 0) {
    vec2 snappedUv = (floor(vUv * uInputSize) + 0.5) / uInputSize;
    fragColor = texture(uInputTex, clamp(snappedUv, vec2(0.0), vec2(1.0)));
    return;
  }

  fragColor = texture(uInputTex, vUv);
}
