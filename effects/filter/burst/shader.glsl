vec3 drawn(vec2 p, vec3 c, float m) {
  float k = exp(-6.0 * age) * smoothstep(0.7, 0.4, age);
  vec3 b = soft(p, 30.0);
  return 1.0 - (1.0 - c) * (1.0 - clamp(b * 1.5 * k, 0.0, 1.0)) * mix(vec3(1.0), vec3(0.5, 0.36, 0.26), k);
}
