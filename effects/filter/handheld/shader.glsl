vec3 drawn(vec2 p, vec3 c, float m) {
  // Three slow waves that never fall together, closer by what they may uncover.
  vec2 away = vec2(sin(age * 5.1) + 0.6 * sin(age * 8.7 + 1.3), sin(age * 6.3 + 0.7) + 0.6 * sin(age * 9.9 + 2.1)) * 0.011;
  float turn = 0.012 * sin(age * 4.3 + 0.4);
  vec2 q = (p - 0.5) * vec2(size.x / size.y, 1.0) * 0.93;
  q = vec2(q.x * cos(turn) - q.y * sin(turn), q.x * sin(turn) + q.y * cos(turn));
  return at(q * vec2(size.y / size.x, 1.0) + 0.5 + away);
}
