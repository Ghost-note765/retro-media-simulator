#version 300 es
precision highp float;

// 1990s 15-inch PC VGA CRT Monitor (480p line-doubled fine scanlines, crisp shadow dot trio,
// slight dome glass curvature, clean 6500K-9300K computer monitor white balance).
// Inspired by aduffey/crt-beans VGA monitor preset (MIT License).
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform float uLineCount;       // 360..600 VGA scanline density
uniform float uScanlineDepth;   // 0..0.65 fine 480p scanlines
uniform float uDotPitchMask;    // 0..0.45 0.28mm fine dot-pitch shadow mask
uniform float uCurvature;       // 0..0.45 subtle 15-inch PC monitor glass curve
uniform float uCoolWhitePoint;  // 0..1 9300K computer CRT crisp blue-white cast
uniform float uHalation;        // 0..0.5 subtle glass internal reflection glow

vec2 vgaCurve(vec2 uv, float amt) {
  vec2 c = uv * 2.0 - 1.0;
  vec2 off = abs(c.yx) / max(0.001, 6.4 - amt * 3.4);
  c = c + c * off * off;
  return c * 0.5 + 0.5;
}

void main() {
  vec2 uv = uCurvature > 0.001 ? vgaCurve(vUv, uCurvature) : vUv;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    fragColor = vec4(0.04, 0.045, 0.052, 1.0);
    return;
  }

  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  // Subtle RGB gun misconvergence at screen corners
  vec2 d = uv - 0.5;
  float r2 = dot(d, d);
  vec2 conv = vec2(texel.x * (0.25 + r2 * 1.4), 0.0);
  vec3 col;
  col.r = texture(uInputTex, clamp(uv + conv, 0.0, 1.0)).r;
  col.g = texture(uInputTex, clamp(uv, 0.0, 1.0)).g;
  col.b = texture(uInputTex, clamp(uv - conv, 0.0, 1.0)).b;

  vec3 lin = pow(max(col, vec3(0.0)), vec3(2.25));

  // Fine 480p VGA progressive scanline beam
  float luma = dot(lin, vec3(0.2126, 0.7152, 0.0722));
  float phase = abs(fract(uv.y * uLineCount) - 0.5) * 2.0;
  float beamW = mix(0.62, 1.18, clamp(luma, 0.0, 1.0));
  float scan = mix(1.0, mix(1.0 - uScanlineDepth, 1.08, exp(-phase * phase * (2.4 / (beamW * beamW)))), uScanlineDepth);

  // Fine 0.28mm staggered shadow mask triad
  vec2 sp = floor(gl_FragCoord.xy);
  float stagger = mod(sp.y, 2.0) * 1.5;
  float triad = mod(sp.x + stagger, 3.0);
  vec3 mask = vec3(1.0 - uDotPitchMask * 0.42);
  if (triad < 1.0) mask.r = 1.0 + uDotPitchMask * 0.22;
  else if (triad < 2.0) mask.g = 1.0 + uDotPitchMask * 0.22;
  else mask.b = 1.0 + uDotPitchMask * 0.22;

  // Soft monitor glass halation
  vec3 glow = (
    texture(uInputTex, clamp(uv + vec2(texel.x * 2.0, 0.0), 0.0, 1.0)).rgb +
    texture(uInputTex, clamp(uv - vec2(texel.x * 2.0, 0.0), 0.0, 1.0)).rgb +
    texture(uInputTex, clamp(uv + vec2(0.0, texel.y * 2.0), 0.0, 1.0)).rgb +
    texture(uInputTex, clamp(uv - vec2(0.0, texel.y * 2.0), 0.0, 1.0)).rgb
  ) * 0.25;
  vec3 outLin = lin * scan * mask + pow(max(glow, vec3(0.0)), vec3(2.2)) * (uHalation * 0.26);

  // 9300K cool office PC CRT white point
  vec3 wp = mix(vec3(1.0), vec3(0.95, 0.99, 1.08), uCoolWhitePoint);
  outLin *= wp;

  // Edge glass darkening
  vec2 edge = uv * (1.0 - uv);
  float vig = pow(clamp(edge.x * edge.y * 24.0, 0.0, 1.0), 0.16);
  outLin *= mix(0.62, 1.0, vig);

  fragColor = vec4(clamp(pow(max(outLin, vec3(0.0)), vec3(1.0 / 2.2)), 0.0, 1.0), 1.0);
}
