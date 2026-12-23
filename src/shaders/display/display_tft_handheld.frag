#version 300 es
precision highp float;

// 2004-2006 Backlit Handheld TFT LCD (Nintendo DS / Sony PSP / Early Laptop TFT).
// Clean deterministic fine-pitch backlit TFT pixel mesh inspired by MIT sinedied/perfect-retroshaders
// (avoiding GPL-modified lcd1x forks). Crisp NEAREST source sampling with subtle thin inter-pixel gaps,
// RGB vertical subpixel phosphor stripes, and authentic backlit panel colorimetry.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;

// 0 = Nintendo DS Lite (2006 crisp cool backlit), 1 = Sony PSP-1000 (2005 vibrant glossy TFT), 2 = 2003 Laptop TFT (narrow viewing angle)
uniform int uPanelProfile;
uniform float uGridStrength;   // 0..0.65 fine thin black matrix grid
uniform float uSubpixelMix;    // 0..0.65 RGB subpixel stripe prominence
uniform float uBacklightBoost; // 0.85..1.25 panel brightness compensation
uniform float uResponseContrast; // 0.8..1.3 backlit TFT contrast punch

vec3 applyPanelProfile(vec3 c, int profile) {
  if (profile == 0) {
    // NDS Lite backlit TFT: bright, crisp, clean slightly cool white point
    const mat3 ndsMat = mat3(
      vec3(0.98, 0.01, 0.00),
      vec3(0.01, 1.00, 0.01),
      vec3(0.00, 0.02, 1.04)
    );
    return clamp(ndsMat * c, 0.0, 1.0);
  }
  if (profile == 1) {
    // Sony PSP-1000 Sharp ASV backlit TFT: punchy vivid saturation, deep contrast
    vec3 luma = vec3(dot(c, vec3(0.299, 0.587, 0.114)));
    vec3 vivid = mix(luma, c, 1.12);
    return clamp(pow(max(vivid, vec3(0.0)), vec3(1.06)), 0.0, 1.0);
  }
  // 2003 6-bit TN Laptop TFT: lifted black floor, slightly washed upper-mid contrast
  vec3 tn = c * 0.92 + vec3(0.032, 0.035, 0.044);
  return clamp(tn, 0.0, 1.0);
}

void main() {
  vec2 gridCoord = vUv * uInputSize;
  vec2 cellIdx = floor(gridCoord);
  vec2 cellUv = fract(gridCoord);
  vec2 sampleUv = (cellIdx + 0.5) / max(uInputSize, vec2(1.0));

  vec4 src = texture(uInputTex, sampleUv);
  vec3 color = applyPanelProfile(clamp(src.rgb, 0.0, 1.0), uPanelProfile);

  // Subtle backlit contrast & brightness compensation
  color = clamp((color - 0.5) * uResponseContrast + 0.5, 0.0, 1.0) * uBacklightBoost;

  vec2 pxPerCell = uOutputSize / max(uInputSize, vec2(1.0));
  float minCellPx = min(pxPerCell.x, pxPerCell.y);

  // Fine RGB subpixel vertical triad (much finer and cleaner than chunky LCD3x)
  if (minCellPx >= 2.0 && uSubpixelMix > 0.001) {
    float subX = cellUv.x * 3.0;
    vec3 triad = vec3(
      smoothstep(1.05, 0.65, abs(subX - 0.5)),
      smoothstep(1.05, 0.65, abs(subX - 1.5)),
      smoothstep(1.05, 0.65, abs(subX - 2.5))
    );
    // Normalize triad energy so overall brightness stays balanced
    vec3 subMask = mix(vec3(1.0), triad * 0.92 + 0.38, uSubpixelMix * 0.55);
    color *= subMask;
  }

  // Thin crisp dark TFT transistor grid lines (1px equivalent border)
  if (minCellPx >= 2.0 && uGridStrength > 0.001) {
    float lineW = clamp(1.0 / max(minCellPx, 2.0), 0.12, 0.28);
    float edgeX = smoothstep(1.0 - lineW, 1.0, cellUv.x);
    float edgeY = smoothstep(1.0 - lineW, 1.0, cellUv.y);
    float gridMask = max(edgeX, edgeY);
    color *= (1.0 - gridMask * uGridStrength * 0.72);
  }

  fragColor = vec4(clamp(color, 0.0, 1.0), src.a);
}
