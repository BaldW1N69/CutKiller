vec3 drawn(vec2 p, vec3 c, float m) {
  float warm = smoothstep(0.1, 0.32, c.r - max(c.b, c.g * 0.72));
  vec3 rest = vec3(luma(c)) * vec3(0.72, 0.82, 0.92) * 0.62;
  return mix(rest, vivid(c, 1.3) * 1.08, warm);
}
