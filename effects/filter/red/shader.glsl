vec3 drawn(vec2 p, vec3 c, float m) {
  float l = clamp((luma(c) - 0.42) * 1.35 + 0.42, 0.0, 1.0);
  return mix(one, two, smoothstep(0.0, 0.72, l)) + vec3(0.0, 0.5, 0.42) * smoothstep(0.7, 1.0, l);
}
