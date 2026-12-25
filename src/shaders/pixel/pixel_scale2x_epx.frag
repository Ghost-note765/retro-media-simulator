#version 300 es
precision highp float;

/*
  Scale2x / AdvMAME2x (EPX) & Scale3x Crisp Pixel-Art Diagonal Scaler (1992 / 2001)
  Public algorithms by Eric Johnston (EPX) & Andrea Mazzoleni (Scale2x / Scale3x)
  - Zero Gaussian blur: strictly selects exact neighbor texels to smooth stair-stepped diagonals
  - Adjustable perceptual color tolerance allows working on both pure palettes and low-res photos
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;

uniform int uScaleMode;    // 0=Scale2x / EPX (2x2), 1=Scale3x (3x3)
uniform float uTolerance;  // 0.0..0.35 color-equality threshold for matching diagonal edges

bool eqColor(vec3 a, vec3 b, float tol) {
  // YUV-weighted perceptual distance (classic xBR/Scale2x luminance-aware match)
  vec3 d = abs(a - b);
  float y = dot(d, vec3(0.299, 0.587, 0.114));
  float u = abs((a.b - a.g) - (b.b - b.g)) * 0.25;
  float v = abs((a.r - a.g) - (b.r - b.g)) * 0.30;
  return (y + u + v) <= tol;
}

vec3 fetchPx(vec2 coord) {
  vec2 clamped = clamp(coord, vec2(0.0), uInputSize - vec2(1.0));
  return texture(uInputTex, (clamped + 0.5) / uInputSize).rgb;
}

void main() {
  vec2 texPos = vUv * uInputSize;
  vec2 basePx = floor(texPos);
  vec2 sub = fract(texPos);

  vec3 A = fetchPx(basePx + vec2(-1.0, -1.0));
  vec3 B = fetchPx(basePx + vec2( 0.0, -1.0));
  vec3 C = fetchPx(basePx + vec2( 1.0, -1.0));
  vec3 D = fetchPx(basePx + vec2(-1.0,  0.0));
  vec3 E = fetchPx(basePx);
  vec3 F = fetchPx(basePx + vec2( 1.0,  0.0));
  vec3 G = fetchPx(basePx + vec2(-1.0,  1.0));
  vec3 H = fetchPx(basePx + vec2( 0.0,  1.0));
  vec3 I = fetchPx(basePx + vec2( 1.0,  1.0));

  float tol = max(0.002, uTolerance);
  bool bEqH = eqColor(B, H, tol);
  bool dEqF = eqColor(D, F, tol);

  vec3 res = E;

  if (!bEqH && !dEqF) {
    bool dEqB = eqColor(D, B, tol);
    bool bEqF = eqColor(B, F, tol);
    bool dEqH = eqColor(D, H, tol);
    bool hEqF = eqColor(H, F, tol);

    if (uScaleMode == 0) {
      // Scale2x / EPX (2x2 quadrant selection)
      if (sub.y < 0.5) {
        if (sub.x < 0.5) {
          if (dEqB) res = D;
        } else {
          if (bEqF) res = F;
        }
      } else {
        if (sub.x < 0.5) {
          if (dEqH) res = D;
        } else {
          if (hEqF) res = F;
        }
      }
    } else {
      // Scale3x (3x3 subpixel grid — Andrea Mazzoleni exact 9-cell rule)
      int ix = (sub.x < 0.333333) ? 0 : ((sub.x < 0.666667) ? 1 : 2);
      int iy = (sub.y < 0.333333) ? 0 : ((sub.y < 0.666667) ? 1 : 2);

      if (iy == 0 && ix == 0) {
        if (dEqB) res = D;
      } else if (iy == 0 && ix == 1) {
        if ((dEqB && !eqColor(E, C, tol)) || (bEqF && !eqColor(E, A, tol))) res = B;
      } else if (iy == 0 && ix == 2) {
        if (bEqF) res = F;
      } else if (iy == 1 && ix == 0) {
        if ((dEqB && !eqColor(E, G, tol)) || (dEqH && !eqColor(E, A, tol))) res = D;
      } else if (iy == 1 && ix == 2) {
        if ((bEqF && !eqColor(E, I, tol)) || (hEqF && !eqColor(E, C, tol))) res = F;
      } else if (iy == 2 && ix == 0) {
        if (dEqH) res = D;
      } else if (iy == 2 && ix == 1) {
        if ((dEqH && !eqColor(E, I, tol)) || (hEqF && !eqColor(E, G, tol))) res = H;
      } else if (iy == 2 && ix == 2) {
        if (hEqF) res = F;
      }
    }
  }

  fragColor = vec4(res, 1.0);
}
