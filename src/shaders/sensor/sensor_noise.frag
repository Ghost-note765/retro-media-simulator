#version 300 es
precision highp float;

// 2000s CCD / early CMOS sensor model:
// Independent luma & chroma shot/read noise, selectable hardware white-balance/color matrix
// (zero default global yellow), CCD hard highlight clipping, and digital edge-halo sharpening.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

uniform float uLumaNoise;
uniform float uChromaNoise;
uniform float uHighlightClip;
uniform float uEdgeSharpen;
uniform float uGrainSize;
// 0 = Neutral (identity), 1 = 2003 CCD (cool clean), 2 = 2006 Flip CMOS (cyan-shadow low DR), 3 = MiniDV 3CCD, 4 = 1999 USB 1.1 WebCam CMOS
uniform int uColorProfile;
uniform int uAnimatedNoise;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 hash32(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yzz) * p3.zyx);
}

vec3 applyDeviceMatrix(vec3 c, int profile) {
  if (profile == 1) {
    // 2003 compact CCD: crisp cool highlight, slight cyan/blue shadow lift, punchy green
    const mat3 ccd2003 = mat3(
      vec3(1.03, -0.02, -0.01),
      vec3(-0.02, 1.05, 0.01),
      vec3(0.01, 0.02, 1.07)
    );
    vec3 outC = ccd2003 * c;
    // Slight CCD toe contrast without yellowing
    outC = mix(outC, smoothstep(0.01, 0.99, outC), 0.18);
    return outC;
  }
  if (profile == 2) {
    // 2006 flip-phone CMOS: narrow dynamic range, cool-green shadow cast, muted red
    const mat3 cmos2006 = mat3(
      vec3(0.94, 0.04, 0.02),
      vec3(-0.02, 1.03, 0.04),
      vec3(0.02, 0.06, 0.96)
    );
    vec3 outC = cmos2006 * c;
    outC = (outC - 0.5) * 1.12 + 0.5;
    outC += vec3(0.0, 0.012, 0.018) * (1.0 - dot(c, vec3(0.299, 0.587, 0.114)));
    return outC;
  }
  if (profile == 3) {
    // MiniDV 3CCD camcorder: crisp broadcast Rec.601 separation, slightly cool whites
    const mat3 minidv = mat3(
      vec3(1.04, -0.03, 0.00),
      vec3(-0.01, 1.02, -0.01),
      vec3(0.00, 0.02, 1.05)
    );
    return minidv * c;
  }
  if (profile == 4) {
    // 1999 cheap USB 1.1 WebCam CMOS (QQ/MSN cam): cramped DR, harsh highlight blow-out, cold purple-blue dark current
    const mat3 webcam99 = mat3(
      vec3(0.92, 0.05, 0.04),
      vec3(0.01, 0.91, 0.05),
      vec3(0.06, 0.05, 0.99)
    );
    vec3 outC = webcam99 * c;
    outC = (outC - 0.48) * 1.24 + 0.48;
    float darkMask = pow(1.0 - clamp(dot(c, vec3(0.299, 0.587, 0.114)), 0.0, 1.0), 1.8);
    outC += vec3(0.038, 0.010, 0.052) * darkMask;
    return outC;
  }
  return c;
}

void main() {
  vec4 src = texture(uInputTex, vUv);
  vec3 c = src.rgb;

  // Classic early digital camera ISP sharpening halo (Laplacian, NOT blur)
  if (uEdgeSharpen > 0.001) {
    vec2 px = 1.0 / max(uInputSize, vec2(1.0));
    vec3 n = texture(uInputTex, clamp(vUv + vec2(0.0, -px.y), 0.0, 1.0)).rgb;
    vec3 s = texture(uInputTex, clamp(vUv + vec2(0.0,  px.y), 0.0, 1.0)).rgb;
    vec3 w = texture(uInputTex, clamp(vUv + vec2(-px.x, 0.0), 0.0, 1.0)).rgb;
    vec3 e = texture(uInputTex, clamp(vUv + vec2( px.x, 0.0), 0.0, 1.0)).rgb;
    vec3 lap = 4.0 * c - (n + s + w + e);
    c += lap * (uEdgeSharpen * 0.42);
  }

  c = applyDeviceMatrix(max(c, vec3(0.0)), uColorProfile);

  // CCD highlight hard-clipping knee (early small-well sensors clip abruptly into pure white)
  float clipPt = clamp(uHighlightClip, 0.55, 1.0);
  if (clipPt < 0.999) {
    c = c / clipPt;
    float peak = max(c.r, max(c.g, c.b));
    if (peak > 1.0) {
      // Desaturate blown-out CCD highlights toward hard white
      float excess = clamp((peak - 1.0) * 2.5, 0.0, 1.0);
      c = mix(min(c, vec3(1.0)), vec3(1.0), excess * 0.75);
    }
  }

  // Deterministic sensor read + shot noise (stronger in shadows, separate luma/chroma)
  vec2 grainCoord = floor((vUv * uOutputSize) / max(1.0, uGrainSize));
  float tSeed = (uAnimatedNoise == 1) ? floor(uTime * 15.0) * 17.31 : 0.0;
  vec2 seedCoord = grainCoord + vec2(tSeed, tSeed * 0.61);

  float luma = dot(clamp(c, 0.0, 1.0), vec3(0.299, 0.587, 0.114));
  float shadowWeight = mix(1.35, 0.55, luma);

  if (uLumaNoise > 0.001) {
    float n1 = hash12(seedCoord) + hash12(seedCoord + vec2(19.19, 7.31)) - 1.0;
    c += vec3(n1 * uLumaNoise * 0.28 * shadowWeight);
  }

  if (uChromaNoise > 0.001) {
    // Coarser 2x chroma noise patches typical of Bayer demosaicing on noisy CCD/CMOS
    vec2 chromaCoord = floor(grainCoord * 0.5) + vec2(tSeed * 1.13, tSeed * 0.37);
    vec3 cn = hash32(chromaCoord) - 0.5;
    float cnLuma = dot(cn, vec3(0.299, 0.587, 0.114));
    vec3 pureChroma = cn - vec3(cnLuma);
    c += pureChroma * (uChromaNoise * 0.45 * shadowWeight);
  }

  fragColor = vec4(clamp(c, 0.0, 1.0), src.a);
}
