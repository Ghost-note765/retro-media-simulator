#version 300 es
precision highp float;

// Deterministic wet/dry linear mix shader for global & per-node effect strength (0..100%).
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uBaseTex;
uniform sampler2D uEffectTex;
uniform float uMix;

void main() {
  vec4 base = texture(uBaseTex, vUv);
  vec4 effect = texture(uEffectTex, vUv);
  fragColor = mix(base, effect, clamp(uMix, 0.0, 1.0));
}
