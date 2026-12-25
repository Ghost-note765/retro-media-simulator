#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform float uFadeLift;
uniform float uShadowTeal;
uniform float uHighlightCream;
uniform float uLensSoftness;
uniform int uBorderFrame;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 uv = vUv;
  if (uBorderFrame == 1) {
    float side = 0.055;
    float top = 0.055;
    float bottom = 0.175;
    if (uv.x < side || uv.x > 1.0 - side || uv.y < top || uv.y > 1.0 - bottom) {
      float paperNoise = (hash21(floor(vUv * uOutputSize * 0.5)) - 0.5) * 0.022;
      vec3 paper = vec3(0.955, 0.942, 0.912) + paperNoise;
      vec2 boxMin = vec2(side, top);
      vec2 boxMax = vec2(1.0 - side, 1.0 - bottom);
      vec2 clamped = clamp(uv, boxMin, boxMax);
      float outerDist = length(uv - clamped);
      paper *= mix(0.90, 1.0, smoothstep(0.0, 0.010, outerDist));
      fragColor = vec4(clamp(paper, 0.0, 1.0), 1.0);
      return;
    }
    uv = vec2(
      (uv.x - side) / (1.0 - 2.0 * side),
      (uv.y - top) / (1.0 - top - bottom)
    );
  }

  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  vec2 centered = uv - 0.5;
  float r2 = dot(centered, centered);

  vec3 base = texture(uInputTex, clamp(uv, 0.0, 1.0)).rgb;
  vec3 soft = (
    texture(uInputTex, clamp(uv + vec2(texel.x * 1.4, 0.0), 0.0, 1.0)).rgb +
    texture(uInputTex, clamp(uv - vec2(texel.x * 1.4, 0.0), 0.0, 1.0)).rgb +
    texture(uInputTex, clamp(uv + vec2(0.0, texel.y * 1.4), 0.0, 1.0)).rgb +
    texture(uInputTex, clamp(uv - vec2(0.0, texel.y * 1.4), 0.0, 1.0)).rgb
  ) * 0.25;
  vec3 col = mix(base, soft, clamp(r2 * 1.3 * uLensSoftness, 0.0, 0.65));

  col = mix(col, col * col * (3.0 - 2.0 * col), 0.35);
  float luma = dot(col, vec3(0.299, 0.587, 0.114));

  vec3 shadowShift = vec3(0.02, 0.085, 0.075) * uShadowTeal * (1.0 - smoothstep(0.0, 0.65, luma));
  vec3 hiShift = vec3(0.07, 0.045, -0.045) * uHighlightCream * smoothstep(0.35, 1.0, luma);
  col = col * (1.0 - uFadeLift * 0.45) + vec3(uFadeLift * 0.22) + shadowShift + hiShift;

  float chemWave = sin(uv.x * 5.0 + uv.y * 3.0) * 0.012;
  float grain = (hash21(floor(uv * uOutputSize * 0.75)) - 0.5) * 0.045;
  col += chemWave + grain;

  col *= clamp(1.0 - r2 * (0.45 + 0.55 * uLensSoftness), 0.48, 1.0);
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
