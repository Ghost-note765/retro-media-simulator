#version 300 es
precision highp float;

/*
  Standalone Color Grade & Color Card Node
  Decoupled from legacy_shaders/crt_lottes.gdshader apply_color_grade() to comply with
  Red Line #2 (zero default yellow tint) and Red Line #5 (physical parameter decoupling).
  All defaults are strictly neutral identity.
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;

// 0 = Neutral/Custom, 1 = Neon Cyan, 2 = Crimson Dusk, 3 = Cyber Purple, 4 = Retro Amber, 5 = B&W Cinema
uniform int uColorCard;
uniform float uExposure;       // -1.5..1.5, default 0.0
uniform float uContrast;       // 0.5..2.0, default 1.0
uniform float uSaturation;     // 0.0..2.0, default 1.0
uniform float uTemperature;    // -1.0..1.0, default 0.0
uniform float uTint;           // -1.0..1.0, default 0.0
uniform float uHue;            // -180..180, default 0.0
uniform vec3 uColorTint;       // default (1,1,1)
uniform float uTintStrength;   // 0..1, default 0.0
uniform vec3 uShadowTint;      // default (0,0,0)
uniform float uShadowStrength; // 0..1, default 0.0
uniform float uVignette;       // 0..1, default 0.0

vec3 applyGrade(
  vec3 c,
  vec2 uv,
  float exposure,
  float contrast,
  float saturation,
  float temperature,
  float tint,
  float hue,
  vec3 colorTint,
  float tintStrength,
  vec3 shadowTint,
  float shadowStrength,
  float vignette
) {
  float max_ch = max(c.r, max(c.g, c.b));
  c *= exp2(exposure);
  vec3 wb = vec3(
    1.0 + temperature * 0.20 + tint * 0.07,
    1.0 - tint * 0.14,
    1.0 - temperature * 0.20 + tint * 0.07
  );
  c *= max(wb, vec3(0.05));
  if (abs(hue) > 0.01) {
    float a = radians(hue);
    float ca = cos(a);
    float sa = sin(a);
    vec3 k = vec3(0.57735027);
    c = c * ca + cross(k, c) * sa + k * dot(k, c) * (1.0 - ca);
  }
  c = (c - vec3(0.5)) * contrast + vec3(0.5);
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(luma), c, saturation);
  if (tintStrength > 0.001) {
    c = mix(c, c * colorTint, tintStrength);
  }
  if (shadowStrength > 0.001) {
    float non_black = smoothstep(0.002, 0.03, max_ch);
    float invLuma = 1.0 - clamp(luma, 0.0, 1.0);
    float sh = invLuma * invLuma * non_black;
    c += shadowTint * (0.45 * shadowStrength * sh);
  }
  if (vignette > 0.001) {
    vec2 d = uv * 2.0 - 1.0;
    c *= clamp(1.0 - dot(d, d) * 0.42 * vignette, 0.0, 1.0);
  }
  return clamp(c, vec3(0.0), vec3(1.0));
}

void main() {
  vec4 src = texture(uInputTex, vUv);
  vec3 c = src.rgb;

  // Apply optional user-selected color card first, then fine user controls
  if (uColorCard == 1) {
    // 霓虹青 (Neon Cyan)
    c = applyGrade(c, vUv, 0.05, 1.12, 1.18, -0.35, -0.08, 0.0, vec3(0.84, 1.0, 1.05), 0.28, vec3(0.04, 0.24, 0.34), 0.35, 0.18);
  } else if (uColorCard == 2) {
    // 绯红黄昏 (Crimson Dusk)
    c = applyGrade(c, vUv, 0.02, 1.10, 1.15, 0.32, 0.14, -4.0, vec3(1.06, 0.88, 0.84), 0.25, vec3(0.26, 0.06, 0.12), 0.30, 0.22);
  } else if (uColorCard == 3) {
    // 赛博紫 (Cyber Purple)
    c = applyGrade(c, vUv, 0.04, 1.15, 1.22, -0.18, 0.32, 6.0, vec3(0.95, 0.86, 1.08), 0.28, vec3(0.20, 0.06, 0.32), 0.40, 0.24);
  } else if (uColorCard == 4) {
    // 复古琥珀 (Retro Amber — strictly opt-in card, never default)
    c = applyGrade(c, vUv, 0.0, 1.08, 0.92, 0.42, 0.04, 0.0, vec3(1.08, 0.94, 0.78), 0.30, vec3(0.18, 0.10, 0.03), 0.25, 0.20);
  } else if (uColorCard == 5) {
    // 黑白电影 (B&W Cinema)
    c = applyGrade(c, vUv, 0.04, 1.25, 0.0, 0.0, 0.0, 0.0, vec3(1.0), 0.0, vec3(0.0), 0.0, 0.28);
  }

  c = applyGrade(
    c,
    vUv,
    uExposure,
    uContrast,
    uSaturation,
    uTemperature,
    uTint,
    uHue,
    uColorTint,
    uTintStrength,
    uShadowTint,
    uShadowStrength,
    uVignette
  );
  fragColor = vec4(c, src.a);
}
