vec3 drawn(vec2 p, vec3 c, float m) {
  float a = line(p, 1.4), g = 0.0; for (int i = 0; i < 24; i++) { float k = float(i) + 0.5, t = k * 2.39996, d = sqrt(k / 24.0) * 15.0; g += line(p + vec2(cos(t), sin(t)) * d * PX / size, 1.8); } g /= 24.0;
  float side = smoothstep(0.25, 0.75, p.x * 0.75 + (1.0 - p.y) * 0.25); vec3 tube = mix(one, two, side);
  return at(p) * vec3(0.1, 0.08, 0.2) + tube * smoothstep(0.14, 0.42, g) * 0.75 + mix(tube, vec3(1.0), 0.72) * smoothstep(0.4, 0.95, a);
}
