#version 300 es
precision highp float;

// Non-destructive Crop, 90-degree Rotation, and Horizontal/Vertical Flip node.
// Works seamlessly for Photos, Videos, and GIFs across preview and export.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

uniform float uCropX;    // 0..0.95 left fraction
uniform float uCropY;    // 0..0.95 top fraction
uniform float uCropW;    // 0.05..1 width fraction
uniform float uCropH;    // 0.05..1 height fraction
uniform int uRotateDeg;  // 0=0, 1=90CW, 2=180, 3=270CW
uniform int uFlipH;      // 0 or 1
uniform int uFlipV;      // 0 or 1

void main() {
  vec2 uv = vUv;
  if (uFlipH == 1) uv.x = 1.0 - uv.x;
  if (uFlipV == 1) uv.y = 1.0 - uv.y;

  // Inverse clockwise rotation in top-down UV space (vUv.y = 0 at top)
  if (uRotateDeg == 1) {
    uv = vec2(uv.y, 1.0 - uv.x);
  } else if (uRotateDeg == 2) {
    uv = vec2(1.0 - uv.x, 1.0 - uv.y);
  } else if (uRotateDeg == 3) {
    uv = vec2(1.0 - uv.y, uv.x);
  }

  float cx = clamp(uCropX, 0.0, 0.95);
  float cy = clamp(uCropY, 0.0, 0.95);
  float cw = clamp(uCropW, 0.05, 1.0 - cx);
  float ch = clamp(uCropH, 0.05, 1.0 - cy);

  vec2 srcUv = vec2(cx + uv.x * cw, cy + uv.y * ch);
  fragColor = texture(uInputTex, clamp(srcUv, 0.0, 1.0));
}
