#version 300 es
precision highp float;

/*
  Analog Tape Scanline Glitch & Color Drift
  Ported to GLSL ES 3.00 from Keijiro Takahashi's KinoGlitch / AnalogGlitch.shader (MIT)
  https://github.com/keijiro/KinoGlitch
  - _ScanLineJitter: per-scanline horizontal tearing above threshold
  - _VerticalJump: intermittent vertical sync roll/slip
  - _HorizontalShake: frame-wide horizontal head wobble
  - _ColorDrift: sinusoidal RGB/chroma phase lag
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform float uTime;

uniform float uScanLineJitter;  // 0.0..1.0 horizontal scanline tear
uniform float uColorDrift;      // 0.0..1.0 chroma channel lag drift
uniform float uVerticalJump;    // 0.0..1.0 vertical sync slip
uniform float uHorizontalShake; // 0.0..1.0 whole-frame horizontal jitter
uniform float uSeed;            // 0..100 deterministic static preview phase
uniform int uAnimated;          // 0 or 1

float nrand(float x, float y) {
  return fract(sin(dot(vec2(x, y), vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  float t = (uAnimated == 1) ? uTime : (uSeed * 0.37 + 1.25);
  float u = vUv.x;
  float v = vUv.y;

  // Match KinoGlitch AnalogGlitch.cs parameter mapping
  float slThresh = clamp(1.0 - uScanLineJitter * 1.2, 0.0, 1.0);
  float slDisp = 0.002 + pow(uScanLineJitter, 3.0) * 0.055;

  // Quantize vertical coordinate to ~360 analog TV lines for authentic horizontal ribbon tears
  float vLine = floor(v * 360.0) / 360.0;
  float jitter = nrand(vLine, fract(t * 0.35)) * 2.0 - 1.0;
  jitter *= step(slThresh, abs(jitter)) * slDisp;

  // Vertical sync jump
  float jumpTime = t * uVerticalJump * 11.3;
  float jump = mix(v, fract(v + jumpTime), uVerticalJump * 0.65);

  // Horizontal whole-frame tape head shake
  float shake = (nrand(fract(t * 1.7), 2.0) - 0.5) * (uHorizontalShake * 0.06);

  // Sinusoidal color drift
  float driftAmt = uColorDrift * 0.04;
  float driftPhase = t * 6.06;
  float drift = sin(jump * 6.2831853 + driftPhase) * driftAmt;

  vec2 uv1 = vec2(fract(u + jitter + shake), clamp(jump, 0.0, 1.0));
  vec2 uv2 = vec2(fract(u + jitter + shake + drift), clamp(jump, 0.0, 1.0));

  vec4 src1 = texture(uInputTex, uv1);
  vec4 src2 = texture(uInputTex, uv2);

  // Authentic KinoGlitch YIQ-like chroma phase shift (R/B stay locked, G drifts, plus faint B counterweight)
  vec2 uv3 = vec2(fract(u + jitter + shake - drift * 0.45), clamp(jump, 0.0, 1.0));
  vec4 src3 = texture(uInputTex, uv3);

  fragColor = vec4(src1.r, src2.g, mix(src1.b, src3.b, 0.45), src1.a);
}
