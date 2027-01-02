vec3 drawn(vec2 p, vec3 c, float m) {
  vec2 q = p + (vec2(noise(p * 7.0 + vec2(0.0, time)), noise(p * 7.0 + vec2(9.0, -time))) - 0.5) * 0.05;
  float g = near(q, 150.0), h = near(q, 62.0); vec3 back = c * vec3(0.33, 0.3, 0.42);
  back += mix(one, two, smoothstep(0.15, 0.75, g + 0.25 * (noise(p * 5.0 + time) - 0.5))) * (smoothstep(0.02, 0.7, g) * 0.8 + smoothstep(0.1, 0.8, h) * 0.5);
  float rim = clamp(1.0 - near(p, 16.0), 0.0, 1.0); return mix(back, c + two * rim * 0.65, m);
}
