/*
	CRT-Lottes for Godot 4 (gl_compatibility / Metal / Vulkan)
	Adapted from qarlosh/godot-crt-lottes-shader (Unlicense / Public Domain)
	https://github.com/qarlosh/godot-crt-lottes-shader
	Based on libretro/glsl-shaders crt-lottes.glsl by Timothy Lottes (Public Domain).
*/

shader_type canvas_item;
render_mode blend_mix;

uniform bool crt_enabled = true;
uniform vec2 source_size = vec2(296.0, 192.0);
uniform float hard_scan : hint_range(-20.0, 0.0, 0.5) = -8.0;
uniform float hard_pix : hint_range(-20.0, 0.0, 0.5) = -3.0;
uniform float warp_x : hint_range(0.0, 0.125, 0.005) = 0.025;
uniform float warp_y : hint_range(0.0, 0.125, 0.005) = 0.035;
uniform float mask_dark : hint_range(0.0, 2.0, 0.05) = 0.55;
uniform float mask_light : hint_range(0.0, 2.0, 0.05) = 1.45;
uniform int shadow_mask : hint_range(0, 4, 1) = 3;
uniform float bright_boost : hint_range(0.5, 2.0, 0.05) = 1.15;
uniform float hard_bloom_pix : hint_range(-2.0, -0.5, 0.1) = -1.5;
uniform float hard_bloom_scan : hint_range(-4.0, -1.0, 0.1) = -2.0;
uniform float bloom_amount : hint_range(0.0, 1.0, 0.05) = 0.15;
uniform float shape : hint_range(0.5, 10.0, 0.1) = 2.0;
uniform bool glow_flicker_enabled = false;
uniform float flicker_strength : hint_range(0.0, 1.0, 0.05) = 0.28;
uniform float scanbar_strength : hint_range(0.0, 1.0, 0.05) = 0.35;
uniform float scanbar_speed : hint_range(0.0, 2.0, 0.05) = 0.32;
uniform float halation_strength : hint_range(0.0, 1.0, 0.05) = 0.38;

uniform bool grade_enabled = false;
uniform float grade_exposure : hint_range(-1.5, 1.5, 0.05) = 0.0;
uniform float grade_contrast : hint_range(0.5, 2.0, 0.05) = 1.0;
uniform float grade_saturation : hint_range(0.0, 2.0, 0.05) = 1.0;
uniform float grade_temperature : hint_range(-1.0, 1.0, 0.05) = 0.0;
uniform float grade_tint : hint_range(-1.0, 1.0, 0.05) = 0.0;
uniform float grade_hue : hint_range(-180.0, 180.0, 1.0) = 0.0;
uniform vec3 grade_color_tint = vec3(1.0, 1.0, 1.0);
uniform float grade_tint_strength : hint_range(0.0, 1.0, 0.05) = 0.0;
uniform vec3 grade_shadow_tint = vec3(0.0, 0.0, 0.0);
uniform float grade_shadow_strength : hint_range(0.0, 1.0, 0.05) = 0.0;
uniform float grade_vignette : hint_range(0.0, 1.0, 0.05) = 0.0;

vec3 to_linear(vec3 c) {
	return c * c;
}

vec3 to_srgb(vec3 c) {
	return sqrt(max(c, vec3(0.0)));
}

vec2 dist_emulated(vec2 pos) {
	vec2 p = pos * source_size;
	return -((p - floor(p)) - vec2(0.5));
}

float gaus(float pos, float scale) {
	return exp2(scale * pos * pos);
}

vec2 warp_uv(vec2 pos) {
	vec2 p = pos * 2.0 - 1.0;
	p *= vec2(1.0 + (p.y * p.y) * warp_x, 1.0 + (p.x * p.x) * warp_y);
	return p * 0.5 + 0.5;
}

vec3 phosphor_mask(vec2 pos) {
	vec3 mask = vec3(mask_dark);
	if (shadow_mask == 1) {
		float line = mask_light;
		float odd = fract(pos.x * 0.166666666) < 0.5 ? 1.0 : 0.0;
		if (fract((pos.y + odd) * 0.5) < 0.5) {
			line = mask_dark;
		}
		float x = fract(pos.x * 0.333333333);
		if (x < 0.333) {
			mask.r = mask_light;
		} else if (x < 0.666) {
			mask.g = mask_light;
		} else {
			mask.b = mask_light;
		}
		mask *= line;
	} else if (shadow_mask == 2) {
		float x = fract(pos.x * 0.333333333);
		if (x < 0.333) {
			mask.r = mask_light;
		} else if (x < 0.666) {
			mask.g = mask_light;
		} else {
			mask.b = mask_light;
		}
	} else if (shadow_mask == 3) {
		float x = fract((pos.x + pos.y * 3.0) * 0.166666666);
		if (x < 0.333) {
			mask.r = mask_light;
		} else if (x < 0.666) {
			mask.g = mask_light;
		} else {
			mask.b = mask_light;
		}
	} else if (shadow_mask == 4) {
		vec2 p = floor(pos * vec2(1.0, 0.5));
		float x = fract((p.x + p.y * 3.0) * 0.166666666);
		if (x < 0.333) {
			mask.r = mask_light;
		} else if (x < 0.666) {
			mask.g = mask_light;
		} else {
			mask.b = mask_light;
		}
	} else {
		mask = vec3(1.0);
	}
	return mask;
}

vec3 apply_color_grade(vec3 c, vec2 uv) {
	if (!grade_enabled) {
		return c;
	}
	float max_ch = max(c.r, max(c.g, c.b));
	c *= exp2(grade_exposure);
	vec3 wb = vec3(
		1.0 + grade_temperature * 0.20 + grade_tint * 0.07,
		1.0 - grade_tint * 0.14,
		1.0 - grade_temperature * 0.20 + grade_tint * 0.07
	);
	c *= max(wb, vec3(0.05));
	if (abs(grade_hue) > 0.01) {
		float a = radians(grade_hue);
		float ca = cos(a);
		float sa = sin(a);
		vec3 k = vec3(0.57735027);
		c = c * ca + cross(k, c) * sa + k * dot(k, c) * (1.0 - ca);
	}
	c = (c - vec3(0.5)) * grade_contrast + vec3(0.5);
	float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
	c = mix(vec3(luma), c, grade_saturation);
	if (grade_tint_strength > 0.001) {
		c = mix(c, c * grade_color_tint, grade_tint_strength);
	}
	if (grade_shadow_strength > 0.001) {
		float non_black = smoothstep(0.002, 0.03, max_ch);
		float sh = pow(1.0 - clamp(luma, 0.0, 1.0), 2.0) * non_black;
		c += grade_shadow_tint * (0.45 * grade_shadow_strength * sh);
	}
	if (grade_vignette > 0.001) {
		vec2 d = uv * 2.0 - 1.0;
		c *= clamp(1.0 - dot(d, d) * 0.42 * grade_vignette, 0.0, 1.0);
	}
	return clamp(c, vec3(0.0), vec3(1.0));
}

void fragment() {
	if (!crt_enabled) {
		vec4 src = texture(TEXTURE, UV);
		COLOR = vec4(apply_color_grade(src.rgb, UV), src.a);
	} else {
	vec2 pos = (warp_x > 0.0001 || warp_y > 0.0001) ? warp_uv(UV) : UV;
	if (pos.x <= 0.0001 || pos.x >= 0.9999 || pos.y <= 0.0001 || pos.y >= 0.9999) {
		COLOR = vec4(0.0, 0.0, 0.0, 1.0);
	} else {
		vec2 dst = dist_emulated(pos);
		vec2 inv_src = 1.0 / max(source_size, vec2(1.0));
		vec2 base_cell = floor(pos * source_size);

		// Fast 3-line x 3-tap Gaussian scanline filter (preserves 4x HD horizontal detail)
		float wx_side = gaus(0.5, hard_pix);
		float wx_inv = 1.0 / (1.0 + 2.0 * wx_side);
		vec2 dx_step = vec2(inv_src.x * 0.5, 0.0);

		float y0 = clamp((base_cell.y - 0.5) * inv_src.y, 0.0, 1.0);
		float y1 = clamp((base_cell.y + 0.5) * inv_src.y, 0.0, 1.0);
		float y2 = clamp((base_cell.y + 1.5) * inv_src.y, 0.0, 1.0);

		vec3 c1 = to_linear(min(bright_boost * texture(TEXTURE, vec2(pos.x, y1)).rgb, vec3(2.0)));
		vec3 c1l = to_linear(min(bright_boost * texture(TEXTURE, vec2(max(0.0, pos.x - dx_step.x), y1)).rgb, vec3(2.0)));
		vec3 c1r = to_linear(min(bright_boost * texture(TEXTURE, vec2(min(1.0, pos.x + dx_step.x), y1)).rgb, vec3(2.0)));
		vec3 row1 = (c1 + (c1l + c1r) * wx_side) * wx_inv;

		vec3 c0 = to_linear(min(bright_boost * texture(TEXTURE, vec2(pos.x, y0)).rgb, vec3(2.0)));
		vec3 c2 = to_linear(min(bright_boost * texture(TEXTURE, vec2(pos.x, y2)).rgb, vec3(2.0)));

		vec3 out_color = c0 * gaus(dst.y - 1.0, hard_scan) + row1 * gaus(dst.y, hard_scan) + c2 * gaus(dst.y + 1.0, hard_scan);

		// Smooth radial phosphor bloom reusing already-fetched scanline cross (4 new taps instead of 9)
		vec3 bloom_avg = vec3(0.0);
		if (bloom_amount > 0.001 || (glow_flicker_enabled && halation_strength > 0.001)) {
			vec2 bd = inv_src * 1.15;
			vec3 b_diag = to_linear(min(bright_boost * texture(TEXTURE, clamp(pos + vec2(-bd.x, -bd.y), vec2(0.0), vec2(1.0))).rgb, vec3(2.0)))
				+ to_linear(min(bright_boost * texture(TEXTURE, clamp(pos + vec2(bd.x, -bd.y), vec2(0.0), vec2(1.0))).rgb, vec3(2.0)))
				+ to_linear(min(bright_boost * texture(TEXTURE, clamp(pos + vec2(-bd.x, bd.y), vec2(0.0), vec2(1.0))).rgb, vec3(2.0)))
				+ to_linear(min(bright_boost * texture(TEXTURE, clamp(pos + vec2(bd.x, bd.y), vec2(0.0), vec2(1.0))).rgb, vec3(2.0)));
			bloom_avg = c1 * 0.24 + (c1l + c1r + c0 + c2) * 0.13 + b_diag * 0.06;
			if (bloom_amount > 0.001) {
				out_color += bloom_avg * bloom_amount;
			}
		}

		// Optional CRT glowing phosphor flicker + rolling luminous scanbar + smooth horizontal halation
		if (glow_flicker_enabled) {
			float f_wave = sin(TIME * 54.0) * 0.55 + sin(TIME * 119.3 + 1.7) * 0.30 + sin(TIME * 19.0 + 0.6) * 0.15;
			float flick = 1.0 + f_wave * (0.11 * flicker_strength);
			float bar_y = fract(TIME * max(0.02, scanbar_speed));
			float dy = abs(pos.y - bar_y);
			dy = min(dy, 1.0 - dy);
			float bar_core = exp(-dy * dy * 160.0);
			float bar_halo = exp(-dy * dy * 18.0);
			float line_gleam = 0.55 + 0.45 * sin((pos.y * source_size.y + TIME * 6.0) * 6.2831853);
			float bar_boost = (bar_halo * 0.28 + bar_core * 0.42 * line_gleam) * scanbar_strength;

			if (halation_strength > 0.001) {
				float hx1 = inv_src.x * 1.5;
				float hx2 = inv_src.x * 3.0;
				vec3 hs1 = to_linear(min(bright_boost * texture(TEXTURE, vec2(max(0.0, pos.x - hx1), pos.y)).rgb, vec3(2.0)))
					+ to_linear(min(bright_boost * texture(TEXTURE, vec2(min(1.0, pos.x + hx1), pos.y)).rgb, vec3(2.0)));
				vec3 hs2 = to_linear(min(bright_boost * texture(TEXTURE, vec2(max(0.0, pos.x - hx2), pos.y)).rgb, vec3(2.0)))
					+ to_linear(min(bright_boost * texture(TEXTURE, vec2(min(1.0, pos.x + hx2), pos.y)).rgb, vec3(2.0)));
				vec3 h_blur = bloom_avg * 0.44 + (c1l + c1r) * 0.10 + hs1 * 0.12 + hs2 * 0.06;
				vec3 hi = max(h_blur - vec3(0.14), vec3(0.0));
				float hal_pulse = 1.0 + f_wave * (0.35 * flicker_strength) + bar_halo * (1.2 * scanbar_strength);
				out_color += hi * (halation_strength * 0.65 * hal_pulse);
			}
			out_color *= flick * (1.0 + bar_boost);
			out_color += vec3(0.022, 0.026, 0.036) * (bar_core * line_gleam * scanbar_strength);
		}

		if (shadow_mask > 0) {
			out_color *= phosphor_mask(FRAGCOORD.xy * 1.000001);
		}
		vec3 final_rgb = clamp(to_srgb(out_color), vec3(0.0), vec3(1.0));
		COLOR = vec4(apply_color_grade(final_rgb, pos), 1.0);
	}
	}
}
