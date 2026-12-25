#version 300 es
precision highp float;

// Sony PVM / Trinitron Broadcast Monitor inspired by Hyllian's CRT-Hyllian (MIT License).
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform float uScanlineStrength;
uniform float uBeamWidth;
uniform float uApertureMask;
uniform float uSharpness;
uniform float uPhosphorGlow;
uniform float uVignette;

vec3 sampleSharpH(vec2 uv, float sharpness) {
  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  vec3 c0 = texture(uInputTex, clamp(uv - vec2(texel.x, 0.0), 0.0, 1.0)).rgb;
  vec3 c1 = texture(uInputTex, clamp(uv, 0.0, 1.0)).rgb;
  vec3 c2 = texture(uInputTex, clamp(uv + vec2(texel.x, 0.0), 0.0, 1.0)).rgb;
  vec3 sharp = c1 * (1.0 + 0.55 * sharpness) - (c0 + c2) * (0.275 * sharpness);
  vec3 lo = min(min(c0, c1), c2);
  vec3 hi = max(max(c0, c1), c2);
  return clamp(sharp, lo, hi);
}

void main() {
  vec3 col = sampleSharpH(vUv, uSharpness);
  vec3 lin = pow(max(col, vec3(0.0)), vec3(2.2));

  float srcY = vUv.y * uInputSize.y;
  float dist = abs(fract(srcY) - 0.5) * 2.0;
  float luma = dot(lin, vec3(0.2126, 0.7152, 0.0722));
  float width = mix(0.45, 1.15, clamp(luma, 0.0, 1.0)) * max(0.35, uBeamWidth);
  float beam = exp(-dist * dist * (3.2 / max(0.18, width * width)));
  float scan = mix(1.0, mix(1.0 - uScanlineStrength, 1.18, beam), uScanlineStrength);

  float px = mod(floor(gl_FragCoord.x), 3.0);
  vec3 grille = vec3(1.0 - uApertureMask * 0.55);
  if (px < 0.5) grille.r = 1.0 + uApertureMask * 0.32;
  else if (px < 1.5) grille.g = 1.0 + uApertureMask * 0.32;
  else grille.b = 1.0 + uApertureMask * 0.32;

  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  vec3 blur = (
    texture(uInputTex, clamp(vUv + vec2(texel.x, 0.0), 0.0, 1.0)).rgb +
    texture(uInputTex, clamp(vUv - vec2(texel.x, 0.0), 0.0, 1.0)).rgb +
    texture(uInputTex, clamp(vUv + vec2(0.0, texel.y), 0.0, 1.0)).rgb +
    texture(uInputTex, clamp(vUv - vec2(0.0, texel.y), 0.0, 1.0)).rgb
  ) * 0.25;
  vec3 blurLin = pow(max(blur, vec3(0.0)), vec3(2.2));
  vec3 outLin = lin * scan * grille + blurLin * (uPhosphorGlow * 0.38);

  vec2 d = (vUv - 0.5) * 2.0;
  float vig = 1.0 - uVignette * 0.42 * dot(d, d);
  outLin *= clamp(vig, 0.35, 1.0);

  vec3 srgb = pow(max(outLin, vec3(0.0)), vec3(1.0 / 2.15));
  fragColor = vec4(clamp(srgb, 0.0, 1.0), 1.0);
}
