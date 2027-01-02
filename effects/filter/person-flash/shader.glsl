vec3 drawn(vec2 p, vec3 c, float m) {
  float k = smoothstep(0.3, 0.06, age);
  return mix(c + one * near(p, 40.0) * 0.45 * k, one, m * k);
}
