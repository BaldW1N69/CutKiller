vec3 drawn(vec2 p, vec3 c, float m) {
  float k = exp(-3.2 * age);
  vec3 r = vec3(0.0);
  for (int i = 0; i < 48; i++) {
    float t = (float(i) + hash(p * size)) / 48.0;
    vec3 q = at(mix(p, vec2(0.5, 0.42), t * 0.55));
    r += q * smoothstep(0.42, 0.85, luma(q)) * (1.0 - t);
  }
  vec3 lit = mix(c, vec3(luma(c)), 0.35 * k) + r / 24.0 * vec3(1.25, 1.12, 0.9) * 1.5 * k;
  return lit + (hash(p * size + floor(time * 24.0)) - 0.5) * 0.12 * k;
}
