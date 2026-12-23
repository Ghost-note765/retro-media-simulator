#version 300 es
precision highp float;

// 2001 Analog Security CCTV / IR Night-Vision Surveillance Camera Shader.
// Physical deterministic degradation: cheap wide-angle security lens barrel distortion,
// low-SNR interlaced monochrome or phosphor-green IR CCD, aggressive analog edge-overshoot sharpening,
// 50/60Hz AC power-line rolling hum bar, and high-gain shadow snow.
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

// 0 = B&W Analog CCTV, 1 = IR Green Night-Vision, 2 = Faded Security Color
uniform int uCctvMode;
uniform float uLensDistort;   // 0..1.0 subtle wide-angle CCTV barrel distortion
uniform float uNoiseGain;     // 0..1.0 high-ISO low-SNR surveillance sensor noise
uniform float uEdgeOvershoot; // 0..1.5 harsh analog peaking white/black edge halo
uniform float uScanlineInterlace; // 0..1.0 analog monitor scanline & odd/even field contrast
uniform float uHumBar;        // 0..1.0 AC ground-loop rolling dark interference bar
uniform int uAnimated;        // 0/1 live CCTV feed motion

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 barrelDistort(vec2 uv, float amount) {
  if (amount <= 0.001) return uv;
  vec2 c = uv * 2.0 - 1.0;
  float r2 = dot(c, c);
  // Subtle wide-angle security lens barrel warp, zoomed slightly to avoid harsh black borders
  float k = amount * 0.16;
  vec2 warped = c * (1.0 + k * r2) / (1.0 + k * 0.82);
  return warped * 0.5 + 0.5;
}

void main() {
  vec2 uv = barrelDistort(vUv, uLensDistort);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    fragColor = vec4(0.02, 0.025, 0.02, 1.0);
    return;
  }

  vec2 texel = 1.0 / max(uInputSize, vec2(1.0));
  float tTick = (uAnimated == 1) ? floor(uTime * 15.0) : 3.0;

  // Center + horizontal neighbors for analog video peaking overshoot
  vec3 c = texture(uInputTex, uv).rgb;
  vec3 cL = texture(uInputTex, clamp(uv - vec2(texel.x * 1.4, 0.0), 0.0, 1.0)).rgb;
  vec3 cR = texture(uInputTex, clamp(uv + vec2(texel.x * 1.4, 0.0), 0.0, 1.0)).rgb;
  vec3 cU = texture(uInputTex, clamp(uv - vec2(0.0, texel.y * 1.2), 0.0, 1.0)).rgb;
  vec3 cD = texture(uInputTex, clamp(uv + vec2(0.0, texel.y * 1.2), 0.0, 1.0)).rgb;

  // Aggressive horizontal video-amp peaking (iconic black-and-white security cam ringing)
  vec3 highPass = (c - 0.5 * (cL + cR)) * 0.78 + (c - 0.5 * (cU + cD)) * 0.22;
  c = clamp(c + highPass * (uEdgeOvershoot * 0.95), 0.0, 1.0);

  // Sensor luminance (IR-weighted in night-vision mode: red/warm skin & foliage reflect stronger IR)
  float luma = (uCctvMode == 1)
    ? dot(c, vec3(0.46, 0.44, 0.10))
    : dot(c, vec3(0.32, 0.56, 0.12));

  // Harsh security AGC contrast & highlight clipping
  float agcLuma = clamp((luma - 0.48) * 1.24 + 0.50, 0.0, 1.0);
  // Blow out bright specular lights like security dome cameras at night
  agcLuma = clamp(agcLuma / 0.90, 0.0, 1.0);

  vec3 outCol;
  if (uCctvMode == 0) {
    // Classic cold monochrome B&W CCTV
    outCol = vec3(agcLuma * 0.96, agcLuma * 0.99, agcLuma * 1.02);
  } else if (uCctvMode == 1) {
    // IR Green Night-Vision phosphor mapping (deep dark emerald -> bright mint-green highlight)
    vec3 darkIr = vec3(0.015, 0.055, 0.025);
    vec3 midIr = vec3(0.14, 0.68, 0.24);
    vec3 hiIr = vec3(0.76, 0.99, 0.78);
    outCol = (agcLuma < 0.65)
      ? mix(darkIr, midIr, agcLuma / 0.65)
      : mix(midIr, hiIr, (agcLuma - 0.65) / 0.35);
  } else {
    // Cheap faded 2000s color CCTV (washed saturation, slight cool greenish cast)
    vec3 sat = mix(vec3(agcLuma), c, 0.42);
    outCol = sat * vec3(0.95, 1.01, 0.98);
  }

  // Analog CCTV scanline & odd/even interlaced field striping
  float scanLines = max(160.0, min(uInputSize.y, 288.0));
  float scanIdx = floor(uv.y * scanLines);
  float fieldOdd = mod(scanIdx + tTick, 2.0);
  float scanWave = 0.5 + 0.5 * cos(uv.y * scanLines * 6.2831853);
  outCol *= 1.0 - uScanlineInterlace * (0.24 * (1.0 - scanWave) + 0.05 * fieldOdd);

  // Ground-loop AC rolling hum interference bar
  if (uHumBar > 0.001) {
    float barPos = fract(0.28 + (uAnimated == 1 ? uTime * 0.22 : 0.0));
    float dist = abs(uv.y - barPos);
    dist = min(dist, 1.0 - dist);
    float bar = smoothstep(0.14, 0.0, dist);
    outCol *= 1.0 - bar * uHumBar * 0.28;
    // Slight horizontal sync tear inside the hum bar
    float humNoise = (hash12(vec2(scanIdx, tTick + 5.0)) - 0.5) * bar * uHumBar * 0.14;
    outCol += vec3(humNoise);
  }

  // High-gain low-SNR sensor snow (stronger in dark shadows)
  if (uNoiseGain > 0.001) {
    vec2 nCoord = floor(vUv * min(uOutputSize, vec2(480.0))) + vec2(tTick * 11.3, tTick * 5.7);
    float snow = hash12(nCoord) + hash12(nCoord + vec2(23.1, 9.7)) - 1.0;
    float shadowBoost = mix(1.35, 0.55, agcLuma);
    vec3 noiseCol = (uCctvMode == 1) ? vec3(0.35, 1.0, 0.45) * snow : vec3(snow);
    outCol += noiseCol * (uNoiseGain * 0.24 * shadowBoost);
  }

  // Subtle corner lens vignette (security dome housing falloff)
  vec2 vc = (uv - 0.5) * 2.0;
  float vig = 1.0 - dot(vc, vc) * (0.18 + uLensDistort * 0.14);
  outCol *= clamp(vig, 0.48, 1.0);

  fragColor = vec4(clamp(outCol, 0.0, 1.0), 1.0);
}
