#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

uniform int uPhosphorType;
uniform float uCurvature;
uniform float uScanlines;
uniform float uBloom;
uniform float uContrast;
uniform int uAnimated;

vec2 curveUv(vec2 uv, float amt) {
  vec2 c = uv * 2.0 - 1.0;
  vec2 off = abs(c.yx) / max(0.001, 5.2 - amt * 2.8);
  c = c + c * off * off;
  return c * 0.5 + 0.5;
}

float sampleLuma(vec2 uv) {
  vec3 rgb = texture(uInputTex, clamp(uv, 0.0, 1.0)).rgb;
  return dot(rgb, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec2 uv = uCurvature > 0.001 ? curveUv(vUv, uCurvature) : vUv;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    fragColor = vec4(0.015, 0.018, 0.016, 1.0);
    return;
  }

  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  float c = sampleLuma(uv);
  float trail =
    sampleLuma(uv - vec2(texel.x * 1.5, 0.0)) * 0.35 +
    sampleLuma(uv - vec2(texel.x * 3.0, 0.0)) * 0.20 +
    sampleLuma(uv + vec2(texel.x * 1.5, 0.0)) * 0.25 +
    sampleLuma(uv + vec2(0.0, texel.y)) * 0.10 +
    sampleLuma(uv - vec2(0.0, texel.y)) * 0.10;

  float val = clamp((c - 0.5) * uContrast + 0.5, 0.0, 1.0);
  float glow = clamp(trail * uBloom * 0.85, 0.0, 1.0);

  float lineFreq = max(120.0, min(uInputSize.y, 360.0));
  float scan = 1.0 - uScanlines * (0.42 + 0.42 * sin(uv.y * lineFreq * 6.2831853));

  float roll = 1.0;
  if (uAnimated == 1) {
    float bar = smoothstep(0.0, 0.18, abs(fract(uv.y - uTime * 0.22) - 0.5));
    roll = mix(1.16, 0.96, bar) * (0.985 + 0.015 * sin(uTime * 37.0));
  }

  float intensity = (val * scan + glow * 0.55) * roll;

  vec3 bgTint, midCol, hiCol;
  if (uPhosphorType == 0) {
    bgTint = vec3(0.012, 0.036, 0.016);
    midCol = vec3(0.14, 0.92, 0.34);
    hiCol  = vec3(0.76, 1.00, 0.82);
  } else if (uPhosphorType == 1) {
    bgTint = vec3(0.035, 0.018, 0.006);
    midCol = vec3(1.00, 0.62, 0.10);
    hiCol  = vec3(1.00, 0.92, 0.62);
  } else if (uPhosphorType == 2) {
    bgTint = vec3(0.022, 0.026, 0.032);
    midCol = vec3(0.78, 0.85, 0.94);
    hiCol  = vec3(0.98, 0.99, 1.00);
  } else {
    bgTint = vec3(0.010, 0.028, 0.038);
    midCol = vec3(0.14, 0.84, 0.96);
    hiCol  = vec3(0.80, 0.98, 1.00);
  }

  vec3 col = mix(bgTint, midCol, clamp(intensity, 0.0, 1.0));
  col = mix(col, hiCol, smoothstep(0.68, 1.25, intensity));

  vec2 edge = uv * (1.0 - uv);
  float vig = pow(clamp(edge.x * edge.y * 18.0, 0.0, 1.0), 0.28);
  col *= mix(0.45, 1.0, vig);

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
