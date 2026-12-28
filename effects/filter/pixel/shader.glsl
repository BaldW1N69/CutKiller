vec3 drawn(vec2 p, vec3 c, float m) {
  vec2 g = floor(p * size / (9.0 * PX)); vec2 o = (g + 0.5) * 9.0 * PX / size; vec3 q = vivid((soft(o, 4.0) - 0.5) * 1.15 + 0.5, 1.5);
  vec2 h = floor(g * 0.5); float t = fract(h.x * 0.5 + h.y * h.y * 0.75) * 0.25 + fract(g.x * 0.5 + g.y * g.y * 0.75) - 0.47;
  float l = luma(q), n = floor(pow(l, 0.9) * 6.0 + 0.5 + t * 0.6) / 6.0; vec3 tone = floor((q / max(l, 0.05)) * 5.0 + 0.5) / 5.0;
  return clamp(tone * pow(n, 1.1), 0.0, 1.0);
}
