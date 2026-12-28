vec3 drawn(vec2 p, vec3 c, float m) {
  float l = luma(soft(p, 1.2)), around = luma(soft(p, 60.0));
  float k = smoothstep(-0.1, 0.1, l - mix(0.42, around, 0.45));
  return vec3(k * 0.96 + (noise(p * size / (2.0 * PX)) - 0.5) * 0.07);
}
