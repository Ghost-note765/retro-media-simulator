#version 300 es
precision highp float;

// E-Ink Electrophoretic Electronic Paper Display (Kindle / Sony PRS).
// 16-level matte grayscale with ordered micro-capsule dithering, matte paper grain,
// low reflective black level, and subtle page-turn ghosting impression.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform float uWarmLight;   // 0..1 Kindle Oasis warm frontlight
uniform float uGhosting;    // 0..0.5 subtle previous-page ghost impression
uniform float uPaperGrain;  // 0..0.6 electrophoretic micro-capsule texture
uniform float uContrast;    // 0.7..1.6
uniform float uDither;      // 0..1.2

float bayer4(vec2 p) {
  int x = int(mod(p.x, 4.0));
  int y = int(mod(p.y, 4.0));
  int m[16] = int[16](0,8,2,10, 12,4,14,6, 3,11,1,9, 15,7,13,5);
  return (float(m[y * 4 + x]) + 0.5) / 16.0 - 0.5;
}

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 src = texture(uInputTex, vUv).rgb;
  float luma = dot(src, vec3(0.299, 0.587, 0.114));
  luma = clamp((luma - 0.5) * uContrast + 0.5, 0.0, 1.0);

  // Subtle horizontal/shifted faint ghosting reminiscent of partial E-Ink refresh
  if (uGhosting > 0.01) {
    vec2 gUv = clamp(vec2(1.0 - vUv.x, vUv.y) * 0.94 + 0.03, 0.0, 1.0);
    float gLuma = dot(texture(uInputTex, gUv).rgb, vec3(0.299, 0.587, 0.114));
    luma = mix(luma, mix(luma, gLuma, 0.16), uGhosting);
  }

  vec2 px = floor(vUv * uOutputSize);
  float d = bayer4(px) * 0.095 * uDither;
  // Quantize to 16 E-Ink electrophoretic levels (4-bit grayscale)
  float q = floor(clamp(luma + d, 0.0, 1.0) * 15.999) / 15.0;

  // Matte reflective E-Ink paper tone (blacks are dark charcoal, whites are warm/cool matte grey)
  vec3 paperCool = vec3(0.84, 0.85, 0.83);
  vec3 paperWarm = vec3(0.90, 0.85, 0.74);
  vec3 inkDark   = vec3(0.145, 0.150, 0.155);
  vec3 paper = mix(paperCool, paperWarm, uWarmLight);

  float capsule = (hash21(px) - 0.5) * 0.055 * uPaperGrain;
  vec3 col = mix(inkDark, paper, q) + capsule;

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
