#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

uniform float uWarmth;
uniform float uGrain;
uniform float uScratchAmount;
uniform float uGateMask;
uniform float uFlicker;
uniform int uAnimated;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  float tFrame = uAnimated == 1 ? floor(uTime * 18.0) : 1.0;

  vec2 weave = vec2(0.0);
  if (uAnimated == 1) {
    weave = vec2(hash11(tFrame * 1.37) - 0.5, hash11(tFrame * 2.91 + 7.1) - 0.5) * 0.0045;
  }

  vec2 uv = vUv + weave;
  vec2 dir = uv - 0.5;
  float r2 = dot(dir, dir);
  vec2 ca = dir * (0.0045 + r2 * 0.008);
  vec3 col;
  col.r = texture(uInputTex, clamp(uv + ca, 0.0, 1.0)).r;
  col.g = texture(uInputTex, clamp(uv, 0.0, 1.0)).g;
  col.b = texture(uInputTex, clamp(uv - ca, 0.0, 1.0)).b;

  vec3 warmCol = vec3(
    pow(max(col.r, 0.0), 0.92) * 1.08 + 0.02,
    pow(max(col.g, 0.0), 0.98) * 1.01 + 0.01,
    pow(max(col.b, 0.0), 1.12) * 0.86 + 0.03
  );
  warmCol += vec3(0.01, 0.025, 0.035) * (1.0 - clamp(dot(col, vec3(0.3, 0.59, 0.11)), 0.0, 1.0));
  col = mix(col, warmCol, uWarmth);

  vec2 grainCoord = floor(uv * uOutputSize * 0.55) + vec2(tFrame * 17.0, tFrame * 31.0);
  float g = (hash21(grainCoord) + hash21(grainCoord + 13.7) - 1.0) * 0.16 * uGrain;
  col += vec3(g, g * 0.96, g * 0.88);

  if (uScratchAmount > 0.01) {
    float s1Pos = fract(hash11(floor(tFrame * 0.25) + 3.1) * 0.7 + 0.15);
    float s2Pos = fract(hash11(floor(tFrame * 0.5) + 11.7) * 0.8 + 0.1);
    float line1 = smoothstep(0.0022, 0.0, abs(uv.x - s1Pos)) * step(0.45, hash11(tFrame + 1.0));
    float line2 = smoothstep(0.0014, 0.0, abs(uv.x - s2Pos)) * step(0.35, hash11(tFrame + 5.0));
    col = mix(col, vec3(0.95, 0.90, 0.78), (line1 * 0.45 + line2 * 0.30) * uScratchAmount);
    vec2 dustCell = floor(uv * 28.0);
    float dustSeed = hash21(dustCell + tFrame * 3.7);
    if (dustSeed > 0.9965) {
      float dDist = length(fract(uv * 28.0) - 0.5);
      col *= mix(1.0, 0.25, smoothstep(0.24, 0.08, dDist) * uScratchAmount);
    }
  }

  if (uFlicker > 0.001) {
    float flk = 1.0 + (hash11(tFrame * 4.3 + 2.1) - 0.5) * uFlicker * 0.35;
    col *= flk;
  }

  col *= clamp(1.0 - r2 * 0.65, 0.35, 1.0);

  if (uGateMask > 0.01) {
    vec2 p = abs(vUv - 0.5) * 2.0;
    vec2 b = vec2(0.92, 0.90);
    float rad = 0.09;
    vec2 q = max(p - (b - rad), 0.0);
    float sdf = length(q) - rad;
    float mask = 1.0 - smoothstep(-0.012, 0.015, sdf);
    col = mix(col, col * mask, uGateMask);
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
