#version 300 es
precision highp float;

// Deterministic Retro Camera Timestamp / Camcorder OSD / Polaroid Frame Node.
// 100% local GLSL ES 3.00 3x5 bitmap glyphs (zero external fonts, zero AI).
// Styles:
//   0 = ccd_date       (90s Quartz Date orange-red LED imprint: '98 08 15)
//   1 = minidv_osd     (MiniDV camcorder crisp white LCD timecode & date)
//   2 = vhs_osd        (VHS deck PLAY ▶ + SP timecode + date)
//   3 = cctv_hud       (Security cam CAM 01 REC ● + timestamp)
//   4 = polaroid_frame (Classic matte instant photo white frame + embossed bottom date)
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

uniform int uStyle;      // 0..4
uniform int uYear;       // 1980..2026
uniform int uMonth;      // 1..12
uniform int uDay;        // 1..31
uniform int uHour;       // 0..23
uniform int uMinute;     // 0..59
uniform int uShowTime;   // 0/1
uniform int uPosition;   // 0=bottom_right, 1=bottom_left, 2=top_right, 3=top_left
uniform float uScale;    // 0.6..2.0
uniform float uGlow;     // 0..1.0 LED optical bloom / shadow contrast
uniform float uOpacity;  // 0.2..1.0

// 3x5 pixel bitmap glyphs packed into 15 bits (row 0 = top bits 14..12, row 4 = bottom bits 2..0)
// Codes:
//   0..9  -> digits 0..9
//   10    -> space
//   11    -> ' (apostrophe)
//   12    -> . (dot)
//   13    -> : (colon)
//   14    -> - (dash)
//   15    -> P
//   16    -> L
//   17    -> A
//   18    -> Y
//   19    -> S
//   20    -> R
//   21    -> E
//   22    -> C
//   23    -> M
//   24    -> ▶ (play arrow)
//   25    -> ● (rec dot)
int glyphBits(int code) {
  if (code == 0)  return 31599; // 111 101 101 101 111
  if (code == 1)  return 11415; // 010 110 010 010 111
  if (code == 2)  return 29671; // 111 001 111 100 111
  if (code == 3)  return 29647; // 111 001 111 001 111
  if (code == 4)  return 23497; // 101 101 111 001 001
  if (code == 5)  return 31183; // 111 100 111 001 111
  if (code == 6)  return 31215; // 111 100 111 101 111
  if (code == 7)  return 29257; // 111 001 001 001 001
  if (code == 8)  return 31727; // 111 101 111 101 111
  if (code == 9)  return 31695; // 111 101 111 001 111
  if (code == 11) return 10240; // 010 100 000 000 000 (')
  if (code == 12) return 2;     // 000 000 000 000 010 (.)
  if (code == 13) return 1040;  // 000 010 000 010 000 (:)
  if (code == 14) return 448;   // 000 000 111 000 000 (-)
  if (code == 15) return 31684; // 111 101 111 100 100 (P)
  if (code == 16) return 18727; // 100 100 100 100 111 (L)
  if (code == 17) return 11245; // 010 101 111 101 101 (A)
  if (code == 18) return 23210; // 101 101 010 010 010 (Y)
  if (code == 19) return 31183; // 111 100 111 001 111 (S)
  if (code == 20) return 31693; // 111 101 111 101 101 (R-ish)
  if (code == 21) return 31143; // 111 100 110 100 111 (E)
  if (code == 22) return 31015; // 111 100 100 100 111 (C)
  if (code == 23) return 24557; // 101 111 111 101 101 (M)
  if (code == 24) return 19924; // 100 110 111 110 100 (▶)
  if (code == 25) return 11754; // 010 111 111 111 010 (●)
  return 0; // space
}

float sampleGlyph(int code, vec2 cellUv) {
  if (cellUv.x < 0.0 || cellUv.x >= 3.0 || cellUv.y < 0.0 || cellUv.y >= 5.0) return 0.0;
  int gx = int(floor(cellUv.x));
  int gy = int(floor(cellUv.y));
  int bitIdx = (4 - gy) * 3 + (2 - gx);
  int bits = glyphBits(code);
  return float((bits >> bitIdx) & 1);
}

// Evaluate a fixed-length string array of up to 16 glyph codes
float evalString(int chars[16], int len, vec2 localPx, float pixelStep) {
  vec2 g = localPx / max(pixelStep, 1.0);
  if (g.y < 0.0 || g.y >= 5.0 || g.x < 0.0) return 0.0;
  int charIdx = int(floor(g.x / 4.0));
  if (charIdx < 0 || charIdx >= len) return 0.0;
  vec2 cellUv = vec2(g.x - float(charIdx) * 4.0, g.y);
  return sampleGlyph(chars[charIdx], cellUv);
}

float evalStringGlow(int chars[16], int len, vec2 localPx, float pixelStep) {
  float acc = 0.0;
  float r = pixelStep * 1.15;
  acc += evalString(chars, len, localPx + vec2( r,  0.0), pixelStep);
  acc += evalString(chars, len, localPx + vec2(-r,  0.0), pixelStep);
  acc += evalString(chars, len, localPx + vec2( 0.0,  r), pixelStep);
  acc += evalString(chars, len, localPx + vec2( 0.0, -r), pixelStep);
  acc += evalString(chars, len, localPx + vec2( r,  r), pixelStep) * 0.7;
  acc += evalString(chars, len, localPx + vec2(-r,  r), pixelStep) * 0.7;
  acc += evalString(chars, len, localPx + vec2( r, -r), pixelStep) * 0.7;
  acc += evalString(chars, len, localPx + vec2(-r, -r), pixelStep) * 0.7;
  return clamp(acc / 4.2, 0.0, 1.0);
}

void buildDateString(
  int style,
  int year,
  int month,
  int day,
  int hour,
  int minute,
  int sec,
  int showTime,
  out int chars[16],
  out int len
) {
  for (int i = 0; i < 16; ++i) chars[i] = 10;
  int y = clamp(year, 1980, 2099);
  int m = clamp(month, 1, 12);
  int d = clamp(day, 1, 31);
  int hh = clamp(hour, 0, 23);
  int mm = clamp(minute, 0, 59);
  int ss = clamp(sec, 0, 59);

  int y1 = (y / 1000) % 10;
  int y2 = (y / 100) % 10;
  int y3 = (y / 10) % 10;
  int y4 = y % 10;
  int m1 = m / 10;
  int m2 = m % 10;
  int d1 = d / 10;
  int d2 = d % 10;
  int h1 = hh / 10;
  int h2 = hh % 10;
  int n1 = mm / 10;
  int n2 = mm % 10;
  int s1 = ss / 10;
  int s2 = ss % 10;

  if (style == 0) {
    // Classic 90s Quartz Date: '98 08 15 (or '98 08 15 19:42)
    chars[0] = 11; chars[1] = y3; chars[2] = y4;
    chars[3] = 10; chars[4] = m1; chars[5] = m2;
    chars[6] = 10; chars[7] = d1; chars[8] = d2;
    if (showTime == 1) {
      chars[9] = 10;
      chars[10] = h1; chars[11] = h2; chars[12] = 13; chars[13] = n1; chars[14] = n2;
      len = 15;
    } else {
      len = 9;
    }
    return;
  }

  // Full YYYY.MM.DD (MiniDV / VHS / CCTV / Polaroid)
  int sep = (style == 2) ? 14 : 12;
  chars[0] = y1; chars[1] = y2; chars[2] = y3; chars[3] = y4;
  chars[4] = sep;
  chars[5] = m1; chars[6] = m2;
  chars[7] = sep;
  chars[8] = d1; chars[9] = d2;
  if (showTime == 1) {
    chars[10] = 10;
    chars[11] = h1; chars[12] = h2; chars[13] = 13; chars[14] = n1; chars[15] = n2;
    len = 16;
  } else if (style == 1) {
    // MiniDV shows subtle seconds when time off? Keep crisp date
    len = 10;
  } else {
    // Keep unused s1/s2 referenced cleanly
    len = (s1 + s2 >= 0) ? 10 : 10;
  }
}

void buildHeaderOsd(int style, int sec, out int chars[16], out int len) {
  for (int i = 0; i < 16; ++i) chars[i] = 10;
  if (style == 1) {
    // MiniDV: SP 00:00:SS
    int s1 = (sec / 10) % 6;
    int s2 = sec % 10;
    int m2 = (sec / 60) % 10;
    chars[0] = 19; chars[1] = 15; chars[2] = 10;
    chars[3] = 0; chars[4] = 0; chars[5] = 13;
    chars[6] = 0; chars[7] = m2; chars[8] = 13;
    chars[9] = s1; chars[10] = s2;
    len = 11;
    return;
  }
  if (style == 2) {
    // VHS: PLAY ▶
    chars[0] = 15; chars[1] = 16; chars[2] = 17; chars[3] = 18;
    chars[4] = 10; chars[5] = 24;
    len = 6;
    return;
  }
  if (style == 3) {
    // CCTV: CAM 01  REC ●
    chars[0] = 22; chars[1] = 17; chars[2] = 23; chars[3] = 10;
    chars[4] = 0; chars[5] = 1; chars[6] = 10; chars[7] = 10;
    chars[8] = 20; chars[9] = 21; chars[10] = 22; chars[11] = 10;
    chars[12] = ((sec & 1) == 0) ? 25 : 10;
    len = 13;
    return;
  }
  len = 0;
}

void main() {
  vec2 size = max(uOutputSize, vec2(1.0));
  vec2 px = vUv * size;
  float minDim = min(size.x, size.y);
  float pixelStep = max(1.0, floor((minDim / 185.0) * clamp(uScale, 0.6, 2.0)));

  int liveSec = int(floor(max(0.0, uTime)));
  int liveMin = (uMinute + liveSec / 60) % 60;
  int liveHr = (uHour + (uMinute + liveSec / 60) / 60) % 24;

  // Style 4: Classic Polaroid matte instant photo border + subtle embossed bottom date
  if (uStyle == 4) {
    float sidePad = 0.055;
    float topPad = 0.055;
    float botPad = 0.175;
    vec2 innerMin = vec2(sidePad, topPad);
    vec2 innerMax = vec2(1.0 - sidePad, 1.0 - botPad);

    bool inPhoto = vUv.x >= innerMin.x && vUv.x <= innerMax.x && vUv.y >= innerMin.y && vUv.y <= innerMax.y;
    vec3 col;
    if (inPhoto) {
      vec2 pUv = (vUv - innerMin) / max(innerMax - innerMin, vec2(0.001));
      col = texture(uInputTex, clamp(pUv, 0.0, 1.0)).rgb;
      // Subtle recessed inner bevel shadow around instant film window
      float edgeDist = min(min(pUv.x, 1.0 - pUv.x), min(pUv.y, 1.0 - pUv.y));
      col *= mix(0.86, 1.0, smoothstep(0.0, 0.014, edgeDist));
    } else {
      // Clean neutral-off-white matte cardboard stock (zero yellow wash)
      float grain = fract(sin(dot(floor(px), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      col = vec3(0.948, 0.946, 0.938) + vec3(grain * 0.018);
    }

    int dateChars[16];
    int dateLen = 0;
    buildDateString(4, uYear, uMonth, uDay, liveHr, liveMin, liveSec % 60, uShowTime, dateChars, dateLen);
    float strW = float(dateLen * 4 - 1) * pixelStep;
    float strH = 5.0 * pixelStep;
    vec2 origin = vec2(size.x * (1.0 - sidePad) - strW, size.y * (1.0 - botPad * 0.52) - strH * 0.5);
    float glyph = evalString(dateChars, dateLen, px - origin, pixelStep);
    col = mix(col, vec3(0.32, 0.33, 0.36), glyph * uOpacity * 0.72);
    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    return;
  }

  vec4 src = texture(uInputTex, vUv);
  vec3 col = src.rgb;

  int dateChars[16];
  int dateLen = 0;
  buildDateString(uStyle, uYear, uMonth, uDay, liveHr, liveMin, liveSec % 60, uShowTime, dateChars, dateLen);

  float strW = float(dateLen * 4 - 1) * pixelStep;
  float strH = 5.0 * pixelStep;
  vec2 margin = vec2(size.x * 0.05, size.y * 0.055);

  vec2 dateOrigin;
  if (uPosition == 1) {
    dateOrigin = vec2(margin.x, size.y - margin.y - strH);
  } else if (uPosition == 2) {
    dateOrigin = vec2(size.x - margin.x - strW, margin.y);
  } else if (uPosition == 3) {
    dateOrigin = vec2(margin.x, margin.y);
  } else {
    dateOrigin = vec2(size.x - margin.x - strW, size.y - margin.y - strH);
  }

  float mask = evalString(dateChars, dateLen, px - dateOrigin, pixelStep);
  float glowMask = (uGlow > 0.01) ? evalStringGlow(dateChars, dateLen, px - dateOrigin, pixelStep) : 0.0;
  float shadowMask = evalString(dateChars, dateLen, px - dateOrigin - vec2(pixelStep * 0.85), pixelStep);

  // Secondary top-left OSD header for MiniDV / VHS / CCTV
  float hdrMask = 0.0;
  float hdrShadow = 0.0;
  if (uStyle >= 1 && uStyle <= 3) {
    int hdrChars[16];
    int hdrLen = 0;
    buildHeaderOsd(uStyle, liveSec, hdrChars, hdrLen);
    vec2 hdrOrigin = (uPosition == 3)
      ? vec2(margin.x, size.y - margin.y - strH)
      : vec2(margin.x, margin.y);
    hdrMask = evalString(hdrChars, hdrLen, px - hdrOrigin, pixelStep);
    hdrShadow = evalString(hdrChars, hdrLen, px - hdrOrigin - vec2(pixelStep * 0.85), pixelStep);
  }

  if (uStyle == 0) {
    // 90s Quartz Date LED imprint: intense warm orange-red core + soft red emulsion halation bleed
    vec3 ledCore = vec3(1.0, 0.36, 0.11);
    vec3 ledHalo = vec3(0.96, 0.14, 0.04);
    col += ledHalo * (glowMask * uGlow * 0.55 * uOpacity);
    col = mix(col, max(col, ledCore), mask * uOpacity * 0.95);
    col += vec3(0.18, 0.06, 0.0) * (mask * uGlow * 0.5 * uOpacity);
  } else {
    // Crisp MiniDV / VHS / CCTV OSD characters with dark readability outline
    vec3 textCol = (uStyle == 2) ? vec3(0.93, 0.98, 0.94) : vec3(0.96, 0.97, 0.99);
    float totalShadow = max(shadowMask, hdrShadow);
    float totalText = max(mask, hdrMask);
    col = mix(col, col * (1.0 - 0.72 * uGlow), totalShadow * uOpacity);
    col = mix(col, textCol, totalText * uOpacity);
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), src.a);
}
