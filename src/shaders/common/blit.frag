#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uProcessedTex;
uniform sampler2D uSourceTex;
uniform int uShowOriginal;
uniform float uSplitPos; // < 0.0 disabled; 0.0..1.0 split X (left = original, right = processed)
uniform vec2 uOutputSize;

void main() {
  if (uShowOriginal == 1) {
    fragColor = texture(uSourceTex, vUv);
    return;
  }

  vec4 proc = texture(uProcessedTex, vUv);
  if (uSplitPos >= 0.0) {
    float px = vUv.x * uOutputSize.x;
    float splitPx = uSplitPos * uOutputSize.x;
    if (abs(px - splitPx) < 1.0) {
      fragColor = vec4(0.95, 0.98, 1.0, 1.0);
      return;
    }
    if (vUv.x < uSplitPos) {
      fragColor = texture(uSourceTex, vUv);
      return;
    }
  }
  fragColor = proc;
}
