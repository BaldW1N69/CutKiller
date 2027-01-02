vec3 drawn(vec2 p, vec3 c, float m) {
  vec3 ground = mix(one, two, smoothstep(0.95, 0.1, length((p - vec2(0.5, 0.52)) * vec2(size.x / size.y, 1.0)))); float rim = clamp(1.0 - near(p, 9.0), 0.0, 1.0);
  return mix(ground, vec3(0.03, 0.025, 0.05) + luma(c) * 0.07 + two * rim * 0.35, m);
}
