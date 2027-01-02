vec3 drawn(vec2 p, vec3 c, float m) {
  float l = clamp((luma(c) - 0.5) * 1.15 + 0.5, 0.0, 1.0);
  return mix(vec3(0.05, 0.06, 0.055), vec3(0.97, 0.955, 0.9), pow(1.0 - l, 1.25));
}
