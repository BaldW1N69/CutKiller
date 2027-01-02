vec3 drawn(vec2 p, vec3 c, float m) {
  float edge = grown(p, 11.0); float shade = near(p - vec2(9.0, 13.0) * PX / size, 26.0);
  vec2 g = p * size / (46.0 * PX); g.x += 0.5 * mod(floor(g.y), 2.0); float dot_ = 1.0 - smoothstep(0.13, 0.16, length(fract(g) - 0.5));
  vec3 ground = mix(one, two, dot_ * 0.55); ground *= 1.0 - 0.45 * smoothstep(0.1, 0.9, shade);
  return mix(mix(ground, vec3(1.0), smoothstep(0.35, 0.65, edge)), vivid(c, 1.12), m);
}
