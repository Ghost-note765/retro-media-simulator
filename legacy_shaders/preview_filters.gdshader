/*
	preview_filters.gdshader (Recovered reference archive from original Scrollplay project)
	Includes:
	- preset 2: LCD RGB subpixel mask (with fwidth anti-moire fade)
	- preset 3: VBA GBA color matrix (hunterk / Pokefan531, Public Domain)
	- preset 4: Game Boy DMG 4-tone green palette
	- preset 5: Sharp Bilinear (Themaister, Public Domain)
	- preset 6: Simple Scanlines
	Plus embedded apply_color_grade (decoupled into grade_color_matrix.frag in V1.0).
*/

shader_type canvas_item;
render_mode blend_mix;

uniform int preset = 2;
uniform bool grade_enabled = false;
uniform float grade_exposure = 0.0;
uniform float grade_contrast = 1.0;
uniform float grade_saturation = 1.0;
uniform float grade_temperature = 0.0;
uniform float grade_tint = 0.0;
uniform float grade_hue = 0.0;
uniform vec3 grade_color_tint = vec3(1.0, 1.0, 1.0);
uniform float grade_tint_strength = 0.0;
uniform vec3 grade_shadow_tint = vec3(0.0, 0.0, 0.0);
uniform float grade_shadow_strength = 0.0;
uniform float grade_vignette = 0.0;

vec3 rgb_lcd_mask(vec2 cell, vec2 source_pixel_per_fragment) {
	float segment = floor(cell.x * 3.0);
	vec3 stripe = 1.0 - step(vec3(0.5), abs(vec3(0.0, 1.0, 2.0) - segment));
	float stripe_strength = 1.0 - smoothstep(0.25, 0.38, source_pixel_per_fragment.x);
	float row_strength = 1.0 - smoothstep(0.4, 0.68, source_pixel_per_fragment.y);
	float edge = min(cell.y, 1.0 - cell.y);
	float row = mix(1.0, mix(0.68, 1.0, smoothstep(0.03, 0.27, edge)), row_strength);
	return mix(vec3(1.0), vec3(0.76) + stripe * 0.24, stripe_strength) * row;
}

vec3 gba_color(vec3 color) {
	const mat3 vba_matrix = mat3(
		vec3(0.73, 0.085, 0.085),
		vec3(0.27, 0.675, 0.24),
		vec3(0.0, 0.24, 0.675)
	);
	return pow(clamp(vba_matrix * pow(color, vec3(1.65)), vec3(0.0), vec3(1.0)), vec3(1.0 / 1.45));
}

vec3 dmg_color(vec3 color) {
	float value = dot(color, vec3(0.2126, 0.7152, 0.0722));
	if (value < 0.25) {
		return vec3(15.0, 56.0, 15.0) / 255.0;
	}
	if (value < 0.5) {
		return vec3(48.0, 98.0, 48.0) / 255.0;
	}
	if (value < 0.75) {
		return vec3(139.0, 172.0, 15.0) / 255.0;
	}
	return vec3(155.0, 188.0, 15.0) / 255.0;
}

void fragment() {
	vec2 pixel = UV / TEXTURE_PIXEL_SIZE;
	vec2 cell = fract(pixel);
	vec2 footprint = fwidth(pixel);
	vec4 source = texture(TEXTURE, UV);
	if (preset == 2) {
		source.rgb *= rgb_lcd_mask(cell, footprint);
	} else if (preset == 3) {
		source.rgb = gba_color(source.rgb);
	} else if (preset == 4) {
		source.rgb = dmg_color(source.rgb);
	} else if (preset == 5) {
		vec2 prescale = max(vec2(1.0), floor(1.01 / max(vec2(0.001), footprint)));
		vec2 plateau = 0.5 - 0.5 / prescale;
		vec2 offset = cell - 0.5;
		vec2 sample_pixel = floor(pixel) + 0.5 + (offset - clamp(offset, -plateau, plateau)) * prescale;
		source = texture(TEXTURE, sample_pixel * TEXTURE_PIXEL_SIZE);
	} else if (preset == 6) {
		float edge = min(cell.y, 1.0 - cell.y);
		float strength = 0.32 * (1.0 - smoothstep(0.4, 0.8, footprint.y));
		source.rgb *= mix(1.0 - strength, 1.0, smoothstep(0.07, 0.39, edge));
	}
	COLOR = source;
}
