vec3 drawn(vec2 p, vec3 c, float m) {
  vec3 q = paint(p, 2.8); float l = luma(q), k = pow(l, 0.85) * 4.0; float step_ = (floor(k) + smoothstep(0.42, 0.58, fract(k))) / 4.0;
  vec3 flat_ = vivid(q * (0.35 + 0.65 * (step_ * 1.05 + 0.08) / max(pow(l, 0.85), 0.06)), 1.32);
  float ink = smoothstep(0.36, 0.66, line(p, 2.0));
  float shade = dots(p, 8.0, 0.6, smoothstep(0.34, 0.08, l) * 0.8);
  return mix(mix(flat_ * 1.04, flat_ * 0.45, shade), vec3(0.05, 0.04, 0.08), ink);
}
