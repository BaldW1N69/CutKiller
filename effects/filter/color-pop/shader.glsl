vec3 drawn(vec2 p, vec3 c, float m) {
  float l = luma(c); l = clamp((l - 0.45) * 1.12 + 0.42, 0.0, 1.0); return mix(vec3(l) * 0.9, vivid(c, 1.18), m);
}
