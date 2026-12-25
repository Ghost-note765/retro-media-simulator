#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform int uProcessMode;
uniform float uIntensity;
uniform float uContrast;
uniform float uPaperGrain;
uniform float uVignette;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 src = texture(uInputTex, vUv).rgb;
  vec3 adj = clamp((src - 0.5) * uContrast + 0.5, 0.0, 1.0);
  vec3 proc;

  if (uProcessMode == 0) {
    float redRec = clamp(adj.r * 1.08 + adj.g * 0.08 - adj.b * 0.10, 0.0, 1.0);
    float greenRec = clamp(adj.g * 0.72 + adj.b * 0.34 - adj.r * 0.05, 0.0, 1.0);
    vec3 crimson = vec3(1.00, 0.24, 0.16);
    vec3 teal = vec3(0.08, 0.76, 0.72);
    vec3 d1 = mix(vec3(1.0), crimson, 1.0 - greenRec);
    vec3 d2 = mix(vec3(1.0), teal, 1.0 - redRec);
    proc = clamp(d1 * d2 * 1.18, 0.0, 1.0);
  } else if (uProcessMode == 1) {
    float luma = dot(adj, vec3(0.299, 0.587, 0.114));
    luma = smoothstep(0.04, 0.96, luma);
    vec3 deepBlue = vec3(0.03, 0.11, 0.28);
    vec3 midBlue  = vec3(0.10, 0.34, 0.62);
    vec3 cotton   = vec3(0.95, 0.94, 0.89);
    proc = mix(deepBlue, midBlue, smoothstep(0.0, 0.52, luma));
    proc = mix(proc, cotton, smoothstep(0.45, 1.0, luma));
  } else {
    float luma = dot(adj, vec3(0.24, 0.62, 0.14));
    float s = luma * luma * (3.0 - 2.0 * luma);
    luma = mix(luma, s, 0.55);
    vec3 deepSilver = vec3(0.045, 0.042, 0.052);
    vec3 warmMid    = vec3(0.48, 0.45, 0.42);
    vec3 fiberBase  = vec3(0.95, 0.92, 0.86);
    proc = mix(deepSilver, warmMid, smoothstep(0.0, 0.52, luma));
    proc = mix(proc, fiberBase, smoothstep(0.48, 1.0, luma));
  }

  float grain = (hash21(floor(vUv * uOutputSize * 0.65)) - 0.5) * 0.12 * uPaperGrain;
  proc += grain;

  vec2 d = (vUv - 0.5) * 2.0;
  proc *= clamp(1.0 - uVignette * 0.45 * dot(d, d), 0.38, 1.0);

  vec3 outCol = mix(src, clamp(proc, 0.0, 1.0), uIntensity);
  fragColor = vec4(clamp(outCol, 0.0, 1.0), 1.0);
}
