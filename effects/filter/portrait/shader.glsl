vec3 drawn(vec2 p, vec3 c, float m) {
  vec3 s = vec3(0.0); float n = 0.0;
  for (int i = 0; i < 90; i++) { float k = float(i) + 0.5, a = k * 2.39996; vec2 q = p + vec2(cos(a), sin(a)) * sqrt(k / 90.0) * 30.0 * PX / size; float w = (1.0 - 0.97 * who(q)) * (1.0 + 5.0 * pow(luma(at(q)), 5.0)); s += at(q) * w; n += w; }
  return mix(s / max(n, 0.001), c, smoothstep(0.1, 0.9, m));
}
