vec3 drawn(vec2 p, vec3 c, float m) {
  vec2 d = p - 0.5; float k = 0.006 + 0.03 * dot(d, d); vec3 r = vec3(0.0);
  for (int i = 0; i < 6; i++) { float t = float(i) / 5.0; r.r += at(p + d * k * (0.4 + t)).r; r.g += at(p + d * k * (t - 0.5) * 0.5).g; r.b += at(p - d * k * (0.4 + t)).b; }
  return r / 6.0;
}
