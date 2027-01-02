vec3 drawn(vec2 p, vec3 c, float m) {
  vec2 d = (p - 0.5) * vec2(size.x / size.y, 1.0) / max(1.0, size.x / size.y);
  float k = smoothstep(0.24, 0.62, length(d) * 1.15);
  vec3 s = vec3(0.0);
  for (int i = 0; i < 40; i++) {
    float n = float(i) + 0.5, a = n * 2.39996;
    s += at(p + vec2(cos(a), sin(a)) * sqrt(n / 40.0) * 26.0 * k * PX / size);
  }
  return s / 40.0 * (1.0 - 0.45 * k);
}
