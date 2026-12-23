#version 300 es
precision highp float;

/*
  Temporal Video & LCD Response Shader (GLSL ES 3.00)
  Reads historical frames from TemporalRingBuffer (uPrevTex1..uPrevTex3):
  - mode 0 (step_frame): Hard frame hold cadence (handled upstream in TemporalRingBuffer; pass-through here)
  - mode 1 (interlace_480i): Authentic 480i even/odd field scanline interlacing (comb tearing on motion)
  - mode 2 (ghosting): Authentic GBA / 90s LCD pixel response decay persistence
  - mode 3 (interlace_ghost): Combined 480i interlacing + slight phosphor/sensor trail
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform sampler2D uPrevTex1;
uniform sampler2D uPrevTex2;
uniform sampler2D uPrevTex3;
uniform vec2 uOutputSize;
uniform int uHasHistory;
uniform int uFrameIndex;

// 0 = step_frame, 1 = interlace_480i, 2 = ghosting, 3 = interlace_ghost
uniform int uMode;
uniform float uGhostDecay;        // 0.0..0.85 LCD persistence ratio
uniform float uInterlaceStrength; // 0.0..1.0 480i field weave strength
uniform float uFieldLines;        // 240..576 virtual field line density (default 480)
uniform int uFlipFieldParity;     // 0 = top-field-first, 1 = bottom-field-first

void main() {
  vec4 curr = texture(uInputTex, vUv);
  if (uHasHistory == 0 || uMode == 0) {
    fragColor = curr;
    return;
  }

  vec3 prev1 = texture(uPrevTex1, vUv).rgb;
  vec3 prev2 = texture(uPrevTex2, vUv).rgb;
  vec3 prev3 = texture(uPrevTex3, vUv).rgb;

  vec3 outRgb = curr.rgb;

  if (uMode == 1 || uMode == 3) {
    // Authentic 480i two-field interlace weave: alternate lines pull from previous field
    float lines = clamp(uFieldLines, 120.0, 576.0);
    int scanRow = int(floor(vUv.y * lines));
    int parity = (uFrameIndex + uFlipFieldParity) & 1;
    bool isPrevFieldRow = ((scanRow & 1) == parity);
    if (isPrevFieldRow) {
      outRgb = mix(curr.rgb, prev1, clamp(uInterlaceStrength, 0.0, 1.0));
    }
  }

  if (uMode == 2 || uMode == 3) {
    // Exponential LCD / slow-phosphor response persistence across 3 history taps
    float d = clamp(uGhostDecay, 0.0, 0.85);
    float w0 = 1.0;
    float w1 = d;
    float w2 = d * d * 0.72;
    float w3 = d * d * d * 0.48;
    float wSum = w0 + w1 + w2 + w3;
    vec3 ghosted = (outRgb * w0 + prev1 * w1 + prev2 * w2 + prev3 * w3) / wSum;
    outRgb = ghosted;
  }

  fragColor = vec4(clamp(outRgb, 0.0, 1.0), curr.a);
}
