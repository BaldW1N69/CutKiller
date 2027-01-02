vec3 drawn(vec2 p, vec3 c, float m) {
  vec2 w = (vec2(noise(p * size / (16.0 * PX)), noise(p * size / (16.0 * PX) + 40.0)) - 0.5) * 9.0 * PX / size;
  vec3 q = paint(p + w, 4.2); float d = luma(paint(p + w + vec2(2.2) * PX / size, 4.2)) - luma(q);
  float g = 1.2 * noise(turn(p * size / PX, 0.5 + 2.5 * luma(q)) * vec2(0.34, 0.05)) - 0.6;
  q = (q - 0.5) * 1.12 + 0.5; return vivid(q, 1.5) * (1.0 + 2.4 * d + 0.13 * g);
}
