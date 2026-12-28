vec3 drawn(vec2 p, vec3 c, float m) {
  float a = grown(p, 12.0), b = grown(p, 5.0), g = near(p, 60.0);
  vec3 back = c * (1.0 - 0.38) ; back += one * g * 0.75; return mix(mix(back, vec3(1.0), smoothstep(0.3, 0.7, a) * (1.0 - smoothstep(0.3, 0.7, b))), c, m);
}
