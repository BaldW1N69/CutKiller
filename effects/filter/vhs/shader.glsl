vec3 drawn(vec2 p, vec3 c, float m) {
  float y = p.y * size.y / (3.0 * PX); float row = floor(y);
  float bad = smoothstep(0.035, 0.0, abs(p.y - 0.9 + 0.03 * sin(time))); float x = (hash(vec2(row, floor(time * 24.0))) - 0.5) * (0.0016 + 0.05 * bad) + 0.0011 * sin(p.y * 34.0 + time * 3.0);
  vec2 q = p + vec2(x, 0.0); float l = luma(soft(q, 1.6)); vec3 r = soft(q + vec2(0.0055, 0.0), 7.0), b = soft(q - vec2(0.0045, 0.0), 9.0);
  vec3 v = vec3(l) + vec3(r.r - luma(r), (r.g - luma(r)) * 0.6 + (b.g - luma(b)) * 0.4, b.b - luma(b)) * 1.45;
  v = v * 0.9 + vec3(0.055, 0.035, 0.075); v *= 0.9 + 0.1 * sin(y * 3.14159);
  return v + (hash(vec2(p.x * size.x, row + floor(time * 24.0))) - 0.5) * (0.07 + 0.5 * bad);
}
