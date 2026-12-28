vec3 drawn(vec2 p, vec3 c, float m) {
  vec3 b = soft(p, 34.0); vec3 s = 1.0 - (1.0 - c) * (1.0 - b * 0.62); s = mix(s, vec3(luma(s)), 0.12); return s * vec3(1.03, 0.97, 1.02) * 0.93 + vec3(0.035, 0.02, 0.05);
}
