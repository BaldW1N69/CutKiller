vec3 drawn(vec2 p, vec3 c, float m) {
  vec3 r = c * 0.5; float l;
  for (int i = 3; i >= 1; i--) { float k = float(i) * 0.085; vec2 a = p + vec2(k, 0.0), b = p - vec2(k, 0.0); float s = 1.0 - 0.2 * float(i - 1);
    r = mix(r, mix(one * 0.18, one, luma(at(a)) * 1.25), who(a) * s); r = mix(r, mix(two * 0.18, two, luma(at(b)) * 1.25), who(b) * s * (1.0 - who(a) * step(p.x, 0.5) * 0.0)); }
  return mix(r, c, m);
}
