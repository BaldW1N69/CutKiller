vec3 drawn(vec2 p, vec3 c, float m) {
  float k = exp(-7.0 * age) * smoothstep(0.7, 0.4, age), t = floor(age * 30.0);
  vec2 q = (p - 0.5) * (1.0 - 0.07 * k) + 0.5 + (vec2(hash(vec2(t, 3.0)), hash(vec2(t, 7.0))) - 0.5) * 0.05 * k;
  vec3 s = vec3(0.0);
  for (int i = 0; i < 20; i++) s += at(q + (q - 0.5) * (float(i) / 19.0 - 0.5) * 0.16 * k);
  return s / 20.0;
}
