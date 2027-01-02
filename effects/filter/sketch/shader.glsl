vec3 drawn(vec2 p, vec3 c, float m) {
  float l = luma(soft(p, 1.5)), b = luma(soft(p, 16.0)); float ink = clamp((b - l) * 3.2 + line(p, 1.2) * 0.75 - 0.05, 0.0, 1.0);
  vec2 h = turn(p * size / PX, 0.8); float hatch = smoothstep(0.35, 0.65, noise(vec2(h.x * 0.42, h.y * 0.022)));
  vec2 k = turn(p * size / PX, -0.7); float cross_ = smoothstep(0.35, 0.65, noise(vec2(k.x * 0.42, k.y * 0.022)));
  ink = max(ink, smoothstep(0.46, 0.12, l) * hatch * 0.72); ink = max(ink, smoothstep(0.24, 0.04, l) * cross_ * 0.8);
  vec3 paper = vec3(0.965, 0.95, 0.915) - 0.05 * noise(p * size / (3.0 * PX));
  return mix(paper, vec3(0.13, 0.13, 0.16), ink * 0.92);
}
