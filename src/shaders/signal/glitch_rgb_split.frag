#version 300 es
precision highp float;

/*
  Glitch RGB Channel Split & Horizontal Scanline Slice Jitter
  Inspired by user's preferred RGB separation / glitch aesthetics.
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform float uTime;

uniform float uRgbOffsetX;   // pixels, -16..16, default 3.0
uniform float uRgbOffsetY;   // pixels, -12..12, default 0.0
uniform float uSliceJitter;  // 0.0..1.0, default 0.22
uniform float uSliceBands;   // 6..64 horizontal slice bands, default 24
uniform float uNoiseBar;     // 0.0..1.0 static interference line strength
uniform int uAnimated;       // 0 = deterministic static frame, 1 = animated glitch

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

void main() {
  float tStep = (uAnimated == 1) ? floor(uTime * 12.0) : 1.0;
  float bandIdx = floor(vUv.y * max(4.0, uSliceBands));
  float rnd = hash11(bandIdx * 13.37 + tStep * 7.13);

  float jitterShift = 0.0;
  if (uSliceJitter > 0.001 && rnd > (1.0 - uSliceJitter * 0.55)) {
    float dir = (hash11(bandIdx * 5.91 + tStep * 3.17) - 0.5) * 2.0;
    jitterShift = dir * uSliceJitter * 0.045;
  }

  vec2 uv = vec2(clamp(vUv.x + jitterShift, 0.0, 1.0), vUv.y);
  vec2 pxOffset = vec2(uRgbOffsetX, uRgbOffsetY) / max(uInputSize, vec2(1.0));

  float r = texture(uInputTex, clamp(uv + pxOffset, 0.0, 1.0)).r;
  vec4 center = texture(uInputTex, uv);
  float b = texture(uInputTex, clamp(uv - pxOffset, 0.0, 1.0)).b;
  vec3 col = vec3(r, center.g, b);

  if (uNoiseBar > 0.001) {
    float lineRnd = hash11(floor(vUv.y * uInputSize.y * 0.5) + tStep * 19.7);
    if (lineRnd > 0.965) {
      float grain = hash11(floor(vUv.x * uInputSize.x) * 0.17 + lineRnd * 53.0);
      col = mix(col, vec3(grain), uNoiseBar * 0.55);
    }
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), center.a);
}
