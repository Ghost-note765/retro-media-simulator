#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform int uPrintMode;
uniform float uDotFrequency;
uniform float uInkGain;
uniform float uPaperWarmth;
uniform float uDotSoftness;

float halftoneChannel(vec2 pos, float angleDeg, float val, float freq, float soft) {
  float a = radians(angleDeg);
  mat2 rot = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec2 st = rot * pos * freq;
  vec2 cell = fract(st) - 0.5;
  float dist = length(cell);
  float radius = sqrt(clamp(val, 0.0, 1.0)) * 0.66;
  return 1.0 - smoothstep(radius - soft * 0.22, radius + soft * 0.22, dist);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 rgb = texture(uInputTex, vUv).rgb;
  float minDim = max(1.0, min(uOutputSize.x, uOutputSize.y));
  vec2 aspectPos = (vUv - 0.5) * (uOutputSize / minDim);

  float grain = (hash21(floor(vUv * uOutputSize * 0.5)) - 0.5) * 0.055;
  vec3 paper = mix(vec3(0.97, 0.965, 0.95), vec3(0.93, 0.88, 0.78), uPaperWarmth) + grain;

  if (uPrintMode == 1) {
    float luma = dot(rgb, vec3(0.299, 0.587, 0.114));
    float ink = clamp((1.0 - luma) * uInkGain, 0.0, 1.0);
    float dotMask = halftoneChannel(aspectPos, 45.0, ink, uDotFrequency, uDotSoftness);
    vec3 col = mix(paper, vec3(0.11, 0.105, 0.10), dotMask * 0.92);
    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    return;
  }

  vec3 cmy = 1.0 - rgb;
  float k = min(min(cmy.r, cmy.g), cmy.b);
  float invK = max(0.001, 1.0 - k);
  vec3 cmyPure = (cmy - k) / invK;

  if (uPrintMode == 2) {
    cmyPure = clamp(floor(cmyPure * 4.5 + 0.35) / 4.0, 0.0, 1.0);
    k = smoothstep(0.45, 0.85, k);
  }

  float C = halftoneChannel(aspectPos, 15.0, cmyPure.r * uInkGain, uDotFrequency, uDotSoftness);
  float M = halftoneChannel(aspectPos, 75.0, cmyPure.g * uInkGain, uDotFrequency, uDotSoftness);
  float Y = halftoneChannel(aspectPos,  0.0, cmyPure.b * uInkGain, uDotFrequency, uDotSoftness);
  float K = halftoneChannel(aspectPos, 45.0, k * uInkGain * 0.92, uDotFrequency, uDotSoftness);

  vec3 cInk = mix(vec3(1.0), vec3(0.08, 0.68, 0.88), C * 0.86);
  vec3 mInk = mix(vec3(1.0), vec3(0.88, 0.14, 0.52), M * 0.86);
  vec3 yInk = mix(vec3(1.0), vec3(0.98, 0.88, 0.10), Y * 0.86);
  vec3 kInk = mix(vec3(1.0), vec3(0.12, 0.11, 0.12), K * 0.92);

  vec3 printed = paper * cInk * mInk * yInk * kInk;
  fragColor = vec4(clamp(printed, 0.0, 1.0), 1.0);
}
