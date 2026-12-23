#version 300 es
precision highp float;

/*
  CRT-Lottes (WebGL2 GLSL ES 3.00 faithful port)
  Ported directly from legacy_shaders/crt_lottes.gdshader
  Based on qarlosh/godot-crt-lottes-shader & libretro crt-lottes.glsl by Timothy Lottes (Public Domain).
  Differences from legacy file:
  - Decoupled apply_color_grade() into standalone grade_color_matrix.frag (Red Line #2 & #5).
  - Removed 3 unused uniforms (hard_bloom_pix, hard_bloom_scan, shape).
  - Preserved all 4 shadow_mask patterns + optional dynamic glow flicker / rolling scanbar / halation.
  - Because all FBO passes run in top-down UV & FragCoord space, gl_FragCoord.xy matches Godot FRAGCOORD.xy.
*/
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

uniform int uUseCustomScanlines; // 0 = follow upstream uInputSize, 1 = manual virtual line count
uniform float uVirtualLines;     // e.g. 240.0
uniform float uHardScan;         // -20.0 .. 0.0, default -8.0
uniform float uHardPix;          // -20.0 .. 0.0, default -3.0
uniform float uWarpX;            // 0.0 .. 0.125, default 0.025
uniform float uWarpY;            // 0.0 .. 0.125, default 0.035
uniform float uMaskDark;         // 0.0 .. 2.0, default 0.55
uniform float uMaskLight;        // 0.0 .. 2.0, default 1.45
uniform int uShadowMask;         // 0..4, default 3
uniform float uBrightBoost;      // 0.5 .. 2.0, default 1.15
uniform float uBloomAmount;      // 0.0 .. 1.0, default 0.15

// Dynamic phosphor glow / rolling scanbar / horizontal halation (user's original extension)
uniform int uGlowFlickerEnabled;
uniform float uFlickerStrength;
uniform float uScanbarStrength;
uniform float uScanbarSpeed;
uniform float uHalationStrength;

vec3 to_linear(vec3 c) {
  return c * c;
}

vec3 to_srgb(vec3 c) {
  return sqrt(max(c, vec3(0.0)));
}

vec2 get_source_size() {
  if (uUseCustomScanlines == 1) {
    float lines = max(60.0, uVirtualLines);
    float aspect = uInputSize.x / max(1.0, uInputSize.y);
    return vec2(max(60.0, floor(lines * aspect + 0.5)), lines);
  }
  return max(uInputSize, vec2(1.0));
}

vec2 dist_emulated(vec2 pos, vec2 srcSize) {
  vec2 p = pos * srcSize;
  return -((p - floor(p)) - vec2(0.5));
}

float gaus(float pos, float scale) {
  return exp2(scale * pos * pos);
}

vec2 warp_uv(vec2 pos) {
  vec2 p = pos * 2.0 - 1.0;
  p *= vec2(1.0 + (p.y * p.y) * uWarpX, 1.0 + (p.x * p.x) * uWarpY);
  return p * 0.5 + 0.5;
}

vec3 phosphor_mask(vec2 pos) {
  vec3 mask = vec3(uMaskDark);
  if (uShadowMask == 1) {
    float line = uMaskLight;
    float odd = fract(pos.x * 0.166666666) < 0.5 ? 1.0 : 0.0;
    if (fract((pos.y + odd) * 0.5) < 0.5) {
      line = uMaskDark;
    }
    float x = fract(pos.x * 0.333333333);
    if (x < 0.333) {
      mask.r = uMaskLight;
    } else if (x < 0.666) {
      mask.g = uMaskLight;
    } else {
      mask.b = uMaskLight;
    }
    mask *= line;
  } else if (uShadowMask == 2) {
    float x = fract(pos.x * 0.333333333);
    if (x < 0.333) {
      mask.r = uMaskLight;
    } else if (x < 0.666) {
      mask.g = uMaskLight;
    } else {
      mask.b = uMaskLight;
    }
  } else if (uShadowMask == 3) {
    float x = fract((pos.x + pos.y * 3.0) * 0.166666666);
    if (x < 0.333) {
      mask.r = uMaskLight;
    } else if (x < 0.666) {
      mask.g = uMaskLight;
    } else {
      mask.b = uMaskLight;
    }
  } else if (uShadowMask == 4) {
    vec2 p = floor(pos * vec2(1.0, 0.5));
    float x = fract((p.x + p.y * 3.0) * 0.166666666);
    if (x < 0.333) {
      mask.r = uMaskLight;
    } else if (x < 0.666) {
      mask.g = uMaskLight;
    } else {
      mask.b = uMaskLight;
    }
  } else {
    mask = vec3(1.0);
  }
  return mask;
}

void main() {
  vec2 pos = (uWarpX > 0.0001 || uWarpY > 0.0001) ? warp_uv(vUv) : vUv;
  if (pos.x <= 0.0001 || pos.x >= 0.9999 || pos.y <= 0.0001 || pos.y >= 0.9999) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  vec2 srcSize = get_source_size();
  vec2 dst = dist_emulated(pos, srcSize);
  vec2 inv_src = 1.0 / srcSize;
  vec2 base_cell = floor(pos * srcSize);

  float wx_side = gaus(0.5, uHardPix);
  float wx_inv = 1.0 / (1.0 + 2.0 * wx_side);
  vec2 dx_step = vec2(inv_src.x * 0.5, 0.0);

  float y0 = clamp((base_cell.y - 0.5) * inv_src.y, 0.0, 1.0);
  float y1 = clamp((base_cell.y + 0.5) * inv_src.y, 0.0, 1.0);
  float y2 = clamp((base_cell.y + 1.5) * inv_src.y, 0.0, 1.0);

  vec3 c1  = to_linear(min(uBrightBoost * texture(uInputTex, vec2(pos.x, y1)).rgb, vec3(2.0)));
  vec3 c1l = to_linear(min(uBrightBoost * texture(uInputTex, vec2(max(0.0, pos.x - dx_step.x), y1)).rgb, vec3(2.0)));
  vec3 c1r = to_linear(min(uBrightBoost * texture(uInputTex, vec2(min(1.0, pos.x + dx_step.x), y1)).rgb, vec3(2.0)));
  vec3 row1 = (c1 + (c1l + c1r) * wx_side) * wx_inv;

  vec3 c0 = to_linear(min(uBrightBoost * texture(uInputTex, vec2(pos.x, y0)).rgb, vec3(2.0)));
  vec3 c2 = to_linear(min(uBrightBoost * texture(uInputTex, vec2(pos.x, y2)).rgb, vec3(2.0)));

  vec3 out_color =
    c0 * gaus(dst.y - 1.0, uHardScan) +
    row1 * gaus(dst.y, uHardScan) +
    c2 * gaus(dst.y + 1.0, uHardScan);

  vec3 bloom_avg = vec3(0.0);
  if (uBloomAmount > 0.001 || (uGlowFlickerEnabled == 1 && uHalationStrength > 0.001)) {
    vec2 bd = inv_src * 1.15;
    vec3 b_diag =
      to_linear(min(uBrightBoost * texture(uInputTex, clamp(pos + vec2(-bd.x, -bd.y), vec2(0.0), vec2(1.0))).rgb, vec3(2.0))) +
      to_linear(min(uBrightBoost * texture(uInputTex, clamp(pos + vec2( bd.x, -bd.y), vec2(0.0), vec2(1.0))).rgb, vec3(2.0))) +
      to_linear(min(uBrightBoost * texture(uInputTex, clamp(pos + vec2(-bd.x,  bd.y), vec2(0.0), vec2(1.0))).rgb, vec3(2.0))) +
      to_linear(min(uBrightBoost * texture(uInputTex, clamp(pos + vec2( bd.x,  bd.y), vec2(0.0), vec2(1.0))).rgb, vec3(2.0)));
    bloom_avg = c1 * 0.24 + (c1l + c1r + c0 + c2) * 0.13 + b_diag * 0.06;
    if (uBloomAmount > 0.001) {
      out_color += bloom_avg * uBloomAmount;
    }
  }

  if (uGlowFlickerEnabled == 1) {
    float f_wave = sin(uTime * 54.0) * 0.55 + sin(uTime * 119.3 + 1.7) * 0.30 + sin(uTime * 19.0 + 0.6) * 0.15;
    float flick = 1.0 + f_wave * (0.11 * uFlickerStrength);
    float bar_y = fract(uTime * max(0.02, uScanbarSpeed));
    float dy = abs(pos.y - bar_y);
    dy = min(dy, 1.0 - dy);
    float bar_core = exp(-dy * dy * 160.0);
    float bar_halo = exp(-dy * dy * 18.0);
    float line_gleam = 0.55 + 0.45 * sin((pos.y * srcSize.y + uTime * 6.0) * 6.2831853);
    float bar_boost = (bar_halo * 0.28 + bar_core * 0.42 * line_gleam) * uScanbarStrength;

    if (uHalationStrength > 0.001) {
      float hx1 = inv_src.x * 1.5;
      float hx2 = inv_src.x * 3.0;
      vec3 hs1 =
        to_linear(min(uBrightBoost * texture(uInputTex, vec2(max(0.0, pos.x - hx1), pos.y)).rgb, vec3(2.0))) +
        to_linear(min(uBrightBoost * texture(uInputTex, vec2(min(1.0, pos.x + hx1), pos.y)).rgb, vec3(2.0)));
      vec3 hs2 =
        to_linear(min(uBrightBoost * texture(uInputTex, vec2(max(0.0, pos.x - hx2), pos.y)).rgb, vec3(2.0))) +
        to_linear(min(uBrightBoost * texture(uInputTex, vec2(min(1.0, pos.x + hx2), pos.y)).rgb, vec3(2.0)));
      vec3 h_blur = bloom_avg * 0.44 + (c1l + c1r) * 0.10 + hs1 * 0.12 + hs2 * 0.06;
      vec3 hi = max(h_blur - vec3(0.14), vec3(0.0));
      float hal_pulse = 1.0 + f_wave * (0.35 * uFlickerStrength) + bar_halo * (1.2 * uScanbarStrength);
      out_color += hi * (uHalationStrength * 0.65 * hal_pulse);
    }
    out_color *= flick * (1.0 + bar_boost);
    out_color += vec3(0.022, 0.026, 0.036) * (bar_core * line_gleam * uScanbarStrength);
  }

  if (uShadowMask > 0) {
    out_color *= phosphor_mask(gl_FragCoord.xy * 1.000001);
  }

  fragColor = vec4(clamp(to_srgb(out_color), vec3(0.0), vec3(1.0)), 1.0);
}
