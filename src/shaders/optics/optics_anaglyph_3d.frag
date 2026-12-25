#version 300 es
precision highp float;

// Classic Red-Cyan Anaglyph 3D Glasses using Eric Dubois least-squares optimized color matrices (PD).
// Produces vivid depth separation while preserving skin tones and avoiding retinal rivalry.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform int uAnaglyphMode; // 0=Dubois Red-Cyan (Balanced), 1=Classic Red-Cyan, 2=ColorCode Amber-Blue
uniform float uSeparation; // 0.002..0.035 horizontal stereo disparity
uniform float uEdgeBoost;  // 0..1 extra depth push on high-contrast foreground
uniform float uVignette;   // 0..0.5

void main() {
  vec3 center = texture(uInputTex, vUv).rgb;
  float luma = dot(center, vec3(0.299, 0.587, 0.114));
  // Subtle depth cue modulation by brightness/foreground contrast
  float sep = uSeparation * mix(1.0, 0.55 + 0.9 * luma, uEdgeBoost);

  vec3 leftCol  = texture(uInputTex, clamp(vUv - vec2(sep, 0.0), 0.0, 1.0)).rgb;
  vec3 rightCol = texture(uInputTex, clamp(vUv + vec2(sep, 0.0), 0.0, 1.0)).rgb;
  vec3 outCol;

  if (uAnaglyphMode == 0) {
    // Eric Dubois (2001) optimized Red-Cyan matrices
    vec3 lProj = vec3(
      0.4561 * leftCol.r + 0.500484 * leftCol.g + 0.176381 * leftCol.b,
     -0.0400822 * leftCol.r - 0.0378246 * leftCol.g - 0.0157589 * leftCol.b,
     -0.0152161 * leftCol.r - 0.0205971 * leftCol.g - 0.00546856 * leftCol.b
    );
    vec3 rProj = vec3(
     -0.0434706 * rightCol.r - 0.0879388 * rightCol.g - 0.00155529 * rightCol.b,
      0.378476 * rightCol.r + 0.73364 * rightCol.g - 0.0184503 * rightCol.b,
     -0.0721527 * rightCol.r - 0.112961 * rightCol.g + 1.2264 * rightCol.b
    );
    outCol = lProj + rProj;
  } else if (uAnaglyphMode == 1) {
    outCol = vec3(leftCol.r, rightCol.g, rightCol.b);
  } else {
    // Amber-Blue ColorCode 3D
    outCol = vec3(leftCol.r * 1.02, leftCol.g * 0.96, rightCol.b * 1.08);
  }

  vec2 d = (vUv - 0.5) * 2.0;
  outCol *= clamp(1.0 - uVignette * 0.38 * dot(d, d), 0.45, 1.0);
  fragColor = vec4(clamp(outCol, 0.0, 1.0), 1.0);
}
