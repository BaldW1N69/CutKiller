vec3 drawn(vec2 p, vec3 c, float m) {
  float l = luma(c); l = clamp((l - 0.5) * 1.3 + 0.52, 0.0, 1.0); return mix(one, two, smoothstep(0.0, 1.0, l));
}
