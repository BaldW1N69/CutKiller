vec3 drawn(vec2 p, vec3 c, float m) {
  float turn_ = 0.75 * noise(p * size / (170.0 * PX) + 7.0);
  float on = smoothstep(turn_, turn_ + 0.25, life), lamp = smoothstep(0.1, 0.42, max(c.r, max(c.g, c.b)));
  vec3 off = c * mix(vec3(0.62, 0.72, 0.95), vec3(0.1, 0.12, 0.18), lamp);
  float strike = on * (1.0 - on) * 4.0;
  return mix(off, c, on) + soft(p, 26.0) * strike * 0.7 * lamp;
}
