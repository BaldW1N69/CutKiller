vec3 drawn(vec2 p, vec3 c, float m) {
  float half_ = 0.5 * (1.0 - life * life * (3.0 - 2.0 * life));
  return c * step(abs(p.y - 0.5), half_ - 0.0005);
}
