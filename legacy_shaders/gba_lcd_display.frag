// Original user-supplied LCD/gba_lcd_display.frag (reference archive for faithful WebGL2 port)
// Reflective GBA LCD physical optical simulation: cell transmittance, 3x3 Gaussian halo,
// area-conserving rounded pixel aperture & RGB subpixel stripes, angled reflector shadow,
// recessed bezel edge shading, matte plastic frost & surface grain.

const float PI = 3.141592653589793;

uniform vec2 uLcdSize;
uniform float uGamma;
uniform float uGamut;
uniform float uLeak;
uniform float uBleed;
uniform float uGap;
uniform float uCornerRadius;
uniform float uSubpixel;
uniform float uLineDim;
uniform float uShadow;
uniform vec2 uShadowOffset;
uniform float uAmbient;
uniform vec3 uAmbientTint;
uniform float uFrost;
uniform float strength;

const mat3 GBA_GAMUT = mat3(
    vec3(0.810, 0.100, 0.065),
    vec3(0.130, 0.735, 0.185),
    vec3(0.060, 0.165, 0.750));

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec3 srgbEncode(vec3 c) {
    c = max(c, 0.0);
    return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

float roundedBox(vec2 q, vec2 halfSize, float r, float aa) {
    r = min(r, min(halfSize.x, halfSize.y));
    vec2 d = abs(q) - halfSize + r;
    float sd = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
    return 1.0 - smoothstep(-aa, aa, sd);
}

float roundedBoxArea(vec2 halfSize, float r) {
    r = min(r, min(halfSize.x, halfSize.y));
    return 4.0 * halfSize.x * halfSize.y - (4.0 - PI) * r * r;
}

vec3 cellTransmit(ivec2 c, vec2 origin, vec2 span) {
    c = clamp(c, ivec2(0), ivec2(uLcdSize) - 1);
    vec3 drive = textureLod(inputTexture, clamp(origin + (vec2(c) + 0.5) / uLcdSize * span, origin + 0.5 / vec2(textureSize(inputTexture, 0)), origin + span - 0.5 / vec2(textureSize(inputTexture, 0))), 0.0).rgb;
    vec3 t = pow(max(drive, 0.0), vec3(uGamma));
    t = mix(t, GBA_GAMUT * t, uGamut);
    float oddRow = mod(float(c.y), 2.0);
    t *= 1.0 - uLineDim * oddRow;
    return mix(vec3(uLeak), vec3(1.0), t);
}

vec3 halo(vec2 p, float sigma, vec2 origin, vec2 span) {
    vec2 c0 = floor(p);
    vec3 acc = vec3(0.0);
    float wsum = 0.0;
    for (int j = -1; j <= 1; ++j) {
        for (int i = -1; i <= 1; ++i) {
            vec2 c = c0 + vec2(float(i), float(j));
            vec2 d = p - (c + 0.5);
            float w = exp(-dot(d, d) / (2.0 * sigma * sigma));
            acc += w * cellTransmit(ivec2(c), origin, span);
            wsum += w;
        }
    }
    return acc / wsum;
}

void main() {
    vec2 span = vec2(1.0);
    vec2 origin = vec2(0.0);
    vec2 local = inputUV;
    vec2 fragPx = inputUV * span / (1.0 / outputSize);
    float pxPerCell = span.x / (1.0 / outputSize).x / uLcdSize.x;
    float uvY = 1.0 - inputUV.y;
    vec3 illum = uAmbient * uAmbientTint * (0.86 + 0.28 * uvY);
    vec2 p = local * uLcdSize;
    ivec2 cell = ivec2(floor(p));
    vec2 f = fract(p) - 0.5;

    vec3 T = cellTransmit(cell, origin, span);
    vec3 H = halo(p, 0.45 + 0.3 * uFrost, origin, span);

    float aa = 0.75 / pxPerCell + 0.06 * uFrost;
    vec2 cellHalf = vec2(0.5 - 0.5 * uGap);
    float cellMask = roundedBox(f, cellHalf, uCornerRadius, aa);
    float cellArea = roundedBoxArea(cellHalf, uCornerRadius);

    float stripeW = (1.0 - uGap) / 3.0;
    vec2 stripeHalf = vec2(0.5 * stripeW - 0.25 * uGap, cellHalf.y);
    float stripeR = uCornerRadius * 0.6;
    vec3 stripes = vec3(
        roundedBox(f - vec2(-stripeW, 0.0), stripeHalf, stripeR, aa),
        roundedBox(f, stripeHalf, stripeR, aa),
        roundedBox(f - vec2(stripeW, 0.0), stripeHalf, stripeR, aa));
    float stripeArea = roundedBoxArea(stripeHalf, stripeR);

    vec3 mask = mix(vec3(cellMask), stripes * (cellArea / stripeArea), uSubpixel);

    float gridVis = smoothstep(1.5, 4.0, pxPerCell);
    mask = mix(vec3(cellArea), mask, gridVis);
    mask = mix(mask, vec3(cellArea), 0.35 * uFrost);
    float gapAmount = 1.0 - mix(cellArea, cellMask, gridVis);

    vec3 exitT = T * mask + uBleed * H * gapAmount;
    exitT = mix(exitT, H * cellArea, 0.25 * uFrost);

    vec3 enterT = mix(vec3(1.0), halo(p - uShadowOffset, 0.75, origin, span), uShadow);

    vec3 col = illum * 0.92 * exitT * enterT / cellArea;

    vec2 e = min(p, uLcdSize - p);
    float edge = min(min(e.x, p.y), (uLcdSize.y - p.y) * 0.6);
    col *= 1.0 - 0.35 * exp(-edge / 2.5);

    vec2 s = (inputUV - vec2(0.3, 0.85)) * vec2(1.6, 2.2);
    col += illum * uFrost * (0.03 + 0.06 * exp(-dot(s, s)));
    float grain = hash12(floor(fragPx * 0.75)) - 0.5;
    col *= 1.0 + 0.06 * uFrost * grain;

    pixelColor = vec4(mix(textureLod(inputTexture, inputUV, 0.0).rgb, clamp(srgbEncode(col), 0.0, 1.0), strength), 1.0);
}
